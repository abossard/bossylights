//! The places of the fixtures in the room: a venue and an edit in, the places after it out.

mod common;

use common::mode;
use engine_core::room::{
    Look, PlaceAct, Room, RoomAxis, RoomEdit, RoomSide, RoomSize, Surface, Truss,
    TrussEdit::{self, Height, Z},
};
use engine_core::{
    ChannelNumbers, FixtureOptions, Lights, Limits, Member, Members, PatchCommand, Position,
    Refusal, Text, Universes,
};
use rig::room::{StandIn, Venue};
use rig::{Patch, Placed};
use std::collections::BTreeMap;
use std::num::NonZeroU16;

/// The fixtures 1, 2, 3 .. of these files and modes, each in a universe of its own.
fn patch(of: &[(&str, &str)]) -> Patch {
    patch_with(of, &FixtureOptions::default())
}

/// As `patch`, and each fixture has `options`.
fn patch_with(of: &[(&str, &str)], options: &FixtureOptions) -> Patch {
    let placed = (of.iter().zip(1..))
        .map(|(&(file, name), number)| Placed {
            fixture: NonZeroU16::new(number).unwrap(),
            user_number: NonZeroU16::new(number).unwrap().into(),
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
            options: options.clone(),
        })
        .collect();
    Patch::new(Universes::new(32).unwrap(), Lights::MOST)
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
    // (the edit, the sides, the height, the truss and the places after it)
    type Case = (RoomEdit, [i32; 4], i32, Truss, [Point; 5]);
    let cases: [Case; 5] = [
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

const HAZER: (&str, &str) = ("Stairville-Hz-200-DMX.qxf", "Default");

/// A room of 8 x 6 x 4 m: heads on the trusses, lamps in rows on the floor from the back, the panel
/// in the middle of the back wall, and the hazer at the front. The panel is 1 m x 125 mm.
#[test]
fn place_all_puts_each_kind_of_fixture_where_it_belongs() {
    let (bar, back) = (truss(1, 3400, -1000), truss(2, 3400, 500));
    let hangs = |x, truss: Truss| ([x, truss.height, truss.z], [0, 0, 1800]);
    let lamp = |x, z| ([x, 0, z], [300, 0, 0]);
    // (the case, the trusses, the fixtures, those that have a place, the place of each other one)
    type Case = (
        &'static str,
        Vec<Truss>,
        Vec<(&'static str, &'static str)>,
        Vec<(u16, Point)>,
        Vec<(Point, Point)>,
    );
    let cases: Vec<Case> = vec![
        (
            "one of each",
            vec![bar],
            vec![MOVER, MOVER, PAR, PANEL, HAZER],
            vec![],
            vec![
                hangs(-1400, bar),
                hangs(1400, bar),
                lamp(0, -2500),
                // 55% of 4 m is the middle of the panel
                ([0, 2138, -3000], [0, 0, 0]),
                ([-3600, 0, 1650], [0, 0, 0]),
            ],
        ),
        (
            "no truss: the heads are in the first rows of the floor",
            vec![],
            vec![MOVER, MOVER, PAR],
            vec![],
            vec![
                ([-1400, 0, -2500], [0, 0, 0]),
                ([1400, 0, -2500], [0, 0, 0]),
                lamp(0, -2500),
            ],
        ),
        (
            "a head is there already",
            vec![bar],
            vec![MOVER, MOVER],
            vec![(1, [0, 3400, -1000])],
            vec![hangs(250, bar)],
        ),
        (
            // 17 heads fit on the first truss, 400 mm apart
            "2 trusses",
            vec![bar, back],
            vec![MOVER; 18],
            vec![],
            (0..17)
                .map(|at| hangs(-3200 + at * 400, bar))
                .chain([hangs(0, back)])
                .collect(),
        ),
    ];
    for (case, trusses, fixtures, start, after) in cases {
        let patch = patch(&fixtures);
        let venue = (start.iter()).fold(room(trusses, &patch), |venue, &(fixture, place)| {
            at(venue, fixture, place, &patch)
        });
        let new: Vec<u16> = (1..=u16::try_from(fixtures.len()).unwrap())
            .filter(|fixture| start.iter().all(|(placed, _)| placed != fixture))
            .collect();
        let venue = (venue.placed(&members(&new), PlaceAct::ByKind, &patch)).unwrap();
        let places: BTreeMap<_, _> = venue.places().collect();
        let is: Vec<_> = (new.iter())
            .map(|fixture| (places[fixture].at, places[fixture].turn))
            .collect();
        assert_eq!(is, after, "{case}");
    }
}

/// The fixtures 1 to 4 are lamps, and 5, 6 and 7 are panels of 1 m.
#[test]
fn space_evenly_gives_the_same_distance_and_panels_are_spaced_from_edge_to_edge() {
    let patch = patch(&[PAR, PAR, PAR, PAR, PANEL, PANEL, PANEL]);
    let floor = |x, z| [x, 0, z];
    let wall = |x| [x, 1000, -3000];
    // (the case, the places at the start, the fixtures, over the full surface, the places after it)
    type Case<'a> = (
        &'a str,
        &'a [(u16, Point)],
        &'a [u16],
        bool,
        Result<&'a [Point], Refusal>,
    );
    let cases: &[Case] = &[
        (
            "from the first to the last, each at its depth",
            &[
                (1, floor(2000, 100)),
                (2, floor(-1000, 0)),
                (3, floor(-900, 300)),
            ],
            &[1, 2, 3],
            false,
            Ok(&[floor(2000, 100), floor(-1000, 0), floor(500, 300)]),
        ),
        (
            "on the left wall, along Z",
            &[
                (1, [-4000, 1000, 0]),
                (2, [-4000, 1500, 100]),
                (3, [-4000, 1000, 2000]),
            ],
            &[1, 2, 3],
            false,
            Ok(&[[-4000, 1000, 0], [-4000, 1500, 1000], [-4000, 1000, 2000]]),
        ),
        (
            // 84% of 8 m
            "all on the floor, also the one that is not selected",
            &[
                (1, floor(0, 0)),
                (2, floor(500, 0)),
                (3, floor(1000, 0)),
                (4, wall(0)),
            ],
            &[1],
            true,
            Ok(&[floor(-3360, 0), floor(0, 0), floor(3360, 0), wall(0)]),
        ),
        (
            // from -2500 to 2500, so 2 m are free for 2 gaps
            "panels",
            &[(5, wall(-2000)), (6, wall(-900)), (7, wall(2000))],
            &[5, 6, 7],
            false,
            Ok(&[wall(-2000), wall(0), wall(2000)]),
        ),
        (
            // 96% of 8 m are from -3840 to 3840
            "2 panels over the wall",
            &[(5, wall(0)), (6, wall(1500))],
            &[5],
            true,
            Ok(&[wall(-3340), wall(3340)]),
        ),
        (
            "2 lamps have only 1 distance",
            &[(1, floor(0, 0)), (2, floor(500, 0))],
            &[1, 2],
            false,
            Err(Refusal::NothingToSpace),
        ),
        (
            "2 surfaces",
            &[(1, floor(0, 0)), (2, floor(500, 0)), (3, wall(0))],
            &[1, 2, 3],
            false,
            Err(Refusal::NothingToSpace),
        ),
    ];
    for (case, start, fixtures, full, after) in cases {
        let venue = (start.iter()).fold(room(vec![], &patch), |venue, &(fixture, place)| {
            at(venue, fixture, place, &patch)
        });
        let act = PlaceAct::SpaceEvenly { full: *full };
        let is = (venue.placed(&members(fixtures), act, &patch)).map(|venue| {
            venue
                .places()
                .map(|(_, place)| place.at)
                .collect::<Vec<_>>()
        });
        assert_eq!(is, after.map(<[Point]>::to_vec), "{case}");
    }
}

/// The words of pan and tilt come from `harness/out/stage/expected.py`: it turns the light of a head
/// as the picture does, and searches the angles with numbers. The head pans 540 and tilts 270 degrees.
/// With a pan limit, `expected-limits.py` searches only inside of it.
#[test]
fn a_head_looks_at_a_point_of_the_room() {
    use rig::room::Aimed;
    let limited = |min, max| {
        let options = FixtureOptions {
            pan: Some(Limits { min, max }),
            ..Default::default()
        };
        patch_with(&[("Ayrton-Mistral.qxf", "Standard"), MOVER], &options)
    };
    let patch = patch(&[("Ayrton-Mistral.qxf", "Standard"), MOVER]);
    let bar = [0, 3400, -1000];
    let truss_down = [0, 0, 1800];
    // (the case, the place, its angles, the point, the pan and the tilt, whether the head reaches it)
    type Case = (&'static str, Point, Point, Point, (u16, u16), bool);
    let cases: [Case; 9] = [
        (
            "from the truss to the floor in front",
            bar,
            truss_down,
            [0, 0, 1000],
            (32768, 41031),
            true,
        ),
        (
            "a person to the left",
            [1000, 3400, -1000],
            truss_down,
            [-1000, 1600, 1000],
            (38229, 48379),
            true,
        ),
        (
            "behind the truss",
            bar,
            truss_down,
            [500, 0, -2500],
            (35005, 25945),
            true,
        ),
        (
            "from the floor to the back wall",
            [500, 0, 0],
            [0, 0, 0],
            [0, 2000, -3000],
            (33916, 17513),
            true,
        ),
        (
            "from the back wall",
            [0, 2400, -3000],
            [900, 0, 0],
            [1000, 0, 1000],
            (35513, 41540),
            true,
        ),
        (
            "from the left wall",
            [-4000, 2400, 0],
            [900, 900, 0],
            [1000, 0, 1000],
            (30022, 39974),
            true,
        ),
        (
            "from the right wall",
            [4000, 2400, 0],
            [900, -900, 0],
            [1000, 0, 1000],
            (35513, 43798),
            true,
        ),
        (
            "a foot that the operator turned",
            bar,
            [0, 450, 1800],
            [0, 0, 1000],
            (38229, 41031),
            true,
        ),
        (
            "straight down",
            bar,
            truss_down,
            [0, 0, -1000],
            (32768, 32768),
            true,
        ),
    ];
    for (case, place, turn, point, (pan, tilt), reaches) in cases {
        let turned = [RoomAxis::X, RoomAxis::Y, RoomAxis::Z]
            .into_iter()
            .zip(turn);
        let venue = turned.fold(
            at(room(vec![], &patch), 1, place, &patch),
            |venue, (axis, angle)| {
                (venue.placed(&members(&[1]), PlaceAct::AngleTo { axis, angle }, &patch)).unwrap()
            },
        );
        let aims = venue.aims(&members(&[1]), point, None, &patch).unwrap();
        let [
            (
                1,
                Aimed {
                    position,
                    reaches: is,
                },
            ),
        ] = aims[..]
        else {
            panic!("{case}: {aims:?}")
        };
        assert!(
            position.pan.abs_diff(pan) <= 1 && position.tilt.abs_diff(tilt) <= 1,
            "{case}: {position:?}"
        );
        assert_eq!(is, reaches, "{case}");
    }
    // It takes the pan that its limits let out.
    for (min, max, pan, tilt) in [(300, 500, 56850, 39590), (0, 200, 13160, 39590)] {
        let patch = limited(min, max);
        let venue = room(vec![truss(1, 3400, -1000)], &patch);
        let on = PlaceAct::On {
            on: Surface::Truss(1),
            at: Some(bar),
        };
        let venue = venue.placed(&members(&[1]), on, &patch).unwrap();
        let [
            (
                1,
                Aimed {
                    position,
                    reaches: true,
                },
            ),
        ] = venue
            .aims(&members(&[1]), [500, 0, -2500], None, &patch)
            .unwrap()[..]
        else {
            panic!("{min} to {max}")
        };
        assert!(
            position.pan.abs_diff(pan) <= 1 && position.tilt.abs_diff(tilt) <= 1,
            "{min} to {max}: {position:?}"
        );
    }
    // The second head tilts 200 degrees, so it cannot look up from the truss: it goes to the end.
    let venue = at(
        room(vec![truss(1, 3400, -1000)], &patch),
        1,
        [0, 0, 0],
        &patch,
    );
    let on = PlaceAct::On {
        on: Surface::Truss(1),
        at: Some(bar),
    };
    let venue = venue.placed(&members(&[2]), on, &patch).unwrap();
    let aims = venue
        .aims(&members(&[2]), [0, 4000, 0], None, &patch)
        .unwrap();
    let end = Aimed {
        position: Position {
            pan: 32768,
            tilt: 65535,
        },
        reaches: false,
    };
    assert_eq!(aims, [(2, end)]);
}

/// 3 heads on the truss, from the left: 2, 3 and 1. They look at the start, the middle and the end of
/// a line, from its left end to its right end, also when the operator draws it from the right.
#[test]
fn heads_in_a_fan_look_along_a_line_and_their_beams_do_not_cross() {
    let patch = patch(&[MOVER, MOVER, MOVER, PAR]);
    let start = [(1, 1500), (2, -1500), (3, 0), (4, 500)];
    let venue = (start.into_iter()).fold(room(vec![], &patch), |venue, (fixture, x)| {
        at(venue, fixture, [x, 0, 0], &patch)
    });
    let all = members(&[1, 2, 3, 4]);
    let [left, middle, right] = [[-2000, 0, 2000], [0, 800, 2000], [2000, 1600, 2000]];
    let look = |fixture, point| {
        (
            fixture,
            venue
                .aims(&members(&[fixture]), point, None, &patch)
                .unwrap()[0]
                .1,
        )
    };
    let expected = vec![look(1, right), look(2, left), look(3, middle)];
    for (from, to) in [(left, right), (right, left)] {
        assert_eq!(
            venue.aims(&all, from, Some(to), &patch).unwrap(),
            expected,
            "{from:?} to {to:?}"
        );
    }
    // 1 head looks at the middle.
    assert_eq!(
        venue
            .aims(&members(&[3]), left, Some(right), &patch)
            .unwrap(),
        [look(3, middle)]
    );
}

/// The group has no fixture, so a head on the truss stands for it, and with no truss a head on the floor. It
/// looks at a point as a real head there, and along a line with its first and its last head.
#[test]
fn a_group_with_no_fixture_has_a_head_in_the_room_that_looks_at_a_point() {
    let name = Text::new("Movers").unwrap();
    let grouped = |list: &[u16]| {
        let members = Members::new(&members(list));
        let set = PatchCommand::SetGroup { name, members };
        let patch = patch(&[("Ayrton-Mistral.qxf", "Standard"); 2]);
        patch.update(set, &[]).unwrap().0.unwrap()
    };
    let (empty, full) = (grouped(&[]), grouped(&[1]));
    let (bar, floor) = (vec![truss(1, 3400, -1000)], vec![]);
    let point = [500, 0, 1500];
    for (trusses, on) in [(bar, Surface::Truss(1)), (floor, Surface::Floor)] {
        let venue = room(trusses, &empty);
        let shown = venue.shown(&empty).stand_ins;
        let [StandIn { at: middle, .. }] = shown[..] else {
            panic!("{shown:?}")
        };
        let real = |x: i32, look: Point| {
            let at = Some([middle[0] + x, middle[1], middle[2]]);
            let put = PlaceAct::On { on, at };
            let venue = venue.placed(&members(&[1]), put, &empty).unwrap();
            venue.aims(&members(&[1]), look, None, &empty).unwrap()[0].1
        };
        let aims = |to| venue.aims_of_group("Movers", point, to, &empty).unwrap();
        assert_eq!(aims(None), [real(0, point)], "{on:?}");
        let left = [-1500, 0, 1500];
        assert_eq!(
            aims(Some(left)),
            [real(-825, left), real(825, point)],
            "{on:?}"
        );
        assert_eq!(venue.shown(&full).stand_ins, [], "{on:?}");
        // A fixture that comes later looks at the point of the palette that the group stored.
        let look = Look {
            at: point,
            to: None,
        };
        let other = Some(aims(None)[0].position);
        let stored = full.with_position_palette("Centre", vec![], other, Some(look));
        assert_eq!(stored.looking_again(&venue), None, "{on:?}");
        let put = PlaceAct::On {
            on,
            at: Some([-2000, middle[1], middle[2]]),
        };
        let venue = venue.placed(&members(&[1]), put, &full).unwrap();
        let aim = venue.aims(&members(&[1]), point, None, &full).unwrap()[0].1;
        let looks = stored.looking_again(&venue).unwrap();
        let [(_, heads, ..)] = &looks.position_heads()[..] else {
            panic!("{on:?}")
        };
        assert_eq!(heads[..], [(1, aim.position)], "{on:?}");
    }
}
