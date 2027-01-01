//! The rows of values to bytes: each type of fixture gives a value on its own channels, and what it
//! cannot do is lost, with the reason. Each byte is by hand from the fixture file.

mod common;

use common::fixture;
use engine_core::{
    ChannelNumbers, Color, Field, GridCell, Lights, Member, Members, Naming, Panel, PatchCommand,
    PixelOrder, Pixels, Text, Universes, Wiring,
};
use fixture_library::{Fixture, parse};
use rig::{Patch, Places, lower};
use serde_json::{Value, json};
use show::Values;
use std::collections::BTreeMap;
use std::num::NonZeroU16;

const HERO: &str = "Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf";
const HERO_FILE: &[u8] =
    include_bytes!("../../../fixtures/qlcplus/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf");
const BALL: &str = "Stairville/Stairville-Beam-Ball-100-Quad-LED.qxf";
const BALL_FILE: &[u8] =
    include_bytes!("../../../fixtures/qlcplus/Stairville/Stairville-Beam-Ball-100-Quad-LED.qxf");
const UV: &str = "Cameo/Cameo-Thunderwash-600-UV.qxf";
const UV_FILE: &[u8] =
    include_bytes!("../../../fixtures/qlcplus/Cameo/Cameo-Thunderwash-600-UV.qxf");

fn text(text: &str) -> Text {
    Text::new(text).unwrap()
}

fn at(universe: u16, address: u16) -> ChannelNumbers {
    ChannelNumbers { universe, address }
}

fn library() -> Vec<Fixture> {
    let own = [(HERO, HERO_FILE), (BALL, BALL_FILE), (UV, UV_FILE)];
    let own = own.map(|(name, file)| parse(name, file).unwrap());
    let shared = [
        "Stairville-Hz-200-DMX.qxf",
        "Eurolite-LED-IP-PIX-Strobe-Frost.qxf",
        "Contest-Evora-Beam-15R.qxf",
        "American-DJ-Focus-Spot-4Z.qxf",
    ];
    own.into_iter().chain(shared.map(fixture)).collect()
}

fn patched(commands: impl IntoIterator<Item = PatchCommand>) -> Patch {
    let library = library();
    let empty = Patch::new(Universes::new(3).unwrap(), Lights::MOST);
    commands.into_iter().fold(empty, |patch, command| {
        let (after, _) = patch
            .update(command.clone(), &library)
            .unwrap_or_else(|why| panic!("{command:?}: {why:?}"));
        after.unwrap_or(patch)
    })
}

/// `model` of `maker` in `mode` at `address` of universe 1.
fn patch([maker, model, mode]: [&str; 3], address: u16) -> PatchCommand {
    PatchCommand::Patch {
        name: text(&format!("{model} {address}")),
        maker: text(maker),
        model: text(model),
        mode: text(mode),
        at: at(1, address),
    }
}

/// Universe 1 of the garage rig: Mover 1, Haze 2, UV wash 3, Ball 4 and Strobe 5.
fn garage() -> Patch {
    let hero = "Hero Spot Wash 140 2in1 RGBW+W";
    patched([
        patch(["Varytec", hero, "23 Channel"], 1),
        patch(["Stairville", "Hz-200 DMX", "Default"], 25),
        patch(["Cameo", "Thunderwash 600 UV", "4 Channel"], 27),
        patch(["Stairville", "Beam Ball 100 Quad LED", "49-Channel"], 31),
        patch(["Eurolite", "LED IP PIX Strobe Frost", "7 Channel"], 81),
    ])
}

