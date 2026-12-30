//! What the engine knows about every output, whatever its kind: its universes, a
//! rate, a state and counters. What kind it is, its device and its bytes belong to
//! `crates/outputs`; this file is the data and the calculations around it.
//!
//! ```text
//! [*] -> NotFound --accepted--> Connecting --accepted--> Running --failed--> Reconnecting --accepted--> Running
//!                               Connecting --failed----------------------->  Reconnecting
//! ```
//!
//! "Accepted" is the device's word: a device that must be found accepts only once it is.
//! A kind that gets no answer from its device accepts what it sent: for it, Running means
//! the frames were sent.

use crate::{ADDRESSES, Levels, Outcome, Rate, Refusal, Status, Universes, Watch};
use alloc::sync::Arc;
use alloc::vec::Vec;
use core::time::Duration;
use serde::{Deserialize, Serialize};

/// How many channels of each universe go out when the stream of an output goes on after it. A pixel
/// panel that keeps its pixels together leaves the end of a universe free, and the pixels of a
/// stream follow each other with no gap.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Ends(Vec<(u16, u16)>);

impl Ends {
    /// Each universe in full.
    pub const FULL: &Self = {
        static FULL: Ends = Ends(Vec::new());
        &FULL
    };

    /// These ends, with `channels` channels of the universe at the place `universe`, from 0. It has each
    /// other universe in full.
    pub fn with(mut self, universe: usize, channels: u16) -> Self {
        if let Ok(universe) = u16::try_from(universe) {
            let at = self.0.partition_point(|(other, _)| *other < universe);
            self.0.insert(at, (universe, channels));
        }
        self
    }

    /// How many channels of the universe `number`, counted from 1, go out.
    fn of(&self, number: u16) -> usize {
        let place = number.checked_sub(1).and_then(|universe| {
            let at = self.0.binary_search_by_key(&universe, |(other, _)| *other);
            self.0.get(at.ok()?)
        });
        place.map_or(ADDRESSES, |(_, channels)| usize::from(*channels))
    }
}

/// Joins the channels of `universes` into a lane's frame, a universe at a time. `frame` has the levels of a
/// universe, counted from 0. The rest, and a universe with no levels, is 0.
pub fn gather<'a>(
    frame: impl Fn(usize) -> Option<&'a Levels>,
    universes: &UniverseSet,
    ends: &Ends,
    mut out: &mut [u8],
) {
    for (universe, count) in universes.rows(ends) {
        let (to, rest) = out.split_at_mut(count.min(out.len()));
        let from = usize::from(universe).checked_sub(1).and_then(&frame);
        match from.and_then(|row| row.0.get(..to.len())) {
            Some(from) => to.copy_from_slice(from),
            None => to.fill(0),
        }
        out = rest;
    }
    out.fill(0);
}

/// An interval further than this from the output's period is off its beat.
pub const OFF_BEAT: Duration = Duration::from_millis(2);

/// The universes that an output sends, counted from 1, as one stream of channels: the lowest
/// first. It can have none. A list in a message and in the show file. The run `first`, `count` of
/// an older show file is read too.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct UniverseSet(Arc<[u16]>);

impl Default for UniverseSet {
    fn default() -> Self {
        Self(Arc::new([]))
    }
}

impl UniverseSet {
    /// The set of `numbers`.
    pub fn of(numbers: impl IntoIterator<Item = u16>) -> Self {
        let mut all: Vec<u16> = numbers.into_iter().collect();
        all.sort_unstable();
        all.dedup();
        Self(all.into())
    }

    /// `count` universes from `first` on.
    pub fn run(first: u16, count: u16) -> Self {
        Self::of((first..=u16::MAX).take(count.into()))
    }

    /// This set, if each of it is a universe that a protocol can address.
    pub fn check(self, universes: Universes) -> Result<Self, Refusal> {
        let universes = universes.count();
        let known = self.iter().all(|number| (1..=universes).contains(&number));
        known
            .then_some(self)
            .ok_or(Refusal::NoSuchUniverse { universes })
    }

