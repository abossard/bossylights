//! The MIDI controllers, and what they mirror, as the desk sees it.

use crate::{Linear, Select};
use alloc::string::String;
use alloc::vec::Vec;
use engine_core::{ButtonFunction, GridCell, Level, MappingAction, Text};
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
    /// How many times a control or a button of a page changed the selection of the programmer. The desk
    /// takes that selection when it goes up.
    pub selected: u32,
    /// The cue stack that Go, Back and Stop work on: the one that the operator started or selected last, on
    /// the desk or on a controller. A Flash does not count.
    pub go: Option<u16>,
    /// Record waits for a press on a cell of a page.
    pub records: bool,
    /// How many times a control or a button of a page turned Record on or off. The desk takes `records` when it
    /// goes up.
    pub recorded: u32,
    /// The programmer has something to record.
    pub holds: bool,
    /// How many times a control refused Record because the programmer has nothing to record. The desk says why
    /// when it goes up.
    pub refused: u32,
    /// How many times a pad sent on the other port of its controller. The desk says `other_mode_says` when it goes up.
    pub other_mode: u32,
    pub other_mode_says: &'a str,
    /// The state and the colour of each function that stays on until a later press.
    #[cfg_attr(feature = "ts", ts(as = "Vec<FunctionNow>", inline))]
    pub functions: [FunctionNow; 6],
}

/// A function that can be on, its state and its colour.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct FunctionNow {
    pub function: ButtonFunction,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub state: FunctionState,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub colour: FunctionColour,
}

/// The colour of a function in the window and on the LEDs.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum FunctionColour {
    White,
    Yellow,
    Red,
    Pink,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum FunctionState {
    Off,
    On,
    /// It is on and waits: Record for a cell of a page, Record live for a song that plays.
    Waits,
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
    /// Nothing uses it, and it sent the last message of all such controllers.
    pub pressed: bool,
    /// Nothing uses it, and another controller with a cable has its profile: only a press tells the
    /// operator which one of them this is.
    pub alike: bool,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub test: ControllerTest,
    /// Its faders that do not control their level yet.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub waits: Vec<FaderWaits>,
}

/// A fader that moved, and that controls its level only from `level` on (pickup).
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct FaderWaits {
    pub control: String,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub sets: Level,
    /// The level now, from 0 to 255.
    pub level: u8,
    /// The operator moves it up to get to `level`, else down.
    pub up: bool,
}

/// A test of a controller. It is not in the show, and Stop all ends it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ControllerTest {
    /// Its controls have no function: they only show their messages.
    pub functions_off: bool,
    /// All its LEDs show red, green, blue and white, 1 second each.
    pub leds: bool,
}

impl ControllerTest {
    pub const fn runs(self) -> bool {
        self.functions_off || self.leds
    }
}

/// What a control of a controller shows now, as its LED gives it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct LedShown {
    pub control: String,
    /// Red, green and blue, from 0 to 255.
    pub colour: [u8; 3],
    /// The controller blinks it.
    pub blinks: bool,
}

/// What a control of a controller does now.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ControlFunction {
    /// What a mapping can give a control.
    Act(MappingAction),
    /// The button of this cue stack on the page.
    Button { stack: u16 },
    /// It selects this in the programmer.
    Select(#[cfg_attr(feature = "ts", ts(inline))] Select),
    /// Record waits: a press records the values of the programmer as a new cue of this cue stack, else as a new
    /// cue stack on the free cell of the page at its place.
    Record { stack: Option<u16> },
    /// It sets this value of the programmer.
    Value(#[cfg_attr(feature = "ts", ts(inline))] Linear),
    /// It gives the selected fixtures this colour: red, green and blue, from 0 to 255.
    Colour([u8; 3]),
    /// A pad on a fader of the page: its LED shows the level, and a press does nothing.
    Shows(#[cfg_attr(feature = "ts", ts(inline))] Level),
    /// The Speed cell of this cue stack: a press gives it the next speed.
    Speed { stack: u16 },
}

/// A cell of a page whose pad plays something else, because the pad has a mapping.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct PadNow {
    /// The number of the page, from 1.
    pub page: u16,
    pub cell: GridCell,
    /// `None`: the pad does nothing.
    pub does: Option<ControlFunction>,
}

/// What a control does now, without Shift and with Shift.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ControlNow {
    pub control: String,
    pub does: Option<ControlFunction>,
    pub with_shift: Option<ControlFunction>,
    /// The value of the programmer that this fader sets with no mapping, while its mapping gives it another
    /// function.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub instead: Option<Linear>,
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
    /// Its id in the show. The session log has the load, and no name of the show.
    pub input: u32,
    /// The time from its message to the command. `None` before its first command.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub latency: Option<Summary>,
}
