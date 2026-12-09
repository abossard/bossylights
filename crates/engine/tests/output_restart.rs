//! From the unit tests of the front: an output that restarts on a longer run, through the
//! engine and real stream packets. Expected values from output-cutover.md (T4, T9) and
//! docs/engine.md ("No invalid patch": `StreamsFixture`).

#[path = "../../outputs/tests/common/stream.rs"]
#[expect(
    clippy::disallowed_types,
    reason = "the test listens at the other end of a real stream output"
)]
mod stream;

mod mock;

use engine::*;
use engine_core::Pixels;
use std::io;
use std::time::Duration;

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
    receiver
        .set_read_timeout(Some(Duration::from_secs(10)))
        .unwrap(); // hang guard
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
        receiver
            .set_read_timeout(Some(Duration::from_secs(10)))
            .unwrap(); // hang guard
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
