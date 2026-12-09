//! From the unit tests of the front: #251, Blackout, through the engine. Expected values
//! from docs/engine.md, `Blackout` and `SetBlackoutLatch`.

mod mock;

use engine::*;
use engine_core::{BlackoutHold, Pixels};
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
    mock::wait_until("the tick never applied the commands", || {
        engine.fresh().unwrap().applied() >= sender.sent()
    });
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

/// What a hand presses, in a row of [`a_hands_let_go_keeps_its_place_in_the_queue`].
#[derive(Clone, Copy, Debug)]
enum Pressed {
    On,
    Off,
    Latch,
}

/// Who presses, in a row of [`a_hands_let_go_keeps_its_place_in_the_queue`].
#[derive(Clone, Copy, Debug)]
enum Who {
    A,
    B,
}

#[derive(Clone, Copy, Debug)]
enum Step {
    /// Sends this many raw channels.
    Fill(usize),
    /// Sends raw channels until the queue refuses one.
    Refill,
    /// Sends one raw channel.
    Raw(Result<(), Refusal>),
    Press(Who, Pressed, Result<(), Refusal>),
    Drop(Who, Result<(), Refusal>),
    /// One wake, then the hold the picture reads back.
    Wake(BlackoutHold),
}

/// A hand's let-go keeps its place in the queue from its first hold: with the tick held,
/// the queue fills, and the let-go still goes in.
#[test]
fn a_hands_let_go_keeps_its_place_in_the_queue() {
    use Pressed::{Latch, Off, On};
    use Step::{Drop, Fill, Press, Raw, Refill, Wake};
    use Who::{A, B};
    let full = Err(Refusal::QueueFull);
    let hold = |latched, holders| BlackoutHold { latched, holders };
    // (case, steps on an engine whose queue took nothing yet: `QUEUE` places)
    let cases: [(&str, &[(&str, Step)]); 3] = [
        (
            "one place: none for the let-go",
            &[
                ("", Fill(QUEUE - 1)),
                ("refused", Press(A, On, full)),
                ("the place is still free", Raw(Ok(()))),
                ("refused: nothing changes", Wake(hold(false, 0))),
            ],
        ),
        (
            "the hold and its let-go: two places",
            &[
                ("", Fill(QUEUE - 2)),
                ("A on", Press(A, On, Ok(()))),
                ("the let-go keeps the last place", Raw(full)),
                ("latch refused", Press(B, Latch, full)),
                ("a refused latch changes nothing", Wake(hold(false, 1))),
                ("", Refill),
                ("A holds already: nothing to queue", Press(A, On, Ok(()))),
                ("B holds nothing: nothing to queue", Press(B, Off, Ok(()))),
                ("B on refused", Press(B, On, full)),
                ("A drops", Drop(A, Ok(()))),
                ("the let-go took its place", Raw(full)),
                ("A let go", Wake(hold(false, 0))),
            ],
        ),
        (
            "the let-go by a press, with the queue full",
            &[
                ("", Fill(QUEUE - 2)),
                ("A on", Press(A, On, Ok(()))),
                ("full", Raw(full)),
                ("A off", Press(A, Off, Ok(()))),
                ("A let go by a press", Wake(hold(false, 0))),
            ],
        ),
    ];
    let raw = Command::SetChannel {
        channel: ChannelNumbers {
            universe: 1,
            address: 1,
        },
        value: 1,
    };
    for (case, steps) in cases {
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        assert_eq!(sender.sent(), 0, "{case}: the queue took nothing yet");
        let (a, b) = (sender.hand(), sender.hand());
        let hand = |who| match who {
            A => a,
            B => b,
        };
        for &(step, action) in steps {
            let step = format!("{case}: {step} {action:?}");
            match action {
                Fill(count) => {
                    for _ in 0..count {
                        sender.send(raw).unwrap();
                    }
                }
                Refill => {
                    let started = sender.sent();
                    while sender.send(raw).is_ok() {
                        assert!(sender.sent() - started <= QUEUE as u64, "{step}"); // guard
                    }
                }
                Raw(answer) => {
                    let answer = answer.map_err(Unsent::Refused);
                    assert_eq!(sender.send(raw), answer, "{step}");
                }
                Press(who, pressed, answer) => {
                    let command = match pressed {
                        On => Command::Blackout { on: true },
                        Off => Command::Blackout { on: false },
                        Latch => Command::SetBlackoutLatch { on: true },
                    };
                    let pressed = sender.begin_as(hand(who), command, &[]).map(drop);
                    assert_eq!(pressed, answer, "{step}");
                }
                Drop(who, answer) => {
                    assert_eq!(sender.drop_hand(hand(who)), answer, "{step}");
                }
                Wake(want) => {
                    engine.latest();
                    wakes.wake().unwrap();
                    let hold = engine.latest().performance().blackout_hold;
                    assert_eq!(hold, want, "{step}");
                }
            }
        }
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
