//! From the unit tests of the front: an output that restarts on a longer run, through the
//! engine and real stream packets. Expected values from output-cutover.md (T4, T9) and
//! docs/engine.md ("No invalid patch": `StreamsFixture`).

#![deny(warnings)]

#[path = "../../outputs/tests/common/stream.rs"]
#[expect(
    clippy::disallowed_types,
    reason = "the test listens at the other end of a real stream output"
)]
mod stream;

mod mock;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

use engine::*;
use engine_core::Pixels;
use engine_core::{
    ChannelNumbers, Color, Command, OpenFailure, OutputNumber, Rate, Refusal, RunNumbers, Text,
    Universes,
};
use std::io;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

fn output() -> OutputNumber {
    OutputNumber::try_from(1).unwrap()
}

fn strip(pixels: u16, at: ChannelNumbers) -> Command {
    Command::PatchStrip {
        name: Text::new("Strip").unwrap(),
        pixels: Pixels::try_from(pixels).unwrap(),
        color: Color::Rgb,
        at,
    }
}

#[test]
fn refused_restart_preserves_the_only_stream_for_a_patched_strip() {
    let (receiver, kind) = stream::receiver(Color::Rgb);
    let mut initial = true;
    let open = Box::new(move |kind| {
        if std::mem::take(&mut initial) {
            outputs::open(kind)
        } else {
            Err(io::Error::other("replacement device unavailable"))
        }
    });
    let universes = Universes::new(3).unwrap();
    let (mut engine, mut sender, wakes) = Engine::start_stepped(universes, open).unwrap();
    wakes.hold().unwrap();
    let set = |count| Command::SetOutput {
        output: output(),
        kind,
        universes: RunNumbers { first: 1, count },
        rate: Some(Rate::Sixty),
    };
    let at = ChannelNumbers {
        universe: 1,
        address: 512,
    };
    let hold = |value| Command::SetChannel { channel: at, value };
    sender.send(set(2)).unwrap();
    sender.send(strip(2, at)).unwrap();
    sender.send(hold(91)).unwrap();
    wakes.wake().unwrap();

    let mut packet = [0; 2048];
    assert_eq!(receiver.recv(&mut packet).unwrap(), 10 + 1023);
    assert_eq!(packet[10 + 511], 91);
    let before = sender.project().output(output());
    let old_run = RunNumbers { first: 1, count: 2 }.check(universes).unwrap();
    assert_eq!(sender.patch().unstreamed(&sender.project()), None);

    let Begun::Opening(restart) = sender.begin(set(3), &[]).unwrap() else {
        panic!("the longer run needs a restart");
    };
    // Hold the tick until the original device's hand-back times out. The fallback
    // opener then fails without ever obtaining the original, working device.
    assert_eq!(
        sender.finish(restart.open()),
        Err(Unsent::Refused(Refusal::CannotOpen {
            why: OpenFailure::Device { with: None }
        }))
    );
    sender.send(hold(73)).unwrap();
    engine.latest();
    wakes.wake().unwrap();
    let snapshot = engine.latest();
    assert_eq!(snapshot.applied(), sender.sent());
    assert_eq!(
        (
            sender.project().output(output()),
            sender.patch().unstreamed(&sender.project()),
            snapshot.output(output()).map(|out| out.universes),
        ),
        (before, None, Some(old_run)),
        "the refused edit must leave the fixture on its previous output"
    );
    assert_eq!(receiver.recv(&mut packet).unwrap(), 10 + 1023);
    assert_eq!(packet[10 + 511], 73);
}

