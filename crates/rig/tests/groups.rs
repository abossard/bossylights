//! Groups, by command: patch and command in, effects and the groups after out.

mod common;

use common::{fixture, these};
use engine_core::{
    ChannelNumbers, Fixtures, LightRun, Lights, Member, Members, Naming, Panel, PatchCommand,
    PixelOrder, Pixels, Property, Refusal, Rgb, Target, Text, Universes, Value, Wiring,
};
use fixture_library::Fixture;
use rig::{Patch, PatchEffect};
use std::num::NonZeroU16;
use std::time::Duration;

fn text(text: &str) -> Text {
    Text::new(text).unwrap()
}

fn par(name: &str, universe: u16, address: u16) -> PatchCommand {
    PatchCommand::Patch {
        name: text(name),
        maker: text("Generic"),
        model: text("Generic RGB"),
        mode: text("RGB"),
        at: ChannelNumbers { universe, address },
    }
}

/// A bar of 8 pixels at 2.1: 9 lights, the bar first.
fn bar() -> PatchCommand {
    PatchCommand::Patch {
        name: text("Bar"),
        maker: text("XStatic"),
        model: text("X-240Bar RGB"),
        mode: text("26 Channel"),
        at: ChannelNumbers {
            universe: 2,
            address: 1,
        },
    }
}

const fn f(fixture: u16) -> Member {
    Member::Fixture { fixture }
}

const fn l(light: u32) -> Member {
    Member::Light { light }
}

fn set(name: &str, members: &[Member]) -> PatchCommand {
    PatchCommand::SetGroup {
        name: text(name),
        members: Members::new(members),
    }
}

fn remove(name: &str) -> PatchCommand {
    PatchCommand::RemoveGroup { name: text(name) }
}

fn red(group: &str) -> PatchCommand {
    PatchCommand::Grab {
        target: Target::Group { group: text(group) },
        value: Value::Colour(Rgb {
            red: 0xffff,
            green: 0,
            blue: 0,
        }),
    }
}

fn library() -> Vec<Fixture> {
    ["Generic-Generic-RGB.qxf", "XStatic-X-240Bar-RGB.qxf"]
        .map(fixture)
        .into()
}

/// An effect in words: `colour 0+3` (first light from 0, count), `fields`, `gone 1+1`.
/// The runs of a group sent as one: `colour 0+1 2+1`.
fn said(effect: &PatchEffect) -> String {
    let lower = |property: Property| format!("{property:?}").to_lowercase();
    let runs = |what: String, runs: &[LightRun]| {
        [what]
            .into_iter()
            .chain(runs.iter().map(|r| run(*r)))
            .collect::<Vec<_>>()
            .join(" ")
    };
    match effect {
        PatchEffect::Patched { fixture } => format!("patched {fixture}"),
        PatchEffect::Copied(copies) => format!("copied {}", copies.len()),
        PatchEffect::Fields(_) => "fields".to_string(),
        PatchEffect::GroupMasters(levels) => format!("group masters {levels:?}"),
        PatchEffect::Send(command) => format!("{command:?}"),
        PatchEffect::Gone { lights } => format!("gone {}", run(*lights)),
        PatchEffect::Rebind { lights } => format!("rebind {}", run(*lights)),
        PatchEffect::GroupValue(of) => format!("group {} {:?}", of.group.as_str(), of.value),
        PatchEffect::Release {
            property, runs: of, ..
        } => runs(format!("release {}", lower(*property)), of),
        PatchEffect::Grab {
            value, runs: of, ..
        } => runs(lower(value.property()), of),
    }
}

fn run(run: LightRun) -> String {
    format!("{}+{}", run.first().index(), run.count())
}

/// The groups in words: `front: F3 F1 L5`.
fn groups(patch: &Patch) -> Vec<String> {
    patch
        .groups()
        .iter()
        .map(|g| {
            let members: Vec<String> = g
                .members
                .iter()
                .map(|m| match *m {
                    Member::Fixture { fixture } => format!(" F{fixture}"),
                    Member::Light { light } => format!(" L{light}"),
                })
                .collect();
            format!("{}:{}", g.name, members.concat())
        })
        .collect()
}

