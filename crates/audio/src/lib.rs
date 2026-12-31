//! The audio values of each block of sound.
//!
//! `Analyser::push` takes one block of 500 samples at 30,000 Hz and gives the values after
//! it: the volume, the noise gate, the 3 mel banks, the powers, the onset, the kick, the
//! tempo with its beats, and the pitch. The analyser reads no clock, no device and
//! no global: equal blocks give values with equal bits, on each machine.
//!
//! The analysis is the one of the owner's QLC+ fork (`engine/audio/src`): the 5 functions of
//! aubio that the fork calls, in Rust, and the code of the fork after them. 1 part is different: the
//! bands and the onset hear a new sound earlier ([`Analyser::of_the_fork`] has the way of the fork). Each module
//! names its source and keeps the copyright line of that source. `new` allocates the tables
//! and the buffers. `push` allocates nothing.
#![no_std]
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

extern crate alloc;

mod beats;
mod beattracking;
mod channel;
mod fft;
mod filter;
mod filterbank;
mod grid;
mod math;
mod mathutils;
mod mel;
mod onset;
mod parameters;
mod peakpicker;
mod phasevoc;
mod pitch;
mod port;
mod tempo;
mod values;

use alloc::boxed::Box;
use channel::{Gate, Kicks, Loudness, Ranges};
use mel::MelPost;
use port::{BANK_RANGES_HZ, Heard, Port};

pub use beats::{Beat, Beats};
pub use parameters::{Kick, Parameters, Range};
pub use values::{
    BANDS, BEAT_DELAY_MS, Bank, Events, HOP, Pitch, Powers, RATE, Tempo, Values, Volume,
};

/// The analysis of one audio input. The input thread owns it.
pub struct Analyser {
    parameters: Parameters,
    port: Port,
    heard: Heard,
    values: Values,
    gate: Gate,
    mel: [MelPost; 3],
    ranges: Ranges,
    kicks: Kicks,
}

impl Analyser {
    /// An analyser with these parameters, before the first block.
    pub fn new(parameters: Parameters) -> Analyser {
        Self::with(parameters, phasevoc::early_window())
    }

    /// An analyser with the window of the fork for each function: its values are those of the fork.
    /// The tests compare them.
    pub fn of_the_fork(parameters: Parameters) -> Analyser {
        Self::with(parameters, phasevoc::window(fft::SIZE))
    }

    fn with(parameters: Parameters, window: Box<[f32]>) -> Analyser {
        let mut analyser = Analyser {
            parameters: Parameters::default(),
            port: Port::new(window),
            heard: Heard::default(),
            values: Values {
                banks: BANK_RANGES_HZ.map(|[min_hz, max_hz]| Bank {
                    min_hz,
                    max_hz,
                    centres_hz: filterbank::centres_hz(f64::from(min_hz), f64::from(max_hz)),
                    ..Bank::default()
                }),
                ..Values::default()
            },
            gate: Gate::new(),
            mel: [MelPost::new(), MelPost::new(), MelPost::new()],
            ranges: Ranges::new(),
            kicks: Kicks::new(),
        };
        analyser.set(parameters);
        analyser
    }

    /// Changes the parameters while the sound runs. Each value stays in its range: a value
    /// that is not finite becomes its default, and the 4 edges of the ranges are put in
    /// rising order. `kick.mean_ms` becomes a whole count of blocks. The analysis does not
    /// start again. Gives the parameters in use.
    pub fn set(&mut self, parameters: Parameters) -> Parameters {
        self.parameters = parameters.kept();
        let [low, _, full] = &self.values.banks;
        self.ranges.set(&self.parameters.ranges, full);
        self.kicks.set(&self.parameters.kick, low);
        self.parameters
    }

    /// Takes the next block and gives the values after it. A block with a sample that is not
    /// finite, or above 1000 in size, counts as silence. The steps are in the order of
    /// `AudioChannel::update` of the fork (`audiochannel.cpp:113-164`).
    pub fn push(&mut self, hop: &[f32; HOP]) -> &Values {
        const SILENCE: [f32; HOP] = [0.0; HOP];
        // The largest size of a sample: 60 dB above full scale. A larger sample leaves an
        // offset in the pre-emphasis for the rest of the session.
        const LARGEST: f32 = 1000.0;
        let hop = if hop.iter().all(|sample| sample.abs() <= LARGEST) {
            hop
        } else {
            &SILENCE
        };
        let values = &mut self.values;
        values.block += 1;

        // The noise gate, and the volume.
        let loudness = Loudness::of(hop);
        values.gate_open = self.gate.open(&loudness, self.parameters.gate_db);
        values.volume = Volume {
            raw_rms: loudness.rms as f32,
            rms_db: loudness.rms_db as f32,
            peak_db: loudness.peak_db as f32,
            normalised: self.gate.level as f32,
        };

        // The 5 functions of aubio, and the tempo, the onset and the pitch that they give.
        let heard = &mut self.heard;
        let thresholds = self.parameters.thresholds();
        self.port.block(hop, values.gate_open, thresholds, heard);
        let (onset, tempo, pitch) = (heard.onset, heard.tempo, heard.pitch);
        values.tempo = Tempo {
            bpm: (tempo.bpm > 0.0 && tempo.bpm.is_finite()).then_some(tempo.bpm),
            confidence: tempo.confidence,
        };
        values.onset_level = onset.thresholded;
        // The fork sets the unit of the pitch to MIDI notes and changes a note back to Hz
        // (`aubioprocessor.cpp:759-770`).
        let hz = if pitch.midi > 0.0 {
            pitch::midi_to_hz(pitch.midi)
        } else {
            0.0
        };
        values.pitch = Pitch {
            hz: if hz > 0.0 && hz.is_finite() { hz } else { 0.0 },
            confidence: if pitch.confidence.is_finite() {
                pitch.confidence
            } else {
                0.0
            },
        };

        // The banks, then the powers from the full bank and the kick from the low bank.
        let mut levels = [[0.0; BANDS]; 3];
        let banks = values.banks.iter_mut().zip(&heard.banks);
        for ((mel, levels), (bank, energies)) in self.mel.iter_mut().zip(&mut levels).zip(banks) {
            *levels = mel.process(energies, values.gate_open, bank);
        }
        let [low, _, full] = &levels;
        (values.powers, values.powers_raw) = self.ranges.step(full);
        let kick = self.kicks.step(low, values.gate_open);

        values.events.onset += u64::from(onset.fired);
        values.events.beat += u64::from(tempo.beat.is_some());
        values.events.kick += u64::from(kick);
        values
    }
}
