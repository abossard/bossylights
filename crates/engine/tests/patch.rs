//! The patch on the real tick thread: the front compiles the writers and swaps them in,
//! the frame carries the lights. A light that stays patched keeps its held values through
//! any change of the patch.

#![deny(warnings)]

mod mock;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

use engine::Unsent;
use engine::{Begun, Engine, Sender};
use engine_core::room::{PlaceAct, RoomAxis, RoomEdit, RoomSide, ThingEdit, ThingKind};
use engine_core::{
    ChannelNumbers, ChannelRuns, Color, Command, FixtureOption, GrabId, Member, MemberList,
    Members, Press, Property, Rate, Refusal, Rgb, RunNumbers, Target, Text, Universes, Value,
};
use engine_core::{OtherEnd, PatchCommand, Pixels, Real};
use fixture_library::Fixture;
use looks::Looks;
use mock::Heard;
use rig::Patch;
use std::sync::Arc;

/// The test definition of a Generic RGB, read when the test is built.
const GENERIC_RGB: &[u8] =
    include_bytes!("../../fixture-library/tests/definitions/Generic-Generic-RGB.qxf");

/// A Shehds LED Spot 100W: a colour wheel without black.
const SHEHDS: &[u8] =
    include_bytes!("../../fixture-library/tests/definitions/Shehds-LED-Spot-100W.qxf");

/// A Chauvet GigBAR 2: LEDs and lasers in one fixture.
const GIG_BAR: &[u8] = include_bytes!("../../../fixtures/qlcplus/Chauvet/Chauvet-GigBAR-2.qxf");

