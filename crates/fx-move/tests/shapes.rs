//! The rules of `Move::offset`: the places of the shapes, the spread over the heads, the wrap
//! of the phase, and the inputs that are not valid.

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

fn shape(shape: Shape) -> Move {
    Move {
        shape,
        width: 100.0,
        height: 60.0,
        turn: 0.0,
        spread: 0.0,
    }
}

/// Each shape at the start of each quarter of the cycle, with a width of 100 and a height of 60.
#[test]
fn each_shape_at_the_quarters() {
    #[rustfmt::skip]
    let cases: [(Shape, [[f32; 2]; 4]); 9] = [
        (Shape::Circle, [[0.0, 30.0], [-50.0, 0.0], [0.0, -30.0], [50.0, 0.0]]),
        (Shape::Eight, [[0.0, 30.0], [0.0, 0.0], [0.0, -30.0], [0.0, 0.0]]),
        (Shape::Line, [[50.0, 30.0], [0.0, 0.0], [-50.0, -30.0], [0.0, 0.0]]),
        (Shape::Line2, [[-50.0, -30.0], [-25.0, -15.0], [0.0, 0.0], [25.0, 15.0]]),
        (Shape::Diamond, [[0.0, 30.0], [50.0, 0.0], [0.0, -30.0], [-50.0, 0.0]]),
        (Shape::Square, [[-50.0, 30.0], [50.0, 30.0], [50.0, -30.0], [-50.0, -30.0]]),
        (Shape::SquareChoppy, [[50.0, 0.0], [0.0, 30.0], [-50.0, 0.0], [0.0, -30.0]]),
        (Shape::SquareTrue, [[50.0, 30.0], [50.0, -30.0], [-50.0, -30.0], [-50.0, 30.0]]),
        (Shape::Leaf, [[0.0, 30.0], [-50.0, 0.0], [0.0, -30.0], [50.0, 0.0]]),
    ];
    for (form, places) in cases {
        for (quarter, [pan, tilt]) in places.into_iter().enumerate() {
            let phase = quarter as f64 / 4.0;
            assert_eq!(
                shape(form).offset(phase, 0, 1),
                Offset { pan, tilt },
                "{form:?} at {phase}"
            );
        }
    }
}

/// Each shape stays inside half the width and half the height, and reaches each side but the
/// open end of `Line2` (2 * phase - 1 is below 1).
#[test]
fn each_shape_stays_inside_its_size() {
    for form in SHAPES {
        let (mut least, mut most) = ([0.0_f32; 2], [0.0_f32; 2]);
        for step in 0..4096 {
            let Offset { pan, tilt } = shape(form).offset(f64::from(step) / 4096.0, 0, 1);
            assert!(
                pan.abs() <= 50.0 && tilt.abs() <= 30.0,
                "{form:?} at {step} / 4096: {pan}, {tilt}"
            );
            least = [least[0].min(pan), least[1].min(tilt)];
            most = [most[0].max(pan), most[1].max(tilt)];
        }
        let reach = if form == Shape::Line2 {
            [49.9, 29.9]
        } else {
            [50.0, 30.0]
        };
        assert_eq!(least, [-50.0, -30.0], "{form:?}");
        assert!(
            most[0] >= reach[0] && most[1] >= reach[1],
            "{form:?}: {most:?}"
        );
    }
}

