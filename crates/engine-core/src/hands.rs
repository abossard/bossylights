//! The hand over the take of the open song (RECORD-LIVE): what the operator took from it, and when.
//! The take is silent on a thing from the press up to its next action on it.

use crate::Property;
use crate::record::SOUNDS;
use core::ops::Range;
use core::time::Duration;

/// The things that a hand has at one time, as many as the front knows of a take: 1 Release can take
/// each control of each fixture. When the hand takes one more, the take gets back the one that the
/// hand took first.
const MOST: usize = SOUNDS;

/// A thing that a take can have.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Held {
    /// The cue stack with this number.
    Stack(u16),
    /// The Grand Master, Blackout or a group master, by its slot ([`crate::MODIFIERS`]).
    Modifier(usize),
    /// The values of the programmer with this name.
    Values(HoldName),
}

/// The name of the values of one property that a take holds on some lights. No 2 of a take have the
/// same name, and an edit of another action does not change it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct HoldName {
    pub property: Property,
    /// The song time in ms from which on these lights have the same values.
    pub from: u32,
    /// The first light, counted from 0.
    pub light: u16,
    /// Its number, from 0, among the values with the same property, start and first light: a pass over
    /// the take can have one, and the take below it.
    pub among: u8,
}

/// What the hand did with a thing. Each time is a song time.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Took {
    thing: Held,
    /// The last time that it touched it.
    at: Duration,
    level: Option<(Duration, u8)>,
    stop: Option<HandStop>,
}

/// The hand stopped a cue stack of the take, or let its values go.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct HandStop {
    pub at: Duration,
    /// Without its Fade out: the cue stack plays in Execute from there.
    pub at_once: bool,
}

/// What the hand took from the take since the Playhead runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Hands([Option<Took>; MOST]);

impl Hands {
    pub const NONE: Self = Self([None; MOST]);

    /// The hand sets `thing` to `level` at the song time `at`. A cue stack stops at 0, and with
    /// `None` it stops at once, as values go.
    pub(crate) fn take(&mut self, thing: Held, at: Duration, level: Option<u8>) {
        let held = |each: &Option<Took>| each.is_some_and(|each| each.thing == thing);
        let first = |each: &Option<Took>| each.map(|each| each.at);
        let place = (self.0.iter().position(held)).or_else(|| {
            let oldest = self.0.iter().enumerate();
            oldest.min_by_key(|(_, each)| first(each)).map(|(at, _)| at)
        });
        let Some(slot) = place.and_then(|place| self.0.get_mut(place)) else {
            return;
        };
        let was = slot.filter(|each| each.thing == thing);
        let stops = !matches!(thing, Held::Modifier(_)) && level.is_none_or(|level| level == 0);
        let (mut set, mut stop) = was.map_or((None, None), |was| (was.level, was.stop));
        if stops {
            let at_once = level.is_none();
            stop = Some(HandStop { at, at_once });
        } else {
            set = level.map(|level| (at, level));
        }
        *slot = Some(Took {
            thing,
            at,
            level: set,
            stop,
        });
    }

    /// The level that the hand gave `thing` last, when this was in the song time `during`.
    pub fn level(&self, thing: Held, during: &Range<Duration>) -> Option<u8> {
        let (at, level) = self.of(thing)?.level?;
        during.contains(&at).then_some(level)
    }

    /// The last stop of the cue stack `thing` by the hand, at the song time `since` or after it.
    pub fn stop(&self, thing: Held, since: Duration) -> Option<HandStop> {
        (self.of(thing)?.stop).filter(|stop| stop.at >= since)
    }

    /// The last time at which the hand let values go that have one of `names`.
    pub fn let_go(&self, names: impl Fn(HoldName) -> bool) -> Option<Duration> {
        let took = self.0.iter().flatten();
        let gone = took.filter(|took| matches!(took.thing, Held::Values(name) if names(name)));
        gone.filter_map(|took| Some(took.stop?.at)).max()
    }

    fn of(&self, thing: Held) -> Option<&Took> {
        self.0.iter().flatten().find(|each| each.thing == thing)
    }

    /// The Playhead is at `place`: after a loop back the take has each thing again that the hand
    /// took later in the song.
    pub(crate) fn at(&mut self, place: Duration) {
        for slot in &mut self.0 {
            *slot = slot.filter(|each| each.at <= place);
        }
    }
}
