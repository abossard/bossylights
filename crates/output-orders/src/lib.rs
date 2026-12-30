//! Every order of events on the way from a press to the frame that a device takes. For
//! tests only: the product does not use this crate.
//!
//! Two checks, and neither is enough alone (@OUTPUT-MODEL):
//!
//! | Check | What runs | What it proves | What it does not prove |
//! |---|---|---|---|
//! | `tests/every_order.rs` | [`path`]: the steps of the threads as plain values, with the rules of `cutover.rs`, `life.rs` and `recovery.rs` | each rule holds in every order of the steps, or it shows the shortest order that breaks it | that [`path`] is the product: it is a copy |
//! | `tests/real_code/` | the product files, unchanged, on a computer that the test controls | what the real code does is a way through [`path`], and the rules hold there too. The tick thread allocates and frees no memory, and the memory that it was lent for plays and FX is freed | every order: each story runs in some of them |
//!
//! Both see one order of the writes in memory, the same for each thread. [`path`] lists what
//! it leaves out.

#![forbid(unsafe_code)]

#[path = "../../engine/src/cutover.rs"]
#[allow(dead_code, reason = "the engine uses the rest")]
mod cutover;
#[path = "../../engine/src/life.rs"]
#[allow(dead_code, reason = "the engine uses the rest")]
mod life;
#[path = "../../engine/src/recovery.rs"]
#[allow(dead_code, reason = "the engine uses the rest")]
mod recovery;

pub mod follow;
pub mod light;
pub mod path;
pub mod search;
pub mod words;
