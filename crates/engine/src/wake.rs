//! When the tick wakes, and the one clock the whole engine reads (#165). The sender stamps
//! a command, the tick its frame and each hand-over, an output's thread what came of a
//! frame: all from one [`Clock`], since the engine started.
//!
//! | Clock | Its time | The tick waits |
//! |---|---|---|
//! | the wall: the only one of a release build | since the engine started | sleeps, then spins the last stretch until the next output is due |
//! | stepped, in a debug build or with the feature `test-support` | what the test let pass: each wake exactly when the engine asked for it | until the test lets the next wake through ([`Wakes`]), or, running, as long as the wall would |
//!
//! One wake, and where a test may hold it:
//!
//! ```text
//! wait --> take the picture asked for and the commands published so far
//!      --> cutoff: read the frame time          (Wakes::cut holds the tick here)
//!      --> apply those commands, make the frame, hand it to each due output --> wait
//! ```
//!
//! A command published before the cutoff is in this frame, one published after it in the
//! next. A release build does not compile the stepped parts: the tick pays nothing.

use crate::life::EngineLife;
use engine_core::{Outcome, OutputNumber};
use std::time::{Duration, Instant};
use std::{hint, thread};

#[cfg(any(feature = "test-support", debug_assertions))]
pub use stepped::{Event, Wakes};

/// The tick sleeps in each wake, also when its frame is late: macOS takes the real-time priority from a thread
/// that calculates for 1 s with no sleep, and gives it back 2 s later. A frame can be late by this much.
const LEAST_SLEEP: Duration = Duration::from_micros(50);

/// What the engine reads the time from. Cloned to the sender and each output's thread.
#[derive(Clone)]
pub(crate) struct Clock {
    start: Instant,
    /// One pointer, so the clock is as big as without the feature.
    #[cfg(any(feature = "test-support", debug_assertions))]
    test: std::sync::Arc<TestParts>,
}

/// What a clock carries for tests and the scorecard.
#[cfg(any(feature = "test-support", debug_assertions))]
#[derive(Default)]
struct TestParts {
    stepped: Option<std::sync::Arc<stepped::Steps>>,
    #[cfg(feature = "test-support")]
    output_wakes: OutputWakes,
}

/// How often the output threads woke (#318). On a cache line of its own: the output
/// threads write it, and every [`Clock::now`] reads `stepped` beside it.
#[cfg(feature = "test-support")]
#[derive(Default)]
#[repr(align(128))]
struct OutputWakes(std::sync::atomic::AtomicU64);

impl Clock {
    /// The wall, from now.
    pub(crate) fn wall() -> Self {
        Self {
            start: Instant::now(),
            #[cfg(any(feature = "test-support", debug_assertions))]
            test: std::sync::Arc::default(),
        }
    }

    /// An output's thread woke from a wait. Counted only with the feature
    /// `test-support`: a relaxed add, nothing else.
    pub(crate) fn output_woke(&self) {
        #[cfg(feature = "test-support")]
        self.test
            .output_wakes
            .0
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    }

    /// How often the output threads woke so far.
    #[cfg(feature = "test-support")]
    pub(crate) fn output_wakes(&self) -> u64 {
        self.test
            .output_wakes
            .0
            .load(std::sync::atomic::Ordering::Relaxed)
    }

    /// The tick put a frame into the queue of an output's thread, or an ask into the queue of
    /// the thread of an FX. Counted only on a stepped clock: a relaxed add, nothing else.
    pub(crate) fn handed(&self) {
        #[cfg(any(feature = "test-support", debug_assertions))]
        if let Some(steps) = &self.test.stepped {
            steps.handed();
        }
    }

    /// The front queued a chunk of commands. A test can run a frame here. Only on a stepped clock.
    pub(crate) fn queued(&self) {
        #[cfg(any(feature = "test-support", debug_assertions))]
        if let Some(steps) = &self.test.stepped {
            steps.queued();
        }
    }

    /// A thread is done with a frame or an ask from its queue: written or drawn, or passed
    /// over. Counted only on a stepped clock.
    pub(crate) fn done(&self) {
        #[cfg(any(feature = "test-support", debug_assertions))]
        if let Some(steps) = &self.test.stepped {
            steps.done();
        }
    }

