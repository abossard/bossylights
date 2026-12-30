//! From the unit tests of the front: #251, Blackout, through the engine:
//! the presses on `Blackout`.

#![deny(warnings)]

mod mock;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

use engine::*;
use engine_core::Press::{self, Flash, Hybrid, Toggle};
use engine_core::{BlackoutHold, Pixels};
use engine_core::{ChannelNumbers, Color, Command, Text, UniverseSet, Universes};
use std::time::Duration;

/// A strip of three pixels at 1, each channel held at 200: all nine follow Blackout.
fn lit_strip() -> (mock::SingleOutput, Sender) {
    let (desk, mut sender) = mock::single_output(Universes::ONE);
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
    for address in 1..=9 {
        let channel = ChannelNumbers {
            universe: 1,
            address,
        };
        sender
            .send(Command::SetChannel {
                channel,
                value: 200,
            })
            .unwrap();
    }
    (desk, sender)
}

/// What a hand does in one step. A row keeps only this, because a table of commands does not fit
/// on the stack of a test thread.
#[derive(Clone, Copy)]
enum Act {
    Down(Press),
    Up(Press),
    /// The system takes the touch on the button.
    Lost,
    Drop,
    ReleaseAll,
}

/// The rule's cases on the bytes of the next frame, and what the picture reads back. A press has
/// 350 ms to be a tap, on the clock of the engine.
#[test]
fn hands_presses_and_the_latch_keep_blackout_on_the_bytes() {
    let (mut desk, mut sender) = lit_strip();
    let (a, b) = (sender.hand(), sender.hand());
    assert_ne!(a, b, "each connection its own hand");
    assert!(![a, b].contains(&Hand::ENGINE), "never the engine's own");
    use Act::{Down, Drop, Lost, ReleaseAll, Up};
    let (lit, dark) = ([200; 9], [0; 9]);
    // (step, hand, its time in ms, what the hand does, bytes after, latched, holders)
    let steps = [
        ("A down with Flash", a, 100, Down(Flash), dark, false, 1),
        ("B down", b, 200, Down(Flash), dark, false, 2),
        ("A up: B still holds", a, 300, Up(Flash), dark, false, 1),
        (
            "B up: a short Flash is no tap",
            b,
            400,
            Up(Flash),
            lit,
            false,
            0,
        ),
        ("A down twice", a, 500, Down(Flash), dark, false, 1),
        ("the second one", a, 600, Down(Flash), dark, false, 1),
        ("A drops", a, 700, Drop, lit, false, 0),
        (
            "Toggle latches at the press",
            b,
            800,
            Down(Toggle),
            dark,
            true,
            0,
        ),
        ("and not at the release", b, 900, Up(Toggle), dark, true, 0),
        (
            "B down under the latch",
            b,
            1_000,
            Down(Flash),
            dark,
            true,
            1,
        ),
        ("B drops: the latch stays", b, 1_100, Drop, dark, true, 0),
        (
            "Toggle of the engine's hand",
            Hand::ENGINE,
            1_200,
            Down(Toggle),
            lit,
            false,
            0,
        ),
        ("Hybrid down", a, 2_000, Down(Hybrid), dark, false, 1),
        (
            "up after 349 ms: a tap latches",
            a,
            2_349,
            Up(Hybrid),
            dark,
            true,
            0,
        ),
        (
            "down under the latch",
            b,
            2_500,
            Down(Hybrid),
            dark,
            true,
            1,
        ),
        ("a tap ends the latch", b, 2_600, Up(Hybrid), lit, false, 0),
        (
            "down for a long press",
            a,
            3_000,
            Down(Hybrid),
            dark,
            false,
            1,
        ),
        (
            "up after 350 ms: only the hold ends",
            a,
            3_350,
            Up(Hybrid),
            lit,
            false,
            0,
        ),
        ("latch", b, 4_000, Down(Toggle), dark, true, 0),
        (
            "down for a long press under the latch",
            a,
            4_100,
            Down(Hybrid),
            dark,
            true,
            1,
        ),
        (
            "the long press ends the latch too",
            a,
            4_600,
            Up(Hybrid),
            lit,
            false,
            0,
        ),
        (
            "down before a latch",
            a,
            5_000,
            Down(Hybrid),
            dark,
            false,
            1,
        ),
        ("B latches", b, 5_100, Down(Toggle), dark, true, 1),
        (
            "a long press keeps a latch that came later",
            a,
            5_500,
            Up(Hybrid),
            dark,
            true,
            0,
        ),
        ("the latch ends", b, 5_600, Down(Toggle), lit, false, 0),
        (
            "down before a latch again",
            a,
            6_000,
            Down(Hybrid),
            dark,
            false,
            1,
        ),
        ("B latches again", b, 6_100, Down(Toggle), dark, true, 1),
        (
            "a tap that began with no latch leaves it on",
            a,
            6_200,
            Up(Hybrid),
            dark,
            true,
            0,
        ),
        (
            "down, and the system takes the touch",
            a,
            6_300,
            Down(Hybrid),
            dark,
            true,
            1,
        ),
        ("only the hold ends", a, 6_400, Lost, dark, true, 0),
        (
            "the latch ends again",
            b,
            6_500,
            Down(Toggle),
            lit,
            false,
            0,
        ),
        ("Space down", a, 7_000, Down(Flash), dark, false, 1),
        (
            "the button down: still 1 hand",
            a,
            7_100,
            Down(Hybrid),
            dark,
            false,
            1,
        ),
        (
            "a long press ends, and Space holds",
            a,
            7_500,
            Up(Hybrid),
            dark,
            false,
            1,
        ),
        ("Space up", a, 7_600, Up(Flash), lit, false, 0),
        ("Space down again", a, 7_700, Down(Flash), dark, false, 1),
        ("and the button", a, 7_720, Down(Hybrid), dark, false, 1),
        (
            "the system takes the touch: Space holds",
            a,
            7_760,
            Lost,
            dark,
            false,
            1,
        ),
        (
            "the button again: a new press",
            a,
            7_770,
            Down(Hybrid),
            dark,
            false,
            1,
        ),
        (
            "a long press ends, and Space still holds",
            a,
            8_120,
            Up(Hybrid),
            dark,
            false,
            1,
        ),
        (
            "the button once more",
            a,
            8_130,
            Down(Hybrid),
            dark,
            false,
            1,
        ),
        (
            "the system takes it after 350 ms",
            a,
            8_490,
            Lost,
            dark,
            false,
            1,
        ),
        (
            "the next press has its own time",
            a,
            8_500,
            Down(Hybrid),
            dark,
            false,
            1,
        ),
        (
            "a tap latches, and Space holds",
            a,
            8_510,
            Up(Hybrid),
            dark,
            true,
            1,
        ),
        (
            "Toggle ends the latch",
            a,
            8_520,
            Down(Toggle),
            dark,
            false,
            1,
        ),
        (
            "Space up ends the last hold",
            a,
            8_800,
            Up(Flash),
            lit,
            false,
            0,
        ),
        ("Space down first", a, 9_000, Down(Flash), dark, false, 1),
        ("then the button", a, 9_100, Down(Hybrid), dark, false, 1),
        (
            "Space up: the button holds",
            a,
            9_200,
            Up(Flash),
            dark,
            false,
            1,
        ),
        ("the button up: a tap", a, 9_300, Up(Hybrid), dark, true, 0),
        ("an up with no down", b, 9_400, Up(Hybrid), dark, true, 0),
        ("2 presses", a, 9_500, Down(Flash), dark, true, 1),
        ("of 1 hand", a, 9_600, Down(Hybrid), dark, true, 1),
        ("A drops both", a, 9_700, Drop, dark, true, 0),
        ("A down again", a, 9_800, Down(Flash), dark, true, 1),
        (
            "ReleaseAll keeps the latch and the hold",
            Hand::ENGINE,
            9_900,
            ReleaseAll,
            dark,
            true,
            1,
        ),
    ];
    assert_eq!(desk.step(&sender).dmx.first(), lit, "held at 200");
    for (step, hand, at, act, bytes, latched, holders) in steps {
        desk.time_to(Duration::from_millis(at));
        let command = match act {
            Down(press) => Some(Command::Blackout { on: true, press }),
            Up(press) => Some(Command::Blackout { on: false, press }),
            Lost => Some(Command::BlackoutLost),
            ReleaseAll => Some(Command::ReleaseAll),
            Drop => None,
        };
        match command {
            Some(command) => drop(sender.begin_as(hand, command, &[]).unwrap()),
            None => sender.drop_hand(hand).unwrap(),
        }
        let frame = desk.step(&sender);
        assert_eq!(frame.dmx.first(), bytes, "{step}");
        let hold = frame.picture.performance().blackout_hold;
        let want = BlackoutHold { latched, holders };
        assert_eq!(hold, want, "{step}: read back");
    }
}

