//! Each frame of each FX script is the frame of the QLC+ fork of the owner. The scripts in
//! `CHANGED` are different on purpose: each of their frames is the frame in `reference/desk.json`.
//!
//! After a change of a script on purpose, put it in `CHANGED` and store the frames of the desk:
//! `STORE_FRAMES=1 cargo test -p fx-script --test fork`.
//!
//! `reference/fork.json` is the answer of the fork: the inputs of 384 frames (1 bar of music,
//! 2 beats that rise with no kick, 2 beats of silence, then 1 louder bar), the settings and the
//! place of each script on a group of 16 by 9 cells, and 2 checksums for each frame: `drawn`,
//! the map of the script, and `placed`, the map after the rotation, the mirror and the beat
//! change. `oracle/fork-export.patch` makes it again, with the frames as
//! `harness/out/fx-fork/<script>.rgb`.
//!
//! For each script that differs from the fork by error, a test writes a film strip in motion to
//! `harness/out/fx-compare/<test>/`: the fork, Bossylights and the cells that differ.
//!
//! The test with the WLED simulator sends the same frames through the DDP output, and reads
//! the pixels that the simulator shows. It is a command of its own:
//! `WLED_SIMULATOR=<the folder of its source> cargo test -p fx-script --test fork -- --ignored`.
//! `examples/wled.rs` shows them in motion in the window of the simulator.
#![allow(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "a test reads the scripts and the answer of the fork; the crate does not"
)]
#[path = "support/fork.rs"]
mod fork;
mod support;
#[path = "support/wled.rs"]
mod wled;

use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;

use fork::{
    CELLS, Drawn, FRAMES, GROUP, checksum, checksums, drawn, inputs, list, number, place,
    reference, repository, word,
};
use matrix_preview::{Cell, Channels, MatrixPreview};
use serde_json::{Value, json};
use wled::Simulator;

/// The scripts that differ from the fork on purpose: the file, and the card with the reason.
const CHANGED: [(&str, &str); 23] = [
    (
        "audioaurora.js",
        "t343: with loud music the peaks on a panel are full",
    ),
    (
        "audiobands.js",
        "t251: 1 fixture and 1 row show the level, and a held tone stays",
    ),
    (
        "audiobandsmatrix.js",
        "t251: 1 fixture and 1 row show the level",
    ),
    (
        "audiobarcode.js",
        "t251: a line has half of the brightness or more",
    ),
    (
        "audiobasslaser.js",
        "t251, t316: the beams follow the bass and cross a panel with no gaps",
    ),
    (
        "audiobeatcolors.js",
        "t251: Downbeat Boost stays for the complete first beat",
    ),
    ("audiobladepower.js", "t251: 1 fixture shows the bass"),
    (
        "audiobleep.js",
        "t251, t259: other start values, and 1 row shows the level",
    ),
    (
        "audioequalizer.js",
        "t251: 5 bars from low to high, and 1 fixture shows the level",
    ),
    (
        "audiofireworks.js",
        "t251, t316: the brightness follows the sound, larger particles",
    ),
    ("audioflame.js", "t251: more particles on a larger panel"),
    (
        "audiogameoflife.js",
        "t251, t316: cells that stay alive get dark, and 1 fixture works",
    ),
    (
        "audioglitch.js",
        "t251: the pattern is visible with full colours",
    ),
    (
        "audiohierarchy.js",
        "t259: higher thresholds, so that the mids and the highs show",
    ),
    (
        "audiomeltsparkle.js",
        "t251, t316: longer sparkles, and the lines follow the bass and the mids",
    ),
    (
        "audiopower.js",
        "t251: 5 parts from low to high, and 1 fixture shows the level",
    ),
    (
        "audiopuddles.js",
        "t316: the light behind a ring fades slowly",
    ),
    (
        "audioreactor.js",
        "t251: the spectrum stays visible in a flash",
    ),
    (
        "audioshot.js",
        "t251: the shots follow the loudness and grow with the panel",
    ),
    (
        "audiospectralblocks.js",
        "t251: brighter blocks, and a held tone stays",
    ),
    (
        "audiovumeter.js",
        "t251: a scale of 30 dB, and 1 fixture shows the level",
    ),
    (
        "audiowater.js",
        "t251: short rows show waves, and a silent band erases no drop",
    ),
    (
        "audiowaterfall.js",
        "t251: dark in silence, and a held tone stays",
    ),
];

