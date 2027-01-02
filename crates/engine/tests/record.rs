//! Record and the light that the audience sees.

#![deny(warnings)]

use cue_stacks::{Pass, PhaseMap, SongMaps};
use engine::{Begun, Engine, Sender};
use engine_core::{
    ChannelNumbers, ChannelRuns, ChaseOrder, Color, Command, CueColour, CuePosition, FxMove,
    FxWhite, Member, Members, Pixels, Position, Property, Real, Refusal, Rgb, SelectedGrid,
    StackTiming, Target, Text, Universes, Value, When,
};
use show::{
    Advance, Contained, Deed, Draws, Edit, Fields, Fx, FxRow, Id, Kind, Layer, Named, New, Next,
    Of, Place, Ref, Row, Values, What, Which,
};
use std::time::Duration;

const FLAT_PRO: &[u8] = include_bytes!("../../../fixtures/qlcplus/Cameo/Cameo-FLAT-PRO-7.qxf");
const SPOT_255: &[u8] =
    include_bytes!("../../../fixtures/qlcplus/Chauvet/Chauvet-Intimidator-Spot-255-IRC.qxf");

/// Releases in the cue `own` each thing that a cue of `earlier` sets, so that tracking leaves nothing of them in it.
fn release_all_of(earlier: &[Values], own: &mut Values) {
    let release = |on: &[Ref], of| Row {
        on: on.to_vec(),
        what: What::Release(of),
        to: None,
    };
    for before in earlier {
        for row in &before.rows {
            if let Some(of) = row.what.of() {
                own.rows.push(release(&row.on, of));
            }
        }
        for row in &before.fx {
            for of in [Of::Intensity, Of::Colour, Of::Position] {
                own.rows.push(release(&row.on, of));
            }
        }
    }
}

/// Record with Go: the light of the programmer stays in each frame, also over a cue stack that shows another
/// value, and then the cue stack is on the new cue, which has the light of the cue before it too. With a
/// cue, this one gets the values. Then Go to a cue starts this cue, and the cue stack goes on from it.
/// Update after Edit cue stores into the cue and releases, and no cue stack starts or goes to another cue.
#[test]
fn record_keeps_the_light_and_go_to_a_cue_starts_it() {
    for (timing, runs, into, update) in [
        (StackTiming::Cue, true, None, false),
        (StackTiming::Cue, true, Some(1), false),
        (StackTiming::Cue, false, None, false),
        (StackTiming::Chase, true, None, false),
        (StackTiming::Chase, true, Some(2), false),
        (StackTiming::Chase, false, None, false),
        (StackTiming::Cue, true, Some(1), true),
        (StackTiming::Cue, true, Some(2), true),
        (StackTiming::Cue, false, Some(1), true),
    ] {
        let case = format!("{timing:?}, runs: {runs}, into: {into:?}, update: {update}");
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        let strip = Command::PatchStrip {
            name: Text::new("strip").unwrap(),
            pixels: Pixels::try_from(3).unwrap(),
            color: Color::Rgb,
            at: ChannelNumbers {
                universe: 1,
                address: 1,
            },
        };
        sender.send(strip).unwrap();
        let red = |light, red| Command::SetColour {
            target: Target::Light { light },
            red,
            green: 0,
            blue: 0,
        };
        // Cue 1 has red at pixels 1 and 2, and Cue 2 has it at pixels 2 and 3
        sender.send(red(1, u16::MAX)).unwrap();
        sender.send(red(2, u16::MAX)).unwrap();
        let Ok(Begun::Started { play }) = sender.begin(Command::Record, &[]) else {
            panic!("{case}: Record starts the new cue stack");
        };
        sender.send(Command::ReleaseHold { play }).unwrap();
        sender.send(red(2, u16::MAX)).unwrap();
        sender.send(red(3, u16::MAX)).unwrap();
        sender.send(Command::RecordCue { stack: 1 }).unwrap();
        sender
            .send(Command::SetTiming { stack: 1, timing })
            .unwrap();
        let mut at = wakes.wake().unwrap();
        let mut reds = || {
            engine.latest();
            at += Duration::from_millis(20);
            wakes.wake_at(at).unwrap();
            let frame = engine.latest();
            [1, 4, 7].map(|address| frame.sent(1, address))
        };
        if runs {
            let start = Command::StartStack {
                stack: 1,
                when: When::Now,
                at_once: false,
                level: u8::MAX,
            };
            sender.send(start).unwrap();
            assert_eq!(reds(), [255, 255, 0], "{case}: Cue 1");
        }
        sender.send(red(1, 0x8080)).unwrap();
        let before = reds();
        assert_eq!(before[0], 128, "{case}: the programmer");
        let store = match into {
            Some(cue) if update => Command::UpdateEditedCue { stack: 1, cue },
            cue => Command::RecordAndGo {
                stack: 1,
                cue,
                name: Text::default(),
            },
        };
        sender.send(store).unwrap();
        // with no cue stack on, the last cue gives its light to the new one, and Replace keeps no old value
        let after = match (update, runs, into) {
            (true, true, Some(2)) => [255, 255, 0],
            (true, false, _) => [0, 0, 0],
            (_, _, Some(1)) => [128, 0, 0],
            // Cue 2 has the second pixel from Cue 1
            (_, _, Some(_)) => [128, 255, 0],
            (_, true, None) => [128, 255, 0],
            (_, false, None) => [128, 255, 255],
        };
        for frame in 1..=3 {
            assert_eq!(reds(), after, "{case}: frame {frame} after Record");
        }
        // a chase goes on by itself, so its cue is another one after Undo
        if timing == StackTiming::Cue {
            for (step, light) in [(Command::Undo, before), (Command::Redo, after)] {
                sender.send(step.clone()).unwrap();
                for frame in 1..=3 {
                    assert_eq!(reds(), light, "{case}: frame {frame} after {step:?}");
                }
            }
        }
        let cues = sender.show().things().cues(1).count();
        assert_eq!(cues, 2 + usize::from(into.is_none()), "{case}");
        let (cue, shows) = match into {
            // the first pixel has the value of Cue 1 in Cue 2 too
            Some(1) => (2, [128, 255, 255]),
            _ => (1, [255, 255, 0]),
        };
        sender.send(Command::GoToCue { stack: 1, cue }).unwrap();
        assert_eq!(reds(), shows, "{case}: Go to cue {cue}");
        assert_eq!(reds(), shows, "{case}: Go to cue {cue} stays");
    }
}

