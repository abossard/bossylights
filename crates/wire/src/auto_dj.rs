//! What the rules of Auto-DJ do, as the picture sends it. The rules are things of the show.

use crate::AudioHash;
use alloc::vec::Vec;
use rules::WhyNot;
use serde::Serialize;

/// Auto-DJ at the Playhead of the open song. The rules count also while it is off, but then they play
/// nothing.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct AutoDj {
    pub on: bool,
    /// What each rule does, the top one first.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub rules: Vec<RuleNow>,
    /// The place in the pieces of the open song of the one at the Playhead. `None` while no song is open,
    /// and after its end.
    pub piece: Option<u32>,
    /// What the open song plays next, with the rules or with none, also while Auto-DJ is off. `None`:
    /// no more cue stack starts or stops, and no next song plays.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub coming: Option<Coming>,
    /// The part of the bars of all songs in which no rule plays, in percent. A song with a show of its own
    /// does not count.
    pub empty: u8,
    /// The songs with a show of their own that have bars in which nothing plays.
    pub own_with_empty_bars: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Coming {
    /// In `bars` bars these cue stacks start, or with none the last one stops. `rule` selects them
    /// while the rules play.
    Stacks {
        bars: u32,
        stacks: Vec<u16>,
        rule: Option<u32>,
    },
    /// The song ends in `bars` bars, and the next song of the Song list plays.
    NextSong { bars: u32 },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct RuleNow {
    pub rule: u32,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub is: RuleState,
}

/// What a rule does at the Playhead of the open song.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum RuleState {
    /// The operator turned it off.
    Off,
    /// It has no cue stack.
    Empty,
    /// It plays in no song of the Song list: the rule `by` above hides it, or with `None` no song has its
    /// place.
    Never { by: Option<u32> },
    /// No song is open.
    NoSong,
    /// The open song plays its own show and not the rules.
    OwnShow,
    /// Its piece is at the Playhead.
    Here,
    /// The rule `by` above it wins.
    Under { by: u32 },
    /// It plays in so many bars.
    Later { bars: u32 },
    /// It fits no phase of the song.
    NotInSong,
    /// It does not fit the phase at the Playhead, and it does not play later.
    Not {
        #[cfg_attr(feature = "ts", ts(inline))]
        why: WhyNot,
    },
    /// It fits this phase, and its bars are over.
    BarsOver,
    /// It does not play again in the song.
    NotAgain,
    /// The song is over.
    End,
}

/// What the rules select in a song. The same song with the same rules has the same pieces.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SongRules {
    /// The audio hash of the song.
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub song: AudioHash,
    #[cfg_attr(feature = "ts", ts(inline))]
    /// `None` also while the desk still reads the data of the song.
    pub note: Option<RulesNote>,
    /// From the start of the song to its end.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub pieces: Vec<RulePiece>,
    /// The bars in which nothing plays: no rule, or in a song with a show of its own no part of it.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub empty: Vec<EmptyBars>,
}

/// The bars from `start` up to the bar before `end`, counted from 0.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct EmptyBars {
    pub start: u32,
    pub end: u32,
}

/// Why the rules do not play as usual in a song.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum RulesNote {
    /// The song has cues, cue stacks or a recording of its own, and no rule plays.
    OwnShow,
    /// The desk knows no phase of the song. The song is 1 phase, and only the rules for any phase play.
    NoPhases,
}

/// A part of a phase with 1 choice of the rules.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct RulePiece {
    /// The first bar, counted from 0. In a song with no beat grid a bar lasts 4 s.
    pub start_bar: u32,
    /// The first bar after it.
    pub end_bar: u32,
    /// In ms from the start of the song.
    pub start: u32,
    pub end: u32,
    /// The place of its phase in the phases of the song, from 0.
    pub phase: u32,
    /// The id of the rule. `None`: no rule plays.
    pub rule: Option<u32>,
    /// The other rules that fit there, the top one first.
    pub under: Vec<u32>,
    /// The cue stack that the rule selects.
    pub stack: Option<u16>,
}
