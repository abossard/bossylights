#![deny(warnings)]
#![cfg(feature = "test-support")]

mod mock;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

use engine::Engine;
use engine::Unsent;
use engine_core::{
    ChannelNumbers, Color, Command, Rate, Rgb, RunNumbers, Target, Text, Universes, When,
};
use engine_core::{Palette, Pattern, Period, Pixels, Swatches, WaveTarget};
use std::sync::Arc;
use std::time::Duration;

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

/// The pixels of the panel: 24 universes. A Wave over all of them needs the whole work limit.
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

/// Starts look 1 now.
fn start() -> Command {
    Command::StartLook {
        look: 1,
        when: When::Now,
        usage: Default::default(),
        at_once: false,
        level: u8::MAX,
    }
}

/// The most pixels of the first strip of `panel` whose Wave `wave` starts alone: the room
/// of the cue stacks that play. The test measures it until the engine refuses
/// (WORK-RESERVE). The reserve of the programmer, a palette store and Record comes out
/// of the work limit, so a Wave over the full panel does not start.
fn room_of_one_wave(wave: Command) -> u16 {
    let starts = |pixels| {
        let (_engine, mut sender, wakes, _) = panel(pixels);
        sender.send(wave).unwrap();
        wakes.wake().unwrap();
        let started = match sender.send(start()) {
            Ok(()) => true,
            Err(refused) => {
                assert_eq!(
                    refused,
                    Unsent::Refused(engine_core::Refusal::WorkLimit),
                    "{pixels}"
                );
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
    assert!(most < PANEL, "a Wave of {most} pixels starts");
    most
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
            period: Period::new(1).unwrap(),
            palette: Palette::Inline(Swatches::new(&[colour, Rgb::BLACK]).unwrap()),
        },
    };
    let start = start();
    let intensity = Command::SetIntensity {
        target: Target::Light { light: 1 },
        intensity: u16::MAX,
    };
    // The Wave of the most pixels that starts alone, and the Wave of one pixel less.
    let edge = room_of_one_wave(wave);
    let mut replies = Vec::new();
    for (pixels, first, second) in [
        (edge - 1, intensity, start),
        (edge - 1, start, intensity),
        (edge, intensity, start),
        (edge, start, intensity),
    ] {
        let (_engine, mut sender, wakes, heard) = panel(pixels);
        sender.send(wave).unwrap();
        sender
            .send(Command::SetInternalTempo {
                bpm: engine_core::Bpm::new(60).unwrap(),
            })
            .unwrap();
        let beat = Duration::from_secs(1);
        // The frames of this case count from the frame that it starts at.
        let start = heard.frames();
        let first_at = wakes.wake().unwrap() + beat;
        wakes.written().unwrap();
        wakes.set_time(first_at);
        sender.send(first).unwrap();
        wakes.wake_at(first_at).unwrap();
        wakes.written().unwrap();
        // A full beat later the first pixel is red for either start order.
        let second_at = first_at + beat;
        wakes.set_time(second_at);
        // The brightness hold offers nothing on a strip without a dimmer, but books its
        // write, end and release.
        replies.push(sender.send(second));
        if pixels == edge {
            // The Wave fills the room of the cue stacks. The reserve of the programmer
            // still has room for another light's write, end and release (WORK-RESERVE).
            let another = Command::SetIntensity {
                target: Target::Light { light: 2 },
                intensity: u16::MAX,
            };
            assert_eq!(sender.send(another), Ok(()));
        }
        wakes.wake_at(second_at).unwrap();
        wakes.written().unwrap();
        // Each of the 3 wakes wrote its frame: the levels below are those of the third.
        assert_eq!(heard.frames(), start + 3, "{pixels} pixels");
        assert_eq!(
            [1, 2, 3].map(|address| heard.level(1, address)),
            [255, 0, 0]
        );
        // The Wave's colour shows as it is, not only where a brightness is held. Spread 0:
        // every pixel at phase 0 (just started, or one whole period in), so each is red
        // 255, green and blue 0: one lit byte per pixel.
        assert_eq!(heard.lit_of(start + 3), Some(usize::from(pixels)));
        wakes.run();
    }
    assert_eq!(replies, [Ok(()); 4]);
}

/// The panel with its Wave in red at the room of the cue stacks: the Wave of the most
/// pixels that starts alone (WORK-RESERVE).
fn playing_strip() -> (Engine, engine::Sender, engine::Wakes) {
    let red = Rgb {
        red: u16::MAX,
        ..Rgb::BLACK
    };
    let wave = Command::PutPattern {
        look: 1,
        name: Text::new("red pixels").unwrap(),
        pattern: Pattern::Wave {
            target: WaveTarget::Matrix { fixture: 1 },
            period: Period::new(1).unwrap(),
            palette: Palette::Inline(Swatches::new(&[red]).unwrap()),
        },
    };
    let (mut engine, mut sender, wakes, _) = panel(room_of_one_wave(wave));
    sender.send(wave).unwrap();
    sender.send(start()).unwrap();
    engine.latest();
    wakes.wake().unwrap();
    assert_eq!(engine.latest().active_plays().count(), 1);
    (engine, sender, wakes)
}

/// Holds `count` more lights of the panel, all in this wake: each hold books its write,
/// its possible EndGrab and its final release, 3 visits for each light (WORK-RESERVE).
/// One property cannot hold so many lights, so the holds take a colour on lights 13 to
/// 4096, then full intensity from light 1. The strip has no dimmer, but an intensity hold
/// still books its 3 visits. The holds keep the colour of lights 1 to 12 as it is.
fn hold_lights(sender: &mut engine::Sender, count: usize) {
    let colour = (13..=PANEL).map(|light| (light, true));
    let intensity = (1..=PANEL).map(|light| (light, false));
    let lights: Vec<_> = colour.chain(intensity).take(count).collect();
    assert_eq!(lights.len(), count, "the panel has {count} lights to hold");
    let group = Text::new("fill").unwrap();
    for property in lights.chunk_by(|one, next| one.1 == next.1) {
        for run in property.chunks(engine_core::Members::MOST) {
            let members: Vec<_> = run
                .iter()
                .map(|&(light, _)| engine_core::Member::Light { light })
                .collect();
            sender
                .send(Command::SetGroup {
                    name: group,
                    members: engine_core::MemberList::Fits(
                        engine_core::Members::new(&members).unwrap(),
                    ),
                })
                .unwrap();
            let target = Target::Group { group };
            let hold = if run[0].1 {
                green_11(target)
            } else {
                Command::SetIntensity {
                    target,
                    intensity: u16::MAX,
                }
            };
            assert_eq!(sender.send(hold), Ok(()), "{} lights", run.len());
        }
    }
}

#[test]
fn direct_grabs_beside_a_wave_at_the_room_of_the_cue_stacks_end_and_release() {
    let (mut engine, mut sender, wakes) = playing_strip();
    let press = |light| green_11(Target::Light { light });
    let mut grabs = Vec::new();
    // The playing Wave fills the room of the cue stacks. The programmer has the rest of
    // the work limit (WORK-RESERVE). Five distinct grabs each book their write, their
    // possible EndGrab and their final release: 3 visits. More holds take the lights
    // that fit in the rest, and one more light does not fit.
    for light in [1, 3, 5, 7, 9] {
        let engine::Begun::Grabbed { grab } = sender.begin(press(light), &[]).unwrap() else {
            panic!("a direct press returns a grab");
        };
        grabs.push(grab);
    }
    let free = looks::WORK_LIMIT - looks::play_work(sender.looks().plan(1).unwrap().work());
    hold_lights(&mut sender, free / 3 - grabs.len());
    let tail = sender.sent();
    assert_eq!(
        sender.send(press(11)),
        Err(Unsent::Refused(engine_core::Refusal::WorkLimit))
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
fn a_fragmented_fixture_release_fits_in_one_wake() {
    let pixels = 3200;
    let (mut engine, mut sender, wakes, _) = strip(pixels, 19);
    let target = Target::Fixture { fixture: 1 };
    sender.send(green_11(target)).unwrap();

    // Leave 1,600 single-light runs held in one fixture.
    let group = Text::new("evens").unwrap();
    let evens: Vec<_> = (2..=pixels)
        .step_by(2)
        .map(|light| engine_core::Member::Light { light })
        .collect();
    for members in evens.chunks(engine_core::Members::MOST) {
        sender
            .send(Command::SetGroup {
                name: group,
                members: engine_core::MemberList::Fits(engine_core::Members::new(members).unwrap()),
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
