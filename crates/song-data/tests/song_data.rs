//! SONG-DATA: the public API of the crate. The crate reads the analysis of a song and the corrections of Musicky and of Bossylights, and it writes only the file of Bossylights.
//! The shared examples are a copy of `docs/song-corrections-examples.json` of Musicky: each program calculates the same results.
//!
//! - `save(musicky, id, &SongId { audio, path, seconds }, &[Part], analysis: &[Part], now) -> io::Result<()>` writes `corrections/<id>/bossylights.json`. The song has it back in `Song::saved`, and `Song::below` has the phases without it.
//! - Each section of that file has in `analysis` what the parts `analysis` of `save` say in its range. A part with `Part::changed` keeps the field of the file instead. `Part::changed` of `Song::saved` says that the field and the analysis now differ.
//! - `project(&Analysis, &[(Source, Track)], &[Source]) -> Song`. `Analysis`, `Track`, `Source` and `Label` deserialize from the form of the files.
//! - `Reader::new(musicky).song(path, audio hash, length in s, grid of VirtualDJ, hash of a file) -> Found` and `changed()`.
//! - `Reader::waveform(path, audio hash, length in s, hash of a file) -> Option<Waveform>`, from the raw analysis `edm-analysis/<id>.json`.

use serde_json::{Value, json};
use song_data::{
    Analysis, Folder, Found, Grid, Label, Part, Phase, Reader, START_ORDER, Song, SongId, Songs,
    Source, Track, Waveform, default_folder, project, save,
};
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

fn from<T: serde::de::DeserializeOwned>(value: &Value) -> T {
    serde_json::from_value(value.clone()).unwrap_or_else(|error| panic!("{error}: {value}"))
}

/// The phases as the examples write them. `Song::below` has them without the corrections of
/// Bossylights, which are in `Song::saved`: a part of `expected` from Bossylights is in its place.
fn sections(song: &Song, expected: &[(u64, u64, Label, Source)]) -> Vec<(u64, u64, Label, Source)> {
    let bar = |time: f64| (time - song.grid.first_downbeat) / (4.0 * song.grid.period) + 1e-6;
    let own: Vec<_> = (expected.iter().copied())
        .filter(|&(_, _, _, source)| source == Source::Bossylights)
        .filter(|&(start, end, label, _)| {
            song.saved.iter().any(|part| {
                let (from, to) = (bar(part.start).round(), bar(part.end).round());
                part.label == label && from <= start as f64 && end as f64 <= to
            })
        })
        .collect();
    let mut all = places(&song.below);
    for &(start, end, _, _) in &own {
        all = (all.into_iter())
            .flat_map(|(from, to, label, source)| {
                [(from, to.min(start)), (from.max(end), to)]
                    .into_iter()
                    .filter(|(from, to)| from < to)
                    .map(move |(from, to)| (from, to, label, source))
            })
            .collect();
    }
    all.extend(own);
    all.sort_unstable_by_key(|&(start, ..)| start);
    all
}

fn places(phases: &[Phase]) -> Vec<(u64, u64, Label, Source)> {
    phases
        .iter()
        .map(|phase| {
            (
                phase.start_bar as u64,
                phase.end_bar as u64,
                phase.label,
                phase.from,
            )
        })
        .collect()
}

fn expected(result: &Value) -> Vec<(u64, u64, Label, Source)> {
    result["sections"]
        .as_array()
        .unwrap()
        .iter()
        .map(|section| {
            (
                section["start_bar"].as_u64().unwrap(),
                section["end_bar"].as_u64().unwrap(),
                from(&section["label"]),
                from(&section["from"]),
            )
        })
        .collect()
}

fn examples() -> Value {
    serde_json::from_str(include_str!("fixtures/song-corrections-examples.json")).unwrap()
}

