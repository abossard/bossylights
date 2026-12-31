//! The patch on the real tick thread: the front compiles the writers and swaps them in,
//! the frame carries the lights. A light that stays patched keeps its held values through
//! any change of the patch.

#![deny(warnings)]

mod mock;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

use cue_stacks::{Deed, Show};
use engine::Unsent;
use engine::{Begun, Engine, Sender};
use engine_core::room::{
    Look, PlaceAct, RoomAxis, RoomEdit, RoomSide, StripAct, StripStart, Surface, ThingEdit,
    ThingKind,
};
use engine_core::{
    ChannelNumbers, ChannelRuns, Color, Command, Control, ControlValue, Controls, FixtureOption,
    Member, Members, PaletteKind, Position, Press, Property, Rate, Refusal, Rgb, Setting, Target,
    Text, UniverseSet, Universes, Value, When,
};
use engine_core::{OtherEnd, PatchCommand, Pixels, Real};
use fixture_library::Fixture;
use mock::Heard;
use rig::Patch;
use show::{Add, Edit, Fields, Kind, New, Of, Ref, Row, Source, Values, What};
use std::num::NonZeroU8;
use std::sync::Arc;
use std::time::Duration;

/// The test definition of a Generic RGB, read when the test is built.
const GENERIC_RGB: &[u8] =
    include_bytes!("../../fixture-library/tests/definitions/Generic-Generic-RGB.qxf");

/// A Shehds LED Spot 100W: a colour wheel without black.
const SHEHDS: &[u8] =
    include_bytes!("../../fixture-library/tests/definitions/Shehds-LED-Spot-100W.qxf");

/// A Chauvet GigBAR 2: LEDs and lasers in one fixture.
const GIG_BAR: &[u8] = include_bytes!("../../../fixtures/qlcplus/Chauvet/Chauvet-GigBAR-2.qxf");
/// Cameo FLAT PRO 7: red, green, blue, white and amber, and no dimmer.
const FLAT_PRO: &[u8] = include_bytes!("../../../fixtures/qlcplus/Cameo/Cameo-FLAT-PRO-7.qxf");
/// The channel of its amber LED.
const AMBER_CHANNEL: u16 = 5;

/// American DJ COB Cannon Wash DW: its mode 2 Channel is a cold and a warm white LED.
const COB_CANNON: &[u8] =
    include_bytes!("../../../fixtures/qlcplus/American_DJ/American-DJ-COB-Cannon-Wash-DW.qxf");

/// The control of the line Amber.
fn amber() -> Control {
    Control::new(10).unwrap()
}

fn library() -> Vec<Fixture> {
    vec![
        fixture_library::parse("Generic-Generic-RGB.qxf", GENERIC_RGB).expect("it reads"),
        fixture_library::parse("Shehds-LED-Spot-100W.qxf", SHEHDS).expect("it reads"),
        fixture_library::parse("Chauvet-GigBAR-2.qxf", GIG_BAR).expect("it reads"),
        fixture_library::parse("Cameo-FLAT-PRO-7.qxf", FLAT_PRO).expect("it reads"),
        fixture_library::parse("American-DJ-COB-Cannon-Wash-DW.qxf", COB_CANNON).expect("it reads"),
    ]
}

fn text(text: &str) -> Text {
    Text::new(text).unwrap()
}

fn at(universe: u16, address: u16) -> ChannelNumbers {
    ChannelNumbers { universe, address }
}

/// A Generic RGB in its mode RGB: red, green, blue, no dimmer.
fn par(name: &str, universe: u16, address: u16) -> Command {
    par_in("RGB", name, universe, address)
}

/// A Generic RGB in `mode`.
fn par_in(mode: &str, name: &str, universe: u16, address: u16) -> Command {
    Command::Patch {
        name: text(name),
        maker: text("Generic"),
        model: text("Generic RGB"),
        mode: text(mode),
        at: at(universe, address),
    }
}

fn red(fixture: u16) -> [Command; 2] {
    let target = Target::Fixture { fixture };
    [
        Command::SetIntensity {
            target: target.clone(),
            intensity: u16::MAX,
        },
        Command::SetColour {
            target,
            red: u16::MAX,
            green: 0,
            blue: 0,
        },
    ]
}

/// An engine with two universes and a mock output that takes both.
fn start() -> (Engine, Sender, Arc<Heard>) {
    let (engine, mut sender) = Engine::start(Universes::new(2).unwrap()).unwrap();
    let run = UniverseSet::run(1, 2);
    let heard = mock::attach(&mut sender, engine.universes(), 1, run, Rate::Sixty);
    heard.two_more_frames();
    (engine, sender, heard)
}

/// Sends `command` with the library: the fixture number for a patch.
fn send(sender: &mut Sender, command: Command) -> Result<Option<u16>, Refusal> {
    match sender.begin(command.clone(), &library())? {
        Begun::Queued
        | Begun::Kept
        | Begun::Started { .. }
        | Begun::Grabbed { .. }
        | Begun::Made(_)
        | Begun::Added(_)
        | Begun::Copied { .. }
        | Begun::Screen(_) => Ok(None),
        Begun::Patched { fixture } => Ok(Some(fixture)),
        Begun::Opening(_) => panic!("{command:?} opens nothing"),
    }
}

fn bytes(heard: &Heard, universe: u16, first: u16) -> [u8; 3] {
    [0, 1, 2].map(|offset| heard.level(universe, first + offset))
}

