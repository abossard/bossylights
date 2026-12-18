//! A mel bank: triangle filters on the bins of the spectrum, and the energy of each band.
//!
//! This file is a port of `src/spectral/filterbank.c`, of
//! `aubio_filterbank_set_triangle_bands` of `src/spectral/filterbank_mel.c` and of
//! `fmat_vecmul` of `src/fmat.c` of aubio:
//! Copyright (C) 2007-2009 Paul Brossier <piem@aubio.org> and Amaury Hazan <ahazan@iua.upf.edu>.
//! The licence of aubio is GPL-3.0-or-later. The source is `aubio/aubio` at the commit
//! `ad5cf975`, with the paths above.
//!
//! The edges of the bands are a port of `setMattMelBands` of the owner's QLC+ fork:
//! Copyright (c) Massimo Callegari, licence Apache-2.0. The source is
//! `engine/audio/src/aubioprocessor.cpp:37-77` at the commit `d2e6b2b4` of the fork.
//!
//! The fork takes the matt_mel scale from LedFx (`ledfx/effects/melbank.py:264-287`, as
//! `audiochannelconfig.h:24-25` of the fork names it; the fork names no version of LedFx):
//! Copyright (c) 2018 Austin Hodges and the LedFx contributors, licence GPL-3.0.
//!
//! The fork sets norm 1 (each triangle has the area 1) and power 1 (the filter reads the
//! norm of a bin as it is).

use crate::fft::{BINS, SIZE};
use crate::math::{ln, power};
use alloc::boxed::Box;
use alloc::vec::Vec;

use crate::BANDS;

/// The samples for each second.
pub(crate) const RATE: u32 = 30_000;

/// The matt_mel scale of LedFx: more bands below 500 Hz than the usual mel scale.
fn hz_to_matt_mel(hz: f64) -> f64 {
    3700.0 * ln(1.0 + hz / 230.0) / ln(12.0)
}

fn matt_mel_to_hz(mel: f64) -> f64 {
    230.0 * (power(12.0, mel / 3700.0) - 1.0)
}

/// The frequency of a bin in Hz: `aubio_bintofreq`. It is exact for each bin.
fn bin_hz(bin: usize) -> f32 {
    (RATE as f32 / SIZE as f32) * bin as f32
}

/// The weights of one band. A band has a weight above 0 only on some bins side by side.
struct Triangle {
    first_bin: usize,
    weights: Box<[f32]>,
}

pub(crate) struct Bank {
    triangles: Box<[Triangle]>,
}

impl Bank {
    /// The bank with `BANDS` bands from `min_hz` to `max_hz`.
    pub(crate) fn new(min_hz: f64, max_hz: f64) -> Self {
        Self {
            triangles: edges(min_hz, max_hz).windows(3).map(triangle).collect(),
        }
    }

    /// `aubio_filterbank_do`: the energy of each band for the norms of one spectrum. aubio
    /// computes each sum in `f32` in Accelerate (`vDSP_dotpr`), in an order that is not
    /// known. The port adds in `f64` and rounds one time.
    pub(crate) fn energies(&self, norm: &[f32], energies: &mut [f32; BANDS]) {
        for (triangle, energy) in self.triangles.iter().zip(energies) {
            let bins = norm.iter().skip(triangle.first_bin);
            let sum = triangle
                .weights
                .iter()
                .zip(bins)
                .fold(0.0, |sum, (weight, norm)| {
                    sum + f64::from(*weight) * f64::from(*norm)
                });
            *energy = sum as f32;
        }
    }
}

/// The lowest edge, the centre of each band and the highest edge in Hz, at equal steps on the
/// matt_mel scale.
fn edges(min_hz: f64, max_hz: f64) -> [f32; BANDS + 2] {
    let (low, high) = (
        hz_to_matt_mel(min_hz),
        hz_to_matt_mel(max_hz.min(f64::from(RATE) * 0.5)),
    );
    let mut edges = [0.0_f32; BANDS + 2];
    for (edge, step) in edges.iter_mut().zip(0_u8..) {
        let part = f64::from(step) / (BANDS + 1) as f64;
        *edge = matt_mel_to_hz(low + (high - low) * part) as f32;
    }
    edges
}

/// The centre of each band of the bank from `min_hz` to `max_hz`, in whole Hz.
pub(crate) fn centres_hz(min_hz: f64, max_hz: f64) -> [f32; BANDS] {
    let mut centres_hz = [0.0; BANDS];
    for (centre, edge) in centres_hz
        .iter_mut()
        .zip(edges(min_hz, max_hz).iter().skip(1))
    {
        *centre = crate::math::floorf(*edge);
    }
    centres_hz
}

/// The weights of the band with these 3 edges (lower, centre, upper) on all bins, then cut
/// to the bins with a weight. The loops are those of `aubio_filterbank_set_triangle_bands`.
fn triangle(edges: &[f32]) -> Triangle {
    let &[lower, centre, upper] = edges else {
        return Triangle {
            first_bin: 0,
            weights: Box::default(),
        };
    };
    let mut row = alloc::vec![0.0_f32; BINS];
    let last = BINS - 1;
    // The height that gives the triangle the area 1.
    let height = (2.0 / f64::from(upper - lower)) as f32;

    // The first bin above the lower edge.
    let mut bin = 0;
    while bin < last {
        let found = bin_hz(bin) <= lower && bin_hz(bin + 1) > lower;
        bin += 1;
        if found {
            break;
        }
    }
    // The rising side.
    let rise = height / (centre - lower);
    while bin < last {
        if let Some(weight) = row.get_mut(bin) {
            *weight = (bin_hz(bin) - lower) * rise;
        }
        bin += 1;
        if bin_hz(bin) >= centre {
            break;
        }
    }
    // The falling side.
    let fall = height / (upper - centre);
    while bin < last {
        if let Some(weight) = row.get_mut(bin) {
            *weight += (upper - bin_hz(bin)) * fall;
            if *weight < 0.0 {
                *weight = 0.0;
            }
        }
        if bin_hz(bin + 1) >= upper {
            break;
        }
        bin += 1;
    }

    let first_bin = row.iter().position(|weight| *weight != 0.0).unwrap_or(0);
    let end = row
        .iter()
        .rposition(|weight| *weight != 0.0)
        .map_or(0, |last| last + 1);
    let weights: Vec<f32> = row.iter().take(end).skip(first_bin).copied().collect();
    Triangle {
        first_bin,
        weights: weights.into(),
    }
}