    pub fn iter(&self) -> impl DoubleEndedIterator<Item = u16> + '_ {
        self.0.iter().copied()
    }

    /// How many universes.
    pub fn count(&self) -> u16 {
        u16::try_from(self.0.len()).unwrap_or(u16::MAX)
    }

    pub fn has(&self, universe: u16) -> bool {
        self.0.binary_search(&universe).is_ok()
    }

    /// Whether each universe of `other` is in this set.
    pub fn covers(&self, other: &Self) -> bool {
        other.iter().all(|universe| self.has(universe))
    }

    /// Each universe in the order of the stream, with how many of its channels go out: all of the
    /// last one.
    pub fn rows<'a>(&'a self, ends: &'a Ends) -> impl Iterator<Item = (u16, usize)> + 'a {
        let last = self.iter().next_back();
        self.iter().map(move |universe| {
            let is_last = Some(universe) == last;
            (
                universe,
                if is_last {
                    ADDRESSES
                } else {
                    ends.of(universe)
                },
            )
        })
    }

    /// Where the channel `at`, counted from 0 over every universe, is in the stream, from 0.
    pub fn place_of(&self, ends: &Ends, at: usize) -> Option<usize> {
        let mut before = 0;
        for (universe, count) in self.rows(ends) {
            if usize::from(universe) == at / ADDRESSES + 1 {
                return (at % ADDRESSES < count).then_some(before + at % ADDRESSES);
            }
            before += count;
        }
        None
    }
}

impl Serialize for UniverseSet {
    fn serialize<S: serde::Serializer>(&self, to: S) -> Result<S::Ok, S::Error> {
        to.collect_seq(self.iter())
    }
}

impl<'de> Deserialize<'de> for UniverseSet {
    fn deserialize<D: serde::Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
        struct Read;
        impl<'de> serde::de::Visitor<'de> for Read {
            type Value = UniverseSet;

            fn expecting(&self, to: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
                to.write_str("a list of universes")
            }

            fn visit_seq<A: serde::de::SeqAccess<'de>>(
                self,
                mut list: A,
            ) -> Result<UniverseSet, A::Error> {
                let mut numbers = Vec::new();
                while let Some(number) = list.next_element()? {
                    numbers.push(number);
                }
                Ok(UniverseSet::of(numbers))
            }

            fn visit_map<A: serde::de::MapAccess<'de>>(
                self,
                map: A,
            ) -> Result<UniverseSet, A::Error> {
                #[derive(Deserialize)]
                #[serde(deny_unknown_fields)]
                struct Run {
                    first: u16,
                    count: u16,
                }
                let run = Run::deserialize(serde::de::value::MapAccessDeserializer::new(map))?;
                Ok(UniverseSet::run(run.first, run.count))
            }
        }
        from.deserialize_any(Read)
    }
}

impl Output {
    /// Every status transition. A dropped frame changes nothing.
    const fn after_status(status: Status, outcome: Outcome, watch: Watch) -> Status {
        match (status, outcome) {
            (Status::NotFound, Outcome::Accepted) => Status::Connecting,
            (
                Status::Connecting | Status::Running | Status::Reconnecting { .. },
                Outcome::Accepted,
            ) => Status::Running,
            (Status::Connecting | Status::Running, Outcome::Failed) => {
                Status::Reconnecting { failures: 1 }
            }
            (Status::Reconnecting { failures }, Outcome::Failed) => Status::Reconnecting {
                failures: failures.saturating_add(1),
            },
            (Status::NotFound, Outcome::Failed) => match watch {
                Watch::Unwatched => Status::NotFound,
                Watch::Watched => Status::Reconnecting { failures: 1 },
            },
            (status, Outcome::Dropped) => status,
        }
    }
}

/// Frames counted since the output was set.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Counters {
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub accepted: u64,
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub dropped: u64,
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub failed: u64,
    /// Intervals more than [`OFF_BEAT`] away from the period.
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub off_beat: u64,
}

