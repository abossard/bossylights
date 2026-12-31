use serde::{Deserialize, Serialize};

/// How a rule selects from its list.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Pick {
    #[default]
    Random,
    InOrder,
    /// Random, and never the same one 2 times in a row.
    NoRepeat,
}

/// The place in a list of `count` of the turn `turn`, from 0. The same `seed` and `turn` give the same
/// place, so the desk knows the next one before it comes. `None` for an empty list.
pub fn choose(count: usize, pick: Pick, turn: u32, seed: u32) -> Option<usize> {
    let count = u32::try_from(count).ok().filter(|count| *count > 0)?;
    let place = match pick {
        Pick::InOrder => turn % count,
        Pick::Random => mix(seed, turn) % count,
        Pick::NoRepeat if count == 1 => 0,
        Pick::NoRepeat => (1..=turn).fold(mix(seed, 0) % count, |at, turn| {
            (at + 1 + mix(seed, turn) % (count - 1)) % count
        }),
    };
    usize::try_from(place).ok()
}

/// A number that looks random, from 2 numbers.
fn mix(seed: u32, turn: u32) -> u32 {
    let mut x = (seed ^ turn.wrapping_mul(0x9e37_79b1)).wrapping_mul(0x85eb_ca6b);
    x ^= x >> 13;
    x = x.wrapping_mul(0xc2b2_ae35);
    x ^ (x >> 16)
}
