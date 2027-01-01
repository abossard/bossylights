//! The FX that run (FX-ITEM): each at its own place, with the beats that it counted and the part of its
//! size that it has. The tick owns the places and runs each FX of the cues that show, once in each frame.
//! There are as many places as FX: the front gives the tick the memory for more before they start
//! ([`FxPlaces::take_room`]).

use crate::{Progress, SOURCES};
use alloc::{vec, vec::Vec};

/// An FX of a plan: the FX `at` of the cue `cue` of the cue stack `stack`, each counted from 0.
/// `stack` is `None` for a cue of the show of a song.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct FxItem {
    pub stack: Option<u16>,
    pub cue: usize,
    pub at: usize,
}

/// The part of its size that an FX has in the Fade in of a cue: in a straight line from `from` to
/// `to`. With no `from` it starts at the part that the FX had at the last press on Go or Back.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FxFade {
    pub from: Option<f64>,
    pub to: f64,
    pub fade_in: Progress,
}

/// An FX in one frame: its place, counted from 0, the number of its run, the beats that it counted
/// at its own speed, and the part of its size that it has, from 0 to 1.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FxNow {
    pub place: usize,
    /// No other run has this number. An FX that starts, or whose beats jump, has a new run.
    pub run: u64,
    /// The run starts in this frame.
    pub starts: bool,
    pub count: f64,
    pub part: f64,
    /// The part that it has at the end of the Fade in.
    pub to: f64,
    /// How much of `part` is still from the last press on Go or Back.
    pub pressed: f64,
}

#[derive(Clone, Copy, Debug)]
struct Place {
    /// The play, by its slot, or the place in the show of a song ([`crate::SongPlace::fx_entry`]).
    entry: usize,
    item: FxItem,
    run: u64,
    /// The beats since the start of the play in the last frame, and what the FX counts in one of
    /// them.
    beats: f64,
    rate: f64,
    /// What the FX counted more than `beats * rate`, because its rate was another one before.
    ahead: f64,
    part: f64,
    /// The part at the last press on Go or Back.
    pressed: f64,
    /// Whether it runs in this frame.
    runs: bool,
}

/// The most beats that a play goes on in one frame. More, or back, is a jump: the FX starts again.
const JUMP: f64 = 1.0;

/// The places of the FX that run.
#[derive(Clone, Debug, Default)]
pub struct FxPlaces {
    places: Vec<Option<Place>>,
    /// The number of the place of each FX, plus 1, by its [`hash`]: at that slot, or at one of the next ones
    /// before the first 0. It has at least 2 slots for each place.
    table: Vec<usize>,
    /// Whether an FX left its place since the table was made.
    is_old: bool,
    /// No place before this one is free.
    free: usize,
    /// The number of the last run.
    runs: u64,
    /// The place after the last FX that ran. The FX run in the same order in each frame, so the next one
    /// is mostly there.
    next: usize,
}

impl FxPlaces {
    pub const FREE: Self = Self {
        places: Vec::new(),
        table: Vec::new(),
        is_old: false,
        free: 0,
        runs: 0,
        next: 0,
    };

    /// Places with the memory for `count` FX.
    pub fn with_room(count: usize) -> Self {
        Self {
            places: Vec::with_capacity(count),
            table: vec![0; slots(count)],
            ..Self::FREE
        }
    }

    /// Goes on in the memory of `room`, which is empty and larger, and leaves its own there. Allocates
    /// nothing.
    pub fn take_room(&mut self, room: &mut Self) {
        room.places.append(&mut self.places);
        core::mem::swap(&mut room.places, &mut self.places);
        core::mem::swap(&mut room.table, &mut self.table);
        self.fit();
    }

    /// Makes the table long enough, and new. Allocates only when there are more places than the room had.
    fn fit(&mut self) {
        let count = slots(self.places.len());
        self.table.resize(count.max(self.table.len()), 0);
        self.is_old = true;
    }

    /// The place of `item` of the play `entry`.
    fn of(&mut self, of: (usize, FxItem)) -> Option<usize> {
        if self.is_old {
            self.is_old = false;
            self.table.fill(0);
            for place in 0..self.places.len() {
                self.list(place);
            }
        }
        let mut slot = hash(of);
        loop {
            let at = self
                .table
                .get(slot % self.table.len().max(1))?
                .checked_sub(1)?;
            if (self.places.get(at)?).is_some_and(|p| (p.entry, p.item) == of) {
                return Some(at);
            }
            slot = slot.wrapping_add(1);
        }
    }

    /// Puts the FX at `place` into the table.
    fn list(&mut self, place: usize) {
        let Some(of) = (self.places.get(place).copied().flatten()).map(|p| (p.entry, p.item))
        else {
            return;
        };
        let mut at = hash(of);
        let count = self.table.len();
        while self.table.get(at % count).is_some_and(|slot| *slot != 0) {
            at = at.wrapping_add(1);
        }
        if let Some(slot) = self.table.get_mut(at % count) {
            *slot = place + 1;
        }
    }

    /// The places, also the free ones between the others.
    pub fn len(&self) -> usize {
        self.places.len()
    }

    pub fn is_empty(&self) -> bool {
        self.places.is_empty()
    }

