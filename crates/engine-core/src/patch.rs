//! The patch as the API shows it: the commands the patch checks, and a fixture as the
//! picture shows it. The patch itself has names and lists, so it lives off the tick thread
//! (`crates/rig`); this file says what goes in and out.
//!
//! ```text
//! Command --Project::update--> PatchCommand --rig: Patch::update--> new patch, writers,
//!                                                                    EngineCommand
//! ```

use crate::api::Items;
use crate::{ChannelNumbers, Color, Controls, Property, Refusal, Rgb, Text, Value};
use core::fmt;
use core::num::NonZeroU16;
use core::time::Duration;
use serde::de::{Deserializer, Error, SeqAccess, Visitor};
use serde::{Deserialize, Serialize};

/// What a light command names: one light, every light of a fixture, every member of a
/// group, or every member of a list. Counted from 1, as a client sends them. Not checked yet.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[expect(
    clippy::large_enum_variant,
    reason = "no heap in a client's command: the members travel in place (`Members::MOST` says why)"
)]
pub enum Target {
    Light {
        light: u16,
    },
    Fixture {
        fixture: u16,
    },
    Group {
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        group: Text,
    },
    /// Every light of each member, as in a group: the fixtures that the programmer selects
    /// one by one. More than [`Members::MOST`] is not a command.
    Members {
        #[cfg_attr(feature = "ts", ts(type = "Array<Member>"))]
        members: Members,
    },
}

impl Target {
    /// The group that it names.
    pub const fn group(&self) -> Option<Text> {
        match *self {
            Self::Group { group } => Some(group),
            Self::Light { .. } | Self::Fixture { .. } | Self::Members { .. } => None,
        }
    }
}

/// One member of a group: a light, or every light of a fixture. Counted from 1.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Member {
    Light { light: u16 },
    Fixture { fixture: u16 },
}

/// The members of a group in their order, in place: at most [`Members::MOST`]. A client
/// sends them as a list; a longer one is not a command.
#[derive(Clone, Copy)]
pub struct Members {
    len: u16,
    members: [Member; Members::MOST],
}

impl Members {
    /// The most members of one group: 512. A member that is a fixture counts once,
    /// however many lights it has, so a strip of any length is one member.
    ///
    /// Why a limit: `engine-core` has no heap, so a client's command carries the members
    /// in place, 4 bytes each: 512 make [`crate::Command`] about 2 KB, moved once per
    /// request, off the tick thread. More are refused at set group
    /// ([`crate::Refusal::TooManyMembers`]), never at set light: a set on a group of any
    /// size reaches the tick thread in one wake.
    pub const MOST: usize = 512;

    /// `None` when there are more than [`Members::MOST`].
    pub fn new(members: &[Member]) -> Option<Self> {
        let mut all = [Member::Light { light: 0 }; Self::MOST];
        all.get_mut(..members.len())?.copy_from_slice(members);
        Some(Self {
            len: u16::try_from(members.len()).ok()?,
            members: all,
        })
    }

    pub fn as_slice(&self) -> &[Member] {
        self.members
            .get(..usize::from(self.len))
            .unwrap_or_default()
    }
}

impl PartialEq for Members {
    fn eq(&self, other: &Self) -> bool {
        self.as_slice() == other.as_slice()
    }
}

impl Eq for Members {}

impl fmt::Debug for Members {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Debug::fmt(self.as_slice(), f)
    }
}

impl Serialize for Members {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.as_slice().serialize(serializer)
    }
}

impl<'de> Deserialize<'de> for Members {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        match MemberList::deserialize(deserializer)? {
            MemberList::Fits(members) => Ok(members),
            MemberList::TooMany => Err(D::Error::invalid_length(Members::MOST + 1, &List)),
        }
    }
}

/// The members of a group as a client sends them: a list that fits, or one of more than
/// [`Members::MOST`], refused at set group.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(untagged)]
#[expect(
    clippy::large_enum_variant,
    reason = "no heap in a client's command: the members travel in place (`Members::MOST` says why)"
)]
pub enum MemberList {
    Fits(Members),
    TooMany,
}

impl MemberList {
    /// The members, or the refusal of a list of more than [`Members::MOST`].
    pub fn fitting(self) -> Result<Members, Refusal> {
        match self {
            Self::Fits(members) => Ok(members),
            Self::TooMany => Err(Refusal::TooManyMembers {
                most: u16::try_from(Members::MOST).unwrap_or(u16::MAX),
            }),
        }
    }
}

/// Reads a list of members, all of it, past [`Members::MOST`] too.
struct List;

