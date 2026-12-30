//! The MIDI controllers, and what they mirror, as the desk sees it.

use alloc::string::String;
use engine_core::{MappingAction, Text};
use measure::Summary;
use serde::Serialize;
use show::Port;

/// The MIDI controllers and the place that they mirror (Q37).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Controller<'a> {
    /// The profile of the first controller that works. `None` while there is none.
    pub name: Option<&'a str>,
    /// Those of the show in the order of their ids, then those that nothing uses.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub devices: &'a [Device],
    /// How many times the controller showed another page. The desk shows `page` when it goes up.
    pub turn: u32,
    /// The layout that the desk shows.
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub layout: Text,
    /// The id of the page of Execute that the desk shows ([`crate::ShownPage`]).
    pub page: u32,
    /// What the next control that fits gets with Learn. `None` while Learn waits for none.
    pub learn: Option<MappingAction>,
}

/// A MIDI controller that is plugged in, or that the show has.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Device {
    /// The port with its cable, else the port that the show has.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub port: Option<Port>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub state: DeviceState,
    /// Its id in the show. `None` while nothing uses it.
    pub input: Option<u32>,
    /// Its name in the show. A controller that nothing uses has the name of its profile, else of its port.
    pub name: String,
    /// The name of its MIDI profile. The desk proposes it for a controller that nothing uses.
    pub profile: String,
    /// The id of the page of Execute that it shows. `None` for the page that the desk shows.
    pub page: Option<u32>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum DeviceState {
    /// It is there, and nothing uses it.
    Found,
    /// The desk opens its port.
    Opening,
    /// Its port is open.
    Answers,
    /// Its port is not there.
    Lost,
}

/// A MIDI profile that the operator can select.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ProfileName {
    pub name: String,
    pub maker: String,
}

/// A control of a MIDI profile.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ProfileControl {
    pub name: String,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub kind: ProfileKind,
    /// Its column and its row in the drawing.
    pub place: Option<[u16; 2]>,
    /// Its message, for example "CC 7, channel 2".
    pub sends: String,
    /// What it does with no mapping.
    pub first: Option<MappingAction>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ProfileKind {
    Pad,
    Key,
    Shift,
    Fader,
    Knob,
}

/// The latency of a MIDI controller of the show.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ControllerLoad {
    pub name: String,
    /// The time from its message to the command. `None` before its first command.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub latency: Option<Summary>,
}
