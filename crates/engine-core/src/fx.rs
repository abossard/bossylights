//! The FX that run (FX-ITEM): at most [`FxPlaces::MOST`], each at its own place, with the beats that
//! it counted and the part of its size that it has. In each frame the tick gives the places to the cues
//! that show ([`FxPlaces::share`]), and then it runs each FX that has a place, once.

use crate::{Progress, SOURCES};
use core::cmp::Reverse;
use core::time::Duration;
use serde::Serialize;

/// An FX of a plan: the FX `at` of the cue `cue` of the cue stack `stack`, each counted from 0.
/// `stack` is `None` for a cue of the show of a song.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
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
    pub count: f64,
    pub part: f64,
    /// The part that it has at the end of the Fade in.
    pub to: f64,
}

/// A cue with FX that shows in a frame: the cue `cue` of the cue stack `stack`, as in [`FxItem`], with
/// `count` FX. `entry` is the play, by its slot, or the place in the show of a song
/// ([`crate::SongPlace::fx_entry`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FxCue {
    pub entry: usize,
    pub stack: Option<u16>,
    pub cue: usize,
    pub count: usize,
}

impl FxCue {
    /// Whether `place` has one of its FX.
    fn has(&self, place: &Place) -> bool {
        let FxItem { stack, cue, at } = place.item;
        (self.entry, self.stack, self.cue) == (place.entry, stack, cue) && at < self.count
    }
}

/// Which cue gets places for its FX first, of the cues that wait: the one with the lowest rank.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct FxRank {
    /// The cue fades out, in the Fade in of the cue after it.
    pub leaves: bool,
    /// The start order of the play: that of its start or of its last Go.
    pub order: u64,
    /// How long the part of the show of a song is on.
    pub since: Reverse<Duration>,
}

#[derive(Clone, Copy, Debug)]
struct Place {
    entry: usize,
    item: FxItem,
    /// `None` until its first frame.
    ran: Option<Ran>,
}

/// How an FX was in its last frame.
#[derive(Clone, Copy, Debug)]
struct Ran {
    run: u64,
    /// The beats since the start of the play, and what the FX counts in one of them.
    beats: f64,
    rate: f64,
    /// What the FX counted more than `beats * rate`, because its rate was another one before.
    ahead: f64,
    part: f64,
    /// The part at the last press on Go or Back.
    pressed: f64,
}

/// The load of the places of the FX in a frame.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct FxLoad {
    /// The places that are in use, of [`FxPlaces::MOST`].
    pub used: usize,
    /// The FX that wait for a place.
    pub waiting: usize,
}

/// The most beats that a play goes on in one frame. More, or back, is a jump: the FX starts again.
const JUMP: f64 = 1.0;

/// The places of the FX that run.
#[derive(Clone, Copy, Debug)]
pub struct FxPlaces {
    places: [Option<Place>; Self::MOST],
    /// The number of the last run.
    runs: u64,
}

impl FxPlaces {
    /// The most FX that run at the same time (D3).
    pub const MOST: usize = 32;

    pub const FREE: Self = Self {
        places: [None; Self::MOST],
        runs: 0,
    };

    /// Before the FX of a frame: gives the places to `cues`, all cues with FX that show in it. All FX
    /// of a cue have a place, or none of them (D3).
    ///
    /// | The cue | gets |
    /// |---|---|
    /// | has a place for each FX | keeps them, also in a Fade out |
    /// | has a place for some, after an edit | the others, when they are free. Else it loses all, and waits |
    /// | waits | a place for each FX, when they are free, in the order of the ranks |
    /// | does not show any more | loses all, first |
    pub fn share(&mut self, cues: &mut [(FxRank, FxCue)]) {
        cues.sort_unstable_by_key(|(rank, _)| *rank);
        for place in &mut self.places {
            *place = place.filter(|place| cues.iter().any(|(_, cue)| cue.has(place)));
        }
        for waits in [false, true] {
            for (_, cue) in cues.iter() {
                let held = self.places.iter().flatten().filter(|p| cue.has(p)).count();
                if (held == 0) != waits || held == cue.count {
                    continue;
                }
                if cue.count - held <= Self::MOST - self.used() {
                    self.take(cue);
                } else {
                    self.leave(|place| cue.has(place));
                }
            }
        }
    }

