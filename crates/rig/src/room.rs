//! Where each fixture is in the room of the Visualizer (VISUALIZER-ROOM). A calculation: the start
//! place of a fixture comes from the patch and its groups, and the operator gives it a place of its
//! own. No part of it is in [`Patch`], so an edit of the room is no change of the patch.
//!
//! | Event | Start place | Own place |
//! |---|---|---|
//! | [`Venue::placed`] | own, also when it is equal | the new value |
//! | Back to row | | the start place |
//! | a new address, name, type or mode | the same rule | stays |
//! | another fixture or a group changes | calculated again | stays |
//! | the fixture goes ([`Venue::kept_on`]) | | goes |
//! | another size of the room | calculated again | goes with its surface, and stays in the room |
//!
//! What carries a fixture is a calculation from its place: a truss, the floor, or a wall that has
//! its mounting point.
//!
//! | Event | Start form of a strip or a panel | Own form |
//! |---|---|---|
//! | [`Venue::shaped`] | own, also when it is equal | 1 other value |
//! | a new address, name, place, group or room | the same | stays |
//! | another type or mode | calculated again | stays, and shows only with pixels |
//! | [`StripAct::General`] | the same | the start form |
//! | the fixture goes ([`Venue::kept_on`]) | | goes |
//!
//! | Event | Start size | Own size |
//! |---|---|---|
//! | [`RoomEdit::Side`], `Height`, `Width`, `Depth` | own: the size of now with the 1 change | 1 other value |
//! | another edit, or [`Venue::placed`] | stays the start size | stays |
//! | a fixture or a group changes | calculated again | stays |
//! | an edit of a truss, or [`PlaceAct::On`] | own: the size of now | stays |

mod aim;
mod arrange;
mod surface;

use crate::stage::{Body, Form};
use crate::{GroupValue, Patch};
pub use aim::Aimed;
use aim::Axis;
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::string::String;
use alloc::vec;
use alloc::vec::Vec;
pub use arrange::Sort;
use engine_core::room::{
    Apart, Place, PlaceAct, Room, RoomAxis, RoomEdit, RoomSize, Strip, StripAct, StripStart,
    Surface, Thing, ThingKind, Truss, TrussEdit, is_angle, is_coordinate,
};
use engine_core::{GridCell, Member, Patched, Refusal};
use serde::Serialize;
use show::{How, trim_list, trim_map};
use surface::{Point, Size, Walls};

/// From one fixture of a line to the next, in mm.
const FIXTURE: i32 = 1200;
/// The most fixtures of a line: the row goes on in a new line behind it.
const LINE: usize = 24;
/// From one line to the next, in mm. All lines are at most [`LINES`] deep, so many lines are nearer.
const LINE_APART: i32 = 2500;
const LINES: i32 = 90_000;
/// The lamps that do not move start with their light to the viewer, 30 degrees from the vertical.
const LEAN: i32 = 300;
/// The least free floor around the start places, and the start height of the room, in mm.
const MARGIN: i32 = 1600;
const HEIGHT: i32 = 4000;
const METRE: i32 = 1000;
/// The first truss is at this percent of the height of the room.
const TRUSS_HEIGHT: i32 = 85;
/// From one truss to a new one, from the last truss to the front side, and the least between 2
/// trusses, in mm.
const TRUSS_APART: i32 = 1500;
const TRUSS_FRONT: i32 = 300;
const TRUSS_NEAR: i32 = 100;
/// The start form of a strip or a panel: its longer side, and the least of its shorter one, in mm.
const PANEL: u32 = 1000;
const PANEL_LEAST: u32 = 120;
/// From the middle of a group with no fixture to its first and to its last head, in mm.
const HALF_GROUP: i32 = 825;
const AXES: [RoomAxis; 3] = [RoomAxis::X, RoomAxis::Y, RoomAxis::Z];

/// What the operator made of the room, as the show file keeps it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Venue {
    room: Room,
    things: Vec<Thing>,
    trusses: Vec<Truss>,
    /// The fixtures with a place of their own, by number. The patch has each of them.
    places: BTreeMap<u16, Place>,
    /// The form of each strip that the operator gave one, by the number of its fixture.
    strips: BTreeMap<u16, Strip>,
}

/// What the desk calculates of the room for each patch.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Shown {
    pub size: RoomSize,
    pub rows: Vec<Row>,
    /// The place of each fixture, by number.
    pub places: Vec<Placed>,
    /// The form of each strip and panel, by number.
    pub shapes: Vec<Shape>,
    pub stand_ins: Vec<StandIn>,
}

/// The place of the head that stands for the fixtures of a group while the group has none, so the
/// operator can aim the group before he patches it. No part of the show: a calculation from the room.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct StandIn {
    /// The id of the group.
    pub group: u32,
    pub at: [i32; 3],
    pub turn: [i32; 3],
}

/// The fixtures of one row: those of a group, in the order of the group. The last row has the
/// fixtures that are in no group. A fixture is in the row of the first group that has it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Row {
    pub group: Option<String>,
    pub fixtures: Vec<u16>,
}

/// The place of one fixture: `own` when the operator gave it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Placed {
    pub fixture: u16,
    pub at: [i32; 3],
    pub turn: [i32; 3],
    pub own: bool,
    /// What carries it. `None`: it is in the air.
    pub on: Option<Surface>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub sort: Sort,
}

/// A fixture in the room of now.
struct Item {
    fixture: u16,
    place: Place,
    own: bool,
    /// What carries it, when it has a place of its own.
    on: Option<Surface>,
    /// The size of a panel.
    panel: Option<Size>,
    leans: bool,
    sort: Sort,
    /// How far it pans and tilts.
    axes: [Axis; 2],
}

/// The form of one strip or panel: `own` when the operator gave it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Shape {
    pub fixture: u16,
    pub own: bool,
    #[serde(flatten)]
    pub strip: Strip,
    /// The length of one segment, in micrometres.
    pub segment_length: i32,
    /// From the top of one row to the top of the next, in mm. It is the row spacing, or the width of a
    /// row when that is more: rows do not overlap.
    pub row_step: i32,
    /// The head of each segment, row by row from the top left, and `None` for a segment that no head
    /// lights. No order: segment n shows head n, and each segment has a head.
    pub order: Option<Vec<Option<u16>>>,
    /// The heads that have no segment.
    pub unused: u16,
    /// The segments that have no head.
    pub unpatched: u16,
}

