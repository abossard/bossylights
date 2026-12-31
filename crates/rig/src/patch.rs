//! The patch: which fixture of the library, in which mode, where, under what name, with
//! which lights. Owned by the engine front, changed only by [`Patch::update`]: a
//! calculation, project and command in, new project and effects out.
//!
//! | Command | Does | Refused when |
//! |---|---|---|
//! | patch | adds a fixture: the lowest free number, the first free lights from the lowest | no such fixture, no such mode, no room at the address ([`crate::taken`]), on another fixture's channels, no lights left |
//! | patch many | adds a quantity of fixtures, all or none: the first as patch does, each next one at the next free place. More than one have the names "name 1", "name 2" and so on, after the highest one in use | as patch, a name too long for the show file |
//! | patch strip | adds a generic strip of N pixels, RGB or RGBW, as patch does | as patch, but never no such fixture or mode |
//! | patch panel | adds a quantity of generic pixel panels, as patch many does, and for each a group with its name, or with the first free name of "name 2", "name 3" and so on | as patch strip |
//! | move | a new address for the first fixture. The others keep their distance to it, or go in line to the next free places. The same lights: their held values stay | not patched, past the end, on another fixture's channels |
//! | change type, change panel | another mode of its type, another type of the library, or another size or wiring of a pixel panel: a fixture keeps its number, name, groups and options, a home value goes to the channel of the same name, a pan or tilt limit stays inside the travel, and what a cue or a position palette holds for it goes to its lights by attribute, for a pixel panel by the place of the pixel ([`Patch::cue_from`]). It keeps its address, or goes to the next free place when the room there is too small | not patched, no such fixture, no such mode, no room, no lights left |
//! | unpatch | removes it, its lights' held values go, and it leaves its groups and its position palettes: an empty palette stays, because a cue refers to a palette by its number | not patched |
//! | rename | | not patched |
//! | set numbers | the numbers that the operator sees, one after the other in the order of the addresses | not patched, another fixture has one of them |
//! | set options | the Grand Master scales its channels or not, Blackout darkens them or not, a home value is the value at rest of its channel, a pan or tilt outside its limits goes out as the limit, the intensity of its lights goes through the dimmer curve, times the maximum intensity, and each grab of its lights binds again | not patched, a home value for a channel it does not have, a limit outside the travel, a maximum intensity above 100% |
//! | set group | makes a group or replaces the one of that name: members in order. A new group is a list: a grid of one row. On a name in use, each member that stays keeps its cell, and each new one takes the first free cell | a member not patched |
//! | set group grid | a grid of columns by rows, each kept when not given: each member keeps its cell | no such group, no cell or more than [`Grid::MOST`], a member outside |
//! | move in group | a member on a free cell of the grid | no such group, not a member, outside, another member on the cell |
//! | rename group | another name for the group and its group master | no such group, an empty name, a name in use |
//! | remove group | its group master goes too | |
//! | add, remove group master | each fixture of the group follows a group master or not | no such group |
//! | set colour palette | makes a colour palette or replaces the one of that name: one general colour (M8), each cue that refers to it takes the new colour (Q21) | |
//! | add basic colours | makes a colour palette of each colour of [`BASIC_COLOURS`] whose name no colour palette has | |
//! | rename palette | another name for a colour palette or a position palette, which keeps its number | no such palette, an empty name, a name in use |
//! | remove palette | each higher number of its kind goes down by 1 | |
//! | set, release intensity or colour | sent for one light, the lights of a fixture, or of every member of a group: a group as one effect, all its runs in one frame, and a set keeps the name of the group (M6) | not patched, no such light, no such group |
//! | apply palette | sets the colour of the palette as set colour does, and the grab refers to the palette | as set colour, no such palette |
//! | apply position palette | each light of the target that the palette holds takes its own position, and its grab refers to the palette: a light that the palette does not hold does not change | as set colour, no such palette |
//!
//! [`Patch::with_position_palette`] makes a position palette or replaces the one of that
//! name: the position of each light (M8), and each cue that refers to it takes the new
//! positions (Q21). A show file keeps them with [`Patch::position_heads`] and brings them
//! back with [`Patch::restored_position_palette`].
//!
//! A cue, a value of the programmer, a cell of Execute and a mapping keep the name of a
//! group or the number of a palette. [`Patch::name_change`] says what a command does to them,
//! and [`Patch::cue_after`] gives the cue that keeps its values.
//!
//! No two fixtures share a channel: a patch, move or show file that would make two is
//! refused ([`Refusal::Overlaps`]), so every channel has one writer.
//!
//! A show file's fixtures come back with [`Patch::restore`]: each at its own number and
//! lights, checked as patch checks them, and refused when it has another's number or light.
//!
//! An output is no part of the patch: a fixture needs none, and an output can go at any time.

mod merge;
mod numbers;
mod types;

use crate::channels::{self, Lowered};
use crate::controls::ControlTake;
use crate::fields::{LayerField, Shows, whites};
use crate::made::MADE_HERE;
use crate::pictures::{FxLights, FxOn, with_under};
use crate::room::{Venue, fixture_of};
use crate::stage::{self, Lamps};
use crate::table::{Targets, coarse};
use crate::taken::{self, Kind, Shape, Taken};
use crate::writer::{Part, Writer};
use crate::{
    ADDRESSES, ControlLines, FieldPlan, LightFields, Unfit, Words, compile_with, flat, has_own,
    lights_of, supports,
};
use alloc::boxed::Box;
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::format;
use alloc::string::{String, ToString};
use alloc::sync::Arc;
use alloc::vec;
use alloc::vec::Vec;
use core::iter::repeat;
use core::num::{NonZeroU16, NonZeroU32};
use core::ops::{Range, RangeInclusive};
use core::time::Duration;
use engine_core::room::Look;
use engine_core::{
    ChannelNumbers, ChannelRun, ChannelRuns, ChannelSet, ColourPalette, Configured, Control,
    ControlSet, ControlValue, Controls, Cue, CueChannels, CueEntry, CueFx, CueGroupEntry,
    CueValues, Ends, EngineCommand, Field, FixtureOption, FixtureOptions, Fixtures, Followers,
    Follows, FxGives, FxKind, FxScript, FxWhite, GROUP_MASTER, Grid, GridCell, GroupMaster,
    Grouped, Home, Homes, Levels, Light, LightNumber, LightRun, Lights, Limited, Limits, Member,
    Members, NameChange, Naming, NewFixture, Pair, PaletteKind, Panel, PatchCommand, Patched,
    Position, PositionPalette, Property, Refusal, Rgb, Setting, Target, Text, UniverseSet,
    Universes, Value, Wiring, same_name,
};
use fixture_library::{Channel, Fixture, Function, Mode};

/// Every patched fixture, and the writers they make together.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Patch {
    universes: Universes,
    lights: Lights,
    /// By number, lowest first. Shared with the patch before: a change copies only the
    /// fixtures it changes.
    fixtures: Vec<Arc<Entry>>,
    /// The first light of each fixture that has lights, and the place of the fixture in `fixtures`. By
    /// light, lowest first.
    by_light: Vec<(u32, usize)>,
    /// The writers of every fixture, in the order of their numbers.
    writers: Vec<Writer>,
    /// Every patched channel and each light's fields, for the tick.
    table: Box<FieldPlan>,
    /// In the order they were made. Every member is patched.
    groups: Vec<Group>,
    /// The id of the next new group: no new group gets the id of a removed one.
    next_group: u32,
    /// The group masters of Playback, in the order they were added: the first takes the
    /// first group master slot. Each is the name of a group of `groups` (A 37). The front
    /// keeps the level of each slot.
    group_masters: Vec<String>,
    /// The colour palettes, in the order they were made.
    palettes: Vec<NamedColour>,
    /// The position palettes, in the order they were made.
    position_palettes: Vec<NamedPositions>,
    /// The types that the operator made, in the order that he made them.
    types: Vec<types::OwnType>,
    /// The controls of the configuration.
    controls: Arc<ControlLines>,
}

/// The colours that the desk has with no palette: name, red, green and blue.
pub const BASIC_COLOURS: [(&str, [u16; 3]); 10] = [
    ("Red", [65535, 0, 0]),
    ("Orange", [65535, 23593, 0]),
    ("Amber", [65535, 41942, 6553]),
    ("Warm white", [65535, 58195, 47185]),
    ("White", [65535, 65535, 65535]),
    ("Cyan", [0, 65535, 65535]),
    ("Blue", [0, 0, 65535]),
    ("Green", [0, 65535, 0]),
    ("Magenta", [65535, 3277, 51838]),
    ("Violet", [36044, 6553, 65535]),
];

#[derive(Clone, Debug, PartialEq, Eq)]
struct NamedColour {
    name: String,
    colour: Rgb,
    /// The value of each control that is a part of the colour (ALL-FADERS).
    parts: Controls,
}

/// The numbers of the palettes that give the values of a light, from 1 in the order the
/// palettes were made (Q21).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct PaletteNumbers {
    pub colour: Option<u16>,
    pub position: Option<u16>,
    /// The controls whose value comes from the palette of the colour.
    pub parts: ControlSet,
}

/// The way that a movement turns a head.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Axis {
    Pan,
    Tilt,
}

/// A field that moves a head of a group (FX-MOVE).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Swing {
    /// The light, an index, and the place of the field in its fields ([`Targets::of`]): a Move of
    /// the fixture changes neither of them.
    ///
    /// [`Targets::of`]: crate::Targets::of
    pub light: u32,
    pub field: usize,
    /// The number of the light in the group, from 0.
    pub head: u16,
    pub axis: Axis,
    /// The words at the 2 ends of the travel, the one of 0° first, and the degrees between them.
    pub ends: (u16, u16),
    pub degrees: u16,
}

/// The cells that a script draws for a group (SCRIPT-FX).
#[derive(Debug, PartialEq, Eq)]
pub struct Cells {
    /// A fixture with n lights has n columns, and a column of the grid of the group is as wide as
    /// its widest fixture.
    pub columns: u16,
    pub rows: u16,
    /// A light of the group has a white of its own.
    pub white: bool,
    /// The place in the [`LayerLights`] of each light of the group that is there, and its cell, from
    /// 0, row by row.
    pub lights: Box<[(usize, usize)]>,
}

/// The lights of a cue that show layers (FX-LAYERS): lists with no list in them, because a cue can
/// have thousands of lights.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct LayerLights {
    lights: Vec<LightLayers>,
    /// The steps of each light in the order of the lights: those of its colour, then those of its
    /// intensity.
    layers: Vec<FxLayer>,
    /// The fields of each light in the order of the lights.
    fields: Vec<LayerField>,
}

impl LayerLights {
    /// Whether a layer changes the intensity of a light.
    pub fn have_intensity(&self) -> bool {
        let shows = |at: &LayerField| matches!(at.shows, Shows::Intensity(_) | Shows::Dimmer(_));
        self.fields.iter().any(shows)
    }
}

/// A light in [`LayerLights`], with the number of its steps and fields.
#[derive(Debug, PartialEq, Eq)]
struct LightLayers {
    light: u32,
    colour: Option<Rgb>,
    intensity: u16,
    white: FxWhite,
    colours: usize,
    intensities: usize,
    fields: usize,
}

/// A light that shows layers of a cue, the lowest one first. A layer that another one hides is not
/// there.
pub struct LayerLight<'a> {
    /// The light, an index.
    pub light: u32,
    /// What its cue shows below the layers: `None` for a cue with no colour for it.
    pub colour: Option<Rgb>,
    pub intensity: u16,
    /// How the joined colour uses the white of the light.
    pub white: FxWhite,
    /// The layers of its colour, and those of its intensity.
    pub colours: &'a [FxLayer],
    pub intensities: &'a [FxLayer],
    pub fields: &'a [LayerField],
}

/// A layer on a light: the FX of the cue, from 0, and the cell of its picture.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FxLayer {
    pub fx: usize,
    pub cell: usize,
    /// It is the first colour of the layer and not the picture: the shutter of the light flashes.
    pub still: bool,
}

impl LayerLights {
    /// Adds `light` with its steps and fields. Gives its place.
    pub(crate) fn push(&mut self, light: LayerLight<'_>) -> usize {
        self.lights.push(LightLayers {
            light: light.light,
            colour: light.colour,
            intensity: light.intensity,
            white: light.white,
            colours: light.colours.len(),
            intensities: light.intensities.len(),
            fields: light.fields.len(),
        });
        self.layers.extend_from_slice(light.colours);
        self.layers.extend_from_slice(light.intensities);
        self.fields.extend_from_slice(light.fields);
        self.lights.len() - 1
    }

    pub fn iter(&self) -> impl Iterator<Item = LayerLight<'_>> {
        let (mut layers, mut fields) = (self.layers.as_slice(), self.fields.as_slice());
        self.lights.iter().map(move |own| LayerLight {
            light: own.light,
            colour: own.colour,
            intensity: own.intensity,
            white: own.white,
            colours: split(&mut layers, own.colours),
            intensities: split(&mut layers, own.intensities),
            fields: split(&mut fields, own.fields),
        })
    }
}

/// Takes the first `count` of `list` off it.
fn split<'a, T>(list: &mut &'a [T], count: usize) -> &'a [T] {
    let (first, rest) = list.split_at_checked(count).unwrap_or_default();
    *list = rest;
    first
}

/// The cells of a script, and each light of its group, an index, with its cell.
pub(crate) type GroupCells = (Cells, Vec<(u32, usize)>);

/// The layers of the light `light`, an index, while the patch goes from the lowest FX of a cue to the
/// highest.
struct Steps {
    light: u32,
    colours: Vec<FxLayer>,
    intensities: Vec<FxLayer>,
    white: Option<FxWhite>,
}

impl Steps {
    fn of(light: u32) -> Self {
        Self {
            light,
            colours: Vec::new(),
            intensities: Vec::new(),
            white: None,
        }
    }

    fn has(&self, fx: usize) -> bool {
        let last = [self.colours.last(), self.intensities.last()];
        last.into_iter().flatten().any(|layer| layer.fx == fx)
    }
}

/// The lights of one entry or one FX of a cue, counted from 1, and its values.
struct Layer {
    lights: Vec<Range<u32>>,
    values: CueValues,
    /// Its values have priority over those below it. Else it only gives those that are not there.
    covers: bool,
}

impl Layer {
    /// The values of a light with this layer over `below`.
    fn over(&self, below: CueValues, parts: ControlSet) -> CueValues {
        if self.covers {
            below.with_held(&self.values, parts)
        } else {
            self.values.with_held(&below, parts)
        }
    }
}

/// A value that the programmer set on a group with its group button (M6), as Record reads
/// it: the group, the property of the value, and the lights where the value still holds.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GroupHold {
    pub group: Text,
    pub property: Property,
    pub lights: Vec<LightRun>,
}

/// A value that the programmer set on a group when no light of the group had the property, for
/// example on a group with no fixture. A light that comes into the group takes it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GroupValue {
    pub group: Text,
    /// A position is the one of a head with the travel [`GroupValue::TRAVEL`].
    pub value: Value,
    /// The number of the palette that gave `value`.
    pub palette: Option<u16>,
}

impl GroupValue {
    /// How far the head pans and tilts that a group stands for, in degrees.
    pub const TRAVEL: (u16, u16) = (540, 270);
}

/// A position palette: the position of each light that it holds (M8).
#[derive(Clone, Debug, PartialEq, Eq)]
struct NamedPositions {
    name: String,
    heads: Vec<(LightNumber, Position)>,
    /// The position of each other head, for the travel [`GroupValue::TRAVEL`].
    other: Option<Position>,
    /// Where `heads` look, also after a change of the room.
    look: Option<Look>,
}

/// A position palette as a show file keeps it: its name, the position of each light that it holds,
/// the light by its number from 1, the one of each other head, and where the heads look.
pub type PositionHeads<'a> = (
    &'a str,
    Vec<(u32, Position)>,
    Option<Position>,
    Option<Look>,
);

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Group {
    /// 0 until the group is in a patch, which gives it its id. The id stays also with another name.
    id: u32,
    name: String,
    /// In the order they were set.
    members: Vec<Member>,
    columns: u16,
    rows: u16,
    /// The cell of each member, in the order of `members`.
    cells: Vec<GridCell>,
}

/// The lights of the heads of a fixture, and the layout that has a place for each one.
type Heads = (LightRun, Option<fixture_library::Layout>);

/// The pixels of a member of a group: `columns` and `rows` of them, the lights of `run` row by row after
/// the first `own` ones, which are no pixels.
pub(crate) struct Pixels {
    pub columns: u32,
    pub rows: u32,
    pub run: LightRun,
    pub own: u32,
}

impl Group {
    /// A list: a grid of one row, its members in their order.
    fn list(name: String, members: Vec<Member>) -> Self {
        let cells: Vec<GridCell> = (1..)
            .zip(&members)
            .map(|(column, _)| GridCell(column, 1))
            .collect();
        Self {
            id: 0,
            name,
            columns: cells.last().map_or(1, |cell| cell.0),
            rows: 1,
            members,
            cells,
        }
    }

    /// This group with `members`, as Store group makes it on a name that is in use
    /// (STORE-REPLACES): each member that stays keeps its cell, and each new one takes the
    /// first free cell, row by row, and then a new row. A list when no member stays, or
    /// when the grid would have more than [`Grid::MOST`] cells.
    fn stored(&self, members: Vec<Member>) -> Self {
        let mut taken = BTreeSet::new();
        let kept: Vec<Option<GridCell>> = (members.iter())
            .map(|member| {
                let at = self.members.iter().position(|old| old == member)?;
                let cell = *self.cells.get(at)?;
                taken.insert((cell.0, cell.1)).then_some(cell)
            })
            .collect();
        if taken.is_empty() {
            return Self {
                id: self.id,
                ..Self::list(self.name.clone(), members)
            };
        }
        let mut free = (1..=u16::MAX)
            .flat_map(|row| (1..=self.columns).map(move |column| GridCell(column, row)))
            .filter(|cell| !taken.contains(&(cell.0, cell.1)));
        let cells: Vec<GridCell> = (kept.into_iter())
            .filter_map(|cell| cell.or_else(|| free.next()))
            .collect();
        let rows = cells.iter().map(|cell| cell.1).fold(self.rows, u16::max);
        if (self.columns as usize) * (rows as usize) > Grid::MOST {
            return Self {
                id: self.id,
                ..Self::list(self.name.clone(), members)
            };
        }
        Self {
            id: self.id,
            name: self.name.clone(),
            members,
            columns: self.columns,
            rows,
            cells,
        }
    }

    fn grid(&self) -> Grid<'_> {
        Grid {
            columns: self.columns,
            rows: self.rows,
            cells: &self.cells,
        }
    }

    /// This group on `grid`. Refused when the grid has no cell or more than
    /// [`Grid::MOST`], when a member has no cell in it, or when two members share a cell.
    fn arranged(&self, grid: Grid<'_>) -> Result<Self, Refusal> {
        let size = (grid.columns as usize) * (grid.rows as usize);
        if size == 0 || size > Grid::MOST {
            return Err(Refusal::GridSize {
                most: u16::try_from(Grid::MOST).unwrap_or(u16::MAX),
            });
        }
        let inside = |cell: &GridCell| {
            (1..=grid.columns).contains(&cell.0) && (1..=grid.rows).contains(&cell.1)
        };
        if grid.cells.len() != self.members.len() || !grid.cells.iter().all(inside) {
            return Err(Refusal::OutsideGrid);
        }
        let mut taken = BTreeSet::new();
        if !grid.cells.iter().all(|cell| taken.insert((cell.0, cell.1))) {
            return Err(Refusal::CellTaken);
        }
        Ok(Self {
            columns: grid.columns,
            rows: grid.rows,
            cells: grid.cells.to_vec(),
            ..self.clone()
        })
    }

    /// Whether `other` has the same members on the same grid. Its name can be other.
    fn same_grid(&self, other: &Self) -> bool {
        self.members == other.members && self.grid() == other.grid()
    }

    /// Takes out each member that `gone` names, with its cell.
    fn leave(&mut self, gone: impl Fn(&Member) -> bool) {
        (self.members, self.cells) = self
            .members
            .iter()
            .zip(&self.cells)
            .filter(|(member, _)| !gone(member))
            .map(|(member, cell)| (*member, *cell))
            .unzip();
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Entry {
    pub number: u16,
    /// The number that the operator sees.
    user_number: u32,
    name: String,
    pub maker: String,
    pub model: String,
    pub mode: Mode,
    /// The wiring of a pixel panel.
    wiring: Wiring,
    pub taken: Taken,
    pub first: LightNumber,
    lights: u32,
    writers: Vec<Writer>,
    options: FixtureOptions,
    /// Its channels as its file says.
    configured: Vec<Configured>,
    /// Its channels that follow a modifier, a pair as one word.
    followers: Vec<Field>,
    /// One per light, in light order.
    pub fields: Vec<LightFields>,
    lamps: Lamps,
}

/// A fixture that is not in the patch yet.
struct New<'a> {
    user_number: u32,
    name: String,
    kind: Kind<'a>,
    options: FixtureOptions,
}

/// Where the first of some new fixtures goes.
#[derive(Clone, Copy)]
enum Start {
    /// Exactly there, or nowhere.
    At(ChannelNumbers),
    /// To the first free place from there on.
    From(ChannelNumbers),
    /// Where the patch selects ([`Patch::first_place`]).
    Free,
}

/// What a value can set on a group, as the picture shows it.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct GroupProperties<'a> {
    pub group: &'a str,
    /// Each one that a light of a fixture in the group shows.
    pub properties: Vec<Property>,
}

/// A fixture that gives light.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LitFixture<'a> {
    pub name: &'a str,
    /// Its channels that Blackout takes to their dark as its file says, each with this dark. They
    /// are the same when the fixture is excluded from Blackout: then only its lasers go to theirs.
    /// Counted from 0 over the full space.
    pub channels: Vec<(u32, u8)>,
    /// It has pixels: an LED strip or a panel.
    pub pixels: bool,
    /// The show excludes it from Blackout.
    pub excluded: bool,
}

/// A fixture as a show file keeps it: its number and its lights as they were.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Placed {
    pub fixture: NonZeroU16,
    /// The number that the operator sees.
    pub user_number: NonZeroU32,
    pub name: String,
    pub maker: String,
    pub model: String,
    pub mode: Mode,
    pub at: ChannelNumbers,
    /// The wiring of a pixel panel.
    pub wiring: Wiring,
    /// Its first light, counted from 1, as the picture shows it.
    pub first: u32,
    pub options: FixtureOptions,
}

/// Why a fixture of a show file is not restored.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Unplaced {
    /// Its id, its number, or one of its lights, is another fixture's.
    Taken,
    /// Patched there, it would be refused for this reason.
    Refused(Refusal),
}

/// What a cue gives one channel ([`Patch::given`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Given {
    /// A channel value of the cue.
    Channel,
    /// A value of the light that uses the channel: the property that the channel shows, and
    /// the values that the cue gives the light.
    Light {
        property: Property,
        values: CueValues,
    },
}

/// A fixture that is a copy of the fixture `of`: it has as many lights.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Copied {
    pub of: u16,
    pub fixture: u16,
}

/// What follows a change, as data, in the order the front does it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PatchEffect {
    /// The fixture was patched with this number: the reply says it.
    Patched { fixture: u16 },
    /// These copies were patched: the cues follow ([`Patch::cue_with_copies`]).
    Copied(Vec<Copied>),
    /// The field table of the whole patch, to swap in on the tick thread.
    Fields(FieldPlan),
    /// The level of each group master, by its slot, when a level is at another slot.
    GroupMasters(Vec<u8>),
    /// Send this to the tick thread.
    Send(EngineCommand),
    /// Make `change` to each of these runs, all in one frame: a group of more than one run.
    /// Each fade channel goes from the output to the value below in `fade` (A 65).
    Release {
        property: Property,
        runs: Vec<LightRun>,
        fade: Duration,
    },
    /// The lights that a fixture had before it was unpatched, or before it got another type
    /// or mode: every grab lets go of them. Each cue loses its entries on them (FR2.1), or
    /// gives them to the new lights (A 227).
    Gone { lights: LightRun },
    /// A new grab of `value` on these runs, lowest first: the front gives it its ID. The
    /// number of the colour palette that gives the value, when one does (Q21). Its fade
    /// channels go from the output to the value in `fade`, the Fade of the programmer (M22).
    /// The group that the value was set on, when one was (M6).
    Grab {
        value: Value,
        runs: Vec<LightRun>,
        palette: Option<u16>,
        fade: Duration,
        group: Option<Text>,
    },
    /// A value for a group that has no light for it: the programmer holds it for the group.
    GroupValue(GroupValue),
    /// The lights of a fixture with new options: each grab that holds one of them takes
    /// its words again, as the new options give them.
    Rebind { lights: LightRun },
}

