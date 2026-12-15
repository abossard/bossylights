#![deny(warnings)]
#![cfg(feature = "test-support")]

mod mock;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

use engine::{Begun, Engine, Sender, Unsent, Wakes};
use engine_core::Pixels;
use engine_core::{
    ChannelNumbers, Color, Command, Palette, Pattern, Rate, Refusal, Rgb, RunNumbers, Swatches,
    Target, Text, Universes, WaveTarget, When,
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

fn start(look: u16) -> Command {
    Command::StartLook {
        look,
        when: When::Now,
        usage: Default::default(),
        at_once: false,
        level: u8::MAX,
    }
}

fn wave(look: u16, palette: Palette) -> Command {
    Command::PutPattern {
        name: Text::new("Wave").unwrap(),
        look,
        pattern: Pattern::Wave {
            target: WaveTarget::Matrix { fixture: 1 },
            period: engine_core::Period::new(1).unwrap(),
            palette,
        },
    }
}

/// The pixels of the panel: 24 universes. A Wave over all of them needs the whole work limit.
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

/// The most pixels of the first strip of `panel` whose Wave `wave` starts alone: the room
/// of the cue stacks that play. The test measures it until the engine refuses
/// (WORK-RESERVE). The reserve of the programmer, a palette store and Record comes out
/// of the work limit.
fn room_of_one_wave(wave: Command) -> u16 {
    let starts = |pixels| {
        let (_engine, mut sender, wakes, _) = panel(pixels);
        sender.send(wave).unwrap();
        wakes.wake().unwrap();
        let started = match sender.send(start(1)) {
            Ok(()) => true,
            Err(refused) => {
                assert_eq!(refused, Unsent::Refused(Refusal::WorkLimit), "{pixels}");
                false
            }
        };
        wakes.run();
        started
    };
    assert!(starts(1), "a Wave of 1 pixel starts");
    let (mut most, mut refused) = (1, PANEL + 1);
    while refused - most > 1 {
        let middle = (most + refused) / 2;
        if starts(middle) {
            most = middle;
        } else {
            refused = middle;
        }
    }
    most
}

/// The full budget loop is the Wave that books the whole room of the cue stacks.
#[test]
fn releasing_a_full_budget_loop_leaves_room_for_the_next_manual_press() {
    let red = Rgb {
        red: u16::MAX,
        ..Rgb::BLACK
    };
    let full = wave(
        1,
        Palette::Inline(Swatches::new(&[red, Rgb::BLACK]).unwrap()),
    );
    let (mut engine, mut sender, wakes, heard) = panel(room_of_one_wave(full));
    sender.send(full).unwrap();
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
        panic!("the Wave did not start");
    };
    // The frames of this test count from the frame that it starts at.
    let first = heard.frames();
    engine.latest();
    wakes.wake().unwrap();
    assert!(engine.latest().active_plays().any(|row| row.play == play));
    wakes.written().unwrap();

    // Both commands precede the same cutoff. A released looping Wave has no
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

#[test]
fn a_palette_edit_fits_when_it_replaces_a_loop_with_the_same_work() {
    let (_engine, mut sender, wakes, heard) = wall(3000, 18);
    let target = Target::Light { light: 1 };
    // Record makes cue 1 red and cue 2 green on light 1, and starts each. Release them:
    // they are only the palettes of the Wave.
    for (red, green) in [(u16::MAX, 0), (0, u16::MAX)] {
        let colour = Command::SetColour {
            target,
            red,
            green,
            blue: 0,
        };
        sender.send(colour).unwrap();
        let Begun::Started { play } = sender.begin(Command::Record, &[]).unwrap() else {
            panic!("Record did not start the cue");
        };
        sender.send(Command::ReleaseHold { play }).unwrap();
    }
    for command in [
        Command::SetIntensity {
            target,
            intensity: u16::MAX,
        },
        wave(3, Palette::Cue { look: 1 }),
        start(3),
    ] {
        sender.send(command).unwrap();
    }
    let first = heard.frames();
    wakes.wake().unwrap();
    wakes.written().unwrap();
    assert_eq!(heard.frames(), first + 1, "the wake wrote its frame");
    assert_eq!([heard.level(1, 1), heard.level(1, 2)], [255, 0]);

    // The only queued change swaps the plan before sampling this loop. No
    // stop, once end or transition can call the outgoing plan in this wake.
    let edit = sender.send(wave(3, Palette::Cue { look: 2 }));
    // A subsequent command sees the installed plan's work exactly once too.
    let intensity = sender.send(Command::SetIntensity {
        target,
        intensity: u16::MAX,
    });
    wakes.wake().unwrap();
    wakes.written().unwrap();
    assert_eq!(heard.frames(), first + 2, "the second wake wrote its frame");
    let next = [heard.level(1, 1), heard.level(1, 2)];
    wakes.run();

    assert_eq!((edit, next), (Ok(()), [0, 255]));
    assert_eq!(intensity, Ok(()));
}