    /// The tick thread ended, at its end or by an unwind: a wait of the test for the
    /// tick ends. Noted only on a stepped clock.
    pub(crate) fn tick_ended(&self) {
        #[cfg(any(feature = "test-support", debug_assertions))]
        if let Some(steps) = &self.test.stepped {
            steps.ended();
        }
    }

    /// Since the engine started.
    pub(crate) fn now(&self) -> Duration {
        #[cfg(any(feature = "test-support", debug_assertions))]
        if let Some(steps) = &self.test.stepped {
            return steps.now();
        }
        self.start.elapsed()
    }

    /// Waits for the next wake: sleeps `sleep`, then spins until `spin`, if any. A sleep
    /// can wake late, a spin cannot. A stepped clock also returns once `stop` is set.
    #[cfg_attr(
        not(any(feature = "test-support", debug_assertions)),
        expect(unused_variables, reason = "only a stepped clock waits for the test")
    )]
    pub(crate) fn wait(&self, sleep: Duration, spin: Option<Duration>, stop: &EngineLife) {
        #[cfg(any(feature = "test-support", debug_assertions))]
        if let Some(steps) = &self.test.stepped {
            steps.wait(
                spin.unwrap_or_else(|| steps.now().saturating_add(sleep)),
                stop,
            );
            return;
        }
        thread::sleep(sleep.max(LEAST_SLEEP));
        while spin.is_some_and(|until| self.start.elapsed() < until) {
            hint::spin_loop();
        }
    }

    /// The thread of an FX sleeps until `wakes`, shortly before the frame at `shows` that shows its
    /// picture, or until `over`. On a stepped clock the time stands still while the tick waits, so
    /// the test gives the thread the time until `shows` ([`Wakes::written`]).
    #[cfg_attr(
        not(any(feature = "test-support", debug_assertions)),
        expect(unused_variables, reason = "only a stepped clock waits for the test")
    )]
    pub(crate) fn rest(&self, (wakes, shows): (Duration, Duration), over: impl Fn() -> bool) {
        #[cfg(any(feature = "test-support", debug_assertions))]
        if let Some(steps) = &self.test.stepped {
            return steps.rest(shows, over);
        }
        while !over() {
            let left = wakes.saturating_sub(self.start.elapsed());
            if left.is_zero() {
                return;
            }
            thread::park_timeout(left);
        }
    }

    /// The frame time, read at the cutoff: the wake has taken the picture asked for and
    /// the commands published so far. A stepped clock may hold here until the test lets
    /// the wake on, or `stop` is set.
    #[cfg_attr(
        not(any(feature = "test-support", debug_assertions)),
        expect(unused_variables, reason = "only a stepped clock holds at the cutoff")
    )]
    pub(crate) fn cutoff(&self, stop: &EngineLife) -> Duration {
        #[cfg(any(feature = "test-support", debug_assertions))]
        if let Some(steps) = &self.test.stepped {
            steps.cutoff(stop);
        }
        self.now()
    }
}

/// Where the tick writes down each due hand-over and what came of it. Without the
/// feature `test-support` it holds nothing and writes nothing.
pub(crate) struct Trace {
    #[cfg(any(feature = "test-support", debug_assertions))]
    events: Option<rtrb::Producer<Event>>,
}

impl Trace {
    /// Writes nothing down.
    pub(crate) const fn none() -> Self {
        Self {
            #[cfg(any(feature = "test-support", debug_assertions))]
            events: None,
        }
    }

