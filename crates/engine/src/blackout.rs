//! Who keeps Blackout on (#251, `docs/design/channel-model.md`, slot 1): the latch, and
//! one hold per hand. The core defines the transitions in [`BlackoutHold::step`]. The
//! in-browser engine uses the same transitions. The tests check each table cell.
//!
//! The tick is dark while the latch is on or any hand holds. It gets `{latched, holders}`
//! at each change of it, never else.

use crate::Hand;
use engine_core::BlackoutHold;
pub(crate) use engine_core::{BlackoutEvent as Event, BlackoutStep as Step};

/// Hands the book has room for when it is made: a press allocates nothing until the
/// 17th hand holds. Then the room grows, here in the front: Blackout is never refused for
/// it.
const ROOM: usize = 16;

#[derive(Debug)]
pub(crate) struct Blackout {
    latched: bool,
    /// The hands that hold it, each once.
    holding: Vec<Hand>,
}

impl Blackout {
    /// Nobody keeps it on.
    pub(crate) fn new() -> Self {
        Self {
            latched: false,
            holding: Vec::with_capacity(ROOM),
        }
    }

    /// What the tick has, once every step taken was sent.
    pub(crate) fn hold(&self) -> BlackoutHold {
        BlackoutHold {
            latched: self.latched,
            holders: u32::try_from(self.holding.len()).unwrap_or(u32::MAX),
        }
    }

    /// What `event` from `hand` changes. Changes nothing.
    pub(crate) fn step(&self, hand: Hand, event: Event) -> Step {
        self.hold().step(self.holding.contains(&hand), event)
    }

    /// Takes `step`, as [`Blackout::step`] made it for `hand`.
    pub(crate) fn take(&mut self, hand: Hand, step: Step) {
        match step {
            Step::Same => {}
            Step::Latch(hold) => self.latched = hold.latched,
            Step::Holds(_) => self.holding.push(hand),
            Step::LetsGo(_) => self.holding.retain(|holder| *holder != hand),
        }
    }
}
