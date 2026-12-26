//! The way from a press to a light, as steps of threads. A step is work that no other thread
//! can see half done. Any thread that can take a step may take the next one, so a run is one
//! order of events, and [`crate::search`] goes through all of them.
//!
//! | Thread here | In the product | Its steps are a copy of |
//! |---|---|---|
//! | [`Who::Operator`] | the front, under the publisher lock | `front.rs`: `Sender::push`, `Sender::admit_as` (`Change::Open`), `Sender::stop_outputs` |
//! | [`Who::Tick`] | the tick thread | `tick.rs`: `Ticker::run`, `swap`, `show_returned`, `serve`, `back`; `lane.rs`: `Lane::hand`, `Held::begin_write`, `Held::commit` |
//! | [`Who::Output`] | the thread of a lane | `lane.rs`: `run`, `step`, `send`, `Held::take`, and at a stop `Shared::end`; `dmx_usb_pro.rs`: `DmxUsbPro::take`, `gate` |
//! | [`Who::Port`] | the port thread of a DMX USB Pro | `dmx_usb_pro.rs`: `PortThread::run`, `step`, `finish_turn`, `try_ask`, `write`, `close` |
//! | [`Who::Opener`] | the blocking worker of an output edit | `front/opening.rs`: `Opening::open`, `Handoff::complete`; `front.rs`: `Sender::publish_output`, `handoff`; `lane.rs`: `Control::finish_handoff`, `Control::reuse`, `Shared::end` |
//! | [`Who::Free`] | the free thread, and at the end the thread that drops the engine | `front/opening.rs`: `free`; `lane.rs`: `Control::stop`, `Shared::end`; `dmx_usb_pro.rs`: `finish_route`, `wait_answered`, `drop` |
//! | [`Who::Recovery`] | the recovery worker | `front/opening.rs`: `recover`; `lane.rs`: `Control::needs_open`, `Control::closed`, `Control::install` |
//! | [`Who::Stopper`] | the thread that stops and drops the engine | `front.rs`: `Sender::stop_outputs`; `lib.rs`: `Drop for Engine` |
//! | [`Who::Outside`] | the cable and the driver of the system | none |
//!
//! Not here, with the reason:
//! - The clock: a wait with a time limit can end at any moment, so each order of 2 times is in.
//! - A second device that ends in one run, and a device that does not reconnect itself: each real
//!   one does. So the recovery worker has work only for a lane with no device, and it is asked
//!   only for such a lane. With no device that ends there is none ([`Ends::Never`]).
//! - A device that ended and whose lane goes on. Nobody opens another one until the operator sets
//!   the output again: `recovery::opens` leaves it to a device that reconnects itself. So
//!   [`World::owes`] asks nothing of this lane, and nothing says that its last frame is dark.
//! - Remove output: no step takes the lane away and leaves nothing.
//! - The readings of the operator (health, latency, load): they decide nothing on this path.

use crate::light::Light;
pub use crate::words::{Act, Rule, Seen, Who};
use crate::{
    cutover::{self, Effect, Event, State, Work},
    life::{self, Life, LifeEvent},
    recovery::{self, Event as RecoveryEvent, State as RecoveryState, Watch},
};
use std::hash::{Hash, Hasher};

/// The most lanes that one output has in a run, one after the other.
const LANES: usize = 3;

/// The place of the device that the recovery worker opens. Each other device has the place of
/// the lane that it was opened for.
const REOPENED: u8 = LANES as u8;
const DEVICES: usize = LANES + 1;

/// The light behind a DMX USB Pro, and the light behind a device of another kind.
pub const PRO: usize = 0;
pub const OTHER: usize = 1;

/// A short list with a fixed place, so that a world is a plain value.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub struct Few<T, const N: usize>([Option<T>; N]);

impl<T: Copy, const N: usize> Few<T, N> {
    const NONE: Self = Self([None; N]);

    fn len(&self) -> usize {
        self.iter().count()
    }

    fn push(&mut self, item: T) {
        let place = self.0.iter_mut().find(|place| place.is_none());
        *place.expect("a list with room for each item of a run") = Some(item);
    }

    fn pop(&mut self) -> Option<T> {
        let first = self.0[0].take();
        self.0.rotate_left(1);
        first
    }

    fn iter(&self) -> impl Iterator<Item = T> + '_ {
        self.0.iter().flatten().copied()
    }
}

/// What a run may hold beside presses, losses and changes of route.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum May {
    /// The operator stops the engine.
    Stop,
    /// A change of route goes to a device of another kind.
    OtherKind,
    /// The widget misses the first question after a port opened, as the real one does.
    MissQuestion,
    /// The output is not due at a wake.
    NotDue,
    /// A second output with a device of its own.
    SecondOutput,
    /// The output has no device at the start.
    StartEmpty,
    /// One device ends by a panic in a `take`.
    DeviceEnds,
    /// The search takes no shortcut ([`World::next`]). Slow: only to check the shortcuts.
    NoShortcut,
    /// No shortcut takes a step that a run shows: [`crate::follow`] compares their order.
    KeepOrder,
}

/// How much happens in the runs of one search.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Limits {
    pub presses: u8,
    pub losses: u8,
    pub reroutes: u8,
    may: [bool; 9],
}

impl Limits {
    pub const fn new(presses: u8, losses: u8, reroutes: u8) -> Self {
        Self {
            presses,
            losses,
            reroutes,
            may: [false; 9],
        }
    }

    #[must_use]
    pub const fn with(mut self, may: May) -> Self {
        self.may[may as usize] = true;
        self
    }

    pub const fn may(&self, may: May) -> bool {
        self.may[may as usize]
    }
}

/// A frame at a device. The presses before it say what it shows, so their number is the frame.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub struct Frame {
    pub presses: u8,
    /// The lane that sent it.
    pub lane: u8,
    /// The number of the port that it was accepted for. 0 at a device with no port.
    pub port: u8,
}

/// `cutover::Machine` as a plain value, with the rules of the product.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
struct Cutover {
    state: State,
    serving: u8,
}

impl Cutover {
    fn apply(&mut self, event: Event) -> Effect {
        let (state, serving, effect) = cutover::after(self.state, self.serving.into(), event);
        (self.state, self.serving) = (state, serving as u8);
        effect
    }

    /// T1 and T12: whether a switch may begin.
    fn begins(&mut self) -> bool {
        matches!(self.apply(Event::Begin), Effect::Open | Effect::Wait)
    }

    fn work(self, lane: u8) -> Work {
        cutover::rights(self.state, self.serving.into(), lane.into())
    }

    /// `Machine::waiting_for_visibility`.
    fn hides(self, lane: u8) -> bool {
        lane > self.serving
    }
}

/// What waits for the tick.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum Queued {
    Press,
    /// The first lane of an output (`Brings::Device`).
    First(u8),
    /// The next lane of an output (`Brings::Reroute`).
    Next(u8),
}

/// Where the tick is in a wake. `left`: commands that this wake still has to apply.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum TickAt {
    Waiting,
    Woke,
    Counted { left: u8 },
    Applying { left: u8, action: Effect },
    CuttingOver { left: u8, lane: u8 },
    ReadingAgain { left: u8 },
    Showing { action: Effect },
    ShowingNew,
    Serving { action: Effect },
    PublishingHeld { lane: u8, word: Word },
    ServingSecond,
    Ending,
    Gone,
}

/// `lane::Word`: which frame a held lane keeps.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Word {
    Empty,
    Published(u8),
    SealedEmpty,
    Sealed(u8),
    Taken,
}

#[derive(Clone, Copy)]
enum HeldEvent {
    Write,
    Seal,
    Take,
}

/// `lane::held`.
const fn held(word: Word, event: HeldEvent) -> (Word, Option<u8>) {
    use Word::{Empty, Published, Sealed, SealedEmpty, Taken};
    match (word, event) {
        (Empty, HeldEvent::Write) => (Published(0), Some(0)),
        (Published(buffer), HeldEvent::Write) => (Published(1 - buffer), Some(1 - buffer)),
        (Empty, HeldEvent::Seal) => (SealedEmpty, None),
        (Published(buffer), HeldEvent::Seal) => (Sealed(buffer), None),
        (Sealed(buffer), HeldEvent::Take) => (Taken, Some(buffer)),
        (SealedEmpty | Sealed(_) | Taken, HeldEvent::Write | HeldEvent::Seal)
        | (Empty | Published(_) | SealedEmpty | Taken, HeldEvent::Take) => (word, None),
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
struct Held {
    word: Word,
    buffers: [u8; 2],
}

/// Where the thread of a lane is. `held`: its frame came from the held buffers, not from a box.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum LaneAt {
    Looking,
    /// Saw no stop. The read of its duty and the look into its queue are one step: a duty
    /// that is old by then only sends the thread round once more.
    Acting,
    Offering {
        presses: u8,
        held: bool,
    },
    AtTheGate {
        presses: u8,
        held: bool,
    },
    /// `port`: the number of the port that said at the gate that it has the settings.
    Queuing {
        presses: u8,
        held: bool,
        port: u8,
    },
    /// Sleeps. A sleep with a time limit is no step until the thread finds something to do.
    Sleeping {
        timed: bool,
    },
    GaveBack,
    /// The engine stopped, and the thread ends its device.
    Ending(End),
    Ended,
    Freed,
}

/// Where a thread is that ends a device for good: `Shared::end`, then the drop of the device.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
struct End {
    device: u8,
    /// The lane that ends it.
    lane: u8,
    at: EndAt,
}

/// `last`: it takes a last frame, and that one is not out yet.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum EndAt {
    Finishing { asked: bool, last: bool },
    WaitingForAnswer,
    AtTheGate,
    Queuing { port: u8 },
    Dropping { asked: bool },
}