    /// `output` was handed its frame due at `due`, in the wake at `at`.
    #[cfg_attr(
        not(any(feature = "test-support", debug_assertions)),
        expect(unused_variables, reason = "only a test reads the trace")
    )]
    pub(crate) fn handed(&mut self, output: OutputNumber, due: Duration, at: Duration) {
        #[cfg(any(feature = "test-support", debug_assertions))]
        self.write(Event::Handed { output, due, at });
    }

    /// What came of `output`'s frame due at `due`.
    #[cfg_attr(
        not(any(feature = "test-support", debug_assertions)),
        expect(unused_variables, reason = "only a test reads the trace")
    )]
    pub(crate) fn came(&mut self, output: OutputNumber, outcome: Outcome, due: Duration) {
        #[cfg(any(feature = "test-support", debug_assertions))]
        self.write(Event::Came {
            output,
            outcome,
            due,
        });
    }

    /// The presses of `output`'s accepted frame were counted.
    #[cfg_attr(
        not(any(feature = "test-support", debug_assertions)),
        expect(unused_variables, reason = "only a test reads the trace")
    )]
    pub(crate) fn counted(&mut self, output: OutputNumber) {
        #[cfg(any(feature = "test-support", debug_assertions))]
        self.write(Event::Counted { output });
    }

    /// Wait-free, never allocates: a full trace loses the event.
    #[cfg(any(feature = "test-support", debug_assertions))]
    fn write(&mut self, event: Event) {
        if let Some(events) = &mut self.events {
            let _ = events.push(event);
        }
    }
}

/// A clock the test steps, and the trace it reads. Only with the feature `test-support`.
#[cfg(any(feature = "test-support", debug_assertions))]
mod stepped {
    use super::{Clock, EngineLife, Instant, Trace};
    use engine_core::{Outcome, OutputNumber};
    use std::io;
    use std::sync::Arc;
    use std::sync::atomic::{
        AtomicBool, AtomicU8, AtomicU64,
        Ordering::{Acquire, Relaxed, Release, SeqCst},
    };
    use std::thread::{self, Thread};
    use std::time::Duration;

    /// Events the trace holds until the test reads them.
    const EVENTS: usize = 1 << 16;
    /// How often a test that waits for the tick looks again.
    const LOOK: Duration = Duration::from_micros(50);
    /// The longest a held tick sleeps: the test wakes it, but the end of the engine does not.
    const HELD: Duration = Duration::from_millis(10);
    /// The longest a running tick sleeps before it looks at the mode again.
    const PACE: Duration = Duration::from_millis(1);

