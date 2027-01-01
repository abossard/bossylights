//! From the BPM and the beats of aubio to 1 tempo and 1 beat grid.
//!
//! The beats of aubio are up to some ms beside the music, and aubio often goes on half a beat later. So the
//! beats get numbers in half beats, and the tempo is the slope of the straight line through the beats of the
//! last 30 s. Each time is in s from the start of the sound.

use alloc::collections::VecDeque;
use alloc::vec::Vec;

/// The least tempo. A tempo is doubled or halved until it is in the range up to 2 times this.
const LEAST_BPM: f64 = 72.0;
/// 2 tempos are the same when they are at most this part apart.
const SAME: f64 = 0.03;
/// Another tempo counts when aubio gives it this many times in a row, and one of [`MULTIPLES`] when it gives it
/// more often.
const CHANGE: u32 = 2;
const CHANGE_MULTIPLE: u32 = 5;
/// The tempos that aubio can take for the true one, as a part of it.
const MULTIPLES: [f64; 4] = [2.0 / 3.0, 3.0 / 4.0, 4.0 / 3.0, 3.0 / 2.0];
/// The line can be this far from the BPM of aubio, and 1.5 times as far for a moment. The tempo is sure while it is
/// at most this far from the newest measurement.
const REACH_BPM: f64 = 1.0;
/// The first line has [`FEWEST`] beats or more over this time.
const LEAST: f64 = 4.0;
const FEWEST: usize = 6;
/// The line has the beats of this time.
const KEEP: f64 = 30.0;
/// A beat is on a line when it is at most this far from it.
const NEAR: f64 = 0.025;
/// This many beats in a row that agree, and that are on no line, start another line.
const NEW_LINE: usize = 6;
/// The kicks of this time say which beat of the line is on the kick. Another place needs [`BETTER`] times as
/// many kicks.
const KICKS: f64 = 60.0;
const BETTER: f64 = 1.5;
/// A line keeps this many beats, also when they are older than [`KEEP`].
const FEWEST_KEPT: usize = 8;

/// A beat of aubio on a line.
#[derive(Clone, Copy)]
struct OnLine {
    at: f64,
    /// Its number in half beats.
    half: i64,
    /// The line. When aubio goes on another part of a beat later, that is another line with the same tempo.
    line: usize,
}

#[derive(Default)]
pub(crate) struct Grid {
    /// The last good BPM of aubio.
    bpm: Option<f64>,
    /// The BPM that aubio measured last, with no knowledge of the tempo before it.
    newest: f64,
    /// How many times in a row aubio gave another tempo, and a tempo that is not the one of the line.
    other: u32,
    away: u32,
    /// The beats of aubio, and those that are on a line.
    beats: VecDeque<f64>,
    on_line: VecDeque<OnLine>,
    /// The time of the half beat 0 of each line.
    starts: Vec<f64>,
    /// How long half a beat lasts on each line. `None` with no line.
    half: Option<f64>,
    kicks: VecDeque<f64>,
    /// The time of a beat at the place that the kicks selected.
    place: Option<f64>,
    /// The result: the time of a beat, and how long a beat lasts.
    now: Option<(f64, f64)>,
}

impl Grid {
    /// The newest beat at the time `now`, and how long a beat lasts.
    pub(crate) fn newest(&self, now: f64) -> Option<(f64, f64)> {
        self.now
            .map(|(at, period)| (at + floor((now - at) / period) * period, period))
    }

    /// Whether the newest measurement of aubio has the tempo with the beat period `period`.
    pub(crate) fn is_sure(&self, period: f64) -> bool {
        reaches(period / 2.0, self.newest, 1.0)
    }

    /// aubio gives a new BPM. `newest` is the one that it measured with no knowledge of the tempo before it.
    pub(crate) fn look(&mut self, bpm: f64, newest: f64) {
        let bpm = in_range(bpm);
        self.newest = in_range(newest);
        let ratio = bpm / self.bpm.unwrap_or(bpm);
        let near = |multiple: f64| (ratio / multiple - 1.0).abs() < SAME;
        if near(1.0) {
            self.bpm = Some(bpm);
            self.other = 0;
            let is_away = self.half.is_some_and(|half| !reaches(half, bpm, 1.0));
            self.away = if is_away { self.away + 1 } else { 0 };
            if self.away >= CHANGE {
                self.clear();
            }
            return;
        }
        self.other += 1;
        let is_multiple = MULTIPLES.into_iter().any(near);
        if self.other >= if is_multiple { CHANGE_MULTIPLE } else { CHANGE } {
            self.bpm = Some(bpm);
            self.clear();
        }
    }

