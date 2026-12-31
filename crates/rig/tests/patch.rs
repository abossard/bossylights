//! The patch, by command: project and command in, new project and effects out.

mod common;

use common::{fixture, these};
use core::num::{NonZeroU16, NonZeroU32};
use engine_core::{
    ChannelNumbers, Lights, MadeChannel, MadeChannels, Naming, PatchCommand, Property, Refusal,
    Rgb, Target, Text, Universes, Value, Work,
};
use engine_core::{RawHolds, Rows, Scratch};
use fixture_library::Fixture;
use rig::{Patch, PatchEffect};
use std::time::Duration;

fn text(text: &str) -> Text {
    Text::new(text).unwrap()
}

fn at(universe: u16, address: u16) -> ChannelNumbers {
    ChannelNumbers { universe, address }
}

/// Patch `model` of the test definitions in `mode`, named `name`, at `universe`.`address`.
fn patch(name: &str, model: &str, mode: &str, universe: u16, address: u16) -> PatchCommand {
    let maker = if model.starts_with("X-240") {
        "XStatic"
    } else if model.starts_with("LED Spot") {
        "Shehds"
    } else {
        "Generic"
    };
    PatchCommand::Patch {
        name: text(name),
        maker: text(maker),
        model: text(model),
        mode: text(mode),
        at: at(universe, address),
    }
}

fn par(name: &str, universe: u16, address: u16) -> PatchCommand {
    patch(name, "Generic RGB", "RGB", universe, address)
}

fn red(target: Target) -> PatchCommand {
    PatchCommand::Grab {
        target,
        value: Value::Colour(Rgb {
            red: 0xffff,
            green: 0,
            blue: 0,
        }),
    }
}

fn black(target: Target) -> PatchCommand {
    PatchCommand::Grab {
        target,
        value: Value::Colour(Rgb::BLACK),
    }
}

const fn fixture_(fixture: u16) -> Target {
    Target::Fixture { fixture }
}

fn library() -> Vec<Fixture> {
    [
        "Generic-Generic-RGB.qxf",
        "Generic-Generic-RGBW.qxf",
        "XStatic-X-240Bar-RGB.qxf",
        "Shehds-LED-Spot-100W.qxf",
        "American-DJ-Ultra-Bar-6.qxf",
    ]
    .map(fixture)
    .into()
}

/// An effect in words: `fields`, `gone 0+1`, `colour 0+1`, `release colour 0+1`,
/// `patched 1`.
fn said(effect: &PatchEffect) -> String {
    let run = |run: engine_core::LightRun| format!("{}+{}", run.first().index(), run.count());
    let runs =
        |runs: &[engine_core::LightRun]| runs.iter().map(|r| run(*r)).collect::<Vec<_>>().join(" ");
    match effect {
        PatchEffect::Patched { fixture } => format!("patched {fixture}"),
        PatchEffect::Copied(copies) => format!("copied {}", copies.len()),
        PatchEffect::Fields(_) => "fields".to_string(),
        PatchEffect::Gone { lights } => format!("gone {}", run(*lights)),
        PatchEffect::Rebind { lights } => format!("rebind {}", run(*lights)),
        PatchEffect::GroupValue(of) => format!("group {} {:?}", of.group.as_str(), of.value),
        PatchEffect::Grab {
            value, runs: of, ..
        } => {
            let property = format!("{:?}", value.property()).to_lowercase();
            format!("{property} {}", runs(of))
        }
        PatchEffect::Release {
            property, runs: of, ..
        } => format!(
            "release {} {}",
            format!("{property:?}").to_lowercase(),
            runs(of)
        ),
        PatchEffect::GroupMasters(levels) => format!("group masters {levels:?}"),
        PatchEffect::Send(other) => format!("{other:?}"),
    }
}

/// A patched fixture in words: `1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1`.
fn row(patch: &Patch) -> Vec<String> {
    patch
        .fixtures()
        .iter()
        .map(|f| {
            format!(
                "{} {}: {}, {} at {}.{} ({}) lights {}+{}",
                f.fixture,
                f.name,
                f.model,
                f.mode,
                f.universe,
                f.address,
                f.channels,
                f.first,
                f.lights
            )
        })
        .collect()
}

