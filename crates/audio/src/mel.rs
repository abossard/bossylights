//! One bank after the gain control and the smoothing: the level and the novelty of each
//! band.
//!
//! This file is a port of `engine/audio/src/melpostprocessor.cpp` of the owner's QLC+ fork,
//! with the default values of `MelPostProcessor::Config` (`melpostprocessor.h:37-49`):
//! Copyright (c) Massimo Callegari, licence Apache-2.0. The source is the commit `d2e6b2b4`
//! of the fork.
//!
//! The fork takes the filters from LedFx (`ledfx/effects/melbank.py:374-378` and the
//! `ExpFilter` of LedFx, as `melpostprocessor.h` of the fork names them; the fork names no
//! version of LedFx): Copyright (c) 2018 Austin Hodges and the LedFx contributors, licence
//! GPL-3.0.

use crate::math::{exp, power};
use crate::{BANDS, Bank};

/// How a state follows its input: the part of the input in the new state, when the input
/// is above the state (`rise`) and when it is not (`fall`). LedFx and the fork name this an
/// `ExpFilter`.
#[derive(Clone, Copy)]
pub(crate) struct Follow {
    pub(crate) rise: f64,
    pub(crate) fall: f64,
}

impl Follow {
    pub(crate) fn next(&self, state: f64, input: f64) -> f64 {
        let part = if input > state { self.rise } else { self.fall };
        part * input + (1.0 - part) * state
    }
}

/// The energy of a band goes to this power, so that a peak stands out.
const POWER: f64 = 1.962_610_505_505_150_6;
/// The width of the blur in bands. The gain control reads the largest band after the blur.
const SIGMA: f64 = 1.0;
/// The blur reaches this many bands to each side: 4 times `SIGMA`.
const REACH: usize = 4;
const GAIN: Follow = Follow {
    rise: 0.99,
    fall: 0.01,
};
const LEVEL: Follow = Follow {
    rise: 0.99,
    fall: 0.7,
};
const COMMON: Follow = Follow {
    rise: 0.01,
    fall: 0.99,
};
const NOVELTY: Follow = Follow {
    rise: 0.99,
    fall: 0.15,
};

#[derive(Clone, Copy, Default)]
struct Band {
    level: f64,
    /// The slow mean of the level.
    common: f64,
    /// How much the level is above its slow mean, smoothed.
    novelty: f64,
}

pub(crate) struct MelPost {
    /// The weights of the blur, from `REACH` bands below a band to `REACH` bands above it.
    blur: [f64; 2 * REACH + 1],
    /// False until the first block with the gate open. That block sets each state with no
    /// smoothing.
    started: bool,
    /// The largest band after the blur, smoothed. The level of a band is its part of this.
    gain: f64,
    bands: [Band; BANDS],
}

impl MelPost {
    pub(crate) fn new() -> Self {
        let mut blur = [0.0; 2 * REACH + 1];
        let mut sum = 0.0;
        for (weight, at) in blur.iter_mut().zip(0_u8..) {
            let x = f64::from(at) - REACH as f64;
            *weight = exp(-0.5 * (x * x) / (SIGMA * SIGMA));
            sum += *weight;
        }
        for weight in &mut blur {
            *weight /= sum;
        }
        Self {
            blur,
            started: false,
            gain: 0.0,
            bands: [Band::default(); BANDS],
        }
    }

    /// Takes the energies of one block and writes the level and the novelty of each band to
    /// `bank`. Gives the levels before they become `f32`. With the gate closed, all are 0
    /// and no state changes.
    pub(crate) fn process(
        &mut self,
        energies: &[f32],
        gate_open: bool,
        bank: &mut Bank,
    ) -> [f64; BANDS] {
        let mut levels = [0.0; BANDS];
        bank.processed = [0.0; BANDS];
        bank.novelty = [0.0; BANDS];
        if !gate_open {
            return levels;
        }
        let mut powered = [0.0; BANDS];
        for (powered, energy) in powered.iter_mut().zip(energies) {
            *powered = power(f64::from(*energy).max(0.0), POWER);
        }
        // The largest band after the blur. A band outside the bank adds nothing.
        let mut peak = 0.0;
        for at in 0..BANDS {
            let mut blurred = 0.0;
            for (weight, offset) in self.blur.iter().zip(0..) {
                if let Some(near) = (at + offset)
                    .checked_sub(REACH)
                    .and_then(|from| powered.get(from))
                {
                    blurred += near * weight;
                }
            }
            if blurred > peak {
                peak = blurred;
            }
        }
        self.gain = if self.started {
            GAIN.next(self.gain, peak)
        } else {
            peak
        };
        let outputs = levels
            .iter_mut()
            .zip(bank.processed.iter_mut().zip(&mut bank.novelty));
        for ((band, powered), (level, (processed, novelty))) in
            self.bands.iter_mut().zip(powered).zip(outputs)
        {
            let mut part = if self.gain > 0.0 {
                powered / self.gain
            } else {
                0.0
            };
            if !part.is_finite() {
                part = 0.0;
            }
            if self.started {
                band.level = LEVEL.next(band.level, part);
                band.common = COMMON.next(band.common, band.level);
                band.novelty = NOVELTY.next(band.novelty, band.level - band.common);
            } else {
                *band = Band {
                    level: part,
                    common: part,
                    novelty: 0.0,
                };
            }
            *level = band.level;
            *processed = band.level as f32;
            *novelty = band.novelty as f32;
        }
        self.started = true;
        levels
    }
}
