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

use core::sync::atomic::{AtomicU64, Ordering::Relaxed};
use core::time::Duration;

/// The first bucket holds the times under 2^LOWEST ns: 128 ns.
const LOWEST: u32 = 7;
/// Buckets of [`Times`] for each power of 2 are 2^SPLIT: 16, so a bucket is at most 1/16
/// (6.25%) wide.
const SPLIT: u32 = 4;
/// Buckets of [`Usual`] for each power of 2 are 2^USUAL_SPLIT: 8, so a bucket is at most 1/8
/// (12.5%) wide.
const USUAL_SPLIT: u32 = 3;
/// Powers of 2 with buckets, from 2^LOWEST ns to 2^(LOWEST + POWERS) ns: about 68 s.
const POWERS: u32 = 29;
const BUCKETS: usize = buckets(SPLIT);
const USUAL_BUCKETS: usize = buckets(USUAL_SPLIT);

/// The first bucket, and 2^split for each power of 2. The last holds everything later.
const fn buckets(split: u32) -> usize {
    1 + (POWERS as usize) * (1 << split)
}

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
        if let Some(bucket) = self.buckets.get_mut(bucket(nanos, SPLIT)) {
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

/// As [`Times`], for a part that counts on 1 thread while others read: a count is some writes, and only a
/// reader does the work of the summary.
#[derive(Debug)]
pub struct SharedTimes {
    buckets: [AtomicU64; BUCKETS],
    sum: AtomicU64,
    worst: AtomicU64,
}

impl Default for SharedTimes {
    fn default() -> Self {
        Self {
            buckets: [const { AtomicU64::new(0) }; BUCKETS],
            sum: AtomicU64::new(0),
            worst: AtomicU64::new(0),
        }
    }
}

impl SharedTimes {
    pub fn count(&self, time: Duration) {
        let ns = nanos(time);
        if let Some(bucket) = self.buckets.get(bucket(ns, SPLIT)) {
            bucket.fetch_add(1, Relaxed);
        }
        self.sum.fetch_add(ns, Relaxed);
        self.worst.fetch_max(ns, Relaxed);
    }

    /// Another part counts from now on.
    pub fn clear(&self) {
        for each in self.buckets.iter().chain([&self.sum, &self.worst]) {
            each.store(0, Relaxed);
        }
    }

    /// `None` before the first count.
    pub fn summary(&self) -> Option<Summary> {
        let buckets = self.buckets.each_ref().map(|bucket| bucket.load(Relaxed));
        let times = Times {
            count: buckets.iter().sum(),
            buckets,
            sum: self.sum.load(Relaxed),
            worst: Duration::from_nanos(self.worst.load(Relaxed)),
        };
        times.summary()
    }
}

/// The number of the times counted, their sum and the slowest: 24 bytes, for a part of which there can be
/// thousands. 1 thread counts while others read, as for [`SharedTimes`].
#[derive(Debug, Default)]
pub struct SharedSum {
    count: AtomicU64,
    sum: AtomicU64,
    worst: AtomicU64,
}

/// What [`SharedSum::summary`] says of the times counted.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize))]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ShortSummary {
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub count: u64,
    #[cfg_attr(feature = "ts", ts(type = "{ secs: number, nanos: number }"))]
    pub mean: Duration,
    #[cfg_attr(feature = "ts", ts(type = "{ secs: number, nanos: number }"))]
    pub worst: Duration,
}

impl SharedSum {
    pub fn count(&self, time: Duration) {
        let ns = nanos(time);
        self.count.fetch_add(1, Relaxed);
        self.sum.fetch_add(ns, Relaxed);
        self.worst.fetch_max(ns, Relaxed);
    }

    /// Another part counts from now on.
    pub fn clear(&self) {
        for each in [&self.count, &self.sum, &self.worst] {
            each.store(0, Relaxed);
        }
    }

    /// `None` before the first count.
    pub fn summary(&self) -> Option<ShortSummary> {
        let count = self.count.load(Relaxed);
        Some(ShortSummary {
            count,
            mean: Duration::from_nanos(self.sum.load(Relaxed).checked_div(count)?),
            worst: Duration::from_nanos(self.worst.load(Relaxed)),
        })
    }
}

/// The middle of the times counted: what is usual for a part. An old time counts less with each
/// [`Usual::HALVE`] new ones, so the middle follows what is usual now.
#[derive(Clone, Debug)]
pub struct Usual {
    buckets: [u16; USUAL_BUCKETS],
    count: u16,
}

impl Usual {
    pub const NONE: Self = Self {
        buckets: [0; USUAL_BUCKETS],
        count: 0,
    };

    /// Fewer times say nothing about what is usual.
    const LEAST: u16 = 5;
    /// At this count each bucket keeps half of its times.
    const HALVE: u16 = 1_200;

    /// Counts one `time`.
    pub fn count(&mut self, time: Duration) {
        if let Some(bucket) = self.buckets.get_mut(bucket(nanos(time), USUAL_SPLIT)) {
            *bucket += 1;
            self.count += 1;
        }
        if self.count >= Self::HALVE {
            self.count = 0;
            for bucket in &mut self.buckets {
                *bucket /= 2;
                self.count += *bucket;
            }
        }
    }

    /// The upper edge of the bucket with the middle time: at most 12.5% over the true value, and
    /// 128 ns or more. `None` before 5 times.
    pub fn middle(&self) -> Option<Duration> {
        if self.count < Self::LEAST {
            return None;
        }
        let rank = self.count.div_ceil(2);
        let mut seen = 0;
        let middle = self.buckets.iter().position(|&count| {
            seen += count;
            seen >= rank
        })?;
        Some(edge(middle, USUAL_SPLIT))
    }
}

fn nanos(time: Duration) -> u64 {
    u64::try_from(time.as_nanos()).unwrap_or(u64::MAX)
}

/// The bucket of `nanos`: the first for under 2^LOWEST ns, then 2^split for each power of 2 by
/// the bits after its top bit. The last bucket holds everything later.
fn bucket(nanos: u64, split: u32) -> usize {
    let last = buckets(split) - 1;
    if nanos < 1 << LOWEST {
        return 0;
    }
    let power = u64::BITS - 1 - nanos.leading_zeros();
    let part = (nanos >> (power - split)) & ((1 << split) - 1);
    let bucket = 1 + (u64::from(power - LOWEST) << split) + part;
    usize::try_from(bucket).map_or(last, |bucket| bucket.min(last))
}

/// The upper edge of `bucket`.
fn edge(bucket: usize, split: u32) -> Duration {
    let edge = match u32::try_from(bucket)
        .ok()
        .and_then(|bucket| bucket.checked_sub(1))
    {
        None => 1 << LOWEST,
        Some(below) => {
            let power = LOWEST + (below >> split);
            let part = below & ((1 << split) - 1);
            u64::from((1 << split) + part + 1) << (power - split)
        }
    };
    Duration::from_nanos(edge)
}

/// The upper edge of `bucket` of [`Times`], never past `worst`. The last bucket holds everything
/// later: `worst`.
fn bound(bucket: usize, worst: Duration) -> Duration {
    if bucket + 1 >= BUCKETS {
        return worst;
    }
    edge(bucket, SPLIT).min(worst)
}