#[test]
fn a_patch_command_makes_a_new_patch_and_says_what_follows() {
    let library = library();
    let two = Universes::new(2).unwrap();
    let many = Lights::new(64).unwrap();
    let par_3 = par("PAR 3", 1, 37);
    let bar = patch("Bar", "X-240Bar RGB", "26 Channel", 2, 1);
    let spot = patch("Spot", "LED Spot 100W", "14 Channel", 1, 1);
    // (lights of the engine, patch before, command, effects or why not, patch after)
    type Done = Result<&'static [&'static str], Refusal>;
    type Case = (
        Lights,
        Vec<PatchCommand>,
        PatchCommand,
        Done,
        &'static [&'static str],
    );
    let line = [par("A", 1, 1), par("B", 1, 4), par("C", 1, 10)];
    let ultra = |address, naming| PatchCommand::PatchMany {
        name: text("Ultra Bar 6"),
        maker: text("American DJ"),
        model: text("Ultra Bar 6"),
        mode: text("3 Channels mode"),
        at: at(1, address),
        quantity: NonZeroU16::MIN,
        into: None,
        number: None,
        naming,
    };
    const LINE: &[&str] = &[
        "1 A: Generic RGB, RGB at 1.1 (3) lights 1+1",
        "2 B: Generic RGB, RGB at 1.4 (3) lights 2+1",
        "3 C: Generic RGB, RGB at 1.10 (3) lights 3+1",
    ];
    let copy_2 = |address, quantity: u16| PatchCommand::CopyFixtures {
        fixtures: these(&[2, 3]),
        at: at(1, address),
        quantity: quantity.try_into().unwrap(),
    };
    let cases: [Case; 43] = [
        // 1 copy of 2 fixtures keeps the distance between them, and 2 copies go one after the other
        (
            many,
            line.to_vec(),
            copy_2(101, 1),
            Ok(&["copied 2", "fields"]),
            &[
                "1 A: Generic RGB, RGB at 1.1 (3) lights 1+1",
                "2 B: Generic RGB, RGB at 1.4 (3) lights 2+1",
                "3 C: Generic RGB, RGB at 1.10 (3) lights 3+1",
                "4 B 2: Generic RGB, RGB at 1.101 (3) lights 4+1",
                "5 C 2: Generic RGB, RGB at 1.107 (3) lights 5+1",
            ],
        ),
        (
            many,
            line.to_vec(),
            copy_2(101, 2),
            Ok(&["copied 4", "fields"]),
            &[
                "1 A: Generic RGB, RGB at 1.1 (3) lights 1+1",
                "2 B: Generic RGB, RGB at 1.4 (3) lights 2+1",
                "3 C: Generic RGB, RGB at 1.10 (3) lights 3+1",
                "4 B 2: Generic RGB, RGB at 1.101 (3) lights 4+1",
                "5 C 2: Generic RGB, RGB at 1.104 (3) lights 5+1",
                "6 B 3: Generic RGB, RGB at 1.107 (3) lights 6+1",
                "7 C 3: Generic RGB, RGB at 1.110 (3) lights 7+1",
            ],
        ),
        // the name of the type counts as the first one, also when it ends with a number
        (
            many,
            vec![ultra(1, Naming::Group)],
            ultra(4, Naming::Group),
            Ok(&["patched 2", "fields"]),
            &[
                "1 Ultra Bar 6: Ultra Bar 6, 3 Channels mode at 1.1 (3) lights 1+1",
                "2 Ultra Bar 6 2: Ultra Bar 6, 3 Channels mode at 1.4 (3) lights 2+1",
            ],
        ),
        (
            many,
            vec![ultra(1, Naming::Group)],
            ultra(4, Naming::Keep),
            Ok(&["patched 2", "fields"]),
            &[
                "1 Ultra Bar 6: Ultra Bar 6, 3 Channels mode at 1.1 (3) lights 1+1",
                "2 Ultra Bar 6: Ultra Bar 6, 3 Channels mode at 1.4 (3) lights 2+1",
            ],
        ),
        (
            many,
            vec![ultra(1, Naming::Group)],
            PatchCommand::CopyFixtures {
                fixtures: these(&[1]),
                at: at(1, 4),
                quantity: NonZeroU16::MIN,
            },
            Ok(&["copied 1", "fields"]),
            &[
                "1 Ultra Bar 6: Ultra Bar 6, 3 Channels mode at 1.1 (3) lights 1+1",
                "2 Ultra Bar 6 2: Ultra Bar 6, 3 Channels mode at 1.4 (3) lights 2+1",
            ],
        ),
        (
            many,
            vec![],
            par_3.clone(),
            Ok(&["patched 1", "fields"]),
            &["1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1"],
        ),
        (
            many,
            vec![],
            patch("X", "Generic RGBX", "RGB", 1, 1),
            Err(Refusal::NoSuchFixture),
            &[],
        ),
        (
            many,
            vec![],
            patch("X", "Generic RGB", "RGBX", 1, 1),
            Err(Refusal::NoSuchMode),
            &[],
        ),
        (
            many,
            vec![],
            par("X", 2, 511),
            Err(Refusal::PastTheEnd { channels: 3 }),
            &[],
        ),
        (
            many,
            vec![],
            par("X", 1, 510),
            Ok(&["patched 1", "fields"]),
            &["1 X: Generic RGB, RGB at 1.510 (3) lights 1+1"],
        ),
        (
            many,
            vec![],
            par("X", 3, 1),
            Err(Refusal::NoSuchUniverse { universes: 2 }),
            &[],
        ),
        (
            many,
            vec![],
            par("X", 1, 0),
            Err(Refusal::NoSuchAddress),
            &[],
        ),
        // a bar of 8 pixels is 9 lights: the bar, then each pixel
        (
            many,
            vec![par_3.clone()],
            bar.clone(),
            Ok(&["patched 2", "fields"]),
            &[
                "1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1",
                "2 Bar: X-240Bar RGB, 26 Channel at 2.1 (26) lights 2+9",
            ],
        ),
        (
            Lights::new(9).unwrap(),
            vec![par_3.clone()],
            bar.clone(),
            Err(Refusal::NoLightsLeft),
            &["1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1"],
        ),
        // on its channels: refused, nothing changed (more in `patches_never_overlap`)
        (
            many,
            vec![par_3.clone()],
            par("PAR 4", 1, 39),
            Err(Refusal::Overlaps { fixture: 1 }),
            &["1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1"],
        ),
        (
            many,
            vec![par_3.clone()],
            par("PAR 4", 1, 40),
            Ok(&["patched 2", "fields"]),
            &[
                "1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1",
                "2 PAR 4: Generic RGB, RGB at 1.40 (3) lights 2+1",
            ],
        ),
        // move: a new address, the same lights
        (
            many,
            vec![par_3.clone(), par("PAR 4", 1, 40)],
            PatchCommand::Move {
                fixtures: these(&[2]),
                at: at(2, 100),
                in_line: false,
            },
            Ok(&["fields"]),
            &[
                "1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1",
                "2 PAR 4: Generic RGB, RGB at 2.100 (3) lights 2+1",
            ],
        ),
        (
            many,
            vec![par_3.clone()],
            PatchCommand::Move {
                fixtures: these(&[1]),
                at: at(2, 511),
                in_line: false,
            },
            Err(Refusal::PastTheEnd { channels: 3 }),
            &["1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1"],
        ),
        (
            many,
            vec![par_3.clone()],
            PatchCommand::Move {
                fixtures: these(&[2]),
                at: at(1, 1),
                in_line: false,
            },
            Err(Refusal::NotPatched),
            &["1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1"],
        ),
        // many fixtures in 1 command: all or none. The first one by its address goes to the new
        // address and the others keep their distance, also over the old place of one of them
        (
            many,
            line.to_vec(),
            PatchCommand::Move {
                fixtures: these(&[2, 1]),
                at: at(1, 4),
                in_line: false,
            },
            Ok(&["fields"]),
            &[
                "1 A: Generic RGB, RGB at 1.4 (3) lights 1+1",
                "2 B: Generic RGB, RGB at 1.7 (3) lights 2+1",
                "3 C: Generic RGB, RGB at 1.10 (3) lights 3+1",
            ],
        ),
        (
            many,
            line.to_vec(),
            PatchCommand::Move {
                fixtures: these(&[1, 2]),
                at: at(1, 6),
                in_line: false,
            },
            Err(Refusal::Overlaps { fixture: 3 }),
            LINE,
        ),
        (
            many,
            line.to_vec(),
            PatchCommand::Move {
                fixtures: these(&[1, 2]),
                at: at(1, 508),
                in_line: false,
            },
            Err(Refusal::PastTheEnd { channels: 3 }),
            LINE,
        ),
        // in line: each one goes to the next free place, and jumps over a fixture that stays
        (
            many,
            line.to_vec(),
            PatchCommand::Move {
                fixtures: these(&[1, 2]),
                at: at(1, 6),
                in_line: true,
            },
            Ok(&["fields"]),
            &[
                "1 A: Generic RGB, RGB at 1.6 (3) lights 1+1",
                "2 B: Generic RGB, RGB at 1.13 (3) lights 2+1",
                "3 C: Generic RGB, RGB at 1.10 (3) lights 3+1",
            ],
        ),
        // a type that does not fit at the address goes to the next free place. The held values stay
        (
            many,
            line.to_vec(),
            PatchCommand::ChangeType {
                fixtures: these(&[1, 2]),
                maker: text("Generic"),
                model: text("Generic RGBW"),
                mode: text("RGBW"),
            },
            Ok(&["fields", "rebind 0+1", "rebind 1+1"]),
            &[
                "1 A: Generic RGBW, RGBW at 1.1 (4) lights 1+1",
                "2 B: Generic RGBW, RGBW at 1.5 (4) lights 2+1",
                "3 C: Generic RGB, RGB at 1.10 (3) lights 3+1",
            ],
        ),
        (
            many,
            line.to_vec(),
            PatchCommand::Rename {
                fixtures: these(&[1, 2]),
                name: text("Wash 101"),
            },
            Ok(&[]),
            &[
                "1 Wash 101: Generic RGB, RGB at 1.1 (3) lights 1+1",
                "2 Wash 102: Generic RGB, RGB at 1.4 (3) lights 2+1",
                "3 C: Generic RGB, RGB at 1.10 (3) lights 3+1",
            ],
        ),
        (
            many,
            line.to_vec(),
            PatchCommand::Rename {
                fixtures: these(&[1, 9]),
                name: text("X"),
            },
            Err(Refusal::NotPatched),
            LINE,
        ),
        (
            many,
            line.to_vec(),
            PatchCommand::Unpatch {
                fixtures: these(&[1, 3]),
            },
            Ok(&["fields", "gone 0+1", "gone 2+1"]),
            &["2 B: Generic RGB, RGB at 1.4 (3) lights 2+1"],
        ),
        // unpatch: its writers and its held values go, the others keep their lights
        (
            many,
            vec![par_3.clone(), bar.clone()],
            PatchCommand::Unpatch {
                fixtures: these(&[1]),
            },
            Ok(&["fields", "gone 0+1"]),
            &["2 Bar: X-240Bar RGB, 26 Channel at 2.1 (26) lights 2+9"],
        ),
        (
            many,
            vec![par_3.clone()],
            PatchCommand::Unpatch {
                fixtures: these(&[2]),
            },
            Err(Refusal::NotPatched),
            &["1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1"],
        ),
        // a free number and free lights are taken again, the lowest first
        (
            many,
            vec![
                par_3.clone(),
                bar.clone(),
                PatchCommand::Unpatch {
                    fixtures: these(&[1]),
                },
            ],
            par("PAR 5", 1, 1),
            Ok(&["patched 1", "fields"]),
            &[
                "1 PAR 5: Generic RGB, RGB at 1.1 (3) lights 1+1",
                "2 Bar: X-240Bar RGB, 26 Channel at 2.1 (26) lights 2+9",
            ],
        ),
        (
            many,
            vec![par_3.clone()],
            PatchCommand::Rename {
                fixtures: these(&[1]),
                name: text("Front left"),
            },
            Ok(&[]),
            &["1 Front left: Generic RGB, RGB at 1.37 (3) lights 1+1"],
        ),
        (
            many,
            vec![],
            PatchCommand::Rename {
                fixtures: these(&[1]),
                name: text("X"),
            },
            Err(Refusal::NotPatched),
            &[],
        ),
        // light commands: checked against the patch, sent to the tick thread
        (
            many,
            vec![par_3.clone(), bar.clone()],
            red(fixture_(2)),
            Ok(&["colour 1+9"]),
            &[
                "1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1",
                "2 Bar: X-240Bar RGB, 26 Channel at 2.1 (26) lights 2+9",
            ],
        ),
        (
            many,
            vec![par_3.clone(), bar.clone()],
            PatchCommand::Grab {
                target: Target::Light { light: 10 },
                value: Value::Intensity(7),
            },
            Ok(&["intensity 9+1"]),
            &[
                "1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1",
                "2 Bar: X-240Bar RGB, 26 Channel at 2.1 (26) lights 2+9",
            ],
        ),
        (
            many,
            vec![par_3.clone(), bar.clone()],
            red(Target::Light { light: 11 }),
            Err(Refusal::NoSuchLight),
            &[
                "1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1",
                "2 Bar: X-240Bar RGB, 26 Channel at 2.1 (26) lights 2+9",
            ],
        ),
        // a colour wheel without black: it shows the nearest colour (Q13)
        (
            many,
            vec![spot.clone()],
            black(fixture_(1)),
            Ok(&["colour 0+1"]),
            &["1 Spot: LED Spot 100W, 14 Channel at 1.1 (14) lights 1+1"],
        ),
        (
            many,
            vec![spot],
            red(fixture_(1)),
            Ok(&["colour 0+1"]),
            &["1 Spot: LED Spot 100W, 14 Channel at 1.1 (14) lights 1+1"],
        ),
        (
            many,
            vec![par_3.clone()],
            red(Target::Light { light: 0 }),
            Err(Refusal::NoSuchLight),
            &["1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1"],
        ),
        (
            many,
            vec![par_3.clone()],
            red(fixture_(2)),
            Err(Refusal::NotPatched),
            &["1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1"],
        ),
        // a release names its lights as a set does, and changes no patch
        (
            many,
            vec![par_3.clone(), bar.clone()],
            PatchCommand::Release {
                target: fixture_(2),
                property: Property::Colour,
                fade: Duration::ZERO,
            },
            Ok(&["release colour 1+9"]),
            &[
                "1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1",
                "2 Bar: X-240Bar RGB, 26 Channel at 2.1 (26) lights 2+9",
            ],
        ),
        (
            many,
            vec![par_3.clone(), bar],
            PatchCommand::Release {
                target: Target::Light { light: 10 },
                property: Property::Intensity,
                fade: Duration::ZERO,
            },
            Ok(&["release intensity 9+1"]),
            &[
                "1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1",
                "2 Bar: X-240Bar RGB, 26 Channel at 2.1 (26) lights 2+9",
            ],
        ),
        (
            many,
            vec![par_3.clone()],
            PatchCommand::Release {
                target: Target::Light { light: 2 },
                property: Property::Intensity,
                fade: Duration::ZERO,
            },
            Err(Refusal::NoSuchLight),
            &["1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1"],
        ),
        (
            many,
            vec![par_3],
            PatchCommand::Release {
                target: fixture_(2),
                property: Property::Colour,
                fade: Duration::ZERO,
            },
            Err(Refusal::NotPatched),
            &["1 PAR 3: Generic RGB, RGB at 1.37 (3) lights 1+1"],
        ),
    ];
    for (lights, before, command, expected, after) in cases {
        let empty = Patch::new(two, lights);
        let project = before.iter().fold(empty, |patch, command| {
            let (new, _) = patch.update(command.clone(), &library).unwrap();
            new.unwrap_or(patch)
        });
        let updated = project.update(command.clone(), &library);
        let effects = updated
            .as_ref()
            .map(|(_, effects)| effects.iter().map(said).collect::<Vec<_>>())
            .map_err(|refusal| *refusal);
        assert_eq!(
            effects,
            expected.map(|e| e.iter().map(ToString::to_string).collect::<Vec<_>>()),
            "{command:?} after {before:?}"
        );
        let project = match updated {
            Ok((Some(new), _)) => new,
            Ok((None, _)) | Err(_) => project,
        };
        assert_eq!(row(&project), after, "{command:?} after {before:?}");
    }
}

