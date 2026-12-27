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
//!
//! | Event | Start size | Own size |
//! |---|---|---|
//! | [`RoomEdit::Side`], [`RoomEdit::Height`] | own: the size of now with the 1 change | 1 other value |
//! | another edit, or [`Venue::placed`] | stays the start size | stays |
//! | a fixture or a group changes | calculated again | stays |

use crate::Patch;
use crate::stage::{Body, Form};
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::string::String;
use alloc::vec::Vec;
use engine_core::room::{
    Apart, Place, PlaceAct, Room, RoomAxis, RoomEdit, RoomSize, Strip, Thing, ThingKind, is_angle,
    is_coordinate,
};
use engine_core::{GridCell, Member, Patched, Refusal};
use serde::Serialize;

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
const AXES: [RoomAxis; 3] = [RoomAxis::X, RoomAxis::Y, RoomAxis::Z];

/// What the operator made of the room, as the show file keeps it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Venue {
    room: Room,
    things: Vec<Thing>,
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
}

impl Venue {
    /// The room of a show file. `NotPatched` for a place or a strip of a fixture that `patch` does
    /// not have.
    pub fn restored(
        room: Room,
        things: Vec<Thing>,
        places: BTreeMap<u16, Place>,
        strips: BTreeMap<u16, Strip>,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        for &fixture in places.keys().chain(strips.keys()) {
            patch.member(Member::Fixture { fixture })?;
        }
        Ok(Self {
            room,
            things,
            places,
            strips,
        })
    }

    pub const fn room(&self) -> Room {
        self.room
    }

    pub fn things(&self) -> &[Thing] {
        &self.things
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
            PlaceAct::AsGroup(_) => Err(Refusal::NoGroupSelected),
        }?;
        Ok(self.with(next))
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

    /// The room after `edit`: 1 setting is other, and no fixture moves.
    pub fn edited(&self, edit: RoomEdit, patch: &Patch) -> Result<Self, Refusal> {
        let mut next = self.clone();
        match edit {
            RoomEdit::Side { side, to } => {
                let size = self.size(&starts(patch, &rows(patch)));
                next.room.size = Some(fitting_size(size.with_side(side, to))?);
            }
            RoomEdit::Height(height) => {
                let size = self.size(&starts(patch, &rows(patch)));
                next.room.size = Some(fitting_size(RoomSize { height, ..size })?);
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
        }
        Ok(next)
    }

    /// A wall or a booth in the middle of the room, with the number after the highest one.
    fn new_thing(&self, kind: ThingKind, patch: &Patch) -> Result<Thing, Refusal> {
        let full = Refusal::TooManyThings {
            most: u16::try_from(Room::THINGS).unwrap_or(u16::MAX),
        };
        if self.things.len() >= Room::THINGS {
            return Err(full);
        }
        let numbers: BTreeSet<u16> = self.things.iter().map(|each| each.thing).collect();
        let highest = numbers.last().copied().unwrap_or(0);
        // A show file can have the highest number of all.
        let thing = (highest.checked_add(1))
            .or_else(|| (1..=u16::MAX).find(|number| !numbers.contains(number)))
            .ok_or(full)?;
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
        if members.is_empty() {
            return Err(Refusal::EmptyGroup);
        }
        let mut seen = BTreeSet::new();
        let mut now = Vec::new();
        let patched = patch.fixtures();
        for &member in members {
            let fixture = fixture_of(member, &patched).ok_or(Refusal::NoSuchLight)?;
            let place = (self.places.get(&fixture).or_else(|| starts.get(&fixture)))
                .ok_or(Refusal::NotPatched)?;
            if seen.insert(fixture) {
                now.push((fixture, *place));
            }
        }
        Ok(now)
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

    /// The size of the room, the rows and the place of each fixture of `patch`.
    pub fn shown(&self, patch: &Patch) -> Shown {
        let rows = rows(patch);
        let starts = starts(patch, &rows);
        let places = (starts.iter())
            .map(|(fixture, start)| {
                let own = self.places.get(fixture);
                let Place { at, turn } = *own.unwrap_or(start);
                Placed {
                    fixture: *fixture,
                    at,
                    turn,
                    own: own.is_some(),
                }
            })
            .collect();
        Shown {
            size: self.size(&starts),
            rows,
            places,
        }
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