/// The bars with music: the first one and the drop.
const MUSIC: [core::ops::Range<usize>; 2] = [0..128, 256..384];

/// The frames move in each bar with music: 2 changes or more, and 1 frame or more with light.
fn moves(frames: &[&str]) -> bool {
    let black = checksum(&[Cell::default(); CELLS]);
    MUSIC.iter().all(|bar| {
        let bar = &frames[bar.clone()];
        bar.windows(2).filter(|pair| pair[0] != pair[1]).count() >= 2
            && bar.iter().any(|frame| *frame != black)
    })
}

/// Where the frames of Bossylights are not the frames of `script`, which come from `origin`.
fn differences(script: &Value, origin: &str, host: &Drawn) -> Vec<String> {
    let file = word(&script["file"]);
    if let Some(fault) = &host.fault {
        let frame = host.drawn.len() / CELLS;
        return vec![format!("{file}: fault at frame {frame}: {fault}")];
    }
    [("drawn", &host.drawn), ("placed", &host.placed)]
        .into_iter()
        .filter_map(|(which, cells)| {
            let differ: Vec<usize> = checksums(&script[which])
                .iter()
                .zip(cells.chunks(CELLS))
                .enumerate()
                .filter(|(_, (expected, cells))| **expected != checksum(cells))
                .map(|(frame, _)| frame)
                .collect();
            let first = differ.first()?;
            Some(format!(
                "{file}: {which} differs from {origin} first at frame {first}, {} of {FRAMES} frames",
                differ.len()
            ))
        })
        .collect()
}

/// The columns of the film strip: the fork, a gap, Bossylights, a gap, the difference.
const STRIP: u16 = 3 * GROUP.0 + 2;
const GAP: Cell = Cell::rgb(40, 40, 48);

/// The film strip of 1 script: each frame below the last one. `fork` is the file `.rgb` of the
/// export: for each frame the 3 bytes of each drawn cell, then of each placed cell.
fn strip(fork: &[u8], placed: &[Cell]) -> Vec<u8> {
    let rows = usize::from(GROUP.1);
    let mut strip = MatrixPreview::new(STRIP, (FRAMES * rows) as u16, Channels::Rgb);
    strip.cells_mut().fill(GAP);
    let black = [Cell::default(); CELLS];
    for (frame, bytes) in fork.chunks(2 * 3 * CELLS).take(FRAMES).enumerate() {
        let fork: Vec<Cell> = bytes[3 * CELLS..]
            .chunks(3)
            .map(|rgb| Cell::rgb(rgb[0], rgb[1], rgb[2]))
            .collect();
        // After a fault Bossylights has no frame: it shows as black, and each cell differs.
        let ours = placed.chunks(CELLS).nth(frame);
        let differs: Vec<Cell> = (0..CELLS)
            .map(|at| match ours {
                Some(ours) if ours[at] == fork[at] => Cell::default(),
                _ => Cell::rgb(255, 255, 255),
            })
            .collect();
        let top = frame * rows;
        place(&mut strip, 0, top, &fork);
        place(&mut strip, GROUP.0 + 1, top, ours.unwrap_or(&black));
        place(&mut strip, 2 * (GROUP.0 + 1), top, &differs);
    }
    strip.png(1)
}

