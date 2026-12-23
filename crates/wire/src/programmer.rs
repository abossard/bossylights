//! The attribute, the selection and the page of Channels of the programmer, as each window and the
//! MIDI controller share them (APC-PROGRAMMER).

use crate::Band;
use engine_core::{Level, Text};
use serde::{Deserialize, Serialize};

/// An attribute of the programmer: the view Programmer shows the controls of one.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Attribute {
    #[default]
    Intensity,
    Colour,
    Position,
    Beam,
    #[serde(rename = "FX")]
    Fx,
    Channels,
    Palettes,
}

impl Attribute {
    /// In the order of the view Attribute.
    pub const ALL: [Self; 7] = [
        Self::Intensity,
        Self::Colour,
        Self::Position,
        Self::Beam,
        Self::Fx,
        Self::Channels,
        Self::Palettes,
    ];
}

/// What a press in the programmer selects.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Select {
    /// The attribute that shows.
    Attribute {
        #[cfg_attr(feature = "ts", ts(inline))]
        attribute: Attribute,
    },
    /// The button of a fixture.
    Fixture { fixture: u16 },
    /// The button of a group.
    Group {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        group: Text,
    },
    /// The page of the attribute Channels that starts at this channel, from 1 in the fixture.
    Channel { channel: u16 },
    /// The selection got a value: the next press on a fixture starts a new selection.
    Applied,
}

/// A value of the programmer that one fader sets.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Linear {
    Intensity,
    Red,
    Green,
    Blue,
    Pan,
    Tilt,
    Zoom,
    /// A channel, from 1 in the fixture, over the values `band`: the speeds of a channel, or all of
    /// its values.
    Channel {
        channel: u16,
        band: Band,
    },
}

/// What a control of the MIDI controller set: the fader on the screen that has it gets the ring.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(untagged)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Ring {
    Value(#[cfg_attr(feature = "ts", ts(inline))] Linear),
    Level(#[cfg_attr(feature = "ts", ts(inline))] Level),
}

/// The attribute that shows and the selection: what the values of the programmer go to.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Programmer<'a> {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub attribute: Attribute,
    /// The selected fixtures, in the order of selection.
    pub fixtures: &'a [u16],
    /// The group whose button selected them, `None` for fixtures that were selected one by one.
    #[cfg_attr(feature = "ts", ts(type = "string | null"))]
    pub group: Option<Text>,
    /// Whether the selection got a value: the next press on a fixture starts a new selection.
    pub applied: bool,
    /// The selected fixtures with the maker, the model and the mode of the first one. The value
    /// of a channel goes to them.
    pub alike: &'a [u16],
    /// The first channel of the page of the attribute Channels, from 1 in the fixture.
    pub channel: u16,
    /// What the last change on the MIDI controller set. Each press ends it.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub ring: &'a [Ring],
}
