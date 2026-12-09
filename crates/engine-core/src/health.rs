//! Cumulative output timing, four-second windows and health transitions.

use crate::{Histogram, LATENCY_BUCKETS, LATENESS_BUCKETS, Rate, Status, bound, bucket, rank};
use core::time::Duration;
use serde::{Serialize, Serializer};

/// One run's counters at an engine time and the outage history of its reused adapter.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct HealthSample {
    pub at: Duration,
    pub generation: u64,
    pub status: Status,
    pub lateness: Histogram<LATENESS_BUCKETS>,
    pub lateness_worst: Duration,
    pub press: Histogram<LATENCY_BUCKETS>,
    pub press_worst: Duration,
    pub press_under_target: u64,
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
            lateness: [0; LATENESS_BUCKETS],
            press: [0; LATENCY_BUCKETS],
            lateness_worst: Duration::ZERO,
            press_worst: Duration::ZERO,
            press_under_target: 0,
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

/// Bounds on timing in this window: the median, the percentile (p99 for lateness, p95
/// for press) and the worst.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct MetricWindow {
    pub median: Duration,
    pub percentile: Duration,
    pub worst: Duration,
    pub samples: u32,
}

/// Measurements and their timing verdict at one covered grid endpoint.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Window {
    pub lateness: Option<MetricWindow>,
    pub press_to_light: Option<MetricWindow>,
    pub press_missing: u32,
    pub frames_handed: u32,
    pub dropped: u32,
    pub failed: u32,
    pub off_beat: u32,
    pub verdict: Verdict,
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

pub const LATENESS_TARGET: Duration = Duration::from_millis(1);
const LATENESS_PERCENT: u64 = 99;
const PRESS_PERCENT: u64 = 95;
const MEDIAN_PERCENT: u64 = 50;
const MIN_SAMPLES: u128 = 20;

pub const fn press_target(rate: Rate) -> Duration {
    rate.period().saturating_add(Duration::from_millis(5))
}

/// The tick counts these presses exactly because the target falls inside a bucket.
pub fn press_is_under_target(latency: Duration, rate: Rate) -> bool {
    latency < press_target(rate)
}

/// Counts added between two cumulative histograms, before display saturation.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Difference<const N: usize> {
    counts: Histogram<N>,
    total: u128,
}

impl<const N: usize> Difference<N> {
    fn between(earlier: &Histogram<N>, later: &Histogram<N>) -> Self {
        let mut counts = [0; N];
        let mut total = 0;
        for ((count, after), before) in counts.iter_mut().zip(later).zip(earlier) {
            *count = after.wrapping_sub(*before);
            total += u128::from(*count);
        }
        Self { counts, total }
    }

    fn misses_rank(&self, percent: u64, under_target: u128) -> bool {
        under_target < rank(self.total, percent)
    }

    /// The same nearest rank and bucket bound as [`crate::percentile`], over the window.
    fn measurement(&self, percent: u64, cumulative_worst: Duration) -> Option<MetricWindow> {
        let bound = |bucket| bound::<N>(bucket, cumulative_worst);
        let highest = self.counts.iter().rposition(|&count| count != 0)?;
        let ranked = |percent| {
            let rank = rank(self.total, percent);
            let mut seen = 0;
            self.counts.iter().position(|&count| {
                seen += u128::from(count);
                seen >= rank
            })
        };
        Some(MetricWindow {
            median: bound(ranked(MEDIAN_PERCENT)?),
            percentile: bound(ranked(percent)?),
            worst: bound(highest),
            samples: u32::try_from(self.total).unwrap_or(u32::MAX),
        })
    }
}

