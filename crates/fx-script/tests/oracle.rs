//! An independent oracle. `oracle/oracle.mjs` is a second host: it runs the same script
//! files in V8 with the same seed, frames and audio values. This test writes the inputs,
//! runs the oracle with `node`, and compares each fact and each cell.
#![allow(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "a test reads the scripts of the fork, starts the oracle and measures time; the crate does not"
)]
mod support;

use std::fmt::Write as _;
use std::path::PathBuf;
use std::process::Command;

use fx_script::{Fault, Kind, Limits, Script};
use matrix_preview::{Cell, Channels, MatrixPreview};
use support::{FRAMES, LAYOUTS, LOST, SEED, Sound, draw, input};

/// A script that tells what its host gave it: each argument of `rgbMap`, the colours, the
/// clock and the next random number. Then it writes into the objects that it got. It also tells the results of the `Math` functions that
/// the scripts of the fork call, and the renders where `HSVUtil.audioStateChanged` of the fork
/// starts its audio state again. It tells all as the value of a property, so the test reads
/// it through the public interface.
const PROBE: &str = r#"var testAlgo;
(function () {
    var algo = {};
    algo.apiVersion = 3;
    algo.name = "Probe";
    algo.usesAudio = true;
    algo.acceptColors = 7;
    algo.seen = "";
    algo.state = {};
    algo.starts = [];
    algo.renders = 0;
    algo.properties = ["name:seen|type:string|display:Seen|write:setSeen|read:getSeen"];
    algo.setSeen = function () {};
    algo.getSeen = function () { return algo.seen; };
    algo.rgbMapStepCount = function () { return 3; };
    algo.rgbMapSetColors = function (colors) { algo.given = colors; algo.givenCalls = (algo.givenCalls || 0) + 1; };
    algo.rgbMapGetColors = function () { return []; };
    algo.rgbMap = function (width, height, colour, step, audio) {
        var x = audio.phase + audio.low, y = audio.mid + 0.1;
        if (HSVUtil.audioStateChanged(algo.state, audio, width, height)) algo.starts.push(algo.renders);
        algo.renders += 1;
        algo.seen = JSON.stringify({
            arguments: arguments.length, width: width, height: height, colour: colour, step: step, audio: audio,
            colors: algo.colors, hasUserColors: algo.hasUserColors, setColors: algo.given, setColorsCalls: algo.givenCalls,
            starts: algo.starts,
            displayWidth: algo.displayWidth, displayHeight: algo.displayHeight,
            now: Date.now(), date: new Date().getTime(), random: Math.random(),
            math: [
                Math.sin(x * 6.3), Math.sin(Date.now() / 1000), Math.cos(audio.phase * Math.PI), Math.cos(y * 40),
                Math.exp(-3 * x), Math.exp(y), Math.pow(y, 2.2), Math.pow(1 - audio.phase, 0.37), Math.pow(audio.high, x),
                Math.atan2(y - 0.5, x - 0.5), Math.log10(y), Math.hypot(x, y)
            ]
        });
        // The fork makes these objects again for each render. A write here must not reach
        // the next render.
        colour.v = 0.25;
        algo.colors[0] = colour;
        algo.colors[1].h = 0.75;
        audio.banks.low.centersHz[0] = -1;
        return new Float32Array(width * height * 3);
    };
    testAlgo = algo;
    return algo;
})();
"#;
const PROBE_LAYOUT: (u16, u16) = (16, 16);
/// The functions of `math` in the probe, in their order.
const PROBE_MATH: [&str; 12] = [
    "sin", "sin", "cos", "cos", "exp", "exp", "pow", "pow", "pow", "atan2", "log10", "hypot",
];

/// A script with its own settings from its defaults, and maybe one change of a property while
/// it plays: before the render of `frame`, the property gets the value. Each run draws each
/// row at the size of the probe, with the frames of all scripts.
struct Row {
    script: &'static str,
    label: &'static str,
    settings: &'static [(&'static str, &'static str)],
    change: Option<(u32, &'static str, &'static str)>,
}