/// The analysis of the examples in the form of `final/<id>.json`, with a confidence for each section, an energy for each bar and one event.
fn analysis_of_examples() -> Value {
    let mut analysis = examples()["analysis"].clone();
    let bars = analysis
        .as_object_mut()
        .unwrap()
        .remove("bars")
        .unwrap()
        .as_u64()
        .unwrap();
    for (section, confidence) in analysis["sections"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .zip([91, 50, 88])
    {
        section["confidence"] = json!(confidence);
    }
    analysis["schema"] = json!("qlcplus-edm-final/3");
    analysis["events"] = json!([{ "kind": "drop", "bar": 8, "time": 16.5 }]);
    analysis["bars"] =
        json!({ "energy": (0..bars).map(|bar| bar as f64 / 32.0).collect::<Vec<_>>() });
    analysis
}

fn projected(case: &Value) -> Song {
    let order: Vec<Source> = from(&case["order"]);
    let tracks: Vec<(Source, Track)> = case["tracks"]
        .as_object()
        .unwrap()
        .iter()
        .map(|(source, track)| (from(&json!(source)), from(track)))
        .collect();
    project(
        &from::<Analysis>(&analysis_of_examples()),
        &tracks,
        &order,
        None,
    )
}

#[test]
fn each_shared_example_gives_its_result() {
    let examples = examples();
    let cases = examples["cases"].as_array().unwrap();
    assert_eq!(cases.len(), 15);
    for case in cases {
        let (name, result, song) = (&case["name"], &case["result"], projected(case));
        assert_eq!(
            song.grid_from,
            from::<Source>(&result["grid"]["from"]),
            "{name}"
        );
        assert!(
            (song.grid.first_downbeat - result["grid"]["first_downbeat"].as_f64().unwrap()).abs()
                < 1e-9,
            "{name}: bar 1 at {}",
            song.grid.first_downbeat
        );
        assert_eq!(song.bars as u64, result["bars"].as_u64().unwrap(), "{name}");
        let result = expected(result);
        assert_eq!(sections(&song, &result), result, "{name}");
    }
}

#[test]
fn confidence_energy_and_events_follow_the_analysis_and_the_grid() {
    let examples = examples();
    let case = |name: &str| {
        examples["cases"]
            .as_array()
            .unwrap()
            .iter()
            .find(|case| case["name"].as_str().unwrap().starts_with(name))
            .unwrap()
            .clone()
    };
    // A phase has the confidence of the analysis only when it starts where its section of the analysis starts. A correction has none.
    let split = projected(&case("A correction inside a section"));
    assert_eq!(
        split
            .below
            .iter()
            .map(|phase| phase.confidence)
            .collect::<Vec<_>>(),
        [Some(91), Some(50), None, None, Some(88)]
    );
    // A grid with bars of 4 s: each new bar takes the energy of the old bar at its middle, and the event goes to the nearest new bar.
    let slow = projected(&case(
        "The beat grid and the sections can come from different sources",
    ));
    assert_eq!(
        slow.energy
            .iter()
            .map(|&energy| f64::from(energy))
            .collect::<Vec<_>>(),
        (0..16)
            .map(|bar| f64::from(2 * bar + 1) / 32.0)
            .collect::<Vec<_>>()
    );
    assert_eq!(
        slow.events
            .iter()
            .map(|event| event.bar as u64)
            .collect::<Vec<_>>(),
        [4]
    );
}

#[test]
fn a_selected_grid_counts_before_the_order_and_the_corrections_stay() {
    let mut analysis = analysis_of_examples();
    analysis["grid"]["confidence"] = json!(60);
    let drop = json!([{ "start": 4.5, "end": 8.5, "label": "drop" }]);
    let tracks: [(Source, Track); 2] = [
        (
            Source::Musicky,
            json!({ "grid": { "period": 1.0, "first_downbeat": 0.5 }, "sections": drop }),
        ),
        (
            Source::VirtualDj,
            json!({ "grid": { "period": 0.5, "first_downbeat": 1.0 }, "sections": [] }),
        ),
    ]
    .map(|(source, track)| (source, from(&track)));
    // (the selected source, the source whose grid counts, bar 1, the confidence, the bars of the correction)
    for (selected, counts, bar_1, confidence, bars) in [
        (None, Source::Musicky, 0.5, None, (1, 2)),
        (Some(Source::Musicky), Source::Musicky, 0.5, None, (1, 2)),
        (
            Some(Source::VirtualDj),
            Source::VirtualDj,
            1.0,
            None,
            (2, 4),
        ),
        (
            Some(Source::Analysis),
            Source::Analysis,
            0.5,
            Some(60),
            (2, 4),
        ),
        // It has no grid, so the order counts.
        (
            Some(Source::Bossylights),
            Source::Musicky,
            0.5,
            None,
            (1, 2),
        ),
    ] {
        let song = project(
            &from::<Analysis>(&analysis),
            &tracks,
            &START_ORDER,
            selected,
        );
        let corrected: Vec<_> = (song.below.iter())
            .filter(|phase| phase.from == Source::Musicky)
            .map(|phase| (phase.start_bar, phase.end_bar))
            .collect();
        assert_eq!(
            (
                song.grid_from,
                song.grid.first_downbeat,
                song.grid_confidence
            ),
            (counts, bar_1, confidence),
            "{selected:?}"
        );
        assert_eq!(corrected, [bars], "{selected:?}");
    }
}

#[test]
fn the_start_order_of_the_sources() {
    assert_eq!(
        START_ORDER[..],
        [
            Source::Bossylights,
            Source::Musicky,
            Source::VirtualDj,
            Source::Analysis
        ]
    );
}

const AUDIO: [u8; 32] = [0xab; 32];
const ID: &str = "0123456789abcdef";
const SONG: &str = "/Music/Example.mp3";
/// The length of the song of the examples, in s.
const LENGTH: f64 = 64.5;

fn support(name: &str) -> PathBuf {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join(name);
    let _ = fs::remove_dir_all(&folder);
    fs::create_dir_all(&folder).unwrap();
    folder
}

/// Writes a file new beside its place and renames it there, as each program that writes the song data does.
fn write(support: &Path, file: &str, text: &str) {
    let path = support.join(file);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path.with_extension("new"), text).unwrap();
    fs::rename(path.with_extension("new"), path).unwrap();
}

