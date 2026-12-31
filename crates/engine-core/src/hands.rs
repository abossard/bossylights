//! The hand over the take of the open song (RECORD-LIVE): what the operator took from it, and when.
//! The take is silent on a thing from the press up to its next action on it.

use crate::{Property, SongLevel};
use core::ops::Range;
use core::time::Duration;

/// The cue stacks and the modifiers that a hand has at one time. When the hand takes one more, the
/// take gets back the one that the hand took first.
const MOST: usize = 128;

/// A thing that a take can have.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Held {
    /// The cue stack with this number.
    Stack(u16),
    /// The Grand Master, Blackout or a group master, by its slot ([`crate::State::level`]).
    Modifier(usize),
    /// The values of the programmer with this name.
    Values(HoldName),
}

impl Held {
    /// The number of the cue stack.
    pub const fn stack(self) -> Option<u16> {
        match self {
            Self::Stack(stack) => Some(stack),
            Self::Modifier(_) | Self::Values(_) => None,
        }
    }
}

/// The name of the values of one property that a take holds on some lights. No 2 of a take have the
/// same name, and an edit of another action does not change it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct HoldName {
    pub property: Property,
    /// The song time in ms from which on these lights have the same values.
    pub from: u32,
    /// The first light, counted from 0.
    pub light: u32,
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

/// The hand stopped a cue stack of the take.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct HandStop {
    pub at: Duration,
    /// Without its Fade out: the cue stack plays in Execute from there.
    pub at_once: bool,
}

/// The hand let the values `name` go at the song time `at`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Gone {
    name: HoldName,
    at: Duration,
}

/// What the hand took from the take since the Playhead runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Hands {
    /// The cue stacks and the modifiers.
    things: [Option<Took>; MOST],
    /// The values that the hand let go. They have places of their own, so a Release of many values
    /// gives no other thing back to the take. They are in the order of their names, and the free places
    /// are at the end.
    values: [Option<Gone>; Self::VALUES],
}

/// The parts of the show of a song that sound.
#[derive(Clone, Copy, Debug)]
pub struct SongParts<'a> {
    /// The cues and the phases of the song.
    pub cues: bool,
    /// The take, while the hand has what these [`Hands`] say. `None` while the song leaves it out.
    pub take: Option<&'a Hands>,
}

impl<'a> SongParts<'a> {
    /// The show of a song that plays alone.
    pub const ALL: Self = Self {
        cues: true,
        take: Some(&Hands::NONE),
    };

    /// What the hand took from the parts of `level`. `None` when they do not sound.
    pub fn hands_on(self, level: SongLevel) -> Option<&'a Hands> {
        match level.of_take() {
            Some(_) => self.take,
            None => self.cues.then_some(&Hands::NONE),
        }
    }
}

impl Hands {
    /// The things that 1 press takes at most: each has a place in the command queue.
    pub const OF_A_PRESS: usize = 256;
    /// The values that the hand can let go since the Playhead runs. The engine refuses a Release that
    /// needs more, so the take never gets one back.
    pub const OF_A_PASS: usize = 1024;
    /// The engine counts the values after a frame, so the presses of 2 frames can come on top: those
    /// that the frame takes from the queue, and those that wait in it.
    const VALUES: usize = Self::OF_A_PASS + 2 * Self::OF_A_PRESS;
    pub const NONE: Self = Self {
        things: [None; MOST],
        values: [None; Self::VALUES],
    };

    /// The hand sets `thing` to `level` at the song time `at`. A cue stack stops at 0, and with
    /// `None` it stops at once. Values go.
    pub(crate) fn take(&mut self, thing: Held, at: Duration, level: Option<u8>) {
        if let Held::Values(name) = thing {
            return self.drop_values(Gone { name, at });
        }
        let held = |each: &Option<Took>| each.is_some_and(|each| each.thing == thing);
        let first = |each: &Option<Took>| each.map(|each| each.at);
        let place = (self.things.iter().position(held)).or_else(|| {
            let oldest = self.things.iter().enumerate();
            oldest.min_by_key(|(_, each)| first(each)).map(|(at, _)| at)
        });
        let Some(slot) = place.and_then(|place| self.things.get_mut(place)) else {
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

    fn drop_values(&mut self, gone: Gone) {
        let place = self.place_of(gone.name);
        let from_there = self.values.get_mut(place..).unwrap_or_default();
        if (from_there.first()).is_some_and(|each| each.is_some_and(|each| each.name != gone.name))
        {
            from_there.rotate_right(1);
        }
        if let Some(slot) = from_there.first_mut() {
            *slot = Some(gone);
        }
    }

    /// The place in `values` of `name`, or the one where it goes.
    fn place_of(&self, name: HoldName) -> usize {
        (self.values).partition_point(|each| each.is_some_and(|each| each.name < name))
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
    pub fn let_go(&self, names: impl Iterator<Item = HoldName>) -> Option<Duration> {
        let gone = names.filter_map(|name| {
            let gone = self.values.get(self.place_of(name)).copied().flatten()?;
            (gone.name == name).then_some(gone.at)
        });
        gone.max()
    }

    /// How many values the hand let go.
    pub fn values_gone(&self) -> usize {
        self.values.partition_point(Option::is_some)
    }

    fn of(&self, thing: Held) -> Option<&Took> {
        self.things
            .iter()
            .flatten()
            .find(|each| each.thing == thing)
    }

    /// The Playhead is at `place`. After a jump back, the hand has each thing that it took later in the
    /// song from this place on, up to the next action of the take on it. A cue stack that it stopped is
    /// off at once, because its Fade out was later.
    pub(crate) fn at(&mut self, place: Duration) {
        for took in self.things.iter_mut().flatten() {
            if took.at <= place {
                continue;
            }
            took.at = place;
            took.level = took.level.map(|(at, level)| (at.min(place), level));
            took.stop = took.stop.map(|stop| HandStop {
                at: stop.at.min(place),
                at_once: stop.at_once || stop.at > place,
            });
        }
        for gone in self.values.iter_mut().flatten() {
            gone.at = gone.at.min(place);
        }
    }
}