/// Where the join handle of a lane is: in its place, or with the thread that joins it.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum Handle {
    Here,
    Taken,
}

/// `Recovery` of a lane, without the mark that only the operator reads.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
struct Recovery(RecoveryState);

impl Hash for Recovery {
    fn hash<H: Hasher>(&self, hasher: &mut H) {
        (self.0 as u8).hash(hasher);
    }
}

impl Recovery {
    const HEALTHY: Self = Self(RecoveryState::Healthy);
    const MISSING: Self = Self(RecoveryState::Missing);

    fn apply(&mut self, event: RecoveryEvent) {
        self.0 = recovery::next(self.0, event);
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
struct Lane {
    at: LaneAt,
    stop: bool,
    /// The wake token of the thread. Only a held lane sleeps with no time limit and needs it.
    token: bool,
    handle: Handle,
    held: Option<Held>,
    /// The newest frame that waits. The thread never takes an older one.
    waiting: Option<u8>,
    /// A box is on its way back to the tick.
    back: bool,
    device: Option<u8>,
    /// Delivered by the opener, not taken by the thread yet.
    next: Option<u8>,
    /// Given back at the end of the route, not fetched by the opener yet.
    returned: Option<Option<u8>>,
    /// The device that a device of the new lane replaced.
    retired: Option<u8>,
    recovery: Recovery,
}

impl Lane {
    /// `Lane::start`.
    fn start(device: Option<u8>, first: bool) -> Self {
        Self {
            at: LaneAt::Looking,
            stop: false,
            token: false,
            handle: Handle::Here,
            held: (!first).then_some(Held {
                word: Word::Empty,
                buffers: [0; 2],
            }),
            waiting: None,
            back: false,
            device,
            next: None,
            returned: None,
            retired: None,
            recovery: if device.is_some() {
                Recovery::HEALTHY
            } else {
                Recovery::MISSING
            },
        }
    }

    fn in_hand(&self) -> Option<bool> {
        match self.at {
            LaneAt::Offering { held, .. }
            | LaneAt::AtTheGate { held, .. }
            | LaneAt::Queuing { held, .. } => Some(held),
            LaneAt::Looking
            | LaneAt::Acting
            | LaneAt::Sleeping { .. }
            | LaneAt::GaveBack
            | LaneAt::Ending(_)
            | LaneAt::Ended
            | LaneAt::Freed => None,
        }
    }

    /// Whether the tick can find no spare box. The search does not count the 3 boxes: with
    /// one box away it tries both. So it has more runs than the engine, and never fewer.
    fn lacks_box(&self) -> bool {
        self.waiting.is_some() || self.back || self.in_hand() == Some(false)
    }

    fn unpark(&mut self) {
        self.token = self.held.is_some();
    }

    /// The frame in hand is done: its box, if it has one, goes back to the tick.
    fn done(&mut self, held: bool) {
        self.back |= !held;
        self.at = LaneAt::Looking;
    }

    /// `Devices::receive`.
    fn receive(&mut self) {
        if let Some(device) = self.next.take() {
            self.recovery.apply(RecoveryEvent::Filled);
            self.device = Some(device);
        }
    }

    /// `Lane::back`: with no receipt of the held frame yet, the tick takes no box.
    fn collects(&self) -> bool {
        let pending = self.held.is_some_and(|kept| match kept.word {
            Word::Published(_) | Word::Sealed(_) => true,
            Word::Empty | Word::SealedEmpty | Word::Taken => false,
        });
        !pending && self.in_hand() != Some(true)
    }
}

/// The port of a DMX USB Pro.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum Port {
    /// Not found yet or lost: `take` fails.
    None,
    Open,
    /// Open, but nothing behind it takes a byte. The system did not say so yet: it can take
    /// the bytes of one more frame.
    Dying,
    /// As before, and the next write fails.
    Dead,
}

/// `dmx_usb_pro::Ask`, with the time between a question and its answer.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum Ask {
    Try(u8),
    Waits(u8),
    Read,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum PortAt {
    Running,
    Finishing,
    Writing {
        frame: Frame,
        finishing: bool,
    },
    /// The answer is here and the queue is empty. The settings are not stored yet.
    Answered,
    Closed,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
struct Pro {
    at: PortAt,
    port: Port,
    ask: Ask,
    finish: bool,
    stop: bool,
    queue: Option<Frame>,
    /// How many ports it found so far. Each message carries this number.
    number: u8,
}

impl Pro {
    /// The rule that breaks when what waits here is thrown away now. With no answer yet, it
    /// was accepted on the port before, as a frame with the number of another port was.
    fn throws_away(&self) -> Option<Rule> {
        (self.port == Port::Open
            && self.ask == Ask::Read
            && self.queue.is_some_and(|frame| self.is_for_now(frame)))
        .then_some(Rule::AcceptedArrives)
    }

    /// Whether the frame was accepted for the port of now.
    fn is_for_now(&self, frame: Frame) -> bool {
        frame.port == self.number
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum Device {
    None,
    Pro(Pro),
    /// It sends inside `take`, with no thread between.
    Other,
}

/// Where the opener is. `lane`: the new one.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum OpenerAt {
    Idle,
    WaitingToBegin,
    Opening,
    Publishing {
        lane: Option<u8>,
    },
    ReadingWake {
        lane: u8,
    },
    WaitingForWake {
        lane: u8,
        over: bool,
    },
    PublishingSwitch {
        lane: u8,
    },
    WaitingForDevice {
        lane: u8,
    },
    Finishing {
        lane: u8,
        device: u8,
        asked: bool,
    },
    /// The route ended. The old lane is locked since the device was in hand.
    Finished {
        lane: u8,
        device: Option<u8>,
    },
    /// The new lane knows whether the stream has a frame.
    LooksForStop {
        lane: u8,
        device: Option<u8>,
    },
    Installing {
        lane: u8,
        device: Option<u8>,
    },
    /// The device ended by a panic: its route does not end, it goes.
    Dropping {
        lane: u8,
        end: End,
    },
    /// The engine stopped, or no lane takes the device any more.
    Ending(End),
    Sealing {
        lane: u8,
    },
    Releasing {
        lane: u8,
    },
    Waking {
        lane: u8,
    },
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
struct Opener {
    at: OpenerAt,
    previous: Option<u8>,
    other: bool,
    old: Old,
}

/// `lane::OldDevice`.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum Old {
    Reused,
    Retired,
    Terminated,
}

/// Where the thread is that ends lanes and frees devices.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum FreeAt {
    Idle,
    TakingHandle { lane: u8 },
    Joining { lane: u8 },
    Ending(End),
    Rest { lane: u8 },
}

/// Whether a device ends in this run, and which one did.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum Ends {
    Never,
    Can,
    Did(u8),
}

/// `opening::Recovery`: the lane that wants a device, and whether of the other kind.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
struct Request {
    lane: u8,
    other: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum WorkerAt {
    Idle,
    Opening(Request),
    /// It has a device in hand, and looks again.
    Opened(Request),
    /// It has the lock of the lane, which is not closed.
    Installing {
        lane: u8,
    },
    /// Nobody wants the device any more.
    Ending(End),
}

/// The recovery worker.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
struct Worker {
    at: WorkerAt,
    /// Sent to it, not heard yet.
    request: Option<Request>,
    pending: Option<Request>,
    /// The system refused it a device. This happens once: a system that refuses each time gives
    /// no light.
    refused: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum StopAt {
    Running,
    LifeStopped,
    OutputsStopped,
    WaitingForTick,
    Freeing,
    Ended,
}

/// One moment of a run.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub struct World {
    /// Presses so far. Press 1, 3 and so on turn Blackout on, press 2, 4 and so on release it.
    /// A press that leaves Blackout as it is takes the same way, so it adds no order.
    presses: u8,
    fifo: Few<Queued, 5>,
    tick: TickAt,
    applied: u8,
    life: Life,
    cutover: Cutover,
    installed: Option<u8>,
    switching: Option<u8>,
    lanes: [Option<Lane>; LANES],
    /// Whether the stream of lane `n` has a frame.
    streams: [bool; LANES],
    /// The device that lane `n` opened has the number `n`, then [`REOPENED`].
    devices: [Device; DEVICES],
    ends: Ends,
    worker: Worker,
    lights: [Light; 2],
    /// The lane of the last frame that each light took.
    sender: [Option<u8>; 2],
    /// The newest frame that a device was offered.
    offered: u8,
    opener: Opener,
    /// The newest lane that the front knows, and whether its device is of the other kind.
    known: Option<u8>,
    other: bool,
    free: FreeAt,
    retired: Few<u8, LANES>,
    stop: StopAt,
    /// The second output: the newest frame that waits for its thread, and the last one it took.
    second: [u8; 2],
    losses: u8,
    reroutes: u8,
}

/// A step that a thread can take now, and the world after it.
pub struct Next {
    pub who: Who,
    pub act: Act,
    pub world: World,
    pub broken: Option<Rule>,
}

type Out<'a> = &'a mut Vec<Next>;

fn say(out: Out<'_>, who: Who, act: Act, world: World) {
    breaks(out, who, act, world, None);
}

/// A step that can break a rule.
fn breaks(out: Out<'_>, who: Who, act: Act, world: World, broken: Option<Rule>) {
    out.push(Next {
        who,
        act,
        world,
        broken,
    });
}

impl World {
    pub fn first(limits: &Limits) -> Self {
        let mut world = Self {
            presses: 0,
            fifo: Few::NONE,
            tick: TickAt::Waiting,
            applied: 0,
            life: Life::Running,
            cutover: Cutover {
                state: State::Serving,
                serving: 0,
            },
            installed: None,
            switching: None,
            lanes: [None; LANES],
            streams: [false; LANES],
            devices: [Device::None; DEVICES],
            ends: if limits.may(May::DeviceEnds) {
                Ends::Can
            } else {
                Ends::Never
            },
            worker: Worker {
                at: WorkerAt::Idle,
                request: None,
                pending: None,
                refused: false,
            },
            lights: [Light::NEW; 2],
            sender: [None; 2],
            offered: 0,
            opener: Opener {
                at: OpenerAt::Idle,
                previous: None,
                other: false,
                old: Old::Terminated,
            },
            known: None,
            other: false,
            free: FreeAt::Idle,
            retired: Few::NONE,
            stop: StopAt::Running,
            second: [0; 2],
            losses: limits.losses,
            reroutes: limits.reroutes,
        };
        if !limits.may(May::StartEmpty) {
            world.devices[0] = world.open_pro();
            // A search with no loss starts when the widget has answered: the way to there is
            // the same as after a return, and the searches with a loss go through it.
            if limits.losses == 0
                && let Some(pro) = world.pro(0)
            {
                pro.ask = Ask::Read;
            }
            world.lanes[0] = Some(Lane::start(Some(0), true));
            world.installed = Some(0);
            world.known = Some(0);
        }
        world
    }

