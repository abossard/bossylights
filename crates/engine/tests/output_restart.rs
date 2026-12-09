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
use engine_core::{Pixels, TEST_STREAM_KIND};
use std::io;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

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

/// Takes every frame. Counts its drops: the free thread drops a retired device.
struct Healthy(Arc<AtomicUsize>);

impl Device for Healthy {
    fn take(&mut self, _: &[u8]) -> Outcome {
        Outcome::Accepted
    }
}

impl Drop for Healthy {
    fn drop(&mut self) {
        self.0.fetch_add(1, Ordering::AcqRel);
    }
}

/// output-cutover.md, T4 and T9: with every free place of the queue taken, a restart
/// switches only to a device that opened, and only then the old device goes.
#[test]
fn a_restart_with_a_full_fifo_commits_only_a_working_replacement() {
    // (the fresh open succeeds, finish answers, accepted universe count)
    let cases = [
        (true, Ok(()), 3),
        (
            false,
            Err(Unsent::Refused(Refusal::CannotOpen {
                why: OpenFailure::Device { with: None },
            })),
            2,
        ),
    ];
    for (fresh, answer, count) in cases {
        let universes = Universes::new(3).unwrap();
        let (opens, drops) = (Arc::new(AtomicUsize::new(0)), Arc::new(AtomicUsize::new(0)));
        let open: Open = Box::new({
            let (opens, drops) = (Arc::clone(&opens), Arc::clone(&drops));
            move |_| {
                // the second open is the fresh one of the restart
                if opens.fetch_add(1, Ordering::AcqRel) == 1 && !fresh {
                    return Err(io::Error::other("no device"));
                }
                Ok(Box::new(Healthy(Arc::clone(&drops))))
            }
        });
        let (mut engine, mut sender, wakes) = Engine::start_stepped(universes, open).unwrap();
        wakes.hold().unwrap();
        let set = |count| Command::SetOutput {
            output: output(),
            kind: TEST_STREAM_KIND,
            universes: RunNumbers { first: 1, count },
            rate: None,
        };
        sender.send(set(2)).unwrap();
        // This fixture uses the only output spanning both universes.
        let at = ChannelNumbers {
            universe: 1,
            address: 512,
        };
        sender.send(strip(2, at)).unwrap();
        wakes.wake().unwrap();

        // Keep the tick paused until the hand-back has timed out. Other clients
        // may use every unreserved FIFO place while the worker is waiting.
        let Ok(Begun::Opening(restart)) = sender.begin(set(3), &[]) else {
            panic!("changing the route length must retire the current lane");
        };
        let master = Command::SetMaster { level: 255 };
        let started = sender.sent();
        let refused = loop {
            assert!(sender.sent() - started <= QUEUE as u64, "fresh {fresh}"); // guard
            if let Err(refused) = sender.send(master) {
                break refused;
            }
        };
        assert_eq!(
            refused,
            Unsent::Refused(Refusal::QueueFull),
            "fresh {fresh}"
        );
        assert_eq!(sender.finish(restart.open()), answer, "fresh {fresh}");
        let run = RunNumbers { first: 1, count }.check(universes).unwrap();
        let expected = Some(ProjectOutput::Kind {
            kind: TEST_STREAM_KIND,
            universes: run,
        });
        let before_cutover = RunNumbers { first: 1, count: 2 }.check(universes).unwrap();
        assert_eq!(
            sender.project().output(output()),
            Some(ProjectOutput::Kind {
                kind: TEST_STREAM_KIND,
                universes: before_cutover,
            }),
            "fresh {fresh}: the old run is visible before T9"
        );
        engine.latest();
        wakes.wake().unwrap();
        assert_eq!(sender.project().output(output()), expected, "fresh {fresh}");
        let snapshot = engine.latest();
        assert_eq!(snapshot.applied(), sender.sent(), "fresh {fresh}");
        let state = snapshot.output(output());
        assert_eq!(state.map(|o| o.universes), Some(run), "fresh {fresh}");
        assert_eq!(sender.patch().unstreamed(&sender.project()), None);
        assert_eq!(opens.load(Ordering::Acquire), 2, "fresh {fresh}");
        let started = Instant::now();
        loop {
            wakes.wake().unwrap();
            if engine
                .latest()
                .output(output())
                .is_some_and(Output::is_running)
            {
                break;
            }
            assert!(
                started.elapsed() < Duration::from_secs(10),
                "the output never ran, fresh {fresh}"
            );
        }
        // only a successful resize retires the old lane: its device is freed
        let retired = usize::from(fresh);
        mock::wait_until("the old device was never freed", || {
            drops.load(Ordering::Acquire) >= retired
        });
        assert_eq!(drops.load(Ordering::Acquire), retired, "fresh {fresh}");
    }
}