#[test]
fn a_patched_fixture_shows_its_light_and_keeps_it_through_any_change_of_the_patch() {
    let unpatch = |fixture| Command::Unpatch {
        fixtures: engine_core::Fixtures::new(&[fixture]),
    };
    let moved = |fixture, universe, address| Command::Move {
        fixtures: engine_core::Fixtures::new(&[fixture]),
        at: at(universe, address),
        in_line: false,
    };
    let rename = Command::Rename {
        fixtures: engine_core::Fixtures::new(&[2]),
        name: text("PAR 4, now left"),
    };
    // PAR 3 (1) at 1.37 and PAR 4 (2) at 1.50, PAR 4 red by the hand. Then a change, and where PAR 4 is: (change,
    // PAR 4's universe and address, its bytes there, bytes left at 1.50)
    let cases = [
        (vec![], (1, 50), [255, 0, 0], [255, 0, 0]),
        (vec![moved(2, 2, 100)], (2, 100), [255, 0, 0], [0, 0, 0]),
        (vec![moved(1, 2, 1)], (1, 50), [255, 0, 0], [255, 0, 0]),
        (vec![unpatch(1)], (1, 50), [255, 0, 0], [255, 0, 0]),
        (
            vec![unpatch(1), par("PAR 5", 1, 1)],
            (1, 50),
            [255, 0, 0],
            [255, 0, 0],
        ),
        (vec![rename], (1, 50), [255, 0, 0], [255, 0, 0]),
        // unpatched: its writers and its held values go; patched again, it is dark
        (vec![unpatch(2)], (1, 50), [0, 0, 0], [0, 0, 0]),
        (
            vec![unpatch(2), par("PAR 4", 1, 50)],
            (1, 50),
            [0, 0, 0],
            [0, 0, 0],
        ),
    ];
    for (change, (universe, address), there, left) in &cases {
        let (mut engine, mut sender, heard) = start();
        assert_eq!(send(&mut sender, par("PAR 3", 1, 37)), Ok(Some(1)));
        assert_eq!(send(&mut sender, par("PAR 4", 1, 50)), Ok(Some(2)));
        for command in red(2) {
            assert_eq!(send(&mut sender, command), Ok(None));
        }
        for command in change {
            assert!(send(&mut sender, command.clone()).is_ok(), "{command:?}");
        }
        heard.took_everything_sent(&mut engine, &sender);
        let case = format!("{change:?}");
        assert_eq!(bytes(&heard, *universe, *address), *there, "{case}");
        assert_eq!(bytes(&heard, 1, 50), *left, "{case} at 1.50");
        assert_eq!(bytes(&heard, 1, 37), [0, 0, 0], "{case}: PAR 3 is dark");
        // PAR 3 holds nothing (a free entry): moved to 2.1, nothing shows there either
        assert_eq!(bytes(&heard, 2, 1), [0, 0, 0], "{case}: nothing at 2.1");
    }
}

#[test]
fn a_patch_the_front_refuses_changes_nothing() {
    let (mut engine, mut sender, heard) = start();
    assert_eq!(send(&mut sender, par("PAR 3", 1, 37)), Ok(Some(1)));
    for command in red(1) {
        assert_eq!(send(&mut sender, command), Ok(None));
    }
    let before = sender.patch();
    // no library on `send`: a patch finds no fixture
    assert_eq!(
        sender.send(par("X", 1, 1)),
        Err(Unsent::Refused(Refusal::NoSuchFixture))
    );
    assert_eq!(
        send(&mut sender, par("X", 2, 511)),
        Err(Refusal::PastTheEnd { channels: 3 })
    );
    assert_eq!(
        send(
            &mut sender,
            Command::Unpatch {
                fixtures: engine_core::Fixtures::new(&[9])
            }
        ),
        Err(Refusal::NotPatched)
    );
    assert_eq!(sender.patch(), before);
    heard.took_everything_sent(&mut engine, &sender);
    assert_eq!(bytes(&heard, 1, 37), [255, 0, 0]);
}

/// A strip of one pixel at 2:1, made from the patch of `sender` outside the front, as a
/// show file brings it.
fn a_strip_from(sender: &Sender) -> Patch {
    let strip = PatchCommand::PatchStrip {
        name: text("Strip"),
        pixels: Pixels::try_from(1).unwrap(),
        color: Color::Rgb,
        at: at(2, 1),
    };
    sender.patch().update(strip, &[]).unwrap().0.unwrap()
}

/// Cue 1 on fixture 2 of another engine's patch: it names nothing in a patch of only
/// the strip (fixture 1).
fn show_of_another_patch() -> Show {
    let (_engine, mut other, _heard) = start();
    assert_eq!(send(&mut other, par("PAR 1", 1, 1)), Ok(Some(1)));
    assert_eq!(send(&mut other, par("PAR 2", 1, 4)), Ok(Some(2)));
    for command in red(2) {
        assert_eq!(send(&mut other, command), Ok(None));
    }
    assert_eq!(send(&mut other, Command::Record), Ok(None));
    Show::clone(&other.show())
}

#[derive(Clone, Copy, Debug)]
enum Front {
    AsItStarts,
    Patched,
    GrabbedThenUnpatched,
    OtherMixerSettings,
}