    /// Another tempo: the beats before it count no more. The result stays until the next beat.
    fn clear(&mut self) {
        *self = Self {
            bpm: self.bpm,
            newest: self.newest,
            now: self.now,
            ..Self::default()
        };
    }

    /// aubio hears a beat in the low sounds.
    pub(crate) fn kick(&mut self, at: f64) {
        self.kicks.push_back(at);
        drop_before(&mut self.kicks, at - KICKS);
    }

    /// aubio hears a beat.
    pub(crate) fn beat(&mut self, at: f64) {
        let Some(bpm) = self.bpm else {
            return;
        };
        self.beats.push_back(at);
        drop_before(&mut self.beats, at - KEEP);
        match self.half {
            Some(half) => self.go_on(at, half, bpm),
            None => self.start(at, bpm),
        }
        self.now = match self.half {
            Some(half) => self.on_the_kick(at, 2.0 * half),
            None => Some(self.with_no_line(at, 30.0 / bpm)),
        };
    }

    /// The BPM of aubio, and the middle of the last 9 beats.
    fn with_no_line(&self, at: f64, half: f64) -> (f64, f64) {
        let (mut halves, mut last) = (0.0, at);
        let mut off: Vec<f64> = (self.beats.iter().rev().take(9))
            .map(|beat| {
                halves += round((last - beat) / half);
                last = *beat;
                beat - at + halves * half
            })
            .collect();
        (at + middle(&mut off).unwrap_or(0.0), 2.0 * half)
    }

    /// The first line, when 3/4 of the last beats are on it.
    fn start(&mut self, at: f64, bpm: f64) {
        let from = at - LEAST - 1.0;
        let last: Vec<f64> = (self.beats.iter().copied())
            .filter(|beat| *beat >= from)
            .collect();
        let Some(first) = last.first().copied() else {
            return;
        };
        if last.len() < FEWEST || at - first < LEAST {
            return;
        }
        let half = 30.0 / bpm;
        let (mut number, mut before) = (0, first);
        let all: Vec<OnLine> = (last.iter())
            .map(|beat| {
                number += round((beat - before) / half) as i64;
                before = *beat;
                OnLine {
                    at: *beat,
                    half: number,
                    line: 0,
                }
            })
            .collect();
        let (starts, half) = lines(all.iter(), 1);
        let Some(start) = starts.first().copied().flatten() else {
            return;
        };
        let is_on = |beat: &OnLine| (beat.at - start - beat.half as f64 * half).abs() < NEAR;
        let on: VecDeque<OnLine> = all.iter().copied().filter(is_on).collect();
        if reaches(half, bpm, 1.0) && on.len() >= FEWEST && 4 * on.len() >= 3 * all.len() {
            self.starts = alloc::vec![start];
            self.half = Some(half);
            self.on_line = on;
            self.fit(bpm);
        }
    }

    /// The next beat goes on a line, or starts another line, or does not count.
    fn go_on(&mut self, at: f64, half: f64, bpm: f64) {
        let nearest = (self.starts.iter().enumerate())
            .map(|(line, start)| (line, from_line(*start, half, at)))
            .min_by(|(_, (a, _)), (_, (b, _))| a.abs().total_cmp(&b.abs()));
        if let Some((line, (off, number))) = nearest
            && off.abs() < NEAR
        {
            self.on_line.push_back(OnLine {
                at,
                half: number,
                line,
            });
        } else {
            let last = self.beats.iter().rev().take(NEW_LINE);
            let off: Vec<f64> = last
                .clone()
                .map(|beat| from_line(at, half, *beat).0)
                .collect();
            let center = middle(&mut off.clone()).unwrap_or(0.0);
            if off.len() == NEW_LINE && off.iter().all(|off| (off - center).abs() < NEAR / 2.0) {
                let (start, line) = (at + center, self.starts.len());
                self.starts.push(start);
                self.on_line.extend(last.rev().map(|beat| OnLine {
                    at: *beat,
                    half: from_line(start, half, *beat).1,
                    line,
                }));
            }
        }
        while self.on_line.len() > FEWEST_KEPT
            && self
                .on_line
                .pop_front_if(|beat| beat.at < at - KEEP)
                .is_some()
        {}
        self.fit(bpm);
    }

