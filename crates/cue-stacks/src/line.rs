//! A value over the time (RECORD-LIVE): the line of a fader, and the values of the programmer. Only
//! calculations.

use alloc::sync::Arc;
use alloc::vec::Vec;
use core::ops::{Range, RangeInclusive};
use core::time::Duration;
use engine_core::Value;
use serde::{Deserialize, Deserializer, Serialize, Serializer, de};

/// The line gives back each level that the desk got: at the time of it, it is less than this away
/// from the level, so the rounded level is the same.
const NEAR: f64 = 0.45;
/// A hand that rests this long on a fader made a step, in ms: the line holds its level up to the
/// next one.
const HOLD: u32 = 100;
/// A hand that rests this long, in ms, ended its move.
const REST: u32 = 500;
/// The most points of a move. A fader that is in motion for longer goes on in a new one, so one more
/// level is always little work.
const POINTS: usize = 256;
/// The most values of an action of the programmer, which keeps each of them.
const VALUES: usize = 1024;

/// A time in ms from the start of the line, and the level there. 255 is full.
type Point = (u32, u8);

/// Values one after the other, each with its time in ms from the first one, which has 0 ms. Each is
/// later than the one before.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Points<T>(Arc<[(u32, T)]>);

/// A level over the time: straight between 2 points, and it stays after the last one.
pub type Line = Points<u8>;

/// The values of the programmer over the time: each one stays up to the next one.
pub type Values = Points<Value>;

impl<T: Copy> Points<T> {
    /// The same value at all times.
    pub fn still(value: T) -> Self {
        Self([(0, value)].into())
    }

    fn new(points: Vec<(u32, T)>) -> Option<Self> {
        let starts = points.first().is_some_and(|(ms, _)| *ms == 0);
        (starts && points.is_sorted_by(|(a, _), (b, _)| a < b)).then(|| Self(points.into()))
    }

    pub fn points(&self) -> &[(u32, T)] {
        &self.0
    }

    /// The time in ms of its last point.
    pub(crate) fn length(&self) -> u32 {
        self.0.last().map_or(0, |(ms, _)| *ms)
    }

    /// The points from the place `next` on, with their times from `at` ms.
    fn from(&self, next: usize, at: u32) -> impl Iterator<Item = (u32, T)> + '_ {
        (self.0.iter().skip(next)).map(move |&(ms, value)| (ms.saturating_sub(at), value))
    }

    fn before(&self, at: u32) -> impl Iterator<Item = (u32, T)> + '_ {
        self.0.iter().copied().filter(move |(ms, _)| *ms < at)
    }
}

impl Values {
    /// The values from the time `at` in ms on: the one of this time comes first.
    pub(crate) fn after(&self, at: u32) -> Self {
        let next = self.0.partition_point(|(ms, _)| *ms <= at);
        let now = (next.checked_sub(1)).and_then(|now| Some((0, self.0.get(now)?.1)));
        Self(now.into_iter().chain(self.from(next, at)).collect())
    }

    /// The values up to the time `at` in ms, where another action takes over.
    pub(crate) fn up_to(&self, at: u32) -> Self {
        Self(self.before(at.max(1)).collect())
    }

    /// These values with `value` at `at` ms, and not before the one that came last. One that is equal
    /// to the last one changes nothing when it comes `next`. `None` when the hand rested, or when
    /// the list is full: then a new action starts.
    pub(crate) fn with_value(&self, at: u32, value: Value, next: bool) -> Option<Self> {
        let (before, held) = *self.0.last()?;
        let at = at.max(before + 1);
        if at - before > REST || self.0.len() >= VALUES {
            return None;
        }
        if next && held == value {
            return Some(self.clone());
        }
        Some(Self(self.0.iter().copied().chain([(at, value)]).collect()))
    }
}

impl Line {
    pub(crate) fn level(&self, at: u32) -> u8 {
        let next = self.0.partition_point(|(ms, _)| *ms <= at);
        let point = |place: Option<usize>| self.0.get(place?).copied();
        let Some((from, start)) = point(next.checked_sub(1)) else {
            return u8::MAX;
        };
        let Some((to, end)) = point(Some(next)) else {
            return start;
        };
        let part = f64::from(at - from) / f64::from(to - from);
        // a cast cuts the decimals
        (f64::from(start) + (f64::from(end) - f64::from(start)) * part + 0.5) as u8
    }

    /// The line from the time `at` in ms on.
    pub(crate) fn after(&self, at: u32) -> Self {
        let next = self.0.partition_point(|(ms, _)| *ms <= at);
        let now = (0, self.level(at));
        Self(core::iter::once(now).chain(self.from(next, at)).collect())
    }

    /// The line up to the time `at` in ms.
    pub(crate) fn up_to(&self, at: u32) -> Self {
        Self(self.before(at).chain([(at, self.level(at))]).collect())
    }