/// The settings that the 2 runs of all scripts do not reach: the transitions Fade and SweepLR
/// of `audiobeatcolors.js`, and Breath of `huesinglecolor.js`, which changes the step count
/// from 1 to 2 in frame 61.
const ROWS: [Row; 3] = [
    Row {
        script: "audiobeatcolors.js",
        label: "Fade",
        settings: &[("presetTransition", "Fade")],
        change: None,
    },
    Row {
        script: "audiobeatcolors.js",
        label: "SweepLR",
        settings: &[("presetTransition", "SweepLR")],
        change: None,
    },
    Row {
        script: "huesinglecolor.js",
        label: "Off, then Breath in frame 61",
        settings: &[],
        change: Some((61, "presetModulation", "Breath")),
    },
];

/// One run of the oracle.
struct Run {
    /// The folder of the files of this run, in the folder of temporary files.
    folder: &'static str,
    /// The seed of the oracle. The Rust host has `SEED`.
    oracle_seed: u32,
    /// Each property gets the last text of its list or its largest number before the first
    /// frame. If not, each property keeps the value of the script.
    last_settings: bool,
    /// Both engines run `oracle/math.js` before the library: the same `Math` in JavaScript.
    same_math: bool,
}

/// How the cells of one script differ between the Rust host and the oracle.
#[derive(Default)]
struct Cells {
    all: u64,
    lit: u64,
    by_one: u64,
    by_more: u64,
    largest: u8,
    /// The layout and the frame of the first cell that differs.
    first: Option<((u16, u16), u32)>,
}

/// What a run found.
struct Found {
    /// The file name and the cells of each script.
    scripts: Vec<(String, Cells)>,
    /// For each value that the probe saw: the place, the value from the Rust host and the
    /// value from the oracle, when they are not equal.
    probe: Vec<[String; 3]>,
}

impl Found {
    fn that_differ(&self) -> Vec<&str> {
        self.scripts
            .iter()
            .filter(|(_, cells)| cells.by_one + cells.by_more > 0)
            .map(|(file, _)| file.as_str())
            .collect()
    }
}

#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "slow in the debug profile: `cargo test --release` runs it"
)]
fn v8_draws_each_cell_of_the_rust_host() {
    let found = compared(&Run {
        folder: "default",
        oracle_seed: SEED,
        last_settings: false,
        same_math: false,
    });
    assert_eq!(
        found.that_differ(),
        Vec::<&str>::new(),
        "scripts with a cell that differs"
    );
    // The C library of the host and V8 round `cos`, `log2` and the other `Math` functions in
    // their own way. Only these values can differ, and only in their last digits.
    let (mut of_host, mut of_math) = (0, [0; PROBE_MATH.len()]);
    for [place, host, oracle] in &found.probe {
        let near = matches!((host.parse::<f64>(), oracle.parse::<f64>()), (Ok(host), Ok(oracle)) if (host - oracle).abs() < 1e-15);
        let sample = place
            .rsplit_once(".math.")
            .and_then(|(_, at)| at.parse::<usize>().ok())
            .filter(|at| *at < PROBE_MATH.len());
        let host_side = place.ends_with(".audio.cosPulse") || place.ends_with(".audio.pitch.midi");
        assert!(
            near && (host_side || sample.is_some()),
            "the oracle saw another value: {place} {host} {oracle}"
        );
        of_host += u32::from(host_side);
        if let Some(at) = sample {
            of_math[at] += 1;
        }
    }
    println!(
        "values that differ in their last digits: {of_host} of the host (cosPulse, pitch.midi) in {FRAMES} frames"
    );
    println!(
        "`Math` results in the script that differ in their last digits, of {FRAMES} for each call:"
    );
    println!("{:?}", PROBE_MATH.iter().zip(of_math).collect::<Vec<_>>());
}

