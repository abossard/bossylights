//! The show file: a patch written and read back is the same patch; a file that fails a
//! check of the commands is not read; one change of a fixture is one line.

use engine_core::{
    Brightness, ChannelNumbers, Color, Light, Lights, ManualEnd, Member, Members, MixRules,
    OtherEnd, PatchCommand, Pixels, Position, Refusal, Rgb, Saved, Target, Text, Universes,
    Unopened, Wheel,
};
use fixture_library::{Fixture, parse};
use looks::Looks;
use rig::{Patch, Whole};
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
    // no output here: what an output sends is never asked
    let whole = Whole(|_| std::num::NonZeroU16::MIN);
    Patch::new(Universes::new(2).unwrap(), Lights::new(64).unwrap(), whole)
}

#[test]
fn a_show_with_many_sequences_opens() {
    let empty = Patch::new(
        Universes::new(18).unwrap(),
        Lights::MOST,
        Whole(|_| std::num::NonZeroU16::MIN),
    );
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
        serde_json::from_str(&show_file::write(&patch, &Looks::new()).unwrap()).unwrap();
    let mut rows = vec![serde_json::json!({
        "look": 1, "name": "red",
        "step": {
            "target": {"Fixture": {"fixture": 1}},
            "values": {"colour": {"red": 65535, "green": 0, "blue": 0}}
        }
    })];
    rows.extend((2..=403).map(|look| {
        serde_json::json!({
            "look": look, "name": format!("cue {look}"),
            "sequence": {"items": [{"look": 1}]}
        })
    }));
    project["looks"] = serde_json::Value::Array(rows);

    let (_, looks) = show_file::read(&project.to_string(), &empty).unwrap();
    assert_eq!(looks.all().len(), 403);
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
            "../../../research/rig-viz/fixtures/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf"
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

#[test]
fn a_saved_beam_layout_keeps_the_ownership_proved_when_it_was_written() {
    let fixture = parse("beams.qxf", br#"
        <FixtureDefinition><Manufacturer>Test</Manufacturer><Model>Beams</Model><Type>Moving Head</Type>
        <Channel Name="A: Dimmer" Preset="IntensityDimmer"/><Channel Name="A: Gate"><Group>Shutter</Group></Channel>
        <Channel Name="Focus"><Group>Beam</Group></Channel><Channel Name="Red"><Group>Intensity</Group></Channel>
        <Channel Name="B: Dimmer" Preset="IntensityDimmer"/><Channel Name="B: Gate"><Group>Shutter</Group></Channel>
        <Mode Name="Six"><Channel Number="0">A: Dimmer</Channel><Channel Number="1">A: Gate</Channel>
        <Channel Number="2">Focus</Channel><Channel Number="3">Red</Channel>
        <Channel Number="4">B: Dimmer</Channel><Channel Number="5">B: Gate</Channel></Mode></FixtureDefinition>"#).unwrap();
    let add = PatchCommand::Patch {
        name: text("Beams"),
        maker: text("Test"),
        model: text("Beams"),
        mode: text("Six"),
        at: at(1, 1),
    };
    let fresh = patched(vec![(add, vec![fixture]), lib(par("PAR", 50))]);
    let mut show: serde_json::Value = serde_json::from_str(&write(&fresh).unwrap()).unwrap();
    let key = show["patch"][0]["mode"].as_str().unwrap().to_owned();
    let current = serde_json::json!([[0, 1, 2, 3], [4, 5]]);
    let historic = serde_json::json!([[0, 1], [4, 5]]);
    assert_eq!(show["modes"][&key]["mode"]["beams"], current);
    for (beams, par) in [(current, 3), (historic, 4)] {
        show["modes"][&key]["mode"]["beams"] = beams.clone();
        show["patch"][1]["first"] = serde_json::json!(par);
        let restored = read(&show.to_string(), &empty()).unwrap();
        let reopened = read(&write(&restored).unwrap(), &empty()).unwrap();
        assert_eq!(reopened.fixtures()[1].first, par);
        assert_eq!(
            serde_json::to_value(&reopened.mode(1).unwrap().beams).unwrap(),
            beams
        );
    }
    // Neither generation assigned just Focus to beam A.
    show["modes"][&key]["mode"]["beams"] = serde_json::json!([[0, 1, 2], [4, 5]]);
    assert!(matches!(
        read(&show.to_string(), &empty()),
        Err(Unopened::Broken { .. })
    ));
}

#[test]
fn named_beams_with_a_layout_have_no_matrix_pixels() {
    let (mut with_layout, key) = hero_and_par();
    // A fixture-level Layout can also exist without QXF heads. Its two cells
    // must not turn independently aimed Spot and Wash beams into matrix pixels.
    with_layout["modes"][&key]["mode"]["layout"] = serde_json::json!({"width":2, "height":1});
    let with_layout = read(&with_layout.to_string(), &empty()).unwrap();
    assert!(matches!(
        with_layout.bind_wave(engine_core::WaveTarget::Matrix { fixture: 1 }),
        Err(Refusal::NoMatrix)
    ));
}

#[test]
fn named_beams_keep_their_targets_when_moved_or_reopened_beside_an_older_fixture() {
    // The 12-channel mode patched as one light in older shows. The PAR immediately
    // after it and any group naming that PAR must keep the number saved in the file.
    let (mut show, key) = hero_and_par();
    let targets = |patch: &Patch| {
        patch
            .fixtures()
            .iter()
            .map(|f| (f.first, f.lights))
            .collect::<Vec<_>>()
    };
    for (has_beams, par_number, par_index) in [(true, 4, 3), (false, 2, 1)] {
        if !has_beams {
            // The old mode had the same channels and no saved beam sections.
            assert!(
                show["modes"][&key]["mode"]
                    .as_object_mut()
                    .unwrap()
                    .remove("beams")
                    .is_some()
            );
            show["patch"][1]["first"] = serde_json::json!(par_number);
        }
        show["groups"] =
            serde_json::json!([{"name": "other", "members": [{"Light": {"light": par_number}}]}]);
        let saved = read(&show.to_string(), &empty()).unwrap();
        let expected = [(1, par_number - 1), (par_number, 1)];
        assert_eq!(targets(&saved), expected);
        assert_eq!(saved.ordered_group(text("other")).unwrap(), [par_index]);
        let moved = saved
            .update(
                PatchCommand::Move {
                    fixture: 1,
                    at: at(2, 30),
                },
                &[],
            )
            .unwrap()
            .0
            .unwrap();
        let again = read(&write(&moved).unwrap(), &empty()).unwrap();
        assert_eq!(targets(&again), expected);
        assert_eq!(again.fixtures()[0].universe, 2);
        assert_eq!(again.ordered_group(text("other")).unwrap(), [par_index]);
    }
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
    assert_eq!(show["version"], 7);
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
        "version": 7,
        "patch": [{"fixture":1,"name":"Dimmer","mode":"Generic / Dimmer / 1ch","at":{"universe":1,"address":1},"first":1}],
        "groups": [], "looks": [],
        "rules": {"brightness":"Latest","manual_end":"UntilRelease","other_end":"Reveal"},
        "modes": {"Generic / Dimmer / 1ch": {"maker":"Generic","model":"Dimmer","mode":{
            "name":"1ch","channels":[{"name":"Dimmer","function":"Dimmer","byte":"Coarse","default":null,"direction":null,"ranges":[]}],
            "pixels":[],"layout":null,"degrees":null
        }}}
    }"#;

#[test]
fn a_channel_that_declares_nothing_opens_and_is_written_the_same() {
    let restored = read(DIMMER, &empty()).unwrap();
    let channel = &restored.mode(1).unwrap().channels[0];
    assert_eq!(channel.function, fixture_library::Function::Dimmer);
    assert_eq!(channel.writer_function(), fixture_library::Function::Dimmer);
    assert_eq!(
        channel.role(),
        fixture_library::Function::Other(String::new())
    );
    let original: serde_json::Value = serde_json::from_str(DIMMER).unwrap();
    let written: serde_json::Value = serde_json::from_str(&write(&restored).unwrap()).unwrap();
    assert_eq!(written, original);
    assert_eq!(
        restored.prepare().configured()[0].follows,
        engine_core::Follows::NONE
    );
    let light = engine_core::LightNumber::new(0, Lights::MOST).unwrap();
    assert_eq!(restored.fields(light).unwrap().dimmers().count(), 1);
}

#[test]
fn saved_declarations_decide_which_historical_dimmer_can_take_brightness() {
    // Put each real channel beside the same three RGB emitters. In v7 the cached
    // function could miss the SlimPAR dimmer or claim the Hero CTO was a dimmer.
    let rgb = write(&patched(vec![lib(par("RGB", 1))])).unwrap();
    let held = Light {
        intensity: Some(0x8000),
        colour: Some(Rgb {
            red: u16::MAX,
            green: 0x8000,
            blue: 0x4000,
        }),
        ..Light::DARK
    };
    let fixtures: &[(&str, &[u8], &str, usize, bool)] = &[
        (
            "SlimPAR",
            include_bytes!("../../rig/tests/definitions/Chauvet-SlimPAR-38.qxf"),
            "7 channel",
            6,
            true,
        ),
        (
            "Hero",
            include_bytes!(
                "../../../research/rig-viz/fixtures/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf"
            ),
            "12 Channel",
            7,
            false,
        ),
    ];
    let light = engine_core::LightNumber::new(0, Lights::MOST).unwrap();
    let both = engine_core::Follows::MASTER.with(engine_core::Follows::BLACKOUT);
    let mut rendered = Vec::new();
    for &(file, bytes, mode, index, dims) in fixtures {
        let fixture = parse(file, bytes).unwrap();
        let channel = &fixture
            .modes
            .iter()
            .find(|m| m.name == mode)
            .unwrap()
            .channels[index];
        let mut data: serde_json::Value = serde_json::from_str(&rgb).unwrap();
        assert_eq!(data["version"], 7);
        let mut pinned = serde_json::to_value(channel).unwrap();
        pinned["function"] = if dims {
            serde_json::json!({"Other": "Intensity"})
        } else {
            serde_json::json!("Dimmer")
        };
        data["modes"]["Generic / Generic RGB / RGB"]["mode"]["channels"]
            .as_array_mut()
            .unwrap()
            .push(pinned);
        let restored = read(&data.to_string(), &empty()).unwrap();
        let reopened = read(&write(&restored).unwrap(), &empty()).unwrap();
        let expected = if dims {
            both
        } else {
            engine_core::Follows::NONE
        };
        for patch in [&restored, &reopened] {
            let plan = patch.prepare();
            assert_eq!(plan.configured()[3].follows, expected, "{file}");
            let mut frame = [0; 4];
            for config in plan.configured() {
                frame[config.at as usize] = config.rest;
            }
            for (field, word) in patch.fields(light).unwrap().offers(&held) {
                let engine_core::Field::Byte(at) = field else {
                    panic!("{file}: expected four coarse channels");
                };
                frame[at as usize] = word.to_be_bytes()[0];
            }
            rendered.push((file, frame));
            assert_eq!(
                patch.fields(light).unwrap().dimmers().count(),
                usize::from(dims),
                "{file}"
            );
        }
    }
    // Read from v7, then written and reopened again. Only one stage dims the RGB.
    assert_eq!(
        rendered,
        [
            ("SlimPAR", [255, 128, 64, 128]),
            ("SlimPAR", [255, 128, 64, 128]),
            ("Hero", [128, 64, 32, 0]),
            ("Hero", [128, 64, 32, 0]),
        ]
    );
}

#[test]
fn a_channel_field_the_file_does_not_know_is_refused() {
    for (field, value) in [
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
fn assert_same_patch(read: &Patch, original: &Patch) {
    assert_eq!(read.prepare(), original.prepare());
    assert_eq!(read.groups(), original.groups());
    assert_eq!(read.fixtures(), original.fixtures());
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
                lib(PatchCommand::Unpatch { fixture: 1 }),
            ],
        ),
        (
            "unpatched, then a bar: number 1, lights from 4",
            vec![
                lib(par("PAR 1", 1)),
                lib(par("PAR 2", 4)),
                lib(PatchCommand::Unpatch { fixture: 1 }),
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
    let version = format!("\"version\": {}", show_file::VERSION);
    let newer = format!("\"version\": {}", show_file::VERSION + 1);
    let versioned = format!("{version},\n");
    let refused = |reason| Unopened::Refused { reason };
    // (case, what is replaced, by what, why the file is not read)
    let cases = [
        (
            "a newer version",
            version.as_str(),
            newer.as_str(),
            Unopened::Newer {
                version: show_file::VERSION + 1,
            },
        ),
        (
            "version 0",
            version.as_str(),
            r#""version": 0"#,
            Unopened::Broken {
                line: 2,
                column: 14,
            },
        ),
        (
            "no version",
            versioned.as_str(),
            "",
            Unopened::Broken {
                line: 56,
                column: 1,
            },
        ),
        (
            "not JSON",
            "\"groups\": []",
            "\"groups\": [",
            Unopened::Broken {
                line: 7,
                column: 14,
            },
        ),
        (
            "a key it does not know",
            "\"groups\": []",
            "\"groups\": [], \"outputs\": []",
            Unopened::Broken {
                line: 7,
                column: 25,
            },
        ),
        (
            "fixture 0",
            r#""fixture":2"#,
            r#""fixture":0"#,
            Unopened::Broken {
                line: 5,
                column: 16,
            },
        ),
        (
            "a name too long",
            r#""name":"PAR 2""#,
            &format!(r#""name":"{long}""#),
            Unopened::Broken {
                line: 5,
                column: 155,
            },
        ),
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
    let wrong: Vec<String> = cases
        .into_iter()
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
                fixture: 2,
                at: at(1, 100),
            },
        ),
        (
            "rename",
            PatchCommand::Rename {
                fixture: 2,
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
        let opened = crate::read(&text, &empty()).map(|read| assert_same_patch(&read, &at_most));
        assert_eq!(opened, read, "{case}: read");
    }
}

#[test]
fn a_patch_kept_in_its_file_refuses_the_command_that_would_take_the_file_over_the_most() {
    // the patch leaves the room every look may take
    let most = show_file::LIMIT.most;
    let short = write(&par_with_a_longer_name(0)).unwrap().len();
    let none = write(&empty()).unwrap().len();
    // the file at the most, with the PAR named "PAR 1"
    let full = par_with_a_longer_name(most - short).kept_in(show_file::LIMIT);
    let rename = |name: &str| PatchCommand::Rename {
        fixture: 1,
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
        ("unpatched", PatchCommand::Unpatch { fixture: 1 }, Ok(none)),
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

static ENCODED: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

/// The show file's limit, counting each definition it encodes.
const COUNTING: rig::Limit = rig::Limit {
    encode: |maker, model, mode| {
        ENCODED.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        (show_file::LIMIT.encode)(maker, model, mode)
    },
    ..show_file::LIMIT
};

#[test]
fn a_definition_is_encoded_once_when_patched_and_no_change_after_it_encodes_a_mode() {
    use std::sync::atomic::Ordering::SeqCst;
    let library = library();
    let step = |patch: &Patch, command| {
        let (next, _) = patch.update(command, &library).unwrap();
        next.unwrap_or_else(|| patch.clone())
    };
    let kept = step(&empty().kept_in(COUNTING), par("PAR 1", 1));
    assert_eq!(ENCODED.load(SeqCst), 1, "patched: encoded once");
    // (case, command): none encodes, and the file is the file of a patch that was not kept
    let cases = [
        (
            "renamed",
            PatchCommand::Rename {
                fixture: 1,
                name: text("PAR 2"),
            },
        ),
        (
            "moved",
            PatchCommand::Move {
                fixture: 1,
                at: at(1, 20),
            },
        ),
        (
            "a group",
            PatchCommand::SetGroup {
                name: text("front"),
                members: Members::new(&[Member::Fixture { fixture: 1 }]).unwrap(),
            },
        ),
    ];
    let mut patch = kept;
    for (case, command) in cases {
        patch = step(&patch, command);
        assert_eq!(ENCODED.load(SeqCst), 1, "{case}: encoded nothing");
    }
    let plain = write(&patch).unwrap();
    let same = ["PAR 2", "front"].iter().all(|n| plain.contains(n));
    assert!(same, "the file has the changes");
    assert!(show_file::LIMIT.most >= plain.len());
}

/// The text of `patch` with no looks.
fn write(patch: &Patch) -> Option<String> {
    show_file::write(patch, &Looks::new())
}

/// The patch of `text`; its looks are tested in `looks.rs`.
fn read(text: &str, empty: &Patch) -> Result<Patch, Unopened> {
    show_file::read(text, empty).map(|(patch, _)| patch)
}

fn saved(look: u16, target: Target, values: Light) -> Saved {
    Saved {
        look,
        name: text("red"),
        step: engine_core::Step { target, values },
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

#[test]
fn looks_written_and_read_back_are_the_same_looks() {
    let patch = patched(vec![lib(par("PAR 1", 1))]);
    let fixture = Target::Fixture { fixture: 1 };
    let zero = Light {
        intensity: Some(0),
        colour: Some(Rgb {
            red: 0,
            green: 0,
            blue: 0,
        }),
        ..Light::DARK
    };
    // (case, looks)
    let cases = [
        ("none", vec![]),
        ("red", vec![saved(1, fixture, RED)]),
        ("zero and black", vec![saved(7, fixture, zero)]),
        (
            "a rest",
            vec![saved(2, Target::Light { light: 1 }, Light::DARK)],
        ),
        ("two", vec![saved(9, fixture, RED), saved(1, fixture, zero)]),
    ];
    for (case, all) in cases {
        let looks = all
            .iter()
            .try_fold(Looks::new(), |looks, saved| looks.put(*saved, &patch))
            .unwrap();
        let file = show_file::write(&patch, &looks).unwrap();
        let (_, read) = show_file::read(&file, &empty()).unwrap();
        assert_eq!(read, looks, "{case}");
    }
}

#[test]
fn a_look_the_patch_refuses_is_not_read() {
    let patch = patched(vec![lib(par("PAR 1", 1))]);
    let looks = Looks::new()
        .put(saved(1, Target::Fixture { fixture: 1 }, RED), &patch)
        .unwrap();
    let file = show_file::write(&patch, &looks).unwrap();
    let refused = |reason| Err(Unopened::Refused { reason });
    let row = r#"{"look":1,"name":"red","step":{"target":{"Fixture":{"fixture":1}}"#;
    assert!(file.contains(row), "{file}");
    let whole = file.lines().find(|line| line.contains(row)).unwrap().trim();
    // (case, the look's line becomes, why the file is not read)
    let cases = [
        (
            "a fixture not patched",
            row.replace("\"fixture\":1}", "\"fixture\":2}"),
            refused(Refusal::NotPatched),
        ),
        (
            "a group there is none of",
            row.replace(
                r#"{"Fixture":{"fixture":1}}"#,
                r#"{"Group":{"group":"front"}}"#,
            ),
            refused(Refusal::NoSuchGroup),
        ),
        (
            "two of one number",
            format!("{whole},\n    {row}"),
            Err(Unopened::LookTaken { look: 1 }),
        ),
    ];
    for (case, to, why) in cases {
        let read = show_file::read(&file.replacen(row, &to, 1), &empty());
        assert_eq!(read.map(|_| ()), why, "{case}");
    }
}

#[test]
fn a_file_one_byte_over_the_most_is_not_read() {
    let most = show_file::MOST_BYTES;
    let too_big = Err(Unopened::TooBig {
        most: u32::try_from(most).unwrap(),
    });
    let short = write(&par_with_a_longer_name(0)).unwrap().len();
    let at_most = write(&par_with_a_longer_name(most - short)).unwrap();
    assert_eq!(at_most.len(), most);
    assert!(read(&at_most, &empty()).is_ok());
    let over = at_most.replacen("\"name\": \"Red", "\"name\": \"Redx", 1);
    assert_eq!(over.len(), most + 1);
    assert_eq!(read(&over, &empty()), too_big);
}

#[test]
fn the_longest_look_fits_its_room() {
    let escaped = "\u{1}".repeat(Text::MOST);
    let longest = Saved {
        look: u16::MAX,
        name: text(&escaped),
        step: engine_core::Step {
            target: Target::Group {
                group: text(&escaped),
            },
            values: Light {
                intensity: Some(u16::MAX),
                colour: Some(Rgb {
                    red: u16::MAX,
                    green: u16::MAX,
                    blue: u16::MAX,
                }),
                position: Some(Position {
                    pan: u16::MAX,
                    tilt: u16::MAX,
                }),
                zoom: Some(u16::MAX),
                gobos: [Some(u8::MAX); Wheel::COUNT],
            },
        },
    };
    let line = serde_json::to_string(&longest).unwrap();
    assert!(line.len() <= show_file::LOOK_MOST, "{}", line.len());
}

#[test]
fn the_mixer_settings_are_saved_and_read_back() {
    let changed = MixRules {
        brightness: Brightness::Highest,
        manual_end: ManualEnd::UntilStop,
        other_end: OtherEnd::Stay,
    };
    for rules in [MixRules::default(), changed] {
        let file = show_file::write(&empty(), &Looks::new().with_rules(rules)).unwrap();
        let (_, looks) = show_file::read(&file, &empty()).unwrap();
        assert_eq!(looks.rules(), rules);
    }
}

/// Every key of the file is required: a file without one is broken where it ends, at
/// its last line (serde names a missing key at the closing brace).
#[test]
fn a_file_without_one_of_its_keys_is_broken() {
    let file = show_file::write(&empty(), &Looks::new()).unwrap();
    for key in ["patch", "groups", "looks", "rules", "modes"] {
        let start = file.find(&format!("  \"{key}\"")).unwrap();
        let end = start + file[start..].find('\n').unwrap() + 1;
        let mut without = file.clone();
        without.replace_range(start..end, "");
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

/// No reader for an older file, no migration (owner): it is left alone, and says which
/// version it is in (show-file-format.md, "Older, newer and broken files").
#[test]
fn an_older_file_is_left_alone() {
    let file = write(&patched(vec![lib(par("PAR", 1))])).unwrap();
    let now = format!("\"version\": {}", show_file::VERSION);
    // (version, read)
    let cases = [
        (1, Err(Unopened::Older { version: 1 })),
        (2, Err(Unopened::Older { version: 2 })),
        (3, Err(Unopened::Older { version: 3 })),
        (4, Err(Unopened::Older { version: 4 })),
        (5, Err(Unopened::Older { version: 5 })),
        (6, Err(Unopened::Older { version: 6 })),
        (7, Ok(1)),
    ];
    for (version, answer) in cases {
        let text = file.replace(&now, &format!("\"version\": {version}"));
        let read = show_file::read(&text, &empty()).map(|(patch, _)| patch.fixtures().len());
        assert_eq!(read, answer, "version {version}");
    }
}

#[test]
fn old_random_strobes_and_new_directional_random_strobes_survive_reopening() {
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
    let fresh = write(&patch).unwrap();
    // Previous v7 show files stored only the unit variant for this same QXF preset.
    let mut old: serde_json::Value = serde_json::from_str(&fresh).unwrap();
    let mode = &mut old["modes"]["American DJ / Focus Spot 4Z / 16 Channel"]["mode"];
    let band = mode["channels"][5]["ranges"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|r| r["min"] == 192 && r["max"] == 223)
        .unwrap();
    assert_eq!(
        band["does"],
        serde_json::json!({"Strobe": {"RandomGoes": "Up"}})
    );
    band["does"] = serde_json::json!({"Strobe": "Random"});
    for (file, pace) in [
        (fresh, Pace::RandomGoes(Direction::Up)),
        (old.to_string(), Pace::Random),
    ] {
        let restored = read(&file, &empty()).unwrap();
        let reopened = read(&write(&restored).unwrap(), &empty()).unwrap();
        for patch in [restored, reopened] {
            let band = patch.mode(1).unwrap().channels[5]
                .ranges
                .iter()
                .find(|r| (r.min, r.max) == (192, 223))
                .unwrap();
            assert_eq!(band.does, Some(Does::Strobe(pace)));
        }
    }
}
