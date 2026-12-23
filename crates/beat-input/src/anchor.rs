//! The rule for the drift between the clock of a device and the engine clock
//! (BEAT-ANCHOR-DRIFT).
//!
//! The end of each block comes 1 block after the end before it, plus a small shift to the
//! measured end: 1/64 of the distance, and at most 1/1000 of a block. The time of a block thus
//! makes no step and always rises. A device that is up to 1000 ppm off stays in 1.1 ms of the
//! engine clock, and a stamp that is not exact moves the end by only 1/64 of its error.

use crate::NANOS;
use audio::{HOP, RATE};

/// The parts of a nanosecond in which the anchor counts: a block is a whole number of them, so
/// no remainder is lost.
pub(crate) const PARTS: i128 = RATE as i128;
/// The length of a block, in parts.
const BLOCK: i128 = HOP as i128 * NANOS;
/// The most that the end of a block shifts to the measured end, in parts.
const MOST: i128 = BLOCK / 1000;
/// A measured end that is more than 5 ms late shows that samples are lost, in parts: 1 buffer of
/// 512 samples is about 11 ms, and a stamp of a device is much less off.
const LOST: i128 = NANOS / 200 * PARTS;

/// The end of the last block, in parts of the engine time.
#[derive(Default)]
pub(crate) struct Anchor(Option<i128>);

impl Anchor {
    /// The engine time at which the next block ends, in nanoseconds. `measured` is its end as
    /// the stamps of the device give it, in parts of the engine time. The first block ends at
    /// its measured end, and so does a block after samples are lost.
    pub(crate) fn follow(&mut self, measured: i128) -> i64 {
        let end = match self.0.map(|before| before + BLOCK) {
            Some(expected) if measured - expected <= LOST => {
                expected + ((measured - expected) / 64).clamp(-MOST, MOST)
            }
            Some(_) | None => measured,
        };
        self.0 = Some(end);
        i64::try_from(end.div_euclid(PARTS)).unwrap_or(i64::MAX)
    }
}