/// The 17th hand to hold finds the book's first room full: it holds like the first.
#[test]
fn seventeen_hands_hold_blackout() {
    let (mut desk, mut sender) = lit_strip();
    let hands: Vec<Hand> = (0..17).map(|_| sender.hand()).collect();
    let down = |press| Command::Blackout { on: true, press };
    for hand in &hands {
        sender.begin_as(*hand, down(Flash), &[]).unwrap();
    }
    let frame = desk.step(&sender);
    assert_eq!(frame.dmx.first(), [0; 9]);
    let hold = frame.picture.performance().blackout_hold;
    assert_eq!(hold.holders, 17);
    for hand in &hands {
        sender.drop_hand(*hand).unwrap();
    }
    assert_eq!(desk.step(&sender).dmx.first(), [200; 9]);
    // Each hold gives its place in the queue back, also 2 presses of 1 hand: more of them than the
    // queue has places leave the room for the next press.
    for _ in 0..QUEUE {
        for press in [Flash, Hybrid] {
            sender.begin_as(hands[0], down(press), &[]).unwrap();
        }
        assert_eq!(desk.step(&sender).dmx.first(), [0; 9]);
        for press in [Hybrid, Flash] {
            let up = Command::Blackout { on: false, press };
            sender.begin_as(hands[0], up, &[]).unwrap();
        }
        sender.begin_as(hands[1], down(Toggle), &[]).unwrap();
        assert_eq!(desk.step(&sender).dmx.first(), [200; 9]);
    }
}