    fn sends(&self) -> bool {
        self.life.sends()
    }

    fn lane(&mut self, lane: u8) -> &mut Lane {
        self.lanes[usize::from(lane)]
            .as_mut()
            .expect("a lane that was started")
    }

    fn pro(&mut self, device: u8) -> Option<&mut Pro> {
        match &mut self.devices[usize::from(device)] {
            Device::Pro(pro) => Some(pro),
            Device::None | Device::Other => None,
        }
    }

    /// One program opens the port of an adapter at a time.
    fn port_is_free(&self) -> bool {
        !self
            .devices
            .iter()
            .any(|device| matches!(device, Device::Pro(pro) if pro.port != Port::None))
    }

    /// `DmxUsbPro::open`.
    fn open_pro(&self) -> Device {
        let found = self.lights[PRO].plugged && self.port_is_free();
        Device::Pro(Pro {
            at: PortAt::Running,
            port: if found { Port::Open } else { Port::None },
            ask: Ask::Try(1),
            finish: false,
            stop: false,
            queue: None,
            number: 1,
        })
    }

    /// Whether a widget can still answer in this run: then what it was offered before counts.
    fn can_return(&self) -> bool {
        self.cable_moves() || self.ends != Ends::Never
    }

    /// Whether a cable or a port can still change in this run, beside a new device.
    fn cable_moves(&self) -> bool {
        let away = |device: &Device| matches!(device, Device::Pro(pro) if pro.port != Port::Open || pro.ask != Ask::Read);
        self.losses > 0 || !self.lights[PRO].plugged || self.devices.iter().any(away)
    }

    /// Whether this device ended by a panic (`Adapter::unwind`).
    fn ended(&self, device: u8) -> bool {
        self.ends == Ends::Did(device)
    }

    /// What `send` tells the recovery of a lane. Only the worker reads it here.
    fn sent(&mut self, lane: u8, event: RecoveryEvent) {
        let told = if event == RecoveryEvent::SendFailed {
            Event::SendFailed
        } else {
            Event::AdapterAvailable
        };
        if self.ends != Ends::Never
            && matches!(
                self.cutover.apply(told),
                Effect::RecordFailure | Effect::RecordAvailable
            )
        {
            self.lane(lane).recovery.apply(event);
        }
    }

    /// `Control::closed`.
    fn closed(&self, lane: u8) -> bool {
        self.lanes[usize::from(lane)].is_none_or(|lane| lane.stop)
            || !self.sends()
            || matches!(self.cutover.work(lane), Work::Drain | Work::Stop)
    }

    /// `Control::needs_open`.
    fn needs_open(&self, lane: u8) -> bool {
        self.lanes[usize::from(lane)]
            .is_some_and(|lane| lane.next.is_none() && recovery::opens(lane.recovery.0, true))
    }

    /// A lane with no device asks the worker for one (`Retry::send`).
    fn asks(&mut self, lane: u8, other: bool) {
        if self.lane(lane).recovery == Recovery::MISSING {
            self.worker.request = Some(Request { lane, other });
        }
    }

    /// A light takes a whole frame.
    fn take(&mut self, light: usize, frame: Frame) -> Option<Rule> {
        let after = self.sender[light].is_some_and(|last| frame.lane < last);
        self.sender[light] = Some(frame.lane);
        self.lights[light]
            .takes(frame.presses, self.presses)
            .or(after.then_some(Rule::OneLane))
    }

    /// Each step that a thread can take now. The answer is whether a shortcut left some out.
    pub fn next(&self, limits: &Limits, out: Out<'_>) -> bool {
        self.operator(limits, out);
        self.outside(out);
        self.tick(limits, out);
        for lane in 0..LANES as u8 {
            self.output(lane, out);
        }
        for device in 0..DEVICES as u8 {
            self.port(device, limits, out);
        }
        self.opener(out);
        self.free(out);
        self.recovery(out);
        self.stopper(out);
        if self.second[0] != self.second[1] {
            let mut next = *self;
            next.second[1] = next.second[0];
            say(out, Who::Second, Act::SecondTakes, next);
        }
        // When no step of another thread, now or later, can disturb the steps that one thread
        // can take, they go first alone: each other order ends in the same worlds.
        if limits.may(May::NoShortcut) {
            return false;
        }
        let alone = out.iter().map(|next| next.who).find(|who| {
            let mut own = out.iter().filter(|next| next.who == *who);
            own.all(|next| next.broken.is_none() && self.alone(limits, next))
        });
        if let Some(who) = alone {
            out.retain(|next| next.who == who);
        }
        alone.is_some()
    }

