//! What each script of the fork costs: the time of one render, the memory and the work.
//! Run it in a release build. It prints a table for `REPORT.md`.
//!
//! - Time: 300 calls of `render` for each script, at 16 by 16 and at 60 by 1. The example
//!   does the 300 calls 5 times. A script does the same work in each of the 5 runs, so the
//!   time of a call is the smallest of its 5 times: this removes the time that the system
//!   gave to other programs.
//! - Memory: the smallest `Limits::memory_bytes` with which the script loads and draws 120
//!   frames at 16 by 16. The step of the search is 16 KiB.
//! - Work: the smallest `Limits::work` with which the same calls finish, at 16 by 16 and at
//!   64 by 32. The search goes up to `WORK_CEILING`.
//!
//! With the argument `--math`, `oracle/math.js` runs before the library: the fixed `Math`
//! functions of question 15 of `QUESTIONS.md`. The crate does not use them.
#![allow(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "a test reads the scripts of the fork, starts the oracle and measures time; the crate does not"
)]
#[path = "../tests/support/mod.rs"]
mod support;

use std::time::{Duration, Instant};

use fx_script::{Limits, Script};
use matrix_preview::{Channels, MatrixPreview};
use support::{FRAMES, SEED, draw, input};

const CALLS: u32 = 300;
const ROUNDS: u32 = 5;
const LAYOUTS: [(u16, u16); 2] = [(16, 16), (60, 1)];
/// A matrix with 8 times the cells of 16 by 16, and the calls for it.
const LARGE: (u16, u16) = (64, 32);
const LARGE_CALLS: u32 = 60;
/// The highest limit of work that the search tries: the default of version 2.
const WORK_CEILING: u64 = 20_000;

/// A script that does no work: it returns the same black map for each frame. Its time is
/// the time of the host.
const IDLE: &str = r#"var testAlgo;
(function () {
    var algo = { apiVersion: 3, name: "Idle", usesAudio: USES_AUDIO, acceptColors: 5, properties: [] };
    var map = null;
    algo.rgbMapStepCount = function () { return 1; };
    algo.rgbMapSetColors = function () {};
    algo.rgbMap = function (width, height) {
        if (map === null || map.length !== width * height * 3) map = new Float32Array(width * height * 3);
        return map;
    };
    testAlgo = algo;
    return algo;
})();"#;

/// The median and the maximum of the times of the first `calls` renders of a script. The
/// time of a call is the smallest of its times in `rounds` runs from the start.
fn timed(
    library: &str,
    file: &str,
    source: &str,
    (columns, rows): (u16, u16),
    calls: u32,
    rounds: u32,
) -> [Duration; 2] {
    let mut times = vec![Duration::MAX; calls as usize];
    for _ in 0..rounds {
        let mut script = Script::load(library, source, SEED, Limits::default())
            .unwrap_or_else(|fault| panic!("{file}: {fault:?}"));
        let mut preview = MatrixPreview::new(columns, rows, Channels::Rgb);
        for (index, best) in (0..calls).zip(&mut times) {
            let input = input(index);
            let frame = input.frame();
            let start = Instant::now();
            script
                .render(&frame, &mut preview)
                .unwrap_or_else(|fault| panic!("{file}: {fault:?}"));
            *best = start.elapsed().min(*best);
        }
    }
    times.sort();
    [times[times.len() / 2], times[times.len() - 1]]
}

