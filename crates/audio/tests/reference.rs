// The ranges of the banks in this file come from Q Light Controller Plus, engine/audio/src/audiochannelconfig.h.
// Copyright (c) Massimo Callegari.
// Licensed under the Apache License, Version 2.0.
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
//
// The formula of the low power in this file comes from engine/src/audioview.cpp and engine/src/audioview.h of the QLC+ fork.
// Copyright (c) 2026 Andre Bossard.
// Licensed under the Apache License, Version 2.0, the licence of the fork (its file COPYING).
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
//
// Copyright (c) 2026 Andre Bossard.

//! The values of `Analyser` against the values that the owner's QLC+ fork writes for the
//! same sounds, in each block, only through `Analyser::push` with `Parameters::default()`.
//!
//! - The reference files are in `reference/` (the test sounds) and `reference-music/` (the
//!   music of the owner). `oracle/reduce.mjs` makes them from the traces of the fork.
//! - The limits are near the largest measured differences, far below the tolerances of the
//!   fork (`tests/audio_reference_manifest.json`). The normalized RMSE of a level is for each
//!   segment, as the manifest says.
//! - Each event must be in the same block as in the fork.
//! - While the gate is closed, each level of each bank is exactly 0, in the fork and here.
//!
//! `cargo test --release --test reference -- --nocapture` prints the largest difference of
//! each value. The 2 ignored tests read the folder `P/cache` of the side job from the
//! environment variable `AUDIO_CACHE`.

mod sounds;

use audio::{Analyser, Events, Parameters, Tempo, Values};
use serde_json::Value;
use std::fmt::Write as _;
use std::fs;

const CRATE: &str = env!("CARGO_MANIFEST_DIR");
/// The parts of the music of the owner, by their neutral id.
const MUSIC_IDS: [&str; 12] = [
    "break_123_a",
    "break_130_a",
    "steady_123_a",
    "steady_124_a",
    "steady_125_a",
    "steady_126_a",
    "steady_127_a",
    "steady_128_a",
    "steady_129_a",
    "steady_132_a",
    "steady_138_a",
    "steady_95_a",
];

/// The largest difference of a volume value. The largest measured difference is 4.9e-8. The
/// fork permits 5e-6 + 1e-4 |fork| (`pcm_fft_atol`, `pcm_fft_rtol`).
const VOLUME: f64 = 1e-7;
/// The largest difference of the pitch as a MIDI note. Measured: 2.2e-4.
const MIDI_NOTE: f64 = 1e-3;
/// The largest difference of the tempo confidence. Measured: 4.2e-5.
const CONFIDENCE: f64 = 1e-4;
/// The largest difference of the tempo in BPM. Measured: 1.5e-5. The fork permits 1 BPM
/// (`stable_bpm_error`).
const BPM: f64 = 1e-3;
/// The largest difference of a power, and of a level of a bank against a full trace.
/// Measured: 4.2e-7 and 1.2e-6. The fork permits 1e-3 (`banks_powers_atol`).
const LEVEL: f64 = 1e-5;
/// The largest normalized RMSE of the levels of a group in one segment. Measured: 3.8e-7. The
/// fork permits 5e-4 (`banks_powers_normalized_rmse`).
const LEVEL_RMSE: f64 = 1e-6;
/// The same for a bank of a reduced file, which stores a level in steps. Measured: 1.4e-4.
const REDUCED_RMSE: f64 = 3e-4;
/// The 3 values with no measured difference yet: `volume.peak_db`, `onset_level` and
/// `pitch.confidence`. The limit of each is the tolerance of the fork: 1e-3
/// (`banks_powers_atol`) plus 1e-4 (`pcm_fft_rtol`) of the largest value of the fork in the
/// sound. The scale comes from the sound, because `onset_level` is the difference of
/// values as large as the onset descriptor. A relative limit for each block would fail near
/// a zero of this difference.
const UNMEASURED_ATOL: f64 = 1e-3;
const UNMEASURED_RTOL: f64 = 1e-4;
/// The places of these 3 values in the 17 numbers of a block, after the 14 others.
const PEAK_DB_AT: usize = 14;
const ONSET_LEVEL_AT: usize = 15;
const PITCH_CONFIDENCE_AT: usize = 16;
/// The segments of the manifest, in blocks: the start (the first second), the sound, and the
/// end (the last half second).
const START_BLOCKS: usize = 60;
const END_BLOCKS: usize = 30;
/// The numbers of each block in the `.bin` file: 17 `f32`, then 144 `u16`.
const SCALARS: usize = 17;
const LEVELS: usize = 144;
const BLOCK_BYTES: usize = 4 * SCALARS + 2 * LEVELS;

