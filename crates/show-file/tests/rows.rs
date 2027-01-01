//! Show file rows: a round trip of a cue that contains a later cue stack and of the cues of a song.

use cue_stacks::Show;
use engine_core::{ChannelNumbers, Color, Lights, PatchCommand, Pixels, Text, Universes};
use rig::Patch;
use show_file::{read, write};

#[test]
#[expect(
    clippy::indexing_slicing,
    reason = "the JSON fixture uses named fields"
)]
fn a_cue_that_contains_a_later_cue_stack_and_the_cues_of_a_song_open_and_round_trip() {
    let empty = Patch::new(Universes::new(1).unwrap(), Lights::new(8).unwrap());
    // A one-cell RGB strip. The cue that contains the cue stack occurs before it.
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
    let stack = |id: u16, cue: serde_json::Value| {
        [
            serde_json::json!({"id": id, "is": {"Stack": {"name": format!("stack {id}")}}}),
            serde_json::json!({"id": id, "is": {"Cue": cue}}),
        ]
    };
    let red = stack(
        3,
        serde_json::json!({"stack": 3, "values": {"rows": [{
            "on": [{"kind": "Fixture", "id": 1}],
            "what": {"Colour": {"red": 100, "green": 0, "blue": 0}},
        }]}}),
    );
    let contains = stack(
        2,
        serde_json::json!({"stack": 2, "contains": [{"stack": 3, "advance": "AsCues"}]}),
    );
    let page = serde_json::json!({"id": 1, "is": {"Page": {}}});
    file["song_shows"] = serde_json::json!([{"song": "ab".repeat(32), "cues": [
        {"time": 11_000, "length": 4_000, "look": 3, "pinned": true, "fade_in": 2, "under": 1,
            "phase": {"label": "Drop", "number": 1, "offset": 1_000}},
        {"time": 5_000, "length": 500, "look": 3},
    ]}]);
    for stacks in [red.to_vec(), [contains, red].concat()] {
        file["things"] = stacks.into_iter().chain([page.clone()]).collect();
        let (rig, show) = read(&file.to_string(), &empty).unwrap();
        let canonical = write(&rig, &show).unwrap();
        let written: serde_json::Value = serde_json::from_str(&canonical).unwrap();
        assert_eq!(written["song_shows"], file["song_shows"]);
        assert_eq!(read(&canonical, &empty), Ok((rig, show)));
    }
}
