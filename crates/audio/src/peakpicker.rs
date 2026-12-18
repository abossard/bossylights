//! The peak picker: it finds the blocks where a novelty value has a peak. The onset and the
//! tempo each have one.
//!
//! This file is a port of `src/onset/peakpicker.c`, and of `fvec_peakpick` of
//! `src/mathutils.c` of aubio: Copyright (C) 2003-2014 Paul Brossier <piem@aubio.org>.
//! The licence of aubio is GPL-3.0-or-later. The source is `aubio/aubio` at the commit
//! `ad5cf975`, with the paths above.

use crate::filter::Biquad;
use crate::mathutils::{median, quadratic_peak_pos, sum};

/// The novelty values that the picker keeps: 5 before the value that it tests (`win_post`),
/// that value, and 1 after it (`win_pre`).
const KEPT: usize = 7;

pub(crate) struct PeakPicker {
    /// A low-pass filter.
    smooth: Biquad,
    /// The last novelty values, the newest last (`onset_keep`).
    kept: [f32; KEPT],
    /// The last 3 values after the threshold (`onset_peek`).
    peek: [f32; 3],
}

impl PeakPicker {
    /// `new_aubio_peakpicker`.
    pub(crate) fn new() -> Self {
        Self {
            smooth: Biquad::new(0.159_987_89, 0.319_975_77, 0.159_987_89, 0.234_840_48, 0.0),
            kept: [0.0; KEPT],
            peek: [0.0; 3],
        }
    }

    /// `aubio_peakpicker_do`: takes the novelty of one block. Gives 0, or the place of a
    /// peak in blocks: from 0.5 to 1.5, where 1 is the block before this block. `threshold`
    /// is how far a value must be above the mean of the kept values, as a part of that mean
    /// (`aubio_peakpicker_set_threshold`).
    pub(crate) fn step(&mut self, novelty: f32, threshold: f32) -> f32 {
        self.kept.copy_within(1.., 0);
        self.kept[KEPT - 1] = novelty;

        // `onset_proc`: the kept values after the filter in both directions.
        let mut smooth = self.kept;
        self.smooth.run_both_ways(&mut smooth);
        let mean = sum(&smooth) / KEPT as f32;
        let mut scratch = smooth;
        let median = median(&mut scratch);

        let [_, before, tested] = self.peek;
        let after = smooth[KEPT - 2] - median - mean * threshold;
        self.peek = [before, tested, after];
        // `fvec_peakpick`.
        if tested > before && tested > after && tested > 0.0 {
            quadratic_peak_pos(&self.peek, 1)
        } else {
            0.0
        }
    }

    /// `aubio_peakpicker_get_thresholded_input`: the newest value after the threshold.
    pub(crate) fn thresholded(&self) -> f32 {
        self.peek[2]
    }
}
