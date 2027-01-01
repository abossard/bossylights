//! The 5 functions of the C library aubio that the owner's QLC+ fork calls for each block:
//! the spectrum, the bands of the 3 mel banks, the onset, the tempo and the pitch.
//!
//! The order of the steps is the order of `AubioProcessor::process` and `processHop` of the
//! fork: Copyright (c) Massimo Callegari, licence Apache-2.0. The source is
//! `engine/audio/src/aubioprocessor.cpp:546-565` and `622-829` at the commit `d2e6b2b4` of
//! the fork. Each module of a function names its aubio source.
//!
//! 1 part is not as in the fork: the bands and the onset read a window that hears a new sound
//! earlier ([`phasevoc::early_window`]).

use crate::BANDS;
use crate::fft::{self, BINS, Fft, SIZE};
use crate::filter::Biquad;
use crate::filterbank::Bank;
use crate::phasevoc::{self, Frames, HOP};
use crate::{beattracking, mathutils, onset, pitch, tempo};
use alloc::boxed::Box;

/// The lowest and the highest frequency of each bank in Hz: low, mid and full range
/// (`MelBankConfig`).
pub(crate) const BANK_RANGES_HZ: [[f32; 2]; 3] = [[20.0, 350.0], [20.0, 2000.0], [20.0, 15000.0]];

/// The onset of one block.
#[derive(Clone, Copy, Default)]
pub(crate) struct Onset {
    pub(crate) fired: bool,
    /// How far the content is above its threshold
    /// (`aubio_onset_get_thresholded_descriptor`).
    pub(crate) thresholded: f32,
}

/// The tempo after one block.
#[derive(Clone, Copy, Default)]
pub(crate) struct Tempo {
    /// The place of a beat in this block, from 0 to 1. `None` with no beat.
    pub(crate) beat: Option<f32>,
    /// 0 before the tracker ran the first time: in the first 127 blocks.
    pub(crate) bpm: f32,
    pub(crate) confidence: f32,
}

/// The pitch of one block.
#[derive(Clone, Copy, Default)]
pub(crate) struct Pitch {
    /// The MIDI note, with a part after the point. 0 when the port hears no pitch.
    pub(crate) midi: f32,
    pub(crate) confidence: f32,
}

/// What the 5 functions give for one block.
#[derive(Clone, Copy, Default)]
pub(crate) struct Heard {
    /// The energy of each band of each bank. All 0 with the gate closed.
    pub(crate) banks: [[f32; BANDS]; 3],
    pub(crate) onset: Onset,
    pub(crate) tempo: Tempo,
    pub(crate) pitch: Pitch,
}

/// The 5 functions with their state.
pub(crate) struct Port {
    fft: Fft,
    /// The window of the tempo and the pitch.
    window: Box<[f32]>,
    /// The window of the bands and the onset.
    early: Box<[f32]>,
    /// The pre-emphasis: a filter that makes the low frequencies weaker.
    emphasis: Biquad,
    /// The block after the pre-emphasis.
    emphasised: [f32; HOP],
    /// The blocks after the pre-emphasis. Only a block with the gate open comes here.
    emphasised_frames: Frames,
    /// The norm of each bin of `emphasised_frames`.
    spectrum: Box<[f32]>,
    /// The blocks as they came, for the onset.
    onset_frames: Frames,
    /// The norm of each bin of `onset_frames`.
    onset_norm: Box<[f32]>,
    /// The blocks as they came. The tempo and the pitch read their transform.
    plain: Frames,
    /// The norm of each bin of `plain`.
    plain_norm: Box<[f32]>,
    banks: [Bank; 3],
    onset: onset::Detector,
    tempo: tempo::Detector,
    pitch: pitch::Detector,
}

impl Port {
    /// `early` is the window of the bands and the onset.
    pub(crate) fn new(early: Box<[f32]>) -> Port {
        let zeros = || -> Box<[f32]> { alloc::vec![0.0; BINS].into() };
        Port {
            fft: Fft::new(SIZE),
            window: phasevoc::window(SIZE),
            early,
            // The values of `aubioprocessor.cpp:124-126`.
            emphasis: Biquad::new(0.8268, -1.6536, 0.8268, -1.6536, 0.6536),
            emphasised: [0.0; HOP],
            emphasised_frames: Frames::new(SIZE),
            spectrum: zeros(),
            onset_frames: Frames::new(SIZE),
            onset_norm: zeros(),
            plain: Frames::new(SIZE),
            plain_norm: zeros(),
            banks: BANK_RANGES_HZ
                .map(|[min_hz, max_hz]| Bank::new(f64::from(min_hz), f64::from(max_hz))),
            onset: onset::Detector::new(),
            tempo: tempo::Detector::new(SIZE, HOP, beattracking::PREFERRED_BPM, beattracking::STEP),
            pitch: pitch::Detector::new(),
        }
    }

    /// Takes the next block and writes what the 5 functions give to `heard`. Each sample
    /// must be finite. `onset_threshold` and `tempo_threshold` are the thresholds of the 2
    /// peak pickers.
    ///
    /// With the gate closed, the fork does not run the pre-emphasis, the spectrum and the
    /// bands. The onset, the tempo and the pitch read the block as it came, for each block.
    pub(crate) fn block(
        &mut self,
        hop: &[f32; HOP],
        gate_open: bool,
        [onset_threshold, tempo_threshold]: [f32; 2],
        heard: &mut Heard,
    ) {
        if gate_open {
            self.emphasised = *hop;
            self.emphasis.run(&mut self.emphasised);
            self.emphasised_frames
                .push(&self.emphasised, &self.early, &mut self.fft);
            fft::norms(
                &self.emphasised_frames.re,
                &self.emphasised_frames.im,
                &mut self.spectrum,
            );
            for (bank, energies) in self.banks.iter().zip(&mut heard.banks) {
                bank.energies(&self.spectrum, energies);
            }
        } else {
            heard.banks = [[0.0; BANDS]; 3];
        }

        self.onset_frames.push(hop, &self.early, &mut self.fft);
        fft::norms(
            &self.onset_frames.re,
            &self.onset_frames.im,
            &mut self.onset_norm,
        );
        self.plain.push(hop, &self.window, &mut self.fft);
        fft::norms(&self.plain.re, &self.plain.im, &mut self.plain_norm);
        let level_db = mathutils::level_db(hop);
        heard.onset = self.onset.step(&self.onset_norm, level_db, onset_threshold);
        heard.tempo = self.tempo.step(&self.plain_norm, level_db, tempo_threshold);
        heard.pitch = self
            .pitch
            .step(&self.plain.re, &self.plain.im, level_db, &mut self.fft);
    }
}