/// The numbers that the operator sees: new fixtures come after the highest one, a copy gets the next free
/// one after its source, and no 2 fixtures have the same one.
#[test]
fn no_2_fixtures_have_1_number() {
    let library = library();
    let empty = Patch::new(Universes::ONE, Lights::new(64).unwrap());
    let pars = |address, number| PatchCommand::PatchMany {
        name: text("P"),
        maker: text("Generic"),
        model: text("Generic RGB"),
        mode: text("RGB"),
        at: at(1, address),
        quantity: 2.try_into().unwrap(),
        into: None,
        number: NonZeroU32::new(number),
        naming: Naming::Group,
    };
    let numbers = |fixtures: &[u16], first| PatchCommand::SetNumbers {
        fixtures: these(fixtures),
        first: NonZeroU32::new(first).unwrap(),
    };
    let copy = |fixtures: &[u16]| PatchCommand::CopyFixtures {
        fixtures: these(fixtures),
        at: at(1, 200),
        quantity: 2.try_into().unwrap(),
    };
    let retype = PatchCommand::ChangeType {
        fixtures: these(&[1]),
        maker: text("Generic"),
        model: text("Generic RGBW"),
        mode: text("RGBW"),
    };
    // The fixture 1 is after the fixture 2 on the channels.
    let before = [par("A", 1, 50), par("B", 1, 1), numbers(&[1, 2], 101)];
    let cases = [
        (pars(100, 0), Ok(vec![102, 101, 103, 104])),
        (pars(100, 7), Ok(vec![102, 101, 7, 8])),
        (pars(100, 100), Err(Refusal::NumberInUse { fixture: 2 })),
        (pars(100, u32::MAX), Err(Refusal::NotACommand)),
        (numbers(&[1], 1), Ok(vec![1, 101])),
        (numbers(&[1, 2], 102), Ok(vec![103, 102])),
        (numbers(&[2], 102), Err(Refusal::NumberInUse { fixture: 1 })),
        (numbers(&[3], 5), Err(Refusal::NotPatched)),
        (copy(&[2]), Ok(vec![102, 101, 103, 104])),
        (retype, Ok(vec![102, 101])),
    ];
    let patch = before.into_iter().fold(empty, |patch, command| {
        patch.update(command, &library).unwrap().0.unwrap()
    });
    for (command, numbers) in cases {
        let done = patch.update(command.clone(), &library).map(|(new, _)| {
            let new = new.unwrap();
            new.fixtures().iter().map(|each| each.number).collect()
        });
        assert_eq!(done, numbers, "{command:?}");
    }
}

