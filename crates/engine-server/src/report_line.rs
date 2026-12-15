//! The words of a report about an output, one source: the stop report of the process
//! (`main.rs`) and the hands-on examples take this file by its path.

#![allow(dead_code, reason = "each user takes its own part")]

use engine::Lateness;
use engine_core::Counters;
use engine_core::OFF_BEAT;

/// "lateness p99 120 µs, worst 3500 µs".
pub fn lateness(lateness: Lateness) -> String {
    format!(
        "lateness p99 {} µs, worst {} µs",
        lateness.p99.as_micros(),
        lateness.worst.as_micros()
    )
}

/// What an output counted and how late it was. The 2 ms is [`OFF_BEAT`], the one the
/// counter uses.
pub fn counts(c: Counters, late: Lateness) -> String {
    format!(
        "accepted {}, dropped {}, failed {}, off beat (> {} ms) {}, {}",
        c.accepted,
        c.dropped,
        c.failed,
        OFF_BEAT.as_millis(),
        c.off_beat,
        lateness(late)
    )
}

/// "the server failed while working on a device open; the picture says what is live".
pub fn failed(work: &str) -> String {
    format!("the server failed while working on {work}; the picture says what is live")
}
