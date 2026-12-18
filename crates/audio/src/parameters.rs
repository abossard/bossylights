// Default values in this file come from Q Light Controller Plus, engine/audio/src/audiochannelconfig.h.
// Copyright (c) Massimo Callegari.
// Licensed under the Apache License, Version 2.0.
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
//
// Limits in this file come from Q Light Controller Plus, qmlui/virtualconsole/vcaudiotriggers.cpp.
// Copyright (c) Massimo Callegari.
// Licensed under the Apache License, Version 2.0.
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
//
// The fork took the default values of the kick and the upper limits of the 4 powers from LedFx,
// ledfx/effects/audio.py (audiochannelconfig.h:65-68 and 105 name the lines; the fork names no version).
// Copyright (c) 2018 Austin Hodges and the LedFx contributors.
// Licensed under the GNU General Public License, version 3.
//
// The default onset threshold 0.058 comes from aubio, src/onset/onset.c:299.
// Copyright (C) 2006-2013 Paul Brossier <piem@aubio.org>.
// Licensed under the GNU General Public License, version 3 or later.
// Source: aubio/aubio, commit ad5cf975.
//
// Copyright (c) 2026 Andre Bossard.

//! The settings of the operator: plain data in Hz, dB and milliseconds. The default values
//! are those of `audiochannelconfig.h` of the owner's QLC+ fork.

use crate::math::{exp, power};
use crate::port::BANK_RANGES_HZ;

/// The length of one block in milliseconds: 1000 / 60.
pub(crate) const BLOCK_MS: f64 = 1000.0 / 60.0;
/// The highest frequency of the analysis in Hz: half the rate.
const TOP_HZ: f32 = 15_000.0;
/// The longest attack and release in ms. A longer time gives a part of 0 in one block in
/// `f64`: then the power never moves.
const LONGEST_MS: f32 = 60_000.0;
/// The most blocks of the mean of the kick (`vcaudiotriggers.cpp:667` of the fork).
pub(crate) const KICK_BLOCKS: usize = 500;

/// All settings of the analysis. Start from `Parameters::default()` and change fields.
#[derive(Clone, Copy, Debug, PartialEq)]
#[non_exhaustive]
pub struct Parameters {
    /// A sound below this level in dB is silence: the noise gate closes. From -100 to 0.
    pub gate_db: f32,
    /// The ranges of the powers beat, bass, mid and high, from low to high.
    pub ranges: [Range; 4],
    pub kick: Kick,
    /// How many onsets the analysis gives: from 0, the fewest, to 1, the most. 0.5 gives the
    /// threshold of the fork.
    pub onset_sensitivity: f32,
}

/// One frequency range of the powers. It starts at the upper edge of the range below it,
/// or at 0 Hz. Start from `Parameters::default()` and change fields.
#[derive(Clone, Copy, Debug, PartialEq)]
#[non_exhaustive]
pub struct Range {
    /// The upper edge in Hz, from 0 to 15,000.
    pub max_hz: f32,
    /// The time in ms in which the power follows a rise of its input to 63 %. The part of a
    /// rise in one block is `1 - exp(-block_ms / attack_ms)`. From 0 to 60,000. A longer
    /// time makes the power rise slower.
    pub attack_ms: f32,
    /// The time in ms in which the power follows a fall of its input to 63 %. From 0 to
    /// 60,000. A longer time makes the power fall slower.
    pub release_ms: f32,
}

/// The kick: a fast rise of the low bands. Start from `Parameters::default()` and change
/// fields.
#[derive(Clone, Copy, Debug, PartialEq)]
#[non_exhaustive]
pub struct Kick {
    /// The kick reads the bands of the low bank up to this frequency in Hz. From 20 to 350,
    /// the end of the low bank. A drum above this frequency gives no kick.
    pub max_hz: f32,
    /// A kick is a rise of these bands by this part over their mean. From 0 to 5. A higher
    /// rise gives fewer kicks.
    pub rise: f32,
    /// The largest of these bands must reach this level. From 0 to 10. A higher level gives
    /// fewer kicks.
    pub level: f32,
    /// No kick comes in this time in ms after a kick. From 0 to 2000. A longer pause gives
    /// fewer kicks.
    pub pause_ms: f32,
    /// The time in ms of the mean: a whole count of blocks, from 1 block to 500 blocks
    /// (16.7 ms to 8333 ms). A shorter mean follows the level faster: a slow rise then gives
    /// no kick.
    pub mean_ms: f32,
}

/// The attack and the release that give the parts 0.97 and 0.2 of the fork in one block
/// (`FreqPowerConfig`, `audiochannelconfig.h:107-110`).
const ATTACK_MS: f32 = 4.752_999_3;
const RELEASE_MS: f32 = 74.690_34;
/// The upper edges of the 4 ranges in Hz (`FreqPowerConfig`).
const EDGES_HZ: [f32; 4] = [100.0, 250.0, 3000.0, 10_000.0];

