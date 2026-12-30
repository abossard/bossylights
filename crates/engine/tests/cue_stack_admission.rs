#![deny(warnings)]
#![cfg(feature = "test-support")]

mod mock;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

use engine::Engine;
use engine_core::Pixels;
use engine_core::{
    ChannelNumbers, Color, Command, Rate, Target, Text, UniverseSet, Universes, When,
};
use std::sync::Arc;
use std::time::Duration;

fn strip(pixels: u16, universes: u16) -> (Engine, engine::Sender, engine::Wakes, Arc<mock::Heard>) {
    let universes = Universes::new(universes).unwrap();
    let (engine, mut sender, wakes) =
        Engine::start_stepped(universes, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let output = UniverseSet::run(1, universes.count());
    let heard = mock::attach(&mut sender, universes, 1, output, Rate::Sixty);
    let name = Text::new("red pixels").unwrap();
    sender
        .send(Command::PatchStrip {
            name,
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

/// The green byte of strip pixel `light` on the wire: the strip has no dimmer, so the
/// grabs below hold a colour, not a brightness alone, which would offer nothing.
fn green(snapshot: &engine::Snapshot, light: u16) -> u8 {
    let index = 3 * (light - 1) + 1;
    snapshot.sent(index / 512 + 1, index % 512 + 1)
}

/// A colour grab of green 11 on `target`.
fn green_11(target: Target) -> Command {
    Command::SetColour {
        target,
        red: 0,
        green: 11 << 8,
        blue: 0,
    }
}

/// The pixels of the panel: 24 universes.
const PANEL: u16 = 4096;

/// The same rig of 4096 lights for each `pixels`: the strip of `strip` with `pixels`
/// pixels, and a strip of the other pixels of the panel after it.
fn panel(pixels: u16) -> (Engine, engine::Sender, engine::Wakes, Arc<mock::Heard>) {
    let (engine, mut sender, wakes, heard) = strip(pixels, 24);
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

/// Starts cue stack 1 now.
fn start() -> Command {
    Command::StartStack {
        stack: 1,
        when: When::Now,
        at_once: false,
        level: u8::MAX,
    }
}

#[test]
fn a_saved_cue_stack_leaves_room_to_light_its_first_pixel() {
    let start = start();
    let intensity = Command::SetIntensity {
        target: Target::Light { light: 1 },
        intensity: u16::MAX,
    };
    let mut replies = Vec::new();
    for (pixels, first, second) in [
        (1, intensity.clone(), start.clone()),
        (1, start.clone(), intensity.clone()),
        (PANEL, intensity.clone(), start.clone()),
        (PANEL, start, intensity),
    ] {
        let (_engine, mut sender, wakes, heard) = panel(pixels);
        mock::full_stack(&mut sender, &wakes, 1, 1);
        let second_later = Duration::from_secs(1);
        // The frames of this case count from the frame that it starts at.
        let start = heard.frames();
        let first_at = wakes.wake().unwrap() + second_later;
        wakes.written().unwrap();
        wakes.set_time(first_at);
        sender.send(first).unwrap();
        wakes.wake_at(first_at).unwrap();
        wakes.written().unwrap();
        // A second later the first pixel is red for either start order.
        let second_at = first_at + second_later;
        wakes.set_time(second_at);
        // The brightness hold offers nothing on a strip without a dimmer.
        replies.push(sender.send(second));
        wakes.wake_at(second_at).unwrap();
        wakes.written().unwrap();
        // Each of the 3 wakes wrote its frame: the levels below are those of the third.
        assert_eq!(heard.frames(), start + 3, "{pixels} pixels");
        assert_eq!(
            [1, 2, 3].map(|address| heard.level(1, address)),
            [255, 0, 0]
        );
        // The colour of the cue shows as it is, not only where a brightness is held: every
        // pixel is red 255, green and blue 0, one lit byte per pixel.
        assert_eq!(heard.lit_of(start + 3), Some(usize::from(pixels)));
        wakes.run();
    }
    assert_eq!(replies, [Ok(()); 4]);
}

/// The panel with its cue stack in red on each pixel.
fn playing_strip() -> (Engine, engine::Sender, engine::Wakes) {
    let (mut engine, mut sender, wakes, _) = panel(PANEL);
    mock::full_stack(&mut sender, &wakes, 1, 1);
    sender.send(start()).unwrap();
    engine.latest();
    wakes.wake().unwrap();
    assert_eq!(engine.latest().active_plays().count(), 1);
    (engine, sender, wakes)
}

/// Holds a colour on lights 13 to 4096 and full intensity on each light, all in this wake. The holds
/// keep the colour of lights 1 to 12 as it is. Each hold has a
/// group of its own, because a light that comes into a group takes the values of the group.
fn hold_lights(sender: &mut engine::Sender) {
    let full = |target| Command::SetIntensity {
        target,
        intensity: u16::MAX,
    };
    let lights: Vec<_> = (1..=PANEL).collect();
    for (lights, colour) in [(&lights[12..], true), (&lights[..], false)] {
        let group = Text::new(&format!("{colour}")).unwrap();
        let members: Vec<_> = lights
            .iter()
            .map(|&light| engine_core::Member::Light {
                light: light.into(),
            })
            .collect();
        sender
            .send(Command::SetGroup {
                name: group,
                members: engine_core::Members::new(&members),
            })
            .unwrap();
        let target = Target::Group { group };
        let hold = if colour {
            green_11(target)
        } else {
            full(target)
        };
        assert_eq!(sender.send(hold), Ok(()), "{} lights", lights.len());
    }
}

#[test]
fn direct_grabs_beside_a_large_cue_stack_end_and_release() {
    let (mut engine, mut sender, wakes) = playing_strip();
    let press = |light| green_11(Target::Light { light });
    for light in [1, 3, 5, 7, 9] {
        sender.send(press(light)).unwrap();
    }
    hold_lights(&mut sender);

    // Releasing the whole fixture clears the colour of each light. The second release finds
    // nothing held: it changes no light.
    let release = Command::ReleaseColour {
        target: Target::Fixture { fixture: 1 },
    };
    sender.send(release.clone()).unwrap();
    sender.send(release).unwrap();
    sender.send(press(11)).unwrap();
    engine.latest();
    wakes.wake().unwrap();
    let picture = engine.latest();
    for light in 1..=12 {
        assert_eq!(green(picture, light), if light == 11 { 11 } else { 0 });
    }
    wakes.run();
}

#[test]
fn a_fragmented_fixture_release_takes_one_wake() {
    let pixels = 3200;
    let (mut engine, mut sender, wakes, _) = strip(pixels, 19);
    let target = Target::Fixture { fixture: 1 };
    sender.send(green_11(target.clone())).unwrap();

    // Leave 1,600 single-light runs held in one fixture.
    let group = Text::new("evens").unwrap();
    let evens: Vec<_> = (2..=pixels)
        .step_by(2)
        .map(|light| engine_core::Member::Light {
            light: light.into(),
        })
        .collect();
    sender
        .send(Command::SetGroup {
            name: group,
            members: engine_core::Members::new(&evens),
        })
        .unwrap();
    sender
        .send(Command::ReleaseColour {
            target: Target::Group { group },
        })
        .unwrap();
    engine.latest();
    wakes.wake().unwrap();
    let greens = |engine: &mut Engine| {
        let picture = engine.latest();
        (1..=pixels)
            .map(|light| green(picture, light))
            .collect::<Vec<_>>()
    };
    let alternating: Vec<_> = (1..=pixels)
        .map(|light| if light % 2 == 1 { 11 } else { 0 })
        .collect();
    assert_eq!(greens(&mut engine), alternating);

    sender.send(Command::ReleaseColour { target }).unwrap();
    engine.latest();
    wakes.wake().unwrap();
    assert_eq!(greens(&mut engine), vec![0; usize::from(pixels)]);
    wakes.run();
}
