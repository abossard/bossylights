//! The place of the last audio values for the render part (AUDIO-VALUES-SHARE).
//!
//! The input part writes each `Values` of the analysis to the place with the engine time at
//! which its block ends. The place holds the last 4 blocks. The render part reads them from its
//! own thread: a frame of the engine time F gets the newest block that ends at or before F, so
//! virtual time and real time read the same block (`PLAN-PARALLEL.md`, section 3, path 1). The
//! newest wins: the place is not a queue, and the events of `Values` are counts, so a reader
//! loses no event.
//!
//! No part waits on a lock, as with `Held` in `crates/engine/src/lane.rs`. The place has 5
//! buffers of atomic words and the count of the `Values` that the writer published. The block
//! of a count is in the buffer of that count. The last 4 counts have 4 buffers, and the writer
//! fills the fifth buffer, then swaps the count. When the writer comes back to a buffer during
//! a read of it, the read starts again with the newest count. Thus a read gives no mix of 2
//! blocks.

use audio::{Bank, Events, Pitch, Powers, Tempo, Values, Volume};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU32, AtomicU64, Ordering, fence};

/// One `Values` as atomic words, with the end time of its block.
struct Buffer {
    /// The engine time at which the block ends, in nanoseconds since the engine started.
    end: AtomicI64,
    /// `block`, then the counts of `events`: onset, beat and kick.
    counts: [AtomicU64; 4],
    gate_open: AtomicBool,
    /// True while `tempo.bpm` is `Some`.
    has_bpm: AtomicBool,
    /// The bits of the number of `tempo.bpm`.
    bpm: AtomicU32,
    /// One word for each number of [`floats`], in its order.
    floats: Box<[AtomicU32]>,
}

impl Buffer {
    fn new() -> Self {
        Self {
            end: AtomicI64::new(0),
            counts: std::array::from_fn(|_| AtomicU64::new(0)),
            gate_open: AtomicBool::new(false),
            has_bpm: AtomicBool::new(false),
            bpm: AtomicU32::new(0),
            floats: floats(&mut Values::default())
                .map(|_| AtomicU32::new(0))
                .collect(),
        }
    }

    fn write(&self, end: i64, values: &Values) {
        let mut values = *values;
        let Events { onset, beat, kick } = values.events;
        self.end.store(end, Ordering::Relaxed);
        for (to, count) in self.counts.iter().zip([values.block, onset, beat, kick]) {
            to.store(count, Ordering::Relaxed);
        }
        self.gate_open.store(values.gate_open, Ordering::Relaxed);
        let bpm = values.tempo.bpm;
        self.has_bpm.store(bpm.is_some(), Ordering::Relaxed);
        self.bpm
            .store(bpm.unwrap_or_default().to_bits(), Ordering::Relaxed);
        for (to, float) in self.floats.iter().zip(floats(&mut values)) {
            to.store(float.to_bits(), Ordering::Relaxed);
        }
    }

    fn read(&self) -> (i64, Values) {
        let [block, onset, beat, kick] = self
            .counts
            .each_ref()
            .map(|count| count.load(Ordering::Relaxed));
        let bpm = f32::from_bits(self.bpm.load(Ordering::Relaxed));
        let mut values = Values {
            block,
            gate_open: self.gate_open.load(Ordering::Relaxed),
            events: Events { onset, beat, kick },
            tempo: Tempo {
                bpm: self.has_bpm.load(Ordering::Relaxed).then_some(bpm),
                confidence: 0.0,
            },
            ..Values::default()
        };
        for (float, from) in floats(&mut values).zip(&*self.floats) {
            *float = f32::from_bits(from.load(Ordering::Relaxed));
        }
        (self.end(), values)
    }

    fn end(&self) -> i64 {
        self.end.load(Ordering::Relaxed)
    }
}

