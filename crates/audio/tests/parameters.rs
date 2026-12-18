// Expected values in this file come from Q Light Controller Plus, engine/audio/src/audiochannelconfig.h.
// Copyright (c) Massimo Callegari.
// Licensed under the Apache License, Version 2.0.
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
//
// The fork took the default values of the kick and the upper limits of the 4 powers from LedFx,
// ledfx/effects/audio.py (audiochannelconfig.h:65-68 and 105 name the lines; the fork names no version).
// Copyright (c) 2018 Austin Hodges and the LedFx contributors.
// Licensed under the GNU General Public License, version 3.
//
// Copyright (c) 2026 Andre Bossard.

//! The parameters at the public interface: the defaults of the fork, the ranges that `set`
//! keeps, the edges of the ranges, and the direction of each setting.

#[allow(dead_code, reason = "this test uses only a part of the sounds")]
mod sounds;

use audio::{Analyser, HOP, Kick, Parameters, Powers, RATE, Values};
use std::hash::{DefaultHasher, Hash, Hasher};

/// A change of the parameters.
type Change = fn(&mut Parameters);

/// A block of noise from -0.5 to 0.5, from a fixed generator.
fn noise(state: &mut u32) -> [f32; HOP] {
    core::array::from_fn(|_| {
        *state ^= *state << 13;
        *state ^= *state >> 17;
        *state ^= *state << 5;
        (f64::from(*state) / f64::from(u32::MAX) - 0.5) as f32
    })
}

/// The 4 powers beat, bass, mid and high.
fn four(powers: &Powers) -> [f32; 4] {
    [powers.beat, powers.bass, powers.mid, powers.high]
}

/// The defaults give the parts of the fork in one block: 0.97 of a rise and 0.2 of a fall
/// (`audiochannelconfig.h:107-110`), and the kick of `KickConfig` (`audiochannelconfig.h:63-72`).
#[test]
fn the_defaults_give_the_values_of_the_fork() {
    let kick = Kick::default();
    let fields = [
        kick.max_hz,
        kick.rise,
        kick.level,
        kick.pause_ms,
        kick.mean_ms,
    ];
    assert_eq!(fields, [100.0, 0.5, 0.5, 100.0, 200.0]);

    let mut analyser = Analyser::new(Parameters::default());
    let mut state = 1;
    let mut before = *analyser.push(&noise(&mut state));
    while !before.gate_open {
        before = *analyser.push(&noise(&mut state));
    }
    let after = *analyser.push(&[0.0; HOP]);
    assert!(!after.gate_open);
    let rows = four(&before.powers)
        .into_iter()
        .zip(four(&before.powers_raw))
        .zip(four(&after.powers));
    for (range, ((smooth, raw), fallen)) in ["beat", "bass", "mid", "high"].into_iter().zip(rows) {
        let rise = smooth / raw;
        let fall = 1.0 - fallen / smooth;
        println!("{range}: rise {rise:.6}, fall {fall:.6} (raw {raw:.4})");
        assert!(raw > 0.0, "{range}: the noise has no power");
        assert!((rise - 0.97).abs() < 1e-5, "{range}: rise {rise}");
        assert!((fall - 0.2).abs() < 1e-5, "{range}: fall {fall}");
    }
}

/// A hash of the bits of each block of a sound. `set` comes in the middle of the sound.
fn run(blocks: &[[f32; HOP]], set: Option<Parameters>) -> u64 {
    let mut analyser = Analyser::new(Parameters::default());
    let mut hasher = DefaultHasher::new();
    for (number, hop) in blocks.iter().enumerate() {
        if number == blocks.len() / 2
            && let Some(parameters) = set
        {
            analyser.set(parameters);
        }
        format!("{:?}", analyser.push(hop)).hash(&mut hasher);
    }
    hasher.finish()
}