impl Venue {
    /// The room of a new show: 8 m wide, 6 m deep and 4 m high, with 1 truss that is 3.4 m high and
    /// 2 m from the back wall.
    pub fn of_a_new_show() -> Self {
        let size = RoomSize {
            sides: [-4000, 4000, -3000, 3000],
            height: HEIGHT,
        };
        let truss = Truss {
            truss: 1,
            height: 3400,
            z: -1000,
        };
        Self {
            trusses: alloc::vec![truss],
            ..Self::default().with_size(size)
        }
    }

    /// The room of a show file. `NotPatched` for a place or a strip of a fixture that `patch` does
    /// not have.
    pub fn restored(
        room: Room,
        things: Vec<Thing>,
        trusses: Vec<Truss>,
        places: BTreeMap<u16, Place>,
        strips: BTreeMap<u16, Strip>,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        for &fixture in places.keys().chain(strips.keys()) {
            patch.member(Member::Fixture { fixture })?;
        }
        Ok(Self::version(room, things, trusses, places, strips))
    }

    /// A version of a step from the show file: a place can be of a fixture that is gone.
    pub const fn version(
        room: Room,
        things: Vec<Thing>,
        trusses: Vec<Truss>,
        places: BTreeMap<u16, Place>,
        strips: BTreeMap<u16, Strip>,
    ) -> Self {
        Self {
            room,
            things,
            trusses,
            places,
            strips,
        }
    }

    pub const fn room(&self) -> Room {
        self.room
    }

    pub fn things(&self) -> &[Thing] {
        &self.things
    }

    pub fn trusses(&self) -> &[Truss] {
        &self.trusses
    }