impl Default for Parameters {
    fn default() -> Self {
        Self {
            gate_db: -80.0,
            ranges: EDGES_HZ.map(|max_hz| Range {
                max_hz,
                ..Range::default()
            }),
            kick: Kick::default(),
            onset_sensitivity: 0.5,
        }
    }
}

impl Default for Range {
    /// The beat range: the lowest of the 4.
    fn default() -> Self {
        Self {
            max_hz: 100.0,
            attack_ms: ATTACK_MS,
            release_ms: RELEASE_MS,
        }
    }
}

impl Default for Kick {
    /// The values of `KickConfig` (`audiochannelconfig.h:63-72`): 100 Hz, a rise of 0.5, the
    /// level 0.5, a pause of 0.1 s, and a mean of 12 blocks.
    fn default() -> Self {
        Self {
            max_hz: 100.0,
            rise: 0.5,
            level: 0.5,
            pause_ms: 100.0,
            mean_ms: 200.0,
        }
    }
}

/// `value` in the range from `low` to `high`, or `default` when it is not finite.
fn kept(value: f32, default: f32, low: f32, high: f32) -> f32 {
    if value.is_finite() {
        value.clamp(low, high)
    } else {
        default
    }
}

impl Parameters {
    /// The parameters with each value in its range. A value that is not finite becomes its
    /// default. The 4 edges of the ranges are in rising order.
    pub(crate) fn kept(self) -> Self {
        let default = Self::default();
        let mut ranges = self.ranges;
        for (range, default) in ranges.iter_mut().zip(default.ranges) {
            *range = Range {
                max_hz: kept(range.max_hz, default.max_hz, 0.0, TOP_HZ),
                attack_ms: kept(range.attack_ms, default.attack_ms, 0.0, LONGEST_MS),
                release_ms: kept(range.release_ms, default.release_ms, 0.0, LONGEST_MS),
            };
        }
        let mut edges = ranges.map(|range| range.max_hz);
        edges.sort_unstable_by(f32::total_cmp);
        for (range, edge) in ranges.iter_mut().zip(edges) {
            range.max_hz = edge;
        }
        let (kick, base) = (self.kick, default.kick);
        let [[_, low_bank_hz], ..] = BANK_RANGES_HZ;
        let mean_ms = Kick {
            mean_ms: kept(kick.mean_ms, base.mean_ms, 0.0, f32::MAX),
            ..kick
        };
        Self {
            gate_db: kept(self.gate_db, default.gate_db, -100.0, 0.0),
            ranges,
            kick: Kick {
                max_hz: kept(kick.max_hz, base.max_hz, 20.0, low_bank_hz),
                rise: kept(kick.rise, base.rise, 0.0, 5.0),
                level: kept(kick.level, base.level, 0.0, 10.0),
                pause_ms: kept(kick.pause_ms, base.pause_ms, 0.0, 2000.0),
                mean_ms: (mean_ms.blocks() as f64 * BLOCK_MS) as f32,
            },
            onset_sensitivity: kept(self.onset_sensitivity, default.onset_sensitivity, 0.0, 1.0),
        }
    }

    /// The thresholds of the peak pickers of the onset and of the tempo.
    ///
    /// The tempo has the threshold of the fork: 0.3 (`AubioConfig::tempoThreshold`). The
    /// default onset sensitivity 0.5 gives the onset threshold of the fork: 0.058 (aubio,
    /// method "hfc"). From 0.5 down to 0, the threshold rises in equal ratios to the highest
    /// value that the fork permits: 10 (`qmlui/virtualconsole/vcaudiotriggers.cpp:1753`).
    /// From 0.5 up to 1, it falls in equal steps to 0.
    pub(crate) fn thresholds(&self) -> [f32; 2] {
        let (sensitivity, default) = (f64::from(self.onset_sensitivity), f64::from(0.058_f32));
        let onset = if sensitivity < 0.5 {
            default * power(10.0 / default, (0.5 - sensitivity) / 0.5)
        } else {
            default * ((1.0 - sensitivity) / 0.5)
        };
        [onset as f32, 0.3]
    }
}

impl Kick {
    /// The blocks of the mean: `mean_ms` rounded to a whole count of blocks, from 1 to 500.
    pub(crate) fn blocks(&self) -> usize {
        ((f64::from(self.mean_ms) / BLOCK_MS + 0.5) as usize).clamp(1, KICK_BLOCKS)
    }
}

impl Range {
    /// The parts of a rise and of a fall of the input that the power takes in one block.
    pub(crate) fn parts(&self) -> [f64; 2] {
        [self.attack_ms, self.release_ms].map(|time_ms| {
            if time_ms > 0.0 {
                1.0 - exp(-BLOCK_MS / f64::from(time_ms))
            } else {
                1.0
            }
        })
    }
}