    /// Puts the lines through their beats.
    fn fit(&mut self, bpm: f64) {
        let (starts, half) = lines(self.on_line.iter(), self.starts.len());
        if reaches(half, bpm, 1.5) {
            self.half = Some(half);
        }
        for (start, new) in self.starts.iter_mut().zip(starts) {
            *start = new.unwrap_or(*start);
        }
    }

    /// The time of the beat near `at` that is on most kicks. A beat lasts `period`.
    fn on_the_kick(&mut self, at: f64, period: f64) -> Option<(f64, f64)> {
        let off = |place: f64, kick: f64| from_line(place, period, kick).0;
        let count = |place: f64| {
            let near = |kick: &&f64| off(place, **kick).abs() < NEAR;
            self.kicks.iter().filter(near).count() as f64
        };
        let counts = self.kicks.iter().map(|kick| (*kick, count(*kick)));
        let Some((best, most)) = counts.max_by(|(_, a), (_, b)| a.total_cmp(b)) else {
            return self.now;
        };
        let place = (self.place)
            .filter(|place| most <= BETTER * count(*place))
            .unwrap_or(best);
        let mut near: Vec<f64> = (self.kicks.iter())
            .map(|kick| off(place, *kick))
            .filter(|off| off.abs() < NEAR)
            .collect();
        let place = place + middle(&mut near).unwrap_or(0.0);
        let place = place + round((at - place) / period) * period;
        self.place = Some(place);
        Some((place, period))
    }
}

/// Whether the tempo of a line is at most `times` the reach from `bpm`.
fn reaches(half: f64, bpm: f64, times: f64) -> bool {
    (30.0 / half - bpm).abs() <= times * REACH_BPM
}

/// How far `at` is from the nearest half beat of a line, and the number of this half beat.
fn from_line(start: f64, half: f64, at: f64) -> (f64, i64) {
    let number = round((at - start) / half);
    (at - start - number * half, number as i64)
}

/// The straight lines through the beats (least squares), with the same length of half a beat for all: the
/// start of each line, `None` with no beat, and this length. It is no number when the beats give none.
fn lines<'a>(
    beats: impl Iterator<Item = &'a OnLine> + Clone,
    count: usize,
) -> (Vec<Option<f64>>, f64) {
    let means: Vec<Option<(f64, f64)>> = (0..count)
        .map(|line| {
            let of = beats.clone().filter(|beat| beat.line == line);
            let (all, halves, times) = of.fold((0.0, 0.0, 0.0), |(all, halves, times), beat| {
                (all + 1.0, halves + beat.half as f64, times + beat.at)
            });
            (all > 0.0).then_some((halves / all, times / all))
        })
        .collect();
    let (mut up, mut down) = (0.0, 0.0);
    for beat in beats {
        if let Some((half, at)) = means.get(beat.line).copied().flatten() {
            let from = beat.half as f64 - half;
            up += from * (beat.at - at);
            down += from * from;
        }
    }
    let half = up / down;
    let start = |mean: Option<(f64, f64)>| mean.map(|(middle, at)| at - half * middle);
    (means.into_iter().map(start).collect(), half)
}

fn in_range(mut bpm: f64) -> f64 {
    while bpm >= 2.0 * LEAST_BPM {
        bpm /= 2.0;
    }
    while bpm < LEAST_BPM {
        bpm *= 2.0;
    }
    bpm
}

fn drop_before(times: &mut VecDeque<f64>, from: f64) {
    while times.pop_front_if(|at| *at < from).is_some() {}
}

/// The value in the middle, the upper one of 2.
fn middle(values: &mut [f64]) -> Option<f64> {
    values.sort_unstable_by(f64::total_cmp);
    values.get(values.len() / 2).copied()
}

/// The largest whole number that is not above `x`.
fn floor(x: f64) -> f64 {
    let whole = x as i64 as f64;
    if whole > x { whole - 1.0 } else { whole }
}

/// The nearest whole number.
fn round(x: f64) -> f64 {
    floor(x + 0.5)
}