const INDEX: &str = "edm-analysis/index.json";
fn final_file() -> String {
    format!("edm-analysis/final/{ID}.json")
}
fn corrections(program: &str) -> String {
    format!("corrections/{ID}/{program}.json")
}

/// The analysis of the examples as the file has it: its beats are 12 ms late.
fn late_analysis() -> Value {
    let mut analysis = analysis_of_examples();
    analysis["grid"]["first_downbeat"] = json!(0.512);
    analysis["events"] = json!([{ "kind": "drop", "bar": 2, "time": 4.505 }]);
    analysis
}

fn index_of(path: &str) -> String {
    json!({ ID: { "path": path, "title": "Example", "duration": LENGTH } }).to_string()
}

fn track(program: &str, more: Value) -> String {
    let mut track = json!({ "schema": "song-corrections/1", "program": program, "saved": "2026-12-23T07:31:00.000Z", "song": { "id": ID, "audio": "ab".repeat(32) } });
    track
        .as_object_mut()
        .unwrap()
        .extend(more.as_object().unwrap().clone());
    track.to_string()
}

fn analyzed(name: &str) -> PathBuf {
    let folder = support(name);
    write(&folder, INDEX, &index_of(SONG));
    write(&folder, &final_file(), &late_analysis().to_string());
    folder
}

fn read(
    support: &Path,
    path: &str,
    length: f64,
    virtualdj: Option<Grid>,
    file: Option<[u8; 32]>,
) -> Found {
    Reader::new(support.to_path_buf()).song(
        Path::new(path),
        AUDIO,
        length,
        virtualdj,
        &|_: &Path| file,
    )
}

fn song(support: &Path, virtualdj: Option<Grid>) -> Song {
    let Found::Read(song) = read(support, SONG, LENGTH, virtualdj, None) else {
        panic!("no song data")
    };
    song
}

#[test]
fn a_song_matches_by_its_hash_then_its_path_then_its_file_name_and_hash() {
    const ELSEWHERE: &str = "/Other/Example.mp3";
    const OTHER: [u8; 32] = [1; 32];
    // (what, path in the index, hash in the index, a correction with the hash, length of the song, hash of the file in the index, found)
    let cases = [
        (
            "the hash of a correction, also after the file moved",
            "/Other/Moved.mp3",
            None,
            true,
            100.0,
            None,
            true,
        ),
        ("the same path", SONG, None, false, LENGTH + 0.9, None, true),
        (
            "the same path, another length",
            SONG,
            None,
            false,
            LENGTH + 2.0,
            Some(AUDIO),
            false,
        ),
        (
            "the same file name and hash",
            ELSEWHERE,
            None,
            false,
            LENGTH - 0.9,
            Some(AUDIO),
            true,
        ),
        (
            "the same file name and hash, another length",
            ELSEWHERE,
            None,
            false,
            LENGTH - 2.0,
            Some(AUDIO),
            false,
        ),
        (
            "the same file name, other audio",
            ELSEWHERE,
            None,
            false,
            LENGTH,
            Some(OTHER),
            false,
        ),
        (
            "another file name",
            "/Other/Another.mp3",
            None,
            false,
            LENGTH,
            Some(AUDIO),
            false,
        ),
        (
            "the hash in the index, with another file name and length",
            "/Other/Another.mp3",
            Some("ab"),
            false,
            100.0,
            None,
            true,
        ),
        (
            "the same file name and hash, but the index has another hash",
            ELSEWHERE,
            Some("01"),
            false,
            LENGTH,
            Some(AUDIO),
            false,
        ),
    ];
    for (what, indexed, hashed, corrected, length, file, found) in cases {
        let folder = analyzed("match");
        let mut index: Value = serde_json::from_str(&index_of(indexed)).unwrap();
        if let Some(byte) = hashed {
            index[ID]["audio"] = json!(byte.repeat(32));
        }
        write(&folder, INDEX, &index.to_string());
        if corrected {
            write(
                &folder,
                &corrections("musicky"),
                &track("musicky", json!({ "sections": [] })),
            );
        }
        let got = read(&folder, SONG, length, None, file);
        assert!(
            if found {
                matches!(got, Found::Read(_))
            } else {
                matches!(got, Found::None)
            },
            "{what}"
        );
    }
    // The path alone finds the song: the desk makes no hash for it.
    let folder = analyzed("match-path");
    let got = Reader::new(folder).song(Path::new(SONG), AUDIO, LENGTH, None, &|path: &Path| {
        panic!("a hash of {path:?}")
    });
    assert!(matches!(got, Found::Read(_)));
}

