//! The discrete Fourier transform of real samples, and the norm of each bin.
//!
//! This file takes the place of `src/spectral/fft.c` of aubio:
//! Copyright (C) 2003-2009 Paul Brossier <piem@aubio.org>.
//! The licence of aubio is GPL-3.0-or-later. The source is `aubio/aubio` at the commit
//! `ad5cf975`, with the paths above.
//!
//! The owner's QLC+ fork builds aubio with `HAVE_ACCELERATE`. There, `aubio_fft_do_complex`
//! calls the FFT of Apple (`vDSP_DFT_Execute`) and multiplies the result by 1/2. That gives
//! the plain sum X[k] = sum of x[n] e^(-2 pi i k n / N), with no other scale. The code of
//! Apple is not open, so the transform here is a different one: it computes in `f64` and
//! rounds each part of each bin one time to `f32`. `norms` is the port of
//! `aubio_fft_get_norm`.

use crate::math::{sin_cos, sqrtf};
use alloc::boxed::Box;
use alloc::vec::Vec;
use core::f64::consts::PI;

/// The samples of one transform for the values of the FX.
pub(crate) const SIZE: usize = 4096;
/// The bins of this transform: from 0 Hz to half the sample rate.
pub(crate) const BINS: usize = bins(SIZE);

/// The bins of a transform of `size` samples.
pub(crate) const fn bins(size: usize) -> usize {
    size / 2 + 1
}

/// The transform of `size` real samples is one transform of `size / 2` complex values.
pub(crate) struct Fft {
    /// Where each pair of samples goes in the work buffer: the bits of its number in
    /// reverse order.
    places: Box<[u16]>,
    /// The turns of each pass from the third pass on, pass after pass: e^(-i pi j / half)
    /// for j from 0 to half.
    pass_cos: Box<[f64]>,
    pass_sin: Box<[f64]>,
    /// The turn of each bin: e^(-2 pi i k / size) for k from 0 to `half`.
    bin_cos: Box<[f64]>,
    bin_sin: Box<[f64]>,
    /// The work buffer: `size / 2` complex values.
    re: Box<[f64]>,
    im: Box<[f64]>,
}

impl Fft {
    /// The transform of `size` samples: a power of 2.
    pub(crate) fn new(size: usize) -> Self {
        let all = size / 2;
        let places = (0..all)
            .map(|pair| (pair as u16).reverse_bits() >> (u16::BITS - all.trailing_zeros()))
            .collect();
        let (mut pass_cos, mut pass_sin) = (Vec::new(), Vec::new());
        let mut half = 4;
        while half < all {
            for step in 0..half {
                let (sin, cos) = sin_cos(PI * step as f64 / half as f64);
                pass_cos.push(cos);
                pass_sin.push(-sin);
            }
            half *= 2;
        }
        let (mut bin_cos, mut bin_sin) = (Vec::new(), Vec::new());
        for bin in 0..bins(size) {
            let (sin, cos) = sin_cos(PI * bin as f64 / all as f64);
            bin_cos.push(cos);
            bin_sin.push(-sin);
        }
        Self {
            places,
            pass_cos: pass_cos.into(),
            pass_sin: pass_sin.into(),
            bin_cos: bin_cos.into(),
            bin_sin: bin_sin.into(),
            re: alloc::vec![0.0; all].into(),
            im: alloc::vec![0.0; all].into(),
        }
    }

