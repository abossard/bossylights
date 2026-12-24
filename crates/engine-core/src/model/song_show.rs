//! The words of the show of a song (SONG-SHOW): the label of a phase, the phases that a change of
//! This song is for, and the beat grid that the operator selected.

use serde::{Deserialize, Serialize};

/// What a phase is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum PhaseLabel {
    Intro,
    Buildup,
    Drop,
    Breakdown,
    Outro,
}

/// The phases of a song that a cue stack or a hit of This song is for, from the full song to one
/// phase: a later scope is narrower, and it wins.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum SongScope {
    /// The full song.
    Whole,
    /// Each phase with the label.
    Each {
        #[cfg_attr(feature = "ts", ts(inline))]
        label: PhaseLabel,
    },
    /// One phase: the phase `number` of the phases with the label, counted from 1.
    One {
        #[cfg_attr(feature = "ts", ts(inline))]
        label: PhaseLabel,
        number: u16,
    },
}

/// A cell of the view Phases: one list of cue stacks of the show of a song.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum PhaseCell {
    /// What the show file has for the phases with the label: the hit, else the cue stacks
    /// that run through the phase.
    Show {
        #[cfg_attr(feature = "ts", ts(inline))]
        label: PhaseLabel,
        hit: bool,
    },
    /// What This song has for the phases `of`: the hit, else the cue stacks.
    Song {
        #[cfg_attr(feature = "ts", ts(inline))]
        of: SongScope,
        hit: bool,
    },
}

/// One change of the cue stacks of the phases (SONG-SHOW). A change of This song is for the
/// open song.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PhaseEdit {
    /// The cue stack `look` comes into the cell, `alone` in place of each other one.
    Put {
        cell: PhaseCell,
        look: u16,
        alone: bool,
    },
    /// The cue stack `look` leaves the cell.
    Remove { cell: PhaseCell, look: u16 },
    /// No hit plays at the start of the phases `of` of this song.
    NoHit { of: SongScope, on: bool },
    /// The cue stacks of the show file do not play in the phases `of` of this song.
    Instead { of: SongScope, on: bool },
}

/// The beat grid that the operator selected for a song. The show file keeps it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum SelectedGrid {
    Bossylights,
    Musicky,
    VirtualDj,
    Analysis,
    Tag,
}
