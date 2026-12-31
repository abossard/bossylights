//! Live output waits. The front knows when each press in the FIFO arrived at the engine. The tick knows the
//! first deadline of each attachment. Only the device thread knows that it took a frame.
//! The reader joins those facts without asking the tick for a picture or a wake.

use crate::grown::Grown;
use crate::lane::{BOXES, Prefix};
use crate::{Clock, Output, QUEUE};
use engine_core::health::{OutputGap, OutputWait};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering, fence};
use std::sync::{Arc, PoisonError, Weak};
use std::time::Duration;

fn nanos(time: Duration) -> u64 {
    u64::try_from(time.as_nanos()).unwrap_or(u64::MAX)
}

/// A frame's prefix and its next deadline. A held buffer publishes these with its bytes.
#[derive(Default)]
pub(crate) struct Point {
    slot: AtomicUsize,
    generation: AtomicU64,
    presses: AtomicU64,
    next: AtomicU64,
}

impl Point {
    pub(crate) fn write(&self, prefix: Prefix, next: Duration) {
        self.slot.store(prefix.attachment.0, Ordering::Relaxed);
        self.generation
            .store(prefix.attachment.1, Ordering::Relaxed);
        self.presses.store(prefix.presses, Ordering::Relaxed);
        self.next.store(nanos(next), Ordering::Relaxed);
    }

    pub(crate) fn read(&self) -> (Prefix, Duration) {
        let prefix = Prefix {
            attachment: (
                self.slot.load(Ordering::Relaxed),
                self.generation.load(Ordering::Relaxed),
            ),
            presses: self.presses.load(Ordering::Relaxed),
        };
        (
            prefix,
            Duration::from_nanos(self.next.load(Ordering::Relaxed)),
        )
    }
}

/// The last acceptance (or the start of a new attachment). `next` follows the actual
/// schedule. `pressed` is when the device took the first frame with the last press of the prefix,
/// 0 before the first press. `unpaid` excludes whole periods already reported during catch-up.
#[derive(Clone, Copy, Default)]
struct Progress {
    prefix: Prefix,
    next: Duration,
    pressed: u64,
    period: u64,
    unpaid: u64,
    gap: u64,
}

impl Progress {
    fn accepted(self, prefix: Prefix, next: Duration, at: Duration) -> Self {
        let late = nanos(at).saturating_sub(self.unpaid);
        let missed = late >= self.period;
        let through = if missed {
            nanos(at) - late % self.period
        } else {
            self.unpaid
        };
        let pressed = if prefix.presses == self.prefix.presses {
            self.pressed
        } else {
            nanos(at)
        };
        Self {
            prefix,
            next,
            pressed,
            unpaid: nanos(next).max(through),
            gap: if missed { late } else { self.gap },
            ..self
        }
    }

    fn wait(self, now: Duration, press: Option<Duration>) -> OutputWait {
        OutputWait {
            overdue: now.saturating_sub(self.next),
            press: press.map(|at| now.saturating_sub(at)),
            last_gap: (self.gap != 0).then(|| OutputGap {
                duration: Duration::from_nanos(self.gap),
                missed: self.gap / self.period,
            }),
        }
    }
}

#[derive(Default)]
struct Record {
    point: Point,
    pressed: AtomicU64,
    period: AtomicU64,
    unpaid: AtomicU64,
    gap: AtomicU64,
}

/// One writer. Prepare the next record without invalidating the last one. If the
/// writer stops mid-publication, Load can still read the last completed receipt.
#[derive(Default)]
struct Published {
    turn: AtomicU64,
    even: Record,
    odd: Record,
}

impl Published {
    fn record(&self, turn: u64) -> &Record {
        if turn.is_multiple_of(2) {
            &self.even
        } else {
            &self.odd
        }
    }