#[test]
fn a_route_edit_cannot_drop_or_move_a_patched_byte() {
    // (fixture universe, run length, packet length, offset of the byte)
    for (fixture_universe, count, len, offset) in [(1, 1, 510, 0), (2, 2, 1023, 512)] {
        let case = format!("a fixture on universe {fixture_universe}, {count} streamed");
        let (receiver, kind) = stream::receiver(Color::Rgb);
        let universes = Universes::new(3).unwrap();
        let (_engine, mut sender, wakes) =
            Engine::start_stepped(universes, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        let set = |first| Command::SetOutput {
            output: output(),
            kind,
            universes: RunNumbers { first, count },
            rate: Some(Rate::Sixty),
        };
        let at = ChannelNumbers {
            universe: fixture_universe,
            address: 1,
        };
        sender.send(set(1)).unwrap();
        sender.send(strip(1, at)).unwrap();
        sender
            .send(Command::SetChannel {
                channel: at,
                value: 91,
            })
            .unwrap();
        wakes.wake().unwrap();
        let mut packet = [0; 2048];
        assert_eq!(receiver.recv(&mut packet).unwrap(), 10 + len, "{case}");
        assert_eq!(packet[10 + offset], 91, "{case}");

        assert!(sender.send(set(2)).is_err(), "{case}: the move is refused");
        wakes.wake().unwrap();
        assert_eq!(receiver.recv(&mut packet).unwrap(), 10 + len, "{case}");
        let in_packet = packet[10..10 + len].iter().position(|byte| *byte == 91);
        assert_eq!(in_packet, Some(offset), "{case}: the byte stays");
    }
}

/// Undo gives an output back through the opening of `SetOutput`. Its step goes when the output is
/// back: a device that does not open and another edit during the opening lose no step.
#[test]
fn undo_gives_an_output_back_and_keeps_its_step_until_the_device_is_open() {
    let (_receiver, kind) = stream::receiver(Color::Rgb);
    let (_other_receiver, other) = stream::receiver(Color::Rgb);
    let available = Arc::new(AtomicBool::new(true));
    let opens = Arc::clone(&available);
    let open = Box::new(move |kind| {
        if opens.load(Ordering::Acquire) {
            outputs::open(kind)
        } else {
            Err(io::Error::other("device unavailable"))
        }
    });
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(Universes::new(1).unwrap(), open).unwrap();
    wakes.hold().unwrap();
    let set = |kind, rate| Command::SetOutput {
        output: output(),
        kind,
        universes: RunNumbers { first: 1, count: 1 },
        rate: Some(rate),
    };
    let desk = |sender: &Sender| {
        let project = sender.project();
        let kept = project
            .kept_outputs()
            .map(|(_, kind, _, rate)| (kind, rate));
        (kept.collect::<Vec<_>>(), sender.patch().fixtures().len())
    };
    sender.send(set(kind, Rate::Sixty)).unwrap();
    sender.send(set(kind, Rate::Thirty)).unwrap();
    wakes.wake().unwrap();
    sender.send(set(other, Rate::Thirty)).unwrap();
    assert!(
        sender.waits_for_cutover(&Command::Undo),
        "Undo changes the output that still switches"
    );
    engine.latest();
    wakes.wake().unwrap();
    assert!(!sender.waits_for_cutover(&Command::Undo));
    let remove = Command::RemoveOutput { output: output() };
    sender.send(remove).unwrap();
    wakes.wake().unwrap();
    assert_eq!(desk(&sender), (vec![], 0));

    available.store(false, Ordering::Release);
    assert_eq!(
        sender.send(Command::Undo),
        Err(Unsent::Refused(Refusal::CannotOpen {
            why: OpenFailure::Device { with: None }
        }))
    );
    assert_eq!(desk(&sender), (vec![], 0));
    available.store(true, Ordering::Release);
    let Begun::Opening(opening) = sender.begin(Command::Undo, &[]).unwrap() else {
        panic!("Undo opens the device of the removed output");
    };
    assert_eq!(
        sender.begin(Command::Undo, &[]).err(),
        Some(Refusal::Opening)
    );
    let at = ChannelNumbers {
        universe: 1,
        address: 1,
    };
    sender.send(strip(1, at)).unwrap();
    sender.finish(opening.open()).unwrap();
    engine.latest();
    wakes.wake().unwrap();
    assert_eq!(desk(&sender), (vec![(other, Rate::Thirty)], 1));

    for (outputs, why) in [
        (vec![(other, Rate::Thirty)], "the strip came last"),
        (vec![(kind, Rate::Thirty)], "the output had another device"),
        (vec![(kind, Rate::Sixty)], "the output had another rate"),
        (vec![], "the show had no output"),
    ] {
        sender.send(Command::Undo).unwrap();
        engine.latest();
        wakes.wake().unwrap();
        assert_eq!(desk(&sender), (outputs, 0), "{why}");
    }
    assert!(!sender.can_undo());
}