/// One output as the engine knows it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Output {
    rate: Rate,
    status: Status,
    pub counters: Counters,
    /// It sends its test in place of the light of the show.
    pub testing: bool,
    /// When its next frame is due, since the engine started.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub due: Duration,
    /// When its last frame reached its device, or was dropped.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub last: Option<Duration>,
}

impl Output {
    /// A new output, due at once. Not found until its device takes a frame.
    pub const fn new(rate: Rate, now: Duration) -> Self {
        Self {
            rate,
            status: Status::NotFound,
            counters: Counters {
                accepted: 0,
                dropped: 0,
                failed: 0,
                off_beat: 0,
            },
            testing: false,
            due: now,
            last: None,
        }
    }

    /// A reroute keeps the adapter's state but starts fresh counts and a new schedule.
    pub const fn rerouted(self, rate: Rate, now: Duration) -> Self {
        Self {
            status: self.status,
            ..Self::new(rate, now)
        }
    }

    /// A new lane resumes the old lane's device state when the adapter is reused.
    pub const fn resumed_from(mut self, old: Self) -> Self {
        self.status = old.status;
        self
    }

    /// A new lane sees a device as not found until that lane first hears from it.
    pub const fn fresh_lane(mut self) -> Self {
        self.status = Status::NotFound;
        self
    }

    /// The interval between this output's frames.
    pub const fn period(self) -> Duration {
        self.rate.period()
    }

    /// Frames per second for this output's schedule.
    pub const fn frames_per_second(self) -> u32 {
        self.rate.per_second()
    }

    /// Whether this schedule runs at `rate`.
    pub fn runs_at(self, rate: Rate) -> bool {
        self.rate == rate
    }

    /// Whether this output is in `status`.
    pub fn has_status(self, status: Status) -> bool {
        self.status == status
    }

    pub const fn is_running(self) -> bool {
        matches!(self.status, Status::Running)
    }

    /// The output's current connection state.
    pub const fn connection(self) -> Status {
        self.status
    }

    /// The two outputs are at the same kind of connection state.
    pub fn same_status_as(self, other: Self) -> bool {
        core::mem::discriminant(&self.status) == core::mem::discriminant(&other.status)
    }

    /// The output's next frame deadline.
    pub const fn deadline(self) -> Duration {
        self.due
    }

    /// This schedule, with its next frame due at `due`.
    pub const fn due_at(self, due: Duration) -> Self {
        Self { due, ..self }
    }

    /// Copies the device state and counters into a health sample.
    pub fn record_health(self, sample: &mut crate::health::HealthSample) {
        sample.status = self.status;
        sample.dropped = self.counters.dropped;
        sample.failed = self.counters.failed;
        sample.off_beat = self.counters.off_beat;
    }

    /// A frame went to the output's own thread at `now`: when the next is due.
    pub fn handed(self, now: Duration) -> Self {
        Self {
            due: crate::next_frame(self.due, now, self.rate.period()),
            ..self
        }
    }

    /// What came of a frame on the output's own thread, its device handed it at `at` (or
    /// it was dropped then): state, counters and the interval since the last.
    pub fn sent(self, outcome: Outcome, watch: Watch, at: Duration) -> Self {
        let period = self.rate.period();
        let off = self
            .last
            .is_some_and(|last| at.saturating_sub(last).abs_diff(period) > OFF_BEAT);
        let counters = self.counters;
        Self {
            status: Self::after_status(self.status, outcome, watch),
            counters: Counters {
                accepted: counters.accepted + u64::from(outcome == Outcome::Accepted),
                dropped: counters.dropped + u64::from(outcome == Outcome::Dropped),
                failed: counters.failed + u64::from(outcome == Outcome::Failed),
                off_beat: counters.off_beat + u64::from(off),
            },
            last: Some(at),
            ..self
        }
    }
}

impl core::fmt::Display for Output {
    fn fmt(&self, formatter: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        write!(
            formatter,
            "{:?}, accepted {}, dropped {}, failed {}, off by > 2 ms {}",
            self.status,
            self.counters.accepted,
            self.counters.dropped,
            self.counters.failed,
            self.counters.off_beat
        )
    }
}
