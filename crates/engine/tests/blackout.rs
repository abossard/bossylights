//! From the unit tests of the front: #251, Blackout, through the engine. Expected values
//! from docs/engine.md, `Blackout` and `SetBlackoutLatch`.

#![deny(warnings)]

mod mock;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

use engine::*;
use engine_core::{BlackoutHold, Pixels};
use engine_core::{ChannelNumbers, Color, Command, Rate, RunNumbers, Text, Universes};
use mock::Heard;
use std::sync::Arc;

/// A strip of three pixels at 1, each channel held at 200: all nine follow Blackout.
fn lit_strip() -> (Engine, Sender, Arc<Heard>) {
    let (engine, mut sender) = Engine::start(Universes::ONE).unwrap();
    let run = RunNumbers { first: 1, count: 1 };
    let heard = mock::attach(&mut sender, Universes::ONE, 1, run, Rate::Sixty);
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
    (engine, sender, heard)
}

/// The nine channels of a frame made after every command sent so far was applied.
fn after(engine: &mut Engine, sender: &Sender, heard: &Heard) -> [u8; 9] {
    mock::wait_until(|| engine.fresh().unwrap().applied() >= sender.sent());
    heard.two_more_frames();
    std::array::from_fn(|at| heard.level(1, at as u16 + 1))
}

/// The rule's cases on the bytes of the next frame, and what the picture reads back.
#[test]
fn two_hands_and_the_latch_keep_blackout_on_the_bytes() {
    let (mut engine, mut sender, heard) = lit_strip();
    let (a, b) = (sender.hand(), sender.hand());
    assert_ne!(a, b, "each connection its own hand");
    assert!(![a, b].contains(&Hand::ENGINE), "never the engine's own");
    let (lit, dark) = ([200; 9], [0; 9]);
    let blackout = |on| Command::Blackout { on };
    let latch = |on| Command::SetBlackoutLatch { on };
    // (step, hand, command or its drop, bytes after, latched, holders)
    let steps = [
        ("A on", a, Some(blackout(true)), dark, false, 1),
        ("B on", b, Some(blackout(true)), dark, false, 2),
        (
            "A off: B still holds",
            a,
            Some(blackout(false)),
            dark,
            false,
            1,
        ),
        ("B off", b, Some(blackout(false)), lit, false, 0),
        ("A on twice", a, Some(blackout(true)), dark, false, 1),
        ("", a, Some(blackout(true)), dark, false, 1),
        ("A drops: lit", a, None, lit, false, 0),
        ("latch on", b, Some(latch(true)), dark, true, 0),
        ("B on", b, Some(blackout(true)), dark, true, 1),
        ("B drops: the latch stays", b, None, dark, true, 0),
        (
            "the engine's hand lets the latch go",
            Hand::ENGINE,
            Some(latch(false)),
            lit,
            false,
            0,
        ),
        ("A on again", a, Some(blackout(true)), dark, false, 1),
        ("latch on again", b, Some(latch(true)), dark, true, 1),
        (
            "ReleaseAll keeps the latch and the hold",
            Hand::ENGINE,
            Some(Command::ReleaseAll),
            dark,
            true,
            1,
        ),
    ];
    assert_eq!(after(&mut engine, &sender, &heard), lit, "held at 200");
    for (step, hand, command, bytes, latched, holders) in steps {
        match command {
            Some(command) => drop(sender.begin_as(hand, command, &[]).unwrap()),
            None => sender.drop_hand(hand).unwrap(),
        }
        assert_eq!(after(&mut engine, &sender, &heard), bytes, "{step}");
        let hold = engine.fresh().unwrap().performance().blackout_hold;
        let want = BlackoutHold { latched, holders };
        assert_eq!(hold, want, "{step}: read back");
    }
}

/// The 17th hand to hold finds the book's first room full: it holds like the first.
#[test]
fn seventeen_hands_hold_blackout() {
    let (mut engine, mut sender, heard) = lit_strip();
    let hands: Vec<Hand> = (0..17).map(|_| sender.hand()).collect();
    for hand in &hands {
        sender
            .begin_as(*hand, Command::Blackout { on: true }, &[])
            .unwrap();
    }
    assert_eq!(after(&mut engine, &sender, &heard), [0; 9]);
    let hold = engine.fresh().unwrap().performance().blackout_hold;
    assert_eq!(hold.holders, 17);
    for hand in hands {
        sender.drop_hand(hand).unwrap();
    }
    assert_eq!(after(&mut engine, &sender, &heard), [200; 9]);
}
