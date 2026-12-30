//! The running engine: its start, its end, and what the outside reads of it.

use crate::front::{free, recover};
use crate::life::TickGuard;
use crate::publication::Reader;
use crate::records::Arrivals;
use crate::tick::{Ticker, TickerStart};
use crate::*;
use engine_core::TempoSource;
use engine_core::record::{Part, PartKind};
use std::io;
use std::thread::JoinHandle;

/// Commands the engine takes in one wake. More are refused with [`Refusal::QueueFull`].
pub const QUEUE: usize = 256;
const _: () = assert!(
    QUEUE <= engine_core::Hands::OF_A_PRESS,
    "a hand keeps all of a press"
);
/// Boxes on their way back from the tick thread (devices, writers, plans), and the
/// plan of each play there, which goes back once when the play ends: its return is kept
/// for it when it starts. The sender sends nothing that adds one while this many are not
/// freed yet, so the queue back cannot fill up, and a release needs only a place in the
/// command queue. The queue has more places for the memory that goes back when the show grew.
pub const RETIRED: usize = 1 << 13;
/// How often the free thread frees retired devices when nobody wakes it.
pub(crate) const FREE_EVERY: Duration = Duration::from_millis(100);
/// How long `SetOutput` waits for the devices on their way back before it opens.
pub(crate) const FREE_WITHIN: Duration = Duration::from_secs(1);

/// The way of the beats of the tempo sources to the clock (M29). The tick takes the beats
/// sent before the cutoff of a wake in that wake, after its commands and before its frame.
pub struct Beats {
    way: rtrb::Producer<SourceBeat>,
    /// What the decoder of the link to VirtualDJ did with each read of bytes (A 186). It has
    /// its own way, so that it takes no room from a beat.
    reads: rtrb::Producer<Decoded>,
    /// What came, for the reader of the records (ENGINE-RECORDS).
    arrivals: Arrivals,
    /// The engine time: the stamp of a beat that comes now.
    clock: Clock,
}

impl Beats {
    /// Sends `beat` to the clock: it applies it at the next wake. [`Refusal::QueueFull`] while
    /// [`QUEUE`] beats wait.
    pub fn send(&mut self, beat: SourceBeat) -> Result<(), Refusal> {
        self.way.push(beat).map_err(|_| Refusal::QueueFull)?;
        if beat.source() == TempoSource::VirtualDJ {
            let part = Part::only(PartKind::VirtualDj);
            self.arrivals.came(part, beat.time());
        }
        Ok(())
    }

    /// The Audio input brought sound, up to the engine time `until` in nanoseconds.
    pub fn sound(&mut self, until: i64) {
        self.arrivals.came(Part::only(PartKind::Audio), until);
    }

    /// Tells the tick what the decoder of the link did with a read of bytes, for the load of
    /// the link (A 186). The tick counts it at the next wake. A read that ended no message and
    /// stopped none has nothing to count, and a read that finds no room is lost.
    pub fn read_load(&mut self, decoded: Decoded) {
        if decoded.messages > 0 || decoded.refused > 0 {
            let _ = self.reads.push(decoded);
        }
    }

    /// The engine time now, since the engine started.
    pub fn now(&self) -> Duration {
        self.clock.now()
    }
}

/// The running engine: reads its state. Dropping it stops the tick thread.
pub struct Engine {
    shared: Arc<Shared>,
    reader: Reader,
    tick: Option<JoinHandle<Box<Ticker>>>,
    free: Option<JoinHandle<()>>,
    retry: Option<JoinHandle<()>>,
    universes: Universes,
    readings: Readings,
    sends: Sends,
    /// Until [`Engine::beats`] takes it.
    beats: Option<Beats>,
    /// Until [`Engine::follows`] takes it.
    follows: Option<rtrb::Producer<Heard>>,
    /// Until [`Engine::records`] takes it.
    records: Option<Records>,
    /// The threads that draw the scripts of the FX, from [`Engine::draw_with`] on. They end with
    /// this field, after `drop` joined the tick thread.
    fx: fx_lane::FxThreads,
    /// The grab boxes a dropped sender had on their way to the tick, never read: freed
    /// with this field, after `drop` joined the tick thread.
    _in_flight: rtrb::Consumer<grabs::InFlight>,
    /// The machine's one engine slot in tests (#319), none in virtual time. Free again after
    /// `drop` joined the threads.
    #[cfg(any(test, feature = "test-support"))]
    _slot: Option<engine_slot::Slot>,
}

impl Engine {
    /// Starts the tick thread with the best priority the system gives. No outputs yet:
    /// send `SetOutput`. Fails only when the OS refuses a thread.
    ///
    /// In tests every start but [`Engine::start_virtual`] first waits for the machine's one
    /// engine slot (`engine-slot`), before the engine's clock runs: at most one engine on the
    /// time of the machine runs at a time.
    pub fn start(universes: Universes) -> io::Result<(Self, Sender)> {
        Self::start_with(universes, Box::new(outputs::open))
    }