/// The rows of the open of a show file: a front not as it starts (a
/// fixture, Mixer settings other than the defaults) is refused `Stale`, a cue stack that names
/// nothing in the patch is refused as a rebind is (the cue stack that would no longer play),
/// and a refused open changes nothing. An unpatch lets its grabs go: nothing is left to
/// replace.
#[test]
fn an_open_takes_patch_and_show_whole_on_a_front_as_it_starts_or_changes_nothing() {
    // (case, the front before, cue stacks of another patch, answer, fixtures after)
    let cases = [
        ("as it starts", Front::AsItStarts, false, Ok(()), 1),
        (
            "a fixture patched",
            Front::Patched,
            false,
            Err(Refusal::Stale),
            1,
        ),
        (
            "a grab made, then its fixture unpatched",
            Front::GrabbedThenUnpatched,
            false,
            Ok(()),
            1,
        ),
        (
            "other Mixer settings",
            Front::OtherMixerSettings,
            false,
            Err(Refusal::Stale),
            0,
        ),
        (
            "as it starts, cue stacks of another patch",
            Front::AsItStarts,
            true,
            Err(Refusal::StackInUse { stack: 1 }),
            0,
        ),
    ];
    for (case, front, foreign, answer, fixtures) in cases {
        // made first: its engine is gone before this case's starts (one engine at a time)
        let brought = if foreign {
            show_of_another_patch()
        } else {
            Show::new()
        };
        let (_engine, mut sender, _heard) = start();
        match front {
            Front::AsItStarts => {}
            Front::Patched => assert_eq!(send(&mut sender, par("PAR", 1, 1)), Ok(Some(1))),
            Front::GrabbedThenUnpatched => {
                assert_eq!(send(&mut sender, par("PAR", 1, 1)), Ok(Some(1)));
                for command in red(1) {
                    assert_eq!(send(&mut sender, command), Ok(None), "{case}");
                }
                let unpatch = Command::Unpatch {
                    fixtures: engine_core::Fixtures::new(&[1]),
                };
                assert_eq!(send(&mut sender, unpatch), Ok(None), "{case}");
            }
            Front::OtherMixerSettings => {
                let set = Command::SetOtherEnd {
                    other_end: OtherEnd::Stay,
                };
                assert_eq!(send(&mut sender, set), Ok(None), "{case}");
            }
        }
        let (patch, show) = (sender.patch(), sender.show());
        let opened = sender.open(Vec::new(), a_strip_from(&sender), brought);
        assert_eq!(opened, answer.map_err(engine::Unsent::Refused), "{case}");
        if opened.is_err() {
            assert!(
                Arc::ptr_eq(&patch, &sender.patch()),
                "{case}: the patch changed"
            );
            assert!(
                Arc::ptr_eq(&show, &sender.show()),
                "{case}: the cue stacks changed"
            );
        }
        assert_eq!(sender.patch().fixtures().len(), fixtures, "{case}");
    }
}

/// What fixtures hold, and the release that fades it.
#[derive(Clone)]
struct Held {
    fixtures: Vec<Command>,
    values: Vec<Command>,
    release: Command,
    /// The first of the 3 channels of fixture 1 and fixture 2 that have the bytes `lit`.
    channels: [u16; 2],
    lit: [u8; 3],
}