/// Difference the samples stored at B minus four seconds and B once
/// [`CoverageStep::Window`] confirms continuous coverage in one generation.
/// Press under target is the tick's exact count: the target falls inside a bucket.
pub fn window(earlier: &HealthSample, later: &HealthSample) -> Window {
    let lateness = Difference::between(&earlier.lateness, &later.lateness);
    let press = Difference::between(&earlier.press, &later.press);
    let delta =
        |before: u64, after: u64| u32::try_from(after.wrapping_sub(before)).unwrap_or(u32::MAX);
    let press_missing = delta(earlier.press_missing, later.press_missing);
    let verdict = if lateness.total < MIN_SAMPLES {
        Verdict::Insufficient
    } else {
        let under_lateness = lateness
            .counts
            .iter()
            .take(bucket::<LATENESS_BUCKETS>(LATENESS_TARGET))
            .map(|&n| u128::from(n))
            .sum();
        let under_press = later
            .press_under_target
            .wrapping_sub(earlier.press_under_target);
        let late = lateness.misses_rank(LATENESS_PERCENT, under_lateness);
        let slow_press = press.total >= MIN_SAMPLES
            && press_missing == 0
            && press.misses_rank(PRESS_PERCENT, u128::from(under_press));
        match (late, slow_press) {
            (true, true) => Verdict::Bad(LateReason::Both),
            (true, false) => Verdict::Bad(LateReason::HandoffLateness),
            (false, true) => Verdict::Bad(LateReason::PressToLight),
            (false, false) => Verdict::Clean,
        }
    };
    Window {
        lateness: lateness.measurement(LATENESS_PERCENT, later.lateness_worst),
        press_to_light: press.measurement(PRESS_PERCENT, later.press_worst),
        press_missing,
        frames_handed: delta(earlier.frames_handed, later.frames_handed),
        dropped: delta(earlier.dropped, later.dropped),
        failed: delta(earlier.failed, later.failed),
        off_beat: delta(earlier.off_beat, later.off_beat),
        verdict,
    }
}

/// Voting metrics that missed their targets.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LateReason {
    HandoffLateness,
    PressToLight,
    Both,
}

impl LateReason {
    fn shared(self, earlier: Self) -> Option<Self> {
        use LateReason::{Both, HandoffLateness, PressToLight};
        match (self, earlier) {
            (Both, reason) | (reason, Both) => Some(reason),
            (HandoffLateness, HandoffLateness) => Some(HandoffLateness),
            (PressToLight, PressToLight) => Some(PressToLight),
            (HandoffLateness, PressToLight) | (PressToLight, HandoffLateness) => None,
        }
    }
}

/// Timing evidence from one four-second window.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Verdict {
    Bad(LateReason),
    Clean,
    Insufficient,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HealthState {
    Absent,
    Measuring,
    Healthy,
    Late(LateReason),
    Recovering(LateReason),
}

/// How the current output relates to the generation being monitored.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HealthInput {
    Removed,
    NewGeneration,
    Present(Status),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RecoveredReason {
    WithinTargets,
    OutputAvailable,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HealthEvent {
    RunningLate(LateReason),
    Recovered(RecoveredReason),
    OutputLost,
}

/// Removal clears the state. A new generation starts measuring. For the same
/// generation, status takes precedence over timing. Only Connecting and Running
/// judge the two adjacent windows ending at B and B minus four seconds.
pub fn next(
    state: HealthState,
    now: Verdict,
    four_seconds_ago: Verdict,
    output: HealthInput,
) -> (HealthState, Option<HealthEvent>) {
    use HealthState::{Absent, Healthy, Late, Measuring, Recovering};
    use Verdict::{Bad, Clean, Insufficient};
    match output {
        HealthInput::Removed => return (Absent, None),
        HealthInput::NewGeneration => return (Measuring, None),
        HealthInput::Present(status) => {
            if !available(status) {
                return (if state == Absent { Absent } else { Measuring }, None);
            }
        }
    }
    match (state, now) {
        (Absent, Bad(_) | Clean | Insufficient) => (Absent, None),
        (Measuring | Healthy, Bad(reason)) => {
            let shared = match four_seconds_ago {
                Bad(earlier) => reason.shared(earlier),
                Clean | Insufficient => None,
            };
            match shared {
                Some(shared) => (Late(shared), Some(HealthEvent::RunningLate(shared))),
                None => (state, None),
            }
        }
        (Measuring | Healthy, Clean) => (Healthy, None),
        (Measuring | Healthy, Insufficient) => (Measuring, None),
        (Late(reason) | Recovering(reason), Bad(_) | Insufficient) => (Late(reason), None),
        (Late(reason), Clean) => (Recovering(reason), None),
        (Recovering(_), Clean) => (
            Healthy,
            Some(HealthEvent::Recovered(RecoveredReason::WithinTargets)),
        ),
    }
}

/// Device edges between two reader samples of the same adapter. Several outages
/// collapse into one loss and, if the output is available again, one return.
pub fn status_events(
    before: Option<&HealthSample>,
    after: Option<&HealthSample>,
) -> [Option<HealthEvent>; 2] {
    let (Some(before), Some(after)) = (before, after) else {
        return [None; 2];
    };
    let adapter = |sample: &HealthSample| sample.generation.wrapping_sub(sample.prior_runs);
    if adapter(before) != adapter(after) {
        return [None; 2];
    }
    let outages = |sample: &HealthSample| sample.prior_outages.wrapping_add(sample.outages);
    let lost = outages(before) != outages(after);
    let available = Some(HealthEvent::Recovered(RecoveredReason::OutputAvailable));
    match (lost, after.status) {
        (true, Status::Reconnecting { .. }) => [Some(HealthEvent::OutputLost), None],
        (true, Status::Connecting | Status::Running) => [Some(HealthEvent::OutputLost), available],
        (false, Status::Running) if matches!(before.status, Status::Reconnecting { .. }) => {
            [available, None]
        }
        (_, Status::NotFound)
        | (false, Status::Running | Status::Connecting | Status::Reconnecting { .. }) => [None; 2],
    }
}

/// Whether an output's device can send: only then are its timing windows judged.
pub const fn available(status: Status) -> bool {
    match status {
        Status::Connecting | Status::Running => true,
        Status::NotFound | Status::Reconnecting { .. } => false,
    }
}

/// Length of each timing window on the engine clock.
pub const WINDOW_DURATION: Duration = Duration::from_secs(4);
const GRID_INTERVAL: Duration = Duration::from_millis(500);

/// Continuous observations for one attached output. Start with `None` on attach.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Coverage {
    generation: u64,
    started_at: Duration,
    last_read: Duration,
}

