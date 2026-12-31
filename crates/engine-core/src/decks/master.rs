//! Which song the people hear: table 4 of `design/round4/DJ-STATES.md`. A calculation.
//!
//! The state has the song and not only the number of the deck, so a song that the DJ loads for later is
//! never the master song.

use super::{DeckFile, Song};
use crate::Course;
use core::cmp::Reverse;

/// A deck with its song, and where the song is.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct OnDeck {
    pub(super) deck: u8,
    pub(super) file: Option<DeckFile>,
    /// `None` for a file that is no song of the list.
    pub(super) song: Option<Song>,
    pub(super) course: Course,
}

/// A deck that the people hear.
pub(super) struct HeardDeck {
    pub(super) on: OnDeck,
    /// Whether it is the master deck of VirtualDJ.
    pub(super) is_master: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Master {
    /// The people heard no deck yet.
    None,
    On(OnDeck),
    /// The people hear no deck now. The song stands at the place that they heard last.
    LastHeard(OnDeck),
}

impl Master {
    /// The state when the people hear the decks `heard` from the engine time `now` on, in ns. Another show
    /// starts from [`Master::None`].
    pub(super) fn step(self, heard: impl Iterator<Item = HeardDeck>, now: i64) -> Self {
        let before = self.deck();
        let master = heard.max_by_key(|HeardDeck { on, is_master }| {
            (*is_master, before == Some(on.deck), Reverse(on.deck))
        });
        match (master, self) {
            (Some(HeardDeck { on, .. }), _) => Self::On(on),
            // the place before the event: a stop counts before a jump in the same read
            (None, Self::On(on)) => Self::LastHeard(OnDeck {
                course: Course::held(on.course.at(now)),
                ..on
            }),
            (None, stays) => stays,
        }
    }

    /// The song of `file` is `song`.
    pub(super) fn known(&mut self, file: DeckFile, song: Option<Song>) {
        match self {
            Self::On(on) | Self::LastHeard(on) if on.file == Some(file) => on.song = song,
            Self::None | Self::On(_) | Self::LastHeard(_) => {}
        }
    }

    /// The song that the people hear, or that they heard last.
    pub(super) const fn song(&self) -> Option<OnDeck> {
        match self {
            Self::On(on) | Self::LastHeard(on) => Some(*on),
            Self::None => None,
        }
    }

    /// The number of the deck that the people hear.
    pub(super) const fn deck(&self) -> Option<u8> {
        match self {
            Self::On(on) => Some(on.deck),
            Self::None | Self::LastHeard(_) => None,
        }
    }

    /// The song that the people heard last, while they hear no deck.
    pub(super) const fn last_heard(&self) -> Option<OnDeck> {
        match self {
            Self::LastHeard(on) => Some(*on),
            Self::None | Self::On(_) => None,
        }
    }
}