impl<'de> Visitor<'de> for List {
    type Value = MemberList;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "a list of at most {} members", Members::MOST)
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<MemberList, A::Error> {
        let mut members = Members::new(&[]).ok_or_else(|| A::Error::custom("empty"))?;
        while let Some(member) = seq.next_element::<Member>()? {
            let Some(slot) = members.members.get_mut(usize::from(members.len)) else {
                // the rest is read too: a list of the right shape is refused at set group
                while seq.next_element::<Member>()?.is_some() {}
                return Ok(MemberList::TooMany);
            };
            *slot = member;
            members.len += 1;
        }
        Ok(MemberList::Fits(members))
    }
}

impl<'de> Deserialize<'de> for MemberList {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        deserializer.deserialize_seq(List)
    }
}

/// A client's command that the patch checks: it changes the patch, or names a light the
/// patch has. Made from a [`crate::Command`] by [`crate::Project::update`].
/// No heap: `Patch` carries its four names in place, and `SetGroup` its members.
/// Moved once per request, off the tick thread.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PatchCommand {
    Patch {
        name: Text,
        maker: Text,
        model: Text,
        mode: Text,
        at: ChannelNumbers,
    },
    PatchMany {
        name: Text,
        maker: Text,
        model: Text,
        mode: Text,
        at: ChannelNumbers,
        quantity: NonZeroU16,
    },
    PatchStrip {
        name: Text,
        pixels: Pixels,
        color: Color,
        at: ChannelNumbers,
    },
    PatchPanel {
        name: Text,
        panel: Panel,
        at: ChannelNumbers,
        quantity: NonZeroU16,
    },
    Move {
        fixtures: Fixtures,
        at: ChannelNumbers,
        in_line: bool,
    },
    ChangeType {
        fixtures: Fixtures,
        maker: Text,
        model: Text,
        mode: Text,
    },
    ChangePanel {
        fixtures: Fixtures,
        panel: Panel,
    },
    Unpatch {
        fixtures: Fixtures,
    },
    Rename {
        fixtures: Fixtures,
        name: Text,
    },
    SetOption {
        fixtures: Fixtures,
        option: FixtureOption,
    },
    /// A new direct grab of `value` on the lights `target` names.
    Grab {
        target: Target,
        value: Value,
    },
    /// Every direct hold of `property` on the lights `target` names let go, with the Fade
    /// `fade`.
    Release {
        target: Target,
        property: Property,
        fade: Duration,
    },
    SetGroup {
        name: Text,
        members: Members,
    },
    RenameGroup {
        from: Text,
        to: Text,
    },
    RemoveGroup {
        name: Text,
    },
    SetGroupGrid {
        name: Text,
        columns: Option<u16>,
        rows: Option<u16>,
    },
    MoveInGroup {
        name: Text,
        member: Member,
        cell: GridCell,
    },
    AddGroupMaster {
        group: Text,
    },
    RemoveGroupMaster {
        group: Text,
    },
    SetColourPalette {
        name: Text,
        colour: Rgb,
    },
    /// `parts` are the controls that are a part of the colour.
    StoreColourPalette {
        name: Text,
        colour: Rgb,
        parts: Controls,
    },
    /// A new direct grab of the colour and of each part of the palette `palette` on the lights `target` names,
    /// with the Fade `fade`.
    ApplyPalette {
        target: Target,
        palette: Text,
        fade: Duration,
    },
    /// A new direct grab of its own position from the position palette `palette` on each
    /// light that `target` names and the palette holds, with the Fade `fade`.
    ApplyPositionPalette {
        target: Target,
        palette: Text,
        fade: Duration,
    },
    RenamePalette {
        kind: PaletteKind,
        from: Text,
        to: Text,
    },
    RemovePalette {
        kind: PaletteKind,
        name: Text,
    },
}

/// The kind of a palette (M8). Each kind has its own names and its own numbers.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum PaletteKind {
    Colour,
    Position,
}

/// What a command does to the names that other parts of the show keep: a cell of Execute
/// and a mapping keep a group by its name. Each of them follows the change with [`Self::group`]
/// and [`Self::group_master`]. A cue and a value of the programmer also keep a palette by its
/// number: they follow the patch.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NameChange {
    GroupRenamed {
        from: Text,
        to: Text,
    },
    /// The group master of the group goes too.
    GroupRemoved {
        group: Text,
    },
    /// The group stays.
    GroupMasterRemoved {
        group: Text,
    },
    PaletteRenamed {
        kind: PaletteKind,
        from: Text,
        to: Text,
    },
    PaletteRemoved,
}

