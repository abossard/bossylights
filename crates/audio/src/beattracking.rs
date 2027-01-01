//! The beat tracker: from the novelty of the last 5.8 seconds or more to the beat period and the
//! places of the beats in the next blocks.
//!
//! This file is a port of `src/tempo/beattracking.c` of aubio:
//! Copyright (C) 2005-2009 Matthew Davies and Paul Brossier <piem@aubio.org>,
//! and of `aubio_autocorr` of `src/mathutils.c` of aubio:
//! Copyright (C) 2003-2014 Paul Brossier <piem@aubio.org>.
//! The licence of aubio is GPL-3.0-or-later. The source is `aubio/aubio` at the commit
//! `ad5cf975`, with the paths above.
//!
//! The types of each expression are those of the C code: where C computes a term in
//! `double` and stores a `float`, the port computes in `f64` and stores an `f32`.

use crate::filterbank::RATE;
use crate::math::{expf, floorf, logf};
use crate::mathutils::{at, first_largest, quadratic_peak_mag, quadratic_peak_pos, round, sum};
use alloc::boxed::Box;

/// The tempo that the tracker prefers in the music that it knows nothing about.
pub(crate) const PREFERRED_BPM: f64 = 120.0;
/// `g_var`: the tracker takes 2 beat periods that differ less than this as equal.
pub(crate) const NEAR: f32 = 3.901;
/// The general model must differ from the known period by more than this many blocks to start a new tempo.
pub(crate) const STEP: f64 = 2.0 * NEAR as f64;

pub(crate) struct BeatTracking {
    /// The samples of a block.
    hop: usize,
    /// How far another beat period is from the known one, in blocks.
    step_limit: f64,
    /// The beat period that the tracker prefers, in blocks (`rayparam`).
    preferred: f32,
    /// The weight of each beat period in the general model (`rwv`).
    period_weight: Box<[f32]>,
    /// The weight of each novelty value: a new value counts more (`dfwv`).
    age_weight: Box<[f32]>,
    /// The weight of each beat period in the model that knows the last period (`gwv`).
    near_weight: Box<[f32]>,
    /// The weight of each beat place (`phwv`).
    place_weight: Box<[f32]>,
    /// The novelty values with their weights, the newest first (`dfrev`).
    newest_first: Box<[f32]>,
    /// How well the novelty agrees with itself at each distance (`acf`).
    agreement: Box<[f32]>,
    /// The strength of each beat period (`acfout`).
    strength: Box<[f32]>,
    /// The strength of each beat place (`phout`).
    places: Box<[f32]>,
    /// The beats in a bar: 3 or 4, and 0 while the tracker does not know (`timesig`).
    beats_in_bar: u32,
    /// The place of the last beat of the last run (`lastbeat`).
    last_beat: f32,
    counter: i32,
    step_seen: bool,
    /// The beat period of the model that knows the last period, 0 while it is off (`gp`).
    known: f32,
    /// The beat period in blocks, 0 before the first run (`bp`).
    period: f32,
    /// The beat period of the general model in this run and in the 2 runs before it (`rp`,
    /// `rp1`, `rp2`).
    general: [f32; 3],
}

impl BeatTracking {
    /// `new_aubio_beattracking(frame, hop, 30000)`, with the `frame` that `new_aubio_tempo` gives it: 5.8
    /// seconds of blocks, up to the next power of 2.
    pub(crate) fn new(hop: usize, preferred_bpm: f64, step_limit: f64) -> Self {
        let frame = (RATE as usize * 58 / 10 / hop).next_power_of_two();
        let lags = frame / 4;
        let preferred = (60.0 * f64::from(RATE) / preferred_bpm / hop as f64) as f32;
        let zeros = |count: usize| -> Box<[f32]> { alloc::vec![0.0; count].into() };
        let rate = logf(2.0) / preferred;
        let newest = expf(rate * (frame + 2) as f32);
        let age_weight = (1..=frame)
            .map(|age| expf(rate * age as f32) / newest)
            .collect();
        let period_weight = (1..=lags)
            .map(|lag| {
                let lag = lag as f32;
                (lag / (preferred * preferred))
                    * expf(
                        (f64::from(-(lag * lag)) / (2.0 * f64::from(preferred * preferred))) as f32,
                    )
            })
            .collect();
        Self {
            hop,
            step_limit,
            preferred,
            period_weight,
            age_weight,
            near_weight: zeros(lags),
            place_weight: zeros(2 * lags),
            newest_first: zeros(frame),
            agreement: zeros(frame),
            strength: zeros(lags),
            places: zeros(frame),
            beats_in_bar: 0,
            last_beat: 0.0,
            counter: 0,
            step_seen: false,
            known: 0.0,
            period: 0.0,
            general: [1.0, 0.0, 0.0],
        }
    }

