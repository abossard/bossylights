//! Where a cue fades in from (A 50, A 55, RECORD-LIVE). Only calculations.
//!
//! A play takes the output at each press on Go or Back. A take has no such output, because the
//! Playhead can be at each place at once: so the values at the press come from the cues before it.

use crate::compile::Leaf;
use crate::turns::{Presses, Turns, light_of};
use alloc::collections::BTreeSet;
use core::time::Duration;
use engine_core::{ActiveCues, AtPress, ChannelSet, CueMix, CueWord, FadeStart, Field, Pages};
use rig::{LitBy, Targets};

/// The most cues that a cue of a take fades from. When more presses come in 1 Fade in, the oldest
/// of these cues counts as at the end of its Fade in.
pub(crate) const TRAIL: usize = 8;

/// The cue of each row of Go and Back from a press of a take on, or from the start of the cue stack.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rows {
    pub(crate) active: ActiveCues,
    /// The song time of it.
    pub(crate) place: Duration,
}

/// The cues of a take up to a press, the oldest one first: each one faded in up to the press after
/// it.
#[derive(Clone, Copy, Debug, Default)]
pub struct Passed<'a> {
    rows: &'a [Rows],
    /// The level of the fader at the end of each one.
    ends: [u8; TRAIL],
}

impl<'a> Passed<'a> {
    /// `rows` but the last one, which came at the press. `level` gives the level of the fader at a
    /// song time.
    pub(crate) fn new(rows: &'a [Rows], level: impl Fn(Duration) -> u8) -> Self {
        let mut ends = [0; TRAIL];
        for (end, press) in ends.iter_mut().zip(rows.iter().skip(1)) {
            *end = level(press.place);
        }
        let rows = rows.split_last().map_or(rows, |(_, before)| before);
        Self { rows, ends }
    }

    /// The newest one with the level at its end, and those before it.
    pub(crate) fn split_last(self) -> Option<(&'a Rows, u8, Self)> {
        let (last, rows) = self.rows.split_last()?;
        Some((last, *self.ends.get(rows.len())?, Self { rows, ..self }))
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.rows.is_empty()
    }
}

/// What a cue stack showed at the last press on Go or Back.
#[derive(Clone, Copy)]
pub enum Pressed<'a> {
    /// The output, which the play took.
    Output(&'a AtPress),
    /// The cues of a take.
    Cues(Passed<'a>),
    /// The same for cue stacks that play beside each other.
    Presses(&'a Presses<'a>),
}

impl<'a> From<&'a AtPress> for Pressed<'a> {
    fn from(at: &'a AtPress) -> Self {
        Self::Output(at)
    }
}

/// A cue at the press after it.
#[derive(Clone, Copy)]
pub(crate) struct Showed<'a> {
    pub(crate) leaf: &'a Leaf,
    /// How far it was in its Fade in.
    pub(crate) part: f64,
    /// The level of the fader.
    pub(crate) level: u8,
}

/// The part of the way between 2 colours that shows while the intensity `by` goes from `from` to `to` with a dark end:
/// 1 or 0, because this is a fade of the intensity only ([`engine_core::Offers::whiten`]). `below` says which
/// intensities give light below, and with `None` none does.
pub(crate) fn shown_part(
    by: LitBy,
    [from, to]: [Option<CueMix>; 2],
    below: Option<&Turns>,
) -> Option<f64> {
    let is_lit_below = || below.is_some_and(|below| below.is_lit_below(by.intensity));
    let is_dark = |end: Option<CueMix>| {
        end.map_or_else(
            || !is_lit_below(),
            |end| end.is_dark(by.dark, is_lit_below()),
        )
    };
    match (is_dark(from), is_dark(to)) {
        (true, false) => Some(1.0),
        (false, true) => Some(0.0),
        _ => None,
    }
}

/// The cues that a cue of a take fades from, the oldest one first.
pub(crate) struct Trail<'a> {
    cues: [Option<Showed<'a>>; TRAIL + 1],
    /// The cue stack has no Fade in from the value below.
    at_once: bool,
}