/// The light of Doctor ends with the hand that permitted it, so a hand that is gone cannot permit it:
/// its request can wait while its window closes.
#[test]
fn a_hand_that_is_gone_permits_no_light_of_doctor() {
    let (_desk, mut sender) = lit_strip();
    let [here, gone] = [sender.hand(), sender.hand()];
    sender.drop_hand(gone).unwrap();
    assert!(sender.permit_doctor(gone).is_err());
    assert_eq!(sender.permit_doctor(here), Ok(()));
}

/// @SHOW-OPEN (A 190): Blackout follows the operator. Press counts start at each output.
#[test]
fn opening_a_show_moves_the_strip_under_blackout_without_counting_the_old_press() {
    use engine_core::health::HealthSample;
    use engine_core::{Outcome, OutputNumber, Status};

    #[expect(
        clippy::disallowed_types,
        reason = "the test uses a local output receiver"
    )]
    #[path = "../../outputs/tests/common/stream.rs"]
    mod stream;

    let (_receiver, kind) = stream::receiver(Color::Rgbw);
    let (mut engine, mut sender, mut wakes) =
        Engine::start_virtual(Universes::new(5).unwrap(), Box::new(outputs::open)).unwrap();
    let [first, second] = [1, 2].map(|n| OutputNumber::try_from(n).unwrap());
    let [old, new] = [first, second].map(|output| Command::SetOutput {
        output,
        kind,
        universes: UniverseSet::run(2, 1),
        rate: None,
    });
    let channel = ChannelNumbers {
        universe: 2,
        address: 1,
    };
    sender.send(old).unwrap();
    let strip = Command::PatchStrip {
        name: Text::new("LED Matrix line 1").unwrap(),
        pixels: Pixels::try_from(80).unwrap(),
        color: Color::Rgbw,
        at: channel,
    };
    sender.send(strip).unwrap();
    let hand = sender.hand();
    sender
        .begin_as(
            hand,
            Command::Blackout {
                on: true,
                press: Flash,
            },
            &[],
        )
        .unwrap();
    engine.latest();
    let at = wakes.wake().unwrap();
    let mut health = HealthSample::new(at, 0, Status::NotFound);
    assert!(engine.latest().health_sample(first, &mut health));
    assert_eq!((health.generation, health.frames_handed), (1, 1));
    wakes.written().unwrap();

    // Move the device before the engine collects the first frame from Output 1.
    let base = sender.show_base().unwrap();
    let patch = (*sender.patch()).clone();
    let new = mock::show_with(&[new], &patch);
    let show = base.prepare(patch, new, sender.group_masters()).unwrap();
    sender.replace_show(show).unwrap();
    wakes.wake_at(at).unwrap();
    assert!(wakes.events().iter().any(|event| matches!(
        event,
        Event::Came { output, outcome: Outcome::Accepted, .. } if *output == second
    )));
    let moved = engine.latest();
    assert!(moved.blackout());
    assert!(moved.output(first).is_none());
    assert!(moved.health_sample(second, &mut health));
    assert_eq!((health.generation, health.frames_handed), (1, 0));
    assert_eq!(moved.output(second).unwrap().counters.accepted, 1);
    assert_eq!(health.press.summary().map_or(0, |s| s.count), 0);
    assert_eq!(health.press_missing, 0);

    let red = Command::SetChannel {
        channel,
        value: 200,
    };
    let release = Command::Blackout {
        on: false,
        press: Flash,
    };
    for (command, byte, presses) in [(red, 0, 1), (release, 200, 2)] {
        sender.begin_as(hand, command, &[]).unwrap();
        let at = wakes.wake().unwrap();
        assert_eq!(engine.latest().handed(second), presses);
        wakes.written().unwrap();
        assert_eq!(engine.sends().last(kind).unwrap()[0], byte);
        wakes.wake_at(at).unwrap();
        assert!(engine.latest().health_sample(second, &mut health));
        assert_eq!(health.press.summary().unwrap().count, presses);
        assert_eq!(health.press_missing, 0);
    }
}