    pub fn places(&self) -> impl Iterator<Item = (u16, Place)> + '_ {
        (self.places.iter()).map(|(fixture, place)| (*fixture, *place))
    }

    pub fn strips(&self) -> impl Iterator<Item = (u16, Strip)> + '_ {
        (self.strips.iter()).map(|(fixture, strip)| (*fixture, *strip))
    }

    /// The room after `act` on the place of each fixture of `members`. A member that is a light
    /// means its fixture.
    pub fn placed(
        &self,
        members: &[Member],
        act: PlaceAct,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        let starts = starts(patch, &rows(patch));
        let now = self.now(members, &starts, patch)?;
        let each = |place: &dyn Fn(Place) -> Result<Place, Refusal>| {
            (now.iter())
                .map(|&(fixture, now)| Ok((fixture, place(now)?)))
                .collect::<Result<Vec<_>, Refusal>>()
        };
        let next = match act {
            PlaceAct::To { axis, mm } => each(&|Place { at, turn }| {
                let at = axis.set(at, mm);
                fitting(Place { at, turn })
            }),
            PlaceAct::By { by } => each(&|Place { at, turn }| {
                let [x, y, z] = AXES.map(|axis| i64::from(axis.of(at)) + i64::from(axis.of(by)));
                fitting(Place {
                    at: [coordinate(x)?, coordinate(y)?, coordinate(z)?],
                    turn,
                })
            }),
            PlaceAct::AngleTo { axis, angle } => each(&|Place { at, turn }| {
                let turn = axis.set(turn, angle);
                fitting(Place { at, turn })
            }),
            PlaceAct::AngleBy { axis, angle } => each(&|Place { at, turn }| {
                let turn = axis.set(turn, turned(axis.of(turn), angle));
                fitting(Place { at, turn })
            }),
            PlaceAct::Hang => {
                let height = self.size(&starts).height;
                each(&|Place { at, turn }| {
                    Ok(Place {
                        at: [at[0], height, at[2]],
                        turn: [0, turn[1], Place::TURN],
                    })
                })
            }
            PlaceAct::Stand => each(&|Place { at, turn }| {
                Ok(Place {
                    at: [at[0], 0, at[2]],
                    turn: [0, turn[1], 0],
                })
            }),
            PlaceAct::BackToRow => {
                let mut next = self.clone();
                for (fixture, _) in &now {
                    next.places.remove(fixture);
                }
                return Ok(next);
            }
            PlaceAct::Grid {
                columns,
                across,
                down,
                upright,
                zigzag,
            } => {
                let columns = usize::from(columns.get());
                // A grid with more columns than fixtures is only as wide as its fixtures.
                let wide = columns.min(now.len());
                let cell = |at: usize| {
                    let (row, column) = (at / columns, at % columns);
                    let back = zigzag && row % 2 == 1;
                    [if back { wide - 1 - column } else { column }, row]
                };
                let cells: Vec<_> = (0..now.len()).map(cell).collect();
                let apart = Apart {
                    across,
                    down,
                    upright,
                };
                in_cells(&now, &cells, apart)
            }
            PlaceAct::On { on, at } => return self.placed_on(members, on, at, patch),
            PlaceAct::ByKind => return self.placed_by_kind(members, patch),
            PlaceAct::SpaceEvenly { full } => return self.spaced(members, full, patch),
            PlaceAct::AsGroup(_) => Err(Refusal::NoGroupSelected),
        }?;
        Ok(self.with(next))
    }

    /// The room with the fixtures of `members` on the surface `on` ([`PlaceAct::On`]).
    fn placed_on(
        &self,
        members: &[Member],
        on: Surface,
        at: Option<Point>,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        let starts = starts(patch, &rows(patch));
        let walls = self.walls(self.size(&starts));
        if !walls.has(on) {
            return Err(Refusal::NoSuchTruss);
        }
        let items = self.items(walls, &starts, patch);
        let chosen = chosen(&items, members, patch)?;
        if at.is_none() && chosen.iter().all(|item| item.on == Some(on)) {
            return Ok(self.clone());
        }
        let point = at.unwrap_or_else(|| middle_for(on, &chosen, walls.size));
        let is_chosen = |item: &Item| chosen.iter().any(|each| each.fixture == item.fixture);
        let taken = taken(items.iter().filter(|item| !is_chosen(item)));
        let points = landing(walls, on, point, &chosen, &taken, at.is_some());
        let next = (chosen.iter().zip(points))
            .map(|(item, at)| (item.fixture, item.put_on(on, at)))
            .collect();
        Ok(self.with_size(walls.size).with(next))
    }

    /// The room with each fixture of `members` where its kind belongs ([`PlaceAct::ByKind`]).
    fn placed_by_kind(&self, members: &[Member], patch: &Patch) -> Result<Self, Refusal> {
        let starts = starts(patch, &rows(patch));
        let walls = self.walls(self.size(&starts));
        let items = self.items(walls, &starts, patch);
        let chosen = chosen(&items, members, patch)?;
        let sorts: Vec<_> = (chosen.iter())
            .map(|item| (item.sort, item.panel.unwrap_or_default()))
            .collect();
        let is_chosen = |item: &Item| chosen.iter().any(|each| each.fixture == item.fixture);
        let taken = taken(items.iter().filter(|item| !is_chosen(item)));
        let places = arrange::arrange(walls, &sorts, &taken);
        let next = (chosen.iter().zip(places))
            .map(|(item, (on, at))| (item.fixture, item.put_on(on, at)))
            .collect();
        Ok(self.with_size(walls.size).with(next))
    }

    /// The room with the same distance between the fixtures of `members`
    /// ([`PlaceAct::SpaceEvenly`]).
    fn spaced(&self, members: &[Member], full: bool, patch: &Patch) -> Result<Self, Refusal> {
        let starts = starts(patch, &rows(patch));
        let walls = self.walls(self.size(&starts));
        let items = self.items(walls, &starts, patch);
        let mut chosen = chosen(&items, members, patch)?;
        let first = chosen.first().ok_or(Refusal::NothingToSpace)?;
        let on = first.on.ok_or(Refusal::NothingToSpace)?;
        let is_like =
            |item: &Item| item.on == Some(on) && item.panel.is_some() == first.panel.is_some();
        let least = if full || first.panel.is_some() { 2 } else { 3 };
        if full {
            chosen = items.iter().filter(|item| is_like(item)).collect();
        }
        if chosen.len() < least || !chosen.iter().all(|item| is_like(item)) {
            return Err(Refusal::NothingToSpace);
        }
        let points: Vec<_> = (chosen.iter())
            .map(|item| (item.place.at, item.panel))
            .collect();
        let points = arrange::evenly(walls, on, &points, full);
        let next = (chosen.iter().zip(points))
            .map(|(item, at)| (item.fixture, item.put_on(on, at)))
            .collect();
        Ok(self.with_size(walls.size).with(next))
    }

    /// The pan and the tilt with which each moving head of `members` looks at the point `at`, or at its
    /// place on the line from `at` to `to`. The head must have a place of its own. Each other fixture
    /// is left out.
    pub fn aims(
        &self,
        members: &[Member],
        at: Point,
        to: Option<Point>,
        patch: &Patch,
    ) -> Result<Vec<(u16, Aimed)>, Refusal> {
        let starts = starts(patch, &rows(patch));
        let items = self.items(self.walls(self.size(&starts)), &starts, patch);
        let heads: Vec<&Item> = (chosen(&items, members, patch)?.into_iter())
            .filter(|item| item.own && item.sort == Sort::Head)
            .collect();
        let places: Vec<Point> = heads.iter().map(|item| item.place.at).collect();
        let points = match to {
            Some(to) => aim::fan(&places, at, to),
            None => places.iter().map(|_| at).collect(),
        };
        Ok((heads.iter().zip(points))
            .map(|(item, point)| (item.fixture, aim::aim(item.place, item.axes, point)))
            .collect())
    }

    /// The head of each group with no fixture: on the trusses, and with no truss on the floor, where the
    /// fixtures leave room.
    fn stand_ins(&self, walls: Walls, items: &[Item], patch: &Patch) -> Vec<StandIn> {
        let groups = patch.groups();
        let empty: Vec<u32> = (groups.iter())
            .filter(|group| group.members.is_empty())
            .map(|group| group.id)
            .collect();
        let sorts = vec![(Sort::Head, Size::default()); empty.len()];
        let places = arrange::arrange(walls, &sorts, &taken(items.iter()));
        (empty.into_iter().zip(places))
            .map(|(group, (on, at))| StandIn {
                group,
                at,
                turn: surface::turn_on(on, false, false),
            })
            .collect()
    }

    /// The pan and the tilt, over [`GroupValue::TRAVEL`], with which the group `group` with no fixture
    /// looks at the point `at`. With `to`, those of its first and of its last head, which look at the 2
    /// ends of the line from `at` to `to`.
    pub fn aims_of_group(
        &self,
        group: &str,
        at: Point,
        to: Option<Point>,
        patch: &Patch,
    ) -> Result<Vec<Aimed>, Refusal> {
        let groups = patch.groups();
        let id = (groups.iter().find(|each| each.name == group))
            .ok_or(Refusal::NoSuchGroup)?
            .id;
        let starts = starts(patch, &rows(patch));
        let walls = self.walls(self.size(&starts));
        let items = self.items(walls, &starts, patch);
        let Some(StandIn {
            at: middle, turn, ..
        }) = (self.stand_ins(walls, &items, patch))
            .into_iter()
            .find(|each| each.group == id)
        else {
            return Ok(Vec::new());
        };
        let (pan, tilt) = GroupValue::TRAVEL;
        let axes = [Axis::of(pan, None), Axis::of(tilt, None)];
        let look = |(from, point)| aim::aim(Place { at: from, turn }, axes, point);
        let Some(to) = to else {
            return Ok(vec![look((middle, at))]);
        };
        let [x, y, z] = middle;
        let ends = [x - HALF_GROUP, x + HALF_GROUP].map(|x| [x, y, z]);
        let points = aim::fan(&ends, at, to);
        Ok(ends.into_iter().zip(points).map(look).collect())
    }

    /// The room with the fixtures of `group` in the cells of its grid, around the middle of their
    /// places of now. A fixture whose lights have a cell each takes the cell of its first member.
    pub fn placed_as_group(
        &self,
        group: &str,
        apart: Apart,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        let groups = patch.groups();
        let group = (groups.iter())
            .find(|each| each.name == group)
            .ok_or(Refusal::NoSuchGroup)?;
        let mut fixtures = BTreeSet::new();
        let mut first = Vec::new();
        let patched = patch.fixtures();
        for (&member, &GridCell(column, row)) in group.members.iter().zip(group.grid.cells) {
            if fixtures.insert(fixture_of(member, &patched).ok_or(Refusal::NoSuchLight)?) {
                first.push((member, [column, row].map(|at| usize::from(at) - 1)));
            }
        }
        let (members, cells): (Vec<_>, Vec<_>) = first.into_iter().unzip();
        let now = self.now(&members, &starts(patch, &rows(patch)), patch)?;
        Ok(self.with(in_cells(&now, &cells, apart)?))
    }

    /// The room after `edit`: 1 setting is other. An edit of a truss moves the fixtures that hang on
    /// it, and another size of the room moves those that would be outside or beside their wall.
    pub fn edited(&self, edit: RoomEdit, patch: &Patch) -> Result<Self, Refusal> {
        let mut next = self.clone();
        match edit {
            RoomEdit::Side { side, to } => {
                let size = self.size(&starts(patch, &rows(patch)));
                return self.resized(size, size.with_side(side, to), patch);
            }
            RoomEdit::Height(height) => {
                let size = self.size(&starts(patch, &rows(patch)));
                return self.resized(size, RoomSize { height, ..size }, patch);
            }
            RoomEdit::Width(width) => {
                let size = self.size(&starts(patch, &rows(patch)));
                let [left, right, back, front] = size.sides;
                let [left, right] = around(left, right, width);
                let sides = [left, right, back, front];
                return self.resized(size, RoomSize { sides, ..size }, patch);
            }
            RoomEdit::Depth(depth) => {
                let size = self.size(&starts(patch, &rows(patch)));
                let [left, right, back, front] = size.sides;
                let [back, front] = around(back, front, depth);
                let sides = [left, right, back, front];
                return self.resized(size, RoomSize { sides, ..size }, patch);
            }
            RoomEdit::Haze(haze) => {
                if haze > Room::HAZE_MOST {
                    let most = Room::HAZE_MOST;
                    return Err(Refusal::TooMuchHaze { most });
                }
                next.room.haze = haze;
            }
            RoomEdit::Add(kind) => next.things.push(self.new_thing(kind, patch)?),
            RoomEdit::Put { thing, to } => {
                let thing = next.thing(thing)?;
                *thing = fitting_thing(thing.with(to))?;
            }
            RoomEdit::Remove { thing } => {
                let number = next.thing(thing)?.thing;
                next.things.retain(|each| each.thing != number);
            }
            RoomEdit::AddTruss => {
                let size = self.size(&starts(patch, &rows(patch)));
                next.room.size = Some(size);
                next.trusses.push(self.new_truss(size)?);
            }
            RoomEdit::PutTruss { truss, to } => {
                let size = self.size(&starts(patch, &rows(patch)));
                next.room.size = Some(size);
                let truss = next.truss(truss)?;
                let was = *truss;
                *truss = truss_in(size, was, to);
                let Truss { height, z, .. } = *truss;
                for place in next.places.values_mut().filter(|place| was.holds(place)) {
                    place.at = [place.at[0], height, z];
                }
            }
            RoomEdit::RemoveTruss { truss } => {
                let truss = *next.truss(truss)?;
                next.trusses.retain(|each| each.truss != truss.truss);
                next.places.retain(|_, place| !truss.holds(place));
            }
        }
        Ok(next)
    }

    /// The room of the size `to` in place of `from`. Each truss stays inside, and each fixture stays
    /// inside and on its surface.
    fn resized(&self, from: RoomSize, to: RoomSize, patch: &Patch) -> Result<Self, Refusal> {
        let to = fitting_size(to)?;
        let was = self.walls(from);
        let mut next = self.with_size(to);
        for truss in &mut next.trusses {
            *truss = truss_in(to, *truss, TrussEdit::Height(truss.height));
            *truss = truss_in(to, *truss, TrussEdit::Z(truss.z));
        }
        let bodies = patch.bodies();
        let now = Walls {
            size: to,
            trusses: &next.trusses,
        };
        for (fixture, place) in &mut next.places {
            let body = bodies.iter().find(|body| body.fixture == *fixture);
            let panel = body.and_then(|body| self.panel(body)).unwrap_or([0, 0]);
            place.at = match was.at(place.at) {
                Some(on) => now.stick(on, place.at, panel),
                None => now.inside(place.at),
            };
        }
        Ok(next)
    }

    /// The room of now, with the size as its own: a wall or a truss that carries a fixture stays
    /// where it is when the patch changes.
    fn with_size(&self, size: RoomSize) -> Self {
        let mut next = self.clone();
        next.room.size = Some(size);
        next
    }

    fn walls(&self, size: RoomSize) -> Walls<'_> {
        Walls {
            size,
            trusses: &self.trusses,
        }
    }

    /// The form of a panel, or of a strip that the operator gave one. `None` for a lamp.
    fn panel_form(&self, body: &Body) -> Option<Strip> {
        let own = self.strips.get(&body.fixture).copied();
        own.or_else(|| start_strip(body).filter(|_| body.form == Form::Panel))
    }

    /// The size of a panel. `None` for a lamp.
    fn panel(&self, body: &Body) -> Option<Size> {
        let strip = self.panel_form(body)?;
        let rows = i32::from(strip.rows) - 1;
        let step = strip.row_spacing.max(strip.width);
        Some([
            strip.length,
            rows.saturating_mul(step).saturating_add(strip.width),
        ])
    }

    /// Each fixture of `patch` in the room.
    fn items(&self, walls: Walls, starts: &BTreeMap<u16, Place>, patch: &Patch) -> Vec<Item> {
        (patch.bodies().iter().zip(patch.fixtures()))
            .filter_map(|(body, each)| {
                let own = self.places.get(&body.fixture);
                let place = *own.or_else(|| starts.get(&body.fixture))?;
                Some(Item {
                    fixture: body.fixture,
                    place,
                    own: own.is_some(),
                    on: own.and_then(|place| walls.at(place.at)),
                    panel: self.panel(body),
                    leans: matches!(body.form, Form::Bar | Form::Lamp),
                    sort: sort_of(body, self.panel_form(body)),
                    axes: [
                        Axis::of(body.travel.0, each.options.pan),
                        Axis::of(body.travel.1, each.options.tilt),
                    ],
                })
            })
            .collect()
    }

    /// A truss in front of the last one, and as high as it. It is at a free place, so no 2 trusses
    /// are the same.
    fn new_truss(&self, size: RoomSize) -> Result<Truss, Refusal> {
        let truss =
            next_number(self.trusses.iter().map(|each| each.truss)).ok_or(Refusal::NoSuchTruss)?;
        let [_, _, back, front] = size.sides;
        let (height, first) = match self.trusses.last() {
            Some(last) => (
                last.height,
                (last.z + TRUSS_APART).min(front - TRUSS_FRONT).max(back),
            ),
            None => (size.height * TRUSS_HEIGHT / 100, i32::midpoint(back, front)),
        };
        let taken = |z: i32| (self.trusses.iter()).any(|each| (each.height, each.z) == (height, z));
        let z = (back..=first)
            .rev()
            .step_by(TRUSS_NEAR as usize)
            .find(|&z| !taken(z))
            .unwrap_or(first);
        Ok(Truss { truss, height, z })
    }

    fn truss(&mut self, number: u16) -> Result<&mut Truss, Refusal> {
        (self.trusses.iter_mut())
            .find(|each| each.truss == number)
            .ok_or(Refusal::NoSuchTruss)
    }

    /// A wall or a booth in the middle of the room, with the number after the highest one.
    fn new_thing(&self, kind: ThingKind, patch: &Patch) -> Result<Thing, Refusal> {
        let full = Refusal::TooManyThings {
            most: u16::try_from(Room::THINGS).unwrap_or(u16::MAX),
        };
        if self.things.len() >= Room::THINGS {
            return Err(full);
        }
        let thing = next_number(self.things.iter().map(|each| each.thing)).ok_or(full)?;
        let [left, right, back, front] = self.size(&starts(patch, &rows(patch))).sides;
        Ok(Thing {
            thing,
            kind,
            at: [i32::midpoint(left, right), i32::midpoint(back, front)],
            turn: 0,
            size: kind.size(),
        })
    }

    /// The wall or the booth `number`.
    fn thing(&mut self, number: u16) -> Result<&mut Thing, Refusal> {
        (self.things.iter_mut())
            .find(|each| each.thing == number)
            .ok_or(Refusal::NoSuchThing)
    }

    /// Each fixture of `members` once, in their order, with its place. `starts` has the start
    /// places.
    fn now(
        &self,
        members: &[Member],
        starts: &BTreeMap<u16, Place>,
        patch: &Patch,
    ) -> Result<Vec<(u16, Place)>, Refusal> {
        (fixtures_of(members, patch)?.into_iter())
            .map(|fixture| {
                let place = self.places.get(&fixture).or_else(|| starts.get(&fixture));
                Ok((fixture, *place.ok_or(Refusal::NotPatched)?))
            })
            .collect()
    }

    /// The room after `act` on the form of each strip and panel of `members`. Each other fixture of
    /// `members` stays as it is.
    pub fn shaped(
        &self,
        members: &[Member],
        act: StripAct,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        let bodies = patch.bodies();
        let mut next = self.clone();
        let mut shaped = false;
        for fixture in fixtures_of(members, patch)? {
            let body =
                (bodies.iter().find(|body| body.fixture == fixture)).ok_or(Refusal::NotPatched)?;
            let Some(start) = start_strip(body) else {
                continue;
            };
            let now = self.strips.get(&fixture).copied().unwrap_or(start);
            match reshaped(now, act)? {
                Some(strip) => next.strips.insert(fixture, strip),
                None => next.strips.remove(&fixture),
            };
            shaped = true;
        }
        shaped.then_some(next).ok_or(Refusal::NoPixels)
    }

    /// The room in which each fixture of `places` has its place as its own.
    fn with(&self, places: Vec<(u16, Place)>) -> Self {
        let mut next = self.clone();
        next.places.extend(places);
        next
    }

    /// The size that the operator gave the room, else its start size.
    fn size(&self, starts: &BTreeMap<u16, Place>) -> RoomSize {
        self.room.size.unwrap_or_else(|| start_size(starts))
    }

    /// The room without the places and the strips of the fixtures that `patch` does not have.
    #[must_use]
    pub fn kept_on(&self, patch: &Patch) -> Self {
        let mut next = self.clone();
        let has = |fixture| patch.member(Member::Fixture { fixture }).is_ok();
        next.places.retain(|&fixture, _| has(fixture));
        next.strips.retain(|&fixture, _| has(fixture));
        next
    }

    /// Takes all out that both versions of a step have.
    pub fn trim(was: &mut Self, after: &mut Self) {
        trim_list(&mut was.things, &mut after.things, |thing| thing.thing);
        trim_list(&mut was.trusses, &mut after.trusses, |truss| truss.truss);
        trim_map(&mut was.places, &mut after.places);
        trim_map(&mut was.strips, &mut after.strips);
    }

    /// The memory of the room.
    pub fn bytes(&self) -> usize {
        let places = self.places.len() * size_of::<Place>();
        let strips = self.strips.len() * size_of::<Strip>();
        size_of_val(&*self.things) + size_of_val(&*self.trusses) + places + strips
    }

    /// The room of 4 versions, as `how` says.
    #[must_use]
    pub fn merge(how: How, of: [&Self; 4]) -> Self {
        Self {
            room: how.one(of.map(|venue| &venue.room)),
            things: how.list(
                of.map(|venue| &*venue.things),
                |thing| thing.thing,
                How::one,
            ),
            trusses: how.list(
                of.map(|venue| &*venue.trusses),
                |truss| truss.truss,
                How::one,
            ),
            places: how.map(of.map(|venue| &venue.places), How::one),
            strips: how.map(of.map(|venue| &venue.strips), How::one),
        }
    }

    /// The size of the room, the rows, the place of each fixture of `patch` and the form of each strip
    /// and panel.
    pub fn shown(&self, patch: &Patch) -> Shown {
        let rows = rows(patch);
        let starts = starts(patch, &rows);
        let walls = self.walls(self.size(&starts));
        let sorts: BTreeMap<u16, Sort> = (patch.bodies().iter())
            .map(|body| (body.fixture, sort_of(body, self.panel_form(body))))
            .collect();
        let places = (starts.iter())
            .map(|(fixture, start)| {
                let own = self.places.get(fixture);
                let Place { at, turn } = *own.unwrap_or(start);
                Placed {
                    fixture: *fixture,
                    at,
                    turn,
                    own: own.is_some(),
                    on: walls.at(at),
                    sort: sorts.get(fixture).copied().unwrap_or(Sort::Lamp),
                }
            })
            .collect();
        let stand_ins = self.stand_ins(walls, &self.items(walls, &starts, patch), patch);
        let shapes = (patch.bodies().iter())
            .filter_map(|body| {
                let start = start_strip(body)?;
                let own = self.strips.get(&body.fixture);
                Some(shape(body, *own.unwrap_or(&start), own.is_some()))
            })
            .collect();
        Shown {
            size: walls.size,
            rows,
            places,
            shapes,
            stand_ins,
        }
    }
}