/// `set` keeps each value in its range and gives the kept value back. An analyser that gets
/// a bad value gives the bits of an analyser that gets the kept value.
#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "slow in the debug profile: `cargo test --release` runs it"
)]
fn set_keeps_each_value_in_its_range() {
    let rows: [(&str, Change, Change); 26] = [
        ("gate NaN", |p| p.gate_db = f32::NAN, |p| p.gate_db = -80.0),
        ("gate low", |p| p.gate_db = -200.0, |p| p.gate_db = -100.0),
        ("gate high", |p| p.gate_db = 10.0, |p| p.gate_db = 0.0),
        ("edge +inf", |p| p.ranges[1].max_hz = f32::INFINITY, |_| {}),
        (
            "edge -inf",
            |p| p.ranges[1].max_hz = f32::NEG_INFINITY,
            |_| {},
        ),
        (
            "edge low",
            |p| p.ranges[0].max_hz = -5.0,
            |p| p.ranges[0].max_hz = 0.0,
        ),
        (
            "edge high",
            |p| p.ranges[3].max_hz = 20_000.0,
            |p| p.ranges[3].max_hz = 15_000.0,
        ),
        (
            "edges out of order",
            |p| p.ranges[0].max_hz = 3000.0,
            |p| {
                [p.ranges[0].max_hz, p.ranges[1].max_hz, p.ranges[2].max_hz] =
                    [250.0, 3000.0, 3000.0]
            },
        ),
        (
            "attack low",
            |p| p.ranges[2].attack_ms = -1.0,
            |p| p.ranges[2].attack_ms = 0.0,
        ),
        (
            "attack high",
            |p| p.ranges[0].attack_ms = 1e9,
            |p| p.ranges[0].attack_ms = 60_000.0,
        ),
        ("release NaN", |p| p.ranges[2].release_ms = f32::NAN, |_| {}),
        (
            "release high",
            |p| p.ranges[2].release_ms = 1e18,
            |p| p.ranges[2].release_ms = 60_000.0,
        ),
        (
            "kick edge low",
            |p| p.kick.max_hz = 5.0,
            |p| p.kick.max_hz = 20.0,
        ),
        (
            "kick edge high",
            |p| p.kick.max_hz = 5000.0,
            |p| p.kick.max_hz = 350.0,
        ),
        (
            "kick edge above the low bank",
            |p| p.kick.max_hz = 500.0,
            |p| p.kick.max_hz = 350.0,
        ),
        (
            "kick rise high",
            |p| p.kick.rise = 9.0,
            |p| p.kick.rise = 5.0,
        ),
        (
            "kick rise low",
            |p| p.kick.rise = -1.0,
            |p| p.kick.rise = 0.0,
        ),
        (
            "kick level high",
            |p| p.kick.level = 11.0,
            |p| p.kick.level = 10.0,
        ),
        (
            "kick pause low",
            |p| p.kick.pause_ms = -3.0,
            |p| p.kick.pause_ms = 0.0,
        ),
        (
            "kick pause high",
            |p| p.kick.pause_ms = 3000.0,
            |p| p.kick.pause_ms = 2000.0,
        ),
        (
            "kick mean low",
            |p| p.kick.mean_ms = 0.0,
            |p| p.kick.mean_ms = (1000.0_f64 / 60.0) as f32,
        ),
        (
            "kick mean high",
            |p| p.kick.mean_ms = 1e9,
            |p| p.kick.mean_ms = (500.0 * 1000.0_f64 / 60.0) as f32,
        ),
        (
            "kick mean between 2 blocks",
            |p| p.kick.mean_ms = 195.0,
            |p| p.kick.mean_ms = 200.0,
        ),
        (
            "onset high",
            |p| p.onset_sensitivity = 2.0,
            |p| p.onset_sensitivity = 1.0,
        ),
        (
            "onset low",
            |p| p.onset_sensitivity = -1.0,
            |p| p.onset_sensitivity = 0.0,
        ),
        ("onset NaN", |p| p.onset_sensitivity = f32::NAN, |_| {}),
    ];
    let samples = sounds::samples("house_128");
    let blocks = sounds::blocks(samples.get(..12 * RATE as usize).unwrap_or_default());
    assert_eq!(
        run(&blocks, Some(Parameters::default())),
        run(&blocks, None),
        "set(default) gives the bits of an analyser with no set"
    );
    let mut failed = Vec::new();
    for (row, bad, kept) in rows {
        let [mut bad_parameters, mut kept_parameters] = [Parameters::default(); 2];
        bad(&mut bad_parameters);
        kept(&mut kept_parameters);
        let in_use = Analyser::new(Parameters::default()).set(bad_parameters);
        if in_use != kept_parameters {
            failed.push(format!("{row}: set gives {in_use:?}"));
        }
        if run(&blocks, Some(bad_parameters)) != run(&blocks, Some(kept_parameters)) {
            failed.push(format!("{row}: the bits differ"));
        }
    }
    assert!(failed.is_empty(), "{}", failed.join("\n"));
}

