//! The pitch: the method "yinfft", which finds the period of the sound in its spectrum.
//!
//! This file is a port of `src/pitch/pitch.c` and `src/pitch/pitchyinfft.c`, and of
//! `aubio_freqtomidi` and `aubio_miditofreq` of `src/mathutils.c` of aubio:
//! Copyright (C) 2003-2014 Paul Brossier <piem@aubio.org>.
//! The licence of aubio is GPL-3.0-or-later. The source is `aubio/aubio` at the commit
//! `ad5cf975`, with the paths above.
//!
//! It has the values that the owner's QLC+ fork sets after
//! `new_aubio_pitch("yinfft", 4096, 500, 30000)`: the unit "midi", silence -50 dB,
//! tolerance 0.8.
//!
//! aubio keeps the last 4096 samples for the pitch, and transforms them with the window
//! "hanningz". The tempo and the onset transform the same samples with the same window, so
//! the port computes that transform one time.

use crate::fft::{BINS, Fft, SIZE};
use crate::filterbank::RATE;
use crate::math::{expf, logf, power_of_10f};
use crate::mathutils::{at, first_smallest, quadratic_peak_pos, round};
use crate::port::Pitch;
use alloc::boxed::Box;

/// A period is a pitch when its value of the yin function is below this
/// (`AubioConfig::pitchTolerance`).
const TOLERANCE: f32 = 0.8;
/// A block below this level in dB gives no pitch (`AubioConfig::pitchSilenceDb`).
const SILENCE_DB: f32 = -50.0;

/// How well a person hears each frequency: the frequencies in Hz, and the level in dB.
/// The yin function weights each bin with it.
const HEARING_HZ: [f32; 35] = [
    0.0, 20.0, 25.0, 31.5, 40.0, 50.0, 63.0, 80.0, 100.0, 125.0, 160.0, 200.0, 250.0, 315.0, 400.0,
    500.0, 630.0, 800.0, 1000.0, 1250.0, 1600.0, 2000.0, 2500.0, 3150.0, 4000.0, 5000.0, 6300.0,
    8000.0, 9000.0, 10000.0, 12500.0, 15000.0, 20000.0, 25100.0, -1.0,
];
const HEARING_DB: [f32; 34] = [
    -75.8, -70.1, -60.8, -52.1, -44.2, -37.5, -31.3, -25.6, -20.9, -16.5, -12.6, -9.60, -7.00,
    -4.70, -3.00, -1.80, -0.80, -0.20, -0.00, 0.50, 1.60, 3.20, 5.40, 7.80, 8.10, 5.30, -2.40,
    -11.1, -12.8, -12.2, -7.40, -17.8, -17.8, -17.8,
];

pub(crate) struct Detector {
    /// The weight of each bin (`weight`).
    hearing: Box<[f32]>,
    /// The weighted square of the norm of each bin, for all `SIZE` bins of the full
    /// transform (`sqrmag`).
    squares: Box<[f32]>,
    /// The transform of `squares`: only its real part has values.
    transform: Box<[f32]>,
    unused: Box<[f32]>,
    /// The yin function: a low value at a period of the sound (`yinfft`).
    yin: Box<[f32]>,
    /// The period that the confidence reads (`peak_pos`).
    peak: usize,
    /// aubio tests a period below this for an error of an octave (`short_period`).
    short_period: usize,
}

impl Detector {
    /// `new_aubio_pitchyinfft(30000, 4096)`.
    pub(crate) fn new() -> Self {
        let zeros = |count: usize| -> Box<[f32]> { alloc::vec![0.0; count].into() };
        let mut hearing = zeros(BINS);
        let mut j = 1;
        let hz = |j: usize| at(&HEARING_HZ, j);
        for (weight, bin) in hearing.iter_mut().zip(0_u16..) {
            let freq = f32::from(bin) / SIZE as f32 * RATE as f32;
            while freq > hz(j) && hz(j) > 0.0 {
                j += 1;
            }
            let (a0, f0, a1, f1) = (at(&HEARING_DB, j - 1), hz(j - 1), at(&HEARING_DB, j), hz(j));
            let db = if f0 == f1 {
                a0
            } else if f0 == 0.0 {
                (a1 - a0) / f1 * freq + a0
            } else {
                (f64::from((a1 - a0) / (f1 - f0) * freq)
                    + (f64::from(a0) - f64::from(a1 - a0) / (f64::from(f1 / f0) - 1.0)))
                    as f32
            };
            while freq > hz(j) {
                j += 1;
            }
            // `DB2LIN`.
            *weight = power_of_10f(db * 0.05);
        }
        Self {
            hearing,
            squares: zeros(SIZE),
            transform: zeros(BINS),
            unused: zeros(BINS),
            yin: zeros(BINS),
            peak: 0,
            short_period: round(RATE as f32 / 1300.0) as usize,
        }
    }