/// Two fixtures of one type hold a value and go back to dark in a Fade of 2 s: the red of 2 PARs, by
/// the hand or from Channels, the 2 white LEDs of 2 lamps with no dimmer, or only the amber of 2
/// Flats that keep one white for both. One Intensity also fades the red of a Flat, which has no
/// dimmer, and the dimmer of a lamp, in each order of the patch. After 1 s one more event comes for
/// the second fixture. Only a release with no Fade of this value, a new value of it, or a fixture
/// that goes, stops its fade.
/// The fade of the first fixture goes on.
#[test]
fn a_value_in_the_fade_of_its_release_stops_only_at_an_event_for_its_own_light() {
    let release = |property, fade| {
        let (target, fade) = (
            Target::Fixture { fixture: 2 },
            Real::of(u16::MAX, fade).unwrap_or_default(),
        );
        match property {
            Some(property) => Command::ReleaseProperty {
                target,
                property,
                fade,
            },
            None => Command::Release {
                target: Some(target),
                fade,
            },
        }
    };
    let unpatch = Command::Unpatch {
        fixtures: engine_core::Fixtures::new(&[2]),
    };
    let moved = Command::Move {
        fixtures: engine_core::Fixtures::new(&[2]),
        at: at(1, 53),
        in_line: false,
    };
    let rename = Command::Rename {
        fixtures: engine_core::Fixtures::new(&[2]),
        name: text("PAR 4, now left"),
    };
    let colour = Some(Property::Colour);
    let intensity = Some(Property::Intensity);
    let all = Command::Release {
        target: None,
        fade: Real::of(u16::MAX, 2).unwrap(),
    };
    let pars = Held {
        fixtures: vec![par("PAR 3", 1, 37), par("PAR 4", 1, 50)],
        values: red(1).into_iter().chain(red(2)).collect(),
        release: all,
        channels: [37, 50],
        lit: [255, 0, 0],
    };
    let of_channels = Held {
        values: [1, 2]
            .map(|fixture| Command::SetChannels {
                target: Target::Fixture { fixture },
                channels: ChannelRuns::new(&[(1, 1)]),
                value: u8::MAX,
            })
            .to_vec(),
        ..pars.clone()
    };
    let patch = |maker, model, mode, name, address| Command::Patch {
        name: text(name),
        maker: text(maker),
        model: text(model),
        mode: text(mode),
        at: at(1, address),
    };
    let cob = |mode, name, address| patch("American DJ", "COB Cannon Wash DW", mode, name, address);
    let whites = Held {
        fixtures: vec![
            cob("2 Channel", "White 1", 37),
            cob("2 Channel", "White 2", 50),
        ],
        values: [1, 2].map(|fixture| red(fixture)[0].clone()).to_vec(),
        lit: [255, 255, 0],
        ..pars.clone()
    };
    let flat = |name, address| patch("Cameo", "FLAT PRO 7", "5 Channel RGBWA", name, address);
    let both = Target::Members {
        members: Members::new(&[1, 2].map(|fixture| Member::Fixture { fixture })),
    };
    let ambers = Held {
        fixtures: vec![flat("Flat 1", 37), flat("Flat 2", 50)],
        values: vec![
            Command::SetIntensity {
                target: both.clone(),
                intensity: u16::MAX,
            },
            Command::SetColour {
                target: both.clone(),
                red: u16::MAX,
                green: u16::MAX,
                blue: u16::MAX,
            },
            Command::SetProperty {
                target: both.clone(),
                value: Value::Control(ControlValue {
                    control: amber(),
                    setting: Setting::Amount(u16::MAX),
                }),
            },
        ],
        release: Command::ReleaseProperty {
            target: both,
            property: Property::Control(amber()),
            fade: Real::of(u16::MAX, 2).unwrap(),
        },
        channels: [37, 50].map(|first| first + AMBER_CHANNEL - 1),
        ..pars.clone()
    };
    let to = |intensity| Command::SetIntensity {
        target: Target::Fixture { fixture: 2 },
        intensity,
    };
    let half = to(u16::MAX / 2);
    // one Intensity for Flats and a lamp that has its dimmer at channel 3, over a red cue at 0%
    let of_group = |fixtures: Vec<Command>, channels| {
        let numbers: Vec<u16> = (1..).take(fixtures.len()).collect();
        let group = Target::Members {
            members: Members::new(
                &(numbers.iter())
                    .map(|fixture| Member::Fixture { fixture: *fixture })
                    .collect::<Vec<_>>(),
            ),
        };
        let level = |intensity| Command::SetIntensity {
            target: group.clone(),
            intensity,
        };
        Held {
            values: (numbers.iter().map(|fixture| red(*fixture)[1].clone()))
                .chain([level(0), Command::Record, level(u16::MAX)])
                .collect(),
            release: Command::ReleaseProperty {
                target: group,
                property: Property::Intensity,
                fade: Real::of(u16::MAX, 2).unwrap(),
            },
            fixtures,
            channels,
            lit: [255, 0, 0],
        }
    };
    let lamp = |address| cob("3 Channel", "Lamp", address);
    let lamp_last = of_group(
        vec![flat("Flat 1", 37), flat("Flat 2", 50), lamp(60)],
        [37, 50],
    );
    let lamp_first = of_group(vec![lamp(37), flat("Flat 2", 50)], [39, 50]);
    // what fades, the events of the fade, and whether the fade of the second fixture goes on
    let of_pars = [
        (vec![], true),
        (vec![release(colour, 5)], true),
        (vec![rename], true),
        (vec![par("PAR 5", 1, 1)], true),
        (vec![release(colour, 0)], false),
        (vec![release(None, 0)], false),
        (vec![moved], false),
        (vec![unpatch.clone(), par("PAR 4", 1, 50)], false),
        (vec![unpatch, par_in("BGR", "PAR 4", 1, 50)], false),
    ];
    let cases = (of_pars.into_iter())
        .map(|(events, goes_on)| ("the red", &pars, events, goes_on))
        .chain([
            ("Channels", &of_channels, vec![], true),
            ("Channels", &of_channels, vec![release(None, 5)], true),
            ("Channels", &of_channels, vec![release(None, 0)], false),
            ("the whites", &whites, vec![release(intensity, 5)], true),
            ("the whites", &whites, vec![release(intensity, 0)], false),
            ("the whites", &whites, vec![release(colour, 0)], true),
            ("the amber", &ambers, vec![], true),
            ("the amber", &ambers, vec![half], true),
            ("the amber", &ambers, vec![red(2)[1].clone()], false),
            ("the lamp first", &lamp_first, vec![to(0)], false),
            ("the lamp last", &lamp_last, vec![], true),
            ("the lamp last", &lamp_last, vec![to(0)], false),
        ]);
    for (what, held, events, goes_on) in cases {
        let case = format!("{what}: {events:?}");
        let (mut desk, mut sender) = mock::single_output(Universes::new(2).unwrap());
        for command in &held.fixtures {
            assert!(send(&mut sender, command.clone()).is_ok(), "{case}");
        }
        for command in &held.values {
            assert_eq!(send(&mut sender, command.clone()), Ok(None), "{case}");
        }
        let before = desk.step(&sender);
        let lit = held.channels.map(|channel| bytes(before.dmx, 1, channel));
        assert_eq!(lit, [held.lit; 2], "{case}: held");
        let begun = before.picture.now();
        assert_eq!(send(&mut sender, held.release.clone()), Ok(None), "{case}");
        desk.step(&sender);
        let mut shown = |ms, events: &[Command], sender: &mut Sender| {
            desk.time_to(begun + Duration::from_millis(ms));
            for event in events {
                assert!(send(sender, event.clone()).is_ok(), "{case}: {event:?}");
            }
            let frame = desk.step(sender);
            held.channels.map(|address| bytes(frame.dmx, 1, address))
        };
        let [first, second] = shown(1000, &[], &mut sender);
        assert_eq!(first, second, "{case}: both fades are the same");
        assert!(
            (100..156).contains(&first[0]),
            "{case}: in the fade: {first:?}"
        );
        for (ms, now) in [(1100, &events[..]), (1300, &[])] {
            let [first, second] = shown(ms, now, &mut sender);
            assert!(
                first[0] > 60,
                "{case}: the first one fades at {ms} ms: {first:?}"
            );
            let kept = if goes_on { first } else { [0; 3] };
            assert_eq!(second, kept, "{case}: at {ms} ms");
        }
    }
}