/// Head `k` of `n` heads is `spread * k / n` of a cycle behind the first head.
#[test]
fn the_spread_over_the_heads() {
    // (spread, head, heads, the phase of head 0 at the same place)
    #[rustfmt::skip]
    let cases = [
        (0.0, 3, 4, 0.0), (0.5, 0, 4, 0.0), (0.5, 3, 4, -0.375), (1.0, 0, 4, 0.0),
        (1.0, 1, 4, -0.25), (1.0, 3, 4, -0.75), (0.75, 1, 1, 0.0), (1.0, 0, 1, 0.0),
        (1.0, 999, 1000, -0.999), (1.0, 1, 1000, -0.001), (0.25, 2, 2, 0.0),
    ];
    for form in SHAPES {
        let effect = Move {
            spread: 0.0,
            ..shape(form)
        };
        for (spread, head, heads, behind) in cases {
            for phase in [0.0, 0.3, 0.8125] {
                let got = Move { spread, ..effect }.offset(phase, head, heads);
                let first = effect.offset(phase + behind, 0, 1);
                assert!(
                    near(got, first),
                    "{form:?}: spread {spread}, head {head} of {heads} at {phase}: {got:?}, head 0 at {}: {first:?}",
                    phase + behind
                );
            }
        }
    }
}

/// A phase that differs by whole cycles gives the same offset, also a negative phase.
#[test]
fn the_phase_wraps() {
    for form in SHAPES {
        let effect = Move {
            turn: 30.0,
            ..shape(form)
        };
        for phase in [0.0, 0.375, 0.8125] {
            let first = effect.offset(phase, 0, 1);
            for cycles in [-1000.0, -3.0, -1.0, 1.0, 2.0, 1000.0] {
                assert_eq!(
                    effect.offset(phase + cycles, 0, 1),
                    first,
                    "{form:?} at {phase} + {cycles}"
                );
            }
        }
    }
}

/// An input that is not valid gives the offset of a valid input, and never panics.
#[test]
fn the_inputs_that_are_not_valid() {
    let effect = Move {
        turn: 30.0,
        spread: 0.5,
        ..shape(Shape::Circle)
    };
    let (phase, head, heads) = (0.3, 1, 4);
    let start = effect.offset(0.0, head, heads);
    let at = |effect: Move| effect.offset(phase, head, heads);
    #[rustfmt::skip]
    let cases: [(&str, Offset, Offset); 14] = [
        ("phase NaN", effect.offset(f64::NAN, head, heads), start),
        ("phase infinite", effect.offset(f64::INFINITY, head, heads), start),
        ("phase minus infinite", effect.offset(f64::NEG_INFINITY, head, heads), start),
        ("phase 1e30", effect.offset(1e30, head, heads), start),
        ("width NaN", at(Move { width: f32::NAN, ..effect }), at(Move { width: 0.0, ..effect })),
        ("height infinite", at(Move { height: f32::INFINITY, ..effect }), at(Move { height: 0.0, ..effect })),
        ("turn NaN", at(Move { turn: f32::NAN, ..effect }), at(Move { turn: 0.0, ..effect })),
        ("turn 360", at(Move { turn: 360.0, ..effect }), at(Move { turn: 0.0, ..effect })),
        ("turn -90", at(Move { turn: -90.0, ..effect }), at(Move { turn: 270.0, ..effect })),
        ("spread NaN", at(Move { spread: f32::NAN, ..effect }), at(Move { spread: 0.0, ..effect })),
        ("spread 1e30", at(Move { spread: 1e30, ..effect }), at(Move { spread: 0.0, ..effect })),
        ("heads 0", effect.offset(phase, 0, 0), effect.offset(phase, 0, 1)),
        ("head 0 of 0", effect.offset(phase, 3, 0), effect.offset(phase, 0, 1)),
        ("head 6 of 4", effect.offset(phase, 6, 4), effect.offset(phase, 2, 4)),
    ];
    for (name, got, expected) in cases {
        assert_eq!(got, expected, "{name}");
    }
    let largest = Move {
        width: f32::MAX,
        height: f32::MAX,
        ..effect
    }
    .offset(phase, head, heads);
    assert!(
        largest.pan.is_finite() && largest.tilt.is_finite(),
        "{largest:?}"
    );
}

fn near(a: Offset, b: Offset) -> bool {
    (a.pan - b.pan).abs() <= 1e-4 && (a.tilt - b.tilt).abs() <= 1e-4
}
