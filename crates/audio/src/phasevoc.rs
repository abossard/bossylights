//! The last 4096 samples of a stream of blocks, and their transform after each block.
//!
//! This file is a port of `aubio_pvoc_do` and `aubio_pvoc_swapbuffers` of
//! `src/spectral/phasevoc.c`, and of the window "hanningz" of `fvec_set_window` of
//! `src/mathutils.c` of aubio: Copyright (C) 2003-2014 Paul Brossier <piem@aubio.org>.
//! The licence of aubio is GPL-3.0-or-later. The source is `aubio/aubio` at the commit
//! `ad5cf975`, with the paths above.
//!
//! aubio swaps the 2 halves of the samples before the transform (`fvec_shift`). The swap
//! changes only the sign of each second bin, so the norm of each bin is the same. The port
//! does not swap, and it does not compute the phases: the 5 functions read only norms.

use crate::fft::{BINS, Fft, SIZE};
use crate::math::cosf;
use alloc::boxed::Box;
use core::f64::consts::TAU;

/// The samples of one block.
pub(crate) const HOP: usize = 500;

/// The weight of each sample of the window: "hanningz", which is also "default".
pub(crate) fn window() -> Box<[f32]> {
    let weight = |sample: usize| {
        let turn = (TAU * sample as f64 / SIZE as f64) as f32;
        (0.5 * (1.0 - f64::from(cosf(turn)))) as f32
    };
    (0..SIZE).map(weight).collect()
}

pub(crate) struct Frames {
    /// The last `SIZE` samples.
    samples: Box<[f32]>,
    /// The samples times the window.
    weighted: Box<[f32]>,
    /// The real part and the imaginary part of each bin, after the last block.
    pub(crate) re: Box<[f32]>,
    pub(crate) im: Box<[f32]>,
}

impl Frames {
    pub(crate) fn new() -> Self {
        let zeros = |count: usize| -> Box<[f32]> { alloc::vec![0.0; count].into() };
        Self {
            samples: zeros(SIZE),
            weighted: zeros(SIZE),
            re: zeros(BINS),
            im: zeros(BINS),
        }
    }

    /// Takes the next block and computes the transform of the last `SIZE` samples.
    pub(crate) fn push(&mut self, block: &[f32; HOP], window: &[f32], fft: &mut Fft) {
        self.samples.copy_within(HOP.., 0);
        for (kept, new) in self.samples.iter_mut().skip(SIZE - HOP).zip(block) {
            *kept = *new;
        }
        for ((weighted, sample), weight) in self.weighted.iter_mut().zip(&*self.samples).zip(window)
        {
            *weighted = sample * weight;
        }
        fft.forward(&self.weighted, &mut self.re, &mut self.im);
    }
}