impl NameChange {
    /// The name of the group `group` after the change: `None` when the group goes.
    pub fn group(self, group: Text) -> Option<Text> {
        match self {
            Self::GroupRenamed { from, to } => Some(if from == group { to } else { group }),
            Self::GroupRemoved { group: gone } => Some(group).filter(|group| *group != gone),
            Self::GroupMasterRemoved { .. }
            | Self::PaletteRenamed { .. }
            | Self::PaletteRemoved => Some(group),
        }
    }

    /// The name of the group master of `group` after the change: `None` when it goes.
    pub fn group_master(self, group: Text) -> Option<Text> {
        if self == (Self::GroupMasterRemoved { group }) {
            None
        } else {
            self.group(group)
        }
    }

    /// The name of the palette `palette` of `kind` after the change. A palette that goes keeps it.
    pub fn palette(self, kind: PaletteKind, palette: Text) -> Text {
        match self {
            Self::PaletteRenamed { kind: of, from, to } if (of, from) == (kind, palette) => to,
            Self::PaletteRenamed { .. }
            | Self::PaletteRemoved
            | Self::GroupRenamed { .. }
            | Self::GroupRemoved { .. }
            | Self::GroupMasterRemoved { .. } => palette,
        }
    }

    /// The change that gives the old name back: `None` when the change gives no new name.
    pub const fn back(self) -> Option<Self> {
        match self {
            Self::GroupRenamed { from, to } => Some(Self::GroupRenamed { from: to, to: from }),
            Self::PaletteRenamed { kind, from, to } => Some(Self::PaletteRenamed {
                kind,
                from: to,
                to: from,
            }),
            Self::GroupRemoved { .. } | Self::GroupMasterRemoved { .. } | Self::PaletteRemoved => {
                None
            }
        }
    }

    /// Whether the change takes something out of the show, which Lock refuses.
    pub const fn removes(self) -> bool {
        match self {
            Self::GroupRemoved { .. } | Self::GroupMasterRemoved { .. } | Self::PaletteRemoved => {
                true
            }
            Self::GroupRenamed { .. } | Self::PaletteRenamed { .. } => false,
        }
    }
}

/// How many pixels a generic strip has, or a row or a column of a pixel panel: 1 or more.
/// 0 does not parse.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "u16")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(type = "number"))]
pub struct Pixels(u16);

impl Pixels {
    pub const fn count(self) -> u16 {
        self.0
    }
}

impl TryFrom<u16> for Pixels {
    type Error = &'static str;
    fn try_from(count: u16) -> Result<Self, Self::Error> {
        if count >= 1 {
            Ok(Self(count))
        } else {
            Err("a strip has 1 pixel or more")
        }
    }
}

/// The heads of a bar or a panel in a grid: `width` by `height` cells, one per head.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Layout {
    pub width: u16,
    pub height: u16,
}

/// The options of one fixture (Q11). The default changes nothing.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct FixtureOptions {
    /// The Grand Master does not scale its channels.
    pub exclude_grand_master: bool,
    /// Blackout does not set its channels to dark, but it turns off each laser.
    pub exclude_blackout: bool,
    /// The home value of a channel replaces the value at rest of its definition.
    #[cfg_attr(feature = "ts", ts(type = "Array<Home>"))]
    pub home: Homes,
    /// The pan limits in degrees: a pan outside them goes out as the limit. `None` is the
    /// full travel of its definition.
    pub pan: Option<Limits>,
    /// The tilt limits in degrees, as `pan`.
    pub tilt: Option<Limits>,
    /// The curve that changes the intensity of its lights before their channels take it
    /// (A 12).
    pub dimmer_curve: DimmerCurve,
    /// The highest intensity of its lights at the output, in percent: 0 to 100.
    pub maximum_intensity: u8,
}

/// One option of a fixture, as the hand changes it. The engine keeps the others.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum FixtureOption {
    ExcludeGrandMaster(bool),
    ExcludeBlackout(bool),
    DimmerCurve(DimmerCurve),
    /// In percent.
    MaximumIntensity(u8),
    /// The ends of the pan and of the tilt, in degrees. The other end stays: the limit that the
    /// fixture has, or the end of its travel.
    MinimumPan(u16),
    MaximumPan(u16),
    MinimumTilt(u16),
    MaximumTilt(u16),
    /// The home value of a channel.
    Home {
        channel: u16,
        value: u8,
    },
}

