//! The room of the Visualizer (VISUALIZER-ROOM): its size, its walls and booths, and where each
//! fixture is. None of it changes a channel. The rules of a place are in `rig::room`.
//!
//! Lengths are in mm and angles in tenths of a degree. X goes to the right, Y up and Z to the
//! viewer. The floor is Y = 0. The show file has these forms.

use core::num::NonZeroU16;
use serde::{Deserialize, Serialize};

/// Where a fixture is: `at` is its mounting point, X, Y and Z. It turns there around Z first, then
/// around X, then around Y: `turn` has these angles as X, Y and Z.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Place {
    pub at: [i32; 3],
    pub turn: [i32; 3],
}

/// Where heads look in the room: all at the point `at`, or along the line from there to `to`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Look {
    pub at: [i32; 3],
    pub to: Option<[i32; 3]>,
}

impl Place {
    /// The least and the most of a coordinate, in mm.
    pub const LEAST: i32 = -100_000;
    pub const MOST: i32 = 100_000;
    /// The most of an angle, to each side: a half turn.
    pub const TURN: i32 = 1800;

    pub fn fits(&self) -> bool {
        self.at.into_iter().all(is_coordinate) && self.turn.into_iter().all(is_angle)
    }
}

pub fn is_coordinate(mm: i32) -> bool {
    (Place::LEAST..=Place::MOST).contains(&mm)
}

pub fn is_angle(angle: i32) -> bool {
    (-Place::TURN..=Place::TURN).contains(&angle)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum RoomAxis {
    X,
    Y,
    Z,
}

impl RoomAxis {
    /// `values`, which are X, Y and Z, with `value` for this axis.
    #[must_use]
    pub const fn set(self, values: [i32; 3], value: i32) -> [i32; 3] {
        let [x, y, z] = values;
        match self {
            Self::X => [value, y, z],
            Self::Y => [x, value, z],
            Self::Z => [x, y, value],
        }
    }

    /// The value of this axis in `values`, which are X, Y and Z.
    pub const fn of(self, values: [i32; 3]) -> i32 {
        let [x, y, z] = values;
        match self {
            Self::X => x,
            Self::Y => y,
            Self::Z => z,
        }
    }
}

/// What a hand does with the place of each selected fixture.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum PlaceAct {
    /// Each fixture gets `mm` as its coordinate `axis`.
    To {
        #[cfg_attr(feature = "ts", ts(inline))]
        axis: RoomAxis,
        mm: i32,
    },
    /// Each fixture moves by the same distance, in mm along X, Y and Z.
    By { by: [i32; 3] },
    /// Each fixture gets `angle` around `axis`, in tenths of a degree.
    AngleTo {
        #[cfg_attr(feature = "ts", ts(inline))]
        axis: RoomAxis,
        angle: i32,
    },
    /// Each fixture turns around its own mounting point. An angle goes on over the half turn: 5
    /// degrees more than 179 are -176.
    AngleBy {
        #[cfg_attr(feature = "ts", ts(inline))]
        axis: RoomAxis,
        angle: i32,
    },
    /// Each fixture hangs from the top of the room as it is now. X, Z and the angle around Y stay.
    Hang,
    /// Each fixture stands on the floor. X, Z and the angle around Y stay.
    Stand,
    /// Each fixture goes back to its place in the rows by group.
    BackToRow,
    /// The fixtures get the cells of a grid of `columns`, row by row in the order of selection. The
    /// grid is around the middle of their places of now, and each fixture keeps its angles. With
    /// `zigzag` each second row goes back, as the wire does.
    Grid {
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        columns: NonZeroU16,
        across: i32,
        down: i32,
        upright: bool,
        zigzag: bool,
    },
    /// The fixtures go to the surface `on`, and stop at its ends. With the point `at` they go there:
    /// those that come from a surface of the same direction keep their distances, and the first one
    /// is at `at`. All others go side by side to free places, and panels do not cover each other. A
    /// fixture that comes from another kind of surface turns, so its light goes away from `on`.
    On { on: Surface, at: Option<[i32; 3]> },
    /// Each fixture goes where its kind belongs: a moving head on a truss, a lamp on the floor, a
    /// panel on the back wall, a long strip and a hazer on the floor at the front.
    ByKind,
    /// The fixtures get the same distance between them along the surface that has all of them, from
    /// the first to the last one. Panels are spaced from edge to edge. With `full`, all fixtures of
    /// this sort that are on the surface go over its full length.
    SpaceEvenly { full: bool },
    /// The fixtures of the selected group get the cells of its grid, and a free cell stays empty.
    AsGroup(#[cfg_attr(feature = "ts", ts(inline))] Apart),
}

/// How far the cells of a grid are apart, in mm, and how it lies.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Apart {
    /// From one column to the next.
    pub across: i32,
    /// From one row to the next.
    pub down: i32,
    /// The columns go along X, and the rows down along Y with row 1 on top. Else the rows go along
    /// Z, with row 1 at the back.
    pub upright: bool,
}