/// The number after the highest one of `used`. A show file can have the highest number of all: then
/// it is the first free one.
fn next_number(used: impl Iterator<Item = u16>) -> Option<u16> {
    let used: BTreeSet<u16> = used.collect();
    let highest = used.last().copied().unwrap_or(0);
    (highest.checked_add(1)).or_else(|| (1..=u16::MAX).find(|number| !used.contains(number)))
}

/// 2 sides that are `length` from each other, round the middle of `one` and `other`.
fn around(one: i32, other: i32, length: i32) -> [i32; 2] {
    let from = i32::midpoint(one, other).saturating_sub(length / 2);
    [from, from.saturating_add(length)]
}

/// The item of each fixture of `members`, in their order.
fn chosen<'a>(
    items: &'a [Item],
    members: &[Member],
    patch: &Patch,
) -> Result<Vec<&'a Item>, Refusal> {
    Ok((fixtures_of(members, patch)?.iter())
        .filter_map(|fixture| items.iter().find(|item| item.fixture == *fixture))
        .collect())
}

/// The sort of a fixture for its first place. `panel` is its form when it has a width. Pixels that are
/// more than 12 times as many along a row as rows are a strip and no wall.
fn sort_of(body: &Body, panel: Option<Strip>) -> Sort {
    match (body.form, panel) {
        (_, Some(form)) if u32::from(form.segments) > 12 * u32::from(form.rows) => Sort::Strip,
        (_, Some(_)) => Sort::Panel,
        (Form::Mover, None) => Sort::Head,
        (Form::Hazer, None) => Sort::Hazer,
        (Form::Panel | Form::Bar | Form::Lamp | Form::Plain, None) => Sort::Lamp,
    }
}

