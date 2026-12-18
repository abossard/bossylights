//! The onset: the start of a note or of a drum hit, from the high frequency content of the
//! spectrum.
//!
//! This file is a port of `src/onset/onset.c`, of `aubio_specdesc_hfc` of
//! `src/spectral/specdesc.c` and of `cvec_logmag` of `src/cvec.c` of aubio:
//! Copyright (C) 2003-2013 Paul Brossier <piem@aubio.org>.
//! The licence of aubio is GPL-3.0-or-later. The source is `aubio/aubio` at the commit
//! `ad5cf975`, with the paths above.
//!
//! It has the values that `new_aubio_onset("hfc", 4096, 500, 30000)` sets. The owner's QLC+
//! fork changes none of them. The threshold comes from the sensitivity of the operator.

use crate::math::logf;
use crate::mathutils::round;
use crate::peakpicker::PeakPicker;
use crate::phasevoc::HOP;
use crate::port::Onset;

/// A block below this level in dB gives no onset.
const SILENCE_DB: f32 = -70.0;
/// No onset comes sooner than this after an onset, in samples: 50 ms.
const SPACE: u64 = 1500;
/// aubio moves the time of an onset back by this, in samples: 4.3 blocks.
const DELAY: u64 = 2150;
/// The compression: the detector reads ln(1 + `COMPRESSION` times the norm) of each bin.
const COMPRESSION: f32 = 1.0;

pub(crate) struct Detector {
    picker: PeakPicker,
    /// The samples before this block (`total_frames`). C counts them in 32 bits, and the
    /// count wraps after 39.77 hours: then no onset comes for 39.77 hours. The port counts
    /// in 64 bits, so it does not wrap. Before the wrap the values are those of C.
    samples: u64,
    /// The sample of the last onset, plus `DELAY` (`last_onset`).
    last: u64,
}

impl Detector {
    pub(crate) fn new() -> Self {
        Self {
            picker: PeakPicker::new(),
            samples: 0,
            last: 0,
        }
    }

    /// `aubio_onset_do`: takes the norms of the spectrum of the last 4096 samples, the
    /// level of the block in dB, and the threshold of the peak picker (0.058 for "hfc" in
    /// aubio).
    pub(crate) fn step(&mut self, norm: &[f32], level_db: f32, threshold: f32) -> Onset {
        // `cvec_logmag`, then `aubio_specdesc_hfc`: each bin counts with its number plus 1.
        let mut descriptor = 0.0_f32;
        for (norm, weight) in norm.iter().zip(1_u16..) {
            descriptor += f32::from(weight) * logf(COMPRESSION * norm + 1.0);
        }

        let silent = level_db < SILENCE_DB;
        let mut peak = self.picker.step(descriptor, threshold);
        if peak > 0.0 {
            let at = self.samples + u64::from(round(peak * HOP as f32) as u32);
            if silent || self.last + SPACE >= at || (self.last > 0 && DELAY > at) {
                peak = 0.0;
            } else {
                self.last = DELAY.max(at);
            }
        } else if self.samples <= DELAY
            && !silent
            && (self.samples == 0 || self.last + SPACE < self.samples)
        {
            // The start of the sound: a sound that is not silent starts with an onset.
            peak = (DELAY / HOP as u64) as f32;
            self.last = self.samples + DELAY;
        }
        self.samples += HOP as u64;
        Onset {
            fired: peak != 0.0,
            thresholded: self.picker.thresholded(),
        }
    }
}
