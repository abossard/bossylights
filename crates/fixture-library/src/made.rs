//! A type with no definition file: the operator says what each of its channels does.

use crate::model::{Byte, Channel, Declared, Degrees, Dimming, Fixture, Kind, Mode};
use alloc::string::String;
use alloc::vec::Vec;

/// The travel of a head whose type does not say it, in degrees.
const TRAVEL: Degrees = Degrees {
    pan: 540,
    tilt: 270,
};

impl Channel {
    /// The channel `name`, declared with the `preset` and the `group` of a definition file.
    #[must_use]
    pub fn declared(name: String, preset: Option<&str>, group: Option<&str>) -> Self {
        let fine = preset.is_some_and(|preset| preset.ends_with("Fine"));
        Self {
            name,
            declared: Declared {
                preset: preset.map(String::from),
                group: group.map(String::from),
                ..Declared::default()
            },
            byte: if fine { Byte::Fine } else { Byte::Coarse },
            default: None,
            direction: None,
            ranges: Vec::new(),
        }
    }

    /// The same channel for fog: its dimmer gives no light.
    #[must_use]
    pub fn of_fog(mut self) -> Self {
        self.declared.dimming = Dimming::Fog;
        self
    }
}

impl Fixture {
    /// The type `model` of `maker` with 1 mode, `mode`, that has `channels`.
    #[must_use]
    pub fn made(
        (maker, model, mode): (&str, &str, &str),
        kind: Kind,
        mut channels: Vec<Channel>,
    ) -> Self {
        crate::open::set_leds(&mut channels);
        Self {
            maker: maker.into(),
            model: model.into(),
            modes: Vec::from([Mode {
                name: mode.into(),
                channels,
                pixels: Vec::new(),
                beams: Vec::new(),
                layout: None,
                degrees: (kind == Kind::MovingHead).then_some(TRAVEL),
            }]),
            kind,
            refused: Vec::new(),
            warnings: Vec::new(),
        }
    }
}
