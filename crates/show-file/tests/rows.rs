//! Show file rows: the count limit of looks, one definition per row, and a round trip of
//! waves, swatches and sequences that refer to later rows.

use engine_core::{
    ChannelNumbers, Color, Cue, CueEntry, CueValues, Definition, LOOKS, Lights, PatchCommand,
    Pixels, Refusal, SavedLook, Text, Universes, Unopened,
};
use looks::Looks;
use rig::{Patch, Whole};
use show_file::{read, write};
use std::num::NonZeroU16;

#[test]
fn the_reader_stops_decoding_looks_at_the_count_limit() {
    let empty = Patch::new(
        Universes::new(1).unwrap(),
        Lights::new(8).unwrap(),
        Whole(|_| NonZeroU16::MIN),
    );
    let file = write(&empty, &Looks::new(), &[]).unwrap();
    // The next element is valid JSON, but could never deserialize as a look.
    // Only a reader that stops decoding at the limit can report TooManyLooks.
    for count in [LOOKS - 1, LOOKS, LOOKS + 1] {
        let mut rows: Vec<_> = (1..=count)
            .map(|id| format!(r#"{{"look":{id},"name":"rest","cue":{{"entries":[{{"light":1,"count":1,"values":{{}}}}]}}}}"#))
            .collect();
        rows.push("null".into());
        let text = file.replace(
            r#""looks": []"#,
            &format!(r#""looks": [{}]"#, rows.join(",")),
        );
        let result = read(&text, &empty);
        if count < LOOKS {
            assert!(matches!(result, Err(Unopened::Broken { .. })));
        } else {
            assert_eq!(
                result,
                Err(Unopened::Refused {
                    reason: Refusal::TooManyLooks { most: LOOKS as u16 }
                })
            );
            // Count before decoding any other part of an oversized project.
            let invalid_modes = text.replace(r#""modes": {}"#, r#""modes": false"#);
            assert_eq!(read(&invalid_modes, &empty), result);
        }
    }
}

#[test]
fn a_saved_row_with_two_definition_keys_is_broken_even_if_one_is_null() {
    let empty = Patch::new(
        Universes::new(1).unwrap(),
        Lights::new(8).unwrap(),
        Whole(|_| NonZeroU16::MIN),
    );
    let file = write(&empty, &Looks::new(), &[]).unwrap();
    for fields in [
        r#""cue":{"entries":[{"light":1,"count":1,"values":{}}]},"sequence":null"#,
        r#""cue":null,"sequence":{"items":[{"look":3}]}"#,
    ] {
        let row = format!(r#""looks": [{{"look":1,"name":"two",{fields}}}]"#);
        let both = file.replace(r#""looks": []"#, &row);
        assert!(
            matches!(read(&both, &empty), Err(Unopened::Broken { .. })),
            "{fields}"
        );
    }
}

#[test]
#[expect(
    clippy::indexing_slicing,
    reason = "the JSON fixture uses named fields"
)]
fn waves_and_swatches_open_and_round_trip_together() {
    let empty = Patch::new(
        Universes::new(1).unwrap(),
        Lights::new(8).unwrap(),
        Whole(|_| NonZeroU16::MIN),
    );
    // A one-cell RGB strip. Parent rows occur before both of their children.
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
        serde_json::from_str(&write(&patch, &Looks::new(), &[]).unwrap()).unwrap();
    file["groups"] = serde_json::json!([{"name":"front","members":[{"Fixture":{"fixture":1}}]}]);
    let cue = serde_json::json!({"look":3,"name":"red","cue":{"entries":[
        {"light":1,"count":1,"values":{"colour":{"red":100,"green":0,"blue":0}}}
    ]}});
    let wave = serde_json::json!({"look":2,"name":"wave","pattern":{"Wave":{
        "target":{"Group":{"group":"front"}},"period":2,"palette":{"Cue":{"look":3}}
    }}});
    let parent = serde_json::json!({"look":1,"name":"parent","sequence":{"items":[{"look":2}]}});

    let inline = serde_json::json!({"look":2,"name":"inline","pattern":{"Wave":{
        "target":{"Group":{"group":"front"}},"period":1,"palette":{"Inline":[{"red":1,"green":2,"blue":3}]}
    }}});
    for looks in [
        serde_json::json!([cue]),
        serde_json::json!([inline]),
        serde_json::json!([parent, wave, cue]),
    ] {
        file["looks"] = looks;
        let (rig, looks, outputs) = read(&file.to_string(), &empty).unwrap();
        let canonical = write(&rig, &looks, &outputs).unwrap();
        assert_eq!(read(&canonical, &empty), Ok((rig, looks, outputs)));
    }
}

#[test]
fn saved_sequences_can_refer_to_later_rows() {
    let empty = Patch::new(
        Universes::new(1).unwrap(),
        Lights::new(8).unwrap(),
        Whole(|_| NonZeroU16::MIN),
    );
    let patch = empty
        .update(
            PatchCommand::PatchStrip {
                name: Text::new("PAR").unwrap(),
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
    let rest = CueEntry {
        light: 1,
        count: 1,
        values: CueValues::default(),
    };
    let cue = SavedLook {
        look: 9,
        name: Text::new("rest").unwrap(),
        definition: Definition::Cue(Cue::new(&[rest]).unwrap()),
    };
    let cue_file = write(&patch, &Looks::new().put(cue, &patch).unwrap(), &[]).unwrap();
    let sequence = r#"{"look":1,"name":"parent","sequence":{"items":[{"look":9}]}}"#;
    let whole = cue_file.replace("\"looks\": [", &format!("\"looks\": [\n    {sequence},"));
    // Compare with the patch as reopened, not the patch as built.
    let (reopened, read_back, outputs) = read(&whole, &empty).unwrap();
    assert_eq!(read_back.all().len(), 2);
    let canonical = write(&patch, &read_back, &outputs).unwrap();
    assert_eq!(read(&canonical, &empty), Ok((reopened, read_back, outputs)));
}

#[test]
fn the_longest_sequence_fits_its_reserved_room() {
    use engine_core::{Percent, Repeat, Sequence, SequenceItem, Speed, Use, Width};
    let item = SequenceItem {
        look: u16::MAX,
        width: Width::MOST,
        transition: Percent::MOST,
        usage: Use {
            speed: Speed::Double,
            repeat: Repeat::Once,
            spread: Percent::MOST,
        },
    };
    let saved = SavedLook {
        look: u16::MAX,
        name: Text::new(&"\u{1}".repeat(Text::MOST)).unwrap(),
        definition: Definition::Sequence(Sequence::new(&[item; Sequence::MOST]).unwrap()),
    };
    let line = serde_json::to_string(&saved).unwrap();
    assert!(line.len() <= show_file::LOOK_MOST, "{} bytes", line.len());
}

#[test]
fn a_wave_with_four_swatches_fits_the_room_of_a_row() {
    use engine_core::{Palette, Pattern, Period, Rgb, Swatches, WaveTarget};
    let name = Text::new(&"\u{1}".repeat(Text::MOST)).unwrap();
    let white = Rgb {
        red: u16::MAX,
        green: u16::MAX,
        blue: u16::MAX,
    };
    let swatches = Swatches::new(&[white; Swatches::MOST]).unwrap();
    // LOOKS_ROOM keeps this room for every look row and its line separator, beside the
    // settings, the buttons, the priority levels, the Fade outs, the solo groups and the orders. A longer sequence or cue row takes the rest from the room of the patch.
    let room = (show_file::LOOKS_ROOM
        - show_file::RULES_MOST
        - show_file::EXECUTE_ROOM
        - show_file::PRIORITIES_ROOM
        - show_file::FADE_OUTS_ROOM
        - show_file::SOLO_GROUPS_ROOM
        - show_file::CHASE_ORDERS_ROOM)
        / LOOKS
        - 6;
    let saved = SavedLook {
        look: u16::MAX,
        name,
        definition: Definition::Pattern(Pattern::Wave {
            target: WaveTarget::Group { group: name },
            period: Period::new(32).unwrap(),
            palette: Palette::Inline(swatches),
        }),
    };
    let line = serde_json::to_string(&saved).unwrap();
    assert!(line.len() <= room, "{} bytes", line.len());
}
