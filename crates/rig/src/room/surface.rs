//! The truss, the floor and the walls of a room, and the free places on them. Only calculations on
//! points, in mm.
//!
//! | Surface | Along it | Up |
//! |---|---|---|
//! | a truss, the floor, the back wall | X | the height, and on the floor to the back |
//! | the left and the right wall | Z | the height |

use alloc::vec::Vec;
use engine_core::room::{Place, RoomAxis, RoomSize, Surface, Truss};

/// A truss has this part of the width of the room, in percent.
const TRUSS_LONG: i64 = 92;
/// Lamps side by side fill at most this part of a side, in percent.
const LONG: i64 = 96;
/// From one lamp to the next when they stand side by side, and the smaller distances for when the
/// surface has no room for that.
const APART: [i64; 4] = [500, 400, 320, 250];
/// Nearer than this, 2 lamps cover each other.
const NEAR: i64 = 240;
/// How far a line looks for a free place, and its steps.
const REACH: i64 = 3000;
const STEP: usize = 50;
/// The lowest mounting point on a wall.
const LOWEST: i64 = 100;
/// Between 2 lines of panels on the floor, and between 2 panels one above the other.
const FLOOR_LINES: i64 = 500;
const WALL_LINES: i64 = 100;
/// Between 2 panels side by side, when the surface has room for it.
const PANELS: i64 = 100;

pub type Point = [i32; 3];

/// The width and the height of a panel. A lamp has none.
pub type Size = [i32; 2];

/// The room with its trusses.
#[derive(Clone, Copy)]
pub struct Walls<'a> {
    pub size: RoomSize,
    pub trusses: &'a [Truss],
}

/// `on` without the number of a truss.
pub fn same_kind(one: Surface, other: Surface) -> bool {
    core::mem::discriminant(&one) == core::mem::discriminant(&other)
}

/// The axis along `on`.
pub const fn along(on: Surface) -> RoomAxis {
    match on {
        Surface::Truss(_) | Surface::Floor | Surface::Back => RoomAxis::X,
        Surface::Left | Surface::Right => RoomAxis::Z,
    }
}

/// The angles of a fixture that starts on `on`: its light goes away from the surface. A lamp that
/// does not move `leans` to the middle of the room, and a panel is `upright` on each surface.
pub const fn turn_on(on: Surface, leans: bool, upright: bool) -> [i32; 3] {
    let down = if leans { 360 } else { 0 };
    match (on, upright) {
        (Surface::Floor | Surface::Back, true) => [0, 0, 0],
        (Surface::Left, true) => [0, 900, 0],
        (Surface::Right, true) => [0, -900, 0],
        (Surface::Truss(_), true) => [0, 0, Place::TURN],
        (Surface::Floor, false) => [if leans { 300 } else { 0 }, 0, 0],
        (Surface::Truss(_), false) => [if leans { -160 } else { 0 }, 0, Place::TURN],
        (Surface::Back, false) => [900 + down, 0, 0],
        (Surface::Left, false) => [900 + down, 900, 0],
        (Surface::Right, false) => [900 + down, -900, 0],
    }
}

fn mm(value: i64) -> i32 {
    i32::try_from(value).unwrap_or(if value < 0 { i32::MIN } else { i32::MAX })
}

/// `value` from `least` to `most`. When there is no room between them, it is in the middle.
fn between(value: i64, least: i64, most: i64) -> i64 {
    if least > most {
        i64::midpoint(least, most)
    } else {
        value.clamp(least, most)
    }
}

