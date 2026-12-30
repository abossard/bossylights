//! How often something happened in the last second.

use crate::READING;

/// The readings of 1 second, and the open one with the one after it, which can have a count too.
const SECOND: u64 = 1_000_000_000 / READING;
const KEPT: usize = SECOND as usize + 2;

/// The counts of the last readings.
#[derive(Clone, Default)]
pub(crate) struct InSecond([(u64, u32); KEPT]);

impl InSecond {
    /// It happened 1 time more, at `at` in ns.
    pub(crate) fn count(&mut self, at: u64) {
        let reading = at / READING;
        let place = (reading % KEPT as u64) as usize;
        if let Some(kept) = self.0.get_mut(place) {
            if kept.0 != reading {
                *kept = (reading, 0);
            }
            kept.1 += 1;
        }
    }

    /// The counts of the second that ends where the reading `open` begins.
    pub(crate) fn before(&self, open: u64) -> u32 {
        let counts = self.0.iter();
        counts
            .filter(|(reading, _)| *reading < open && reading + SECOND >= open)
            .map(|(_, count)| count)
            .sum()
    }
}
