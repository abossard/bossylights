//! Each output sends on a thread of its own, so the tick is never late behind a send
//! (#174). The tick gathers the route into a spare box and hands it over; the output's
//! thread sends the newest box and hands every box back with what came of it.
//!
//! ```text
//! tick thread                                output's thread, real-time, one per output
//!   gather route into a spare box   --frames--> the newest: device.take
//!                                               older ones: passed over, Dropped
//!   spare again, what came of it <-----back---- the box, with its outcome and time
//! ```
//!
//! A box goes round: spare (tick) → waiting → sending or passed over → back → spare.
//! [`BOXES`] boxes per output, made with the lane, off the tick thread.
//!
//! | The tick hands over a frame with | What came of it |
//! |---|---|
//! | a spare box | the device's outcome, once the box is back |
//! | no spare box: the device is still on older frames | `Dropped`, at once ([`Hand::Full`]) |
//!
//! The tick wakes the output's thread when it hands it a frame (`unpark`, wait-free). The
//! thread never sleeps longer than until [`LEAD`] before its next frame is due (each box
//! says when), then it looks every [`LOOK`]: a thread that slept long reaches the CPU
//! late when woken. Measured at 16 outputs of 64 universes, under load:
//!
//! | How the output's thread waits | p99 lateness, output 1 / output 16 |
//! |---|---|
//! | parked until the tick wakes it at its hand-over | 100 / 1200 µs |
//! | parked until the tick wakes it after every hand-over | 100 / 800 µs |
//! | the tick never wakes it: it sleeps until its due, then looks | 700 / 800 µs |
//! | **as here: woken at its hand-over, asleep at most until [`LEAD`] before its due** | 60 / 400 µs |
//!
//! The output's thread:
//!
//! ```text
//! [*] --> Looking --frame there--> Sending --device took it--> Sleeping
//! Sleeping --woken, or LEAD before its next frame--> Looking --nothing yet, LOOK later--> Looking
//! Prepared --previous device finished its route--> Looking
//! Looking --accepted handoff--> Returned --retired--> [*]
//! any --this lane stops--> [*]     (the device goes back to whoever stops it)
//! any --the engine stops--> Ending --last frame out--> [*]
//! ```
//!
//! [`step`] schedules sends while the lane is serving. At a route switch the
//! worker finishes its last send, gives up the device and parks until reclamation.

use crate::cutover::{Effect, Event, Machine, Work};
use crate::life::{EngineLife, Life};
use crate::output_wait::{Point, Receipts};
use crate::recovery::{self, Event as RecoveryEvent, Recovery, State as RecoveryState, Watch};
use crate::wake::Clock;
use crate::{Device, Levels, Outcome};
use engine_core::{Ends, UniverseSet, gather};
use outputs::Limits;
use std::io;
use std::iter;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering, fence};
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// Boxes per output: one being sent, one waiting, one the tick fills. A device that takes
/// longer than a frame skips to the newest frame instead of sending stale ones.
pub(crate) const BOXES: usize = 3;

/// The name of every output's thread.
const THREAD: &str = "output";

/// How often an output's thread looks for its frame from [`LEAD`] before it is due, if
/// the tick's wake has not come yet.
const LOOK: Duration = Duration::from_micros(200);
/// How long before its next frame is due an output's thread stops sleeping and starts to
/// look, so it is quick to run when the frame comes.
const LEAD: Duration = Duration::from_millis(3);
/// How many frames of a lane have 0 after its own channels, when the lane before it sent more channels to
/// the same device. A network can lose some of them.
const CLEARS: u8 = 30;

/// What one output sends: its universes, and the bytes of a frame.
#[derive(Clone, Debug)]
pub struct Route {
    universes: UniverseSet,
    limits: Limits,
    length: usize,
}

impl Route {
    pub fn new(universes: UniverseSet, limits: Limits) -> Self {
        Self {
            universes: universes.clone(),
            limits,
            length: limits.length(universes),
        }
    }
}

/// A frame on its way to an output's device and back.
struct Frame {
    index: usize,
    /// Holds exactly the bytes this route gathers.
    bytes: Box<[u8]>,
    /// When it was due, since the engine started.
    due: Duration,
    /// When the output's next frame is due.
    next: Duration,
    prefix: Prefix,
    /// Outcome and handoff time, filled by the output's thread.
    sent: Option<(Outcome, Duration)>,
}

/// The number of presses applied through this frame and the attachment it went to.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct Prefix {
    pub presses: u64,
    /// Output slot and its generation. A lane can move between outputs.
    pub attachment: (usize, u64),
}

/// What came of a frame on the output's thread.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Sent {
    pub outcome: Outcome,
    /// When the device was handed it (or it was passed over), since the engine started.
    pub at: Duration,
    /// When it was due.
    pub due: Duration,
    pub prefix: Prefix,
}

/// What came of handing a frame to the output's thread.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Hand {
    /// On its way: what comes of it comes back as [`Sent`].
    Handed,
    /// The new frame is held. This older held frame was superseded on the tick.
    Replaced(Sent),
    /// No spare box: the device is still on older frames. This frame is dropped.
    Full,
}