impl Walls<'_> {
    /// What carries a fixture at `at`. `None`: it is in the air.
    pub fn at(&self, at: Point) -> Option<Surface> {
        let [left, right, back, _] = self.size.sides;
        let [x, y, z] = at;
        let truss = (self.trusses.iter()).find(|truss| (truss.height, truss.z) == (y, z));
        truss.map(|truss| Surface::Truss(truss.truss)).or_else(|| {
            [
                (y <= 0, Surface::Floor),
                (z == back, Surface::Back),
                (x == left, Surface::Left),
                (x == right, Surface::Right),
            ]
            .into_iter()
            .find_map(|(is, on)| is.then_some(on))
        })
    }

    pub fn has(&self, on: Surface) -> bool {
        match on {
            Surface::Truss(truss) => self.trusses.iter().any(|each| each.truss == truss),
            Surface::Floor | Surface::Left | Surface::Right | Surface::Back => true,
        }
    }

    /// The first and the last coordinate along `on`.
    pub fn ends(&self, on: Surface) -> [i64; 2] {
        let [left, right, back, front] = self.size.sides.map(i64::from);
        match on {
            Surface::Truss(_) => {
                let rest = (right - left) * (100 - TRUSS_LONG) / 200;
                [left + rest, right - rest]
            }
            Surface::Floor | Surface::Back => [left, right],
            Surface::Left | Surface::Right => [back, front],
        }
    }

    /// `point` inside the room.
    pub fn inside(&self, point: Point) -> Point {
        let [left, right, back, front] = self.size.sides;
        let [x, y, z] = point;
        [
            x.clamp(left, right),
            y.clamp(0, self.size.height),
            z.clamp(back, front),
        ]
    }

    /// The nearest point to `point` where `on` carries a fixture of this `size`.
    pub fn stick(&self, on: Surface, point: Point, size: Size) -> Point {
        let [left, right, back, _] = self.size.sides;
        let [first, last] = self.ends(on);
        let axis = along(on);
        let half = i64::from(size[0]) / 2;
        let to = between(i64::from(axis.of(point)), first + half, last - half);
        let [x, y, z] = axis.set(self.inside(point), mm(to));
        let top = i64::from(self.size.height) - i64::from(size[1]);
        let up = mm(i64::from(y).min(top).max(LOWEST));
        match on {
            Surface::Truss(truss) => (self.trusses.iter())
                .find(|each| each.truss == truss)
                .map_or([x, y, z], |truss| [x, truss.height, truss.z]),
            Surface::Floor => [x, 0, z],
            Surface::Back => [x, up, back],
            Surface::Left => [left, up, z],
            Surface::Right => [right, up, z],
        }
    }

    /// The nearest free places on `on` round `point` for lamps in a line. `offsets` has how far
    /// each one is from the first one: with no room for that, each lamp takes the nearest free
    /// place. `taken` has the points of the other fixtures.
    pub fn line(
        &self,
        on: Surface,
        point: Point,
        offsets: &[Point],
        taken: &[Point],
    ) -> Vec<Point> {
        let axis = along(on);
        let [first, last] = self.reach(on);
        let far = |offset: &Point| i64::from(axis.of(*offset));
        let least = first - offsets.iter().map(far).min().unwrap_or(0);
        let most = last - offsets.iter().map(far).max().unwrap_or(0);
        let want = between(i64::from(axis.of(point)), least.min(most), most.max(least));
        let at = |to: i64| -> Vec<Point> {
            (offsets.iter())
                .map(|offset| {
                    let [x, y, z] = axis.set(point, mm(to));
                    let [by_x, by_y, by_z] = *offset;
                    let moved = [
                        x.saturating_add(by_x),
                        y.saturating_add(by_y),
                        z.saturating_add(by_z),
                    ];
                    self.stick(on, moved, [0, 0])
                })
                .collect()
        };
        let free = |list: &[Point]| !list.iter().any(|&one| is_near(one, taken));
        (0..REACH)
            .step_by(STEP)
            .flat_map(|by| [want + by, want - by])
            .filter(|to| (least..=most).contains(to))
            .map(at)
            .find(|list| free(list))
            .or_else(|| {
                (APART.into_iter()).find_map(|apart| self.spread(on, point, apart, offsets, taken))
            })
            .unwrap_or_else(|| at(want))
    }

    /// The first and the last place of a lamp that a line gives.
    fn reach(&self, on: Surface) -> [i64; 2] {
        let [first, last] = self.ends(on);
        match on {
            Surface::Truss(_) => [first, last],
            Surface::Floor | Surface::Back | Surface::Left | Surface::Right => {
                let rest = (last - first) * (100 - LONG) / 200;
                [first + rest, last - rest]
            }
        }
    }

    /// The nearest free places to `point`, 1 for each of `offsets`, when the surface has so many
    /// with `apart` between them.
    fn spread(
        &self,
        on: Surface,
        point: Point,
        apart: i64,
        offsets: &[Point],
        taken: &[Point],
    ) -> Option<Vec<Point>> {
        let axis = along(on);
        let [first, last] = self.reach(on);
        let mut free: Vec<Point> = (first..=last)
            .step_by(usize::try_from(apart).ok()?)
            .map(|to| self.stick(on, axis.set(point, mm(to)), [0, 0]))
            .filter(|&one| !is_near(one, taken))
            .collect();
        free.sort_by_key(|one| axis.of(*one).abs_diff(axis.of(point)));
        (free.len() >= offsets.len()).then(|| {
            free.truncate(offsets.len());
            free.sort_by_key(|one| axis.of(*one));
            free
        })
    }

    /// The places of `many` lamps side by side round `point`, on free places.
    pub fn side_by_side(
        &self,
        on: Surface,
        point: Point,
        many: usize,
        taken: &[Point],
    ) -> Vec<Point> {
        let [first, last] = self.reach(on);
        let count = i64::try_from(many).unwrap_or(i64::MAX).max(1);
        self.apart(on, point, many, APART[0].min((last - first) / count), taken)
    }

    /// The places of `many` lamps with `apart` between them, their middle at `point`.
    pub fn apart(
        &self,
        on: Surface,
        point: Point,
        many: usize,
        apart: i64,
        taken: &[Point],
    ) -> Vec<Point> {
        let half = i64::try_from(many).unwrap_or(1).max(1) - 1;
        let offsets: Vec<Point> = (0..)
            .take(many)
            .map(|at: i64| along(on).set([0, 0, 0], mm((2 * at - half) * apart / 2)))
            .collect();
        self.line(on, point, &offsets, taken)
    }

    /// The places of panels of these `sizes` side by side, their middle at `point`: together they
    /// are `long` when the surface has room for that. When 1 line has no room for all of them,
    /// they are in several lines, one behind or above the other.
    pub fn beside(&self, on: Surface, point: Point, sizes: &[Size], long: i64) -> Vec<Point> {
        let axis = along(on);
        let [first, last] = self.ends(on);
        let most = last - first;
        let wide = |size: &Size| i64::from(size[0]);
        let mut lines: Vec<Vec<Size>> = Vec::new();
        for &size in sizes {
            match lines.last_mut() {
                Some(line)
                    if matches!(on, Surface::Truss(_))
                        || line.iter().map(wide).sum::<i64>() + wide(&size) <= most =>
                {
                    line.push(size);
                }
                _ => lines.push(alloc::vec![size]),
            }
        }
        let highest = sizes
            .iter()
            .map(|size| i64::from(size[1]))
            .max()
            .unwrap_or(0);
        let (deep, up) = if on == Surface::Floor {
            (FLOOR_LINES, 0)
        } else {
            (highest + WALL_LINES, highest)
        };
        let count = i64::try_from(lines.len()).unwrap_or(1);
        // All lines stay in the room together, so none of them covers another one.
        let [_, _, back, front] = self.size.sides.map(i64::from);
        let all = (count - 1) * deep;
        let [x, y, z] = point.map(i64::from);
        let lowest = between(y - all / 2, LOWEST, i64::from(self.size.height) - all - up);
        let rear = between(z - all / 2, back, front - all);
        (lines.iter().zip(0..))
            .flat_map(|(line, row): (_, i64)| {
                let sum: i64 = line.iter().map(wide).sum();
                let gaps = i64::try_from(line.len()).unwrap_or(1) - 1;
                let whole = most.min(long.max(sum + PANELS * gaps)).max(sum);
                let whole = if gaps == 0 { sum } else { whole };
                let middle = i64::from(axis.of(point));
                let from = between(middle - whole / 2, first, last - whole);
                // The first line is on top, and on the floor at the back.
                let base = match on {
                    Surface::Truss(_) => [x, y, z],
                    Surface::Floor => [x, 0, rear + row * deep],
                    Surface::Left | Surface::Right | Surface::Back => {
                        [x, lowest + (count - 1 - row) * deep, z]
                    }
                }
                .map(mm);
                let mut before = 0;
                (line.iter().zip(0..))
                    .map(|(size, at): (_, i64)| {
                        let gap = (whole - sum) * at / gaps.max(1);
                        let to = from + before + gap + wide(size) / 2;
                        before += wide(size);
                        self.stick(on, axis.set(base, mm(to)), *size)
                    })
                    .collect::<Vec<_>>()
            })
            .collect()
    }
}