/// The points of the lamps of `items` that have a place of their own.
fn taken<'a>(items: impl Iterator<Item = &'a Item>) -> Vec<Point> {
    items
        .filter(|item| item.own && item.panel.is_none())
        .map(|item| item.place.at)
        .collect()
}

/// Where the fixtures go on `on` when nobody says: the middle of their places. On a wall they are
/// as high as now, or at 60% of the height when they stand on the floor.
fn middle_for(on: Surface, items: &[&Item], size: RoomSize) -> Point {
    let own = || items.iter().filter(|item| item.own);
    let count = i64::try_from(own().count()).unwrap_or(1).max(1);
    let mean = |axis: RoomAxis| {
        let sum: i64 = own().map(|item| i64::from(axis.of(item.place.at))).sum();
        i32::try_from(sum / count).unwrap_or(0)
    };
    let [x, y, z] = AXES.map(mean);
    let up = match on {
        Surface::Truss(_) | Surface::Floor => 0,
        Surface::Left | Surface::Right | Surface::Back if y > 300 => y,
        Surface::Left | Surface::Right | Surface::Back => size.height * 3 / 5,
    };
    if own().next().is_some() {
        return [x, up, z];
    }
    let [left, right, back, front] = size.sides;
    [i32::midpoint(left, right), up, i32::midpoint(back, front)]
}

