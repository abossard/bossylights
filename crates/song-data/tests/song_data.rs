//! SONG-DATA: the public API of the crate. The crate reads the analysis of a song and the corrections of Musicky and of Bossylights, and it writes nothing.
//! The shared examples are a copy of `docs/song-corrections-examples.json` of Musicky: each program calculates the same results.
//!
//! - `project(&Analysis, &[(Source, Track)], &[Source]) -> Song`. `Analysis`, `Track`, `Source` and `Label` deserialize from the form of the files.
//! - `Reader::new(support).song(path, audio hash, length in s, grid of VirtualDJ, hash of a file) -> Found` and `changed()`.
//! - `Reader::waveform(path, audio hash, length in s, hash of a file) -> Option<Waveform>`, from the raw analysis `QLC+/edm-analysis/<id>.json`.

use serde_json::{Value, json};
use song_data::{
    Analysis, Found, Grid, Label, Reader, START_ORDER, Song, Source, Track, Waveform, project,
};
use std::fs;
use std::path::{Path, PathBuf};

fn from<T: serde::de::DeserializeOwned>(value: &Value) -> T {
    serde_json::from_value(value.clone()).unwrap_or_else(|error| panic!("{error}: {value}"))
}

/// The phases as the examples write them.
fn sections(song: &Song) -> Vec<(u64, u64, Label, Source)> {
    song.phases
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
    project(&from::<Analysis>(&analysis_of_examples()), &tracks, &order)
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
        assert_eq!(sections(&song), expected(result), "{name}");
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
            .phases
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

const INDEX: &str = "QLC+/edm-analysis/index.json";
fn final_file() -> String {
    format!("QLC+/edm-analysis/final/{ID}.json")
}
fn corrections(program: &str) -> String {
    format!("Musicky/corrections/{ID}/{program}.json")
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
    // (what, path in the index, a correction with the hash, length of the song, hash of the file in the index, found)
    let cases = [
        (
            "the hash of a correction, also after the file moved",
            "/Other/Moved.mp3",
            true,
            100.0,
            None,
            true,
        ),
        ("the same path", SONG, false, LENGTH + 0.9, None, true),
        (
            "the same path, another length",
            SONG,
            false,
            LENGTH + 2.0,
            Some(AUDIO),
            false,
        ),
        (
            "the same file name and hash",
            ELSEWHERE,
            false,
            LENGTH - 0.9,
            Some(AUDIO),
            true,
        ),
        (
            "the same file name and hash, another length",
            ELSEWHERE,
            false,
            LENGTH - 2.0,
            Some(AUDIO),
            false,
        ),
        (
            "the same file name, other audio",
            ELSEWHERE,
            false,
            LENGTH,
            Some(OTHER),
            false,
        ),
        (
            "another file name",
            "/Other/Another.mp3",
            false,
            LENGTH,
            Some(AUDIO),
            false,
        ),
    ];
    for (what, indexed, corrected, length, file, found) in cases {
        let folder = analyzed("match");
        write(&folder, INDEX, &index_of(indexed));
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
        let got = sections(&song(&folder, None));
        assert_eq!(
            got,
            [
                (0, 8, Label::Intro, Source::Analysis),
                (8, 16, Label::Breakdown, Source::Bossylights),
                (16, 24, Label::Drop, Source::Analysis),
                (24, 32, Label::Outro, Source::Analysis)
            ],
            "{what}"
        );
    }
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
    format!("QLC+/edm-analysis/{ID}.json")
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