#[test]
fn a_new_form_and_a_file_that_is_not_json_give_their_reason() {
    let folder = support("forms");
    assert!(
        matches!(read(&folder, SONG, LENGTH, None, None), Found::None),
        "no files"
    );
    write(&folder, INDEX, &index_of(SONG));
    let mut newer = late_analysis();
    newer["schema"] = json!("qlcplus-edm-final/4");
    write(&folder, &final_file(), &newer.to_string());
    assert!(matches!(
        read(&folder, SONG, LENGTH, None, None),
        Found::NewForm
    ));
    write(&folder, &final_file(), "{");
    assert!(matches!(
        read(&folder, SONG, LENGTH, None, None),
        Found::Unread
    ));
    write(&folder, &final_file(), &late_analysis().to_string());
    let mut index: Value = serde_json::from_str(&index_of(SONG)).unwrap();
    index["0000000000000000"] = json!({ "path": SONG, "duration": null });
    write(&folder, INDEX, &index.to_string());
    assert!(
        matches!(read(&folder, SONG, LENGTH, None, None), Found::Read(_)),
        "a broken entry of the index takes no other song"
    );
    write(&folder, INDEX, "{");
    assert!(
        matches!(read(&folder, SONG, LENGTH, None, None), Found::Unread),
        "a broken index"
    );
}

#[test]
fn bar_1_and_the_bars_are_for_the_complete_file() {
    // Bar 1 of the analysis is at 32.5 s, its last bar ends at 96.5 s, and the file ends at 110.5 s.
    let folder = analyzed("complete");
    let mut analysis = late_analysis();
    analysis["grid"]["first_downbeat"] = json!(32.512);
    write(&folder, &final_file(), &analysis.to_string());
    write(&folder, INDEX, &index_of(SONG).replace("64.5", "110.5"));
    let Found::Read(song) = read(&folder, SONG, 110.5, None, None) else {
        panic!("no song data")
    };
    assert!(
        (song.grid.first_downbeat - 0.5).abs() < 1e-9,
        "{}",
        song.grid.first_downbeat
    );
    assert_eq!((song.bars, song.energy.len()), (55, 55));
    assert_eq!(
        places(&song.below),
        [
            (0, 24, Label::Intro, Source::Analysis),
            (24, 40, Label::Drop, Source::Analysis),
            (40, 55, Label::Outro, Source::Analysis),
        ]
    );
}

#[test]
fn the_12_ms_come_off_the_analysis_only() {
    let folder = analyzed("late");
    let analysis = song(&folder, None);
    assert_eq!(analysis.grid_from, Source::Analysis);
    assert!(
        (analysis.grid.first_downbeat - 0.5).abs() < 1e-9,
        "{}",
        analysis.grid.first_downbeat
    );
    // The grid of VirtualDJ stays as it is. The event of the analysis is 12 ms earlier, so it goes to bar 2 of this grid and not to bar 3.
    let virtualdj = song(
        &folder,
        Some(Grid {
            period: 0.5,
            first_downbeat: 1.5,
        }),
    );
    assert_eq!(
        (virtualdj.grid_from, virtualdj.grid.first_downbeat),
        (Source::VirtualDj, 1.5)
    );
    assert_eq!(
        virtualdj
            .events
            .iter()
            .map(|event| event.bar as u64)
            .collect::<Vec<_>>(),
        [1]
    );
    write(
        &folder,
        &corrections("bossylights"),
        &track(
            "bossylights",
            json!({ "grid": { "bpm": 120, "period": 0.5, "first_downbeat": 1.0 } }),
        ),
    );
    let corrected = song(
        &folder,
        Some(Grid {
            period: 0.5,
            first_downbeat: 1.5,
        }),
    );
    assert_eq!(
        (corrected.grid_from, corrected.grid.first_downbeat),
        (Source::Bossylights, 1.0)
    );
}

