//! Counts times and summarises them: the one rule for percentiles of the engine.
//!
//! The caller measures a time with its own clock and gives a [`Duration`]. [`Times`] keeps
//! the counts in log buckets and hides them: no allocation, no clock and no thread.

#![cfg_attr(not(any(test, feature = "ts")), no_std)] // tests and the TypeScript type may use std
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

use core::time::Duration;

/// The first bucket holds the times under 2^LOWEST ns: 128 ns.
const LOWEST: u32 = 7;
/// Buckets for each power of 2 are 2^SPLIT: 16, so a bucket is at most 1/16 (6.25%) wide.
const SPLIT: u32 = 4;
/// Powers of 2 with buckets, from 2^LOWEST ns to 2^(LOWEST + POWERS) ns: about 68 s.
const POWERS: u32 = 29;
/// The first bucket, and 16 for each power of 2. The last holds everything later.
const BUCKETS: usize = 1 + (POWERS as usize) * (1 << SPLIT);

/// How many times fell into each log bucket, the time of the slowest, and their sum.
///
/// A percentile is the upper edge of the bucket that holds it, never past the worst time:
/// it is at most 6.25% over the true value. A time above the range goes to the last bucket
/// and to the worst time.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Times {
    buckets: [u64; BUCKETS],
    count: u64,
    sum: u64,
    worst: Duration,
}

/// What [`Times::summary`] says of the times counted. Serialized, a time is `{ secs, nanos }`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize))]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Summary {
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub count: u64,
    #[cfg_attr(feature = "ts", ts(type = "{ secs: number, nanos: number }"))]
    pub mean: Duration,
    #[cfg_attr(feature = "ts", ts(type = "{ secs: number, nanos: number }"))]
    pub median: Duration,
    #[cfg_attr(feature = "ts", ts(type = "{ secs: number, nanos: number }"))]
    pub p95: Duration,
    #[cfg_attr(feature = "ts", ts(type = "{ secs: number, nanos: number }"))]
    pub p99: Duration,
    #[cfg_attr(feature = "ts", ts(type = "{ secs: number, nanos: number }"))]
    pub worst: Duration,
}

impl Default for Times {
    fn default() -> Self {
        Self::ZERO
    }
}

impl Times {
    pub const ZERO: Self = Self {
        buckets: [0; BUCKETS],
        count: 0,
        sum: 0,
        worst: Duration::ZERO,
    };

    /// Counts one `time`.
    pub fn count(&mut self, time: Duration) {
        let nanos = nanos(time);
        if let Some(bucket) = self.buckets.get_mut(bucket(nanos)) {
            *bucket = bucket.wrapping_add(1);
        }
        self.count = self.count.wrapping_add(1);
        self.sum = self.sum.wrapping_add(nanos);
        self.worst = self.worst.max(time);
    }

    /// The times counted here after `earlier`, a copy of this `Times` from before. The worst
    /// time of the difference is not known: it is the upper edge of its highest bucket,
    /// never past the worst time here.
    pub fn since(&self, earlier: &Self) -> Self {
        let mut since = Self::ZERO;
        for ((to, later), earlier) in since
            .buckets
            .iter_mut()
            .zip(&self.buckets)
            .zip(&earlier.buckets)
        {
            *to = later.wrapping_sub(*earlier);
        }
        since.count = self.count.wrapping_sub(earlier.count);
        since.sum = self.sum.wrapping_sub(earlier.sum);
        since.worst = since
            .buckets
            .iter()
            .rposition(|&count| count != 0)
            .map_or(Duration::ZERO, |highest| bound(highest, self.worst));
        since
    }

    /// Adds the times of `other` to these.
    pub fn merge(&mut self, other: &Self) {
        for (to, from) in self.buckets.iter_mut().zip(&other.buckets) {
            *to = to.wrapping_add(*from);
        }
        self.count = self.count.wrapping_add(other.count);
        self.sum = self.sum.wrapping_add(other.sum);
        self.worst = self.worst.max(other.worst);
    }

    /// `None` before the first count.
    pub fn summary(&self) -> Option<Summary> {
        if self.count == 0 {
            return None;
        }
        Some(Summary {
            count: self.count,
            mean: Duration::from_nanos(self.sum / self.count),
            median: self.percentile(50),
            p95: self.percentile(95),
            p99: self.percentile(99),
            worst: self.worst,
        })
    }

    /// The nearest rank: the upper edge of the bucket where `percent` of 100 counts are at
    /// or under, never past the worst time. A percent above 100 is 100.
    fn percentile(&self, percent: u64) -> Duration {
        let rank = (u128::from(percent.min(100)) * u128::from(self.count)).div_ceil(100);
        let mut seen = 0_u128;
        for (index, count) in self.buckets.iter().enumerate() {
            seen += u128::from(*count);
            if seen >= rank {
                return bound(index, self.worst);
            }
        }
        self.worst
    }
}

fn nanos(time: Duration) -> u64 {
    u64::try_from(time.as_nanos()).unwrap_or(u64::MAX)
}

/// The bucket of `nanos`: the first for under 2^LOWEST ns, then 16 for each power of 2 by
/// the 4 bits after its top bit. The last bucket holds everything later.
fn bucket(nanos: u64) -> usize {
    if nanos < 1 << LOWEST {
        return 0;
    }
    let power = u64::BITS - 1 - nanos.leading_zeros();
    let part = (nanos >> (power - SPLIT)) & ((1 << SPLIT) - 1);
    let bucket = 1 + (u64::from(power - LOWEST) << SPLIT) + part;
    usize::try_from(bucket).map_or(BUCKETS - 1, |bucket| bucket.min(BUCKETS - 1))
}

/// The upper edge of `bucket`, never past `worst`. The last bucket holds everything later:
/// `worst`.
fn bound(bucket: usize, worst: Duration) -> Duration {
    if bucket + 1 >= BUCKETS {
        return worst;
    }
    let edge = match u32::try_from(bucket)
        .ok()
        .and_then(|bucket| bucket.checked_sub(1))
    {
        None => 1 << LOWEST,
        Some(below) => {
            let power = LOWEST + (below >> SPLIT);
            let part = below & ((1 << SPLIT) - 1);
            u64::from((1 << SPLIT) + part + 1) << (power - SPLIT)
        }
    };
    Duration::from_nanos(edge).min(worst)
}
