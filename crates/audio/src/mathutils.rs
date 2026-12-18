//! The small vector functions that the 5 functions share.
//!
//! This file is a port of parts of `src/mathutils.c` of aubio:
//! Copyright (C) 2003-2014 Paul Brossier <piem@aubio.org>.
//! The licence of aubio is GPL-3.0-or-later. The source is `aubio/aubio` at the commit
//! `ad5cf975`, with the paths above.
//!
//! The owner's QLC+ fork builds aubio with `HAVE_ACCELERATE`. There, the sum, the mean, the
//! place of the largest value and the place of the smallest value come from Accelerate
//! (`vDSP_sve`, `vDSP_meanv`, `vDSP_maxvi`, `vDSP_minvi`), and the energy of a block from
//! `cblas_sdot`. The functions here give the first place of equal values, as Accelerate
//! does. They add the values in their order: the order of Accelerate is not known, so a
//! sum can differ in its last bit.

use crate::math::{floorf, log10f};

/// The value at `index`, or 0 when the vector has no such place. aubio reads past the end
/// of a vector in 2 cases. That is undefined in C. The port reads 0 there.
pub(crate) fn at(vector: &[f32], index: usize) -> f32 {
    vector.get(index).copied().unwrap_or(0.0)
}

/// `ROUND` of `aubio_priv.h`: the nearest whole number, as `floorf(x + .5)` in C gives it.
/// The sum is in `f64`, and C rounds it to `f32` for `floorf`.
pub(crate) fn round(x: f32) -> f32 {
    floorf((f64::from(x) + 0.5) as f32)
}

/// `fvec_sum`.
pub(crate) fn sum(vector: &[f32]) -> f32 {
    vector.iter().fold(0.0, |sum, value| sum + value)
}

/// `fvec_max_elem`: the first place of the largest value.
pub(crate) fn first_largest(vector: &[f32]) -> usize {
    let mut best = (0, f32::NEG_INFINITY);
    for (place, value) in vector.iter().enumerate() {
        if *value > best.1 {
            best = (place, *value);
        }
    }
    best.0
}

/// `fvec_min_elem`: the first place of the smallest value.
pub(crate) fn first_smallest(vector: &[f32]) -> usize {
    let mut best = (0, f32::INFINITY);
    for (place, value) in vector.iter().enumerate() {
        if *value < best.1 {
            best = (place, *value);
        }
    }
    best.0
}

/// `fvec_median`: the value in the middle of the sorted values. It changes the order of
/// `scratch`. aubio selects the value with no full sort: the value is the same.
pub(crate) fn median(scratch: &mut [f32]) -> f32 {
    scratch.sort_unstable_by(f32::total_cmp);
    at(scratch, scratch.len().saturating_sub(1) / 2)
}

/// `fvec_quadratic_peak_pos`: the place of the top of the parabola through the value at
/// `place` and its 2 neighbours. When the divisor is 0, or the result is not finite, it
/// gives `place`. aubio divides by 0 there (`mathutils.c:497`), and the place of a beat can
/// then be minus infinity.
pub(crate) fn quadratic_peak_pos(vector: &[f32], place: usize) -> f32 {
    if place == 0 || place + 1 >= vector.len() {
        return place as f32;
    }
    let (s0, s1, s2) = (
        at(vector, place - 1),
        at(vector, place),
        at(vector, place + 1),
    );
    let divisor = s0 - 2.0 * s1 + s2;
    let top = place as f32 + 0.5 * (s0 - s2) / divisor;
    if divisor == 0.0 || !top.is_finite() {
        place as f32
    } else {
        top
    }
}

/// `fvec_quadratic_peak_mag`: the value of the parabola at `place`, a place between 2
/// values.
pub(crate) fn quadratic_peak_mag(vector: &[f32], place: f32) -> f32 {
    // C makes the whole number with a cast, which drops the part after the point.
    let index = (f64::from(place) - 0.5) as u32 as usize + 1;
    if place >= vector.len() as f32 || place < 0.0 {
        return 0.0;
    }
    if index as f32 == place {
        return at(vector, index);
    }
    let (x0, x1, x2) = (
        at(vector, index - 1),
        at(vector, index),
        at(vector, index + 1),
    );
    (f64::from(x1) - 0.25 * f64::from(x0 - x2) * f64::from(place - index as f32)) as f32
}

/// `aubio_db_spl`: the level of a block in dB. A block of zeros gives minus infinity.
pub(crate) fn level_db(block: &[f32]) -> f32 {
    let energy = block
        .iter()
        .fold(0.0_f32, |energy, sample| energy + sample * sample);
    (10.0 * f64::from(log10f(energy / block.len() as f32))) as f32
}