/// How a value of the crate is compared with the value of the fork.
#[derive(Clone, Copy)]
struct Rule {
    /// The largest difference.
    limit: f64,
    /// The largest normalized RMSE of a segment, for a level.
    rmse: Option<f64>,
}

/// The largest difference of one value in a sound.
struct Row {
    value: &'static str,
    rule: Rule,
    largest: f64,
    block: usize,
    /// How many values are outside the limit.
    outside: usize,
    /// For each segment: the sums of the squares of the differences and of the values of
    /// the fork.
    squares: [(f64, f64); 3],
}

/// The largest difference of each value in a sound, in the order of the first value.
struct Differences {
    rows: Vec<Row>,
    blocks: usize,
}

impl Differences {
    fn note(&mut self, value: &'static str, rule: Rule, block: usize, here: f64, fork: f64) {
        let at = self.rows.iter().position(|row| row.value == value);
        let at = at.unwrap_or_else(|| {
            self.rows.push(Row {
                value,
                rule,
                largest: 0.0,
                block,
                outside: 0,
                squares: [(0.0, 0.0); 3],
            });
            self.rows.len() - 1
        });
        let segment = if block < START_BLOCKS {
            0
        } else if block + END_BLOCKS < self.blocks {
            1
        } else {
            2
        };
        let row = &mut self.rows[at];
        let difference = (here - fork).abs();
        if difference > row.largest || difference.is_nan() {
            (row.largest, row.block) = (difference, block);
        }
        row.outside += usize::from(difference > rule.limit || difference.is_nan());
        let squares = &mut row.squares[segment];
        squares.0 += (here - fork) * (here - fork);
        squares.1 += fork * fork;
    }
}

/// The reference of a sound: the header and the numbers of each block.
struct Reference {
    header: Value,
    scalars: Vec<[f64; SCALARS]>,
    levels: Vec<[f64; LEVELS]>,
}