/// A type that the operator made: 2 types never have 1 name, and each fixture of it follows a new name and
/// new channels.
#[test]
fn the_fixtures_follow_the_type_that_the_operator_made() {
    let library = library();
    let empty = Patch::new(Universes::ONE, Lights::new(64).unwrap());
    let channels = |does: &[Work]| {
        let channel = |&does| MadeChannel { does, name: None };
        MadeChannels::new(&does.iter().map(channel).collect::<Vec<_>>())
    };
    let make = |name, does: &[Work]| PatchCommand::MakeType {
        name: text(name),
        channels: channels(does),
    };
    let edit = |id, name: Option<&str>, does: Option<&[Work]>| PatchCommand::EditType {
        id,
        name: name.map(text),
        channels: does.map(channels),
    };
    let own = |name, model, address| PatchCommand::Patch {
        name: text(name),
        maker: text("User fixtures"),
        model: text(model),
        mode: text("Channels"),
        at: at(1, address),
    };
    let start = [
        make(
            "Old wash",
            &[Work::Dimmer, Work::Red, Work::Green, Work::Blue],
        ),
        make("Fogger", &[Work::Haze]),
        own("A", "Old wash", 1),
        own("B", "Old wash", 5),
        own("C", "Fogger", 20),
    ];
    let start = start.into_iter().fold(empty, |patch, command| {
        patch.update(command, &library).unwrap().0.unwrap()
    });
    let a = "1 A: Old wash, Channels at 1.1 (4) lights 1+1";
    let b = "2 B: Old wash, Channels at 1.5 (4) lights 2+1";
    let c = "3 C: Fogger, Channels at 1.20 (1) lights 3+1";
    let rgb: &[Work] = &[Work::Red, Work::Green, Work::Blue];
    let five: &[Work] = &[
        Work::Dimmer,
        Work::Red,
        Work::Green,
        Work::Blue,
        Work::Strobe,
    ];
    let cases: [(PatchCommand, Result<[&str; 3], Refusal>); 8] = [
        (
            edit(1, Some("Wash"), None),
            Ok([
                "1 A: Wash, Channels at 1.1 (4) lights 1+1",
                "2 B: Wash, Channels at 1.5 (4) lights 2+1",
                c,
            ]),
        ),
        (
            edit(1, None, Some(rgb)),
            Ok([
                "1 A: Old wash, Channels at 1.1 (3) lights 1+1",
                "2 B: Old wash, Channels at 1.5 (3) lights 2+1",
                c,
            ]),
        ),
        // the second one has no room at its address any more
        (
            edit(1, None, Some(five)),
            Ok([
                "1 A: Old wash, Channels at 1.1 (5) lights 1+1",
                "2 B: Old wash, Channels at 1.6 (5) lights 2+1",
                c,
            ]),
        ),
        (
            edit(1, Some("OLD WASH"), None),
            Ok([
                "1 A: OLD WASH, Channels at 1.1 (4) lights 1+1",
                "2 B: OLD WASH, Channels at 1.5 (4) lights 2+1",
                c,
            ]),
        ),
        (edit(1, Some("fogger"), None), Err(Refusal::InvalidName)),
        (make("generic rgb", rgb), Err(Refusal::InvalidName)),
        (make("Nothing", &[]), Err(Refusal::NotACommand)),
        (edit(3, Some("Wash"), None), Err(Refusal::NoSuchFixture)),
    ];
    assert_eq!(row(&start), [a, b, c]);
    for (command, expected) in cases {
        let updated = start.update(command.clone(), &library);
        if let (PatchCommand::EditType { channels: None, .. }, Ok((Some(after), effects))) =
            (&command, &updated)
        {
            assert_eq!(*effects, [], "{command:?} keeps the light");
            assert_eq!(
                start.severe(after).count(),
                0,
                "{command:?} needs no Accept"
            );
        }
        let after = updated.map(|(patch, _)| patch.unwrap());
        let rows = after.as_ref().map(row).map_err(|refusal| *refusal);
        assert_eq!(
            rows,
            expected.map(|rows| rows.map(String::from).to_vec()),
            "{command:?}"
        );
        if let Ok(after) = after {
            let step = start.step_to(&after).unwrap();
            assert_eq!(
                after.without_steps([&step]).unwrap(),
                start,
                "Undo of {command:?}"
            );
        }
    }
}

