//! The 70 scripts of the fork run with no change: each layout, RGB and RGBW, and 2 runs
//! are equal.
#![allow(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "a test reads the scripts of the fork, starts the oracle and measures time; the crate does not"
)]
mod support;

use core::time::Duration;
use std::{sync::mpsc, thread};

use fx_script::{AudioInput, Frame, Limits, Script};
use matrix_preview::{Cell, Channels, MatrixPreview};
use support::{FRAMES, LAYOUTS, SEED, drawn};

#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "slow in the debug profile: `cargo test --release` runs it"
)]
fn each_script_of_the_fork_draws_each_layout_in_rgb_and_rgbw() {
    let library = support::library();
    let scripts = support::scripts();
    let (mut faults, mut dark, mut renders) = (Vec::new(), Vec::new(), 0);
    for (file, source) in &scripts {
        for layout in LAYOUTS {
            let run = |channels| drawn(&library, source, SEED, layout, channels, FRAMES);
            match (run(Channels::Rgb), run(Channels::Rgbw)) {
                (Ok(rgb), Ok(rgbw)) => {
                    renders += 2 * FRAMES;
                    assert_eq!(
                        rgbw, rgb,
                        "{file} at {layout:?}: an RGBW matrix gets the RGB cells"
                    );
                    if rgb.iter().all(|cell| *cell == Cell::default()) {
                        dark.push(format!("{file} at {layout:?}"));
                    }
                }
                (rgb, rgbw) => faults.push(format!(
                    "{file} at {layout:?}: RGB {:?}, RGBW {:?}",
                    rgb.err(),
                    rgbw.err()
                )),
            }
        }
    }
    println!(
        "scripts: {}, layouts: {}, renders with no fault: {renders}",
        scripts.len(),
        LAYOUTS.len()
    );
    println!("dark in all {FRAMES} frames: {dark:?}");
    assert_eq!(scripts.len(), 70, "the fork has 70 FX scripts");
    assert!(
        faults.is_empty(),
        "scripts with a fault:\n{}",
        faults.join("\n")
    );
    assert!(
        !dark.iter().any(|name| name.contains("(16, 16)")),
        "a script is dark at 16 by 16: {dark:?}"
    );
}

/// A script draws the same pictures when 2 other threads draw them in turn, and the last thread ends it.
#[test]
fn a_script_draws_the_same_on_2_threads_in_turn() {
    const TURNS: u32 = 30;
    let library = support::library();
    // colours, sound with bands, and random numbers
    for file in ["audioplasma.js", "audiobandsmatrix.js", "huerandomflash.js"] {
        let source = support::text(file);
        let load = || Script::load(&library, &source, SEED, Limits::default()).expect(file);
        let preview = || MatrixPreview::new(16, 16, Channels::Rgb);
        let next = |script: &mut Script, preview: &mut MatrixPreview, frame| {
            (script.render(&support::input(frame).frame(), preview)).expect(file);
            preview.cells().to_vec()
        };
        let (mut script, mut canvas) = (load(), preview());
        let own: Vec<_> = (0..FRAMES)
            .map(|frame| next(&mut script, &mut canvas, frame))
            .collect();
        assert!(own.iter().any(|picture| *picture != own[0]), "{file} moves");

        let (to_other, others) = mpsc::channel();
        let (to_first, firsts) = mpsc::channel();
        to_first.send((load(), preview(), Vec::new())).unwrap();
        let draw = |mine: mpsc::Receiver<(Script, MatrixPreview, Vec<_>)>, to: mpsc::Sender<_>| {
            for (mut script, mut canvas, mut drawn) in mine {
                let from = u32::try_from(drawn.len()).unwrap();
                if from == FRAMES {
                    return Some(drawn);
                }
                drawn.extend((from..from + TURNS).map(|at| next(&mut script, &mut canvas, at)));
                to.send((script, canvas, drawn)).unwrap();
            }
            None
        };
        let turns = thread::scope(|threads| {
            let other = threads.spawn(|| draw(others, to_first));
            let first = threads.spawn(|| draw(firsts, to_other));
            [first.join().unwrap(), other.join().unwrap()]
        });
        assert!(turns.into_iter().flatten().next() == Some(own), "{file}");
    }
}

