#![deny(warnings)]
#![cfg(feature = "test-support")]

mod mock;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

use engine::{Begun, Engine, Sender, Unsent, Wakes};
use engine_core::Pixels;
use engine_core::{
    ChannelNumbers, Color, Command, Property, Rate, Refusal, RunNumbers, Target, Text, Universes,
    When,
};
use std::sync::Arc;

fn wall(pixels: u16, streams: u16) -> (Engine, Sender, Wakes, Arc<mock::Heard>) {
    let universes = Universes::new(streams).unwrap();
    let (engine, mut sender, wakes) =
        Engine::start_stepped(universes, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let heard = mock::attach(
        &mut sender,
        universes,
        1,
        RunNumbers {
            first: 1,
            count: streams,
        },
        Rate::Sixty,
    );
    sender
        .send(Command::PatchStrip {
            name: Text::new("wall").unwrap(),
            pixels: Pixels::try_from(pixels).unwrap(),
            color: Color::Rgb,
            at: ChannelNumbers {
                universe: 1,
                address: 1,
            },
        })
        .unwrap();
    (engine, sender, wakes, heard)
}

fn start(stack: u16) -> Command {
    Command::StartStack {
        stack,
        when: When::Now,
        at_once: false,
        level: u8::MAX,
    }
}

/// The pixels of the panel: 24 universes. The cue stack of `full_stack` over all of them
/// needs more than the room of the cue stacks.
const PANEL: u16 = 4096;

/// The same rig of 4096 lights for each `pixels`: the strip of `wall` with `pixels` pixels,
/// and a strip of the other pixels of the panel after it.
fn panel(pixels: u16) -> (Engine, Sender, Wakes, Arc<mock::Heard>) {
    let (engine, mut sender, wakes, heard) = wall(pixels, 24);
    let after = 3 * pixels;
    if pixels < PANEL {
        sender
            .send(Command::PatchStrip {
                name: Text::new("rest").unwrap(),
                pixels: Pixels::try_from(PANEL - pixels).unwrap(),
                color: Color::Rgb,
                at: ChannelNumbers {
                    universe: after / 512 + 1,
                    address: after % 512 + 1,
                },
            })
            .unwrap();
    }
    (engine, sender, wakes, heard)
}

/// The most pixels of the first strip of `panel` whose `full_stack` starts alone. The reserve
/// of the programmer, a palette store and Record comes out of the work limit.
fn room() -> u16 {
    mock::room_of_one_stack(PANEL, |pixels| {
        let (_engine, mut sender, wakes, _) = panel(pixels);
        mock::full_stack(&mut sender, &wakes, 1, 1);
        let started = match sender.send(start(1)) {
            Ok(()) => true,
            Err(refused) => {
                assert_eq!(refused, Unsent::Refused(Refusal::WorkLimit), "{pixels}");
                false
            }
        };
        wakes.run();
        started
    })
}

/// The full budget loop is the cue stack that books the whole room of the cue stacks.
#[test]
fn releasing_a_full_budget_loop_leaves_room_for_the_next_manual_press() {
    let (mut engine, mut sender, wakes, heard) = panel(room());
    mock::full_stack(&mut sender, &wakes, 1, 1);
    // Record makes cue 2, full red on light 1, and starts it. Release it: the press below
    // starts it again.
    let light = Target::Light { light: 1 };
    for command in [
        Command::SetIntensity {
            target: light,
            intensity: u16::MAX,
        },
        Command::SetColour {
            target: light,
            red: u16::MAX,
            green: 0,
            blue: 0,
        },
    ] {
        sender.send(command).unwrap();
    }
    let Begun::Started { play: cue } = sender.begin(Command::Record, &[]).unwrap() else {
        panic!("Record did not start the cue");
    };
    sender.send(Command::ReleaseHold { play: cue }).unwrap();
    let Begun::Started { play } = sender.begin(start(1), &[]).unwrap() else {
        panic!("the cue stack did not start");
    };
    // The frames of this test count from the frame that it starts at.
    let first = heard.frames();
    engine.latest();
    wakes.wake().unwrap();
    assert!(engine.latest().active_plays().any(|row| row.play == play));
    wakes.written().unwrap();

    // Both commands precede the same cutoff. A released cue stack has no
    // terminal sample, and only the new one-light cue can be mixed.
    sender.send(Command::ReleaseHold { play }).unwrap();
    let press = sender.send(start(2));
    wakes.wake().unwrap();
    wakes.written().unwrap();
    // The frame of the second wake.
    let next = heard.first_channel_of(first + 2);
    wakes.run();

    assert_eq!((press, next), (Ok(()), Some(255)));
}

/// The cue stack on 3000 pixels takes more than half of the room of the cue stacks, so its
/// plan before and its plan after an edit do not fit together.
#[test]
fn an_edit_of_a_cue_fits_when_it_replaces_a_plan_with_the_same_work() {
    let (_engine, mut sender, wakes, heard) = panel(3000);
    let target = Target::Light { light: 1 };
    mock::full_stack(&mut sender, &wakes, 1, 1);
    let work = cue_stacks::play_work(sender.show().plan(1).unwrap().work());
    assert!(2 * work > engine::play_room(PANEL.into()), "{work}");
    sender.send(start(1)).unwrap();
    // The programmer holds green on the first pixel, over the cue.
    let green = Command::SetColour {
        target,
        red: 0,
        green: u16::MAX,
        blue: 0,
    };
    sender.send(green).unwrap();
    let first = heard.frames();
    wakes.wake().unwrap();
    wakes.written().unwrap();
    assert_eq!(heard.frames(), first + 1, "the wake wrote its frame");
    assert_eq!([heard.level(1, 1), heard.level(1, 2)], [0, 255]);

    // The only queued change swaps the plan before sampling this loop. No
    // stop, once end or transition can call the outgoing plan in this wake.
    let edit = sender.send(Command::UpdateCue {
        stack: 1,
        cue: 1,
        target,
        property: Property::Colour,
    });
    // A subsequent command sees the installed plan's work exactly once too.
    let release = sender.send(Command::ReleaseColour { target });
    wakes.wake().unwrap();
    wakes.written().unwrap();
    assert_eq!(heard.frames(), first + 2, "the second wake wrote its frame");
    // The green of the first pixel comes from the cue, and the next pixel keeps its red.
    let next = [1, 2, 4, 5].map(|address| heard.level(1, address));
    wakes.run();

    assert_eq!((edit, release), (Ok(()), Ok(())));
    assert_eq!(next, [0, 255, 255, 0]);
}