    /// The line whose points at `places` are `by` ms later and `up` higher, up to 0 and 255. The first
    /// one keeps its time.
    pub(crate) fn with_moved(
        &self,
        places: RangeInclusive<usize>,
        by: i32,
        up: i16,
    ) -> Option<Self> {
        let mut points = self.0.to_vec();
        for (place, (ms, level)) in points.get_mut(places.clone())?.iter_mut().enumerate() {
            if places.start() + place > 0 {
                *ms = ms.checked_add_signed(by)?;
            }
            *level = u8::try_from(i16::from(*level).saturating_add(up).clamp(0, 255)).ok()?;
        }
        Self::new(points)
    }

    /// The same line with one more point at `at` ms.
    pub(crate) fn with_new_point(&self, at: u32) -> Option<Self> {
        let mut points = self.0.to_vec();
        let place = points.partition_point(|(ms, _)| *ms < at);
        points.insert(place, (at, self.level(at)));
        Self::new(points)
    }

    /// The line without the points at `places`. The first point stays.
    pub(crate) fn without_points(&self, places: RangeInclusive<usize>) -> Option<Self> {
        let mut points = self.0.to_vec();
        (*places.start() > 0 && points.get(places.clone()).is_some())
            .then(|| points.drain(places))?;
        Self::new(points)
    }

    /// Each time in which the level is above 0: where it leaves 0, and where it is 0 again.
    pub(crate) fn lit(&self) -> Vec<(u32, Option<u32>)> {
        let mut lit: Vec<(u32, Option<u32>)> = Vec::new();
        let mut before = None;
        for &(ms, level) in self.0.iter() {
            let on = lit.last_mut().filter(|(_, end)| end.is_none());
            match (level, on) {
                (0, Some((_, end))) => *end = Some(ms),
                (1.., None) => lit.push((before.unwrap_or(ms), None)),
                (0, None) | (1.., Some(_)) => {}
            }
            before = Some(ms);
        }
        lit
    }
}

impl<T: Serialize> Serialize for Points<T> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.0.serialize(serializer)
    }
}

impl<'de, T: Copy + Deserialize<'de>> Deserialize<'de> for Points<T> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        Self::new(Vec::deserialize(deserializer)?)
            .ok_or_else(|| de::Error::custom("the first point is at 0 ms, and each one is later"))
    }
}

/// A line that a fader makes: it takes the levels one after the other, and keeps only the points
/// that it needs to give back each of them. Its work for a level does not grow with the line.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Move {
    points: Vec<Point>,
    /// The last level that came. It is no point yet, except at the start.
    last: Point,
    /// The slopes from the last point that go past each level since then.
    slopes: (f64, f64),
}

const EACH_SLOPE: (f64, f64) = (f64::NEG_INFINITY, f64::INFINITY);

impl Move {
    pub(crate) fn new(level: u8) -> Self {
        Self {
            points: [(0, level)].into(),
            last: (0, level),
            slopes: EACH_SLOPE,
        }
    }

    /// The level `level` comes at `at` ms, and not before the one that came last. After a short rest,
    /// and where a cue stack goes on or off, the line holds the last level up to it. `false` when the
    /// move ended before.
    pub(crate) fn add(&mut self, at: u32, level: u8) -> bool {
        let (before, held) = self.last;
        let at = at.max(before + 1);
        if at - before > REST || self.points.len() >= POINTS {
            return false;
        }
        let steps = at - before > HOLD || (held == 0) != (level == 0);
        if steps && at - 1 > before {
            self.go_to((at - 1, held));
        }
        self.go_to((at, level));
        true
    }

    fn go_to(&mut self, (at, level): Point) {
        let slopes = |(from, start): Point| {
            let way = |to: f64| (to - f64::from(start)) / f64::from(at - from);
            let level = f64::from(level);
            (way(level - NEAR), way(level), way(level + NEAR))
        };
        let start = self.points.last().copied().unwrap_or(self.last);
        let (mut low, mut slope, mut high) = slopes(start);
        if slope < self.slopes.0 || slope > self.slopes.1 {
            self.points.push(self.last);
            self.slopes = EACH_SLOPE;
            (low, slope, high) = slopes(self.last);
        }
        debug_assert!(slope.is_finite());
        self.slopes = (self.slopes.0.max(low), self.slopes.1.min(high));
        self.last = (at, level);
    }

    pub(crate) fn line(&self) -> Line {
        let start = self.points.last().map(|(ms, _)| *ms);
        let last = (start != Some(self.last.0)).then_some(self.last);
        Points(self.points.iter().copied().chain(last).collect())
    }
}

/// The lines of one thing of a take, one after the other, each from its song time on.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct Levels(Vec<(Duration, Line)>);

impl Levels {
    /// `line` starts at `at`, which is not before the start of the last one.
    pub(crate) fn push(&mut self, at: Duration, line: Line) {
        self.0.push((at, line));
    }

    /// The level at the song time `place`, and the time up to the next line in which its line has the
    /// thing. `None` before the first line.
    pub(crate) fn at(&self, place: Duration) -> Option<(Range<Duration>, u8)> {
        let next = self.0.partition_point(|(at, _)| *at <= place);
        let (at, line) = self.0.get(next.checked_sub(1)?)?;
        let until = self.0.get(next).map_or(Duration::MAX, |(at, _)| *at);
        let since = u32::try_from((place - *at).as_millis()).unwrap_or(u32::MAX);
        Some((*at..until, line.level(since)))
    }
}