/// 4 Evora Beam 1 to 4 at 1, 17, 33 and 49 of universe 1, a strip 5 of 10 RGBW pixels on universe 2, an
/// RGB panel 6 of 4 x 2 pixels on universe 3 and a Focus Spot 7 at 1:101. Group 1 has the heads on a grid
/// of 4 x 2: in the first row 2 and 3, and in the second row 4 and 1.
fn heads() -> Patch {
    let evora = |address| patch(["Contest", "Evora Beam 15R", "Standard"], address);
    let head = |fixture| Member::Fixture { fixture };
    let group = text("Heads");
    let pixels = |count: u16| Pixels::try_from(count).unwrap();
    patched([
        evora(1),
        evora(17),
        evora(33),
        evora(49),
        PatchCommand::SetGroup {
            name: group,
            members: Members::new(&[1, 2, 3, 4].map(head)),
        },
        PatchCommand::SetGroupGrid {
            name: group,
            columns: Some(4),
            rows: Some(2),
        },
        PatchCommand::MoveInGroup {
            name: group,
            member: head(1),
            cell: GridCell(3, 2),
        },
        PatchCommand::MoveInGroup {
            name: group,
            member: head(4),
            cell: GridCell(1, 2),
        },
        PatchCommand::PatchStrip {
            name: text("Strip"),
            pixels: pixels(10),
            color: Color::Rgbw,
            at: at(2, 1),
        },
        PatchCommand::PatchPanel {
            name: text("Panel"),
            panel: Panel {
                columns: pixels(4),
                rows: pixels(2),
                color: PixelOrder::Rgb,
                wiring: Wiring::default(),
            },
            at: at(3, 1),
            quantity: NonZeroU16::MIN,
            into: None,
            number: None,
            naming: Naming::Group,
        },
        patch(["American DJ", "Focus Spot 4Z", "16 Channel"], 101),
    ])
}

fn f(id: u32) -> Value {
    json!({"kind": "Fixture", "id": id})
}

fn g(id: u32) -> Value {
    json!({"kind": "Group", "id": id})
}

/// The head `part` of a fixture, or the place `part` of a group.
fn part(mut of: Value, part: u32) -> Value {
    of["part"] = json!(part);
    of
}

fn row(on: &[Value], what: Value) -> Value {
    json!({"on": on, "what": what})
}

fn spread(on: &[Value], what: Value, to: Value) -> Value {
    json!({"on": on, "what": what, "to": to})
}

fn colour(red: u8, green: u8, blue: u8) -> Value {
    json!({"Colour": {"red": red, "green": green, "blue": blue}})
}

fn amount(of: Value, at: u8) -> Value {
    json!({"Amount": {"of": of, "at": at}})
}

fn intensity(at: u8) -> Value {
    amount(json!("Intensity"), at)
}

fn aim(pan: u16, tilt: u16) -> Value {
    json!({"Position": {"Angles": {"pan": pan, "tilt": tilt}}})
}

fn choice(of: Value, is: Value) -> Value {
    json!({"Choice": {"of": of, "is": is}})
}

fn line(number: u8) -> Value {
    json!({"Control": number})
}

fn at_amount(mut choice: Value, at: u8) -> Value {
    choice["Choice"]["amount"] = json!(at);
    choice
}

fn turn(of: Value, turn: &str, at: u8) -> Value {
    at_amount(choice(of, json!({"Turn": turn})), at)
}

/// A flash of the control Strobe with its amount in percent.
fn flash(kind: &str, at: u8) -> Value {
    at_amount(choice(line(25), json!({"Flash": {"kind": kind}})), at)
}

fn lost(on: Value, row: usize, why: Value) -> Value {
    json!({"on": on, "row": row, "why": why})
}

fn no_channel(of: Value) -> Value {
    json!({"NoChannel": of})
}

fn values(rows: &[Value]) -> Values {
    serde_json::from_value(json!({"rows": rows})).unwrap()
}

/// The bytes that `rows` give, by universe and address, and what is lost.
fn bytes(patch: &Patch, rows: &[Value]) -> (BTreeMap<(u32, u32), u8>, Value) {
    let places = Places::of(patch);
    let lowered = lower(&values(rows), &places);
    // a row is the same with and without the others
    let alone = |row: &Value| lower(&values(std::slice::from_ref(row)), &places).rows;
    let each: Vec<_> = rows.iter().flat_map(alone).collect();
    assert_eq!(lowered.rows, each, "{rows:?}");
    let mut bytes = BTreeMap::new();
    let mut set = |at: u32, value| bytes.insert((at / 512 + 1, at % 512 + 1), value);
    for (light, values) in &lowered.all {
        for (field, word) in patch.fields(*light).unwrap().offers(values) {
            let [high, low] = word.to_be_bytes();
            match field {
                Field::Byte(at) => {
                    set(at, high);
                }
                Field::Word(pair) => {
                    set(pair.coarse, high);
                    set(pair.fine, low);
                }
            }
        }
    }
    for &(at, value) in &lowered.raw {
        set(at, value);
    }
    (bytes, json!(lowered.lost))
}

