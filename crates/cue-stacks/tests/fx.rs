//! The FX of the programmer from their rows to the bytes. A script gives the picture that the test says, and
//! the bytes are calculated by hand from it.

use cue_stacks::light::{Frame, FxFrame, Live, Plans, ScriptOf, Scripts, Size, light};
use cue_stacks::{FxDrawing, ProgrammerFx, RowFx};
use engine_core::{
    ChannelNumbers, FixtureOptions, GridCell, Lights, Member, Members, PatchCommand, Priority,
    RawHolds, Rows, Text, Universes,
};
use rig::{FieldPlan, Patch, Placed, Places};
use serde_json::{Value, json};
use show::{FxRow, Show, Values};
use std::collections::BTreeMap;
use std::num::{NonZeroU16, NonZeroU32};
use std::sync::Arc;

const HEX: (&str, &str) = ("American_DJ/American-DJ-WiFly-EXR-HEX5-IP.qxf", "6 Channel");
const BALL: (&str, &str) = (
    "Stairville/Stairville-Beam-Ball-100-Quad-LED.qxf",
    "49-Channel",
);
const SPOT: (&str, &str) = ("American_DJ/American-DJ-Focus-Spot-4Z.qxf", "16 Channel");

/// 3 fixtures with red, green, blue, white, amber and UV from the channels 1, 7 and 13, and a moving head
/// from channel 101. The fixtures have the numbers 1 to 4, and `more` comes after them.
fn rig(more: &[((&str, &str), u16)]) -> Patch {
    let of = |(file, mode): (&str, &str)| {
        let path = format!(
            "{}/../../fixtures/qlcplus/{file}",
            env!("CARGO_MANIFEST_DIR")
        );
        let fixture = fixture_library::parse(file, &std::fs::read(path).unwrap()).unwrap();
        fixture
            .modes
            .into_iter()
            .find(|own| own.name == mode)
            .unwrap()
    };
    let places = [(HEX, 1), (HEX, 7), (HEX, 13), (SPOT, 101)];
    let placed = (1..)
        .zip(places.iter().chain(more).copied())
        .map(|(number, (kind, address))| Placed {
            fixture: NonZeroU16::new(number).unwrap(),
            name: format!("Lamp {number}"),
            user_number: NonZeroU32::new(number.into()).unwrap(),
            maker: "Maker".into(),
            model: kind.0.into(),
            mode: of(kind),
            at: ChannelNumbers {
                universe: 1,
                address,
            },
            wiring: Default::default(),
            first: number.into(),
            options: FixtureOptions::default(),
        });
    Patch::new(Universes::ONE, Lights::MOST)
        .restore(placed.collect())
        .unwrap_or_else(|(_, why)| panic!("{why:?}"))
}

/// The picture of each script by the name of its file, and the size that the FX asked for.
struct Pictures {
    of: BTreeMap<&'static str, Vec<[u8; 3]>>,
    places: BTreeMap<usize, Vec<[u8; 3]>>,
    sizes: Vec<(u16, u16)>,
}

impl Scripts for Pictures {
    fn ask(&mut self, at: (usize, u64), _: ScriptOf, drawing: &Arc<FxDrawing>, _: FxFrame) {
        self.sizes.push((drawing.columns, drawing.rows));
        let picture = self.of.get(drawing.file.as_str());
        self.places
            .insert(at.0, picture.cloned().unwrap_or_default());
    }

    fn shown(&self, place: usize) -> &[[u8; 3]] {
        self.places.get(&place).map_or(&[], Vec::as_slice)
    }
}

