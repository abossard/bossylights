// Formulas in this file come from Q Light Controller Plus, engine/src/efx.cpp.
// Copyright (C) Heikki Junnila, Massimo Callegari.
// Licensed under the Apache License, Version 2.0.
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
//
// Expected values in this file come from Q Light Controller Plus, engine/test/efx/efx_test.cpp.
// Copyright (c) Heikki Junnila, Massimo Callegari.
// Licensed under the Apache License, Version 2.0.
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.

//! `Move::offset` against the fork: the rows of `reference/shapes.json` from `oracle/shapes.mjs`,
//! and points that the fork's own test expects (`qlcplus/engine/test/efx/efx_test.cpp`).

use fx_move::{Move, Offset, Shape};

const SHAPES: [Shape; 9] = [
    Shape::Circle,
    Shape::Eight,
    Shape::Line,
    Shape::Line2,
    Shape::Diamond,
    Shape::Square,
    Shape::SquareChoppy,
    Shape::SquareTrue,
    Shape::Leaf,
];

/// The largest difference to the reference, in degrees. The crate calculates in `f64` and gives
/// `f32`. On a value below 512 degrees, one rounding to `f32` is at most 2^-24 * 512 = 3.1e-5
/// degrees. The sine of the crate adds below 1e-12 degrees. This tolerance is 82 times below one
/// step of a 16-bit pan of 540 degrees (0.0082 degrees).
const TOLERANCE: f64 = 1e-4;

/// Each row of the reference. The rows of "backward" hold the fork running backward at the
/// elapsed part of the cycle: the crate gets the phase of `backward_phase` for them.
#[test]
fn each_row_of_the_reference_matches_the_fork() {
    let file = include_str!("../reference/shapes.json");
    let rows = file.find("\"rows\"").expect("the file has rows");
    let backward = file
        .find("\"backward\"")
        .expect("the file has backward rows");
    let forward: fn(Shape, f64) -> f64 = |_, phase| phase;
    let tables = [
        ("rows", &file[rows + 6..backward], forward),
        ("backward", &file[backward + 10..], backward_phase),
    ];
    for (name, text, phase_of) in tables {
        let numbers: Vec<f64> = text
            .split(|c: char| matches!(c, '[' | ']' | ',' | ':' | '}') || c.is_whitespace())
            .filter(|token| !token.is_empty())
            .map(|token| token.parse().expect("each token is a number"))
            .collect();
        assert_eq!(numbers.len() % 10, 0);
        let mut worst = (0.0_f64, 0);
        for (index, row) in numbers.chunks(10).enumerate() {
            let &[
                shape,
                fork_phase,
                head,
                heads,
                width,
                height,
                turn,
                spread,
                pan,
                tilt,
            ] = row
            else {
                unreachable!("a chunk has 10 numbers");
            };
            let shape = SHAPES[shape as usize];
            let effect = Move {
                shape,
                width: width as f32,
                height: height as f32,
                turn: turn as f32,
                spread: spread as f32,
            };
            let phase = phase_of(shape, fork_phase);
            let got = effect.offset(phase, head as u16, heads as u16);
            let error = (f64::from(got.pan) - pan)
                .abs()
                .max((f64::from(got.tilt) - tilt).abs());
            assert!(
                error <= TOLERANCE,
                "{name} {index}: {effect:?} at {phase}, head {head} of {heads}: {got:?}, fork {pan}, {tilt}"
            );
            if error > worst.0 {
                worst = (error, index);
            }
        }
        println!(
            "{name}: {} rows, largest error {:e} degrees at row {}",
            numbers.len() / 10,
            worst.0,
            worst.1
        );
    }
}

/// The phase that moves the crate as the fork moves backward at the elapsed part `phase` of the
/// cycle: a falling phase. `Line` of the fork goes backward from the other end of the line, half a
/// cycle later (efx.cpp:356-357). The other shapes take `2 pi - angle` (efx.cpp:345-355).
fn backward_phase(shape: Shape, phase: f64) -> f64 {
    if shape == Shape::Line {
        0.5 - phase
    } else {
        -phase
    }
}

