#![deny(warnings)]
#![cfg(feature = "test-support")]

mod mock;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

use engine::{
    Begun, ChannelNumbers, Color, Command, Engine, Palette, Pattern, Rate, Rgb, RunNumbers, Sender,
    Swatches, Target, Text, Universes, Wakes, WaveTarget, When,
};
use engine_core::Pixels;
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

#[test]
fn releasing_a_full_budget_loop_leaves_room_for_the_next_manual_press() {
    let (mut engine, mut sender, wakes, heard) = wall(4096, 24);
    let red = Rgb {
        red: u16::MAX,
        ..Rgb::BLACK
    };
    sender
        .send(wave(
            1,
            Palette::Inline(Swatches::new(&[red, Rgb::BLACK]).unwrap()),
        ))
        .unwrap();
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