impl FixtureOptions {
    /// The options with `option`. `pan` and `tilt` are the travel of the fixture in degrees. `None`
    /// when a home value has no room.
    pub fn with(mut self, option: FixtureOption, (pan, tilt): (u16, u16)) -> Option<Self> {
        let from = |limits: Option<Limits>, max| limits.unwrap_or(Limits { min: 0, max });
        match option {
            FixtureOption::ExcludeGrandMaster(on) => self.exclude_grand_master = on,
            FixtureOption::ExcludeBlackout(on) => self.exclude_blackout = on,
            FixtureOption::DimmerCurve(curve) => self.dimmer_curve = curve,
            FixtureOption::MaximumIntensity(percent) => self.maximum_intensity = percent,
            FixtureOption::MinimumPan(min) => {
                self.pan = Some(Limits {
                    min,
                    ..from(self.pan, pan)
                });
            }
            FixtureOption::MaximumPan(max) => {
                self.pan = Some(Limits {
                    max,
                    ..from(self.pan, pan)
                });
            }
            FixtureOption::MinimumTilt(min) => {
                self.tilt = Some(Limits {
                    min,
                    ..from(self.tilt, tilt)
                });
            }
            FixtureOption::MaximumTilt(max) => {
                self.tilt = Some(Limits {
                    max,
                    ..from(self.tilt, tilt)
                });
            }
            FixtureOption::Home { channel, value } => {
                self.home = self.home.with(Home { channel, value })?;
            }
        }
        Some(self)
    }
}

impl Default for FixtureOptions {
    fn default() -> Self {
        Self {
            exclude_grand_master: false,
            exclude_blackout: false,
            home: Homes::default(),
            pan: None,
            tilt: None,
            dimmer_curve: DimmerCurve::Linear,
            maximum_intensity: 100,
        }
    }
}

/// The dimmer curve of a fixture (A 12).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum DimmerCurve {
    /// The intensity unchanged.
    Linear,
    /// The square of the intensity: 50% gives 25%.
    SquareLaw,
}

/// The limits of a pan or a tilt in degrees, both included (Q11).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Limits {
    pub min: u16,
    pub max: u16,
}

/// The home value of one channel of a fixture: the channel shows it at rest (Q11).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Home {
    /// Its channel in the mode, counted from 1.
    pub channel: u16,
    pub value: u8,
}

/// The home values of a fixture, in place: at most [`Homes::MOST`]. A client sends them
/// as a list; a longer one is not a command. For a channel set twice, the last counts.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Homes(Items<Home, { Homes::MOST }>);

impl Homes {
    /// The most home values of one fixture: one for each channel of a universe. As for
    /// [`Members::MOST`], a client's command carries them in place, 4 bytes each.
    pub const MOST: usize = 512;

    /// `None` when there are more than [`Homes::MOST`].
    pub fn new(homes: &[Home]) -> Option<Self> {
        Items::new(homes).map(Self)
    }

    pub fn as_slice(&self) -> &[Home] {
        self.0.as_slice()
    }

    /// The home values with `home` in place of the one of its channel. `None` when it has no room.
    fn with(mut self, home: Home) -> Option<Self> {
        let mut held = self.0.as_mut_slice().iter_mut().rev();
        match held.find(|held| held.channel == home.channel) {
            Some(held) => *held = home,
            None => self.0.push(home)?,
        }
        Some(self)
    }

    /// The home value of `channel` (counted from 1 in the mode), if it has one.
    pub fn of(&self, channel: u16) -> Option<u8> {
        self.as_slice()
            .iter()
            .rev()
            .find(|home| home.channel == channel)
            .map(|home| home.value)
    }
}

impl<'de> Deserialize<'de> for Homes {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        Items::deserialize(deserializer)?.whole().map(Self)
    }
}

/// The numbers of the fixtures that a change of the patch is for, in the order of the hand. A
/// longer list than [`Members::MOST`] is refused, as one of members.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Fixtures(Items<u16, { Members::MOST }>);

impl Fixtures {
    /// `None` when there are more than [`Members::MOST`].
    pub fn new(fixtures: &[u16]) -> Option<Self> {
        Items::new(fixtures).map(Self)
    }

    /// The numbers, each once.
    pub fn numbers(&self) -> Result<impl Iterator<Item = u16> + Clone + '_, Refusal> {
        if self.0.too_many() {
            return Err(Refusal::TooManyMembers {
                most: u16::try_from(Members::MOST).unwrap_or(u16::MAX),
            });
        }
        let all = self.0.as_slice();
        let first =
            |at: usize, number: &u16| all.iter().position(|each| each == number) == Some(at);
        Ok((all.iter().enumerate())
            .filter_map(move |(at, number)| first(at, number).then_some(*number)))
    }
}