    /// [`Engine::start`], with `open` making the devices `SetOutput` asks for.
    pub fn start_with(universes: Universes, open: Open) -> io::Result<(Self, Sender)> {
        Self::start_on(
            #[cfg(any(test, feature = "test-support"))]
            Some(engine_slot::take()?),
            universes,
            open,
            Clock::wall(),
            Trace::none(),
            #[cfg(feature = "test-support")]
            None,
        )
    }

    /// [`Engine::start_with`] on a clock the test steps ([`Wakes`]), which also reads
    /// each due hand-over and what came of it. The clock starts running.
    #[cfg(feature = "test-support")]
    pub fn start_stepped(universes: Universes, open: Open) -> io::Result<(Self, Sender, Wakes)> {
        let slot = Some(engine_slot::take()?);
        let (clock, trace, wakes) = wake::stepped();
        let (engine, sender) = Self::start_on(slot, universes, open, clock, trace, None)?;
        let wakes = engine.held_by(wakes);
        Ok((engine, sender, wakes))
    }

    /// [`Engine::start_stepped`], with the timing stream of [`Engine::start_measured`].
    #[cfg(feature = "test-support")]
    pub fn start_stepped_measured(
        universes: Universes,
        open: Open,
    ) -> io::Result<(Self, Sender, Wakes, Timings)> {
        let slot = Some(engine_slot::take()?);
        let (clock, trace, wakes) = wake::stepped();
        let (writer, timings) = timing::TimingWriter::new(clock.clone());
        let (engine, sender) = Self::start_on(slot, universes, open, clock, trace, Some(writer))?;
        let wakes = engine.held_by(wakes);
        Ok((engine, sender, wakes, timings))
    }

    /// [`Engine::start_with`] in virtual time: a clock ([`Wakes`]) held from its start,
    /// so the engine time moves only when the caller lets a wake through. A debug build
    /// or `test-support` only. It takes no slot: load on the machine changes no frame of it,
    /// so engines in virtual time run side by side.
    #[cfg(any(feature = "test-support", debug_assertions))]
    pub fn start_virtual(universes: Universes, open: Open) -> io::Result<(Self, Sender, Wakes)> {
        let (clock, trace, wakes) = wake::held();
        let (engine, sender) = Self::start_on(
            #[cfg(any(test, feature = "test-support"))]
            None,
            universes,
            open,
            clock,
            trace,
            #[cfg(feature = "test-support")]
            None,
        )?;
        let wakes = engine.held_by(wakes);
        Ok((engine, sender, wakes))
    }

    /// Pauses off-tick retirement for a capacity test. Live output continues.
    #[cfg(feature = "test-support")]
    pub fn stall_reclamation(&self, stalled: bool) {
        self.shared.stalled.store(stalled, Ordering::Release);
    }

    /// Runs the wall-clock engine and real outputs, with a wait-free timing stream.
    #[cfg(feature = "test-support")]
    pub fn start_measured(universes: Universes) -> io::Result<(Self, Sender, Timings)> {
        let slot = Some(engine_slot::take()?);
        let clock = Clock::wall();
        let (writer, reader) = timing::TimingWriter::new(clock.clone());
        let (engine, sender) = Self::start_on(
            slot,
            universes,
            Box::new(outputs::open),
            clock,
            Trace::none(),
            Some(writer),
        )?;
        Ok((engine, sender, reader))
    }