fn main() {
    let library = match std::env::args().nth(1).as_deref() {
        Some("--math") => {
            let math = concat!(env!("CARGO_MANIFEST_DIR"), "/oracle/math.js");
            format!(
                "{}\n{}",
                std::fs::read_to_string(math).expect("oracle/math.js"),
                support::library()
            )
        }
        _ => support::library(),
    };
    println!(
        "The library: {}",
        if library.len() > support::library().len() {
            "oracle/math.js, then hsvutil.js"
        } else {
            "hsvutil.js"
        }
    );
    let limits = Limits::default();
    let mut scripts = support::scripts();
    scripts.push((
        "(the host, no audio)".to_owned(),
        IDLE.replace("USES_AUDIO", "false"),
    ));
    scripts.push((
        "(the host, with audio)".to_owned(),
        IDLE.replace("USES_AUDIO", "true"),
    ));

    let load = std::process::Command::new("uptime")
        .output()
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_owned());
    println!("The machine at the start: {}", load.unwrap_or_default());
    println!();
    println!(
        "| Script | Load ms | 16 by 16 median µs | 16 by 16 maximum µs | 60 by 1 median µs | 60 by 1 maximum µs | Memory KiB | Work | Work 64 by 32 |"
    );
    println!("|---|---:|---:|---:|---:|---:|---:|---:|---:|");
    let mut sums = [Duration::ZERO; 4];
    let mut slowest = [Duration::ZERO; 4];
    let (mut most_memory, mut most_work, mut most_large_work) = (0, 0, 0);
    for (file, source) in &scripts {
        let start = Instant::now();
        drop(
            Script::load(&library, source, SEED, limits)
                .unwrap_or_else(|fault| panic!("{file}: {fault:?}")),
        );
        let load = start.elapsed();

        let times: Vec<Duration> = LAYOUTS
            .into_iter()
            .flat_map(|layout| timed(&library, file, source, layout, CALLS, ROUNDS))
            .collect();

        // The smallest limit that works, by halving. `works` is true at `high` and false below `low`.
        let works = |limits: Limits, layout: (u16, u16)| {
            Script::load(&library, source, SEED, limits)
                .and_then(|mut script| draw(&mut script, layout, Channels::Rgb, FRAMES))
                .is_ok()
        };
        let smallest = |works: &dyn Fn(u64) -> bool, mut low: u64, mut high: u64| {
            while low < high {
                let middle = low + (high - low) / 2;
                if works(middle) {
                    high = middle
                } else {
                    low = middle + 1
                }
            }
            high
        };
        // A memory limit of 0 is no limit, so the search starts at 1 step of 16 KiB.
        let memory = 16
            * smallest(
                &|steps| {
                    works(
                        Limits {
                            memory_bytes: (steps as usize) << 14,
                            ..limits
                        },
                        LAYOUTS[0],
                    )
                },
                1,
                (limits.memory_bytes >> 14) as u64,
            );
        let work_at = |layout| {
            smallest(
                &|work| works(Limits { work, ..limits }, layout),
                0,
                WORK_CEILING,
            )
        };
        let (work, large_work) = (work_at(LAYOUTS[0]), work_at(LARGE));

        let micros = |time: &Duration| format!("{:.1}", time.as_secs_f64() * 1e6);
        println!(
            "| {file} | {:.2} | {} | {memory} | {work} | {large_work} |",
            load.as_secs_f64() * 1e3,
            times.iter().map(micros).collect::<Vec<_>>().join(" | ")
        );
        if !file.starts_with('(') {
            for (at, time) in times.iter().enumerate() {
                sums[at] += *time;
                slowest[at] = slowest[at].max(*time);
            }
            most_memory = most_memory.max(memory);
            most_work = most_work.max(work);
            most_large_work = most_large_work.max(large_work);
        }
    }
    let micros = |times: [Duration; 4]| {
        times
            .map(|time| format!("{:.1}", time.as_secs_f64() * 1e6))
            .join(" | ")
    };
    println!(
        "| **The sum of the 70 scripts** | | {} | | | |",
        micros(sums)
    );
    println!(
        "| **The largest of the 70 scripts** | | {} | {most_memory} | {most_work} | {most_large_work} |",
        micros(slowest)
    );

    // A large matrix, with fewer calls: how the time grows with the count of cells.
    let mut large: Vec<(Duration, &str)> = scripts[..70]
        .iter()
        .map(|(file, source)| {
            (
                timed(&library, file, source, LARGE, LARGE_CALLS, 3)[0],
                file.as_str(),
            )
        })
        .collect();
    large.sort();
    let millis = |time: Duration| time.as_secs_f64() * 1e3;
    println!();
    println!(
        "At {} by {} ({} cells), the median of {LARGE_CALLS} calls: the sum of the 70 scripts is {:.1} ms, the middle script takes {:.2} ms. The 5 largest:",
        LARGE.0,
        LARGE.1,
        u32::from(LARGE.0) * u32::from(LARGE.1),
        millis(large.iter().map(|(time, _)| *time).sum()),
        millis(large[large.len() / 2].0)
    );
    for (time, file) in large.iter().rev().take(5) {
        println!("- {file}: {:.2} ms", millis(*time));
    }

    // The memory of the process with each script loaded and after 1 frame, as the system counts it.
    let resident = || {
        let output = std::process::Command::new("ps")
            .args(["-o", "rss=", "-p", &std::process::id().to_string()])
            .output();
        output
            .ok()
            .and_then(|output| {
                String::from_utf8_lossy(&output.stdout)
                    .trim()
                    .parse::<u64>()
                    .ok()
            })
            .unwrap_or(0)
    };
    let before = resident();
    let mut loaded: Vec<Script> = scripts[..70]
        .iter()
        .map(|(_, source)| Script::load(&library, source, SEED, limits).expect("a script"))
        .collect();
    let after_load = resident();
    let mut preview = MatrixPreview::new(16, 16, Channels::Rgb);
    for script in &mut loaded {
        script
            .render(&input(0).frame(), &mut preview)
            .expect("a frame");
    }
    let after_frame = resident();
    println!();
    println!(
        "Resident memory of the process: {before} KiB before, {after_load} KiB with 70 scripts loaded, {after_frame} KiB after 1 frame of each at 16 by 16."
    );
    println!(
        "That is {} KiB for each loaded script, and {} KiB after its first frame.",
        after_load.saturating_sub(before) / 70,
        after_frame.saturating_sub(before) / 70
    );
}
