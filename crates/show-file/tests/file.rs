//! The show file: a patch written and read back is the same patch; a file that fails a
//! check of the commands is not read; one change of a fixture is one line.

use cue_stacks::Show;
use engine_core::{
    BeatOffset, Bpm, BpmRange, ChannelNumbers, Color, Control, ControlValue, Controls, Cue,
    CueChannels, CueColour, CueEntry, CueGroupEntry, CuePosition, CueValues, Light, Lights, Member,
    Members, MixRules, OtherEnd, PatchCommand, Pixels, Property, Refusal, ReportPeriod, Rgb,
    SavedCue, Setting, StoredLayout, TempoSource, Text, Universes, Unopened, Wheel,
};
use fixture_library::{Fixture, parse};
use rig::Patch;
use serde_json::Value;
use std::num::NonZeroU8;
use std::path::Path;

fn text(text: &str) -> Text {
    Text::new(text).unwrap()
}

const fn at(universe: u16, address: u16) -> ChannelNumbers {
    ChannelNumbers { universe, address }
}

fn par(name: &str, address: u16) -> PatchCommand {
    PatchCommand::Patch {
        name: text(name),
        maker: text("Generic"),
        model: text("Generic RGB"),
        mode: text("RGB"),
        at: at(1, address),
    }
}

/// A bar of 8 pixels at 2.1: 9 lights, the bar first.
fn bar() -> PatchCommand {
    PatchCommand::Patch {
        name: text("Bar"),
        maker: text("XStatic"),
        model: text("X-240Bar RGB"),
        mode: text("26 Channel"),
        at: at(2, 1),
    }
}

fn strip(pixels: u16) -> PatchCommand {
    PatchCommand::PatchStrip {
        name: text("Strip"),
        pixels: Pixels::try_from(pixels).unwrap(),
        color: Color::Rgbw,
        at: at(2, 100),
    }
}

fn group(name: &str, members: &[Member]) -> PatchCommand {
    PatchCommand::SetGroup {
        name: text(name),
        members: Members::new(members).unwrap(),
    }
}

const fn f(fixture: u16) -> Member {
    Member::Fixture { fixture }
}

const fn l(light: u16) -> Member {
    Member::Light { light }
}

fn definition(file: &str) -> Fixture {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixture-library/tests/definitions");
    parse(file, &std::fs::read(folder.join(file)).unwrap()).unwrap()
}

fn library() -> Vec<Fixture> {
    ["Generic-Generic-RGB.qxf", "XStatic-X-240Bar-RGB.qxf"]
        .map(definition)
        .into()
}

/// The generic PAR, its RGB mode with another default on red: the library changed.
fn changed_library() -> Vec<Fixture> {
    let mut par = definition("Generic-Generic-RGB.qxf");
    for mode in &mut par.modes {
        mode.channels[0].default = Some(9);
    }
    vec![par]
}

fn empty() -> Patch {
    Patch::new(Universes::new(2).unwrap(), Lights::new(64).unwrap())
}

#[test]
fn a_show_with_many_cue_stacks_that_refer_to_one_opens() {
    let empty = Patch::new(Universes::new(18).unwrap(), Lights::MOST);
    let patch = empty
        .update(
            PatchCommand::PatchStrip {
                name: text("wall"),
                pixels: Pixels::try_from(2972).unwrap(),
                color: Color::Rgb,
                at: at(1, 1),
            },
            &[],
        )
        .unwrap()
        .0
        .unwrap();
    let mut project: serde_json::Value =
        serde_json::from_str(&show_file::write(&patch, &Show::new(), &[]).unwrap()).unwrap();
    let mut rows = vec![serde_json::json!({
        "look": 1, "name": "red",
        "cue": {"entries": [
            {"light": 1, "count": 2972, "values": {"colour": {"red": 100, "green": 0, "blue": 0}}}
        ]}
    })];
    rows.extend((2..=403).map(|stack| {
        serde_json::json!({
            "look": stack, "name": format!("refers {stack}"), "cue": {"entries": [], "refers_to": 1}
        })
    }));
    project["looks"] = serde_json::Value::Array(rows);

    let (_, show, _) = show_file::read(&project.to_string(), &empty).unwrap();
    assert_eq!(show.all().len(), 403);
}

/// A command and the library it is sent with.
type Step = (PatchCommand, Vec<Fixture>);

/// `commands` from an empty patch, each with its library; every one is taken.
fn patched(commands: Vec<Step>) -> Patch {
    commands
        .into_iter()
        .fold(empty(), |patch, (command, library)| {
            match patch.update(command, &library) {
                Ok((Some(next), _)) => next,
                Ok((None, _)) => patch,
                Err(reason) => panic!("{command:?}: {reason:?}"),
            }
        })
}

fn lib(command: PatchCommand) -> Step {
    (command, library())
}

/// A show with the real 12-channel Hero followed by a PAR, and the Hero's mode key.
fn hero_and_par() -> (serde_json::Value, String) {
    let hero = parse(
        "Hero.qxf",
        include_bytes!(
            "../../../fixtures/qlcplus/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf"
        ),
    )
    .unwrap();
    let command = PatchCommand::Patch {
        name: text("Hero"),
        maker: text(&hero.maker),
        model: text(&hero.model),
        mode: text("12 Channel"),
        at: at(1, 1),
    };
    let fresh = patched(vec![(command, vec![hero]), lib(par("PAR", 50))]);
    let show: serde_json::Value = serde_json::from_str(&write(&fresh).unwrap()).unwrap();
    let key = show["patch"][0]["mode"].as_str().unwrap().to_owned();
    assert_eq!(show["modes"][&key]["mode"]["pixels"], serde_json::json!([]));
    (show, key)
}

#[test]
fn a_show_with_inconsistent_beam_membership_is_broken() {
    let (show, key) = hero_and_par();
    for (case, invalid) in [
        ("empty membership", serde_json::json!([])),
        ("empty section", serde_json::json!([[2, 3, 4], []])),
        ("duplicate", serde_json::json!([[2, 3, 4, 4], [5, 6, 8, 9]])),
        ("overlap", serde_json::json!([[2, 3, 4], [4, 5, 6, 8, 9]])),
        ("outside mode", serde_json::json!([[2, 3], [5, 12]])),
        ("wrong beam", serde_json::json!([[5, 6], [2, 3]])),
    ] {
        let mut damaged = show.clone();
        damaged["modes"][&key]["mode"]["beams"] = invalid;
        assert!(
            matches!(
                read(&damaged.to_string(), &empty()),
                Err(Unopened::Broken { .. })
            ),
            "{case}"
        );
    }
    let mut with_heads = show;
    with_heads["modes"][&key]["mode"]["pixels"] = serde_json::json!([[2, 3]]);
    assert!(matches!(
        read(&with_heads.to_string(), &empty()),
        Err(Unopened::Broken { .. })
    ));
}

/// A saved mode gets the check a read one does (`Mode::check`): one that fails is refused
/// on open, never loaded and flagged. A grid with spare places opens.
// name, the change to the X-240Bar's saved "26 Channel" (8 heads of R, G, B from channel
// 1), whether it opens
#[test]
fn a_saved_mode_is_checked_as_a_read_one() {
    type Change = fn(&mut serde_json::Value);
    let cases: [(&str, Change, bool); 6] = [
        ("as saved", |_| {}, true),
        (
            "a grid with spare places",
            |mode| mode["layout"] = serde_json::json!({"width": 3, "height": 3}),
            true,
        ),
        (
            "a grid with too few places",
            |mode| mode["layout"] = serde_json::json!({"width": 7, "height": 1}),
            false,
        ),
        (
            "a head past the end",
            |mode| mode["pixels"][7][2] = 26.into(),
            false,
        ),
        (
            "ActsOn past the end",
            |mode| mode["channels"][0]["declared"]["acts_on"] = 26.into(),
            false,
        ),
        (
            // Every cell starts on Green, the last ends on Flash, Red 1 is in no cell.
            "every cell starts one late",
            |mode| {
                mode["pixels"] = (0..8u16)
                    .map(|head| (0..3).map(|c| 2 + 3 * head + c).collect::<Vec<_>>())
                    .collect::<Vec<_>>()
                    .into();
            },
            false,
        ),
    ];
    let saved: serde_json::Value =
        serde_json::from_str(&write(&patched(vec![lib(bar())])).unwrap()).unwrap();
    let key = saved["patch"][0]["mode"].as_str().unwrap().to_owned();
    for (name, change, opens) in cases {
        let mut show = saved.clone();
        change(&mut show["modes"][&key]["mode"]);
        let opened = read(&show.to_string(), &empty());
        assert!(
            if opens {
                opened.is_ok()
            } else {
                matches!(opened, Err(Unopened::Broken { .. }))
            },
            "{name}: {opened:?}"
        );
    }
}

#[test]
fn named_beams_keep_their_targets_when_moved_or_reopened() {
    // The 12-channel mode has three beams. The PAR after it and a group naming that PAR
    // keep the number saved in the file.
    let (mut show, key) = hero_and_par();
    let targets = |patch: &Patch| {
        patch
            .fixtures()
            .iter()
            .map(|f| (f.first, f.lights))
            .collect::<Vec<_>>()
    };
    show["groups"] = serde_json::json!([{"name": "other", "members": [{"Light": {"light": 4}}]}]);
    let saved = read(&show.to_string(), &empty()).unwrap();
    let expected = [(1, 3), (4, 1)];
    assert_eq!(targets(&saved), expected);
    assert_eq!(saved.groups()[0].members, [l(4)]);
    let moved = saved
        .update(
            PatchCommand::Move {
                fixtures: engine_core::Fixtures::new(&[1]).unwrap(),
                at: at(2, 30),
                in_line: false,
            },
            &[],
        )
        .unwrap()
        .0
        .unwrap();
    let again = read(&write(&moved).unwrap(), &empty()).unwrap();
    assert_eq!(targets(&again), expected);
    assert_eq!(again.fixtures()[0].universe, 2);
    assert_eq!(again.groups()[0].members, [l(4)]);
    // A mode with beam sections and no saved beams is broken: no fallback to one light.
    let beams = show["modes"][&key]["mode"]
        .as_object_mut()
        .unwrap()
        .remove("beams");
    assert!(beams.is_some());
    assert!(matches!(
        read(&show.to_string(), &empty()),
        Err(Unopened::Broken { .. })
    ));
}