#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "slow in the debug profile: `cargo test --release` runs it"
)]
fn two_runs_with_one_seed_are_equal_and_another_seed_changes_a_script_that_uses_random() {
    let library = support::library();
    let (mut random, mut changed) = (Vec::new(), Vec::new());
    // A script that is not of the fork: it draws with each way to a clock that a script can
    // try. The engine `Date` behind the host `Date` gives the clock of the machine.
    let clock = (
        "a probe of the clock".to_owned(),
        r#"var testAlgo;
(function () {
    var algo = { apiVersion: 1, name: "Clock" };
    var tried = [
        function () { return Object.getPrototypeOf(Date).now(); },
        function () { return Object.getPrototypeOf(Date.prototype).constructor.now(); },
        function () { return new (Object.getPrototypeOf(Date.prototype).constructor)().getTime(); },
        function () { return new (new Date().constructor)().getTime(); },
        function () { return Date.parse(Date()); }
    ];
    algo.rgbMapStepCount = function () { return 1; };
    algo.rgbMap = function (width, height) {
        var map = new Float32Array(width * height * 3);
        for (var at = 0; at < map.length; at++) {
            var time = 0;
            try { time = tried[at % tried.length](); } catch (error) {}
            map[at] = (time % 1000) / 1000;
        }
        return map;
    };
    testAlgo = algo;
    return algo;
})();"#
            .to_owned(),
    );
    for (file, source) in support::scripts().into_iter().chain([clock]) {
        let run = |seed| {
            drawn(&library, &source, seed, LAYOUTS[0], Channels::Rgb, FRAMES)
                .unwrap_or_else(|fault| panic!("{file}: {fault:?}"))
        };
        let first = run(SEED);
        assert!(
            first == run(SEED),
            "{file}: 2 runs with the same seed and frames are not equal"
        );
        if source.contains("Math.random") {
            random.push(file.clone());
        }
        if first != run(SEED + 1) {
            changed.push(file);
        }
    }
    println!(
        "scripts that call Math.random in their own text: {} {random:?}",
        random.len()
    );
    println!(
        "scripts that another seed changes: {} {changed:?}",
        changed.len()
    );
    assert!(!changed.is_empty(), "another seed changes no script");
    assert!(
        changed.contains(&"huerandomflash.js".to_owned()),
        "huerandomflash.js draws at random: {changed:?}"
    );
}

/// The host fires each beat and each bar 1 time, from the grid of the desk. A script tells
/// what it got as the value of a property, so the test reads it through the public
/// interface.
#[test]
fn the_host_fires_each_beat_and_each_bar_one_time() {
    let probe = r#"var testAlgo;
(function () {
    var algo = { apiVersion: 3, name: "Beat", usesAudio: true, acceptColors: 0, seen: "" };
    algo.properties = ["name:seen|type:string|display:Seen|write:setSeen|read:getSeen"];
    algo.setSeen = function () {};
    algo.getSeen = function () { return algo.seen; };
    algo.rgbMapStepCount = function () { return 1; };
    algo.rgbMapSetColors = function () {};
    algo.rgbMap = function (width, height, colour, step, audio) {
        var d = audio.events.delta;
        algo.seen = [d.beat, d.bar, audio.beatFired, audio.downbeat, audio.dt, audio.phase].join(" ");
        return new Float32Array(width * height * 3);
    };
    testAlgo = algo;
    return algo;
})();"#;
    let tempo = Some(120.0);
    // The grid, the count for motion and the tempo of each frame, and what the script gets:
    // the beats and the bars that fire, `beatFired`, `downbeat`, `dt` and `phase`. The frames
    // are 0.5 seconds apart.
    let cases: [(&str, f64, f64, Option<f32>, &str); 13] = [
        (
            "the first frame fires nothing",
            0.5,
            0.0,
            tempo,
            "0 0 false false 0 0.5",
        ),
        (
            "the grid passes beat 1",
            1.0,
            0.25,
            tempo,
            "1 0 true false 0.25 0",
        ),
        (
            "a tap moves the grid a little back",
            0.75,
            0.5,
            tempo,
            "0 0 false false 0.25 0.75",
        ),
        (
            "beat 1 fires only 1 time",
            1.25,
            0.75,
            tempo,
            "0 0 false false 0.25 0.25",
        ),
        (
            "the grid passes beat 2",
            2.0,
            1.0,
            tempo,
            "1 0 true false 0.25 0",
        ),
        (
            "a step back of more than 1 beat starts the count again",
            0.5,
            1.25,
            tempo,
            "0 0 false false 0.25 0.5",
        ),
        (
            "the grid passes beat 1 after the new start",
            1.25,
            1.5,
            tempo,
            "1 0 true false 0.25 0.25",
        ),
        (
            "3 beats and a bar line pass in 1 frame",
            4.0,
            1.75,
            tempo,
            "3 1 true true 0.25 0",
        ),
        (
            "the grid goes back over the bar line",
            3.5,
            2.0,
            tempo,
            "0 0 false false 0.25 0.5",
        ),
        (
            "the bar line fires only 1 time",
            4.5,
            2.25,
            tempo,
            "0 0 false false 0.25 0.5",
        ),
        (
            "a grid that is not finite counts as 0: a step back of more than 1 bar",
            f64::NAN,
            2.5,
            tempo,
            "0 0 false false 0.25 0",
        ),
        (
            "a count for motion that is not finite counts as 0, and dt is not below 0",
            4.0,
            f64::INFINITY,
            tempo,
            "4 1 true true 0 0",
        ),
        (
            "with no tempo, dt is the difference of the count for motion",
            4.25,
            0.5,
            None,
            "0 0 false false 0.5 0.25",
        ),
    ];
    let mut script = Script::load("", probe, SEED, Limits::default()).expect("the probe loads");
    let mut preview = MatrixPreview::new(2, 1, Channels::Rgb);
    for (index, (name, beat, elapsed, bpm, expected)) in cases.into_iter().enumerate() {
        let frame = Frame {
            time: Duration::from_millis(500 * index as u64),
            beat,
            elapsed,
            bpm,
            colours: &[],
            audio: AudioInput::Lost,
        };
        script
            .render(&frame, &mut preview)
            .expect("the probe draws");
        script.set("seen", "").expect("the probe tells");
        assert_eq!(
            script.properties()[0].value,
            expected,
            "frame {index}: {name}"
        );
    }
}