    /// Whether a step touches only what no other thread reads or changes from here on.
    fn alone(&self, limits: &Limits, next: &Next) -> bool {
        let act = next.act;
        if limits.may(May::KeepOrder) && act.seen().is_some() {
            return false;
        }
        let never_stops = !limits.may(May::Stop);
        // The outputs are stopped for good: no press comes, no lane sends, no edit gets in.
        let stopped = !matches!(self.stop, StopAt::Running | StopAt::LifeStopped);
        // No opener reads the wakes of the tick any more.
        let no_edit = self.opener.at == OpenerAt::Idle && self.reroutes == 0;
        // The cutover stays as it is.
        let steady = never_stops
            && no_edit
            && self.cutover.state == State::Serving
            && self.fifo.iter().all(|queued| queued == Queued::Press);
        // The recovery worker has no lane, now or later.
        let no_worker = self.ends == Ends::Never;
        // The cable stays as it is.
        let calm = !self.cable_moves();
        match next.who {
            Who::Tick => {
                // The count of applied presses is the tick's own. The front only adds to the queue.
                act == Act::AppliesPress
                    || act == Act::ServesSecond && !limits.may(May::SecondOutput)
                    || act == Act::Wakes && never_stops && no_edit
                    || act == Act::WakeEnds && no_edit
                    || act == Act::ReadsActions && (steady || stopped)
                    || matches!(act, Act::CountsCommands | Act::ServesNothing) && stopped
            }
            Who::Output(lane) => {
                let lane = self.lanes[usize::from(lane)];
                let gave_back = lane.is_some_and(|lane| lane.at == LaneAt::GaveBack);
                let fetched = !matches!(self.opener.at, OpenerAt::WaitingForDevice { .. });
                // Only the free thread stops a lane while the engine sends, and then the thread
                // of the lane has nothing left to do.
                act == Act::Looks && (never_stops || stopped)
                    || act == Act::Ends && (gave_back || !self.sends() && no_worker) && fetched
                    || matches!(act, Act::Shows(Seen::Offered(_)))
                        && never_stops
                        && calm
                        && no_worker
            }
            // The light has the frame. The rules are strictest with the presses of now.
            Who::Port(_) => {
                matches!(act, Act::Shows(Seen::Took { .. }) | Act::HearsFinish) && calm
                    || matches!(act, Act::Asks { .. }) && self.losses == 0
            }
            Who::Opener => {
                let shown = !self
                    .opener
                    .previous
                    .is_some_and(|lane| self.cutover.hides(lane));
                let kept = self.opener.other
                    || self.opener.previous.is_some() && self.other == self.opener.other;
                // Preparing gives each thread what Serving gives it, so a refusal disturbs nobody.
                let own = matches!(
                    act,
                    Act::SeesWakeEnd
                        | Act::GetsDevice
                        | Act::RouteEnds
                        | Act::CarriesStream
                        | Act::SeesNoStop
                        | Act::Installs
                        | Act::RefusesEdit
                );
                // Nobody knows a new lane before it is queued. A new port is another matter.
                let opens = matches!(act, Act::StartsLane { .. } | Act::OpensNothing);
                never_stops && (own || act == Act::BeginsSwitch && shown || opens && kept)
            }
            Who::Free => {
                let lane = match (act, self.free) {
                    (Act::StopsLane { lane }, _) => Some(lane),
                    (_, FreeAt::TakingHandle { lane } | FreeAt::Joining { lane }) => Some(lane),
                    _ => None,
                };
                let over = matches!(act, Act::FreesLane { .. }) && next.world.free == FreeAt::Idle;
                never_stops && (over || lane.is_some_and(|lane| !self.uses(lane)))
            }
            Who::Operator | Who::Outside | Who::Stopper | Who::Second | Who::Recovery => false,
        }
    }

    /// What a person can see of this world, and what the operator did.
    pub fn view(&self) -> impl std::hash::Hash + use<> {
        (
            self.presses,
            self.lights,
            self.sender,
            self.stop,
            self.second[1],
            self.known,
            self.other,
        )
    }

    /// The operator and the front. The publisher lock makes each edit one step.
    fn operator(&self, limits: &Limits, out: Out<'_>) {
        if self.stop != StopAt::Running {
            return;
        }
        let who = Who::Operator;
        if self.presses < limits.presses {
            let mut next = *self;
            next.presses += 1;
            next.fifo.push(Queued::Press);
            say(out, who, Act::Shows(Seen::Pressed(next.presses)), next);
        }
        let hidden = self.known.is_some_and(|lane| self.cutover.hides(lane));
        if self.reroutes > 0
            && self.opener.at == OpenerAt::Idle
            && (!hidden || self.cutover.state == State::Returned)
        {
            for other in [false, true] {
                let mut next = *self;
                next.reroutes -= 1;
                next.opener = Opener {
                    at: OpenerAt::WaitingToBegin,
                    previous: self.known,
                    other,
                    old: Old::Terminated,
                };
                let begun = self.known.is_none() || next.cutover.begins();
                if begun && (!other || limits.may(May::OtherKind)) {
                    say(out, who, Act::Shows(Seen::SetOutput { other }), next);
                }
            }
        }
        if limits.may(May::Stop) {
            let mut next = *self;
            next.life = life::next(self.life, LifeEvent::StopOutputs);
            next.stop = StopAt::LifeStopped;
            next.lights.iter_mut().for_each(Light::stops);
            say(out, who, Act::Shows(Seen::Stopped), next);
        }
    }

    /// The cable and the driver. Nothing says that a lost adapter comes back.
    fn outside(&self, out: Out<'_>) {
        let mut next = *self;
        if !self.lights[PRO].plugged {
            next.lights[PRO].plugged = true;
            say(out, Who::Outside, Act::Shows(Seen::Plugged), next);
            return;
        }
        if self.losses == 0 {
            return;
        }
        next.losses -= 1;
        for device in &mut next.devices {
            if let Device::Pro(pro) = device
                && pro.port == Port::Open
            {
                pro.port = Port::Dying;
            }
        }
        if next.devices != self.devices {
            // A device that takes no byte is not there: it does not hold up a stop.
            let mut stalled = next;
            stalled.lights[PRO].leaves();
            say(out, Who::Outside, Act::Stalls, stalled);
        }
        next.lights[PRO].unplug();
        say(out, Who::Outside, Act::Shows(Seen::Unplugged), next);
    }

    fn tick(&self, limits: &Limits, out: Out<'_>) {
        let who = Who::Tick;
        let mut next = *self;
        match self.tick {
            TickAt::Gone => {}
            TickAt::Waiting if self.life.over() => {
                next.tick = TickAt::Gone;
                say(out, who, Act::TickEnds, next);
            }
            TickAt::Waiting => {
                next.tick = TickAt::Woke;
                say(out, who, Act::Wakes, next);
            }
            TickAt::Woke => {
                next.tick = TickAt::Counted {
                    left: self.fifo.len() as u8,
                };
                say(out, who, Act::CountsCommands, next);
            }
            TickAt::Counted { left } | TickAt::ReadingAgain { left } => {
                next.tick = TickAt::Applying {
                    left,
                    action: self.action(),
                };
                say(out, who, Act::ReadsActions, next);
            }
            TickAt::Applying { left: 0, action } => {
                next.tick = TickAt::Showing { action };
                if let Some(lane) = self.installed
                    && self.cutover.state != State::Stopped
                    && next.lane(lane).collects()
                {
                    next.lane(lane).back = false;
                }
                say(out, who, Act::CollectsBoxes, next);
            }
            TickAt::Applying { left, action } => {
                let left = left - 1;
                next.tick = TickAt::Applying { left, action };
                let act = match next.fifo.pop() {
                    Some(Queued::First(lane)) => {
                        next.installed = Some(lane);
                        next.tick = TickAt::ReadingAgain { left };
                        Act::AppliesLane
                    }
                    Some(Queued::Next(lane)) => {
                        if next.cutover.apply(Event::Publish) == Effect::DrainOld
                            && let Some(old) = self.installed
                        {
                            next.lane(old).unpark();
                        }
                        next.tick = TickAt::CuttingOver { left, lane };
                        Act::AppliesLane
                    }
                    Some(Queued::Press) | None => {
                        next.applied += 1;
                        Act::AppliesPress
                    }
                };
                say(out, who, act, next);
            }
            TickAt::CuttingOver { left, lane } => {
                if next.cutover.apply(Event::Cutoff) == Effect::SwitchLane {
                    next.switching = Some(lane);
                } else {
                    next.retired.push(lane);
                }
                next.tick = TickAt::ReadingAgain { left };
                say(out, who, Act::CutsOver, next);
            }
            TickAt::Showing { action } => {
                if action == Effect::ShowNew
                    && let Some(new) = next.switching.take()
                {
                    if let Some(old) = next.installed.replace(new) {
                        next.retired.push(old);
                    }
                    next.tick = TickAt::ShowingNew;
                    say(out, who, Act::RetiresOldLane, next);
                } else {
                    next.serve(action, limits, out);
                }
            }
            TickAt::ShowingNew => {
                next.cutover.apply(Event::Wake);
                next.tick = TickAt::Serving {
                    action: Effect::ShowNew,
                };
                say(out, who, Act::ShowsNewLane, next);
            }
            TickAt::Serving { action } => self.serve(action, limits, out),
            TickAt::PublishingHeld { lane, word } => {
                next.tick = TickAt::ServingSecond;
                let kept = next.lane(lane).held.as_mut().expect("a held lane");
                if held(kept.word, HeldEvent::Write).0 == word {
                    kept.word = word;
                    say(
                        out,
                        who,
                        Act::PublishesHeld {
                            presses: self.applied,
                        },
                        next,
                    );
                } else {
                    next.hand(lane, out);
                }
            }
            TickAt::ServingSecond => {
                if limits.may(May::SecondOutput) && self.sends() {
                    next.second[0] = self.applied;
                }
                next.tick = TickAt::Ending;
                say(out, who, Act::ServesSecond, next);
            }
            TickAt::Ending => {
                if let OpenerAt::WaitingForWake { over, .. } = &mut next.opener.at {
                    *over = true;
                }
                next.tick = TickAt::Waiting;
                say(out, who, Act::WakeEnds, next);
            }
        }
    }

