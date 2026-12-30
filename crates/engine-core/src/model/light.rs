//! What a light can be told: one value per property, or nothing. Who wins a property
//! is decided in `mix.rs`; how a value reaches a channel, by the Rig's writers in
//! `resolve.rs`. Nothing here knows a fixture or a channel.
//!
//! | Property | Value | 16 bits are 0 to 1 |
//! |---|---|---|
//! | intensity | how bright | yes |
//! | colour | red, green and blue: one colour, whether a fixture mixes it or picks it on a wheel | yes |
//! | position | pan and tilt, always together | yes |
//! | control, one per line of the configuration ([`Control`]) | how much, or a choice | its amount |
//! | gobo, one per wheel | the slot on that wheel, counted from 1: 0 is not read | no: a choice |
//!
//! Absent (`None`) lets another source through. Zero and black are values: they claim
//! the property.

use crate::model_controls::{Control, ControlValue, Controls, Setting};
use core::num::NonZeroU8;
use serde::{Deserialize, Deserializer, Serialize};

/// One property of a light: one winner each, never half of one. Each gobo wheel is its
/// own property: two wheels show two gobos at once.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(from = "ReadProperty")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Property {
    Intensity,
    Colour,
    Position,
    Gobo(Wheel),
    /// What the line of the configuration with this number moves (ALL-FADERS).
    Control(#[cfg_attr(feature = "ts", ts(type = "number"))] Control),
}

impl Property {
    /// How many properties have a type of their own: all but the controls.
    pub const TYPED: usize = 3 + Wheel::COUNT;

    /// Every property, in the order of [`Light`]'s fields, gobo wheel 1 first, then the
    /// controls by number. The colour comes before each control, which can be a part of it.
    #[expect(
        clippy::indexing_slicing,
        reason = "a wrong place does not compile in a constant"
    )]
    pub const ALL: [Self; Self::TYPED + Control::COUNT] = {
        let mut all = [Self::Intensity; Self::TYPED + Control::COUNT];
        all[1] = Self::Colour;
        all[2] = Self::Position;
        all[3] = Self::Gobo(Wheel(1));
        all[4] = Self::Gobo(Wheel(2));
        all[5] = Self::Gobo(Wheel(3));
        let mut at = 0;
        while at < Control::COUNT {
            all[Self::TYPED + at] = Self::Control(Control(at as u8 + 1));
            at += 1;
        }
        all
    };

    /// Its place in [`Property::ALL`].
    pub const fn index(self) -> usize {
        match self {
            Self::Intensity => 0,
            Self::Colour => 1,
            Self::Position => 2,
            Self::Gobo(wheel) => 3 + wheel.index(),
            Self::Control(control) => Self::TYPED + control.index(),
        }
    }
}

/// A [`Property`] as text has it. A take of an old show names the zoom, which is the control
/// [`Control::ZOOM`] now.
#[derive(Deserialize)]
#[serde(rename = "Property")]
enum ReadProperty {
    Intensity,
    Colour,
    Position,
    Zoom,
    Gobo(Wheel),
    Control(Control),
}

impl From<ReadProperty> for Property {
    fn from(read: ReadProperty) -> Self {
        match read {
            ReadProperty::Intensity => Self::Intensity,
            ReadProperty::Colour => Self::Colour,
            ReadProperty::Position => Self::Position,
            ReadProperty::Zoom => Self::Control(Control::ZOOM),
            ReadProperty::Gobo(wheel) => Self::Gobo(wheel),
            ReadProperty::Control(control) => Self::Control(control),
        }
    }
}

/// A gobo wheel of a light, counted from 1 in the definition's order, at most
/// [`Wheel::COUNT`]. Another number is no wheel: refused where it is read.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(try_from = "u8", into = "u8")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Wheel(u8);

impl Wheel {
    /// The most gobo wheels a light has: no mode of the QLC+ library has more. A wheel
    /// past it stays at its channel's default.
    pub const COUNT: usize = 3;

    /// The last wheel: [`Wheel::COUNT`].
    pub const LAST: Self = Self(3);

    /// Wheel `number`, counted from 1, or `None` past [`Wheel::COUNT`].
    pub const fn new(number: u8) -> Option<Self> {
        if number >= 1 && number as usize <= Self::COUNT {
            Some(Self(number))
        } else {
            None
        }
    }

    /// Its place among a light's wheels, wheel 1 at 0.
    pub const fn index(self) -> usize {
        self.0 as usize - 1
    }
}

impl TryFrom<u8> for Wheel {
    type Error = &'static str;

    fn try_from(number: u8) -> Result<Self, Self::Error> {
        Self::new(number).ok_or("a gobo wheel is 1, 2 or 3")
    }
}

impl From<Wheel> for u8 {
    fn from(wheel: Wheel) -> Self {
        wheel.0
    }
}

/// A light's value of each property, `None` where nothing gives one. What a source
/// supplies (sparse), what a light holds, and what it shows once the Mixer decided.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Light {
    #[serde(default)]
    pub intensity: Option<u16>,
    #[serde(default)]
    pub colour: Option<Rgb>,
    #[serde(default)]
    pub position: Option<Position>,
    /// The slot of each gobo wheel, wheel 1 first.
    #[serde(default, deserialize_with = "slots")]
    pub gobos: [Option<u8>; Wheel::COUNT],
    #[serde(default, skip_serializing_if = "Controls::is_empty")]
    #[cfg_attr(
        feature = "ts",
        ts(
            optional,
            type = "Record<number, number | \"Off\" | { Step: number } | { In: { step: number, amount: number } }>"
        )
    )]
    pub controls: Controls,
}