/// Find blinks and Highlight does not, both over the held channels, and Blackout and the Grand Master win over
/// them. By hand: white at full is 255 on each channel. 5 % of 65 535 is 3 276, and its high byte is 12. A round is 500 ms, bright for 300 ms.
#[test]
fn find_blinks_and_highlight_stays_below_blackout_and_stop_all_ends_both() {
    use std::collections::BTreeSet;

    let fixtures = |ids: &[u16]| engine_core::Fixtures::new(ids);
    let find = |ids: &[u16]| Command::Find {
        fixtures: fixtures(ids),
    };
    let highlight = |ids: &[u16]| Command::Highlight {
        fixtures: fixtures(ids),
    };
    let blackout = |on| Command::Blackout { on, press: Hybrid };
    let master = |level| Command::SetMaster { level };
    let (mut desk, mut sender) = lit_strip();
    let refused = sender.send(find(&[1, 9]));
    assert!(refused.is_err(), "fixture 9 is not in the show");
    let cases: [(&str, &[Command], &[u8]); 7] = [
        ("Find", &[find(&[1])], &[12, 255]),
        ("Highlight wins over Find", &[highlight(&[1])], &[255]),
        ("Find goes on", &[highlight(&[])], &[12, 255]),
        ("Blackout", &[blackout(true)], &[0]),
        ("after Blackout", &[blackout(false), find(&[])], &[200]),
        ("the Grand Master", &[highlight(&[1]), master(51)], &[51]),
        (
            "Stop all",
            &[find(&[1]), master(255), Command::StopAll],
            &[200],
        ),
    ];
    for (case, commands, shown) in cases {
        for command in commands {
            sender.send(command.clone()).unwrap();
        }
        let frames: Vec<u8> = (0..60)
            .map(|_| desk.step(&sender).dmx.first::<9>()[0])
            .collect();
        let seen: BTreeSet<u8> = frames.iter().skip(1).copied().collect();
        assert_eq!(seen, shown.iter().copied().collect(), "{case}");
    }
    assert!(sender.lit().is_empty());
}