/// The point on `on` for each of `items` round `point`. With `keeps`, lamps that come from a surface
/// of the same direction keep their distances to the first one, which is at `point`.
fn landing(
    walls: Walls,
    on: Surface,
    point: Point,
    items: &[&Item],
    taken: &[Point],
    keeps: bool,
) -> Vec<Point> {
    let is_like = |item: &&&Item| {
        let from = items.first().and_then(|first| first.on);
        (item.on.zip(from)).is_some_and(|(one, first)| {
            surface::same_kind(one, first) && surface::along(one) == surface::along(on)
        })
    };
    let like = items.iter().filter(is_like).count() == items.len();
    let panels: Option<Vec<Size>> = items.iter().map(|item| item.panel).collect();
    let offsets = || -> Vec<Point> {
        let first = items.first().map_or([0; 3], |item| item.place.at);
        let from = |axis: RoomAxis, at| axis.of(at).saturating_sub(axis.of(first));
        (items.iter())
            .map(|item| AXES.map(|axis| from(axis, item.place.at)))
            .collect()
    };
    match panels {
        Some(sizes) => {
            let places: Vec<_> = (items.iter().map(|item| item.place.at))
                .zip(sizes.iter().copied())
                .collect();
            if items.len() == 1 || like && !surface::covering(on, &places) {
                (walls.line(on, point, &offsets(), &[]).into_iter())
                    .zip(sizes)
                    .map(|(at, size)| walls.stick(on, at, size))
                    .collect()
            } else {
                walls.beside(on, point, &sizes, 0)
            }
        }
        None if like && keeps => walls.line(on, point, &offsets(), taken),
        None => walls.side_by_side(on, point, items.len(), taken),
    }
}

impl Item {
    /// The place of the fixture at the point `at` of `on`. It turns when it comes from another kind of
    /// surface.
    fn put_on(&self, on: Surface, at: Point) -> Place {
        let stays = self.on.is_some_and(|was| surface::same_kind(was, on));
        let turn = if stays {
            self.place.turn
        } else {
            surface::turn_on(on, self.leans, self.panel.is_some())
        };
        Place { at, turn }
    }
}

/// `truss` after `edit`, inside the room.
fn truss_in(size: RoomSize, truss: Truss, edit: TrussEdit) -> Truss {
    let [_, _, back, front] = size.sides;
    match edit {
        TrussEdit::Height(height) => Truss {
            height: height.min(size.height).max(Truss::LEAST),
            ..truss
        },
        TrussEdit::Z(z) => Truss {
            z: z.min(front).max(back),
            ..truss
        },
    }
}