/// Where the values of the fork come from.
#[derive(Clone, Copy)]
enum Source {
    /// The reduced files in this folder of the crate.
    Reduced(&'static str),
    /// The full traces of the fork in this folder of `P/cache`.
    Trace(&'static str),
}

fn reference(folder: &str, id: &str) -> Reference {
    let json = format!("{CRATE}/{folder}/{id}.json");
    let text = fs::read_to_string(&json).unwrap_or_else(|error| panic!("{json}: {error}"));
    let header: Value = serde_json::from_str(&text).expect("a JSON file");
    let (scale, offset) = (
        header["bank_scale"].as_f64(),
        header["bank_offset"].as_f64(),
    );
    let (scale, offset) = (scale.expect("a scale"), offset.expect("an offset"));
    let bin = format!("{CRATE}/{folder}/{id}.bin");
    let bytes = fs::read(&bin).unwrap_or_else(|error| panic!("{bin}: {error}"));
    let (blocks, rest) = bytes.as_chunks::<BLOCK_BYTES>();
    assert!(rest.is_empty(), "{bin}: whole blocks");
    let mut reference = Reference {
        header,
        scalars: Vec::new(),
        levels: Vec::new(),
    };
    for block in blocks {
        let (floats, stored) = block.split_at(4 * SCALARS);
        let mut scalars = [0.0; SCALARS];
        for (to, bytes) in scalars.iter_mut().zip(floats.as_chunks::<4>().0) {
            *to = f64::from(f32::from_le_bytes(*bytes));
        }
        let mut levels = [0.0; LEVELS];
        for (to, bytes) in levels.iter_mut().zip(stored.as_chunks::<2>().0) {
            *to = f64::from(u16::from_le_bytes(*bytes)) / scale - offset;
        }
        reference.scalars.push(scalars);
        reference.levels.push(levels);
    }
    reference
}

/// The folder `P/cache` of the side job, from the environment variable `AUDIO_CACHE`.
fn cache() -> String {
    let folder = std::env::var("AUDIO_CACHE").unwrap_or_else(|_| {
        panic!("set AUDIO_CACHE to the folder P/cache of the side job: it has the traces of the fork and the music")
    });
    assert!(
        fs::metadata(&folder).is_ok_and(|metadata| metadata.is_dir()),
        "AUDIO_CACHE is {folder}: no such folder"
    );
    folder
}

/// The full trace of the fork, with the header of a reduced file.
fn trace(folder: &str, id: &str) -> Reference {
    let file = format!("{}/{folder}/{id}.jsonl", cache());
    let text = fs::read_to_string(&file).unwrap_or_else(|error| panic!("{file}: {error}"));
    let mut lines = text
        .lines()
        .map(|line| serde_json::from_str::<Value>(line).expect("JSON"));
    let first = lines.next().expect("a header");
    let frames: Vec<Value> = lines.filter(|frame| frame["kind"] == "frame").collect();
    let number = |value: &Value| value.as_f64().expect("a number");
    let counts = |field: &str| -> Vec<u64> {
        let counts = frames.iter().map(|frame| frame["events"][field].as_u64());
        counts.map(|count| count.expect("a count")).collect()
    };
    let gate: String = frames
        .iter()
        .map(|frame| if frame["gate"] == true { '1' } else { '0' })
        .collect();
    let centres: Vec<Value> = frames[0]["banks"]
        .as_array()
        .expect("3 banks")
        .iter()
        .map(|bank| bank["centers_hz"].clone())
        .collect();
    let header = serde_json::json!({
        "bank_scale": 0.0,
        "pcm_sha256": first["pcm_sha256"],
        "blocks": frames.len(),
        "gate": gate,
        "onset": rises(counts("onset").into_iter()),
        "beat": rises(counts("tempo").into_iter()),
        "kick": rises(counts("kick").into_iter()),
        "centres_hz": centres,
    });
    let mut reference = Reference {
        header,
        scalars: Vec::new(),
        levels: Vec::new(),
    };
    for frame in &frames {
        let names = [
            "raw_rms",
            "volume_raw",
            "volume_filtered",
            "pitch_midi",
            "tempo_bpm",
            "tempo_confidence",
        ];
        let powers = ["powers_raw", "powers"].map(|name| frame[name].as_array().expect("4 powers"));
        let unmeasured = ["volume_peak_db", "onset_level", "pitch_confidence"];
        let scalars = names
            .iter()
            .map(|name| number(&frame[*name]))
            .chain(powers.iter().flat_map(|four| four.iter().map(number)))
            .chain(unmeasured.iter().map(|name| number(&frame[*name])));
        let mut to = [0.0; SCALARS];
        for (to, scalar) in to.iter_mut().zip(scalars) {
            *to = scalar;
        }
        reference.scalars.push(to);
        let banks = frame["banks"].as_array().expect("3 banks");
        let levels = banks.iter().flat_map(|bank| {
            ["processed", "novelty"]
                .into_iter()
                .flat_map(|kind| bank[kind].as_array().expect("24 levels").iter().map(number))
        });
        let mut to = [0.0; LEVELS];
        for (to, level) in to.iter_mut().zip(levels) {
            *to = level;
        }
        reference.levels.push(to);
    }
    reference
}

/// The blocks where a counter rises, once for each step.
fn rises(counts: impl Iterator<Item = u64>) -> Vec<u64> {
    let mut last = 0;
    let mut blocks = Vec::new();
    for (block, count) in (0_u64..).zip(counts) {
        for _ in last..count {
            blocks.push(block);
        }
        last = count;
    }
    blocks
}

/// The pitch as a MIDI note, as the fork writes it.
fn midi(hz: f32) -> f64 {
    if hz > 0.0 {
        12.0 * (f64::from(hz) / 6.875).log2() - 3.0
    } else {
        0.0
    }
}

/// Compares each block of a sound with the fork. Gives the table of the differences, and a
/// line for each value that is outside its tolerance.
fn compare(source: Source, id: &str, samples: &[f32]) -> (String, Vec<String>) {
    let reference = match source {
        Source::Reduced(folder) => reference(folder, id),
        Source::Trace(folder) => trace(folder, id),
    };
    let header = &reference.header;
    let sha256 = sounds::sha256(&sounds::bytes(samples));
    assert_eq!(header["pcm_sha256"], sha256, "{id}: the sound of the fork");

    let mut analyser = Analyser::new(Parameters::default());
    let values: Vec<Values> = sounds::blocks(samples)
        .iter()
        .map(|block| *analyser.push(block))
        .collect();
    assert_eq!(header["blocks"], values.len(), "{id}: the count of blocks");
    let first = values.first().expect("a block");
    let mut outside = Vec::new();
    let gate = header["gate"].as_str().expect("the gate").as_bytes();
    let centres = header["centres_hz"].as_array().expect("3 banks");
    // The lowest and the highest frequency of each bank of the fork: `MelBankConfig`,
    // `engine/audio/src/audiochannelconfig.h:151-153` of the fork.
    let ranges_hz = [[20.0, 350.0], [20.0, 2000.0], [20.0, 15_000.0]];
    for ((bank, centres), [min_hz, max_hz]) in first.banks.iter().zip(centres).zip(ranges_hz) {
        let centres: Vec<f32> = centres
            .as_array()
            .expect("the bands")
            .iter()
            .map(|centre| centre.as_f64().expect("a number") as f32)
            .collect();
        if audio::BANDS != centres.len() || bank.centres_hz[..] != centres {
            outside.push(format!("{id}: the bands: {:?}", bank.centres_hz));
        }
        if [bank.min_hz, bank.max_hz] != [min_hz, max_hz] {
            outside.push(format!(
                "{id}: the range {} to {} Hz",
                bank.min_hz, bank.max_hz
            ));
        }
    }
    // A level of a reduced file is a whole count of steps.
    let bank_step = header["bank_scale"]
        .as_f64()
        .filter(|scale| *scale > 0.0)
        .map(|scale| 1.0 / scale);
    let bank_limit = bank_step.unwrap_or(LEVEL);
    let bank_rmse = bank_step.map_or(LEVEL_RMSE, |_| REDUCED_RMSE);

    let mut differences = Differences {
        rows: Vec::new(),
        blocks: values.len(),
    };
    let limit_of = |at: usize| {
        let scalars = reference.scalars.iter().map(|scalars| scalars[at].abs());
        UNMEASURED_ATOL + UNMEASURED_RTOL * scalars.fold(0.0, f64::max)
    };
    let (peak_db_limit, onset_limit, pitch_limit) = (
        limit_of(PEAK_DB_AT),
        limit_of(ONSET_LEVEL_AT),
        limit_of(PITCH_CONFIDENCE_AT),
    );
    let blocks = values.iter().zip(&reference.scalars).zip(&reference.levels);
    for (block, ((here, scalars), levels)) in blocks.enumerate() {
        assert_eq!(here.block, block as u64 + 1, "{id}: the number of a block");
        if here.gate_open != (gate[block] == b'1') {
            outside.push(format!("{id}: the gate of block {block}"));
        }
        let fork = *scalars;
        let [
            raw_rms,
            volume_raw,
            volume_filtered,
            pitch_midi,
            bpm,
            confidence,
        ] = [0, 1, 2, 3, 4, 5].map(|at| fork[at]);
        // The fork writes `volume_raw`: `rms_db` on a scale from 0 to 1.
        let normal = (1.0 + f64::from(here.volume.rms_db) / 100.0).clamp(0.0, 1.0);
        let samples = [
            ("volume.raw_rms", f64::from(here.volume.raw_rms), raw_rms),
            ("volume.rms_db", normal, volume_raw),
            (
                "volume.normalised",
                f64::from(here.volume.normalised),
                volume_filtered,
            ),
            ("pitch.midi_note", midi(here.pitch.hz), pitch_midi),
            (
                "tempo.confidence",
                f64::from(here.tempo.confidence),
                confidence,
            ),
            (
                "volume.peak_db",
                f64::from(here.volume.peak_db),
                fork[PEAK_DB_AT],
            ),
            (
                "onset_level",
                f64::from(here.onset_level),
                fork[ONSET_LEVEL_AT],
            ),
            (
                "pitch.confidence",
                f64::from(here.pitch.confidence),
                fork[PITCH_CONFIDENCE_AT],
            ),
        ];
        for (value, here, fork) in samples {
            let limit = match value {
                "pitch.midi_note" => MIDI_NOTE,
                "tempo.confidence" => CONFIDENCE,
                "volume.peak_db" => peak_db_limit,
                "onset_level" => onset_limit,
                "pitch.confidence" => pitch_limit,
                _ => VOLUME,
            };
            differences.note(value, Rule { limit, rmse: None }, block, here, fork);
        }
        if here.tempo.bpm.is_some() != (bpm > 0.0) {
            outside.push(format!(
                "{id}: block {block} has a tempo: {:?}, fork {bpm}",
                here.tempo.bpm
            ));
        }
        let here_bpm = f64::from(here.tempo.bpm.unwrap_or(0.0));
        let rule = Rule {
            limit: BPM,
            rmse: None,
        };
        differences.note("tempo.bpm", rule, block, here_bpm, bpm);
        let level = |limit, rmse| Rule {
            limit,
            rmse: Some(rmse),
        };
        let powers = [
            ("powers_raw", &here.powers_raw, &fork[6..10]),
            ("powers", &here.powers, &fork[10..14]),
        ];
        for (value, powers, fork) in powers {
            let four = [powers.beat, powers.bass, powers.mid, powers.high];
            for (power, fork) in four.iter().zip(fork) {
                differences.note(
                    value,
                    level(LEVEL, LEVEL_RMSE),
                    block,
                    f64::from(*power),
                    *fork,
                );
            }
            // The fork writes no low power. A script gets the mean of beat and bass, 1 at most
            // (`audioview.cpp:59` and `66` of the fork).
            let low = (0.5 * (fork[0] + fork[1])).min(1.0);
            let name = if value == "powers" {
                "powers.low"
            } else {
                "powers_raw.low"
            };
            differences.note(
                name,
                level(LEVEL, LEVEL_RMSE),
                block,
                f64::from(powers.low),
                low,
            );
        }
        let mut stored = levels.as_chunks::<24>().0.iter();
        for bank in &here.banks {
            let kinds = [
                ("banks.processed", &bank.processed),
                ("banks.novelty", &bank.novelty),
            ];
            for (value, here) in kinds {
                let fork = stored.next().expect("24 levels");
                for (here, fork) in here.iter().zip(fork) {
                    let here = f64::from(*here);
                    differences.note(value, level(bank_limit, bank_rmse), block, here, *fork);
                    if gate[block] == b'0' && (here != 0.0 || *fork != 0.0) {
                        outside.push(format!(
                            "{id}: {value} in block {block} with the gate closed: {here}, fork {fork}"
                        ));
                    }
                }
            }
        }
    }

    let mut table = format!("{id}: {} blocks\n", values.len());
    for row in &differences.rows {
        let tolerance = format!("{:.0e}", row.rule.limit);
        let mut rmse = String::new();
        if let Some(limit) = row.rule.rmse {
            let mut largest: f64 = 0.0;
            for (segment, (differences, fork)) in row.squares.iter().enumerate() {
                // A segment where the fork has only zeros needs zeros here too.
                let normalized = if *fork > 0.0 {
                    (differences / fork).sqrt()
                } else if *differences == 0.0 {
                    0.0
                } else {
                    f64::INFINITY
                };
                if normalized > limit || normalized.is_nan() {
                    outside.push(format!(
                        "{id}: {}: normalized RMSE {normalized:e} in segment {segment}",
                        row.value
                    ));
                }
                largest = largest.max(normalized);
            }
            rmse = format!(", largest normalized RMSE of a segment {largest:.2e} ({limit:.0e})");
        }
        let (value, largest, block, count) = (row.value, row.largest, row.block, row.outside);
        writeln!(
            table,
            "  {value:<18} largest difference {largest:9.2e} at block {block:>4}, tolerance {tolerance}, outside {count}{rmse}"
        )
        .expect("text");
        if count > 0 {
            outside.push(format!(
                "{id}: {count} values of {value} are outside {tolerance}"
            ));
        }
    }
    let events =
        |count: fn(&Events) -> u64| rises(values.iter().map(|values| count(&values.events)));
    let kinds = [
        ("onset", events(|events| events.onset)),
        ("beat", events(|events| events.beat)),
        ("kick", events(|events| events.kick)),
    ];
    for (kind, here) in kinds {
        let fork: Vec<u64> = header[kind]
            .as_array()
            .expect("a list of blocks")
            .iter()
            .map(|block| block.as_u64().expect("a block"))
            .collect();
        let same = here.iter().filter(|block| fork.contains(block)).count();
        writeln!(
            table,
            "  events {kind:<5}: the fork has {}, here {}, {same} in the same block",
            fork.len(),
            here.len()
        )
        .expect("text");
        if here != fork {
            let only_here: Vec<_> = here.iter().filter(|block| !fork.contains(block)).collect();
            let only_fork: Vec<_> = fork.iter().filter(|block| !here.contains(block)).collect();
            outside.push(format!(
                "{id}: {kind} events differ: only here in blocks {only_here:?}, only in the fork in blocks {only_fork:?}"
            ));
        }
    }
    (table, outside)
}

/// Compares the sounds of a table, prints each table of differences, and fails with each
/// value that is outside its tolerance.
fn check(sounds: &[(Source, &str, Vec<f32>)]) {
    let mut outside = Vec::new();
    for (source, id, samples) in sounds {
        let (table, mut of_sound) = compare(*source, id, samples);
        print!("{table}");
        outside.append(&mut of_sound);
    }
    assert!(outside.is_empty(), "{}", outside.join("\n"));
}

#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "slow in the debug profile: `cargo test --release` runs it"
)]
fn each_block_of_the_test_sounds_has_the_values_of_the_fork() {
    let table: Vec<_> = sounds::IDS
        .iter()
        .map(|id| (Source::Reduced("reference"), *id, sounds::samples(id)))
        .collect();
    check(&table);
}

