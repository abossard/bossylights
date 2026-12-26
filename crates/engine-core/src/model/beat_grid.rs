//! The beat grids of a song: one for each source that has one. The Song list in `crates/wire`
//! and the show file in `crates/show-file` hold them.

use crate::SelectedGrid;
use serde::{Deserialize, Serialize};

/// A beat grid: where bar 1 is and how long a beat is, both in ms. The beat after bar 1 is
/// one period later, and so on to the end of the song (A 187).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct BeatGrid {
    /// The time of bar 1, in ms from the start of the song.
    pub bar_1_ms: f64,
    /// The time between 2 beats, in ms. It can have a fraction: 128 BPM is 468.75 ms.
    pub period_ms: f64,
}

/// The beat grid of each source that has one: VirtualDJ, the analysis and the BPM tag. A
/// source that has none is `None` (A 187).
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct BeatGrids {
    /// The beat grid that VirtualDJ gives.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub virtualdj: Option<BeatGrid>,
    /// The beat grid that the analysis of the song gives.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub analysis: Option<BeatGrid>,
    /// The beat grid that the BPM tag of the file gives.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub tag: Option<BeatGrid>,
}

impl BeatGrids {
    /// The grid of each source that has one, in the order in which they count while no other program
    /// made data for the song.
    pub fn all(&self) -> impl Iterator<Item = (SelectedGrid, BeatGrid)> + use<> {
        [
            (SelectedGrid::VirtualDj, self.virtualdj),
            (SelectedGrid::Analysis, self.analysis),
            (SelectedGrid::Tag, self.tag),
        ]
        .into_iter()
        .filter_map(|(from, grid)| Some((from, grid?)))
    }
}
