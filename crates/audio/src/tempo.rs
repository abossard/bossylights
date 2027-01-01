//! The tempo: the beats and the BPM, from the rise of the spectrum from block to block.
//!
//! This file is a port of `src/tempo/tempo.c` and of `aubio_specdesc_specflux` of
//! `src/spectral/specdesc.c` of aubio: Copyright (C) 2003-2009 Paul Brossier <piem@aubio.org>.
//! The licence of aubio is GPL-3.0-or-later. The source is `aubio/aubio` at the commit
//! `ad5cf975`, with the paths above.
//!
//! It has the values that the owner's QLC+ fork sets after
//! `new_aubio_tempo("default", 4096, 500, 30000)`: silence -90 dB, delay 0. The
//! threshold comes from the sensitivity of the operator. [`crate::beats`] uses it with other sizes.
//! The port has no tatum (`aubio_tempo_was_tatum`): the 5 functions do not read it.

use crate::beattracking::BeatTracking;
use crate::fft::bins;
use crate::math::floorf;
use crate::peakpicker::PeakPicker;
use crate::port::Tempo;
use alloc::boxed::Box;

/// A block below this level in dB gives no beat (`AubioConfig::tempoSilenceDb`).
const SILENCE_DB: f32 = -90.0;

pub(crate) struct Detector {
    /// The norm of each bin in the block before this block (`oldmag`).
    before: Box<[f32]>,
    picker: PeakPicker,
    tracker: BeatTracking,
    /// The novelty of the last blocks, after the threshold (`dfframe`).
    novelty: Box<[f32]>,
    /// The beats that the tracker expects (`out`): the count plus 1, then the place of each
    /// beat in blocks from the last run of the tracker.
    beats: Box<[f32]>,
    /// The blocks since the last run of the tracker (`blockpos`).
    block: usize,
}

impl Detector {
    /// `new_aubio_tempo("specflux", window, hop, 30000)`: "specflux" is also "default".
    pub(crate) fn new(window: usize, hop: usize, preferred_bpm: f64, step_limit: f64) -> Self {
        let zeros = |count: usize| -> Box<[f32]> { alloc::vec![0.0; count].into() };
        let tracker = BeatTracking::new(hop, preferred_bpm, step_limit);
        Self {
            before: zeros(bins(window)),
            picker: PeakPicker::new(),
            novelty: zeros(tracker.frame()),
            beats: zeros(tracker.step()),
            tracker,
            block: 0,
        }
    }

    /// The tracker has a new tempo after each time that this many blocks came.
    pub(crate) fn looks(&self) -> u64 {
        self.tracker.step() as u64
    }

    /// The newest beat period that the tracker measured, in blocks ([`BeatTracking::newest_period`]).
    pub(crate) fn newest_period(&self) -> f32 {
        self.tracker.newest_period()
    }

    /// `aubio_tempo_do`: takes the norms of the spectrum of the window, the level
    /// of the block in dB, and the threshold of the peak picker
    /// (`AubioConfig::tempoThreshold`, 0.3 in the fork).
    pub(crate) fn step(&mut self, norm: &[f32], level_db: f32, threshold: f32) -> Tempo {
        // `aubio_specdesc_specflux`: the sum of the rise of each bin.
        let mut flux = 0.0_f32;
        for (norm, before) in norm.iter().zip(&mut *self.before) {
            if norm > before {
                flux += norm - *before;
            }
            *before = *norm;
        }

        // The tracker runs one time for each `step` blocks. Then the novelty moves on.
        let step = self.tracker.step();
        let kept = self.novelty.len() - step;
        if self.block == step - 1 {
            self.tracker.run(&self.novelty, &mut self.beats);
            self.novelty.copy_within(step.., 0);
            for stale in self.novelty.iter_mut().skip(kept) {
                *stale = 0.0;
            }
            self.block = 0;
        } else {
            self.block += 1;
        }
        self.picker.step(flux, threshold);
        if let Some(newest) = self.novelty.get_mut(kept + self.block) {
            *newest = self.picker.thresholded();
        }

        // This block has a beat when the tracker expects one in it. The value of a beat is
        // the part of its place after the point, so a place at a whole block gives no beat.
        let mut beat = 0.0;
        let count = self.beats.first().copied().unwrap_or(0.0);
        for (place, index) in self.beats.iter().zip(0_u16..).skip(1) {
            if f32::from(index) >= count {
                break;
            }
            if self.block as f32 == floorf(*place) {
                beat = if level_db < SILENCE_DB {
                    0.0
                } else {
                    place - floorf(*place)
                };
            }
        }
        Tempo {
            beat: (beat != 0.0).then_some(beat),
            bpm: self.tracker.bpm(),
            confidence: self.tracker.confidence(),
        }
    }
}