/// The same with the full traces of the fork in `P/cache`. The reduced files keep a level of
/// a bank within 3.1e-5: this test gives the true differences of the levels.
#[test]
#[ignore = "needs AUDIO_CACHE: the full traces of the fork in P/cache/compare/oracle and P/cache/oracle"]
fn each_block_of_the_test_sounds_has_the_values_of_the_full_traces_of_the_fork() {
    let table: Vec<_> = sounds::IDS
        .iter()
        .enumerate()
        .map(|(at, id)| {
            let folder = if at < 6 { "compare/oracle" } else { "oracle" };
            (Source::Trace(folder), *id, sounds::samples(id))
        })
        .collect();
    check(&table);
}

#[test]
#[ignore = "needs AUDIO_CACHE: the music of the owner in P/cache/music-2/corpus"]
fn each_block_of_the_music_has_the_values_of_the_fork() {
    let table: Vec<_> = MUSIC_IDS
        .iter()
        .map(|id| {
            let file = format!("{}/music-2/corpus/{id}.pcm", cache());
            let bytes = fs::read(&file).unwrap_or_else(|error| panic!("{id}: {error}"));
            (
                Source::Reduced("reference-music"),
                *id,
                sounds::read(&bytes),
            )
        })
        .collect();
    check(&table);
}