/// The first channel of a run, by universe and address, and its bytes.
type Run<'a> = ((u32, u32), &'a [u8]);

/// Each byte of `runs` is there, each other one that is there is 0, and with no run there is none.
fn check(name: &str, patch: &Patch, rows: &[Value], runs: &[Run], gone: &Value) {
    let (seen, lost) = bytes(patch, rows);
    let mut wanted = BTreeMap::new();
    for ((universe, first), bytes) in runs {
        wanted.extend(
            (*first..)
                .zip(*bytes)
                .map(|(at, byte)| ((*universe, at), *byte)),
        );
    }
    if !wanted.is_empty() {
        let others = seen.keys().filter(|at| !wanted.contains_key(at));
        let others: Vec<_> = others.map(|at| (*at, 0)).collect();
        wanted.extend(others);
    }
    assert_eq!(seen, wanted, "{name}");
    assert_eq!(lost, *gone, "{name}: lost");
}

/// The name of a case, its rows, its bytes and what is lost.
type Case<'a> = (&'a str, Vec<Value>, Vec<Run<'a>>, Value);

fn check_each(patch: &Patch, cases: &[Case]) {
    for (name, rows, runs, gone) in cases {
        check(name, patch, rows, runs, gone);
    }
}

#[test]
fn each_type_gives_a_row_on_its_own_channels() {
    let (mover, strobe) = (|| f(1), || f(5));
    let red = || colour(100, 0, 0);
    let white = || colour(100, 100, 100);
    let gobo = |is: Value| choice(json!({"Gobo": 2}), json!({"Gobo": is}));
    let raw = |channel: u16, value: u8| json!({"Raw": {"channel": channel, "value": value}});
    let no = |fixture: u32, row: usize, of: &str| lost(f(fixture), row, no_channel(json!(of)));
    // the red LED of each of the 10 heads of the Ball, from 38 on
    let ball = [255, 0, 0, 0].repeat(10);
    let look = || {
        vec![
            row(&[g(0)], intensity(100)),
            row(&[g(0)], red()),
            row(&[mover()], aim(270, 95)),
        ]
    };
    let shown = |of_the_strobe: &'static [u8]| -> Vec<Run> {
        vec![
            ((1, 1), &[128, 0, 128, 0]),
            ((1, 6), &[255]),
            ((1, 8), &[18]),
            ((1, 14), &[255]),
            ((1, 16), &[255, 0, 0, 0]),
            ((1, 36), &[255]),
            ((1, 38), &ball),
            ((1, 81), of_the_strobe),
        ]
    };
    let only_red = |of_the_strobe: &'static [u8]| -> Vec<Run> {
        vec![
            ((1, 8), &[18]),
            ((1, 16), &[255, 0, 0, 0]),
            ((1, 38), &ball),
            ((1, 81), of_the_strobe),
        ]
    };
    // the haze machine is not in All, and the UV wash has only a dimmer
    let of_the_look = json!([no(3, 1, "Colour")]);
    let no_red = |row: usize| json!([no(3, row, "Colour")]);
    let pulse = json!({"NoChoice": {"Flash": {"kind": "Pulse"}}});
    let unknown = json!({"Gobo": {"picture": "Others/none.svg", "slot": 5}});
    let cases: Vec<Case> = vec![
        (
            "all red and the Mover aimed",
            look(),
            shown(&[255, 0, 0, 0, 0]),
            of_the_look.clone(),
        ),
        (
            "then the Strobe white: its 2 white LEDs",
            [look(), vec![row(&[strobe()], white())]].concat(),
            shown(&[0, 0, 0, 255, 255]),
            of_the_look,
        ),
        (
            "a white Strobe and all red: the fixture has priority over All",
            vec![row(&[strobe()], white()), row(&[g(0)], red())],
            only_red(&[0, 0, 0, 255, 255]),
            no_red(1),
        ),
        (
            "a lamp with no colour is on in white, and dark in a colour",
            vec![row(&[f(3)], intensity(100)), row(&[f(3)], white())],
            vec![((1, 27), &[255])],
            json!([no(3, 1, "Colour")]),
        ),
        (
            "3 rows: the last one that names the Strobe",
            vec![
                row(&[strobe()], colour(0, 0, 100)),
                row(&[g(0)], red()),
                row(&[strobe()], colour(0, 100, 0)),
            ],
            only_red(&[0, 255, 0, 0, 0]),
            no_red(1),
        ),
        (
            "a part of the colour after the colour",
            vec![
                row(&[strobe()], red()),
                row(&[strobe()], amount(line(8), 50)),
            ],
            vec![((1, 81), &[255, 0, 0, 0, 128])],
            json!([]),
        ),
        (
            "a part of the colour before the colour",
            vec![
                row(&[strobe()], amount(line(8), 50)),
                row(&[strobe()], red()),
            ],
            vec![((1, 81), &[255, 0, 0, 0, 0])],
            json!([]),
        ),
        (
            "an intensity scales a colour of another row, with no dimmer",
            vec![row(&[strobe()], red()), row(&[strobe()], intensity(50))],
            vec![((1, 81), &[128, 0, 0, 0, 0])],
            json!([]),
        ),
        (
            "an intensity alone is no byte and is not lost, with no dimmer",
            vec![row(&[strobe()], intensity(100))],
            vec![],
            json!([]),
        ),
        (
            "a gobo with its picture, a prism and the focus",
            vec![
                row(
                    &[mover()],
                    gobo(json!({"picture": "Others/gobo00027.svg", "slot": 5})),
                ),
                row(&[mover()], choice(line(23), json!({"Prism": {"faces": 0}}))),
                row(&[mover()], amount(line(19), 50)),
            ],
            vec![((1, 10), &[42]), ((1, 12), &[128]), ((1, 13), &[69])],
            json!([]),
        ),
        (
            "a gobo with no picture is its slot",
            vec![row(&[mover()], gobo(json!({"slot": 5})))],
            vec![((1, 10), &[42])],
            json!([]),
        ),
        (
            "a gobo that shakes, and a wheel and a prism that turn",
            vec![
                row(&[mover()], {
                    let picture = "Others/gobo00027.svg";
                    let shake = json!({"Shake": {"picture": picture, "slot": 5}});
                    at_amount(choice(json!({"Gobo": 2}), shake), 100)
                }),
                // the file goes from fast to slow
                row(&[mover()], turn(json!({"Gobo": 1}), "Clockwise", 0)),
                row(&[mover()], turn(line(23), "Clockwise", 100)),
            ],
            vec![((1, 9), &[199]), ((1, 10), &[117]), ((1, 13), &[255])],
            json!([]),
        ),
        (
            "a gobo of the fixture takes the place of the shake of the group",
            vec![
                row(
                    &[g(0)],
                    choice(json!({"Gobo": 2}), json!({"Shake": {"slot": 5}})),
                ),
                row(&[mover()], gobo(json!({"slot": 5}))),
            ],
            vec![((1, 10), &[42])],
            json!([3, 4, 5].map(|id| lost(f(id), 0, no_channel(json!({"Gobo": 2}))))),
        ),
        (
            "a picture that the wheel does not have",
            vec![row(&[mover()], gobo(unknown["Gobo"].clone()))],
            vec![],
            json!([lost(mover(), 0, json!({"NoChoice": unknown}))]),
        ),
        (
            "Open and Off",
            vec![
                row(&[mover()], choice(json!({"Gobo": 2}), json!("Open"))),
                row(&[mover(), strobe()], choice(line(25), json!("Open"))),
            ],
            vec![
                ((1, 7), &[4]),
                ((1, 10), &[3]),
                ((1, 15), &[4]),
                ((1, 86), &[4]),
            ],
            json!([]),
        ),
        (
            "a strobe on 2 types",
            vec![row(&[mover(), strobe()], flash("Strobe", 50))],
            vec![((1, 7), &[130]), ((1, 15), &[130]), ((1, 86), &[132])],
            json!([]),
        ),
        (
            "a pulse that no type has",
            vec![row(&[mover(), strobe()], flash("Pulse", 50))],
            vec![],
            json!([lost(mover(), 0, pulse.clone()), lost(strobe(), 0, pulse)]),
        ),
        (
            "a position on a fixture that does not move",
            vec![row(&[strobe()], aim(90, 0))],
            vec![],
            json!([no(5, 0, "Position")]),
        ),
        (
            "the Spot of the Mover, with its wheel",
            vec![row(&[part(mover(), 1)], red())],
            vec![((1, 8), &[18])],
            json!([]),
        ),
        (
            "the Wash of the Mover, with its LEDs",
            vec![row(&[part(mover(), 2)], red())],
            vec![((1, 16), &[255, 0, 0, 0])],
            json!([]),
        ),
        (
            "a head that is not there, one that does not move, and a fixture that is gone",
            vec![
                row(&[part(mover(), 3)], red()),
                row(&[part(mover(), 1)], aim(270, 95)),
                row(&[f(99)], red()),
            ],
            vec![],
            json!([
                lost(part(mover(), 3), 0, json!("NoPart")),
                lost(part(mover(), 1), 1, no_channel(json!("Position"))),
                lost(f(99), 2, json!("NotInShow")),
            ]),
        ),
        (
            "raw channels lie over each other value",
            vec![
                row(&[mover()], raw(6, 10)),
                row(&[mover()], raw(22, 40)),
                row(&[mover()], intensity(100)),
                row(&[f(2)], raw(1, 200)),
            ],
            vec![
                ((1, 6), &[10]),
                ((1, 14), &[255]),
                ((1, 22), &[40]),
                ((1, 25), &[200]),
            ],
            json!([]),
        ),
        (
            "a channel that the type does not have",
            vec![row(&[strobe()], raw(8, 10))],
            vec![],
            json!([lost(strobe(), 0, no_channel(json!({"Raw": 8})))]),
        ),
    ];
    check_each(&garage(), &cases);
}