fn strip(pixels: u16, universe: u16, address: u16) -> PatchCommand {
    PatchCommand::PatchStrip {
        name: text("Strip"),
        pixels: engine_core::Pixels::try_from(pixels).unwrap(),
        color: engine_core::Color::Rgb,
        at: at(universe, address),
    }
}

/// No two fixtures share a channel: a patch or move that would make two is refused, and
/// the patch stays as it was. PAR 3 is at 1.37 to 1.39.
#[test]
fn patches_never_overlap() {
    let library = library();
    let two = Universes::new(2).unwrap();
    let par_3 = par("PAR 3", 1, 37);
    let overlaps = Err(Refusal::Overlaps { fixture: 1 });
    let move_ = |fixture, universe, address| PatchCommand::Move {
        fixtures: these(&[fixture]),
        at: at(universe, address),
        in_line: false,
    };
    // (name, patch before, command, refused or not)
    let cases = [
        (
            "touching before",
            vec![par_3.clone()],
            par("X", 1, 34),
            Ok(()),
        ),
        (
            "touching after",
            vec![par_3.clone()],
            par("X", 1, 40),
            Ok(()),
        ),
        ("one apart", vec![par_3.clone()], par("X", 1, 41), Ok(())),
        (
            "same address",
            vec![par_3.clone()],
            par("X", 1, 37),
            overlaps,
        ),
        (
            "last channel on its first",
            vec![par_3.clone()],
            par("X", 1, 35),
            overlaps,
        ),
        (
            "first channel on its last",
            vec![par_3.clone()],
            par("X", 1, 39),
            overlaps,
        ),
        (
            "a strip spanning into it",
            vec![par_3.clone()],
            strip(3, 1, 30),
            overlaps,
        ),
        (
            "a strip spanning over it",
            vec![par_3.clone()],
            strip(5, 1, 30),
            overlaps,
        ),
        (
            "a strip ending right before it",
            vec![par_3.clone()],
            strip(2, 1, 31),
            Ok(()),
        ),
        (
            "a strip running on into the next universe",
            vec![par("PAR 3", 2, 1)],
            strip(1, 1, 511),
            overlaps,
        ),
        (
            "move onto another",
            vec![par_3.clone(), par("X", 1, 41)],
            move_(2, 1, 39),
            overlaps,
        ),
        (
            "move onto its own channels",
            vec![par_3.clone(), par("X", 1, 41)],
            move_(1, 1, 38),
            Ok(()),
        ),
        (
            "move next to another",
            vec![par_3.clone(), par("X", 1, 41)],
            move_(2, 1, 40),
            Ok(()),
        ),
        (
            "move one onto the other",
            vec![par_3, par("X", 1, 41)],
            move_(1, 1, 40),
            Err(Refusal::Overlaps { fixture: 2 }),
        ),
    ];
    for (name, before, command, expected) in cases {
        let empty = Patch::new(two, Lights::new(64).unwrap());
        let project = before.iter().fold(empty, |patch, command| {
            let (new, _) = patch.update(command.clone(), &library).unwrap();
            new.unwrap_or(patch)
        });
        let updated = project.update(command, &library).map(|_| ());
        assert_eq!(updated, expected, "{name}");
    }
}