impl<'a> Trail<'a> {
    /// `cues` gives the cues from the newest one.
    pub(crate) fn new(cues: impl Iterator<Item = Showed<'a>>, at_once: bool) -> Self {
        let mut trail = Self {
            cues: [None; TRAIL + 1],
            at_once,
        };
        for (place, cue) in trail.cues.iter_mut().rev().zip(cues) {
            *place = Some(cue);
        }
        trail
    }

    /// Where `field` was at the press, with no FX when `is_plain`. `below` is as in [`shown_part`].
    fn start(
        &self,
        (field, is_plain): (Field, bool),
        targets: Targets<'_>,
        below: Option<&Turns>,
    ) -> FadeStart {
        let by = targets.lit_by(field);
        let (mut now, mut light) = (None, None);
        for cue in self.cues.iter().flatten() {
            let part = if self.at_once && now.is_none() {
                1.0
            } else {
                cue.part
            };
            let mix = |value: Option<CueWord>| value.map(|value| CueMix::new(value, cue.level));
            let shown = by.and_then(|by| {
                let to = mix(cue.leaf.intensity_with((by, is_plain), targets));
                let ends = [light, to];
                light = CueMix::between(light, to, part);
                shown_part(by, ends, below).filter(|_| part < 1.0)
            });
            let to = mix(cue.leaf.word_with((field, is_plain), targets));
            now = CueMix::between(now, to, shown.unwrap_or(part));
        }
        now.map_or(FadeStart::Below, FadeStart::Mix)
    }

    /// Each cue once, the newest one first, with the part of it that showed at the press.
    pub(crate) fn shares(&self) -> impl Iterator<Item = (&'a Leaf, f64)> {
        let cues = || self.cues.iter().flatten();
        cues().rev().enumerate().filter_map(move |(at, last)| {
            let same = |cue: &Showed<'_>| core::ptr::eq(cue.leaf, last.leaf);
            let newer = cues().rev().take(at).any(same);
            let share = cues().fold(0.0, |share, cue| {
                let to = if same(cue) { cue.part } else { 0.0 };
                share * (1.0 - cue.part) + to
            });
            (!newer).then_some((last.leaf, share))
        })
    }
}

/// Where the values of the cue that shows fade in from.
#[expect(
    clippy::large_enum_variant,
    reason = "it stays on the stack for one part of one frame, and a box takes memory in each frame"
)]
pub(crate) enum Origin<'a> {
    /// The values of the cue before it, else the value below (A 50).
    Cue(Option<&'a Leaf>),
    /// The output that the play took (A 55).
    Output(&'a AtPress),
    Trail(Trail<'a>),
    /// As `Trail`, for the cue stacks that play beside each other.
    Presses(&'a Presses<'a>),
}

impl Origin<'_> {
    /// On a light in `no_fx`, no FX gave light. `below` is as in [`shown_part`].
    pub(crate) fn start(
        &self,
        field: Field,
        (targets, no_fx): (Targets<'_>, &BTreeSet<u32>),
        below: Option<&Turns>,
    ) -> FadeStart {
        let is_plain = !no_fx.is_empty()
            && light_of(field, targets).is_some_and(|light| no_fx.contains(&light));
        match self {
            Self::Cue(earlier) => earlier
                .and_then(|earlier| earlier.word_with((field, is_plain), targets))
                .map_or(FadeStart::Below, FadeStart::Cue),
            Self::Output(pressed) if is_plain && pressed.is_opened(field) => FadeStart::Below,
            Self::Output(pressed) => pressed.start(field),
            Self::Trail(trail) => trail.start((field, is_plain), targets, below),
            Self::Presses(presses) => presses.start(field, below),
        }
    }

    /// Puts the channels that the cue stack had control of at the press into `sets`.
    pub(crate) fn controlled(&self, sets: &mut Pages<ChannelSet>, targets: Targets<'_>) {
        if let Self::Output(pressed) = self {
            return pressed.controlled(sets);
        }
        for (_, set) in sets.iter_mut() {
            *set = ChannelSet::NONE;
        }
        let mut put = |leaf: &Leaf| leaf.fields(targets, |field| field.put_in(sets));
        match self {
            Self::Trail(trail) => trail.cues.iter().flatten().for_each(|cue| put(cue.leaf)),
            Self::Presses(presses) => presses.leaves().for_each(put),
            Self::Cue(earlier) => earlier.iter().copied().for_each(put),
            Self::Output(_) => {}
        }
    }
}