    /// Runs `item` of the play `entry` in this frame, `beats` after the start of the play and at
    /// `rate`, with the part that `fade` gives. At a new rate it goes on from its count of the last
    /// frame. In the show of a song only the song gives the count, so a jump gives the same count
    /// as the run.
    pub fn run(
        &mut self,
        (entry, item): (usize, FxItem),
        (beats, rate): (f64, f64),
        fade: FxFade,
    ) -> FxNow {
        let is_own = |p: &Option<Place>| p.is_some_and(|p| (p.entry, p.item) == (entry, item));
        let here = self.places.get(self.next).is_some_and(is_own);
        let own = here.then_some(self.next).or_else(|| self.of((entry, item)));
        let place = own.unwrap_or_else(|| {
            let after = self.places.iter().skip(self.free);
            self.free + after.take_while(|place| place.is_some()).count()
        });
        self.next = place + 1;
        if place == self.places.len() {
            self.places.push(None);
            if self.table.len() < slots(self.places.len()) {
                self.fit();
            }
        }
        let Self { places, runs, .. } = self;
        let mut none = None;
        let held = places.get_mut(place).unwrap_or(&mut none);
        let own = *held;
        let goes_on = own.is_some_and(|p| (beats - p.beats).abs() <= JUMP);
        *runs += u64::from(!goes_on);
        let now = held.insert(own.unwrap_or(Place {
            entry,
            item,
            run: *runs,
            beats,
            rate,
            ahead: 0.0,
            part: 0.0,
            pressed: 0.0,
            runs: false,
        }));
        if entry < SOURCES {
            now.ahead += now.beats * (now.rate - rate);
        }
        if !goes_on {
            now.run = *runs;
        }
        (now.beats, now.rate) = (beats, rate);
        let from = fade.from.unwrap_or(now.pressed);
        let done = fade.fade_in.part();
        now.part = from + (fade.to - from) * done;
        now.runs = true;
        let now = FxNow {
            place,
            run: now.run,
            starts: !goes_on,
            count: beats * rate + now.ahead,
            part: now.part,
            to: fade.to,
            pressed: fade.from.map_or(from * (1.0 - done), |_| 0.0),
        };
        if own.is_none() {
            self.free = place + 1;
            self.list(place);
        }
        now
    }

    /// Whether the run `run` of an FX has the place `place`.
    pub fn holds(&self, place: usize, run: u64) -> bool {
        let place = self.places.get(place).and_then(Option::as_ref);
        place.is_some_and(|place| place.run == run)
    }

    /// The FX at `place` when it is of the play `entry` and ran in the last frame, and when no FX of its cue
    /// runs in this frame yet or has a lower place: 1 FX for each cue that fades out after a press.
    pub fn leaving(&self, entry: usize, place: usize) -> Option<FxItem> {
        let of_play = |p: &&Place| p.entry == entry;
        let own = (self.places.get(place)?.as_ref()).filter(|p| of_play(p) && !p.runs)?;
        let item = own.item;
        let same = |p: &Place| (p.item.stack, p.item.cue) == (item.stack, item.cue);
        let others = self.places.iter().enumerate();
        let mut others = others.filter_map(|(at, p)| Some((at, p.as_ref().filter(of_play)?)));
        let first = others.all(|(at, p)| !same(p) || (at >= place && !p.runs));
        first.then_some(item)
    }

    /// A press on Go or Back in the play `entry`: each of its FX fades from the part that it has.
    pub fn press(&mut self, entry: usize) {
        for place in (self.places.iter_mut().flatten()).filter(|p| p.entry == entry) {
            place.pressed = place.part;
        }
    }

    /// Whether the FX at `place` is of the play `entry` and ran at its last press on Go or Back.
    pub fn was_pressed(&self, entry: usize, place: usize) -> bool {
        let place = self.places.get(place).and_then(Option::as_ref);
        place.is_some_and(|place| place.entry == entry && place.pressed > 0.0)
    }

    /// The plan of the play `entry` changed: `to` gives an FX as the new plan names it, and `None`
    /// for one that is gone.
    pub fn moved(&mut self, entry: usize, to: impl Fn(FxItem) -> Option<FxItem>) {
        (self.is_old, self.free) = (true, 0);
        for place in &mut self.places {
            if let Some(now) = place
                && now.entry == entry
            {
                match to(now.item) {
                    Some(item) => now.item = item,
                    None => *place = None,
                }
            }
        }
    }

    /// The play `entry` ended, or another play took its entry.
    pub fn clear(&mut self, entry: usize) {
        (self.is_old, self.free) = (true, 0);
        for place in &mut self.places {
            if place.is_some_and(|p| p.entry == entry) {
                *place = None;
            }
        }
    }

    /// Each FX that did not run in this frame leaves its place.
    pub fn end_frame(&mut self) {
        (self.next, self.free) = (0, 0);
        for place in &mut self.places {
            let runs = place.filter(|p| p.runs);
            self.is_old |= runs.is_none() && place.is_some();
            *place = runs.map(|p| Place { runs: false, ..p });
        }
    }
}

/// The slots of the table for `count` places.
const fn slots(count: usize) -> usize {
    2 * count.next_power_of_two()
}

/// The first slot of an FX, before it is cut to the table.
const fn hash((entry, item): (usize, FxItem)) -> usize {
    const MIX: u64 = 0x9e37_79b9_7f4a_7c15;
    let stack = match item.stack {
        Some(stack) => stack as u64 + 1,
        None => 0,
    };
    let mut hash = (entry as u64 ^ stack << 32).wrapping_mul(MIX);
    hash = (hash ^ hash >> 32 ^ item.cue as u64).wrapping_mul(MIX);
    hash = (hash ^ hash >> 32 ^ item.at as u64).wrapping_mul(MIX);
    (hash ^ hash >> 32) as usize
}