/// The page of the scripts that differ: `index.html` and 1 film strip for each script, which
/// CSS moves. It replaces the page of the last run. `heading` says what the page is for.
fn page(test: &str, heading: &str, differing: &[(&str, Vec<String>, Vec<Cell>)]) {
    let out = repository("harness/out/fx-compare").join(test);
    let _ = std::fs::remove_dir_all(&out);
    if differing.is_empty() {
        return;
    }
    let frames = repository("harness/out/fx-fork");
    let mut figures = String::new();
    for (file, faults, placed) in differing {
        let name = file.trim_end_matches(".js");
        let Ok(fork) = std::fs::read(frames.join(format!("{name}.rgb"))) else {
            println!(
                "No page: {} has no frames of the fork. In the fork, apply crates/fx-script/oracle/fork-export.patch, \
                 build huematrix_test, then run: HUE_EXPORT={} QT_QPA_PLATFORM=offscreen ./huematrix_test exportHueScripts",
                frames.display(),
                frames.display()
            );
            return;
        };
        std::fs::create_dir_all(&out).expect("the folder of the page");
        std::fs::write(out.join(format!("{name}.png")), strip(&fork, placed))
            .expect("a film strip");
        let faults = faults.join("<br>").replace("<fault", "&lt;fault");
        writeln!(figures, r#"<figure><div style="background-image: url({name}.png)"></div><figcaption>{faults}</figcaption></figure>"#).unwrap();
    }
    let height = FRAMES * usize::from(GROUP.1);
    let page = format!(
        r#"<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>{heading}</title>
<style>
  body {{ background: #101014; color: #ddd; font: 14px/1.4 system-ui, sans-serif; margin: 24px; }}
  figure {{ margin: 0 0 24px; }}
  div {{ width: {STRIP}px; height: {rows}px; zoom: 8; image-rendering: pixelated; animation: play 6s steps({FRAMES}) infinite; }}
  @keyframes play {{ to {{ background-position-y: -{height}px; }} }}
</style>
<h1>{heading}</h1>
<p>{count} FX scripts. Each picture moves. Left: QLC+. Center: Bossylights. Right: white shows a cell that differs.</p>
{figures}</html>
"#,
        rows = GROUP.1,
        count = differing.len(),
    );
    std::fs::write(out.join("index.html"), page).expect("index.html");
    println!(
        "The scripts that differ: {}",
        out.join("index.html").display()
    );
}

#[test]
fn each_script_gives_the_frames_of_the_fork_or_the_stored_frames() {
    let reference = reference();
    let scripts = list(&reference["scripts"]);
    let sources = support::scripts();
    let library = support::library();
    let inputs = inputs(&reference);
    let part_seed = number(&reference["partSeed"]) as u32;
    let seed = number(&reference["seed"]) as u32;
    let mut faults = Vec::new();

    let files: Vec<&str> = scripts.iter().map(|one| word(&one["file"])).collect();
    let names: Vec<&str> = sources.iter().map(|(file, _)| file.as_str()).collect();
    if files != names || files.len() != 70 {
        faults.push(format!(
            "the reference has the scripts {files:?}, the folder has {names:?}"
        ));
    }
    let used = |keys: &[&str]| -> usize {
        scripts
            .iter()
            .map(|one| {
                keys.iter()
                    .map(|key| number(&one[*key]))
                    .collect::<Vec<_>>()
            })
            .collect::<BTreeSet<_>>()
            .len()
    };
    for (keys, count) in [
        (&["turn"][..], 4),
        (&["blend"][..], 4),
        (&["effect", "selection", "along"][..], 24),
    ] {
        if used(keys) != count {
            faults.push(format!(
                "the reference has {} of the {count} values of {keys:?}",
                used(keys)
            ));
        }
    }

    let path = repository("crates/fx-script/reference/desk.json");
    let store = std::env::var_os("STORE_FRAMES").is_some();
    let desk: Vec<Value> = if store {
        Vec::new()
    } else {
        let text = std::fs::read_to_string(&path).expect("reference/desk.json");
        serde_json::from_str(&text).expect("the stored frames")
    };
    let mut frames = Vec::new();
    let mut differing = Vec::new();
    for script in scripts {
        let file = word(&script["file"]);
        if !moves(&checksums(&script["drawn"])) {
            faults.push(format!(
                "{file}: the fork stands still or is black in the music"
            ));
        }
        let Some((_, source)) = sources.iter().find(|(name, _)| name == file) else {
            continue;
        };
        let host = drawn(script, part_seed, &inputs, &library, source, seed);
        let differs = differences(script, "QLC+", &host);
        if let Some((_, reason)) = CHANGED.iter().find(|(name, _)| *name == file) {
            if host.fault.is_some() {
                faults.extend(differs);
                continue;
            }
            if differs.is_empty() {
                faults.push(format!(
                    "{file}: is as in QLC+ again. Remove it from CHANGED ({reason})"
                ));
            }
            let text = |cells: &[Cell]| cells.chunks(CELLS).map(checksum).collect::<String>();
            let now =
                json!({ "file": file, "drawn": text(&host.drawn), "placed": text(&host.placed) });
            if !moves(&checksums(&now["drawn"])) {
                faults.push(format!("{file}: stands still or is black in the music"));
            }
            if let Some(stored) = desk.iter().find(|one| one["file"] == file) {
                faults.extend(differences(stored, "the stored frames", &host));
            }
            frames.push(now);
        } else if !differs.is_empty() {
            faults.extend(differs.iter().cloned());
            differing.push((file, differs, host.placed));
        }
    }
    page("each_frame", "FX scripts that differ from QLC+", &differing);
    let stored: Vec<&str> = if store { &frames } else { &desk }
        .iter()
        .map(|one| word(&one["file"]))
        .collect();
    let changed: Vec<&str> = CHANGED.iter().map(|(file, _)| *file).collect();
    if stored != changed {
        faults.push(format!(
            "CHANGED has the scripts {changed:?}, the stored frames are of {stored:?}"
        ));
    }
    assert!(
        faults.is_empty(),
        "{} errors. When a change is on purpose: put the script in CHANGED, then run \
         STORE_FRAMES=1 cargo test -p fx-script --test fork\n{}",
        faults.len(),
        faults.join("\n")
    );
    if store {
        let lines: Vec<String> = frames.iter().map(Value::to_string).collect();
        std::fs::write(&path, format!("[\n{}\n]\n", lines.join(",\n"))).expect("desk.json");
    }
}

/// The proof that the comparison can fail: with another seed, the scripts with random numbers
/// differ.
#[test]
fn the_comparison_sees_a_host_with_another_seed() {
    let reference = reference();
    let sources = support::scripts();
    let library = support::library();
    let inputs = inputs(&reference);
    let part_seed = number(&reference["partSeed"]) as u32;
    let seed = number(&reference["seed"]) as u32 + 1;

    let mut differing = Vec::new();
    for file in [
        "audiofire.js",
        "audiosoap.js",
        "huefade.js",
        "huerandomflash.js",
    ] {
        let script = list(&reference["scripts"])
            .iter()
            .find(|one| one["file"] == file)
            .unwrap_or_else(|| panic!("{file} is not in the reference"));
        let (_, source) = sources
            .iter()
            .find(|(name, _)| name == file)
            .unwrap_or_else(|| panic!("{file} is not in the folder"));
        let host = drawn(script, part_seed, &inputs, &library, source, seed);
        let differs = differences(script, "QLC+", &host);
        if !differs.is_empty() {
            differing.push((file, differs, host.placed));
        }
    }
    page(
        "another_seed",
        "Test of the comparison: Bossylights has another seed on purpose",
        &differing,
    );
    let files: Vec<&str> = differing.iter().map(|(file, ..)| *file).collect();
    assert_eq!(files, ["audiofire.js", "audiosoap.js", "huerandomflash.js"]);
}

/// Each frame of the 70 scripts goes to the WLED simulator through the DDP output, all scripts
/// side by side, and the simulator shows each pixel of it, in RGB and in RGBW.
#[test]
#[ignore = "needs WLED_SIMULATOR: the folder with the source of the WLED simulator, and Go"]
fn the_wled_simulator_shows_each_frame_of_each_script() {
    let animations = fork::animations();
    assert_eq!(animations.len(), 70, "the FX scripts");
    let (files, animations): (Vec<String>, Vec<Vec<Cell>>) = animations.into_iter().unzip();
    let mut wrong = BTreeMap::new();
    for channels in [Channels::Rgb, Channels::Rgbw] {
        let most = wled::most(channels);
        for (files, animations) in files.chunks(most).zip(animations.chunks(most)) {
            let mut simulator = Simulator::hidden(&wled::wall(animations, 0, channels));
            for frame in 0..FRAMES {
                let wall = wled::wall(animations, frame, channels);
                let (sent, shown) = (wled::pixels(&wall), simulator.show(&wall));
                assert_eq!(shown.len(), sent.len(), "the pixels of the simulator");
                for at in (0..sent.len()).filter(|at| sent[*at] != shown[*at]) {
                    let file = &files[wled::animation(at)];
                    wrong
                        .entry(format!("{file} in {channels:?}"))
                        .or_insert_with(|| {
                            format!("frame {frame}: sent {:?}, shows {:?}", sent[at], shown[at])
                        });
                }
            }
        }
    }
    assert!(wrong.is_empty(), "{} differ: {wrong:#?}", wrong.len());
}
