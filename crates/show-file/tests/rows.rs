//! Show file rows: the count limit of looks, one definition per row, and a round trip of
//! waves and swatches that refer to later rows.

use engine_core::{
    ChannelNumbers, Color, Definition, LOOKS, Lights, PatchCommand, Pixels, Refusal, SavedLook,
    Text, Universes, Unopened,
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
        r#""cue":{"entries":[{"light":1,"count":1,"values":{}}]},"pattern":null"#,
        r#""cue":null,"pattern":{"Wave":{"target":{"Group":{"group":"front"}},"period":1,"palette":{"Cue":{"look":3}}}}"#,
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
    // A one-cell RGB strip. The wave row occurs before the cue of its palette.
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
    let inline = serde_json::json!({"look":2,"name":"inline","pattern":{"Wave":{
        "target":{"Group":{"group":"front"}},"period":1,"palette":{"Inline":[{"red":1,"green":2,"blue":3}]}
    }}});
    for looks in [
        serde_json::json!([cue]),
        serde_json::json!([inline]),
        serde_json::json!([wave, cue]),
    ] {
        file["looks"] = looks;
        let (rig, looks, outputs) = read(&file.to_string(), &empty).unwrap();
        let canonical = write(&rig, &looks, &outputs).unwrap();
        assert_eq!(read(&canonical, &empty), Ok((rig, looks, outputs)));
    }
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
    // LOOKS_ROOM keeps this room for every look row and its line separator, beside the other
    // parts of the looks. A longer cue row takes the rest from the room of the patch.
    let room = (show_file::LOOKS_ROOM - show_file::BESIDE_ROWS_ROOM) / LOOKS - 6;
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

/// The text of a file of this crate, from its path in the crate.
fn source(path: &str) -> String {
    std::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(path)).unwrap()
}

/// The text of one test: its doc comment, its attribute and its body.
/// The doc comment starts after the blank line before the test.
/// The body ends at the first closing brace in column 0. The text is empty if the file has no such test.
fn text_of(source: &str, name: &str) -> String {
    let Some(at) = source.find(&format!("fn {name}(")) else {
        return String::new();
    };
    let start = source[..at].rfind("\n\n").map_or(0, |blank| blank + 2);
    let end = source[at..]
        .find("\n}\n")
        .map_or(source.len(), |close| at + close + 2);
    source[start..end].to_string()
}

fn is_word(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_'
}

/// True when `needle` is in `text` and no word character follows it.
fn has_whole_name(text: &str, needle: &str) -> bool {
    text.match_indices(needle).any(|(at, _)| {
        !text[at + needle.len()..]
            .bytes()
            .next()
            .is_some_and(is_word)
    })
}

/// True when an `assert!` in `text` compares the length of a value with `room`.
fn asserts_the_length_within_the_room(text: &str) -> bool {
    text.match_indices("assert!(").any(|(at, _)| {
        let arguments = &text[at + "assert!(".len()..];
        let arguments = &arguments[..arguments.find(';').unwrap_or(arguments.len())];
        arguments.match_indices(".len()").any(|(len, _)| {
            arguments[len + ".len()".len()..]
                .trim_start()
                .strip_prefix("<=")
                .is_some_and(|rest| rest.trim_start().starts_with("room"))
        })
    })
}

/// The room of a row is `LOOKS_ROOM` less the sum of all other rooms. The test takes the room from `show_file::LOOKS_ROOM`
/// and checks the length of the row against it. A test that subtracts each room by name breaks, or goes wrong without an error, when a room is new.
#[test]
fn the_room_of_a_row_is_the_looks_room_less_the_one_sum_of_the_other_rooms() {
    const NAME: &str = "a_wave_with_four_swatches_fits_the_room_of_a_row";
    let wave = text_of(&source("tests/rows.rs"), NAME);
    assert!(!wave.is_empty(), "tests/rows.rs has the test {NAME}");
    assert!(
        has_whole_name(&wave, "show_file::LOOKS_ROOM"),
        "{NAME} takes the room of a row from `show_file::LOOKS_ROOM`"
    );
    assert!(
        asserts_the_length_within_the_room(&wave),
        "{NAME} still checks the length of the row against the room"
    );
}