impl Patch {
    /// An empty patch for an engine of `universes` and `lights`.
    pub fn new(universes: Universes, lights: Lights) -> Self {
        Self {
            universes,
            lights,
            fixtures: Vec::new(),
            by_light: Vec::new(),
            writers: Vec::new(),
            table: Box::default(),
            groups: Vec::new(),
            next_group: 1,
            group_masters: Vec::new(),
            palettes: Vec::new(),
            position_palettes: Vec::new(),
            types: Vec::new(),
            controls: Arc::new(ControlLines::shipped()),
        }
    }

    /// This empty patch with the controls `lines` of the configuration.
    #[must_use]
    pub fn with_controls(self, lines: ControlLines) -> Self {
        Self {
            controls: Arc::new(lines),
            ..self
        }
    }

    /// An empty patch for the same engine, with the same controls.
    #[must_use]
    pub fn emptied(&self) -> Self {
        Self {
            controls: Arc::clone(&self.controls),
            ..Self::new(self.universes, self.lights)
        }
    }

    /// The controls of the configuration.
    pub fn controls(&self) -> &ControlLines {
        &self.controls
    }

    /// The only place the patch changes. `library` is where a patched fixture is looked
    /// up. The new patch is `None` when it stays as it is. On a refusal nothing changed.
    pub fn update(
        &self,
        command: PatchCommand,
        library: &[Fixture],
    ) -> Result<(Option<Self>, Vec<PatchEffect>), Refusal> {
        let (patch, mut effects) = self.changed_by(command, library)?;
        if let Some(new) = &patch {
            effects.extend(self.effects_to(new));
        }
        Ok((patch, effects))
    }

    /// What `command` makes of this patch, and the effects that the two patches do not show
    /// ([`Self::effects_to`]).
    fn changed_by(
        &self,
        command: PatchCommand,
        library: &[Fixture],
    ) -> Result<(Option<Self>, Vec<PatchEffect>), Refusal> {
        match command {
            PatchCommand::Patch {
                name,
                maker,
                model,
                mode,
                at,
            } => self.changed_by(
                PatchCommand::PatchMany {
                    name,
                    maker,
                    model,
                    mode,
                    at,
                    quantity: NonZeroU16::MIN,
                    into: None,
                    number: None,
                    naming: Naming::Keep,
                },
                library,
            ),
            PatchCommand::PatchMany {
                name,
                maker,
                model,
                mode,
                at,
                quantity,
                into,
                number,
                naming,
            } => {
                let kind =
                    self.kind_of(library, (maker.as_str(), model.as_str(), mode.as_str()))?;
                let (patch, numbers) =
                    self.add(name.as_str(), kind, at, quantity, number, naming)?;
                let patch = match into {
                    Some(into) => patch.with_in_group(into.as_str(), &numbers)?,
                    None if naming == Naming::Group => patch.grouped(name.as_str(), &numbers)?,
                    None => patch,
                };
                Ok(patch.patched(&numbers))
            }
            PatchCommand::PatchStrip {
                name,
                pixels,
                color,
                at,
            } => {
                // a strip longer than the lights left is refused before it is built
                self.free_lights(&lights_in(&self.fixtures), usize::from(pixels.count()))?;
                let (model, mode) = taken::strip(pixels, color);
                let kind = Kind::generic(model, &mode);
                let (patch, numbers) = self.add(
                    name.as_str(),
                    kind,
                    at,
                    NonZeroU16::MIN,
                    None,
                    Naming::Number,
                )?;
                Ok(patch.patched(&numbers))
            }
            PatchCommand::PatchPanel {
                name,
                panel,
                at,
                quantity,
                into,
                number,
                naming,
            } => {
                let (model, mode) = self.panel(&panel)?;
                let kind = Kind {
                    wiring: panel.wiring,
                    ..Kind::generic(model, &mode)
                };
                let numbered = if naming == Naming::Group {
                    Naming::Number
                } else {
                    naming
                };
                let (mut patch, numbers) =
                    self.add(name.as_str(), kind, at, quantity, number, numbered)?;
                if let Some(into) = into {
                    patch = patch.with_in_group(into.as_str(), &numbers)?;
                } else if naming == Naming::Group {
                    for &fixture in &numbers {
                        let name = patch.free_group_name(&patch.entry(fixture)?.name);
                        let members = vec![Member::Fixture { fixture }];
                        patch = patch.with_group(Group::list(name, members));
                    }
                }
                Ok(patch.patched(&numbers))
            }
            PatchCommand::Move {
                fixtures,
                at,
                in_line,
            } => Ok((Some(self.moved(&fixtures, at, in_line)?), vec![])),
            PatchCommand::CopyFixtures {
                fixtures,
                at,
                quantity,
            } => {
                at.check(self.universes)?;
                let entries = self.by_address(&fixtures)?;
                let line = self.copies(&entries, Start::At(at), quantity)?;
                let of = || (0..quantity.get()).flat_map(|_| entries.iter().copied());
                let mut names: BTreeMap<&str, u32> = BTreeMap::new();
                let mut news = Vec::new();
                for (entry, user_number) in of().zip(self.copy_numbers(of())) {
                    let base = entry.base();
                    let number = (names.entry(base)).or_insert_with(|| self.next_name(base, &[]));
                    news.push(New {
                        user_number,
                        name: nth_name(base, Some(*number), 0)?,
                        kind: entry.kind(),
                        options: entry.options.clone(),
                    });
                    *number += 1;
                }
                let (mut patch, numbers) = self.with_new(news, line)?;
                let copies = of().zip(numbers).map(|(entry, fixture)| Copied {
                    of: entry.number,
                    fixture,
                });
                let copies: Vec<Copied> = copies.collect();
                patch.copy_members(&copies);
                Ok((Some(patch), vec![PatchEffect::Copied(copies)]))
            }
            PatchCommand::ChangeType {
                fixtures,
                maker,
                model,
                mode,
            } => {
                let kind =
                    self.kind_of(library, (maker.as_str(), model.as_str(), mode.as_str()))?;
                Ok((Some(self.retyped(&fixtures, kind)?), vec![]))
            }
            PatchCommand::MakeType { name, channels } => {
                Ok((Some(self.with_type(name, channels, library)?), vec![]))
            }
            PatchCommand::EditType { id, name, channels } => {
                let patch = self.with_type_changed(id, name, channels, library)?;
                Ok((Some(patch), vec![]))
            }
            PatchCommand::ChangePanel { fixtures, panel } => {
                let entries = self.entries(&fixtures)?;
                if entries.iter().any(|entry| entry.kind().panel().is_none()) {
                    return Err(Refusal::NoSuchFixture);
                }
                let (model, mode) = self.panel(&panel)?;
                let kind = Kind {
                    wiring: panel.wiring,
                    ..Kind::generic(model, &mode)
                };
                Ok((Some(self.retyped(&fixtures, kind)?), vec![]))
            }
            PatchCommand::Unpatch { fixtures } => {
                let gone = self.entries(&fixtures)?;
                let stays = |entry: &&Arc<Entry>| gone.iter().all(|e| e.number != entry.number);
                let mut patch = self.with(self.fixtures.iter().filter(stays).cloned().collect());
                for group in &mut patch.groups {
                    group.leave(|member| gone.iter().any(|entry| entry.holds(*member)));
                }
                for palette in &mut patch.position_palettes {
                    (palette.heads)
                        .retain(|(light, _)| !gone.iter().any(|e| e.has(light.index() + 1)));
                }
                Ok((Some(patch), vec![]))
            }
            PatchCommand::Rename { fixtures, name } => {
                let entries = self.entries(&fixtures)?;
                let (name, numbered) = if entries.len() > 1 {
                    let base = base_of(name.as_str());
                    let typed = name.as_str().strip_prefix(base).map(str::trim_start);
                    let first = typed.and_then(|typed| typed.parse().ok());
                    let first = first.unwrap_or_else(|| self.next_name(base, &entries));
                    (Text::new(base).ok_or(Refusal::InvalidName)?, Some(first))
                } else {
                    (name, None)
                };
                let mut names = BTreeMap::new();
                for (nth, entry) in (0..).zip(&entries) {
                    names.insert(entry.number, nth_name(name.as_str(), numbered, nth)?);
                }
                let renamed = self.renamed_group(&fixtures, name.as_str());
                let numbers: Vec<u16> = names.keys().copied().collect();
                let mut patch = self.changed(names, |entry, name| entry.name = name);
                if let Some(from) = renamed {
                    patch = patch.with_group_renamed(from, name)?;
                } else if numbers.len() > 1 {
                    patch = patch.grouped(name.as_str(), &numbers)?;
                }
                Ok((Some(patch), vec![]))
            }
            PatchCommand::SetNumbers { fixtures, first } => {
                Ok((Some(self.with_numbers(&fixtures, first)?), vec![]))
            }
            PatchCommand::SetOption { fixtures, option } => {
                let options = (self.entries(&fixtures)?.into_iter())
                    .map(|entry| Ok((entry.number, entry.with_option(option)?)))
                    .collect::<Result<BTreeMap<_, _>, Refusal>>()?;
                let patch = self.changed(options, |entry, options| {
                    entry.options = options.clone();
                    entry.fields = dimmed(core::mem::take(&mut entry.fields), &options);
                });
                Ok((Some(patch), vec![]))
            }
            PatchCommand::Grab { target, value } => Ok((
                None,
                vec![self.grab(
                    target.group(),
                    self.runs(target)?,
                    value,
                    (None, Duration::ZERO),
                )?],
            )),
            PatchCommand::Release {
                target,
                property,
                fade,
            } => {
                let runs = self.runs(target)?;
                let effects = if runs.is_empty() {
                    vec![]
                } else {
                    vec![PatchEffect::Release {
                        property,
                        runs,
                        fade,
                    }]
                };
                Ok((None, effects))
            }
            PatchCommand::SetGroup { name, members } => {
                for member in members.as_slice() {
                    self.member(*member)?;
                }
                let members = members.as_slice().to_vec();
                let mut groups = self.groups.iter();
                let group = match groups.find(|group| same_name(&group.name, name.as_str())) {
                    Some(group) => group.stored(members),
                    None => Group::list(name.as_str().to_string(), members),
                };
                Ok((Some(self.with_group(group)), vec![]))
            }
            PatchCommand::SetGroupGrid {
                name,
                columns,
                rows,
            } => {
                let group = self.group(name.as_str())?;
                let grid = Grid {
                    columns: columns.unwrap_or(group.columns),
                    rows: rows.unwrap_or(group.rows),
                    cells: &group.cells,
                };
                Ok((Some(self.arranged(name.as_str(), grid)?), vec![]))
            }
            PatchCommand::MoveInGroup { name, member, cell } => {
                let group = self.group(name.as_str())?;
                let mut cells = group.cells.clone();
                let at = group
                    .members
                    .iter()
                    .position(|each| *each == member)
                    .and_then(|at| cells.get_mut(at))
                    .ok_or(Refusal::NotInGroup)?;
                *at = cell;
                let grid = Grid {
                    cells: &cells,
                    ..group.grid()
                };
                Ok((Some(self.arranged(name.as_str(), grid)?), vec![]))
            }
            PatchCommand::AddToGroup { group, fixtures } => {
                let name = match group {
                    Some(group) => group.as_str().to_string(),
                    None => {
                        let mut names =
                            (self.groups.len() + 1..).map(|number| format!("Group {number}"));
                        names
                            .find(|name| self.group(name).is_err())
                            .unwrap_or_default()
                    }
                };
                let numbers: Vec<u16> = fixtures.numbers().collect();
                Ok((Some(self.with_in_group(&name, &numbers)?), vec![]))
            }
            PatchCommand::RemoveFromGroup { group, fixtures } => {
                let gone = self.entries(&fixtures)?;
                let mut left = self.group(group.as_str())?.clone();
                left.leave(|member| gone.iter().any(|entry| entry.holds(*member)));
                Ok((Some(self.with_group(left)), vec![]))
            }
            PatchCommand::RenameGroup { from, to } => {
                Ok((Some(self.with_group_renamed(from, to)?), vec![]))
            }
            PatchCommand::RemoveGroup { name } => {
                let mut patch = self.clone();
                patch.groups.retain(|g| g.name != name.as_str());
                if self.mastered(name.as_str()) {
                    patch.group_masters.retain(|group| group != name.as_str());
                    patch = patch.remastered();
                }
                Ok((Some(patch), vec![]))
            }
            PatchCommand::AddGroupMaster { group } => {
                self.group(group.as_str())?;
                if self.mastered(group.as_str()) {
                    return Ok((None, vec![]));
                }
                let mut patch = self.clone();
                patch.group_masters.push(group.as_str().to_string());
                Ok((Some(patch.remastered()), vec![]))
            }
            PatchCommand::RemoveGroupMaster { group } => {
                if !self.mastered(group.as_str()) {
                    return Ok((None, vec![]));
                }
                let mut patch = self.clone();
                patch.group_masters.retain(|each| each != group.as_str());
                Ok((Some(patch.remastered()), vec![]))
            }
            PatchCommand::SetColourPalette { name, colour } => Ok((
                Some(self.with_palette(name, colour, Controls::NONE)),
                vec![],
            )),
            PatchCommand::AddBasicColours => {
                let missing = BASIC_COLOURS.into_iter().filter(|(name, _)| {
                    let mut names = self.palettes.iter().map(|p| p.name.as_str());
                    !names.any(|own| own == *name)
                });
                let missing: Vec<_> = missing
                    .map(|(name, [red, green, blue])| NamedColour {
                        name: name.to_string(),
                        colour: Rgb { red, green, blue },
                        parts: Controls::NONE,
                    })
                    .collect();
                if missing.is_empty() {
                    return Ok((None, vec![]));
                }
                let mut patch = self.clone();
                patch.palettes.extend(missing);
                Ok((Some(patch), vec![]))
            }
            PatchCommand::StoreColourPalette {
                name,
                colour,
                parts,
            } => {
                // a value whose line is missing stays in the show
                let own = self
                    .controls
                    .parts()
                    .or(self.controls.missing(parts.held()));
                let parts = parts.only(own);
                Ok((Some(self.with_palette(name, colour, parts)), vec![]))
            }
            PatchCommand::ApplyPalette {
                target,
                palette,
                fade,
            } => {
                let (number, colour, parts) = self
                    .palettes
                    .iter()
                    .zip(1..=u16::MAX)
                    .find(|(p, _)| p.name == palette.as_str())
                    .map(|(p, number)| (number, p.colour, p.parts))
                    .ok_or(Refusal::NoSuchPalette)?;
                let runs = self.runs(target.clone())?;
                let from = (Some(number), fade);
                let colour =
                    self.grab(target.group(), runs.clone(), Value::Colour(colour), from)?;
                let parts = (parts.values())
                    .filter(|part| runs.is_empty() || self.shows(&runs, part.property()))
                    .map(|part| self.grab(target.group(), runs.clone(), part, from));
                let grabs = core::iter::once(Ok(colour)).chain(parts);
                Ok((None, grabs.collect::<Result<_, _>>()?))
            }
            PatchCommand::ApplyPositionPalette {
                target,
                palette,
                fade,
            } => {
                let (number, palette) = (1..=u16::MAX)
                    .zip(&self.position_palettes)
                    .find(|(_, p)| p.name == palette.as_str())
                    .ok_or(Refusal::NoSuchPalette)?;
                let runs = self.runs(target.clone())?;
                let from = (Some(number), fade);
                let group = target.group();
                if let Some(at) = palette.other
                    && !self.shows(&runs, Property::Position)
                {
                    return Ok((
                        None,
                        vec![self.grab(group, runs, Value::Position(at), from)?],
                    ));
                }
                let lights = numbers(&runs).filter_map(|light| {
                    let index = light.checked_sub(1)?;
                    let light = LightNumber::new(index, self.lights)?;
                    let at = self.palette_position(number, light).ok()??;
                    Some((LightRun::new(light, 1, self.lights)?, at))
                });
                let grabs = lights
                    .map(|(run, at)| self.grab(group, vec![run], Value::Position(at), from))
                    .collect::<Result<Vec<_>, _>>()?;
                Ok((None, grabs))
            }
            PatchCommand::RenamePalette { kind, from, to } => {
                let mut patch = self.clone();
                let names = (from, to);
                match kind {
                    PaletteKind::Colour => {
                        let palettes = patch.palettes.iter_mut().map(|p| &mut p.name);
                        rename(palettes, names, Refusal::NoSuchPalette)?;
                    }
                    PaletteKind::Position => {
                        let palettes = patch.position_palettes.iter_mut().map(|p| &mut p.name);
                        rename(palettes, names, Refusal::NoSuchPalette)?;
                    }
                }
                Ok((Some(patch), vec![]))
            }
            PatchCommand::RemovePalette { kind, name } => {
                let mut patch = self.clone();
                match kind {
                    PaletteKind::Colour => patch.palettes.retain(|p| p.name != name.as_str()),
                    PaletteKind::Position => {
                        patch.position_palettes.retain(|p| p.name != name.as_str());
                    }
                }
                Ok((Some(patch), vec![]))
            }
        }
    }

    /// A new grab of `value` on the lights of `runs`, from the palette `palette` when one
    /// gives it, with the Fade `fade`, set on the group `group` when one (M6). A group takes each
    /// value, also when none of its lights has the property. Else refused when the lights do not
    /// have it.
    fn grab(
        &self,
        group: Option<Text>,
        runs: Vec<LightRun>,
        value: Value,
        (palette, fade): (Option<u16>, Duration),
    ) -> Result<PatchEffect, Refusal> {
        if let Some(group) = group.filter(|_| !self.shows(&runs, value.property())) {
            return Ok(PatchEffect::GroupValue(GroupValue {
                group,
                value,
                palette,
            }));
        }
        if runs.is_empty() {
            return Err(Refusal::EmptyGroup); // a grab holds at least one light
        }
        self.supports(&runs, value)?;
        Ok(PatchEffect::Grab {
            value,
            runs,
            palette,
            fade,
            group,
        })
    }

    /// This patch with `placed` added, each fixture at its own number and first light.
    /// All or none: the first that does not fit, by its number, and why.
    pub fn restore(&self, placed: Vec<Placed>) -> Result<Self, (u16, Unplaced)> {
        let mut fixtures = self.fixtures.clone();
        for p in placed {
            let number = p.fixture.get();
            let entry = self
                .placed(&fixtures, p)
                .map_err(|refusal| (number, Unplaced::Refused(refusal)))?;
            if fixtures.iter().any(|e| {
                e.number == number || e.user_number == entry.user_number || e.shares_lights(&entry)
            }) {
                return Err((number, Unplaced::Taken));
            }
            let place = fixtures.partition_point(|e| e.number < number);
            fixtures.insert(place, Arc::new(entry));
        }
        Ok(self.with(fixtures))
    }

    /// The mode fixture `fixture` is patched in.
    pub fn mode(&self, fixture: u16) -> Option<&Mode> {
        self.entry(fixture).ok().map(|e| &e.mode)
    }

    /// The mode fixture `fixture` is patched in, lowered again at its first channel: what
    /// each channel is and how its controls group (`Controls`, #396). Off the tick.
    pub fn lowered(&self, fixture: u16) -> Result<(&Mode, Lowered), Refusal> {
        let entry = self.entry(fixture)?;
        let mut lowered = channels::lower_on(&self.controls, &entry.mode, &entry.taken);
        for config in &mut lowered.channels {
            config.rest = entry.rest(config.at, config.rest);
        }
        Ok((&entry.mode, lowered))
    }

    /// How far `light` pans and tilts, in degrees: 0 on an axis that does not move.
    pub fn travel(&self, light: LightNumber) -> (u16, u16) {
        self.entry_at(light)
            .map_or((0, 0), |(entry, _)| travel_of(&entry.mode))
    }

    /// How far the fixture `fixture` goes on `axis`, in degrees: 0 on an axis that it does not have.
    pub fn travel_on(&self, axis: Part, fixture: u16) -> u16 {
        let Ok(entry) = self.entry(fixture) else {
            return 0;
        };
        let (pan, tilt) = travel_of(&entry.mode);
        let has = (entry.fields.iter()).any(|light| light.take(axis).is_some());
        match axis {
            Part::Pan if has => pan,
            Part::Tilt if has => tilt,
            Part::Intensity
            | Part::Red
            | Part::Green
            | Part::Blue
            | Part::Shared
            | Part::Pan
            | Part::Tilt => 0,
        }
    }

    /// The fields of `light` and what a value offers on them. `None` for a light no
    /// fixture has.
    pub fn fields(&self, light: LightNumber) -> Option<&LightFields> {
        let (entry, from) = self.entry_at(light)?;
        entry.fields.get(from)
    }

    /// The property of a light that each channel shows, counted from 0 over the whole space, up to
    /// the last one that shows any.
    pub fn properties(&self) -> Vec<Option<Property>> {
        let mut properties = Vec::new();
        let lights = self.fixtures.iter().flat_map(|e| &e.fields);
        for (at, property) in lights.flat_map(LightFields::properties) {
            let at = at as usize;
            properties.resize(properties.len().max(at + 1), None);
            if let Some(shown) = properties.get_mut(at) {
                *shown = Some(property);
            }
        }
        properties
    }

    /// This patch with `quantity` fixtures of `kind` added, and their numbers: the first at `at`. More
    /// than one have a number after `name`, after the highest one in use.
    fn add(
        &self,
        name: &str,
        kind: Kind<'_>,
        at: ChannelNumbers,
        quantity: NonZeroU16,
        number: Option<NonZeroU32>,
        naming: Naming,
    ) -> Result<(Self, Vec<u16>), Refusal> {
        let user_numbers = self.new_numbers(number, usize::from(quantity.get()))?;
        let next = self.next_name(name, &[]);
        let is_numbered = naming != Naming::Keep && (quantity > NonZeroU16::MIN || next > 1);
        let numbered = is_numbered.then_some(next);
        let news = (0..).zip(user_numbers).map(|(nth, user_number)| {
            Ok(New {
                user_number,
                name: nth_name(name, numbered, nth)?,
                kind,
                options: FixtureOptions::default(),
            })
        });
        let news: Vec<New<'_>> = news.collect::<Result<_, Refusal>>()?;
        at.check(self.universes)?;
        let line = self.line(news.iter().map(|new| new.kind), Start::At(at))?;
        self.with_new(news, line)
    }

    /// This patch with the fixtures `news` added, each at its place in `line`, and their numbers, each the
    /// lowest free one.
    fn with_new(
        &self,
        news: Vec<New<'_>>,
        line: Vec<(Taken, LightNumber)>,
    ) -> Result<(Self, Vec<u16>), Refusal> {
        let mut fixtures = self.fixtures.clone();
        let mut numbers = Vec::new();
        for (new, (taken, first)) in news.into_iter().zip(line) {
            let placed = new.kind.placed(
                free_number(&fixtures).ok_or(Refusal::NoLightsLeft)?,
                new.user_number,
                new.name,
                taken.address(),
                first,
                new.options,
            );
            numbers.push(placed.fixture.get());
            put(&mut fixtures, Arc::new(self.build(placed, taken)?));
        }
        Ok((self.with(fixtures), numbers))
    }

