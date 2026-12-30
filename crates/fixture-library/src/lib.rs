//! Fixture definitions as a model. QLC+ `.qxf` bytes go in, a [`Fixture`] comes out:
//! maker, model, type, and per mode the channels in order, each with what it does and
//! its ranges. Pixel layouts of bars and panels are part of it.
//!
//! This is a calculation crate: it reads no files and no clock. The caller reads the
//! bytes (see `examples/read_folder.rs`) and passes them to [`parse`].
//!
//! ```text
//! bytes + file name --parse--> Fixture (with its warnings) | Error { file, line, problem }
//! [Fixture] + words --search--> the matching fixtures, best first
//! ```
//!
//! What a channel does is a closed [`Function`]. A capability the list does not know is
//! kept as `Function::Other` with its original name, never dropped.
//!
//! What the Rig needs to make light come out:
//!
//! | Need | In the model |
//! |---|---|
//! | what a channel does, coarse or fine | [`Channel::function`], [`Channel::byte`]: every QLC+ channel preset |
//! | its value when nothing is said | [`Channel::default`], when the definition gives one |
//! | which way its values run | [`Channel::direction`]: faster, bigger, farther, more open |
//! | what a range does | [`Range::does`]: open, closed, strobe and its pace, a colour, rotation, prism, gobo and its picture, lamp, reset |
//! | the value of a shutter or strobe that lets light out | [`Channel::open`], one rule |
//! | pixels | [`Mode::pixels`]: each head's channels, all in the mode |
//! | beams in headless fixtures | [`Mode::beams`]: named dimmer sections corroborated by their shutters |
//! | how far it pans and tilts | [`Mode::degrees`] |
//!
//! Left out: lens, bulb and dimensions.

#![cfg_attr(not(any(test, feature = "ts")), no_std)] // tests and the TypeScript types may use std
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

extern crate alloc;

mod beams;
mod capability;
mod cells;
mod control;
mod error;
mod function;
mod group;
mod made;
mod model;
mod open;
mod read;
mod search;

pub use control::{Asks, Moves, Step, Want, Way};
pub use error::Error;
pub use model::{
    Byte, Channel, Degrees, Direction, Does, Fixture, Function, Hertz, Kind, Layout, LeftOut, Mode,
    Pace, Problem, Range, Refused, Rgb, Turn, Warning,
};
pub use open::Band;
pub use read::{MOST_BYTES, parse};
pub use search::search;
