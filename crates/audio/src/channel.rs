//! The audio code of the owner's QLC+ fork after aubio: the loudness, the noise gate, the
//! powers and the kick.
//!
//! This file is a port of `engine/audio/src/audiocapture.cpp`, `audiochannel.cpp` and
//! `aubioprocessor.cpp` of the fork: Copyright (c) Massimo Callegari, licence Apache-2.0.
//! The source is the commit `d2e6b2b4` of the fork. Each part names its lines.
//!
//! The fork takes the powers and the kick from LedFx (`ledfx/effects/audio.py:1107-1331`, as
//! the comments of `audiochannel.cpp` and `audiochannelconfig.h` of the fork name them; the
//! fork names no version of LedFx): Copyright (c) 2018 Austin Hodges and the LedFx
//! contributors, licence GPL-3.0.

use crate::math::{log10, sqrt};
use crate::mel::Follow;
use crate::parameters::{BLOCK_MS, KICK_BLOCKS, Kick, Range};
use crate::{BANDS, Bank, HOP, Powers};

/// How loud one block is: the port of `audiocapture.cpp:404-436`.
pub(crate) struct Loudness {
    pub(crate) rms: f64,
    pub(crate) rms_db: f64,
    pub(crate) peak_db: f64,
    /// `rms_db` on a scale from 0 at -100 dB to 1 at 0 dB.
    normal: f64,
    /// True when each sample is 0.
    silent: bool,
}

impl Loudness {
    pub(crate) fn of(hop: &[f32; HOP]) -> Self {
        let (mut squares, mut peak) = (0.0_f64, 0.0_f64);
        for sample in hop {
            let sample = f64::from(*sample);
            squares += sample * sample;
            peak = peak.max(sample.abs());
        }
        let rms = sqrt(squares / HOP as f64);
        let db = |level: f64| {
            if level > 0.0 {
                20.0 * log10(level)
            } else {
                -100.0
            }
        };
        let (rms_db, silent) = (db(rms), rms == 0.0);
        Self {
            rms,
            rms_db,
            peak_db: db(peak),
            normal: if silent { 0.0 } else { normal(rms_db) },
            silent,
        }
    }
}

/// A level in dB on a scale from 0 at -100 dB to 1 at 0 dB.
fn normal(db: f64) -> f64 {
    (1.0 + db / 100.0).clamp(0.0, 1.0)
}

/// The part of the loudness of a block in the level that the gate reads (`audiochannel.h:89`).
const GATE_PART: f64 = 0.99;
/// The level that the gate reads before the first block (`audiochannel.cpp:187`).
const GATE_START: f64 = -90.0;

/// The noise gate: the port of `audiochannel.cpp:296-305`. The hold time of the fork is 0
/// (`NoiseGateConfig`), so the gate closes in the first block below the threshold.
pub(crate) struct Gate {
    /// `Loudness::normal`, smoothed.
    pub(crate) level: f64,
}

impl Gate {
    pub(crate) const fn new() -> Self {
        Self { level: GATE_START }
    }

    /// True when the gate is open for a block of this loudness. `threshold_db` is the
    /// threshold of the gate.
    pub(crate) fn open(&mut self, loudness: &Loudness, threshold_db: f32) -> bool {
        self.level = GATE_PART * loudness.normal + (1.0 - GATE_PART) * self.level;
        let below = self.level <= normal(f64::from(threshold_db));
        !(loudness.silent || below)
    }
}

/// The first band of a bank with its centre above `hz`, or the count of the bands
/// (`audiochannel.cpp:54-73`).
fn band_above(hz: f64, bank: &Bank) -> usize {
    if hz <= f64::from(bank.min_hz) {
        return 0;
    }
    if hz >= f64::from(bank.max_hz) {
        return BANDS;
    }
    bank.centres_hz
        .iter()
        .position(|centre| f64::from(*centre) > hz)
        .unwrap_or(BANDS)
}

/// The powers of the 4 frequency ranges beat, bass, mid and high: the port of
/// `audiochannel.cpp:307-346`.
pub(crate) struct Ranges {
    /// The band of the full bank where each range ends.
    ends: [usize; 4],
    follow: [Follow; 4],
    smooth: [f64; 4],
}

impl Ranges {
    pub(crate) const fn new() -> Self {
        Self {
            ends: [0; 4],
            follow: [Follow {
                rise: 1.0,
                fall: 1.0,
            }; 4],
            smooth: [0.0; 4],
        }
    }

    /// Takes the ranges of the operator. The smoothed powers stay.
    pub(crate) fn set(&mut self, ranges: &[Range; 4], full: &Bank) {
        for ((end, follow), range) in self.ends.iter_mut().zip(&mut self.follow).zip(ranges) {
            *end = band_above(f64::from(range.max_hz), full);
            let [rise, fall] = range.parts();
            *follow = Follow { rise, fall };
        }
    }