#[test]
fn a_broken_correction_and_an_unknown_part_are_ignored() {
    let drop = json!({ "start": 16.5, "end": 32.5, "label": "breakdown" });
    let mut newer: Value =
        serde_json::from_str(&track("musicky", json!({ "sections": [drop] }))).unwrap();
    newer["schema"] = json!("song-corrections/2");
    for (what, musicky) in [
        ("not JSON", "{".to_string()),
        ("another form", newer.to_string()),
    ] {
        let folder = analyzed("broken");
        write(&folder, &corrections("musicky"), &musicky);
        write(
            &folder,
            &corrections("bossylights"),
            &track(
                "bossylights",
                json!({ "sections": [{ "start": 0, "end": 8.5, "label": "chorus" }, drop] }),
            ),
        );
        let result = [
            (0, 8, Label::Intro, Source::Analysis),
            (8, 16, Label::Breakdown, Source::Bossylights),
            (16, 24, Label::Drop, Source::Analysis),
            (24, 32, Label::Outro, Source::Analysis),
        ];
        assert_eq!(sections(&song(&folder, None), &result), result, "{what}");
    }
}

/// 2026-12-23T07:31:00.000Z, as [`track`] has it.
const SAVED: Duration = Duration::from_secs(1_798_011_060);

/// The parts of [`late_analysis`] as the desk reads them, for the analysis of a Save.
fn said() -> Vec<Part> {
    from(&json!([
        { "start": 0.5, "end": 16.5, "label": "intro" },
        { "start": 16.5, "end": 48.5, "label": "drop" },
        { "start": 48.5, "end": 64.5, "label": "outro" }
    ]))
}

fn saves(support: &Path, parts: &[Part], analysis: &[Part], now: Duration) -> bool {
    let song = SongId {
        audio: AUDIO,
        path: Path::new(SONG),
        seconds: LENGTH,
    };
    save(
        support,
        Some(ID),
        &song,
        parts,
        analysis,
        SystemTime::UNIX_EPOCH + now,
    )
    .is_ok()
}

fn json_in(support: &Path, program: &str) -> Value {
    serde_json::from_slice(&fs::read(support.join(corrections(program))).unwrap()).unwrap()
}

#[test]
fn each_shared_example_with_bossylights_gives_its_result_after_a_save() {
    let mut saved = 0;
    for case in examples()["cases"].as_array().unwrap() {
        let Some(own) = case["tracks"].get("bossylights") else {
            continue;
        };
        saved += 1;
        let folder = support("examples");
        // Save writes the sections. A grid of the file stays.
        if own.get("grid").is_some() {
            let grid = json!({ "grid": own["grid"] });
            write(
                &folder,
                &corrections("bossylights"),
                &track("bossylights", grid),
            );
        }
        let parts = from::<Track>(own).sections;
        assert!(saves(&folder, &parts, &[], SAVED), "{}", case["name"]);
        let mut again = case.clone();
        again["tracks"]["bossylights"] = json_in(&folder, "bossylights");
        let result = expected(&case["result"]);
        let name = &case["name"];
        assert_eq!(sections(&projected(&again), &result), result, "{name}");
    }
    assert_eq!(saved, 6);
}