    /// The novelty values that the tracker reads (`winlen`).
    pub(crate) fn frame(&self) -> usize {
        self.newest_first.len()
    }

    /// The tracker runs one time for this number of blocks (`step`). It is also 1 more than the longest
    /// beat period that it finds, in blocks (`laglen`).
    pub(crate) fn step(&self) -> usize {
        self.strength.len()
    }

    /// `aubio_beattracking_do`: takes the novelty of the last `frame` blocks. Writes the
    /// count of the beats plus 1 to `beats[0]`, and the place of each beat in the next
    /// `step` blocks after it.
    pub(crate) fn run(&mut self, novelty: &[f32], beats: &mut [f32]) {
        let (frame, step) = (self.frame(), self.step());
        // The novelty with its weights, the newest first.
        let weighted = novelty.iter().zip(&*self.age_weight).rev();
        for (to, (value, weight)) in self.newest_first.iter_mut().zip(weighted) {
            *to = value * weight;
        }
        autocorrelation(novelty, &mut self.agreement);

        // The strength of each period: the agreement at 1, 2, 3 and 4 times the period.
        let bar = if self.beats_in_bar == 0 {
            4
        } else {
            self.beats_in_bar as usize
        };
        self.strength.fill(0.0);
        for (lag, strength) in self.strength.iter_mut().enumerate().take(step - 1).skip(1) {
            for a in 1..=bar {
                for b in 1..2 * a {
                    *strength = (f64::from(*strength)
                        + f64::from(at(&self.agreement, lag * a + b - 1)) * 1.0
                            / (2.0 * a as f64 - 1.0)) as f32;
                }
            }
        }
        weigh(&mut self.strength, &self.period_weight);
        let best = first_largest(&self.strength);
        self.general[0] = if best > 0 && best < step - 1 {
            quadratic_peak_pos(&self.strength, best)
        } else {
            self.preferred
        };

        self.check_state();
        let period = self.period;
        beats.fill(0.0);
        // aubio stops only at 0. A period of minus infinity comes from a division by 0 in
        // `quadratic_peak_pos`, and then the loop below never ends: the port stops there too.
        if !period.is_finite() || period <= 0.0 {
            return;
        }

        // The strength of each beat place: the sum of the novelty at that place in each
        // period.
        let periods = floorf(frame as f32 / period) as u32;
        self.places.fill(0.0);
        for (place, strength) in self.places.iter_mut().enumerate() {
            if place as f32 >= period {
                break;
            }
            for k in 0..periods {
                let index = place + round(period * k as f32) as u32 as usize;
                if let Some(value) = self.newest_first.get(index) {
                    *strength += value;
                }
            }
        }
        weigh(&mut self.places, &self.place_weight);
        let best = first_largest(&self.places);
        let mut place = if best >= frame - 1 {
            step as f32 - self.last_beat
        } else {
            quadratic_peak_pos(&self.places, best)
        };
        // Take back the delay of one block.
        place += 1.0;

        // The 2 `while` loops below end. Each value is finite: the period (the check above),
        // `place` (`quadratic_peak_pos` gives a finite place, and `last_beat` is a finite
        // beat of the run before), and so `beat`. The period is 25 or more: `check_state`
        // doubles a period below 25. Each value is also small: the top of the parabola at
        // the first largest value is near that value, so `place` stays near the `frame`
        // places, and `beat` near `step`. So each pass moves `beat` by 25 or more toward the
        // end of its loop.
        let mut beat = period - place;
        // The next beat would come sooner than 60 % of a period after the last beat: skip it.
        if f64::from(step as f32 - self.last_beat - place) < -0.40 * f64::from(period) {
            beat += period;
        }
        while beat + period < 0.0 {
            beat += period;
        }
        let mut count = 1;
        let mut write = |beat: f32| {
            if let Some(to) = beats.get_mut(count) {
                *to = beat;
            }
            count += 1;
        };
        if beat >= 0.0 {
            write(beat);
        }
        while beat + period <= step as f32 {
            beat += period;
            write(beat);
        }
        self.last_beat = beat;
        if let Some(first) = beats.first_mut() {
            *first = count as f32;
        }
    }