/// The name that Record makes follows the contents of the cue: after Update, after a line goes and after Undo. The
/// cue stack has the name of its first cue. A name that the operator typed stays.
#[test]
fn an_automatic_name_follows_the_cue_and_a_typed_one_stays() {
    for (typed, renamed, [recorded, updated, less]) in [
        ("", None, ["Blue Par", "Red Blue", "Red Bar"]),
        ("Verse", None, ["Verse"; 3]),
        ("", Some("Verse"), ["Blue Par", "Verse", "Verse"]),
    ] {
        let case = format!("typed: {typed:?}, renamed: {renamed:?}");
        let (_engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        let text = |name| Text::new(name).unwrap();
        for (name, address) in [("Bar", 1), ("Par", 11), ("Spot", 21)] {
            let strip = Command::PatchStrip {
                name: text(name),
                pixels: Pixels::try_from(2).unwrap(),
                color: Color::Rgb,
                at: ChannelNumbers {
                    universe: 1,
                    address,
                },
            };
            sender.send(strip).unwrap();
        }
        let colour = |fixture, [red, green, blue]: [u16; 3]| Command::SetColour {
            target: Target::Fixture { fixture },
            red,
            green,
            blue,
        };
        let names = |sender: &engine::Sender| {
            let show = sender.show();
            let things = show.things();
            let stack = things.stack(1).unwrap().name;
            let cues = things.cues(1).map(|(_, cue)| cue.name);
            Vec::from_iter(core::iter::once(stack).chain(cues))
                .iter()
                .map(|name| name.as_str().to_owned())
                .collect::<Vec<String>>()
        };
        sender.send(colour(2, [0, 0, u16::MAX])).unwrap();
        assert_eq!(sender.record_name().unwrap(), "Blue Par", "{case}");
        let name = text(typed);
        sender.send(Command::RecordAt { at: None, name }).unwrap();
        assert_eq!(names(&sender), [recorded; 2], "{case}: Record");
        let change = |sender: &mut engine::Sender, edits: &[Edit]| {
            let prepared = sender.base().prepare_change(edits, Ok).unwrap();
            sender.admit(prepared).unwrap();
        };
        if let Some(renamed) = renamed {
            let rename = |of: Ref| Edit::Set {
                of: of.into(),
                to: Fields::one("name", renamed).unwrap(),
            };
            let (cue, _) = sender.show().things().cues(1).next().unwrap();
            change(&mut sender, &[rename(Ref::stack(1)), rename(Ref::cue(cue))]);
        }
        let before = names(&sender);
        let edit = Command::EditCue { stack: 1, cue: 1 };
        sender.send(edit).unwrap();
        sender.send(colour(1, [u16::MAX, 0, 0])).unwrap();
        let update = Command::UpdateEditedCue { stack: 1, cue: 1 };
        sender.send(update).unwrap();
        assert_eq!(names(&sender), [updated; 2], "{case}: Update");
        sender.send(Command::Undo).unwrap();
        assert_eq!(names(&sender), before, "{case}: Undo");
        sender.send(Command::Redo).unwrap();
        assert_eq!(names(&sender), [updated; 2], "{case}: Redo");
        let (cue, _) = sender.show().things().cues(1).next().unwrap();
        let without = Edit::Do(Deed::TakeOut {
            from: Ref::cue(cue).into(),
            on: vec![Ref::new(Kind::Fixture, 2)],
            kinds: Vec::new(),
            values_only: false,
            of: Vec::new(),
        });
        change(&mut sender, &[without]);
        assert_eq!(names(&sender), [less; 2], "{case}: a line less");
    }
}

/// Edit cue gives the programmer the values of a cue, also those of a group with no fixture and the FX, and the cue
/// has the same values after Record into it. Undo of Edit cue gives the programmer its values of before.
#[test]
fn edit_cue_and_record_into_it_change_nothing() {
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let text = |name| Text::new(name).unwrap();
    let group = |name| Target::Group { group: text(name) };
    let light = |light| Target::Light { light };
    let set = |target, value| Command::SetProperty { target, value };
    let colour = |[red, green, blue]: [u16; 3]| Value::Colour(Rgb { red, green, blue });
    let red = colour([u16::MAX, 0, 0]);
    let green = colour([0, u16::MAX, 0]);
    let pair = [1, 2].map(|light| Member::Light { light });
    for command in [
        Command::PatchStrip {
            name: text("strip"),
            pixels: Pixels::try_from(3).unwrap(),
            color: Color::Rgb,
            at: ChannelNumbers {
                universe: 1,
                address: 1,
            },
        },
        Command::SetGroup {
            name: text("Pair"),
            members: Members::new(&pair),
        },
        Command::SetGroup {
            name: text("Empty"),
            members: Members::new(&[]),
        },
        set(group("Pair"), red),
        set(light(2), green),
        set(light(3), Value::Intensity(0x8000)),
        set(group("Empty"), Value::Intensity(u16::MAX)),
        Command::Record,
    ] {
        sender.send(command).unwrap();
    }
    let cue = |sender: &engine::Sender| {
        let show = sender.show();
        let (id, cue) = show.things().cues(1).next().unwrap();
        (show.light_of(id).clone(), cue.values.clone())
    };
    let mut at = wakes.wake().unwrap();
    let mut frame = || {
        engine.latest();
        at += Duration::from_millis(20);
        wakes.wake_at(at).unwrap();
        let frame = engine.latest();
        [1, 2, 4, 5, 7].map(|address| frame.sent(1, address))
    };
    // a value that the cue releases stays released
    let release = Row {
        on: vec![Ref::new(Kind::Fixture, 1)],
        what: What::Release(Of::Position),
        to: None,
    };
    let give = Edit::Do(Deed::Give {
        to: Named::from(Ref::cue(sender.show().things().cues(1).next().unwrap().0)),
        values: Values {
            rows: vec![release.clone()],
            fx: Vec::new(),
        },
    });
    let prepared = sender.base().prepare_change(&[give], Ok).unwrap();
    sender.admit(prepared).unwrap();
    let (before, shown) = (cue(&sender), frame());
    assert!(before.1.rows.contains(&release));
    let on = before.1.rows.iter().flat_map(|row| &row.on);
    let is_group = |on: &show::Ref| on.kind == Kind::Group;
    assert!(on.into_iter().any(is_group), "the cue has the groups");
    let blue = colour([0, 0, u16::MAX]);
    sender.send(set(light(1), blue)).unwrap();
    let other = frame();
    assert_ne!(other, shown);
    let hand = sender.hand();
    sender.values_by(hand, Some(1), |sender| {
        sender.send(Command::EditCue { stack: 1, cue: 1 }).unwrap();
    });
    assert_eq!(frame(), shown, "the programmer has the values of the cue");
    sender.send(Command::Undo).unwrap();
    assert_eq!(frame(), other, "Undo");
    sender.send(Command::EditCue { stack: 1, cue: 1 }).unwrap();
    let release = Command::ReleaseProperty {
        target: light(1),
        property: Property::Colour,
        fade: Real::default(),
    };
    sender.values_by(hand, Some(2), |sender| sender.send(release).unwrap());
    let did = sender.undoes().map(|did| did.act);
    assert_eq!(did, Some(show::Act::Release), "the other lines stay");
    sender.send(Command::Undo).unwrap();
    let into = Command::RecordAndGo {
        stack: 1,
        cue: Some(1),
        name: Text::default(),
    };
    sender.send(into).unwrap();
    assert_eq!(cue(&sender), before);
    assert_eq!(frame(), shown, "the light stays");
}

/// Update stores what he changed and keeps each part that he did not touch: after Update the programmer has nothing of the
/// cue, so a second Update removes nothing, also after Edit cue again and with a value of another fixture.
#[test]
fn a_second_update_keeps_each_part_of_the_cue() {
    const SPOT: &[u8] = include_bytes!("../../../fixtures/qlcplus/Shehds/Shehds-LED-Spot-100W.qxf");
    let library = [fixture_library::parse("Shehds-LED-Spot-100W.qxf", SPOT).unwrap()];
    let spot = Ref::new(Kind::Fixture, 1);
    let text_of = |name| Text::new(name).unwrap();
    let of = Of::Intensity;
    let half = What::Amount {
        of,
        at: Real::of(50, 100).unwrap(),
    };
    let palette = Edit::Put {
        new: 1,
        is: New::Palette(
            Fields::one("values", [half.clone()])
                .unwrap()
                .and("name", "Half")
                .unwrap(),
        ),
    };
    let fx = FxRow {
        key: 0,
        on: vec![spot],
        without: Vec::new(),
        fx: Which::Own(Fx {
            layers: vec![Layer {
                key: 1,
                colours: vec![CueColour::default()],
                ..Layer::default()
            }],
            drives: vec![Of::Colour],
            white: FxWhite::Rgb,
            grid: None,
        }),
    };
    let on_spot = Target::Fixture { fixture: 1 };
    let intensity = Command::SetProperty {
        target: on_spot.clone(),
        value: Value::Intensity(0x8000),
    };
    let wheel = Command::SetChannels {
        target: on_spot.clone(),
        channels: ChannelRuns::new(&[(6, 6)]),
        value: 40,
    };
    let give_fx = Edit::Do(Deed::Give {
        to: Ref::HAND.into(),
        values: Values {
            rows: Vec::new(),
            fx: vec![fx],
        },
    });
    let position = Command::SetProperty {
        target: Target::Fixture { fixture: 1 },
        value: Value::Position(Position {
            pan: 0x4000,
            tilt: 0x8000,
        }),
    };
    let palette_value = Command::HoldPalette {
        target: Target::Fixture { fixture: 1 },
        palette: 1,
    };
    let nobody = text_of("Nobody");
    let empty_group = Command::SetProperty {
        target: Target::Group { group: nobody },
        value: Value::Intensity(0x8000),
    };
    for (case, edits, command) in [
        ("group with no fixture", vec![], Some(empty_group)),
        ("value", vec![], Some(intensity)),
        ("palette", vec![palette], Some(palette_value)),
        ("FX", vec![give_fx], None),
        ("position", vec![], Some(position)),
        ("colour wheel", vec![], Some(wheel)),
        ("nested cue stack", vec![], None),
    ] {
        let (_engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        let at = |address| ChannelNumbers {
            universe: 1,
            address,
        };
        let text = |name| Text::new(name).unwrap();
        let patch = Command::Patch {
            name: text("spot"),
            maker: text("Shehds"),
            model: text("LED Spot 100W"),
            mode: text("14 Channel"),
            at: at(1),
        };
        sender.begin(patch, &library).unwrap();
        let strip = Command::PatchStrip {
            name: text("strip"),
            pixels: Pixels::try_from(2).unwrap(),
            color: Color::Rgb,
            at: at(20),
        };
        sender.send(strip).unwrap();
        let change = |sender: &mut engine::Sender, edits: &[Edit]| {
            let prepared = sender.base().prepare_change(edits, Ok);
            let prepared = prepared.unwrap_or_else(|why| panic!("{case}: {why:?} {edits:?}"));
            sender.admit(prepared).unwrap();
        };
        let colour = |light, red, blue| Command::SetColour {
            target: Target::Light { light },
            red,
            green: 0,
            blue,
        };
        sender.send(colour(2, u16::MAX, 0)).unwrap();
        let group = Command::SetGroup {
            name: nobody,
            members: Members::new(&[]),
        };
        sender.send(group).unwrap();
        for edit in edits {
            change(&mut sender, &[edit]);
        }
        if let Some(command) = command {
            sender.send(command).unwrap();
        }
        sender.send(Command::Record).unwrap();
        let cue = |sender: &engine::Sender| {
            let show = sender.show();
            let (id, cue) = show.things().cues(1).next().unwrap();
            (id, cue.values.clone(), cue.contains.clone())
        };
        if case == "nested cue stack" {
            let stack = Edit::Put {
                new: 1,
                is: New::Stack(Fields::one("name", "Inner").unwrap()),
            };
            let inner = Edit::Put {
                new: 2,
                is: New::Cue(Fields::one("stack", 2).unwrap()),
            };
            change(&mut sender, &[stack, inner]);
            let of = Ref::cue(cue(&sender).0).into();
            let to = Fields::one("contains", vec![Contained::plain(2)]).unwrap();
            change(&mut sender, &[Edit::Set { of, to }]);
        }
        let before = cue(&sender);
        let edit = Command::EditCue { stack: 1, cue: 1 };
        let update = Command::UpdateEditedCue { stack: 1, cue: 1 };
        sender.send(edit.clone()).unwrap();
        let value = Value::Intensity(0x4000);
        let target = Target::Light { light: 2 };
        sender.send(Command::SetProperty { target, value }).unwrap();
        sender.send(update.clone()).unwrap();
        assert_eq!(
            sender.show().things().hand(),
            None,
            "{case}: the programmer"
        );
        let once = cue(&sender);
        let second = sender.send(update.clone());
        assert_eq!(second, Err(Refusal::EmptyProgrammer.into()), "{case}");
        sender.send(edit).unwrap();
        sender.send(update).unwrap();
        assert_eq!(cue(&sender), once, "{case}: Edit cue and Update again");
        sender.send(colour(3, 0x8000, u16::MAX)).unwrap();
        let into = Command::UpdateCue {
            stack: 1,
            cue: 1,
            target: Target::Light { light: 3 },
            property: Property::Colour,
        };
        sender.send(into).unwrap();
        let release = Command::Release {
            target: None,
            fade: Real::default(),
        };
        sender.send(release).unwrap();
        let (_, values, contains) = cue(&sender);
        // the rows of the strip, the fixture 2, are those that he changed
        let strip = |on: &Ref| on.kind == Kind::Fixture && on.id == 2;
        let kept = before.1.rows.iter().filter(|row| !row.on.iter().any(strip));
        for row in kept {
            assert!(values.rows.contains(row), "{case}: {row:?} in {values:?}");
        }
        assert_eq!((values.fx, contains), (before.1.fx, before.2), "{case}");
    }
}

/// A spread over a group stays a spread in the cue: a fixture that leaves the group changes the values of the others.
/// Edit cue, and Record with another value on top, keep it. A newer value on 1 light ends it, and the light stays.
/// Fixtures that come into the empty group after Record take the spread.
#[test]
fn a_spread_over_a_group_stays_a_spread_in_the_cue() {
    let light = |light| Target::Light { light };
    let row_of_3 = Target::Group {
        group: Text::new("Row").unwrap(),
    };
    for (is_empty, newer, ends) in [
        (false, None, None),
        (true, None, None),
        (false, Some(light(4)), None),
        (false, Some(light(2)), Some([0, 64, 255])),
        (false, Some(row_of_3), Some([64, 64, 64])),
    ] {
        let case = format!("empty: {is_empty}, newer: {newer:?}");
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        let text = |name| Text::new(name).unwrap();
        let of = |lights: &[u32]| {
            let lights: Vec<_> = lights
                .iter()
                .map(|&light| Member::Light { light })
                .collect();
            Command::SetGroup {
                name: text("Row"),
                members: Members::new(&lights),
            }
        };
        let strip = Command::PatchStrip {
            name: text("strip"),
            pixels: Pixels::try_from(4).unwrap(),
            color: Color::Rgb,
            at: ChannelNumbers {
                universe: 1,
                address: 1,
            },
        };
        let white = Rgb {
            red: u16::MAX,
            green: u16::MAX,
            blue: u16::MAX,
        };
        let colour = Command::SetProperty {
            target: Target::Fixture { fixture: 1 },
            value: Value::Colour(white),
        };
        let spread = Command::Spread {
            group: text("Row"),
            from: Value::Intensity(0),
            to: Value::Intensity(u16::MAX),
        };
        let first: &[u32] = if is_empty { &[] } else { &[1, 2, 3] };
        for command in [strip, of(first), colour, spread] {
            sender.send(command).unwrap();
        }
        let mut at = wakes.wake().unwrap();
        let mut reds = || {
            engine.latest();
            at += Duration::from_millis(20);
            wakes.wake_at(at).unwrap();
            let frame = engine.latest();
            [1, 4, 7].map(|address| frame.sent(1, address))
        };
        let row = [0, 128, 255];
        assert_eq!(reds() == row, !is_empty, "{case}: the programmer");
        sender.send(Command::Record).unwrap();
        assert_eq!(reds() == row, !is_empty, "{case}: the cue");
        let record = |cue| Command::RecordAndGo {
            stack: 1,
            cue,
            name: Text::default(),
        };
        sender.send(Command::EditCue { stack: 1, cue: 1 }).unwrap();
        sender.send(record(Some(1))).unwrap();
        if is_empty {
            sender.send(of(&[1, 2, 3])).unwrap();
        }
        assert_eq!(reds(), row, "{case}: Edit cue");
        let shown = ends.unwrap_or(row);
        if let Some(target) = newer {
            let value = Value::Intensity(0x4000);
            sender.send(Command::SetProperty { target, value }).unwrap();
            sender.send(record(None)).unwrap();
            assert_eq!(reds(), shown, "{case}: the next cue");
        }
        // light 3 is the last one of 2 now, or it keeps its own value
        sender.send(of(&[2, 3])).unwrap();
        let after = ends.unwrap_or([0, 0, 255]);
        assert_eq!(reds()[1..], after[1..], "{case}: light 1 left the group");
    }
}

/// A cue refers to the palette: new values of the palette change the cue, also after Edit cue and Record. When the
/// palette goes, the cue keeps its values. A newer value in the programmer has priority over the palette. Fixtures that
/// come into the empty group after Record keep a value of their own, which is over the group.
#[test]
fn a_cue_follows_the_palette_that_the_programmer_had() {
    for (is_empty, newer) in [(false, false), (false, true), (true, false)] {
        let case = format!("empty: {is_empty}, newer: {newer}");
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        let strip = Command::PatchStrip {
            name: Text::new("strip").unwrap(),
            pixels: Pixels::try_from(2).unwrap(),
            color: Color::Rgb,
            at: ChannelNumbers {
                universe: 1,
                address: 1,
            },
        };
        let fixture = Target::Fixture { fixture: 1 };
        let [red, green, blue] = [u16::MAX; 3];
        let white = Command::SetProperty {
            target: fixture.clone(),
            value: Value::Colour(Rgb { red, green, blue }),
        };
        sender.send(strip).unwrap();
        sender.send(white).unwrap();
        let change = |sender: &mut engine::Sender, edit: Edit| {
            let prepared = sender.base().prepare_change(&[edit], Ok).unwrap();
            sender.admit(prepared).unwrap();
        };
        let values = |percent: u16| {
            let at = Real::of(percent, 100).unwrap();
            let of = Of::Intensity;
            Fields::one("values", [What::Amount { of, at }]).unwrap()
        };
        let name = |fields: Fields| fields.and("name", "Half").unwrap();
        let new = Edit::Put {
            new: 1,
            is: New::Palette(name(values(0x8000))),
        };
        change(&mut sender, new);
        let palette = 1;
        let of = Ref::new(Kind::Palette, palette).into();
        let mut at = wakes.wake().unwrap();
        let mut reds = || {
            engine.latest();
            at += Duration::from_millis(20);
            wakes.wake_at(at).unwrap();
            let frame = engine.latest();
            [1, 4].map(|address| frame.sent(1, address))
        };
        let name = Text::new("Row").unwrap();
        let row_of = |members: &[Member]| Command::SetGroup {
            name,
            members: Members::new(members),
        };
        let target = if is_empty {
            sender.send(row_of(&[])).unwrap();
            Target::Group { group: name }
        } else {
            fixture
        };
        sender
            .send(Command::HoldPalette { target, palette })
            .unwrap();
        let row = [128, 128];
        assert_eq!(reds() == row, !is_empty, "{case}: the programmer");
        if newer {
            let target = Target::Light { light: 2 };
            let value = Value::Intensity(0x2020);
            sender.send(Command::SetProperty { target, value }).unwrap();
        }
        sender.send(Command::Record).unwrap();
        let cue = Some(1);
        sender.send(Command::EditCue { stack: 1, cue: 1 }).unwrap();
        sender
            .send(Command::RecordAndGo {
                stack: 1,
                cue,
                name: Text::default(),
            })
            .unwrap();
        if is_empty {
            let both = [1, 2].map(|light| Member::Light { light });
            sender.send(row_of(&both)).unwrap();
        }
        // the fixture that comes into the empty group has its own white, and a fixture is over its group
        let own = if is_empty { [255, 255] } else { row };
        let shown = if newer { [128, 32] } else { own };
        assert_eq!(reds(), shown, "{case}, the cue");
        let to = values(0x4000);
        change(&mut sender, Edit::Set { of, to });
        // with a newer value on 1 light the cue has values and not the palette
        let shown = if newer || is_empty { shown } else { [64, 64] };
        assert_eq!(reds(), shown, "{case}, the palette has new values");
        change(&mut sender, Edit::Remove(of));
        assert_eq!(reds(), shown, "{case}, the palette is gone");
    }
}

/// The programmer has an FX as it has a value: Record stores it, Edit cue brings it back, Record into the cue keeps it, and
/// a release of its fixture takes it away. Undo brings it back each time.
#[test]
fn the_programmer_has_an_fx_as_it_has_a_value() {
    let (_engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let strip = |at| Command::PatchStrip {
        name: Text::new("strip").unwrap(),
        pixels: Pixels::try_from(2).unwrap(),
        color: Color::Rgb,
        at: ChannelNumbers {
            universe: 1,
            address: at,
        },
    };
    for command in [strip(1), strip(11)] {
        sender.send(command).unwrap();
    }
    let hand = sender.hand();
    let on = [1, 2].map(|id| Ref::new(Kind::Fixture, id));
    let row = FxRow {
        key: 0,
        on: on.to_vec(),
        without: Vec::new(),
        fx: Which::Off,
    };
    let values = Values {
        rows: Vec::new(),
        fx: vec![row],
    };
    let give = Edit::Do(Deed::Give {
        to: Ref::HAND.into(),
        values,
    });
    let prepared = sender.base().prepare_change(&[give], Ok).unwrap();
    sender.admit(prepared).unwrap();
    // the places of the FX of the programmer and of the cue
    let has = |sender: &engine::Sender| {
        let show = sender.show();
        let places = |of: Option<&Values>| -> Vec<Ref> {
            (of.into_iter().flat_map(|of| &of.fx))
                .flat_map(|row| {
                    let left = |on: &&Ref| row.without.iter().all(|gone| gone.id != on.id);
                    row.on.iter().filter(left).copied()
                })
                .collect()
        };
        let cue = show.things().cues(1).next().map(|(_, cue)| &cue.values);
        (places(show.things().hand()), places(cue))
    };
    let both = on.to_vec();
    let send = |sender: &mut engine::Sender, step, command| {
        sender.values_by(hand, Some(step), |sender| {
            sender.send(command).unwrap();
        });
    };
    assert_eq!(has(&sender), (both.clone(), vec![]));
    let target = Some(Target::Fixture { fixture: 1 });
    let fade = Real::default();
    send(&mut sender, 1, Command::Release { target, fade });
    assert_eq!(has(&sender), (vec![on[1]], vec![]), "1 fixture lets it go");
    sender.send(Command::Undo).unwrap();
    assert_eq!(has(&sender), (both.clone(), vec![]), "Undo of the release");
    let value = Value::Intensity(0x8000);
    let target = Target::Fixture { fixture: 1 };
    sender.send(Command::SetProperty { target, value }).unwrap();
    sender.send(Command::Record).unwrap();
    assert_eq!(has(&sender), (vec![], both.clone()), "Record");
    let (hand, step) = (sender.hand(), Some(2));
    let edit = Command::EditCue { stack: 1, cue: 1 };
    sender.begin_part(hand, step, edit, &[]).unwrap();
    assert_eq!(has(&sender), (both.clone(), both.clone()), "Edit cue");
    assert_eq!(sender.held_lights().len(), 2, "Edit cue");
    sender.send(Command::Undo).unwrap();
    assert_eq!(has(&sender), (vec![], both.clone()), "Undo of Edit cue");
    assert_eq!(sender.held_lights().len(), 0, "Undo of Edit cue");
    sender.send(Command::Redo).unwrap();
    assert_eq!(sender.held_lights().len(), 2, "Redo of Edit cue");
    let cue = Some(1);
    sender
        .send(Command::RecordAndGo {
            stack: 1,
            cue,
            name: Text::default(),
        })
        .unwrap();
    assert_eq!(has(&sender), (vec![], both.clone()), "Record into the cue");
    sender.send(Command::Undo).unwrap();
    assert_eq!(has(&sender), (both.clone(), both.clone()), "Undo of Record");
    assert_eq!(sender.held_lights().len(), 2, "Undo of Record");
    send(&mut sender, 3, Command::Release { target: None, fade });
    assert_eq!(has(&sender).0, [], "Release");
    assert_eq!(sender.held_lights().len(), 0, "Release");
    sender.send(Command::Undo).unwrap();
    assert_eq!(has(&sender).0, both, "Undo of the last release");
    assert_eq!(sender.held_lights().len(), 2, "Undo of the last release");
}

/// A new colour takes the place of the FX of the programmer that drives the colour, on its own lights. The value and the
/// FX are 1 step of Undo.
#[test]
fn a_new_colour_takes_the_place_of_a_colour_fx() {
    let blue = Value::Colour(Rgb {
        red: 0,
        green: 0,
        blue: u16::MAX,
    });
    let fixture = Target::Fixture { fixture: 1 };
    let palette = Text::new("Blue").unwrap();
    let (on, off) = ([0, 0, 255], [255, 255, 0]);
    let set = |target: &Target| Command::SetProperty {
        target: target.clone(),
        value: blue,
    };
    let apply = Command::ApplyPalette {
        target: fixture.clone(),
        palette,
        fade: Real::default(),
    };
    let hold = Command::HoldPalette {
        target: fixture.clone(),
        palette: 1,
    };
    let light = Target::Light { light: 1 };
    let both = [Of::Colour, Of::Intensity];
    for (case, drives, press, after) in [
        ("a value", &both[..1], Some(set(&fixture)), [on, on, off]),
        ("on 1 light", &both[..1], Some(set(&light)), [on, off, off]),
        ("a palette", &both[..1], Some(apply), [on, on, off]),
        ("a palette as a row", &both[..1], Some(hold), [on, on, off]),
        ("a controller", &both[..1], None, [on, on, off]),
        ("with intensity", &both, Some(set(&fixture)), [on, on, off]),
        (
            "only intensity",
            &both[1..],
            Some(set(&fixture)),
            [on, on, [255; 3]],
        ),
    ] {
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        let mut at = wakes.wake().unwrap();
        let mut frame = || {
            for _ in 0..2 {
                engine.latest();
                at += Duration::from_millis(20);
                wakes.wake_at(at).unwrap();
            }
            let frame = engine.latest();
            [1, 4, 11].map(|first| [0, 1, 2].map(|own| frame.sent(1, first + own)))
        };
        let strip = |at| Command::PatchStrip {
            name: Text::new("strip").unwrap(),
            pixels: Pixels::try_from(2).unwrap(),
            color: Color::Rgb,
            at: ChannelNumbers {
                universe: 1,
                address: at,
            },
        };
        let palette = Command::SetColourPalette {
            name: palette,
            red: 0,
            green: 0,
            blue: u16::MAX,
        };
        for command in [strip(1), strip(11), palette] {
            sender.send(command).unwrap();
        }
        let yellow = CueColour {
            red: Real::of_millis(100_000),
            green: Real::of_millis(100_000),
            blue: Real::default(),
        };
        let fx = Fx {
            layers: vec![Layer {
                key: 1,
                colours: vec![yellow],
                ..Layer::default()
            }],
            drives: drives.to_vec(),
            white: FxWhite::Rgb,
            grid: None,
        };
        let row = FxRow {
            key: 0,
            on: [1, 2].map(|id| Ref::new(Kind::Fixture, id)).to_vec(),
            without: Vec::new(),
            fx: Which::Own(fx),
        };
        let give = Edit::Do(Deed::Give {
            to: Ref::HAND.into(),
            values: Values {
                rows: Vec::new(),
                fx: vec![row],
            },
        });
        let stored = CueColour {
            blue: Real::of_millis(100_000),
            ..CueColour::default()
        };
        let values = Fields::one("values", [What::Colour(stored)]).unwrap();
        let new = Edit::Put {
            new: 1,
            is: New::Palette(values.and("name", "Blue").unwrap()),
        };
        let prepared = sender.base().prepare_change(&[new, give], Ok).unwrap();
        sender.admit(prepared).unwrap();
        let before = frame();
        let hand = sender.hand();
        sender.values_by(hand, Some(1), |sender| match press {
            Some(press) => drop(sender.begin_as(hand, press, &[]).unwrap()),
            None => sender.hold(&[(fixture.clone(), blue)]).unwrap(),
        });
        let shown = frame();
        sender.send(Command::Undo).unwrap();
        let back = frame();
        sender.send(Command::Redo).unwrap();
        if after[2] == off {
            assert_eq!(before, [off; 3], "{case}: the FX");
        }
        assert_eq!(shown, after, "{case}");
        assert_eq!(back, before, "{case}: Undo");
        assert_eq!(frame(), after, "{case}: Redo");
    }
}

/// The engine decides when it gets a palette if the fixture is dark. So 80 % and a palette with no frame between them
/// give 80 %, and a fixture that a cue lights keeps its intensity.
#[test]
fn a_palette_lights_only_a_dark_fixture() {
    let intensity = |part| Value::Intensity(part * 0x101u16);
    for (case, before, in_cue, holds) in [
        ("80 % in the programmer", Some(204), false, Some(204)),
        ("0 % in the programmer", Some(0), false, Some(0)),
        ("20 % in a cue", Some(51), true, None),
        ("0 % in a cue", Some(0), true, Some(255)),
    ] {
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        let mut at = wakes.wake().unwrap();
        let mut frame = || {
            engine.latest();
            at += Duration::from_millis(20);
            wakes.wake_at(at).unwrap();
            let frame = engine.latest();
            [1, 2, 3].map(|address| frame.sent(1, address))
        };
        let strip = Command::PatchStrip {
            name: Text::new("strip").unwrap(),
            pixels: Pixels::try_from(1).unwrap(),
            color: Color::Rgb,
            at: ChannelNumbers {
                universe: 1,
                address: 1,
            },
        };
        let palette = Text::new("Red").unwrap();
        let red = Command::SetColourPalette {
            name: palette,
            red: u16::MAX,
            green: 0,
            blue: 0,
        };
        let target = Target::Fixture { fixture: 1 };
        for command in [strip, red] {
            sender.send(command).unwrap();
        }
        if let Some(part) = before {
            let value = intensity(part);
            let target = target.clone();
            sender.send(Command::SetProperty { target, value }).unwrap();
        }
        if in_cue {
            sender.send(Command::Record).unwrap();
            frame();
        }
        let fade = Real::default();
        let apply = Command::ApplyPalette {
            target,
            palette,
            fade,
        };
        sender.send(apply).unwrap();
        let held = sender.held_lights()[0].intensity;
        assert_eq!(held, holds.map(|part| part * 0x101), "{case}");
        let shown = holds.or(before).unwrap_or_default();
        assert_eq!(frame(), [shown as u8, 0, 0], "{case}");
    }

    // A cue stack lights the fixture, and he puts a colour FX over it: Record stores the intensity 100 that the FX
    // needs, also when the other cue stack lights the fixture then.
    let library = [fixture_library::parse("Cameo-FLAT-PRO-7.qxf", FLAT_PRO).unwrap()];
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let mut at = wakes.wake().unwrap();
    let mut frame = || {
        engine.latest();
        at += Duration::from_millis(20);
        wakes.wake_at(at).unwrap();
        let frame = engine.latest();
        [1, 2, 3, 4, 5, 6, 7, 8].map(|address| frame.sent(1, address))
    };
    let patch = Command::Patch {
        name: Text::new("flat").unwrap(),
        maker: Text::new("Cameo").unwrap(),
        model: Text::new("FLAT PRO 7").unwrap(),
        mode: Text::new("8 Channel").unwrap(),
        at: ChannelNumbers {
            universe: 1,
            address: 1,
        },
    };
    let target = Target::Fixture { fixture: 1 };
    let value = Value::Intensity(0x8000);
    sender.begin(patch, &library).unwrap();
    sender.send(Command::SetProperty { target, value }).unwrap();
    sender.send(Command::Record).unwrap();
    assert_eq!(frame()[0], 128, "the other cue stack at 50 %");
    let layer = Layer {
        draws: Draws::Colour,
        ..Layer::default()
    };
    let colour_fx = FxRow {
        key: 0,
        on: vec![Ref::new(Kind::Fixture, 1)],
        without: Vec::new(),
        fx: Which::Own(Fx {
            layers: vec![Layer { key: 1, ..layer }],
            drives: vec![show::Of::Colour],
            white: engine_core::FxWhite::Rgbw,
            grid: None,
        }),
    };
    let give = Edit::Do(Deed::Give {
        to: Ref::HAND.into(),
        values: Values {
            rows: Vec::new(),
            fx: vec![colour_fx],
        },
    });
    let prepared = sender.base().prepare_change(&[give], Ok).unwrap();
    sender.admit(prepared).unwrap();
    sender.send(Command::Record).unwrap();
    frame();
    assert_eq!(frame()[0], 255, "the new cue stack shows at 100 %");
    let show = sender.show();
    let (_, cue) = show.things().cues(2).next().unwrap();
    let full = |row: &&Row| matches!(row.what, What::Amount { of: Of::Intensity, at } if at == Real::of_millis(100_000));
    assert_eq!(
        cue.values.rows.iter().filter(full).count(),
        1,
        "the cue stores it"
    );

    drop((engine, sender, wakes));
    // A head with a colour wheel: the colour FX turns the wheel to the slot that a palette selects, also over a
    // cue stack with white, and the brightness of its colour dims the head. The wheel turns at most 2 times each
    // second, and a dark colour does not turn it.
    let library = [fixture_library::parse("Chauvet-Spot-255.qxf", SPOT_255).unwrap()];
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let mut at = wakes.wake().unwrap();
    // the colour wheel and the dimmer, `ms` later, and whether the wheel is behind its FX
    let behind = std::cell::Cell::new(false);
    let mut frame = |ms: u64| {
        engine.latest();
        at += Duration::from_millis(ms);
        wakes.wake_at(at).unwrap();
        let frame = engine.latest();
        behind.set(frame.wheel_is_behind(0));
        [3, 7].map(|address| frame.sent(1, address))
    };
    let patch = Command::Patch {
        name: Text::new("spot").unwrap(),
        maker: Text::new("Chauvet").unwrap(),
        model: Text::new("Intimidator Spot 255 IRC").unwrap(),
        mode: Text::new("8 Channel").unwrap(),
        at: ChannelNumbers {
            universe: 1,
            address: 1,
        },
    };
    sender.begin(patch, &library).unwrap();
    let target = Target::Fixture { fixture: 1 };
    let give = |sender: &mut Sender, colour: [u32; 3]| {
        let [red, green, blue] = colour.map(|part| Real::of_millis(part * 1_000));
        let mut layer = Layer {
            key: 1,
            draws: Draws::Colour,
            ..Layer::default()
        };
        layer.colours = [CueColour { red, green, blue }].into();
        let fx = Which::Own(Fx {
            layers: vec![layer],
            drives: vec![show::Of::Colour],
            white: FxWhite::Rgbw,
            grid: None,
        });
        let row = FxRow {
            key: 0,
            on: vec![Ref::new(Kind::Fixture, 1)],
            without: Vec::new(),
            fx,
        };
        let values = Values {
            rows: Vec::new(),
            fx: vec![row],
        };
        let give = Edit::Do(Deed::Give {
            to: Ref::HAND.into(),
            values,
        });
        let prepared = sender.base().prepare_change(&[give], Ok).unwrap();
        sender.admit(prepared).unwrap();
    };
    // alone, with no intensity from a press: Record stores the 100 that the FX needs
    give(&mut sender, [100, 0, 0]);
    sender.send(Command::Record).unwrap();
    frame(20);
    let alone = frame(20);
    assert_eq!(alone[1], 255, "the FX alone lights the head");
    let slot = [
        (u16::MAX, 0, 0),
        (0, 0, u16::MAX),
        (u16::MAX, u16::MAX, u16::MAX),
    ]
    .map(|(red, green, blue)| {
        let name = Text::new("slot").unwrap();
        let palette = Command::SetColourPalette {
            name,
            red,
            green,
            blue,
        };
        sender.send(palette).unwrap();
        let apply = Command::ApplyPalette {
            target: target.clone(),
            palette: name,
            fade: Real::default(),
        };
        sender.send(apply).unwrap();
        frame(20)[0]
    });
    let [red, blue, white] = slot;
    assert!(red != white && blue != white && red != blue, "{slot:?}");
    assert_eq!(alone[0], red, "the FX alone");
    // the white stays in a cue stack below
    sender.send(Command::Record).unwrap();
    assert_eq!(frame(20), [white, 255], "the cue stack below");
    for (case, colour, ms, shows, is_behind) in [
        ("red", [100, 0, 0], 600, [red, 255], false),
        ("half red dims", [50, 0, 0], 20, [red, 128], false),
        ("blue after 500 ms", [0, 0, 100], 20, [blue, 255], false),
        ("red too soon", [100, 0, 0], 20, [blue, 255], true),
        ("red after 500 ms", [100, 0, 0], 600, [red, 255], true),
        ("black does not turn", [0, 0, 0], 600, [red, 0], true),
    ] {
        give(&mut sender, colour);
        frame(20);
        assert_eq!(frame(ms), shows, "in the programmer: {case}");
        assert_eq!(behind.get(), is_behind, "behind: {case}");
    }
    give(&mut sender, [50, 0, 0]);
    sender.send(Command::Record).unwrap();
    frame(600);
    assert_eq!(frame(20), [red, 128], "in the cue stack");
}

/// A value for the complete panel gives light to each pixel, also when some pixels of it have light.
#[test]
fn an_intensity_lights_each_dark_pixel_of_a_panel() {
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let at = wakes.wake().unwrap();
    let strip = Command::PatchStrip {
        name: Text::new("panel").unwrap(),
        pixels: Pixels::try_from(2).unwrap(),
        color: Color::Rgb,
        at: ChannelNumbers {
            universe: 1,
            address: 1,
        },
    };
    sender.send(strip).unwrap();
    let left = Target::Light { light: 1 };
    let mut frames = (1..).map(|count| at + Duration::from_millis(20 * count));
    for (target, part, sent) in [
        (left, 204, [204, 204, 204, 0, 0, 0]),
        (Target::Fixture { fixture: 1 }, 77, [77; 6]),
    ] {
        let value = Value::Intensity(part * 0x101);
        sender.send(Command::SetProperty { target, value }).unwrap();
        let held = sender.held_lights();
        assert!(
            held.iter().all(|light| light.colour.is_none()),
            "no white is stored"
        );
        engine.latest();
        wakes.wake_at(frames.next().unwrap()).unwrap();
        let frame = engine.latest();
        assert_eq!(
            [1, 2, 3, 4, 5, 6].map(|address| frame.sent(1, address)),
            sent
        );
    }
}

/// A Go to a cue that sets an intensity and no colour fades the colour to white, or to the colour of a cue stack
/// below, in the same fade as the intensity: no black in between.
#[test]
fn a_colour_that_the_next_cue_releases_fades_to_white() {
    let row = |what| Row {
        on: vec![Ref::new(Kind::Fixture, 1)],
        what,
        to: None,
    };
    let level = |percent: u32| {
        row(What::Amount {
            of: Of::Intensity,
            at: Real::of_millis(percent * 1_000),
        })
    };
    let colour = |of: [u32; 3]| {
        let [red, green, blue] = of.map(|part| Real::of_millis(part * 1_000));
        row(What::Colour(CueColour { red, green, blue }))
    };
    let cue = |new, stack: u16, fade: u32, rows| {
        let fields = Fields::one("stack", stack).unwrap();
        let fields = fields.and("fade_in", Real::of_millis(fade)).unwrap();
        let fields = fields.and("next", Next::Hold).unwrap();
        let values = Values {
            rows,
            fx: Vec::new(),
        };
        let is = New::Cue(fields.and("values", values).unwrap());
        Edit::Put { new, is }
    };
    for (case, below, half, end) in [
        ("nothing below", false, [192, 96, 96], [128; 3]),
        // the higher intensity is that of the cue stack below
        ("blue below", true, [128, 0, 127], [0, 0, 255]),
    ] {
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        let mut at = wakes.wake().unwrap();
        let strip = Command::PatchStrip {
            name: Text::new("panel").unwrap(),
            pixels: Pixels::try_from(1).unwrap(),
            color: Color::Rgb,
            at: ChannelNumbers {
                universe: 1,
                address: 1,
            },
        };
        sender.send(strip).unwrap();
        let stack = |new: u32| Edit::Put {
            new,
            is: New::Stack(Fields::one("name", new.to_string()).unwrap()),
        };
        let edits = [
            stack(1),
            stack(2),
            cue(3, 1, 0, vec![colour([100, 0, 0]), level(100)]),
            cue(4, 1, 1_000, vec![level(50), row(What::Release(Of::Colour))]),
            cue(5, 2, 0, vec![colour([0, 0, 100]), level(100)]),
        ];
        let prepared = sender.base().prepare_change(&edits, Ok).unwrap();
        sender.admit(prepared).unwrap();
        let timing = StackTiming::Cue;
        sender
            .send(Command::SetTiming { stack: 1, timing })
            .unwrap();
        let mut after = |sender: &mut engine::Sender, command: Option<Command>, millis| {
            if let Some(command) = command {
                sender.send(command).unwrap();
            }
            at += Duration::from_millis(millis);
            engine.latest();
            wakes.wake_at(at).unwrap();
            let frame = engine.latest();
            [1, 2, 3].map(|address| frame.sent(1, address))
        };
        if below {
            after(&mut sender, Some(Command::Go { stack: 2 }), 20);
        }
        let go = Command::Go { stack: 1 };
        assert_eq!(
            after(&mut sender, Some(go.clone()), 20),
            [255, 0, 0],
            "{case}"
        );
        assert_eq!(after(&mut sender, Some(go), 0), [255, 0, 0], "{case}");
        assert_eq!(after(&mut sender, None, 500), half, "{case}");
        assert_eq!(after(&mut sender, None, 500), end, "{case}");
        assert_eq!(after(&mut sender, None, 500), end, "{case}");
    }
}

/// A fade with a dark end is a fade of the intensity only: in a Fade in from dark the colour is there from the
/// start, and in a fade to dark it stays. So half of the time is half of the light, with a dimmer and without one.
#[test]
fn a_fade_with_a_dark_end_fades_the_intensity_only() {
    let library = [fixture_library::parse("Cameo-FLAT-PRO-7.qxf", FLAT_PRO).unwrap()];
    let row = |what| Row {
        on: vec![Ref::new(Kind::Fixture, 1)],
        what,
        to: None,
    };
    let level = |percent: u32| {
        row(What::Amount {
            of: Of::Intensity,
            at: Real::of_millis(percent * 1_000),
        })
    };
    let red = row(What::Colour(CueColour {
        red: Real::of_millis(100_000),
        green: Real::default(),
        blue: Real::default(),
    }));
    let cue = |new, fade_in: u32, rows, fx| {
        let fields = Fields::one("stack", 1_u16).unwrap();
        let fields = fields.and("fade_in", Real::of_millis(fade_in)).unwrap();
        let fields = fields.and("next", Next::Hold).unwrap();
        let values = Values { rows, fx };
        let is = New::Cue(fields.and("values", values).unwrap());
        Edit::Put { new, is }
    };
    let yellow = FxRow {
        key: 0,
        on: vec![Ref::new(Kind::Fixture, 1)],
        without: Vec::new(),
        fx: Which::Own(Fx {
            layers: vec![Layer {
                key: 1,
                colours: vec![CueColour {
                    red: Real::of_millis(100_000),
                    green: Real::of_millis(100_000),
                    blue: Real::default(),
                }],
                ..Layer::default()
            }],
            drives: vec![Of::Colour],
            white: FxWhite::Rgb,
            grid: None,
        }),
    };
    let of = |drives| {
        let mut row = yellow.clone();
        if let Which::Own(fx) = &mut row.fx {
            fx.drives = vec![drives];
        }
        row
    };
    let go = Command::Go { stack: 1 };
    let release = Command::StopStack { stack: 1 };
    let cases = [
        (
            "Fade in from dark",
            vec![cue(2, 1_000, vec![red.clone(), level(100)], Vec::new())],
            None,
            go.clone(),
            [255, 0, 0],
        ),
        (
            "Fade in from dark with no colour",
            vec![cue(2, 1_000, vec![level(100)], Vec::new())],
            None,
            go.clone(),
            [0, 0, 255],
        ),
        (
            "Fade in from dark with a colour FX",
            vec![cue(2, 1_000, vec![level(100)], vec![of(Of::Colour)])],
            None,
            go.clone(),
            [255, 255, 0],
        ),
        (
            "Fade in from dark with an intensity FX",
            vec![cue(2, 1_000, vec![red.clone()], vec![of(Of::Intensity)])],
            None,
            go.clone(),
            [255, 0, 0],
        ),
        (
            "a cue at 0 %",
            vec![
                cue(2, 0, vec![red.clone(), level(100)], Vec::new()),
                cue(3, 1_000, vec![level(0)], Vec::new()),
            ],
            Some(go.clone()),
            go.clone(),
            [255, 0, 0],
        ),
        (
            "Release",
            vec![cue(2, 0, vec![red.clone(), level(100)], Vec::new())],
            Some(go),
            release,
            [255, 0, 0],
        ),
    ];
    for (case, cues, before, command, [r, g, w]) in cases {
        // the Fade out is that of the cue stack
        let fade_out = if case == "Release" { 1_000 } else { 0 };
        for dimmer in [true, false] {
            let (mut engine, mut sender, wakes) =
                Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
            wakes.hold().unwrap();
            let mut at = wakes.wake().unwrap();
            let at_one = ChannelNumbers {
                universe: 1,
                address: 1,
            };
            let patch = if dimmer {
                Command::Patch {
                    name: Text::new("flat").unwrap(),
                    maker: Text::new("Cameo").unwrap(),
                    model: Text::new("FLAT PRO 7").unwrap(),
                    mode: Text::new("8 Channel").unwrap(),
                    at: at_one,
                }
            } else {
                Command::PatchStrip {
                    name: Text::new("panel").unwrap(),
                    pixels: Pixels::try_from(1).unwrap(),
                    color: Color::Rgb,
                    at: at_one,
                }
            };
            sender.begin(patch, &library).unwrap();
            let fields = Fields::one("name", "1").unwrap();
            let fields = fields.and("fade_out", Real::of_millis(fade_out)).unwrap();
            let stack = Edit::Put {
                new: 1,
                is: New::Stack(fields),
            };
            let edits: Vec<_> = [stack].into_iter().chain(cues.clone()).collect();
            let prepared = sender.base().prepare_change(&edits, Ok).unwrap();
            sender.admit(prepared).unwrap();
            let timing = StackTiming::Cue;
            sender
                .send(Command::SetTiming { stack: 1, timing })
                .unwrap();
            let mut after = |command: Option<Command>, millis| {
                if let Some(command) = command {
                    sender.send(command).unwrap();
                }
                at += Duration::from_millis(millis);
                engine.latest();
                wakes.wake_at(at).unwrap();
                let frame = engine.latest();
                [1, 2, 3, 4, 6].map(|address| frame.sent(1, address))
            };
            after(before.clone(), 20);
            after(Some(command.clone()), 0);
            let half = after(None, 500);
            let again = after(None, 0);
            assert_eq!(again, half, "{case}, again, with a dimmer: {dimmer}");
            // with a dimmer it is channel 1, red is 3 and white is 6; a panel dims its colour channels
            let (half, expected) = if dimmer {
                ([half[0], half[2], half[4]], [128, r, w])
            } else {
                let colour = if w > 0 { [255; 3] } else { [r, g, 0] };
                (
                    [half[0], half[1], half[2]],
                    colour.map(|part: u8| part.div_ceil(2)),
                )
            };
            assert_eq!(half, expected, "{case}, with a dimmer: {dimmer}");
        }
    }
}

/// A second colour that starts while the first one still fades from white starts from the light of that
/// frame: no jump.
#[test]
fn a_colour_over_a_fade_from_white_starts_from_the_light_that_shows() {
    let row = |what| Row {
        on: vec![Ref::new(Kind::Fixture, 1)],
        what,
        to: None,
    };
    let colour = |red: u32, blue: u32| {
        row(What::Colour(CueColour {
            red: Real::of_millis(red * 1_000),
            green: Real::default(),
            blue: Real::of_millis(blue * 1_000),
        }))
    };
    let level = row(What::Amount {
        of: Of::Intensity,
        at: Real::of_millis(100_000),
    });
    let cue = |new, stack: u16, rows| {
        let fields = Fields::one("stack", stack).unwrap();
        let fields = fields.and("fade_in", Real::of_millis(1_000)).unwrap();
        let fields = fields.and("next", Next::Hold).unwrap();
        let values = Values {
            rows,
            fx: Vec::new(),
        };
        let is = New::Cue(fields.and("values", values).unwrap());
        Edit::Put { new, is }
    };
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let mut at = wakes.wake().unwrap();
    let strip = Command::PatchStrip {
        name: Text::new("panel").unwrap(),
        pixels: Pixels::try_from(1).unwrap(),
        color: Color::Rgb,
        at: ChannelNumbers {
            universe: 1,
            address: 1,
        },
    };
    sender.send(strip).unwrap();
    let stack = |new: u32| Edit::Put {
        new,
        is: New::Stack(Fields::one("name", new.to_string()).unwrap()),
    };
    let edits = [
        stack(1),
        stack(2),
        stack(3),
        cue(4, 1, vec![level]),
        cue(5, 2, vec![colour(100, 0)]),
        cue(6, 3, vec![colour(0, 100)]),
    ];
    let prepared = sender.base().prepare_change(&edits, Ok).unwrap();
    sender.admit(prepared).unwrap();
    for stack in [1, 2, 3] {
        let timing = StackTiming::Cue;
        sender.send(Command::SetTiming { stack, timing }).unwrap();
    }
    let mut after = |command: Option<Command>, millis| {
        if let Some(command) = command {
            sender.send(command).unwrap();
        }
        at += Duration::from_millis(millis);
        engine.latest();
        wakes.wake_at(at).unwrap();
        let frame = engine.latest();
        [1, 2, 3].map(|address| frame.sent(1, address))
    };
    after(Some(Command::Go { stack: 1 }), 20);
    after(None, 1_000);
    after(Some(Command::Go { stack: 2 }), 0);
    let before = after(None, 500);
    assert_eq!(before, [255, 128, 128], "red at half of its Fade in");
    assert_eq!(
        after(Some(Command::Go { stack: 3 }), 0),
        before,
        "the press"
    );
    assert_eq!(after(None, 2_000), [0, 0, 255], "the end");
}

/// A cue plays each cue stack that it contains, all at the same time. On a channel its own values win, then
/// the cue stack that was added first. No FX of a cue stack draws over a value or an FX that wins, and on the
/// other channels they work together. A cue stack that would contain itself is refused. Go steps the cue stacks that wait for it one after the other, in their
/// order, and then the cue stack that was started.
#[test]
fn a_cue_wins_over_the_cue_stacks_that_it_contains() {
    let [red, green, blue] = [[100, 0, 0], [0, 100, 0], [0, 0, 100]];
    let [cyan, yellow, dark] = [[0, 100, 100], [100, 100, 0], [0, 0, 0]];
    let colour = |of: [u16; 3]| {
        let [red, green, blue] = of.map(|part| Real::of_millis(u32::from(part) * 1_000));
        CueColour { red, green, blue }
    };
    let on = |ids: &[u32]| (ids.iter().map(|id| Ref::new(Kind::Fixture, *id))).collect::<Vec<_>>();
    let row = |ids: &[u32], what| Row {
        on: on(ids),
        what,
        to: None,
    };
    let values = |ids: &[u32], of| Values {
        rows: vec![
            row(ids, What::Colour(colour(of))),
            row(
                ids,
                What::Amount {
                    of: Of::Intensity,
                    at: Real::of_millis(100_000),
                },
            ),
        ],
        fx: Vec::new(),
    };
    let fx_on = |ids: &[u32], of, drives: Of| Values {
        rows: Vec::new(),
        fx: vec![FxRow {
            key: 1,
            on: on(ids),
            without: Vec::new(),
            fx: Which::Own(Fx {
                layers: vec![Layer {
                    key: 1,
                    colours: vec![colour(of)],
                    ..Layer::default()
                }],
                drives: vec![drives],
                white: FxWhite::Rgb,
                grid: None,
            }),
        }],
    };
    let fx = |ids: &[u32], of| fx_on(ids, of, Of::Colour);
    let cue = |new, stack: u16, next, values: Values| {
        let fields = Fields::one("stack", stack).unwrap();
        let fields = fields.and("next", next).unwrap();
        let is = New::Cue(fields.and("values", values).unwrap());
        Edit::Put { new, is }
    };
    // Cue stack 1 has the cue that contains, Cue stack 2 is a chase of red and a green FX, and Cue stack 3
    // has 1 cue with a cyan FX.
    let (look, chase) = (Contained::plain(3), Contained::plain(2));
    let by_go = Contained {
        advance: Advance::Go,
        ..chase
    };
    // Cue stack 4 has blue, cyan and red on the third strip
    let third = Contained::plain(4);
    let third_by_go = |order| Contained {
        advance: Advance::Go,
        order,
        ..third
    };
    let shows = |[second, third]: [[u16; 3]; 2]| [yellow, second, third];
    let thirds = |of: &[[u16; 3]]| {
        (of.iter())
            .map(|of| [yellow, dark, *of])
            .collect::<Vec<_>>()
    };
    // the FX of the cue that contains, at the intensity 60 %
    let dims = |ids: &[u32]| fx_on(ids, [60; 3], Of::Intensity);
    let [dim_cyan, dim_red, dim_green] = [[0, 60, 60], [60, 0, 0], [0, 60, 0]];
    let plain = || values(&[1], yellow);
    for (case, own, contains, start, first, later, presses) in [
        (
            "the look first",
            plain(),
            vec![look, chase],
            (1, ChaseOrder::Loop),
            [yellow, cyan, red],
            [yellow, cyan, green],
            vec![],
        ),
        (
            "the chase first",
            plain(),
            vec![chase, look],
            (1, ChaseOrder::Loop),
            shows([red, red]),
            shows([green, green]),
            vec![],
        ),
        (
            "2 chases",
            plain(),
            vec![third, chase],
            (1, ChaseOrder::Loop),
            shows([red, blue]),
            shows([green, cyan]),
            vec![],
        ),
        (
            "the chase with Go",
            plain(),
            vec![by_go, look],
            (1, ChaseOrder::Loop),
            shows([red, red]),
            shows([red, red]),
            // Go after the last cue of the chase steps the cue, which starts the chase again
            vec![shows([green, green]), shows([red, red])],
        ),
        (
            "2 cue stacks with Go",
            plain(),
            vec![third_by_go(ChaseOrder::Loop), by_go],
            (1, ChaseOrder::Loop),
            shows([red, blue]),
            shows([red, blue]),
            vec![
                shows([red, cyan]),
                shows([red, red]),
                shows([green, red]),
                shows([red, blue]),
            ],
        ),
        (
            "Go with Ping-pong",
            plain(),
            vec![third_by_go(ChaseOrder::PingPong)],
            (1, ChaseOrder::Loop),
            [yellow, dark, blue],
            [yellow, dark, blue],
            thirds(&[cyan, red, cyan, blue]),
        ),
        (
            "Go with Once on the cue stack that was started",
            plain(),
            vec![],
            (4, ChaseOrder::OneTime),
            [dark, dark, blue],
            [dark, dark, blue],
            vec![[dark, dark, cyan], [dark, dark, red], [dark, dark, dark]],
        ),
        (
            "its FX on the intensity and an FX on the colour",
            dims(&[1, 2]),
            vec![look],
            (1, ChaseOrder::Loop),
            [dim_cyan, dim_cyan, dark],
            [dim_cyan, dim_cyan, dark],
            vec![],
        ),
        (
            "its FX on the colour and an FX on the colour",
            fx(&[1], yellow),
            vec![look],
            (1, ChaseOrder::Loop),
            shows([cyan, dark]),
            shows([cyan, dark]),
            vec![],
        ),
        (
            "its FX on the intensity and 2 chases",
            dims(&[1, 2, 3]),
            vec![third, chase],
            (1, ChaseOrder::Loop),
            [dim_red, dim_red, [0, 0, 60]],
            [dim_green, dim_green, dim_cyan],
            vec![],
        ),
    ] {
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        let mut at = wakes.wake().unwrap();
        for address in [1, 11, 21] {
            let strip = Command::PatchStrip {
                name: Text::new("strip").unwrap(),
                pixels: Pixels::try_from(2).unwrap(),
                color: Color::Rgb,
                at: ChannelNumbers {
                    universe: 1,
                    address,
                },
            };
            sender.send(strip).unwrap();
        }
        let stack = |new: u32| Edit::Put {
            new,
            is: New::Stack(Fields::one("name", new.to_string()).unwrap()),
        };
        let edits = [
            stack(1),
            stack(2),
            stack(3),
            stack(4),
            cue(4, 1, Next::Go, own),
            cue(5, 2, Next::Hold, values(&[1, 2, 3], red)),
            cue(6, 2, Next::Hold, {
                let lit = values(&[1, 2, 3], red).rows.split_off(1);
                Values {
                    rows: lit,
                    ..fx(&[1, 2, 3], green)
                }
            }),
            cue(7, 3, Next::Go, fx(&[1, 2], cyan)),
            cue(8, 4, Next::Hold, values(&[3], blue)),
            cue(9, 4, Next::Hold, values(&[3], cyan)),
            cue(10, 4, Next::Hold, values(&[3], red)),
        ];
        let prepared = sender.base().prepare_change(&edits, Ok).unwrap();
        sender.admit(prepared).unwrap();
        let show = sender.show();
        let (of, _) = show.things().cues(1).next().unwrap();
        let contain = |contains: &[Contained]| Edit::Set {
            of: Ref::cue(of).into(),
            to: Fields::one("contains", contains).unwrap(),
        };
        for (contains, reason) in [
            (vec![Contained::plain(1)], Refusal::StackCycle),
            (vec![look, look], Refusal::InvalidField),
            (vec![Contained::plain(9)], Refusal::NoSuchStack),
        ] {
            let refused = sender.base().prepare_change(&[contain(&contains)], Ok);
            assert_eq!(refused.err(), Some(reason), "{contains:?}");
        }
        let prepared = sender.base().prepare_change(&[contain(&contains)], Ok);
        sender.admit(prepared.unwrap()).unwrap();
        for each in &contains {
            let gone = Edit::Remove(Ref::new(Kind::Stack, each.stack.into()).into());
            let refused = sender.base().prepare_change(&[gone], Ok);
            let reason = Refusal::StackInUse { stack: 1 };
            assert_eq!(refused.err(), Some(reason), "{case}: {}", each.stack);
        }
        let (started, order) = start;
        if started == 4 {
            let in_order = Edit::Set {
                of: Ref::new(Kind::Stack, 4).into(),
                to: Fields::one("order", order).unwrap(),
            };
            let waits = show.things().cues(4).map(|(id, _)| Edit::Set {
                of: Ref::cue(id).into(),
                to: Fields::one("next", Next::Go).unwrap(),
            });
            let edits: Vec<_> = [in_order].into_iter().chain(waits).collect();
            let prepared = sender.base().prepare_change(&edits, Ok).unwrap();
            sender.admit(prepared).unwrap();
        }
        let start = Command::StartStack {
            stack: started,
            when: When::Now,
            at_once: false,
            level: u8::MAX,
        };
        sender.begin(start, &[]).unwrap();
        let mut frame_after = |time, go: bool| {
            if go {
                let go = Command::Go { stack: started };
                sender.send(go).unwrap();
            }
            for step in [Duration::from_millis(20), time] {
                engine.latest();
                at += step;
                wakes.wake_at(at).unwrap();
            }
            let frame = engine.latest();
            [1, 11, 21].map(|first| [0, 1, 2].map(|own| frame.sent(1, first + own)))
        };
        let bytes = |of: [[u16; 3]; 3]| of.map(|one| one.map(|part| (part * 255 / 100) as u8));
        let soon = Duration::from_millis(20);
        assert_eq!(
            frame_after(soon, false),
            bytes(first),
            "{case}: at the start"
        );
        assert_eq!(
            frame_after(Duration::from_millis(1_200), false),
            bytes(later),
            "{case}: after the Hold"
        );
        for (press, shows) in (1..).zip(presses) {
            assert_eq!(
                frame_after(soon, true),
                bytes(shows),
                "{case}: after Go {press}"
            );
        }
        // a new cue starts as the cue that shows, so it contains the same cue stacks
        let red = Command::SetColour {
            target: Target::Light { light: 1 },
            red: u16::MAX,
            green: 0,
            blue: 0,
        };
        sender.send(red).unwrap();
        let record = Command::RecordAndGo {
            stack: 1,
            cue: None,
            name: Text::default(),
        };
        sender.send(record).unwrap();
        let show = sender.show();
        let (_, added) = show.shown_cues(1).last().unwrap();
        assert_eq!(added.contains, contains, "{case}: the new cue");
    }
}

/// Of the cue stacks that a cue contains, the one that was added first wins on the intensity too, also over a
/// higher one, and in the Fade in of a cue of one of them. Each of them gives the same light with 1 cue and with
/// 2 equal cues, and when another cue stack in the same place contains it. With a dimmer and without one.
#[test]
fn the_cue_stack_that_was_added_first_has_the_intensity() {
    let value = |percent: u32| Values {
        rows: vec![Row {
            on: Vec::new(),
            what: What::Amount {
                of: Of::Intensity,
                at: Real::of_millis(percent * 1_000),
            },
            to: None,
        }],
        fx: Vec::new(),
    };
    let fx = |[red, green, blue]: [u32; 3], drives| Values {
        rows: Vec::new(),
        fx: vec![FxRow {
            key: 1,
            on: Vec::new(),
            without: Vec::new(),
            fx: Which::Own(Fx {
                layers: vec![Layer {
                    key: 1,
                    colours: vec![CueColour {
                        red: Real::of_millis(red * 1_000),
                        green: Real::of_millis(green * 1_000),
                        blue: Real::of_millis(blue * 1_000),
                    }],
                    ..Layer::default()
                }],
                drives: vec![drives],
                white: FxWhite::Rgb,
                grid: None,
            }),
        }],
    };
    let dims = |percent| fx([percent; 3], Of::Intensity);
    let cyan = || fx([0, 100, 100], Of::Colour);
    let none = Values::default;
    let off = || {
        let mut off = dims(0);
        off.fx[0].fx = Which::Off;
        off
    };
    let constant = [
        ("an FX, a higher value", vec![dims(60), value(80)], [60; 3]),
        ("a higher value, an FX", vec![value(80), dims(60)], [80; 3]),
        ("an FX, a lower value", vec![dims(60), value(30)], [60; 3]),
        ("a lower value, an FX", vec![value(30), dims(60)], [30; 3]),
        ("a value, a higher one", vec![value(30), value(80)], [30; 3]),
        ("a value, a lower one", vec![value(80), value(30)], [80; 3]),
        ("an FX, a higher one", vec![dims(40), dims(60)], [40; 3]),
        ("an FX, a lower one", vec![dims(60), dims(40)], [60; 3]),
        (
            "an FX on the colour, a value",
            vec![cyan(), value(60)],
            [0, 60, 60],
        ),
        (
            "a value, an FX on the colour",
            vec![value(60), cyan()],
            [0, 60, 60],
        ),
        (
            "an FX on the colour, one on the intensity",
            vec![cyan(), dims(60)],
            [0, 60, 60],
        ),
        (
            "an FX on the intensity, one on the colour",
            vec![dims(60), cyan()],
            [0, 60, 60],
        ),
        (
            "an FX on the intensity, a value, an FX on the colour",
            vec![dims(60), value(30), cyan()],
            [0, 60, 60],
        ),
        (
            "an FX on the colour, 2 values",
            vec![cyan(), value(30), value(80)],
            [0, 30, 30],
        ),
        (
            "an FX on the colour, a value, an FX",
            vec![cyan(), value(30), dims(60)],
            [0, 30, 30],
        ),
        (
            "an FX on the colour, an FX, a value",
            vec![cyan(), dims(60), value(80)],
            [0, 60, 60],
        ),
    ];
    // each cue stack with its 2 cues, and the light in the first one, in the middle of the Fade in of the second
    // one, and after it
    let fades = [
        (
            "down to a lower value, a value",
            vec![[value(60), value(30)], [value(80), value(80)]],
            [[60; 3], [45; 3], [30; 3]],
        ),
        (
            "a value, down to a lower value",
            vec![[value(80), value(80)], [value(60), value(30)]],
            [[80; 3]; 3],
        ),
        (
            "2 cue stacks that fade",
            vec![[value(60), value(30)], [value(80), value(40)]],
            [[60; 3], [45; 3], [30; 3]],
        ),
        (
            "a value and then none, a value",
            vec![[value(60), none()], [value(80), value(80)]],
            [[60; 3], [70; 3], [80; 3]],
        ),
        (
            "no value and then one, a value",
            vec![[none(), value(30)], [value(80), value(80)]],
            [[80; 3], [55; 3], [30; 3]],
        ),
        (
            "an FX and then a value, a value",
            vec![[dims(60), value(30)], [value(80), value(80)]],
            [[60; 3], [45; 3], [30; 3]],
        ),
        (
            "a value and then an FX, a value",
            vec![[value(30), dims(60)], [value(80), value(80)]],
            [[30; 3], [45; 3], [60; 3]],
        ),
        (
            "a value and then none, an FX",
            vec![[value(30), none()], [dims(60), dims(60)]],
            [[30; 3], [45; 3], [60; 3]],
        ),
        (
            "no value and then one, an FX",
            vec![[none(), value(30)], [dims(60), dims(60)]],
            [[60; 3], [45; 3], [30; 3]],
        ),
        (
            "No FX and then none, an FX, a value",
            vec![
                [off(), none()],
                [dims(60), dims(60)],
                [value(80), value(80)],
            ],
            [[80; 3], [70; 3], [60; 3]],
        ),
        (
            "none and then No FX, an FX, a value",
            vec![
                [none(), off()],
                [dims(60), dims(60)],
                [value(80), value(80)],
            ],
            [[60; 3], [70; 3], [80; 3]],
        ),
        (
            "an FX on the colour, down to a lower value",
            vec![[cyan(), cyan()], [value(60), value(30)]],
            [[0, 60, 60], [0, 45, 45], [0, 30, 30]],
        ),
    ];
    let constant = constant.into_iter().map(|(case, contents, shows)| {
        let twice = |values: Values| [values.clone(), values];
        (case, contents.into_iter().map(twice).collect(), [shows; 3])
    });
    let cases: Vec<(_, Vec<_>, _)> = constant.chain(fades).collect();
    // with a bit for each cue stack: whether it has 2 cues
    let each = || {
        let cases = cases.iter().flat_map(|(case, contents, shows)| {
            let twice = (0..1_u32 << contents.len()).filter(|twice| {
                (contents.iter().enumerate())
                    .all(|(place, [first, second])| first == second || twice >> place & 1 == 1)
            });
            twice.map(move |twice| (case, contents, twice, shows))
        });
        (0_u16..).zip(cases)
    };
    let library = [fixture_library::parse("Cameo-FLAT-PRO-7.qxf", FLAT_PRO).unwrap()];
    // the places of the cue stacks that one more cue stack contains, and the number of its cues
    let inner = [
        (0..0, 0),
        (0..1, 1),
        (0..1, 2),
        (1..3, 1),
        (1..3, 2),
        (0..3, 1),
        (0..3, 2),
    ];
    let runs = inner
        .into_iter()
        .flat_map(|inner| [(false, 0), (true, 1_000)].map(|run| (inner.clone(), run)));
    let mut wrong = Vec::new();
    for ((inside, inner_cues), (dimmer, equal_fade)) in runs {
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::new(4).unwrap(), Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        let mut at = wakes.wake().unwrap();
        let place_of = |fixture: u16| (1 + fixture / 60, 8 * (fixture % 60) + 1);
        // the cue stack of each fixture. The one more has the next number, and then those of the case
        let mut starts = vec![1];
        let is_nested = !inside.is_empty();
        let mut edits = Vec::new();
        for (fixture, (_, contents, twice, _)) in each() {
            let (universe, address) = place_of(fixture);
            let at = ChannelNumbers { universe, address };
            let patch = if dimmer {
                Command::Patch {
                    name: Text::new("flat").unwrap(),
                    maker: Text::new("Cameo").unwrap(),
                    model: Text::new("FLAT PRO 7").unwrap(),
                    mode: Text::new("8 Channel").unwrap(),
                    at,
                }
            } else {
                Command::PatchStrip {
                    name: Text::new("pixel").unwrap(),
                    pixels: Pixels::try_from(1).unwrap(),
                    color: Color::Rgb,
                    at,
                }
            };
            sender.begin(patch, &library).unwrap();
            let stack = |new: u16| Edit::Put {
                new: new.into(),
                is: New::Stack(Fields::one("name", new.to_string()).unwrap()),
            };
            let cue = |stack: u16, at: u32, fields: Fields| {
                let fields = fields.and("stack", stack).unwrap();
                let fields = fields.and("next", Next::Hold).unwrap();
                let (new, is) = (u32::from(stack) * 10 + at + 100_000, New::Cue(fields));
                Edit::Put { new, is }
            };
            let on = vec![Ref::new(Kind::Fixture, u32::from(fixture) + 1)];
            let own = *starts.last().unwrap();
            let more = own + u16::from(is_nested);
            edits.extend((own..=more).map(stack));
            let (mut outside, mut contained) = (Vec::new(), Vec::new());
            for (place, (of, [first, second])) in (more + 1..).zip(contents).enumerate() {
                edits.push(stack(of));
                let fade = if first == second { equal_fade } else { 1_000 };
                let cues = [(0, first), (fade, second)].into_iter();
                for (at, (fade, values)) in (0..1 + (twice >> place & 1)).zip(cues) {
                    let mut values = values.clone();
                    (values.rows.iter_mut()).for_each(|row| row.on.clone_from(&on));
                    (values.fx.iter_mut()).for_each(|row| row.on.clone_from(&on));
                    if at == 1 {
                        let mut before = first.clone();
                        (before.rows.iter_mut()).for_each(|row| row.on.clone_from(&on));
                        (before.fx.iter_mut()).for_each(|row| row.on.clone_from(&on));
                        release_all_of(&[before], &mut values);
                    }
                    let fields = Fields::one("values", values).unwrap();
                    let fields = fields.and("fade_in", Real::of_millis(fade)).unwrap();
                    edits.push(cue(of, at, fields));
                }
                if !inside.contains(&place) {
                    outside.push(Contained::plain(of));
                    continue;
                }
                if contained.is_empty() {
                    outside.push(Contained::plain(more));
                }
                contained.push(Contained::plain(of));
            }
            starts.push(more + 1 + contents.len() as u16);
            // these cues stay for the time of the test
            let containing = |contains: &[Contained]| {
                let fields = Fields::one("contains", contains).unwrap();
                fields.and("hold", Real::of_millis(10_000)).unwrap()
            };
            edits.extend((0..inner_cues).map(|at| cue(more, at, containing(&contained))));
            edits.push(cue(own, 0, containing(&outside)));
        }
        let prepared = sender.base().prepare_change(&edits, Ok).unwrap();
        sender.admit(prepared).unwrap();
        for (stack, _) in starts.into_iter().zip(each()) {
            let start = Command::StartStack {
                stack,
                when: When::Now,
                at_once: false,
                level: u8::MAX,
            };
            sender.begin(start, &[]).unwrap();
        }
        // in the first cue of each cue stack, in the middle of the Fade in of the second one, and after it
        for (moment, time) in [40, 1_440, 700].into_iter().enumerate() {
            for step in [20, time] {
                engine.latest();
                at += Duration::from_millis(step);
                wakes.wake_at(at).unwrap();
            }
            let frame = engine.latest();
            for (fixture, (case, _, twice, shows)) in each() {
                let (universe, address) = place_of(fixture);
                let shows: [u32; 3] = shows[moment];
                let light = [0, 1, 2, 3, 4, 5].map(|part| frame.sent(universe, address + part));
                let byte = |percent: u32| (percent * 255 / 100) as u8;
                let right = if dimmer {
                    // the dimmer, the red, the green and the blue, and the white LED in place of a white
                    let [red, _, _] = shows;
                    let [colour, white] = if red > 0 { [0, 255] } else { [255, 0] };
                    [byte(shows[1]), 0, 0, colour, colour, white]
                } else {
                    let [red, green, blue] = shows.map(byte);
                    [red, green, blue, 0, 0, 0]
                };
                // a Fade in cuts the decimals
                if light
                    .iter()
                    .zip(right)
                    .any(|(is, right)| is.abs_diff(right) > 1)
                {
                    let run =
                        format!("{inside:?} in {inner_cues}, dimmer {dimmer}, fade {equal_fade}");
                    wrong.push(format!(
                        "{run}, {case}, {twice:03b}, moment {moment}: {light:?}, not {right:?}"
                    ));
                }
            }
        }
    }
    assert!(wrong.is_empty(), "{}: {wrong:#?}", wrong.len());
}

/// The light does not jump in the Fade in of the cue stacks that a cue contains, and the one that was added first
/// wins: after Go in the middle of a Fade in, for a movement that another cue stack hides, for 2 Fade ins at
/// different times on 1 channel, on the dimmer that the heads of a fixture share, for 1 head of a fixture, and for
/// many FX on 1 channel. It also does not jump at Go in a light that comes from dark or goes to dark, or whose colour
/// goes to white or comes from it. A take of a song gives the same light.
#[test]
fn the_light_of_contained_cue_stacks_does_not_jump_in_a_fade_in() {
    const MISTRAL: &[u8] = include_bytes!("../../rig/tests/definitions/Ayrton-Mistral.qxf");
    const BAR: &[u8] = include_bytes!("../../rig/tests/definitions/Cameo-CLMPAR3.qxf");
    // its dimmer is dark at 255, and its dimmer and its colour have the same places as those of the bar
    const FALLING: &[u8] = br#"<?xml version="1.0" encoding="UTF-8"?>
<FixtureDefinition xmlns="http://www.qlcplus.org/FixtureDefinition">
 <Manufacturer>Test</Manufacturer>
 <Model>Falling</Model>
 <Type>Color Changer</Type>
 <Channel Name="Dimmer" Default="255">
  <Group Byte="0">Intensity</Group>
  <Capability Min="0" Max="255" Preset="BigToSmall">Dimmer 100% to 0%</Capability>
 </Channel>
 <Channel Name="Nothing">
  <Group Byte="0">Nothing</Group>
  <Capability Min="0" Max="255">No function</Capability>
 </Channel>
 <Channel Name="Red" Preset="IntensityRed"/>
 <Channel Name="Green" Preset="IntensityGreen"/>
 <Channel Name="Blue" Preset="IntensityBlue"/>
 <Channel Name="White" Preset="IntensityWhite"/>
 <Mode Name="Basic">
  <Channel Number="0">Nothing</Channel>
  <Channel Number="1">Dimmer</Channel>
  <Channel Number="2">Nothing</Channel>
  <Channel Number="3">Red</Channel>
  <Channel Number="4">Green</Channel>
  <Channel Number="5">Blue</Channel>
  <Channel Number="6">White</Channel>
 </Mode>
</FixtureDefinition>"#;
    const SONG: [u8; 32] = [7; 32];
    const RED: [u32; 3] = [100, 0, 0];
    const BLUE: [u32; 3] = [0, 0, 100];
    let no_phases = || {
        let map = PhaseMap {
            phases: Vec::new(),
            bars: [0, 2, 4].map(Duration::from_secs).to_vec(),
            beat: Duration::from_millis(500),
            saved: Vec::new(),
        };
        SongMaps(vec![(SelectedGrid::Analysis, map)])
    };
    let on = |fixture| vec![Ref::new(Kind::Fixture, fixture)];
    let row = |fixture, what| Values {
        rows: vec![Row {
            on: on(fixture),
            what,
            to: None,
        }],
        fx: Vec::new(),
    };
    let fx = |fixture, layer, drives: &[Of]| Values {
        rows: Vec::new(),
        fx: vec![FxRow {
            key: 1,
            on: on(fixture),
            without: Vec::new(),
            fx: Which::Own(Fx {
                layers: vec![Layer { key: 1, ..layer }],
                drives: drives.to_vec(),
                white: FxWhite::Rgb,
                grid: None,
            }),
        }],
    };
    let real = |percent: u32| Real::of_millis(percent * 1_000);
    let colour = |[red, green, blue]: [u32; 3]| CueColour {
        red: real(red),
        green: real(green),
        blue: real(blue),
    };
    let none = Values::default;
    // the strip has the address 1
    let value = |percent| {
        let (of, at) = (Of::Intensity, real(percent));
        row(1, What::Amount { of, at })
    };
    let picture = |of| Layer {
        colours: vec![colour(of)],
        ..Layer::default()
    };
    let dims = |percent| fx(1, picture([percent; 3]), &[Of::Intensity]);
    // the pan and the tilt of the mover have the addresses 101 and 102
    let moves = |level| {
        let layer = Layer {
            draws: Draws::Move(FxMove::default()),
            level: real(level),
            ..Layer::default()
        };
        fx(2, layer, &[])
    };
    let off = || {
        let mut off = moves(100);
        off.fx[0].fx = Which::Off;
        off
    };
    let middle = || {
        let (pan, tilt) = (Real::of_millis(270_000), Real::of_millis(135_000));
        row(2, What::Position(Place::Angles(CuePosition { pan, tilt })))
    };
    // the shared dimmer of the bar has the address 202, and the red of its first head 204
    let red = || row(3, What::Colour(colour(RED)));
    let blue = || fx(3, picture(BLUE), &[Of::Colour]);
    let open = || {
        let (of, at) = (Of::Intensity, real(100));
        row(3, What::Amount { of, at })
    };
    let red_head = || {
        let mut red = red();
        red.rows[0].on[0].part = Some(1);
        red
    };
    let lit = |percents| {
        let mut lit = open();
        (lit.rows).extend(row(3, What::Colour(colour(percents))).rows);
        lit
    };
    let dark_red = || {
        let mut dark = lit(RED);
        let (of, at) = (Of::Intensity, real(0));
        dark.rows[0].what = What::Amount { of, at };
        dark
    };
    let and_channel = |mut values: Values, fixture, channel, value| {
        (values.rows).extend(row(fixture, What::Raw { channel, value }).rows);
        values
    };
    let level = |percent| (percent * 255 / 100) as u8;
    let grey = |percents: [(u64, u32); 3]| percents.map(|(at, percent)| (at, [level(percent); 2]));
    let still = [(100, [127; 2]), (1_600, [127; 2]), (2_000, [127; 2])];

    // the cues of each contained cue stack with the Fade in and the Hold, those of the cue stack that contains
    // them, the times of Go, the 2 addresses, and their values at 3 times
    let to_none = || vec![(value(80), 0, 1_000), (none(), 1_000, 60_000)];
    let from_none = || vec![(none(), 0, 1_000), (value(80), 1_000, 60_000)];
    let stays = |values| vec![(values, 0, 60_000)];
    let then_none = |values| vec![(values, 0, 60_000), (none(), 0, 60_000)];
    let cases = [
        (
            "Go while an FX comes, to a value",
            vec![to_none(), stays(dims(40))],
            vec![(none(), vec![1, 2]), (value(20), vec![])],
            vec![1_500],
            [1, 2],
            grey([(1_480, 60), (2_000, 40), (2_600, 20)]),
        ),
        (
            "Go while an FX goes, to a value",
            vec![from_none(), stays(dims(40))],
            vec![(none(), vec![1, 2]), (value(20), vec![])],
            vec![1_500],
            [1, 2],
            grey([(1_480, 60), (2_000, 40), (2_600, 20)]),
        ),
        (
            "Go while an FX comes, to the same FX",
            vec![to_none(), stays(dims(40))],
            vec![(none(), vec![1, 2]), (none(), vec![2])],
            vec![1_500],
            [1, 2],
            grey([(1_480, 60), (2_000, 50), (2_600, 40)]),
        ),
        (
            "Go 2 times while an FX comes",
            vec![to_none(), stays(dims(40))],
            vec![
                (none(), vec![1, 2]),
                (value(20), vec![]),
                (value(80), vec![]),
            ],
            vec![1_500, 2_000],
            [1, 2],
            grey([(1_980, 40), (2_500, 60), (3_100, 80)]),
        ),
        (
            "Go while a movement hides another one",
            vec![then_none(moves(0)), stays(moves(100))],
            vec![(middle(), vec![1, 2]), (middle(), vec![])],
            vec![1_500],
            [101, 102],
            still,
        ),
        (
            "Go while No FX hides a movement",
            vec![then_none(off()), stays(moves(100))],
            vec![(middle(), vec![1, 2]), (middle(), vec![])],
            vec![1_500],
            [101, 102],
            still,
        ),
        (
            "2 Fade ins at different times, 2 values",
            vec![
                vec![(value(60), 0, 1_000), (none(), 1_000, 60_000)],
                vec![(value(80), 0, 1_500), (value(40), 1_000, 60_000)],
            ],
            vec![(none(), vec![1, 2])],
            vec![],
            [1, 2],
            [(1_500, [178; 2]), (1_740, [172; 2]), (2_240, [133; 2])],
        ),
        (
            "2 Fade ins at different times, a value and an FX",
            vec![
                vec![(value(60), 0, 1_000), (none(), 1_000, 60_000)],
                vec![(dims(80), 0, 1_500), (value(40), 1_000, 60_000)],
            ],
            vec![(none(), vec![1, 2])],
            vec![],
            [1, 2],
            [(1_500, [178; 2]), (1_740, [172; 2]), (2_240, [133; 2])],
        ),
        (
            "a colour hides an FX on the colour of the heads",
            vec![
                vec![(red(), 0, 1_000), (none(), 1_000, 60_000)],
                stays(blue()),
            ],
            vec![(none(), vec![1, 2])],
            vec![],
            [202, 202],
            grey([(900, 0), (1_500, 50), (2_100, 100)]),
        ),
        (
            "Go while an FX comes on the colour of the heads",
            vec![
                vec![(red(), 0, 1_000), (none(), 1_000, 60_000)],
                stays(blue()),
            ],
            vec![(open(), vec![1, 2]), (open(), vec![2])],
            vec![1_500],
            [204, 206],
            [(1_480, [132, 122]), (2_000, [64, 191]), (2_600, [0, 255])],
        ),
        (
            "Go while an FX on the colour of the heads comes from dark",
            vec![
                vec![(red(), 0, 1_000), (none(), 1_000, 60_000)],
                stays(blue()),
            ],
            vec![(none(), vec![1, 2]), (none(), vec![2])],
            vec![1_500],
            [204, 206],
            [(1_480, [0, 122]), (2_000, [0, 191]), (2_600, [0, 255])],
        ),
        (
            "Go while an FX on the colour of the heads goes to dark",
            vec![
                vec![(blue(), 0, 1_000), (dark_red(), 1_000, 60_000)],
                stays(blue()),
                stays(none()),
            ],
            vec![(none(), vec![1, 3]), (none(), vec![2])],
            vec![1_500],
            [204, 206],
            [(1_480, [0, 132]), (2_000, [0, 191]), (2_600, [0, 255])],
        ),
        (
            "Go while an FX of 1 cue stack comes from dark",
            vec![
                vec![(red(), 0, 1_000), (blue(), 1_000, 60_000)],
                stays(blue()),
            ],
            vec![(none(), vec![1]), (none(), vec![2])],
            vec![1_500],
            [204, 206],
            [(1_480, [0, 122]), (2_000, [0, 191]), (2_600, [0, 255])],
        ),
        (
            "Go while an FX of 1 cue stack goes to dark",
            vec![
                vec![(blue(), 0, 1_000), (dark_red(), 1_000, 60_000)],
                stays(blue()),
            ],
            vec![(none(), vec![1]), (none(), vec![2])],
            vec![1_500],
            [204, 206],
            [(1_480, [0, 132]), (2_000, [0, 191]), (2_600, [0, 255])],
        ),
        (
            "Go while a colour comes from dark",
            vec![
                vec![(red(), 0, 1_000), (lit(BLUE), 1_000, 60_000)],
                stays(lit(BLUE)),
            ],
            vec![(none(), vec![1]), (none(), vec![2])],
            vec![1_500],
            [204, 206],
            [(1_480, [0, 122]), (2_000, [0, 191]), (2_600, [0, 255])],
        ),
        (
            "Go while a colour goes to dark",
            vec![
                vec![(lit(BLUE), 0, 1_000), (dark_red(), 1_000, 60_000)],
                stays(lit(BLUE)),
            ],
            vec![(none(), vec![1]), (none(), vec![2])],
            vec![1_500],
            [204, 206],
            [(1_480, [0, 132]), (2_000, [0, 191]), (2_600, [0, 255])],
        ),
        (
            "Go while the first colour comes",
            vec![vec![(lit(BLUE), 1_000, 60_000)], stays(lit(BLUE))],
            vec![(none(), vec![1]), (none(), vec![2])],
            vec![500],
            [204, 206],
            [(480, [0, 122]), (1_000, [0, 191]), (1_600, [0, 255])],
        ),
        (
            "Go while the white of a dimmer comes from dark",
            vec![
                vec![(red(), 0, 1_000), (open(), 1_000, 60_000)],
                stays(open()),
            ],
            vec![(none(), vec![1]), (none(), vec![2])],
            vec![1_500],
            [204, 207],
            [(1_480, [0, 122]), (2_000, [0, 191]), (2_600, [0, 255])],
        ),
        (
            "Go while a cue lets go of a colour",
            vec![
                vec![(lit(RED), 0, 20), (open(), 1_000, 60_000)],
                stays(open()),
            ],
            vec![(none(), vec![1]), (none(), vec![2])],
            vec![500],
            [204, 207],
            [(480, [138, 117]), (1_000, [66, 189]), (1_600, [0, 255])],
        ),
        (
            "Go while 1 of 2 cue stacks lets go of a colour",
            vec![
                vec![(lit(RED), 0, 20), (open(), 1_000, 60_000)],
                stays(value(20)),
            ],
            vec![(none(), vec![1, 2]), (open(), vec![2])],
            vec![500],
            [204, 207],
            [(480, [138, 117]), (1_000, [66, 189]), (1_600, [0, 255])],
        ),
        (
            "Go while a colour comes over the one of a cue stack below",
            vec![stays(lit(RED)), vec![(lit(BLUE), 1_000, 60_000)]],
            vec![(none(), vec![2]), (lit(BLUE), vec![])],
            vec![500],
            [204, 206],
            [(480, [132, 122]), (1_000, [64, 191]), (1_600, [0, 255])],
        ),
        (
            "Go 2 times while the white of a dimmer comes from dark",
            vec![],
            vec![(red(), vec![]), (open(), vec![]), (open(), vec![])],
            vec![1_000, 1_500],
            [204, 207],
            [(1_480, [0, 122]), (2_000, [0, 191]), (2_600, [0, 255])],
        ),
        (
            "Go 2 times while a colour goes to white",
            vec![],
            vec![(lit(RED), vec![]), (open(), vec![]), (open(), vec![])],
            vec![1_000, 1_500],
            [204, 207],
            [(1_480, [132, 122]), (2_000, [64, 191]), (2_600, [0, 255])],
        ),
        (
            "Go 2 times while white goes to a colour",
            vec![],
            vec![(open(), vec![]), (lit(BLUE), vec![]), (lit(BLUE), vec![])],
            vec![1_000, 1_500],
            [207, 206],
            [(1_480, [132, 122]), (2_000, [64, 191]), (2_600, [0, 255])],
        ),
        (
            "Go while a colour hides an FX on 1 head, the hidden head",
            vec![then_none(red_head()), stays(blue())],
            vec![(none(), vec![1, 2]), (none(), vec![2])],
            vec![1_500],
            [204, 206],
            [(1_480, [255, 0]), (2_000, [127, 127]), (2_600, [0, 255])],
        ),
        (
            "Go while a colour hides an FX on 1 head, another head",
            vec![then_none(red_head()), stays(blue())],
            vec![(none(), vec![1, 2]), (none(), vec![2])],
            vec![1_500],
            [202, 210],
            grey([(1_480, 100), (2_000, 100), (2_600, 100)]),
        ),
        (
            "Go to a cue that does not set a value",
            vec![],
            vec![(value(80), vec![]), (none(), vec![])],
            vec![1_000],
            [1, 2],
            grey([(980, 80), (1_500, 40), (2_100, 0)]),
        ),
        (
            "a contained cue that does not set a value comes with no press",
            vec![to_none()],
            vec![(none(), vec![1])],
            vec![],
            [1, 2],
            grey([(980, 80), (1_500, 40), (2_100, 0)]),
        ),
        (
            "a cue that does not set a value comes with no press",
            vec![to_none()],
            vec![(none(), vec![])],
            vec![],
            [1, 2],
            grey([(980, 80), (1_500, 40), (2_100, 0)]),
        ),
        (
            "a cue that does not set an FX comes with no press",
            vec![vec![(dims(80), 0, 1_000), (none(), 1_000, 60_000)]],
            vec![(none(), vec![1])],
            vec![],
            [1, 2],
            grey([(980, 80), (1_500, 40), (2_100, 0)]),
        ),
        (
            "1 of 2 cue stacks goes to a cue that does not set a value",
            vec![to_none(), stays(moves(0))],
            vec![(none(), vec![1, 2])],
            vec![],
            [1, 2],
            grey([(980, 80), (1_500, 40), (2_100, 0)]),
        ),
        (
            "2 cue stacks go at different times to a cue that does not set a value",
            vec![
                to_none(),
                vec![(value(60), 0, 1_500), (none(), 1_000, 60_000)],
            ],
            vec![(none(), vec![1, 2])],
            vec![],
            [1, 2],
            grey([(1_480, 70), (1_740, 55), (2_600, 0)]),
        ),
        (
            "a cue that does not set a colour comes with no press",
            vec![vec![(lit(RED), 0, 1_000), (open(), 1_000, 60_000)]],
            vec![(none(), vec![1])],
            vec![],
            [204, 207],
            [(980, [255, 0]), (1_500, [127, 127]), (2_100, [0, 255])],
        ),
        (
            "Go while a value goes that the cue does not set",
            vec![to_none()],
            vec![(none(), vec![1]), (value(20), vec![])],
            vec![1_500],
            [1, 2],
            grey([(1_480, 42), (2_000, 30), (2_600, 20)]),
        ),
        (
            "Go to a cue that does not set the value that goes",
            vec![to_none()],
            vec![(none(), vec![1]), (none(), vec![])],
            vec![1_500],
            [1, 2],
            grey([(1_480, 42), (2_000, 20), (2_600, 0)]),
        ),
        (
            "Go while 8 FX show on a channel",
            (0..8)
                .map(|at| vec![(dims(80), 0, 700 + at * 10), (none(), 1_000, 60_000)])
                .chain([stays(dims(80))])
                .collect(),
            vec![(none(), (1..=9).collect()), (value(80), vec![])],
            vec![1_540],
            [1, 2],
            grey([(1_520, 80), (2_040, 80), (2_640, 80)]),
        ),
        (
            "Go while a channel value comes over the white of a cue stack below",
            vec![
                stays(value(80)),
                vec![(and_channel(none(), 1, 2, 255), 1_000, 60_000)],
            ],
            vec![(none(), vec![2]), (and_channel(none(), 1, 2, 255), vec![])],
            vec![500],
            [1, 2],
            [(480, [106, 228]), (1_000, [51, 242]), (1_600, [0, 255])],
        ),
        (
            "Go while a channel value goes from the white of a cue stack below",
            vec![
                stays(value(80)),
                vec![
                    (and_channel(none(), 1, 2, 255), 0, 1_000),
                    (none(), 1_000, 60_000),
                ],
            ],
            vec![(none(), vec![2]), (none(), vec![])],
            vec![1_500],
            [1, 2],
            [(1_480, [98, 230]), (2_000, [153, 217]), (2_600, [204, 204])],
        ),
        (
            "Go while a channel value comes over the white of a dimmer below",
            vec![
                stays(open()),
                vec![(and_channel(none(), 3, 6, 255), 1_000, 60_000)],
            ],
            vec![(none(), vec![2]), (and_channel(none(), 3, 6, 255), vec![])],
            vec![500],
            [207, 206],
            [(480, [132, 122]), (1_000, [64, 191]), (1_600, [0, 255])],
        ),
        (
            "a channel value goes, and the white of the light comes",
            vec![vec![
                (and_channel(none(), 1, 2, 255), 0, 1_000),
                (value(80), 1_000, 60_000),
            ]],
            vec![(none(), vec![1])],
            vec![],
            [1, 1],
            grey([(980, 0), (1_500, 40), (2_100, 80)]),
        ),
        (
            "a channel value comes, and the white of the light goes",
            vec![vec![
                (value(80), 0, 1_000),
                (and_channel(none(), 1, 2, 255), 1_000, 60_000),
            ]],
            vec![(none(), vec![1])],
            vec![],
            [1, 1],
            grey([(980, 80), (1_500, 40), (2_100, 0)]),
        ),
        (
            "a colour comes, and the white of a dimmer goes",
            vec![vec![(open(), 0, 1_000), (red(), 1_000, 60_000)]],
            vec![(none(), vec![1])],
            vec![],
            [207, 207],
            grey([(980, 100), (1_500, 50), (2_100, 0)]),
        ),
        (
            "Go while a channel value comes over the colour of a cue stack below",
            vec![
                stays(lit(RED)),
                vec![(and_channel(none(), 3, 6, 255), 1_000, 60_000)],
            ],
            vec![(none(), vec![2]), (and_channel(none(), 3, 6, 255), vec![])],
            vec![500],
            [204, 206],
            [(480, [255, 122]), (1_000, [255, 191]), (1_600, [255, 255])],
        ),
        (
            "Go while a channel value on a colour comes from dark",
            vec![
                vec![
                    (red(), 0, 1_000),
                    (and_channel(lit(BLUE), 3, 6, 255), 1_000, 60_000),
                ],
                stays(and_channel(lit(BLUE), 3, 6, 255)),
            ],
            vec![(none(), vec![1]), (none(), vec![2])],
            vec![1_500],
            [204, 206],
            [(1_480, [0, 122]), (2_000, [0, 191]), (2_600, [0, 255])],
        ),
    ];
    // the same on the fixture with the dimmer that is dark at 255, which has 1 head
    let on_falling = |values: &Values| {
        let mut values = values.clone();
        let rows = values.rows.iter_mut().map(|row| &mut row.on);
        for on in rows.chain(values.fx.iter_mut().map(|row| &mut row.on)) {
            on.iter_mut().for_each(|on| on.id = 4);
        }
        values
    };
    let falling: Vec<_> = (cases.iter())
        .filter(|(case, .., addresses, _)| addresses[0] > 200 && !case.contains("1 head"))
        .map(|(case, contained, containing, gos, addresses, shows)| {
            let contained = contained.iter().map(|cues| {
                let cues = cues.iter();
                cues.map(|(values, fade, hold)| (on_falling(values), *fade, *hold))
                    .collect()
            });
            let containing = containing.iter();
            let containing = containing.map(|(values, all)| (on_falling(values), all.clone()));
            (
                format!("{case}, with a dimmer that is dark at 255"),
                contained.collect(),
                containing.collect(),
                gos.clone(),
                addresses.map(|address| address + 100),
                *shows,
            )
        })
        .collect();
    let cases = (cases.into_iter())
        .map(|(case, contained, containing, gos, addresses, shows)| {
            (
                case.to_owned(),
                contained,
                containing,
                gos,
                addresses,
                shows,
            )
        })
        .chain(falling)
        .map(|case| (case, None));
    // with the fixture that gets No FX in the Programmer, and the time of it
    let with_channel = |values| and_channel(values, 3, 3, 10);
    let automatic = vec![vec![
        (with_channel(blue()), 0, 1_000),
        (with_channel(none()), 1_000, 60_000),
    ]];
    let dark = |time| [time, 1_500, 2_100].map(|time| (time, [0; 2]));
    let no_fx = [20, 1_200].map(|time| {
        let case = "No FX over a cue stack with an FX and a channel value".to_owned();
        let contained = automatic.clone();
        let shows = dark(time + 20);
        (
            (
                case,
                contained,
                vec![(none(), vec![1])],
                vec![],
                [202, 206],
                shows,
            ),
            Some((3, time)),
        )
    });
    let no_fx_at_go = [20, 1_200].map(|time| {
        let case = "No FX, and Go from a cue with an FX and a channel value".to_owned();
        let cues = vec![
            (with_channel(blue()), vec![]),
            (with_channel(none()), vec![]),
        ];
        let shows = dark(time + 20);
        (
            (case, vec![], cues, vec![1_000], [202, 206], shows),
            Some((3, time)),
        )
    });
    let cases: Vec<_> = cases.chain(no_fx).chain(no_fx_at_go).collect();
    let library = [
        ("mistral.qxf", MISTRAL),
        ("bar.qxf", BAR),
        ("falling.qxf", FALLING),
    ]
    .map(|(file, text)| fixture_library::parse(file, text).unwrap());
    let mut wrong = Vec::new();
    // a cue stack that stays the same has 1 cue, or 2 equal cues. In a Fade in, the fixtures stay, or a Move takes
    // them to the channels beside their own, or to another universe
    let moves = [None, Some((1, 2)), Some((2, 0))];
    let moves = moves.iter().flat_map(|to| [1, 2].map(|same| (same, *to)));
    let runs = (cases.iter()).flat_map(|case| {
        // the same places for the dimmer that is dark at 255, so it takes the first run only
        let count = if case.0.4[0] > 300 { 1 } else { 6 };
        (moves.clone().take(count)).map(move |run| (case.clone(), run))
    });
    for (((case, contained, containing, gos, addresses, shows), no_fx), (same, to)) in runs {
        let universes = Universes::new(2).unwrap();
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(universes, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        let begun = wakes.wake().unwrap();
        let at = |address| ChannelNumbers {
            universe: 1,
            address,
        };
        let patch = |maker, model, mode, address| Command::Patch {
            name: Text::new(model).unwrap(),
            maker: Text::new(maker).unwrap(),
            model: Text::new(model).unwrap(),
            mode: Text::new(mode).unwrap(),
            at: at(address),
        };
        let strip = Command::PatchStrip {
            name: Text::new("pixel").unwrap(),
            pixels: Pixels::try_from(1).unwrap(),
            color: Color::Rgb,
            at: at(1),
        };
        let mover = patch("Ayrton", "Mistral", "Basic", 101);
        let bar = patch("Cameo", "CLMPAR3", "21 Channel", 201);
        for command in [strip, mover, bar, patch("Test", "Falling", "Basic", 301)] {
            sender.begin(command, &library).unwrap();
        }
        let mut edits = Vec::new();
        let mut put = |stack: u16, cues: Vec<(Values, Vec<u16>, Next, u32, u32)>| {
            edits.push(Edit::Put {
                new: stack.into(),
                is: New::Stack(Fields::one("name", stack.to_string()).unwrap()),
            });
            // each cue has only what it says here: it releases what the cues before it set
            let (mut earlier, mut held) = (Vec::new(), Vec::new());
            for (at, (values, contains, next, fade, hold)) in (1..).zip(cues) {
                let mut values = values;
                let stored = values.clone();
                release_all_of(&earlier, &mut values);
                earlier.push(stored);
                let gone =
                    (held.iter().filter(|old| !contains.contains(old))).map(|&old| Contained {
                        release: true,
                        ..Contained::plain(old)
                    });
                let contains: Vec<_> = (contains.iter().map(|&stack| Contained::plain(stack)))
                    .chain(gone)
                    .collect();
                held = contains
                    .iter()
                    .filter(|each| !each.release)
                    .map(|each| each.stack)
                    .collect();
                let fields = Fields::one("values", values).unwrap();
                let fields = fields.and("stack", stack).unwrap();
                let fields = fields.and("contains", contains).unwrap();
                let fields = fields.and("next", next).unwrap();
                let fields = fields.and("fade_in", Real::of_millis(fade)).unwrap();
                let fields = fields.and("hold", Real::of_millis(hold)).unwrap();
                edits.push(Edit::Put {
                    new: u32::from(stack) * 10 + at + 100_000,
                    is: New::Cue(fields),
                });
            }
        };
        let outer = contained.len() as u16 + 1;
        for (stack, cues) in (1..).zip(contained) {
            let times = if cues.len() == 1 { same } else { 1 };
            let cues = (0..times).flat_map(|_| cues.clone());
            let cue = |(values, fade, hold)| (values, Vec::new(), Next::Hold, fade, hold);
            put(stack, cues.map(cue).collect());
        }
        // a cue stack that no cue contains plays below
        let is_below = |stack: &u16| containing.iter().all(|(_, all)| !all.contains(stack));
        let below: Vec<u16> = (1..outer).filter(is_below).collect();
        let cues = containing.into_iter().enumerate();
        let cues = cues.map(|(at, (values, contains))| {
            let fade = if at == 0 { 0 } else { 1_000 };
            (values, contains, Next::Go, fade, 0)
        });
        put(outer, cues.collect());
        let prepared = sender.base().prepare_change(&edits, Ok).unwrap();
        sender.admit(prepared).unwrap();
        let start = |stack| Command::StartStack {
            stack,
            when: When::Now,
            at_once: false,
            level: u8::MAX,
        };
        sender.open_song(SONG, no_phases()).unwrap();
        sender.take_done();
        for stack in below.into_iter().chain([outer]) {
            sender.begin(start(stack), &[]).unwrap();
        }
        for of in ["live", "a take"] {
            let begun = if of == "live" {
                begun
            } else {
                // the same presses come from the song
                let mut pass = Pass::starting(Duration::ZERO, []);
                for done in sender.take_done() {
                    if let engine::What::Did(deed) = done.what {
                        pass.press(done.at.saturating_sub(begun), deed, |_| {
                            Text::new("outer").unwrap()
                        });
                    }
                }
                sender.send(Command::ReleaseAll).unwrap();
                let take = sender.base().prepare_take(SONG, 1, &[pass], true, "");
                sender.admit(take).unwrap();
                let from = begun + 10 * Duration::from_secs(1);
                wakes.set_time(from);
                sender.play_song().unwrap();
                sender.jump_song(Duration::ZERO).unwrap();
                from
            };
            let move_at = gos.last().map_or(1_300, |go| go + 200);
            let mut before = None;
            for time in (20..=3_200).step_by(20) {
                // the take goes back to the first addresses
                let (universe, by) =
                    (to.filter(|_| (of == "live") == (time >= move_at))).unwrap_or((1, 0));
                if to.is_some() && time == move_at {
                    for (fixture, address) in [(1, 1), (2, 101), (3, 201), (4, 301)] {
                        let at = ChannelNumbers {
                            universe,
                            address: address + by,
                        };
                        let fixtures = engine_core::Fixtures::new(&[fixture]);
                        let in_line = false;
                        sender
                            .send(Command::Move {
                                fixtures,
                                at,
                                in_line,
                            })
                            .unwrap();
                    }
                }
                let stops = no_fx.filter(|(_, at)| *at == time);
                if let Some((fixture, _)) = stops {
                    let mut values = off();
                    values.fx[0].on = on(fixture);
                    let to = Ref::HAND.into();
                    let give = Edit::Do(Deed::Give { to, values });
                    let prepared = sender.base().prepare_change(&[give], Ok).unwrap();
                    sender.admit(prepared).unwrap();
                }
                if of == "live" && gos.contains(&time) {
                    sender.send(Command::Go { stack: outer }).unwrap();
                }
                engine.latest();
                wakes.wake_at(begun + Duration::from_millis(time)).unwrap();
                let frame = engine.latest();
                let sent = |address| frame.sent(universe, address + by);
                let light = addresses.map(|address| match address {
                    // nobody sees the colour of a head while the dimmer is at 0
                    204..=212 => (u16::from(sent(address)) * u16::from(sent(202)) / 255) as u8,
                    302 => u8::MAX - sent(302),
                    304..=307 => {
                        (u16::from(sent(address)) * u16::from(u8::MAX - sent(302)) / 255) as u8
                    }
                    _ => sent(address),
                });
                let far = |other: [u8; 2], most| {
                    light
                        .iter()
                        .zip(other)
                        .any(|(is, other)| is.abs_diff(other) > most)
                };
                // a Fade in of 1 s changes a value by 5 in a frame at most, and here 2 of them act on a channel. The
                // Programmer wins at once
                let jumps = |before: &[u8; 2]| stops.is_none() && far(*before, 11);
                if let Some(before) = before.filter(jumps) {
                    wrong.push(format!(
                        "{case}, {same}, {to:?}, {of}, {time} ms: from {before:?} to {light:?}"
                    ));
                }
                before = (time >= 60).then_some(light);
                for (_, right) in shows.iter().filter(|(at, _)| *at == time) {
                    if far(*right, 6) {
                        wrong.push(format!(
                            "{case}, {same}, {to:?}, {of}, {time} ms: {light:?}, not {right:?}"
                        ));
                    }
                }
            }
        }
    }
    assert!(wrong.is_empty(), "{}: {wrong:#?}", wrong.len());
}

/// Tracking: a cue shows what the cues before it set, with its own values on top and without what it releases.
/// Go, Back, Go to cue, the end of Loop and the order Random all give the same values for the same cue.
#[test]
fn a_cue_shows_the_same_values_however_the_cue_stack_comes_to_it() {
    for order in [ChaseOrder::Loop, ChaseOrder::Random] {
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        for address in [1, 4, 7] {
            let strip = Command::PatchStrip {
                name: Text::new(&format!("strip {address}")).unwrap(),
                pixels: Pixels::try_from(1).unwrap(),
                color: Color::Rgb,
                at: ChannelNumbers {
                    universe: 1,
                    address,
                },
            };
            sender.send(strip).unwrap();
        }
        let red = |light| Command::SetColour {
            target: Target::Light { light },
            red: u16::MAX,
            green: 0,
            blue: 0,
        };
        // each cue stores 1 pixel
        sender.send(red(1)).unwrap();
        let Ok(Begun::Started { play }) = sender.begin(Command::Record, &[]) else {
            panic!("Record starts the new cue stack");
        };
        sender.send(Command::ReleaseHold { play }).unwrap();
        for light in [2, 3] {
            sender.send(red(light)).unwrap();
            sender.send(Command::RecordCue { stack: 1 }).unwrap();
        }
        let timing = StackTiming::Cue;
        sender
            .send(Command::SetTiming { stack: 1, timing })
            .unwrap();
        sender
            .send(Command::SetChaseOrder { stack: 1, order })
            .unwrap();
        // Cue 3 releases the colour of the first pixel
        let (third, _) = sender.show().things().cues(1).nth(2).unwrap();
        let release = Row {
            on: vec![Ref::new(Kind::Fixture, 1)],
            what: What::Release(Of::Colour),
            to: None,
        };
        let edit = Edit::Do(Deed::Give {
            to: Ref::cue(third).into(),
            values: Values {
                rows: vec![release],
                fx: Vec::new(),
            },
        });
        let prepared = sender.base().prepare_change(&[edit], Ok).unwrap();
        sender.admit(prepared).unwrap();
        let shows = [[255, 0, 0], [255, 255, 0], [0, 255, 255]];
        let mut at = wakes.wake().unwrap();
        let mut reds = || {
            for step in [20, 5_000] {
                engine.latest();
                at += Duration::from_millis(step);
                wakes.wake_at(at).unwrap();
            }
            let frame = engine.latest();
            [1, 4, 7].map(|address| frame.sent(1, address))
        };
        let start = Command::StartStack {
            stack: 1,
            when: When::Now,
            at_once: false,
            level: u8::MAX,
        };
        sender.send(start).unwrap();
        let first = reds();
        assert!(shows.contains(&first), "{order:?}: start {first:?}");
        let mut seen = vec![first];
        for press in 0..30 {
            let step = if press % 7 == 6 {
                Command::BackStack { stack: 1 }
            } else {
                Command::Go { stack: 1 }
            };
            sender.send(step).unwrap();
            let now = reds();
            assert!(shows.contains(&now), "{order:?}: press {press} {now:?}");
            seen.push(now);
        }
        assert!(
            shows.iter().all(|cue| seen.contains(cue)),
            "{order:?}: {seen:?}"
        );
        for (cue, shows) in [(3, shows[2]), (1, shows[0]), (2, shows[1])] {
            sender.send(Command::GoToCue { stack: 1, cue }).unwrap();
            assert_eq!(reds(), shows, "{order:?}: Go to cue {cue}");
        }
    }
}

/// With Cue only, a command changes its cue, and each other cue shows what it showed: Record into a cue, remove,
/// move, a new cue in the middle, a release, and a cue stack that comes into a cue. The DMX values show it.
#[test]
fn cue_only_changes_the_named_cue_and_no_other_one() {
    let text = |name: &str| Text::new(name).unwrap();
    let on = |fixture| vec![Ref::new(Kind::Fixture, fixture)];
    let colour = |fixture, green: u32| Row {
        on: on(fixture),
        what: What::Colour(CueColour {
            red: Real::of_millis(100_000),
            green: Real::of_millis(green),
            blue: Real::default(),
        }),
        to: None,
    };
    let red = |fixture| colour(fixture, 0);
    let yellow_fx = |fixture| FxRow {
        key: 0,
        on: on(fixture),
        without: Vec::new(),
        fx: Which::Own(Fx {
            layers: vec![Layer {
                key: 1,
                colours: vec![CueColour {
                    red: Real::of_millis(100_000),
                    green: Real::of_millis(100_000),
                    blue: Real::default(),
                }],
                ..Layer::default()
            }],
            drives: vec![Of::Colour],
            white: FxWhite::Rgb,
            grid: None,
        }),
    };
    let cue = |new, stack: u16, rows, fx| {
        let fields = Fields::one("stack", stack).unwrap();
        let fields = fields.and("next", Next::Go).unwrap();
        let values = Values { rows, fx };
        let is = New::Cue(fields.and("values", values).unwrap());
        Edit::Put { new, is }
    };
    let stack = |new, name| {
        let is = New::Stack(Fields::one("name", name).unwrap());
        Edit::Put { new, is }
    };
    const R: [u8; 2] = [255, 0];
    const Y: [u8; 2] = [255, 255];
    const O: [u8; 2] = [0, 0];
    let shows: [(&str, &[[[u8; 2]; 3]]); 6] = [
        ("record into Cue 1", &[[O, O, R], [R, Y, O], [R, Y, R]]),
        ("remove Cue 2", &[[R, O, O], [R, Y, R]]),
        (
            "move Cue 3 to the start",
            &[[R, Y, R], [R, O, O], [R, Y, O]],
        ),
        (
            "new cue before Cue 2",
            &[[R, O, O], [R, O, Y], [R, Y, O], [R, Y, R]],
        ),
        ("release in Cue 2", &[[R, O, O], [O, Y, O], [R, Y, R]]),
        ("cue stack into Cue 2", &[[R, O, O], [Y, Y, O], [R, Y, R]]),
    ];
    for (case, expected) in shows {
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        for address in [1, 4, 7] {
            let strip = Command::PatchStrip {
                name: text(&format!("strip {address}")),
                pixels: Pixels::try_from(1).unwrap(),
                color: Color::Rgb,
                at: ChannelNumbers {
                    universe: 1,
                    address,
                },
            };
            sender.send(strip).unwrap();
        }
        let change = |sender: &mut Sender, edits: &[Edit]| {
            let prepared = sender.base().prepare_change(edits, Ok).unwrap();
            sender.admit(prepared).unwrap();
        };
        let made = [
            stack(1, "A"),
            stack(2, "B"),
            cue(3, 1, vec![red(1)], Vec::new()),
            cue(4, 1, Vec::new(), vec![yellow_fx(2)]),
            cue(5, 1, vec![red(3)], Vec::new()),
            cue(6, 2, vec![colour(1, 100_000)], Vec::new()),
        ];
        change(&mut sender, &made);
        let ids: Vec<u32> = (sender.show().things().cues(1)).map(|(id, _)| id).collect();
        sender.send(Command::SetCueOnly { on: true }).unwrap();
        let named = |id| Named::from(Ref::cue(id));
        let give = |id, row| {
            let values = Values {
                rows: vec![row],
                fx: Vec::new(),
            };
            Edit::Do(Deed::Give {
                to: named(id),
                values,
            })
        };
        match case {
            "record into Cue 1" => {
                let value = Command::SetColour {
                    target: Target::Light { light: 3 },
                    red: u16::MAX,
                    green: 0,
                    blue: 0,
                };
                sender.send(value).unwrap();
                let into = Command::RecordAndGo {
                    stack: 1,
                    cue: Some(1),
                    name: Text::default(),
                };
                sender.send(into).unwrap();
            }
            "remove Cue 2" => change(&mut sender, &[Edit::Remove(named(ids[1]))]),
            "move Cue 3 to the start" => {
                let before = Some(named(ids[0]));
                let of = named(ids[2]);
                change(&mut sender, &[Edit::Order { of, before }]);
            }
            "new cue before Cue 2" => {
                let of = Named {
                    kind: Kind::Cue,
                    id: Id::New { new: 7 },
                };
                let before = Some(named(ids[1]));
                let new = cue(7, 1, Vec::new(), vec![yellow_fx(3)]);
                change(&mut sender, &[new, Edit::Order { of, before }]);
            }
            "release in Cue 2" => {
                let release = Row {
                    on: on(1),
                    what: What::Release(Of::Colour),
                    to: None,
                };
                change(&mut sender, &[give(ids[1], release)]);
            }
            _ => {
                let contained = Contained {
                    stack: 2,
                    advance: Advance::default(),
                    order: ChaseOrder::default(),
                    release: false,
                };
                let to = Fields::one("contains", vec![contained]).unwrap();
                let of = named(ids[1]);
                change(&mut sender, &[Edit::Set { of, to }]);
            }
        }
        let start = Command::StartStack {
            stack: 1,
            when: When::Now,
            at_once: false,
            level: u8::MAX,
        };
        sender.send(start).unwrap();
        let mut at = wakes.wake().unwrap();
        for (number, expected) in (1..).zip(expected) {
            let go = Command::GoToCue {
                stack: 1,
                cue: number,
            };
            sender.send(go).unwrap();
            for step in [20, 5_000] {
                engine.latest();
                at += Duration::from_millis(step);
                wakes.wake_at(at).unwrap();
            }
            let frame = engine.latest();
            let pixels = [1, 4, 7].map(|at| [at, at + 1].map(|at| frame.sent(1, at)));
            assert_eq!(pixels, *expected, "{case}: Cue {number}");
        }
    }
}