/// PAR 4 holds the palette Warm, and PAR 3 holds the same red by the hand. Then Warm gets a new
/// value: a light that holds Warm shows it, and each other light stays as it is. Record keeps the
/// light. Warm has an amber, and a PAR has no amber LED: it holds Warm, also at the start of a take.
#[test]
fn a_new_value_of_a_palette_goes_to_each_light_that_holds_the_palette() {
    let warm = text("Warm");
    let mut parts = Controls::NONE;
    parts.set(amber(), Some(Setting::Amount(u16::MAX)));
    let store = |red, green| Command::StoreColourPalette {
        name: warm,
        colour: Rgb {
            red,
            green,
            blue: 0,
        },
        parts,
    };
    let par_4 = Target::Fixture { fixture: 2 };
    let now = Real::default();
    let green = Command::SetColour {
        target: par_4.clone(),
        red: 0,
        green: u16::MAX,
        blue: 0,
    };
    let release = Command::Release {
        target: Some(par_4.clone()),
        fade: now,
    };
    let gone = Command::RemovePalette {
        kind: PaletteKind::Colour,
        name: warm,
    };
    // what comes after the palette on PAR 4, and PAR 4 after the new value and after Record
    let cases = [
        (vec![], [0, 255, 0]),
        (vec![green, store(u16::MAX, 0)], [0, 255, 0]),
        (vec![release], [0; 3]),
        (vec![gone], [255, 0, 0]),
    ];
    for (between, expected) in cases {
        let case = format!("{between:?}");
        let (mut engine, mut sender, heard) = start();
        for command in [par("PAR 3", 1, 37), par("PAR 4", 1, 50)] {
            assert!(send(&mut sender, command).is_ok(), "{case}");
        }
        let [full, _] = red(2);
        let apply = Command::ApplyPalette {
            target: par_4.clone(),
            palette: warm,
            fade: now,
        };
        for command in red(1).into_iter().chain([full, store(u16::MAX, 0), apply]) {
            assert_eq!(
                send(&mut sender, command.clone()),
                Ok(None),
                "{case}: {command:?}"
            );
        }
        heard.took_everything_sent(&mut engine, &sender);
        assert_eq!(bytes(&heard, 1, 50), [255, 0, 0], "{case}: the palette");
        let held = Deed::Palette {
            kind: PaletteKind::Colour,
            palette: warm,
            target: Target::Members {
                members: Members::new(&[Member::Fixture { fixture: 2 }]),
            },
            fade: Duration::ZERO,
        };
        assert!(
            sender.programmer().contains(&held),
            "{case}: a take starts with the palette"
        );
        for command in between.into_iter().chain([store(0, u16::MAX)]) {
            assert_eq!(
                send(&mut sender, command.clone()),
                Ok(None),
                "{case}: {command:?}"
            );
        }
        for when in ["after the new value", "after Record"] {
            heard.took_everything_sent(&mut engine, &sender);
            assert_eq!(bytes(&heard, 1, 50), expected, "{case}: {when}");
            assert_eq!(bytes(&heard, 1, 37), [255, 0, 0], "{case}: PAR 3 {when}");
            if when == "after the new value" {
                assert_eq!(send(&mut sender, Command::Record), Ok(None), "{case}");
            }
        }
    }
}

/// The commands of 1 way to a cue, and the changes of the show after them, with the id of the recorded cue.
type Way<'a> = (&'a [Command], &'a dyn Fn(u32) -> Vec<Edit>);