    /// Gives each FX of `cue` that has no place a free one.
    fn take(&mut self, cue: &FxCue) {
        let &FxCue {
            entry,
            stack,
            cue,
            count,
        } = cue;
        for item in (0..count).map(|at| FxItem { stack, cue, at }) {
            if self.place_of(entry, item).is_none()
                && let Some(place) = self.places.iter_mut().find(|place| place.is_none())
            {
                *place = Some(Place {
                    entry,
                    item,
                    ran: None,
                });
            }
        }
    }

    fn leave(&mut self, goes: impl Fn(&Place) -> bool) {
        for place in &mut self.places {
            *place = place.filter(|place| !goes(place));
        }
    }

    fn place_of(&self, entry: usize, item: FxItem) -> Option<usize> {
        (self.places.iter())
            .position(|place| place.is_some_and(|p| (p.entry, p.item) == (entry, item)))
    }

    /// How many places are in use.
    pub fn used(&self) -> usize {
        self.places.iter().flatten().count()
    }

    /// Whether the FX of `cue` have their places.
    pub fn has(&self, cue: &FxCue) -> bool {
        self.places.iter().flatten().any(|place| cue.has(place))
    }

    /// Runs `item` of the play `entry` in this frame, `beats` after the start of the play and at
    /// `rate`, with the part that `fade` gives. At a new rate it goes on from its count of the last
    /// frame. In the show of a song only the song gives the count, so a jump gives the same count
    /// as the run. `None` when it has no place ([`Self::share`]).
    pub fn run(
        &mut self,
        (entry, item): (usize, FxItem),
        (beats, rate): (f64, f64),
        fade: FxFade,
    ) -> Option<FxNow> {
        let place = self.place_of(entry, item)?;
        let ran = &mut self.places.get_mut(place)?.as_mut()?.ran;
        let goes_on = ran.is_some_and(|ran| (beats - ran.beats).abs() <= JUMP);
        self.runs += u64::from(!goes_on);
        let now = ran.get_or_insert(Ran {
            run: self.runs,
            beats,
            rate,
            ahead: 0.0,
            part: 0.0,
            pressed: 0.0,
        });
        if entry < SOURCES {
            now.ahead += now.beats * (now.rate - rate);
        }
        if !goes_on {
            now.run = self.runs;
        }
        (now.beats, now.rate) = (beats, rate);
        let from = fade.from.unwrap_or(now.pressed);
        now.part = from + (fade.to - from) * fade.fade_in.part();
        Some(FxNow {
            place,
            run: now.run,
            count: beats * rate + now.ahead,
            part: now.part,
            to: fade.to,
        })
    }

    /// Whether the run `run` of an FX has the place `place`.
    pub fn holds(&self, place: usize, run: u64) -> bool {
        let place = self.places.get(place).and_then(Option::as_ref);
        place.is_some_and(|place| place.ran.is_some_and(|ran| ran.run == run))
    }

    /// The first FX of each cue of the play `entry` that has places, but not of the cue `shown`: these
    /// cues fade out after a press on Go or Back.
    pub fn leaving(&self, entry: usize, shown: Option<&FxCue>) -> [Option<FxItem>; Self::MOST] {
        self.places.map(|place| {
            let first = place.filter(|p| p.entry == entry && p.item.at == 0)?;
            (!shown.is_some_and(|shown| shown.has(&first))).then_some(first.item)
        })
    }

    /// A press on Go or Back in the play `entry`: each of its FX fades from the part that it has.
    pub fn press(&mut self, entry: usize) {
        for place in (self.places.iter_mut().flatten()).filter(|p| p.entry == entry) {
            if let Some(ran) = &mut place.ran {
                ran.pressed = ran.part;
            }
        }
    }

    /// The plan of the play `entry` changed: `to` gives an FX as the new plan names it, and `None`
    /// for one that is gone.
    pub fn moved(&mut self, entry: usize, to: impl Fn(FxItem) -> Option<FxItem>) {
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
        self.leave(|place| place.entry == entry);
    }
}
