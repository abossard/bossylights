//! The words of the show of a song (SONG-SHOW): the label of a phase, the phases that a change of
//! This song is for, a correction of the phases, and the beat grid that the operator selected.

use crate::{ActionRuns, Real, StackRuns};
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

impl PhaseLabel {
    /// Each label, in the order of a song.
    pub const ALL: [Self; 5] = [
        Self::Intro,
        Self::Buildup,
        Self::Drop,
        Self::Breakdown,
        Self::Outro,
    ];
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

/// The place of a cue of a song in its phase (SONG-SHOW-CUES): the phase `number` of the phases
/// with the label, counted from 1, and `offset` ms after its start.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct CuePhase {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub label: PhaseLabel,
    pub number: u16,
    pub offset: u32,
}

/// A cell of the view Phases: one list of cue stacks of the show of a song.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum PhaseCell {
    /// What the show file has for the phases with the label: the hit, else the cue stacks
    /// that run through the phase. With no label: the cue stacks under all phases, which have
    /// no hit.
    Show {
        #[cfg_attr(feature = "ts", ts(inline))]
        label: Option<PhaseLabel>,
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
    /// The cue stack `stack` comes into the cell, `alone` in place of each other one.
    Put {
        cell: PhaseCell,
        stack: u16,
        alone: bool,
    },
    /// The cue stack `stack` leaves the cell.
    Remove { cell: PhaseCell, stack: u16 },
    /// No hit plays at the start of the phases `of` of this song.
    NoHit { of: SongScope, on: bool },
    /// The cue stacks of the show file do not play in the phases `of` of this song: for the
    /// Whole song those under all phases, else those of the label.
    Instead { of: SongScope, on: bool },
}

/// One correction of the phases of the open song (PHASE-EDIT). The bars count from 0. A phase
/// always starts and ends on a bar, and it keeps 1 bar. In a song with no beat grid each number is a
/// time in ms in place of a bar, and a phase keeps 1 s.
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

/// One edit of a take (RECORD-LIVE). An action has its number in the take, and a point its number in
/// the line of its action, both counted from 0. `NotACommand` when the take does not have them, and
/// when an action would come before the start of the song or a point beside its neighbours.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum TakeEdit {
    /// Each of `actions` comes `by` ms later.
    Move {
        #[cfg_attr(feature = "ts", ts(type = "Array<[number, number]>"))]
        actions: ActionRuns,
        by: i32,
    },
    Delete {
        #[cfg_attr(feature = "ts", ts(type = "Array<[number, number]>"))]
        actions: ActionRuns,
    },
    /// The operator held the cue stack for `length` ms.
    Length { action: u16, length: u32 },
    /// The operator held the cue stack from `at`, up to the same release.
    Start { action: u16, at: u32 },
    /// The thing that `action` turns on goes off at `at`.
    Off { action: u16, at: u32 },
    /// The points from `first` to `last` come `by` ms later, and their levels are `up` of 255 higher, up to 0
    /// and 255. The first one of a line keeps its time.
    MovePoints {
        action: u16,
        first: u16,
        last: u16,
        by: i32,
        up: i16,
    },
    /// The line has a point of its own at `ms`.
    AddPoint { action: u16, ms: u32 },
    /// The points from `first` to `last` go. The first point of a line stays.
    RemovePoints { action: u16, first: u16, last: u16 },
    /// The actions of the cue stack `thing` of the take, which is not in the show, are for the cue
    /// stack `stack`.
    Give { thing: u16, stack: u16 },
}

/// One edit of the cues of the open song (SONG-CUES). A cue has its number in the list of the song,
/// counted from 0, and an edit gives no other cue another number, except that the cues after a
/// deleted one move up. `NotACommand` when the song does not have the cue. All times are in ms from
/// the start of the song.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum SongCueEdit {
    /// Each cue stack of `stacks` gets a cue at the bar that starts nearest to the Playhead, up to
    /// the end of the phase there. In no phase it lasts 4 bars, and in a song with no bars it starts
    /// at the Playhead. With `at`, this time takes the place of the Playhead.
    Add {
        #[cfg_attr(feature = "ts", ts(type = "Array<[number, number]>"))]
        stacks: StackRuns,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(optional))]
        at: Option<u32>,
    },
    /// The cue plays from `start` to `end`, and belongs to the phase at `start`. `NotACommand` when
    /// it would have no length.
    Place {
        cue: u16,
        start: u32,
        end: u32,
    },
    /// The Fade in of the cue when the song starts it. `None`: a cue stack fades in as it does with
    /// its button, and a cue with its own values has no Fade in.
    FadeIn {
        cue: u16,
        seconds: Option<Real>,
    },
    /// The cue keeps its time when its phase moves, while `on`.
    Pin {
        cue: u16,
        on: bool,
    },
    /// The next phase with the label of the phase of the cue gets a copy, at the same distance from
    /// its start and up to its end at the latest. `NoNextPhase` when no such phase comes, and
    /// `NoRoomInPhase` when it ends before that place.
    Copy {
        cue: u16,
    },
    Delete {
        cue: u16,
    },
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

impl SelectedGrid {
    /// What counts for a song that has `of` for the grid of each source, in the order of the sources:
    /// the `selected` one, else the first. So a grid that the song has no more counts no more, and the
    /// show keeps the selection.
    pub fn counts<T>(selected: Option<Self>, of: &[(Self, T)]) -> Option<&T> {
        (of.iter().find(|(from, _)| Some(*from) == selected))
            .or_else(|| of.first())
            .map(|(_, each)| each)
    }
}
