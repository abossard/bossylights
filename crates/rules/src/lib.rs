//! A rule says where in a song something happens. What happens there is for the caller: this crate has
//! only the number of a rule.
//!
//! ```text
//! the rules, the top one first + the phases of a song --> pieces, each with the rule that plays
//! ```

#![cfg_attr(not(any(test, feature = "ts")), no_std)] // the TypeScript types may use std
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

extern crate alloc;

mod choose;
mod plan;

use alloc::vec::Vec;
pub use choose::{Pick, choose};
use engine_core::PhaseLabel;
pub use plan::{Explained, Part, Piece, Song, WhyNot, explain, fits_in, next, piece_at, plan};
use serde::{Deserialize, Serialize};

/// The place of a rule in a song.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Where {
    /// Phases that follow each other.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub path: Vec<Step>,
    /// The step of `path` in which the rule plays, from 0.
    pub at: u16,
    /// `None`: the full phase.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub span: Option<Span>,
    /// `None`: each phase of its kind.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub nth: Option<Nth>,
    /// `None`: each tempo.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub bpm: Option<BpmLimits>,
}

/// 1 phase of a path.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Step {
    /// `None`: any phase.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub is: Option<PhaseLabel>,
    /// Each phase but this one. It also fits before the first phase and after the last one.
    #[serde(default)]
    pub not: bool,
}

/// The first or the last bars of a phase.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Span {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub edge: Edge,
    pub bars: u16,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Edge {
    Start,
    End,
}

/// Which phase of its kind in the song.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Nth {
    /// From 1.
    Number(u16),
    Last,
}

/// The slowest and the fastest tempo of a song in BPM. `None` is no limit.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct BpmLimits {
    pub least: Option<u16>,
    pub most: Option<u16>,
}

impl Where {
    /// Whether a song can have this place: the path has the step `at`, and no number is 0.
    pub fn is_valid(&self) -> bool {
        self.path.get(usize::from(self.at)).is_some()
            && self.span.is_none_or(|span| span.bars > 0)
            && self.nth != Some(Nth::Number(0))
    }

    /// How much it says about the phases, the number and the tempo.
    fn says(&self) -> usize {
        self.path.iter().filter(|step| step.is.is_some()).count()
            + usize::from(self.nth.is_some())
            + usize::from(self.bpm.is_some())
    }

    /// How many bars of a phase it takes.
    fn width(&self) -> u32 {
        self.span.map_or(u32::MAX, |span| span.bars.into())
    }
}

/// The place of a new rule in the list `rules`. A rule with fewer bars stays above it. Among the others it
/// goes above the first one with more bars, or with the same bars that says no more.
pub fn place_for<'a>(rules: impl IntoIterator<Item = &'a Where>, new: &Where) -> usize {
    let (bars, says) = (new.width(), new.says());
    let (mut first, mut after_narrow, mut count) = (None, 0, 0);
    for (place, rule) in rules.into_iter().enumerate() {
        let width = rule.width();
        if width < bars {
            after_narrow = place + 1;
        }
        if first.is_none() && (width > bars || width == bars && rule.says() <= says) {
            first = Some(place);
        }
        count = place + 1;
    }
    first.unwrap_or(count).max(after_narrow)
}