/// What the output's thread does next.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Step {
    /// Leaves the loop with the device.
    Stop,
    /// Gives the device back for T8 and waits for reclamation.
    Return,
    /// Pass over old boxes, retain the newest, and wait for T8 or more boxes.
    Hold { passed_over: usize },
    /// Hands the device the newest frame; the `passed_over` older ones go back dropped.
    Send { passed_over: usize },
    /// Sleeps this long, until [`LEAD`] before its next frame, or until the tick wakes it
    /// or it is stopped.
    Sleep(Duration),
    /// Its frame is due soon or now and not there yet: looks again in [`LOOK`], or when
    /// the tick wakes it.
    Look,
}

/// The transition function of the output's thread: what it does with `waiting` frames
/// in its queue, `stop` asked or not, at `now`, its next frame due at `next` (since the
/// engine started; zero before its first frame). A calculation.
fn step(work: Work, waiting: usize, stop: bool, now: Duration, next: Duration) -> Step {
    match (work, stop, waiting) {
        (_, true, _) | (Work::Stop, _, _) => Step::Stop,
        (Work::Hold, false, _) => Step::Hold {
            passed_over: waiting.saturating_sub(1),
        },
        (Work::Drain, false, 0) => Step::Return,
        (Work::Send | Work::Drain, false, 1..) => Step::Send {
            passed_over: waiting - 1,
        },
        (Work::Send, false, 0) if now.saturating_add(LEAD) < next => Step::Sleep(next - LEAD - now),
        (Work::Send, false, 0) => Step::Look,
    }
}

/// The new worker can be held for arbitrarily many due frames. Two preallocated
/// buffers let the tick write one while the opener seals the other at T8. There
/// is one producer; it never waits for a reader or for a frame box to come back.
/// The published word is a machine ([`held`], table in `docs/design/output-cutover.md`).
struct Held {
    buffers: [Box<[AtomicU8]>; 2],
    points: [Point; 2],
    published: AtomicU8,
}

/// Which frame a held lane keeps: the word in [`Held::published`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Word {
    Empty,
    /// The newest frame is in this buffer.
    Published(u8),
    /// T8 sealed it before any frame came.
    SealedEmpty,
    /// T8 sealed it: the new lane sends this buffer.
    Sealed(u8),
    /// The new lane took its frame.
    Taken,
}

#[derive(Clone, Copy, Debug)]
enum HeldEvent {
    /// The tick hands a frame (tick).
    Write,
    /// T8 seals the newest frame (opener).
    Seal,
    /// The released new lane takes the sealed frame (new lane).
    Take,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum HeldEffect {
    /// Write the frame into this buffer, then publish it.
    WriteInto(u8),
    /// No more writes: the frame goes on the ordinary queue, after the sealed one.
    Queue,
    /// Send this buffer.
    Send(u8),
    Nothing,
}

/// The transition function of the held word, a calculation.
const fn held(word: Word, event: HeldEvent) -> (Word, HeldEffect) {
    use HeldEffect::{Nothing, Queue, Send, WriteInto};
    use Word::{Empty, Published, Sealed, SealedEmpty, Taken};
    match (word, event) {
        (Empty, HeldEvent::Write) => (Published(0), WriteInto(0)),
        (Published(0), HeldEvent::Write) => (Published(1), WriteInto(1)),
        (Published(_), HeldEvent::Write) => (Published(0), WriteInto(0)),
        (Empty, HeldEvent::Seal) => (SealedEmpty, Nothing),
        (Published(buffer), HeldEvent::Seal) => (Sealed(buffer), Nothing),
        (Sealed(buffer), HeldEvent::Take) => (Taken, Send(buffer)),
        (SealedEmpty | Sealed(_) | Taken, HeldEvent::Write) => (word, Queue),
        (SealedEmpty | Sealed(_) | Taken, HeldEvent::Seal)
        | (Empty | Published(_) | SealedEmpty | Taken, HeldEvent::Take) => (word, Nothing),
    }
}

impl Word {
    const fn encode(self) -> u8 {
        match self {
            Self::Published(buffer) => buffer,
            Self::Empty => 2,
            Self::Sealed(buffer) => 4 | buffer,
            Self::SealedEmpty => 6,
            Self::Taken => 8,
        }
    }

    const fn decode(word: u8) -> Self {
        match word {
            0 | 1 => Self::Published(word),
            2 => Self::Empty,
            4 | 5 => Self::Sealed(word & 1),
            6 => Self::SealedEmpty,
            _ => Self::Taken,
        }
    }
}

impl Held {
    fn new(length: usize) -> Self {
        Self {
            buffers: std::array::from_fn(|_| (0..length).map(|_| AtomicU8::new(0)).collect()),
            points: Default::default(),
            published: AtomicU8::new(Word::Empty.encode()),
        }
    }

    fn write(&self, bytes: &[u8], prefix: Prefix, next_due: Duration) -> bool {
        self.begin_write(bytes, prefix, next_due)
            .is_some_and(|(previous, next)| self.commit(previous, next))
    }

