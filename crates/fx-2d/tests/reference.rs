// Parts of this file come from engine/src/huematrix.cpp and
// engine/test/huematrix/huematrix_test.cpp of the QLC+ fork of the owner, https://github.com/abossard/qlcplus at commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4
// huematrix.cpp: Copyright (c) QLC+ contributors. huematrix_test.cpp has no copyright line.
// Both files are licensed under the Apache License, Version 2.0.
//! The crate against the reference of `oracle/transforms.mjs`, which runs the loops of the
//! fork on full maps, and against the fork's own test.

use fx_2d::{Along, Blend, Effect, Mirror, OnBeat, Placement, Selection, Turn};
use matrix_preview::{Cell, Channels, MatrixPreview};
use serde_json::Value;

fn number(value: &Value) -> u64 {
    value.as_u64().expect("a number")
}

fn colour(value: &Value) -> Cell {
    let rgb = number(value);
    Cell::rgb((rgb >> 16) as u8, (rgb >> 8) as u8, rgb as u8)
}

fn name<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().expect("a name")
}

/// The part that `Selection::Random` takes at this beat with this seed, as the public
/// interface shows it: a whiteout on a black grid of 1 column and 4 rows lights 1 row.
fn random_part(beat: f64, seed: u32) -> u16 {
    let probe = Placement {
        on_beat: Some(OnBeat {
            effect: Effect::Whiteout,
            selection: Selection::Random { seed },
            along: Along::Rows,
        }),
        ..Placement::default()
    };
    let black = MatrixPreview::new(1, 4, Channels::Rgb);
    let lit: Vec<u16> = (0..4)
        .filter(|&row| probe.cell(&black, beat, 0, row) == Cell::rgb(255, 255, 255))
        .collect();
    assert_eq!(lit.len(), 1, "Random lights 1 part of 4 rows");
    lit[0]
}

#[test]
fn each_cell_of_each_case_is_the_cell_of_the_fork() {
    let text = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/reference/transforms.json"
    ))
    .expect("the reference file");
    let reference: Value = serde_json::from_str(&text).expect("JSON");
    let cases = reference["cases"].as_array().expect("cases");
    let mut parts_seen = [false; 4];
    for (number_of_case, case) in cases.iter().enumerate() {
        let group = (
            number(&case["group"][0]) as u16,
            number(&case["group"][1]) as u16,
        );
        let turn = [Turn::None, Turn::Quarter, Turn::Half, Turn::ThreeQuarters]
            [number(&case["turn"]) as usize];
        let bits = number(&case["mirror"]);
        let blend = match name(case, "blend") {
            "Flip" => Blend::Flip,
            "Max" => Blend::Max,
            "Average" => Blend::Average,
            "Add" => Blend::Add,
            other => panic!("blend {other}"),
        };
        let beat = &case["beat"];
        // The beat of the desk: 2 bars on, and a fraction into the beat of the fork.
        let desk_beat = if beat.is_null() {
            0.0
        } else {
            8.25 + number(&beat["beatInBar"]) as f64
        };
        // Random: a seed for which the crate takes the part of this case.
        let seed = match beat.get("part") {
            Some(part) => {
                let part = number(part) as u16;
                parts_seen[usize::from(part)] = true;
                (0..1000)
                    .find(|&seed| random_part(desk_beat, seed) == part)
                    .expect("a seed for each part")
            }
            None => 0, // the other selections have no seed
        };

        let on_beat = (!beat.is_null()).then(|| OnBeat {
            effect: match name(beat, "effect") {
                "Mirror" => Effect::Mirror,
                "Invert" => Effect::Invert,
                "Blackout" => Effect::Blackout,
                "Whiteout" => Effect::Whiteout,
                other => panic!("effect {other}"),
            },
            selection: match name(beat, "selection") {
                "Downbeat" => Selection::Downbeat,
                "Walk" => Selection::Walk,
                "Random" => Selection::Random { seed },
                other => panic!("selection {other}"),
            },
            along: match name(beat, "along") {
                "Rows" => Along::Rows,
                "Columns" => Along::Columns,
                other => panic!("along {other}"),
            },
        });
        let placement = Placement {
            turn,
            mirror: Mirror {
                horizontal: bits & 1 != 0,
                vertical: bits & 2 != 0,
                blend,
            },
            on_beat,
        };

        let drawn = &case["frame"];
        let (columns, rows) = (
            number(&drawn["columns"]) as u16,
            number(&drawn["rows"]) as u16,
        );
        assert_eq!(
            placement.canvas(group.0, group.1),
            (columns, rows),
            "case {number_of_case}: canvas"
        );
        let mut frame = MatrixPreview::new(columns, rows, Channels::Rgb);
        let mut rgbw = MatrixPreview::new(columns, rows, Channels::Rgbw);
        for (index, value) in drawn["cells"].as_array().expect("cells").iter().enumerate() {
            frame.cells_mut()[index] = colour(value);
            rgbw.cells_mut()[index] = colour(value);
        }

        let out = case["out"].as_array().expect("out");
        assert_eq!(
            out.len(),
            usize::from(group.0) * usize::from(group.1),
            "case {number_of_case}: the size of the group"
        );
        for row in 0..group.1 {
            for column in 0..group.0 {
                let expected =
                    colour(&out[usize::from(row) * usize::from(group.0) + usize::from(column)]);
                let cell = placement.cell(&frame, desk_beat, column, row);
                assert_eq!(
                    cell, expected,
                    "case {number_of_case} (turn {turn:?}, mirror {bits}, {blend:?}, beat {beat}): column {column}, row {row}"
                );
                assert_eq!(
                    placement.cell(&frame, desk_beat, column, row),
                    cell,
                    "case {number_of_case}: 2 equal calls"
                );
                assert_eq!(
                    placement.cell(&rgbw, desk_beat, column, row),
                    cell,
                    "case {number_of_case}: an RGBW frame gives the cell of the RGB frame"
                );
            }
        }
        for (column, row) in [(group.0, 0), (0, group.1), (u16::MAX, u16::MAX)] {
            assert_eq!(
                placement.cell(&frame, desk_beat, column, row),
                Cell::default(),
                "case {number_of_case}: outside"
            );
        }
    }
    assert_eq!(
        parts_seen, [true; 4],
        "the reference has each part of Random"
    );
}

