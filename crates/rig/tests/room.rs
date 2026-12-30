//! The places of the fixtures in the room: a venue and an edit in, the places after it out.

mod common;

use common::mode;
use engine_core::room::{
    PlaceAct, Room, RoomAxis, RoomEdit, RoomSize, Truss,
    TrussEdit::{self, Height, Z},
};
use engine_core::{ChannelNumbers, FixtureOptions, Lights, Member, Refusal, Universes};
use rig::room::Venue;
use rig::{Patch, Placed};
use std::collections::BTreeMap;
use std::num::NonZeroU16;

/// The fixtures 1, 2, 3 .. of these files and modes, each in a universe of its own.
fn patch(of: &[(&str, &str)]) -> Patch {
    let placed = (of.iter().zip(1..))
        .map(|(&(file, name), number)| Placed {
            fixture: NonZeroU16::new(number).unwrap(),
            name: format!("Fixture {number}"),
            maker: "Test".into(),
            model: "Test".into(),
            mode: mode(file, name),
            at: ChannelNumbers {
                universe: number,
                address: 1,
            },
            wiring: Default::default(),
            first: 1 + (number - 1) * 64,
            options: FixtureOptions::default(),
        })
        .collect();
    Patch::new(Universes::new(16).unwrap(), Lights::MOST)
        .restore(placed)
        .unwrap_or_else(|(_, why)| panic!("the fixtures do not fit: {why:?}"))
}

const PAR: (&str, &str) = ("Generic-Generic-RGB.qxf", "RGB");

/// A room from -4 to 4 m, from -3 to 3 m, and 4 m high.
const SIZE: RoomSize = RoomSize {
    sides: [-4000, 4000, -3000, 3000],
    height: 4000,
};

fn room(trusses: Vec<Truss>, patch: &Patch) -> Venue {
    let room = Room {
        size: Some(SIZE),
        haze: 0,
    };
    Venue::restored(
        room,
        vec![],
        trusses,
        BTreeMap::new(),
        BTreeMap::new(),
        patch,
    )
    .unwrap()
}

const fn truss(truss: u16, height: i32, z: i32) -> Truss {
    Truss { truss, height, z }
}

fn members(fixtures: &[u16]) -> Vec<Member> {
    (fixtures.iter())
        .map(|&fixture| Member::Fixture { fixture })
        .collect()
}

/// `venue` with the mounting point of `fixture` at `at`.
fn at(venue: Venue, fixture: u16, at: [i32; 3], patch: &Patch) -> Venue {
    [RoomAxis::X, RoomAxis::Y, RoomAxis::Z]
        .into_iter()
        .zip(at)
        .fold(venue, |venue, (axis, mm)| {
            (venue.placed(&members(&[fixture]), PlaceAct::To { axis, mm }, patch)).unwrap()
        })
}

/// The mounting point of each fixture that has a place of its own.
fn points(venue: &Venue) -> Vec<(u16, [i32; 3])> {
    (venue.places())
        .map(|(fixture, place)| (fixture, place.at))
        .collect()
}

/// The fixtures 1 and 2 hang on truss 1, the fixture 3 on truss 2, and the fixture 4 is under
/// truss 1.
#[test]
fn a_truss_takes_the_fixtures_that_hang_on_it() {
    let patch = patch(&[PAR; 4]);
    let two = vec![truss(1, 3400, -1000), truss(2, 3400, 500)];
    let start = [
        (1, [-1000, 3400, -1000]),
        (2, [1000, 3400, -1000]),
        (3, [0, 3400, 500]),
        (4, [0, 1500, -1000]),
    ];
    let venue = (start.into_iter()).fold(room(two.clone(), &patch), |venue, (fixture, place)| {
        at(venue, fixture, place, &patch)
    });
    let put = |truss, to: TrussEdit| RoomEdit::PutTruss { truss, to };
    let moved = |y, z| [(1, [-1000, y, z]), (2, [1000, y, z]), start[2], start[3]].to_vec();
    let with_first = |first| vec![first, two[1]];
    // (the edit, the trusses and the places after it)
    type After = Result<(Vec<Truss>, Vec<(u16, [i32; 3])>), Refusal>;
    let cases: Vec<(RoomEdit, After)> = vec![
        (
            put(1, Height(2500)),
            Ok((with_first(truss(1, 2500, -1000)), moved(2500, -1000))),
        ),
        (
            put(1, Z(-2000)),
            Ok((with_first(truss(1, 3400, -2000)), moved(3400, -2000))),
        ),
        // A truss stays in the room and over the heads.
        (
            put(1, Height(9000)),
            Ok((with_first(truss(1, 4000, -1000)), moved(4000, -1000))),
        ),
        (
            put(1, Height(0)),
            Ok((with_first(truss(1, 500, -1000)), moved(500, -1000))),
        ),
        (
            put(1, Z(-9000)),
            Ok((with_first(truss(1, 3400, -3000)), moved(3400, -3000))),
        ),
        (put(3, Z(0)), Err(Refusal::NoSuchTruss)),
        // What hung on it has no place any more.
        (
            RoomEdit::RemoveTruss { truss: 1 },
            Ok((vec![two[1]], start[2..].to_vec())),
        ),
        (
            RoomEdit::RemoveTruss { truss: 3 },
            Err(Refusal::NoSuchTruss),
        ),
        (
            RoomEdit::AddTruss,
            Ok((vec![two[0], two[1], truss(3, 3400, 2000)], start.to_vec())),
        ),
    ];
    for (edit, after) in cases {
        let is =
            (venue.edited(edit, &patch)).map(|venue| (venue.trusses().to_vec(), points(&venue)));
        assert_eq!(is, after, "{edit:?}");
    }
}

/// 85% of 4 m, in the middle. Each next one is 1.5 m nearer, to 0.3 m from the front side, and then
/// 0.1 m behind the ones that are there.
#[test]
fn a_new_truss_has_a_place_of_its_own() {
    let patch = patch(&[PAR]);
    let mut venue = room(vec![], &patch);
    for _ in 0..5 {
        venue = venue.edited(RoomEdit::AddTruss, &patch).unwrap();
    }
    let places: Vec<_> = (venue.trusses().iter())
        .map(|each| (each.truss, each.height, each.z))
        .collect();
    let height = 3400;
    assert_eq!(
        places,
        [
            (1, height, 0),
            (2, height, 1500),
            (3, height, 2700),
            (4, height, 2600),
            (5, height, 2500),
        ]
    );
}
