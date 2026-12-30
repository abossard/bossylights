//! The attribute, the selection and the page of Channels of the programmer, as each window and the
//! MIDI controller share them (APC-PROGRAMMER).

use crate::{ActiveCue, Band, UpdateSource};
use alloc::string::String;
use alloc::vec::Vec;
use engine_core::room::{PlaceAct, StripAct};
use engine_core::{
    ChannelRuns, Control, HeldLight, Kind, Level, Members, PaletteKind, Property, Real, Text, Value,
};
use rig::{ControlLines, ControlPlace};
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
}

/// What a hand did with a control of the programmer (INTENT-ONLY). It names no fixture and no other
/// part of the value: the engine finds the selection, the parts that the programmer holds, and the
/// commands.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Act {
    /// The fader of one value goes to the word `to`: 65,535 is its top.
    Move {
        #[cfg_attr(feature = "ts", ts(inline))]
        fader: Linear,
        to: u16,
    },
    /// The fader of a channel over the values `band` goes `by` steps of one percent from the value
    /// that the channel has now. Each step gives another DMX value until the end of `band`, also
    /// when it has less than 100 values.
    Step { channel: u16, band: Band, by: i16 },
    /// A control that has the whole value: the XY pad, a gobo, the intensity.
    Set(Value),
    /// The moving heads of `members` that have a place in the room look at the point `at`, in mm. With
    /// `to`, they look along the line from `at` to `to`. The engine calculates the pan and the tilt of
    /// each head from its place and its travel. Each of `groups` with no fixture looks there too.
    Aim {
        #[cfg_attr(feature = "ts", ts(type = "Array<Member>"))]
        members: Members,
        #[cfg_attr(feature = "ts", ts(type = "Array<string>"))]
        groups: Vec<Text>,
        at: [i32; 3],
        to: Option<[i32; 3]>,
    },
    /// The channels, from 1 in the fixture, get the DMX value.
    SetChannels {
        #[cfg_attr(feature = "ts", ts(type = "Array<[number, number]>"))]
        channels: ChannelRuns,
        value: u8,
    },
    /// The programmer lets the channels go in `fade` seconds.
    ReleaseChannels {
        #[cfg_attr(feature = "ts", ts(type = "Array<[number, number]>"))]
        channels: ChannelRuns,
        fade: Real,
    },
    /// The programmer lets the selection go in `fade` seconds, or all when nothing is selected.
    Release { fade: Real },
    /// The hand pressed the step `step` of a control: it goes to the selection, and 0 is Off. A
    /// second press on the step that the programmer holds lets the control go in `fade` seconds.
    Press {
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        control: Control,
        step: u8,
        fade: Real,
    },
    /// The programmer lets the value of 1 control of the selection go in `fade` seconds. The
    /// control of a part of the colour, of the position or of the intensity lets that value go.
    ReleaseControl {
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        control: Control,
        fade: Real,
    },
    /// The palette `name` of the kind `kind`, in `fade` seconds.
    Apply {
        #[cfg_attr(feature = "ts", ts(inline))]
        kind: PaletteKind,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
        fade: Real,
    },
    /// The selected fixtures become the group `name`.
    StoreGroup {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
    },
    /// The held colour of the first selected fixture with a colour becomes the colour palette `name`.
    StoreColour {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
    },
    /// The held position of each selected fixture becomes the position palette `name`.
    StorePositions {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
    },
    /// The selected fixtures get another place in the room of the Visualizer (VISUALIZER-ROOM).
    Place(PlaceAct),
    /// The selected strips and panels get another form in the room of the Visualizer (STRIPS).
    Strip(StripAct),
    /// Confirm of Update: each held value of `lines` goes into its palette or its cue, and a value
    /// that no cue controls goes into `cue`, when the operator selected one.
    Confirm {
        #[cfg_attr(feature = "ts", ts(inline))]
        lines: Vec<UpdateLine>,
        #[cfg_attr(feature = "ts", ts(type = "{ stack: number, cue: number } | null"))]
        cue: Option<ActiveCue>,
    },
}

impl Act {
    /// What the act is to the engine, as [`engine_core::Command::kind`] of its commands: a store is
    /// an edit.
    pub const fn kind(&self) -> Kind {
        match self {
            Self::Move { .. }
            | Self::Step { .. }
            | Self::Set(_)
            | Self::Aim { .. }
            | Self::Press { .. }
            | Self::SetChannels { .. }
            | Self::Apply { .. } => Kind::Hold,
            Self::ReleaseChannels { .. } | Self::Release { .. } | Self::ReleaseControl { .. } => {
                Kind::Release
            }
            Self::StoreGroup { .. }
            | Self::StoreColour { .. }
            | Self::StorePositions { .. }
            | Self::Place(_)
            | Self::Strip(_)
            | Self::Confirm { .. } => Kind::Edit,
        }
    }
}

/// One line of the list of Update, with what the operator selected in it.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct UpdateLine {
    /// The values of the line, as `UpdateSources` gave them. So a cue stack that goes on while the
    /// list shows does not change the cue that takes them.
    #[cfg_attr(
        feature = "ts",
        ts(type = "Extract<Reply, { UpdateSources: unknown }>[\"UpdateSources\"][\"sources\"]")
    )]
    pub sources: Vec<UpdateSource>,
    /// Whether a value that the cue has from a palette goes into the palette, and not into the cue.
    pub palette: bool,
}