#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "slow in the debug profile: `cargo test --release` runs it"
)]
fn with_other_settings_only_the_math_of_the_engines_changes_a_cell() {
    let found = compared(&Run {
        folder: "last-settings",
        oracle_seed: SEED,
        last_settings: true,
        same_math: false,
    });
    println!(
        "with the `Math` of each engine, scripts with a cell that differs: {:?}",
        found.that_differ()
    );
    let found = compared(&Run {
        folder: "last-settings-same-math",
        oracle_seed: SEED,
        last_settings: true,
        same_math: true,
    });
    assert_eq!(
        found.that_differ(),
        Vec::<&str>::new(),
        "scripts with a cell that differs with the same `Math`"
    );
}

#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "slow in the debug profile: `cargo test --release` runs it"
)]
fn the_comparison_sees_a_host_with_another_seed() {
    let found = compared(&Run {
        folder: "other-seed",
        oracle_seed: SEED + 1,
        last_settings: false,
        same_math: false,
    });
    println!(
        "scripts with a cell that differs: {} {:?}",
        found.that_differ().len(),
        found.that_differ()
    );
    assert!(
        found.that_differ().contains(&"huerandomflash.js"),
        "the comparison does not see another seed"
    );
    assert!(
        found
            .probe
            .iter()
            .any(|[place, ..]| place.ends_with(".random")),
        "the probe does not see another seed"
    );
}