    /// `Lane::wake_action`.
    fn action(&self) -> Effect {
        let mut cutover = self.cutover;
        self.installed
            .map_or(Effect::Nothing, |_| cutover.apply(Event::Wake))
    }

    /// `Ticker::serve`, then `Lane::hand`.
    fn serve(mut self, action: Effect, limits: &Limits, out: Out<'_>) {
        let who = Who::Tick;
        self.tick = TickAt::ServingSecond;
        if limits.may(May::NotDue) {
            say(out, who, Act::ServesNothing, self);
        }
        let lane = if action == Effect::SendNew {
            self.switching
        } else {
            self.installed.filter(|_| action != Effect::Nothing)
        };
        let Some(lane) = lane.filter(|_| self.sends()) else {
            say(out, who, Act::ServesNothing, self);
            return;
        };
        let presses = self.applied;
        let to = self.lane(lane);
        if to.lacks_box() {
            say(out, who, Act::HasNoBox { presses }, self);
        }
        let to = self.lane(lane);
        if let Some(kept) = &mut to.held
            && let (word, Some(buffer)) = held(kept.word, HeldEvent::Write)
        {
            kept.buffers[usize::from(buffer)] = presses;
            self.tick = TickAt::PublishingHeld { lane, word };
            say(out, who, Act::WritesHeld { presses }, self);
            return;
        }
        self.hand(lane, out);
    }

    fn hand(mut self, lane: u8, out: Out<'_>) {
        let presses = self.applied;
        let to = self.lane(lane);
        to.back |= to.waiting.is_some();
        to.waiting = Some(presses);
        to.unpark();
        say(out, Who::Tick, Act::Hands { presses, lane }, self);
    }

    fn output(&self, number: u8, out: Out<'_>) {
        let Some(lane) = self.lanes[usize::from(number)] else {
            return;
        };
        let who = Who::Output(number);
        let mut next = *self;
        let me = next.lane(number);
        let stop = lane.stop || !self.sends();
        match lane.at {
            LaneAt::Ended | LaneAt::Freed => {}
            LaneAt::Looking if stop => {
                next.leaves_loop(number);
                say(out, who, Act::Ends, next);
            }
            LaneAt::Looking => {
                me.at = LaneAt::Acting;
                say(out, who, Act::Looks, next);
            }
            LaneAt::Acting => {
                let duty = self.cutover.work(number);
                if matches!(duty, Work::Send | Work::Drain)
                    && let Some(kept) = &mut me.held
                    && let (word, Some(buffer)) = held(kept.word, HeldEvent::Take)
                {
                    kept.word = word;
                    let presses = kept.buffers[usize::from(buffer)];
                    me.at = LaneAt::Offering {
                        presses,
                        held: true,
                    };
                    say(out, who, Act::TakesFrame { presses }, next);
                    return;
                }
                let act = match duty {
                    Work::Stop => {
                        next.leaves_loop(number);
                        Act::Ends
                    }
                    Work::Hold => {
                        me.at = LaneAt::Sleeping { timed: false };
                        Act::Sleeps
                    }
                    Work::Send | Work::Drain => match (me.waiting.take(), duty) {
                        (Some(presses), _) => {
                            me.at = LaneAt::Offering {
                                presses,
                                held: false,
                            };
                            Act::TakesFrame { presses }
                        }
                        (None, Work::Drain) => {
                            me.receive();
                            me.returned = Some(me.device.take());
                            me.at = LaneAt::GaveBack;
                            Act::GivesBack
                        }
                        (None, Work::Send | Work::Hold | Work::Stop) => {
                            me.at = LaneAt::Sleeping { timed: true };
                            Act::Sleeps
                        }
                    },
                };
                say(out, who, act, next);
            }
            LaneAt::Sleeping { timed } => {
                let news =
                    stop || lane.waiting.is_some() || self.cutover.work(number) != Work::Send;
                if lane.token || timed && news {
                    me.token = false;
                    me.at = LaneAt::Looking;
                    say(out, who, Act::WakesUp, next);
                }
            }
            // The state says that the lane has a device before the queue is empty: else the
            // worker sees neither and opens a second one.
            LaneAt::Offering { .. }
                if lane.next.is_some() && lane.recovery == Recovery::MISSING =>
            {
                me.recovery.apply(RecoveryEvent::Filled);
                say(out, who, Act::SaysFilled, next);
            }
            LaneAt::Offering { held, .. }
                if lane.device.is_some_and(|device| self.ended(device)) =>
            {
                me.done(held);
                next.sent(number, RecoveryEvent::SendFailed);
                say(out, who, Act::DeviceFails, next);
            }
            LaneAt::Offering { presses, held } => {
                me.receive();
                me.at = LaneAt::AtTheGate { presses, held };
                if let Some(device) = me.device {
                    if self.can_return() {
                        next.offered = next.offered.max(presses);
                    }
                    let others = self
                        .lanes
                        .iter()
                        .flatten()
                        .filter(|other| other.device == Some(device));
                    let shared = others.count() > usize::from(lane.device == Some(device));
                    let act = Act::Shows(Seen::Offered(presses));
                    breaks(out, who, act, next, shared.then_some(Rule::OneLane));
                } else {
                    me.done(held);
                    next.sent(number, RecoveryEvent::SendFailed);
                    say(out, who, Act::HasNoDevice, next);
                }
            }
            LaneAt::AtTheGate { presses, held } => {
                let device = lane.device.map(|device| self.devices[usize::from(device)]);
                if self.ends == Ends::Can
                    && let Some(device) = lane.device
                {
                    let mut ended = *self;
                    ended.ends = Ends::Did(device);
                    ended.lane(number).done(held);
                    ended.sent(number, RecoveryEvent::SendFailed);
                    let other = self.devices[usize::from(device)] == Device::Other;
                    ended.lights[if other { OTHER } else { PRO }].leaves();
                    say(out, who, Act::Shows(Seen::DeviceEnds), ended);
                }
                match device {
                    Some(Device::Pro(pro)) => {
                        let act = if pro.port == Port::None {
                            me.done(held);
                            next.sent(number, RecoveryEvent::SendFailed);
                            Act::DeviceFails
                        } else if pro.ask != Ask::Read || pro.finish || pro.queue.is_some() {
                            me.done(held);
                            Act::DeviceDrops
                        } else {
                            me.at = LaneAt::Queuing {
                                presses,
                                held,
                                port: pro.number,
                            };
                            Act::PassesGate
                        };
                        say(out, who, act, next);
                    }
                    Some(Device::Other) => {
                        me.done(held);
                        next.streams[usize::from(number)] = true;
                        next.sent(number, RecoveryEvent::SendAccepted);
                        let broken = next.take(
                            OTHER,
                            Frame {
                                presses,
                                lane: number,
                                port: 0,
                            },
                        );
                        breaks(
                            out,
                            who,
                            Act::Shows(Seen::Took {
                                light: OTHER,
                                presses,
                            }),
                            next,
                            broken,
                        );
                    }
                    // Another lane had it and freed it.
                    Some(Device::None) | None => {
                        me.done(held);
                        let broken = Some(Rule::OneLane);
                        breaks(out, who, Act::DeviceFails, next, broken);
                    }
                }
            }
            LaneAt::Queuing {
                presses,
                held,
                port,
            } => {
                me.done(held);
                next.streams[usize::from(number)] = true;
                if let Some(pro) = lane.device.and_then(|device| next.pro(device)) {
                    pro.queue = Some(Frame {
                        presses,
                        lane: number,
                        port,
                    });
                }
                next.sent(number, RecoveryEvent::SendAccepted);
                say(out, who, Act::Queues { presses }, next);
            }
            LaneAt::GaveBack => {
                if lane.stop {
                    me.at = LaneAt::Ended;
                    say(out, who, Act::Ends, next);
                }
            }
            LaneAt::Ending(end) => self.ends(who, end, out, |world, end| {
                world.lane(number).at = end.map_or(LaneAt::Ended, LaneAt::Ending);
            }),
        }
    }

    /// The loop of a lane is over. The thread ends its device itself when the engine stopped.
    fn leaves_loop(&mut self, number: u8) {
        let stopped = !self.sends();
        let me = self.lane(number);
        me.receive();
        let device = if stopped { me.device.take() } else { None };
        let end = device.map(|device| self.end(number, device));
        self.lane(number).at = end.map_or(LaneAt::Ended, LaneAt::Ending);
    }

    /// `Shared::end`: `Shared::last_frame` says whether the device takes a last frame. One that
    /// ended by a panic takes none, and its route does not end: it goes.
    fn end(&self, lane: u8, device: u8) -> End {
        let last = !self.sends() && self.streams[usize::from(lane)];
        End {
            device,
            lane,
            at: if self.ended(device) {
                EndAt::Dropping { asked: false }
            } else {
                EndAt::Finishing { asked: false, last }
            },
        }
    }