    /// What the front runs after each chunk that it queues, set once by a test.
    #[expect(
        clippy::disallowed_types,
        reason = "only the thread of the front reads it, and only a test sets it"
    )]
    type AfterChunk = std::sync::OnceLock<Box<dyn Fn() + Send + Sync>>;

    /// Each due hand-over and what came of it, in the order the tick saw them.
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    pub enum Event {
        /// `output` was handed its frame due at `due`, in the wake at `at`.
        Handed {
            output: OutputNumber,
            due: Duration,
            at: Duration,
        },
        /// What came of `output`'s frame due at `due`: from its thread, or `Dropped` at
        /// once when it had no spare box.
        Came {
            output: OutputNumber,
            outcome: Outcome,
            due: Duration,
        },
        /// The presses of `output`'s accepted frame were counted, after the wake's
        /// hand-overs.
        Counted { output: OutputNumber },
    }

    /// What the test lets the tick do.
    #[derive(Clone, Copy, PartialEq, Eq)]
    enum Mode {
        /// Wakes when the engine asks, as long after the last as the wall would take.
        Run = 0,
        /// Waits for the test to let each wake through.
        Hold = 1,
    }

    /// Between the tick and the test. Atomics only. Wait `n` comes before wake `n`; the
    /// tick is waiting while `waits == woke + 1`.
    ///
    /// ```text
    /// waiting (waits = n) --Run: the wall says so / Hold: granted >= n--> woke = n
    ///   --cut = n--> held at the cutoff (at_cut = n) --released >= n--> serving
    ///   --otherwise-------------------------------------------------> serving
    ///   serving --> waiting (waits = n + 1)          any --stop--> on, never held
    /// ```
    pub(super) struct Steps {
        /// The engine's time, nanoseconds since it started.
        now: AtomicU64,
        mode: AtomicU8,
        fail_tick: AtomicBool,
        waits: AtomicU64,
        woke: AtomicU64,
        /// The wait in which the tick last saw `Hold`.
        held: AtomicU64,
        /// The last wake the test let through.
        granted: AtomicU64,
        /// The wake to hold at its cutoff, the wake held there, the last one let on.
        cut: AtomicU64,
        at_cut: AtomicU64,
        released: AtomicU64,
        /// The time the next wake takes in place of the one asked for, if not 0.
        jump: AtomicU64,
        /// The time the waiting tick asked for, nanoseconds since it started.
        asked: AtomicU64,
        /// The threads of the FX have the time until then, nanoseconds since the engine started.
        given: AtomicU64,
        /// Frames and asks that the tick put into the queues of the output threads and of the
        /// threads of the FX, and those that these threads are done with.
        handed: AtomicU64,
        done: AtomicU64,
        /// The tick thread ended: no wake comes again.
        ended: AtomicBool,
        /// What the front runs after each chunk that it queues.
        after_chunk: AfterChunk,
    }

    impl Steps {
        pub(super) fn now(&self) -> Duration {
            Duration::from_nanos(self.now.load(SeqCst))
        }

        fn mode(&self) -> Mode {
            if self.mode.load(SeqCst) == Mode::Hold as u8 {
                Mode::Hold
            } else {
                Mode::Run
            }
        }

        pub(super) fn queued(&self) {
            if let Some(run) = self.after_chunk.get() {
                run();
            }
        }

        pub(super) fn handed(&self) {
            self.handed.fetch_add(1, Relaxed);
        }

        pub(super) fn done(&self) {
            self.done.fetch_add(1, Release);
        }

        pub(super) fn ended(&self) {
            self.ended.store(true, SeqCst);
        }

        /// Only the stepped tick reads this test trigger.
        fn check_failure(&self) {
            assert!(
                !self.fail_tick.load(SeqCst),
                "injected tick failure at a test wake"
            );
        }

        /// The tick's wait until its next wake at `until`.
        pub(super) fn wait(&self, until: Duration, stop: &EngineLife) {
            self.asked
                .store(u64::try_from(until.as_nanos()).unwrap_or(u64::MAX), SeqCst);
            let wait = self.waits.fetch_add(1, SeqCst) + 1;
            let entered = Instant::now();
            let rest = until.saturating_sub(self.now());
            while !stop.get().over() {
                self.check_failure();
                match self.mode() {
                    Mode::Hold => {
                        self.held.store(wait, SeqCst);
                        if self.granted.load(SeqCst) >= wait {
                            break;
                        }
                        thread::park_timeout(HELD);
                    }
                    Mode::Run => {
                        let gone = entered.elapsed();
                        if gone >= rest {
                            break;
                        }
                        thread::sleep((rest - gone).min(PACE));
                    }
                }
            }
            let until = match self.jump.swap(0, SeqCst) {
                0 => u64::try_from(until.as_nanos()).unwrap_or(u64::MAX),
                at => at,
            };
            self.now.fetch_max(until, SeqCst);
            self.woke.store(wait, SeqCst);
        }

        /// The rest of the thread of an FX until the frame at `shows`. A running clock has none.
        pub(super) fn rest(&self, shows: Duration, over: impl Fn() -> bool) {
            let given = || {
                self.now()
                    .max(Duration::from_nanos(self.given.load(SeqCst)))
            };
            while self.mode() == Mode::Hold && given() < shows && !over() {
                thread::sleep(LOOK);
            }
        }

        /// The tick at the cutoff of its wake: held there if the test asked.
        pub(super) fn cutoff(&self, stop: &EngineLife) {
            let wake = self.woke.load(SeqCst);
            if self.cut.load(SeqCst) != wake {
                return;
            }
            self.at_cut.store(wake, SeqCst);
            while self.released.load(SeqCst) < wake && !stop.get().over() {
                self.check_failure();
                thread::park_timeout(HELD);
            }
        }

        fn waiting(&self) -> bool {
            self.waits.load(SeqCst) == self.woke.load(SeqCst) + 1
        }
    }

    /// The test's end of a stepped clock: lets the tick through one wake at a time and
    /// reads what it handed over. Starts running; dropped, it runs again.
    pub struct Wakes {
        steps: Arc<Steps>,
        events: rtrb::Consumer<Event>,
        /// The tick thread, once it runs.
        tick: Option<Thread>,
    }

    /// A stepped clock that starts running, its trace, and the test's end of both.
    #[cfg(feature = "test-support")]
    pub(crate) fn clock() -> (Clock, Trace, Wakes) {
        clock_in(Mode::Run)
    }

    /// A stepped clock held from its start: no wake comes before the first
    /// [`Wakes::wake`].
    pub(crate) fn held() -> (Clock, Trace, Wakes) {
        clock_in(Mode::Hold)
    }

    fn clock_in(mode: Mode) -> (Clock, Trace, Wakes) {
        let steps = Arc::new(Steps {
            now: AtomicU64::new(0),
            mode: AtomicU8::new(mode as u8),
            fail_tick: AtomicBool::new(false),
            waits: AtomicU64::new(0),
            woke: AtomicU64::new(0),
            held: AtomicU64::new(0),
            granted: AtomicU64::new(0),
            cut: AtomicU64::new(0),
            at_cut: AtomicU64::new(0),
            released: AtomicU64::new(0),
            jump: AtomicU64::new(0),
            asked: AtomicU64::new(0),
            given: AtomicU64::new(0),
            handed: AtomicU64::new(0),
            done: AtomicU64::new(0),
            ended: AtomicBool::new(false),
            after_chunk: AfterChunk::new(),
        });
        let (events, read) = rtrb::RingBuffer::new(EVENTS);
        let clock = Clock {
            start: Instant::now(),
            test: Arc::new(super::TestParts {
                stepped: Some(Arc::clone(&steps)),
                #[cfg(feature = "test-support")]
                output_wakes: super::OutputWakes::default(),
            }),
        };
        let trace = Trace {
            events: Some(events),
        };
        (
            clock,
            trace,
            Wakes {
                steps,
                events: read,
                tick: None,
            },
        )
    }

    impl Wakes {
        /// These wakes, of the thread `tick`: a held tick sleeps until [`Wakes`] wakes it, so an idle engine takes no processor time.
        pub(crate) fn of(mut self, tick: &Thread) -> Self {
            self.tick = Some(tick.clone());
            self
        }

        /// The thread of the front runs `run` after each chunk of commands that it queues. Only the
        /// first `run` counts.
        pub fn after_each_chunk(&self, run: impl Fn() + Send + Sync + 'static) {
            let _ = self.steps.after_chunk.set(Box::new(run));
        }

        /// Call it after each change that a held tick waits for.
        fn wake_tick(&self) {
            if let Some(tick) = &self.tick {
                tick.unpark();
            }
        }

        /// Requests an unwind from the real tick on its next wait, including a held cutoff.
        pub fn fail_tick(&self) {
            self.steps.fail_tick.store(true, SeqCst);
            self.wake_tick();
        }

        /// Holds the tick at its next wait: from now on each wake waits for
        /// [`Wakes::wake`] or [`Wakes::cut`]. Returns once the tick holds.
        pub fn hold(&self) -> io::Result<()> {
            self.steps.mode.store(Mode::Hold as u8, SeqCst);
            self.wake_tick();
            self.next().map(drop)
        }

        /// Lets the next wake through, at the time the engine asked for. Returns its
        /// frame time once the tick waits again.
        pub fn wake(&self) -> io::Result<Duration> {
            let wake = self.next()?;
            self.steps.granted.store(wake, SeqCst);
            self.wake_tick();
            self.until(|steps| steps.waits.load(SeqCst) > wake)?;
            Ok(self.steps.now())
        }

        /// Lets the next wake through at `at`, early or late, in place of the time the
        /// engine asked for; never before the last wake. Returns its frame time once the
        /// tick waits again.
        pub fn wake_at(&self, at: Duration) -> io::Result<Duration> {
            let at = u64::try_from(at.as_nanos()).unwrap_or(u64::MAX).max(1);
            self.steps.jump.store(at, SeqCst);
            self.wake()
        }

        /// Moves the engine's time on to `at` while the tick waits, with no wake: what
        /// is sent now is stamped `at` and drained by the next wake.
        pub fn set_time(&self, at: Duration) {
            let at = u64::try_from(at.as_nanos()).unwrap_or(u64::MAX);
            self.steps.now.fetch_max(at, SeqCst);
        }

        /// The engine's time now.
        pub fn now(&self) -> Duration {
            self.steps.now()
        }

        /// The time the next wake asks for, once the tick holds before it.
        pub fn next_at(&self) -> io::Result<Duration> {
            self.next()?;
            Ok(Duration::from_nanos(self.steps.asked.load(SeqCst)))
        }

        /// Waits until each output's thread is done with each frame the tick handed it
        /// so far: the device took it, or the thread passed over it. The thread of each FX gets
        /// the time until the next wake for the picture that the tick asked it for, and has then
        /// drawn it, so the next wake shows it.
        pub fn written(&self) -> io::Result<()> {
            self.written_but(0)
        }

        /// Waits as [`Wakes::written`], but `held` of the pictures asked for may stay undrawn,
        /// because the test itself holds up their scripts.
        pub fn written_but(&self, held: u64) -> io::Result<()> {
            let next = self.steps.asked.load(SeqCst);
            self.steps.given.fetch_max(next, SeqCst);
            // The tick waits: no hand-over comes until the next wake.
            let handed = self.steps.handed.load(Relaxed);
            self.until(|steps| steps.done.load(Acquire) + held >= handed)
        }

        /// The number of the last wake: the frame it made.
        pub fn woke(&self) -> u64 {
            self.steps.woke.load(SeqCst)
        }

        /// Lets the next wake through and holds it at its cutoff: what is sent now is
        /// in the next frame. Returns its frame time. [`Wakes::finish`] lets it on.
        pub fn cut(&self) -> io::Result<Duration> {
            let wake = self.next()?;
            self.steps.cut.store(wake, SeqCst);
            self.steps.granted.store(wake, SeqCst);
            self.wake_tick();
            self.until(|steps| steps.at_cut.load(SeqCst) == wake)?;
            Ok(self.steps.now())
        }

        /// Lets the wake held at its cutoff on. Returns once the tick waits again.
        pub fn finish(&self) -> io::Result<()> {
            let wake = self.steps.at_cut.load(SeqCst);
            self.steps.released.store(wake, SeqCst);
            self.wake_tick();
            self.until(|steps| steps.waits.load(SeqCst) > wake)
        }

        /// The tick wakes on its own again, paced by the wall.
        pub fn run(&self) {
            self.steps.mode.store(Mode::Run as u8, SeqCst);
            let held = self.steps.at_cut.load(SeqCst);
            self.steps.released.fetch_max(held, SeqCst);
            self.wake_tick();
        }

        /// What happened since the last call: each due hand-over and what came of it,
        /// in order. The trace holds [`EVENTS`]; more are lost until it is read.
        pub fn events(&mut self) -> Vec<Event> {
            let mut events = Vec::new();
            while let Ok(event) = self.events.pop() {
                events.push(event);
            }
            events
        }

        /// The number of the next wake, once the tick holds before it.
        fn next(&self) -> io::Result<u64> {
            self.until(|steps| {
                steps.waiting() && steps.held.load(SeqCst) == steps.waits.load(SeqCst)
            })?;
            Ok(self.steps.woke.load(SeqCst) + 1)
        }

        /// Waits until `done`, as long as the tick takes. Fails once the tick thread
        /// ended: no wake comes again.
        fn until(&self, done: impl Fn(&Steps) -> bool) -> io::Result<()> {
            while !done(&self.steps) {
                if self.steps.ended.load(SeqCst) {
                    return Err(io::Error::other("the tick thread ended"));
                }
                thread::sleep(LOOK);
            }
            Ok(())
        }
    }

    impl Drop for Wakes {
        fn drop(&mut self) {
            self.run();
        }
    }
}

#[cfg(feature = "test-support")]
pub(crate) use stepped::clock as stepped;
#[cfg(any(feature = "test-support", debug_assertions))]
pub(crate) use stepped::held;