/// Runs the oracle, and compares its facts and its cells with the Rust host.
fn compared(run: &Run) -> Found {
    let home = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    // The files of the oracle go into the folder of temporary files, not into the crate.
    let folder = std::env::temp_dir().join(format!(
        "fx-script-oracle-{}-{}",
        std::process::id(),
        run.folder
    ));
    std::fs::create_dir_all(&folder).expect("the output folder");
    let math = home.join("oracle/math.js");
    let library = match run.same_math {
        true => format!(
            "{}\n{}",
            std::fs::read_to_string(&math).expect("oracle/math.js"),
            support::library()
        ),
        false => support::library(),
    };
    let scripts = support::scripts();
    let loaded = |file: &str, source: &str| -> Script {
        let script = Script::load(&library, source, SEED, Limits::default())
            .and_then(|script| settled(script, run.last_settings));
        script.unwrap_or_else(|fault| panic!("{file}: {fault:?}"))
    };

    let math = if run.same_math {
        quoted(&math.to_string_lossy())
    } else {
        "null".to_owned()
    };
    std::fs::write(
        folder.join("inputs.json"),
        inputs(run, &math, &seen_by_probe(&library)),
    )
    .expect("inputs.json");
    let output = Command::new("node")
        .arg(home.join("oracle/oracle.mjs"))
        .arg(folder.join("inputs.json"))
        .arg(&folder)
        .output();
    let output = output.expect("node runs the oracle");
    print!("{}", String::from_utf8_lossy(&output.stdout));
    assert!(
        output.status.success(),
        "the oracle failed:\n{}",
        String::from_utf8_lossy(&output.stderr)
    );

    let facts = std::fs::read_to_string(folder.join("facts.txt")).expect("facts.txt");
    let lines = |kinds: &[&str]| -> Vec<&str> {
        facts
            .lines()
            .filter(|line| {
                kinds
                    .iter()
                    .any(|kind| line.split('\t').next() == Some(*kind))
            })
            .collect()
    };
    assert_eq!(
        lines(&["fault"]),
        Vec::<&str>::new(),
        "a script has a fault in the oracle"
    );

    // The facts: the name and the properties with their values. The step of each render shows
    // in the cells and in the probe.
    let mut ours = String::new();
    for (file, source) in &scripts {
        let script = loaded(file, source);
        let properties = script.properties();
        writeln!(
            ours,
            "script\t{file}\t{}\t{}\t{}",
            script.name(),
            u8::from(script.uses_audio()),
            properties.len()
        )
        .unwrap();
        for (at, property) in properties.iter().enumerate() {
            let kind = match &property.kind {
                Kind::List(values) => format!("list:{}", values.join(",")),
                Kind::Range { min, max } => format!("range:{min},{max}"),
                Kind::Float {
                    limits: Some((min, max)),
                } => format!("float:{min},{max}"),
                Kind::Float { limits: None } => "float:".to_owned(),
                Kind::Text => "text:".to_owned(),
            };
            writeln!(
                ours,
                "property\t{file}\t{at}\t{}\t{}\t{kind}\t{}",
                property.name, property.display, property.value
            )
            .unwrap();
        }
    }
    let (ours, theirs): (Vec<&str>, Vec<&str>) =
        (ours.lines().collect(), lines(&["script", "property"]));
    let unequal: Vec<String> = ours
        .iter()
        .zip(&theirs)
        .filter(|(ours, theirs)| ours != theirs)
        .map(|pair| format!("{pair:?}"))
        .collect();
    println!(
        "facts (name, properties, values): {} of the Rust host, {} of the oracle, {} not equal",
        ours.len(),
        theirs.len(),
        unequal.len()
    );
    assert!(
        ours.len() == theirs.len() && unequal.is_empty(),
        "facts that are not equal:\n{}",
        unequal.join("\n")
    );

    // The cells.
    let pixels = std::fs::read(folder.join("pixels.bin")).expect("pixels.bin");
    let mut theirs = pixels.as_chunks::<3>().0.iter();
    let mut found = Found {
        scripts: Vec::new(),
        probe: Vec::new(),
    };
    let mut total = Cells::default();
    println!(
        "{:<26}{:>9}{:>9}{:>9}{:>8}{:>8}{:>9}  first cell that differs",
        "script", "cells", "lit", "equal", "by 1", "more", "largest"
    );
    for (file, source) in &scripts {
        let mut cells = Cells::default();
        for layout in LAYOUTS {
            let ours = draw(&mut loaded(file, source), layout, Channels::Rgb, FRAMES)
                .unwrap_or_else(|fault| panic!("{file}: {fault:?}"));
            tally(&mut cells, layout, &ours, &mut theirs);
        }
        let equal = cells.all - cells.by_one - cells.by_more;
        let first = cells
            .first
            .map_or(String::new(), |((columns, rows), frame)| {
                format!("{columns} by {rows}, frame {frame}")
            });
        println!(
            "{file:<26}{:>9}{:>9}{equal:>9}{:>8}{:>8}{:>9}  {first}",
            cells.all, cells.lit, cells.by_one, cells.by_more, cells.largest
        );
        total.all += cells.all;
        total.lit += cells.lit;
        total.by_one += cells.by_one;
        total.by_more += cells.by_more;
        total.largest = total.largest.max(cells.largest);
        found.scripts.push((file.clone(), cells));
    }
    assert_eq!(
        theirs.count(),
        0,
        "the oracle wrote more cells than the Rust host drew"
    );

    // The rows of settings, at the size of the probe.
    let row_pixels = std::fs::read(folder.join("rows.bin")).expect("rows.bin");
    let mut theirs = row_pixels.as_chunks::<3>().0.iter();
    let in_frame = usize::from(PROBE_LAYOUT.0) * usize::from(PROBE_LAYOUT.1);
    let counts = lines(&["row-steps"]);
    for (at, row) in ROWS.iter().enumerate() {
        let source = &scripts
            .iter()
            .find(|(file, _)| file == row.script)
            .unwrap_or_else(|| panic!("{}: no such script", row.script))
            .1;
        let what = format!("{} {}", row.script, row.label);
        let mut script = Script::load(&library, source, SEED, Limits::default())
            .unwrap_or_else(|fault| panic!("{what}: {fault:?}"));
        for (name, value) in row.settings {
            script
                .set(name, value)
                .unwrap_or_else(|fault| panic!("{what}: {fault:?}"));
        }
        let mut preview = MatrixPreview::new(PROBE_LAYOUT.0, PROBE_LAYOUT.1, Channels::Rgb);
        let mut ours = Vec::with_capacity(in_frame * FRAMES as usize);
        for index in 0..FRAMES {
            if let Some((frame, name, value)) = row.change
                && frame == index
            {
                script
                    .set(name, value)
                    .unwrap_or_else(|fault| panic!("{what}: {fault:?}"));
            }
            script
                .render(&input(index).frame(), &mut preview)
                .unwrap_or_else(|fault| panic!("{what}: {fault:?}"));
            ours.extend_from_slice(preview.cells());
        }
        let mut cells = Cells::default();
        tally(&mut cells, PROBE_LAYOUT, &ours, &mut theirs);
        // The step counts of the oracle: at the start, and after the change.
        let steps: Vec<&str> = counts
            .iter()
            .filter(|line| line.split('\t').nth(1) == Some(&at.to_string()))
            .map(|line| line.rsplit('\t').next().unwrap_or_default())
            .collect();
        if let Some((frame, ..)) = row.change {
            let start = (frame as usize) * in_frame;
            let at_change = ours[start..start + in_frame]
                .iter()
                .zip(&row_pixels.as_chunks::<3>().0[at * in_frame * FRAMES as usize + start..])
                .filter(|(host, oracle)| [host.r, host.g, host.b] != **oracle)
                .count();
            println!(
                "{} {}: step counts of the oracle {steps:?}; frame {frame}, the first at the new count: {in_frame} cells, {at_change} differ",
                row.script, row.label
            );
            assert!(
                steps.len() == 2 && steps[0] != steps[1],
                "{} {}: the change gives no new step count: {steps:?}",
                row.script,
                row.label
            );
        }
        let name = format!("{} {}", row.script, row.label);
        println!(
            "{name}: {} cells, {} lit, {} differ by 1, {} differ by more",
            cells.all, cells.lit, cells.by_one, cells.by_more
        );
        found.scripts.push((name, cells));
    }
    assert_eq!(
        theirs.count(),
        0,
        "the oracle wrote more cells of the rows than the Rust host drew"
    );
    assert_eq!(
        total.all * 3,
        pixels.len() as u64,
        "the oracle wrote fewer cells than the Rust host drew"
    );
    println!(
        "total ({}): {} cells, {} lit, {} equal, {} differ by 1, {} differ by more, largest {}; scripts with a cell that differs: {} of {}",
        run.folder,
        total.all,
        total.lit,
        total.all - total.by_one - total.by_more,
        total.by_one,
        total.by_more,
        total.largest,
        found.that_differ().len(),
        found.scripts.len()
    );

    for line in lines(&["seen"]) {
        let parts: Vec<&str> = line.split('\t').collect();
        println!(
            "probe: {} frames, {} values of the Rust host compared, {} differ",
            parts[1], parts[2], parts[3]
        );
    }
    for line in lines(&["seen-different"]) {
        let mut parts = line.split('\t').skip(1).map(str::to_owned);
        found.probe.push([
            parts.next().unwrap_or_default(),
            parts.next().unwrap_or_default(),
            parts.next().unwrap_or_default(),
        ]);
    }
    for [place, host, oracle] in found.probe.iter().take(8) {
        println!("probe: {place}: Rust host {host}, oracle {oracle}");
    }
    std::fs::remove_dir_all(&folder).expect("the files of the oracle go");
    found
}

