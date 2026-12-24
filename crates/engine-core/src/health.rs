//! Cumulative output timing, and what follows the handoff of a frame.

use crate::Status;
use core::time::Duration;
use measure::Times;
use serde::{Serialize, Serializer};

/// The wait for an output at the time of a Load request, not the last engine frame.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct OutputWait {
    #[cfg_attr(feature = "ts", ts(type = "{ secs: number, nanos: number }"))]
    pub overdue: Duration,
    #[cfg_attr(feature = "ts", ts(type = "{ secs: number, nanos: number } | null"))]
    pub press: Option<Duration>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub last_gap: Option<OutputGap>,
}

/// The last completed gap that missed at least one whole output period.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct OutputGap {
    #[cfg_attr(feature = "ts", ts(type = "{ secs: number, nanos: number }"))]
    pub duration: Duration,
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub missed: u64,
}

/// One run's counters at an engine time and the outage history of its reused adapter.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct HealthSample {
    pub at: Duration,
    pub generation: u64,
    pub status: Status,
    pub lateness: Times,
    pub press: Times,
    pub press_missing: u64,
    pub outages: u64,
    /// Consecutive reroutes that kept this adapter. Subtract from generation
    /// to identify it even when the reader missed several route changes.
    pub prior_runs: u64,
    /// Outages counted in those earlier runs of this adapter.
    pub prior_outages: u64,
    pub frames_handed: u64,
    pub dropped: u64,
    pub failed: u64,
    pub off_beat: u64,
}

impl HealthSample {
    /// Start an attached generation with empty histograms and counters.
    pub const fn new(at: Duration, generation: u64, status: Status) -> Self {
        Self {
            at,
            generation,
            status,
            lateness: Times::ZERO,
            press: Times::ZERO,
            press_missing: 0,
            outages: 0,
            prior_runs: 0,
            prior_outages: 0,
            frames_handed: 0,
            dropped: 0,
            failed: 0,
            off_beat: 0,
        }
    }
}

/// What follows the handoff on the way to the light, in the order a frame passes: the
/// part of the delay the engine does not measure. Each part is computed from a spec or
/// named as not known, never a 0 that was not measured. `crates/outputs` fills it for
/// each kind and names its stages and sources: only it knows a kind.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(type = "Array<HandoffPart>"))]
pub struct AfterHandoff {
    parts: [HandoffPart; AfterHandoff::MOST],
    count: usize,
}

impl AfterHandoff {
    /// The most parts one kind names.
    pub const MOST: usize = 5;

    pub const fn new<const N: usize>(parts: [HandoffPart; N]) -> Self {
        const { assert!(N <= Self::MOST, "more parts than an AfterHandoff holds") };
        let mut all = [HandoffPart {
            stage: "",
            span: HandoffSpan::NotKnown,
        }; Self::MOST];
        all.split_at_mut(N).0.copy_from_slice(&parts);
        Self {
            parts: all,
            count: N,
        }
    }

    pub fn parts(&self) -> &[HandoffPart] {
        self.parts.get(..self.count).unwrap_or(&self.parts)
    }
}

impl Serialize for AfterHandoff {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_seq(self.parts())
    }
}

/// One part of the way from the handoff to the light, by the name its kind gives it,
/// and how long it takes.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct HandoffPart {
    pub stage: &'static str,
    pub span: HandoffSpan,
}

/// How long a part takes.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum HandoffSpan {
    /// From a spec, in whole microseconds: the low end rounded down, the high end up.
    /// `source` names what it is computed from.
    Computed {
        low_us: u32,
        high_us: u32,
        source: &'static str,
    },
    /// Nothing the engine sees or reads gives it a time.
    NotKnown,
}