    /// Write, first half: the frame into the free buffer. The word it saw and the next.
    fn begin_write(&self, bytes: &[u8], prefix: Prefix, next_due: Duration) -> Option<(u8, Word)> {
        let previous = self.published.load(Ordering::Acquire);
        let (next, HeldEffect::WriteInto(index)) = held(Word::decode(previous), HeldEvent::Write)
        else {
            return None;
        };
        let buffer = self.buffers.get(usize::from(index))?;
        self.points.get(usize::from(index))?.write(prefix, next_due);
        for (to, byte) in buffer.iter().zip(bytes) {
            to.store(*byte, Ordering::Relaxed);
        }
        Some((previous, next))
    }

    /// Write, second half: publish it. If T8 sealed in between, the older frame is
    /// sealed and this one goes on the ordinary queue after it, in its gathered box.
    fn commit(&self, previous: u8, next: Word) -> bool {
        self.published
            .compare_exchange(
                previous,
                next.encode(),
                Ordering::Release,
                Ordering::Relaxed,
            )
            .is_ok()
    }

    fn seal(&self) {
        let _ = self
            .published
            .try_update(Ordering::AcqRel, Ordering::Acquire, |word| {
                Some(held(Word::decode(word), HeldEvent::Seal).0.encode())
            });
    }

    /// There is one reader, and it takes the selected frame exactly once.
    fn take(&self, out: &mut [u8]) -> Option<(Prefix, Duration)> {
        let word = Word::decode(self.published.load(Ordering::Acquire));
        let (next, HeldEffect::Send(index)) = held(word, HeldEvent::Take) else {
            return None;
        };
        let buffer = self.buffers.get(usize::from(index))?;
        for (byte, from) in out.iter_mut().zip(buffer) {
            *byte = from.load(Ordering::Relaxed);
        }
        self.published.store(next.encode(), Ordering::Relaxed);
        Some(self.points.get(usize::from(index))?.read())
    }
}

struct HeldFrame {
    latest: Option<Sent>,
    result: rtrb::Consumer<(Outcome, Duration)>,
}

struct HeldReader {
    bytes: Box<[u8]>,
    result: rtrb::Producer<(Outcome, Duration)>,
}

/// Between the tick's end and the output's thread. Atomics only.
struct Shared {
    stop: AtomicBool,
    /// The engine's life: this lane sends only while it runs (T13).
    life: Arc<EngineLife>,
    /// The thread is in its loop: whatever its start-up allocated is done.
    ready: AtomicBool,
    /// Whether the device sends, and whether the recovery worker watches it.
    recovery: Recovery,
    /// All lanes of this output observe the same cutover. Only T9 advances the
    /// number of the serving lane. A future lane holds its boxes until T8.
    cutover: Arc<Machine>,
    number: u64,
    clock: Clock,
    held: Option<Held>,
    receipts: Arc<Receipts>,
    /// The bytes of a frame of this lane.
    length: usize,
    /// The channels at the device that can have a value: those of this lane, and those that only a lane
    /// before it sent.
    reach: usize,
    /// The next frames that send 0 to the channels from `length` to `reach`.
    clears: AtomicU8,
    /// Its stream has a frame, of this lane or of the one before. So its device takes a last frame
    /// before the stream ends for good.
    streams: AtomicBool,
    /// All lanes of this output share it, as they share the cutover.
    last: Arc<LastFrame>,
}

/// What each device of an output takes when its stream ends for good, or `None` for no more
/// frame.
#[expect(
    clippy::disallowed_types,
    reason = "the tick never takes this lock, and an output's thread only after its loop"
)]
type LastFrame = std::sync::Mutex<Option<Box<[u8]>>>;

impl Shared {
    /// The last frame for a device of this lane. During a switch the other lane can have a route
    /// of another length: a channel that the frame does not have is 0. A device that took no
    /// frame gets none, and after a tick failure no output goes dark.
    fn last_frame(&self) -> Option<Box<[u8]>> {
        fence(Ordering::SeqCst);
        if !self.streams.load(Ordering::Acquire) || self.life.get() == Life::TickFailed {
            return None;
        }
        let last = self.last.lock().unwrap_or_else(|e| e.into_inner());
        let bytes = last.as_deref()?.iter().copied();
        Some(bytes.chain(iter::repeat(0)).take(self.lit()).collect())
    }

    /// The channels at the device that are not 0 yet, or that this lane sends.
    fn lit(&self) -> usize {
        if self.clears.load(Ordering::Acquire) > 0 {
            self.reach
        } else {
            self.length
        }
    }

    /// Ends the stream of `device` for good: its output is removed or the engine stops.
    /// Never on the tick thread, and on an output's thread only after its loop. Gives the device back,
    /// or `None` when it unwound.
    fn end(&self, device: Adapter) -> Option<DeviceBox> {
        device.end(self.last_frame().as_deref())
    }
}

/// Only an opener or the free thread joins a lane. The tick keeps its wait-free wake handle.
#[derive(Clone)]
pub(crate) struct Control(Arc<Worker>);

/// What a reroute does with the old lane's device (#546).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum OldDevice {
    /// The new lane sends with it: the stream goes on.
    Reused,
    /// A device of the same kind replaces it, so its stream goes on in the new device.
    Retired,
    /// A device of another kind or address replaces it: it takes the last frame, and its stream ends
    /// before the new lane starts.
    Terminated,
}

