//! The 70 FX scripts in motion in the window of the WLED simulator, for a person: 1 group of 16
//! by 9 pixels for each script, in the order of the names, 10 in a row. The 6 seconds of the
//! comparison with the fork run again and again until you close the window.
//!
//! `WLED_SIMULATOR=<the folder of its source> cargo run --release -p fx-script --example wled`,
//! with `rgbw` at the end for RGBW: then the window has the first 50 scripts.
#![allow(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "a program for a person reads the scripts, starts the simulator and keeps the time; the crate does not"
)]
#[path = "../tests/support/fork.rs"]
mod fork;
#[path = "../tests/support/mod.rs"]
mod support;
#[path = "../tests/support/wled.rs"]
mod wled;

use std::time::{Duration, Instant};

use matrix_preview::{Cell, Channels};

/// The frames in a second: 32 for each beat, at 120 beats a minute.
const RATE: u32 = 64;

fn main() {
    let rgbw = std::env::args().any(|argument| argument == "rgbw");
    let channels = if rgbw { Channels::Rgbw } else { Channels::Rgb };
    let animations: Vec<Vec<Cell>> = fork::animations()
        .into_iter()
        .map(|(_, cells)| cells)
        .take(wled::most(channels))
        .collect();
    let walls: Vec<_> = (0..fork::FRAMES)
        .map(|frame| wled::wall(&animations, frame, channels))
        .collect();
    let mut simulator = wled::Simulator::window(&walls[0]);
    let mut next = Instant::now();
    for wall in walls.iter().cycle() {
        if !simulator.runs() {
            return;
        }
        simulator.send(wall);
        next += Duration::from_secs(1) / RATE;
        std::thread::sleep(next.saturating_duration_since(Instant::now()));
    }
}