/// Place i of n gets the first value and i of n - 1 parts of the way to the last one, to a
/// ten-thousandth of a degree or a percent, and then the nearest of the 65,536 steps of the channel.
#[test]
fn a_spread_counts_places_in_their_order() {
    let [p180, p240, p300, p360]: [&[u8]; 4] = [
        &[85, 85, 96, 154],
        &[113, 199, 96, 154],
        &[142, 56, 96, 154],
        &[170, 170, 96, 154],
    ];
    let four = || [f(1), f(2), f(3), f(4)];
    let red_to_blue =
        |on: Vec<Value>| json!({"on": on, "what": colour(100, 0, 0), "to": colour(0, 0, 100)});
    let (strip, panel) = ([255, 0, 0, 0].repeat(10), [0, 0, 255].repeat(8));
    let no_part = |on: Value| json!([lost(on, 0, json!("NoPart"))]);
    let random = json!({"Flash": {"kind": "Strobe", "random": true}});
    let cases: Vec<Case> = vec![
        (
            "4 fixtures",
            vec![spread(&four(), aim(180, 100), aim(360, 100))],
            vec![
                ((1, 1), p180),
                ((1, 17), p240),
                ((1, 33), p300),
                ((1, 49), p360),
            ],
            json!([]),
        ),
        (
            "4 fixtures, and the last value is less",
            vec![spread(&four(), aim(360, 100), aim(180, 100))],
            vec![
                ((1, 1), p360),
                ((1, 17), p300),
                ((1, 33), p240),
                ((1, 49), p180),
            ],
            json!([]),
        ),
        (
            "2 fixtures, not in the order of the patch",
            vec![spread(&[f(3), f(1)], aim(180, 100), aim(360, 100))],
            vec![((1, 1), p360), ((1, 33), p180)],
            json!([]),
        ),
        (
            "1 fixture",
            vec![spread(&[f(2)], aim(180, 100), aim(360, 100))],
            vec![((1, 17), p180)],
            json!([]),
        ),
        (
            "a group in the order of its grid: 2, 3, 4, 1",
            vec![spread(&[g(1)], aim(180, 100), aim(360, 100))],
            vec![
                ((1, 17), p180),
                ((1, 33), p240),
                ((1, 49), p300),
                ((1, 1), p360),
            ],
            json!([]),
        ),
        (
            "a fixture that is named 2 times is 1 place, the first one",
            vec![spread(&[g(1), f(2)], aim(180, 100), aim(360, 100))],
            vec![
                ((1, 17), p180),
                ((1, 33), p240),
                ((1, 49), p300),
                ((1, 1), p360),
            ],
            json!([]),
        ),
        (
            "1 place of a group",
            vec![row(&[part(g(1), 4)], aim(180, 100))],
            vec![((1, 1), p180)],
            json!([]),
        ),
        (
            "a place that the group does not have",
            vec![row(&[part(g(1), 5)], aim(180, 100))],
            vec![],
            no_part(part(g(1), 5)),
        ),
        (
            "thirds of a percent",
            vec![spread(&four(), intensity(0), intensity(100))],
            vec![
                ((1, 7), &[0]),
                ((1, 23), &[85]),
                ((1, 39), &[170]),
                ((1, 55), &[255]),
            ],
            json!([]),
        ),
        (
            "3 pixels of a strip",
            vec![red_to_blue(
                (1..=3).map(|pixel| part(f(5), pixel)).collect(),
            )],
            vec![((2, 1), &[255, 0, 0, 0, 128, 0, 128, 0, 0, 0, 255, 0])],
            json!([]),
        ),
        (
            "2 fixtures with pixels: each fixture is 1 place",
            vec![red_to_blue(vec![f(5), f(6)])],
            vec![((2, 1), &strip), ((3, 1), &panel)],
            json!([]),
        ),
        (
            "the pixel in row 2 and column 3 of a panel",
            vec![row(&[part(f(6), 1 + 1024 + 2)], colour(100, 0, 0))],
            vec![((3, 19), &[255, 0, 0])],
            json!([]),
        ),
        (
            "a row that the panel does not have",
            vec![row(&[part(f(6), 1 + 2 * 1024)], colour(100, 0, 0))],
            vec![],
            no_part(part(f(6), 1 + 2 * 1024)),
        ),
        (
            "past the end of 540 degrees, and inside 630",
            vec![row(&[f(1), f(7)], aim(600, 100))],
            vec![((1, 1), &[255, 255, 96, 154]), ((1, 101), &[243, 94])],
            json!([lost(f(1), 0, json!("PastTheEnd"))]),
        ),
        (
            "Pulse and the prisms of the Focus Spot",
            vec![
                row(&[f(7)], flash("Pulse", 50)),
                row(&[f(7)], choice(line(23), json!({"Prism": {"faces": 6}}))),
                row(&[f(7)], choice(line(24), json!("Open"))),
            ],
            vec![((1, 106), &[144]), ((1, 108), &[143]), ((1, 110), &[15])],
            json!([]),
        ),
        (
            "Random with no amount: the middle of its range",
            vec![row(&[f(7)], choice(line(25), random))],
            vec![((1, 106), &[207])],
            json!([]),
        ),
    ];
    check_each(&heads(), &cases);
}

