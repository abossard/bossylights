//! The answer of the fork, `reference/fork.json`, and the frames that Bossylights draws from
//! the same inputs.
#![allow(
    dead_code,
    reason = "the test and the example use a part of this module"
)]

use std::path::PathBuf;
use std::time::Duration;

use audio::{Bank, Events, Pitch, Powers, Values, Volume};
use fx_2d::{Along, Blend, Effect, Mirror, OnBeat, Placement, Selection, Turn};
use fx_script::{Limits, Script};
use matrix_preview::{Cell, Channels, MatrixPreview};
use serde_json::Value;

use crate::support::{Input, Sound};

pub const FRAMES: usize = 384;
pub const FRAMES_PER_BEAT: u32 = 32;
/// The group of the export: columns and rows.
pub const GROUP: (u16, u16) = (16, 9);
pub const CELLS: usize = 16 * 9;

pub fn repository(path: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .join(path)
}

pub fn reference() -> Value {
    let reference: Value = serde_json::from_str(include_str!("../../reference/fork.json"))
        .expect("reference/fork.json");
    for (key, value) in [
        ("frames", FRAMES as u64),
        ("framesPerBeat", u64::from(FRAMES_PER_BEAT)),
        ("columns", u64::from(GROUP.0)),
        ("rows", u64::from(GROUP.1)),
    ] {
        assert_eq!(reference[key], value, "{key}");
    }
    reference
}

pub fn list(value: &Value) -> &[Value] {
    value.as_array().expect("a list")
}

pub fn number(value: &Value) -> u64 {
    value.as_u64().expect("a whole number")
}

pub fn word(value: &Value) -> &str {
    value.as_str().expect("a text")
}

/// A value of the sound: the export has whole numbers of 1/1024, so each side gets equal bits.
fn level(value: &Value) -> f32 {
    value.as_f64().expect("a number") as f32 / 1024.0
}

fn levels<const N: usize>(value: &Value) -> [f32; N] {
    core::array::from_fn(|at| level(&value[at]))
}

/// The audio values of one frame.
fn values(audio: &Value, banks: &Value) -> Values {
    let powers = |key: &str| {
        let [beat, bass, mid, high] = levels(&audio[key]);
        Powers {
            beat,
            bass,
            low: 0.5 * (beat + bass),
            mid,
            high,
        }
    };
    let [raw_rms, rms_db, peak_db, normalised] = levels(&audio["volume"]);
    let [hz, confidence] = levels(&audio["pitch"]);
    let hertz = |value: &Value| value.as_f64().expect("a frequency") as f32;
    Values {
        gate_open: audio["gateOpen"].as_bool().expect("gateOpen"),
        volume: Volume {
            raw_rms,
            rms_db,
            peak_db,
            normalised,
        },
        powers: powers("powers"),
        powers_raw: powers("powersRaw"),
        banks: core::array::from_fn(|at| Bank {
            min_hz: hertz(&banks[at]["minHz"]),
            max_hz: hertz(&banks[at]["maxHz"]),
            centres_hz: core::array::from_fn(|band| hertz(&banks[at]["centresHz"][band])),
            processed: levels(&audio["processed"][at]),
            novelty: levels(&audio["novelty"][at]),
        }),
        onset_level: level(&audio["onsetLevel"]),
        events: Events {
            onset: number(&audio["onset"]),
            kick: number(&audio["kick"]),
            ..Events::default()
        },
        pitch: Pitch { hz, confidence },
        ..Values::default()
    }
}

/// The inputs of each frame.
pub fn inputs(reference: &Value) -> Vec<Input> {
    let colours: Vec<Cell> = list(&reference["colours"])
        .iter()
        .map(|colour| {
            let part = |at: usize| number(&colour[at]) as u8;
            Cell::rgb(part(0), part(1), part(2))
        })
        .collect();
    let audio = list(&reference["audio"]);
    assert_eq!(audio.len(), FRAMES, "the frames of audio");
    audio
        .iter()
        .zip(0_u64..)
        .map(|(audio, index)| {
            let beat = index as f64 / f64::from(FRAMES_PER_BEAT);
            Input {
                time: Duration::from_nanos(index * number(&reference["frameNs"])),
                beat,
                elapsed: beat,
                bpm: Some(number(&reference["bpm"]) as f32),
                colours: colours.clone(),
                audio: Sound::Heard(Box::new(values(audio, &reference["banks"]))),
            }
        })
        .collect()
}

