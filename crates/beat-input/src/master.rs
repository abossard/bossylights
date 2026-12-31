//! Which song the people hear: table 4 of `design/round4/DJ-STATES.md`. A calculation.
//!
//! The state has the song and not only the number of the deck, so a song that the DJ loads for later is
//! never the master song.

use engine_core::Course;
use std::cmp::Reverse;
use std::sync::Arc;

/// A deck with its song, and where the song is.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct OnDeck {
    pub(crate) deck: u8,
    pub(crate) path: Option<Arc<str>>,
    pub(crate) course: Course,
}

/// A deck that the people hear.
pub(crate) struct HeardDeck {
    pub(crate) on: OnDeck,
    /// Whether it is the master deck of VirtualDJ.
    pub(crate) is_master: bool,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) enum Master {
    /// The people heard no deck yet.
    #[default]
    None,
    On(OnDeck),
    /// The people hear no deck now. The song stands at the place that they heard last.
    LastHeard(OnDeck),
}

impl Master {
    /// The state when the people hear the decks `heard` from the engine time `now` on, in ns. Another show
    /// starts from [`Master::None`].
    pub(crate) fn step(self, heard: impl Iterator<Item = HeardDeck>, now: i64) -> Self {
        let before = match &self {
            Self::On(on) => Some(on.deck),
            Self::None | Self::LastHeard(_) => None,
        };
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

    /// The number of the deck that the people hear.
    pub(crate) fn deck(&self) -> Option<u8> {
        match self {
            Self::On(on) => Some(on.deck),
            Self::None | Self::LastHeard(_) => None,
        }
    }
}