fn library() -> Vec<Fixture> {
    vec![
        fixture_library::parse("Generic-Generic-RGB.qxf", GENERIC_RGB).expect("it reads"),
        fixture_library::parse("Shehds-LED-Spot-100W.qxf", SHEHDS).expect("it reads"),
        fixture_library::parse("Chauvet-GigBAR-2.qxf", GIG_BAR).expect("it reads"),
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
    Command::Patch {
        name: text(name),
        maker: text("Generic"),
        model: text("Generic RGB"),
        mode: text("RGB"),
        at: at(universe, address),
    }
}

fn red(fixture: u16) -> [Command; 2] {
    let target = Target::Fixture { fixture };
    [
        Command::SetIntensity {
            target,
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
    let run = RunNumbers { first: 1, count: 2 };
    let heard = mock::attach(&mut sender, engine.universes(), 1, run, Rate::Sixty);
    heard.two_more_frames();
    (engine, sender, heard)
}

/// Sends `command` with the library: the fixture number for a patch.
fn send(sender: &mut Sender, command: Command) -> Result<Option<u16>, Refusal> {
    match sender.begin(command, &library())? {
        Begun::Queued | Begun::Started { .. } | Begun::Grabbed { .. } | Begun::Layout(_) => {
            Ok(None)
        }
        Begun::Patched { fixture } => Ok(Some(fixture)),
        Begun::Opening(_) => panic!("{command:?} opens nothing"),
    }
}

fn bytes(heard: &Heard, universe: u16, first: u16) -> [u8; 3] {
    [0, 1, 2].map(|offset| heard.level(universe, first + offset))
}

#[test]
fn a_patched_fixture_shows_its_light_and_keeps_it_through_any_change_of_the_patch() {
    let unpatch = |fixture| Command::Unpatch { fixture };
    let moved = |fixture, universe, address| Command::Move {
        fixture,
        at: at(universe, address),
    };
    let rename = Command::Rename {
        fixture: 2,
        name: text("PAR 4, now left"),
    };
    // PAR 3 (1) at 1.37 and PAR 4 (2) at 1.50, PAR 4 red by grabs that are live, or ended
    // and kept (the grab book's Kept row). Then a change, and where PAR 4 is: (change,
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
    for ((change, (universe, address), there, left), kept) in
        cases.iter().flat_map(|case| [(case, false), (case, true)])
    {
        let (mut engine, mut sender, heard) = start();
        assert_eq!(send(&mut sender, par("PAR 3", 1, 37)), Ok(Some(1)));
        assert_eq!(send(&mut sender, par("PAR 4", 1, 50)), Ok(Some(2)));
        for command in red(2) {
            let Ok(Begun::Grabbed { grab }) = sender.begin(command, &library()) else {
                panic!("{command:?} grabs");
            };
            if kept {
                assert_eq!(send(&mut sender, Command::EndGrab { grab }), Ok(None));
            }
        }
        for command in change {
            assert!(send(&mut sender, *command).is_ok(), "{command:?}");
        }
        heard.took_everything_sent(&mut engine, &sender);
        let case = format!("{change:?}, kept {kept}");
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
        send(&mut sender, Command::Unpatch { fixture: 9 }),
        Err(Refusal::NotPatched)
    );
    assert_eq!(sender.patch(), before);
    heard.took_everything_sent(&mut engine, &sender);
    assert_eq!(bytes(&heard, 1, 37), [255, 0, 0]);
}

#[test]
fn applying_a_show_file_limit_keeps_the_patch_and_refuses_an_oversize_edit() {
    let (_engine, mut sender, _heard) = start();
    assert_eq!(send(&mut sender, par("Keep", 1, 1)), Ok(Some(1)));
    let before = sender.patch();
    let queued = sender.sent();

    // A one-byte file with one byte per fixture can still hold the original patch.
    sender.keep_show_in(rig::Limit {
        most: 1,
        fits: |patch, _| patch.fixtures().len() <= 1,
        encode: |_, _, _| None,
    });
    assert_eq!(sender.patch().fixtures(), before.fixtures());
    assert_eq!(
        send(&mut sender, par("Too many", 1, 4)),
        Err(Refusal::ShowFileFull { most: 1 })
    );
    assert_eq!(sender.patch().fixtures(), before.fixtures());
    assert_eq!(sender.sent(), queued);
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
fn looks_of_another_patch() -> Looks {
    let (_engine, mut other, _heard) = start();
    assert_eq!(send(&mut other, par("PAR 1", 1, 1)), Ok(Some(1)));
    assert_eq!(send(&mut other, par("PAR 2", 1, 4)), Ok(Some(2)));
    for command in red(2) {
        assert_eq!(send(&mut other, command), Ok(None));
    }
    assert_eq!(send(&mut other, Command::Record), Ok(None));
    Looks::clone(&other.looks())
}

#[derive(Clone, Copy, Debug)]
enum Front {
    AsItStarts,
    Patched,
    GrabbedThenUnpatched,
    OtherMixerSettings,
}

/// The rows of the open of a show file: a front not as it starts (a
/// fixture, Mixer settings other than the defaults) is refused `Stale`, a look that names
/// nothing in the patch is refused as a rebind is (the look that would no longer play),
/// and a refused open changes nothing. An unpatch lets its grabs go: nothing is left to
/// replace.
#[test]
fn an_open_takes_patch_and_looks_whole_on_a_front_as_it_starts_or_changes_nothing() {
    // (case, the front before, looks of another patch, answer, fixtures after)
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
            "as it starts, looks of another patch",
            Front::AsItStarts,
            true,
            Err(Refusal::LookInUse { look: 1 }),
            0,
        ),
    ];
    for (case, front, foreign, answer, fixtures) in cases {
        // made first: its engine is gone before this case's starts (one engine at a time)
        let brought = if foreign {
            looks_of_another_patch()
        } else {
            Looks::new()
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
                let unpatch = Command::Unpatch { fixture: 1 };
                assert_eq!(send(&mut sender, unpatch), Ok(None), "{case}");
            }
            Front::OtherMixerSettings => {
                let set = Command::SetOtherEnd {
                    other_end: OtherEnd::Stay,
                };
                assert_eq!(send(&mut sender, set), Ok(None), "{case}");
            }
        }
        let (patch, looks) = (sender.patch(), sender.looks());
        let opened = sender.open(Vec::new(), a_strip_from(&sender), brought);
        assert_eq!(opened, answer.map_err(engine::Unsent::Refused), "{case}");
        if opened.is_err() {
            assert!(
                Arc::ptr_eq(&patch, &sender.patch()),
                "{case}: the patch changed"
            );
            assert!(
                Arc::ptr_eq(&looks, &sender.looks()),
                "{case}: the looks changed"
            );
        }
        assert_eq!(sender.patch().fixtures().len(), fixtures, "{case}");
    }
}

/// Sends `command` once the queue has room for it.
fn queued(sender: &mut Sender, command: Command) -> Result<Option<GrabId>, Refusal> {
    let library = library();
    loop {
        match sender.begin(command, &library) {
            Err(Refusal::QueueFull) => std::thread::yield_now(),
            Ok(Begun::Grabbed { grab }) => return Ok(Some(grab)),
            Ok(_) => return Ok(None),
            Err(refused) => return Err(refused),
        }
    }
}

fn grab_colour(group: &str) -> Command {
    Command::SetProperty {
        target: Target::Group { group: text(group) },
        value: Value::Colour(Rgb {
            red: u16::MAX,
            ..Rgb::BLACK
        }),
    }
}

#[test]
fn a_light_let_go_does_not_veto_an_update_of_the_lights_still_held() {
    let (mut engine, mut sender, heard) = start();
    let shehds = Command::Patch {
        name: text("Spot"),
        maker: text("Shehds"),
        model: text("LED Spot 100W"),
        mode: text("14 Channel"),
        at: at(1, 10),
    };
    assert_eq!(send(&mut sender, par("PAR", 1, 1)), Ok(Some(1)));
    assert_eq!(send(&mut sender, shehds), Ok(Some(2)));
    let both = Command::SetGroup {
        name: text("both"),
        members: MemberList::Fits(
            Members::new(&[
                Member::Fixture { fixture: 1 },
                Member::Fixture { fixture: 2 },
            ])
            .unwrap(),
        ),
    };
    assert_eq!(send(&mut sender, both), Ok(None));
    let [full, _] = red(1);
    assert_eq!(send(&mut sender, full), Ok(None));
    let Ok(Some(grab)) = queued(&mut sender, grab_colour("both")) else {
        panic!("red is grabbed");
    };
    heard.took_everything_sent(&mut engine, &sender);
    assert_eq!(bytes(&heard, 1, 1), [255, 0, 0]);
    let release = Command::ReleaseProperty {
        target: Target::Fixture { fixture: 2 },
        property: Property::Colour,
        fade: Real::default(),
    };
    assert_eq!(send(&mut sender, release), Ok(None));
    // black: the PAR alone still holds the grab
    let black = Command::UpdateGrab {
        grab,
        value: Value::Colour(Rgb::BLACK),
    };
    assert_eq!(send(&mut sender, black), Ok(None));
    heard.took_everything_sent(&mut engine, &sender);
    assert_eq!(bytes(&heard, 1, 1), [0, 0, 0]);
}

/// A place in the room of the Visualizer and an edit of the room are no light (VISUALIZER-ROOM): the
/// act, the same act again, one that is refused and `Undo` queue no command for the tick, and the
/// light stays. It is so while Blackout is on too, with a fixture with a laser that is excluded from
/// Blackout: its LED stays on, and its laser stays off (LASER-BLACKOUT).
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
    // Channel 1 is the red of its LEDs, and channel 7 is its red laser.
    for command in [
        Command::SetChannels {
            target: Target::Fixture { fixture: 2 },
            channels: ChannelRuns::new(&[(1, 1), (7, 7)]).unwrap(),
            value: 30,
        },
        Command::SetOption {
            fixture: 2,
            option: FixtureOption::ExcludeBlackout(true),
        },
    ] {
        assert_eq!(send(&mut sender, command), Ok(None));
    }
    let lights = |heard: &Heard| {
        heard.two_more_frames();
        [1, 10, 16].map(|address| heard.level(1, address))
    };
    assert_eq!(lights(&heard), [255, 30, 30]);
    let place = |fixture, mm| Command::Place {
        members: Members::new(&[Member::Fixture { fixture }]).unwrap(),
        act: PlaceAct::To {
            axis: RoomAxis::X,
            mm,
        },
    };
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
    for (on, lit) in [(false, [255, 30, 30]), (true, [0, 30, 0])] {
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
