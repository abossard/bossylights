//! Show file rows: a row with a Wave of an old build, and a round trip of
//! a cue that refers to a later row and of the cues of a song.

use cue_stacks::Show;
use engine_core::{ChannelNumbers, Color, Lights, PatchCommand, Pixels, Text, Universes, Unopened};
use rig::Patch;
use show_file::{read, write};

#[test]
fn a_saved_row_with_a_wave_is_broken_also_beside_a_cue_and_if_one_is_null() {
    let empty = Patch::new(Universes::new(1).unwrap(), Lights::new(8).unwrap());
    let file = write(&empty, &Show::new()).unwrap();
    for fields in [
        r#""cue":{"entries":[{"light":1,"count":1,"values":{}}]},"pattern":null"#,
        r#""cue":null,"pattern":{"Wave":{"target":{"Group":{"group":"front"}},"period":1,"palette":{"Cue":{"look":3}}}}"#,
        r#""pattern":{"Wave":{"target":{"Matrix":{"fixture":1}},"period":1,"palette":{"Inline":[{"red":65535,"green":0,"blue":0}]}}}"#,
    ] {
        let row = format!(r#""looks": [{{"look":1,"name":"wave",{fields}}}], "rules": "#);
        let old = file.replace(r#""rules": "#, &row);
        assert!(
            matches!(read(&old, &empty), Err(Unopened::Broken { .. })),
            "{fields}"
        );
    }
}

#[test]
#[expect(
    clippy::indexing_slicing,
    reason = "the JSON fixture uses named fields"
)]
fn a_cue_that_refers_to_a_later_row_and_the_cues_of_a_song_open_and_round_trip() {
    let empty = Patch::new(Universes::new(1).unwrap(), Lights::new(8).unwrap());
    // A one-cell RGB strip. The row that refers occurs before the cue stack that it plays.
    let patch = empty
        .update(
            PatchCommand::PatchStrip {
                name: Text::new("cell").unwrap(),
                pixels: Pixels::try_from(1).unwrap(),
                color: Color::Rgb,
                at: ChannelNumbers {
                    universe: 1,
                    address: 1,
                },
            },
            &[],
        )
        .unwrap()
        .0
        .unwrap();
    let mut file: serde_json::Value =
        serde_json::from_str(&write(&patch, &Show::new()).unwrap()).unwrap();
    let cue = serde_json::json!({"look":3,"name":"red","cue":{"entries":[
        {"light":1,"count":1,"values":{"colour":{"red":100,"green":0,"blue":0}}}
    ]}});
    let refers = serde_json::json!({"look":2,"name":"refers","cue":{"entries":[],"refers_to":3}});
    file["song_shows"] = serde_json::json!([{"song": "ab".repeat(32), "cues": [
        {"time": 11_000, "length": 4_000, "look": 3, "pinned": true, "fade_in": 2, "under": 1,
            "phase": {"label": "Drop", "number": 1, "offset": 1_000}},
        {"time": 5_000, "length": 500, "look": 3},
    ]}]);
    for show in [serde_json::json!([cue]), serde_json::json!([refers, cue])] {
        file["looks"] = show;
        let (rig, show) = read(&file.to_string(), &empty).unwrap();
        let canonical = write(&rig, &show).unwrap();
        let written: serde_json::Value = serde_json::from_str(&canonical).unwrap();
        assert_eq!(written["song_shows"], file["song_shows"]);
        assert_eq!(read(&canonical, &empty), Ok((rig, show)));
    }
}
