//! The show file: a patch written and read back is the same patch; a file that fails a
//! check of the commands is not read; one change of a fixture is one line.

use engine_core::{
    Brightness, ChannelNumbers, Color, Light, Lights, Member, Members, MixRules, OtherEnd,
    PatchCommand, Pixels, Position, Refusal, Rgb, SavedLook, Target, Text, Universes, Unopened,
    Wheel,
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
        serde_json::from_str(&show_file::write(&patch, &Looks::new(), &[]).unwrap()).unwrap();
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

    let (_, looks, _) = show_file::read(&project.to_string(), &empty).unwrap();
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
    assert_eq!(saved.ordered_group(text("other")).unwrap(), [3]);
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
    assert_eq!(again.ordered_group(text("other")).unwrap(), [3]);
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
        ["patch", "groups", "looks", "rules", "modes", "outputs"]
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
        "rules": {"brightness":"Latest","other_end":"Reveal"},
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
    let original: serde_json::Value = serde_json::from_str(DIMMER).unwrap();
    let written: serde_json::Value = serde_json::from_str(&write(&restored).unwrap()).unwrap();
    assert_eq!(written, original);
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
    let refused = |reason| Unopened::Refused { reason };
    // (case, what is replaced, by what, why the file is not read)
    let cases = [
        (
            "a version key",
            "\"patch\": ",
            "\"version\": 10, \"patch\": ",
            Unopened::Broken {
                line: 2,
                column: 11,
            },
        ),
        (
            "not JSON",
            "\"groups\": []",
            "\"groups\": [",
            Unopened::Broken {
                line: 6,
                column: 14,
            },
        ),
        (
            "a key it does not know",
            "\"groups\": []",
            "\"groups\": [], \"devices\": []",
            Unopened::Broken {
                line: 6,
                column: 25,
            },
        ),
        (
            "fixture 0",
            r#""fixture":2"#,
            r#""fixture":0"#,
            Unopened::Broken {
                line: 4,
                column: 16,
            },
        ),
        (
            "a name too long",
            r#""name":"PAR 2""#,
            &format!(r#""name":"{long}""#),
            Unopened::Broken {
                line: 4,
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
    show_file::write(patch, &Looks::new(), &[])
}

/// The patch of `text`; its looks are tested in `looks.rs`.
fn read(text: &str, empty: &Patch) -> Result<Patch, Unopened> {
    show_file::read(text, empty).map(|(patch, ..)| patch)
}

fn saved(look: u16, target: Target, values: Light) -> SavedLook {
    SavedLook {
        look,
        name: text("red"),
        definition: engine_core::Definition::Step(engine_core::Step { target, values }.into()),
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
        let file = show_file::write(&patch, &looks, &[]).unwrap();
        let (_, read, _) = show_file::read(&file, &empty()).unwrap();
        assert_eq!(read, looks, "{case}");
    }
}

#[test]
fn a_look_the_patch_refuses_is_not_read() {
    let patch = patched(vec![lib(par("PAR 1", 1))]);
    let looks = Looks::new()
        .put(saved(1, Target::Fixture { fixture: 1 }, RED), &patch)
        .unwrap();
    let file = show_file::write(&patch, &looks, &[]).unwrap();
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

/// Row B1 of plan #507: beside a patch at its most, every output number with the longest
/// line fits in the file, and the looks keep their room. B2: the patch may still edit to its limit.
#[test]
fn the_longest_outputs_fit_beside_a_patch_at_its_most() {
    use engine_core::{Color, MAX_OUTPUTS, OutputKind, OutputNumber, Rate, RunNumbers};
    let longest = |id| show_file::SavedOutput {
        id: OutputNumber::try_from(id).unwrap(),
        kind: OutputKind::Ddp {
            address: "255.255.255.255:65535".parse().unwrap(),
            color: Color::Rgbw,
        },
        rate: Rate::FortyFour,
        universes: RunNumbers {
            first: 64,
            count: 64,
        },
    };
    // Plan #507, B1/B2: 16 × (128 bytes + 6 separators), plus 10 for the section.
    let most = show_file::MOST_BYTES - show_file::LOOKS_ROOM - 2154;
    assert_eq!(show_file::LIMIT.most, most, "reserved output room");
    let short = write(&par_with_a_longer_name(0)).unwrap().len();
    let patch = par_with_a_longer_name(most - short);
    let outputs: Vec<_> = (1..=u8::try_from(MAX_OUTPUTS).unwrap())
        .map(longest)
        .collect();
    let file = show_file::write(&patch, &Looks::new(), &outputs).unwrap();
    assert!(file.len() <= show_file::MOST_BYTES - show_file::LOOKS_ROOM);
    let (_, _, read) = show_file::read(&file, &empty()).unwrap();
    assert_eq!(read, outputs);

    let below = par_with_a_longer_name(most - short - 1);
    let file = show_file::write(&below, &Looks::new(), &outputs).unwrap();
    let (below, looks, read) = show_file::read(&file, &empty()).unwrap();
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
                fixture: 1,
                name: text(name),
            },
            &[],
        );
        let saved = result.map(|(patch, _)| {
            let patch = patch.unwrap();
            let file = show_file::write(&patch, &looks, &read).unwrap();
            assert!(file.len() <= show_file::MOST_BYTES - show_file::LOOKS_ROOM);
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
    use engine_core::{Color, OutputKind, OutputNumber, Rate, RunNumbers};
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
        universes: RunNumbers { first: 1, count: 1 },
    };
    // (case, the outputs of the file)
    for (case, outputs) in [("no output", vec![]), ("two outputs", vec![ddp(1), ddp(2)])] {
        let write =
            |extra| show_file::write(&par_with_a_longer_name(extra), &Looks::new(), &outputs);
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

#[test]
fn the_longest_look_fits_its_room() {
    let escaped = "\u{1}".repeat(Text::MOST);
    let longest = SavedLook {
        look: u16::MAX,
        name: text(&escaped),
        definition: engine_core::Definition::Step(
            engine_core::Step {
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
            }
            .into(),
        ),
    };
    let line = serde_json::to_string(&longest).unwrap();
    assert!(line.len() <= show_file::LOOK_MOST, "{}", line.len());
}

#[test]
fn the_mixer_settings_are_saved_and_read_back() {
    let changed = MixRules {
        brightness: Brightness::Highest,
        other_end: OtherEnd::Stay,
    };
    for rules in [MixRules::default(), changed] {
        let file = show_file::write(&empty(), &Looks::new().with_rules(rules), &[]).unwrap();
        let (_, looks, _) = show_file::read(&file, &empty()).unwrap();
        assert_eq!(looks.rules(), rules);
    }
}

/// The outputs of a file, each entry the shape of `SetOutput` with its rate (#507). A
/// broken entry breaks the file at its line.
#[test]
fn a_file_keeps_its_outputs_each_number_once() {
    use engine_core::{Color, OutputKind, OutputNumber, Rate, RunNumbers};
    use show_file::SavedOutput;

    let ddp = r#"{"id":1,"kind":{"Ddp":{"address":"10.0.0.5:4048","color":"Rgb"}},"rate":"60","universes":{"first":1,"count":1}}"#;
    let pro = r#"{"id":2,"kind":{"DmxUsbPro":{"adapter":1}},"rate":"44","universes":{"first":2,"count":1}}"#;
    let saved = |id, kind, rate, first| SavedOutput {
        id: OutputNumber::try_from(id).unwrap(),
        kind,
        rate,
        universes: RunNumbers { first, count: 1 },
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
    let file = show_file::write(&empty(), &Looks::new(), &[]).unwrap();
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
            vec![
                r#"{"id":0,"kind":{"DmxUsbPro":{"adapter":1}},"rate":"44","universes":{"first":1,"count":1}}"#,
            ],
            broken(first),
        ),
        (
            "R4 number 17",
            vec![
                r#"{"id":17,"kind":{"DmxUsbPro":{"adapter":1}},"rate":"44","universes":{"first":1,"count":1}}"#,
            ],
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
            vec![r#"{"id":1,"kind":{"Laser":{}},"rate":"44","universes":{"first":1,"count":1}}"#],
            broken(first),
        ),
        (
            "R7 an unknown key",
            vec![
                r#"{"id":1,"kind":{"DmxUsbPro":{"adapter":1}},"rate":"44","universes":{"first":1,"count":1},"route":[]}"#,
            ],
            broken(first),
        ),
        (
            "R8 a rate of 50",
            vec![
                r#"{"id":1,"kind":{"DmxUsbPro":{"adapter":1}},"rate":"50","universes":{"first":1,"count":1}}"#,
            ],
            broken(first),
        ),
        (
            "R9 no rate",
            vec![
                r#"{"id":1,"kind":{"DmxUsbPro":{"adapter":1}},"universes":{"first":1,"count":1}}"#,
            ],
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
            let again = show_file::write(&empty(), &Looks::new(), &outputs).unwrap();
            assert_eq!(again, text, "{row}: written again");
        }
    }
}

/// Every key of the file is required: a file without one is broken where it ends, at
/// its last line (serde names a missing key at the closing brace).
#[test]
fn a_file_without_one_of_its_keys_is_broken() {
    let file = show_file::write(&empty(), &Looks::new(), &[]).unwrap();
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