/// The place of a script on the group, from the numbers of the fork.
fn placement(script: &Value, part_seed: u32) -> Placement {
    let at = |key: &str| number(&script[key]) as usize;
    Placement {
        turn: [Turn::None, Turn::Quarter, Turn::Half, Turn::ThreeQuarters][at("turn")],
        mirror: Mirror {
            horizontal: at("mirror") & 1 != 0,
            vertical: at("mirror") & 2 != 0,
            blend: [Blend::Flip, Blend::Max, Blend::Average, Blend::Add][at("blend")],
        },
        on_beat: Some(OnBeat {
            effect: [
                Effect::Mirror,
                Effect::Invert,
                Effect::Blackout,
                Effect::Whiteout,
            ][at("effect")],
            selection: [
                Selection::Downbeat,
                Selection::Walk,
                Selection::Random { seed: part_seed },
            ][at("selection")],
            along: [Along::Rows, Along::Columns][at("along")],
        }),
    }
}

/// FNV-1a with 32 bits over the red, green and blue of each cell, as 8 hex digits.
pub fn checksum(cells: &[Cell]) -> String {
    let hash = cells
        .iter()
        .flat_map(|cell| [cell.r, cell.g, cell.b])
        .fold(0x811c_9dc5_u32, |hash, byte| {
            (hash ^ u32::from(byte)).wrapping_mul(0x0100_0193)
        });
    format!("{hash:08x}")
}

/// The checksum of each frame, from one text of the reference.
pub fn checksums(text: &Value) -> Vec<&str> {
    let text = word(text);
    assert_eq!(text.len(), 8 * FRAMES, "a checksum for each frame");
    (0..FRAMES).map(|at| &text[8 * at..][..8]).collect()
}

/// What a script draws in Bossylights: the `drawn` and the `placed` cells of all frames,
/// 1 frame after the other. After a fault the lists have the frames before it.
#[derive(Default)]
pub struct Drawn {
    pub drawn: Vec<Cell>,
    pub placed: Vec<Cell>,
    pub fault: Option<String>,
}

pub fn drawn(
    script: &Value,
    part_seed: u32,
    inputs: &[Input],
    library: &str,
    source: &str,
    seed: u32,
) -> Drawn {
    let placement = placement(script, part_seed);
    let (columns, rows) = placement.canvas(GROUP.0, GROUP.1);
    let mut preview = MatrixPreview::new(columns, rows, Channels::Rgb);
    let mut frames = Drawn::default();
    let mut run = || {
        let mut host = Script::load(library, source, seed, Limits::default())?;
        for (property, value) in script["settings"].as_object().expect("the settings") {
            host.set(property, word(value))?;
        }
        for input in inputs {
            host.render(&input.frame(), &mut preview)?;
            frames.drawn.extend_from_slice(preview.cells());
            for row in 0..GROUP.1 {
                for column in 0..GROUP.0 {
                    frames
                        .placed
                        .push(placement.cell(&preview, input.beat, column, row));
                }
            }
        }
        Ok::<_, fx_script::Fault>(())
    };
    let fault = run().err().map(|fault| fault.to_string());
    Drawn { fault, ..frames }
}

/// The file and the placed cells of each script, with the seed of the fork: the frames that
/// `each_script_gives_the_frames_of_the_fork_or_the_stored_frames` compares.
pub fn animations() -> Vec<(String, Vec<Cell>)> {
    let reference = reference();
    let library = crate::support::library();
    let sources = crate::support::scripts();
    let inputs = inputs(&reference);
    let part = |key: &str| number(&reference[key]) as u32;
    list(&reference["scripts"])
        .iter()
        .zip(sources)
        .map(|(script, (file, source))| {
            assert_eq!(file, word(&script["file"]), "the scripts of the reference");
            let host = drawn(
                script,
                part("partSeed"),
                &inputs,
                &library,
                &source,
                part("seed"),
            );
            assert_eq!(host.fault, None, "{file}");
            (file, host.placed)
        })
        .collect()
}

/// Copies the cells of one group into a picture. `left` and `top` are the place of the first.
pub fn place(matrix: &mut MatrixPreview, left: u16, top: usize, group: &[Cell]) {
    let columns = usize::from(matrix.columns());
    for (row, cells) in group.chunks(usize::from(GROUP.0)).enumerate() {
        let start = (top + row) * columns + usize::from(left);
        matrix.cells_mut()[start..start + cells.len()].copy_from_slice(cells);
    }
}
