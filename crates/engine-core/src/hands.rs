//! The hand over the take of the open song (RECORD-LIVE): what the operator took from it, and when.
//! The take is silent on a thing from the press up to its next action on it.

use crate::{Property, Since, SongLevel};
use alloc::vec::Vec;
use core::ops::Range;
use core::time::Duration;

/// A thing that a take can have.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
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

/// What the hand took from the take since the Playhead runs: the things in their order.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Hands(Vec<Took>);

/// The hand has nothing.
static NOTHING: Hands = Hands::NONE;

/// How many cue stacks of songs the operator can have stopped at 1 time. The next one takes the place of the oldest.
const SONG_STOPS: usize = 32;

/// The cue stacks that the operator stopped in the shows of the songs and that are of no take: own cues and rules.
/// Each one is off from this song time up to its next start.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SongStops {
    stops: [Option<([u8; 32], u16, Duration)>; SONG_STOPS],
    oldest: usize,
}

impl SongStops {
    pub const NONE: Self = Self {
        stops: [None; SONG_STOPS],
        oldest: 0,
    };

    /// The operator stops the cue stack `stack` of `song` at the song time `at`. Allocates nothing.
    pub(crate) fn push(&mut self, song: [u8; 32], stack: u16, at: Duration) {
        let has = |stop: &Option<([u8; 32], u16, Duration)>| {
            stop.is_some_and(|(of, is, _)| (of, is) == (song, stack))
        };
        let place = (self.stops.iter().position(has))
            .or_else(|| self.stops.iter().position(Option::is_none))
            .unwrap_or_else(|| {
                let oldest = self.oldest;
                self.oldest = (oldest + 1) % SONG_STOPS;
                oldest
            });
        if let Some(slot) = self.stops.get_mut(place) {
            *slot = Some((song, stack, at));
        }
    }

    /// The operator stopped nothing of the songs for which `of` holds.
    pub(crate) fn forget(&mut self, of: impl Fn([u8; 32]) -> bool) {
        for stop in &mut self.stops {
            *stop = stop.filter(|(song, ..)| !of(*song));
        }
    }

    /// The Playhead of `song` is at `place`: after a jump back its stops are there, as [`Hands::at`].
    pub(crate) fn back(&mut self, song: [u8; 32], place: Duration) {
        for (of, _, at) in self.stops.iter_mut().flatten() {
            if *of == song {
                *at = (*at).min(place);
            }
        }
    }

    fn of(&self, song: [u8; 32], stack: u16) -> Option<Duration> {
        let stops = self.stops.iter().flatten();
        let mut found = stops.filter(|(of, is, _)| (*of, *is) == (song, stack));
        found.next().map(|(.., at)| *at)
    }
}

static NO_STOPS: SongStops = SongStops::NONE;

/// The parts of the show of a song that sound.
#[derive(Clone, Copy, Debug)]
pub struct SongParts<'a> {
    /// The cues and the phases of the song.
    pub cues: bool,
    /// The take, while the hand has what these [`Hands`] say. `None` while the song leaves it out.
    pub take: Option<&'a Hands>,
    /// How long the song stands while its light stays on: its FX go on by this time and these beats.
    pub runs_on: Since,
    /// What the operator stopped of the shows of the songs, and the audio hash of this song.
    pub stops: (&'a SongStops, [u8; 32]),
}

impl<'a> SongParts<'a> {
    /// The show of a song that plays alone.
    pub const ALL: Self = Self {
        cues: true,
        take: Some(&NOTHING),
        runs_on: Since::ZERO,
        stops: (&NO_STOPS, [0; 32]),
    };

    /// The song time at which the operator stopped the cue stack `stack` of a part that is of no take, when this was
    /// at `since` or later.
    pub fn stopped(self, stack: u16, since: Duration) -> Option<Duration> {
        let (stops, song) = self.stops;
        stops.of(song, stack).filter(|at| *at >= since)
    }

    /// What the hand took from the parts of `level`. `None` when they do not sound.
    pub fn hands_on(self, level: SongLevel) -> Option<&'a Hands> {
        match level.of_take() {
            Some(_) => self.take,
            None => self.cues.then_some(&NOTHING),
        }
    }
}

impl Hands {
    pub const NONE: Self = Self(Vec::new());

    /// Room for `count` things.
    pub(crate) fn with_room(count: usize) -> Self {
        Self(Vec::with_capacity(count))
    }

    /// Goes on in the memory of `room`, which is larger, and leaves its own there.
    pub(crate) fn take_room(&mut self, room: &mut Self) {
        room.0.clear();
        room.0.append(&mut self.0);
        core::mem::swap(self, room);
    }

    /// Whether there is room for the things of `other`.
    pub(crate) fn has_room_for(&self, other: &Self) -> bool {
        self.0.capacity() >= other.0.len()
    }

    /// The hand has the things of `from`, as many as there is room for. Allocates nothing.
    pub(crate) fn copy(&mut self, from: &Self) {
        let room = self.0.capacity();
        self.0.clear();
        self.0.extend(from.0.iter().take(room));
    }

    /// The take has all again. The room stays.
    pub(crate) fn clear(&mut self) {
        self.0.clear();
    }

    /// How many things the hand has.
    pub const fn count(&self) -> usize {
        self.0.len()
    }

    /// The hand sets each thing of `taken`, which has each one 1 time, to its level at the song time `at`.
    /// A cue stack stops at 0, and with `None` it stops at once. Values go. Each thing that is new takes
    /// 1 place of the room.
    pub(crate) fn take(&mut self, taken: &[(Held, Option<u8>)], at: Duration) {
        let had = self.0.len();
        for &(thing, level) in taken {
            let things = self.0.get(..had).unwrap_or_default();
            let place = place_of(things, thing).unwrap_or_else(|| {
                self.0.push(Took {
                    thing,
                    at,
                    level: None,
                    stop: None,
                });
                self.0.len() - 1
            });
            let Some(took) = self.0.get_mut(place) else {
                continue;
            };
            took.at = at;
            if !matches!(thing, Held::Modifier(_)) && level.is_none_or(|level| level == 0) {
                let at_once = level.is_none();
                took.stop = Some(HandStop { at, at_once });
            } else {
                took.level = level.map(|level| (at, level));
            }
        }
        self.0.sort_unstable_by_key(|took| took.thing);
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
        let gone = names.filter_map(|name| Some(self.of(Held::Values(name))?.at));
        gone.max()
    }

    fn of(&self, thing: Held) -> Option<&Took> {
        self.0.get(place_of(&self.0, thing)?)
    }

    /// The Playhead is at `place`. After a jump back, the hand has each thing that it took later in the
    /// song from this place on, up to the next action of the take on it. A cue stack that it stopped is
    /// off at once, because its Fade out was later.
    pub(crate) fn at(&mut self, place: Duration) {
        for took in &mut self.0 {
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
    }
}

/// The place of `thing` in `things`, which are in their order.
fn place_of(things: &[Took], thing: Held) -> Option<usize> {
    (things.binary_search_by_key(&thing, |took| took.thing)).ok()
}