/// The crate counts the step: 1 step for each whole beat of `elapsed`, in a loop of the step
/// count of the script. The script tells its step and `audio.dt` as the value of a property.
/// A value of `elapsed` below 0 or not finite counts as 0 for both: from -1.5 to NaN,
/// `audio.dt` is 0.
#[test]
fn the_step_is_the_whole_beats_of_elapsed_in_a_loop_of_the_step_count() {
    let probe = r#"var testAlgo;
(function () {
    var algo = { apiVersion: 3, name: "Step", usesAudio: true, acceptColors: 0, seen: "", steps: "3" };
    algo.properties = [
        "name:seen|type:string|display:Seen|write:setSeen|read:getSeen",
        "name:steps|type:string|display:Steps|write:setSteps|read:getSteps"
    ];
    algo.setSeen = function () {};
    algo.getSeen = function () { var seen = algo.seen; algo.seen = ""; return seen; };
    algo.setSteps = function (steps) { algo.steps = steps; };
    algo.getSteps = function () { return algo.steps; };
    algo.rgbMapStepCount = function (width) { return algo.steps === "width" ? width : Number(algo.steps); };
    algo.rgbMapSetColors = function () {};
    algo.rgbMap = function (width, height, colour, step, audio) {
        var seen = String(step) + "/" + String(audio.dt);
        algo.seen = algo.seen === "" ? seen : algo.seen + " " + seen;
        return new Float32Array(width * height * 3);
    };
    testAlgo = algo;
    return algo;
})();"#;
    let elapsed = [0.0, 0.99, 1.0, 2.5, 3.0, 7.2, -1.5, f64::NAN];
    // `audio.dt` at each value of `elapsed`: the difference to the value before, from 0.
    let dt = [0.0, 0.99, 0.01, 1.5, 0.5, 4.2, 0.0, 0.0];
    // The step count of the script, the columns of the preview at each render, whether the
    // test calls `set` after each render, and the step at each value of `elapsed`. With no
    // `set`, the count stays between renders, and the probe tells all steps at the end. The
    // count "width" is the columns of the preview.
    let cases = [
        ("3", [2; 8], true, [0, 0, 1, 2, 0, 1, 0, 0]),
        ("0", [2; 8], true, [0; 8]),
        (
            "width",
            [2, 2, 2, 2, 3, 3, 3, 3],
            false,
            [0, 0, 1, 0, 0, 1, 0, 0],
        ),
    ];
    let mut script = Script::load("", probe, SEED, Limits::default()).expect("the probe loads");
    for (count, columns, set, expected) in cases {
        script
            .set("steps", count)
            .expect("the probe takes a step count");
        let mut seen = Vec::new();
        for (elapsed, columns) in elapsed.iter().zip(columns) {
            let frame = Frame {
                time: Duration::ZERO,
                beat: 0.0,
                elapsed: *elapsed,
                bpm: Some(120.0),
                colours: &[],
                audio: AudioInput::Lost,
            };
            let mut preview = MatrixPreview::new(columns, 1, Channels::Rgb);
            script
                .render(&frame, &mut preview)
                .expect("the probe draws");
            if set {
                script.set("seen", "").expect("the probe tells");
                seen.push(script.properties()[0].value.clone());
            }
        }
        if !set {
            script.set("seen", "").expect("the probe tells");
            seen = script.properties()[0]
                .value
                .split(' ')
                .map(str::to_owned)
                .collect();
        }
        let (seen, seen_dt): (Vec<u32>, Vec<f64>) = seen
            .iter()
            .map(|seen| {
                let (step, dt) = seen.split_once('/').expect("a step and a dt");
                (
                    step.parse::<u32>().expect("a step"),
                    dt.parse::<f64>().expect("a dt"),
                )
            })
            .unzip();
        println!(
            "{count} steps, columns {columns:?}, elapsed {elapsed:?}: steps {seen:?}, audio.dt {seen_dt:?}"
        );
        assert_eq!(seen, expected, "{count} steps");
        assert!(
            seen_dt
                .iter()
                .zip(dt)
                .all(|(seen, dt)| (seen - dt).abs() < 1e-9),
            "{count} steps: audio.dt {seen_dt:?}"
        );
    }
}

/// A wall of LEDs is 1 fixture or many: the limits of a script grow with its cells.
#[test]
fn each_script_draws_a_wall_of_40_000_cells() {
    let library = support::library();
    for (file, source) in support::scripts() {
        let wall = drawn(&library, &source, SEED, (200, 200), Channels::Rgb, 2);
        assert_eq!(wall.map(|cells| cells.len()), Ok(2 * 40_000), "{file}");
    }
}