/// What a hand changes of the room: one setting.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum RoomEdit {
    /// The side goes to this coordinate: X for left and right, Z for back and front. The other sides
    /// stay.
    Side {
        #[cfg_attr(feature = "ts", ts(inline))]
        side: RoomSide,
        to: i32,
    },
    Height(i32),
    /// From the left to the right side, and from the back to the front side. The middle stays.
    Width(i32),
    Depth(i32),
    /// The haze of the picture in percent.
    Haze(u8),
    /// A new wall or booth, in the middle of the room.
    Add(#[cfg_attr(feature = "ts", ts(inline))] ThingKind),
    /// Another place, angle or size of the wall or booth `thing`.
    Put {
        thing: u16,
        #[cfg_attr(feature = "ts", ts(inline))]
        to: ThingEdit,
    },
    Remove {
        thing: u16,
    },
    /// A new truss in front of the last one, and as high as it.
    AddTruss,
    /// Another height or distance of the truss `truss`. The fixtures that hang on it go with it.
    PutTruss {
        truss: u16,
        #[cfg_attr(feature = "ts", ts(inline))]
        to: TrussEdit,
    },
    /// The fixtures that hang on the truss have no place of their own any more.
    RemoveTruss {
        truss: u16,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum RoomSide {
    Left,
    Right,
    Back,
    Front,
}

/// The setting of a wall or a booth that changes, as [`Thing`] has it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ThingEdit {
    At([i32; 2]),
    Turn(i32),
    Size([i32; 3]),
}

/// A truss from the left to the right side of the room. A fixture hangs on it when its mounting
/// point has this height and this Z.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Truss {
    /// Its number, from 1.
    pub truss: u16,
    pub height: i32,
    pub z: i32,
}

impl Truss {
    /// The least height of a truss, in mm.
    pub const LEAST: i32 = 500;

    pub fn fits(&self) -> bool {
        self.truss > 0 && is_coordinate(self.height) && is_coordinate(self.z)
    }

    pub const fn holds(&self, place: &Place) -> bool {
        let [_, y, z] = place.at;
        y == self.height && z == self.z
    }
}

/// What carries a fixture. A truss has its number.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Surface {
    Truss(u16),
    Floor,
    Left,
    Right,
    Back,
}

/// The setting of a truss that changes. A value outside the room goes to the side of the room.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum TrussEdit {
    Height(i32),
    Z(i32),
}

/// The room without its trusses, walls and booths.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Room {
    /// `None` while the room has its start size, which follows the patch.
    pub size: Option<RoomSize>,
    /// The haze of the picture in percent. It is no channel of a hazer.
    pub haze: u8,
}

impl Room {
    pub const HAZE_MOST: u8 = 100;
    /// The least and the most from one side of the room to the other, and of its height, in mm.
    pub const SIDE_LEAST: i32 = 1000;
    pub const SIDE_MOST: i32 = 100_000;
    /// The most walls and booths.
    pub const THINGS: usize = 16;

    pub fn fits(&self) -> bool {
        self.haze <= Self::HAZE_MOST && self.size.is_none_or(|size| size.fits())
    }
}

/// The left, the right, the back and the front side of the room, and its height.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct RoomSize {
    pub sides: [i32; 4],
    pub height: i32,
}

impl RoomSize {
    /// The size with `side` at the coordinate `to`.
    #[must_use]
    pub const fn with_side(self, side: RoomSide, to: i32) -> Self {
        let [left, right, back, front] = self.sides;
        let sides = match side {
            RoomSide::Left => [to, right, back, front],
            RoomSide::Right => [left, to, back, front],
            RoomSide::Back => [left, right, to, front],
            RoomSide::Front => [left, right, back, to],
        };
        Self { sides, ..self }
    }

