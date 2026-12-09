//! The saved look graph through the public API of the crate.

use engine_core::*;
use looks::Looks;
use rig::{Patch, Whole};
use std::num::NonZeroU16;

fn patch() -> Patch {
    let empty = Patch::new(
        Universes::new(1).unwrap(),
        Lights::new(32).unwrap(),
        Whole(|_| NonZeroU16::MIN),
    );
    empty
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
