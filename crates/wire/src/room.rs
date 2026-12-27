//! The room of the Visualizer, as each window shows it (VISUALIZER-ROOM).

use alloc::vec::Vec;
use engine_core::room::{RoomSize, Thing};
use rig::Patch;
use rig::room::{Placed, Row, Shown, Venue};
use serde::Serialize;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct RoomPicture {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub size: RoomSize,
    /// The haze of the picture in percent.
    pub haze: u8,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub things: Vec<Thing>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub rows: Vec<Row>,
    /// The place of each fixture, by number.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub places: Vec<Placed>,
}

impl RoomPicture {
    pub fn of(venue: &Venue, patch: &Patch) -> Self {
        let Shown { size, rows, places } = venue.shown(patch);
        Self {
            size,
            haze: venue.room().haze,
            things: venue.things().to_vec(),
            rows,
            places,
        }
    }
}
