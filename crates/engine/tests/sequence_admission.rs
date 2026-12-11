#![cfg(feature = "test-support")]

mod mock;

use engine::Unsent;
use engine::{
    ChannelNumbers, Color, Command, Engine, Rate, Rgb, RunNumbers, Target, Text, Universes, When,
};
use engine_core::{Palette, Pattern, Pixels, Sequence, SequenceItem, Swatches, WaveTarget};
use std::sync::Arc;
use std::time::Duration;

const PIXELS: u16 = 2978;

fn strip(pixels: u16, universes: u16) -> (Engine, engine::Sender, engine::Wakes, Arc<mock::Heard>) {
    let universes = Universes::new(universes).unwrap();
    let (engine, mut sender, wakes) =
        Engine::start_stepped(universes, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let output = RunNumbers {
        first: 1,
        count: universes.count(),
    };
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

#[test]
fn a_saved_rgb_wave_leaves_room_to_light_its_first_pixel() {
    let name = Text::new("wall").unwrap();
    let colour = Rgb {
        red: u16::MAX,
        ..Rgb::BLACK
    };
    let wave = Command::PutPattern {
        look: 1,
        name,
        pattern: Pattern::Wave {
            target: WaveTarget::Matrix { fixture: 1 },
            period: engine_core::Period::new(1).unwrap(),
            palette: Palette::Inline(Swatches::new(&[colour, Rgb::BLACK]).unwrap()),
        },
    };
    let start = Command::StartLook {
        look: 1,
        when: When::Now,
        usage: Default::default(),
        at_once: false,
        level: u8::MAX,
    };
    let intensity = Command::SetIntensity {
        target: Target::Light { light: 1 },
        intensity: u16::MAX,
    };
    let mut replies = Vec::new();
    for (pixels, first, second) in [
        (4095, intensity, start),
        (4095, start, intensity),
        (4096, intensity, start),
        (4096, start, intensity),
    ] {
        let (_engine, mut sender, wakes, heard) = strip(pixels, 24);
        sender.send(wave).unwrap();
        sender
            .send(Command::SetInternalTempo {
                bpm: engine::Bpm::new(60).unwrap(),
            })
            .unwrap();
        let beat = Duration::from_secs(1);
        let first_at = wakes.wake().unwrap() + beat;
        mock::wait_until("the patch frame did not arrive", || heard.frames() == 1);
        wakes.set_time(first_at);
        sender.send(first).unwrap();
        wakes.wake_at(first_at).unwrap();
        mock::wait_until("the first command's frame did not arrive", || {
            heard.frames() == 2
        });
        // A full beat later the first pixel is red for either start order.
        let second_at = first_at + beat;
        wakes.set_time(second_at);
        // The brightness hold offers nothing on a strip without a dimmer, but books its
        // write, end and release.
        replies.push(sender.send(second));
        if pixels == 4096 {
            // A full Wave has room for one light's write, end and release.
            let another = Command::SetIntensity {
                target: Target::Light { light: 2 },
                intensity: u16::MAX,
            };
            assert_eq!(
                sender.send(another),
                Err(Unsent::Refused(engine::Refusal::WorkLimit))
            );
        }
        wakes.wake_at(second_at).unwrap();
        mock::wait_until("the second command's frame did not arrive", || {
            heard.frames() == 3
        });
        assert_eq!(
            [1, 2, 3].map(|address| heard.level(1, address)),
            [255, 0, 0]
        );
        // The Wave's colour shows as it is, not only where a brightness is held. Spread 0:
        // every pixel at phase 0 (just started, or one whole period in), so each is red
        // 255, green and blue 0: one lit byte per pixel.
        assert_eq!(heard.lit_of(3), Some(usize::from(pixels)));
        wakes.run();
    }
    assert_eq!(replies, [Ok(()); 4]);
}

fn playing_strip() -> (Engine, engine::Sender, engine::Wakes) {
    let (mut engine, mut sender, wakes, _) = strip(PIXELS, 18);
    let name = Text::new("red pixels").unwrap();
    // Record makes cue 1, red on each pixel, and starts it. Release it, then wake the engine
    // one time: the cue then uses no work when the sequence starts.
    sender
        .send(Command::SetColour {
            target: Target::Fixture { fixture: 1 },
            red: u16::MAX,
            green: 0,
            blue: 0,
        })
        .unwrap();
    let engine::Begun::Started { play } = sender.begin(Command::Record, &[]).unwrap() else {
        panic!("Record starts the cue");
    };
    sender.send(Command::ReleaseHold { play }).unwrap();
    wakes.wake().unwrap();
    sender
        .send(Command::PutSequence {
            look: 2,
            name,
            sequence: Sequence::new(&[SequenceItem {
                look: 1,
                ..SequenceItem::default()
            }])
            .unwrap(),
        })
        .unwrap();
    sender
        .send(Command::StartLook {
            look: 2,
            when: When::Now,
            usage: Default::default(),
            at_once: false,
            level: u8::MAX,
        })
        .unwrap();
    engine.latest();
    wakes.wake().unwrap();
    assert_eq!(engine.latest().active_plays().count(), 1);
    (engine, sender, wakes)
}

#[test]
fn direct_grabs_reserve_their_end_and_release_before_they_are_accepted() {
    let (mut engine, mut sender, wakes) = playing_strip();
    let press = |light| green_11(Target::Light { light });
    let mut grabs = Vec::new();
    // The playing root leaves twenty visits free. Six distinct grabs each
    // book their write, their possible EndGrab, and their final release.
    for light in [1, 3, 5, 7, 9, 11] {
        let engine::Begun::Grabbed { grab } = sender.begin(press(light), &[]).unwrap() else {
            panic!("a direct press returns a grab");
        };
        grabs.push(grab);
    }
    let tail = sender.sent();
    assert_eq!(
        sender.send(press(13)),
        Err(Unsent::Refused(engine::Refusal::WorkLimit))
    );
    assert_eq!(sender.sent(), tail);

    // EndGrab keeps the even-indexed grabs. Releasing the whole fixture
    // clears the same property on both the kept and the still-live lights.
    for &grab in grabs.iter().step_by(2) {
        sender.send(Command::EndGrab { grab }).unwrap();
    }
    let release = Command::ReleaseColour {
        target: Target::Fixture { fixture: 1 },
    };
    sender.send(release).unwrap();
    let tail = sender.sent();
    sender.send(release).unwrap();
    assert_eq!(sender.sent(), tail);
    sender.send(press(13)).unwrap();
    engine.latest();
    wakes.wake().unwrap();
    let picture = engine.latest();
    for light in 1..=14 {
        assert_eq!(green(picture, light), if light == 13 { 11 } else { 0 });
    }
    wakes.run();
}

#[test]
fn a_fragmented_fixture_release_fits_in_one_wake() {
    let pixels = 3200;
    let (mut engine, mut sender, wakes, _) = strip(pixels, 19);
    let target = Target::Fixture { fixture: 1 };
    sender.send(green_11(target)).unwrap();

    // Leave 1,600 single-light runs held in one fixture.
    let group = Text::new("evens").unwrap();
    let evens: Vec<_> = (2..=pixels)
        .step_by(2)
        .map(|light| engine::Member::Light { light })
        .collect();
    for members in evens.chunks(engine::Members::MOST) {
        sender
            .send(Command::SetGroup {
                name: group,
                members: engine::MemberList::Fits(engine::Members::new(members).unwrap()),
            })
            .unwrap();
        sender
            .send(Command::ReleaseColour {
                target: Target::Group { group },
            })
            .unwrap();
        engine.latest();
        wakes.wake().unwrap();
    }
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
