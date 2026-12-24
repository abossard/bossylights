//! The way of the records to a reader (ENGINE-RECORDS): one ring for the tick, and one for the
//! arrivals of the inputs. A write never waits and never allocates. A full ring loses the record:
//! its writer counts it and goes on.

use engine_core::record::{Part, Record, What};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

/// The records of each ring that wait for the reader: 26 s of the garage rig with 4 cue stacks.
const ROOM: usize = 16_384;

/// The reader's end ([`crate::Engine::records`]).
pub struct Records {
    tick: rtrb::Consumer<Record>,
    inputs: rtrb::Consumer<Record>,
    lost: Arc<AtomicU64>,
}

impl Records {
    /// Gives each record that waits to `each`, those of one thread in the order in which it wrote
    /// them. An arrival before an engine frame comes before the record of this frame. Returns how
    /// many records the engine lost since its start.
    pub fn take(&mut self, mut each: impl FnMut(Record)) -> u64 {
        let of_tick = self.tick.slots();
        while let Ok(record) = self.inputs.pop() {
            each(record);
        }
        for _ in 0..of_tick {
            if let Ok(record) = self.tick.pop() {
                each(record);
            }
        }
        self.lost.load(Ordering::Relaxed)
    }
}

/// The end of the inputs ([`crate::Beats`]).
pub(crate) struct Arrivals {
    ring: rtrb::Producer<Record>,
    lost: Arc<AtomicU64>,
}

impl Arrivals {
    /// Data of `part` came at the engine time `at`, in nanoseconds.
    pub(crate) fn came(&mut self, part: Part, at: i64) {
        let at = Duration::from_nanos(u64::try_from(at).unwrap_or(0));
        if self
            .ring
            .push(Record::new(at, 0, What::Came { part }))
            .is_err()
        {
            self.lost.fetch_add(1, Ordering::Relaxed);
        }
    }
}

/// The tick's end.
pub(crate) struct Writer {
    ring: rtrb::Producer<Record>,
    /// All the lost records.
    lost: Arc<AtomicU64>,
    /// The lost records that the reader does not know of, and the time of the first.
    untold: Option<(u32, u64)>,
    /// The reader got a [`What::Lost`] since the last [`Writer::recovered`].
    recovered: bool,
}

pub(crate) fn rings() -> (Writer, Arrivals, Records) {
    let (writer, tick) = rtrb::RingBuffer::new(ROOM);
    let (arrivals, inputs) = rtrb::RingBuffer::new(ROOM);
    let lost = Arc::new(AtomicU64::new(0));
    (
        Writer {
            ring: writer,
            lost: Arc::clone(&lost),
            untold: None,
            recovered: false,
        },
        Arrivals {
            ring: arrivals,
            lost: Arc::clone(&lost),
        },
        Records { tick, inputs, lost },
    )
}

impl Writer {
    /// Writes `record`. After a full ring, the number of the lost records goes before it.
    pub(crate) fn write(&mut self, record: Record) {
        if let Some((count, at)) = self.untold {
            let cause = record.cause;
            let what = What::Lost { count };
            if self.ring.push(Record { at, cause, what }).is_ok() {
                self.untold = None;
                self.recovered = true;
            }
        }
        if self.untold.is_none() && self.ring.push(record).is_ok() {
            return;
        }
        let (count, at) = self.untold.unwrap_or((0, record.at));
        self.untold = Some((count.saturating_add(1), at));
        self.lost.fetch_add(1, Ordering::Relaxed);
    }

    /// Whether the reader lost records since the last call, and can take new ones.
    pub(crate) fn recovered(&mut self) -> bool {
        std::mem::take(&mut self.recovered)
    }
}