#[test]
fn a_reopened_fixture_keeps_what_each_channel_declares() {
    // The rig lowers a mode by what each channel declares (its role): a reopened show must
    // lower like the one that was saved, without the library.
    let fixture = definition("Cameo-CLBARL10RGBA.qxf");
    let patch = patched(vec![(
        PatchCommand::Patch {
            name: text("Bar"),
            maker: text(&fixture.maker),
            model: text(&fixture.model),
            mode: text("19-Channel"),
            at: at(1, 37),
        },
        vec![fixture],
    )]);
    let saved_text = write(&patch).unwrap();
    let show: serde_json::Value = serde_json::from_str(&saved_text).unwrap();
    // The keys of the file in the order of show-file-format.md, "The example show": in the text, not a map.
    let keys: Vec<&str> = saved_text
        .lines()
        .filter_map(|line| line.strip_prefix("  \"")?.split('"').next())
        .collect();
    assert_eq!(
        keys,
        [
            "version", "patch", "groups", "looks", "rules", "modes", "outputs"
        ]
    );
    let mode = show["modes"].as_object().unwrap().values().next().unwrap();
    let channels = mode["mode"]["channels"].as_array().unwrap();
    assert_eq!(
        channels[3]["declared"],
        serde_json::json!({"group": "Intensity", "colour": "Red"})
    );
    let read = read(&saved_text, &empty()).unwrap();
    assert_eq!(write(&read).unwrap(), saved_text);
    let (saved, reopened) = (patch.mode(1).unwrap(), read.mode(1).unwrap());
    let roles = |mode: &fixture_library::Mode| -> Vec<_> {
        mode.channels
            .iter()
            .map(fixture_library::Channel::role)
            .collect()
    };
    assert_eq!(roles(reopened), roles(saved));
    assert_eq!(reopened, saved);
}

/// A channel that declares nothing: no `declared` in the file.
const DIMMER: &str = r#"{
        "patch": [{"fixture":1,"name":"Dimmer","mode":"Generic / Dimmer / 1ch","at":{"universe":1,"address":1},"first":1}],
        "groups": [], "looks": [],
        "rules": {"other_end":"Reveal"},
        "modes": {"Generic / Dimmer / 1ch": {"maker":"Generic","model":"Dimmer","mode":{
            "name":"1ch","channels":[{"name":"Dimmer","byte":"Coarse","default":null,"direction":null,"ranges":[]}],
            "pixels":[],"layout":null,"degrees":null
        }}},
        "outputs": []
    }"#;

#[test]
fn a_channel_that_declares_nothing_opens_and_is_written_the_same() {
    let restored = read(DIMMER, &empty()).unwrap();
    let channel = &restored.mode(1).unwrap().channels[0];
    assert_eq!(
        channel.role(),
        fixture_library::Function::Other("Dimmer".into())
    );
    let mut expected: serde_json::Value = serde_json::from_str(DIMMER).unwrap();
    expected["version"] = 1.into();
    let written: serde_json::Value = serde_json::from_str(&write(&restored).unwrap()).unwrap();
    assert_eq!(written, expected);
}

#[test]
fn a_channel_field_the_file_does_not_know_is_refused() {
    for (field, value) in [
        // the role comes from `declared` only
        ("function", serde_json::json!("Dimmer")),
        ("colour", serde_json::json!("Red")),
        (
            "declared",
            serde_json::json!({"preset": "IntensityRed", "smoke": false}),
        ),
    ] {
        let mut show: serde_json::Value = serde_json::from_str(DIMMER).unwrap();
        show["modes"]["Generic / Dimmer / 1ch"]["mode"]["channels"][0][field] = value;
        assert!(
            matches!(
                read(&show.to_string(), &empty()),
                Err(Unopened::Broken { .. })
            ),
            "accepted channel field {field}"
        );
    }
}

/// The file keeps the mode whole, its declarations included, and so every writer.
/// Each control with the setting that `of` gives its number.
fn controls(of: impl Fn(u8) -> Option<Setting>) -> Controls {
    let mut controls = Controls::NONE;
    for control in (1..=Control::COUNT as u8).filter_map(Control::new) {
        controls.set(control, of(control.number()));
    }
    controls
}

/// Controls 1 to 5 have each form of a setting: Off, the ends of the amount, and the ends of the step.
fn each_form() -> Controls {
    controls(|number| match number {
        1 => Some(Setting::Off),
        2 => Some(Setting::Amount(0)),
        3 => Some(Setting::Amount(u16::MAX)),
        4 => Some(Setting::Step(NonZeroU8::MIN)),
        5 => Some(Setting::Step(NonZeroU8::MAX)),
        _ => None,
    })
}

fn assert_same_patch(read: &Patch, original: &Patch) {
    assert_eq!(read.prepare(), original.prepare());
    assert_eq!(read.groups(), original.groups());
    assert_eq!(read.fixtures(), original.fixtures());
    let palettes =
        [read, original].map(|patch| patch.colour_parts_of_palettes().collect::<Vec<_>>());
    assert_eq!(palettes[0], palettes[1]);
    for fixture in original.fixtures() {
        let number = fixture.fixture;
        assert_eq!(read.mode(number), original.mode(number));
        assert_eq!(
            read.definition_text(number),
            original.definition_text(number)
        );
    }
}

#[test]
fn a_patch_written_and_read_back_is_the_same_patch() {
    let cases: Vec<(&str, Vec<Step>)> = vec![
        ("empty", vec![]),
        ("one PAR", vec![lib(par("PAR 1", 37))]),
        (
            "three PARs, the first unpatched: numbers 2 and 3, lights 2 and 3",
            vec![
                lib(par("PAR 1", 1)),
                lib(par("PAR 2", 4)),
                lib(par("PAR 3", 7)),
                lib(PatchCommand::Unpatch {
                    fixtures: engine_core::Fixtures::new(&[1]).unwrap(),
                }),
            ],
        ),
        (
            "unpatched, then a bar: number 1, lights from 4",
            vec![
                lib(par("PAR 1", 1)),
                lib(par("PAR 2", 4)),
                lib(PatchCommand::Unpatch {
                    fixtures: engine_core::Fixtures::new(&[1]).unwrap(),
                }),
                lib(bar()),
            ],
        ),
        (
            "groups in their order, of fixtures and lights",
            vec![
                lib(par("PAR 1", 1)),
                lib(par("PAR 2", 4)),
                lib(bar()),
                lib(group("front", &[f(2), f(1)])),
                lib(group("pixels", &[l(5), l(4), f(3)])),
                lib(group("empty", &[])),
            ],
        ),
        ("a strip, no definition", vec![lib(strip(30))]),
        (
            "a colour palette with each form of a part",
            vec![lib(PatchCommand::StoreColourPalette {
                name: text("Warm"),
                colour: Rgb {
                    red: u16::MAX,
                    green: 0,
                    blue: 0,
                },
                parts: each_form(),
            })],
        ),
        (
            "one fixture in two versions of its mode",
            vec![
                lib(par("PAR 1", 1)),
                (par("PAR 2", 4), changed_library()),
                lib(par("PAR 3", 7)),
            ],
        ),
    ];
    for (case, commands) in cases {
        let patch = patched(commands);
        let file = write(&patch).unwrap();
        let read = read(&file, &empty()).unwrap_or_else(|why| panic!("{case}: {why:?}\n{file}"));
        assert_same_patch(&read, &patch);
        assert_eq!(write(&read).unwrap(), file, "{case}: written again");
    }
}