    /// Takes the levels of the full bank of one block. Gives the powers, and the powers
    /// before the smoothing.
    pub(crate) fn step(&mut self, levels: &[f64; BANDS]) -> (Powers, Powers) {
        let mut raw = [0.0; 4];
        let mut start = 0;
        let ranges = self.ends.iter().zip(&self.follow).zip(&mut self.smooth);
        for (((end, follow), smooth), raw) in ranges.zip(&mut raw) {
            let range = levels.get(start..*end).unwrap_or_default();
            let mean = if range.is_empty() {
                0.0
            } else {
                range.iter().sum::<f64>() / range.len() as f64
            };
            *raw = mean.clamp(0.0, 1.0);
            *smooth = follow.next(*smooth, *raw);
            start = *end;
        }
        (powers(self.smooth), powers(raw))
    }
}

/// The powers as a script reads them. Low is the mean of beat and bass. No power is above 1
/// (`audiochannel.cpp:727-731`, `audioview.cpp:57-70`).
fn powers([beat, bass, mid, high]: [f64; 4]) -> Powers {
    let [beat, bass, low, mid, high] =
        [beat, bass, (beat + bass) * 0.5, mid, high].map(|power| power.min(1.0) as f32);
    Powers {
        beat,
        bass,
        low,
        mid,
        high,
    }
}

/// The kick detector: the port of `audiochannel.cpp:526-599`.
pub(crate) struct Kicks {
    /// The band of the low bank where the kick range ends (`audiochannel.cpp:75-92`).
    end: usize,
    rise: f64,
    level: f64,
    pause_s: f64,
    /// The number of blocks of the mean.
    blocks: usize,
    /// The sum of the kick range in each of the last blocks, in a ring.
    sums: [f64; KICK_BLOCKS],
    /// The place of the newest sum in `sums`.
    newest: usize,
    filled: usize,
    since_s: f64,
}

impl Kicks {
    pub(crate) const fn new() -> Self {
        Self {
            end: 0,
            rise: 0.0,
            level: 0.0,
            pause_s: 0.0,
            blocks: 1,
            sums: [0.0; KICK_BLOCKS],
            newest: 0,
            filled: 0,
            since_s: 0.0,
        }
    }

    /// Takes the kick settings of the operator. When the count of the kick bands changes,
    /// the past sums go, as the fork resets its history (`audiochannel.cpp:126-131,197`).
    /// Else they stay.
    pub(crate) fn set(&mut self, kick: &Kick, low: &Bank) {
        let above = low
            .centres_hz
            .iter()
            .position(|centre| *centre > kick.max_hz);
        let end = above.map_or(BANDS, |at| at.saturating_sub(1).clamp(1, BANDS));
        if end != self.end {
            self.sums = [0.0; KICK_BLOCKS];
            self.filled = 0;
        }
        self.end = end;
        self.rise = f64::from(kick.rise);
        self.level = f64::from(kick.level);
        self.pause_s = f64::from(kick.pause_ms) / 1000.0;
        self.blocks = kick.blocks();
    }

    /// Takes the levels of the low bank of one block. True when the block has a kick. A kick
    /// needs an open gate and a largest band above 0: with a rise of 0 and a level of 0,
    /// silence gives no kick.
    pub(crate) fn step(&mut self, levels: &[f64; BANDS], gate_open: bool) -> bool {
        self.since_s += BLOCK_MS * 0.001;
        let (mut sum, mut largest) = (0.0, 0.0);
        for level in levels.iter().take(self.end) {
            sum += level;
            if *level > largest {
                largest = *level;
            }
        }
        // The sum of the last sums, the newest first, as the fork adds them.
        let mut past = 0.0;
        for age in 0..self.filled.min(self.blocks) {
            let at = (self.newest + KICK_BLOCKS - age) % KICK_BLOCKS;
            past += self.sums.get(at).copied().unwrap_or_default();
        }
        let rise = if past > 0.0 {
            sum * self.blocks as f64 / past - 1.0
        } else {
            0.0
        };
        self.newest = (self.newest + 1) % KICK_BLOCKS;
        if let Some(newest) = self.sums.get_mut(self.newest) {
            *newest = sum;
        }
        self.filled = (self.filled + 1).min(KICK_BLOCKS);
        let kick = gate_open
            && largest > 0.0
            && rise >= self.rise
            && largest >= self.level
            && self.since_s > self.pause_s;
        if kick {
            self.since_s = 0.0;
        }
        kick
    }
}