impl Light {
    /// Nothing held: each property shows the definition's default, which is dark unless
    /// the definition says otherwise.
    pub const DARK: Self = Self {
        intensity: None,
        colour: None,
        position: None,
        gobos: [None; Wheel::COUNT],
        controls: Controls::NONE,
    };

    /// Whether it has a value of `property`.
    pub fn has(&self, property: Property) -> bool {
        match property {
            Property::Intensity => self.intensity.is_some(),
            Property::Colour => self.colour.is_some(),
            Property::Position => self.position.is_some(),
            Property::Gobo(wheel) => self.gobo(wheel).is_some(),
            Property::Control(control) => self.controls.has(control),
        }
    }

    /// The slot it holds on `wheel`.
    pub fn gobo(&self, wheel: Wheel) -> Option<u8> {
        self.gobos.get(wheel.index()).copied().flatten()
    }

    /// Its slot on `wheel` set to `slot`.
    fn set_gobo(&mut self, wheel: Wheel, slot: Option<u8>) {
        if let Some(held) = self.gobos.get_mut(wheel.index()) {
            *held = slot;
        }
    }

    /// `self` with the value of `property` taken from `from`, absent where `from` has
    /// none.
    pub fn with(self, property: Property, from: &Self) -> Self {
        let mut light = self;
        match property {
            Property::Intensity => light.intensity = from.intensity,
            Property::Colour => light.colour = from.colour,
            Property::Position => light.position = from.position,
            Property::Gobo(wheel) => light.set_gobo(wheel, from.gobo(wheel)),
            Property::Control(control) => light.controls.set(control, from.controls.get(control)),
        }
        light
    }
}

/// One value of one property: what a direct grab holds.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(from = "ReadValue")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Value {
    Intensity(u16),
    Colour(Rgb),
    Position(Position),
    Gobo(Gobo),
    Control(#[cfg_attr(feature = "ts", ts(inline))] ControlValue),
}

/// A [`Value`] as text has it, with the zoom of an old take.
#[derive(Deserialize)]
#[serde(rename = "Value")]
enum ReadValue {
    Intensity(u16),
    Colour(Rgb),
    Position(Position),
    Zoom(u16),
    Gobo(Gobo),
    Control(ControlValue),
}

impl From<ReadValue> for Value {
    fn from(read: ReadValue) -> Self {
        match read {
            ReadValue::Intensity(level) => Self::Intensity(level),
            ReadValue::Colour(rgb) => Self::Colour(rgb),
            ReadValue::Position(position) => Self::Position(position),
            ReadValue::Zoom(level) => Self::Control(ControlValue {
                control: Control::ZOOM,
                setting: Setting::Amount(level),
            }),
            ReadValue::Gobo(gobo) => Self::Gobo(gobo),
            ReadValue::Control(value) => Self::Control(value),
        }
    }
}

impl Value {
    /// The property it is a value of.
    pub const fn property(self) -> Property {
        match self {
            Self::Intensity(_) => Property::Intensity,
            Self::Colour(_) => Property::Colour,
            Self::Position(_) => Property::Position,
            Self::Gobo(gobo) => Property::Gobo(gobo.wheel),
            Self::Control(value) => Property::Control(value.control),
        }
    }

    /// A light with this value and nothing else.
    pub fn light(self) -> Light {
        let mut light = Light::DARK;
        match self {
            Self::Intensity(level) => light.intensity = Some(level),
            Self::Colour(rgb) => light.colour = Some(rgb),
            Self::Position(position) => light.position = Some(position),
            Self::Gobo(gobo) => light.set_gobo(gobo.wheel, Some(gobo.slot)),
            Self::Control(value) => light.controls.set(value.control, Some(value.setting)),
        }
        light
    }
}

/// A colour, one property of a light.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Rgb {
    pub red: u16,
    pub green: u16,
    pub blue: u16,
}

impl Rgb {
    pub const BLACK: Self = Self {
        red: 0,
        green: 0,
        blue: 0,
    };
    pub const WHITE: Self = Self {
        red: u16::MAX,
        green: u16::MAX,
        blue: u16::MAX,
    };

    /// The part red, green and blue all have: the smallest.
    pub const fn shared(self) -> u16 {
        let least = if self.red < self.green {
            self.red
        } else {
            self.green
        };
        if least < self.blue { least } else { self.blue }
    }
}

/// Where a moving head points: pan and tilt travel together.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Position {
    pub pan: u16,
    pub tilt: u16,
}

/// A gobo: the wheel and the slot on it, both counted from 1 in the definition's order.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Gobo {
    pub wheel: Wheel,
    #[serde(deserialize_with = "slot")]
    pub slot: u8,
}

/// A slot as it is read: counted from 1, so 0 is no slot on any wheel.
fn slot<'de, D: Deserializer<'de>>(read: D) -> Result<u8, D::Error> {
    NonZeroU8::deserialize(read).map(NonZeroU8::get)
}

/// The slot of each wheel as it is read, each counted from 1.
fn slots<'de, D: Deserializer<'de>>(read: D) -> Result<[Option<u8>; Wheel::COUNT], D::Error> {
    <[Option<NonZeroU8>; Wheel::COUNT]>::deserialize(read)
        .map(|slots| slots.map(|slot| slot.map(NonZeroU8::get)))
}
