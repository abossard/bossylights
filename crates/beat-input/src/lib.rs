//! The beats of the sound that the engine hears (FR5, DP5).
//!
//! The samples of a sound go through the analysis of the crate `audio`, one block at a time.
//! The crate `beat-tracker` finds the tempo and the beats in the same blocks, and each beat goes to
//! the clock with its own engine time and its tempo: the tempo source Audio.
//!
//! In virtual time the caller gives the samples of a sound with the engine time of its first
//! sample, the anchor. Before each engine frame it asks for the beats: the analysis reads each
//! block that ends by the engine time of that frame, and no other. A beat reads no device, no
//! socket and no clock, so equal samples and equal engine times give equal beats.
//!
//! Each `Values` of the analysis goes to a [`Place`] with the engine time at which its block
//! ends. The place holds the last 4 blocks. From its own thread the render part reads the
//! newest block that ends at or before the engine time of its frame, and no part waits on a
//! lock (AUDIO-VALUES-SHARE).
//!
//! In real time a [`Capture`] hears a device: it brings the samples to the rate of the analysis
//! and gives each block an end time that follows the engine clock with no step
//! (BEAT-ANCHOR-DRIFT). [`listen`] opens the device that the [`Input`] holds as the choice of
//! the operator, and opens it again after a loss (AUDIO-INPUT-DEVICE). [`System`] gives the
//! devices of the system. [`Input::hears`] gives a script the sound of the open device at the
//! engine time of its frame (SCRIPT-FX).
//!
//! The bytes of an OS2L connection of VirtualDJ are the other input (VDJ-OS2L-LINK). A
//! [`Connection`] gives the beats of the source VirtualDJ that its bytes hold, with the stamp
//! of their arrival. In real time a [`Link`] listens on a TCP address, announces the Bonjour
//! service `_os2l._tcp`, and gives each connection its bytes. In virtual time a [`Replay`]
//! holds the bytes until their engine time, and no code opens a socket. The clock of the
//! computer times the decoder for its load (A 186), and no beat reads it.
//!
//! The reports of a connection are the mirror of the decks of VirtualDJ (VDJ-DECKS).
//! [`VirtualDj`] gives it to the desk, and the [`Link`] asks VirtualDJ for the reports. It also
//! tells the tick which deck has the open song, with its song time (SONG-FOLLOW).
#![forbid(unsafe_code)]

mod anchor;
mod capture;
mod connections;
mod decks;
mod events;
mod input;
mod link;
mod place;
mod system;
mod virtualdj;

pub use capture::Capture;
pub use decks::{Deck, DeckSong, Mixer, Motion, VirtualDj};
pub use events::{Came, Entry, EventLog, play, read};
pub use input::{Devices, Failed, Heard, Hears, Input, InputView, Samples, Stream, listen};
pub use link::{Link, NAME, PORT, Sink};
pub use microphone::Permission;
pub use place::Place;
pub use system::System;
pub use virtualdj::{Connection, Replay};

use audio::{Analyser, HOP, Parameters, RATE, Values};
use beat_tracker::{Grid, Tracker};
use engine_core::{SourceBeat, TempoSource};
use place::Writer;
use std::collections::VecDeque;
use std::fmt;

const NANOS: i128 = 1_000_000_000;

/// The length of a block in s.
const BLOCK: f64 = HOP as f64 / RATE as f64;

/// A sample other than 0 counts as sound for 2 s, in nanoseconds.
const SOUND_NANOS: i64 = 2_000_000_000;
/// The lowest level of the sound that the desk shows, in dB.
pub const SILENT_DB: i8 = -60;
/// How much the level falls in 1 block, in dB: 24 dB in 1 s.
const FALL_DB: f32 = 0.4;

/// The part of the loudest sudden sound that stays after 1 block: half of it after 8 s.
const LOUDEST_STAYS: f32 = 0.998_557;
/// The least value of the loudest sudden sound, in the unit of the analysis. Noise gives values
/// under 0, and music at -40 dB gives thousands.
const LOUDEST_LEAST: f32 = 100.0;