#[test]
fn a_save_changes_only_the_sections_of_its_own_file() {
    let breakdown = json!({ "start": 8.5, "end": 32.5, "label": "breakdown" });
    let part = [from::<Part>(&breakdown)];
    // The section as the file has it: with what the analysis says in its range, and nothing outside it.
    let mut drop = breakdown;
    drop["analysis"] = json!([
        { "start": 8.5, "end": 16.5, "label": "intro" },
        { "start": 16.5, "end": 32.5, "label": "drop" }
    ]);
    let own = |more: Value| Some(track("bossylights", more));
    let grid = json!({ "bpm": 120, "period": 0.5, "first_downbeat": 0.5 });
    let old = json!([{ "start": 0, "end": 8.5, "label": "drop" }]);
    let mut newer: Value =
        serde_json::from_str(&track("bossylights", json!({ "sections": old }))).unwrap();
    newer["schema"] = json!("song-corrections/2");
    // The fields that the file has after the Save. `None`: there is no file.
    let written =
        |more: Value| Some(serde_json::from_str::<Value>(&track("bossylights", more)).unwrap());
    // The file before, the parts that Save writes, and the file after: an error when the Save fails and the file stays.
    for (name, before, parts, after) in [
        (
            "no folder",
            None,
            &part[..],
            Ok(written(json!({ "sections": [drop] }))),
        ),
        (
            "an unknown field stays, and the old section goes",
            own(json!({ "sections": old, "note": { "by": "hand" } })),
            &part[..],
            Ok(written(
                json!({ "sections": [drop], "note": { "by": "hand" } }),
            )),
        ),
        (
            "a grid stays",
            own(json!({ "sections": old, "grid": grid })),
            &part[..],
            Ok(written(json!({ "sections": [drop], "grid": grid }))),
        ),
        ("a new form", Some(newer.to_string()), &part[..], Err(())),
        (
            "a new form and no part",
            Some(newer.to_string()),
            &[][..],
            Err(()),
        ),
        ("not JSON", Some("{".to_string()), &part[..], Err(())),
        (
            "the last part goes",
            own(json!({ "sections": old })),
            &[][..],
            Ok(None),
        ),
        (
            "the last part goes, and a grid stays",
            own(json!({ "sections": old, "grid": grid })),
            &[][..],
            Ok(written(json!({ "sections": [], "grid": grid }))),
        ),
        ("no part and no file", None, &[][..], Ok(None)),
    ] {
        let folder = analyzed("save");
        let file = folder.join(corrections("bossylights"));
        let musicky = track(
            "musicky",
            json!({ "sections": [{ "start": 48.5, "end": 64.5, "label": "buildup" }] }),
        );
        if let Some(before) = &before {
            write(&folder, &corrections("musicky"), &musicky);
            write(&folder, &corrections("bossylights"), before);
        }
        assert_eq!(
            saves(&folder, parts, &said(), SAVED),
            after.is_ok(),
            "{name}"
        );
        let Ok(after) = after else {
            assert_eq!(
                fs::read_to_string(&file).unwrap(),
                before.unwrap(),
                "{name}"
            );
            continue;
        };
        if before.is_some() {
            assert_eq!(
                fs::read_to_string(folder.join(corrections("musicky"))).unwrap(),
                musicky,
                "{name}: the file of Musicky"
            );
        }
        assert!(
            !file.with_extension("new").exists(),
            "{name}: the new file has its name"
        );
        assert_eq!(file.exists(), after.is_some(), "{name}");
        if let Some(mut after) = after {
            after["song"]["path"] = json!(SONG);
            after["song"]["seconds"] = json!(LENGTH);
            assert_eq!(json_in(&folder, "bossylights"), after, "{name}");
        }
        let song = song(&folder, None);
        assert_eq!(song.id, ID, "{name}");
        let times = |parts: &[Part]| -> Vec<(f64, f64, Label)> {
            parts
                .iter()
                .map(|part| (part.start, part.end, part.label))
                .collect()
        };
        assert_eq!(times(&song.saved), times(parts), "{name}: the saved parts");
        let last = if before.is_some() {
            (24, 32, Label::Buildup, Source::Musicky)
        } else {
            (24, 32, Label::Outro, Source::Analysis)
        };
        assert_eq!(
            places(&song.below),
            [
                (0, 8, Label::Intro, Source::Analysis),
                (8, 24, Label::Drop, Source::Analysis),
                last
            ],
            "{name}: the phases without Bossylights"
        );
    }

    // The time of the Save, also on the last day of February in a leap year.
    for (now, saved) in [
        (SAVED, "2026-12-23T07:31:00.000Z"),
        (
            Duration::from_millis(1_835_481_599_999),
            "2028-02-29T23:59:59.999Z",
        ),
    ] {
        let folder = support("time");
        assert!(saves(&folder, &part, &said(), now));
        assert_eq!(json_in(&folder, "bossylights")["saved"], json!(saved));
    }
}