#[test]
fn a_file_that_fails_a_check_of_the_commands_is_not_read() {
    let two = patched(vec![lib(par("PAR 1", 1)), lib(par("PAR 2", 4))]);
    let file = write(&two).unwrap();
    let row1 = r#"{"fixture":1,"name":"PAR 1","mode":"Generic / Generic RGB / RGB","at":{"universe":1,"address":1},"first":1}"#;
    let row2 = r#"{"fixture":2,"name":"PAR 2","mode":"Generic / Generic RGB / RGB","at":{"universe":1,"address":4},"first":2}"#;
    assert!(file.contains(row1) && file.contains(row2), "{file}");
    let long = "x".repeat(Text::MOST + 1);
    let long_name = format!(r#""name":"{long}""#);
    let refused = |reason| Unopened::Refused { reason };
    // (case, the parts of a colour palette up to the wrong byte, the rest of the parts)
    let parts = [
        ("a part that is no percent, Off or step", r#""1":"On""#, ""),
        ("a part over 100 percent", r#""1":100.5"#, ""),
        ("step 0", r#""1":{"Step":0"#, "}"),
        ("control 33", r#""33""#, ":50"),
    ]
    .map(|(case, wrong, rest)| {
        let through = format!(
            r#""groups": [], "colour_palettes": [{{"name":"Warm","colour":{{"red":0,"green":0,"blue":0}},"parts":{{{wrong}"#
        );
        (case, format!("{through}{rest}}}}}]"), through)
    });
    // The reader reports the line and the column, both from 1, of the last byte that it reads
    // before it stops. `through` is the text of the changed file, from the start of the
    // change, that ends with this byte.
    let broken = |from: &str, to: &str, through: &str| {
        let text = file.replacen(from, to, 1);
        let start = file.find(from).unwrap();
        assert!(text[start..].starts_with(through), "{through}");
        let end = start + through.len();
        Unopened::Broken {
            line: u32::try_from(text[..end].matches('\n').count() + 1).unwrap(),
            column: u32::try_from(end - text[..end].rfind('\n').map_or(0, |at| at + 1)).unwrap(),
        }
    };
    // (case, what is replaced, by what, the text that ends with the last byte that the reader reads)
    let broken_cases = [
        (
            "a version key",
            "\"patch\": ",
            "\"version\": 10, \"patch\": ",
            "\"version\"",
        ),
        (
            "not JSON",
            "\"groups\": []",
            "\"groups\": [",
            "\"groups\": [,",
        ),
        (
            "a key it does not know",
            "\"groups\": []",
            "\"groups\": [], \"devices\": []",
            "\"groups\": [], \"devices\"",
        ),
        (
            "fixture 0",
            r#""fixture":2"#,
            r#""fixture":0"#,
            r#""fixture":0"#,
        ),
        (
            "a name too long",
            r#""name":"PAR 2""#,
            &long_name,
            &long_name,
        ),
    ]
    .into_iter()
    .chain(
        (parts.iter()).map(|(case, to, through)| (*case, "\"groups\": []", &to[..], &through[..])),
    )
    .map(|(case, from, to, through)| (case, from, to, broken(from, to, through)));
    // (case, what is replaced, by what, why the file is not read)
    let cases = [
        (
            "no such mode",
            r#""fixture":2,"name":"PAR 2","mode":"Generic"#,
            r#""fixture":2,"name":"PAR 2","mode":"Other"#,
            refused(Refusal::NoSuchMode),
        ),
        (
            "no such universe",
            r#""universe":1,"address":4"#,
            r#""universe":3,"address":4"#,
            refused(Refusal::NoSuchUniverse { universes: 2 }),
        ),
        (
            "past the end",
            r#""universe":1,"address":4"#,
            r#""universe":2,"address":511"#,
            refused(Refusal::PastTheEnd { channels: 3 }),
        ),
        (
            "light 0",
            r#""first":2"#,
            r#""first":0"#,
            refused(Refusal::NoLightsLeft),
        ),
        (
            "past the last light",
            r#""first":2"#,
            r#""first":65"#,
            refused(Refusal::NoLightsLeft),
        ),
        (
            "on the channels of another",
            r#""universe":1,"address":4"#,
            r#""universe":1,"address":3"#,
            refused(Refusal::Overlaps { fixture: 1 }),
        ),
        (
            "the number of another",
            r#""fixture":2"#,
            r#""fixture":1"#,
            Unopened::Taken { fixture: 1 },
        ),
        (
            "a light of another",
            r#""first":2"#,
            r#""first":1"#,
            Unopened::Taken { fixture: 2 },
        ),
        (
            "a group of a fixture not patched",
            "\"groups\": []",
            r#""groups": [{"name":"front","members":[{"Fixture":{"fixture":9}}]}]"#,
            refused(Refusal::NotPatched),
        ),
        (
            "a group of a light no fixture has",
            "\"groups\": []",
            r#""groups": [{"name":"front","members":[{"Light":{"light":3}}]}]"#,
            refused(Refusal::NoSuchLight),
        ),
    ];
    let wrong: Vec<String> = broken_cases
        .chain(cases)
        .filter_map(|(case, from, to, why)| {
            assert!(file.contains(from), "{case}: {from}");
            let read = read(&file.replacen(from, to, 1), &empty());
            (read != Err(why)).then(|| format!("{case}: {read:?}, wanted {why:?}"))
        })
        .collect();
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn a_change_of_one_fixture_is_one_line_of_the_file() {
    let before = patched(vec![
        lib(par("PAR 1", 1)),
        lib(par("PAR 2", 4)),
        lib(par("PAR 3", 7)),
        lib(group("front", &[f(3), f(1)])),
    ]);
    let cases = [
        (
            "move",
            PatchCommand::Move {
                fixtures: engine_core::Fixtures::new(&[2]).unwrap(),
                at: at(1, 100),
                in_line: false,
            },
        ),
        (
            "rename",
            PatchCommand::Rename {
                fixtures: engine_core::Fixtures::new(&[2]).unwrap(),
                name: text("Back"),
            },
        ),
        ("group", group("front", &[f(3), f(1), f(2)])),
    ];
    let old = write(&before).unwrap();
    for (case, command) in cases {
        let (after, _) = before.update(command, &[]).unwrap();
        let new = write(&after.unwrap()).unwrap();
        let changed = old.lines().zip(new.lines()).filter(|(a, b)| a != b).count();
        assert_eq!(old.lines().count(), new.lines().count(), "{case}\n{new}");
        assert_eq!(changed, 1, "{case}\n{new}");
    }
}

/// One PAR whose red channel's name is `extra` bytes longer: a file of any length.
fn par_with_a_longer_name(extra: usize) -> Patch {
    let mut library = library();
    for mode in &mut library[0].modes {
        mode.channels[0].name.push_str(&"x".repeat(extra));
    }
    patched(vec![(par("PAR 1", 1), library)])
}

#[test]
fn a_file_of_the_most_bytes_is_written_and_read_and_one_byte_more_is_neither() {
    let most = show_file::MOST_BYTES;
    // the show of the file: none, the line of Start on audio beats, and the line of the BPM
    // range
    for show in [
        Show::new(),
        Show::new().with_start_on_audio(true),
        Show::new().with_bpm_range(BpmRange::From100To200),
    ] {
        let write = |patch: &Patch| show_file::write(patch, &show, &[]);
        let short = write(&par_with_a_longer_name(0)).unwrap().len();
        let at_most = par_with_a_longer_name(most - short);
        let file = write(&at_most).unwrap();
        assert_eq!(file.len(), most);
        let too_big = Unopened::TooBig {
            most: u32::try_from(most).unwrap(),
        };
        // (case, bytes over the most, written, read)
        let cases = [
            ("at the most", 0, Some(most), Ok(())),
            ("one byte over", 1, None, Err(too_big)),
        ];
        for (case, over, written, read) in cases {
            let patch = par_with_a_longer_name(most - short + over);
            assert_eq!(
                write(&patch).map(|text| text.len()),
                written,
                "{case}: written"
            );
            // the file at the most, and spaces after it
            let text = format!("{file}{}", " ".repeat(over));
            let opened =
                crate::read(&text, &empty()).map(|read| assert_same_patch(&read, &at_most));
            assert_eq!(opened, read, "{case}: read");
        }
    }
}

#[test]
fn a_patch_kept_in_its_file_refuses_the_command_that_would_take_the_file_over_the_most() {
    // the patch leaves the room every cue stack may take
    let most = show_file::LIMIT.most;
    let short = write(&par_with_a_longer_name(0)).unwrap().len();
    let none = write(&empty()).unwrap().len();
    // the file at the most, with the PAR named "PAR 1"
    let full = par_with_a_longer_name(most - short).kept_in(show_file::LIMIT);
    let rename = |name: &str| PatchCommand::Rename {
        fixtures: engine_core::Fixtures::new(&[1]).unwrap(),
        name: text(name),
    };
    let refused = Err(Refusal::ShowFileFull {
        most: u32::try_from(most).unwrap(),
    });
    // (case, command, the file's bytes after it, or why refused)
    let cases = [
        ("renamed as long: at the most", rename("PAR 2"), Ok(most)),
        ("renamed one byte longer", rename("PAR 12"), refused),
        ("renamed one byte shorter", rename("PAR"), Ok(most - 2)),
        ("a group more", group("front", &[f(1)]), refused),
        ("a fixture more", par("PAR 2", 4), refused),
        (
            "unpatched",
            PatchCommand::Unpatch {
                fixtures: engine_core::Fixtures::new(&[1]).unwrap(),
            },
            Ok(none),
        ),
    ];
    for (case, command, bytes) in cases {
        let after = full.update(command, &library());
        let file = after.map(|(patch, _)| {
            let patch = patch.unwrap();
            let file = write(&patch).unwrap();
            let read = read(&file, &empty()).unwrap();
            assert_same_patch(&read.kept_in(show_file::LIMIT), &patch);
            file.len()
        });
        assert_eq!(file, bytes, "{case}");
    }
}

#[test]
fn a_file_under_the_most_whose_patch_is_written_back_over_it_is_not_read() {
    let most = show_file::MOST_BYTES;
    let short = write(&par_with_a_longer_name(0)).unwrap().len();
    let full = write(&par_with_a_longer_name(most - short)).unwrap();
    // one byte more in the name, two spaces less before "patch": the file is under the
    // most, its patch is written one byte over it
    let packed = full
        .replacen("xx", "xxx", 1)
        .replacen("\n  \"patch\"", "\n\"patch\"", 1);
    assert_eq!(packed.len(), most - 1);
    let too_big = Unopened::TooBig {
        most: u32::try_from(most).unwrap(),
    };
    assert_eq!(read(&packed, &empty()), Err(too_big));
}

/// The head of the old shows, its mode "14 Channel" changed by `change` in the words of the file.
fn head(change: fn(&mut Value)) -> Fixture {
    let mut fixture = definition("Shehds-LED-Spot-100W.qxf");
    for mode in &mut fixture.modes {
        let mut words = serde_json::to_value(&*mode).unwrap();
        change(&mut words);
        *mode = serde_json::from_value(words).unwrap();
    }
    fixture
}

const HEAD: &str = "Shehds / LED Spot 100W / 14 Channel";

/// The mode of `fixture` as the file keeps it.
fn mode_in_file(fixture: &Fixture) -> Value {
    serde_json::json!({"maker": fixture.maker, "model": fixture.model, "mode": fixture.modes[0]})
}

/// Each channel can turn a laser on, as in a fixture of the type Laser.
fn lasers(mode: &mut Value) {
    for channel in mode["channels"].as_array_mut().unwrap() {
        channel["declared"]["dimming"] = "Laser".into();
    }
}

/// A show of the head with the data of `fixture`, a PAR after it, and what names the head: each
/// option, a group, both kinds of palette, a cue stack with a channel value and an FX, its place in
/// Execute, and the room with the place of each fixture and the form of a strip.
fn show_of(fixture: &Fixture) -> Value {
    let command = PatchCommand::Patch {
        name: text("Head"),
        maker: text(&fixture.maker),
        model: text(&fixture.model),
        mode: text("14 Channel"),
        at: at(1, 1),
    };
    let patch = patched(vec![(command, vec![fixture.clone()]), lib(par("PAR", 50))]);
    let mut show: Value = serde_json::from_str(&write(&patch).unwrap()).unwrap();
    show["patch"][0]["options"] = serde_json::json!({
        "exclude_grand_master": true, "exclude_blackout": true, "home": [{"channel": 9, "value": 9}],
        "pan": {"min": 100, "max": 500}, "tilt": {"min": 50, "max": 150},
        "dimmer_curve": "SquareLaw", "maximum_intensity": 80,
    });
    show["groups"] = serde_json::json!([{"name": "all", "members": [{"Fixture": {"fixture": 1}}]}]);
    show["colour_palettes"] =
        serde_json::json!([{"name": "Red", "colour": {"red": 65535, "green": 0, "blue": 0}}]);
    show["position_palettes"] =
        serde_json::json!([{"name": "Far", "heads": [{"light": 1, "pan": 42000, "tilt": 60000}]}]);
    show["looks"] = serde_json::json!([{"look": 1, "name": "Cue stack 1", "cue": {
        "entries": [],
        "groups": [{"group": "all", "values": {
            "intensity": 100, "colour": null, "colour_palette": null, "position": null,
            "position_palette": 1, "controls": {"18": 50, "20": "Off"}, "gobos": [null, null, null],
        }}],
        "channels": [{"fixture": 1, "channel": 2, "count": 1, "value": 60}],
        "fx": [{"group": "all", "kind": {"Move": {
            "shape": "Circle", "width": 60, "height": 40, "turn": 0, "spread": 100,
        }}, "speed": 100, "size": 100}],
        "fade_in": 0, "hold": 1, "note": "",
    }}]);
    show["execute"] = serde_json::json!([{
        "look": 1, "page": 1, "cell": [1, 1], "columns": 1, "rows": 1, "press": "Hybrid",
        "held": "AtOnce", "playback": "Button", "start": "Now",
    }]);
    show["room"] = serde_json::json!({
        "size": {"sides": [-2500, 2500, -6000, 6000], "height": 2600},
        "haze": 20,
        "things": [{"thing": 1, "kind": "Booth", "at": [1400, -2300], "turn": 0, "size": [1800, 1100, 700]}],
    });
    show["places"] = serde_json::json!([
        {"fixture": 1, "at": [-850, 2580, -3500], "turn": [0, 300, 1800]},
        {"fixture": 2, "at": [1500, 0, 0], "turn": [0, 0, 0]},
    ]);
    show["strips"] = serde_json::json!([{
        "fixture": 2, "segments": 40, "rows": 1, "length": 5000, "width": 10,
        "row_spacing": 0, "start": "Left", "zigzag": false,
    }]);
    show
}

/// The show that opens from `saved` with `library`, and its file.
fn opened_with(saved: &Value, library: &[Fixture]) -> Result<(Patch, Value), Unopened> {
    let shown = show_file::read_with_masters(&saved.to_string(), &empty(), library)?;
    let file = show_file::write(&shown.patch, &shown.show, &shown.outputs).unwrap();
    Ok((shown.patch, serde_json::from_str(&file).unwrap()))
}

/// OLD-PATCH: a show that opens takes the data of the library of today for each fixture whose
/// maker, model, mode, number of channels and lights are there and equal. Else the fixture keeps
/// its saved data. What the operator set stays: only a limit goes inside the travel of today, and
/// a position palette points to the same place. A home value goes when its channel turns a laser on
/// today and did not before (REPAIR-COLOUR).
#[test]
fn a_show_opens_with_the_fixture_data_of_the_library_of_today() {
    fn equal(_: &mut Value) {}
    fn as_saved(_: &mut Value, _: &Value) {}
    fn of_today(show: &mut Value, today: &Value) {
        show["modes"][HEAD] = today.clone();
    }
    fn of_lasers(show: &mut Value, today: &Value) {
        of_today(show, today);
        show["patch"][0]["options"]["home"] = serde_json::json!([]);
    }
    fn travel(mode: &mut Value, pan: u16, tilt: u16) {
        mode["degrees"] = serde_json::json!({"pan": pan, "tilt": tilt});
    }
    let other = |change: fn(&mut Fixture)| {
        let mut fixture = head(lasers);
        change(&mut fixture);
        vec![fixture]
    };
    let of = |change: fn(&mut Value)| vec![head(change)];
    /// The same head again at 1.101, its mode under a second key with the data of a later patch.
    fn twice(show: &mut Value) {
        let second = format!("{HEAD} (2)");
        let mut row = show["patch"][0].clone();
        row["fixture"] = 3.into();
        row["name"] = "Head 2".into();
        row["mode"] = second.clone().into();
        row["at"]["address"] = 101.into();
        row["first"] = 3.into();
        show["patch"].as_array_mut().unwrap().push(row);
        show["modes"][&second] = mode_in_file(&head(lasers));
    }
    type Change = fn(&mut Value);
    // (case, a change of the saved show, the library of today, the file of the open show after its
    // next save, from the saved one and the mode of today)
    type Case = (&'static str, Change, Vec<Fixture>, fn(&mut Value, &Value));
    let cases: [Case; 17] = [
        ("equal data", equal, of(equal), as_saved),
        ("each channel is a laser", equal, of(lasers), of_lasers),
        (
            "each channel was a laser before",
            |show| {
                lasers(&mut show["modes"][HEAD]["mode"]);
                show["modes"][HEAD]["mode"]["channels"][0]["name"] = "Name of before".into();
            },
            of(lasers),
            of_today,
        ),
        (
            "a dimmer that strobes too",
            equal,
            of(|mode| mode["channels"][1]["declared"]["dimming"] = "Band".into()),
            of_today,
        ),
        (
            "an LED of a mixed colour",
            equal,
            of(|mode| mode["channels"][5]["declared"]["dimming"] = "Led".into()),
            of_today,
        ),
        (
            "more travel: 540 and 200 degrees are 630 and 200",
            equal,
            of(|mode| travel(mode, 630, 200)),
            |show, today| {
                of_today(show, today);
                show["position_palettes"][0]["heads"][0]["pan"] = 36000.into();
            },
        ),
        (
            "less travel: 540 and 200 degrees are 400 and 100",
            equal,
            of(|mode| travel(mode, 400, 100)),
            |show, today| {
                of_today(show, today);
                show["patch"][0]["options"]["pan"]["max"] = 400.into();
                show["patch"][0]["options"]["tilt"]["max"] = 100.into();
                show["position_palettes"][0]["heads"][0]["pan"] = 56700.into();
                show["position_palettes"][0]["heads"][0]["tilt"] = 65535.into();
            },
        ),
        (
            "no travel",
            equal,
            of(|mode| mode["degrees"] = Value::Null),
            |show, today| {
                of_today(show, today);
                show["patch"][0]["options"]["pan"] = Value::Null;
                show["patch"][0]["options"]["tilt"] = Value::Null;
            },
        ),
        ("one mode under 2 keys", twice, of(lasers), |show, today| {
            of_lasers(show, today);
            show["patch"][2]["mode"] = HEAD.into();
            let second = format!("{HEAD} (2)");
            show["modes"].as_object_mut().unwrap().remove(&second);
        }),
        (
            "another number of channels",
            equal,
            of(|mode| {
                lasers(mode);
                mode["channels"].as_array_mut().unwrap().pop();
            }),
            as_saved,
        ),
        (
            "2 pixels more",
            equal,
            of(|mode| {
                lasers(mode);
                mode["pixels"] = serde_json::json!([[0], [1]]);
            }),
            as_saved,
        ),
        (
            "as many lights, but the fixture itself is none",
            equal,
            of(|mode| {
                lasers(mode);
                let all: Vec<u16> = (0..14).collect();
                mode["pixels"] = serde_json::json!([all]);
            }),
            as_saved,
        ),
        (
            "the mode has another name",
            equal,
            other(|fixture| fixture.modes[0].name = "14 channel".into()),
            as_saved,
        ),
        (
            "the model has another name",
            equal,
            other(|fixture| fixture.model = "LED Spot 100".into()),
            as_saved,
        ),
        (
            "the maker has another name",
            equal,
            other(|fixture| fixture.maker = "SHEHDS".into()),
            as_saved,
        ),
        ("no library", equal, vec![], as_saved),
        (
            "the show opens only with its saved data",
            equal,
            other(|fixture| fixture.modes[0].channels[0].name = "x".repeat(show_file::MOST_BYTES)),
            as_saved,
        ),
    ];
    for (case, change, library, after) in cases {
        let mut saved = show_of(&head(equal));
        change(&mut saved);
        let mut expected = saved.clone();
        after(
            &mut expected,
            &library.first().map_or(Value::Null, mode_in_file),
        );
        let (patch, file) = opened_with(&saved, &library)
            .unwrap_or_else(|why| panic!("{case}: does not open: {why:?}"));
        let keys =
            |show: &Value| -> Vec<String> { show.as_object().unwrap().keys().cloned().collect() };
        assert_eq!(keys(&file), keys(&expected), "{case}: the keys of the file");
        for key in keys(&expected) {
            assert_eq!(file[&key], expected[&key], "{case}: {key} of the file");
        }
        // the open show is the one that its own file gives with no library
        let (again, _) = opened_with(&expected, &[]).unwrap();
        assert_same_patch(&patch, &again);
    }
}

/// REPAIR-COLOUR: a fixture that gets another type or mode keeps a home value on the channel of the
/// same name, but not when that channel turns a laser on and did not before.
#[test]
fn a_home_value_does_not_turn_a_laser_on_after_a_change_of_type() {
    type Change = fn(&mut Value);
    let equal: Change = |_| {};
    let cases = [
        ("no laser", equal, equal, true),
        ("a laser now", equal, lasers, false),
        ("a laser before and now", lasers, lasers, true),
        ("a laser before", lasers, equal, true),
    ];
    for (case, before, after, stays) in cases {
        let saved = show_of(&head(before));
        let (patch, _) = opened_with(&saved, &[]).unwrap();
        let command = PatchCommand::ChangeType {
            fixtures: engine_core::Fixtures::new(&[1]).unwrap(),
            maker: text("Shehds"),
            model: text("LED Spot 100W"),
            mode: text("14 Channel"),
        };
        let (changed, _) = patch.update(command, &[head(after)]).unwrap();
        let file: Value = serde_json::from_str(&write(&changed.unwrap()).unwrap()).unwrap();
        let mut expected = saved["patch"][0]["options"].clone();
        if !stays {
            expected["home"] = serde_json::json!([]);
        }
        assert_eq!(file["patch"][0]["options"], expected, "{case}");
    }
}

/// OLD-PATCH: a show that opens with no data tells why its saved data does not open, not why
/// that of today does not.
#[test]
fn a_show_that_does_not_open_says_why_its_saved_data_does_not() {
    let mut saved = show_of(&head(|_| {}));
    saved["groups"][0]["members"] = serde_json::json!([{"Fixture": {"fixture": 9}}]);
    let mut large = head(lasers);
    large.modes[0].channels[0].name = "x".repeat(show_file::MOST_BYTES);
    let without = opened_with(&saved, &[]).map(|_| ()).unwrap_err();
    for library in [vec![head(lasers)], vec![large]] {
        assert_eq!(opened_with(&saved, &library).map(|_| ()), Err(without));
    }
}

/// The text of `patch` with no cue stacks.
fn write(patch: &Patch) -> Option<String> {
    show_file::write(patch, &Show::new(), &[])
}

/// The patch of `text`; its cue stacks are tested in `cue_stacks.rs`.
fn read(text: &str, empty: &Patch) -> Result<Patch, Unopened> {
    show_file::read(text, empty).map(|(patch, ..)| patch)
}

/// A cue of `values` on light 1.
fn saved(stack: u16, values: Light) -> SavedCue {
    let entry = CueEntry {
        light: 1,
        count: 1,
        values: CueValues::of(&values, 0, 0).unwrap(),
    };
    SavedCue {
        stack,
        name: text("red"),
        cue: Cue::new(&[entry]).unwrap(),
    }
}

const RED: Light = Light {
    colour: Some(Rgb {
        red: u16::MAX,
        green: 0,
        blue: 0,
    }),
    ..Light::DARK
};

/// The file is of the build of 2026-12-28. It has each key that names a cue stack or an FX: the
/// names of the code change, and the keys and the bytes of a show stay. The settings `look` and
/// `stack` are names that the script of an operator has: they are no key of the desk. Only the
/// universes of an output have a new form: a list.
#[test]
fn an_old_show_that_is_saved_again_has_a_list_of_universes_and_each_other_byte() {
    let old = include_str!("old_show.bossylights");
    let shown = show_file::read_with_masters(old, &empty(), &[]).unwrap();
    let again = show_file::write_with_masters(
        &shown.patch,
        &shown.show,
        &shown.outputs,
        &shown.group_masters,
        &shown.songs,
    );
    let (run, list) = (r#""universes":{"first":1,"count":1}"#, r#""universes":[1]"#);
    assert_eq!(old.matches(run).count(), 1);
    assert_eq!(again, Some(old.replace(run, list)));
}

#[test]
fn a_show_written_and_read_back_is_the_same_show() {
    let patch = patched(vec![lib(par("PAR 1", 1))]);
    let zero = Light {
        intensity: Some(0),
        colour: Some(Rgb {
            red: 0,
            green: 0,
            blue: 0,
        }),
        ..Light::DARK
    };
    let forms = Light {
        controls: each_form(),
        ..Light::DARK
    };
    // (case, cue stacks)
    let cases = [
        ("none", vec![]),
        ("red", vec![saved(1, RED)]),
        ("zero and black", vec![saved(7, zero)]),
        ("a rest", vec![saved(2, Light::DARK)]),
        ("each form of a control", vec![saved(3, forms)]),
        ("two", vec![saved(9, RED), saved(1, zero)]),
    ];
    for (case, all) in cases {
        let show = all
            .iter()
            .try_fold(Show::new(), |show, saved| show.put(*saved, &patch))
            .unwrap();
        let file = show_file::write(&patch, &show, &[]).unwrap();
        let (_, read, _) = show_file::read(&file, &empty()).unwrap();
        // The file leaves out the options that are the default, so `read` and `show` differ in
        // them. The rows and the plan of each cue stack give the output.
        assert_eq!(read.all(), show.all(), "{case}: rows");
        for row in show.all() {
            assert_eq!(
                read.plan(row.stack),
                show.plan(row.stack),
                "{case}: cue stack {}",
                row.stack
            );
        }
    }
}

/// ALL-FADERS: an old show has the zoom as a value with its own name, in a cue and in a take. It is
/// the control 18 now, and the file has only the new form.
#[test]
fn the_zoom_of_an_old_show_is_a_control() {
    let patch = patched(vec![lib(par("PAR 1", 1))]);
    let half = Setting::Amount(0x8000);
    let light = Light {
        controls: controls(|number| (number == 18).then_some(half)),
        ..Light::DARK
    };
    let show = Show::new().put(saved(1, light), &patch).unwrap();
    let file = show_file::write(&patch, &show, &[]).unwrap();
    let mut old: serde_json::Value = serde_json::from_str(&file).unwrap();
    let values = &mut old["looks"][0]["cue"]["entries"][0]["values"];
    let zoom = values["controls"]["18"].take();
    assert!(zoom.is_number(), "the new form: {file}");
    values.as_object_mut().unwrap().remove("controls");
    values["zoom"] = zoom;
    let (rig, read, outputs) = show_file::read(&old.to_string(), &empty()).unwrap();
    assert_eq!(read.all(), show.all());
    assert_eq!(show_file::write(&rig, &read, &outputs), Some(file));

    let control = Control::new(18).unwrap();
    let setting = half;
    assert_eq!(
        serde_json::from_value(serde_json::json!({"Zoom": 0x8000})).ok(),
        Some(engine_core::Value::Control(ControlValue {
            control,
            setting
        })),
        "a value of an old take"
    );
    assert_eq!(
        serde_json::from_value(serde_json::json!("Zoom")).ok(),
        Some(Property::Control(control)),
        "the property of an old take"
    );
}

#[test]
fn a_cue_the_patch_refuses_is_not_read() {
    let patch = patched(vec![lib(par("PAR 1", 1))]);
    let show = Show::new().put(saved(1, RED), &patch).unwrap();
    let file = show_file::write(&patch, &show, &[]).unwrap();
    let refused = |reason| Err(Unopened::Refused { reason });
    let row = r#"{"look":1,"name":"red","cue":{"entries":[{"light":1,"count":1"#;
    assert!(file.contains(row), "{file}");
    let whole = file.lines().find(|line| line.contains(row)).unwrap().trim();
    // (case, the cue stack's line becomes, why the file is not read)
    let cases = [
        (
            "a light with no fixture",
            row.replace("\"light\":1,", "\"light\":2,"),
            refused(Refusal::NoSuchLight),
        ),
        (
            "two of one number that are not the cues of one cue stack",
            format!("{whole},\n    {}", row.replace("\"red\"", "\"blue\"")),
            Err(Unopened::StackTaken { stack: 1 }),
        ),
    ];
    for (case, to, why) in cases {
        let read = show_file::read(&file.replacen(row, &to, 1), &empty());
        assert_eq!(read.map(|_| ()), why, "{case}");
    }
}

/// Row B1 of plan #507: beside a patch at its most, every output number with the longest
/// line fits in the file, and the cue stacks keep their room. B2: the patch may still edit to its limit.
#[test]
fn the_longest_outputs_fit_beside_a_patch_at_its_most() {
    use engine_core::{Color, MAX_OUTPUTS, OutputKind, OutputNumber, Rate, UniverseSet};
    let longest = |id| show_file::SavedOutput {
        id: OutputNumber::try_from(id).unwrap(),
        kind: OutputKind::Ddp {
            address: "255.255.255.255:65535".parse().unwrap(),
            color: Color::Rgbw,
        },
        rate: Rate::FortyFour,
        universes: UniverseSet::run(64, 64),
    };
    let most = show_file::MOST_BYTES - show_file::CUES_ROOM - show_file::OUTPUTS_ROOM;
    assert_eq!(show_file::LIMIT.most, most, "reserved output room");
    let short = write(&par_with_a_longer_name(0)).unwrap().len();
    let patch = par_with_a_longer_name(most - short);
    let outputs: Vec<_> = (1..=u8::try_from(MAX_OUTPUTS).unwrap())
        .map(longest)
        .collect();
    let file = show_file::write(&patch, &Show::new(), &outputs).unwrap();
    assert!(file.len() <= show_file::MOST_BYTES - show_file::CUES_ROOM);
    let (_, _, read) = show_file::read(&file, &empty()).unwrap();
    assert_eq!(read, outputs);

    let below = par_with_a_longer_name(most - short - 1);
    let file = show_file::write(&below, &Show::new(), &outputs).unwrap();
    let (below, show, read) = show_file::read(&file, &empty()).unwrap();
    let below = below.kept_in(show_file::LIMIT);
    for (name, expected) in [
        ("PAR 12", Ok(most)),
        (
            "PAR 123",
            Err(Refusal::ShowFileFull {
                most: most.try_into().unwrap(),
            }),
        ),
    ] {
        let result = below.update(
            PatchCommand::Rename {
                fixtures: engine_core::Fixtures::new(&[1]).unwrap(),
                name: text(name),
            },
            &[],
        );
        let saved = result.map(|(patch, _)| {
            let patch = patch.unwrap();
            let file = show_file::write(&patch, &show, &read).unwrap();
            assert!(file.len() <= show_file::MOST_BYTES - show_file::CUES_ROOM);
            let (opened, _, kept) = show_file::read(&file, &empty()).unwrap();
            assert_same_patch(&opened.kept_in(show_file::LIMIT), &patch);
            assert_eq!(kept, outputs);
            write(&patch).unwrap().len()
        });
        assert_eq!(saved, expected, "B2: {name}");
    }
}

#[test]
fn a_file_one_byte_over_the_most_is_not_read() {
    use engine_core::{Color, OutputKind, OutputNumber, Rate, UniverseSet};
    let most = show_file::MOST_BYTES;
    let too_big = Err(Unopened::TooBig {
        most: u32::try_from(most).unwrap(),
    });
    let ddp = |id| show_file::SavedOutput {
        id: OutputNumber::try_from(id).unwrap(),
        kind: OutputKind::Ddp {
            address: "10.0.0.5:4048".parse().unwrap(),
            color: Color::Rgbw,
        },
        rate: Rate::Sixty,
        universes: UniverseSet::run(1, 1),
    };
    // (case, the outputs of the file)
    for (case, outputs) in [("no output", vec![]), ("two outputs", vec![ddp(1), ddp(2)])] {
        let write =
            |extra| show_file::write(&par_with_a_longer_name(extra), &Show::new(), &outputs);
        let short = write(0).unwrap().len();
        let at_most = write(most - short).unwrap();
        assert_eq!(at_most.len(), most, "{case}");
        assert_eq!(
            write(most - short + 1),
            None,
            "{case}: one byte over is not written"
        );
        assert!(read(&at_most, &empty()).is_ok(), "{case}");
        let over = at_most.replacen("\"name\": \"Red", "\"name\": \"Redx", 1);
        assert_eq!(over.len(), most + 1, "{case}");
        assert_eq!(read(&over, &empty()), too_big, "{case}");
    }
}

/// A show with each setting at its longest value keeps the room beside the rows, and no byte
/// more: the room of the lists and the rules, and the lines of the Default Fade out, the tempo,
/// the tempo source, the Beat offset, the switch Start on audio beats, the BPM range, the Audio
/// input and the report period of VirtualDJ, as the file writes them.
#[test]
fn the_room_beside_the_rows_holds_each_setting_at_its_longest() {
    let real = |value: f64| serde_json::from_value(serde_json::json!(value)).unwrap();
    let first = Show::new();
    let longest = first
        .with_default_fade_out(real(429496.7295))
        .with_tempo(Bpm::new(300).unwrap())
        .with_tempo_source(TempoSource::VirtualDJ)
        .with_beat_offset(BeatOffset::new(-200).unwrap())
        .with_start_on_audio(true)
        .with_bpm_range(BpmRange::From100To200)
        .with_audio_input(Some(text(&"\u{1}".repeat(Text::MOST))))
        .with_vdj_report_period(ReportPeriod::new(1000).unwrap());
    let bytes = |show: &Show| show_file::write(&empty(), show, &[]).unwrap().len();
    let settings = bytes(&longest) - bytes(&first);
    let lists = show_file::RULES_MOST
        + show_file::EXECUTE_ROOM
        + show_file::CONTROLS_ROOM
        + show_file::PRIORITIES_ROOM
        + show_file::FADE_OUTS_ROOM
        + show_file::SOLO_GROUPS_ROOM
        + show_file::CHASE_ORDERS_ROOM
        + show_file::TIMINGS_ROOM
        + show_file::SPEEDS_ROOM
        + show_file::TIME_UNITS_ROOM
        + show_file::COLOURS_ROOM
        + show_file::LAYOUTS_ROOM
        + show_file::MAPPINGS_ROOM
        + show_file::ROOM_MOST
        + show_file::PLACES_ROOM
        + show_file::STRIPS_ROOM;
    assert!(
        lists + settings <= show_file::BESIDE_ROWS_ROOM,
        "{settings} bytes of settings"
    );
    assert!(
        show_file::BESIDE_ROWS_ROOM <= lists + settings,
        "{settings} bytes of settings: the room keeps no byte more"
    );
}

/// The most layouts, each with the longest name and a region for each view, open and are written
/// as they were, with the Visualizer in 3D (VISUALIZER-LIVE). They fit their room.
#[test]
fn the_most_layouts_with_each_view_fit_their_room() {
    let own = (0x0e_u8..0x1e).map(|letter| char::from(letter).to_string().repeat(Text::MOST));
    let desk = [
        "Show",
        "Programmer",
        "Patch",
        "Outputs",
        "Stage",
        "Song",
        "Engine",
    ];
    let views = [
        "Execute",
        "Masters",
        "Running",
        "Programmer",
        "Patch",
        "Outputs",
        "Show file",
        "Why",
        "Song list",
        "Attribute",
        "Fixture selection",
        "Phases",
        "Timeline",
        "Engine",
        "Visualizer",
    ];
    let layouts: Vec<_> = own
        .chain(desk.map(String::from))
        .map(|name| {
            let regions: Vec<_> = views
                .iter()
                .enumerate()
                .map(|(at, view)| {
                    let mut region =
                        serde_json::json!({"view": view, "at": [16 - at % 7, 12 - at / 7, 1, 1]});
                    if *view == "Visualizer" {
                        region["draws"] = "3D".into();
                    }
                    region
                })
                .collect();
            serde_json::json!({"name": name, "columns": 16, "rows": 12, "regions": regions})
        })
        .collect();
    assert_eq!(layouts.len(), StoredLayout::ROOM);
    let bare = show_file::write(&empty(), &Show::new(), &[]).unwrap();
    let mut file: serde_json::Value = serde_json::from_str(&bare).unwrap();
    file["layouts"] = layouts.clone().into();
    let (patch, show, _) = show_file::read(&file.to_string(), &empty()).unwrap();
    let written = show_file::write(&patch, &show, &[]).unwrap();
    let again: serde_json::Value = serde_json::from_str(&written).unwrap();
    assert_eq!(again["layouts"], serde_json::Value::from(layouts));
    assert!(written.len() - bare.len() <= show_file::LAYOUTS_ROOM);
}

/// The room, the place of a fixture and the geometry of a strip open and are written as they were
/// (VISUALIZER-ROOM). They fit their room, with one line for each fixture that a patch can have. A
/// file without them opens too, and is written without them. A row that no command could make
/// breaks the file.
#[test]
fn the_room_the_places_and_the_strips_are_saved_and_read_back() {
    use serde_json::{Value, json};
    let two = patched(vec![lib(par("PAR 1", 1)), lib(strip(40))]);
    let bare: Value = serde_json::from_str(&write(&two).unwrap()).unwrap();
    for key in ["room", "places", "strips"] {
        assert_eq!(
            bare.get(key),
            None,
            "a show with no {key} has no line for it"
        );
    }
    let open = |keys: &[(&str, &Value)]| {
        let mut file = bare.clone();
        for (key, value) in keys {
            file[*key] = (*value).clone();
        }
        show_file::read(&file.to_string(), &empty())
    };
    let thing = |number: u16, kind: &str| {
        json!({
            "thing": number, "kind": kind, "at": [-100_000, -100_000], "turn": -1800,
            "size": [100_000, 100_000, 100_000],
        })
    };
    let things = |count: u16| -> Value { (1..=count).map(|n| thing(n, "Booth")).collect() };
    let full = json!({
        "size": {"sides": [-50_000, 50_000, -50_000, 50_000], "height": 100_000},
        "haze": 100,
        "things": things(16),
    });
    let place = json!({
        "fixture": 1, "at": [-100_000, -100_000, -100_000], "turn": [-1800, -1800, -1800],
    });
    let strip = json!({
        "fixture": 2, "segments": 40, "rows": 1, "length": 5000, "width": 10,
        "row_spacing": 0, "start": "Left", "zigzag": false,
    });
    let garage = json!({
        "size": {"sides": [-2500, 2500, -6000, 6000], "height": 2600},
        "haze": 20,
        "things": [
            {"thing": 1, "kind": "Booth", "at": [1400, -2300], "turn": 0, "size": [1800, 1100, 700]},
            {"thing": 4, "kind": "Wall", "at": [0, 1000], "turn": 300, "size": [4000, 2600, 100]},
        ],
    });
    // The size is absent while the room has its start size.
    let hazy = json!({"haze": 60});
    for (case, room) in [("full", &full), ("garage", &garage), ("only haze", &hazy)] {
        let (places, strips) = (json!([place]), json!([strip]));
        let (patch, show, _) =
            open(&[("room", room), ("places", &places), ("strips", &strips)]).expect(case);
        let text = show_file::write(&patch, &show, &[]).unwrap();
        let again: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(again["places"], places, "{case}");
        assert_eq!(again["strips"], strips, "{case}");
        for key in ["size", "haze", "things"] {
            let empty = [Value::Null, json!([])];
            let same = again["room"][key] == room[key]
                || (empty.contains(&again["room"][key]) && empty.contains(&room[key]));
            assert!(same, "{case}, {key}: {} is not {room}", again["room"]);
        }
        assert_eq!(
            show_file::read(&text, &empty())
                .map(|(patch, show, _)| { show_file::write(&patch, &show, &[]).unwrap() }),
            Ok(text),
            "{case}: the second save is the first one"
        );
    }

    // Each fixture has one light at least, so a patch has at most as many fixtures as lights.
    let most = usize::from(Lights::MOST.count());
    let line = |row: &Value| row.to_string().len() + "65535".len();
    assert!(full.to_string().len() <= show_file::ROOM_MOST);
    assert!(most * line(&place) <= show_file::PLACES_ROOM);
    assert!(most * line(&strip) <= show_file::STRIPS_ROOM);

    let of = |row: &Value, key: &str, value: Value| {
        let mut row = row.clone();
        row[key] = value;
        row
    };
    let gone = Unopened::Refused {
        reason: Refusal::NotPatched,
    };
    for (key, row) in [("places", &place), ("strips", &strip)] {
        let rows = json!([of(row, "fixture", json!(9))]);
        assert_eq!(
            open(&[(key, &rows)]).err(),
            Some(gone),
            "{key} of no fixture"
        );
    }
    let sides = |sides: Value| json!({"size": {"sides": sides, "height": 2600}});
    // A strip has at most as many segments as a patch has lights (STRIPS).
    let grid = |segments: usize, rows: usize| {
        let strip = of(&strip, "segments", json!(segments));
        json!([of(&strip, "rows", json!(rows))])
    };
    for (segments, rows) in [(most, 1), (1, most), (128, most / 128)] {
        let strips = grid(segments, rows);
        assert!(open(&[("strips", &strips)]).is_ok(), "{segments} x {rows}");
    }
    let broken = [
        ("2 places of a fixture", "places", json!([place, place])),
        ("2 strips of a fixture", "strips", json!([strip, strip])),
        (
            "a place outside",
            "places",
            json!([of(&place, "at", json!([0, 100_001, 0]))]),
        ),
        ("a segment too many", "strips", grid(most + 1, 1)),
        ("a row too many", "strips", grid(128, most / 128 + 1)),
        ("65536 segments", "strips", grid(256, 256)),
        ("the most of each number", "strips", grid(65_535, 65_535)),
        ("a haze over 100", "room", json!({"haze": 101})),
        ("17 things", "room", json!({"things": things(17)})),
        (
            "2 things with a number",
            "room",
            json!({"things": [thing(1, "Wall"), thing(1, "Booth")]}),
        ),
        (
            "a thing of no size",
            "room",
            json!({"things": [of(&thing(1, "Wall"), "size", json!([9, 10, 10]))]}),
        ),
        (
            "a kind that does not exist",
            "room",
            json!({"things": [thing(1, "Tree")]}),
        ),
        (
            "a side over 100 m",
            "room",
            sides(json!([-50_001, 50_000, 0, 1000])),
        ),
        ("a side under 1 m", "room", sides(json!([0, 999, 0, 1000]))),
        (
            "a left side at the right",
            "room",
            sides(json!([1000, -1000, 0, 1000])),
        ),
    ];
    for (case, key, value) in broken {
        assert!(open(&[(key, &value)]).is_err(), "{case}");
    }
}

#[test]
fn the_longest_cue_fits_its_room() {
    let escaped = "\u{1}".repeat(Text::MOST);
    // Each value has four decimals and the most whole digits that a light can show.
    let real = |value: f64| serde_json::from_value(serde_json::json!(value)).unwrap();
    let percent = real(99.9999);
    let degrees = real(65534.9999);
    let entry = CueEntry {
        light: u16::MAX,
        count: u16::MAX,
        values: CueValues {
            intensity: Some(percent),
            colour: Some(CueColour {
                red: percent,
                green: percent,
                blue: percent,
            }),
            colour_palette: Some(u16::MAX),
            position: Some(CuePosition {
                pan: degrees,
                tilt: degrees,
            }),
            position_palette: Some(u16::MAX),
            gobos: [Some(u8::MAX); Wheel::COUNT],
            // a step has a longer text than each amount
            controls: controls(|_| Some(Setting::Step(NonZeroU8::MAX))),
        },
    };
    let group = CueGroupEntry {
        group: text(&escaped),
        values: entry.values,
    };
    let channel = CueChannels {
        fixture: u16::MAX,
        channel: u16::MAX,
        count: u16::MAX,
        value: u8::MAX,
    };
    let cue = Cue::new(&[entry; Cue::MOST])
        .and_then(|cue| cue.with_groups(&[group; Cue::GROUPS]))
        .and_then(|cue| cue.with_channels(&[channel; Cue::MOST]))
        .unwrap();
    let longest = SavedCue {
        stack: u16::MAX,
        name: text(&escaped),
        cue,
    };
    let line = serde_json::to_string(&longest).unwrap();
    assert!(line.len() <= show_file::CUE_MOST, "{}", line.len());
}

#[test]
fn the_mixer_settings_are_saved_and_read_back() {
    let changed = MixRules {
        other_end: OtherEnd::Stay,
    };
    for rules in [MixRules::default(), changed] {
        let file = show_file::write(&empty(), &Show::new().with_rules(rules), &[]).unwrap();
        let (_, show, _) = show_file::read(&file, &empty()).unwrap();
        assert_eq!(show.rules(), rules);
    }
}

/// The file has the line of the Audio input only with a choice, and the line of the report period
/// of VirtualDJ only when it is not the start value 10 ms. A period is 1 to 1000 ms.
#[test]
fn the_audio_input_and_the_report_period_are_saved_and_read_back() {
    let start = ReportPeriod::default();
    assert_eq!(start.ms(), 10);
    let first = Show::new();
    assert_eq!(
        (first.audio_input(), first.vdj_report_period()),
        (None, start)
    );
    let input = Some(text("BlackHole 2ch"));
    let period = |ms| ReportPeriod::new(ms).unwrap();
    let input_line = r#""audio_input": "BlackHole 2ch""#;
    // (the Audio input, the report period, the lines of the file)
    let cases = [
        (None, start, vec![]),
        (input, start, vec![input_line]),
        (None, period(1), vec![r#""vdj_report_period": 1"#]),
        (
            input,
            period(1000),
            vec![input_line, r#""vdj_report_period": 1000"#],
        ),
    ];
    for (input, period, lines) in cases {
        let show = Show::new()
            .with_audio_input(input)
            .with_vdj_report_period(period);
        let file = show_file::write(&empty(), &show, &[]).unwrap();
        let written: Vec<&str> = file
            .lines()
            .map(|line| line.trim().trim_end_matches(','))
            .filter(|line| line.contains("audio_input") || line.contains("vdj_report_period"))
            .collect();
        assert_eq!(written, lines);
        let (_, read, _) = show_file::read(&file, &empty()).unwrap();
        assert_eq!(
            (read.audio_input(), read.vdj_report_period()),
            (input, period)
        );
    }
    let file =
        show_file::write(&empty(), &first.with_vdj_report_period(period(1000)), &[]).unwrap();
    for wrong in ["0", "1001", "10.5"] {
        let file = file.replace("period\": 1000", &format!("period\": {wrong}"));
        let read = show_file::read(&file, &empty()).map(|_| ());
        assert!(
            matches!(read, Err(Unopened::Broken { .. })),
            "{wrong}: {read:?}"
        );
    }
}

#[test]
fn a_song_with_no_beat_grid_omits_grids_and_a_zero_period_breaks_the_file() {
    let song = show_file::Song {
        path: "/music/Purple Hat.mp3".into(),
        hash: [0x23; 32],
        title: "Purple Hat".into(),
        length: 330_000,
        grids: engine_core::BeatGrids::default(),
    };
    let patch = empty();
    let levels = [u8::MAX; engine_core::GROUP_MASTERS];
    let file = show_file::write_with_masters(&patch, &Show::new(), &[], &levels, &[song]).unwrap();
    let mut show: serde_json::Value = serde_json::from_str(&file).unwrap();
    let row = show["songs"][0].as_object().unwrap();
    assert!(!row.contains_key("grids"));

    for source in ["virtualdj", "analysis", "tag"] {
        show["songs"][0]["grids"] =
            serde_json::json!({source: {"bar_1_ms": 0, "period_ms": 468.75}});
        read(&show.to_string(), &patch).unwrap();
        show["songs"][0]["grids"][source]["period_ms"] = 0.into();
        assert!(
            matches!(
                read(&show.to_string(), &patch),
                Err(Unopened::Broken { .. })
            ),
            "{source}: the beat period is 0 ms"
        );
    }
}

/// The outputs of a file, each entry the shape of `SetOutput` with its rate (#507). A
/// broken entry breaks the file at its line.
#[test]
fn a_file_keeps_its_outputs_each_number_once() {
    use engine_core::{Color, OutputKind, OutputNumber, Rate, UniverseSet};
    use show_file::SavedOutput;

    let ddp = r#"{"id":1,"kind":{"Ddp":{"address":"10.0.0.5:4048","color":"Rgb"}},"rate":"60","universes":[1]}"#;
    let pro = r#"{"id":2,"kind":{"DmxUsbPro":{"adapter":1}},"rate":"44","universes":[2]}"#;
    let saved = |id, kind, rate, first| SavedOutput {
        id: OutputNumber::try_from(id).unwrap(),
        kind,
        rate,
        universes: UniverseSet::run(first, 1),
    };
    let both = vec![
        saved(
            1,
            OutputKind::Ddp {
                address: "10.0.0.5:4048".parse().unwrap(),
                color: Color::Rgb,
            },
            Rate::Sixty,
            1,
        ),
        saved(
            2,
            OutputKind::DmxUsbPro {
                adapter: engine_core::Adapter::FIRST,
            },
            Rate::FortyFour,
            2,
        ),
    ];
    let file = show_file::write(&empty(), &Show::new(), &[]).unwrap();
    let key = file
        .lines()
        .position(|line| line.starts_with("  \"outputs\""))
        .unwrap();
    let first = u32::try_from(key + 2).unwrap();
    let twice = pro.replace(r#""id":2"#, r#""id":1"#);
    let broken = |line| Err(line);
    // (row, the entries, what is read: the outputs, or the line where the file breaks)
    let cases = [
        ("R1 none", vec![], Ok(vec![])),
        ("R3 DDP and DMX USB Pro", vec![ddp, pro], Ok(both.clone())),
        (
            "R4 number 0",
            vec![r#"{"id":0,"kind":{"DmxUsbPro":{"adapter":1}},"rate":"44","universes":[1]}"#],
            broken(first),
        ),
        (
            "R4 number 17",
            vec![r#"{"id":17,"kind":{"DmxUsbPro":{"adapter":1}},"rate":"44","universes":[1]}"#],
            broken(first),
        ),
        // serde names a check of the whole list just after the entry after the second one
        (
            "R5 one number twice",
            vec![ddp, twice.as_str()],
            broken(first + 2),
        ),
        (
            "R6 an unknown kind",
            vec![r#"{"id":1,"kind":{"Laser":{}},"rate":"44","universes":[1]}"#],
            broken(first),
        ),
        (
            "R7 an unknown key",
            vec![
                r#"{"id":1,"kind":{"DmxUsbPro":{"adapter":1}},"rate":"44","universes":[1],"route":[]}"#,
            ],
            broken(first),
        ),
        (
            "R8 a rate of 50",
            vec![r#"{"id":1,"kind":{"DmxUsbPro":{"adapter":1}},"rate":"50","universes":[1]}"#],
            broken(first),
        ),
        (
            "R9 no rate",
            vec![r#"{"id":1,"kind":{"DmxUsbPro":{"adapter":1}},"universes":[1]}"#],
            broken(first),
        ),
    ];
    for (row, entries, expected) in cases {
        let list = if entries.is_empty() {
            "[]".to_string()
        } else {
            format!("[\n    {}\n  ]", entries.join(",\n    "))
        };
        let text = file.replace(r#""outputs": []"#, &format!(r#""outputs": {list}"#));
        let read = show_file::read(&text, &empty()).map(|(.., outputs)| outputs);
        let read = read.map_err(|why| {
            let Unopened::Broken { line, .. } = why else {
                panic!("{row}: {why:?}");
            };
            line
        });
        assert_eq!(read, expected, "{row}");
        if let Ok(outputs) = read {
            let again = show_file::write(&empty(), &Show::new(), &outputs).unwrap();
            assert_eq!(again, text, "{row}: written again");
        }
    }
}

/// Every key of the file is required: a file without one is broken where it ends, at
/// its last line (serde names a missing key at the closing brace).
#[test]
fn a_file_without_one_of_its_keys_is_broken() {
    let file = show_file::write(&empty(), &Show::new(), &[]).unwrap();
    for key in ["patch", "groups", "looks", "rules", "modes", "outputs"] {
        let start = file.find(&format!("  \"{key}\"")).unwrap();
        let end = start + file[start..].find('\n').unwrap() + 1;
        let mut without = file.clone();
        without.replace_range(start..end, "");
        // the last key: the key before it loses its comma, so only the key is missing
        let without = without.replace(",\n}", "\n}");
        let last = u32::try_from(without.trim_end().lines().count()).unwrap();
        assert_eq!(
            read(&without, &empty()),
            Err(Unopened::Broken {
                line: last,
                column: 1
            }),
            "without {key}"
        );
    }
}

#[test]
fn a_directional_random_strobe_survives_reopening() {
    use fixture_library::{Direction, Does, Pace};

    // Focus Spot 4Z, 16 Channel: shutter at DMX 6, random slow-to-fast at 192..223.
    let fixture = parse(
        "American-DJ-Focus-Spot-4Z.qxf",
        include_bytes!("../../rig/tests/definitions/American-DJ-Focus-Spot-4Z.qxf"),
    )
    .unwrap();
    let patch = patched(vec![(
        PatchCommand::Patch {
            name: text("Spot"),
            maker: text(&fixture.maker),
            model: text(&fixture.model),
            mode: text("16 Channel"),
            at: at(1, 1),
        },
        vec![fixture],
    )]);
    let restored = read(&write(&patch).unwrap(), &empty()).unwrap();
    let reopened = read(&write(&restored).unwrap(), &empty()).unwrap();
    for patch in [restored, reopened] {
        let band = patch.mode(1).unwrap().channels[5]
            .ranges
            .iter()
            .find(|r| (r.min, r.max) == (192, 223))
            .unwrap();
        assert_eq!(
            band.does,
            Some(Does::Strobe(Pace::RandomGoes(Direction::Up)))
        );
    }
}

/// The text of a file of this crate, from its path in the crate.
fn source(path: &str) -> String {
    std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join(path)).unwrap()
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

/// True when `word` is in `text` with no word character before it and none after it.
fn has_word(text: &str, word: &str) -> bool {
    text.match_indices(word).any(|(at, _)| {
        let before = text[..at].bytes().next_back();
        let after = text[at + word.len()..].bytes().next();
        !before.is_some_and(is_word) && !after.is_some_and(is_word)
    })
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

/// The word at the start of `text`, and the rest of `text`.
fn word_and_rest(text: &str) -> (&str, &str) {
    text.split_at(
        text.bytes()
            .position(|byte| !is_word(byte))
            .unwrap_or(text.len()),
    )
}

/// True when an `assert_eq!` or an `assert_ne!` in `text` compares the whole `read` with the whole `show`.
fn compares_the_whole_show(text: &str) -> bool {
    text.match_indices("assert_").any(|(at, _)| {
        let rest = &text[at + "assert_".len()..];
        let Some(rest) = rest
            .strip_prefix("eq!(")
            .or_else(|| rest.strip_prefix("ne!("))
        else {
            return false;
        };
        let (first, rest) = word_and_rest(rest.trim_start());
        let Some(rest) = rest.trim_start().strip_prefix(',') else {
            return false;
        };
        let (second, _) = word_and_rest(rest.trim_start());
        ["read", "show"].contains(&first) && ["read", "show"].contains(&second)
    })
}

/// True when `text` gives a line or a column as a number, for example `line: 3`.
fn gives_a_place_as_a_number(text: &str) -> bool {
    ["line", "column"].iter().any(|key| {
        text.match_indices(key).any(|(at, _)| {
            let before = text[..at].bytes().next_back();
            let rest = text[at + key.len()..].trim_start();
            !before.is_some_and(is_word)
                && rest.strip_prefix(':').is_some_and(|number| {
                    number
                        .trim_start()
                        .starts_with(|c: char| c.is_ascii_digit())
                })
        })
    })
}

/// The show that the writer leaves out because they are the default (the options of a cue stack) are not a difference.
/// So the test compares the plan of each cue stack, and it compares no whole `Show` value. It keeps its 5 cases.
#[test]
fn the_cue_stacks_read_back_are_compared_by_the_plan_of_each_cue_stack() {
    const NAME: &str = "a_show_written_and_read_back_is_the_same_show";
    let text = text_of(&source("tests/file.rs"), NAME);
    assert!(!text.is_empty(), "tests/file.rs has the test {NAME}");
    assert!(
        !compares_the_whole_show(&text),
        "{NAME} compares the whole cue stacks read with the whole cue stacks written: their private options differ for the default cue stack options"
    );
    assert!(
        text.contains(".plan("),
        "{NAME} compares the plan of each cue stack"
    );
    for case in ["none", "red", "zero and black", "a rest", "two"] {
        assert!(
            text.contains(&format!("\"{case}\"")),
            "{NAME} keeps the case \"{case}\""
        );
    }
}

/// The broken place comes from the written text: no number gives a line or a column.
/// The test keeps `Unopened::Broken` and its 5 cases.
#[test]
fn the_broken_place_of_a_file_comes_from_the_written_text() {
    const NAME: &str = "a_file_that_fails_a_check_of_the_commands_is_not_read";
    let text = text_of(&source("tests/file.rs"), NAME);
    assert!(!text.is_empty(), "tests/file.rs has the test {NAME}");
    assert!(
        !gives_a_place_as_a_number(&text),
        "{NAME} gives the line or the column of a broken place as a number"
    );
    assert!(
        text.contains("Unopened::Broken"),
        "{NAME} still checks `Unopened::Broken`"
    );
    for case in [
        "a version key",
        "not JSON",
        "a key it does not know",
        "fixture 0",
        "a name too long",
    ] {
        assert!(
            text.contains(&format!("\"{case}\"")),
            "{NAME} keeps the case \"{case}\""
        );
    }
}

/// The room of the outputs is the constant `OUTPUTS_ROOM`, not its value.
/// The test keeps the check of the reserved room: `show_file::LIMIT.most`.
#[test]
fn the_room_of_the_outputs_comes_from_the_constant() {
    const NAME: &str = "the_longest_outputs_fit_beside_a_patch_at_its_most";
    let text = text_of(&source("tests/file.rs"), NAME);
    assert!(!text.is_empty(), "tests/file.rs has the test {NAME}");
    assert!(
        !has_word(&text, "2154"),
        "{NAME} gives the room of the outputs as the number 2154"
    );
    assert!(
        has_whole_name(&text, "show_file::OUTPUTS_ROOM"),
        "{NAME} takes the room of the outputs from `show_file::OUTPUTS_ROOM`"
    );
    assert!(
        text.contains("show_file::LIMIT.most"),
        "{NAME} still checks the reserved room: `show_file::LIMIT.most`"
    );
}
