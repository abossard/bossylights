//! `crates/engine-core/src/clock.rs`, read in place: the oracle of `tests/old_engine_clock.rs`.
#![allow(
    dead_code,
    reason = "the oracle reads the whole file and uses a part of it"
)]

#[path = "../../../../../crates/engine-core/src/clock.rs"]
mod clock;

pub use clock::*;