/// The bytes of universe 1 with these rows of FX and nothing else, and the sizes of the pictures.
fn shown(rows: &Value, pictures: &[(&'static str, Vec<[u8; 3]>)]) -> (Vec<u8>, Vec<(u16, u16)>) {
    shown_on(&rig(&[]), rows, pictures)
}

fn shown_on(
    patch: &Patch,
    rows: &Value,
    pictures: &[(&'static str, Vec<[u8; 3]>)],
) -> (Vec<u8>, Vec<(u16, u16)>) {
    let rows: Vec<FxRow> = serde_json::from_value(rows.clone()).unwrap();
    let rows = RowFx::all(&rows, &|_| None);
    let table = patch.prepare();
    let (size, none) = (Size::of(&table, 0), Size::default());
    let mut frame = Frame::new(&size, &none);
    frame.follow(&FieldPlan::default(), &table);
    let mut plans = Plans::new(0);
    plans.table = table;
    plans.programmer = Some(Arc::new(ProgrammerFx::of(&rows, patch, |_| false)));
    let mut live = Live::new(Priority::RealTime, &size, &none);
    let raw = RawHolds::new(&size.rows, &Rows::default());
    let mut scripts = Pictures {
        of: pictures.iter().cloned().collect(),
        places: BTreeMap::new(),
        sizes: Vec::new(),
    };
    light(&plans, &mut live, &raw, (&mut scripts, &mut ()), &mut frame);
    let levels = frame.channels.values(0).unwrap();
    (levels.0.to_vec(), scripts.sizes)
}

fn lamp(id: u32) -> Value {
    json!({"kind": "Fixture", "id": id})
}

fn all() -> Value {
    json!([{"kind": "Group", "id": 0}])
}

fn script(key: u32, file: &str, more: Value) -> Value {
    let mut layer = json!({"key": key, "draws": {"Script": file}});
    let more = more.as_object().unwrap().clone();
    layer.as_object_mut().unwrap().extend(more);
    layer
}

fn fx(layers: Value, drives: Value, white: &str) -> Value {
    json!({"Own": {"layers": layers, "drives": drives, "white": white}})
}

#[test]
fn the_picture_sets_only_the_channels_that_the_fx_drives() {
    const A: [u8; 3] = [51, 102, 204];
    let one = |more: Value| json!([script(1, "a.js", more)]);
    let two = |more: Value| json!([script(1, "a.js", json!({})), script(2, "b.js", more)]);
    let colour = || json!(["Colour"]);
    let (amber, uv) = (json!({"Control": 10}), json!({"Control": 14}));
    // (the layers, what the FX drives, the white, the picture of the second layer, red to UV)
    let cases = [
        (one(json!({})), colour(), "Rgb", A, [51, 102, 204, 0, 0, 0]),
        // the white takes the part that red, green and blue have together
        (one(json!({})), colour(), "Rgbw", A, [0, 51, 153, 51, 0, 0]),
        // the brightest part of the picture goes to each other channel
        (
            one(json!({})),
            json!([amber, uv]),
            "Rgb",
            A,
            [0, 0, 0, 0, 204, 204],
        ),
        (
            one(json!({})),
            json!(["Colour", uv]),
            "Rgb",
            A,
            [51, 102, 204, 0, 0, 204],
        ),
        (
            one(json!({"level": 50})),
            colour(),
            "Rgb",
            A,
            [26, 51, 102, 0, 0, 0],
        ),
        // the dimmer of a lamp with no colour: its white is as bright as the brightest part of the picture
        (
            one(json!({})),
            json!(["Intensity"]),
            "Rgb",
            A,
            [0, 0, 0, 204, 0, 0],
        ),
        // the second layer
        (
            two(json!({"join": "Add"})),
            colour(),
            "Rgb",
            [10, 200, 100],
            [61, 255, 255, 0, 0, 0],
        ),
        (
            two(json!({"join": "Add", "level": 50})),
            colour(),
            "Rgb",
            [100, 0, 0],
            [101, 102, 204, 0, 0, 0],
        ),
        (
            two(json!({"join": "Subtract"})),
            colour(),
            "Rgb",
            [255, 2, 4],
            [0, 100, 200, 0, 0, 0],
        ),
        (
            two(json!({"join": "Mask"})),
            colour(),
            "Rgb",
            [128; 3],
            [26, 51, 102, 0, 0, 0],
        ),
        (
            two(json!({"join": "Normal"})),
            colour(),
            "Rgb",
            [1, 2, 3],
            [1, 2, 3, 0, 0, 0],
        ),
        (
            two(json!({"on": false})),
            colour(),
            "Rgb",
            [255; 3],
            [51, 102, 204, 0, 0, 0],
        ),
        // it gives its brightness: a half of it on each colour below
        (
            two(json!({"gives": "Brightness"})),
            colour(),
            "Rgb",
            [128; 3],
            [26, 51, 102, 0, 0, 0],
        ),
    ];
    for (layers, drives, white, second, wanted) in cases {
        let row = json!([{"on": [lamp(2)], "fx": fx(layers.clone(), drives.clone(), white)}]);
        let (bytes, sizes) = shown(&row, &[("a.js", vec![A]), ("b.js", vec![second])]);
        let near = bytes[6..12]
            .iter()
            .zip(wanted)
            .all(|(is, was)| is.abs_diff(was) <= 1);
        assert!(
            near,
            "{layers} {drives} {white}: {:?} and not {wanted:?}",
            &bytes[6..12]
        );
        assert!(
            bytes[..6]
                .iter()
                .chain(&bytes[12..18])
                .all(|byte| *byte == 0)
        );
        assert!(sizes.iter().all(|size| *size == (1, 1)));
    }
}

/// Channel 6 of the moving head is its shutter: open from 32, and Strobe from 95 (slow) to 64. Channel 7 is
/// its dimmer.
#[test]
fn a_shutter_flashes_for_the_shape_strobe_and_is_open_with_little_light() {
    let (dimmer, shutter) = (json!("Intensity"), json!({"Control": 25}));
    let cases = [
        // half of the way from 95 to 64
        ("a.js", json!([shutter, dimmer]), 128, [79, 128]),
        ("a.js", json!([shutter]), 255, [64, 0]),
        // less than 5 %: open
        ("a.js", json!([shutter, dimmer]), 10, [47, 10]),
        // the light stays on, and the shutter does the flashes: 4 in 1 beat are 3 quarters of its way
        ("shapestrobe.js", json!([dimmer]), 0, [72, 255]),
        ("shapestrobe.js", json!([dimmer, shutter]), 0, [47, 0]),
    ];
    for (file, drives, light, wanted) in cases {
        let layers = json!([script(
            1,
            file,
            json!({"colours": [{"red": 100, "green": 100, "blue": 100}]})
        )]);
        let row = json!([{"on": [lamp(4)], "fx": fx(layers, drives.clone(), "Rgb")}]);
        let (bytes, _) = shown(&row, &[(file, vec![[light; 3]])]);
        let near = bytes[105..107]
            .iter()
            .zip(wanted)
            .all(|(is, was): (&u8, u8)| is.abs_diff(was) <= 1);
        assert!(
            near,
            "{file} {drives} {light}: {:?} and not {wanted:?}",
            &bytes[105..107]
        );
    }
}

/// By hand from the file of the ball: its dimmer is the channel 6, and the 10 heads have red, green, blue and
/// white from the channel 8.
#[test]
fn a_colour_opens_the_dimmer_that_the_heads_share() {
    let patch = rig(&[(BALL, 201)]);
    for (drives, dimmer) in [(json!(["Colour"]), 255), (json!([{"Control": 14}]), 0)] {
        let layers = json!([script(1, "a.js", json!({}))]);
        let row = json!([{"on": [lamp(5)], "fx": fx(layers, drives.clone(), "Rgb")}]);
        let (bytes, _) = shown_on(&patch, &row, &[("a.js", vec![[51, 102, 204]; 10])]);
        assert_eq!(bytes[205], dimmer, "{drives}");
        let red = if dimmer > 0 { 51 } else { 0 };
        assert_eq!(
            bytes[207..247].iter().step_by(4).max(),
            Some(&red),
            "{drives}"
        );
    }
}

/// Red of each of the 3 lamps.
#[test]
fn each_light_is_a_cell_of_the_picture_and_has_1_fx() {
    let of = |on: Value, file: &str| json!({"on": on, "fx": fx(json!([script(1, file, json!({}))]), json!(["Colour"]), "Rgb")});
    let lamps = || json!([lamp(1), lamp(2), lamp(3)]);
    let with = |mut row: Value, key: &str, value: Value| {
        row[key] = value;
        row
    };
    let grid = |mut row: Value| {
        row["fx"]["Own"]["grid"] =
            json!({"columns": 2, "rows": 2, "cells": [[lamp(1), 3], [lamp(2), 0]]});
        row
    };
    let off = json!({"on": [lamp(3)], "fx": "Off"});
    // (the rows, red of the lamps, the sizes)
    let cases = [
        (json!([of(lamps(), "a.js")]), [10, 20, 30], vec![(3, 1)]),
        (
            json!([of(json!([lamp(3), lamp(1)]), "a.js")]),
            [20, 0, 10],
            vec![(2, 1)],
        ),
        // lamp 3 has no cell, so it takes the first free one
        (
            json!([grid(of(lamps(), "a.js"))]),
            [40, 10, 20],
            vec![(2, 2)],
        ),
        // a lamp that leaves the FX leaves its cell empty
        (
            json!([with(of(lamps(), "a.js"), "without", json!([lamp(2)]))]),
            [10, 0, 30],
            vec![(3, 1)],
        ),
        // the later FX, but a fixture has priority over All
        (
            json!([of(lamps(), "a.js"), of(json!([lamp(2)]), "b.js")]),
            [10, 100, 30],
            vec![(3, 1), (1, 1)],
        ),
        (
            json!([of(json!([lamp(2)]), "b.js"), of(all(), "a.js")]),
            [10, 100, 30],
            vec![(1, 1), (4, 1)],
        ),
        (json!([of(lamps(), "a.js"), off]), [10, 20, 0], vec![(3, 1)]),
        (json!([off, of(all(), "a.js")]), [10, 20, 0], vec![(4, 1)]),
    ];
    for (rows, wanted, wanted_sizes) in cases {
        let picture = [10, 20, 30, 40].map(|red| [red, 0, 0]).to_vec();
        let (bytes, sizes) = shown(&rows, &[("a.js", picture), ("b.js", vec![[100, 0, 0]])]);
        assert_eq!([bytes[0], bytes[6], bytes[12]], wanted, "{rows}");
        assert_eq!(sizes, wanted_sizes, "{rows}");
    }
}

/// The groups "Three" and "Square" have the 3 lamps, and "Square" has lamp 1 in a second row. "Two" has the lamps 2 and 3.
#[test]
fn a_group_that_goes_leaves_its_light_on_its_fixtures() {
    let change = |patch: Patch, command| patch.update(command, &[]).unwrap().0.unwrap();
    let name = |name: &str| Text::new(name).unwrap();
    let group = |patch, of: &str, fixtures: &[u16]| {
        let members: Vec<_> = (fixtures.iter())
            .map(|&fixture| Member::Fixture { fixture })
            .collect();
        let members = Members::new(&members);
        change(
            patch,
            PatchCommand::SetGroup {
                name: name(of),
                members,
            },
        )
    };
    let patch = group(rig(&[]), "Three", &[3, 1, 2]);
    let patch = group(group(patch, "Square", &[1, 2, 3]), "Two", &[2, 3]);
    let square = name("Square");
    let patch = [
        PatchCommand::SetGroupGrid {
            name: square,
            columns: None,
            rows: Some(2),
        },
        PatchCommand::MoveInGroup {
            name: square,
            member: Member::Fixture { fixture: 1 },
            cell: GridCell(2, 2),
        },
    ]
    .into_iter()
    .fold(patch, change);
    let of = |name: &str| {
        let id = patch.groups().iter().find(|of| of.name == name).unwrap().id;
        json!({"kind": "Group", "id": id})
    };
    let (three, square, two) = (of("Three"), of("Square"), of("Two"));
    let paint = |on: &Value, file: &str| json!({"on": [on], "fx": fx(json!([script(1, file, json!({}))]), json!(["Colour"]), "Rgb")});
    let red = |on: &Value, red: u8| json!({"on": [on], "what": {"Colour": {"red": red, "green": 0, "blue": 0}}});
    let blue = |on: &Value, blue: u8| json!({"on": [on], "what": {"Colour": {"red": 0, "green": 0, "blue": blue}}});
    let spread = json!({"on": [three], "what": {"Amount": {"of": "Intensity", "at": 0}}, "to": {"Amount": {"of": "Intensity", "at": 100}}});
    let cases = [
        ("Three", json!({"rows": [], "fx": [paint(&three, "a.js")]})),
        (
            "Square",
            json!({"rows": [], "fx": [paint(&square, "a.js")]}),
        ),
        // the smaller group and the fixture have priority, also when their FX comes first
        (
            "Three",
            json!({"rows": [], "fx": [paint(&two, "b.js"), paint(&three, "a.js")]}),
        ),
        (
            "Three",
            json!({"rows": [], "fx": [paint(&lamp(1), "b.js"), paint(&three, "a.js")]}),
        ),
        (
            "Two",
            json!({"rows": [], "fx": [paint(&two, "b.js"), paint(&three, "a.js")]}),
        ),
        (
            "Three",
            json!({"rows": [red(&lamp(1), 10), blue(&two, 20), red(&three, 30)]}),
        ),
        (
            "Two",
            json!({"rows": [red(&lamp(3), 10), blue(&two, 20), red(&three, 30)]}),
        ),
        ("Three", json!({"rows": [spread, red(&two, 20)]})),
    ];
    for (gone, values) in cases {
        let before: Values = serde_json::from_value(values.clone()).unwrap();
        let id = of(gone)["id"].as_u64().unwrap() as u32;
        let after = rig::ungrouped(&before, id, &patch, &Show::default());
        let without = change(
            patch.clone(),
            PatchCommand::RemoveGroup { name: name(gone) },
        );
        let light = |values: &Values, patch: &Patch| {
            let fx = serde_json::to_value(&values.fx).unwrap();
            let picture = [10, 20, 30, 40].map(|red| [red, 0, 0]).to_vec();
            let pictures = [("a.js", picture), ("b.js", vec![[100, 0, 0], [110, 0, 0]])];
            (
                shown_on(patch, &fx, &pictures),
                rig::lower(values, &Places::of(patch)).all,
            )
        };
        let wanted = light(&before, &patch);
        assert!(
            !wanted.1.is_empty() || wanted.0.0.iter().any(|byte| *byte > 0),
            "{values}"
        );
        assert_eq!(light(&after, &without), wanted, "{gone} of {values}");
    }
}