    /// Takes the samples of 1 transform. Writes the real part and the imaginary part of each bin.
    pub(crate) fn forward(&mut self, samples: &[f32], re: &mut [f32], im: &mut [f32]) {
        // The complex value z[n] = x[2n] + i x[2n + 1], at the place of its pass order.
        for ([even, odd], place) in samples.as_chunks().0.iter().zip(&self.places) {
            let place = usize::from(*place);
            if let (Some(re), Some(im)) = (self.re.get_mut(place), self.im.get_mut(place)) {
                (*re, *im) = (f64::from(*even), f64::from(*odd));
            }
        }

        // The first 2 passes in one: they need no multiplication.
        for ([ar, br, cr, dr], [ai, bi, ci, di]) in self
            .re
            .as_chunks_mut()
            .0
            .iter_mut()
            .zip(self.im.as_chunks_mut().0)
        {
            let (sum_r, sum_i, diff_r, diff_i) = (*ar + *br, *ai + *bi, *ar - *br, *ai - *bi);
            let (low_r, low_i, turn_r, turn_i) = (*cr + *dr, *ci + *di, *ci - *di, *dr - *cr);
            (*ar, *ai, *br, *bi) = (
                sum_r + low_r,
                sum_i + low_i,
                diff_r + turn_r,
                diff_i + turn_i,
            );
            (*cr, *ci, *dr, *di) = (
                sum_r - low_r,
                sum_i - low_i,
                diff_r - turn_r,
                diff_i - turn_i,
            );
        }

        // Each next pass joins 2 transforms of `half` values to one of 2 `half` values.
        let (mut cos, mut sin) = (&*self.pass_cos, &*self.pass_sin);
        let mut half = 4;
        while half < self.re.len() {
            let (Some((pass_cos, rest_cos)), Some((pass_sin, rest_sin))) =
                (cos.split_at_checked(half), sin.split_at_checked(half))
            else {
                break;
            };
            (cos, sin) = (rest_cos, rest_sin);
            for (re, im) in self
                .re
                .chunks_exact_mut(2 * half)
                .zip(self.im.chunks_exact_mut(2 * half))
            {
                let (Some((ar, br)), Some((ai, bi))) =
                    (re.split_at_mut_checked(half), im.split_at_mut_checked(half))
                else {
                    break;
                };
                let turns = pass_cos.iter().zip(pass_sin);
                for ((((ar, ai), br), bi), (cos, sin)) in
                    ar.iter_mut().zip(ai).zip(br).zip(bi).zip(turns)
                {
                    let (tr, ti) = (*br * cos - *bi * sin, *br * sin + *bi * cos);
                    (*br, *bi) = (*ar - tr, *ai - ti);
                    (*ar, *ai) = (*ar + tr, *ai + ti);
                }
            }
            half *= 2;
        }

        // From Z, the transform of z, to X, the transform of x. With E and O the transforms
        // of the even and the odd samples: Z[k] = E[k] + i O[k], and
        // X[k] = E[k] + e^(-2 pi i k / size) O[k]. The first bin and the last one have no imaginary part.
        let (Some(first_r), Some(first_i)) = (self.re.first(), self.im.first()) else {
            return;
        };
        let work = || self.re.iter().zip(&*self.im).skip(1);
        let turns = self.bin_cos.iter().zip(&*self.bin_sin).skip(1);
        let mut bins = re.iter_mut().zip(im.iter_mut());
        if let Some((re, im)) = bins.next() {
            (*re, *im) = ((first_r + first_i) as f32, 0.0);
        }
        for ((((a, b), (c, d)), (cos, sin)), (re, im)) in
            work().zip(work().rev()).zip(turns).zip(&mut bins)
        {
            let (even_r, even_i, odd_r, odd_i) = (a + c, b - d, b + d, c - a);
            *re = (0.5 * (even_r + (odd_r * cos - odd_i * sin))) as f32;
            *im = (0.5 * (even_i + (odd_r * sin + odd_i * cos))) as f32;
        }
        if let Some((re, im)) = bins.next() {
            (*re, *im) = ((first_r - first_i) as f32, 0.0);
        }
    }
}

/// The norm of each bin: `aubio_fft_get_norm`.
pub(crate) fn norms(re: &[f32], im: &[f32], norm: &mut [f32]) {
    let last = norm.len().saturating_sub(1);
    for (bin, ((re, im), norm)) in re.iter().zip(im).zip(norm).enumerate() {
        *norm = if bin == 0 || bin == last {
            re.abs()
        } else {
            sqrtf(re * re + im * im)
        };
    }
}