/// `mm` as a coordinate of a place.
fn coordinate(mm: i64) -> Result<i32, Refusal> {
    i32::try_from(mm).map_err(|_| Refusal::OutsideTheRoom { most: Place::MOST })
}

/// `place` when each of its values is in its range.
fn fitting(place: Place) -> Result<Place, Refusal> {
    if !place.at.into_iter().all(is_coordinate) {
        return Err(Refusal::OutsideTheRoom { most: Place::MOST });
    }
    if !place.turn.into_iter().all(is_angle) {
        return Err(Refusal::OverHalfTurn { most: Place::TURN });
    }
    Ok(place)
}

/// `size` when each of its sides and lengths is in its range.
fn fitting_size(size: RoomSize) -> Result<RoomSize, Refusal> {
    if !size.sides.into_iter().all(is_coordinate) {
        return Err(Refusal::OutsideTheRoom { most: Place::MOST });
    }
    if !size.fits() {
        return Err(Refusal::RoomLength {
            least: Room::SIDE_LEAST,
            most: Room::SIDE_MOST,
        });
    }
    Ok(size)
}

/// `thing` when each of its values is in its range.
fn fitting_thing(thing: Thing) -> Result<Thing, Refusal> {
    if !thing.at.into_iter().all(is_coordinate) {
        return Err(Refusal::OutsideTheRoom { most: Place::MOST });
    }
    if !is_angle(thing.turn) {
        return Err(Refusal::OverHalfTurn { most: Place::TURN });
    }
    if !thing.size_fits() {
        return Err(Refusal::ThingLength {
            least: Thing::LEAST,
            most: Thing::MOST,
        });
    }
    Ok(thing)
}

/// `now` after `act`, when it is in its limits. `None` is the start form.
fn reshaped(now: Strip, act: StripAct) -> Result<Option<Strip>, Refusal> {
    let length_from = |least| Refusal::StripLength {
        least,
        most: Strip::MOST,
    };
    let segments = Refusal::StripSegments {
        most: Strip::SEGMENTS,
    };
    let (next, refusal) = match act {
        StripAct::General => return Ok(None),
        StripAct::Length(length) => (Strip { length, ..now }, length_from(Strip::LEAST)),
        StripAct::SegmentLength(um) => {
            let mm = (i64::from(um) * i64::from(now.segments) + 500).div_euclid(1000);
            let refusal = length_from(Strip::LEAST);
            let length = i32::try_from(mm).map_err(|_| refusal)?;
            (Strip { length, ..now }, refusal)
        }
        StripAct::Segments(many) => (
            Strip {
                segments: many,
                ..now
            },
            segments,
        ),
        StripAct::Rows(rows) => (Strip { rows, ..now }, segments),
        StripAct::Width(width) => (Strip { width, ..now }, length_from(Strip::LEAST)),
        StripAct::RowSpacing(row_spacing) => (Strip { row_spacing, ..now }, length_from(0)),
        StripAct::Height(height) => {
            let rows = i64::from(now.rows) - 1;
            let step = i64::from(now.row_spacing.max(now.width));
            let all = rows * step + i64::from(now.width);
            // `of` in the part that the height changes, in the nearest whole mm.
            let part = |of: i64| {
                i32::try_from((of * i64::from(height) + all / 2) / all).unwrap_or(i32::MAX)
            };
            let width = part(i64::from(now.width)).max(Strip::LEAST);
            let next = Strip {
                width,
                row_spacing: part(step),
                ..now
            };
            (next, length_from(Strip::LEAST))
        }
        StripAct::Start(start) => return Ok(Some(Strip { start, ..now })),
        StripAct::Zigzag(zigzag) => return Ok(Some(Strip { zigzag, ..now })),
    };
    next.fits().then_some(Some(next)).ok_or(refusal)
}

/// The form of a strip or a panel before the operator gives it one: square pixels, and its longer
/// side is 1 m. `None` for a fixture with no pixels.
fn start_strip(body: &Body) -> Option<Strip> {
    let (segments, rows) = body.grid()?;
    let (columns, lines) = (u32::from(segments), u32::from(rows));
    let longer = columns.max(lines);
    // `part` of `of`, in the nearest whole mm.
    let mm = |part: u32, of: u32| i32::try_from((part + of / 2) / of).unwrap_or(i32::MAX);
    let width = mm((lines * PANEL).max(PANEL_LEAST * longer), longer * lines).max(Strip::LEAST);
    Some(Strip {
        segments,
        rows,
        length: mm((columns * PANEL).max(PANEL_LEAST * longer), longer),
        width,
        row_spacing: width,
        start: StripStart::Left,
        zigzag: false,
    })
}

/// `strip` as each window shows it on the heads of `body`.
fn shape(body: &Body, strip: Strip, own: bool) -> Shape {
    let segments = i64::from(strip.segments);
    let segment_length = (i64::from(strip.length) * 1000 + segments / 2) / segments;
    let heads = u32::from(body.heads);
    // A strip has at most as many segments as a patch has lights, so each count fits.
    let count = |heads: u32| u16::try_from(heads).unwrap_or(u16::MAX);
    let order: Vec<Option<u16>> = (0..strip.rows)
        .flat_map(|row| (0..strip.segments).map(move |column| head_at(strip, row, column)))
        .map(|head| (head < heads).then(|| count(head)))
        .collect();
    let plain = order.iter().zip(0..).all(|(head, at)| *head == Some(at));
    Shape {
        fixture: body.fixture,
        own,
        strip,
        segment_length: i32::try_from(segment_length).unwrap_or(i32::MAX),
        row_step: strip.row_spacing.max(strip.width),
        order: (!plain).then_some(order),
        unused: count(heads.saturating_sub(strip.cells())),
        unpatched: count(strip.cells().saturating_sub(heads)),
    }
}

/// The head of the segment in `row` from the top and `column` from the left, when the fixture has
/// that many.
fn head_at(strip: Strip, row: u16, column: u16) -> u32 {
    let back = (strip.start == StripStart::Right) != (strip.zigzag && row % 2 == 1);
    let along = if back {
        strip.segments - 1 - column
    } else {
        column
    };
    u32::from(row) * u32::from(strip.segments) + u32::from(along)
}

