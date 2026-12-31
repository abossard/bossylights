//! The last samples of a stream of blocks, and their transform after each block.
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

use crate::fft::{Fft, SIZE, bins};
use crate::math::cosf;
use alloc::boxed::Box;
use core::f64::consts::{PI, TAU};

/// The samples of one block.
pub(crate) const HOP: usize = 500;

/// The weight of each of the `size` samples of the window of the fork: "hanningz", which is also "default".
pub(crate) fn window(size: usize) -> Box<[f32]> {
    let weight = |sample: usize| {
        let turn = (TAU * sample as f64 / size as f64) as f32;
        (0.5 * (1.0 - f64::from(cosf(turn)))) as f32
    };
    (0..size).map(weight).collect()
}

/// The newest samples in which the weight of [`early_window`] falls to 0: 17 ms.
const FALL: usize = 512;

/// The weight of each sample of the window that hears a new sound early: it rises up to the last
/// [`FALL`] samples. So a sound that starts has half of its level after 43 ms, and with [`window`] after
/// 68 ms. The sum of the weights is the one of [`window`], so a tone that holds has the same level.
pub(crate) fn early_window() -> Box<[f32]> {
    let rise = SIZE - FALL;
    let weight = |sample: usize| {
        let part = if sample < rise {
            sample as f64 / rise as f64
        } else {
            (SIZE - sample) as f64 / FALL as f64
        };
        (0.5 * (1.0 - f64::from(cosf((PI * part) as f32)))) as f32
    };
    (0..SIZE).map(weight).collect()
}

pub(crate) struct Frames {
    /// The last samples, as many as the transform takes.
    samples: Box<[f32]>,
    /// The samples times the window.
    weighted: Box<[f32]>,
    /// The real part and the imaginary part of each bin, after the last block.
    pub(crate) re: Box<[f32]>,
    pub(crate) im: Box<[f32]>,
}

impl Frames {
    /// `size` is the number of samples of the transform.
    pub(crate) fn new(size: usize) -> Self {
        let zeros = |count: usize| -> Box<[f32]> { alloc::vec![0.0; count].into() };
        Self {
            samples: zeros(size),
            weighted: zeros(size),
            re: zeros(bins(size)),
            im: zeros(bins(size)),
        }
    }

    /// Takes the next block and computes the transform of the last samples.
    pub(crate) fn push(&mut self, block: &[f32], window: &[f32], fft: &mut Fft) {
        let kept = self.samples.len().saturating_sub(block.len());
        self.samples.copy_within(block.len().., 0);
        for (kept, new) in self.samples.iter_mut().skip(kept).zip(block) {
            *kept = *new;
        }
        for ((weighted, sample), weight) in self.weighted.iter_mut().zip(&*self.samples).zip(window)
        {
            *weighted = sample * weight;
        }
        fft.forward(&self.weighted, &mut self.re, &mut self.im);
    }
}