/// The prepared plan carries every patched channel as its file says, and its frame shows
/// each at its rest. Ayrton Mistral, Standard: channel 6 is Shutter / Strobe, closed at 0
/// to 10 and open at 11 to 20, so it rests open at 11.
#[test]
fn a_prepared_patch_frames_each_channel_at_its_files_rest() {
    use engine_core::{Channels, Grabs, Priority, State, frame};
    let mistral = vec![fixture("Ayrton-Mistral.qxf")];
    let empty = Patch::new(Universes::ONE, Lights::new(16).unwrap());
    let (patched, _) = empty
        .update(
            PatchCommand::Patch {
                name: text("Spot"),
                maker: text("Ayrton"),
                model: text("Mistral"),
                mode: text("Standard"),
                at: at(1, 1),
            },
            &mistral,
        )
        .unwrap();
    let plan = patched.unwrap().prepare();
    let mut channels = Channels::new(&plan.rows(), &Rows::default());
    channels.configure(&[], plan.configured());
    let state = State::new(Priority::RealTime);
    frame(
        &state,
        &Grabs::new(0),
        &RawHolds::default(),
        (plan.configured(), plan.followers(), &[]),
        (&mut channels, &mut Scratch::default()),
        |_| {},
    );
    assert_eq!(channels.values(0).unwrap().0[5], 11);
}