/// A cue with rows that link the palettes of the patch and set a control sends what the recorded cue sends, also
/// after the palettes get new values and after they go. The rows do so in a new cue and given to a recorded cue
/// with other values, and so does Add of the palettes into such a cue.
#[test]
fn rows_that_link_a_palette_send_what_the_recorded_cue_sends() {
    let (warm, side) = (text("Warm"), text("Side"));
    let [spot, flat] = [1, 2].map(|fixture| Target::Fixture { fixture });
    let mut parts = Controls::NONE;
    parts.set(amber(), Some(Setting::Amount(u16::MAX)));
    let strobe = Control::new(25).unwrap();
    let setting = Setting::In {
        step: NonZeroU8::new(2).unwrap(),
        amount: 128,
    };
    let fade = Real::default();
    let full = Real::of(u16::MAX, 100).unwrap();
    let members = Members::new(&[Member::Fixture { fixture: 1 }]);
    let store = |red, green, pan| {
        [
            Command::StoreColourPalette {
                name: warm,
                colour: Rgb {
                    red,
                    green,
                    blue: 0,
                },
                parts,
            },
            Command::SetProperty {
                target: spot.clone(),
                value: Value::Position(Position { pan, tilt: 0x4000 }),
            },
            Command::SetPositionPalette {
                name: side,
                members: members.clone(),
                group: None,
                look: None,
            },
            Command::Release { target: None, fade },
        ]
    };
    let gone = [(PaletteKind::Colour, warm), (PaletteKind::Position, side)]
        .map(|(kind, name)| Command::RemovePalette { kind, name });
    let recorded = [
        Command::ApplyPalette {
            target: flat.clone(),
            palette: warm,
            fade,
        },
        Command::ApplyPositionPalette {
            target: spot.clone(),
            palette: side,
            fade,
        },
        Command::SetIntensity {
            target: spot.clone(),
            intensity: u16::MAX,
        },
        Command::SetIntensity {
            target: flat.clone(),
            intensity: u16::MAX,
        },
        Command::SetProperty {
            target: spot.clone(),
            value: Value::Control(ControlValue {
                control: strobe,
                setting,
            }),
        },
        Command::Record,
        Command::ReleaseAll,
    ];
    let other = [
        Command::SetColour {
            target: flat.clone(),
            red: 0,
            green: 0,
            blue: u16::MAX,
        },
        Command::SetProperty {
            target: flat.clone(),
            value: Value::Control(ControlValue {
                control: amber(),
                setting: Setting::Amount(0x4000),
            }),
        },
        Command::SetIntensity {
            target: spot.clone(),
            intensity: 0x4000,
        },
        Command::SetProperty {
            target: spot.clone(),
            value: Value::Control(ControlValue {
                control: strobe,
                setting,
            }),
        },
        Command::Record,
        Command::ReleaseAll,
    ];
    let row = |ids: &[u32], what| Row {
        on: ids.iter().map(|id| Ref::new(Kind::Fixture, *id)).collect(),
        what,
        to: None,
    };
    let linked = |kind| What::PatchPalette { kind, number: 1 };
    let intensity = What::Amount {
        of: Of::Intensity,
        at: full,
    };
    let values = Values {
        rows: vec![
            row(&[2], linked(PaletteKind::Colour)),
            row(&[1], linked(PaletteKind::Position)),
            row(&[1, 2], intensity),
            row(
                &[1],
                What::Setting {
                    of: Of::Control(strobe),
                    setting,
                },
            ),
        ],
        fx: Vec::new(),
    };
    let cue = (Fields::one("stack", 1).unwrap())
        .and("values", &values)
        .unwrap();
    let rows = [
        New::Stack(Fields::one("name", "Rows").unwrap()),
        New::Cue(cue),
    ];

    let put = |_| {
        ((1..).zip(rows.clone()))
            .map(|(new, is)| Edit::Put { new, is })
            .collect::<Vec<_>>()
    };
    let give = |cue| {
        let (to, values) = (Ref::cue(cue).into(), values.clone());
        vec![Edit::Do(show::Deed::Give { to, values })]
    };
    let add = |cue| {
        [(Source::Colour(1), 2), (Source::Position(1), 1)]
            .map(|(what, fixture)| {
                Edit::Do(show::Deed::Add(Add {
                    what,
                    name: text("Cue"),
                    on: None,
                    fixtures: vec![fixture],
                    page: None,
                    cell: None,
                    into: Some(cue),
                }))
            })
            .into()
    };
    let ways: [Way; 4] = [
        (&recorded, &|_| Vec::new()),
        (&[], &put),
        (&other, &give),
        (&other, &add),
    ];
    // what goes out with the palettes, with their new values and without them
    let [old, put, given, added] = ways.map(|(commands, edits)| {
        let (mut engine, mut sender, heard) = start();
        let fixtures = [
            ("Shehds", "LED Spot 100W", "14 Channel", "Spot", 1),
            ("Cameo", "FLAT PRO 7", "5 Channel RGBWA", "Flat", 37),
        ];
        let patch = fixtures.map(|(maker, model, mode, name, address)| Command::Patch {
            name: text(name),
            maker: text(maker),
            model: text(model),
            mode: text(mode),
            at: at(1, address),
        });
        for command in patch.into_iter().chain(store(u16::MAX, 0, 0x2000)) {
            assert!(send(&mut sender, command.clone()).is_ok(), "{command:?}");
        }
        for command in commands {
            assert_eq!(send(&mut sender, command.clone()), Ok(None), "{command:?}");
        }
        let recorded = sender
            .show()
            .things()
            .cues(1)
            .next()
            .map_or(0, |(id, _)| id);
        let edits = edits(recorded);
        if !edits.is_empty() {
            let prepared = sender.base().prepare_change(&edits, Ok).unwrap();
            sender.admit(prepared).unwrap();
            let show = sender.show();
            let (_, cue) = show.things().cues(1).next().unwrap();
            let lines = rig::contents::contents(show.things(), cue, &sender.patch());
            let lines = format!("{lines:?}");
            for name in [warm, side] {
                let line = format!("palette: Some({:?})", name.as_str());
                assert!(lines.contains(&line), "{name:?}: {lines}");
            }
        }
        let start = Command::StartStack {
            stack: 1,
            when: When::Now,
            at_once: true,
            level: u8::MAX,
        };
        assert_eq!(send(&mut sender, start), Ok(None));
        [
            Vec::new(),
            Vec::from(store(0, u16::MAX, 0x6000)),
            Vec::from(gone.clone()),
        ]
        .map(|changes| {
            for command in changes {
                assert_eq!(send(&mut sender, command.clone()), Ok(None), "{command:?}");
            }
            heard.took_everything_sent(&mut engine, &sender);
            [1, 4, 7, 10, 13, 37, 40].map(|channel| bytes(&heard, 1, channel))
        })
    });
    assert_eq!(put, old, "a new cue with the rows");
    assert_eq!(given, old, "the rows given to a recorded cue");
    // the cue has an intensity for the Spot, and Add keeps it: the dimmer is the first channel
    let dimmed = old.map(|mut state| {
        state[0][0] = 0x40;
        state
    });
    assert_eq!(added, dimmed, "the palettes added into a recorded cue");
    let [first, changed, without] = old;
    assert_ne!(changed, first, "the palettes have new values");
    assert_eq!(without, changed, "the palettes are gone");
}