/// The windows of one sound: from, to in s, and the true tempo.
type Windows = &'static [(f64, f64, f64)];

/// The tempo windows of the 6 drum sounds. A window after a change starts 8 s after it: the
/// tracker needs 2 runs of 128 blocks and more. The windows of the spike `clock`
/// (`tests/support/mod.rs:90-108`), with no window in the break.
const TEMPO_WINDOWS: [(&str, Windows); 6] = [
    ("click_120", &[(5.0, 30.0, 120.0)]),
    ("house_128", &[(5.0, 30.0, 128.0)]),
    ("break_174", &[(5.0, 30.0, 174.0)]),
    ("step_100_126", &[(5.0, 14.0, 100.0), (22.0, 30.0, 126.0)]),
    ("breakdown_124", &[(5.0, 10.0, 124.0), (28.0, 30.0, 124.0)]),
    ("quiet_110", &[(8.0, 30.0, 110.0)]),
];
/// The largest distance in ms of the median kick delay of a sound from `KICK_DELAY_MS`.
/// 1 block is 16.7 ms.
const KICK_DELAY_LIMIT_MS: f64 = 7.0;
/// The largest median error of `corrected_bpm()` in a window, as a part of the true tempo.
const CORRECTED_LIMIT: f64 = 0.005;

/// The median of a list, or `None` for an empty list.
fn median(values: &[f64]) -> Option<f64> {
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    sorted.get(sorted.len() / 2).copied()
}