impl OldDevice {
    /// The new lane carries the old device's loss, and the tick its counts.
    pub(crate) const fn reused(self) -> bool {
        matches!(self, Self::Reused)
    }
}

type DeviceBox = Box<dyn Device>;

/// A device that unwound is missing for recovery. Keep both allocations with
/// the adapter until the opener or the reclaimer takes ownership of them.
struct Adapter {
    device: DeviceBox,
    unwind: Option<Box<dyn std::any::Any + Send>>,
}

impl Adapter {
    fn new(device: DeviceBox) -> Self {
        Self {
            device,
            unwind: None,
        }
    }

    fn take(&mut self, bytes: &[u8]) -> Outcome {
        if self.unwind.is_some() {
            return Outcome::Failed;
        }
        match catch_unwind(AssertUnwindSafe(|| self.device.take(bytes))) {
            Ok(outcome) => outcome,
            Err(payload) => {
                self.unwind = Some(payload);
                Outcome::Failed
            }
        }
    }

    /// Only called off the output and tick threads.
    fn finish(mut self) -> Option<DeviceBox> {
        if self.unwind.is_some() {
            return None;
        }
        catch_unwind(AssertUnwindSafe(|| self.device.finish_route())).ok()?;
        Some(self.device)
    }

    /// [`Shared::end`] with the last frame. A device can have a queue of one place, so the
    /// frame before it goes out first.
    fn end(self, last: Option<&[u8]>) -> Option<DeviceBox> {
        let mut adapter = self;
        if let Some(last) = last {
            let mut device = adapter.finish()?;
            catch_unwind(AssertUnwindSafe(|| {
                device.wait_ready();
                device.take_last(last);
            }))
            .ok()?;
            adapter = Self::new(device);
        }
        adapter.finish().and_then(terminated)
    }
}

/// The device after its closing frames (#546), or `None` when it unwound in them.
fn terminated(mut device: DeviceBox) -> Option<DeviceBox> {
    catch_unwind(AssertUnwindSafe(|| device.terminate())).ok()?;
    Some(device)
}

// Scratch belongs to the opener. Returning it through join keeps its destruction
// off the output thread, including when stop interrupts a pending transfer.
type Finished = (Devices, Option<HeldReader>);
type Returning = JoinHandle<Finished>;

#[expect(
    clippy::disallowed_types,
    reason = "only the opener and the free thread join an output worker"
)]
struct Worker {
    shared: Arc<Shared>,
    wake: thread::Thread,
    port: std::sync::Mutex<Delivery>,
}

impl Control {
    /// The opener and recovery worker transfer devices through these queues.
    /// The tick and output worker never acquire the port lock. A closed lane takes no device:
    /// its stream ends here, or goes on in the next lane, and then the device sends nothing.
    pub(crate) fn install(&self, device: DeviceBox) {
        let mut delivery = self.0.port.lock().unwrap_or_else(|e| e.into_inner());
        if !self.closed() {
            delivery.install(device);
            return;
        }
        drop(delivery);
        if !self.replaced() {
            drop(self.0.shared.end(Adapter::new(device)));
        }
    }

    /// Gives this lane the device of the lane before it. T8 is the only producer until this lane
    /// is released. Once a stop joins the thread, nobody takes the device: its stream ends here.
    fn reuse(&self, device: DeviceBox) {
        let mut delivery = self.0.port.lock().unwrap_or_else(|e| e.into_inner());
        if delivery.thread.is_some() {
            delivery.install(device);
        } else {
            drop(self.0.shared.end(Adapter::new(device)));
        }
    }

    /// The last frame that each device of this output takes before its stream ends for good, or
    /// `None` for no more frame.
    pub(crate) fn set_last_frame(&self, last: Option<Box<[u8]>>) {
        let mut place = self.0.shared.last.lock().unwrap_or_else(|e| e.into_inner());
        *place = last;
    }

    /// A refused restart or a carried loss registers this lane with the recovery worker.
    pub(crate) fn watch_loss(&self) {
        self.0.shared.recovery.watch();
    }

    pub(crate) fn watch(&self) -> Watch {
        self.0.shared.recovery.get().1
    }

    /// The recovery worker could not be asked: this lane's loss stays.
    pub(crate) fn worker_gone(&self) {
        self.0.shared.recovery.apply(RecoveryEvent::WorkerGone);
    }

    pub(crate) fn needs_open(&self) -> bool {
        let mut delivery = self.0.port.lock().unwrap_or_else(|e| e.into_inner());
        drop(delivery.old.pop());
        !delivery.next.is_full()
            && recovery::opens(self.0.shared.recovery.get().0, delivery.reconnects_itself)
    }

    pub(crate) fn cutover(&self) -> &Machine {
        &self.0.shared.cutover
    }

    pub(crate) fn waits_to_serve(&self) -> bool {
        self.cutover().waiting_for_visibility(self.0.shared.number)
    }

