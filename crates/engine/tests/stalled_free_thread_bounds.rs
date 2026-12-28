//! A stalled free thread bounds the occupied return entries while the tick drains its
//! command FIFO and the reader stops polling.

#![deny(warnings)]
#![cfg(feature = "test-support")]

mod mock;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

use cue_stacks::PLAN_BYTES;
use engine::Unsent;
use engine::{Begun, Engine, Sender};
use engine_core::{
    ChannelNumbers, Color, Command, Pixels, PlayId, Real, Refusal, Target, Text, Universes, When,
};
use std::sync::Arc;

fn start(sender: &mut Sender, stack: u16) -> PlayId {
    let command = Command::StartStack {
        stack,
        when: When::Now,
        at_once: false,
        level: u8::MAX,
    };
    let Begun::Started { play } = sender.begin(command, &[]).unwrap() else {
        panic!("the cue stack starts")
    };
    play
}

#[test]
fn each_live_plan_swap_reserves_a_return_and_release_keeps_its_place() {
    // A Stop with no Fade out ends the play at once, as its release does.
    let releases: [fn(PlayId) -> Command; 2] = [
        |play| Command::ReleaseHold { play },
        |play| Command::StopPlay { play },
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
        // dimmer, so a brightness alone offers nothing. The cue of cue stack 1 refers to the
        // palette, so an edit of the palette replaces the plan of the cue stack.
        let palette = |marker: u16| Command::SetColourPalette {
            name,
            red: marker << 8,
            green: marker & 0xFF00,
            blue: 0,
        };
        let shown = |snapshot: &engine::Snapshot| {
            u16::from_be_bytes([snapshot.sent(1, 2), snapshot.sent(1, 1)])
        };
        sender.send(palette(0)).unwrap();
        let apply = Command::ApplyPalette {
            target: Target::Light { light: 1 },
            palette: name,
            fade: Real::default(),
        };
        sender.send(apply).unwrap();
        let Begun::Started { play } = sender.begin(Command::Record, &[]).unwrap() else {
            panic!("Record starts the cue stack")
        };
        sender.send(Command::ReleaseHold { play }).unwrap();
        let play = start(&mut sender, 1);
        let at = wakes.wake().unwrap();

        // Every live replacement books one more return entry, and the stalled free thread
        // gives none back. So the swaps go in until the return entries are full: the test
        // measures that room from the state that it starts at, and assumes no count of entries
        // that the setup took. A wake after each 32 swaps empties the command queue, so the
        // refusal comes from the return entries.
        let returns = engine::QUEUE + engine_core::MAX_OUTPUTS;
        assert!(sender.show().plan(1).unwrap().bytes() * returns < PLAN_BYTES);
        let mut swaps: u16 = 0;
        loop {
            match sender.send(palette(swaps + 1)) {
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
        let project = sender.show();
        let restart = Command::StartStack {
            stack: 1,
            when: When::Now,
            at_once: false,
            level: u8::MAX,
        };
        for refused in [palette(u16::MAX), restart] {
            assert_eq!(
                sender.send(refused),
                Err(Unsent::Refused(Refusal::QueueFull))
            );
            assert_eq!(sender.sent(), sent);
            assert!(Arc::ptr_eq(&project, &sender.show()));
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