/// The channels of a pixel in the order of the wire.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum PixelOrder {
    Rgb,
    Grb,
    Bgr,
    Rgbw,
    Grbw,
}

/// The corner of a panel, from the front, where its first pixel is.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Corner {
    #[default]
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
}

/// How a panel goes on after the last pixel of a line.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Wire {
    /// Each line starts on the same side.
    #[default]
    Zigzag,
    /// Each second line goes back.
    Snake,
}

/// What a line of pixels is on the wire of a panel.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Along {
    #[default]
    Rows,
    Columns,
}

/// What stays together in 1 universe. The channels that are left at the end of a universe are
/// free.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Split {
    /// Nothing: each universe is full.
    #[default]
    Fill,
    /// Each pixel.
    FullPixels,
    /// Each line of pixels, when a universe holds it, else each pixel.
    FullRows,
}

/// How the pixels of a panel follow each other on its wire. The default is what each panel had
/// before a panel had a choice: row by row from the top left.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Wiring {
    pub corner: Corner,
    pub wire: Wire,
    pub along: Along,
    pub split: Split,
}

/// A pixel panel: its size, its pixels and its wiring.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Panel {
    pub columns: Pixels,
    pub rows: Pixels,
    pub color: PixelOrder,
    #[serde(default)]
    pub wiring: Wiring,
}

/// A run of channels over the full space, counted from 0.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ChannelRun {
    pub start: u32,
    pub count: u32,
}

impl ChannelRun {
    /// The channel at the place `index`, from 0, of `runs`.
    pub fn at(runs: &[Self], index: usize) -> Option<u32> {
        let mut index = u32::try_from(index).ok()?;
        for run in runs {
            if index < run.count {
                return Some(run.start + index);
            }
            index -= run.count;
        }
        None
    }
}

/// A patched fixture, as the picture shows it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Patched<'a> {
    /// Its number, from 1. Kept while it is patched.
    pub fixture: u16,
    pub name: &'a str,
    pub maker: &'a str,
    pub model: &'a str,
    pub mode: &'a str,
    /// Its first channel.
    pub universe: u16,
    pub address: u16,
    pub channels: u16,
    /// The runs of its channels over the full space, counted from 0: the first one of each, and
    /// how many. A pixel panel can leave the end of a universe free.
    pub runs: &'a [ChannelRun],
    /// Its lights, numbered from `first` (counted from 1).
    pub first: u16,
    pub lights: u16,
    /// The grid of its heads, `None` for a fixture without heads or a definition that
    /// gives none that fits. Its heads are its last lights, row by row.
    pub layout: Option<Layout>,
    /// What a pixel panel is. `None` for each other fixture.
    pub panel: Option<Panel>,
    pub options: FixtureOptions,
}

/// A cell of the grid of a group: its column from the left and its row from the top,
/// counted from 1. A pair `[column, row]` on the wire and in the show file, short because
/// a group of 512 members has 512 cells.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct GridCell(pub u16, pub u16);

/// The grid of a group: `columns` by `rows` cells, and the cell of each member.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Grid<'a> {
    pub columns: u16,
    pub rows: u16,
    /// The cell of each member, in the order of the members. No two members share a cell.
    pub cells: &'a [GridCell],
}

impl Grid<'_> {
    /// The most cells of one grid: one for each member a group can have.
    pub const MOST: usize = Members::MOST;

    /// Whether this grid is a list: one row, its members in their order.
    pub fn is_list(&self) -> bool {
        self.rows == 1
            && usize::from(self.columns) == self.cells.len().max(1)
            && (1..)
                .zip(self.cells)
                .all(|(column, cell)| *cell == GridCell(column, 1))
    }
}

/// A group, as the picture shows it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Grouped<'a> {
    pub name: &'a str,
    /// In the order they were set.
    pub members: &'a [Member],
    /// A new group is a list: a grid of one row, its members in their order.
    pub grid: Grid<'a>,
}

/// A group master, as the picture shows it: its group and its level, 255 full (A 37).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct GroupMaster<'a> {
    pub group: &'a str,
    pub level: u8,
}

/// A position palette, as the picture shows it (M8).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct PositionPalette<'a> {
    pub name: &'a str,
}

/// A colour palette, as the picture shows it: one general colour (M8). `light` is the colour of the
/// light with the LEDs of its parts, when it has parts (ALL-FADERS).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ColourPalette<'a> {
    pub name: &'a str,
    pub colour: Rgb,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub light: Option<Rgb>,
}
