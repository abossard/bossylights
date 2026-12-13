//! The saved look graph through the public API of the crate.

use engine_core::*;
use looks::Looks;
use rig::{Patch, Whole};
use std::num::NonZeroU16;
use std::sync::Arc;
use std::time::Duration;

fn empty() -> Patch {
    Patch::new(
        Universes::new(1).unwrap(),
        Lights::new(32).unwrap(),
        Whole(|_| NonZeroU16::MIN),
    )
}

fn patch() -> Patch {
    empty()
        .update(
            PatchCommand::PatchStrip {
                name: Text::new("strip").unwrap(),
                pixels: Pixels::try_from(3).unwrap(),
                color: Color::Rgb,
                at: ChannelNumbers {
                    universe: 1,
                    address: 1,
                },
            },
            &[],
        )
        .unwrap()
        .0
        .unwrap()
}

fn wave(
    look: u16,
    target: engine_core::WaveTarget,
    period: u8,
    palette: engine_core::Palette,
) -> SavedLook {
    SavedLook {
        look,
        name: Text::new("wave").unwrap(),
        definition: Definition::Pattern(engine_core::Pattern::Wave {
            target,
            period: Period::new(period).unwrap(),
            palette,
        }),
    }
}

#[test]
fn wave_checks_every_target_even_with_a_single_swatch() {
    use engine_core::{Member, Members, Palette, Property, Rgb, Swatches, WaveTarget};
    let definition = br##"<FixtureDefinition><Manufacturer>Desk</Manufacturer><Model>Wash</Model><Type>Other</Type>
        <Channel Name="Wheel"><Group Byte="0">Colour</Group><Capability Min="0" Max="255" Preset="ColorMacro" Res1="#ff0000">Red</Capability></Channel>
        <Channel Name="Dimmer" Preset="IntensityDimmer"/>
        <Mode Name="Wheel"><Channel Number="0">Wheel</Channel></Mode>
        <Mode Name="Dimmer"><Channel Number="0">Dimmer</Channel></Mode>
        </FixtureDefinition>"##;
    let fixture = fixture_library::parse("desk.qxf", definition).unwrap();
    let name = Text::new("wash").unwrap();
    let palette = Palette::Inline(
        Swatches::new(&[Rgb {
            red: 65535,
            green: 0,
            blue: 0,
        }])
        .unwrap(),
    );
    for mode in ["Wheel", "Dimmer"] {
        let with_wash = patch()
            .update(
                PatchCommand::Patch {
                    name,
                    maker: Text::new("Desk").unwrap(),
                    model: Text::new("Wash").unwrap(),
                    mode: Text::new(mode).unwrap(),
                    at: ChannelNumbers {
                        universe: 1,
                        address: 44,
                    },
                },
                core::slice::from_ref(&fixture),
            )
            .unwrap()
            .0
            .unwrap();
        let combined = with_wash
            .update(
                PatchCommand::SetGroup {
                    name,
                    members: Members::new(&[
                        Member::Light { light: 1 },
                        Member::Fixture { fixture: 2 },
                    ])
                    .unwrap(),
                },
                &[],
            )
            .unwrap()
            .0
            .unwrap();
        for (target, reason) in [
            (WaveTarget::Matrix { fixture: 2 }, Refusal::NoMatrix),
            (
                WaveTarget::Group { group: name },
                Refusal::Unsupported {
                    light: 4,
                    property: Property::Colour,
                },
            ),
        ] {
            assert_eq!(
                Looks::new().put(wave(8, target, 4, palette), &combined),
                Err(reason),
                "{mode}"
            );
        }
    }
}