/// The prepared plan lists every channel that follows a modifier, in channel order, a
/// pair as one word, with the file's dark (#251). Martin Rush MH6 Wash, Standard, at 1:1:
/// 0 Strobe (a Closed range: Blackout), 1 and 2 Dimmer and its fine (Master and
/// Blackout), 3 to 6 R G B W (the dimmer carries them), then colour presets, zoom, pan,
/// tilt, control. A Generic RGB PAR at 1:101: R G B follow both, no dimmer carries them.
/// The PAR is patched first, so the index is put in channel order; then it moves to
/// 1:201 and its followers move with it.
#[test]
fn a_prepared_patch_lists_its_followers_a_pair_as_one_word() {
    use engine_core::{Field, Followers, Follows, GROUP_MASTER, Member, Members, Pair};
    let library = vec![
        fixture("Martin-Rush-MH6-Wash.qxf"),
        fixture("Generic-Generic-RGB.qxf"),
    ];
    let mh6 = PatchCommand::Patch {
        name: text("Wash"),
        maker: text("Martin"),
        model: text("Rush MH6 Wash"),
        mode: text("Standard"),
        at: at(1, 1),
    };
    let mut patched = Patch::new(Universes::ONE, Lights::new(16).unwrap());
    for command in [par("PAR", 1, 101), mh6] {
        let (next, _) = patched.update(command, &library).unwrap();
        patched = next.unwrap();
    }
    let wash = [Field::Byte(0), Field::Word(Pair { coarse: 1, fine: 2 })];
    let plan = patched.prepare();
    let of = |masters: &[usize], fields: &[Field]| Followers {
        masters: masters.to_vec(),
        fields: fields.to_vec(),
    };
    let par_at = |first| [first, first + 1, first + 2].map(Field::Byte);
    let expected = [of(&[], &[&wash[..], &par_at(100)].concat())];
    assert_eq!(plan.followers(), expected, "patched");
    // (channel, what it follows): the file's rules reach the tick
    let both = Follows::MASTER.with(Follows::BLACKOUT);
    let cases = [
        (0, Follows::BLACKOUT),
        (1, both),
        (2, both),
        (3, Follows::NONE),
        (9, Follows::NONE),
        (100, both),
    ];
    for (at, follows) in cases {
        let config = plan.configured().iter().find(|c| c.at == at).unwrap();
        assert_eq!(config.follows, follows, "channel {at}");
    }
    let moved = PatchCommand::Move {
        fixtures: these(&[1]),
        at: at(1, 201),
        in_line: false,
    };
    let (moved, _) = patched.update(moved, &library).unwrap();
    let mut patch = moved.unwrap();
    let expected = [of(&[], &[&wash[..], &par_at(200)].concat())];
    assert_eq!(patch.prepare().followers(), expected, "moved");
    // the PAR is in each of 40 groups with a group master, and the wash in the last one: its Strobe
    // follows Blackout only
    for at in 1..=40 {
        let group = text(&format!("Group {at}"));
        let both = [1, 2].map(|fixture| Member::Fixture { fixture });
        let members = Members::new(if at == 40 { &both } else { &both[..1] });
        let named = PatchCommand::SetGroup {
            name: group,
            members,
        };
        for command in [named, PatchCommand::AddGroupMaster { group }] {
            patch = patch.update(command, &library).unwrap().0.unwrap();
        }
    }
    let all: Vec<usize> = (GROUP_MASTER..).take(40).collect();
    let expected = [
        of(&[], &wash[..1]),
        of(&all, &par_at(200)),
        of(&all[39..], &wash[1..]),
    ];
    assert_eq!(patch.prepare().followers(), expected, "40 group masters");
}