#[test]
fn a_correction_is_marked_when_the_analysis_in_its_range_is_another_one() {
    let part =
        |start: f64, end: f64, label: &str| json!({ "start": start, "end": end, "label": label });
    // Bossylights has a breakdown from 16.5 s to 32.5 s. At its Save the analysis said Drop there. The bars of the analysis have 2 s from 0.5 s.
    let then = Some(json!([part(16.5, 32.5, "drop")]));
    let off_bar = Some(json!([part(16.2, 32.9, "drop")]));
    let later = Some(Grid {
        period: 0.5,
        first_downbeat: 1.25,
    });
    let same = [(0, 8, "intro"), (8, 24, "drop"), (24, 32, "outro")];
    let moved = [(0, 10, "intro"), (10, 24, "drop"), (24, 32, "outro")];
    let relabeled = [(0, 8, "intro"), (8, 24, "buildup"), (24, 32, "outro")];
    let outside = [(0, 8, "intro"), (8, 20, "drop"), (20, 32, "outro")];
    // The sections of the analysis now, in bars, the field of the file, the grid of VirtualDJ and the mark.
    for (name, now, field, virtualdj, changed) in [
        ("equal", same, then.clone(), None, false),
        ("equal on the nearest bar", same, off_bar, None, false),
        ("a border moved inside", moved, then.clone(), None, true),
        ("a label changed", relabeled, then.clone(), None, true),
        ("a change outside", outside, then.clone(), None, false),
        ("no field", moved, None, None, false),
        ("another grid", same, then.clone(), later, false),
        ("another grid, a border", moved, then.clone(), later, true),
    ] {
        let folder = analyzed("mark");
        let mut analysis = late_analysis();
        analysis["sections"] = now
            .iter()
            .map(|(start_bar, end_bar, label)| {
                json!({ "start_bar": start_bar, "end_bar": end_bar, "label": label })
            })
            .collect();
        write(&folder, &final_file(), &analysis.to_string());
        let mut breakdown = part(16.5, 32.5, "breakdown");
        if let Some(field) = field {
            breakdown["analysis"] = field;
        }
        write(
            &folder,
            &corrections("bossylights"),
            &track("bossylights", json!({ "sections": [breakdown] })),
        );
        let song = song(&folder, virtualdj);
        assert_eq!(song.saved[0].changed, changed, "{name}: the saved part");
    }
}

#[test]
fn a_save_keeps_what_the_analysis_said_for_each_correction_with_the_mark() {
    let part =
        |start: f64, end: f64, label: &str| json!({ "start": start, "end": end, "label": label });
    let section = |mut part: Value, analysis: Value| {
        part["analysis"] = analysis;
        part
    };
    let folder = analyzed("kept");
    // The analysis says Intro and Drop where the first 2 fields say Outro and Buildup. The third field is as the analysis says.
    let third = json!([part(32.5, 48.5, "drop"), part(48.5, 64.5, "outro")]);
    let sections = [
        section(
            part(8.5, 16.5, "breakdown"),
            json!([part(8.5, 16.5, "outro")]),
        ),
        section(
            part(16.5, 32.5, "breakdown"),
            json!([part(16.5, 32.5, "buildup")]),
        ),
        section(part(32.5, 64.5, "buildup"), third.clone()),
    ];
    write(
        &folder,
        &corrections("bossylights"),
        &track("bossylights", json!({ "sections": sections })),
    );
    let marks = |parts: &[Part]| -> Vec<(f64, bool)> {
        parts
            .iter()
            .map(|part| (part.start, part.changed))
            .collect()
    };
    let mut parts = song(&folder, None).saved;
    assert_eq!(marks(&parts), [(8.5, true), (16.5, true), (32.5, false)]);
    // The operator makes a Drop over the start of the second part: the rest of that part keeps its mark.
    parts[1].start = 20.5;
    parts.insert(1, from(&part(16.5, 20.5, "drop")));
    assert!(saves(&folder, &parts, &said(), SAVED));
    let file = json_in(&folder, "bossylights");
    let field = |start: f64| {
        let sections = file["sections"].as_array().unwrap();
        let section = sections.iter().find(|each| each["start"] == json!(start));
        section.unwrap()["analysis"].clone()
    };
    let labels = |start| -> Vec<Value> {
        let field = field(start);
        let parts = field.as_array().unwrap().iter();
        parts.map(|part| part["label"].clone()).collect()
    };
    assert_eq!(labels(8.5), [json!("outro")], "kept");
    assert_eq!(
        labels(20.5),
        [json!("buildup")],
        "kept: the part with the same label and the largest overlap"
    );
    assert_eq!(field(16.5), json!([part(16.5, 20.5, "drop")]), "new");
    assert_eq!(field(32.5), third, "not changed");
    assert_eq!(
        marks(&song(&folder, None).saved),
        [(8.5, true), (16.5, false), (20.5, true), (32.5, false)],
        "a Save of one correction ends no other mark"
    );
}

#[test]
fn each_write_and_each_removal_changes_what_the_reader_watches() {
    let folder = analyzed("changed");
    write(&folder, &corrections("musicky"), "{}");
    let reader = Reader::new(folder.clone());
    assert!(
        reader.changed() == reader.changed(),
        "no change without a write"
    );
    let files = [
        INDEX.to_string(),
        final_file(),
        corrections("musicky"),
        corrections("bossylights"),
    ];
    for file in &files {
        let before = reader.changed();
        write(&folder, file, "{}");
        assert!(reader.changed() != before, "a write of {file}");
    }
    let before = reader.changed();
    fs::remove_file(folder.join(corrections("musicky"))).unwrap();
    assert!(reader.changed() != before, "a removal");
}

fn raw_file() -> String {
    format!("edm-analysis/{ID}.json")
}