    pub fn fits(self) -> bool {
        let [left, right, back, front] = self.sides;
        // The coordinates come first, so no difference of 2 sides is too large for its type.
        self.sides.into_iter().all(is_coordinate)
            && [right - left, front - back, self.height]
                .into_iter()
                .all(|length| (Room::SIDE_LEAST..=Room::SIDE_MOST).contains(&length))
    }
}

/// A wall or a booth: a box on the floor.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Thing {
    /// Its number, from 1.
    pub thing: u16,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub kind: ThingKind,
    /// The X and the Z of its middle.
    pub at: [i32; 2],
    /// Its angle around the upright axis.
    pub turn: i32,
    /// Its width, its height and its depth.
    pub size: [i32; 3],
}

impl Thing {
    /// The least and the most of a width, a height or a depth, in mm.
    pub const LEAST: i32 = 10;
    pub const MOST: i32 = 100_000;

    pub fn fits(&self) -> bool {
        self.thing > 0
            && self.at.into_iter().all(is_coordinate)
            && is_angle(self.turn)
            && self.size_fits()
    }

    pub fn size_fits(&self) -> bool {
        (self.size.into_iter()).all(|length| (Self::LEAST..=Self::MOST).contains(&length))
    }

    /// This wall or booth with the one setting of `edit`.
    #[must_use]
    pub const fn with(self, edit: ThingEdit) -> Self {
        match edit {
            ThingEdit::At(at) => Self { at, ..self },
            ThingEdit::Turn(turn) => Self { turn, ..self },
            ThingEdit::Size(size) => Self { size, ..self },
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ThingKind {
    Wall,
    Booth,
}

impl ThingKind {
    /// The width, the height and the depth of a new one, in mm.
    pub const fn size(self) -> [i32; 3] {
        match self {
            Self::Wall => [4000, 2600, 100],
            Self::Booth => [1800, 1100, 700],
        }
    }
}

/// The real form of an LED strip or of a panel (STRIPS). The channels of a segment are in the mode of
/// the fixture, and the length of one segment is a calculation.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Strip {
    /// The segments of one row. All rows together have at most [`Self::SEGMENTS`].
    pub segments: u16,
    pub rows: u16,
    /// The length and the width of one row, in mm.
    pub length: i32,
    pub width: i32,
    /// From one row to the next, in mm.
    pub row_spacing: i32,
    /// Where the first segment is.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub start: StripStart,
    /// Each second row goes back.
    pub zigzag: bool,
}

impl Strip {
    /// The most segments in all rows together: a guard, because the window draws each one.
    pub const SEGMENTS: u32 = 65_535;
    /// The segments of all rows.
    pub const fn cells(&self) -> u32 {
        self.segments as u32 * self.rows as u32
    }

    /// The shortest and the longest row, in mm. The width of a row has the same limits.
    pub const LEAST: i32 = 1;
    pub const MOST: i32 = Room::SIDE_MOST;

    pub fn fits(&self) -> bool {
        self.segments > 0
            && self.rows > 0
            && self.cells() <= Self::SEGMENTS
            && (Self::LEAST..=Self::MOST).contains(&self.length)
            && (Self::LEAST..=Self::MOST).contains(&self.width)
            && (0..=Self::MOST).contains(&self.row_spacing)
    }
}

/// What a hand does with the form of each selected strip and panel.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum StripAct {
    /// Each row gets this length, in mm.
    Length(i32),
    /// Each segment gets this length, in micrometres, so a row gets the length of all its segments in
    /// whole mm.
    SegmentLength(i32),
    /// Each row gets this number of segments and keeps its length.
    Segments(u16),
    Rows(u16),
    /// Each row gets this width, in mm.
    Width(i32),
    /// From one row to the next, in mm. With less than the width, the rows touch.
    RowSpacing(i32),
    /// All rows together get this height, in mm: the width of a row and the way to the next one
    /// change by the same part.
    Height(i32),
    /// Where the first segment is.
    Start(#[cfg_attr(feature = "ts", ts(inline))] StripStart),
    /// Each second row goes back.
    Zigzag(bool),
    /// The general form: the operator gave it none.
    General,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum StripStart {
    Left,
    Right,
}
