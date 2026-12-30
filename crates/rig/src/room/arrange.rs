//! The places that fixtures get when the operator gives none, and the same distance between
//! fixtures. Only calculations on points, in mm.
//!
//! | Sort | First place |
//! |---|---|
//! | a moving head | side by side on the trusses, the first truss first. With no room there, as a lamp |
//! | a lamp | in rows on the floor, the first row at the back |
//! | a panel | side by side on the back wall |
//! | a long strip | on the floor at the front |
//! | a hazer | on the floor at the front, to the left |

use super::surface::{Point, Size, Walls, along};
use alloc::vec::Vec;
use engine_core::room::{RoomAxis, Surface};
use serde::Serialize;

/// The most from one lamp to the next in a row, and the least. A row fills at most this part of the
/// width of the room, in percent.
const LAMPS: i64 = 1400;
const LAMPS_LEAST: i64 = 420;
const ROW: i64 = 80;
/// From the back side to the first row on the floor, and from one row to the next.
const FIRST_ROW: i64 = 500;
const ROWS: i64 = 800;
/// Panels on the wall share this part of the width, and their middle is at this part of the height.
const WALL: i64 = 90;
const WALL_HEIGHT: i64 = 55;
/// The long strips and the hazers are at this part of the way from the middle to the front side.
const FRONT: i64 = 80;
const HAZE: i64 = 55;
/// From the left side to the first hazer, and from one to the next.
const FIRST_HAZE: i64 = 400;
const HAZES: i64 = 700;
/// Lamps spaced over a full surface fill this part of the side of the room, and panels this one.
const FULL_LAMPS: i64 = 84;
const FULL_PANELS: i64 = 96;

/// What a fixture is in the room.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Sort {
    /// A moving head.
    Head,
    Lamp,
    Panel,
    Strip,
    Hazer,
}

fn mm(value: i64) -> i32 {
    i32::try_from(value).unwrap_or(if value < 0 { i32::MIN } else { i32::MAX })
}

fn count(many: usize) -> i64 {
    i64::try_from(many).unwrap_or(i64::MAX)
}

/// The surface and the point of each fixture of `sorts`, in their order. `taken` has the points of
/// the lamps that are there.
pub fn arrange(walls: Walls, sorts: &[(Sort, Size)], taken: &[Point]) -> Vec<(Surface, Point)> {
    let [left, right, back, front] = walls.size.sides.map(i64::from);
    let (width, middle) = (right - left, i64::midpoint(left, right));
    let (centre, half) = (i64::midpoint(back, front), (front - back) / 2);
    let rows = ((front - back) / ROWS).max(1);
    let floor: Vec<_> = (0..rows)
        .map(|row| {
            let z = (back + FIRST_ROW + row * ROWS).min(front);
            (Surface::Floor, [middle, 0, z].map(mm))
        })
        .collect();
    let trusses = (walls.trusses.iter()).map(|truss| {
        let at = [mm(middle), truss.height, truss.z];
        (Surface::Truss(truss.truss), at)
    });
    let heads: Vec<_> = trusses.chain(floor.iter().copied()).collect();
    let of = |sort| -> Vec<usize> {
        let is = |(at, each): (usize, &(Sort, Size))| (each.0 == sort).then_some(at);
        sorts.iter().enumerate().filter_map(is).collect()
    };
    let size = |at: &usize| sorts.get(*at).map_or([0, 0], |(_, size)| *size);
    let mut all = taken.to_vec();
    let mut found: Vec<(usize, (Surface, Point))> = Vec::new();
    for (sort, starts) in [(Sort::Head, &heads), (Sort::Lamp, &floor)] {
        found.extend(in_rows(walls, &of(sort), starts, &mut all));
    }
    let panels = of(Sort::Panel);
    found.extend(panels.iter().zip(0..).map(|(at, place)| {
        let high = i64::from(size(at)[1]);
        let many = count(panels.len());
        let x = middle + ((2 * place + 1) * 100 / many - 100) * width * WALL / 20_000;
        let height = i64::from(walls.size.height);
        let y = (height * WALL_HEIGHT / 100 - high / 2).min(height - high);
        let point = walls.stick(Surface::Back, [x, y, back].map(mm), size(at));
        (*at, (Surface::Back, point))
    }));
    let strips = of(Sort::Strip);
    let sizes: Vec<Size> = strips.iter().map(size).collect();
    let point = [middle, 0, centre + half * FRONT / 100].map(mm);
    let points = walls.beside(Surface::Floor, point, &sizes, 0);
    found.extend(
        strips
            .into_iter()
            .zip(points.into_iter().map(|at| (Surface::Floor, at))),
    );
    found.extend(of(Sort::Hazer).into_iter().zip(0..).map(|(at, place)| {
        let x = left + FIRST_HAZE + place * HAZES;
        let point = [x, 0, centre + half * HAZE / 100].map(mm);
        (
            at,
            (Surface::Floor, walls.stick(Surface::Floor, point, [0, 0])),
        )
    }));
    found.sort_by_key(|(at, _)| *at);
    found.into_iter().map(|(_, place)| place).collect()
}