    /// `aubio_pitch_do` with the method "yinfft": takes the transform of the last 4096
    /// samples with the window, and the level of the block in dB.
    pub(crate) fn step(&mut self, re: &[f32], im: &[f32], level_db: f32, fft: &mut Fft) -> Pitch {
        // `aubio_pitchyinfft_do`. The weighted square of the norm of each bin. The upper
        // half of the full transform mirrors the lower half.
        let mut sum = 0.0_f32;
        let (lower, upper) = self.squares.split_at_mut(BINS);
        for (((square, re), im), weight) in lower.iter_mut().zip(re).zip(im).zip(&*self.hearing) {
            *square = (re * re + im * im) * weight;
            sum += *square;
        }
        for (mirror, square) in upper.iter_mut().rev().zip(lower.iter().skip(1)) {
            *mirror = *square;
        }
        sum *= 2.0;

        // The transform of the squares gives the sum of the squares of the differences at
        // each period, then the mean of these sums so far divides each of them.
        fft.forward(&self.squares, &mut self.transform, &mut self.unused);
        let mut total = 0.0_f32;
        for ((yin, part), period) in self.yin.iter_mut().zip(&*self.transform).zip(0_u16..) {
            if period == 0 {
                *yin = 1.0;
                continue;
            }
            *yin = sum - part;
            total += *yin;
            if total != 0.0 {
                *yin *= f32::from(period) / total;
            } else {
                *yin = 1.0;
            }
        }

        let best = first_smallest(&self.yin);
        let mut period = 0.0;
        if at(&self.yin, best) < TOLERANCE {
            if best > self.short_period {
                // aubio does not set `peak_pos` here: the confidence reads an older period.
                period = quadratic_peak_pos(&self.yin, best);
            } else {
                // A short period can be the half of the true period.
                self.peak = if at(&self.yin, best / 2) < TOLERANCE {
                    best / 2
                } else {
                    best
                };
                period = quadratic_peak_pos(&self.yin, self.peak);
            }
        } else {
            self.peak = 0;
        }

        // `aubio_pitch_do_yinfft` and `aubio_pitch_do`: from the period to Hz, then to a
        // MIDI note.
        let mut hz = if period > 0.0 {
            (f64::from(RATE) / (f64::from(period) + 0.0)) as f32
        } else {
            0.0
        };
        if level_db < SILENCE_DB {
            hz = 0.0;
        }
        Pitch {
            midi: hz_to_midi(hz),
            confidence: (1.0 - f64::from(at(&self.yin, self.peak))) as f32,
        }
    }
}

/// `aubio_freqtomidi`.
fn hz_to_midi(hz: f32) -> f32 {
    if hz < 2.0 || hz > 100_000.0 {
        return 0.0;
    }
    let ratio = (f64::from(hz) / 6.875) as f32;
    let octaves = (f64::from(logf(ratio)) / core::f64::consts::LN_2) as f32;
    octaves * 12.0 - 3.0
}

/// `aubio_miditofreq`: the frequency of a MIDI note in Hz.
pub(crate) fn midi_to_hz(midi: f32) -> f32 {
    if midi > 140.0 {
        return 0.0;
    }
    let octaves = ((f64::from(midi) + 3.0) / 12.0) as f32;
    let ratio = expf((f64::from(octaves) * core::f64::consts::LN_2) as f32);
    (f64::from(ratio) * 6.875) as f32
}