/// Each press after the other: the last one counts for all that is in its place.
#[test]
fn a_press_on_a_larger_place_counts_for_what_is_inside_it() {
    let white = || colour(100, 100, 100);
    let red = || colour(100, 0, 0);
    let (strobe, all) = (|| f(5), || g(0));
    // (the presses, the Strobe after them)
    let cases = [
        (vec![(strobe(), white()), (all(), red())], [255, 0, 0, 0, 0]),
        (
            vec![(all(), red()), (strobe(), white())],
            [0, 0, 0, 255, 255],
        ),
        (
            vec![(all(), red()), (strobe(), white()), (all(), red())],
            [255, 0, 0, 0, 0],
        ),
    ];
    let patch = garage();
    let places = Places::of(&patch);
    for (presses, strobe) in cases {
        let mut held = Values::default();
        for (on, what) in &presses {
            let new = values(&[row(std::slice::from_ref(on), what.clone())]);
            held.put(
                new,
                &|of| places.inside(of),
                patch.controls().parts(),
                &|_| None,
            );
        }
        let rows = json!(held)["rows"].as_array().unwrap().clone();
        let (seen, _) = bytes(&patch, &rows);
        let shown: Vec<u8> = (81..=85).map(|at| seen[&(1, at)]).collect();
        assert_eq!(shown, strobe, "{presses:?}");
    }
}
