//! What the tests and the examples share: the scripts of the fork, read at run time, and
//! the frames of each proof.
#![allow(
    dead_code,
    reason = "each test and each example uses a part of this module"
)]

use core::ops::Range;
use core::time::Duration;
use std::path::Path;

use audio::{BANDS, Bank, Events, Pitch, Powers, Values, Volume};
use fx_script::{AudioInput, Fault, Frame, Limits, Script};
use matrix_preview::{Cell, Channels, MatrixPreview};

/// The environment variable with the folder of the HUE Matrix scripts of the fork,
/// `resources/huescripts`. The tests read the folder and write nothing there.
pub const FORK_SCRIPTS: &str = "HUE_SCRIPTS";

/// The folder of the HUE Matrix scripts of the fork, from `FORK_SCRIPTS`.
pub fn fork_scripts() -> String {
    std::env::var(FORK_SCRIPTS).unwrap_or_else(|_| {
        panic!("set {FORK_SCRIPTS} to the folder resources/huescripts of the QLC+ fork")
    })
}
/// The file that the scripts share. It gives the global `HSVUtil`.
pub const LIBRARY: &str = "hsvutil.js";

pub const SEED: u32 = 0x5eed;
/// Columns and rows.
pub const LAYOUTS: [(u16, u16); 5] = [(16, 16), (60, 1), (1, 9), (7, 11), (1, 1)];
/// 2 seconds at 60 frames for each second.
pub const FRAMES: u32 = 120;
/// The frames of each 120 with a stale audio input: it runs, but it gave no new block for
/// 250 ms. A beat and a bar of the desk pass in them.
pub const STALE: Range<u32> = 40..50;
/// The frames of each 120 with a lost audio input: no device, or a change of the device.
pub const LOST: Range<u32> = 90..93;

pub fn library() -> String {
    text(LIBRARY)
}

/// The file name and the text of each FX script, in the order of the names.
pub fn scripts() -> Vec<(String, String)> {
    let scripts = fork_scripts();
    let folder = std::fs::read_dir(&scripts)
        .unwrap_or_else(|error| panic!("{FORK_SCRIPTS} is {scripts}: {error}"));
    let mut names: Vec<String> = folder
        .map(|entry| {
            entry
                .expect("a folder entry")
                .file_name()
                .to_string_lossy()
                .into_owned()
        })
        .filter(|name| name.ends_with(".js") && name != LIBRARY)
        .collect();
    names.sort();
    names
        .into_iter()
        .map(|name| (name.clone(), text(&name)))
        .collect()
}

fn text(name: &str) -> String {
    let path = Path::new(&fork_scripts()).join(name);
    std::fs::read_to_string(&path).unwrap_or_else(|error| panic!("{}: {error}", path.display()))
}

/// The audio input of one frame, with its own values.
pub enum Sound {
    /// No audio input: no device, or a change of the device.
    Lost,
    /// The input runs, but it gave no new block for 250 ms.
    Stale,
    /// The newest values of the input, in a box: they are much larger than the other variants (clippy `large_enum_variant`).
    Heard(Box<Values>),
}

/// The inputs of one frame. `frame` lends them to a script.
pub struct Input {
    pub time: Duration,
    pub beat: f64,
    pub elapsed: f64,
    pub bpm: Option<f32>,
    pub colours: Vec<Cell>,
    pub audio: Sound,
}

impl Input {
    pub fn frame(&self) -> Frame<'_> {
        Frame {
            time: self.time,
            beat: self.beat,
            elapsed: self.elapsed,
            bpm: self.bpm,
            colours: &self.colours,
            audio: match &self.audio {
                Sound::Lost => AudioInput::Lost,
                Sound::Stale => AudioInput::Stale,
                Sound::Heard(values) => AudioInput::Heard(values),
            },
        }
    }
}

/// The inputs of frame `index` at 60 frames for each second. They repeat their shape each
/// 120 frames, and they have each case that the host must handle:
///
/// - The desk plays 120 beats for each minute and starts at beat 2.5, so beats and a bar pass.
/// - In frames 104 to 111 of each 120 the desk has no tempo, and the beat stays. The count
///   for motion goes on at 120 beats for each minute, as the fork does.
/// - In frames 60 to 69 of each 120 the speed is 50 %: the count for motion goes at half the
///   rate of the beat.
/// - In frames 50 to 59 a tap moves the grid 0.25 beats back, over the bar line at beat 4.
///   In frames 96 to 99 the grid is 2 beats back. The count for motion does not jump.
/// - In frames 0 to 2 there is no audio input yet. In the frames `STALE` of each 120 the audio
///   input is stale, and in the frames `LOST` of each 120 it is lost. Frames with sound come
///   before and after each of the 2.
/// - In frames 80 to 84 the sound is below the noise gate.
/// - In frames 20 to 29 the FX has 2 colours, and in frames 30 to 39 it has none. From frame
///   70 the FX has its colours in a different order.
pub fn input(index: u32) -> Input {
    let part = index % 120;
    let stopped = index / 120 * 8 + part.saturating_sub(104).min(8);
    let slow = index / 120 * 10 + part.saturating_sub(60).min(10);
    let elapsed = 2.5 + (f64::from(index) - f64::from(slow) / 2.0) / 30.0;
    let beat = 2.5
        + f64::from(index - stopped) / 30.0
        + match part {
            50..60 => -0.25,
            96..100 => -2.0,
            _ => 0.0,
        };
    let mut colours: Vec<Cell> = [
        (255, 40, 0),
        (0, 200, 80),
        (30, 60, 255),
        (255, 180, 0),
        (200, 0, 220),
    ]
    .map(|(r, g, b)| Cell::rgb(r, g, b))
    .into();
    match part {
        20..30 => colours.truncate(2),
        30..40 => colours.clear(),
        70.. => colours.rotate_left(2),
        _ => {}
    }
    Input {
        time: Duration::from_nanos(u64::from(index) * 1_000_000_000 / 60),
        beat,
        elapsed,
        bpm: (!(104..112).contains(&part)).then_some(120.0),
        colours,
        audio: if index < 3 || LOST.contains(&part) {
            Sound::Lost
        } else if STALE.contains(&part) {
            Sound::Stale
        } else {
            Sound::Heard(Box::new(sound(index, beat, (80..85).contains(&part))))
        },
    }
}