    /// `aubio_beattracking_checkstate`: selects the model, and sets the beat period.
    fn check_state(&mut self) {
        let step = self.step();
        let [general, general_1, general_2] = self.general;
        let mut known = self.known;
        if known != 0.0 {
            // The strength of each period again, now with the weights around the known period.
            self.strength.fill(0.0);
            for (lag, strength) in self.strength.iter_mut().enumerate().take(step - 1).skip(1) {
                for a in 1..=self.beats_in_bar as usize {
                    for b in 1..2 * a {
                        *strength += at(&self.agreement, lag * a + b - 1);
                    }
                }
            }
            weigh(&mut self.strength, &self.near_weight);
            known = quadratic_peak_pos(&self.strength, first_largest(&self.strength));
        }

        // A step: the general model and the known period differ by more than `step_limit`. This
        // is true in the first run, where the known period is 0.
        let mut constant = false;
        if self.counter == 0 {
            self.step_seen = f64::from((known - general).abs()) > self.step_limit;
            if self.step_seen {
                self.counter = 3;
            }
        }
        if self.counter == 1 && self.step_seen {
            // The third run after a step: the general model must agree with its last 2 values.
            constant = (2.0 * general - general_1 - general_2).abs() < NEAR;
            self.counter = if constant { 0 } else { 2 };
        } else if self.counter > 0 {
            self.counter -= 1;
        }
        self.general = [general, general, general_1];

        let mut period;
        if constant {
            // The first run of a new known period.
            known = general;
            self.beats_in_bar = beats_in_bar(&self.agreement, known as u32 as usize);
            for (weight, lag) in self.near_weight.iter_mut().zip(1_u16..) {
                let distance = (f64::from(lag) - f64::from(known)) as f32;
                *weight =
                    expf((-0.5 * f64::from(distance * distance) / f64::from(NEAR * NEAR)) as f32);
            }
            period = known;
            self.place_weight.fill(1.0);
        } else if self.beats_in_bar != 0 {
            // The model that knows the last period: a beat place near the last beat counts more.
            period = known;
            if step as f32 > self.last_beat {
                for (weight, place) in self.place_weight.iter_mut().zip(0_u16..) {
                    let distance =
                        (1.0 + f64::from(place) - step as f64 + f64::from(self.last_beat)) as f32;
                    *weight = expf(
                        (-0.5 * f64::from(distance * distance) / (f64::from(period) / 8.0)) as f32,
                    );
                }
            } else {
                self.place_weight.fill(1.0);
            }
        } else {
            // The general model.
            period = general;
            self.place_weight.fill(1.0);
        }
        // A tempo above 144 BPM: take half of it.
        while 0.0 < period && period < 25.0 {
            period *= 2.0;
        }
        (self.known, self.period) = (known, period);
    }

    /// The beat period of the general model in the last run, in blocks. This model does not know the last tempo,
    /// so it has the tempo of another song first.
    pub(crate) fn newest_period(&self) -> f32 {
        self.general[0]
    }

    /// `aubio_beattracking_get_bpm`: the tempo, 0 before the first run.
    pub(crate) fn bpm(&self) -> f32 {
        if self.period == 0.0 {
            0.0
        } else {
            (60.0 / f64::from(self.period_s())) as f32
        }
    }

    /// `aubio_beattracking_get_period_s`: the time between 2 beats in seconds.
    pub(crate) fn period_s(&self) -> f32 {
        self.hop as f32 * self.period / RATE as f32
    }

    /// `aubio_beattracking_get_confidence`: how much the known period stands out. It is 0
    /// while the general model runs.
    pub(crate) fn confidence(&self) -> f32 {
        if self.known != 0.0 {
            let all = sum(&self.strength);
            if all != 0.0 {
                return quadratic_peak_mag(&self.strength, self.known) / all;
            }
        }
        0.0
    }
}

/// `fvec_weight`: each value times its weight, for the values that have a weight.
fn weigh(values: &mut [f32], weights: &[f32]) {
    for (value, weight) in values.iter_mut().zip(weights) {
        *value *= weight;
    }
}

/// `aubio_autocorr`: for each distance, the mean of the products of 2 values at that
/// distance.
fn autocorrelation(values: &[f32], agreement: &mut [f32]) {
    for (distance, to) in agreement.iter_mut().enumerate() {
        let pairs = values.iter().zip(values.iter().skip(distance));
        let sum = pairs.fold(0.0_f32, |sum, (early, late)| sum + early * late);
        *to = sum / (values.len() - distance) as f32;
    }
}

/// `fvec_gettimesig`: 3 or 4 beats in a bar, from the agreement at 3 and at 4 times the
/// beat period. For a period of 86 blocks or more, aubio reads past the end of the vector:
/// the port reads 0 there.
fn beats_in_bar(agreement: &[f32], period: usize) -> u32 {
    if period < 2 {
        return 4;
    }
    let (mut three, mut four) = (0.0_f32, 0.0_f32);
    for near in 0..4 {
        // The 4 places from 2 before a multiple of the period to 1 after it.
        let of = |multiple: usize| at(agreement, multiple * period + near - 2);
        if agreement.len() > 6 * period + 2 {
            three += of(3);
            four += of(4);
        } else {
            three += of(3) + of(6);
            four += of(4) + of(2);
        }
    }
    if three > four { 3 } else { 4 }
}