/// The lamps `list` in rows round the points of `starts`: each row takes as many as it has room
/// for. Those that are left stand side by side in the middle of the floor.
fn in_rows(
    walls: Walls,
    list: &[usize],
    starts: &[(Surface, Point)],
    taken: &mut Vec<Point>,
) -> Vec<(usize, (Surface, Point))> {
    let [left, right, ..] = walls.size.sides.map(i64::from);
    let [first, last] = walls.ends(Surface::Truss(0));
    let most = usize::try_from((last - first) / LAMPS_LEAST)
        .unwrap_or(1)
        .max(1);
    let mut found = Vec::new();
    let mut lines = list.chunks(most);
    for (&(on, at), line) in starts.iter().zip(&mut lines) {
        let many = count(line.len());
        let long = ((right - left) * ROW / 100).min(many * LAMPS);
        let points = walls.apart(on, at, line.len(), long / (many - 1).max(1), taken);
        taken.extend(&points);
        found.extend(
            line.iter()
                .copied()
                .zip(points.into_iter().map(|at| (on, at))),
        );
    }
    let rest: Vec<usize> = lines.flatten().copied().collect();
    if !rest.is_empty() {
        let [_, _, back, front] = walls.size.sides;
        let middle = [
            mm(i64::midpoint(left, right)),
            0,
            i32::midpoint(back, front),
        ];
        let points = walls.side_by_side(Surface::Floor, middle, rest.len(), taken);
        taken.extend(&points);
        found.extend(
            rest.into_iter()
                .zip(points.into_iter().map(|at| (Surface::Floor, at))),
        );
    }
    found
}

/// The points of the fixtures of `items` on `on` with the same distance between them, in the order
/// of `items`: from the first to the last one, or over the `full` surface. An item is its point,
/// and its size when it is a panel: the distance between panels is from edge to edge.
pub fn evenly(
    walls: Walls,
    on: Surface,
    items: &[(Point, Option<Size>)],
    full: bool,
) -> Vec<Point> {
    let axis = along(on);
    let to = |at: &usize| {
        items
            .get(*at)
            .map_or(0, |(point, _)| i64::from(axis.of(*point)))
    };
    let mut order: Vec<usize> = (0..items.len()).collect();
    order.sort_by_key(to);
    let [left, right, back, front] = walls.size.sides.map(i64::from);
    let [low, high] = match axis {
        RoomAxis::X | RoomAxis::Y => [left, right],
        RoomAxis::Z => [back, front],
    };
    let sizes: Option<Vec<Size>> = (order.iter())
        .map(|at| items.get(*at).and_then(|(_, size)| *size))
        .collect();
    let half = |at: Option<&usize>| {
        let size = at.and_then(|at| items.get(*at)?.1);
        size.map_or(0, |[wide, _]| i64::from(wide) / 2)
    };
    let [from, end] = if full {
        let part = if sizes.is_some() {
            FULL_PANELS
        } else {
            FULL_LAMPS
        };
        let rest = (high - low) * (100 - part) / 200;
        [low + rest, high - rest]
    } else {
        let [first, last] = [order.first(), order.last()];
        [
            first.map_or(0, to) - half(first),
            last.map_or(0, to) + half(last),
        ]
    };
    let point = |at: &usize| items.get(*at).map_or([0; 3], |(point, _)| *point);
    let points: Vec<Point> = match sizes {
        Some(sizes) => {
            let first = order.first().map_or([0; 3], point);
            let middle = axis.set(first, mm(i64::midpoint(from, end)));
            walls.beside(on, middle, &sizes, end - from)
        }
        None => (order.iter().zip(0..))
            .map(|(at, place)| {
                let gaps = (count(order.len()) - 1).max(1);
                axis.set(point(at), mm(from + (end - from) * place / gaps))
            })
            .collect(),
    };
    let mut placed: Vec<_> = order.into_iter().zip(points).collect();
    placed.sort_by_key(|(at, _)| *at);
    placed.into_iter().map(|(_, point)| point).collect()
}