    /// T5: the publisher's wake fence, or the tick applying the switch,
    /// establishes that no more old frames can arrive. The first one wakes it.
    pub(crate) fn publish(&self) {
        if self.cutover().apply(Event::Publish) == Effect::DrainOld {
            self.0.wake.unpark();
        }
    }

    /// T8 runs on the opener. The old worker acknowledges an empty frame queue
    /// by moving its device into the return slot, even when the device is absent.
    /// The old worker stays parked so reclamation happens on the free thread.
    pub(crate) fn finish_handoff(&self, next: &Self, old: OldDevice) -> Option<bool> {
        let stopping = || !self.0.shared.life.get().sends();
        let (mut port, returned) = loop {
            if stopping() {
                return None;
            }
            {
                let mut port = self.0.port.lock().unwrap_or_else(|e| e.into_inner());
                if let Ok(device) = port.returned.pop() {
                    break (port, device);
                }
                // A worker already stopped cannot produce another message.
                if port.thread.as_ref().is_none_or(JoinHandle::is_finished) {
                    break (port, None);
                }
            }
            thread::sleep(Duration::from_millis(1));
        };

        // The lock stays while the device is in hand, so a stop of this lane waits for it.
        let returned = returned.and_then(Adapter::finish);
        let (here, there) = (&self.0.shared.streams, &next.0.shared.streams);
        if old != OldDevice::Terminated {
            there.store(here.load(Ordering::Acquire), Ordering::Release);
            next.0.shared.clears.store(CLEARS, Ordering::Release);
        }
        // With the fence of `last_frame`: a stop is seen here, or the new lane ends the stream.
        fence(Ordering::SeqCst);
        if stopping() {
            if let Some(device) = returned {
                drop(self.0.shared.end(Adapter::new(device)));
            }
            return None;
        }
        // A new kind starts after the old stream ended: a receiver hears the end first.
        let returned = if old == OldDevice::Terminated {
            returned.and_then(|device| self.0.shared.end(Adapter::new(device)))
        } else {
            returned
        };
        here.store(false, Ordering::Release);
        let carried = returned.is_some();
        let reuse = old.reused();
        match returned {
            Some(device) if reuse => next.reuse(device),
            returned => port.retired = returned,
        }
        drop(port);
        let watch = reuse && {
            let (state, watch) = self.0.shared.recovery.get();
            let carry = recovery::carry(state, watch, carried);
            next.0.shared.recovery.set(carry);
            carry.1 == Watch::Watched
        };
        if let Some(held) = &next.0.shared.held {
            held.seal();
        }
        if stopping() || self.cutover().apply(Event::DeviceReturned) != Effect::ReleaseAndAccept {
            return None;
        }
        next.0.wake.unpark();
        Some(watch)
    }

    pub(crate) fn closed(&self) -> bool {
        let shared = &self.0.shared;
        shared.stop.load(Ordering::Acquire)
            || !shared.life.get().sends()
            || matches!(shared.cutover.work(shared.number), Work::Drain | Work::Stop)
    }

    /// Whether another lane carries the stream of this one. A stop of the engine ends the life
    /// before the cutover, so it is no replacement.
    fn replaced(&self) -> bool {
        let shared = &self.0.shared;
        matches!(shared.cutover.work(shared.number), Work::Drain | Work::Stop)
            && shared.life.get().sends()
    }

    /// Retire on the free thread after the last send. The worker can transfer its
    /// device to a concurrent handoff even when reclamation starts first.
    fn stop(&self) {
        self.0.shared.stop.store(true, Ordering::Release);
        self.0.wake.unpark();
        let mut port = self.0.port.lock().unwrap_or_else(|e| e.into_inner());
        let Some(thread) = port.thread.take() else {
            return;
        };
        drop(port.old.pop());
        // Release the delivery lock before joining. The handoff can now drain
        // the adapter even while the free thread reclaims the old worker.
        drop(port);
        if let Ok((mut devices, _scratch)) = thread.join() {
            devices.end(&self.0.shared);
        }
        // While the engine sends, a new lane carries the stream of a retired device,
        // and the opener can still reuse a returned one.
        let stopped = !self.0.shared.life.get().sends();
        let mut port = self.0.port.lock().unwrap_or_else(|e| e.into_inner());
        let retired = port.retired.take().map(Adapter::new);
        let returned = if stopped {
            port.returned.pop()
        } else {
            Ok(None)
        };
        drop(port);
        if stopped {
            for device in [retired, returned.ok().flatten()].into_iter().flatten() {
                drop(self.0.shared.end(device));
            }
        }
    }
}

/// A lane can start before the old device changes hands. Replacements, including a
/// reopened adapter, travel in one direction; displaced devices are freed off thread.
struct Delivery {
    reconnects_itself: bool,
    thread: Option<Returning>,
    next: rtrb::Producer<DeviceBox>,
    old: rtrb::Consumer<Adapter>,
    returned: rtrb::Consumer<Option<Adapter>>,
    /// A replaced device that finished its last write. Freed with the old lane.
    retired: Option<DeviceBox>,
}

impl Delivery {
    fn install(&mut self, device: DeviceBox) {
        let reconnects_itself = device.reconnects_itself();
        if self.next.push(device).is_ok() {
            self.reconnects_itself = reconnects_itself;
        }
    }
}

