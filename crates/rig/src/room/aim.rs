//! The pan and the tilt of a head that looks at a point of the room. Only calculations.
//!
//! A head turns as the picture of the room shows it: first its pan around the axis out of its foot,
//! then its tilt. With pan and tilt at 0 degrees it looks straight away from what carries it. Its
//! foot turns around Z first, then around X, then around Y ([`Place`]).

use super::surface::Point;
use alloc::vec::Vec;
use engine_core::room::Place;
use engine_core::{Limits, Position};

/// From the mounting point of a moving head to the point where it turns, in mm, as the picture has
/// it.
const PIVOT: f64 = 440.;

type Vector = [f64; 3];

/// Pan and tilt in the travel of the head, and whether the head reaches the point with them.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Aimed {
    pub position: Position,
    pub reaches: bool,
}

/// The pan or the tilt of a head, in degrees from the middle of its travel.
#[derive(Clone, Copy, Debug)]
pub struct Axis {
    half: f64,
    /// The first and the last angle that its limits let out.
    ends: [f64; 2],
}

impl Axis {
    /// It turns over `travel` degrees, half of them to each side.
    pub fn of(travel: u16, limits: Option<Limits>) -> Self {
        let half = f64::from(travel) / 2.;
        let Limits { min, max } = limits.unwrap_or(Limits {
            min: 0,
            max: travel,
        });
        Self {
            half,
            ends: [min, max].map(|at| f64::from(at) - half),
        }
    }

    /// How far `angle` is past the ends.
    fn over(self, angle: f64) -> f64 {
        let [first, last] = self.ends;
        libm::fmax(first - angle, 0.) + libm::fmax(angle - last, 0.)
    }

    /// The value for `angle`, or for the end before it.
    fn word(self, angle: f64) -> u16 {
        if self.half == 0. {
            return u16::MAX / 2;
        }
        let [first, last] = self.ends;
        let angle = libm::fmin(libm::fmax(angle, first), last);
        let share = (angle / self.half + 1.) / 2.;
        (share * f64::from(u16::MAX) + 0.5) as u16
    }
}

/// `[x, y]` turned by `angle` degrees, from the first axis to the second one.
fn turned([x, y]: [f64; 2], angle: f64) -> [f64; 2] {
    let (sin, cos) = libm::sincos(angle.to_radians());
    [x * cos - y * sin, x * sin + y * cos]
}

/// The angles of a foot in degrees.
fn degrees(place: Place) -> Vector {
    place.turn.map(|tenths| f64::from(tenths) / 10.)
}

/// Where the head on `place` turns.
fn pivot(place: Place) -> Vector {
    let [around_x, around_y, around_z] = degrees(place);
    let [x, y] = turned([0., PIVOT], around_z);
    let [y, z] = turned([y, 0.], around_x);
    let [z, x] = turned([z, x], around_y);
    let [at_x, at_y, at_z] = place.at.map(f64::from);
    [at_x + x, at_y + y, at_z + z]
}

/// The direction `way` of the room as the foot of `place` has it.
fn from_foot(place: Place, way: Vector) -> Vector {
    let [around_x, around_y, around_z] = degrees(place);
    let [x, y, z] = way;
    let [z, x] = turned([z, x], -around_y);
    let [y, z] = turned([y, z], -around_x);
    let [x, y] = turned([x, y], -around_z);
    [x, y, z]
}

/// The pan and the tilt of the head on `place` that looks at `point`. It takes the shortest pan
/// inside its limits. When it cannot reach the point, it goes to the end that is the nearest.
pub fn aim(place: Place, [pans, tilts]: [Axis; 2], point: Point) -> Aimed {
    let from = pivot(place);
    let [x, y, z] = point.map(f64::from);
    let [x, y, z] = from_foot(place, [x - from[0], y - from[1], z - from[2]]);
    let flat = libm::hypot(x, z);
    let tilt = libm::atan2(flat, y).to_degrees();
    // Straight over the foot each pan is right.
    let pan = if flat < 1. {
        0.
    } else {
        libm::atan2(x, z).to_degrees()
    };
    // The other way to look there is half a turn further, with the tilt to the other side.
    let other = if pan > 0. { pan - 180. } else { pan + 180. };
    let ways = [(pan, tilt), (other, -tilt)]
        .into_iter()
        .flat_map(|(pan, tilt)| [pan - 360., pan, pan + 360.].map(|pan| (pan, tilt)));
    let over = |(pan, tilt): (f64, f64)| pans.over(pan) + tilts.over(tilt);
    let (pan, tilt) = ways
        .min_by(|&one, &other| {
            let turns = libm::fabs(one.0).total_cmp(&libm::fabs(other.0));
            over(one).total_cmp(&over(other)).then(turns)
        })
        .unwrap_or((0., 0.));
    Aimed {
        position: Position {
            pan: pans.word(pan),
            tilt: tilts.word(tilt),
        },
        reaches: over((pan, tilt)) < 0.01,
    }
}

/// The point of each head of `heads` on the line from `one` to `other`, in the order of `heads`.
/// The heads take the points in their own order in the room, so their beams do not cross. 1 head
/// takes the middle.
pub fn fan(heads: &[Point], one: Point, other: Point) -> Vec<Point> {
    let by = [0, 1, 2].map(|axis: usize| {
        let of = |point: Point| point.get(axis).copied().map_or(0, i64::from);
        of(other) - of(one)
    });
    let [x, y, z] = by.map(i64::abs);
    let across = x >= z || y > z;
    let mut order: Vec<usize> = (0..heads.len()).collect();
    order.sort_by_key(|at| {
        let [x, _, z] = heads.get(*at).copied().unwrap_or_default();
        if across { (x, 0) } else { (z, x) }
    });
    if (if across { by[0] } else { by[2] }) < 0 {
        order.reverse();
    }
    let gaps = i64::try_from(heads.len()).unwrap_or(i64::MAX) - 1;
    let mut points: Vec<(usize, Point)> = (order.into_iter().zip(0..))
        .map(|(head, place)| {
            let (part, whole) = if gaps == 0 { (1, 2) } else { (place, gaps) };
            let [x, y, z] = one;
            let to = |from: i32, by: i64| {
                i32::try_from(i64::from(from) + by * part / whole).unwrap_or(from)
            };
            (head, [to(x, by[0]), to(y, by[1]), to(z, by[2])])
        })
        .collect();
    points.sort_by_key(|(head, _)| *head);
    points.into_iter().map(|(_, point)| point).collect()
}