/// engine/test/huematrix/huematrix_test.cpp:1282-1307: Plain Color 0x00FF8000 on a map of
/// 4 by 3, rotation 1 to 3 by 4 with mirror 1 (MirrorFlip), then Blackout at beat 0 of 4.
/// The selection and the orientation are the defaults of the constructor, AllOnDownbeat and
/// Rows (huematrix.cpp:87-88). The fork test checks the sizes (1296-1297, 1301-1302,
/// 1306-1307). Beat 0 is not beatsPerBar - 1, so the colour stays (huematrix.cpp:1846).
/// The other rows of the table are the edges of the beat: NaN and a negative beat count as 0.
#[test]
fn the_fork_test_and_the_edges_of_the_beat() {
    let mut frame = MatrixPreview::new(4, 3, Channels::Rgb);
    frame.cells_mut().fill(Cell::rgb(0xFF, 0x80, 0x00));
    let placement = Placement {
        turn: Turn::Quarter,
        mirror: Mirror {
            horizontal: true,
            vertical: false,
            blend: Blend::Flip,
        },
        on_beat: Some(OnBeat {
            effect: Effect::Blackout,
            selection: Selection::Downbeat,
            along: Along::Rows,
        }),
    };
    assert_eq!(placement.canvas(3, 4), (4, 3));
    let orange = Cell::rgb(0xFF, 0x80, 0x00);
    let black = Cell::default();
    for (beat, inside) in [
        (0.0, orange),
        (f64::NAN, orange),
        (-3.5, orange),
        (-0.0, orange),
        (2.99, orange),
        (3.0, black),
        (7.5, black),
        (8.0, orange),
    ] {
        for row in 0..4 {
            for column in 0..3 {
                assert_eq!(
                    placement.cell(&frame, beat, column, row),
                    inside,
                    "beat {beat}: column {column}, row {row}"
                );
            }
        }
        assert_eq!(
            placement.cell(&frame, beat, 3, 0),
            black,
            "beat {beat}: column 3 is outside"
        );
        assert_eq!(
            placement.cell(&frame, beat, 0, 4),
            black,
            "beat {beat}: row 4 is outside"
        );
    }
    // No beat and no size makes a call fail.
    let wide = MatrixPreview::new(u16::MAX, 1, Channels::Rgbw);
    for beat in [f64::INFINITY, f64::NEG_INFINITY, f64::MAX, 1e300] {
        for column in [0, u16::MAX - 1, u16::MAX] {
            let _ = placement.cell(&wide, beat, column, 0);
            let _ = placement.cell(&wide, beat, 0, column);
        }
    }
}