/// Each `f32` of `values` but `tempo.bpm`, in the order of the words of a buffer. A new field
/// of `Values` stops the build here until the place stores it.
fn floats(values: &mut Values) -> impl Iterator<Item = &mut f32> {
    let Values {
        block: _,
        gate_open: _,
        volume:
            Volume {
                raw_rms,
                rms_db,
                peak_db,
                normalised,
            },
        powers,
        powers_raw,
        banks,
        onset_level,
        events: Events {
            onset: _,
            beat: _,
            kick: _,
        },
        tempo: Tempo { bpm: _, confidence },
        pitch: Pitch {
            hz,
            confidence: clarity,
        },
    } = values;
    let powers = [powers, powers_raw].into_iter().flat_map(
        |Powers {
             beat,
             bass,
             low,
             mid,
             high,
         }| [beat, bass, low, mid, high],
    );
    let banks = banks.iter_mut().flat_map(
        |Bank {
             min_hz,
             max_hz,
             centres_hz,
             processed,
             novelty,
         }| {
            [min_hz, max_hz]
                .into_iter()
                .chain(centres_hz)
                .chain(processed)
                .chain(novelty)
        },
    );
    [
        raw_rms,
        rms_db,
        peak_db,
        normalised,
        onset_level,
        confidence,
        hz,
        clarity,
    ]
    .into_iter()
    .chain(powers)
    .chain(banks)
}

/// The blocks that the place holds.
const BLOCKS: u64 = 4;
/// The buffers of the last [`BLOCKS`] blocks, and the buffer that the writer fills.
const BUFFERS: u64 = BLOCKS + 1;

/// The buffers, and the count of the `Values` that the writer published. The block of a count
/// is in the buffer of that count.
struct Shared {
    buffers: [Buffer; BUFFERS as usize],
    published: AtomicU64,
}

impl Shared {
    fn buffer(&self, count: u64) -> &Buffer {
        &self.buffers[(count % BUFFERS) as usize]
    }
}

/// The place where the render part reads the last `Values` of the analysis.
#[derive(Clone)]
pub struct Place {
    shared: Arc<Shared>,
}

impl Place {
    /// The newest `Values` that the input part wrote, with the engine time at which its block
    /// ends, in nanoseconds since the engine started. `None` before the first block. It waits
    /// on no lock, and the input part does not wait for it.
    pub fn read(&self) -> Option<(i64, Values)> {
        self.read_at(i64::MAX)
    }

    /// The newest `Values` of the last 4 blocks that ends at or before the engine time `time`,
    /// with the engine time at which its block ends, in nanoseconds since the engine started.
    /// `None` when no block of the 4 ends by `time`. It waits on no lock, and the input part
    /// does not wait for it.
    pub fn read_at(&self, time: i64) -> Option<(i64, Values)> {
        let shared = &*self.shared;
        loop {
            let newest = shared.published.load(Ordering::Acquire);
            let held = newest.saturating_sub(BLOCKS) + 1..=newest;
            let oldest = *held.start();
            let count = held.rev().find(|count| shared.buffer(*count).end() <= time);
            let read = count.map(|count| shared.buffer(count).read());
            // The writer comes back to the buffer of a count with the write of that count plus
            // `BUFFERS`. A read that saw a word of that write sees at least the count before it.
            // The buffer of the oldest count that this read used is the first that the writer
            // comes back to.
            fence(Ordering::Acquire);
            if shared.published.load(Ordering::Relaxed) < count.unwrap_or(oldest) + BUFFERS - 1 {
                return read;
            }
        }
    }
}

/// The one writer of a place: the input part.
pub(crate) struct Writer {
    shared: Arc<Shared>,
    published: u64,
}

impl Writer {
    /// A writer of a new place, which holds no `Values`.
    pub(crate) fn new() -> Self {
        Self {
            shared: Arc::new(Shared {
                buffers: std::array::from_fn(|_| Buffer::new()),
                published: AtomicU64::new(0),
            }),
            published: 0,
        }
    }

    /// The place that this writer writes.
    pub(crate) fn place(&self) -> Place {
        Place {
            shared: Arc::clone(&self.shared),
        }
    }

    /// Makes `values` the newest, with the engine time `end` at which its block ends.
    pub(crate) fn write(&mut self, end: i64, values: &Values) {
        let count = self.published + 1;
        // A read that sees a word of this write also sees the count of the write before it.
        fence(Ordering::Release);
        self.shared.buffer(count).write(end, values);
        self.shared.published.store(count, Ordering::Release);
        self.published = count;
    }
}
