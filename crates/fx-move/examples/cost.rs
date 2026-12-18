//! The time of one call of `Move::offset`, as the tick will call it for each head.
//!
//! 1 million calls go through the 9 shapes, 16 heads and a phase that grows. The mean comes from
//! one clock around all calls. The ranks and the largest come from a clock around each call, so
//! they include the time and the step of the clock, and each stop of the thread by the system.
//! Run: cargo run --release --example cost

use std::hint::black_box;
use std::time::{Duration, Instant};

use fx_move::{Move, Shape};

const CALLS: u32 = 1_000_000;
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

fn main() {
    let effects = SHAPES.map(|shape| Move {
        shape,
        width: 540.0,
        height: 270.0,
        turn: 30.0,
        spread: 1.0,
    });
    let call = |n: u32| {
        let effect = &effects[n as usize % effects.len()];
        black_box(effect).offset(
            black_box(f64::from(n) * 1e-4),
            black_box((n % 16) as u16),
            black_box(16),
        )
    };

    let start = Instant::now();
    for n in 0..CALLS {
        black_box(call(n));
    }
    let all = start.elapsed();

    let mut each: Vec<Duration> = (0..CALLS)
        .map(|n| {
            let start = Instant::now();
            black_box(call(n));
            start.elapsed()
        })
        .collect();
    each.sort_unstable();
    let rank =
        |part: f64| each[((f64::from(CALLS) * part) as usize).min(each.len() - 1)].as_nanos();
    println!(
        "{CALLS} calls: mean {:.1} ns; one clock around each call: median {} ns, 99.9% {} ns, 99.99% {} ns, largest {} ns",
        all.as_nanos() as f64 / f64::from(CALLS),
        rank(0.5),
        rank(0.999),
        rank(0.9999),
        rank(1.0),
    );
}
