//! From the unit tests of the front: after the tick failed, the front admits nothing
//! (docs/engine.md, "Engine life": admission stays closed).

mod mock;

use engine::*;
use engine_core::{Pixels, Step};

/// A press, an edit and a grab are refused with room in the queue, and the grab changes
/// nothing in the book.
#[test]
fn a_failed_tick_refuses_single_and_batch_publications() {
    let (engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let at = ChannelNumbers {
        universe: 1,
        address: 1,
    };
    sender
        .send(Command::PatchStrip {
            name: Text::new("strip").unwrap(),
            pixels: Pixels::try_from(1).unwrap(),
            color: Color::Rgb,
            at,
        })
        .unwrap();
    wakes.wake().unwrap();
    let status = engine.tick_status();
    wakes.fail_tick();
    mock::wait_until("the tick never failed", || status.failed());
    let (sent, revision) = (sender.sent(), sender.grabs_revision());
    let edit = Command::PutStep {
        look: 1,
        name: Text::new("s").unwrap(),
        step: Step {
            target: Target::Light { light: 1 },
            values: Light::DARK,
        }
        .into(),
    };
    let grab = Command::SetColour {
        target: Target::Light { light: 1 },
        red: u16::MAX,
        green: 0,
        blue: 0,
    };
    let press = Command::SetChannel {
        channel: at,
        value: 1,
    };
    for (name, command) in [("press", press), ("edit", edit), ("grab", grab)] {
        let answer = sender.begin(command, &[]).map(drop);
        assert_eq!(answer, Err(Refusal::TickFailed), "{name}");
        assert_eq!(sender.sent(), sent, "{name}: nothing queued");
    }
    assert_eq!(sender.grabs_revision(), revision, "the book did not change");
    assert!(sender.held_lights().is_empty(), "the book holds no light");
}