    /// The channels and the first light of each fixture of `kinds`: the first one where `start` says,
    /// each other one at the next free place after the one before it, each on the first free lights.
    /// Refused when one of them has no place.
    fn line<'a>(
        &self,
        kinds: impl Iterator<Item = Kind<'a>>,
        start: Start,
    ) -> Result<Vec<(Taken, LightNumber)>, Refusal> {
        let mut next = None;
        let line = kinds
            .map(|kind| {
                let shape = kind.shape();
                let taken = match (next, start) {
                    (Some(next), _) => self.free_place(self.taken(), shape, next)?,
                    (None, Start::At(at)) => {
                        self.place(self.fixtures.iter().map(|e| &**e), shape, flat(at))?
                    }
                    (None, Start::From(at)) => {
                        let at = u32::try_from(flat(at)).unwrap_or(u32::MAX);
                        self.free_place(self.taken(), shape, at)?
                    }
                    (None, Start::Free) => self.first_place(&kind)?,
                };
                next = Some(taken.end());
                Ok((kind, taken))
            })
            .collect::<Result<_, Refusal>>()?;
        self.on_free_lights(line)
    }

    /// The channels and the first light of `quantity` copies of `entries`, which are in the order of their
    /// addresses. 1 copy of several fixtures keeps the distances between them, and `Start::At` refuses it when
    /// one of them has no room. More copies go one after the other ([`Self::line`]).
    fn copies(
        &self,
        entries: &[&Entry],
        start: Start,
        quantity: NonZeroU16,
    ) -> Result<Vec<(Taken, LightNumber)>, Refusal> {
        let keeps = (entries.first()).filter(|_| entries.len() > 1 && quantity == NonZeroU16::MIN);
        let Some(first) = keeps else {
            let kinds = (0..quantity.get()).flat_map(|_| entries.iter().map(|entry| entry.kind()));
            return self.line(kinds, start);
        };
        let from = first.taken.start();
        let mut base = match start {
            Start::At(at) | Start::From(at) => u32::try_from(flat(at)).unwrap_or(u32::MAX),
            Start::Free => self.first_place(&first.kind())?.start(),
        };
        // when 1 of them has no room, all of them go on by the way to its next free place
        'base: loop {
            let mut line = Vec::new();
            for entry in entries {
                let shape = entry.kind().shape();
                let to = base.saturating_add(entry.taken.start() - from);
                let taken = if matches!(start, Start::At(_)) {
                    self.place(self.fixtures.iter().map(|e| &**e), shape, to as usize)?
                } else {
                    self.free_place(self.taken(), shape, to)?
                };
                if taken.start() != to {
                    base = base.saturating_add(taken.start() - to);
                    continue 'base;
                }
                line.push((entry.kind(), taken));
            }
            return self.on_free_lights(line);
        }
    }

    /// Each fixture of `line` with its first light, on the first free lights.
    fn on_free_lights(
        &self,
        line: Vec<(Kind<'_>, Taken)>,
    ) -> Result<Vec<(Taken, LightNumber)>, Refusal> {
        let mut lights = lights_in(&self.fixtures);
        line.into_iter()
            .map(|(kind, taken)| {
                let needs = lights_of(kind.mode);
                let first = self.free_lights(&lights, needs)?;
                let run = (first.index(), u32::try_from(needs).unwrap_or(u32::MAX));
                lights.insert(lights.partition_point(|each| *each < run), run);
                Ok((taken, first))
            })
            .collect()
    }

    /// The first place for a fixture of `kind` when the hand gives none: a pixel panel starts with a
    /// universe that no other fixture uses, and each other one goes into a universe with no pixel panel.
    /// The first free place when there is no such universe.
    fn first_place(&self, kind: &Kind<'_>) -> Result<Taken, Refusal> {
        let shape = kind.shape();
        let is_panel = kind.panel().is_some();
        let mut closed = BTreeSet::new();
        for entry in &self.fixtures {
            if is_panel || entry.kind().panel().is_some() {
                let universe = |at: u32| at as usize / ADDRESSES;
                let runs = entry.taken.runs().iter();
                closed.extend(runs.flat_map(|run| {
                    universe(run.start)..=universe(run.start + run.count.saturating_sub(1))
                }));
            }
        }
        let mut universes =
            (0..usize::from(self.universes.count())).filter(|universe| !closed.contains(universe));
        let place = universes.find_map(|universe| {
            let start = u32::try_from(universe * ADDRESSES).ok()?;
            let taken = self.free_place(self.taken(), shape, start).ok()?;
            (taken.start() as usize / ADDRESSES == universe).then_some(taken)
        });
        place.map_or_else(|| self.free_place(self.taken(), shape, 0), Ok)
    }

    /// The channels of each fixture.
    fn taken(&self) -> impl Iterator<Item = &Taken> + Clone {
        self.fixtures.iter().map(|entry| &entry.taken)
    }

    /// The type and the mode of a pixel panel. Refused when the engine has too few lights for it,
    /// before the panel is built.
    fn panel(&self, panel: &Panel) -> Result<(&'static str, Mode), Refusal> {
        let pixels = u32::from(panel.columns.count()) * u32::from(panel.rows.count());
        if pixels > self.lights.count() {
            return Err(Refusal::NoLightsLeft);
        }
        Ok(taken::panel(panel))
    }

    /// How many channels the engine has.
    fn space(&self) -> usize {
        (self.universes.count() as usize) * ADDRESSES
    }

    /// The channels of a fixture of `shape` at the channel `start`, as the hand selected it.
    /// Refused when it does not fit there, and when one of `others` has one of its channels.
    fn place<'a>(
        &self,
        mut others: impl Iterator<Item = &'a Entry>,
        shape: Shape,
        start: usize,
    ) -> Result<Taken, Refusal> {
        if !shape.fits(start, self.space()) {
            return Err(shape.past_the_end());
        }
        let taken = shape.from(start);
        match others.find(|entry| entry.taken.meets(&taken).is_some()) {
            Some(entry) => Err(Refusal::Overlaps {
                fixture: entry.number,
            }),
            None => Ok(taken),
        }
    }

    /// The first place from the channel `start` on where a fixture of `shape` has room beside
    /// `others`.
    fn free_place<'a>(
        &self,
        others: impl Iterator<Item = &'a Taken> + Clone,
        shape: Shape,
        start: u32,
    ) -> Result<Taken, Refusal> {
        let mut start = start as usize;
        while shape.fits(start, self.space()) || !shape.suits(start) {
            let taken = shape.from(start);
            let used = (others.clone()).filter_map(|other| other.meets(&taken));
            start = match used.min() {
                _ if !shape.suits(start) => (start / ADDRESSES + 1) * ADDRESSES,
                Some(end) => end as usize,
                None => return Ok(taken),
            };
        }
        Err(shape.past_the_end())
    }

    /// The fixture `new` on the channels `taken`.
    fn build(&self, new: Placed, taken: Taken) -> Result<Entry, Refusal> {
        let first = new
            .first
            .checked_sub(1)
            .and_then(|index| LightNumber::new(index, self.lights))
            .ok_or(Refusal::NoLightsLeft)?;
        let rigged = compile_with(
            &self.controls,
            &new.mode,
            &taken,
            first,
            (self.universes, self.lights),
        )
        .map_err(refusal)?;
        Ok(Entry {
            number: new.fixture.get(),
            user_number: new.user_number.get(),
            name: new.name,
            maker: new.maker,
            model: new.model,
            mode: new.mode,
            wiring: new.wiring,
            taken,
            first,
            lights: rigged.lights,
            fields: dimmed(rigged.fields, &new.options),
            options: new.options,
            writers: rigged.writers,
            configured: rigged.configured,
            followers: rigged.followers,
            lamps: rigged.lamps,
        })
    }

    /// The fixtures `numbers` in the order of the hand. Refused when one is not patched.
    fn entries(&self, numbers: &Fixtures) -> Result<Vec<&Entry>, Refusal> {
        numbers.numbers().map(|number| self.entry(number)).collect()
    }

    /// The fixtures `numbers` in the order of their addresses, as [`Self::entries`] gives them.
    fn by_address(&self, numbers: &Fixtures) -> Result<Vec<&Entry>, Refusal> {
        let mut entries = self.entries(numbers)?;
        entries.sort_by_key(|entry| entry.taken.start());
        Ok(entries)
    }

    /// This patch after `make` made each of the fixtures `numbers` anew, in the order of their
    /// addresses. It gets the fixture, the first channel after the one before it, the fixtures
    /// that have their place now, and each fixture for its lights.
    fn remade(
        &self,
        numbers: &Fixtures,
        mut make: impl FnMut(&Entry, Option<u32>, &[&Entry], &[Arc<Entry>]) -> Result<Entry, Refusal>,
    ) -> Result<Self, Refusal> {
        let entries = self.by_address(numbers)?;
        let mut fixtures = self.fixtures.clone();
        let mut left: BTreeSet<u16> = entries.iter().map(|entry| entry.number).collect();
        let mut next = None;
        for was in entries {
            let others: Vec<&Entry> = (fixtures.iter().map(|entry| &**entry))
                .filter(|entry| !left.contains(&entry.number))
                .collect();
            let now = make(was, next, &others, &fixtures)?;
            next = Some(now.taken.end());
            left.remove(&now.number);
            put(&mut fixtures, Arc::new(now));
        }
        Ok(self.with(fixtures))
    }

    /// This patch with the first of the fixtures `numbers` at `at`. The others keep their distance
    /// to it, or go one after the other with `in_line`.
    fn moved(
        &self,
        numbers: &Fixtures,
        at: ChannelNumbers,
        in_line: bool,
    ) -> Result<Self, Refusal> {
        let to = flat(at);
        let mut by = None;
        at.check(self.universes)?;
        self.remade(numbers, |was, next, others, _| {
            let shape = was.kind().shape();
            let others = others.iter().copied();
            let from = was.taken.start() as usize;
            let first = *by.get_or_insert(from);
            let taken = match next.filter(|_| in_line) {
                Some(next) => self.free_place(others.map(|entry| &entry.taken), shape, next)?,
                None => self.place(others, shape, to + from - first)?,
            };
            self.build(was.placed(), taken)
        })
    }

    /// This patch with the fixtures `numbers` in another type, another mode or another wiring. Each
    /// has its number, its name and its options. It keeps its lights when it has as many as before,
    /// else it gets the first free ones. It keeps its address too when there is room, else it goes
    /// to the next free place.
    fn retyped(&self, numbers: &Fixtures, kind: Kind<'_>) -> Result<Self, Refusal> {
        let shape = kind.shape();
        let mut made = Vec::new();
        let patch = self.remade(numbers, |was, next, others, all| {
            let start = was.taken.start().max(next.unwrap_or_default());
            let taken = self.free_place(others.iter().map(|entry| &entry.taken), shape, start)?;
            let needs = lights_of(kind.mode);
            let others = || all.iter().filter(|e| e.number != was.number).cloned();
            let first = if needs == (was.lights as usize) {
                was.first
            } else {
                self.free_lights(&lights_in(&others().collect::<Vec<_>>()), needs)?
            };
            let number = NonZeroU16::new(was.number).ok_or(Refusal::NotPatched)?;
            let new = kind.placed(
                number,
                was.user_number,
                was.name.clone(),
                taken.address(),
                first,
                was.options_on(kind.mode),
            );
            made.push(was.number);
            self.build(new, taken)
        })?;
        let mut followed = patch.clone();
        for number in made {
            let (was, now) = (self.entry(number)?, patch.entry(number)?);
            followed.follow(&Parts::of(was), &Parts::of(now));
        }
        Ok(followed.with(patch.fixtures))
    }

    /// The groups and the position palettes follow the fixture from the lights of `was` to
    /// those of `now`: a light that is a member stays the same part. When a group then has no
    /// light of the fixture, or had all of them and now has not, the fixture itself is the
    /// member, on the cell of the first of its lights: so a group keeps the fixture (A 227). A
    /// position keeps its degrees ([`turned`]).
    fn follow(&mut self, was: &Parts<'_>, now: &Parts<'_>) {
        let its = |member: &Member| match *member {
            Member::Light { light } => was.entry.has(light).then_some(light),
            Member::Fixture { .. } => None,
        };
        let gone =
            |member: &Member| its(member).is_some_and(|light| was.same(light, now).is_none());
        for group in &mut self.groups {
            let held: BTreeSet<u32> = group.members.iter().filter_map(its).collect();
            let kept = held
                .iter()
                .filter_map(|&light| was.same(light, now))
                .count();
            let whole = held.len() == was.lights().len();
            let needs = if whole { now.lights().len() } else { 1 };
            if kept < needs {
                let fixture = now.entry.number;
                if let Some(first) = group.members.iter_mut().find(|m| its(m).is_some()) {
                    *first = Member::Fixture { fixture };
                }
                group.leave(|member| its(member).is_some());
            }
            group.leave(gone);
            for member in &mut group.members {
                if let Member::Light { light } = member {
                    *light = was.same(*light, now).unwrap_or(*light);
                }
            }
        }
        for palette in &mut self.position_palettes {
            let positions = was.values(now, Property::Position, |light| {
                let mut heads = palette.heads.iter();
                heads
                    .find(|(head, _)| head.index() + 1 == light)
                    .map(|(_, at)| *at)
            });
            palette
                .heads
                .retain(|(light, _)| !was.entry.has(light.index() + 1));
            let lights = self.lights;
            let (from, to) = (travel_of(&was.entry.mode), travel_of(&now.entry.mode));
            palette
                .heads
                .extend(positions.into_iter().filter_map(|(light, at)| {
                    let light = LightNumber::new(light.checked_sub(1)?, lights)?;
                    Some((light, turned(at, from, to)))
                }));
        }
    }

    /// The fixture `new` of a show file, to stand beside `fixtures`. It can be where the hand
    /// cannot put it: an older desk let a fixture go on in the next universe.
    fn placed(&self, fixtures: &[Arc<Entry>], new: Placed) -> Result<Entry, Refusal> {
        new.at.check(self.universes)?;
        let shape = new.kind().shape().crossing();
        let others = fixtures.iter().map(|entry| &**entry);
        let others = others.filter(|entry| entry.number != new.fixture.get());
        let taken = self.place(others, shape, flat(new.at))?;
        self.build(new, taken)
    }

    /// `cue`, a cue on the patch `before`, after a change of the type or the mode of the
    /// fixtures `numbers` there made this patch: the values that it gives them go to their
    /// lights here, each attribute as [`Parts::values`] says. A group entry stays, and a head
    /// entry holds each value that the group entries do not give. `None` when a value has no real
    /// unit.
    pub fn cue_from(&self, before: &Self, numbers: &Fixtures, cue: &Cue) -> Option<Cue> {
        let cued = before.cue_values(cue).ok()?;
        let mut others = cue.clone();
        let mut lights: BTreeMap<u32, CueValues> = BTreeMap::new();
        for entry in before.entries(numbers).ok()? {
            others = others.without(before.run(entry)?);
            let was = Parts::of(entry);
            let now = Parts::of(self.entry(entry.number).ok()?);
            for property in Property::ALL {
                let of = |light: u32| {
                    let values = cued.get(&light)?.only(property);
                    (values != CueValues::default()).then_some(values)
                };
                for (light, value) in was.values(&now, property, of) {
                    let values = lights.entry(light).or_default();
                    *values = values.with_held(&value, self.controls.parts());
                }
            }
        }
        self.with_values(&others, lights)
    }

    /// `cue`, a cue on the patch `before`, after a change of the names or the palettes there made
    /// this patch: it gives each light the values that it gave there. Each group entry and each
    /// palette number follow the change. An entry takes the colour of a colour palette that goes.
    /// A light takes its position of a position palette that goes, and its values of a group that
    /// goes, in a head entry. `None` when a value has no real unit.
    pub fn cue_after(&self, before: &Self, cue: &Cue) -> Option<Cue> {
        let mut entries = Vec::new();
        for entry in cue.as_slice() {
            let values = before.values_after(self, &entry.values, None)?;
            entries.push(CueEntry { values, ..*entry });
        }
        entries.retain(|entry| entry.values != CueValues::default());
        let mut groups = Vec::new();
        for entry in cue.groups() {
            if let Some(group) = self.group_after(before, entry.group) {
                let values = before.values_after(self, &entry.values, None)?;
                groups.push(CueGroupEntry { group, values });
            }
        }
        groups.retain(|entry| entry.values != CueValues::default());
        let fx: Vec<CueFx> = (cue.fx().iter())
            .filter_map(|fx| {
                let group = self.group_after(before, fx.group)?;
                Some(CueFx { group, ..*fx })
            })
            .collect();
        let mut lights = before.cue_values(cue).ok()?;
        for (light, values) in &mut lights {
            let light = LightNumber::new(light.checked_sub(1)?, self.lights);
            *values = before.values_after(self, values, light)?;
        }
        let followed = Cue::new(entries)
            .with_groups(groups)
            .with_channels(cue.channels());
        self.with_values(&cue.clone().with_values_of(followed).with_fx(fx), lights)
    }

    /// `values` on this patch, as they are on the patch `now` that a change made of it: each
    /// palette number follows the change, and the colour of a colour palette that goes takes the
    /// place of its number. So does the position of `light` of a position palette that goes, when
    /// there is a light. `None` when a value has no real unit.
    fn values_after(
        &self,
        now: &Self,
        values: &CueValues,
        light: Option<LightNumber>,
    ) -> Option<CueValues> {
        let colour_palette =
            (values.colour_palette).and_then(|at| now.palette_after(self, PaletteKind::Colour, at));
        let position_palette = (values.position_palette)
            .and_then(|at| now.palette_after(self, PaletteKind::Position, at));
        let (colour, parts) = match values.colour_palette {
            Some(_) if colour_palette.is_none() => {
                (self.cue_colour(values).ok()?, self.cue_controls(values))
            }
            _ => (None, Controls::NONE),
        };
        let gone = Light {
            colour,
            controls: parts,
            position: match (values.position_palette, light) {
                (Some(number), Some(light)) if position_palette.is_none() => {
                    self.palette_position(number, light).ok()?
                }
                _ => None,
            },
            ..Light::default()
        };
        let (pan, tilt) = light.map_or((0, 0), |light| self.travel(light));
        let kept = CueValues {
            colour_palette,
            position_palette,
            ..*values
        };
        let gone = CueValues::of(&gone, pan, tilt)?;
        Some(kept.with_held(&gone, self.controls.parts()))
    }

    /// `cue` with a head entry for each value of `lights`, by light counted from 1, that `cue`
    /// does not give the light. It stays as it is when it gives them all. `None` when a group or a
    /// palette of it is gone. A colour is complete: with another colour, or with one
    /// part less, the entry has the colour and each part.
    fn with_values(
        &self,
        cue: &Cue,
        lights: impl IntoIterator<Item = (u32, CueValues)>,
    ) -> Option<Cue> {
        let given = self.cue_values(cue).ok()?;
        let missing = head_entries(lights.into_iter().map(|(light, values)| {
            let given = given.get(&light).copied().unwrap_or_default();
            let parts = self.controls.parts();
            let differs = |property| values.only(property) != given.only(property);
            let whole = differs(Property::Colour)
                || !(given.controls.held().and(parts)).is_in(values.controls.held());
            let own = (Property::ALL.into_iter())
                .filter(|property| {
                    let part = matches!(property, Property::Control(part) if parts.has(*part));
                    if *property == Property::Colour || whole && part {
                        whole
                    } else {
                        differs(*property)
                    }
                })
                .fold(CueValues::default(), |own, property| {
                    own.with_held(&values.only(property), parts)
                });
            (light, own)
        }));
        if missing.is_empty() {
            return Some(cue.clone());
        }
        Some(
            cue.clone()
                .updated(&Cue::new(missing), self.controls.parts()),
        )
    }

    /// Each light of the fixture `of` of a copy with the light of the copy that is the same part, both
    /// counted from 1.
    fn copied_lights(&self, copies: &[Copied]) -> Vec<(u32, u32)> {
        let lights = |number: u16| Some(Parts::of(self.entry(number).ok()?).lights());
        (copies.iter())
            .filter_map(|copy| Some(lights(copy.of)?.zip(lights(copy.fixture)?)))
            .flatten()
            .collect()
    }

    /// Each copy goes into the groups of its fixture, with the same heads, and each position palette
    /// holds the same position for it.
    fn copy_members(&mut self, copies: &[Copied]) {
        let lights = self.copied_lights(copies);
        let same = |member: &Member| -> Vec<Member> {
            let of_light = |light: u32| {
                let of = lights.iter().filter(move |(of, _)| *of == light);
                of.map(|&(_, light)| Member::Light { light })
            };
            match *member {
                Member::Light { light } => of_light(light).collect(),
                Member::Fixture { fixture } => (copies.iter())
                    .filter(|copy| copy.of == fixture)
                    .map(|copy| Member::Fixture {
                        fixture: copy.fixture,
                    })
                    .collect(),
            }
        };
        let mut patch = self.clone();
        for group in &self.groups {
            let news: Vec<Member> = group.members.iter().flat_map(same).collect();
            if !news.is_empty() {
                patch = patch.with_members(&group.name, news);
            }
        }
        for palette in &mut patch.position_palettes {
            let heads = palette.heads.iter().flat_map(|&(head, at)| {
                let of = move |(of, _): &&(u32, u32)| *of == head.index() + 1;
                (lights.iter().filter(of)).map(move |&(_, light)| (light, at))
            });
            let heads: Vec<(u32, Position)> = heads.collect();
            palette
                .heads
                .extend(heads.into_iter().filter_map(|(light, at)| {
                    Some((LightNumber::new(light.checked_sub(1)?, self.lights)?, at))
                }));
        }
        *self = patch;
    }

    /// `cue`, a cue on the patch `before`, after the fixtures `copies` were added there: it gives each
    /// copy what it gives its fixture. What a group entry already gives a copy needs no entry of its own.
    pub fn cue_with_copies(&self, before: &Self, copies: &[Copied], cue: &Cue) -> Option<Cue> {
        let cued = before.cue_values(cue).ok()?;
        let lights: BTreeMap<u32, CueValues> = (self.copied_lights(copies).into_iter())
            .filter_map(|(of, light)| Some((light, *cued.get(&of)?)))
            .collect();
        let of_copies = copies.iter().flat_map(|copy| {
            let its = cue.channels().iter().filter(|each| each.fixture == copy.of);
            its.map(|each| CueChannels {
                fixture: copy.fixture,
                ..*each
            })
        });
        let mut channels: Vec<CueChannels> = cue.channels().to_vec();
        channels.extend(of_copies);
        channels.sort_by_key(|each| (each.fixture, each.channel));
        self.with_values(&cue.clone().with_channels(channels), lights)
    }

    /// Whether `cue` gives one of the fixtures `numbers` a value, itself or by one of its groups.
    pub fn is_in(&self, cue: &Cue, numbers: &[u16]) -> bool {
        let values = self.cue_values(cue).unwrap_or_default();
        let mut entries = numbers.iter().filter_map(|number| self.entry(*number).ok());
        entries.any(|entry| values.keys().any(|light| entry.has(*light)))
            || (cue.channels().iter()).any(|each| numbers.contains(&each.fixture))
    }

    /// The number of each fixture that `next` has and this patch does not.
    pub fn added_in(&self, next: &Self) -> Vec<u16> {
        let numbers = next.fixtures.iter().map(|entry| entry.number);
        numbers
            .filter(|number| self.entry(*number).is_err())
            .collect()
    }

    /// This patch after [`Self::add`] added the fixtures `numbers`, and the reply, which says the
    /// number of the first.
    fn patched(self, numbers: &[u16]) -> (Option<Self>, Vec<PatchEffect>) {
        let first = numbers.first();
        let reply = first.map(|&fixture| PatchEffect::Patched { fixture });
        (Some(self), reply.into_iter().collect())
    }

    /// The number after the highest "`name` n" of the fixtures without `but`, 1 when none has
    /// such a name. The name with no number counts as 1.
    fn next_name(&self, name: &str, but: &[&Entry]) -> u32 {
        self.fixtures
            .iter()
            .filter(|e| but.iter().all(|other| other.number != e.number))
            .filter_map(|e| {
                let after = e.name.strip_prefix(name)?;
                if after.is_empty() {
                    return Some(1);
                }
                after.strip_prefix(' ')?.parse::<u32>().ok()
            })
            .max()
            .map_or(1, |highest| highest.saturating_add(1))
    }

    /// `Unsupported` when a light of `runs` cannot show `value`, and no other one can.
    pub fn supports(&self, runs: &[LightRun], value: Value) -> Result<(), Refusal> {
        supports(&self.writers, runs, &value.light())
    }

    /// The cue of what the lights of `held` hold, in real units (M5). A light with the
    /// number of a palette refers to that palette in place of its colour or its position
    /// (Q21), a colour with each part that the palette gives. For each value of `groups`, in their order, the cue has one group entry when
    /// each head of the group holds its property and the lights where it still holds have
    /// one value of it (M6). The entry of a group also has its
    /// `values`. The head entries hold each
    /// other value, so the cue gives each light what it holds: lights one after the other
    /// with the same values share one head entry.
    pub fn cue(
        &self,
        held: &[(LightRun, Light, PaletteNumbers)],
        groups: &[GroupHold],
        values: &[GroupValue],
    ) -> Result<Cue, Refusal> {
        let lights = self.held_values(held)?;
        let grouped = Cue::default().with_groups(self.group_entries(&lights, groups, values));
        (self.with_values(&grouped, lights)).ok_or(Refusal::InvalidField)
    }

    /// The values that each light of `held` holds, in real units, by light counted from 1, in
    /// light order: a palette number in place of its colour or its position.
    fn held_values(
        &self,
        held: &[(LightRun, Light, PaletteNumbers)],
    ) -> Result<Vec<(u32, CueValues)>, Refusal> {
        let mut lights = Vec::new();
        for (run, light, palettes) in held {
            let first = run.first().index();
            for index in first..first.saturating_add(run.count()) {
                let at = LightNumber::new(index, self.lights).ok_or(Refusal::NoSuchLight)?;
                let (pan, tilt) = self.travel(at);
                let mut values = CueValues::of(light, pan, tilt).ok_or(Refusal::OutsideTravel)?;
                if let Some(number) = palettes.colour
                    && self.has_whole(number, at, palettes.parts, light.controls.held())
                {
                    values.colour = None;
                    values.colour_palette = Some(number);
                    values.controls = values.controls.without(self.controls.parts());
                }
                if palettes.position.is_some() {
                    values.position = None;
                    values.position_palette = palettes.position;
                }
                lights.push((index + 1, values));
            }
        }
        lights.sort_unstable_by_key(|(light, _)| *light);
        Ok(lights)
    }

    /// The group entries of a cue of `lights`, by light counted from 1 in light order (M6):
    /// for each value of `groups`, in their order, when each head of its group holds its
    /// property in `lights`, and the lights where the value still holds have one value of
    /// it. The values of one group share its entry. A group that no longer is gives none.
    fn group_entries(
        &self,
        lights: &[(u32, CueValues)],
        groups: &[GroupHold],
        values: &[GroupValue],
    ) -> Vec<CueGroupEntry> {
        let part = |light: u32, property: Property| {
            lights
                .binary_search_by_key(&light, |(at, _)| *at)
                .ok()
                .and_then(|at| lights.get(at))
                .map(|(_, values)| values.only(property))
                .unwrap_or_default()
        };
        let mut entries: Vec<CueGroupEntry> = Vec::new();
        let mut give = |group: Text, value: CueValues| {
            match entries.iter_mut().find(|entry| entry.group == group) {
                Some(entry) => {
                    // the group holds each part of a colour beside the colour
                    let parts = entry.values.controls;
                    entry.values = entry.values.with_held(&value, ControlSet::NONE);
                    entry.values.controls = parts.with(&value.controls);
                }
                None => entries.push(CueGroupEntry {
                    group,
                    values: value,
                }),
            }
        };
        for each in values {
            give(each.group, self.values_of(each));
        }
        for hold in groups {
            let Ok(heads) = self.runs(Target::Group { group: hold.group }) else {
                continue;
            };
            if numbers(&heads).any(|light| part(light, hold.property) == CueValues::default()) {
                continue;
            }
            let mut values = numbers(&hold.lights).map(|light| part(light, hold.property));
            let Some(value) = values.next() else {
                continue;
            };
            if values.any(|other| other != value) {
                continue;
            }
            give(hold.group, value);
        }
        entries
    }

    /// `of` in real units, with the number of its palette in place of the values of the palette.
    fn values_of(&self, of: &GroupValue) -> CueValues {
        let is_part = matches!(of.value.property(), Property::Control(part) if self.controls.parts().has(part));
        let (pan, tilt) = GroupValue::TRAVEL;
        let own = CueValues::of(&of.value.light(), pan, tilt).unwrap_or_default();
        match of.value.property() {
            Property::Colour if of.palette.is_some() => CueValues {
                colour_palette: of.palette,
                ..CueValues::default()
            },
            Property::Position if of.palette.is_some() => CueValues {
                position_palette: of.palette,
                ..CueValues::default()
            },
            Property::Control(_) if of.palette.is_some() && is_part => CueValues::default(),
            Property::Intensity
            | Property::Colour
            | Property::Position
            | Property::Gobo(_)
            | Property::Control(_) => own,
        }
    }

    /// The lights that come into a group when this patch takes the place of `before`, with the
    /// name of the group here.
    pub fn joining(&self, before: &Self) -> Vec<(Text, Vec<LightRun>)> {
        let lights = |patch: &Self, group: &Group| -> BTreeSet<u32> {
            let runs = patch.members_runs(&group.members).unwrap_or_default();
            numbers(&runs).collect()
        };
        let (was, now) = (before.group_names(), self.group_names());
        let come = self.groups.iter().filter_map(|group| {
            let old = place_in(&now, &was, &group.name).and_then(|at| before.groups.get(at));
            let old = old.map(|old| lights(before, old)).unwrap_or_default();
            let runs = lights(self, group)
                .into_iter()
                .filter(|light| !old.contains(light));
            let run = |light: u32| {
                let index = light.checked_sub(1)?;
                LightRun::new(LightNumber::new(index, self.lights)?, 1, self.lights)
            };
            let runs = self.joined(runs.filter_map(run).collect());
            (!runs.is_empty()).then_some((Text::new(&group.name)?, runs))
        });
        come.collect()
    }

    /// `value`, a value of a head that pans and tilts `from` degrees, for each light of `runs` that
    /// shows it: a position is in the same degrees on each travel.
    pub fn given_to(
        &self,
        runs: &[LightRun],
        value: Value,
        from: (u16, u16),
    ) -> Vec<(Value, Vec<LightRun>)> {
        let mut given: Vec<(Value, Vec<LightRun>)> = Vec::new();
        for light in runs.iter().copied().flat_map(ranged) {
            let index = light.checked_sub(1);
            let Some(light) = index.and_then(|index| LightNumber::new(index, self.lights)) else {
                continue;
            };
            let shows = self
                .fields(light)
                .is_some_and(|own| own.shows(value.property()));
            let Some(run) = LightRun::new(light, 1, self.lights).filter(|_| shows) else {
                continue;
            };
            let value = if let Value::Position(at) = value {
                Value::Position(turned(at, from, self.travel(light)))
            } else {
                value
            };
            match given.iter_mut().find(|(same, _)| *same == value) {
                Some((_, runs)) => runs.push(run),
                None => given.push((value, vec![run])),
            }
        }
        for (_, runs) in &mut given {
            *runs = self.joined(core::mem::take(runs));
        }
        given
    }

    /// The changes that hold the values of `cue` in the programmer: those of a group for the group, then those
    /// of the heads. Its channels are in [`Self::bind_channels`].
    pub fn held_of(&self, cue: &Cue) -> Result<Vec<PatchEffect>, Refusal> {
        let mut held = Vec::new();
        for entry in cue.groups() {
            let runs = self.runs(Target::Group { group: entry.group })?;
            self.hold_values(Some(entry.group), &runs, &entry.values, &mut held)?;
        }
        for entry in cue.as_slice() {
            let run = (entry.light.checked_sub(1))
                .and_then(|first| LightNumber::new(first, self.lights))
                .and_then(|first| LightRun::new(first, entry.count, self.lights))
                .ok_or(Refusal::NoSuchLight)?;
            self.hold_values(None, &[run], &entry.values, &mut held)?;
        }
        Ok(held)
    }

    /// Adds the changes that hold `values` on the lights of `runs`, set on the group `group` when one.
    fn hold_values(
        &self,
        group: Option<Text>,
        runs: &[LightRun],
        values: &CueValues,
        held: &mut Vec<PatchEffect>,
    ) -> Result<(), Refusal> {
        let (pan, tilt) = GroupValue::TRAVEL;
        let of_group = values.light(pan, tilt).ok_or(Refusal::OutsideTravel)?;
        let colour = self.cue_colour(values)?;
        if colour.is_some() {
            // a colour is complete, so no part of a colour below it stays
            let covered: BTreeSet<u32> = numbers(runs).collect();
            for effect in held.iter_mut() {
                if let PatchEffect::Grab {
                    value: Value::Control(ControlValue { control, .. }),
                    runs,
                    ..
                } = effect
                    && self.controls.parts().has(*control)
                {
                    *runs = self.runs_of(numbers(runs).filter(|light| !covered.contains(light)));
                }
            }
            held.retain(
                |effect| !matches!(effect, PatchEffect::Grab { runs, .. } if runs.is_empty()),
            );
        }
        let gobos = (1..).zip(values.gobos).filter_map(|(number, slot)| {
            Some(Value::Gobo(engine_core::Gobo {
                wheel: engine_core::Wheel::new(number)?,
                slot: slot?,
            }))
        });
        let all = (of_group.intensity.map(Value::Intensity).into_iter())
            .chain(colour.map(Value::Colour))
            .chain(gobos)
            .collect::<Vec<_>>();
        let controls = self.cue_controls(values);
        for value in all.into_iter().chain(controls.values()) {
            let property = value.property();
            let palette = (values.colour_palette)
                .filter(|_| values.from_palette(property, self.controls.parts()));
            let shows = self.runs_of(numbers(runs).filter(|light| self.shows_at(*light, property)));
            held.extend(self.held(group, shows, value, palette));
        }
        if values.has(Property::Position) {
            let mut places: Vec<(Position, Vec<u32>)> = Vec::new();
            for number in numbers(runs).filter(|light| self.shows_at(*light, Property::Position)) {
                let light =
                    LightNumber::new(number - 1, self.lights).ok_or(Refusal::NoSuchLight)?;
                let (pan, tilt) = self.travel(light);
                let at = match values.position_palette {
                    Some(palette) => self.palette_position(palette, light)?,
                    None => values.light(pan, tilt).and_then(|light| light.position),
                };
                let Some(at) = at else { continue };
                match places.iter_mut().find(|(same, _)| *same == at) {
                    Some((_, lights)) => lights.push(number),
                    None => places.push((at, vec![number])),
                }
            }
            let palette = values.position_palette;
            if places.is_empty() {
                let of_palette = palette.and_then(|at| {
                    self.position_palettes
                        .get(usize::from(at).checked_sub(1)?)?
                        .other
                });
                let at = of_group.position.or(of_palette).map(Value::Position);
                held.extend(at.and_then(|at| self.held(group, Vec::new(), at, palette)));
            }
            for (at, lights) in places {
                let runs = self.runs_of(lights.into_iter());
                held.extend(self.held(group, runs, Value::Position(at), palette));
            }
        }
        Ok(())
    }

    /// The change that holds `value` on `runs`, or for the group `group` when no light has the property.
    fn held(
        &self,
        group: Option<Text>,
        runs: Vec<LightRun>,
        value: Value,
        palette: Option<u16>,
    ) -> Option<PatchEffect> {
        if runs.is_empty() {
            return Some(PatchEffect::GroupValue(GroupValue {
                group: group?,
                value,
                palette,
            }));
        }
        Some(PatchEffect::Grab {
            value,
            runs,
            palette,
            fade: Duration::ZERO,
            group,
        })
    }

    /// Whether the light `light`, counted from 1, has `property`.
    fn shows_at(&self, light: u32, property: Property) -> bool {
        (light.checked_sub(1))
            .and_then(|index| self.fields(LightNumber::new(index, self.lights)?))
            .is_some_and(|own| own.shows(property))
    }

    /// `lights`, each counted from 1, as runs.
    fn runs_of(&self, lights: impl Iterator<Item = u32>) -> Vec<LightRun> {
        let run = |light: u32| {
            let first = LightNumber::new(light.checked_sub(1)?, self.lights)?;
            LightRun::new(first, 1, self.lights)
        };
        self.joined(lights.filter_map(run).collect())
    }

    /// What each light of each fixture that `of` takes by its lights shows (A 126), as
    /// [`LightFields::shown`] gives it from `word`, the word on a field before the Grand
    /// Master, the group masters and Blackout, and `intensity`, the intensity of a light that
    /// no dimmer carries. One light for each run, in light order, as [`Patch::cue`] takes
    /// them.
    pub fn shown(
        &self,
        of: impl Fn(LightRun) -> bool,
        word: impl Fn(Field) -> u16,
        intensity: impl Fn(LightNumber) -> Option<u16>,
    ) -> Vec<(LightRun, Light, PaletteNumbers)> {
        let (word, intensity) = (&word, &intensity);
        let mut shown: Vec<(LightRun, Light, PaletteNumbers)> = self
            .fixtures
            .iter()
            .filter(|e| LightRun::new(e.first, e.lights, self.lights).is_some_and(&of))
            .flat_map(|e| {
                (e.first.index()..)
                    .zip(&e.fields)
                    .filter_map(move |(index, fields)| {
                        let light = LightNumber::new(index, self.lights)?;
                        Some((
                            LightRun::new(light, 1, self.lights)?,
                            fields.shown(word, intensity(light)),
                            PaletteNumbers::default(),
                        ))
                    })
            })
            .collect();
        shown.sort_unstable_by_key(|(run, _, _)| run.first().index());
        shown
    }

    /// Each entry of `cue`, with `fx` as its FX, with its lights counted from 1, lowest priority first: the group
    /// entries in their order, the head entries (M6), then each FX on the lights of its group,
    /// in the order of its layers (FX-ITEM). A script gives values only to some of them
    /// (Q18, [`Self::takes_layer`]). Refused when one of them names no group.
    fn layers(&self, cue: &Cue, fx: &[CueFx]) -> Result<Vec<Layer>, Refusal> {
        let mut layers = Vec::with_capacity(cue.groups().len() + cue.as_slice().len());
        for entry in cue.groups() {
            let heads = self.runs(Target::Group { group: entry.group })?;
            layers.push(Layer {
                lights: heads.iter().map(|run| ranged(*run)).collect(),
                values: entry.values,
                covers: true,
            });
        }
        for entry in cue.as_slice() {
            let first = entry.light;
            let lights = core::iter::once(first..first + entry.count);
            layers.push(Layer {
                lights: lights.collect(),
                values: entry.values,
                covers: true,
            });
        }
        for fx in fx {
            let heads = self.runs(Target::Group { group: fx.group })?;
            let Some(values) = fx.values() else {
                continue;
            };
            let lights = heads.iter().map(|run| ranged(*run));
            let lights = match fx.kind {
                FxKind::Script(script) => (lights.flatten())
                    .filter(|light| self.takes_layer(&script, *light))
                    .map(|light| light..light + 1)
                    .collect(),
                FxKind::Colour(_) | FxKind::Move(_) => lights.collect(),
            };
            layers.push(Layer {
                lights,
                values,
                covers: fx.covers(),
            });
        }
        Ok(layers)
    }

    /// Whether `script` changes the light `light`, counted from 1: its colours are for a
    /// light that [`Entry::takes_picture`], and its brightness for each light with an intensity.
    fn takes_layer(&self, script: &FxScript, light: u32) -> bool {
        match script.gives {
            FxGives::Brightness => light
                .checked_sub(1)
                .and_then(|index| LightNumber::new(index, self.lights))
                .and_then(|light| self.fields(light))
                .is_some_and(|fields| fields.shows(Property::Intensity)),
            FxGives::Colour => self.fixtures.iter().any(|e| e.takes_picture(light)),
        }
    }

    /// The cells that each FX of `cue` with a script draws, each with its light, and the layers of each
    /// light that shows one, in the order of the cells. A layer covers the ones below it as
    /// [`CueFx::covers`] says, and a brightness as Normal covers the brightness below it.
    fn fx_layers(&self, cue: &Cue) -> Result<(Vec<Option<GroupCells>>, Vec<Steps>), Refusal> {
        let mut grids = Vec::with_capacity(cue.fx().len());
        let mut lights: Vec<Steps> = Vec::new();
        let mut places: BTreeMap<u32, usize> = BTreeMap::new();
        for (number, fx) in cue.fx().iter().enumerate() {
            let FxKind::Script(script) = fx.kind else {
                grids.push(None);
                if fx.covers() {
                    let runs = self.runs(Target::Group { group: fx.group })?;
                    for light in runs.into_iter().flat_map(ranged) {
                        let index = light - 1;
                        if let Some(own) = places.get(&index).and_then(|at| lights.get_mut(*at)) {
                            *own = Steps::of(index);
                        }
                    }
                }
                continue;
            };
            let group = self.group(fx.group.as_str())?;
            let (mut grid, cells) = self.cells(group)?;
            for &(light, cell) in &cells {
                let index = LightNumber::new(light, self.lights).ok_or(Refusal::NoSuchLight)?;
                let Some(fields) = self
                    .fields(index)
                    .filter(|_| self.takes_layer(&script, light + 1))
                else {
                    continue;
                };
                grid.white |= fields.has_white();
                let at = *places.entry(light).or_insert_with(|| {
                    lights.push(Steps::of(light));
                    lights.len() - 1
                });
                let Some(own) = lights.get_mut(at).filter(|own| !own.has(number)) else {
                    continue;
                };
                let layer = FxLayer {
                    fx: number,
                    cell,
                    still: false,
                };
                if fx.covers() {
                    *own = Steps::of(light);
                    own.white = fields.has_white().then_some(script.white);
                }
                match script.gives {
                    FxGives::Colour if fields.mixes_colour() => own.colours.push(layer),
                    FxGives::Colour => {}
                    FxGives::Brightness => {
                        if fx.hides_brightness() {
                            own.intensities.clear();
                        }
                        own.intensities.push(layer);
                    }
                }
            }
            grids.push(Some((grid, cells)));
        }
        Ok((grids, lights))
    }

    /// The values that the entries of `cue` hold for each of its lights, by light counted from
    /// 1: on each attribute a later group entry has priority over an earlier one, and a head
    /// entry over the group entries (M6). They are what an edit of the cue keeps, so an FX
    /// gives none. Refused when a group entry names no group.
    pub fn cue_values(&self, cue: &Cue) -> Result<BTreeMap<u32, CueValues>, Refusal> {
        self.shown_values(cue, &[])
    }

    /// The values that `cue` shows on each of its lights: as [`Patch::cue_values`], with each of
    /// `fx` on top.
    fn shown_values(&self, cue: &Cue, fx: &[CueFx]) -> Result<BTreeMap<u32, CueValues>, Refusal> {
        let mut values: BTreeMap<u32, CueValues> = BTreeMap::new();
        for layer in self.layers(cue, fx)? {
            for light in layer.lights.iter().cloned().flatten() {
                let below = values.entry(light).or_default();
                *below = layer.over(*below, self.controls.parts());
            }
        }
        Ok(values)
    }

    /// The values that `cue` shows on the light `light`, counted from 1, with its FX. `None`
    /// when no entry and no FX of the cue has the light.
    pub fn shown_values_at(&self, cue: &Cue, light: u32) -> Option<CueValues> {
        self.layers(cue, cue.fx())
            .ok()?
            .iter()
            .filter(|layer| layer.lights.iter().any(|range| range.contains(&light)))
            .fold(None, |below, layer| {
                Some(layer.over(below.unwrap_or_default(), self.controls.parts()))
            })
    }

    /// Check a cue's entries and give each light of the cue with its values on that light,
    /// as it shows them with its FX, in light order. A cue keeps a value that its
    /// fixture cannot show, for another type of the fixture: a position is inside the travel of
    /// the fixture ([`CueValues::light`]), and a light has no word for a value that it has no
    /// field or no slot for (A 228).
    pub fn cue_lights(&self, cue: &Cue) -> Result<Vec<(LightRun, Light)>, Refusal> {
        let mut lights: Vec<(LightRun, Light)> = Vec::new();
        for (light, cued) in self.shown_values(cue, cue.fx())? {
            let run = self.member(Member::Light { light })?;
            let (pan, tilt) = self.travel(run.first());
            let mut values = cued.light(pan, tilt).ok_or(Refusal::OutsideTravel)?;
            values.colour = self.cue_colour(&cued)?;
            values.controls = self.cue_controls(&cued);
            if let Some(number) = cued.position_palette {
                values.position = self.palette_position(number, run.first())?;
            }
            lights.push((run, values));
        }
        Ok(lights)
    }

    /// Check a cue's entries and bind each entry's values to its lights, in light order.
    pub fn bind_cue(&self, cue: &Cue) -> Result<Words, Refusal> {
        let (_, layers) = self.fx_layers(cue)?;
        let painted: BTreeSet<u32> = (layers.into_iter())
            .filter(|own| !own.colours.is_empty())
            .map(|own| own.light)
            .collect();
        Ok(Words::new(self.cue_lights(cue)?.into_iter().map(
            |(run, values)| {
                let words = |fields: &LightFields| {
                    if painted.contains(&run.first().index()) {
                        fields.words_below_paint(&values)
                    } else {
                        fields.words(&values).collect()
                    }
                };
                let words = self.fields(run.first()).map(words).unwrap_or_default();
                (run, words)
            },
        )))
    }

    /// The words of what is under the pictures of `lights`.
    pub fn under(&self, lights: &FxLights) -> Words {
        self.words_of(&lights.under)
    }

    /// The words of `lights`, which are in their order.
    pub(crate) fn words_of(&self, lights: &[(LightNumber, Light)]) -> Words {
        Words::new(lights.iter().filter_map(|(light, values)| {
            let words = self.fields(*light)?.words(values).collect();
            Some((LightRun::new(*light, 1, self.lights)?, words))
        }))
    }

    /// The rows of FX `all` over the values of `cue`, and the words of these values with what is under the
    /// pictures. The channel values of the cue have priority over the FX.
    pub fn bind_fx(&self, cue: &Cue, all: &[FxOn<'_>]) -> Result<(FxLights, Words), Refusal> {
        let direct = self.bind_channels(cue)?.into_iter().map(|(at, _)| at);
        let mut values: BTreeMap<u32, (LightRun, Light)> = (self.cue_lights(cue)?.into_iter())
            .map(|(run, values)| (run.first().index(), (run, values)))
            .collect();
        let lit = |light: LightNumber| {
            let own = values.get(&light.index());
            own.is_some_and(|(_, own)| own.intensity.is_some())
        };
        let bound = FxLights::of(self, all, direct.collect(), lit);
        for (light, under) in &bound.under {
            let Some(run) = LightRun::new(*light, 1, self.lights) else {
                continue;
            };
            let (_, own) = values.entry(light.index()).or_insert((run, Light::DARK));
            *own = with_under(*own, under, self.controls.parts());
        }
        let words = Words::new(values.into_values().map(|(run, values)| {
            let fields = self.fields(run.first());
            let words = fields.map(|own| own.words(&values).collect());
            (run, words.unwrap_or_default())
        }));
        Ok((bound, words))
    }

    /// Bind the lights of `group` for a movement (FX-MOVE): how many heads they are, in the order
    /// of the cells of the group, row by row, and each field that moves one, head by head. A light
    /// with no pan and no tilt is a head too. A field that lights share follows the first of them.
    pub fn bind_move(&self, group: Text) -> Result<(u16, Box<[Swing]>), Refusal> {
        let group = self.group(group.as_str())?;
        let mut members: Vec<_> = group.members.iter().zip(&group.cells).collect();
        members.sort_by_key(|(_, cell)| (cell.1, cell.0));
        let lights = self.ordered(members.into_iter().map(|(member, _)| *member))?;
        let mut swings = Vec::new();
        let mut bound = BTreeSet::new();
        for (head, &light) in (0..).zip(&lights) {
            let light = LightNumber::new(light, self.lights).ok_or(Refusal::NoSuchLight)?;
            swings.extend(self.swings_of(light, head, &mut bound));
        }
        let heads = u16::try_from(lights.len()).map_err(|_| Refusal::NoLightsLeft)?;
        Ok((heads, swings.into()))
    }

    /// Each field of `light` that moves a head: the head `head` of a movement. A field that is in `bound` follows
    /// another light, and the others come into it.
    pub(crate) fn swings_of(
        &self,
        light: LightNumber,
        head: u16,
        bound: &mut BTreeSet<u32>,
    ) -> Vec<Swing> {
        let (pan, tilt) = self.travel(light);
        let travels = self.fields(light).into_iter().flat_map(|own| own.travels());
        travels
            .filter_map(|(field, at, take)| {
                let (axis, degrees) = match take.of {
                    Part::Pan => (Axis::Pan, pan),
                    Part::Tilt => (Axis::Tilt, tilt),
                    Part::Intensity | Part::Red | Part::Green | Part::Blue | Part::Shared => {
                        return None;
                    }
                };
                (degrees > 0 && bound.insert(coarse(at))).then(|| Swing {
                    light: light.index(),
                    head,
                    field,
                    axis,
                    ends: (take.laid(0), take.laid(u16::MAX)),
                    degrees,
                })
            })
            .collect()
    }

    /// Bind the FX of `cue` to its lights as layers (FX-LAYERS): the cells of each FX with a script,
    /// and the layers that each light shows. The channel values of the cue have priority over them.
    pub fn bind_layers(&self, cue: &Cue) -> Result<(Vec<Option<Cells>>, LayerLights), Refusal> {
        let (grids, layers) = self.fx_layers(cue)?;
        if layers.is_empty() {
            let cells = grids.into_iter().map(|grid| Some(grid?.0));
            return Ok((cells.collect(), LayerLights::default()));
        }
        let direct: BTreeSet<u32> = (self.bind_channels(cue)?.into_iter())
            .map(|(channel, _)| channel)
            .collect();
        let held = |at: Field| match at {
            Field::Byte(at) => direct.contains(&at),
            Field::Word(Pair { coarse, fine }) => {
                direct.contains(&coarse) || direct.contains(&fine)
            }
        };
        let below: BTreeMap<u32, Light> = (self.cue_lights(cue)?.into_iter())
            .map(|(run, values)| (run.first().index(), values))
            .collect();
        let mut bound = BTreeSet::new();
        let mut places = BTreeMap::new();
        let mut all = LayerLights::default();
        for own in layers {
            let index = LightNumber::new(own.light, self.lights).ok_or(Refusal::NoSuchLight)?;
            let Some(fields) = self.fields(index) else {
                continue;
            };
            if own.colours.is_empty() && own.intensities.is_empty() {
                continue;
            }
            let before = all.fields.len();
            let values = below.get(&own.light);
            let controls = values.map_or(Controls::NONE, |values| values.controls);
            all.fields
                .extend(fields.layered(controls).filter_map(|(at, field)| {
                    let layers = match field.shows {
                        Shows::Colour(_) | Shows::Dimmer(_) | Shows::Amount(_) => &own.colours,
                        Shows::Intensity(_) => &own.intensities,
                    };
                    (!layers.is_empty() && !held(at) && bound.insert(coarse(at))).then_some(field)
                }));
            places.insert(own.light, all.lights.len());
            all.lights.push(LightLayers {
                light: own.light,
                colour: values.and_then(|values| values.colour),
                intensity: values.and_then(|values| values.intensity).unwrap_or(0),
                white: own.white.unwrap_or_else(|| fields.white_of_a_cue()),
                colours: own.colours.len(),
                intensities: own.intensities.len(),
                fields: all.fields.len() - before,
            });
            all.layers.extend(own.colours);
            all.layers.extend(own.intensities);
        }
        let grids = grids.into_iter().map(|grid| {
            let (grid, cells) = grid?;
            let there = |(light, cell)| Some((*places.get(&light)?, cell));
            Some(Cells {
                lights: cells.into_iter().filter_map(there).collect(),
                ..grid
            })
        });
        Ok((grids.collect(), all))
    }

    /// The picture that a script draws for `group` with no light yet, and the cell of each light, an
    /// index, from 0 and row by row. A column of the grid is as wide as its widest member and
    /// a row as high as its highest one. An empty column or row is 1 cell.
    pub(crate) fn cells(&self, group: &Group) -> Result<GroupCells, Refusal> {
        let members = (group.members.iter().zip(&group.cells))
            .map(|(member, cell)| Ok((self.pixels(*member)?, *cell)))
            .collect::<Result<Vec<_>, Refusal>>()?;
        // the first cell of each place on 1 side of the grid, then the end
        let starts = |places: u16, of: fn(&(Pixels, GridCell)) -> (u16, u32)| {
            let sizes = (1..=places).map(|place| {
                let there = members.iter().map(of).filter(|(at, _)| *at == place);
                (there.map(|(_, size)| size).max().unwrap_or(1)) as usize
            });
            let ends = sizes.scan(0, |end, size| {
                *end += size;
                Some(*end)
            });
            core::iter::once(0).chain(ends).collect::<Vec<usize>>()
        };
        let left = starts(group.columns, |(pixels, cell)| (cell.0, pixels.columns));
        let top = starts(group.rows, |(pixels, cell)| (cell.1, pixels.rows));
        let start = |starts: &[usize], place: u16| {
            let at = (place as usize).saturating_sub(1);
            starts.get(at).copied().unwrap_or_default()
        };
        let columns = start(&left, group.columns + 1);
        let cells = members.iter().flat_map(|(pixels, cell)| {
            let (x, y) = (start(&left, cell.0), start(&top, cell.1));
            let wide = (pixels.columns as usize).max(1);
            let run = pixels.run.first().index()..pixels.run.first().index() + pixels.run.count();
            run.enumerate().map(move |(at, light)| {
                let at = at.saturating_sub(pixels.own as usize);
                (light, (y + at / wide) * columns + x + at % wide)
            })
        });
        let grid = Cells {
            columns: u16::try_from(columns).map_err(|_| Refusal::NoLightsLeft)?,
            rows: u16::try_from(start(&top, group.rows + 1)).map_err(|_| Refusal::NoLightsLeft)?,
            white: false,
            lights: Box::default(),
        };
        Ok((grid, cells.collect()))
    }

    /// The pixels of `member` in a picture. The heads of a fixture are its pixels, row by row, or in 1
    /// row with no layout. Its own light is no pixel: it shares the first one, for the brightness of
    /// its shared dimmer. A light, and a fixture with no heads, is 1 pixel.
    pub(crate) fn pixels(&self, member: Member) -> Result<Pixels, Refusal> {
        let run = self.member(member)?;
        let heads = match member {
            Member::Fixture { fixture } => self.heads(fixture)?,
            Member::Light { .. } => None,
        };
        let (columns, rows, own) = heads.map_or((run.count(), 1, 0), |(heads, layout)| {
            let (columns, rows) =
                layout.map_or((heads.count(), 1), |it| (it.width.into(), it.height.into()));
            (columns, rows, run.count() - heads.count())
        });
        Ok(Pixels {
            columns,
            rows,
            run,
            own,
        })
    }

    /// The lights of the heads of the fixture `fixture` without its own light, and their layout when it
    /// has a place for each head. `None` for a fixture with no heads.
    fn heads(&self, fixture: u16) -> Result<Option<Heads>, Refusal> {
        let mode = &self.entry(fixture)?.mode;
        let run = self.member(Member::Fixture { fixture })?;
        let heads = || {
            let count = u32::try_from(mode.pixels.len()).ok();
            let count = count.filter(|&count| count != 0)?;
            let fits = |layout: &fixture_library::Layout| {
                count <= u32::from(layout.width) * u32::from(layout.height)
            };
            let layout = mode.layout.filter(fits);
            let first = run.first().index() + run.count().checked_sub(count)?;
            let first = LightNumber::new(first, Lights::MOST)?;
            Some((LightRun::new(first, count, Lights::MOST)?, layout))
        };
        Ok(heads())
    }

    /// The lights of `members` in their order, with repeated lights once.
    fn ordered(&self, members: impl Iterator<Item = Member>) -> Result<Vec<u32>, Refusal> {
        let mut seen = BTreeSet::new();
        let mut ordered = Vec::new();
        for member in members {
            let run = self.member(member)?;
            let lights = run.first().index()..run.first().index() + run.count();
            ordered.extend(lights.filter(|light| seen.insert(*light)));
        }
        Ok(ordered)
    }

    /// The lights `target` names: one run for a light or a fixture, the fewest runs for a
    /// group or a list of members, lowest first. Refused when it names nothing patched.
    pub fn runs(&self, target: Target) -> Result<Vec<LightRun>, Refusal> {
        Ok(match target {
            Target::Light { light } => vec![self.member(Member::Light { light })?],
            Target::Fixture { fixture } => vec![self.member(Member::Fixture { fixture })?],
            Target::Group { group } => {
                let group = self
                    .groups
                    .iter()
                    .find(|g| g.name == group.as_str())
                    .ok_or(Refusal::NoSuchGroup)?;
                self.members_runs(&group.members)?
            }
            Target::Members { members } => self.members_runs(members.as_slice())?,
        })
    }

    /// The target that names `lights`: the group `group` when these are its lights, else each fixture
    /// with all of its lights, and each other light. `None` for no light.
    pub fn target_of(&self, group: Option<Text>, lights: &[LightRun]) -> Option<Target> {
        let runs = self.joined(lights.to_vec());
        let group = group.map(|group| Target::Group { group });
        let named = group.filter(|group| self.runs(group.clone()).is_ok_and(|all| all == runs));
        if named.is_some() {
            return named;
        }
        let mut members = Vec::new();
        for entry in &self.fixtures {
            let of = |light: &u32| entry.has(*light);
            let held: Vec<u32> = numbers(&runs).filter(of).collect();
            if held.len() == (entry.lights as usize) {
                let fixture = entry.number;
                members.push(Member::Fixture { fixture });
            } else {
                members.extend((held.into_iter()).map(|light| Member::Light { light }));
            }
        }
        (!members.is_empty()).then(|| Target::Members {
            members: Members::new(&members),
        })
    }

    /// The name of the palette `number` of `kind`, counted from 1.
    pub fn palette_name(&self, kind: PaletteKind, number: u16) -> Option<Text> {
        let names = self.palette_names(kind);
        Text::new(names.get(number.checked_sub(1)? as usize)?)
    }

    /// The lights of `members` as the fewest runs, lowest first.
    fn members_runs(&self, members: &[Member]) -> Result<Vec<LightRun>, Refusal> {
        let runs = members
            .iter()
            .map(|member| self.member(*member))
            .collect::<Result<Vec<_>, _>>()?;
        Ok(self.joined(runs))
    }

    /// `runs` as the fewest runs that hold the same lights, lowest first.
    fn joined(&self, mut runs: Vec<LightRun>) -> Vec<LightRun> {
        runs.sort_unstable_by_key(|run| run.first().index());
        let mut joined: Vec<LightRun> = Vec::with_capacity(runs.len());
        for run in runs {
            let longer = joined.last().and_then(|last| {
                let end = last.first().index() + last.count();
                let to = run.first().index() + run.count();
                (run.first().index() <= end)
                    .then(|| {
                        LightRun::new(
                            last.first(),
                            end.max(to) - last.first().index(),
                            self.lights,
                        )
                    })
                    .flatten()
            });
            match (longer, joined.last_mut()) {
                (Some(longer), Some(last)) => *last = longer,
                (None, _) | (_, None) => joined.push(run),
            }
        }
        joined
    }

    /// The fixtures or the group of `target`, by their ids. `InvalidField` for a light.
    pub fn refs_of(&self, target: &Target) -> Result<Vec<show::Ref>, Refusal> {
        let fixture = |fixture: u16| show::Ref::new(show::Kind::Fixture, fixture.into());
        match target {
            Target::Light { .. } => Err(Refusal::InvalidField),
            Target::Fixture { fixture: own } => Ok(vec![fixture(*own)]),
            Target::Group { group } => {
                let id = self.group(group.as_str())?.id;
                Ok(vec![show::Ref::new(show::Kind::Group, id)])
            }
            Target::Members { members } => (members.as_slice().iter())
                .map(|member| match member {
                    Member::Fixture { fixture: own } => Ok(fixture(*own)),
                    Member::Light { .. } => Err(Refusal::InvalidField),
                })
                .collect(),
        }
    }

    /// The fixtures that `target` names: the fixture of a light, a fixture, or the fixture of
    /// each member of a group or of a list.
    fn targeted(&self, target: Target) -> Result<Vec<&Entry>, Refusal> {
        let of = |member: &Member| match *member {
            Member::Fixture { fixture } => self.entry(fixture),
            Member::Light { light } => (self.fixtures.iter())
                .find(|entry| entry.has(light))
                .map(AsRef::as_ref)
                .ok_or(Refusal::NoSuchLight),
        };
        match target {
            Target::Light { light } => Ok(vec![of(&Member::Light { light })?]),
            Target::Fixture { fixture } => Ok(vec![self.entry(fixture)?]),
            Target::Group { group } => {
                let group = self.group(group.as_str())?;
                group.members.iter().map(of).collect()
            }
            Target::Members { members } => members.as_slice().iter().map(of).collect(),
        }
    }

    /// The channels `channels` of each fixture that `target` names, `None` for all of them, as
    /// one set for each universe, counted from 0, that has one of them. `NoSuchChannel` when a
    /// fixture has no such channel.
    pub fn channel_sets(
        &self,
        target: Target,
        channels: Option<&ChannelRuns>,
    ) -> Result<Vec<(u16, ChannelSet)>, Refusal> {
        let mut sets: BTreeMap<u16, ChannelSet> = BTreeMap::new();
        for entry in self.targeted(target)? {
            let all = [(1, entry.count())];
            for &(first, last) in channels.map_or(&all[..], ChannelRuns::as_slice) {
                for at in entry.places(first, last)?.map(|at| at as usize) {
                    let universe = u16::try_from(at / ADDRESSES).unwrap_or(u16::MAX);
                    (sets.entry(universe).or_insert(ChannelSet::NONE)).put(at % ADDRESSES, true);
                }
            }
        }
        Ok(sets.into_iter().collect())
    }

    /// Each fixture of this patch, with the same fixture in `next`: `None` when `next` does not
    /// hold it, or holds another type or mode in its place. A pixel panel of the same size with
    /// other pixels is the same fixture.
    fn fixtures_in<'a>(
        &'a self,
        next: &'a Self,
    ) -> impl Iterator<Item = (&'a Entry, Option<&'a Entry>)> {
        self.fixtures.iter().map(|entry| {
            let kept = next.entry(entry.number).ok();
            (&**entry, kept.filter(|kept| kept.same_lights(entry)))
        })
    }

    /// What follows when `next` takes the place of this patch, by a command or by Undo: its field
    /// table, and for each fixture what becomes of its grabs. They go when `next` does not keep
    /// the fixture with its lights ([`Entry::keeps_lights`]), and take their words again when it has
    /// other options, another mode or other pixels. A grab of a property that it does not have there
    /// stays, as the value of a cue does, and counts again when the fixture has the property again.
    pub fn effects_to(&self, next: &Self) -> Vec<PatchEffect> {
        let table = (next.table != self.table).then(|| PatchEffect::Fields(next.prepare()));
        let grabs = self.fixtures.iter().filter_map(|entry| {
            let lights = self.run(entry)?;
            let kept = next.entry(entry.number).ok();
            let Some(kept) = kept.filter(|kept| kept.keeps_lights(entry)) else {
                return Some(PatchEffect::Gone { lights });
            };
            let same = kept.options == entry.options && kept.mode == entry.mode;
            (!same).then_some(PatchEffect::Rebind { lights })
        });
        table.into_iter().chain(grabs).collect()
    }

    /// Each channel of a fixture that has another place when `next` takes the place of this patch,
    /// with the new one. `None` for a channel of a fixture that `next` does not keep or that has
    /// another number of channels there, because a channel number then means another channel.
    pub fn channels_to<'a>(
        &'a self,
        next: &'a Self,
    ) -> impl Iterator<Item = (u32, Option<u32>)> + 'a {
        (self.fixtures_in(next))
            .map(|(entry, kept)| (entry, kept.filter(|kept| kept.count() == entry.count())))
            .filter(|(entry, kept)| kept.is_none_or(|kept| kept.taken != entry.taken))
            .flat_map(|(entry, kept)| {
                let channels = entry.taken.channels().enumerate();
                channels.map(move |(index, at)| (at, kept.and_then(|kept| kept.taken.at(index))))
            })
    }

    /// Whether each fixture has the same lights at the same address here and in `other`, and each
    /// group that both have the same members on the same grid. A plan for one of them is then
    /// right on the other, but for its words, as after a new colour of a palette or a new name.
    pub fn same_lights(&self, other: &Self) -> bool {
        let same_group = |group: &Group| {
            place_in(&self.group_names(), &other.group_names(), &group.name)
                .and_then(|at| other.groups.get(at))
                .is_none_or(|other| group.same_grid(other))
        };
        self.fixtures.len() == other.fixtures.len()
            && (self.fixtures.iter().zip(&other.fixtures)).all(|(entry, other)| {
                entry.same_lights(other) && entry.taken == other.taken && entry.mode == other.mode
            })
            && self.groups.iter().all(same_group)
    }

    /// Each channel of a fixture, counted from 0 over the whole space.
    pub fn channels(&self) -> impl Iterator<Item = usize> + '_ {
        (self.fixtures.iter())
            .flat_map(|entry| entry.taken.channels())
            .map(|at| at as usize)
    }

    fn group_names(&self) -> Vec<&str> {
        self.groups.iter().map(|g| g.name.as_str()).collect()
    }

    /// The names of the palettes of `kind`, in the order of their numbers.
    fn palette_names(&self, kind: PaletteKind) -> Vec<&str> {
        match kind {
            PaletteKind::Colour => self.palettes.iter().map(|p| p.name.as_str()).collect(),
            PaletteKind::Position => (self.position_palettes.iter())
                .map(|p| p.name.as_str())
                .collect(),
        }
    }

    /// The name here of the group `group` of the patch `before`, which a change made this patch:
    /// `None` when the group is gone.
    pub fn group_after(&self, before: &Self, group: Text) -> Option<Text> {
        let at = place_in(&before.group_names(), &self.group_names(), group.as_str())?;
        Text::new(&self.groups.get(at)?.name)
    }

    /// The number here of the palette `number` of `kind` of the patch `before`, from 1, as
    /// [`Self::group_after`] finds a group.
    pub fn palette_after(&self, before: &Self, kind: PaletteKind, number: u16) -> Option<u16> {
        let (was, now) = (before.palette_names(kind), self.palette_names(kind));
        let name = was.get(number.checked_sub(1)? as usize)?;
        u16::try_from(place_in(&was, &now, name)? + 1).ok()
    }

    /// What `command`, a change of this patch, does to the names of the groups and the palettes:
    /// `None` when each of them stays.
    pub fn name_change(&self, command: &PatchCommand) -> Option<NameChange> {
        if let PatchCommand::RenameGroup { from, to } = *command {
            return Some(NameChange::GroupRenamed { from, to });
        }
        if let PatchCommand::Rename { fixtures, name } = command {
            let from = self.renamed_group(fixtures, name.as_str())?;
            return Some(NameChange::GroupRenamed { from, to: *name });
        }
        if let PatchCommand::RemoveGroup { name: group } = *command {
            return (self.group(group.as_str()).is_ok())
                .then_some(NameChange::GroupRemoved { group });
        }
        if let PatchCommand::RemoveGroupMaster { group } = *command {
            return (self.mastered(group.as_str()))
                .then_some(NameChange::GroupMasterRemoved { group });
        }
        if let PatchCommand::RenamePalette { kind, from, to } = *command {
            return Some(NameChange::PaletteRenamed { kind, from, to });
        }
        if let PatchCommand::RemovePalette { kind, name } = *command {
            return (self.palette_names(kind).contains(&name.as_str()))
                .then_some(NameChange::PaletteRemoved);
        }
        None
    }

    /// The channel values of a cue for each channel of a fixture that `held` gives a value,
    /// by channel, counted from 0 over the whole space: channels of a fixture one after the
    /// other with one value share an entry.
    pub fn cue_channels(&self, held: impl Fn(usize) -> Option<u8>) -> Vec<CueChannels> {
        (self.channel_runs(held).into_iter())
            .map(|((fixture, channel, count), value)| CueChannels {
                fixture,
                channel,
                count,
                value,
            })
            .collect()
    }

    /// Each channel of a fixture that `of` gives a value, by channel, counted from 0 over the
    /// whole space: channels of a fixture one after the other with one value are one run, as
    /// its fixture, its first channel, counted from 1 in the fixture, and their count.
    pub fn channel_runs<T: PartialEq>(
        &self,
        of: impl Fn(usize) -> Option<T>,
    ) -> Vec<((u16, u16, u16), T)> {
        let mut runs: Vec<((u16, u16, u16), T)> = Vec::new();
        for entry in &self.fixtures {
            for (channel, at) in (1..=entry.count()).zip(entry.taken.channels()) {
                let Some(value) = of(at as usize) else {
                    continue;
                };
                match runs.last_mut() {
                    Some(((fixture, first, count), last))
                        if *fixture == entry.number
                            && *last == value
                            && *first + *count == channel =>
                    {
                        *count += 1;
                    }
                    _ => runs.push(((entry.number, channel, 1), value)),
                }
            }
        }
        runs
    }

    /// The channels, counted from 0 over the whole space, that `cue` gives a value: as a
    /// channel value, or as a value of a light on a field of it (UPDATE-ADD).
    fn channels_of(&self, cue: &Cue) -> Result<BTreeSet<u32>, Refusal> {
        let mut channels: BTreeSet<u32> = (self.bind_channels(cue)?.into_iter())
            .map(|(at, _)| at)
            .collect();
        let values = self.cue_values(cue)?;
        for entry in &self.fixtures {
            for (light, fields) in (entry.first.index()..).zip(&entry.fields) {
                let Some(values) = values.get(&(light + 1)) else {
                    continue;
                };
                let given = |at: &u32| {
                    fields
                        .property_on(*at)
                        .is_some_and(|property| self.gives_light(light + 1, values, property))
                };
                channels.extend(
                    (fields.fields())
                        .flat_map(|field| match field {
                            Field::Byte(at) => [at, at],
                            Field::Word(pair) => [pair.coarse, pair.fine],
                        })
                        .filter(given),
                );
            }
        }
        Ok(channels)
    }

    /// `cue` with the values of `held` on top (UPDATE-CUE): its lights as [`Cue::updated`]
    /// gives them, and its channel values. A channel value wins inside a cue, so the cue
    /// loses its channel value on each channel that `held` gives a value.
    pub fn updated(&self, cue: &Cue, held: &Cue) -> Result<Cue, Refusal> {
        let over = self.channels_of(held)?;
        let mut channels: BTreeMap<u32, u8> = self.bind_channels(cue)?.into_iter().collect();
        channels.retain(|at, _| !over.contains(at));
        channels.extend(self.bind_channels(held)?);
        let channels = self.cue_channels(|at| {
            u32::try_from(at)
                .ok()
                .and_then(|at| channels.get(&at).copied())
        });
        let updated = cue.clone().updated(held, self.controls.parts());
        let settled = self.settled(updated).ok_or(Refusal::InvalidField)?;
        Ok(settled.with_channels(channels))
    }

    /// Check the channel values of a cue and give each of their channels, counted from 0 over
    /// the whole space, with its value, in the order of the channels.
    pub fn bind_channels(&self, cue: &Cue) -> Result<Vec<(u32, u8)>, Refusal> {
        let mut bound: BTreeMap<u32, u8> = BTreeMap::new();
        for held in cue.channels() {
            let last = (held.channel.checked_add(held.count))
                .and_then(|end| end.checked_sub(1))
                .ok_or(Refusal::NoSuchChannel)?;
            for at in self.entry(held.fixture)?.places(held.channel, last)? {
                bound.insert(at, held.value);
            }
        }
        Ok(bound.into_iter().collect())
    }

    /// The number of lights of all the patched fixtures.
    pub fn patched_lights(&self) -> usize {
        self.fixtures.iter().map(|e| e.lights as usize).sum()
    }

    /// The lights that show `needs` for the lights of `runs` that have `has`, for each fixture: the light itself, or
    /// the lights of its fixture with only `needs`, as the dimmer that its heads share.
    pub fn partners(
        &self,
        runs: &[LightRun],
        has: Property,
        needs: Property,
    ) -> Vec<Vec<LightRun>> {
        let mut partners = Vec::new();
        for own in &self.fixtures {
            let mut lights = BTreeSet::new();
            let there = || (own.first.index()..).zip(&own.fields);
            for (at, fields) in there().filter(|(at, fields)| {
                fields.shows(has) && runs.iter().any(|run| ranged(*run).contains(&(at + 1)))
            }) {
                if fields.shows(needs) {
                    lights.insert(at);
                } else {
                    let shared = there().filter(|(_, of)| of.shows(needs) && !of.shows(has));
                    lights.extend(shared.map(|(at, _)| at));
                }
            }
            let lights = lights
                .into_iter()
                .filter_map(|at| LightRun::new(LightNumber::new(at, self.lights)?, 1, self.lights));
            partners.push(lights.collect());
        }
        partners
    }

    /// The lights of each fixture.
    pub(crate) fn fixture_lights(&self) -> impl Iterator<Item = core::ops::Range<u32>> + '_ {
        (self.fixtures.iter()).map(|own| own.first.index()..own.first.index() + own.lights)
    }

    /// Every patched fixture, by number, as the picture shows it.
    pub fn fixtures(&self) -> Vec<Patched<'_>> {
        self.fixtures
            .iter()
            .map(|e| (e, e.taken.address()))
            .map(|(e, at)| Patched {
                fixture: e.number,
                number: e.user_number,
                name: &e.name,
                maker: &e.maker,
                model: &e.model,
                mode: &e.mode.name,
                universe: at.universe,
                address: at.address,
                channels: e.count(),
                runs: e.taken.runs(),
                first: e.first.index().saturating_add(1),
                lights: e.lights,
                layout: e.mode.layout.map(|l| engine_core::Layout {
                    width: l.width,
                    height: l.height,
                }),
                panel: e.kind().panel(),
                options: e.options.clone(),
            })
            .collect()
    }

    /// What stands on the stage for each fixture.
    pub fn bodies(&self) -> Vec<stage::Body> {
        let body = |e: &Arc<Entry>| e.lamps.body(e.number);
        self.fixtures.iter().map(body).collect()
    }

    /// The light of each fixture in the bytes of `frame`, which has the levels of a universe, counted from 0.
    pub fn lights<'a>(&self, frame: impl Fn(usize) -> Option<&'a Levels>) -> Vec<stage::Light> {
        let light = |e: &Arc<Entry>| e.lamps.light(e.number, &e.taken, &frame);
        self.fixtures.iter().map(light).collect()
    }

    /// The number of each fixture that has a channel in a universe outside of `universes`.
    pub fn outside(&self, universes: &UniverseSet) -> Vec<u16> {
        let own = |entry: &Entry| {
            let numbers = (entry.taken.channels()).map(|at| at as usize / ADDRESSES + 1);
            UniverseSet::of(numbers.filter_map(|number| u16::try_from(number).ok()))
        };
        let outside = self
            .fixtures
            .iter()
            .filter(|entry| !universes.covers(&own(entry)));
        outside.map(|entry| entry.number).collect()
    }

    /// Each patched fixture that gives light and that a cue can light, by number. A fixture that only
    /// gives haze is none, and a laser is none ([`stage`]).
    pub fn lit_fixtures(&self) -> impl Iterator<Item = LitFixture<'_>> {
        let gives = |entry: &&Arc<Entry>| {
            let mut fields = entry.fields.iter();
            entry.lamps.lit()
                && fields.any(|light| light.shows(Property::Intensity) || light.takes_colour())
        };
        self.fixtures.iter().filter(gives).map(|entry| LitFixture {
            name: &entry.name,
            channels: (entry.configured.iter())
                .filter(|channel| channel.follows.has(Follows::BLACKOUT))
                .map(|channel| (channel.at, channel.dark))
                .collect(),
            pixels: !entry.mode.pixels.is_empty(),
            excluded: entry.options.exclude_blackout,
        })
    }

    /// Each byte of `value` on each light of the fixture `name`, as a cue with these values gives
    /// it: its channel, counted from 0 over the full space, and the byte.
    pub fn bytes_of(&self, name: &str, value: &Light) -> Vec<(u32, u8)> {
        self.bytes_where(|entry| entry.name == name, value)
    }

    /// [`Self::bytes_of`] for the fixture with the id `number`.
    pub fn bytes_on(&self, number: u16, value: &Light) -> Vec<(u32, u8)> {
        self.bytes_where(|entry| entry.number == number, value)
    }

    pub fn has_fixture(&self, number: u16) -> bool {
        self.entry(number).is_ok()
    }

    fn bytes_where(&self, is_it: impl Fn(&Entry) -> bool, value: &Light) -> Vec<(u32, u8)> {
        let entry = self.fixtures.iter().filter(|entry| is_it(entry));
        let words = entry.flat_map(|entry| entry.fields.iter().flat_map(|each| each.offers(value)));
        words
            .flat_map(|(field, word)| {
                let [high, low] = word.to_be_bytes();
                match field {
                    Field::Byte(at) => vec![(at, high)],
                    Field::Word(pair) => vec![(pair.coarse, high), (pair.fine, low)],
                }
            })
            .collect()
    }

    /// The names of the fixtures that `cue` lights: a light has an intensity, and a colour when no
    /// dimmer carries its intensity. A script gives them in its picture, and not in the values.
    pub fn lit_by(&self, cue: &Cue) -> BTreeSet<&str> {
        let lights = self.cue_lights(cue).unwrap_or_default();
        let drawn = |gives: FxGives| -> Vec<Range<u32>> {
            let scripts = cue.fx().iter().filter(|fx| match fx.kind {
                FxKind::Script(script) => script.gives == gives && script.join.gives_light(),
                FxKind::Colour(_) | FxKind::Move(_) => false,
            });
            let runs = scripts.flat_map(|fx| self.runs(Target::Group { group: fx.group }));
            runs.flatten().map(ranged).collect()
        };
        let (coloured_by, brightened_by) = (drawn(FxGives::Colour), drawn(FxGives::Brightness));
        let has = |drawn: &[Range<u32>], run: LightRun| {
            let light = run.first().index() + 1;
            drawn.iter().any(|lights| lights.contains(&light))
        };
        let lit = lights.iter().filter(|(run, light)| {
            let dimmer =
                (self.fields(run.first())).is_some_and(|fields| fields.dimmers().next().is_some());
            let coloured = light
                .colour
                .is_some_and(|rgb| rgb.red.max(rgb.green).max(rgb.blue) > 0)
                || has(&coloured_by, *run);
            let bright =
                light.intensity.is_some_and(|level| level > 0) || has(&brightened_by, *run);
            bright && (dimmer || coloured)
        });
        lit.filter_map(|(run, _)| {
            let at = run.first().index();
            let mut fixtures = self.fixtures.iter();
            let own = |entry: &&Arc<Entry>| {
                (entry.first.index()..entry.first.index() + entry.lights).contains(&at)
            };
            fixtures.find(own).map(|entry| entry.name.as_str())
        })
        .collect()
    }

    /// The lowest and the highest channel any fixture is patched on in the stream of
    /// `universes`, counted from 1 in that stream. `None`: no fixture has a channel there.
    pub fn patched_in(&self, universes: UniverseSet) -> Option<RangeInclusive<u32>> {
        let places = (self.channels()).filter_map(|at| universes.place_of(self.ends(), at));
        let (lowest, highest) = places.fold(None, |ends, at| {
            let (lowest, highest) = ends.unwrap_or((at, at));
            Some((at.min(lowest), at.max(highest)))
        })?;
        Some(u32::try_from(lowest + 1).ok()?..=u32::try_from(highest + 1).ok()?)
    }

    /// The value that the palette `number` of the kind of `property` gives a group with no light, or a
    /// light that the palette does not name.
    pub fn palette_value(&self, property: Property, number: u16) -> Option<Value> {
        if property == Property::Position {
            let at = (number as usize).checked_sub(1)?;
            return (self.position_palettes.get(at)?.other).map(Value::Position);
        }
        let (colour, parts) = self.colour_palette(number)?;
        if let Property::Control(control) = property {
            let setting = parts.get(control)?;
            return Some(Value::Control(ControlValue { control, setting }));
        }
        Some(Value::Colour(colour))
    }

    /// How many channels of each universe go into a stream that goes on after it.
    pub fn ends(&self) -> &Ends {
        self.table.ends()
    }

    /// The address of each fixture that `quantity` times `of` would add: the first one at the first free
    /// place from `from` on. With no `from`, a pixel panel starts on an empty universe
    /// ([`Self::first_place`]). A command that then adds them at the first address puts them there.
    /// Refused, as that command, when one of them has no place.
    pub fn places(
        &self,
        of: &NewFixture,
        from: Option<ChannelNumbers>,
        quantity: NonZeroU16,
        library: &[Fixture],
    ) -> Result<Vec<ChannelNumbers>, Refusal> {
        let start = match from {
            Some(from) => {
                from.check(self.universes)?;
                Start::From(from)
            }
            None => Start::Free,
        };
        let addresses = |line: Vec<(Taken, LightNumber)>| {
            line.iter().map(|(taken, _)| taken.address()).collect()
        };
        let panel;
        let kinds = match of {
            NewFixture::Type { maker, model, mode } => {
                vec![self.kind_of(library, (maker.as_str(), model.as_str(), mode.as_str()))?]
            }
            NewFixture::Panel(of) => {
                panel = self.panel(of)?;
                vec![Kind {
                    wiring: of.wiring,
                    ..Kind::generic(panel.0, &panel.1)
                }]
            }
            NewFixture::CopyOf(fixtures) => {
                let entries = self.by_address(fixtures)?;
                return Ok(addresses(self.copies(&entries, start, quantity)?));
            }
        };
        let kinds = (0..quantity.get()).flat_map(|_| kinds.iter().copied());
        Ok(addresses(self.line(kinds, start)?))
    }

    /// The properties that a value can set on the fixture `fixture`, in the order of
    /// [`Property::ALL`].
    pub fn properties_of(&self, fixture: u16) -> Result<Vec<Property>, Refusal> {
        Ok(shown_by(&self.entry(fixture)?.fields))
    }

    /// The lights of the fixture `fixture` that a value of `property` can change, counted from 1.
    pub fn lights_with(&self, fixture: u16, property: Property) -> Result<Vec<u32>, Refusal> {
        let entry = self.entry(fixture)?;
        let lights = (entry.first.index() + 1..).zip(&entry.fields);
        let lights = lights.filter(|(_, fields)| fields.shows(property));
        Ok(lights.map(|(light, _)| light).collect())
    }

    /// The position `at` of the fixture `from` in the same degrees on the fixture `to`, as a position
    /// palette gives it to another type: the end of the travel when it does not go so far.
    pub fn turned(&self, at: Position, from: u16, to: u16) -> Result<Position, Refusal> {
        let travel = |fixture| Ok(travel_of(&self.entry(fixture)?.mode));
        Ok(turned(at, travel(from)?, travel(to)?))
    }

    /// What a value can set on each group, in the order of the groups.
    pub fn group_properties(&self) -> Vec<GroupProperties<'_>> {
        let entry = |member: &Member| match *member {
            Member::Fixture { fixture } => self.entry(fixture).ok(),
            Member::Light { light } => {
                let entry = self.fixtures.iter().find(|e| e.has(light));
                entry.map(AsRef::as_ref)
            }
        };
        let properties = |group: &Group| {
            let own: Vec<&Entry> = group.members.iter().filter_map(entry).collect();
            let shows = |property: &Property| {
                let mut fields = own.iter().flat_map(|entry| &entry.fields);
                fields.any(|light| light.shows(*property))
            };
            Property::ALL.into_iter().filter(shows).collect()
        };
        self.groups
            .iter()
            .map(|group| GroupProperties {
                group: &group.name,
                properties: properties(group),
            })
            .collect()
    }

    /// Every group, in the order they were made, as the picture shows it.
    pub fn groups(&self) -> Vec<Grouped<'_>> {
        self.groups
            .iter()
            .map(|g| Grouped {
                id: g.id,
                name: &g.name,
                members: &g.members,
                grid: g.grid(),
            })
            .collect()
    }

    /// Every group master, in the order they were added, with its level from `levels`, by
    /// slot, as the picture shows it (A 37). It is full where `levels` has none.
    pub fn group_masters(&self, levels: &[u8]) -> Vec<GroupMaster<'_>> {
        let levels = levels.iter().copied().chain(repeat(u8::MAX));
        self.group_masters
            .iter()
            .zip(levels)
            .map(|(group, level)| GroupMaster { group, level })
            .collect()
    }

    /// The slot of the group master of the group `name`.
    pub fn group_master_slot(&self, name: &str) -> Result<usize, Refusal> {
        (self.group_masters.iter())
            .position(|group| group == name)
            .ok_or(Refusal::NoSuchGroup)
    }

    /// The level of each group master slot of `self` after this patch took the place of
    /// `before`: a group master keeps its level where its slot moved or got another name, and a
    /// new slot is full. `levels` are the levels by slot of `before`.
    pub fn remastered_levels(&self, before: &Self, levels: &[u8]) -> Vec<u8> {
        let mut kept = vec![u8::MAX; self.group_masters.len()];
        for (level, group) in levels.iter().zip(&before.group_masters) {
            if let Some(slot) = place_in(&before.group_masters, &self.group_masters, group)
                .and_then(|slot| kept.get_mut(slot))
            {
                *slot = *level;
            }
        }
        kept
    }

    /// Whether the group `name` has a group master.
    fn mastered(&self, name: &str) -> bool {
        self.group_masters.iter().any(|group| group == name)
    }

    /// The modifier slots of the group masters of `entry`: one for each group master whose group holds one
    /// of its lights.
    fn masters_of(&self, entry: &Entry) -> Vec<usize> {
        (self.group_masters.iter().zip(GROUP_MASTER..))
            .filter(|(master, _)| {
                self.group(master)
                    .is_ok_and(|group| group.members.iter().any(|m| entry.holds(*m)))
            })
            .map(|(_, slot)| slot)
            .collect()
    }

    /// This patch with its field table made anew, after a change of the group masters, or of a
    /// group that has one.
    fn remastered(mut self) -> Self {
        self.table = Box::new(self.plan());
        self
    }

    /// The colour of a cue entry with `values`: the colour of the colour palette that it
    /// refers to, else its own colour. `None` when it has no colour.
    pub fn cue_colour(&self, values: &CueValues) -> Result<Option<Rgb>, Refusal> {
        match values.colour_palette {
            Some(number) => (number as usize)
                .checked_sub(1)
                .and_then(|at| self.palettes.get(at))
                .map(|palette| Some(palette.colour))
                .ok_or(Refusal::NoSuchPalette),
            None => values
                .colour
                .map(|colour| colour.rgb().ok_or(Refusal::OutsideTravel))
                .transpose(),
        }
    }

    /// The value of each control of a cue entry with `values`: its own, and each other part of the
    /// colour palette that it refers to.
    fn cue_controls(&self, values: &CueValues) -> Controls {
        let palette = (values.colour_palette)
            .and_then(|number| self.palettes.get(number.checked_sub(1)? as usize));
        let parts = palette.map_or(Controls::NONE, |palette| palette.parts);
        parts.with(&values.controls)
    }

    /// Whether `values` give `property` a value, a colour also the rest of each control that is a
    /// part of it.
    pub fn gives(&self, values: &CueValues, property: Property) -> bool {
        let rest = matches!(property, Property::Control(part) if self.controls.parts().has(part));
        values.has(property) || rest && values.has(Property::Colour)
    }

    /// Whether `values` give the light `light`, counted from 1, something where it shows `property`:
    /// as [`Self::gives`], and the intensity also on an LED that is the light.
    pub fn gives_light(&self, light: u32, values: &CueValues, property: Property) -> bool {
        self.gives(values, property)
            || values.has(Property::Intensity)
                && (light.checked_sub(1))
                    .and_then(|index| self.fields(LightNumber::new(index, self.lights)?))
                    .is_some_and(|fields| fields.is_lit_by_intensity(property))
    }

    /// Whether the light `at` holds the palette `number` whole: `from`, the controls that come from
    /// the palette, has each part of the palette that the light shows, and each part of a colour of
    /// `held` is in `from`. Only then does a cue refer to the palette, because the palette gives all
    /// its parts.
    fn has_whole(&self, number: u16, at: LightNumber, from: ControlSet, held: ControlSet) -> bool {
        let palette = ((number as usize).checked_sub(1)).and_then(|at| self.palettes.get(at));
        let parts = palette.map_or(ControlSet::NONE, |palette| palette.parts.held());
        let shows =
            |part| (self.fields(at)).is_some_and(|fields| fields.shows(Property::Control(part)));
        held.and(self.controls.parts()).is_in(from)
            && parts
                .iter()
                .filter(|part| shows(*part))
                .all(|part| from.has(part))
    }

    /// `cue` with no entry that refers to a colour palette and has another value of a part of the
    /// colour: such an entry has the colour and each part as its own values. `None` when a value has
    /// no real unit.
    fn settled(&self, cue: Cue) -> Option<Cue> {
        let mut entries = cue.as_slice().to_vec();
        for CueEntry { values, .. } in &mut entries {
            let own = values.controls.held().and(self.controls.parts());
            if values.colour_palette.is_none() || own.is_empty() {
                continue;
            }
            let light = Light {
                colour: self.cue_colour(values).ok()?,
                controls: self.cue_controls(values),
                ..Light::DARK
            };
            let CueValues {
                colour, controls, ..
            } = CueValues::of(&light, 0, 0)?;
            *values = CueValues {
                colour,
                colour_palette: None,
                controls,
                ..*values
            };
        }
        Some(cue.with_entries(entries))
    }

    /// Whether a light of `runs` shows `property`.
    pub fn shows(&self, runs: &[LightRun], property: Property) -> bool {
        let lights = runs.iter().copied().flat_map(ranged);
        (lights.map(|light| light - 1))
            .filter_map(|index| self.fields(LightNumber::new(index, self.lights)?))
            .any(|fields| fields.shows(property))
    }

    /// This patch with the colour palette `name`. It replaces the one of that name, and keeps its
    /// number.
    fn with_palette(&self, name: Text, colour: Rgb, parts: Controls) -> Self {
        let palette = NamedColour {
            name: name.as_str().to_string(),
            colour,
            parts,
        };
        let mut patch = self.clone();
        let mut palettes = patch.palettes.iter_mut();
        match palettes.find(|p| same_name(&p.name, &palette.name)) {
            Some(made) => {
                let name = core::mem::take(&mut made.name);
                *made = NamedColour { name, ..palette };
            }
            None => patch.palettes.push(palette),
        }
        patch
    }

    /// What the colour palette `number`, from 1, gives now.
    pub fn colour_palette(&self, number: u16) -> Option<(Rgb, Controls)> {
        let palette = self.palettes.get(number.checked_sub(1)? as usize)?;
        Some((palette.colour, palette.parts))
    }

    /// Whether a palette differs here from `other`.
    pub fn palettes_differ(&self, other: &Self) -> bool {
        self.palettes != other.palettes || self.position_palettes != other.position_palettes
    }

    /// All lights of the fixtures.
    pub fn light_runs(&self) -> Vec<LightRun> {
        let mut runs: Vec<_> = (self.fixtures.iter())
            .filter_map(|entry| self.run(entry))
            .collect();
        runs.sort_unstable_by_key(|run| run.first().index());
        runs
    }

    /// The channels on which a value of `property` gives something on the lights of `runs`, counted
    /// from 0 over the whole space. A colour also gives the rest of its parts. With `moved`, only this
    /// part of the value is new.
    pub fn channels_given<'a>(
        &'a self,
        runs: &'a [LightRun],
        property: Property,
        moved: Option<Part>,
    ) -> impl Iterator<Item = usize> + 'a {
        let lights = runs.iter().copied().flat_map(ranged);
        let lights = lights.map(|light| light - 1);
        lights
            .filter_map(|index| self.fields(LightNumber::new(index, self.lights)?))
            .flat_map(move |fields| fields.channels_of(property, moved))
            .filter_map(|at| usize::try_from(at).ok())
    }

    /// The channels, counted from 0 over the space, that a value of `property` of the light `light`,
    /// counted from 1, changes. A colour also changes its parts. A light with no channel for it changes
    /// those of another light of its fixture, as in [`Self::channel_of`].
    pub fn channels_moved(&self, light: u32, property: Property) -> impl Iterator<Item = u32> + '_ {
        let fields = light.checked_sub(1).and_then(|index| {
            (self.fixtures.iter()).find_map(|entry| {
                let at = index.checked_sub(entry.first.index())?;
                let own = entry.fields.get(at as usize)?;
                (core::iter::once(own).chain(&entry.fields)).find(|light| light.shows(property))
            })
        });
        (fields.into_iter()).flat_map(move |fields| fields.channels_of(property, None))
    }

    /// How many controls the lights show, all together.
    pub fn controls_shown(&self) -> usize {
        (self.fixtures.iter().flat_map(|entry| &entry.fields))
            .map(LightFields::controls_shown)
            .sum()
    }

    /// The position of the light `light` in the position palette `number`, from 1.
    pub fn position_in(&self, number: u16, light: LightNumber) -> Option<Position> {
        self.palette_position(number, light).ok()?
    }

    /// The amount from which a hand moves `control` on the light `light`, counted from 1, when the
    /// channel shows no amount: the one of the home value, else 0%.
    pub fn control_start(&self, control: Control, light: u32) -> u16 {
        let take = self.control_of(control, light);
        take.map_or(0, |(at, take)| take.start(at))
    }

    /// What a hand reads when `control` shows `setting` on the light `light`, counted from 1: Off at
    /// its home value.
    pub fn control_read(&self, control: Control, light: u32, setting: Setting) -> Setting {
        let take = self.control_of(control, light);
        take.map_or(setting, |(at, take)| take.read(setting, at))
    }

    /// The number and the name of each step of `control` on the light `light`, counted from 1, with
    /// Off as the first one. `None` when it has an amount there, or no channel.
    pub fn control_steps(&self, control: Control, light: u32) -> Option<Vec<(u8, &str)>> {
        Some(self.control_of(control, light)?.1.steps()?.collect())
    }

    fn control_of(&self, control: Control, light: u32) -> Option<(Field, &ControlTake)> {
        let light = LightNumber::new(light.checked_sub(1)?, self.lights)?;
        let mut takes = self.fields(light)?.controls();
        takes.find(|(_, take)| take.control == control)
    }

    /// The controls that are a part of the colour.
    pub fn colour_parts(&self) -> ControlSet {
        self.controls.parts()
    }

    /// The held values whose words change with a value of `property` on the same light: the
    /// intensity scales each LED that no dimmer carries (A 19), and a colour gives the rest of a part
    /// that has no value of its own, as an intensity does with an LED that is the light.
    pub fn follows(&self, property: Property) -> Vec<Property> {
        match property {
            Property::Intensity => {
                let controls = self.controls.lines().iter();
                let controls = controls.map(|line| Property::Control(line.control));
                core::iter::once(Property::Colour).chain(controls).collect()
            }
            Property::Control(part) if self.controls.parts().has(part) => {
                vec![Property::Colour, Property::Intensity]
            }
            Property::Colour | Property::Position | Property::Gobo(_) | Property::Control(_) => {
                Vec::new()
            }
        }
    }

    /// The fields of `property`, or of each property when `None`, on the lights of `runs`, as words
    /// whose values mean nothing: each field that a value of it changes.
    pub fn fields_of(&self, runs: &[LightRun], property: Option<Property>) -> Words {
        let marked = |fields: &LightFields| -> Vec<Option<u16>> {
            let changed = fields.changed_by(property);
            changed.map(|changed| changed.then_some(0)).collect()
        };
        Words::new(runs.iter().copied().flat_map(ranged).filter_map(|light| {
            let light = LightNumber::new(light - 1, self.lights)?;
            let one = LightRun::new(light, 1, self.lights)?;
            Some((one, marked(self.fields(light)?)))
        }))
    }

    /// What `cue` gives the channel `at`, counted from 0 over the whole space: its channel
    /// value, which has priority over its other values (PROGRAMMER-CHANNELS), else the value of
    /// the light that uses the channel. `None` when it gives the channel no value.
    pub fn given(&self, cue: &Cue, at: u32) -> Option<Given> {
        let shown = self.shown_on(at);
        let bound = self.bind_channels(cue).ok()?;
        if bound.into_iter().any(|(held, _)| held == at) {
            return Some(Given::Channel);
        }
        let (light, property) = shown?;
        let values = self.shown_values_at(cue, light)?;
        self.gives_light(light, &values, property)
            .then_some(Given::Light { property, values })
    }

    /// Whether a value of a light of `cue` drives the channel `channel` of `fixture`, counted from 1.
    pub fn lights_on(&self, cue: &Cue, fixture: u16, channel: u16) -> bool {
        let places = (self.entry(fixture)).and_then(|entry| entry.places(channel, channel));
        places
            .ok()
            .and_then(|mut places| places.next())
            .and_then(|at| self.given(cue, at))
            .is_some_and(|given| given != Given::Channel)
    }

    /// The channel of the Mixer that has `property` of the light `light`, counted from 1. A light
    /// with no such channel has the one of another light of its fixture, for example the pan of the
    /// Spot for the Wash of a moving head.
    pub fn channel_of(&self, light: u32, property: Property) -> Option<u32> {
        let index = light.checked_sub(1)?;
        (self.fixtures.iter()).find_map(|entry| {
            let at = index.checked_sub(entry.first.index())?;
            let own = entry.fields.get(at as usize)?.channel_of(property);
            own.or_else(|| (entry.fields.iter()).find_map(|light| light.channel_of(property)))
        })
    }

    /// The position of light `light` in the position palette number `number`, from 1.
    /// `None` when the palette does not hold the light.
    fn palette_position(
        &self,
        number: u16,
        light: LightNumber,
    ) -> Result<Option<Position>, Refusal> {
        let palette = (number as usize)
            .checked_sub(1)
            .and_then(|at| self.position_palettes.get(at))
            .ok_or(Refusal::NoSuchPalette)?;
        let own = palette.heads.iter().find(|(head, _)| *head == light);
        let travel = self.travel(light);
        let other = (palette.other)
            .filter(|_| travel != (0, 0))
            .map(|at| turned(at, GroupValue::TRAVEL, travel));
        Ok(own.map(|(_, at)| *at).or(other))
    }

    /// This patch with the position palette `name`: the position of each light of `heads`, and
    /// `other` for each other head. With `look`, the heads look there also after a change of the room.
    /// It replaces the position palette of that name, and keeps its number.
    #[must_use]
    pub fn with_position_palette(
        &self,
        name: &str,
        heads: Vec<(LightNumber, Position)>,
        other: Option<Position>,
        look: Option<Look>,
    ) -> Self {
        let palette = NamedPositions {
            name: name.to_string(),
            heads,
            other,
            look,
        };
        let mut patch = self.clone();
        match patch
            .position_palettes
            .iter_mut()
            .find(|p| same_name(&p.name, &palette.name))
        {
            Some(made) => {
                let name = core::mem::take(&mut made.name);
                *made = NamedPositions { name, ..palette };
            }
            None => patch.position_palettes.push(palette),
        }
        patch
    }

    /// The positions of `heads` that look at `look` in the room of `venue`. A head with no place of its
    /// own stays as it is.
    pub fn looking(
        &self,
        heads: &[(LightNumber, Position)],
        look: Look,
        venue: &Venue,
    ) -> Vec<(LightNumber, Position)> {
        let lights: Vec<_> = heads.iter().map(|(light, _)| *light).collect();
        (heads.iter().zip(self.aims_at(&lights, look, venue)))
            .map(|(&(light, was), aim)| (light, aim.unwrap_or(was)))
            .collect()
    }

    /// The position with which each of `lights` looks at `look`. `None` for a light with no place of its
    /// own.
    fn aims_at(&self, lights: &[LightNumber], look: Look, venue: &Venue) -> Vec<Option<Position>> {
        let member = |light: &LightNumber| Member::Light {
            light: light.index() + 1,
        };
        let members: Vec<Member> = lights.iter().map(member).collect();
        let aims = venue.aims(&members, look.at, look.to, self);
        let aims = aims.unwrap_or_default();
        let fixtures = self.fixtures();
        let aim = |light| {
            let fixture = fixture_of(member(light), &fixtures);
            let aim = aims.iter().find(|(of, _)| Some(*of) == fixture);
            aim.map(|(_, aim)| aim.position)
        };
        lights.iter().map(aim).collect()
    }

    /// This patch after a change of the room to `venue`: the heads of each position palette that has a
    /// place to look at look there again. A palette of a group with no fixture also takes each other
    /// head that has a place now. `None` when no palette changes.
    pub fn looking_again(&self, venue: &Venue) -> Option<Self> {
        let mut patch = self.clone();
        for palette in &mut patch.position_palettes {
            let Some(look) = palette.look else {
                continue;
            };
            palette.heads = self.looking(&palette.heads, look, venue);
            if palette.other.is_some() {
                let has = |light| palette.heads.iter().any(|(own, _)| *own == light);
                let others: Vec<_> = (self.fixtures.iter())
                    .flat_map(|entry| (0..).zip(&entry.fields).map(move |(at, _)| (entry, at)))
                    .filter_map(|(entry, at)| {
                        LightNumber::new(entry.first.index().checked_add(at)?, self.lights)
                    })
                    .filter(|light| self.shows_at(light.index() + 1, Property::Position))
                    .filter(|light| !has(*light))
                    .collect();
                let aims = self.aims_at(&others, look, venue);
                let placed = others.into_iter().zip(aims);
                (palette.heads).extend(placed.filter_map(|(light, aim)| Some((light, aim?))));
            }
        }
        (patch.position_palettes != self.position_palettes).then_some(patch)
    }

    /// Every position palette, in the order they were made, as a show file keeps it.
    pub fn position_heads(&self) -> Vec<PositionHeads<'_>> {
        self.position_palettes
            .iter()
            .map(|p| {
                let heads = p
                    .heads
                    .iter()
                    .map(|(light, at)| (light.index() + 1, *at))
                    .collect();
                (p.name.as_str(), heads, p.other, p.look)
            })
            .collect()
    }

    /// This patch with the position palette `name` of a show file: the position of each
    /// light of `heads`, the light by its number from 1, `other` for each other head, and where the
    /// heads look. Refused when a light is not patched.
    pub fn restored_position_palette(
        &self,
        name: &str,
        heads: &[(u32, Position)],
        other: Option<Position>,
        look: Option<Look>,
    ) -> Result<Self, Refusal> {
        let heads = heads
            .iter()
            .map(|(light, at)| {
                let run = self.member(Member::Light { light: *light })?;
                Ok((run.first(), *at))
            })
            .collect::<Result<Vec<_>, Refusal>>()?;
        Ok(self.with_position_palette(name, heads, other, look))
    }

    /// Every position palette, in the order they were made, as the picture shows it.
    pub fn position_palettes(&self) -> Vec<PositionPalette<'_>> {
        self.position_palettes
            .iter()
            .map(|p| {
                let held: Vec<Position> =
                    p.heads.iter().map(|&(_, at)| at).chain(p.other).collect();
                let mean = |axis: fn(&Position) -> u16| {
                    let sum: u64 = held.iter().map(|at| u64::from(axis(at))).sum();
                    let count = u64::try_from(held.len()).unwrap_or(u64::MAX);
                    let mean = sum.checked_div(count).unwrap_or(0);
                    u16::try_from(mean).unwrap_or(u16::MAX)
                };
                let at = Position {
                    pan: mean(|at| at.pan),
                    tilt: mean(|at| at.tilt),
                };
                PositionPalette { name: &p.name, at }
            })
            .collect()
    }

    /// Every colour palette, in the order they were made, as the picture shows it.
    pub fn palettes(&self) -> Vec<ColourPalette<'_>> {
        self.palettes
            .iter()
            .map(|p| ColourPalette {
                name: &p.name,
                colour: p.colour,
                light: (!p.parts.is_empty()).then(|| self.light_of(p)),
            })
            .collect()
    }

    /// The colour of the light of the palette, with the LEDs of its parts, as the Visualizer mixes
    /// it.
    fn light_of(&self, palette: &NamedColour) -> Rgb {
        let leds: Vec<_> = (self.controls.lines().iter())
            .filter_map(|line| Some((line.function()?, palette.parts.get(line.control)?.amount()?)))
            .collect();
        // a white LED with a value of its own does not show the part that red, green and blue share
        let white = leds.iter().any(|(led, _)| **led == Function::White);
        let shared = if white { palette.colour.shared() } else { 0 };
        let Rgb { red, green, blue } = palette.colour;
        let colour = Rgb {
            red: red - shared,
            green: green - shared,
            blue: blue - shared,
        };
        stage::with_leds(colour, leds.into_iter())
    }

    /// Every colour palette, in the order they were made, with the values of its controls, as a show
    /// file keeps it.
    pub fn colour_parts_of_palettes(&self) -> impl Iterator<Item = Controls> + '_ {
        self.palettes.iter().map(|palette| palette.parts)
    }

    /// This patch with group `name` on `grid`, as a show file keeps it. Refused as set
    /// group grid refuses, and when a member has no cell.
    pub fn arranged(&self, name: &str, grid: Grid<'_>) -> Result<Self, Refusal> {
        let group = self.group(name)?.arranged(grid)?;
        Ok(self.with_group(group))
    }

    /// `name` when no group has it, else the first of "`name` 2", "`name` 3" and so on
    /// that no group has (A 16).
    fn free_group_name(&self, name: &str) -> String {
        let taken = |each: &str| self.groups.iter().any(|g| same_name(&g.name, each));
        core::iter::once(name.to_string())
            .chain((2_usize..).map(|number| format!("{name} {number}")))
            .find(|each| !taken(each))
            .unwrap_or_default()
    }

    /// The group with this id, when the operator gave it rows and columns. A new group is 1 line, which
    /// says nothing of the lights.
    pub(crate) fn arranged_group(&self, id: u32) -> Option<&Group> {
        let group = self.groups.iter().find(|group| group.id == id)?;
        let is_line = group.rows == 1 && usize::from(group.columns) == group.members.len();
        (!is_line).then_some(group)
    }

    fn group(&self, name: &str) -> Result<&Group, Refusal> {
        self.groups
            .iter()
            .find(|g| g.name == name)
            .ok_or(Refusal::NoSuchGroup)
    }

    /// This patch with `group` in place of the one of its name, or added last. Its group master
    /// follows its members.
    fn with_group(&self, group: Group) -> Self {
        let mut patch = self.clone();
        let mastered = self.mastered(&group.name);
        match patch.groups.iter_mut().find(|g| g.name == group.name) {
            Some(made) => *made = group,
            None => {
                let id = patch.next_group;
                patch.groups.push(Group { id, ..group });
                patch.next_group = id.saturating_add(1);
            }
        }
        if mastered { patch.remastered() } else { patch }
    }

    /// This patch as a show file keeps it: `ids` are those of its groups in their order, and the next new
    /// group gets the id `next` or a higher one.
    #[must_use]
    pub fn with_group_ids(mut self, ids: &[u32], next: u32) -> Self {
        for (group, id) in self.groups.iter_mut().zip(ids) {
            group.id = *id;
        }
        let highest = ids.iter().copied().max().unwrap_or(0);
        self.next_group = highest.saturating_add(1).max(next);
        self
    }

    /// The id of the next new group, when the last group was removed. Else it comes after the highest id.
    pub fn next_group(&self) -> Option<u32> {
        let highest = self.groups.iter().map(|group| group.id).max();
        (self.next_group > highest.unwrap_or(0).saturating_add(1)).then_some(self.next_group)
    }

    /// This patch with the fixtures `numbers` in the group `name`, which is a new one when it is not
    /// there. A fixture with a member in it stays as it is.
    fn with_in_group(&self, name: &str, numbers: &[u16]) -> Result<Self, Refusal> {
        let there = self.group(name).map_or(&[][..], |group| &group.members);
        let mut news = Vec::new();
        for &fixture in numbers {
            let entry = self.entry(fixture)?;
            if !there.iter().any(|member| entry.holds(*member)) {
                news.push(Member::Fixture { fixture });
            }
        }
        Ok(self.with_members(name, news))
    }

    /// This patch with `news` in the group `name`, after its members.
    fn with_members(&self, name: &str, news: Vec<Member>) -> Self {
        let group = self.group(name).ok();
        let mut members = group.map_or(Vec::new(), |group| group.members.clone());
        members.extend(news);
        self.with_group(match group {
            Some(group) => group.stored(members),
            None => Group::list(name.to_string(), members),
        })
    }

    /// This patch with the fixtures `numbers`, which got the name `name`, in the group of the fixtures
    /// with this name and this type. It is the group `name`, or the one that the operator gave another
    /// name, or a new one with each of these fixtures that is in no group. No group when they have more
    /// than one type, when only one fixture has the name, or when each of them is in a group and none
    /// has the name.
    fn grouped(self, name: &str, numbers: &[u16]) -> Result<Self, Refusal> {
        let entries: Vec<&Entry> = (numbers.iter())
            .map(|number| self.entry(*number))
            .collect::<Result<_, _>>()?;
        let Some(first) = entries.first() else {
            return Ok(self);
        };
        let (news, others): (Vec<&Entry>, Vec<&Entry>) = (self.fixtures.iter().map(|e| &**e))
            .filter(|entry| entry.base() == name && entry.same_type_name(first))
            .partition(|entry| numbers.contains(&entry.number));
        if news.len() < numbers.len() || news.len() + others.len() < 2 {
            return Ok(self);
        }
        if self.group(name).is_ok() {
            return self.with_in_group(name, numbers);
        }
        let number_of = |entry: &&Entry| entry.number;
        let known: BTreeSet<u16> = others.iter().map(number_of).collect();
        let of_others = |group: &&Group| !known.is_empty() && self.fixtures_of(group) == known;
        if let Some(renamed) = self.groups.iter().find(of_others) {
            return self.with_in_group(&renamed.name, numbers);
        }
        let is_free = |entry: &&Entry| {
            let has = |group: &Group| group.members.iter().any(|m| entry.holds(*m));
            !self.groups.iter().any(has)
        };
        if !news.iter().any(is_free) {
            return Ok(self);
        }
        let with: Vec<u16> = (others.iter().copied().filter(is_free).chain(news))
            .map(|entry| entry.number)
            .collect();
        self.with_in_group(name, &with)
    }

    /// The number of each fixture with a member in `group`.
    fn fixtures_of(&self, group: &Group) -> BTreeSet<u16> {
        let its = |entry: &&Arc<Entry>| group.members.iter().any(|m| entry.holds(*m));
        (self.fixtures.iter().filter(its))
            .map(|entry| entry.number)
            .collect()
    }

    /// The group that follows `fixtures` to their new name `name`: it has only them, and the name that
    /// they had together. No other group has the new name.
    fn renamed_group(&self, fixtures: &Fixtures, name: &str) -> Option<Text> {
        let entries = self.entries(fixtures).ok()?;
        let was = entries.first()?.base();
        let group = self.group(was).ok()?;
        let numbers: BTreeSet<u16> = entries.iter().map(|entry| entry.number).collect();
        let is_theirs = entries.len() > 1
            && entries.iter().all(|entry| entry.base() == was)
            && self.fixtures_of(group) == numbers
            && name != was
            && (self.groups.iter()).all(|g| g.name == was || !same_name(&g.name, name));
        is_theirs.then(|| Text::new(was)).flatten()
    }

    /// This patch with another name for the group `from` and its group master.
    fn with_group_renamed(&self, from: Text, to: Text) -> Result<Self, Refusal> {
        let mut patch = self.clone();
        let groups = patch.groups.iter_mut().map(|group| &mut group.name);
        rename(groups, (from, to), Refusal::NoSuchGroup)?;
        let masters = patch.group_masters.iter_mut();
        for master in masters.filter(|group| *group == from.as_str()) {
            *master = to.as_str().to_string();
        }
        Ok(if self.mastered(from.as_str()) {
            patch.remastered()
        } else {
            patch
        })
    }

    /// Prepare the whole patch for the engine's tick thread.
    pub fn prepare(&self) -> FieldPlan {
        FieldPlan::clone(&self.table)
    }

    /// What `value` offers on the lights of `runs`: a word per field of each light, from
    /// its fields (`LightFields`). A light no fixture has offers nothing.
    pub fn words(&self, runs: &[LightRun], value: &Light) -> Words {
        Words::new(runs.iter().flat_map(|run| {
            let first = run.first().index();
            (first..first.saturating_add(run.count())).filter_map(move |index| {
                let light = LightNumber::new(index, self.lights)?;
                let one = LightRun::new(light, 1, self.lights)?;
                let words = self
                    .fields(light)
                    .map(|fields| fields.words(value).collect())
                    .unwrap_or_default();
                Some((one, words))
            })
        }))
    }

    /// What a grab of `property` offers on the lights of `runs`: on each light, the words
    /// of `value` there on the fields of `property` (`LightFields::words_of`).
    pub fn grab_words(
        &self,
        runs: &[LightRun],
        property: Property,
        value: impl Fn(LightNumber) -> Light,
    ) -> Words {
        Words::new(runs.iter().flat_map(|run| {
            let first = run.first().index();
            (first..first.saturating_add(run.count())).filter_map(|index| {
                let light = LightNumber::new(index, self.lights)?;
                let one = LightRun::new(light, 1, self.lights)?;
                let shown = value(light);
                let words = self
                    .fields(light)
                    .map(|fields| fields.words_of(property, &shown).collect())
                    .unwrap_or_default();
                Some((one, words))
            })
        }))
    }

    /// This patch with these fixtures: their writers and the field table made anew.
    fn with(&self, fixtures: Vec<Arc<Entry>>) -> Self {
        let mut patch = Self {
            universes: self.universes,
            lights: self.lights,
            writers: fixtures
                .iter()
                .flat_map(|e| e.writers.iter().copied())
                .collect(),
            table: Box::default(),
            by_light: by_light(&fixtures),
            fixtures,
            groups: self.groups.clone(),
            next_group: self.next_group,
            group_masters: self.group_masters.clone(),
            palettes: self.palettes.clone(),
            position_palettes: self.position_palettes.clone(),
            types: self.types.clone(),
            controls: Arc::clone(&self.controls),
        };
        patch.table = Box::new(patch.plan());
        patch
    }

    /// The field table of its fixtures: each channel as its file says, with the options and
    /// the group masters of its fixture.
    fn plan(&self) -> FieldPlan {
        let fixtures = &self.fixtures;
        FieldPlan::new(
            (fixtures.iter()).flat_map(|e| e.channels()).collect(),
            (fixtures.iter()).flat_map(|e| e.followers(self.masters_of(e))),
            fixtures
                .iter()
                .flat_map(|e| (e.first.index()..).zip(&e.fields)),
            fixtures.iter().flat_map(|e| e.limited()).collect(),
        )
        .with_whites((fixtures.iter()).flat_map(|e| whites(e.first.index(), &e.fields)))
        .with_group_masters((self.group_masters.iter()).filter_map(|group| Text::new(group)))
        .with_ends(ends_of(&self.fixtures))
    }

    /// This patch with `change` made to each fixture that `news` names, with its news.
    fn changed<T>(&self, mut news: BTreeMap<u16, T>, change: impl Fn(&mut Entry, T)) -> Self {
        let mut fixtures = self.fixtures.clone();
        for entry in &mut fixtures {
            if let Some(new) = news.remove(&entry.number) {
                change(Arc::make_mut(entry), new);
            }
        }
        self.with(fixtures)
    }

    /// Each fixture, by number.
    pub(crate) fn all_entries(&self) -> &[Arc<Entry>] {
        &self.fixtures
    }

    fn entry(&self, number: u16) -> Result<&Entry, Refusal> {
        let at = self.fixtures.binary_search_by_key(&number, |e| e.number);
        (at.ok().and_then(|at| self.fixtures.get(at)))
            .map(AsRef::as_ref)
            .ok_or(Refusal::NotPatched)
    }

    /// The fixture of `light`, and the number of the light in it, from 0.
    fn entry_at(&self, light: LightNumber) -> Option<(&Entry, usize)> {
        let after = (self.by_light).partition_point(|(first, _)| *first <= light.index());
        let (first, at) = *self.by_light.get(after.checked_sub(1)?)?;
        let from = (light.index() - first) as usize;
        let entry = self.fixtures.get(at)?;
        (from < entry.fields.len()).then_some((entry, from))
    }

    /// The lights of `entry`.
    fn run(&self, entry: &Entry) -> Option<LightRun> {
        LightRun::new(entry.first, entry.lights, self.lights)
    }

    /// The lights of a patched light or fixture.
    pub fn member(&self, member: Member) -> Result<LightRun, Refusal> {
        match member {
            Member::Fixture { fixture } => {
                self.run(self.entry(fixture)?).ok_or(Refusal::NotPatched)
            }
            Member::Light { light } => self
                .fixtures
                .iter()
                .find(|e| e.has(light))
                .and_then(|_| LightNumber::new(light.checked_sub(1)?, self.lights))
                .and_then(|number| LightRun::new(number, 1, self.lights))
                .ok_or(Refusal::NoSuchLight),
        }
    }

    /// The first of `needs` lights in a row that are in none of the runs `taken`, from the lowest. The runs
    /// are in their order.
    fn free_lights(&self, taken: &[(u32, u32)], needs: usize) -> Result<LightNumber, Refusal> {
        let mut free = 0_usize;
        for &(first, lights) in taken {
            if first as usize >= free + needs {
                break;
            }
            free = free.max((first as usize) + (lights as usize));
        }
        u32::try_from(free)
            .ok()
            .filter(|_| free + needs <= (self.lights.count() as usize))
            .and_then(|free| LightNumber::new(free, self.lights))
            .ok_or(Refusal::NoLightsLeft)
    }

    /// The light, counted from 1, and its property that the channel `at` shows, counted from 0 over
    /// the space.
    fn shown_on(&self, at: u32) -> Option<(u32, Property)> {
        self.fixtures.iter().find_map(|entry| {
            (entry.first.index()..)
                .zip(&entry.fields)
                .find_map(|(light, fields)| Some((light + 1, fields.property_on(at)?)))
        })
    }

    /// The fields of each light.
    pub fn targets(&self) -> Targets<'_> {
        self.table.targets()
    }
}

