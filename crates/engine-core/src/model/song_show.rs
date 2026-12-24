//! The words of the show of a song (SONG-SHOW): the label of a phase, the phases that a change of
//! This song is for, a correction of the phases, and the beat grid that the operator selected.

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

/// One correction of the phases of the open song (PHASE-EDIT). The bars count from 0. A phase
/// always starts and ends on a bar, and it keeps 1 bar.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum PhaseChange {
    /// The time from the bar `at` to the end of its phase gets the label: with its own label at
    /// its start, the phase stays as it is. Bars with no phase get it up to the next phase.
    Put {
        at: u32,
        #[cfg_attr(feature = "ts", ts(inline))]
        label: PhaseLabel,
    },
    /// The border at the bar `from` goes to the bar `to`, or as far as it can.
    Move { from: u32, to: u32 },
    /// The phase that starts at the bar `at` goes: the one before it takes its time, and the next
    /// one for the first phase.
    Delete { at: u32 },
    /// The phase that starts at the bar `at` is again as the data gives it.
    Back { at: u32 },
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
