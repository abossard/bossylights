//! The time of one `push` over the test sounds: the mean, the 99.9 % value and the largest.
//!
//! `cargo run --release --example cost`. The time depends on the machine and its load.

#[allow(dead_code, reason = "the cost uses only a part of the sounds")]
#[path = "../tests/sounds/mod.rs"]
mod sounds;

use audio::{Analyser, Parameters};
use std::time::{Duration, Instant};

fn main() {
    let mut times = Vec::new();
    for id in sounds::IDS {
        let blocks = sounds::blocks(&sounds::samples(id));
        let mut analyser = Analyser::new(Parameters::default());
        for hop in &blocks {
            let start = Instant::now();
            std::hint::black_box(analyser.push(std::hint::black_box(hop)));
            times.push(start.elapsed());
        }
    }
    times.sort_unstable();
    let count = times.len();
    let mean = times.iter().sum::<Duration>() / u32::try_from(count).unwrap_or(u32::MAX);
    let at = |part: f64| {
        times
            .get(((count as f64 * part) as usize).min(count - 1))
            .copied()
    };
    let micros = |time: Option<Duration>| time.unwrap_or_default().as_secs_f64() * 1e6;
    println!(
        "{count} blocks of {} test sounds: mean {:.1} us, 99.9 % {:.1} us, largest {:.1} us, a block is 16,667 us",
        sounds::IDS.len(),
        mean.as_secs_f64() * 1e6,
        micros(at(0.999)),
        micros(times.last().copied()),
    );
}
