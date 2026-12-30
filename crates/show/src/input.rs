use alloc::string::String;
use engine_core::Text;
use serde::{Deserialize, Serialize};

/// A MIDI controller that the operator uses. The show has it also while it is not plugged in.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, default)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Input {
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub name: Text,
    /// `None` for a port that fits the profile: an old show has no port.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub port: Option<Port>,
    /// The name of its MIDI profile.
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub profile: Text,
    /// The text of a profile file that the operator loaded. It is the profile then.
    pub own: Option<String>,
    /// The id of the page of Execute that it shows. `None` for the page that the desk shows.
    pub page: Option<u32>,
}

/// A MIDI port of the computer.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Port {
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub name: Text,
    /// The number that macOS gives it: 2 controllers of the same kind have the same name.
    pub id: i32,
}
