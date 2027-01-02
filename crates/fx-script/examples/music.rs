//! How bright each script with music is with a real song and in silence, on 1 fixture, on a row of 8 and on a
//! panel of 32 by 16, as 1 table.
//!
//! `cargo run --release -p fx-script --example music -- SONG START_SECONDS BPM [NAME...]`
//!
//! `ffmpeg` reads 10 seconds of the song. The brightness of a light is its brightest part in percent. `mean` is
//! the mean of all lights in all frames, `below` is the part of the frames in which no light has 30 %, `top` is
//! the brightest light of a frame as the median of all frames, and `most` is the brightest light of all frames.
//! `dark` is the part of all lights in all frames that have less than 10 %.
//! `first` is the time in ms from the start of the script to the first frame with a light of 30 %. `low` and
//! `high` are the brightest light of a frame in the darkest and in the brightest 10th of the frames.
//! `after` is the brightest light of the third second after the song stops. `change` is the mean difference
//! between the same light with the song and in silence: 0 is a script that does not hear the song.
#![allow(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "the example reads a song and the scripts; the crate does not"
)]
#[path = "../tests/support/mod.rs"]
mod support;

use core::sync::atomic::{AtomicUsize, Ordering::Relaxed};
use core::time::Duration;

use audio::{Analyser, HOP, Parameters, RATE, Values};
use beat_input::Onsets;
use fx_script::{AudioInput, Frame, Limits, Script};
use matrix_preview::{Cell, Channels, MatrixPreview};

const TARGETS: [(u16, u16); 3] = [(1, 1), (8, 1), (32, 16)];
/// The song runs this long before the first frame, so that the analysis knows its level.
const BEFORE: usize = 5;
const SECONDS: usize = 10;
/// The silence after the song: after `DARK_AFTER` seconds of it, a light must be dark.
const AFTER: usize = 3;
const DARK_AFTER: usize = 2;
/// With music, a light keeps this brightness, in percent.
const LEAST: f64 = 30.0;
/// The scripts that draw at the same time.
const THREADS: usize = 4;
const BLOCKS: usize = RATE as usize / HOP;
/// The colours of a new layer in the window.
const COLOURS: [Cell; 5] = [
    Cell::rgb(255, 0, 0),
    Cell::rgb(0, 255, 0),
    Cell::rgb(0, 0, 255),
    Cell::rgb(255, 255, 255),
    Cell::rgb(255, 0, 255),
];

