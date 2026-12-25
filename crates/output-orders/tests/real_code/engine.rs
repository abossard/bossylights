//! The engine as `crates/engine/src/lib.rs` puts it together: its start and its end. A
//! product file can only be a module here, and `lib.rs` is a crate root, so this is a copy.
//! `the_copy_of_the_engine_root_is_the_product` compares its end word by word.

use super::front::{Open, Sender, free, recover};
use super::life::{EngineLife, LifeEvent, TickGuard};
use super::output_wait::OutputWaits;
use super::tick::{Ticker, TickerStart};
use super::wake::{Clock, Trace};
use super::*;
use std::thread::JoinHandle;

/// The running engine. Dropping it stops the tick thread.
pub struct Engine {
    shared: Arc<Shared>,
    tick: Option<JoinHandle<Ticker>>,
    free: Option<JoinHandle<()>>,
    retry: Option<JoinHandle<()>>,
}

impl Engine {
    /// `Engine::start_on`, without the reader of pictures and the beats of the tempo sources.
    pub fn start(universes: Universes, open: Open) -> io::Result<(Self, Sender)> {
        let clock = Clock::wall();
        let shared = Arc::new(Shared {
            life: Arc::new(EngineLife::new()),
            waits: Arc::new(OutputWaits::new(clock.clone())),
            wake: AtomicU64::new(0),
            freed: AtomicU64::new(0),
            plan_bytes_freed: AtomicU64::new(0),
            devices_freed: AtomicU64::new(0),
            revision: AtomicU64::new(0),
            ended: [const { AtomicU32::new(0) }; PLAYS],
            kept: [const { AtomicU64::new(0) }; PLAYS],
            fading: [const { AtomicU32::new(0) }; PLAYS],
            launched: [const { AtomicU32::new(0) }; PLAYS],
            leaving: [const { AtomicUsize::new(0) }; PLAYS],
            applied: AtomicU64::new(0),
            before_masters: before::BeforeMasters::new(),
            #[cfg(any(test, feature = "test-support"))]
            stalled: AtomicBool::new(false),
        });
        let (hand, _queues) = publication::hand_over();
        let (commands, incoming) = rtrb::RingBuffer::new(QUEUE);
        let (_beats, heard) = rtrb::RingBuffer::new(QUEUE);
        let (_reads, decoded) = rtrb::RingBuffer::new(QUEUE);
        let (_follows, led) = rtrb::RingBuffer::new(QUEUE);
        let (outgoing, retired) = rtrb::RingBuffer::new(RETIRED);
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
        let (records, _, _) = super::records::rings();
        let (lanes, _, starts) = super::fx_lane::lanes(&clock); // no thread draws: no FX runs here
        let ticker = Ticker::new(TickerStart {
            records,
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
            trace: Trace::none(),
        })?;
        let life = Arc::clone(&shared.life);
        let ended = clock.clone();
        let (tick, _) = rt_thread::spawn("tick", move |priority| {
            let mut ticker = ticker;
            // The joiner owns device cleanup, even on unwind. A failed ticker is only dropped.
            let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                let _unwinds = TickGuard(&life);
                ticker.run(priority);
            }));
            ended.tick_ended();
            ticker
        })?;
        let (sender, _in_flight) = Sender::new(
            universes,
            open,
            retry,
            commands,
            Arc::clone(&shared),
            free.thread().clone(),
            clock,
            starts,
        );
        let engine = Self {
            shared,
            tick: Some(tick),
            free: Some(free),
            retry: Some(retry_worker),
        };
        Ok((engine, sender))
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