/// Progress of the timing window at one reader poll.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CoverageStep {
    /// Keep the previous timing measurement. Status edges still apply at every read.
    BetweenGridPoints,
    /// Store the sample for `end` if present. The window is still warming up.
    Measuring { end: Option<Duration> },
    /// Discard sample and verdict history. An on-grid read gives the new baseline.
    ClockDiscontinuity { end: Option<Duration> },
    /// Store the sample for `end` and difference it with the one four seconds earlier.
    Window { end: Duration },
    /// Another read at the grid endpoint just stored. Store this newer sample for
    /// `end` in its place. The verdict at `end` stands, so the machine has no new input.
    SameGridPoint { end: Duration },
}

impl CoverageStep {
    /// Judge a covered window once. A gap or warm-up supplies an insufficient verdict.
    /// Between grid points the machine has no new input.
    pub fn verdict(self, judge: impl FnOnce(Duration) -> Verdict) -> Option<Verdict> {
        match self {
            Self::BetweenGridPoints | Self::SameGridPoint { .. } => None,
            Self::Measuring { .. } | Self::ClockDiscontinuity { .. } => Some(Verdict::Insufficient),
            Self::Window { end } => Some(judge(end)),
        }
    }
}

impl Coverage {
    /// Observe *every* reader sample, in engine-time order. A new generation starts
    /// fresh typical if the reader stalled. Discard the old samples and verdicts on a
    /// generation change or gap. Save the newest cumulative sample at each returned
    /// grid endpoint, including endpoints during warm-up. Use the current read
    /// when it falls exactly on the grid, and a later read at that same time in its
    /// place. When a read crosses the endpoint, the preceding read is the newest
    /// sample available at that engine time.
    pub fn observe(previous: Option<Self>, generation: u64, at: Duration) -> (Self, CoverageStep) {
        // The half-second grid divides every whole second exactly.
        let remainder = at.subsec_nanos() % GRID_INTERVAL.subsec_nanos();
        let end = at - Duration::from_nanos(u64::from(remainder));
        let baseline = (end == at).then_some(end);
        let fresh = Self {
            generation,
            started_at: at,
            last_read: at,
        };
        let Some(previous) = previous.filter(|p| p.generation == generation) else {
            return (fresh, CoverageStep::Measuring { end: baseline });
        };
        if at.saturating_sub(previous.last_read) >= GRID_INTERVAL {
            return (fresh, CoverageStep::ClockDiscontinuity { end: baseline });
        }
        let step = if end == at && at == previous.last_read {
            CoverageStep::SameGridPoint { end }
        } else if end <= previous.last_read {
            CoverageStep::BetweenGridPoints
        } else if end - previous.started_at >= WINDOW_DURATION {
            // At grid endpoints this first passes exactly four seconds after the
            // first grid point at or after the generation change or gap.
            CoverageStep::Window { end }
        } else {
            CoverageStep::Measuring { end: Some(end) }
        };
        (
            Self {
                last_read: at,
                ..previous
            },
            step,
        )
    }
}

