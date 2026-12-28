//! The FX that run (FX-ITEM): at most [`Cue::FX`], each at its own place, with the beats that it
//! counted and the part of its size that it has. The tick owns the places and runs each FX of the
//! cues that show, once in each frame.

use crate::{Cue, Progress, SOURCES};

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
    /// A press on Go or Back took its cue away: it ends, or it fades out in the Fade in of the
    /// cue that came.
    leaves: bool,
    /// Whether it runs in this frame.
    runs: bool,
}

/// The most beats that a play goes on in one frame. More, or back, is a jump: the FX starts again.
const JUMP: f64 = 1.0;

/// The places of the FX that run.
#[derive(Clone, Copy, Debug)]
pub struct FxPlaces {
    places: [Option<Place>; Cue::FX],
    /// The number of the last run.
    runs: u64,
}

impl FxPlaces {
    pub const FREE: Self = Self {
        places: [None; Cue::FX],
        runs: 0,
    };

    /// Runs `item` of the play `entry` in this frame, `beats` after the start of the play and at
    /// `rate`, with the part that `fade` gives. At a new rate it goes on from its count of the last
    /// frame. In the show of a song only the song gives the count, so a jump gives the same count
    /// as the run. `None` when no place is free: the front books the places of each press and gives
    /// one free only when its FX ended, so this does not occur.
    pub fn run(
        &mut self,
        (entry, item): (usize, FxItem),
        (beats, rate): (f64, f64),
        fade: FxFade,
    ) -> Option<FxNow> {
        let place = self.place_for(entry, item)?;
        let held = self.places.get_mut(place)?;
        let own = held.filter(|p| (p.entry, p.item) == (entry, item));
        let goes_on = own.is_some_and(|p| (beats - p.beats).abs() <= JUMP);
        self.runs += u64::from(!goes_on);
        let now = held.insert(own.unwrap_or(Place {
            entry,
            item,
            run: self.runs,
            beats,
            rate,
            ahead: 0.0,
            part: 0.0,
            pressed: 0.0,
            leaves: false,
            runs: false,
        }));
        if entry < SOURCES {
            now.ahead += now.beats * (now.rate - rate);
        }
        if !goes_on {
            now.run = self.runs;
        }
        (now.beats, now.rate) = (beats, rate);
        let from = fade.from.unwrap_or(now.pressed);
        now.part = from + (fade.to - from) * fade.fade_in.part();
        now.leaves &= fade.to <= 0.0;
        now.runs = true;
        Some(FxNow {
            place,
            run: now.run,
            count: beats * rate + now.ahead,
            part: now.part,
            to: fade.to,
        })
    }

    /// The place of `item`, else a free one, else the one with the smallest part of an FX that does
    /// not run on: of the same play, because 2 presses on Go in one Fade in have the FX of 3 cues,
    /// of a part of a song, or of a play whose Go in this frame has no Fade in.
    fn place_for(&self, entry: usize, item: FxItem) -> Option<usize> {
        let find = |is: &dyn Fn(&Option<Place>) -> bool| self.places.iter().position(is);
        let own = |place: &Option<Place>| place.is_some_and(|p| (p.entry, p.item) == (entry, item));
        let left = || {
            (self.places.iter().enumerate())
                .filter_map(|(at, place)| Some((at, place.as_ref().filter(|p| !p.runs)?)))
                .filter(|(_, p)| p.entry == entry || p.leaves || p.entry >= SOURCES)
                .min_by(|(_, one), (_, other)| one.part.total_cmp(&other.part))
                .map(|(at, _)| at)
        };
        find(&own).or_else(|| find(&Option::is_none)).or_else(left)
    }

    /// Whether the run `run` of an FX has the place `place`.
    pub fn holds(&self, place: usize, run: u64) -> bool {
        let place = self.places.get(place).and_then(Option::as_ref);
        place.is_some_and(|place| place.run == run)
    }

    /// The FX of the play `entry` that ran in the last frame and do not run in this frame yet.
    pub fn leaving(&self, entry: usize) -> [Option<FxItem>; Cue::FX] {
        self.places.map(|place| {
            place
                .filter(|p| p.entry == entry && !p.runs)
                .map(|p| p.item)
        })
    }

    /// How many FX of the play `entry` still fade out after a press on Go or Back.
    pub fn fading_out(&self, entry: usize) -> usize {
        (self.places.iter().flatten())
            .filter(|p| p.entry == entry && p.leaves)
            .count()
    }

    /// A press on Go or Back in the play `entry`: each of its FX fades from the part that it has,
    /// and leaves if the cue that comes does not have it.
    pub fn press(&mut self, entry: usize) {
        for place in (self.places.iter_mut().flatten()).filter(|p| p.entry == entry) {
            place.pressed = place.part;
            place.leaves = true;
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
        for place in &mut self.places {
            if place.is_some_and(|p| p.entry == entry) {
                *place = None;
            }
        }
    }

    /// Each FX that did not run in this frame leaves its place.
    pub fn end_frame(&mut self) {
        for place in &mut self.places {
            *place = place.filter(|p| p.runs).map(|p| Place { runs: false, ..p });
        }
    }
}