    /// One step of [`End`]. `put` says where the thread is after it: `None` when it is done.
    fn ends(&self, who: Who, end: End, out: Out<'_>, put: impl Fn(&mut Self, Option<End>)) {
        let End { device, lane, at } = end;
        let mut next = *self;
        let mut broken = None;
        let last = Light::LAST;
        // The last frame is of the output: more than one lane can send it.
        let frame = |sender: Option<u8>, port| Frame {
            presses: last,
            lane: sender.map_or(lane, |newest| newest.max(lane)),
            port,
        };
        let (act, then) = match at {
            EndAt::Finishing { asked, last } => match self.finishes(&mut next, device, asked) {
                Some(act @ (Act::RouteEnds | Act::GivesUpFinish)) if last => {
                    (act, Some(EndAt::WaitingForAnswer))
                }
                Some(act @ (Act::RouteEnds | Act::GivesUpFinish)) => {
                    (act, Some(EndAt::Dropping { asked: false }))
                }
                Some(act) => (act, Some(EndAt::Finishing { asked: true, last })),
                None => return,
            },
            EndAt::WaitingForAnswer => {
                if let Some(pro) = next.pro(device)
                    && pro.port != Port::None
                    && pro.ask != Ask::Read
                    && !pro.finish
                {
                    return;
                }
                let act = Act::Shows(Seen::Offered(last));
                (act, Some(EndAt::AtTheGate))
            }
            EndAt::AtTheGate => {
                let finishing = Some(EndAt::Finishing {
                    asked: false,
                    last: false,
                });
                match self.devices[usize::from(device)] {
                    Device::Pro(pro) if pro.port == Port::None => (Act::DeviceFails, finishing),
                    Device::Pro(pro)
                        if pro.ask != Ask::Read || pro.finish || pro.queue.is_some() =>
                    {
                        (Act::DeviceDrops, finishing)
                    }
                    Device::Pro(pro) => {
                        (Act::PassesGate, Some(EndAt::Queuing { port: pro.number }))
                    }
                    Device::Other => {
                        broken = next.take(OTHER, frame(self.sender[OTHER], 0));
                        let light = OTHER;
                        let presses = last;
                        (Act::Shows(Seen::Took { light, presses }), finishing)
                    }
                    Device::None => {
                        broken = Some(Rule::OneLane);
                        (Act::DeviceFails, finishing)
                    }
                }
            }
            EndAt::Queuing { port } => {
                if let Some(pro) = next.pro(device) {
                    pro.queue = Some(frame(self.sender[PRO], port));
                }
                let then = EndAt::Finishing {
                    asked: false,
                    last: false,
                };
                (Act::Queues { presses: last }, Some(then))
            }
            EndAt::Dropping { asked } => match next.pro(device) {
                Some(pro) if !asked => {
                    pro.stop = true;
                    (Act::StopsPort, Some(EndAt::Dropping { asked: true }))
                }
                Some(pro) if pro.at != PortAt::Closed => return,
                Some(_) | None => {
                    next.devices[usize::from(device)] = Device::None;
                    (Act::FreesDevice, None)
                }
            },
        };
        put(&mut next, then.map(|at| End { at, ..end }));
        breaks(out, who, act, next, broken);
    }

    fn port(&self, device: u8, limits: &Limits, out: Out<'_>) {
        let Device::Pro(pro) = self.devices[usize::from(device)] else {
            return;
        };
        let who = Who::Port(device);
        let mut next = *self;
        let Some(me) = next.pro(device) else {
            return;
        };
        match pro.at {
            PortAt::Closed => {}
            // `hears`: a stop wins over a finish.
            PortAt::Running | PortAt::Finishing if pro.stop => {
                me.port = Port::None;
                me.at = PortAt::Closed;
                // One that ended by a panic is not there any more.
                let broken = pro.throws_away().filter(|_| !self.ended(device));
                breaks(out, who, Act::ClosesPort, next, broken);
            }
            PortAt::Running if pro.finish => {
                me.at = PortAt::Finishing;
                say(out, who, Act::HearsFinish, next);
            }
            PortAt::Finishing => {
                if pro.port != Port::None
                    && pro.ask == Ask::Read
                    && let Some(frame) = me.queue.take()
                {
                    if !pro.is_for_now(frame) {
                        say(out, who, Act::ThrowsAway, next);
                        return;
                    }
                    me.at = PortAt::Writing {
                        frame,
                        finishing: true,
                    };
                    say(
                        out,
                        who,
                        Act::Writes {
                            presses: frame.presses,
                        },
                        next,
                    );
                } else {
                    let broken = pro.throws_away();
                    me.queue = None;
                    if pro.port != Port::Open {
                        me.port = Port::None;
                    }
                    me.finish = false;
                    me.at = PortAt::Running;
                    breaks(out, who, Act::AnswersFinish, next, broken);
                }
            }
            PortAt::Running if pro.port == Port::None => {
                if self.lights[PRO].plugged && self.port_is_free() {
                    me.port = Port::Open;
                    me.number += 1;
                    me.ask = Ask::Try(1);
                    say(out, who, Act::Shows(Seen::Found), next);
                }
            }
            PortAt::Running => match pro.ask {
                Ask::Try(question) if pro.port != Port::Open => {
                    if pro.port == Port::Dying {
                        let mut late = next;
                        if let Some(me) = late.pro(device) {
                            me.port = Port::Dead;
                            me.ask = Ask::Waits(question);
                        }
                        say(out, who, Act::Asks { question }, late);
                    }
                    let Some(me) = next.pro(device) else {
                        return;
                    };
                    me.port = Port::None;
                    say(out, who, Act::LosesPort, next);
                }
                Ask::Try(question) => {
                    me.ask = Ask::Waits(question);
                    say(out, who, Act::Asks { question }, next);
                }
                Ask::Waits(question) => {
                    if pro.port == Port::Open {
                        (me.at, me.queue) = (PortAt::Answered, None);
                        say(out, who, Act::HearsAnswer, next);
                    }
                    if pro.port != Port::Open || limits.may(May::MissQuestion) && question == 1 {
                        let mut next = *self;
                        let act = Act::HearsNothing { question };
                        if let Some(me) = next.pro(device) {
                            me.ask = Ask::Try(question + 1);
                            if question == 2 {
                                (me.port, me.ask) = (Port::None, Ask::Try(1));
                            }
                        }
                        say(out, who, act, next);
                    }
                }
                Ask::Read => {
                    if let Some(frame) = me.queue.take() {
                        if !pro.is_for_now(frame) {
                            say(out, who, Act::ThrowsAway, next);
                            return;
                        }
                        me.at = PortAt::Writing {
                            frame,
                            finishing: false,
                        };
                        say(
                            out,
                            who,
                            Act::Writes {
                                presses: frame.presses,
                            },
                            next,
                        );
                    }
                }
            },
            PortAt::Answered => {
                (me.at, me.ask) = (PortAt::Running, Ask::Read);
                next.lights[PRO].returns(self.offered);
                say(out, who, Act::StoresSettings, next);
            }
            PortAt::Writing { frame, finishing } => {
                me.at = if finishing {
                    PortAt::Finishing
                } else {
                    PortAt::Running
                };
                let presses = frame.presses;
                if pro.port == Port::Open {
                    let broken = next.take(PRO, frame);
                    breaks(
                        out,
                        who,
                        Act::Shows(Seen::Took {
                            light: PRO,
                            presses,
                        }),
                        next,
                        broken,
                    );
                    return;
                }
                if pro.port == Port::Dying {
                    let mut late = next;
                    if let Some(me) = late.pro(device) {
                        me.port = Port::Dead;
                    }
                    say(out, who, Act::WritesToNobody { presses }, late);
                }
                if let Some(me) = next.pro(device) {
                    me.port = Port::None;
                }
                say(out, who, Act::LosesPort, next);
            }
        }
    }