/// Whether a lamp at `one` covers a lamp of `taken`.
fn is_near(one: Point, taken: &[Point]) -> bool {
    (taken.iter()).any(|other| {
        let far = |axis: RoomAxis| i64::from(axis.of(one)) - i64::from(axis.of(*other));
        [RoomAxis::X, RoomAxis::Y, RoomAxis::Z]
            .map(far)
            .into_iter()
            .map(|by| by * by)
            .sum::<i64>()
            < NEAR * NEAR
    })
}

/// Whether 2 of these panels on `on` cover each other.
pub fn covering(on: Surface, panels: &[(Point, Size)]) -> bool {
    let axis = along(on);
    let (up, deep) = match on {
        Surface::Floor => (RoomAxis::Z, Some(200)),
        Surface::Truss(_) | Surface::Left | Surface::Right | Surface::Back => (RoomAxis::Y, None),
    };
    let covers = |&(one, a): &(Point, Size), &(other, b): &(Point, Size)| {
        let across = i64::from(axis.of(one).abs_diff(axis.of(other)));
        // The mounting point is in the middle of the lower side, so the lower one has the way up.
        let below = if up.of(one) < up.of(other) {
            a[1]
        } else {
            b[1]
        };
        let apart = i64::from(up.of(one).abs_diff(up.of(other)));
        2 * across < i64::from(a[0]) + i64::from(b[0]) && apart < deep.unwrap_or(i64::from(below))
    };
    (panels.iter().enumerate())
        .any(|(at, one)| (panels.iter().take(at)).any(|other| covers(one, other)))
}
