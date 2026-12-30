//! The places of the fixtures in the room: a venue and an edit in, the places after it out.

mod common;

use common::mode;
use engine_core::room::{
    PlaceAct, Room, RoomAxis, RoomEdit, RoomSide, RoomSize, Surface, Truss,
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
            first: 1 + (u32::from(number) - 1) * 64,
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

type Point = [i32; 3];

const MOVER: (&str, &str) = ("Shehds-LED-Spot-100W.qxf", "14 Channel");
/// 8 pixels in a row. Its start form is 1000 mm long and 125 mm high.
const PANEL: (&str, &str) = ("XStatic-X-240Bar-RGB.qxf", "26 Channel");

/// The fixtures 1, 2 and 3 are lamps, 4 is a moving head, and 5 and 6 are panels. Truss 1 is 3.4 m
/// high and 1 m behind the middle. It goes from -3.68 to 3.68 m.
#[test]
fn a_fixture_goes_on_a_surface_and_stops_at_its_ends() {
    let patch = patch(&[PAR, PAR, PAR, MOVER, PANEL, PANEL]);
    let truss = Surface::Truss(1);
    let on = |on, at| PlaceAct::On { on, at };
    let bar = |x| [x, 3400, -1000];
    let [hangs, stands, back] = [[-160, 0, 1800], [300, 0, 0], [1260, 0, 0]];
    // (the case, the places at the start, the fixtures, the act, the place and the angles of each one after it)
    type Case<'a> = (
        &'a str,
        &'a [(u16, Point)],
        &'a [u16],
        PlaceAct,
        &'a [(Point, Point)],
    );
    let cases: &[Case] = &[
        (
            "a lamp on the truss",
            &[],
            &[1],
            on(truss, Some(bar(500))),
            &[(bar(500), hangs)],
        ),
        (
            "a head on the truss",
            &[],
            &[4],
            on(truss, Some(bar(500))),
            &[(bar(500), [0, 0, 1800])],
        ),
        (
            "over the end of the truss",
            &[],
            &[1],
            on(truss, Some(bar(9000))),
            &[(bar(3680), hangs)],
        ),
        (
            "the back wall",
            &[(1, bar(0))],
            &[1],
            on(Surface::Back, Some([0, 2000, 0])),
            &[([0, 2000, -3000], back)],
        ),
        (
            "over the back wall",
            &[],
            &[1],
            on(Surface::Back, Some([0, 9000, 0])),
            &[([0, 4000, -3000], back)],
        ),
        (
            "the lowest place of a wall",
            &[],
            &[1],
            on(Surface::Back, Some([0, 0, 0])),
            &[([0, 100, -3000], back)],
        ),
        (
            "the left wall",
            &[],
            &[1],
            on(Surface::Left, Some([0, 1500, 500])),
            &[([-4000, 1500, 500], [1260, 900, 0])],
        ),
        (
            "the right wall, near its front end",
            &[],
            &[1],
            on(Surface::Right, Some([0, 1500, 9000])),
            &[([4000, 1500, 2880], [1260, -900, 0])],
        ),
        (
            "2 lamps keep their distance",
            &[(1, bar(-500)), (2, bar(500))],
            &[1, 2],
            on(Surface::Floor, Some([0, 0, 1000])),
            &[([0, 0, 1000], stands), ([1000, 0, 1000], stands)],
        ),
        (
            "2 lamps stop together",
            &[(1, bar(-500)), (2, bar(500))],
            &[1, 2],
            on(truss, Some(bar(3600))),
            &[(bar(2680), [300, 0, 0]), (bar(3680), [300, 0, 0])],
        ),
        (
            "2 new lamps go side by side",
            &[],
            &[1, 2],
            on(Surface::Floor, Some([0, 0, 0])),
            &[([-250, 0, 0], stands), ([250, 0, 0], stands)],
        ),
        (
            "the place is taken",
            &[(3, [0, 0, 0])],
            &[1],
            on(Surface::Floor, Some([0, 0, 0])),
            &[([250, 0, 0], stands)],
        ),
        (
            "2 panels do not cover each other",
            &[],
            &[5, 6],
            on(Surface::Back, Some([0, 1000, 0])),
            &[([-550, 1000, -3000], [0; 3]), ([550, 1000, -3000], [0; 3])],
        ),
        (
            "a panel stays inside the walls",
            &[],
            &[5],
            on(Surface::Back, Some([4000, 4000, 0])),
            &[([3500, 3875, -3000], [0; 3])],
        ),
        (
            "no point: under its place",
            &[(1, bar(-1000))],
            &[1],
            on(Surface::Floor, None),
            &[([-1000, 0, -1000], stands)],
        ),
        (
            "no point: from the floor to a wall",
            &[(1, [-1000, 0, 0])],
            &[1],
            on(Surface::Back, None),
            &[([-1000, 2400, -3000], back)],
        ),
        (
            "no point: it is there already",
            &[(1, bar(70))],
            &[1],
            on(truss, None),
            &[(bar(70), [300, 0, 0])],
        ),
    ];
    for (case, start, fixtures, act, after) in cases {
        let venue = (start.iter()).fold(
            room(
                vec![Truss {
                    truss: 1,
                    height: 3400,
                    z: -1000,
                }],
                &patch,
            ),
            |venue, &(fixture, place)| at(venue, fixture, place, &patch),
        );
        let venue = venue.placed(&members(fixtures), *act, &patch).unwrap();
        let places: BTreeMap<_, _> = venue.places().collect();
        let is: Vec<_> = (fixtures.iter())
            .map(|fixture| (places[fixture].at, places[fixture].turn))
            .collect();
        assert_eq!(&is, after, "{case}");
        let PlaceAct::On { on, .. } = act else {
            unreachable!()
        };
        for placed in venue
            .shown(&patch)
            .places
            .iter()
            .filter(|each| fixtures.contains(&each.fixture))
        {
            assert_eq!(placed.on, Some(*on), "{case}");
        }
    }
    let none = room(vec![], &patch).placed(&members(&[1]), on(truss, None), &patch);
    assert_eq!(none, Err(Refusal::NoSuchTruss));
}

