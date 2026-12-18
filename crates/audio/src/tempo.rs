//! The tempo: the beats and the BPM, from the rise of the spectrum from block to block.
//!
//! This file is a port of `src/tempo/tempo.c` and of `aubio_specdesc_specflux` of
//! `src/spectral/specdesc.c` of aubio: Copyright (C) 2003-2009 Paul Brossier <piem@aubio.org>.
//! The licence of aubio is GPL-3.0-or-later. The source is `aubio/aubio` at the commit
//! `ad5cf975`, with the paths above.
//!
//! It has the values that the owner's QLC+ fork sets after
//! `new_aubio_tempo("default", 4096, 500, 30000)`: silence -90 dB, delay 0. The
//! threshold comes from the sensitivity of the operator.
//! The port has no tatum (`aubio_tempo_was_tatum`): the 5 functions do not read it.

use crate::beattracking::{BeatTracking, FRAME, STEP};
use crate::fft::BINS;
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
    /// The novelty of the last `FRAME` blocks, after the threshold (`dfframe`).
    novelty: Box<[f32]>,
    /// The beats that the tracker expects (`out`): the count plus 1, then the place of each
    /// beat in blocks from the last run of the tracker.
    beats: Box<[f32]>,
    /// The blocks since the last run of the tracker (`blockpos`).
    block: usize,
}

impl Detector {
    pub(crate) fn new() -> Self {
        let zeros = |count: usize| -> Box<[f32]> { alloc::vec![0.0; count].into() };
        Self {
            before: zeros(BINS),
            picker: PeakPicker::new(),
            tracker: BeatTracking::new(),
            novelty: zeros(FRAME),
            beats: zeros(STEP),
            block: 0,
        }
    }

    /// `aubio_tempo_do`: takes the norms of the spectrum of the last 4096 samples, the level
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

        // The tracker runs one time for each `STEP` blocks. Then the novelty moves on.
        if self.block == STEP - 1 {
            self.tracker.run(&self.novelty, &mut self.beats);
            self.novelty.copy_within(STEP.., 0);
            for stale in self.novelty.iter_mut().skip(FRAME - STEP) {
                *stale = 0.0;
            }
            self.block = 0;
        } else {
            self.block += 1;
        }
        self.picker.step(flux, threshold);
        if let Some(newest) = self.novelty.get_mut(FRAME - STEP + self.block) {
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
            beat: beat != 0.0,
            bpm: self.tracker.bpm(),
            confidence: self.tracker.confidence(),
        }
    }
}
