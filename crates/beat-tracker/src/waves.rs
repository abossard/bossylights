//! The last values of the rise of the sound, and how much of them is on a wave.

use crate::PLACES;
use crate::onset::STEPS;
use std::f64::consts::TAU;

/// The values that a series keeps: 30 s.
const KEPT: usize = 30 * STEPS as usize;

/// The last 30 s of a value.
pub(crate) struct Series {
    /// The newest is the last one. The oldest go when the room is full, so the kept ones are always
    /// in 1 piece.
    values: Vec<f32>,
    steps: u64,
}

impl Series {
    pub fn new() -> Self {
        Self {
            values: Vec::with_capacity(2 * KEPT),
            steps: 0,
        }
    }

    pub fn push(&mut self, value: f32) {
        if self.values.len() == 2 * KEPT {
            self.values.copy_within(KEPT.., 0);
            self.values.truncate(KEPT);
        }
        self.values.push(value);
        self.steps += 1;
    }

    /// The values that came since the start.
    pub fn steps(&self) -> u64 {
        self.steps
    }

    /// The values of the last `seconds`, or fewer at the start.
    pub fn last(&self, seconds: f64) -> &[f32] {
        let count = ((seconds * STEPS) as usize).min(KEPT);
        &self.values[self.values.len().saturating_sub(count)..]
    }

    /// The largest value at most `near` values from the one that came `ago` values before now.
    pub fn most(&self, ago: usize, near: usize) -> f64 {
        let end = (self.values.len() + near).saturating_sub(ago);
        let from = end.saturating_sub(2 * near + 1);
        let values = self.values.get(from..end.min(self.values.len()));
        (values.unwrap_or_default().iter()).fold(0.0, |most, value| f64::from(*value).max(most))
    }
}

/// The most values that the tempos are compared in: 8 s.
const COMPARED: usize = 8 * STEPS as usize;
/// The values in a sum for [`Middled::on_wave`].
const SUM: usize = 4;

/// The values of some seconds, less their mean.
pub(crate) struct Middled {
    values: [f32; COMPARED],
    /// Each [`SUM`] values in 1 number: enough for a wave of up to 10 Hz.
    sums: [f32; COMPARED / SUM],
    count: usize,
    power: f64,
}

impl Middled {
    /// At most the last 8 s of `values`.
    pub fn of(values: &[f32]) -> Self {
        let values = &values[values.len().saturating_sub(COMPARED)..];
        let middle = mean(values) as f32;
        let mut own = Self {
            values: [0.0; COMPARED],
            sums: [0.0; COMPARED / SUM],
            count: values.len(),
            power: 0.0,
        };
        for (own, value) in own.values.iter_mut().zip(values) {
            *own = value - middle;
        }
        for (sum, values) in own.sums.iter_mut().zip(own.values.chunks(SUM)) {
            *sum = values.iter().sum();
        }
        own.power = own.repeated(0) / own.count.max(1) as f64;
        own
    }

    pub fn count(&self) -> usize {
        self.count
    }

    /// The mean of the squares.
    pub fn power(&self) -> f64 {
        self.power
    }

    /// The sum of each value times the one `lag` values after it.
    fn repeated(&self, lag: usize) -> f64 {
        const WIDE: usize = 8;
        let (values, later) = (
            &self.values[..self.count - lag],
            &self.values[lag..self.count],
        );
        let (values, rest) = values.as_chunks::<WIDE>();
        let (later, later_rest) = later.as_chunks::<WIDE>();
        let mut sums = [0.0_f32; WIDE];
        for (a, b) in values.iter().zip(later) {
            for i in 0..WIDE {
                sums[i] += a[i] * b[i];
            }
        }
        let rest: f32 = rest.iter().zip(later_rest).map(|(a, b)| a * b).sum();
        f64::from(sums.iter().sum::<f32>() + rest)
    }

    /// How well the values repeat after `lag` values: 1 when they are the same again.
    pub fn repeats(&self, lag: usize) -> f64 {
        self.repeated(lag) / (self.count - lag).max(1) as f64 / self.power
    }

    /// How much of the values is on the wave with `hz` periods a second.
    pub fn on_wave(&self, hz: f64) -> f64 {
        let half = 0.5 * TAU * hz * SUM as f64 / STEPS;
        // a sum of 4 values makes a fast wave smaller
        let kept = half.sin() / half;
        let sums = &self.sums[..self.count.div_ceil(SUM)];
        let (re, im) = wave(sums, 0.0, 0.0, hz * SUM as f64);
        (re * re + im * im).sqrt() / kept / self.count as f64 / self.power.sqrt()
    }
}