/// The fixtures are on the truss, the floor, the right wall and the back wall, and the last one is
/// in the air.
#[test]
fn the_fixtures_stay_inside_when_the_room_has_another_size() {
    let patch = patch(&[PAR; 5]);
    let start = [
        [3000, 3400, -1000],
        [3000, 0, 2900],
        [4000, 3000, 0],
        [0, 3000, -3000],
        [0, 3900, 2900],
    ];
    let first = truss(1, 3400, -1000);
    let venue = (start.into_iter().zip(1..))
        .fold(room(vec![first], &patch), |venue, (place, fixture)| {
            at(venue, fixture, place, &patch)
        });
    let side = |side, to| RoomEdit::Side { side, to };
    let cases: [(RoomEdit, [i32; 4], i32, Truss, [Point; 5]); 5] = [
        (
            RoomEdit::Width(4000),
            [-2000, 2000, -3000, 3000],
            4000,
            first,
            [
                [1840, 3400, -1000],
                [2000, 0, 2900],
                [2000, 3000, 0],
                start[3],
                start[4],
            ],
        ),
        (
            RoomEdit::Width(10_000),
            [-5000, 5000, -3000, 3000],
            4000,
            first,
            [start[0], start[1], [5000, 3000, 0], start[3], start[4]],
        ),
        (
            RoomEdit::Depth(1000),
            [-4000, 4000, -500, 500],
            4000,
            truss(1, 3400, -500),
            [
                [3000, 3400, -500],
                [3000, 0, 500],
                start[2],
                [0, 3000, -500],
                [0, 3900, 500],
            ],
        ),
        (
            RoomEdit::Height(2000),
            [-4000, 4000, -3000, 3000],
            2000,
            truss(1, 2000, -1000),
            [
                [3000, 2000, -1000],
                start[1],
                [4000, 2000, 0],
                [0, 2000, -3000],
                [0, 2000, 2900],
            ],
        ),
        (
            side(RoomSide::Right, 1000),
            [-4000, 1000, -3000, 3000],
            4000,
            first,
            [
                [800, 3400, -1000],
                [1000, 0, 2900],
                [1000, 3000, 0],
                start[3],
                start[4],
            ],
        ),
    ];
    for (edit, sides, height, truss, after) in cases {
        let next = venue.edited(edit, &patch).unwrap();
        assert_eq!(
            next.room().size,
            Some(RoomSize { sides, height }),
            "{edit:?}"
        );
        assert_eq!(next.trusses(), [truss], "{edit:?}");
        let places: Vec<_> = next.places().map(|(_, place)| place.at).collect();
        assert_eq!(places, after, "{edit:?}");
    }
}