/// The time in s at the end of the block of each new kick event, from 5 s on.
fn kick_times(values: &[Values]) -> Vec<f64> {
    let mut seen = 0;
    let mut times = Vec::new();
    for values in values {
        let at = values.block as f64 * audio::HOP as f64 / f64::from(audio::RATE);
        if values.events.kick > seen && at >= 5.0 {
            times.push(at);
        }
        seen = values.events.kick;
    }
    times
}

/// The median distance in ms from each true beat to the end of the block of its kick event,
/// for the kick events in 1/4 beat of a true beat.
fn kick_delay_ms(values: &[Values], beats_s: &[f64], bpm: f64) -> Option<f64> {
    let quarter_s = 15.0 / bpm;
    let delays: Vec<f64> = kick_times(values)
        .iter()
        .filter_map(|at| {
            beats_s
                .iter()
                .map(|beat| at - beat)
                .min_by(|a, b| a.abs().total_cmp(&b.abs()))
                .filter(|distance| distance.abs() <= quarter_s)
        })
        .map(|distance| distance * 1000.0)
        .collect();
    median(&delays)
}

/// A change of the parameters.
type Change = fn(&mut Parameters);

/// The values of each block of a sound with these parameters.
fn analyse(samples: &[f32], parameters: Parameters) -> Vec<Values> {
    let mut analyser = Analyser::new(parameters);
    sounds::blocks(samples)
        .iter()
        .map(|block| *analyser.push(block))
        .collect()
}

