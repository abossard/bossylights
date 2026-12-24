use crate::before::BeforeMasters;
use crate::life::{self, EngineLife};
use crate::output_wait::OutputWaits;
use engine_core::PLAYS;
use std::sync::Arc;
#[cfg(any(test, feature = "test-support"))]
use std::sync::atomic::AtomicBool;
use std::sync::atomic::{AtomicU32, AtomicU64, AtomicUsize, Ordering};
use std::thread;
use std::time::Duration;

/// Between the threads of the engine. Atomics only.
pub(crate) struct Shared {
    /// The engine's life ([`life::Life`]): lanes send only while it runs.
    pub(crate) life: Arc<EngineLife>,
    pub(crate) waits: Arc<OutputWaits>,
    /// Odd from just before the FIFO cutoff until this wake has handed all due frames.
    pub(crate) wake: AtomicU64,
    /// Boxes the free thread freed, so far.
    pub(crate) freed: AtomicU64,
    pub(crate) plan_bytes_freed: AtomicU64,
    /// Of them, the devices. A plan the tick thread sends back on its own is counted
    /// in `freed` before the front counts it, so an opening counts devices only.
    pub(crate) devices_freed: AtomicU64,
    /// Changes the sender ended, so far ([`crate::Sender::revise`]). A wake reads it at its cutoff.
    pub(crate) revision: AtomicU64,
    /// The last generation ended in each slot, including waits cancelled and
    /// once-uses that finished before the sender observed them.
    pub(crate) ended: [AtomicU32; PLAYS],
    /// FIFO command number of the version frozen in each slot.
    pub(crate) kept: [AtomicU64; PLAYS],
    /// The last generation in each slot that went into its Fade out (A 40).
    pub(crate) fading: [AtomicU32; PLAYS],
    /// The last generation in each slot that no longer waits for its Start: it takes Go and Back.
    pub(crate) launched: [AtomicU32; PLAYS],
    /// The FX of each slot that still fade out after a Go or Back, in the last frame (FX-ITEM).
    pub(crate) leaving: [AtomicUsize; PLAYS],
    /// Tail of the most recently completed frame. Prefix work can then be reused.
    pub(crate) applied: AtomicU64,
    /// The output of the last frame before the masters: the tick writes it, the front reads
    /// it for Record (A 126).
    pub(crate) before_masters: BeforeMasters,
    /// A test holds the free thread: what goes back is not freed while set.
    #[cfg(any(test, feature = "test-support"))]
    pub(crate) stalled: AtomicBool,
}

impl Shared {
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
