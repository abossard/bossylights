use crate::before::BeforeMasters;
use crate::grown::Grown;
use crate::life::{self, EngineLife};
use crate::output_wait::OutputWaits;
use crate::wake::Clock;
use std::sync::Arc;
#[cfg(any(test, feature = "test-support"))]
use std::sync::atomic::AtomicBool;
use std::sync::atomic::{AtomicU16, AtomicU32, AtomicU64, Ordering};
use std::thread;
use std::time::Duration;

/// What the tick says of the play in a slot.
#[derive(Default)]
pub(crate) struct SharedPlay {
    /// The last generation that ended, including waits cancelled and
    /// once-uses that finished before the sender observed them.
    pub(crate) ended: AtomicU32,
    /// FIFO command number of the frozen version.
    pub(crate) kept: AtomicU64,
    /// The last generation that went into its Fade out (A 40).
    pub(crate) fading: AtomicU32,
    /// The last generation that no longer waits for its Start: it takes Go and Back.
    pub(crate) launched: AtomicU32,
    /// The cue of each row of Go and Back of the play, in the last frame, and in a chase the
    /// cue that shows in the place of the first row.
    pub(crate) cues: [AtomicU16; engine_core::LEVELS],
    /// The last generation that gave no channel in a picture, because newer plays have them all, else 0
    /// ([`crate::Engine::cover`]).
    pub(crate) covered: AtomicU32,
}

/// Between the threads of the engine. The tick uses the atomics only.
pub(crate) struct Shared {
    /// The engine's life ([`life::Life`]): lanes send only while it runs.
    pub(crate) life: Arc<EngineLife>,
    pub(crate) waits: Arc<OutputWaits>,
    /// Odd from just before the FIFO cutoff until this wake has handed all due frames.
    pub(crate) wake: AtomicU64,
    /// Boxes the free thread freed, so far.
    pub(crate) freed: AtomicU64,
    /// Of them, the devices. A plan the tick thread sends back on its own is counted
    /// in `freed` before the front counts it, so an opening counts devices only.
    pub(crate) devices_freed: AtomicU64,
    /// Changes the sender ended, so far ([`crate::Sender::revise`]). A wake reads it at its cutoff.
    pub(crate) revision: AtomicU64,
    /// By slot.
    pub(crate) plays: Grown<SharedPlay>,
    /// Tail of the most recently completed frame. Prefix work can then be reused.
    pub(crate) applied: AtomicU64,
    /// Wakes that said all that they have to say of the plays.
    pub(crate) told: AtomicU64,
    /// The output of the last frame before the masters: the tick writes it, the front reads
    /// it for Record (A 126).
    pub(crate) before_masters: BeforeMasters,
    /// A test holds the free thread: what goes back is not freed while set.
    #[cfg(any(test, feature = "test-support"))]
    pub(crate) stalled: AtomicBool,
}

impl Shared {
    /// Nothing happened yet.
    pub(crate) fn new(clock: &Clock) -> Self {
        Self {
            life: Arc::new(EngineLife::new()),
            waits: Arc::new(OutputWaits::new(clock.clone())),
            wake: AtomicU64::new(0),
            freed: AtomicU64::new(0),
            devices_freed: AtomicU64::new(0),
            revision: AtomicU64::new(0),
            plays: Grown::default(),
            applied: AtomicU64::new(0),
            told: AtomicU64::new(0),
            before_masters: BeforeMasters::default(),
            #[cfg(any(test, feature = "test-support"))]
            stalled: AtomicBool::new(false),
        }
    }

    /// Order FIFO publication against the tick's next cutoff. Both operations
    /// update this same atomic so a later cutoff sees the published command.
    pub(crate) fn published(&self) -> Option<u64> {
        let wake = self.wake.fetch_add(0, Ordering::AcqRel);
        (life::phase(wake) == life::Phase::Handing).then_some(wake)
    }

    /// A wake already past its cutoff may still owe the old lane a frame.
    /// Only the thread completing the handoff waits, never the tick or publisher.
    pub(crate) fn finish_wake(&self, unfinished: Option<u64>) {
        let Some(wake) = unfinished else { return };
        while self.wake.load(Ordering::Acquire) == wake && self.life.get().sends() {
            thread::sleep(Duration::from_millis(1));
        }
    }
}
