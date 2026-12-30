//! Who keeps Blackout on (#251, `docs/design/channel-model.md`, slot 1): the latch, and
//! the presses of each hand. [`Blackout::step`] says what each press means.
//!
//! The tick is dark while the latch is on or any hand holds. It gets `{latched, holders}`
//! at each change of it, never else.

use crate::Hand;
use core::time::Duration;
use engine_core::{BlackoutHold, LONG_PRESS, Press};

/// Hands the book has room for when it is made: a press allocates nothing until the
/// 17th hand holds. Then the room grows, here in the front: Blackout is never refused for
/// it.
const ROOM: usize = 16;

/// What a hand does with Blackout.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Event {
    /// A press goes down (`on`), or comes up.
    Press { on: bool, press: Press },
    /// The system took the press with Hybrid.
    Lost,
    /// The hand is gone.
    Drops,
}

impl Event {
    /// Whether the hand does something with Blackout. The release of a Toggle or of a Go does nothing.
    pub(crate) const fn is_press(self) -> bool {
        !matches!(
            self,
            Self::Drops
                | Self::Press {
                    on: false,
                    press: Press::Toggle | Press::Go
                }
        )
    }
}

#[derive(Debug)]
pub(crate) struct Blackout {
    latched: bool,
    /// The hands that hold it, each once.
    holding: Vec<(Hand, Down)>,
}

/// The presses of one hand that are down. 2 presses of one hand are one holder.
#[derive(Clone, Copy, Debug, Default)]
struct Down {
    flash: bool,
    hybrid: Option<HybridPress>,
}

#[derive(Clone, Copy, Debug)]
struct HybridPress {
    /// The latch at the press.
    latched: bool,
    /// From this time on it is a long press.
    long: Duration,
}

impl Down {
    /// How many presses are down.
    fn presses(self) -> usize {
        usize::from(self.flash) + usize::from(self.hybrid.is_some())
    }
}

/// What an event changes. This is data: nothing has changed yet.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Step {
    hand: Hand,
    before: Down,
    after: Down,
    /// Who keeps Blackout on after it.
    pub(crate) hold: BlackoutHold,
}

impl Step {
    /// How many presses of the hand are down, before the event and after it. Each one keeps a
    /// place in the queue for its end.
    pub(crate) fn presses(self) -> (usize, usize) {
        (self.before.presses(), self.after.presses())
    }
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

    /// What `event` from `hand` at the time `now` changes. Changes nothing.
    ///
    /// | Press | goes down | comes up |
    /// |---|---|---|
    /// | Flash | the hand holds | its hold ends |
    /// | Hybrid | the hand holds | its hold ends. After a tap, or when the latch was on at the press, the latch is the opposite of what it was at the press |
    /// | Toggle and Go | the latch changes | nothing |
    ///
    /// A Hybrid that the system took ends its hold with no tap. A hand that is gone ends its holds,
    /// and the latch stays.
    pub(crate) fn step(&self, hand: Hand, event: Event, now: Duration) -> Step {
        let before = (self.holding.iter())
            .find(|(holder, _)| *holder == hand)
            .map_or_else(Down::default, |(_, down)| *down);
        let mut after = before;
        let mut latched = self.latched;
        match event {
            Event::Drops => after = Down::default(),
            Event::Lost => after.hybrid = None,
            Event::Press { on, press } => match (press, on) {
                (Press::Toggle | Press::Go, true) => latched = !latched,
                (Press::Toggle | Press::Go, false) => {}
                (Press::Flash, on) => after.flash = on,
                (Press::Hybrid, true) => {
                    after.hybrid = before.hybrid.or(Some(HybridPress {
                        latched,
                        long: now + LONG_PRESS,
                    }));
                }
                (Press::Hybrid, false) => {
                    if let Some(down) = after.hybrid.take()
                        && (down.latched || now < down.long)
                    {
                        latched = !down.latched;
                    }
                }
            },
        }
        let holders = self.holding.len() - usize::from(before.presses() > 0)
            + usize::from(after.presses() > 0);
        Step {
            hand,
            before,
            after,
            hold: BlackoutHold {
                latched,
                holders: u32::try_from(holders).unwrap_or(u32::MAX),
            },
        }
    }

    /// Takes `step`, as [`Blackout::step`] made it.
    pub(crate) fn take(&mut self, step: Step) {
        self.latched = step.hold.latched;
        self.holding.retain(|(holder, _)| *holder != step.hand);
        if step.after.presses() > 0 {
            self.holding.push((step.hand, step.after));
        }
    }
}