/// Spot 1 and Spot 2 hold the position palette Side, each at its own position. Then Side changes: a
/// light that Side still has goes to its new position, and a light that Side has no more stays where
/// it is. Record keeps both.
#[test]
fn a_new_value_of_a_position_palette_goes_to_each_light_that_holds_the_palette() {
    // The coarse bytes of pan and tilt. The fine bytes are in the middle, so no conversion to degrees moves a coarse byte.
    const FIRST: [u8; 2] = [0x20, 0x30];
    const SECOND: [u8; 2] = [0x50, 0x60];
    const NEW: [u8; 2] = [0xa0, 0xb0];
    let now = Real::default();
    let side = text("Side");
    let spot = |fixture| Target::Fixture { fixture };
    let place = |fixture, [pan, tilt]: [u8; 2]| Command::SetProperty {
        target: spot(fixture),
        value: Value::Position(Position {
            pan: u16::from_be_bytes([pan, 0x80]),
            tilt: u16::from_be_bytes([tilt, 0x80]),
        }),
    };
    let members = |fixtures: &[u16]| {
        let members: Vec<_> = (fixtures.iter())
            .map(|fixture| Member::Fixture { fixture: *fixture })
            .collect();
        Members::new(&members)
    };
    let store_look = |fixtures: &[u16], look| Command::SetPositionPalette {
        name: side,
        members: members(fixtures),
        group: None,
        look,
    };
    let store = |fixtures: &[u16]| store_look(fixtures, None);
    let apply = |fixture| Command::ApplyPositionPalette {
        target: spot(fixture),
        palette: side,
        fade: now,
    };
    let stand = |x| Command::Place {
        members: members(&[1]),
        act: PlaceAct::On {
            on: Surface::Floor,
            at: Some([x, 0, 0]),
        },
    };
    // Spot 1 turns 440 mm over the floor. From the middle it looks to the viewer at this height: pan 0 of 540 degrees and tilt 90 of 200 degrees.
    let ahead = Look {
        at: [0, 440, 1000],
        to: None,
    };
    let looks_ahead = Command::SetProperty {
        target: spot(1),
        value: Value::Position(Position {
            pan: 0x8000,
            tilt: 0xf332,
        }),
    };
    let moved_after_store = |also: &[Command]| {
        let before = [stand(0), looks_ahead.clone()];
        let after = [store_look(&[1], Some(ahead)), apply(1), stand(1000)];
        [&before[..], also, &after[..]].concat()
    };
    let only_spot_1 = [place(1, NEW), store(&[1])];
    // what changes Side, and where Spot 1 and Spot 2 are after it and after Record
    let cases = [
        ("Side has only Spot 1", only_spot_1.to_vec(), [NEW, SECOND]),
        (
            "Undo gives Side its first positions",
            [&only_spot_1[..], &[apply(1), Command::Undo]].concat(),
            [FIRST, SECOND],
        ),
        (
            "Spot 1 moves 1 m and looks at the same place, with pan -45 degrees",
            moved_after_store(&[]),
            [[0x6a, 0xf3], SECOND],
        ),
        (
            "Undo of the move gives Spot 1 its first aim",
            [&moved_after_store(&[])[..], &[Command::Undo]].concat(),
            [[0x80, 0xf3], SECOND],
        ),
        (
            "Spot 1 looks at another place when Side is stored",
            moved_after_store(&[place(1, NEW)]),
            [NEW, SECOND],
        ),
    ];
    for (case, changes, expected) in cases {
        let (mut engine, mut sender, heard) = start();
        for (name, address) in [("Spot 1", 1), ("Spot 2", 21)] {
            let patch = Command::Patch {
                name: text(name),
                maker: text("Shehds"),
                model: text("LED Spot 100W"),
                mode: text("14 Channel"),
                at: at(1, address),
            };
            assert!(send(&mut sender, patch).is_ok(), "{case}");
        }
        // pan is channel 3 of the mode, and tilt channel 4
        let places = || [3, 23].map(|pan| [pan, pan + 1].map(|channel| heard.level(1, channel)));
        let held = [
            place(1, FIRST),
            place(2, SECOND),
            store(&[1, 2]),
            apply(1),
            apply(2),
        ];
        for (step, commands, shown) in [
            ("the palette", &held[..], [FIRST, SECOND]),
            ("after the change", &changes, expected),
            ("after Record", &[Command::Record], expected),
        ] {
            for command in commands {
                assert_eq!(
                    send(&mut sender, command.clone()),
                    Ok(None),
                    "{case}: {command:?}"
                );
            }
            heard.took_everything_sent(&mut engine, &sender);
            assert_eq!(places(), shown, "{case}: {step}");
        }
    }
}