/// A value of the programmer that one fader sets.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Linear {
    /// A control, by its number.
    Control(#[cfg_attr(feature = "ts", ts(type = "number"))] Control),
    /// A channel, from 1 in the fixture, over the values `band`: the speeds of a channel, or all of
    /// its values.
    Channel { channel: u16, band: Band },
}

/// What a control of the MIDI controller set: the fader on the screen that has it gets the ring.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(untagged)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Ring {
    Value(#[cfg_attr(feature = "ts", ts(inline))] Linear),
    Level(#[cfg_attr(feature = "ts", ts(inline))] Level),
}

/// A property that a value can set on a fixture, with the attribute of the programmer that has it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Taken {
    pub property: Property,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub attribute: Attribute,
}

/// `properties` with their attributes, where `lines` are the controls. A new type keeps the colour of
/// a fixture with a colour, so its LEDs beside red, green and blue are not in the list.
pub fn taken(properties: &[Property], lines: &ControlLines) -> Vec<Taken> {
    let coloured = properties.contains(&Property::Colour);
    let place = |control: Control| {
        let line = lines.lines().iter().find(|line| line.control == control)?;
        Some(match line.place {
            ControlPlace::Intensity => Attribute::Intensity,
            ControlPlace::Colour if coloured => return None,
            ControlPlace::Colour => Attribute::Colour,
            ControlPlace::Position => Attribute::Position,
            ControlPlace::Beam => Attribute::Beam,
        })
    };
    let one = |&property: &Property| {
        let attribute = match property {
            Property::Intensity => Attribute::Intensity,
            Property::Colour => Attribute::Colour,
            Property::Position => Attribute::Position,
            Property::Gobo(_) => Attribute::Beam,
            Property::Control(control) => place(control)?,
        };
        Some(Taken {
            property,
            attribute,
        })
    };
    let (gobos, others): (Vec<_>, Vec<_>) = (properties.iter().filter_map(one))
        .partition(|taken| matches!(taken.property, Property::Gobo(_)));
    others.into_iter().chain(gobos).collect()
}

/// How the hand sets a control. The window has 1 drawing for each kind.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ControlKind {
    /// A fader from 0 to `most`, with a button for each of `steps` below it.
    Fader,
    /// A button for each of `steps`, and 1 of them is on.
    Buttons,
}

/// A choice of a control.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct StepShown {
    /// What [`Act::Press`] sends. 0 is Off. A strobe, a pulse and a ramp have the same number on each
    /// type, and each other choice has its place in the list.
    pub step: u8,
    pub name: String,
}

impl StepShown {
    #[must_use]
    pub fn off() -> Self {
        Self {
            step: 0,
            name: "Off".into(),
        }
    }
}

/// A control of the attribute that shows, from a line of the configuration (ALL-FADERS). The window
/// draws it by its kind and knows no name.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ControlShown {
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub number: Control,
    pub name: String,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub kind: ControlKind,
    /// The number at its top. Its bottom is 0.
    pub most: u16,
    pub unit: &'static str,
    /// How far one step goes.
    pub step: Real,
    /// Its choices, as the first fixture has them. Off is the first one.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub steps: Vec<StepShown>,
    /// The number of the step that all the selected lights show. `None` when they show none of them or
    /// different ones.
    pub picked: Option<u8>,
    /// The number from which a move starts: `lowest`, and with no number the one at rest.
    pub start: Real,
    /// The lowest and the highest value of the selected lights: what the programmer holds, else what
    /// the light shows before the masters and Blackout. `None` when no light has a number.
    pub lowest: Option<Real>,
    pub highest: Option<Real>,
    /// Whether the programmer holds it on a selected light.
    pub held: bool,
    /// Whether a selected light is at Off.
    pub off: bool,
    /// How many of the selected fixtures have it, and how many are selected.
    pub fixtures: u16,
    pub of: u16,
}

/// What the programmer holds for a group that has no light for it, for example a group with no
/// fixture yet: a fixture that comes into the group takes it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct HeldGroup {
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub group: Text,
    /// As a light with the number 0, which pans 540 and tilts 270 degrees.
    pub held: HeldLight,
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
    /// The selected fixtures with the maker, the model and the mode of the one that `shows`, else of
    /// the first one. The value of a channel goes to them.
    pub alike: &'a [u16],
    /// The first channel of the page of the attribute Channels, from 1 in the fixture.
    pub channel: u16,
    /// The first selected fixture that has the attribute: the view Programmer shows its controls.
    /// `None` when no selected fixture has the attribute.
    pub shows: Option<u16>,
    /// The light, from 1, whose values the faders of Intensity, Colour and Position show: the first
    /// selected light of the fixture that `shows` which has the attribute. `None` for the others.
    pub light: Option<u32>,
    /// How many of the selected fixtures take a colour palette.
    pub coloured: u16,
    /// What the programmer holds for groups that have no light for it.
    pub groups: &'a [HeldGroup],
    /// The controls of the attribute that a selected fixture has, by their number. A selected group
    /// with no fixture has each fader.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub controls: &'a [ControlShown],
    /// What the last change on the MIDI controller set. Each press ends it.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub ring: &'a [Ring],
}