/// The fork's test draws each shape with a width and a height of 127 around 127 (`EFX` defaults,
/// efx_test.cpp:80-84), in 512 steps of one cycle (`EFX::preview`, efx.cpp:282-302), and rounds
/// each point. Step `4 * k` is the phase `k / 128`.
#[test]
fn the_points_of_the_fork_test() {
    #[rustfmt::skip]
    let cases: [(Shape, u16, [i32; 2], u32); 45] = [
        (Shape::Circle, 10, [67, 239], 649), (Shape::Circle, 37, [4, 96], 676), (Shape::Circle, 64, [127, 0], 703),
        (Shape::Circle, 101, [250, 158], 740), (Shape::Circle, 127, [133, 254], 766),
        (Shape::Eight, 10, [21, 239], 788), (Shape::Eight, 37, [187, 96], 815), (Shape::Eight, 64, [127, 0], 842),
        (Shape::Eight, 101, [187, 158], 879), (Shape::Eight, 127, [139, 254], 905),
        (Shape::Line, 10, [239, 239], 927), (Shape::Line, 37, [96, 96], 954), (Shape::Line, 64, [0, 0], 981),
        (Shape::Line, 101, [158, 158], 1018), (Shape::Line, 127, [254, 254], 1044),
        (Shape::Line2, 10, [20, 20], 1066), (Shape::Line2, 37, [73, 73], 1093), (Shape::Line2, 64, [127, 127], 1120),
        (Shape::Line2, 101, [200, 200], 1157), (Shape::Line2, 127, [252, 252], 1183),
        (Shape::Diamond, 10, [140, 214], 1205), (Shape::Diamond, 37, [243, 125], 1232), (Shape::Diamond, 64, [127, 0], 1259),
        (Shape::Diamond, 101, [11, 129], 1296), (Shape::Diamond, 127, [127, 254], 1322),
        (Shape::Square, 10, [79, 254], 1344), (Shape::Square, 37, [254, 214], 1371), (Shape::Square, 64, [254, 0], 1398),
        (Shape::Square, 101, [0, 40], 1435), (Shape::Square, 127, [0, 246], 1461),
        (Shape::SquareChoppy, 10, [254, 127], 1483), (Shape::SquareChoppy, 37, [127, 254], 1510), (Shape::SquareChoppy, 64, [0, 127], 1537),
        (Shape::SquareChoppy, 101, [127, 0], 1574), (Shape::SquareChoppy, 127, [254, 127], 1600),
        (Shape::SquareTrue, 10, [254, 254], 1622), (Shape::SquareTrue, 37, [254, 0], 1649), (Shape::SquareTrue, 64, [0, 0], 1676),
        (Shape::SquareTrue, 101, [0, 254], 1713), (Shape::SquareTrue, 127, [0, 254], 1739),
        (Shape::Leaf, 10, [124, 239], 1761), (Shape::Leaf, 37, [18, 96], 1788), (Shape::Leaf, 64, [127, 0], 1815),
        (Shape::Leaf, 101, [236, 158], 1852), (Shape::Leaf, 127, [127, 254], 1878),
    ];
    for (shape, k, expected, line) in cases {
        let effect = Move {
            shape,
            width: 254.0,
            height: 254.0,
            turn: 0.0,
            spread: 0.0,
        };
        let got = effect.offset(f64::from(k) / 128.0, 0, 1);
        assert_eq!(
            dmx(got),
            expected,
            "efx_test.cpp:{line}: {shape:?} at {k} / 128"
        );
    }
}

/// `EFX_Test::rotateAndScale` (efx_test.cpp:2325-2388) turns the circle's point at 1 / 50 of a
/// cycle (-0.125333, 0.992115) with a width and a height of 127 around 127.
#[test]
fn the_turns_of_the_fork_test() {
    let cases = [
        (0.0, [111, 253], 2343),
        (90.0, [253, 143], 2354),
        (180.0, [143, 1], 2365),
        (270.0, [1, 111], 2376),
        (45.0, [205, 227], 2387),
    ];
    for (turn, expected, line) in cases {
        let effect = Move {
            shape: Shape::Circle,
            width: 254.0,
            height: 254.0,
            turn,
            spread: 0.0,
        };
        assert_eq!(
            dmx(effect.offset(0.02, 0, 1)),
            expected,
            "efx_test.cpp:{line}: a turn of {turn}"
        );
    }
}

/// The point as the fork's test reads it: 127 plus the offset, rounded.
fn dmx(offset: Offset) -> [i32; 2] {
    [offset.pan, offset.tilt].map(|value| (127.0 + f64::from(value) + 0.5).floor() as i32)
}