impl Entry {
    fn kind(&self) -> Kind<'_> {
        Kind {
            maker: &self.maker,
            model: &self.model,
            mode: &self.mode,
            wiring: self.wiring,
        }
    }

    /// The fixture as a show file keeps it.
    fn placed(&self) -> Placed {
        let number = NonZeroU16::new(self.number).unwrap_or(NonZeroU16::MIN);
        let at = self.taken.address();
        (self.kind()).placed(
            number,
            self.user_number,
            self.name.clone(),
            at,
            self.first,
            self.options.clone(),
        )
    }

    /// Its name without the number at its end: "Wash" for "Wash 8". The name of its type stays whole,
    /// also when it ends with a number: "MAC 101".
    fn base(&self) -> &str {
        if self.name == self.model {
            &self.name
        } else {
            base_of(&self.name)
        }
    }

    /// Whether `other` is of the same type, in any mode.
    fn same_type_name(&self, other: &Self) -> bool {
        (&self.maker, &self.model) == (&other.maker, &other.model)
    }

    /// Whether `other` has the same type and the same lights. Its name, its address, its options
    /// and the pixels and the wiring of a pixel panel can be other.
    fn same_lights(&self, other: &Self) -> bool {
        let panel = |entry: &Self| {
            let panel = entry.kind().panel()?;
            Some((panel.columns, panel.rows))
        };
        self.number == other.number
            && self.first == other.first
            && (self.same_type(other) || panel(self).is_some_and(|size| panel(other) == Some(size)))
    }

    /// Whether each light of `was` is a light of this fixture too, also in another type or mode: it has
    /// as many lights from the same first one, and a pixel panel has as many columns and rows.
    fn keeps_lights(&self, was: &Self) -> bool {
        let size = |entry: &Self| {
            let panel = entry.kind().panel()?;
            Some((panel.columns, panel.rows))
        };
        (self.first, self.lights) == (was.first, was.lights)
            && size(self).zip(size(was)).is_none_or(|(is, was)| is == was)
    }

    /// The number of its channels.
    fn count(&self) -> u16 {
        u16::try_from(self.mode.channels.len()).unwrap_or(u16::MAX)
    }

    /// Where its channels `first` to `last`, counted from 1, are, counted from 0 over the whole
    /// space. `NoSuchChannel` when it has not all of them.
    fn places(&self, first: u16, last: u16) -> Result<impl Iterator<Item = u32>, Refusal> {
        if first == 0 || first > last || last > self.count() {
            return Err(Refusal::NoSuchChannel);
        }
        let of = ((first - 1) as usize)..(last as usize);
        Ok(of.filter_map(|index| self.taken.at(index)))
    }

    /// Its options with `option`. Refused when the option does not fit the fixture.
    fn with_option(&self, option: FixtureOption) -> Result<FixtureOptions, Refusal> {
        let mode = &self.mode;
        let travel = mode.degrees.map_or((0, 0), |d| (d.pan, d.tilt));
        let options = self.options.clone().with(option, travel);
        let channels = mode.channels.len();
        if (options.home.as_slice().iter())
            .any(|h| h.channel == 0 || usize::from(h.channel) > channels)
        {
            return Err(Refusal::NoSuchChannel);
        }
        let fits = |limits: Option<Limits>, travel: Option<u16>| {
            limits.is_none_or(|l| travel.is_some_and(|t| l.min <= l.max && l.max <= t))
        };
        let degrees = mode.degrees;
        if !fits(options.pan, degrees.map(|d| d.pan))
            || !fits(options.tilt, degrees.map(|d| d.tilt))
        {
            return Err(Refusal::OutsideTravel);
        }
        if options.maximum_intensity > 100 {
            return Err(Refusal::AboveFull);
        }
        Ok(options)
    }

    /// Its channels as the tick keeps them: as its file says, with its options. Excluded
    /// from the Grand Master, no channel follows that slot. Excluded from Blackout, only a
    /// channel that drives a laser follows that one. A channel with a home value rests at it.
    fn channels(&self) -> impl Iterator<Item = Configured> + '_ {
        let mut excluded = Follows::NONE;
        if self.options.exclude_grand_master {
            excluded = excluded.with(Follows::MASTER);
        }
        self.configured.iter().map(move |c| {
            let excluded = if self.options.exclude_blackout && !self.drives_a_laser(c.at) {
                excluded.with(Follows::BLACKOUT)
            } else {
                excluded
            };
            Configured {
                rest: self.rest(c.at, c.rest),
                follows: c.follows.without(excluded),
                ..*c
            }
        })
    }

    /// Its followers. Each one that follows Master in its file also follows `masters`, the slots of the
    /// group masters of its groups (A 37).
    fn followers(&self, masters: Vec<usize>) -> [Followers; 2] {
        let file: BTreeMap<u32, Follows> = (self.configured.iter())
            .map(|channel| (channel.at, channel.follows))
            .collect();
        let dims = |field: &Field| {
            (file.get(&coarse(*field))).is_some_and(|follows| follows.has(Follows::MASTER))
        };
        let (dimmed, others) = self.followers.iter().copied().partition(dims);
        [(masters, dimmed), (Vec::new(), others)]
            .map(|(masters, fields)| Followers { masters, fields })
    }

    /// Its pan and tilt fields with the limits of its options, as words on their channels.
    fn limited(&self) -> impl Iterator<Item = Limited> + '_ {
        let travel = self.mode.degrees;
        (self.fields.iter().flat_map(LightFields::takes)).filter_map(move |(field, take)| {
            let (limits, of) = match take.of {
                Part::Pan => (self.options.pan?, travel?.pan),
                Part::Tilt => (self.options.tilt?, travel?.tilt),
                Part::Intensity | Part::Red | Part::Green | Part::Blue | Part::Shared => {
                    return None;
                }
            };
            let low = take.laid(channels::degrees(limits.min, of)?);
            let high = take.laid(channels::degrees(limits.max, of)?);
            Some(Limited {
                field,
                low: low.min(high),
                high: low.max(high),
            })
        })
    }

    /// The value at rest of its channel `at` (counted from 0 over the whole space): its
    /// home value, else `rest`, as its file says.
    fn rest(&self, at: u32, rest: u8) -> u8 {
        self.taken
            .index(at)
            .and_then(|index| u16::try_from(index + 1).ok())
            .and_then(|channel| self.options.home.of(channel))
            .unwrap_or(rest)
    }

    /// Whether its channel `at` (counted from 0 over the whole space) can turn a laser on.
    fn drives_a_laser(&self, at: u32) -> bool {
        self.taken
            .index(at)
            .and_then(|index| self.mode.channels.get(index))
            .is_some_and(Channel::drives_a_laser)
    }

    /// Its options in the mode `mode`: a home value goes to the channel with the name of its
    /// channel, the n-th one of that name to the n-th one, and goes when there is none, or when that
    /// one [`becomes_a_laser`]. A pan or tilt limit is inside the travel, and goes with an axis that
    /// does not move.
    fn options_on(&self, mode: &Mode) -> FixtureOptions {
        let homes: Vec<Home> = (self.options.home.as_slice().iter())
            .filter_map(|home| {
                let index = (home.channel as usize).checked_sub(1)?;
                let was = self.mode.channels.get(index)?;
                let name = &was.name;
                let before = self.mode.channels.iter().take(index);
                let nth = before.filter(|channel| channel.name == *name).count();
                let (channel, _) = (1..)
                    .zip(&mode.channels)
                    .filter(|(_, channel)| channel.name == *name)
                    .nth(nth)
                    .filter(|(_, now)| !becomes_a_laser(was, now))?;
                Some(Home { channel, ..*home })
            })
            .collect();
        FixtureOptions {
            home: Homes::new(&homes),
            ..inside_travel(self.options.clone(), mode)
        }
    }

    /// Whether `other` has the same type and the same mode. A type that the operator made can have another
    /// name.
    pub fn same_type(&self, other: &Self) -> bool {
        self.maker == other.maker
            && (self.model == other.model || self.maker == MADE_HERE)
            && self.mode == other.mode
    }

    /// Whether `member` names it or one of its lights.
    pub fn holds(&self, member: Member) -> bool {
        match member {
            Member::Fixture { fixture } => fixture == self.number,
            Member::Light { light } => self.has(light),
        }
    }

    /// Whether `light` (counted from 1) is one of its lights.
    fn has(&self, light: u32) -> bool {
        light
            .checked_sub(1)
            .and_then(|index| index.checked_sub(self.first.index()))
            .is_some_and(|from| from < self.lights)
    }

    /// Whether a script gives values to `light` (counted from 1): one of its lights that mixes its
    /// colour from red, green and blue, or the light with the dimmer that such lights share.
    fn takes_picture(&self, light: u32) -> bool {
        let at = (light.checked_sub(1)).and_then(|index| index.checked_sub(self.first.index()));
        let has_dimmer = |fields: &LightFields| fields.dimmers().next().is_some();
        let shares = |fields: &LightFields| {
            fields.mixes_colour() && !has_dimmer(fields) && fields.intensity().is_none()
        };
        at.and_then(|at| self.fields.get(at as usize))
            .is_some_and(|own| {
                own.mixes_colour() || (has_dimmer(own) && self.fields.iter().any(shares))
            })
    }

    /// Whether one of its lights is one of `other`'s.
    fn shares_lights(&self, other: &Self) -> bool {
        let (from, to) = (self.first.index(), self.first.index() + self.lights);
        let (other_from, other_to) = (other.first.index(), other.first.index() + other.lights);
        from < other_to && other_from < to
    }
}