struct Devices {
    current: Option<Adapter>,
    next: rtrb::Consumer<DeviceBox>,
    old: rtrb::Producer<Adapter>,
    returning: rtrb::Producer<Option<Adapter>>,
    /// A frame of [`Shared::reach`] bytes with 0 after the channels of this lane. Empty when no lane before
    /// it sent more.
    longer: Box<[u8]>,
}

impl Devices {
    /// Only the worker knows when a delivered device actually takes ownership. The recovery
    /// state changes while the device is still in the queue: [`Control::needs_open`] never sees
    /// an empty queue and the state from before, which would open a second device.
    fn receive(&mut self, recovery: &Recovery) {
        if self.old.is_full() || self.next.slots() == 0 {
            return;
        }
        recovery.apply(if self.current.is_some() {
            RecoveryEvent::Replaced
        } else {
            RecoveryEvent::Filled
        });
        if let Ok(device) = self.next.pop()
            && let Some(old) = self.current.replace(Adapter::new(device))
        {
            let _ = self.old.push(old);
        }
    }

    /// Ends the device of a lane that is over, and one that came after its last look.
    fn end(&mut self, shared: &Shared) {
        let left = [self.current.take(), self.next.pop().ok().map(Adapter::new)];
        for device in left.into_iter().flatten() {
            drop(shared.end(device));
        }
    }
}

/// The tick keeps the last accepted lane and its boxes throughout a pending restart.
pub(crate) struct Lane {
    universes: UniverseSet,
    limits: Limits,
    frames: rtrb::Producer<Frame>,
    back: rtrb::Consumer<Frame>,
    spare: [Option<Frame>; BOXES],
    held: Option<HeldFrame>,
    control: Control,
}

/// Rendezvous on the thread preparing an output. Dropping the release end lets it run.
#[cfg(feature = "test-support")]
#[expect(
    clippy::disallowed_types,
    reason = "only the test and the blocking opener rendezvous"
)]
pub(crate) struct StartPause {
    pub reached: std::sync::mpsc::Sender<()>,
    pub release: std::sync::mpsc::Receiver<()>,
}

impl Lane {
    /// Starts `device`'s own thread with real-time priority and boxes sized to the route.
    /// Off the tick thread: it allocates and starts a thread. Returns once
    /// the thread is in its loop. Fails only when the system refuses a thread.
    pub(crate) fn start(
        device: Option<Box<dyn Device>>,
        route: Route,
        clock: Clock,
        engine: &crate::Shared,
        previous: Option<&Control>,
        #[cfg(feature = "test-support")] pause: Option<StartPause>,
    ) -> io::Result<(Self, Control)> {
        #[cfg(feature = "test-support")]
        if let Some(pause) = pause {
            let _ = pause.reached.send(());
            let _ = pause.release.recv();
        }
        let (frames, waiting) = rtrb::RingBuffer::new(BOXES);
        let (done, back) = rtrb::RingBuffer::new(BOXES);
        let before = previous.map_or(0, |old| old.0.shared.lit());
        let reach = before.max(route.length);
        let shared = Arc::new(Shared {
            stop: AtomicBool::new(false),
            life: Arc::clone(&engine.life),
            receipts: engine.waits.lane(),
            ready: AtomicBool::new(false),
            recovery: Recovery::new(if device.is_some() {
                RecoveryState::Healthy
            } else {
                RecoveryState::Missing
            }),
            cutover: previous.map_or_else(
                || Arc::new(Machine::new()),
                |old| Arc::clone(&old.0.shared.cutover),
            ),
            number: previous.map_or(0, |old| old.0.shared.number + 1),
            clock,
            held: previous.map(|_| Held::new(route.length)),
            length: route.length,
            reach,
            clears: AtomicU8::new(0),
            streams: AtomicBool::new(false),
            last: previous.map_or_else(Arc::default, |old| Arc::clone(&old.0.shared.last)),
        });
        let (held, held_reader) = previous.map_or((None, None), |_| {
            let (result, read) = rtrb::RingBuffer::new(1);
            (
                Some(HeldFrame {
                    latest: None,
                    result: read,
                }),
                Some(HeldReader {
                    bytes: vec![0; route.length].into(),
                    result,
                }),
            )
        });
        let (next, receive) = rtrb::RingBuffer::new(1);
        let (retire, old) = rtrb::RingBuffer::new(1);
        let (returning, returned) = rtrb::RingBuffer::new(1);
        let reconnects_itself = device.as_ref().is_some_and(|d| d.reconnects_itself());
        let devices = Devices {
            current: device.map(Adapter::new),
            next: receive,
            old: retire,
            returning,
            longer: vec![0; if reach > route.length { reach } else { 0 }].into(),
        };
        let (thread, _) = rt_thread::spawn(THREAD, {
            let shared = Arc::clone(&shared);
            move |_| {
                let (mut devices, scratch) = run(devices, held_reader, waiting, done, &shared);
                // At a stop of the engine each output ends its own device: a device that does
                // not answer delays no other output.
                if !shared.life.get().sends() {
                    devices.end(&shared);
                }
                (devices, scratch)
            }
        })?;
        while !shared.ready.load(Ordering::Acquire) {
            if thread.is_finished() {
                return Err(io::Error::other("output worker exited during startup"));
            }
            thread::yield_now();
        }
        let spare = std::array::from_fn(|index| {
            Some(Frame {
                index,
                bytes: vec![0; route.length].into_boxed_slice(),
                due: Duration::ZERO,
                next: Duration::ZERO,
                prefix: Prefix::default(),
                sent: None,
            })
        });
        let control = Control(Arc::new(Worker {
            shared,
            wake: thread.thread().clone(),
            port: Delivery {
                reconnects_itself,
                thread: None,
                next,
                old,
                returned,
                retired: None,
            }
            .into(),
        }));
        // Publish the join handle here. This also initializes the platform mutex
        // during setup, before the lane enters service.
        control
            .0
            .port
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .thread = Some(thread);
        let front = control.clone();
        Ok((
            Self {
                universes: route.universes,
                limits: route.limits,
                frames,
                back,
                spare,
                held,
                control,
            },
            front,
        ))
    }