#[test]
fn a_cue_binds_its_values_to_the_lights_of_its_entries() {
    use engine_core::{Cue, CueEntry, CueValues, Levels, Light};
    let library = library();
    let mut patched = Patch::new(Universes::ONE, Lights::new(16).unwrap());
    for command in [par("PAR 1", 1, 1), par("PAR 2", 1, 4)] {
        patched = patched.update(command, &library).unwrap().0.unwrap();
    }
    let red = Light {
        intensity: Some(0xffff),
        colour: Some(Rgb {
            red: 0xffff,
            green: 0,
            blue: 0,
        }),
        ..Light::DARK
    };
    // Generic-Generic-RGB.qxf, mode RGB: red, green, blue, one byte each. (the light of
    // the entry, lights it names, the first six bytes)
    let cases = [(2, 1, [0, 0, 0, 255, 0, 0]), (1, 1, [255, 0, 0, 0, 0, 0])];
    for (light, named, bytes) in cases {
        let entry = CueEntry {
            light,
            count: 1,
            values: CueValues::of(&red, 0, 0).unwrap(),
        };
        let words = patched.bind_cue(&Cue::new([entry])).unwrap();
        let mut out = [Levels::ZERO];
        words.offer(patched.prepare().targets(), |field, word| {
            common::offer(&mut out, field, word);
        });
        assert_eq!(words.lights(), named, "light {light}: lights");
        assert_eq!(out[0].0[..6], bytes, "light {light}: bytes");
    }
}