/// The lights of a fixture by what each is: first the fixture itself, when its mode makes a
/// light of it, then its heads. A light counts from 1.
pub(crate) struct Parts<'a> {
    entry: &'a Entry,
    /// How many of its lights are the fixture itself: 0 or 1.
    own: u32,
}

impl<'a> Parts<'a> {
    pub fn of(entry: &'a Entry) -> Self {
        // its lights are its heads and, when the fixture itself is one, 1 more. A count of its channels would take
        // long for a pixel panel, and a cue asks for each of its places.
        let own = entry.lights as usize > entry.mode.heads().len();
        Self {
            entry,
            own: u32::from(own),
        }
    }

    pub fn lights(&self) -> Range<u32> {
        let first = self.entry.first.index() + 1;
        first..first + self.entry.lights
    }

    /// The light of `other` that is the same part as `light` here: the fixture itself, or the
    /// head with the same number.
    fn same(&self, light: u32, other: &Self) -> Option<u32> {
        let from = (self.lights().contains(&light)).then(|| light - self.lights().start)?;
        let at = match from.checked_sub(self.own) {
            Some(head) => other.own + self.head_of(head, other)?,
            None => other.own.checked_sub(1)?,
        };
        other.lights().nth(at as usize)
    }

    /// The place, from 0, of the light that the `part` of a `show::Ref` names.
    pub fn place_of(&self, part: u32) -> Option<usize> {
        let at = match part.checked_sub(1) {
            None => self.own.checked_sub(1)?,
            Some(head) => {
                let head = match self.panel_size() {
                    Some((columns, rows)) => {
                        let (x, y) = (head % 1024, head / 1024);
                        let is_there = x < columns && y < rows;
                        is_there.then(|| y * columns + x)?
                    }
                    None => head,
                };
                head.checked_add(self.own)?
            }
        };
        (at < self.entry.lights).then_some(at as usize)
    }