    /// The lane sends as many other universes to the same device. Gives those that it sent, to free them outside.
    pub(crate) fn reuse(&mut self, universes: UniverseSet) -> UniverseSet {
        debug_assert_eq!(universes.count(), self.universes.count());
        std::mem::replace(&mut self.universes, universes)
    }

    pub(crate) fn attach(&self, prefix: Prefix, output: engine_core::Output) {
        self.control.0.shared.receipts.attach(prefix, output);
    }

    pub(crate) fn wake_action(&self) -> Effect {
        self.control.cutover().effect(Event::Wake)
    }

    pub(crate) fn publish_cutoff(&self) {
        self.control.publish();
    }

    pub(crate) fn cutoff(&self) -> bool {
        self.control.cutover().apply(Event::Cutoff) == Effect::SwitchLane
    }

    pub(crate) fn show_new(&self) {
        self.control.cutover().apply(Event::Wake);
    }

    pub(crate) fn stop_cutover(&self) {
        self.control.cutover().stop();
    }

    /// Counts frames of a lane the cutover still treats as visible.
    pub(crate) fn returned(&mut self, mut each: impl FnMut(Sent, Watch)) {
        if self.control.cutover().apply(Event::FrameBack) != Effect::CountOld {
            return;
        }
        let watch = self.control.watch();
        self.back(|sent| each(sent, watch));
    }

    /// Hands `frame`, due at `due`, to the output's thread; the output's next frame is
    /// due at `next`. Never waits, never allocates: copies into a spare box and wakes the
    /// thread (`unpark`, wait-free).
    pub(crate) fn hand<'a>(
        &mut self,
        frame: impl Fn(usize) -> Option<&'a Levels>,
        ends: &Ends,
        test: Option<&Levels>,
        due: Duration,
        next: Duration,
        prefix: Prefix,
    ) -> Hand {
        let Some(mut free) = self.spare.iter_mut().find_map(Option::take) else {
            return Hand::Full;
        };
        match test {
            Some(test) => {
                free.bytes.fill(0);
                for (to, level) in free.bytes.iter_mut().zip(&test.0) {
                    *to = *level;
                }
            }
            None => gather(
                frame,
                &self.universes,
                self.limits.ends(ends),
                &mut free.bytes,
            ),
        }
        let shared = &self.control.0.shared;
        if let (Some(held), Some(receipt)) = (&shared.held, &mut self.held)
            && held.write(&free.bytes, prefix, next)
        {
            shared.receipts.pending(BOXES, prefix);
            let at = shared.clock.now();
            let previous = receipt.latest.replace(Sent {
                due,
                at,
                prefix,
                outcome: Outcome::Dropped,
            });
            self.keep(free);
            return previous.map_or(Hand::Handed, |sent| Hand::Replaced(Sent { at, ..sent }));
        }
        shared.receipts.pending(free.index, prefix);
        free.due = due;
        free.next = next;
        free.prefix = prefix;
        free.sent = None;
        match self.frames.push(free) {
            Ok(()) => {
                shared.clock.handed();
                self.control.0.wake.unpark();
                Hand::Handed
            }
            // Cannot happen: the queue has room for every box.
            Err(rtrb::PushError::Full(free)) => {
                self.keep(free);
                Hand::Full
            }
        }
    }

    /// What came of each frame back from the output's thread since the last call, in the
    /// order they were sent. Their boxes are spare again.
    pub(crate) fn back(&mut self, mut each: impl FnMut(Sent)) {
        if let Some(held) = &mut self.held
            && let Some(sent) = held.latest
        {
            // This receipt precedes every ordinary box. A worker can finish
            // both between two polls, so don't pass a pending held receipt.
            let Ok((outcome, at)) = held.result.pop() else {
                return;
            };
            held.latest = None;
            each(Sent {
                outcome,
                at,
                ..sent
            });
        }
        while let Ok(mut frame) = self.back.pop() {
            if let Some((outcome, at)) = frame.sent.take() {
                each(Sent {
                    outcome,
                    at,
                    due: frame.due,
                    prefix: frame.prefix,
                });
            }
            self.keep(frame);
        }
    }

    /// Keeps a box as spare. There is always a place: there are [`BOXES`] boxes.
    fn keep(&mut self, frame: Frame) {
        if let Some(place) = self.spare.iter_mut().find(|place| place.is_none()) {
            *place = Some(frame);
        }
    }
}

