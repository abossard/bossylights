//! Show file rows: the count limit of cue stacks, a row with a Wave of an old build, and a round trip of
//! a cue that refers to a later row.

use cue_stacks::Show;
use engine_core::{
    CUES, ChannelNumbers, Color, Lights, PatchCommand, Pixels, Refusal, Text, Universes, Unopened,
};
use rig::Patch;
use show_file::{read, write};

#[test]
fn the_reader_stops_decoding_cues_at_the_count_limit() {
    let empty = Patch::new(Universes::new(1).unwrap(), Lights::new(8).unwrap());
    let file = write(&empty, &Show::new(), &[]).unwrap();
    // The next element is valid JSON, but could never deserialize as a cue stack.
    // Only a reader that stops decoding at the limit can report TooManyCues.
    for count in [CUES - 1, CUES, CUES + 1] {
        let mut rows: Vec<_> = (1..=count)
            .map(|id| format!(r#"{{"look":{id},"name":"rest","cue":{{"entries":[{{"light":1,"count":1,"values":{{}}}}]}}}}"#))
            .collect();
        rows.push("null".into());
        let text = file.replace(
            r#""rules": "#,
            &format!(r#""looks": [{}], "rules": "#, rows.join(",")),
        );
        let result = read(&text, &empty);
        if count < CUES {
            assert!(matches!(result, Err(Unopened::Broken { .. })));
        } else {
            assert_eq!(
                result,
                Err(Unopened::Refused {
                    reason: Refusal::TooManyCues { most: CUES as u16 }
                })
            );
            // Count before decoding any other part of an oversized project.
            let invalid_modes = text.replace(r#""modes": {}"#, r#""modes": false"#);
            assert_eq!(read(&invalid_modes, &empty), result);
        }
    }
}

#[test]
fn a_saved_row_with_a_wave_is_broken_also_beside_a_cue_and_if_one_is_null() {
    let empty = Patch::new(Universes::new(1).unwrap(), Lights::new(8).unwrap());
    let file = write(&empty, &Show::new(), &[]).unwrap();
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
fn a_cue_that_refers_to_a_later_row_opens_and_round_trips() {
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
        serde_json::from_str(&write(&patch, &Show::new(), &[]).unwrap()).unwrap();
    let cue = serde_json::json!({"look":3,"name":"red","cue":{"entries":[
        {"light":1,"count":1,"values":{"colour":{"red":100,"green":0,"blue":0}}}
    ]}});
    let refers = serde_json::json!({"look":2,"name":"refers","cue":{"entries":[],"refers_to":3}});
    for show in [serde_json::json!([cue]), serde_json::json!([refers, cue])] {
        file["looks"] = show;
        let (rig, show, outputs) = read(&file.to_string(), &empty).unwrap();
        let canonical = write(&rig, &show, &outputs).unwrap();
        assert_eq!(read(&canonical, &empty), Ok((rig, show, outputs)));
    }
}