/// The grid ends one output keeps: the two ends of a window and every one between.
const GRID_POINTS: usize = 9;

#[derive(Clone, Copy, Debug)]
struct GridPoint {
    end: Duration,
    sample: HealthSample,
    verdict: Verdict,
}

/// The newest grid ends of one output, oldest first: a fixed ring, no heap.
#[derive(Clone, Copy, Debug)]
struct Grid {
    /// Taken from the front; the newest is the last `Some`.
    points: [Option<GridPoint>; GRID_POINTS],
}

impl Grid {
    const EMPTY: Self = Self {
        points: [None; GRID_POINTS],
    };

    fn newest(&mut self) -> Option<&mut GridPoint> {
        self.points.iter_mut().rev().find_map(Option::as_mut)
    }

    fn at(&self, end: Duration) -> Option<&GridPoint> {
        self.points.iter().flatten().find(|point| point.end == end)
    }

    /// Keeps `point` as the newest; the oldest goes when all are taken.
    fn push(&mut self, point: GridPoint) {
        if self.points.iter().all(Option::is_some) {
            self.points.rotate_left(1);
            if let Some(oldest) = self.points.last_mut() {
                *oldest = None;
            }
        }
        if let Some(free) = self.points.iter_mut().find(|point| point.is_none()) {
            *free = Some(point);
        }
    }
}

/// What a row shows of an output's last window.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Measurement {
    Measuring,
    ClockDiscontinuity,
    Window { end: Duration, window: Window },
}

/// One read of an output as a row shows it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Row {
    pub generation: u64,
    pub status: Status,
    pub state: HealthState,
    pub measurement: Measurement,
}

/// An event of one output's generation at an engine time.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Timed {
    pub at: Duration,
    pub generation: u64,
    pub event: HealthEvent,
}

/// What one read of an output gives.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Observed {
    /// `None` while the output is absent.
    pub row: Option<Row>,
    /// A timing event at a grid end this read crossed: it comes before every event at
    /// the read.
    pub crossed: Option<Timed>,
    /// The events at the read's own time, in order: device edges, then a timing event
    /// at a grid end the read falls on.
    pub at_read: [Option<Timed>; 3],
}

/// One output's health between reads: the grid ends of its last window, the read
/// before and the state. Each read goes through [`Tracker::observe`].
#[derive(Clone, Copy, Debug)]
pub struct Tracker {
    grid: Grid,
    previous: Option<HealthSample>,
    coverage: Option<Coverage>,
    state: HealthState,
    measurement: Measurement,
}

impl Default for Tracker {
    fn default() -> Self {
        Self::new()
    }
}

impl Tracker {
    pub const fn new() -> Self {
        Self {
            grid: Grid::EMPTY,
            previous: None,
            coverage: None,
            state: HealthState::Absent,
            measurement: Measurement::Measuring,
        }
    }

    fn reset(&mut self, input: HealthInput) {
        self.coverage = None;
        self.previous = None;
        self.grid = Grid::EMPTY;
        self.measurement = Measurement::Measuring;
        self.without_window(input);
    }

    fn without_window(&mut self, input: HealthInput) {
        self.state = next(
            self.state,
            Verdict::Insufficient,
            Verdict::Insufficient,
            input,
        )
        .0;
    }

    /// One read: the output's cumulative `sample`, `None` when it is not attached.
    /// Reads come in engine-time order.
    pub fn observe(&mut self, sample: Option<&HealthSample>) -> Observed {
        let mut observed = Observed {
            row: None,
            crossed: None,
            at_read: [None; 3],
        };
        let Some(sample) = sample else {
            if self.previous.is_some() {
                self.reset(HealthInput::Removed);
            }
            return observed;
        };
        let timed = |at: Duration, event: HealthEvent| Timed {
            at,
            generation: sample.generation,
            event,
        };
        // A reused adapter can return between two reads of different routes.
        // Compare its device edges before discarding the old timing windows.
        let [lost, back] = status_events(self.previous.as_ref(), Some(sample));
        let mut at_read = [lost, back]
            .into_iter()
            .flatten()
            .map(|event| timed(sample.at, event));
        if self
            .previous
            .as_ref()
            .is_none_or(|previous| previous.generation != sample.generation)
        {
            self.reset(HealthInput::NewGeneration);
        }
        let (coverage, step) = Coverage::observe(self.coverage, sample.generation, sample.at);
        self.coverage = Some(coverage);
        let timing = self.timing(step, sample);
        let on_read = timing.filter(|(at, _)| *at == sample.at);
        observed.crossed = timing
            .filter(|(at, _)| *at != sample.at)
            .map(|(at, event)| timed(at, event));
        let mut on_read = on_read.map(|(at, event)| timed(at, event));
        for slot in &mut observed.at_read {
            *slot = at_read.next().or_else(|| on_read.take());
        }
        // The row follows the latest read, even between verdicts and on a repeat of
        // a grid end.
        if !available(sample.status) {
            self.without_window(HealthInput::Present(sample.status));
        }
        self.previous = Some(*sample);
        observed.row = Some(Row {
            generation: sample.generation,
            status: sample.status,
            state: self.state,
            measurement: self.measurement,
        });
        observed
    }