/// The powers after 2 s of a sine of `hz`.
fn powers_of_tone(hz: f64, parameters: Parameters) -> Values {
    let mut analyser = Analyser::new(parameters);
    let mut values = Values::default();
    for block in 0..120 {
        let hop: [f32; HOP] = core::array::from_fn(|at| {
            let time_s = (block * HOP + at) as f64 / f64::from(RATE);
            (0.5 * (core::f64::consts::TAU * hz * time_s).sin()) as f32
        });
        values = *analyser.push(&hop);
    }
    values
}

/// A changed edge of a range moves a tone from one power to the next.
#[test]
fn a_changed_edge_moves_a_tone_to_another_power() {
    let names = ["beat", "bass", "mid", "high"];
    let rows: [(f64, usize, f32, &str, &str); 4] = [
        (64.0, 0, 100.0, "beat", "the default"),
        (64.0, 0, 50.0, "bass", "beat ends at 50 Hz"),
        (1888.0, 2, 3000.0, "mid", "the default"),
        (1888.0, 2, 1500.0, "high", "mid ends at 1500 Hz"),
    ];
    for (hz, range, max_hz, expected, row) in rows {
        let mut parameters = Parameters::default();
        parameters.ranges[range].max_hz = max_hz;
        let powers = four(&powers_of_tone(hz, parameters).powers);
        let loudest = powers
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .map_or(0, |(at, _)| at);
        println!("{hz} Hz, {row}: {powers:?}");
        assert_eq!(names.get(loudest), Some(&expected), "{hz} Hz, {row}");
    }
}

/// What a row measures in one block, from the values before the block and after it.
type Measure = fn(&Values, &Values) -> f64;

fn gate_open(_: &Values, after: &Values) -> f64 {
    f64::from(u8::from(after.gate_open))
}

fn power(_: &Values, after: &Values) -> f64 {
    four(&after.powers)
        .iter()
        .map(|power| f64::from(*power))
        .sum()
}

fn onsets(before: &Values, after: &Values) -> f64 {
    (after.events.onset - before.events.onset) as f64
}

fn kicks(before: &Values, after: &Values) -> f64 {
    (after.events.kick - before.events.kick) as f64
}

/// The sum of `measure` over the second half of a sound. At the middle, `set` gets
/// `parameters`.
fn second_half(blocks: &[[f32; HOP]], parameters: Parameters, measure: Measure) -> f64 {
    let mut analyser = Analyser::new(Parameters::default());
    let (mut before, mut sum) = (Values::default(), 0.0);
    for (number, hop) in blocks.iter().enumerate() {
        if number == blocks.len() / 2 {
            analyser.set(parameters);
        }
        let after = *analyser.push(hop);
        if number >= blocks.len() / 2 {
            sum += measure(&before, &after);
        }
        before = after;
    }
    sum
}

#[derive(Debug, PartialEq)]
enum Direction {
    More,
    Fewer,
    Equal,
}