/// The kick events and `corrected_bpm()` against the true beats of the 6 drum sounds, with
/// `Parameters::default()`. Then, with no assert, the delay of the kick events with other
/// values of each parameter that the kick reads.
#[test]
#[cfg_attr(
    debug_assertions,
    ignore = "slow in the debug profile: `cargo test --release` runs it"
)]
fn the_kick_events_and_the_corrected_tempo_meet_the_true_beats() {
    let mut outside = Vec::new();
    let sounds: Vec<(&str, Vec<f32>, Vec<f64>, Windows)> = TEMPO_WINDOWS
        .iter()
        .map(|(id, windows)| {
            let beats_s = sounds::beats(id)
                .iter()
                .map(|at| *at as f64 / f64::from(audio::RATE))
                .collect();
            (*id, sounds::samples(id), beats_s, *windows)
        })
        .collect();
    let first_bpm = |windows: &[(f64, f64, f64)]| windows.first().map_or(120.0, |w| w.2);
    for (id, samples, beats_s, windows) in &sounds {
        let values = analyse(samples, Parameters::default());
        let delay = kick_delay_ms(&values, beats_s, first_bpm(windows));
        println!(
            "{id}: kick delay {delay:.2?} ms, KICK_DELAY_MS {}",
            audio::KICK_DELAY_MS
        );
        if delay.is_none_or(|delay| {
            (delay - f64::from(audio::KICK_DELAY_MS)).abs() > KICK_DELAY_LIMIT_MS
        }) {
            outside.push(format!("{id}: the kick delay {delay:?} ms"));
        }
        for (from_s, to_s, bpm) in *windows {
            let inside = values.iter().filter(|values| {
                let at = values.block as f64 * audio::HOP as f64 / f64::from(audio::RATE);
                at >= *from_s && at < *to_s
            });
            let (mut raw, mut corrected) = (Vec::new(), Vec::new());
            for values in inside {
                if let (Some(plain), Some(better)) =
                    (values.tempo.bpm, values.tempo.corrected_bpm())
                {
                    raw.push(f64::from(plain) / bpm - 1.0);
                    corrected.push(f64::from(better) / bpm - 1.0);
                }
            }
            let (raw, corrected) = (median(&raw), median(&corrected));
            println!(
                "{id} {from_s} to {to_s} s, {bpm} BPM: median error of bpm {:+.3?} %, of corrected_bpm() {:+.3?} %",
                raw.map(|error| error * 100.0),
                corrected.map(|error| error * 100.0)
            );
            // Above 144 BPM the tracker gives the half tempo: the error to the half tempo.
            let error = if *bpm <= 144.0 {
                corrected
            } else {
                corrected.map(|error| 2.0 * (error + 1.0) - 1.0)
            };
            if error.is_none_or(|error| error.abs() > CORRECTED_LIMIT) {
                outside.push(format!(
                    "{id} {from_s} to {to_s} s: the error of corrected_bpm() {error:?}"
                ));
            }
        }
    }

    // The measurement for the lead: the median of the 6 kick delays with other parameters.
    let base = Parameters::default();
    let changes: [(&str, Change); 9] = [
        ("default", |_| {}),
        ("rise 0.25", |p| p.kick.rise = 0.25),
        ("rise 1", |p| p.kick.rise = 1.0),
        ("level 0.25", |p| p.kick.level = 0.25),
        ("level 0.75", |p| p.kick.level = 0.75),
        ("mean_ms 100", |p| p.kick.mean_ms = 100.0),
        ("mean_ms 400", |p| p.kick.mean_ms = 400.0),
        ("max_hz 80", |p| p.kick.max_hz = 80.0),
        ("max_hz 200", |p| p.kick.max_hz = 200.0),
    ];
    println!("| kick setting | median of the 6 sounds (ms) | each sound (ms) | kicks from 5 s |");
    println!("|---|---|---|---|");
    for (name, change) in changes {
        let mut parameters = base;
        change(&mut parameters);
        let (mut each, mut kicks) = (Vec::new(), 0);
        for (_, samples, beats_s, windows) in &sounds {
            let values = analyse(samples, parameters);
            kicks += kick_times(&values).len();
            each.push(kick_delay_ms(&values, beats_s, first_bpm(windows)).unwrap_or(f64::NAN));
        }
        let mut sorted = each.clone();
        sorted.sort_by(f64::total_cmp);
        let middle = (sorted[2] + sorted[3]) / 2.0;
        let each: Vec<String> = each.iter().map(|delay| format!("{delay:.1}")).collect();
        println!("| {name} | {middle:.2} | {} | {kicks} |", each.join(", "));
    }

    // A tempo that is not finite or not above zero gives no corrected tempo.
    for bpm in [
        None,
        Some(0.0),
        Some(-10_000.0),
        Some(f32::INFINITY),
        Some(f32::NEG_INFINITY),
    ] {
        let corrected = Tempo {
            bpm,
            confidence: 0.0,
        }
        .corrected_bpm();
        if corrected.is_some() {
            outside.push(format!("bpm {bpm:?}: corrected_bpm() {corrected:?}"));
        }
    }
    assert!(outside.is_empty(), "{}", outside.join("\n"));
}