#[test]
fn a_group_command_makes_new_groups_and_says_what_follows() {
    let library = library();
    // PARs 1, 2, 3 are fixtures 1, 2, 3 with lights 1, 2, 3. The bar is fixture 4, lights
    // 4 (the bar) and 5 to 12 (its pixels).
    let rig = vec![
        par("PAR 1", 1, 1),
        par("PAR 2", 1, 4),
        par("PAR 3", 1, 7),
        bar(),
    ];
    let front = set("front", &[f(3), f(1), f(2)]);
    let back = set("back", &[l(6), l(5), f(1)]);
    let with = |more: &[PatchCommand]| [rig.as_slice(), more].concat();
    let rename = |from: &str, to: &str| PatchCommand::RenameGroup {
        from: text(from),
        to: text(to),
    };
    // (patch before, command, effects or why not, groups after)
    type Done = Result<&'static [&'static str], Refusal>;
    type Case = (
        Vec<PatchCommand>,
        PatchCommand,
        Done,
        &'static [&'static str],
    );
    let add = |group: Option<&str>, fixtures: &[u16]| PatchCommand::AddToGroup {
        group: group.map(text),
        fixtures: Fixtures::new(fixtures),
    };
    let take = |group: &str, fixtures: &[u16]| PatchCommand::RemoveFromGroup {
        group: text(group),
        fixtures: Fixtures::new(fixtures),
    };
    let at = ChannelNumbers {
        universe: 2,
        address: 101,
    };
    let two = NonZeroU16::new(2).unwrap();
    let wash = |address, naming| PatchCommand::PatchMany {
        name: text("Wash"),
        maker: text("Generic"),
        model: text("Generic RGB"),
        mode: text("RGB"),
        at: ChannelNumbers {
            universe: 2,
            address,
        },
        quantity: NonZeroU16::MIN,
        into: None,
        number: None,
        naming,
    };
    let panel = |into: Option<&str>, naming| PatchCommand::PatchPanel {
        name: text("Panel"),
        panel: Panel {
            columns: Pixels::try_from(2).unwrap(),
            rows: Pixels::try_from(1).unwrap(),
            color: PixelOrder::Rgb,
            wiring: Wiring::default(),
        },
        at,
        quantity: NonZeroU16::MIN,
        into: into.map(text),
        number: None,
        naming,
    };
    let cases: [Case; 47] = [
        // a pixel panel is a group of its own, but not with another group and not with no group
        (
            with(&[]),
            panel(None, Naming::Group),
            Ok(&["patched 5", "fields"]),
            &["Panel: F5"],
        ),
        (
            with(&[]),
            panel(Some("wall"), Naming::Group),
            Ok(&["patched 5", "fields"]),
            &["wall: F5"],
        ),
        (
            with(&[]),
            panel(None, Naming::Number),
            Ok(&["patched 5", "fields"]),
            &[],
        ),
        // 2 fixtures of one type that get one name one after the other are a group too
        (
            with(&[]),
            wash(101, Naming::Group),
            Ok(&["patched 5", "fields"]),
            &[],
        ),
        (
            with(&[wash(101, Naming::Group)]),
            wash(104, Naming::Group),
            Ok(&["patched 6", "fields"]),
            &["Wash: F5 F6"],
        ),
        (
            with(&[wash(101, Naming::Group)]),
            wash(104, Naming::Number),
            Ok(&["patched 6", "fields"]),
            &[],
        ),
        // not the one that is in another group
        (
            with(&[wash(101, Naming::Group), set("front", &[f(5), f(1)])]),
            wash(104, Naming::Group),
            Ok(&["patched 6", "fields"]),
            &["front: F5 F1", "Wash: F6"],
        ),
        (
            with(&[wash(101, Naming::Group), set("front", &[f(5)])]),
            wash(104, Naming::Group),
            Ok(&["patched 6", "fields"]),
            &["front: F5 F6"],
        ),
        // fixtures go into a group after its members, and out of it: each other member stays
        (
            with(&[front.clone(), set("one", &[f(3)])]),
            add(Some("one"), &[3, 1]),
            Ok(&[]),
            &["front: F3 F1 F2", "one: F3 F1"],
        ),
        (
            with(std::slice::from_ref(&back)),
            add(Some("back"), &[4, 2]),
            Ok(&[]),
            &["back: L6 L5 F1 F2"],
        ),
        (
            with(std::slice::from_ref(&front)),
            add(None, &[1, 2]),
            Ok(&[]),
            &["front: F3 F1 F2", "PAR: F1 F2"],
        ),
        // a new group says what it has: the name of its fixtures, and Group 1 when it has none
        (
            with(&[set("PAR", &[f(1)])]),
            add(None, &[2, 3]),
            Ok(&[]),
            &["PAR: F1", "PAR group 2: F2 F3"],
        ),
        (with(&[]), add(None, &[]), Ok(&[]), &["Group 1:"]),
        (with(&[]), add(Some("new"), &[1]), Ok(&[]), &["new: F1"]),
        (
            with(std::slice::from_ref(&back)),
            take("back", &[4]),
            Ok(&[]),
            &["back: F1"],
        ),
        (
            with(&[]),
            take("back", &[4]),
            Err(Refusal::NoSuchGroup),
            &[],
        ),
        // a copy goes into the groups of its fixture with the same heads: it has the lights 13 to 21
        (
            with(std::slice::from_ref(&back)),
            PatchCommand::CopyFixtures {
                fixtures: Fixtures::new(&[4]),
                at,
                quantity: NonZeroU16::MIN,
            },
            Ok(&["copied 1", "fields"]),
            &["back: L6 L5 F1 L15 L14"],
        ),
        // fixtures of one type that get one name together are a group
        (
            with(&[]),
            PatchCommand::PatchMany {
                name: text("Wash"),
                maker: text("Generic"),
                model: text("Generic RGB"),
                mode: text("RGB"),
                at,
                quantity: two,
                into: None,
                number: None,
                naming: Naming::Group,
            },
            Ok(&["patched 5", "fields"]),
            &["Wash: F5 F6"],
        ),
        (
            with(&[set("PAR", &[f(1), f(2)])]),
            PatchCommand::Rename {
                fixtures: Fixtures::new(&[1, 2]),
                name: text("Wash"),
            },
            Ok(&[]),
            &["Wash: F1 F2"],
        ),
        // set group: members in the order given, each patched
        (with(&[]), front.clone(), Ok(&[]), &["front: F3 F1 F2"]),
        (with(&[]), back.clone(), Ok(&[]), &["back: L6 L5 F1"]),
        (with(&[]), set("empty", &[]), Ok(&[]), &["empty:"]),
        (
            with(&[]),
            set("twice", &[f(1), f(1)]),
            Ok(&[]),
            &["twice: F1 F1"],
        ),
        (
            with(std::slice::from_ref(&front)),
            set("x", &[f(1), f(5)]),
            Err(Refusal::NotPatched),
            &["front: F3 F1 F2"],
        ),
        (
            with(&[]),
            set("x", &[l(13)]),
            Err(Refusal::NoSuchLight),
            &[],
        ),
        (with(&[]), set("x", &[l(0)]), Err(Refusal::NoSuchLight), &[]),
        // a group of the same name is replaced in its place
        (
            with(&[front.clone(), back.clone()]),
            set("front", &[f(2)]),
            Ok(&[]),
            &["front: F2", "back: L6 L5 F1"],
        ),
        // and so is one with other capital letters, which keeps its name
        (
            with(&[front.clone(), back.clone()]),
            set("Front", &[f(2)]),
            Ok(&[]),
            &["front: F2", "back: L6 L5 F1"],
        ),
        // a name in other capital letters is in use too, but not for its own group
        (
            with(&[front.clone(), back.clone()]),
            rename("back", "FRONT"),
            Err(Refusal::InvalidName),
            &["front: F3 F1 F2", "back: L6 L5 F1"],
        ),
        (
            with(std::slice::from_ref(&front)),
            rename("front", "Front"),
            Ok(&[]),
            &["Front: F3 F1 F2"],
        ),
        (
            with(&[set("PAR", &[f(1), f(2)]), set("wash", &[f(3)])]),
            PatchCommand::Rename {
                fixtures: Fixtures::new(&[1, 2]),
                name: text("Wash"),
            },
            Ok(&[]),
            &["PAR: F1 F2", "wash: F3"],
        ),
        // remove group
        (
            with(&[front.clone(), back.clone()]),
            remove("front"),
            Ok(&[]),
            &["back: L6 L5 F1"],
        ),
        (
            with(std::slice::from_ref(&front)),
            remove("back"),
            Ok(&[]),
            &["front: F3 F1 F2"],
        ),
        // unpatching a fixture takes it, and each of its lights, out of every group
        (
            with(&[front.clone(), back.clone()]),
            PatchCommand::Unpatch {
                fixtures: these(&[1]),
            },
            Ok(&["fields", "gone 0+1"]),
            &["front: F3 F2", "back: L6 L5"],
        ),
        (
            with(&[front.clone(), back.clone()]),
            PatchCommand::Unpatch {
                fixtures: these(&[4]),
            },
            Ok(&["fields", "gone 3+9"]),
            &["front: F3 F1 F2", "back: F1"],
        ),
        (
            with(&[set("bar", &[l(5)])]),
            PatchCommand::Unpatch {
                fixtures: these(&[4]),
            },
            Ok(&["fields", "gone 3+9"]),
            &["bar:"],
        ),
        // the order survives any other change of the patch
        (
            with(&[front.clone(), back.clone()]),
            PatchCommand::Move {
                fixtures: these(&[1]),
                at: ChannelNumbers {
                    universe: 1,
                    address: 100,
                },
                in_line: false,
            },
            Ok(&["fields"]),
            &["front: F3 F1 F2", "back: L6 L5 F1"],
        ),
        (
            with(&[front.clone(), back.clone()]),
            PatchCommand::Rename {
                fixtures: these(&[3]),
                name: text("PAR 9"),
            },
            Ok(&[]),
            &["front: F3 F1 F2", "back: L6 L5 F1"],
        ),
        (
            with(&[front.clone(), back.clone()]),
            par("PAR 5", 1, 10),
            Ok(&["patched 5", "fields"]),
            &["front: F3 F1 F2", "back: L6 L5 F1"],
        ),
        // set light takes a group: its lights in the fewest runs, lowest first, sent as one
        (
            with(std::slice::from_ref(&front)),
            red("front"),
            Ok(&["colour 0+3"]),
            &["front: F3 F1 F2"],
        ),
        (
            with(&[set("odd", &[f(3), f(1)])]),
            red("odd"),
            Ok(&["colour 0+1 2+1"]),
            &["odd: F3 F1"],
        ),
        (
            with(&[set("all", &[l(6), f(4), f(3), l(12)])]),
            red("all"),
            Ok(&["colour 2+10"]),
            &["all: L6 F4 F3 L12"],
        ),
        (
            with(&[back]),
            PatchCommand::Grab {
                target: Target::Group {
                    group: text("back"),
                },
                value: Value::Intensity(9),
            },
            Ok(&["intensity 0+1 4+2"]),
            &["back: L6 L5 F1"],
        ),
        (
            with(std::slice::from_ref(&front)),
            PatchCommand::Release {
                target: Target::Group {
                    group: text("front"),
                },
                property: Property::Intensity,
                fade: Duration::ZERO,
            },
            Ok(&["release intensity 0+3"]),
            &["front: F3 F1 F2"],
        ),
        (
            with(&[set("empty", &[])]),
            red("empty"),
            Ok(&["group empty Colour(Rgb { red: 65535, green: 0, blue: 0 })"]),
            &["empty:"],
        ),
        (
            with(&[front]),
            red("back"),
            Err(Refusal::NoSuchGroup),
            &["front: F3 F1 F2"],
        ),
        // a group that lost its last member is still there, and the value is for the group
        (
            with(&[
                set("one", &[f(2)]),
                PatchCommand::Unpatch {
                    fixtures: these(&[2]),
                },
            ]),
            red("one"),
            Ok(&["group one Colour(Rgb { red: 65535, green: 0, blue: 0 })"]),
            &["one:"],
        ),
    ];
    for (before, command, expected, after) in cases {
        let empty = Patch::new(Universes::new(2).unwrap(), Lights::new(64).unwrap());
        let patch = before.iter().fold(empty, |patch, command| {
            let (new, _) = patch.update(command.clone(), &library).unwrap();
            new.unwrap_or(patch)
        });
        let updated = patch.update(command.clone(), &library);
        let effects = updated
            .as_ref()
            .map(|(_, effects)| effects.iter().map(said).collect::<Vec<_>>())
            .map_err(|refusal| *refusal);
        assert_eq!(
            effects,
            expected.map(|e| e.iter().map(ToString::to_string).collect::<Vec<_>>()),
            "{command:?} after {before:?}"
        );
        let patch = match updated {
            Ok((Some(new), _)) => new,
            Ok((None, _)) | Err(_) => patch,
        };
        assert_eq!(groups(&patch), after, "{command:?} after {before:?}");
    }
}