/// A changed setting moves the output of `push` in the direction of its doc comment. The
/// row compares a `set` in the middle of a sound with a run that keeps the defaults. So a
/// `set` that does nothing fails a row.
#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "slow in the debug profile: `cargo test --release` runs it"
)]
fn each_setting_moves_the_output_in_its_direction() {
    use Direction::{Equal, Fewer, More};
    let rows: [(&str, &str, Change, Measure, Direction); 11] = [
        (
            "gate -40 dB",
            "quiet_110",
            |p| p.gate_db = -40.0,
            gate_open,
            Fewer,
        ),
        (
            "attack 1000 ms",
            "house_128",
            |p| {
                p.ranges
                    .iter_mut()
                    .for_each(|range| range.attack_ms = 1000.0)
            },
            power,
            Fewer,
        ),
        (
            "release 1000 ms",
            "house_128",
            |p| {
                p.ranges
                    .iter_mut()
                    .for_each(|range| range.release_ms = 1000.0)
            },
            power,
            More,
        ),
        (
            "kick edge 40 Hz",
            "house_128",
            |p| p.kick.max_hz = 40.0,
            kicks,
            Fewer,
        ),
        (
            "kick rise 2",
            "house_128",
            |p| p.kick.rise = 2.0,
            kicks,
            Fewer,
        ),
        (
            "kick level 0.9",
            "house_128",
            |p| p.kick.level = 0.9,
            kicks,
            Fewer,
        ),
        (
            "kick pause 1000 ms",
            "house_128",
            |p| p.kick.pause_ms = 1000.0,
            kicks,
            Fewer,
        ),
        (
            "kick mean 1 block",
            "house_128",
            |p| p.kick.mean_ms = 16.7,
            kicks,
            Fewer,
        ),
        (
            "onset sensitivity 0.25",
            "house_128",
            |p| p.onset_sensitivity = 0.25,
            onsets,
            Fewer,
        ),
        (
            "onset sensitivity 1",
            "break_174",
            |p| p.onset_sensitivity = 1.0,
            onsets,
            More,
        ),
        (
            "kick rise 0 and level 0 in silence",
            "silence_10",
            |p| (p.kick.rise, p.kick.level) = (0.0, 0.0),
            kicks,
            Equal,
        ),
    ];
    let mut failed = Vec::new();
    for (row, id, change, measure, direction) in rows {
        let blocks = sounds::blocks(&sounds::samples(id));
        let mut parameters = Parameters::default();
        change(&mut parameters);
        let base = second_half(&blocks, Parameters::default(), measure);
        let changed = second_half(&blocks, parameters, measure);
        let found = if changed > base {
            More
        } else if changed < base {
            Fewer
        } else {
            Equal
        };
        println!("{row}, {id}: default {base}, changed {changed}: {found:?}");
        if found != direction || (direction == Fewer && base <= 0.0) {
            failed.push(format!("{row}: {found:?}, expected {direction:?}"));
        }
    }
    assert!(failed.is_empty(), "{}", failed.join("\n"));
}

/// A `set` that changes the kick bands starts the mean of the kick again, as the fork resets
/// its history (`audiochannel.cpp:126-131,197`). With no pause, the kicks after the `set` do
/// not depend on the bands before it.
#[test]
fn a_change_of_the_kick_bands_starts_the_mean_again() {
    let samples = sounds::samples("house_128");
    let blocks = sounds::blocks(samples.get(..12 * RATE as usize).unwrap_or_default());
    let kicks_after = |first_hz: f32| {
        let mut parameters = Parameters::default();
        (parameters.kick.max_hz, parameters.kick.pause_ms) = (first_hz, 0.0);
        parameters.kick.mean_ms = 2000.0;
        let mut analyser = Analyser::new(parameters);
        let (mut kicks, mut last) = (Vec::new(), 0);
        for (number, hop) in blocks.iter().enumerate() {
            if number == blocks.len() / 2 {
                parameters.kick.max_hz = 350.0;
                analyser.set(parameters);
            }
            let count = analyser.push(hop).events.kick;
            if number >= blocks.len() / 2 && count > last {
                kicks.push(number);
            }
            last = count;
        }
        kicks
    };
    let (from_40, from_100) = (kicks_after(40.0), kicks_after(100.0));
    println!("kicks after the set: from 40 Hz {from_40:?}, from 100 Hz {from_100:?}");
    assert!(!from_40.is_empty(), "kicks after the set");
    assert_eq!(from_40, from_100);
}
