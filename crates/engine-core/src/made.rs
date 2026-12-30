//! A fixture type that the operator made: a name, and what each of its channels does.

use crate::Text;
use crate::api::List;
use serde::{Deserialize, Serialize};

/// What the operator can say that a channel does.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Work {
    NotUsed,
    Dimmer,
    Strobe,
    Red,
    Green,
    Blue,
    White,
    Amber,
    Uv,
    Lime,
    Cyan,
    Magenta,
    Yellow,
    ColourWheel,
    Pan,
    PanFine,
    Tilt,
    TiltFine,
    /// Of pan and tilt.
    Speed,
    Gobo,
    Prism,
    Focus,
    Zoom,
    Iris,
    Frost,
    /// A program of the fixture.
    Program,
    /// Fog or haze: it gives no light.
    Haze,
    /// Reset, lamp and settings.
    Control,
    Unknown,
}

/// A channel of a type that the operator made. `name`: his own words for it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct MadeChannel {
    pub does: Work,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(type = "string", optional))]
    pub name: Option<Text>,
}

/// A type that the operator made, as the picture has it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct MadeType<'a> {
    pub id: u32,
    pub name: &'a str,
    /// The kind that follows from its channels, as the library names it: "Moving Head".
    pub kind: &'a str,
    pub channels: &'a [MadeChannel],
}

/// The channels of such a type, in their order.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct MadeChannels(List<MadeChannel>);

impl MadeChannels {
    pub fn new(channels: &[MadeChannel]) -> Self {
        Self(List::new(channels))
    }

    pub fn as_slice(&self) -> &[MadeChannel] {
        self.0.as_slice()
    }
}