/// The value of a sudden sound as the FX scripts read it, from 0 to 1. The analysis gives it in a
/// unit that grows with the level of the input, so it counts as a part of the loudest one of the
/// last seconds: a loud sudden sound and a quiet one stay different at each level.
#[derive(Debug, Default)]
pub struct Onsets {
    loudest: f32,
}

impl Onsets {
    /// The `values` of the next block, with its sudden sound from 0 to 1.
    pub fn scaled(&mut self, values: &Values) -> Values {
        let now = if values.onset_level > 0.0 {
            values.onset_level.min(f32::MAX)
        } else {
            0.0
        };
        self.loudest = (self.loudest * LOUDEST_STAYS).max(now).max(LOUDEST_LEAST);
        Values {
            onset_level: now / self.loudest,
            ..*values
        }
    }
}

/// The bytes of a sound are not a whole number of samples.
#[derive(Debug, PartialEq, Eq)]
pub struct NotSamples;

impl fmt::Display for NotSamples {
    fn fmt(&self, out: &mut fmt::Formatter<'_>) -> fmt::Result {
        out.write_str("the bytes are not a whole number of `f32` samples")
    }
}

/// The samples of one sound that wait for the analysis.
struct Sound {
    /// The engine time of its first sample, in nanoseconds since the engine started.
    anchor: i64,
    /// Whole blocks: a last block that the sound does not fill ends in silence.
    samples: Vec<f32>,
    /// The blocks that the analysis has read.
    read: usize,
}

impl Sound {
    /// The engine time of the end of block `block`, counted from 0.
    fn end_of(&self, block: usize) -> i64 {
        let samples = (block as i128 + 1) * HOP as i128;
        let since = samples * NANOS / i128::from(RATE);
        i64::try_from(i128::from(self.anchor) + since).unwrap_or(i64::MAX)
    }
}

/// The analysis of the sound that the engine hears, block by block.
struct Analysis {
    analyser: Analyser,
    onsets: Onsets,
    tracker: Tracker,
    /// The time of the last beat that went to the clock, in s of the sound.
    beat: f64,
    /// Gets each `Values` of the analysis for the render part.
    place: Writer,
    /// The engine time of the end of the first block of the sound, in nanoseconds.
    from: Option<i64>,
    /// The engine time of the end of the last block with a sample other than 0, in nanoseconds.
    sound_at: Option<i64>,
    /// The level of the sound in dB: the largest sample of the last block, or the level before it
    /// that falls.
    level: f32,
}

impl Analysis {
    fn new() -> Self {
        Self {
            analyser: Analyser::new(Parameters::default()),
            onsets: Onsets::default(),
            tracker: Tracker::new(),
            beat: 0.0,
            place: Writer::new(),
            from: None,
            sound_at: None,
            level: f32::from(SILENT_DB),
        }
    }

    /// Forgets the sound: the next block is the first of a new sound. The place stays the same.
    fn restart(&mut self) {
        self.analyser = Analyser::new(Parameters::default());
        self.onsets = Onsets::default();
        self.tracker = Tracker::new();
        self.beat = 0.0;
        self.from = None;
        self.sound_at = None;
        self.level = f32::from(SILENT_DB);
    }

    /// Reads a block that ends at the engine time `end`, in nanoseconds: writes its `Values` to
    /// the place, and adds the beat that the sound has passed to `beats`. The beat was found at `end`: a
    /// caller with a device knows the real times ([`SourceBeat::detected`]).
    fn push(&mut self, end: i64, block: &[f32; HOP], beats: &mut Vec<SourceBeat>) {
        if block.iter().any(|sample| *sample != 0.0) {
            self.sound_at = Some(end);
        }
        let values = &self.onsets.scaled(self.analyser.push(block));
        self.place.write(end, values);
        self.level =
            (values.volume.peak_db.max(self.level - FALL_DB)).clamp(f32::from(SILENT_DB), 0.0);
        self.from.get_or_insert(end);
        self.tracker.push(block);
        if let Some(grid) = self.tracker.grid().filter(|_| self.sounds(end)) {
            let now = values.block as f64 * BLOCK;
            let beat = now - (now - grid.beat).rem_euclid(grid.period);
            // The next beat, or the same one at a better place.
            if beat - self.beat > grid.period / 8.0 {
                self.beat = beat;
                beats.extend(source_beat(grid, end, now - beat));
            }
        }
    }