    fn start_on(
        #[cfg(any(test, feature = "test-support"))] slot: Option<engine_slot::Slot>,
        universes: Universes,
        open: Open,
        clock: Clock,
        trace: Trace,
        #[cfg(feature = "test-support")] timings: Option<timing::TimingWriter>,
    ) -> io::Result<(Self, Sender)> {
        let shared = Arc::new(Shared::new(&clock));
        let (hand, queues) = publication::hand_over();
        let (commands, incoming) = rtrb::RingBuffer::new(QUEUE);
        let (beats, heard) = rtrb::RingBuffer::new(QUEUE);
        let (reads, decoded) = rtrb::RingBuffer::new(QUEUE);
        let (follows, led) = rtrb::RingBuffer::new(QUEUE);
        let (outgoing, retired) = rtrb::RingBuffer::new(RETIRED + 3 * QUEUE);
        let (writer, arrivals, records) = records::rings();
        let (lanes, fx, show) = fx_lane::lanes(&clock);
        let (retry, requests) = std::sync::mpsc::channel();
        let retry_worker = {
            let shared = Arc::clone(&shared);
            thread::Builder::new()
                .name("reopen outputs".into())
                .spawn(move || recover(requests, &shared))?
        };
        let free = {
            let shared = Arc::clone(&shared);
            thread::Builder::new()
                .name("free devices".into())
                .spawn(move || free(retired, &shared))?
        };
        // On the heap: a copy of it on the stack of its thread takes the room of the wakes.
        let ticker = Box::new(Ticker::new(TickerStart {
            universes,
            shared: Arc::clone(&shared),
            commands: incoming,
            beats: heard,
            reads: decoded,
            follows: led,
            retired: outgoing,
            lanes,
            hand,
            clock: clock.clone(),
            trace,
            records: writer,
            #[cfg(feature = "test-support")]
            timings,
        }));
        let life = Arc::clone(&shared.life);
        let ended = clock.clone();
        let stamps = clock.clone();
        let (tick, priority) = rt_thread::spawn("tick", move |priority| {
            let mut ticker = ticker;
            // The joiner owns device cleanup, even on unwind. A failed ticker is only dropped.
            let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                let _unwinds = TickGuard(&life);
                ticker.run(priority);
            }));
            ended.tick_ended();
            ticker
        })?;
        let (sends, open) = Sends::noting(open);
        let (readings, open) = Readings::noting(open);
        let (sender, in_flight) = Sender::new(
            universes,
            open,
            retry,
            commands,
            Arc::clone(&shared),
            free.thread().clone(),
            clock,
            show,
        );
        let engine = Self {
            shared,
            reader: Reader::new(queues, Snapshot::new(universes, priority)),
            tick: Some(tick),
            free: Some(free),
            retry: Some(retry_worker),
            universes,
            readings,
            sends,
            beats: Some(Beats {
                way: beats,
                reads,
                arrivals,
                clock: stamps,
            }),
            follows: Some(follows),
            records: Some(records),
            fx,
            _in_flight: in_flight,
            #[cfg(any(test, feature = "test-support"))]
            _slot: slot,
        };
        Ok((engine, sender))
    }

    /// `wakes`, which can now wake the tick thread of this engine from its sleep.
    #[cfg(any(feature = "test-support", debug_assertions))]
    fn held_by(&self, wakes: Wakes) -> Wakes {
        match &self.tick {
            Some(tick) => wakes.of(tick.thread()),
            None => wakes,
        }
    }

    /// What each open device read about itself, for the view Engine. Off the tick.
    pub fn readings(&self) -> Readings {
        self.readings.clone()
    }

    /// The wait for each active output, independent of snapshot requests.
    pub fn output_waits(&self) -> Arc<OutputWaits> {
        Arc::clone(&self.shared.waits)
    }

    /// The values of the last frame before the masters. Off the tick.
    pub fn values_before(&self) -> ValuesBefore {
        ValuesBefore(Arc::clone(&self.shared))
    }

    /// The last bytes that each open device took: the debug mode of its output. Off the tick.
    pub fn sends(&self) -> Sends {
        self.sends.clone()
    }

    pub fn universes(&self) -> Universes {
        self.universes
    }

    /// The way of the beats of the tempo sources to the clock: the first call takes it, a
    /// later call gets `None`.
    pub fn beats(&mut self) -> Option<Beats> {
        self.beats.take()
    }

    /// The way of what VirtualDJ says about the open song to the Playhead (SONG-FOLLOW): the tick
    /// takes it as it takes a beat. The first call takes the way, a later call gets `None`.
    pub fn follows(&mut self) -> Option<rtrb::Producer<Heard>> {
        self.follows.take()
    }

    /// What the tick does, as records: the first call takes the reader's end, a later call gets
    /// `None`. The engine does not need a reader.
    pub fn records(&mut self) -> Option<Records> {
        self.records.take()
    }

    /// Draws the scripts of the FX with those that `load` gives, on [`FX_SCRIPTS`] threads. The
    /// scripts of the FX that can start next load before their FX start. An FX whose script did not
    /// load yet is black, and so is each FX with a script before this call. Only the first call
    /// counts.
    pub fn draw_with(&mut self, load: &LoadDraw) -> io::Result<()> {
        self.fx.serve(load)
    }

    /// A read-only handle for observing failure independently of snapshot polling.
    pub fn tick_status(&self) -> TickStatus {
        TickStatus(Arc::clone(&self.shared.life))
    }

    /// The newest picture the tick thread sent back, and asks for the next one. Never
    /// waits: before the first comes back, the state the engine started with.
    pub fn latest(&mut self) -> &Snapshot {
        self.reader.latest()
    }

    /// The plays that give no channel in the newest picture, because newer ones have them all: a press on
    /// their button brings them to the front.
    pub fn cover(&self, plays: &[PlayId]) {
        for (slot, shared) in self.shared.plays.iter() {
            let covered = plays.iter().find(|play| play.slot() == slot);
            let generation = covered.map_or(0, |play| play.generation);
            shared.covered.store(generation, Ordering::Release);
        }
    }

    /// A picture that carries every command sent before this call. Waits for it, about
    /// two wakes. [`TickFailed`] once the tick thread is gone: no picture comes again.
    pub fn fresh(&mut self) -> Result<&Snapshot, TickFailed> {
        self.reader.fresh(&self.shared.life)
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        self.shared.life.apply(LifeEvent::Drop);
        if let Some(tick) = self.tick.take() {
            drop(tick.join()); // the devices are freed here, not on the tick thread
        }
        if let Some(retry) = self.retry.take() {
            drop(retry.join());
        }
        if let Some(free) = self.free.take() {
            free.thread().unpark();
            drop(free.join());
        }
    }
}