/// Cue stack 1 with two cues, and cue stack 2 with its own Cue 1 and a Cue 2 that refers to
/// cue stack 1, in the Order `order` and the timing `timing` of cue stack 1.
fn stacks(order: ChaseOrder, timing: StackTiming) -> Looks {
    let percent = Real::of(u16::MAX, 100).unwrap();
    let cue = |colour: CueColour| {
        Cue::new(&[CueEntry {
            light: 1,
            count: 3,
            values: CueValues {
                colour: Some(colour),
                ..CueValues::default()
            },
        }])
        .unwrap()
    };
    let none = Real::default();
    let red = cue(CueColour {
        red: percent,
        green: none,
        blue: none,
    });
    let blue = cue(CueColour {
        red: none,
        green: none,
        blue: percent,
    });
    let saved = |look, cue| SavedLook {
        look,
        name: Text::new("stack").unwrap(),
        definition: Definition::Cue(cue),
    };
    let patch = patch();
    Looks::new()
        .put(saved(1, red), &patch)
        .unwrap()
        .record_cue(1, blue, &patch)
        .unwrap()
        .put(saved(2, blue), &patch)
        .unwrap()
        .refer(2, 1, &patch)
        .unwrap()
        .with_chase_order(1, order, &patch)
        .unwrap()
        .with_timing(1, timing, &patch)
        .unwrap()
}

#[test]
fn a_note_does_not_compile_the_plans_again() {
    let looks = stacks(ChaseOrder::OneTime, StackTiming::Chase);
    let verse = Text::new("Verse").unwrap();
    // A cue with its own values, in the cue stack that is referred to, in the cue stack that
    // refers to it, and the cue that refers.
    for at in [(1, 1), (1, 2), (2, 1), (2, 2)] {
        let next = looks.note(at, verse).unwrap();
        assert_ne!(next.all(), looks.all(), "{at:?}");
        for look in [1, 2] {
            assert!(
                Arc::ptr_eq(&looks.plan(look).unwrap(), &next.plan(look).unwrap()),
                "{at:?} {look}"
            );
        }
        assert_eq!(looks.replaced_bytes(&next), 0, "{at:?}");
    }
}

#[test]
fn a_fade_out_compiles_the_plan_again_only_in_the_order_one_time() {
    let none = empty();
    let patch = patch();
    let seconds = Real::of(u16::MAX, 2).unwrap();
    for (order, timing) in [
        (ChaseOrder::Loop, StackTiming::Chase),
        (ChaseOrder::PingPong, StackTiming::Chase),
        (ChaseOrder::Random, StackTiming::Chase),
        (ChaseOrder::Loop, StackTiming::Cue),
        (ChaseOrder::OneTime, StackTiming::Cue),
        (ChaseOrder::OneTime, StackTiming::Chase),
    ] {
        let case = format!("{order:?} {timing:?}");
        let looks = stacks(order, timing);
        let kept = |next: &Looks| {
            [1, 2]
                .into_iter()
                .all(|look| Arc::ptr_eq(&looks.plan(look).unwrap(), &next.plan(look).unwrap()))
        };
        if order == ChaseOrder::OneTime {
            // The plan compiles against the patch: a patch with no light refuses it.
            assert_eq!(
                looks.with_fade_out(1, seconds, &none).err(),
                Some(Refusal::NoSuchLight),
                "{case}"
            );
            let next = looks.with_fade_out(1, seconds, &patch).unwrap();
            assert_eq!(next.fade_out(1), seconds, "{case}");
            // Only a play that stops by itself holds the Fade out.
            if timing == StackTiming::Chase {
                assert!(!Arc::ptr_eq(
                    &looks.plan(1).unwrap(),
                    &next.plan(1).unwrap()
                ));
                assert!(looks.replaced_bytes(&next) > 0, "{case}");
                assert_eq!(
                    next.plan(1).unwrap().ended(Duration::MAX),
                    Some(seconds.duration()),
                    "{case}"
                );
            } else {
                assert!(kept(&next), "{case}");
                assert_eq!(looks.replaced_bytes(&next), 0, "{case}");
            }
        } else {
            // The plans do not compile: the patch with no light does not refuse it.
            let next = looks.with_fade_out(1, seconds, &none).unwrap();
            assert_eq!(next.fade_out(1), seconds, "{case}");
            assert!(kept(&next), "{case}");
            assert_eq!(looks.replaced_bytes(&next), 0, "{case}");
        }
    }
}