/// The raw analysis as the file has it: its bar starts are 12 ms late, and it has `NaN` where it has no value, which a strict JSON reader refuses.
/// Its title has the letters `NaN` and one quote after a backslash. The list of the vocal is the shortest one.
fn raw(schema: &str, rate: u32) -> String {
    format!(
        r#"{{"schema": "{schema}", "title": "The 12\" BaNaNa", "peaks": {{"rate": {rate}, "values": [0, 0.5, NaN, 2.0, 1.0]}},
        "bars": {{"start": [1.012, 3.012, 5.012, 7.012], "levels": {{"kick": [1.0, NaN, 0.0, 1.0], "hihat": [0.8, 0.8, 0.8, 0.8], "bass": [0.2, 0.2, 0.2, 0.2],
        "instruments": [0.4, NaN, 0.4, 0.4], "vocal": [0.6, 0.6, 0.6], "loud": [1.0, 1.0, 1.0, 1.0]}}}}}}"#
    )
}

fn waveform(support: &Path, path: &str, file: Option<[u8; 32]>) -> Option<Waveform> {
    Reader::new(support.to_path_buf()).waveform(Path::new(path), AUDIO, LENGTH, &|_: &Path| file)
}

#[test]
fn the_waveform_has_the_peaks_and_the_stems_of_the_raw_analysis() {
    let folder = analyzed("waveform");
    write(&folder, &raw_file(), &raw("qlcplus-edm-analysis/1", 20));
    let read = waveform(&folder, SONG, None).expect("the waveform of the song");
    assert_eq!(read.rate, 20);
    // 255 is the highest peak of the song, and no value is 0.
    let peaks = &read.peaks;
    assert_eq!((peaks.len(), peaks[0], peaks[2], peaks[3]), (5, 0, 0, 255));
    assert!(
        (63..=64).contains(&peaks[1]) && (127..=128).contains(&peaks[4]),
        "{peaks:?}"
    );
    // The levels are kick, bass, instruments, vocal and hihat. The shortest list ends the bars.
    assert_eq!(
        read.bars.iter().map(|bar| bar.levels).collect::<Vec<_>>(),
        [
            [255, 51, 102, 153, 204],
            [0, 51, 0, 153, 204],
            [0, 51, 102, 153, 204]
        ]
    );
    for (bar, start) in read.bars.iter().zip([1.0, 3.0, 5.0]) {
        assert!((bar.start - start).abs() < 1e-9, "{}", bar.start);
    }
    // The song matches as for its phases: also by its file name and its audio hash.
    assert!(waveform(&folder, "/Elsewhere/Example.mp3", Some(AUDIO)).is_some());
    assert!(waveform(&folder, "/Elsewhere/Example.mp3", None).is_none());
}

#[test]
fn a_song_has_no_waveform_without_a_raw_analysis_that_the_desk_knows() {
    let folder = analyzed("no-waveform");
    assert!(waveform(&folder, SONG, None).is_none(), "no raw file");
    for (schema, rate) in [
        ("qlcplus-edm-analysis/2", 20),
        ("qlcplus-edm-analysis/1", 0),
    ] {
        write(&folder, &raw_file(), &raw(schema, rate));
        assert!(
            waveform(&folder, SONG, None).is_none(),
            "{schema}, rate {rate}"
        );
    }
}

#[test]
fn a_folder_says_how_many_songs_it_has_or_what_is_wrong_with_it() {
    let one = analyzed("folders-one");
    write(&one, &corrections("musicky"), &track("musicky", json!({})));
    let closed = analyzed("folders-closed");
    write(&closed, &corrections("musicky"), "{}");
    let cannot_read = |mode| {
        for name in ["edm-analysis", "corrections"] {
            fs::set_permissions(closed.join(name), fs::Permissions::from_mode(mode)).unwrap();
        }
    };
    cannot_read(0o000);
    let cases = [
        ("1 song", one.clone(), Songs::Count(1)),
        ("no folder", one.join("wrong"), Songs::NotFound),
        ("a file", one.join(INDEX), Songs::NotFound),
        (
            "a folder that the desk cannot read",
            closed.clone(),
            Songs::Unread,
        ),
    ];
    for (what, musicky, songs) in cases {
        let reader = Reader::new(musicky.clone());
        let folder = |name: &str| Folder {
            path: musicky.join(name),
            songs,
        };
        assert_eq!(reader.analyses(), folder("edm-analysis"), "{what}");
        assert_eq!(reader.corrected(), folder("corrections"), "{what}");
    }
    cannot_read(0o755);
    assert_eq!(default_folder(&one), one.join("Musicky"));
}
