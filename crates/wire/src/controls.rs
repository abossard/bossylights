//! The controls of one patched fixture, as `Controls` answers them (#396): every channel in
//! exactly one control, the controls in cells, and the rules of each channel. Plain data
//! that borrows the patched mode; `lowering` fills it in from the lowered mode.

use crate::library::ChannelFunction;
use alloc::vec::Vec;
use engine_core::{ChannelNumbers, Gobo};
use serde::{Deserialize, Serialize};

/// A run of cells with the same controls: the fixture's own (`cell: None`), or cells
/// `cell` to `cell + count - 1`, counted from 0. Its controls and rules are those of its
/// first cell: cell `cell + k` adds `k * stride` to every address. A run stays in one
/// universe.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Cell<'a> {
    pub cell: Option<u16>,
    pub count: u16,
    pub stride: u16,
    pub controls: Vec<Control<'a>>,
    pub channels: Vec<ChannelRule<'a>>,
}

/// One control on screen. A colour picker where channels form a colour, an X/Y pad for pan
/// and tilt, named ranges as buttons, a fader otherwise.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Control<'a> {
    /// Each part a role and its channel, never a fixed set: two whites are two parts.
    Colour { parts: Vec<ColourPart<'a>> },
    /// A head can have only one of the two axes.
    Position {
        pan: Option<Axis<'a>>,
        tilt: Option<Axis<'a>>,
        degrees: Option<Degrees>,
    },
    /// The named ranges of one channel, with its fine byte when it has one.
    Choice {
        label: &'a str,
        value: ControlValue,
        guarded: bool,
        choices: Vec<ChoiceItem<'a>>,
    },
    Level {
        label: &'a str,
        does: ChannelFunction<'a>,
        value: ControlValue,
        guarded: bool,
    },
}

/// A part of a colour: its role and the channel's name.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ColourPart<'a> {
    pub role: ChannelFunction<'a>,
    pub label: &'a str,
    pub value: ControlValue,
}

/// What a control sets: a channel, or a coarse and fine pair as one 16-bit word.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ControlValue {
    Byte {
        channel: ChannelNumbers,
    },
    Word {
        coarse: ChannelNumbers,
        fine: ChannelNumbers,
    },
}

/// Pan or tilt: the positional part of its channel, and the channel's ranges wholly
/// outside it (an endless spin). The positional range itself is not in `beyond`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Axis<'a> {
    pub value: ControlValue,
    pub travel: Band,
    pub beyond: Vec<ChoiceItem<'a>>,
}

/// The whole travel of pan and tilt in degrees, from the fixture file.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Degrees {
    pub pan: u16,
    pub tilt: u16,
}

/// A named range from `low` to `high`: the byte that picks it (the middle of the range,
/// rounded down), the gobo that `SetProperty` takes for it, the limits of a range that
/// sweeps, and what it does when the file says.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ChoiceItem<'a> {
    pub label: &'a str,
    pub low: u8,
    pub high: u8,
    pub byte: u8,
    pub gobo: Option<Gobo>,
    pub band: Option<Band>,
    pub does: Option<Does<'a>>,
}

/// Bytes `low` to `high`, and which way the effect grows across them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Band {
    pub low: u8,
    pub high: u8,
    pub sense: Sense,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Sense {
    Rising,
    Falling,
}

/// A channel with strobes or speeds. `channel` is its number, from 1 in the fixture.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SpeedChannel<'a> {
    pub name: &'a str,
    pub channel: u16,
    /// Whether it flashes the light: the strobes show before the prism.
    pub strobe: bool,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub faders: Vec<SpeedFader<'a>>,
}

/// A strobe or a speed: the values of its channel, from slow to fast.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SpeedFader<'a> {
    pub label: &'a str,
    pub band: Band,
}

/// What a range does, from its QLC+ capability preset.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Does<'a> {
    Open,
    Closed,
    Strobe {
        pace: Pace,
    },
    Colour {
        colour: RangeColour,
    },
    /// A split colour, both halves.
    Colours {
        first: RangeColour,
        second: RangeColour,
    },
    /// A wheel, a gobo or a prism turns, or stops.
    Rotation {
        turn: Turn,
    },
    Prism {
        faces: Option<u8>,
    },
    PrismOff,
    /// The gobo's picture as QLC+ names the file, and whether it shakes.
    Gobo {
        picture: Option<&'a str>,
        shakes: bool,
    },
    LampOn,
    LampOff,
    Reset,
    /// The range sweeps what its channel does.
    Runs {
        direction: Direction,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct RangeColour {
    pub red: u8,
    pub green: u8,
    pub blue: u8,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Direction {
    Up,
    Down,
}

/// How fast something flashes or turns. `Hertz` in millihertz.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Pace {
    Unsaid,
    Goes { direction: Direction },
    Random,
    Hertz { from: u32, to: u32 },
    RandomGoes { direction: Direction },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Turn {
    Stop,
    Indexed,
    Clockwise { pace: Pace },
    CounterClockwise { pace: Pace },
}

/// The rules of one channel, as the engine mixes it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ChannelRule<'a> {
    pub channel: ChannelNumbers,
    pub name: &'a str,
    pub function: ChannelFunction<'a>,
    /// Its value when nothing sets it.
    pub rest: u8,
    /// Its value under Blackout.
    pub dark: u8,
    pub change: Change,
    pub ties: Ties,
    pub follows: ChannelFollows,
    pub travel: Band,
    /// The other half of its 16-bit pair.
    pub pair: Option<ChannelNumbers>,
    /// The channel it acts on (a fine control, a dimmer of one emitter).
    pub acts_on: Option<ChannelNumbers>,
    /// What each part of its values does, as its file names it, lowest first.
    #[cfg_attr(
        feature = "ts",
        ts(type = "Array<{ low: number, high: number, label: string }>")
    )]
    pub ranges: Vec<ChannelRange<'a>>,
    /// Whether it can turn a laser on: then it has no fader in Beam. Not in the answer.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub laser: bool,
}

/// What a channel does from the value `low` to the value `high`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct ChannelRange<'a> {
    pub low: u8,
    pub high: u8,
    pub label: &'a str,
}

/// Between two values: a fade or a jump.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Change {
    Fade,
    Jump,
}

/// Two sources on the channel: the latest wins, or the highest.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Ties {
    Latest,
    Highest,
}

/// Whether the Master and Blackout move the channel.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ChannelFollows {
    pub master: bool,
    pub blackout: bool,
}
