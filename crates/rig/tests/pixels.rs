//! Pixels: each head of a bar, a panel or a strip is a light.

mod common;

use engine_core::{ChannelNumbers, Color, Lights, PatchCommand, Pixels, Refusal, Text, Universes};
use rig::Patch;

fn text(text: &str) -> Text {
    Text::new(text).unwrap()
}

const fn at(universe: u16, address: u16) -> ChannelNumbers {
    ChannelNumbers { universe, address }
}

fn strip(pixels: u16, color: Color, universe: u16, address: u16) -> PatchCommand {
    PatchCommand::PatchStrip {
        name: text("Strip"),
        pixels: Pixels::try_from(pixels).unwrap(),
        color,
        at: at(universe, address),
    }
}

#[test]
fn a_strip_that_does_not_fit_is_refused() {
    let few = Lights::new(300).unwrap();
    // (pixels, colour, universe, address, why not)
    let cases = [
        (301, Color::Rgbw, 1, 1, Refusal::NoLightsLeft),
        (60_000, Color::Rgb, 1, 1, Refusal::NoLightsLeft),
        (300, Color::Rgb, 1, 0, Refusal::NoSuchAddress),
        (
            1,
            Color::Rgb,
            2,
            1,
            Refusal::NoSuchUniverse { universes: 1 },
        ),
    ];
    for (pixels, color, universe, address, expected) in cases {
        let empty = Patch::new(Universes::ONE, few, common::whole());
        let refused = empty.update(strip(pixels, color, universe, address), &[]);
        assert_eq!(refused.err(), Some(expected), "{pixels} {color:?}");
    }
}
