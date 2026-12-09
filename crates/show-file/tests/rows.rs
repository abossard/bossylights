//! Show file rows: the count limit of looks, one definition per row, and a round trip of
//! waves, swatches and sequences that refer to later rows.

use engine_core::{
    ChannelNumbers, Color, Definition, LOOKS, Light, Lights, PatchCommand, Pixels, Refusal,
    SavedLook, Step, Target, Text, Universes, Unopened,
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
            .map(|id| format!(r#"{{"look":{id},"name":"rest","step":{{"target":{{"Light":{{"light":1}}}},"values":{{}}}}}}"#))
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
        r#""step":{"target":{"Light":{"light":1}},"values":{}},"sequence":null"#,
        r#""step":null,"sequence":{"items":[{"look":3}]}"#,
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
    let step = serde_json::json!({"look":3,"name":"red","step":{
        "target":{"Light":{"light":1}},"values":{},"swatches":[{"red":65535,"green":0,"blue":0}]
    }});
    let wave = serde_json::json!({"look":2,"name":"wave","pattern":{"Wave":{
        "target":{"Group":{"group":"front"}},"period":2,"palette":{"Step":{"look":3}}
    }}});
    let parent = serde_json::json!({"look":1,"name":"parent","sequence":{"items":[{"look":2}]}});

    let inline = serde_json::json!({"look":2,"name":"inline","pattern":{"Wave":{
        "target":{"Group":{"group":"front"}},"period":1,"palette":{"Inline":[{"red":1,"green":2,"blue":3}]}
    }}});
    for looks in [
        serde_json::json!([step]),
        serde_json::json!([inline]),
        serde_json::json!([parent, wave, step]),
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
    let step = SavedLook {
        look: 9,
        name: Text::new("rest").unwrap(),
        definition: Definition::Step(
            Step {
                target: Target::Fixture { fixture: 1 },
                values: Light::DARK,
            }
            .into(),
        ),
    };
    let step_file = write(&patch, &Looks::new().put(step, &patch).unwrap(), &[]).unwrap();
    let sequence = r#"{"look":1,"name":"parent","sequence":{"items":[{"look":9}]}}"#;
    let whole = step_file.replace("\"looks\": [", &format!("\"looks\": [\n    {sequence},"));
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
fn a_step_or_a_wave_with_four_swatches_fits_the_room_of_a_step_row() {
    use engine_core::{
        AuthoredStep, Palette, Pattern, Period, Position, Rgb, Swatches, WaveTarget, Wheel,
    };
    let name = Text::new(&"\u{1}".repeat(Text::MOST)).unwrap();
    let white = Rgb {
        red: u16::MAX,
        green: u16::MAX,
        blue: u16::MAX,
    };
    let swatches = Swatches::new(&[white; Swatches::MOST]).unwrap();
    // LOOKS_ROOM keeps this room for every step row, its line separator and the settings.
    let room = (show_file::LOOKS_ROOM - show_file::RULES_MOST) / LOOKS - 6;
    for definition in [
        Definition::Step(AuthoredStep {
            target: Target::Group { group: name },
            values: Light {
                intensity: Some(u16::MAX),
                colour: Some(white),
                zoom: Some(u16::MAX),
                position: Some(Position {
                    pan: u16::MAX,
                    tilt: u16::MAX,
                }),
                gobos: [Some(u8::MAX); Wheel::COUNT],
            },
            swatches,
        }),
        Definition::Pattern(Pattern::Wave {
            target: WaveTarget::Group { group: name },
            period: Period::new(32).unwrap(),
            palette: Palette::Inline(swatches),
        }),
    ] {
        let saved = SavedLook {
            look: u16::MAX,
            name,
            definition,
        };
        let line = serde_json::to_string(&saved).unwrap();
        assert!(line.len() <= room, "{} bytes", line.len());
    }
}