    /// True while a sample other than 0 is in the last 2 s before the engine time `now`.
    fn sounds(&self, now: i64) -> bool {
        self.sound_at
            .is_some_and(|at| now.saturating_sub(at) <= SOUND_NANOS)
    }

    /// What the input hears of the sound at the engine time `now`. `None` before its first block.
    fn heard(&self, now: i64) -> Option<Heard> {
        self.from.map(|from| Heard {
            place: self.place.place(),
            from,
            sound: self.sounds(now),
            level: self.level.round() as i8,
        })
    }
}

/// The beat of `grid` that came `ago` s before the engine time `end`, in nanoseconds.
fn source_beat(grid: Grid, end: i64, ago: f64) -> Option<SourceBeat> {
    let time = end.saturating_sub((ago * NANOS as f64) as i64);
    let tempo = (60_000.0 / grid.period).round() as u32;
    let beat = SourceBeat::new(TempoSource::Audio, time, Some(tempo))?;
    Some(beat.sure(grid.sure).detected(end, end))
}

/// The analysis of the sounds that come with an engine time, and the sounds that wait for it.
pub struct Hearing {
    analysis: Analysis,
    /// In the order they were given.
    sounds: VecDeque<Sound>,
}

impl Default for Hearing {
    fn default() -> Self {
        Self::new()
    }
}

impl Hearing {
    /// A hearing with the default parameters of the analysis, and no sound.
    pub fn new() -> Self {
        Self {
            analysis: Analysis::new(),
            sounds: VecDeque::new(),
        }
    }

    /// The place of the last `Values` of the analysis, for the render part.
    pub fn place(&self) -> Place {
        self.analysis.place.place()
    }

    /// What the input hears of the sounds at the engine time `now`, in nanoseconds. `None` before
    /// the first block.
    pub fn heard(&self, now: i64) -> Option<Heard> {
        self.analysis.heard(now)
    }

    /// Drops the sounds that wait, and forgets the sound that the analysis heard.
    pub fn stop(&mut self) {
        self.sounds.clear();
        self.analysis.restart();
    }

    /// Adds a sound after the sounds that wait. `bytes` are its samples as `f32`, the low byte
    /// first, 1 channel, `audio::RATE` samples a second. `anchor` is the engine time of its
    /// first sample, in nanoseconds since the engine started.
    pub fn give(&mut self, anchor: i64, bytes: &[u8]) -> Result<(), NotSamples> {
        let (samples, rest) = bytes.as_chunks::<4>();
        if !rest.is_empty() {
            return Err(NotSamples);
        }
        let mut samples: Vec<f32> = samples
            .iter()
            .map(|sample| f32::from_le_bytes(*sample))
            .collect();
        samples.resize(samples.len().div_ceil(HOP) * HOP, 0.0);
        self.sounds.push_back(Sound {
            anchor,
            samples,
            read: 0,
        });
        Ok(())
    }

    /// Reads each block of the sounds that ends by the engine time `until`, in nanoseconds,
    /// writes its `Values` to the place, and adds each beat to `beats`, in
    /// order. Calls to this function must have a rising `until`. Gives the end of the last block
    /// that it read.
    pub fn hear(&mut self, until: i64, beats: &mut Vec<SourceBeat>) -> Option<i64> {
        let Self { analysis, sounds } = self;
        let mut last = None;
        while let Some(sound) = sounds.front_mut() {
            let Some(block) = sound.samples.as_chunks::<HOP>().0.get(sound.read) else {
                sounds.pop_front();
                continue;
            };
            let end = sound.end_of(sound.read);
            if end > until {
                break;
            }
            sound.read += 1;
            analysis.push(end, block, beats);
            last = Some(end);
        }
        last
    }
}