/// Audio values that change with each frame. They are not music: they give each field a
/// value that a script can show.
fn sound(index: u32, beat: f64, gated: bool) -> Values {
    let seconds = index as f32 / 60.0;
    let wave = |rate: f32, shift: f32| 0.5 + 0.5 * (seconds * rate + shift).sin();
    let phase = (beat - beat.floor()) as f32;
    let pulse = (1.0 - phase) * (1.0 - phase);
    let open = if gated { 0.0 } else { 1.0 };

    let powers = |scale: f32| {
        let (beat, bass) = (scale * open * pulse, scale * open * (0.2 + 0.7 * pulse));
        let (mid, high) = (
            scale * open * (0.15 + 0.7 * wave(3.1, 0.0)),
            scale * open * (0.1 + 0.6 * wave(7.3, 1.0)),
        );
        Powers {
            beat,
            bass,
            low: 0.5 * (beat + bass),
            mid,
            high,
        }
    };
    let bank = |min_hz: f32, max_hz: f32| {
        let mut bank = Bank {
            min_hz,
            max_hz,
            ..Bank::default()
        };
        for band in 0..BANDS {
            let (place, level) = (
                band as f32 / (BANDS - 1) as f32,
                wave(1.7 + 0.37 * band as f32, 0.9 * band as f32),
            );
            let drive = if band < BANDS / 3 {
                pulse
            } else {
                wave(0.9, 0.0)
            };
            bank.centres_hz[band] = min_hz * (max_hz / min_hz).powf(place);
            bank.processed[band] = open * 1.2 * level * level * (0.3 + 0.7 * drive);
            bank.novelty[band] = open * (level - 0.6).max(0.0);
        }
        bank
    };
    let whole_beats = beat.floor() as u64;
    let raw_rms = if gated {
        0.001
    } else {
        0.05 + 0.3 * pulse + 0.1 * wave(2.0, 0.5)
    };
    let rms_db = 20.0 * raw_rms.log10();
    Values {
        block: 1000 + u64::from(index),
        gate_open: !gated,
        volume: Volume {
            raw_rms,
            rms_db,
            peak_db: rms_db + 3.0,
            normalised: (1.0 + rms_db / 100.0).clamp(0.0, 1.0),
        },
        powers: powers(1.0),
        powers_raw: powers(0.8),
        banks: [bank(20.0, 350.0), bank(20.0, 2000.0), bank(20.0, 15_000.0)],
        onset_level: open
            * (0.2 + 0.8 * (index.wrapping_mul(2_654_435_761) >> 16) as f32 / 65_535.0),
        events: Events {
            onset: u64::from((index + 4) / 7 + (index + 70) / 120),
            // The analysis hears other beats than the desk plays: a script must not get these.
            beat: whole_beats + 100,
            kick: whole_beats + u64::from((index + 10) / 45),
        },
        pitch: Pitch {
            hz: if gated || index % 40 < 8 {
                0.0
            } else {
                110.0 * 2.0_f32.powf(2.0 * wave(0.7, 0.3))
            },
            confidence: 0.5 + 0.4 * wave(1.1, 0.0),
        },
        ..Values::default()
    }
}

/// Loads a script and lets it draw the first `frames` frames.
pub fn drawn(
    library: &str,
    source: &str,
    seed: u32,
    layout: (u16, u16),
    channels: Channels,
    frames: u32,
) -> Result<Vec<Cell>, Fault> {
    draw(
        &mut Script::load(library, source, seed, Limits::default())?,
        layout,
        channels,
        frames,
    )
}

/// Lets a script draw the first `frames` frames. The result has the cells of all frames,
/// one frame after the other.
pub fn draw(
    script: &mut Script,
    (columns, rows): (u16, u16),
    channels: Channels,
    frames: u32,
) -> Result<Vec<Cell>, Fault> {
    let mut preview = MatrixPreview::new(columns, rows, channels);
    let mut cells = Vec::with_capacity(preview.cells().len() * frames as usize);
    for index in 0..frames {
        script.render(&input(index).frame(), &mut preview)?;
        cells.extend_from_slice(preview.cells());
    }
    Ok(cells)
}