/// Adds the cells of one layout to `cells`: the cells of the Rust host against the next cells
/// of the oracle.
fn tally<'a>(
    cells: &mut Cells,
    layout: (u16, u16),
    ours: &[Cell],
    theirs: &mut impl Iterator<Item = &'a [u8; 3]>,
) {
    let in_frame = usize::from(layout.0) * usize::from(layout.1);
    for (at, (host, oracle)) in ours.iter().zip(theirs).enumerate() {
        let apart = [
            host.r.abs_diff(oracle[0]),
            host.g.abs_diff(oracle[1]),
            host.b.abs_diff(oracle[2]),
        ]
        .into_iter()
        .max()
        .unwrap_or(0);
        cells.all += 1;
        cells.lit += u64::from(*host != Cell::default());
        cells.by_one += u64::from(apart == 1);
        cells.by_more += u64::from(apart > 1);
        cells.largest = cells.largest.max(apart);
        if apart > 0 && cells.first.is_none() {
            cells.first = Some((layout, (at / in_frame) as u32));
        }
    }
}

/// Gives each property of a script the last text of its list or its largest number.
fn settled(mut script: Script, last_settings: bool) -> Result<Script, Fault> {
    if !last_settings {
        return Ok(script);
    }
    let wanted: Vec<(String, String)> = script
        .properties()
        .iter()
        .filter_map(|property| {
            let value = match &property.kind {
                Kind::List(values) => values.last()?.clone(),
                Kind::Range { max, .. } => max.to_string(),
                Kind::Float {
                    limits: Some((_, max)),
                } => max.to_string(),
                Kind::Float { limits: None } | Kind::Text => return None,
            };
            Some((property.name.clone(), value))
        })
        .collect();
    for (name, value) in &wanted {
        script.set(name, value)?;
    }
    Ok(script)
}

