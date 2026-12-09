//! From the unit tests of the front: the tick never frees a grab's box
//! (`docs/engine.md`, "The tick never frees a box"; `docs/design/theory.md`, idea 9).

#[path = "../../outputs/tests/counting/mod.rs"]
mod counting;

use engine::*;
use engine_core::Pixels;

/// The book keeps each box a command lets go, and the command's own change list, until
/// the tick applied that command. A front that dropped them at once would leave the tick
/// the last owner: it would free them.
#[test]
fn a_grab_box_outlives_the_command_that_lets_it_go_until_the_tick_applied_it() {
    let (_engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    sender
        .send(Command::PatchStrip {
            name: Text::new("strip").unwrap(),
            pixels: Pixels::try_from(1).unwrap(),
            color: Color::Rgb,
            at: ChannelNumbers {
                universe: 1,
                address: 1,
            },
        })
        .unwrap();
    wakes.wake().unwrap();
    let light = Target::Light { light: 1 };
    let grab = Command::SetColour {
        target: light,
        red: u16::MAX,
        green: 0,
        blue: 0,
    };
    let release = Command::ReleaseColour { target: light };
    let next = Command::SetMaster { level: 255 };
    // (step, a wake before the command, the grabs' revision after it: one more for the
    // grab and for the release, none for Master)
    let steps = [
        ("the grab sent", grab, false, 1),
        ("the grab applied, the release sent", release, true, 2),
        ("the release not applied yet", next, false, 2),
        ("the release applied", next, true, 2),
    ];
    for (step, command, wake, revision) in steps {
        if wake {
            let before = counting::tick_frees();
            wakes.wake().unwrap();
            let freed = counting::tick_frees() - before;
            assert_eq!(freed, 0, "{step}: the tick freed memory");
        }
        sender.send(command).unwrap();
        assert_eq!(sender.grabs_revision(), revision, "{step}: revision");
    }
    let before = counting::tick_frees();
    wakes.wake().unwrap();
    assert_eq!(
        counting::tick_frees() - before,
        0,
        "the last wake freed memory"
    );
    wakes.run();
}
