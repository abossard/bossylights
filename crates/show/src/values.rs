//! What a value says: what it sets, and the setting with its meaning, never a light number or a byte.
//! Only a raw channel has a byte.

use alloc::string::String;
use engine_core::{Control, CueColour, CuePosition, PaletteKind, Real, Setting, Wheel};
use serde::{Deserialize, Serialize};

/// What a value sets.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Of {
    Intensity,
    Colour,
    Position,
    Gobo(#[cfg_attr(feature = "ts", ts(type = "number"))] Wheel),
    /// A control of the configuration.
    Control(#[cfg_attr(feature = "ts", ts(type = "number"))] Control),
    /// A channel of the fixture, counted from 1.
    Raw(u16),
}

/// The kind of a value or an FX in the contents of a cue. `StopFx` is a row that stops the FX below it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ValueKind {
    Intensity,
    Colour,
    Position,
    Beam,
    StopFx,
}

/// A value.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum What {
    /// In the unit of `of`.
    Amount {
        #[cfg_attr(feature = "ts", ts(inline))]
        of: Of,
        at: Real,
    },
    Colour(#[cfg_attr(feature = "ts", ts(inline))] CueColour),
    Position(#[cfg_attr(feature = "ts", ts(inline))] Place),
    Choice {
        #[cfg_attr(feature = "ts", ts(inline))]
        of: Of,
        #[cfg_attr(feature = "ts", ts(inline))]
        is: Is,
        /// In percent, for a choice that has an amount.
        #[serde(skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(optional))]
        amount: Option<Real>,
    },
    /// The values of the palette with this id.
    Palette(u32),
    /// The palette `number` of the patch, from 1.
    PatchPalette {
        #[cfg_attr(feature = "ts", ts(inline))]
        kind: PaletteKind,
        number: u16,
    },
    /// The exact setting of a control.
    Setting {
        #[cfg_attr(feature = "ts", ts(inline))]
        of: Of,
        #[cfg_attr(feature = "ts", ts(inline))]
        setting: Setting,
    },
    /// `channel` counts from 1.
    Raw {
        channel: u16,
        value: u8,
    },
    /// From this cue on, the places have the value below the cue stack: it ends what an earlier cue set (tracking).
    Release(#[cfg_attr(feature = "ts", ts(inline))] Of),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Place {
    /// In degrees.
    Angles(#[cfg_attr(feature = "ts", ts(inline))] CuePosition),
}

/// A choice, with the same meaning on each type of fixture.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Is {
    /// Off, or the open slot of a wheel.
    Open,
    /// `picture` is the name of the file in the fixture library, and `slot` the place on the wheel, from 1.
    Gobo {
        #[serde(skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(optional))]
        picture: Option<String>,
        slot: u8,
    },
    /// The gobo `picture` in the slot `slot` shakes.
    Shake {
        #[serde(skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(optional))]
        picture: Option<String>,
        slot: u8,
    },
    /// A wheel, a gobo or a prism turns, or stops.
    Turn(#[cfg_attr(feature = "ts", ts(inline))] Turn),
    /// 0 faces: the fixture file does not say how many.
    Prism { faces: u8 },
    Flash {
        #[cfg_attr(feature = "ts", ts(inline))]
        kind: Flash,
        #[serde(default, skip_serializing_if = "core::ops::Not::not")]
        #[cfg_attr(feature = "ts", ts(as = "Option<bool>", optional))]
        random: bool,
    },
    /// A choice with no meaning that types share, by its name in the fixture file.
    Named(String),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Turn {
    Stop,
    Clockwise,
    CounterClockwise,
    /// The amount is the angle.
    Index,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Flash {
    Strobe,
    Pulse,
    RampUp,
    RampDown,
}