    fn opener(&self, out: Out<'_>) {
        let who = Who::Opener;
        let mut next = *self;
        let previous = self.opener.previous;
        let act = match self.opener.at {
            OpenerAt::Idle => return,
            OpenerAt::WaitingToBegin => {
                let hidden = previous.is_some_and(|lane| self.cutover.hides(lane));
                let begun = !hidden && (previous.is_none() || next.cutover.begins());
                next.opener.at = if begun && self.sends() {
                    OpenerAt::Opening
                } else {
                    // refused, the engine stops, or `FREE_WITHIN` is over
                    OpenerAt::Publishing { lane: None }
                };
                Act::BeginsSwitch
            }
            OpenerAt::Opening => {
                let mut failed = next;
                failed.opener.at = OpenerAt::Publishing { lane: None };
                say(out, who, Act::OpensNothing, failed);
                if self.sends() {
                    self.opens(out);
                }
                return;
            }
            OpenerAt::Publishing { lane: Some(lane) } if self.sends() => {
                next.known = Some(lane);
                next.other = self.opener.other;
                next.opener.at = OpenerAt::Idle;
                if previous.is_some() {
                    next.fifo.push(Queued::Next(lane));
                    next.opener.at = OpenerAt::ReadingWake { lane };
                } else {
                    next.fifo.push(Queued::First(lane));
                }
                Act::QueuesLane { lane }
            }
            OpenerAt::Publishing { lane } => {
                next.opener.at = OpenerAt::Idle;
                if let Some(lane) = lane {
                    next.retired.push(lane);
                }
                if let Some(previous) = previous {
                    next.asks(previous, self.other);
                    if self.sends() {
                        next.cutover.apply(Event::Refuse);
                    }
                }
                Act::RefusesEdit
            }
            OpenerAt::ReadingWake { lane } => {
                let between = matches!(self.tick, TickAt::Waiting | TickAt::Gone);
                next.opener.at = if between {
                    OpenerAt::PublishingSwitch { lane }
                } else {
                    OpenerAt::WaitingForWake { lane, over: false }
                };
                Act::ReadsWake
            }
            OpenerAt::WaitingForWake { lane, over } => {
                if !over && self.sends() {
                    return;
                }
                next.opener.at = OpenerAt::PublishingSwitch { lane };
                Act::SeesWakeEnd
            }
            OpenerAt::PublishingSwitch { lane } => {
                if next.cutover.apply(Event::Publish) == Effect::DrainOld
                    && let Some(old) = previous
                {
                    next.lane(old).unpark();
                }
                next.opener.at = OpenerAt::WaitingForDevice { lane };
                Act::PublishesSwitch
            }
            OpenerAt::WaitingForDevice { lane } => {
                let Some(old) = previous.filter(|old| !self.installs(*old)) else {
                    return;
                };
                let gone = {
                    let old = next.lane(old);
                    old.handle == Handle::Taken || old.at == LaneAt::Ended
                };
                if !self.sends() {
                    next.opener.at = OpenerAt::Idle;
                    Act::GivesUp
                } else if let Some(returned) = next.lane(old).returned.take() {
                    next.opener.at = match returned {
                        Some(device) if self.ended(device) => OpenerAt::Dropping {
                            lane,
                            end: self.end(old, device),
                        },
                        Some(device) => OpenerAt::Finishing {
                            lane,
                            device,
                            asked: false,
                        },
                        None => OpenerAt::Finished { lane, device: None },
                    };
                    Act::GetsDevice
                } else if gone {
                    next.opener.at = OpenerAt::Finished { lane, device: None };
                    Act::GetsNoDevice
                } else {
                    return;
                }
            }
            OpenerAt::Finishing {
                lane,
                device,
                asked,
            } => match self.finishes(&mut next, device, asked) {
                Some(act @ (Act::RouteEnds | Act::GivesUpFinish)) => {
                    next.opener.at = OpenerAt::Finished {
                        lane,
                        device: Some(device),
                    };
                    act
                }
                Some(act) => {
                    next.opener.at = OpenerAt::Finishing {
                        lane,
                        device,
                        asked: true,
                    };
                    act
                }
                None => return,
            },
            OpenerAt::Dropping { lane, end } => {
                return self.ends(who, end, out, |world, end| {
                    world.opener.at = end
                        .map_or(OpenerAt::Finished { lane, device: None }, |end| {
                            OpenerAt::Dropping { lane, end }
                        });
                });
            }
            OpenerAt::Finished { lane, device } => {
                if self.opener.old != Old::Terminated
                    && let Some(old) = previous
                {
                    next.streams[usize::from(lane)] = self.streams[usize::from(old)];
                }
                next.opener.at = OpenerAt::LooksForStop { lane, device };
                Act::CarriesStream
            }
            OpenerAt::LooksForStop { lane, device } => {
                let Some(old) = previous else {
                    return;
                };
                if self.sends() {
                    next.streams[usize::from(old)] = false;
                    if self.opener.old == Old::Terminated {
                        next.lights[if self.opener.other { PRO } else { OTHER }].leaves();
                    }
                    next.opener.at = OpenerAt::Installing { lane, device };
                    Act::SeesNoStop
                } else {
                    let end = device.map(|device| next.end(old, device));
                    next.opener.at = end.map_or(OpenerAt::Idle, OpenerAt::Ending);
                    Act::GivesUp
                }
            }
            OpenerAt::Installing { lane, device } => {
                next.opener.at = OpenerAt::Sealing { lane };
                if self.opener.old != Old::Reused {
                    if let Some(old) = previous {
                        next.lane(old).retired = device;
                    }
                } else if device.is_none() {
                    assert_ne!(self.ends, Ends::Never, "each device comes back");
                } else if next.lane(lane).handle == Handle::Here {
                    next.lane(lane).next = device;
                } else if let Some(device) = device {
                    next.opener.at = OpenerAt::Ending(next.end(lane, device));
                }
                if self.opener.old == Old::Reused
                    && let Some(old) = previous
                {
                    let old = next.lane(old).recovery.0;
                    let (state, _) = recovery::carry(old, Watch::Unwatched, device.is_some());
                    next.lane(lane).recovery = Recovery(state);
                }
                Act::Installs
            }
            OpenerAt::Ending(end) => {
                return self.ends(who, end, out, |world, end| {
                    world.opener.at = end.map_or(OpenerAt::Idle, OpenerAt::Ending);
                });
            }
            OpenerAt::Sealing { lane } => {
                if let Some(kept) = &mut next.lane(lane).held {
                    kept.word = held(kept.word, HeldEvent::Seal).0;
                }
                next.opener.at = OpenerAt::Releasing { lane };
                Act::Seals
            }
            OpenerAt::Releasing { lane } => {
                let released = self.sends()
                    && next.cutover.apply(Event::DeviceReturned) == Effect::ReleaseAndAccept;
                next.opener.at = if released {
                    OpenerAt::Waking { lane }
                } else {
                    OpenerAt::Idle
                };
                Act::Releases { lane }
            }
            OpenerAt::Waking { lane } => {
                next.lane(lane).unpark();
                next.asks(lane, self.opener.other);
                next.opener.at = OpenerAt::Idle;
                Act::WakesLane { lane }
            }
        };
        say(out, who, act, next);
    }

    /// The device of the new lane, and its thread. A device of the same kind is used again; a
    /// socket can also be opened a second time, when its old lane is not free in time.
    fn opens(&self, out: Out<'_>) {
        let same = self.opener.previous.is_some() && self.other == self.opener.other;
        let lane = self
            .lanes
            .iter()
            .position(Option::is_none)
            .expect("a lane for each edit");
        for reuse in [true, false] {
            if reuse && !same || !reuse && same && !self.other {
                continue;
            }
            let mut next = *self;
            if !reuse {
                next.devices[lane] = if self.opener.other {
                    Device::Other
                } else {
                    self.open_pro()
                };
            }
            let lane = lane as u8;
            let device = (!reuse).then_some(lane);
            next.lanes[usize::from(lane)] =
                Some(Lane::start(device, self.opener.previous.is_none()));
            next.opener.at = OpenerAt::Publishing { lane: Some(lane) };
            next.opener.old = match (reuse, same) {
                (true, _) => Old::Reused,
                (false, true) => Old::Retired,
                (false, false) => Old::Terminated,
            };
            say(out, Who::Opener, Act::StartsLane { lane, reuse }, next);
        }
    }

    /// `Device::finish_route`: asks the port thread, then waits for its answer. The wait has a
    /// limit, for a look for a lost adapter that hangs in the system.
    fn finishes(&self, next: &mut Self, device: u8, asked: bool) -> Option<Act> {
        match next.pro(device) {
            Some(pro) if !asked => {
                pro.finish = true;
                Some(Act::AsksFinish)
            }
            Some(pro) if pro.finish && pro.at != PortAt::Closed => {
                (pro.port == Port::None).then_some(Act::GivesUpFinish)
            }
            Some(_) | None => Some(Act::RouteEnds),
        }
    }

