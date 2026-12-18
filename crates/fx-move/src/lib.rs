// Formulas in this file come from Q Light Controller Plus, engine/src/efx.cpp.
// Copyright (C) Heikki Junnila, Massimo Callegari.
// Licensed under the Apache License, Version 2.0.
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.

//! A movement FX: it moves pan and tilt of each head of a group around the position below it.
//!
//! The crate gives the offset of pan and tilt in degrees, for a shape, a phase and a head of
//! the group. The engine adds the offset to the position below (decision M11). The crate knows
//! no fixture, no DMX value and no time. The shapes are the shapes of the EFX of the fork
//! (`qlcplus/engine/src/efx.cpp:387-504`).
#![no_std]
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

mod sine;

/// The path of a movement. Each shape is a shape of the fork's EFX with the same name.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Shape {
    Circle,
    Eight,
    Line,
    Line2,
    Diamond,
    Square,
    SquareChoppy,
    SquareTrue,
    Leaf,
}

/// A movement FX.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Move {
    pub shape: Shape,
    /// The full width of the path in degrees of pan.
    pub width: f32,
    /// The full height of the path in degrees of tilt.
    pub height: f32,
    /// The turn of the path in degrees, in the direction of the fork's rotation.
    pub turn: f32,
    /// The part of one cycle that the heads spread over: head k of n heads is spread * k / n
    /// of a cycle behind the first head. 0 moves all heads as one. 1 puts the heads at even
    /// places over the full cycle.
    pub spread: f32,
}

/// What to add to the position below, in degrees.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Offset {
    pub pan: f32,
    pub tilt: f32,
}

impl Move {
    /// The offset of one head. `phase` counts cycles: its fraction is the place on the path.
    /// `head` is the index of the head in the group, from 0. `heads` is the count of heads.
    /// The caller gives the direction and the start through `phase`: a falling phase runs the
    /// path backward, and a start offset is an addition to the phase, in cycles.
    pub fn offset(&self, phase: f64, head: u16, heads: u16) -> Offset {
        let heads = heads.max(1);
        let behind = number(f64::from(self.spread)) * f64::from(head % heads) / f64::from(heads);
        let place = fraction(fraction(number(phase)) - fraction(behind));
        let (x, y) = point(self.shape, place);
        // `rotateAndScale` of the fork, with no offset and no fade (efx.cpp:315-336). The width
        // of the fork is half of the path, so half of `width` takes its place.
        let (w, h) = (
            number(f64::from(self.width)) / 2.0,
            number(f64::from(self.height)) / 2.0,
        );
        let (sin_r, cos_r) = sine::sin_cos(fraction(number(f64::from(self.turn)) / 360.0));
        Offset {
            pan: (x * cos_r * w + y * sin_r * h) as f32,
            tilt: (-x * sin_r * w + y * cos_r * h) as f32,
        }
    }
}

/// The point of `shape` at `place`, a part of the cycle from 0 to 1. Each axis is in -1 to 1.
/// The fork's angle is `place` times 2 pi (efx.cpp:387-501).
fn point(shape: Shape, place: f64) -> (f64, f64) {
    let (sin, cos) = sine::sin_cos(place);
    match shape {
        // x = cos(t + pi/2), y = cos(t) (efx.cpp:393-394)
        Shape::Circle => (-sin, cos),
        // x = cos(2t + pi/2), y = cos(t) (efx.cpp:398-399)
        Shape::Eight => (-sine::sin_cos(fraction(place * 2.0)).0, cos),
        // x = y = cos(t) (efx.cpp:403-404)
        Shape::Line => (cos, cos),
        // x = y = t / pi - 1 (efx.cpp:408-409)
        Shape::Line2 => (place * 2.0 - 1.0, place * 2.0 - 1.0),
        // x = cos(t - pi/2)^3, y = cos(t)^3 (efx.cpp:413-414)
        Shape::Diamond => (sin * sin * sin, cos * cos * cos),
        // four sides, clockwise from the top left corner (efx.cpp:418-437)
        Shape::Square => match place {
            p if p < 0.25 => (p * 8.0 - 1.0, 1.0),
            p if p < 0.5 => (1.0, 1.0 - (p - 0.25) * 8.0),
            p if p < 0.75 => (1.0 - (p - 0.5) * 8.0, -1.0),
            p => (-1.0, (p - 0.75) * 8.0 - 1.0),
        },
        // x = round(cos(t)), y = round(sin(t)) (efx.cpp:441-442). The bounds are where the cosine
        // and the sine are 0.5 or -0.5, in twelfths of a cycle. `round` of C takes 0.5 away from 0.
        Shape::SquareChoppy => {
            let twelfths = place * 12.0;
            let x = match twelfths {
                t if t <= 2.0 || t >= 10.0 => 1.0,
                t if (4.0..=8.0).contains(&t) => -1.0,
                _ => 0.0,
            };
            let y = match twelfths {
                t if (1.0..=5.0).contains(&t) => 1.0,
                t if (7.0..=11.0).contains(&t) => -1.0,
                _ => 0.0,
            };
            (x, y)
        }
        // the four corners, one for each quarter of the cycle (efx.cpp:446-465)
        Shape::SquareTrue => match place {
            p if p < 0.25 => (1.0, 1.0),
            p if p < 0.5 => (1.0, -1.0),
            p if p < 0.75 => (-1.0, -1.0),
            _ => (-1.0, 1.0),
        },
        // x = cos(t + pi/2)^5, y = cos(t) (efx.cpp:469-470)
        Shape::Leaf => (-sin * sin * sin * sin * sin, cos),
    }
}

/// The value of an input: a value that is not a finite number counts as 0.
fn number(value: f64) -> f64 {
    if value.is_finite() { value } else { 0.0 }
}

/// The fraction of `value`: 0 to 1, 1 not included. A negative value wraps.
fn fraction(value: f64) -> f64 {
    // From 2^52 on, each `f64` is a whole number.
    const WHOLE: f64 = 4_503_599_627_370_496.0;
    if !(-WHOLE..WHOLE).contains(&value) {
        return 0.0;
    }
    let part = value - (value as i64) as f64; // exact: both have the same exponent or less
    let part = if part < 0.0 { part + 1.0 } else { part };
    // a very small negative part rounds up to 1: that place is 0
    if part < 1.0 { part } else { 0.0 }
}