    /// The columns and the rows of a pixel panel.
    fn panel_size(&self) -> Option<(u32, u32)> {
        let panel = self.entry.kind().panel()?;
        Some((panel.columns.count().into(), panel.rows.count().into()))
    }

    /// The head of `other` that is the same part as the head `head` here: the pixel at the same
    /// place of a pixel panel with another size, else the head with the same number.
    fn head_of(&self, head: u32, other: &Self) -> Option<u32> {
        let sizes = self.panel_size().zip(other.panel_size());
        let Some(((was, _), (columns, rows))) = sizes else {
            return Some(head);
        };
        let (x, y) = (head % was, head / was);
        (x < columns && y < rows).then(|| y * columns + x)
    }

    /// What each light of `now`, the lights of the fixture after a change of its type or its
    /// mode, gets of `property`, when each light here has what `held` gives: the value of the
    /// same part. A part that did not show the property, or was not there, gets the value of
    /// the first light that has one: the fixture itself, then its heads (A 227).
    fn values<T: Copy>(
        &self,
        now: &Self,
        property: Property,
        held: impl Fn(u32) -> Option<T>,
    ) -> Vec<(u32, T)> {
        // each pixel of a panel is a part of its own
        let panels = self.panel_size().is_some() && now.panel_size().is_some();
        let first = self.lights().find_map(&held).filter(|_| !panels);
        let shown = |light: u32| {
            let at = (light - self.lights().start) as usize;
            (self.entry.fields.get(at)).is_some_and(|fields| fields.shows(property))
        };
        now.lights()
            .filter_map(|light| {
                let same = now.same(light, self);
                let value = same.and_then(&held);
                Some((light, value.or(first.filter(|_| !same.is_some_and(shown)))?))
            })
            .collect()
    }
}