/// What the probe script saw in each frame from the Rust host, as JSON text.
fn seen_by_probe(library: &str) -> Vec<String> {
    let mut script =
        Script::load(library, PROBE, SEED, Limits::default()).expect("the probe loads");
    let mut preview = MatrixPreview::new(PROBE_LAYOUT.0, PROBE_LAYOUT.1, Channels::Rgb);
    let mut seen = Vec::new();
    for index in 0..FRAMES {
        script
            .render(&input(index).frame(), &mut preview)
            .expect("the probe draws");
        script.set("seen", "").expect("the probe tells");
        seen.push(script.properties()[0].value.clone());
    }
    // A script that calls `HSVUtil.audioStateChanged` starts again at its first render, at the
    // first frame with sound (frame 3), and at the first frame with sound after the lost input.
    // It keeps its state over the stale input.
    assert_eq!(
        starts(seen.last().expect("the probe saw frames")),
        [0, 3, LOST.end],
        "the renders where the probe starts its audio state again"
    );
    seen
}

/// The renders where the probe started its audio state again, from the last text that it told.
fn starts(seen: &str) -> Vec<u32> {
    let (_, rest) = seen
        .split_once(r#""starts":["#)
        .expect("the probe tells its starts");
    let (list, _) = rest.split_once(']').expect("the list of starts ends");
    list.split(',')
        .filter(|one| !one.is_empty())
        .map(|one| one.parse().expect("a render"))
        .collect()
}

/// The inputs of the oracle as JSON: the frames that `support::input` gives, and what the
/// probe saw from the Rust host. The audio of a frame is its values, "stale" or `null` for a
/// lost input.
fn inputs(run: &Run, math: &str, seen: &[String]) -> String {
    let list = |parts: Vec<String>| format!("[{}]", parts.join(","));
    let levels = |values: &[f32]| {
        list(
            values
                .iter()
                .map(|value| f64::from(*value).to_string())
                .collect(),
        )
    };
    let powers = |powers: &audio::Powers| {
        let [beat, bass, low, mid, high] = [
            powers.beat,
            powers.bass,
            powers.low,
            powers.mid,
            powers.high,
        ]
        .map(f64::from);
        format!(r#"{{"beat":{beat},"bass":{bass},"low":{low},"mid":{mid},"high":{high}}}"#)
    };
    let frames = (0..FRAMES).map(|index| {
        let input = input(index);
        let colours = list(input.colours.iter().map(|cell| format!("[{},{},{}]", cell.r, cell.g, cell.b)).collect());
        let audio = match &input.audio {
            Sound::Lost => "null".to_owned(),
            Sound::Stale => quoted("stale"),
            Sound::Heard(heard) => {
                let banks = heard.banks.iter().map(|bank| {
                    let count = audio::BANDS;
                    format!(
                        r#"{{"count":{count},"min_hz":{},"max_hz":{},"centres_hz":{},"processed":{},"novelty":{}}}"#,
                        f64::from(bank.min_hz),
                        f64::from(bank.max_hz),
                        levels(&bank.centres_hz[..count]),
                        levels(&bank.processed[..count]),
                        levels(&bank.novelty[..count])
                    )
                });
                format!(
                    r#"{{"block":{},"gate_open":{},"volume":{{"raw_rms":{},"rms_db":{},"peak_db":{},"normalised":{}}},"powers":{},"powers_raw":{},"banks":{},"onset_level":{},"events":{{"onset":{},"beat":{},"kick":{}}},"pitch":{{"hz":{},"confidence":{}}}}}"#,
                    heard.block,
                    heard.gate_open,
                    f64::from(heard.volume.raw_rms),
                    f64::from(heard.volume.rms_db),
                    f64::from(heard.volume.peak_db),
                    f64::from(heard.volume.normalised),
                    powers(&heard.powers),
                    powers(&heard.powers_raw),
                    list(banks.collect()),
                    f64::from(heard.onset_level),
                    heard.events.onset,
                    heard.events.beat,
                    heard.events.kick,
                    f64::from(heard.pitch.hz),
                    f64::from(heard.pitch.confidence)
                )
            }
        };
        format!(
            r#"{{"time_ns":{},"beat":{},"elapsed":{},"bpm":{},"colours":{colours},"audio":{audio}}}"#,
            input.time.as_nanos(),
            input.beat,
            input.elapsed,
            input.bpm.map_or("null".to_owned(), |bpm| f64::from(bpm).to_string())
        )
    });
    format!(
        r#"{{"scripts_dir":{},"library":{},"math":{math},"seed":{},"settings":"{}","layouts":{},"frames":{},"rows":{},"probe":{{"source":{},"layout":[{},{}],"host_seen":{}}}}}"#,
        quoted(&support::fork_scripts()),
        quoted(support::LIBRARY),
        run.oracle_seed,
        if run.last_settings { "last" } else { "default" },
        list(
            LAYOUTS
                .iter()
                .map(|(columns, rows)| format!("[{columns},{rows}]"))
                .collect()
        ),
        list(frames.collect()),
        list(ROWS.iter().map(row_json).collect()),
        quoted(PROBE),
        PROBE_LAYOUT.0,
        PROBE_LAYOUT.1,
        list(seen.iter().map(|text| quoted(text)).collect())
    )
}

/// A row of settings as JSON.
fn row_json(row: &Row) -> String {
    let settings: Vec<String> = row
        .settings
        .iter()
        .map(|(name, value)| format!("[{},{}]", quoted(name), quoted(value)))
        .collect();
    let change = row
        .change
        .map_or("null".to_owned(), |(frame, name, value)| {
            format!(
                r#"{{"frame":{frame},"name":{},"value":{}}}"#,
                quoted(name),
                quoted(value)
            )
        });
    format!(
        r#"{{"script":{},"settings":[{}],"change":{change}}}"#,
        quoted(row.script),
        settings.join(",")
    )
}

/// A text as a JSON string.
fn quoted(text: &str) -> String {
    let mut quoted = String::from('"');
    for letter in text.chars() {
        match letter {
            '"' => quoted.push_str("\\\""),
            '\\' => quoted.push_str("\\\\"),
            letter if u32::from(letter) < 0x20 => {
                write!(quoted, "\\u{:04x}", u32::from(letter)).unwrap()
            }
            letter => quoted.push(letter),
        }
    }
    quoted.push('"');
    quoted
}