/// A place in the room of the Visualizer, the form of a strip (STRIPS) and an edit of the room are
/// no light (VISUALIZER-ROOM): the act, the same act again, one that is refused and `Undo` queue no
/// command for the tick, and the light stays. It is so while Blackout is on too, with a fixture with a laser that is excluded from
/// Blackout: its LED and its UV, which the programmer holds, stay on, and its laser stays off
/// (LASER-BLACKOUT, ALL-FADERS).
#[test]
fn a_place_an_edit_of_the_room_and_their_undo_queue_nothing_for_the_output() {
    let (_engine, mut sender, heard) = start();
    assert_eq!(send(&mut sender, par("PAR", 1, 1)), Ok(Some(1)));
    for command in red(1) {
        assert_eq!(send(&mut sender, command), Ok(None));
    }
    let gig_bar = Command::Patch {
        name: text("GigBAR"),
        maker: text("Chauvet"),
        model: text("GigBAR 2"),
        mode: text("11-channel"),
        at: at(1, 10),
    };
    assert_eq!(send(&mut sender, gig_bar), Ok(Some(2)));
    let strip = Command::PatchStrip {
        name: text("Strip"),
        pixels: Pixels::try_from(3).unwrap(),
        color: Color::Rgb,
        at: at(1, 30),
    };
    assert_eq!(send(&mut sender, strip), Ok(Some(3)));
    let uv = Command::SetProperty {
        target: Target::Fixture { fixture: 2 },
        value: Value::Control(ControlValue {
            control: Control::new(14).unwrap(),
            setting: Setting::Amount(u16::MAX),
        }),
    };
    // Channel 1 is the red of its LEDs, channel 4 is their UV, and channel 7 is its red laser.
    for command in [
        Command::SetChannels {
            target: Target::Fixture { fixture: 2 },
            channels: ChannelRuns::new(&[(1, 1), (7, 7)]),
            value: 30,
        },
        Command::SetOption {
            fixtures: engine_core::Fixtures::new(&[2]),
            option: FixtureOption::ExcludeBlackout(true),
        },
        uv,
    ] {
        assert_eq!(send(&mut sender, command), Ok(None));
    }
    let lights = |heard: &Heard| {
        heard.two_more_frames();
        [1, 10, 13, 16].map(|address| heard.level(1, address))
    };
    assert_eq!(lights(&heard), [255, 30, 255, 30]);
    let place = |fixture, mm| Command::Place {
        members: Members::new(&[Member::Fixture { fixture }]),
        act: PlaceAct::To {
            axis: RoomAxis::X,
            mm,
        },
    };
    let form = |fixture, act| Command::ShapeStrip {
        members: Members::new(&[Member::Fixture { fixture }]),
        act,
    };
    let length = |fixture, mm| form(fixture, StripAct::Length(mm));
    let side = |to| {
        Command::EditRoom(RoomEdit::Side {
            side: RoomSide::Front,
            to,
        })
    };
    let put = |thing| {
        Command::EditRoom(RoomEdit::Put {
            thing,
            to: ThingEdit::At([1400, -2300]),
        })
    };
    for (on, lit) in [(false, [255, 30, 255, 30]), (true, [0, 30, 255, 0])] {
        let press = Press::Flash;
        assert_eq!(send(&mut sender, Command::Blackout { on, press }), Ok(None));
        assert_eq!(lights(&heard), lit, "Blackout {on}");
        let sent = sender.sent();
        for (case, command, taken) in [
            ("a place", place(1, 1500), true),
            ("the same place again", place(1, 1500), true),
            ("outside the limits", place(1, 100_001), false),
            ("no such fixture", place(9, 1500), false),
            ("Undo", Command::Undo, true),
            ("a length", length(3, 5000), true),
            ("the same length again", length(3, 5000), true),
            ("a length outside the limits", length(3, 100_001), false),
            ("a length of no strip", length(1, 5000), false),
            ("the segments", form(3, StripAct::Segments(2)), true),
            ("no segments", form(3, StripAct::Segments(0)), false),
            (
                "from the right",
                form(3, StripAct::Start(StripStart::Right)),
                true,
            ),
            ("the general form", form(3, StripAct::General), true),
            ("Undo of the general form", Command::Undo, true),
            ("the haze", Command::EditRoom(RoomEdit::Haze(60)), true),
            (
                "too much haze",
                Command::EditRoom(RoomEdit::Haze(101)),
                false,
            ),
            (
                "the height",
                Command::EditRoom(RoomEdit::Height(2600)),
                true,
            ),
            ("a side", side(5500), true),
            ("a side too far", side(100_001), false),
            (
                "a booth",
                Command::EditRoom(RoomEdit::Add(ThingKind::Booth)),
                true,
            ),
            ("its place", put(1), true),
            ("no such booth", put(9), false),
            (
                "no booth",
                Command::EditRoom(RoomEdit::Remove { thing: 1 }),
                true,
            ),
            ("Undo of it", Command::Undo, true),
        ] {
            assert_eq!(
                send(&mut sender, command).is_ok(),
                taken,
                "{case}, with Blackout {on}"
            );
            assert_eq!(
                sender.sent(),
                sent,
                "{case}, with Blackout {on}, queues nothing"
            );
        }
        assert_eq!(lights(&heard), lit, "with Blackout {on}");
    }
}