    fn write(&self, progress: Progress) {
        let turn = self.turn.load(Ordering::Relaxed).wrapping_add(1);
        let record = self.record(turn);
        // Order the previous turn before reusing the older record. A reader that
        // sees any of these stores must also see that its turn changed.
        fence(Ordering::Release);
        record.point.write(progress.prefix, progress.next);
        record.pressed.store(progress.pressed, Ordering::Relaxed);
        record.period.store(progress.period, Ordering::Relaxed);
        record.unpaid.store(progress.unpaid, Ordering::Relaxed);
        record.gap.store(progress.gap, Ordering::Relaxed);
        self.turn.store(turn, Ordering::Release);
    }

    fn presses(&self) -> u64 {
        self.record(self.turn.load(Ordering::Acquire))
            .point
            .presses
            .load(Ordering::Relaxed)
    }

    fn read(&self) -> Option<Progress> {
        let turn = self.turn.load(Ordering::Acquire);
        let record = self.record(turn);
        let (prefix, next) = record.point.read();
        let progress = Progress {
            prefix,
            next,
            pressed: record.pressed.load(Ordering::Relaxed),
            period: record.period.load(Ordering::Relaxed),
            unpaid: record.unpaid.load(Ordering::Relaxed),
            gap: record.gap.load(Ordering::Relaxed),
        };
        fence(Ordering::Acquire);
        (self.turn.load(Ordering::Relaxed) == turn).then_some(progress)
    }
}

/// One per lane, so a retired device cannot overwrite its replacement's receipt.
#[derive(Default)]
pub(crate) struct Receipts {
    start: Published,
    taken: Published,
    /// Each box and the sealed frame can still become the last accepted prefix.
    pending: [AtomicU64; BOXES + 1],
}

impl Receipts {
    pub(crate) fn attach(&self, prefix: Prefix, output: Output) {
        self.start.write(Progress {
            prefix,
            next: output.deadline(),
            pressed: 0,
            period: nanos(output.period()),
            unpaid: nanos(output.deadline()),
            gap: 0,
        });
    }

    pub(crate) fn pending(&self, index: usize, prefix: Prefix) {
        if let Some(place) = self.pending.get(index) {
            place.store(prefix.presses, Ordering::Release);
        }
    }

    /// The worker calls this only on acceptance, before returning the box. The start can
    /// change under a write only if this lane moved or the output was set again.
    pub(crate) fn accepted(&self, prefix: Prefix, next: Duration, at: Duration) {
        let Some(previous) = self
            .taken
            .read()
            .filter(|p| p.prefix.attachment == prefix.attachment)
            .or_else(|| {
                self.start
                    .read()
                    .filter(|p| p.prefix.attachment == prefix.attachment)
            })
        else {
            return;
        };
        self.taken.write(previous.accepted(prefix, next, at));
    }

    fn progress(&self) -> Option<Progress> {
        for _ in 0..=BOXES {
            if let (Some(start), Some(taken)) = (self.start.read(), self.taken.read()) {
                return Some(if start.prefix.attachment == taken.prefix.attachment {
                    taken
                } else {
                    start
                });
            }
        }
        None
    }
}

/// The front retains the recent FIFO, and the last stamp of each prefix that can still
/// matter and the one after it. A device can stall for arbitrarily many admissions, even inside a write.
#[derive(Default)]
struct History {
    lanes: Vec<Weak<Receipts>>,
    presses: Vec<(u64, Duration)>,
    total: u64,
}

impl History {
    fn trim(&mut self) {
        // One wake can be applying a full queue while the front fills the next.
        let recent = self.total.saturating_sub(2 * QUEUE as u64);
        let mut prefixes = Vec::new();
        for lane in self.lanes.iter().filter_map(Weak::upgrade) {
            // Read the boxes first. Before the tick can reuse a box the worker has
            // published its receipt, so even a concurrent acceptance is covered.
            prefixes.extend(lane.pending.iter().map(|p| p.load(Ordering::Acquire)));
            prefixes.push(lane.start.presses());
            prefixes.push(lane.taken.presses());
        }
        let stamps = |prefix: u64| [prefix.wrapping_sub(1), prefix];
        let mut keep: Vec<u64> = prefixes.into_iter().flat_map(stamps).collect();
        keep.sort_unstable();
        self.presses
            .retain(|(number, _)| *number >= recent || keep.binary_search(number).is_ok());
    }