fn mean(values: &[f32]) -> f64 {
    values.iter().map(|value| f64::from(*value)).sum::<f64>() / values.len().max(1) as f64
}

/// Where the top of a curve through 3 values is, from the one in the middle: -0.5 to 0.5.
pub(crate) fn turn(before: f64, top: f64, after: f64) -> f64 {
    let bend = before - 2.0 * top + after;
    if bend < 0.0 {
        (0.5 * (before - after) / bend).clamp(-0.5, 0.5)
    } else {
        0.0
    }
}

/// How much of `values` less `middle` is on the wave with `hz` periods a second: its 2 parts. The
/// first value is at `first` s.
pub(crate) fn wave(values: &[f32], middle: f64, first: f64, hz: f64) -> (f64, f64) {
    let (turn_sin, turn_cos) = (-TAU * hz / STEPS).sin_cos();
    let (mut sin, mut cos) = (-TAU * hz * first).sin_cos();
    let (mut re, mut im) = (0.0, 0.0);
    for value in values {
        let value = f64::from(*value) - middle;
        re += value * cos;
        im += value * sin;
        (cos, sin) = (
            cos * turn_cos - sin * turn_sin,
            cos * turn_sin + sin * turn_cos,
        );
    }
    (re, im)
}

/// The waves in a beat that give the exact tempo.
const PERIODS: [f64; 6] = [1.0, 2.0, 3.0, 4.0, 6.0, 8.0];
/// The values of a part: 0.5 s. In a part, a small change of the tempo moves no wave.
const PART: usize = 60;
const PARTS: usize = KEPT / PART;

/// The tempo at most `range` from `hz`, in beats a second, that is on the waves of `values` the most,
/// and the part of `values` that is on them.
pub(crate) fn exact(values: &[f32], hz: f64, range: f64) -> (f64, f64) {
    let middle = mean(values);
    let mut parts = [[(0.0, 0.0); PARTS]; PERIODS.len()];
    for (periods, parts) in PERIODS.iter().zip(&mut parts) {
        for (i, (values, part)) in values.chunks(PART).zip(parts).enumerate() {
            *part = wave(values, middle, (i * PART) as f64 / STEPS, periods * hz);
        }
    }
    let count = values.len().div_ceil(PART);
    // How much is on the waves of the tempo that is `more` faster than `hz`.
    let power = |more: f64| -> f64 {
        (PERIODS.iter().zip(&parts))
            .map(|(periods, parts)| {
                let angle = -TAU * periods * more * PART as f64 / STEPS;
                let (turn_sin, turn_cos) = angle.sin_cos();
                let (mut sin, mut cos) = (0.5 * angle).sin_cos();
                let (mut re, mut im) = (0.0, 0.0);
                for (a, b) in parts.iter().take(count) {
                    re += a * cos - b * sin;
                    im += a * sin + b * cos;
                    (cos, sin) = (
                        cos * turn_cos - sin * turn_sin,
                        cos * turn_sin + sin * turn_cos,
                    );
                }
                re * re + im * im
            })
            .sum()
    };
    let mut step = range / 30.0;
    let (mut more, mut most) = (0.0, f64::MIN);
    for i in -30..=30 {
        let here = f64::from(i) * step;
        let power = power(here);
        if power > most {
            (more, most) = (here, power);
        }
    }
    for _ in 0..3 {
        let (before, here, after) = (power(more - step), power(more), power(more + step));
        more += turn(before, here, after) * step;
        step /= 4.0;
    }
    let all = (values.iter())
        .map(|value| (f64::from(*value) - middle).powi(2))
        .sum::<f64>()
        * values.len() as f64
        / 2.0;
    let part = if all > 0.0 { power(more) / all } else { 0.0 };
    (hz + more, part)
}

/// How much `values` rise at each place of a beat, for `hz` beats a second. The first value is
/// `first` s after place 0.
pub(crate) fn places(values: &[f32], hz: f64, first: f64) -> [f64; PLACES] {
    /// A rise is about this wide, in s.
    const WIDTH: f64 = 0.012;
    let middle = mean(values);
    let mut places = [0.0; PLACES];
    for periods in 1..=8_u32 {
        let hz = f64::from(periods) * hz;
        let (re, im) = wave(values, middle, first, hz);
        let weight = (-0.5 * (TAU * hz * WIDTH).powi(2)).exp() / values.len().max(1) as f64;
        for (i, place) in places.iter_mut().enumerate() {
            let (sin, cos) = (TAU * f64::from(periods) * i as f64 / PLACES as f64).sin_cos();
            *place += weight * (re * cos - im * sin);
        }
    }
    places
}