impl Drop for Lane {
    fn drop(&mut self) {
        self.control.stop();
    }
}

/// Parks until the tick wakes the thread, or at most `limit`. Each return is one wake on
/// the engine's clock, which the scorecard counts.
fn wait(clock: &Clock, limit: Option<Duration>) {
    match limit {
        Some(limit) => thread::park_timeout(limit),
        None => thread::park(),
    }
    clock.output_woke();
}

/// The loop of the output's thread, an action: does what [`step`] says until it is stopped,
/// then gives the devices back. Never allocates or frees; the only call outward is `take`.
fn run(
    mut devices: Devices,
    mut held_reader: Option<HeldReader>,
    mut waiting: rtrb::Consumer<Frame>,
    mut done: rtrb::Producer<Frame>,
    shared: &Shared,
) -> Finished {
    let clock = &shared.clock;
    thread::park_timeout(Duration::ZERO); // sets up the park state
    shared.ready.store(true, Ordering::Release);
    let mut next = Duration::ZERO;
    loop {
        let stop = shared.stop.load(Ordering::Acquire) || !shared.life.get().sends();
        // Acquire the phase before counting frames. Publication orders the last
        // old handover before this queue read, including a box behind a write.
        let work = shared.cutover.work(shared.number);
        if !stop
            && matches!(work, Work::Send | Work::Drain)
            && let (Some(held), Some(reader)) = (&shared.held, &mut held_reader)
            && let Some((prefix, next_due)) = held.take(&mut reader.bytes)
        {
            let at = clock.now();
            let outcome = send(&mut devices, shared, &reader.bytes, prefix, next_due);
            let _ = reader.result.push((outcome, at));
            continue;
        }
        let action = step(work, waiting.slots(), stop, clock.now(), next);
        if let Step::Hold { passed_over } | Step::Send { passed_over } = action {
            for _ in 0..passed_over {
                if let Ok(frame) = waiting.pop() {
                    back(&mut done, frame, Outcome::Dropped, clock.now());
                    clock.done();
                }
            }
        }
        match action {
            Step::Return => {
                devices.receive(&shared.recovery);
                let _ = devices.returning.push(devices.current.take());
                // The queues and clock stay alive until reclamation.
                while !shared.stop.load(Ordering::Acquire) {
                    thread::park();
                }
                return (devices, held_reader);
            }
            Step::Stop => {
                devices.receive(&shared.recovery);
                return (devices, held_reader);
            }
            Step::Hold { .. } => wait(clock, None),
            Step::Sleep(time) => wait(clock, Some(time)),
            Step::Look => wait(clock, Some(LOOK)),
            Step::Send { .. } => {
                if let Ok(frame) = waiting.pop() {
                    next = frame.next;
                    let at = clock.now();
                    let outcome = send(&mut devices, shared, &frame.bytes, frame.prefix, next);
                    back(&mut done, frame, outcome, at);
                    clock.done();
                }
            }
        }
    }
}

fn send(
    devices: &mut Devices,
    shared: &Shared,
    bytes: &[u8],
    prefix: Prefix,
    next: Duration,
) -> Outcome {
    devices.receive(&shared.recovery);
    let clears = shared.clears.load(Ordering::Acquire);
    let bytes = match devices.longer.get_mut(..bytes.len()) {
        Some(channels) if clears > 0 => {
            channels.copy_from_slice(bytes);
            &devices.longer
        }
        _ => bytes,
    };
    let outcome = devices
        .current
        .as_mut()
        .map_or(Outcome::Failed, |device| device.take(bytes));
    // The wait ends on return, not at the handoff time used for completed latency.
    // Publish before either the held result or the ordinary box signals completion.
    if outcome == Outcome::Accepted {
        shared.streams.store(true, Ordering::Release);
        (shared.clears).store(clears.saturating_sub(1), Ordering::Release);
        shared.receipts.accepted(prefix, next, shared.clock.now());
    }
    match outcome {
        Outcome::Failed if shared.cutover.apply(Event::SendFailed) == Effect::RecordFailure => {
            shared.recovery.apply(RecoveryEvent::SendFailed);
        }
        Outcome::Accepted
            if shared.recovery.get().0 != RecoveryState::Healthy
                && shared.cutover.apply(Event::AdapterAvailable) == Effect::RecordAvailable =>
        {
            shared.recovery.apply(RecoveryEvent::SendAccepted);
        }
        Outcome::Failed | Outcome::Accepted | Outcome::Dropped => {}
    }
    outcome
}

/// Sends a box back to the tick with what came of its frame. The queue has room for
/// every box, so it is never full.
fn back(done: &mut rtrb::Producer<Frame>, mut frame: Frame, outcome: Outcome, at: Duration) {
    frame.sent = Some((outcome, at));
    let _ = done.push(frame);
}