    /// The press `number` and the later ones, from the oldest.
    fn from(&self, number: u64) -> Option<&[(u64, Duration)]> {
        let place = self
            .presses
            .binary_search_by_key(&number, |(number, _)| *number);
        self.presses.get(place.ok()?..)
    }
}

/// What Load shows of one output, without the tick.
#[derive(Clone, Copy)]
pub struct OutputReading {
    /// Which picture can supply its completed summaries.
    pub generation: u64,
    pub wait: OutputWait,
    /// The time from the arrival of the last press to its frame at the device. `None` until the
    /// device took a press.
    pub last_press: Option<Duration>,
}

/// A read handle for Load. Only the front, opening workers and readers use the history.
#[expect(
    clippy::disallowed_types,
    reason = "the tick and device threads use only atomics"
)]
pub struct OutputWaits {
    clock: Clock,
    /// The generation of each output that the picture shows, by slot.
    visible: Grown<AtomicU64>,
    history: std::sync::Mutex<History>,
}

impl OutputWaits {
    pub(crate) fn new(clock: Clock) -> Self {
        Self {
            clock,
            visible: Default::default(),
            history: Default::default(),
        }
    }

    pub(crate) fn lane(&self) -> Arc<Receipts> {
        let lane = Arc::new(Receipts::default());
        let mut history = self.history.lock().unwrap_or_else(PoisonError::into_inner);
        history.lanes.retain(|lane| lane.strong_count() != 0);
        history.lanes.push(Arc::downgrade(&lane));
        lane
    }

    /// Makes the place of the output at `slot`. Not on the tick.
    pub(crate) fn make(&self, slot: usize) {
        self.visible.make(slot);
    }

    pub(crate) fn visible(&self, slot: usize, generation: u64) {
        if let Some(place) = self.visible.get(slot) {
            place.store(generation, Ordering::Release);
        }
    }

    /// The time of the engine clock: when bytes of a client arrive.
    pub fn now(&self) -> Duration {
        self.clock.now()
    }

    /// `count` presses that arrived at the engine at `arrived` enter the FIFO.
    pub(crate) fn admitted(&self, count: usize, arrived: Duration) {
        if count == 0 {
            return;
        }
        let mut history = self.history.lock().unwrap_or_else(PoisonError::into_inner);
        if history.presses.len() >= 4 * QUEUE {
            history.trim();
        }
        for _ in 0..count {
            let number = history.total;
            history.presses.push((number, arrived));
            history.total = number.wrapping_add(1);
        }
    }

    /// How many presses entered the FIFO.
    #[cfg(feature = "test-support")]
    pub(crate) fn pressed(&self) -> u64 {
        let history = self.history.lock();
        history.unwrap_or_else(PoisonError::into_inner).total
    }

    /// Sample all outputs on one engine clock. A detached output has no row, even in an old
    /// picture.
    pub fn read(&self) -> Vec<Option<OutputReading>> {
        let mut rows = vec![None; self.visible.iter().count()];
        let history = self.history.lock().unwrap_or_else(PoisonError::into_inner);
        let now = self.clock.now();
        for lane in history.lanes.iter().filter_map(Weak::upgrade) {
            let Some(progress) = lane.progress() else {
                continue;
            };
            let (slot, generation) = progress.prefix.attachment;
            if generation == 0
                || !self
                    .visible
                    .get(slot)
                    .is_some_and(|v| v.load(Ordering::Acquire) == generation)
            {
                continue;
            }
            let presses = progress.prefix.presses;
            let press = history
                .from(presses)
                // A press behind an edit of its desk can enter after a press that arrived later.
                .and_then(|waiting| waiting.iter().map(|&(_, arrived)| arrived).min());
            let last_press = (progress.pressed != 0)
                .then(|| history.from(presses.wrapping_sub(1))?.first())
                .flatten()
                .map(|&(_, arrived)| {
                    Duration::from_nanos(progress.pressed).saturating_sub(arrived)
                });
            if let Some(row) = rows.get_mut(slot) {
                *row = Some(OutputReading {
                    generation,
                    wait: progress.wait(now, press),
                    last_press,
                });
            }
        }
        rows
    }
}