/// The angle `now` after a turn by `by`: it goes on over the half turn.
fn turned(now: i32, by: i32) -> i32 {
    let (half, sum) = (i64::from(Place::TURN), i64::from(now) + i64::from(by));
    if sum.abs() <= half {
        return now + by;
    }
    let turned = (sum + half - 1).rem_euclid(2 * half) - half + 1;
    // It is in the half turn to each side, so it fits.
    i32::try_from(turned).unwrap_or(now)
}

/// The fixtures of `now` in `cells`, their columns and rows from 0. The middle of the cells is the
/// middle of the places of `now`, so the same cells again move no fixture. Each fixture keeps its
/// angles.
fn in_cells(
    now: &[(u16, Place)],
    cells: &[[usize; 2]],
    apart: Apart,
) -> Result<Vec<(u16, Place)>, Refusal> {
    let middle = AXES.map(|axis| {
        let along = || now.iter().map(|(_, place)| i64::from(axis.of(place.at)));
        i64::midpoint(along().min().unwrap_or(0), along().max().unwrap_or(0))
    });
    // The first and the last column, and the first and the last row, that have a fixture.
    let ends = |line: fn(&[usize; 2]) -> usize| {
        let along = || cells.iter().map(|cell| i64::from(whole(line(cell))));
        [along().min().unwrap_or(0), along().max().unwrap_or(0)]
    };
    let (columns, rows) = (ends(|[column, _]| *column), ends(|[_, row]| *row));
    // How far the line `at` is from the middle between the lines `first` and `last`.
    let from_middle = |at: usize, [first, last]: [i64; 2], apart: i32| {
        (2 * i64::from(whole(at)) - first - last) * i64::from(apart) / 2
    };
    (now.iter().zip(cells))
        .map(|(&(fixture, Place { turn, .. }), &[column, row])| {
            let across = from_middle(column, columns, apart.across);
            let down = from_middle(row, rows, apart.down);
            let [x, y, z] = if apart.upright {
                [middle[0] + across, middle[1] - down, middle[2]]
            } else {
                [middle[0] + across, middle[1], middle[2] + down]
            };
            let at = [coordinate(x)?, coordinate(y)?, coordinate(z)?];
            Ok((fixture, fitting(Place { at, turn })?))
        })
        .collect()
}

/// The fixture of `member`: a light gives the one of `fixtures` that has it, and `None` when none
/// has.
#[must_use]
pub fn fixture_of(member: Member, fixtures: &[Patched]) -> Option<u16> {
    match member {
        Member::Fixture { fixture } => Some(fixture),
        Member::Light { light } => (fixtures.iter())
            .find(|each| (light.checked_sub(each.first)).is_some_and(|at| at < each.lights))
            .map(|each| each.fixture),
    }
}

/// Each fixture of `members` once, in their order. A member that is a light means its fixture.
fn fixtures_of(members: &[Member], patch: &Patch) -> Result<Vec<u16>, Refusal> {
    if members.is_empty() {
        return Err(Refusal::EmptyGroup);
    }
    let patched = patch.fixtures();
    let mut seen = BTreeSet::new();
    let mut fixtures = Vec::new();
    for &member in members {
        let fixture = fixture_of(member, &patched).ok_or(Refusal::NoSuchLight)?;
        if seen.insert(fixture) {
            fixtures.push(fixture);
        }
    }
    Ok(fixtures)
}

/// The rows of `patch`: each has one fixture at least.
fn rows(patch: &Patch) -> Vec<Row> {
    let fixtures = patch.fixtures();
    let mut free: BTreeSet<u16> = fixtures.iter().map(|each| each.fixture).collect();
    let mut rows: Vec<Row> = (patch.groups().iter())
        .map(|group| {
            let take = |&member: &Member| free.take(&fixture_of(member, &fixtures)?);
            Row {
                group: Some(group.name.into()),
                fixtures: group.members.iter().filter_map(take).collect(),
            }
        })
        .collect();
    rows.push(Row {
        group: None,
        fixtures: free.into_iter().collect(),
    });
    rows.retain(|row| !row.fixtures.is_empty());
    rows
}

/// The start place of each fixture: the first row is the nearest one, and each line is in the
/// middle.
fn starts(patch: &Patch, rows: &[Row]) -> BTreeMap<u16, Place> {
    let turns: BTreeMap<u16, i32> = (patch.bodies().iter())
        .map(|&Body { fixture, form, .. }| {
            let leans = matches!(form, Form::Bar | Form::Lamp);
            (fixture, if leans { LEAN } else { 0 })
        })
        .collect();
    let lines: Vec<&[u16]> = (rows.iter())
        .flat_map(|row| row.fixtures.chunks(LINE))
        .collect();
    let gaps = whole(lines.len()) - 1;
    let apart = LINE_APART.min(LINES / gaps.max(1));
    (lines.iter().enumerate())
        .flat_map(|(line, fixtures)| {
            let z = gaps * apart / 2 - whole(line) * apart;
            let left = (whole(fixtures.len()) - 1) * FIXTURE / 2;
            (fixtures.iter().enumerate())
                .map(move |(at, &fixture)| (fixture, [whole(at) * FIXTURE - left, 0, z]))
        })
        .map(|(fixture, at)| {
            let turn = [turns.get(&fixture).copied().unwrap_or(0), 0, 0];
            (fixture, Place { at, turn })
        })
        .collect()
}

/// A count of fixtures or of lines: a patch has at most as many as it has lights.
fn whole(count: usize) -> i32 {
    i32::try_from(count).unwrap_or(i32::MAX)
}

/// The size of the room before the operator changes it: whole metres around the start places. A
/// place of its own moves no side.
fn start_size(starts: &BTreeMap<u16, Place>) -> RoomSize {
    let reach = |axis: fn([i32; 3]) -> i32| {
        let far = (starts.values()).map(|place| axis(place.at).abs()).max();
        (far.unwrap_or(0) + MARGIN + METRE - 1) / METRE * METRE
    };
    let (wide, deep) = (reach(|[x, _, _]| x), reach(|[_, _, z]| z));
    RoomSize {
        sides: [-wide, wide, -deep, deep],
        height: HEIGHT,
    }
}