/// How far a fixture in `mode` pans and tilts, in degrees: 0 on an axis that does not move.
pub(crate) fn travel_of(mode: &Mode) -> (u16, u16) {
    mode.degrees
        .map_or((0, 0), |degrees| (degrees.pan, degrees.tilt))
}

/// The position `at` of a fixture that pans and tilts `from` degrees, on one that pans and
/// tilts `to` degrees: the same degrees, or the end of the travel. An axis that does not move
/// on one of them keeps its word, so the position comes back with the fixture (A 228).
fn turned(at: Position, from: (u16, u16), to: (u16, u16)) -> Position {
    let axis = |word: u16, from: u16, to: u16| {
        if from == 0 || to == 0 {
            return word;
        }
        let (word, from, to) = (u32::from(word), u32::from(from), u32::from(to));
        u16::try_from((word * from + to / 2) / to).unwrap_or(u16::MAX)
    };
    Position {
        pan: axis(at.pan, from.0, to.0),
        tilt: axis(at.tilt, from.1, to.1),
    }
}

/// The mode `mode` of the fixture `maker` `model` of `library`, with its maker and its model.
fn mode_of<'a>(
    library: impl IntoIterator<Item = &'a Fixture>,
    (maker, model, mode): (&str, &str, &str),
) -> Result<Kind<'a>, Refusal> {
    let fixture = (library.into_iter())
        .find(|f| f.maker == maker && f.model == model)
        .ok_or(Refusal::NoSuchFixture)?;
    let mode = fixture
        .modes
        .iter()
        .find(|m| m.name == mode)
        .ok_or(Refusal::NoSuchMode)?;
    Ok(Kind {
        maker: &fixture.maker,
        model: &fixture.model,
        mode,
        wiring: Wiring::default(),
    })
}