fn main() {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let [song, start, bpm, names @ ..] = arguments.as_slice() else {
        panic!("SONG START_SECONDS BPM [NAME...]");
    };
    let bpm: f32 = bpm.parse().expect("the tempo");
    let mut song = samples(song, start);
    song.resize((BEFORE + SECONDS + AFTER) * RATE as usize, 0.0);
    let music = heard(&song);
    let played = SECONDS * BLOCKS;
    let silence = heard(&vec![0.0; (BEFORE + SECONDS) * RATE as usize]);
    let library = support::library();

    let mut scripts = support::scripts();
    scripts.retain(|(file, _)| {
        let name = file.trim_end_matches(".js");
        name.starts_with("audio") && (names.is_empty() || names.iter().any(|one| one == name))
    });
    let next = AtomicUsize::new(0);
    let work = || {
        let taken = core::iter::from_fn(|| scripts.get(next.fetch_add(1, Relaxed)));
        taken
            .map(|(file, source)| {
                let rows = TARGETS.map(|target| {
                    let [loud, quiet] = [&music, &silence]
                        .map(|values| drawn(&library, source, target, values, bpm));
                    let after = &loud[played + DARK_AFTER * BLOCKS..];
                    row(
                        file.trim_end_matches(".js"),
                        target,
                        [&loud[..played], &quiet, after],
                    )
                });
                rows.concat()
            })
            .collect::<Vec<String>>()
    };
    let mut rows: Vec<String> = std::thread::scope(|scope| {
        let threads = [(); THREADS].map(|()| scope.spawn(work));
        let done = threads.map(|thread| thread.join().expect("a thread"));
        done.into_iter().flatten().collect()
    });
    rows.sort();
    println!("With the song: {}\n", events(&music[..played]));
    println!(
        "| Script | Target | first | mean | below | low | top | high | most | after | silent mean | silent top | change | dark |"
    );
    println!("|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
    print!("{}", rows.concat());
}

/// What the analysis finds in the frames.
fn events(values: &[Values]) -> String {
    let [first, .., last] = values else {
        return String::new();
    };
    let [onsets, kicks] = [
        last.events.onset - first.events.onset,
        last.events.kick - first.events.kick,
    ];
    let bass = 100.0 * mean(values.iter().map(|at| f64::from(at.powers.low)));
    format!("{onsets} onsets, {kicks} kicks, {bass:.0} % low power")
}

/// The line of the table for 1 script on 1 target, from its frames with the song and in silence.
fn row(name: &str, (columns, rows): (u16, u16), [loud, quiet, after]: [&[Vec<Cell>]; 3]) -> String {
    let change = loud.iter().flatten().zip(quiet.iter().flatten());
    let change = mean(change.map(|(one, other)| difference(*one, *other)));
    let [all, below, low, top, high, most] = levels(loud);
    let [silent, _, _, silent_top, ..] = levels(quiet);
    let [.., after] = levels(after);
    let dark =
        100.0 * mean((loud.iter().flatten()).map(|cell| f64::from(u8::from(level(*cell) < 10.0))));
    let first = (loud.iter()).position(|frame| brightest(frame) >= LEAST);
    let first = first.map_or("never".to_owned(), |at| (1000 * at / BLOCKS).to_string());
    format!(
        "| {name} | {columns} x {rows} | {first} | {all:.0} | {below:.0} | {low:.0} | {top:.0} | {high:.0} | {most:.0} | {after:.0} | {silent:.0} | {silent_top:.0} | {change:.0} | {dark:.0} |\n"
    )
}

/// The samples of the song as the analysis takes them: 1 channel with 30,000 samples for each second.
fn samples(song: &str, start: &str) -> Vec<f32> {
    let seconds = (BEFORE + SECONDS).to_string();
    let rate = RATE.to_string();
    let output = std::process::Command::new("ffmpeg")
        .args(["-v", "error", "-ss", start, "-t", &seconds, "-i", song])
        .args(["-ac", "1", "-ar", &rate, "-f", "f32le", "-"])
        .output()
        .expect("ffmpeg");
    let (samples, _) = output.stdout.as_chunks::<4>();
    assert!(!samples.is_empty(), "no sound in {song}");
    samples
        .iter()
        .map(|bytes| f32::from_le_bytes(*bytes))
        .collect()
}

/// The values of each block after `BEFORE`, as the audio input gives them to a script.
fn heard(samples: &[f32]) -> Vec<Values> {
    let mut analyser = Analyser::new(Parameters::default());
    let blocks = samples.as_chunks::<HOP>().0.iter();
    let mut onsets = Onsets::default();
    let values: Vec<Values> = blocks
        .map(|block| onsets.scaled(analyser.push(block)))
        .collect();
    values[BEFORE * BLOCKS..].to_vec()
}

/// The lights of each frame: 1 frame for each block. The first kick is the first beat.
fn drawn(
    library: &str,
    source: &str,
    (columns, rows): (u16, u16),
    values: &[Values],
    bpm: f32,
) -> Vec<Vec<Cell>> {
    let mut script =
        Script::load(library, source, support::SEED, Limits::default()).expect("a script");
    let mut preview = MatrixPreview::new(columns, rows, Channels::Rgb);
    let kicks = |at: &Values| at.events.kick;
    let first = values.iter().position(|at| kicks(at) > kicks(&values[0]));
    let beats = |blocks: f64| blocks / BLOCKS as f64 * f64::from(bpm) / 60.0;
    let bar = 4.0 - beats(first.unwrap_or(0) as f64) % 4.0;
    (values.iter().enumerate())
        .map(|(at, values)| {
            let count = bar + beats(at as f64);
            let frame = Frame {
                time: Duration::from_secs_f64(at as f64 / BLOCKS as f64),
                beat: count,
                elapsed: count,
                bpm: Some(bpm),
                colours: &COLOURS,
                audio: AudioInput::Heard(values),
            };
            script.render(&frame, &mut preview).expect("a frame");
            preview.cells().to_vec()
        })
        .collect()
}

/// `mean`, `below`, `low`, `top`, `high` and `most` of the frames.
fn levels(frames: &[Vec<Cell>]) -> [f64; 6] {
    let mut tops: Vec<f64> = frames.iter().map(|frame| brightest(frame)).collect();
    tops.sort_by(f64::total_cmp);
    let all = mean(frames.iter().flatten().map(|cell| level(*cell)));
    let below = mean(tops.iter().map(|top| f64::from(u8::from(*top < LEAST))));
    [
        all,
        100.0 * below,
        tops[tops.len() / 10],
        tops[tops.len() / 2],
        tops[tops.len() * 9 / 10],
        tops[tops.len() - 1],
    ]
}

fn brightest(frame: &[Cell]) -> f64 {
    frame.iter().map(|cell| level(*cell)).fold(0.0, f64::max)
}

fn level(cell: Cell) -> f64 {
    difference(cell, Cell::default())
}

/// The largest difference of 1 part, in percent.
fn difference(one: Cell, other: Cell) -> f64 {
    let parts = [(one.r, other.r), (one.g, other.g), (one.b, other.b)];
    let most = parts
        .map(|(one, other)| one.abs_diff(other))
        .into_iter()
        .max();
    f64::from(most.unwrap_or(0)) / 2.55
}

fn mean(values: impl Iterator<Item = f64>) -> f64 {
    let (sum, count) = values.fold((0.0, 0.0), |(sum, count), value| (sum + value, count + 1.0));
    sum / f64::max(count, 1.0)
}
