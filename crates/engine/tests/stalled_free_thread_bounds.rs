//! A stalled free thread bounds the occupied return entries while the tick drains its
//! command FIFO and the reader stops polling.

#![deny(warnings)]
#![cfg(feature = "test-support")]

mod mock;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

use engine::Unsent;
use engine::{Begun, Engine, Sender};
use engine_core::{
    ChannelNumbers, Color, Command, Palette, Pattern, PlayId, Refusal, Rgb, Swatches, Text,
    Universes, WaveTarget, When,
};
use engine_core::{Period, Pixels};
use looks::PLAN_BYTES;
use std::sync::Arc;

fn start(sender: &mut Sender, look: u16) -> PlayId {
    let command = Command::StartLook {
        look,
        when: When::Now,
        usage: Default::default(),
        at_once: false,
        level: u8::MAX,
    };
    let Begun::Started { play } = sender.begin(command, &[]).unwrap() else {
        panic!("the Wave starts")
    };
    play
}

#[test]
fn each_live_plan_swap_reserves_a_return_and_release_keeps_its_place() {
    // A Stop with no Fade out ends the play at once, as its release does.
    let releases: [fn(PlayId) -> Command; 2] = [
        |play| Command::ReleaseHold { play },
        |play| Command::StopLook { play },
    ];
    for release in releases {
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        engine.stall_reclamation(true);
        let name = Text::new("one pixel").unwrap();
        sender
            .send(Command::PatchStrip {
                name,
                color: Color::Rgb,
                pixels: Pixels::try_from(1).unwrap(),
                at: ChannelNumbers {
                    universe: 1,
                    address: 1,
                },
            })
            .unwrap();
        // A marker as colour, low byte on red and high byte on green: the strip has no
        // dimmer, so a brightness alone offers nothing. A cue does not change: look 1 is a Wave
        // of one swatch, which an edit replaces.
        let wave = |marker: u16| Command::PutPattern {
            look: 1,
            name,
            pattern: Pattern::Wave {
                target: WaveTarget::Matrix { fixture: 1 },
                period: Period::new(1).unwrap(),
                palette: Palette::Inline(
                    Swatches::new(&[Rgb {
                        red: marker << 8,
                        green: marker & 0xFF00,
                        blue: 0,
                    }])
                    .unwrap(),
                ),
            },
        };
        let shown = |snapshot: &engine::Snapshot| {
            u16::from_be_bytes([snapshot.sent(1, 2), snapshot.sent(1, 1)])
        };
        sender.send(wave(0)).unwrap();
        let play = start(&mut sender, 1);
        let at = wakes.wake().unwrap();

        // Every live replacement books one more return entry, and the stalled free thread
        // gives none back. So the swaps go in until the return entries are full: the test
        // measures that room from the state that it starts at, and assumes no count of entries
        // that the setup took. A wake after each 32 swaps empties the command queue, so the
        // refusal comes from the return entries.
        let returns = engine::QUEUE + engine_core::MAX_OUTPUTS;
        assert!(sender.looks().plan(1).unwrap().bytes() * returns < PLAN_BYTES);
        let mut swaps: u16 = 0;
        loop {
            match sender.send(wave(swaps + 1)) {
                Ok(()) => swaps += 1,
                Err(Unsent::Refused(Refusal::QueueFull)) => break,
                Err(other) => panic!("swap {}: {other:?}", swaps + 1),
            }
            if swaps.is_multiple_of(32) {
                wakes.wake_at(at).unwrap();
            }
        }
        // Each swap took one of the return entries.
        assert!(swaps > 0 && usize::from(swaps) < returns, "{swaps} swaps");
        engine.latest();
        wakes.wake_at(at).unwrap();
        assert_eq!(shown(engine.latest()), swaps);
        let sent = sender.sent();
        let project = sender.looks();
        let restart = Command::StartLook {
            look: 1,
            when: When::Now,
            usage: Default::default(),
            at_once: false,
            level: u8::MAX,
        };
        for refused in [wave(u16::MAX), restart] {
            assert_eq!(
                sender.send(refused),
                Err(Unsent::Refused(Refusal::QueueFull))
            );
            assert_eq!(sender.sent(), sent);
            assert!(Arc::ptr_eq(&project, &sender.looks()));
        }

        let release = release(play);
        sender.send(release).unwrap();
        engine.latest();
        wakes.wake_at(at).unwrap();
        let idle = engine.latest();
        assert_eq!(idle.active_plays().count(), 0);
        assert_eq!(shown(idle), 0);
        // The released plan still occupies its return entry until the free thread runs.
        assert_eq!(
            sender.send(restart),
            Err(Unsent::Refused(Refusal::QueueFull)),
            "after {release:?}"
        );
        engine.stall_reclamation(false);
        mock::wait_until(|| match sender.send(restart) {
            Ok(()) => true,
            Err(Unsent::Refused(Refusal::QueueFull)) => false,
            Err(other) => panic!("restart: {other:?}"),
        });
        engine.latest();
        wakes.wake_at(at).unwrap();
        assert_eq!(shown(engine.latest()), swaps);
    }
}