/// The head entries of a cue that gives each light its values, by light counted from 1 in
/// light order: lights one after the other with the same values share one entry, and a light
/// with no value has none.
fn head_entries(lights: impl IntoIterator<Item = (u32, CueValues)>) -> Vec<CueEntry> {
    let mut entries: Vec<CueEntry> = Vec::new();
    for (light, values) in lights {
        if values == CueValues::default() {
            continue;
        }
        match entries.last_mut() {
            Some(last)
                if last.values == values && last.light.checked_add(last.count) == Some(light) =>
            {
                last.count += 1;
            }
            _ => entries.push(CueEntry {
                light,
                count: 1,
                values,
            }),
        }
    }
    entries
}

/// The lowest number that none of `fixtures` has.
fn free_number(fixtures: &[Arc<Entry>]) -> Option<NonZeroU16> {
    let mut number = NonZeroU16::MIN;
    for entry in fixtures {
        if entry.number != number.get() {
            break;
        }
        number = number.checked_add(1)?;
    }
    Some(number)
}

/// `name` without the number at its end: "Wash" for "Wash 8".
fn base_of(name: &str) -> &str {
    let is_number = |text: &str| !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_digit());
    (name.rsplit_once(' '))
        .filter(|(_, number)| is_number(number))
        .map_or(name, |(base, _)| base)
}

/// The first light, an index, and the number of lights of each fixture, in the order of the lights.
fn lights_in(fixtures: &[Arc<Entry>]) -> Vec<(u32, u32)> {
    let lights = |entry: &Arc<Entry>| (entry.first.index(), entry.lights);
    let mut lights: Vec<_> = fixtures.iter().map(lights).collect();
    lights.sort_unstable();
    lights
}

/// The ends of the universes that a fixture leaves free because it goes on in the next one: a
/// universe goes out up to the last channel that a fixture uses.
fn ends_of(fixtures: &[Arc<Entry>]) -> Ends {
    let end = |run: &ChannelRun| (run.start + run.count) as usize;
    let all = || fixtures.iter().flat_map(|entry| entry.taken.runs());
    let goes_on = fixtures.iter().flat_map(|entry| {
        let runs = entry.taken.runs();
        runs.iter()
            .zip(runs.iter().skip(1))
            .map(|(run, _)| end(run))
    });
    (goes_on.filter(|at| at % ADDRESSES != 0)).fold(Ends::default(), |ends, at| {
        let universe = at / ADDRESSES;
        let used = all().filter(|run| run.start as usize / ADDRESSES <= universe);
        let last = used.map(end).filter(|end| end / ADDRESSES >= universe);
        let last = last.map(|end| end.min((universe + 1) * ADDRESSES)).max();
        let count = last.unwrap_or(at) - universe * ADDRESSES;
        ends.with(universe, u16::try_from(count).unwrap_or_default())
    })
}

/// The first light and the place of each of `fixtures` that has lights, by light.
fn by_light(fixtures: &[Arc<Entry>]) -> Vec<(u32, usize)> {
    let lit = (fixtures.iter().enumerate()).filter(|(_, e)| !e.fields.is_empty());
    let mut all: Vec<_> = lit.map(|(at, e)| (e.first.index(), at)).collect();
    all.sort_unstable();
    all
}

/// `entry` in its place in `fixtures`, by its number.
fn put(fixtures: &mut Vec<Arc<Entry>>, entry: Arc<Entry>) {
    match fixtures.binary_search_by_key(&entry.number, |each| each.number) {
        Ok(at) => fixtures.splice(at..=at, [entry]).for_each(drop),
        Err(at) => fixtures.insert(at, entry),
    }
}

/// The name of the fixture `nth`, from 0, of those that get `name` together. With `first`, each has
/// a number after it, from `first` on.
fn nth_name(name: &str, first: Option<u32>, nth: u32) -> Result<String, Refusal> {
    let name = first.map_or_else(
        || name.to_string(),
        |first| format!("{name} {}", first.saturating_add(nth)),
    );
    (name.len() <= Text::MOST)
        .then_some(name)
        .ok_or(Refusal::NotACommand)
}

/// The properties that a value can set on the lights with `fields`, in the order of
/// [`Property::ALL`].
fn shown_by(fields: &[LightFields]) -> Vec<Property> {
    let shows = |property: &Property| fields.iter().any(|light| light.shows(*property));
    Property::ALL.into_iter().filter(shows).collect()
}

/// The properties that a value can set on a fixture in the mode `mode`, with the controls `lines`.
pub fn properties_in(mode: &Mode, lines: &ControlLines) -> Vec<Property> {
    let taken = Taken::run(0, mode.channels.len());
    let rigged = LightNumber::new(0, Lights::MOST).and_then(|light| {
        compile_with(
            lines,
            mode,
            &taken,
            light,
            (Universes::DEFAULT, Lights::MOST),
        )
        .ok()
    });
    rigged.map_or_else(Vec::new, |rigged| shown_by(&rigged.fields))
}

/// The fields of each light of a fixture with `options`.
fn dimmed(fields: Vec<LightFields>, options: &FixtureOptions) -> Vec<LightFields> {
    fields.into_iter().map(|f| f.dimmed(options)).collect()
}

/// Why a fixture does not fit, as the client is told.
fn refusal(unfit: Unfit) -> Refusal {
    match unfit {
        Unfit::Refused(refusal) => refusal,
        Unfit::PastTheEnd { channels } => Refusal::PastTheEnd {
            channels: u16::try_from(channels).unwrap_or(u16::MAX),
        },
        Unfit::TooManyLights { .. } => Refusal::NoLightsLeft,
    }
}

/// The place in `now` of `name`, one of `before`, the names before a change: its own place, or the
/// place that it had, when a new name is there and no name came or went.
fn place_in<T: AsRef<str>>(before: &[T], now: &[T], name: &str) -> Option<usize> {
    let place = |names: &[T], name: &str| names.iter().position(|each| each.as_ref() == name);
    place(now, name).or_else(|| {
        let at = place(before, name)?;
        let renamed = now.get(at)?.as_ref();
        (before.len() == now.len() && place(before, renamed).is_none()).then_some(at)
    })
}

/// The one of `names` that is `from` becomes `to`. `InvalidName` when another
/// one is `to`, and `missing` when no one is `from`.
fn rename<'a>(
    names: impl Iterator<Item = &'a mut String>,
    (from, to): (Text, Text),
    missing: Refusal,
) -> Result<(), Refusal> {
    let mut found = None;
    for name in names {
        if name.as_str() == from.as_str() {
            found = Some(name);
        } else if from != to && same_name(name, to.as_str()) {
            return Err(Refusal::InvalidName);
        }
    }
    *found.ok_or(missing)? = to.as_str().to_string();
    Ok(())
}

/// The lights of `run`, counted from 1.
pub(crate) fn ranged(run: LightRun) -> Range<u32> {
    let first = run.first().index() + 1;
    first..first + run.count()
}

/// Each light of `runs`, counted from 1.
fn numbers(runs: &[LightRun]) -> impl Iterator<Item = u32> + '_ {
    runs.iter().copied().flat_map(ranged)
}

/// `options` in the mode `mode`: a pan or tilt limit is inside the travel, and goes with an axis
/// that does not move.
fn inside_travel(options: FixtureOptions, mode: &Mode) -> FixtureOptions {
    let inside = |limits: Option<Limits>, travel: u16| {
        limits.filter(|_| travel > 0).map(|limits| Limits {
            min: limits.min.min(travel),
            max: limits.max.min(travel),
        })
    };
    let (pan, tilt) = travel_of(mode);
    FixtureOptions {
        pan: inside(options.pan, pan),
        tilt: inside(options.tilt, tilt),
        ..options
    }
}

/// Whether the channel `was` is now one that can turn a laser on. A home value of its old use says
/// nothing of the laser, so the laser rests dark.
fn becomes_a_laser(was: &Channel, now: &Channel) -> bool {
    now.drives_a_laser() && !was.drives_a_laser()
}

/// The lights of a saved fixture whose travel is another one in the library of today (OLD-PATCH).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NewTravel {
    /// Counted from 1.
    lights: Range<u32>,
    from: (u16, u16),
    to: (u16, u16),
}

impl NewTravel {
    /// The saved position `at` of `light` in the same degrees on the travel of today, or the end
    /// of it. `None` when the light is not one of these.
    pub fn turned(&self, light: u32, at: Position) -> Option<Position> {
        (self.lights.contains(&light)).then(|| turned(at, self.from, self.to))
    }
}

impl Placed {
    fn kind(&self) -> Kind<'_> {
        Kind {
            maker: &self.maker,
            model: &self.model,
            mode: &self.mode,
            wiring: self.wiring,
        }
    }

    /// The fixture with the data that `library` has for its mode, when that has as many channels
    /// and the same lights, else as it is saved (OLD-PATCH). Its options stay, with each limit
    /// inside the travel of today. A home value stays on the number of its channel, because a name
    /// can be repaired in the library, but not on a channel that [`becomes_a_laser`]. Also its new
    /// travel, when it is another one, and the home values that went and are not the dark value.
    pub fn of_today(self, library: &[Fixture]) -> (Self, Option<NewTravel>, Vec<Home>) {
        let named = (
            self.maker.as_str(),
            self.model.as_str(),
            self.mode.name.as_str(),
        );
        let lights = |mode: &Mode| (lights_of(mode), has_own(mode));
        let today = mode_of(library, named).ok().map(|kind| kind.mode);
        let Some(today) = today.filter(|today| {
            **today != self.mode
                && today.channels.len() == self.mode.channels.len()
                && lights(today) == lights(&self.mode)
        }) else {
            return (self, None, Vec::new());
        };
        let (from, to) = (travel_of(&self.mode), travel_of(today));
        let count = u32::try_from(lights_of(today)).unwrap_or(u32::MAX);
        let travel = NewTravel {
            lights: self.first..self.first.saturating_add(count),
            from,
            to,
        };
        let laser = |home: &Home| {
            let index = usize::from(home.channel).checked_sub(1)?;
            let now = today.channels.get(index)?;
            becomes_a_laser(self.mode.channels.get(index)?, now).then_some(now)
        };
        let homes = self.options.home.as_slice().iter().copied();
        let (mut gone, kept): (Vec<Home>, Vec<Home>) =
            homes.partition(|home| laser(home).is_some());
        gone.retain(|home| {
            laser(home).is_some_and(|now| now.dark_of_a_laser(&today.channels) != home.value)
        });
        let options = FixtureOptions {
            home: Homes::new(&kept),
            ..inside_travel(self.options, today)
        };
        let mode = today.clone();
        let now = Self {
            mode,
            options,
            ..self
        };
        (now, (from != to).then_some(travel), gone)
    }
}