    fn timing(
        &mut self,
        step: CoverageStep,
        sample: &HealthSample,
    ) -> Option<(Duration, HealthEvent)> {
        let reached = match step {
            CoverageStep::SameGridPoint { end } | CoverageStep::Window { end } => Some(end),
            CoverageStep::Measuring { end } => end,
            CoverageStep::BetweenGridPoints | CoverageStep::ClockDiscontinuity { .. } => None,
        };
        let judged = self.judge(step, sample);
        // A rise in the outage count seen by the read that reaches an endpoint (on it,
        // across it, or again at it) may lie at or before that endpoint: a loss and
        // return between reads. Its verdict cannot confirm a later warning.
        let lost = self
            .previous
            .is_some_and(|previous| previous.outages != sample.outages);
        if let Some(point) = self
            .grid
            .newest()
            .filter(|point| lost && Some(point.end) == reached)
        {
            point.verdict = Verdict::Insufficient;
        }
        judged
    }

    fn judge(
        &mut self,
        step: CoverageStep,
        sample: &HealthSample,
    ) -> Option<(Duration, HealthEvent)> {
        use Verdict::Insufficient;
        let end = match step {
            CoverageStep::BetweenGridPoints => return None,
            CoverageStep::SameGridPoint { end } => {
                if let Some(point) = self.grid.newest().filter(|point| point.end == end) {
                    if !available(sample.status) {
                        point.verdict = Insufficient;
                    }
                    point.sample = *sample;
                } else {
                    self.restart_coverage(sample);
                }
                return None;
            }
            CoverageStep::ClockDiscontinuity { .. } => {
                self.restart_coverage(sample);
                return None;
            }
            CoverageStep::Measuring { end } => {
                self.measurement = Measurement::Measuring;
                end?
            }
            CoverageStep::Window { end } => end,
        };

        // A crossed endpoint uses the preceding read for both counters and status.
        let endpoint = if end == sample.at {
            *sample
        } else if let Some(previous) = self.previous {
            previous
        } else {
            self.restart_coverage(sample);
            return None;
        };
        let (verdict, earlier) = if matches!(step, CoverageStep::Window { .. }) {
            let start = end.saturating_sub(WINDOW_DURATION);
            let Some(before) = self.grid.at(start) else {
                self.restart_coverage(sample);
                return None;
            };
            let measured = window(&before.sample, &endpoint);
            let earlier = before.verdict;
            self.measurement = Measurement::Window {
                end,
                window: measured,
            };
            (measured.verdict, earlier)
        } else {
            (Insufficient, Insufficient)
        };
        let status = endpoint.status;
        let verdict = if available(status) {
            verdict
        } else {
            Insufficient
        };
        self.grid.push(GridPoint {
            end,
            sample: endpoint,
            verdict,
        });
        let (state, event) = next(self.state, verdict, earlier, HealthInput::Present(status));
        self.state = state;
        event.map(|event| (end, event))
    }

    /// A missing endpoint breaks coverage just like a gap between reads.
    fn restart_coverage(&mut self, sample: &HealthSample) {
        let (coverage, first) = Coverage::observe(None, sample.generation, sample.at);
        self.coverage = Some(coverage);
        self.grid = Grid::EMPTY;
        if let CoverageStep::Measuring { end: Some(end) } = first {
            self.grid.push(GridPoint {
                end,
                sample: *sample,
                verdict: Verdict::Insufficient,
            });
        }
        self.measurement = Measurement::ClockDiscontinuity;
        self.without_window(HealthInput::Present(sample.status));
    }
}