    fn free(&self, out: Out<'_>) {
        let who = Who::Free;
        let mut next = *self;
        let act = match self.free {
            FreeAt::Idle => {
                let Some(lane) = next.retired.pop() else {
                    return;
                };
                let old = next.lane(lane);
                old.stop = true;
                old.unpark();
                next.free = FreeAt::TakingHandle { lane };
                Act::StopsLane { lane }
            }
            FreeAt::TakingHandle { lane } | FreeAt::Rest { lane }
                if self.locked(lane) || self.installs(lane) =>
            {
                return;
            }
            FreeAt::TakingHandle { lane } => {
                next.lane(lane).handle = Handle::Taken;
                next.free = FreeAt::Joining { lane };
                Act::TakesHandle
            }
            FreeAt::Joining { lane } => {
                let old = next.lane(lane);
                if old.at != LaneAt::Ended {
                    return;
                }
                let left = old.device.take().or_else(|| old.next.take());
                next.free = match left {
                    Some(device) => FreeAt::Ending(next.end(lane, device)),
                    None => FreeAt::Rest { lane },
                };
                Act::JoinsLane
            }
            FreeAt::Ending(end) => {
                return self.ends(who, end, out, |world, left| {
                    world.free = left.map_or(FreeAt::Rest { lane: end.lane }, FreeAt::Ending);
                });
            }
            FreeAt::Rest { lane } => {
                let stopped = !self.sends();
                let old = next.lane(lane);
                let retired = old.retired.take();
                let returned = stopped.then(|| old.returned.take().flatten()).flatten();
                next.free = match retired.or(returned) {
                    Some(device) if stopped => FreeAt::Ending(next.end(lane, device)),
                    Some(device) => FreeAt::Ending(End {
                        device,
                        lane,
                        at: EndAt::Dropping { asked: false },
                    }),
                    None if self.uses(lane) => return,
                    None => {
                        *old = Lane {
                            at: LaneAt::Freed,
                            stop: true,
                            handle: Handle::Taken,
                            ..Lane::start(None, true)
                        };
                        next.streams[usize::from(lane)] = false;
                        FreeAt::Idle
                    }
                };
                Act::FreesLane { lane }
            }
        };
        say(out, who, act, next);
    }

    /// Whether the opener has the device of this lane in hand, and with it the lock of the lane.
    fn locked(&self, lane: u8) -> bool {
        let in_hand = matches!(
            self.opener.at,
            OpenerAt::Finishing { .. }
                | OpenerAt::Dropping { .. }
                | OpenerAt::Finished { .. }
                | OpenerAt::LooksForStop { .. }
                | OpenerAt::Installing { .. }
                | OpenerAt::Ending(_)
        );
        in_hand && self.opener.previous == Some(lane)
    }

    /// Whether the opener or the recovery worker still works with this lane: it owns one end of
    /// it until then.
    fn uses(&self, lane: u8) -> bool {
        let new = match self.opener.at {
            OpenerAt::Idle | OpenerAt::WaitingToBegin | OpenerAt::Opening => None,
            OpenerAt::Publishing { lane } => lane,
            OpenerAt::ReadingWake { lane }
            | OpenerAt::WaitingForWake { lane, .. }
            | OpenerAt::PublishingSwitch { lane }
            | OpenerAt::WaitingForDevice { lane }
            | OpenerAt::Finishing { lane, .. }
            | OpenerAt::Dropping { lane, .. }
            | OpenerAt::Finished { lane, .. }
            | OpenerAt::LooksForStop { lane, .. }
            | OpenerAt::Installing { lane, .. }
            | OpenerAt::Ending(End { lane, .. })
            | OpenerAt::Sealing { lane }
            | OpenerAt::Releasing { lane }
            | OpenerAt::Waking { lane } => Some(lane),
        };
        let reopens = match self.worker.at {
            WorkerAt::Idle => None,
            WorkerAt::Opening(Request { lane, .. })
            | WorkerAt::Opened(Request { lane, .. })
            | WorkerAt::Installing { lane }
            | WorkerAt::Ending(End { lane, .. }) => Some(lane),
        };
        self.opener.at != OpenerAt::Idle
            && (new == Some(lane) || self.opener.previous == Some(lane))
            || reopens == Some(lane)
    }

    /// Whether the recovery worker has the lock of this lane.
    fn installs(&self, lane: u8) -> bool {
        self.worker.at == WorkerAt::Installing { lane }
    }

    fn recovery(&self, out: Out<'_>) {
        let who = Who::Recovery;
        let mut next = *self;
        let act = match self.worker.at {
            WorkerAt::Idle if self.life.over() => return,
            WorkerAt::Idle => {
                if let Some(request) = next.worker.request.take() {
                    if !self.closed(request.lane) {
                        next.worker.pending = Some(request);
                    }
                    Act::HearsRequest
                } else if let Some(request) = self.worker.pending {
                    if self.closed(request.lane) {
                        next.worker.pending = None;
                        Act::ForgetsLane
                    } else if self.needs_open(request.lane) {
                        next.worker.at = WorkerAt::Opening(request);
                        Act::SeesNoDevice { lane: request.lane }
                    } else {
                        return;
                    }
                } else {
                    return;
                }
            }
            WorkerAt::Opening(request) => {
                if !self.worker.refused {
                    let mut refused = next;
                    refused.worker.refused = true;
                    refused.worker.at = WorkerAt::Idle;
                    say(out, who, Act::OpensNothing, refused);
                }
                let place = &mut next.devices[usize::from(REOPENED)];
                if *place != Device::None {
                    // The device that it opened before is still there.
                    next.worker.at = WorkerAt::Idle;
                    breaks(out, who, Act::Reopens, next, Some(Rule::OneLane));
                    return;
                }
                *place = if request.other {
                    next.lights[OTHER].opens();
                    Device::Other
                } else {
                    self.open_pro()
                };
                next.worker.at = WorkerAt::Opened(request);
                Act::Reopens
            }
            // `needs_open` and `closed`, then `closed` again under the lock. A lane that is
            // closed stays so.
            WorkerAt::Opened(Request { lane, .. }) => {
                let wanted = self.needs_open(lane) && !self.closed(lane);
                next.worker.at = if wanted {
                    WorkerAt::Installing { lane }
                } else {
                    // After a stop it takes the last frame, as each other device of the output.
                    WorkerAt::Ending(self.end(lane, REOPENED))
                };
                Act::LooksAgain
            }
            WorkerAt::Installing { lane } => {
                next.lane(lane).next = Some(REOPENED);
                next.worker.at = WorkerAt::Idle;
                Act::Installs
            }
            WorkerAt::Ending(end) => {
                return self.ends(who, end, out, |world, end| {
                    world.worker.at = end.map_or(WorkerAt::Idle, WorkerAt::Ending);
                });
            }
        };
        say(out, who, act, next);
    }

    fn stopper(&self, out: Out<'_>) {
        let mut next = *self;
        let mut broken = None;
        let act = match self.stop {
            StopAt::Running | StopAt::Ended => return,
            StopAt::LifeStopped => {
                if self.known.is_some() {
                    next.cutover.apply(Event::Stop);
                }
                next.stop = StopAt::OutputsStopped;
                Act::StopsCutover
            }
            StopAt::OutputsStopped => {
                next.life = life::next(self.life, LifeEvent::Drop);
                next.stop = StopAt::WaitingForTick;
                Act::DropsEngine
            }
            StopAt::WaitingForTick => {
                if self.tick != TickAt::Gone {
                    return;
                }
                let queued = self.fifo.iter().filter_map(|queued| match queued {
                    Queued::Press => None,
                    Queued::First(lane) | Queued::Next(lane) => Some(lane),
                });
                for lane in self
                    .installed
                    .into_iter()
                    .chain(self.switching)
                    .chain(queued)
                {
                    next.retired.push(lane);
                }
                (next.installed, next.switching, next.fifo) = (None, None, Few::NONE);
                next.stop = StopAt::Freeing;
                Act::FreesTick
            }
            StopAt::Freeing => {
                let busy = self.free != FreeAt::Idle || self.retired.len() > 0;
                if busy || self.opener.at != OpenerAt::Idle || self.worker.at != WorkerAt::Idle {
                    return;
                }
                next.stop = StopAt::Ended;
                broken = self.lights.iter().find_map(Light::ends);
                Act::Shows(Seen::Ended)
            }
        };
        breaks(out, Who::Stopper, act, next, broken);
    }

    /// The light of the output, as the front knows it.
    fn light(&self) -> Light {
        self.lights[if self.other { OTHER } else { PRO }]
    }

    /// What still has to come, by the rule that says so. A run that stays in such a world
    /// without end breaks the rule.
    pub fn owes(&self, rule: Rule) -> bool {
        let running = self.stop == StopAt::Running;
        match rule {
            Rule::EachPressArrives => {
                let light = self.light();
                let newest = light.last == Some(self.presses);
                let ended = self
                    .known
                    .and_then(|lane| self.lanes[usize::from(lane)]?.device)
                    .is_some_and(|device| self.ended(device));
                running && self.known.is_some() && light.plugged && !newest && !ended
            }
            Rule::SecondOutputGoesOn => running && self.second[1] != self.presses,
            Rule::NoWaitWithoutEnd => {
                self.opener.at != OpenerAt::Idle
                    || self.free != FreeAt::Idle
                    || self.worker.at != WorkerAt::Idle
                    || !running && self.stop != StopAt::Ended
            }
            Rule::DarkInBlackout
            | Rule::NewestAfterReturn
            | Rule::DarkAtStop
            | Rule::OneLane
            | Rule::AcceptedArrives
            | Rule::PressesInOrder => false,
        }
    }
}
