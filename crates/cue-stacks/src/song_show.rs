//! The show of a song (SONG-SHOW): which cue stacks play at a place of the song, and since when.
//! Only calculations.
//!
//! ```text
//! the corrected phases of the song + the show file + This song --> runs --> parts, from the lowest to the highest
//!                                                        the Playhead --> the parts that sound, each at its own time
//! ```
//!
//! | Level | What plays in a phase |
//! |---|---|
//! | [`SongLevel::ShowFile`] | the cue stacks of the show file under all phases, and above them those of the label of the phase. Instead of the show file in This song takes away the first ones for the Full song, and the others for a narrower scope |
//! | [`SongLevel::Rules`] | while Auto-DJ is on: the cue stacks that the rules select ([`crate::RulesInSong`]) in the times in which the desk plays no cue with an intensity of the levels below in this table, and nothing of the show file |
//! | [`SongLevel::WholeSong`], [`SongLevel::EachPhase`], [`SongLevel::OnePhase`] | the cue stacks of This song for this [`SongScope`] |
//! | [`SongLevel::Hit`] | one pass of the hit from the start of the phase, also past its end: the hit of the narrowest scope of This song that has one, else of the show file |
//! | [`SongLevel::Cues`] | the cue stacks of the cues of the song, each for its length: the priority level wins, then the later start |
//! | [`SongLevel::Take`] | what the take of the song plays ([`crate::Take`]): the priority level wins, then the later start or Go |
//! | [`SongLevel::TakeValues`] | what this take holds in the programmer: one part for each property of the lights that had the same values |
//! | [`SongLevel::LaterCues`] | the cues of [`SongLevel::Cues`] that are later than the take that plays: he added or moved them after the recording ([`SongCue::under`]) |
//!
//! The 2 levels of a take are one mix: each part has a rank ([`ranked`]).
//!
//! A cue of a phase plays at its place in the corrected phase, so it moves with the phase. A pinned
//! cue and a cue of a phase that is not there play at their time.
//!
//! A cue stack in a song has no clock. Its time is the time from the start of its part to the
//! Playhead, and its beats are this time in the beat of the song. So a place gives the same light
//! after a jump and after a run.

use crate::auto_dj::NEAR as NEAR_A_BAR;
use crate::compile::Plan;
use crate::library::STROBE;
use crate::line::Levels;
use crate::phase_map::{CorrectedPhase, Correction, PhaseMap};
use crate::recording::joined;
use crate::replay::{Stacks, Step, TakeRun};
use crate::take::{Action, Pass, PassLayer, Take, TakeTime, Thing, ms};
use crate::trail::{Passed, Rows};
use crate::{HoldKey, Patch, Show, SongCue};
use alloc::boxed::Box;
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::format;
use alloc::sync::Arc;
use alloc::vec::Vec;
use core::ops::Range;
use core::time::Duration;
use engine_core::{
    ActiveCues, BEATS_PER_BAR, BeatGrid, CuePhase, Hands, Held, HoldName, PhaseCell, PhaseEdit,
    PhaseLabel, Press, PriorityLevel, Progress, Property, Real, Refusal, Since, SongCueEdit,
    SongLevel, SongParts, SongPlace, SongScope, TakeEdit, Text, TimeUnit, When,
};
use show::{Draws, FxRow, Which};

/// What the show file has for the phases with one label: the cue stacks that run through the
/// phase, and the cue stacks of the hit. A later cue stack of a list wins.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct PhaseStacks {
    pub cue_stacks: Vec<u16>,
    pub hit: Vec<u16>,
}

/// What This song has for the phases of one scope.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SongStacks {
    pub cue_stacks: Vec<u16>,
    /// The hit in place of the hit of a wider scope and of the show file. An empty list is no
    /// hit, and `None` leaves the hit as it is.
    pub hit: Option<Vec<u16>>,
    /// Instead of the show file: its cue stacks of the same row do not play. For the Full song
    /// these are those under all phases, else those of the label.
    pub instead: bool,
}

/// What the show has for one song.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SongShow {
    /// The cues of the song (SONG-PLAY-RUN, A 168). The place in the list is the number of a cue
    /// ([`SongCueEdit`]), so an edit does not sort them.
    pub cues: Vec<SongCue>,
    pub stacks: BTreeMap<SongScope, SongStacks>,
    /// The corrections of its phases that a change of the show made and that its data does not have
    /// yet (PHASE-EDIT): the data gets them in the turn of the change, and no show file has them.
    /// `None`: those of the data count. An empty list: the operator took all of them away.
    pub corrections: Option<Vec<Correction>>,
    /// The takes of the song (RECORD-LIVE), by their numbers in the show.
    pub takes: Vec<u16>,
    /// The take of `takes` that plays.
    pub plays: Option<u16>,
}

/// What sounds of a plan at one moment ([`Plan::sounding`]).
#[derive(Clone, Copy, Debug)]
pub struct Sounding<'a> {
    /// The part of the show of a song: `None` for a plan that is no show.
    pub part: Option<SongPlace>,
    /// The rank of a part of a take ([`engine_core::Offers::rank`]): 0 for each other part.
    pub rank: u16,
    /// The part that keeps the places of its FX. A Go in a take gives another part, and the FX of its
    /// cue stack run on, as after an edit of the song ([`ShowOfSong::keep_fx`]).
    pub fx_of: Option<SongPlace>,
    pub plan: &'a Plan,
    /// The time and the beats since its start. In a Fade out they stay just before its end.
    pub since: Since,
    /// As `since`, and it counts on in a Fade out: the FX of the plan run on.
    pub moving: Since,
    /// The beats for a script, where a multiple of 4 is a bar: `None` for a plan that is no show. A
    /// part can start between 2 bars, as the first phase before the first beat of the song: its beats
    /// count from the bar of the song before it, as live.
    pub beat: Option<f64>,
    /// How far the Fade out of a part is.
    pub fade_out: Option<Progress>,
    /// How much of its intensity a rule has in its Fade in after an own cue of the song: all of it for each
    /// other part.
    pub level: u8,
    /// The Fade in of a part is over: the press of the take ended it.
    pub at_once: bool,
    /// As [`ActiveCues::fade_in`].
    pub fade_in: Option<Duration>,
    /// What the operator did with the cue stack of a part of a take: `None` for each other part.
    pub own: Option<Own<'a>>,
    /// The values that a take holds in the programmer: `None` for each other part.
    pub values: Option<HoldName>,
    /// The names that had these values before a split of their lights, the oldest one first.
    pub split_from: &'a [HoldName],
}

impl Sounding<'_> {
    /// The cues that it shows: its own, else those of its play, which has `play`.
    pub fn active(&self, play: ActiveCues) -> ActiveCues {
        ActiveCues {
            fade_in: self.fade_in,
            ..self.own.map_or(play, |own| own.active)
        }
    }
}

/// The fader, and Go and Back, of a cue stack of a take at one moment. No play has them. Values of
/// the take have it after the hand let them go: `active` has the time of this, and the next value
/// fades from no value before it.
#[derive(Clone, Copy, Debug)]
pub struct Own<'a> {
    pub level: u8,
    pub active: ActiveCues,
    /// The cues up to the last Go or Back that the cue still fades from, the oldest one first.
    pub before: Passed<'a>,
}

/// The cue stacks in `list` that are not in `gone`.
fn stay(list: &mut Vec<u16>, gone: &[u16]) {
    list.retain(|stack| !gone.contains(stack));
}

impl PhaseStacks {
    /// The cue stacks `gone` leave the show.
    pub(crate) fn remove(&mut self, gone: &[u16]) {
        stay(&mut self.cue_stacks, gone);
        stay(&mut self.hit, gone);
    }
}

/// The list of one cell after `edit`. A change of no list leaves it.
fn change(list: &mut Vec<u16>, edit: PhaseEdit) {
    match edit {
        PhaseEdit::Put { stack, alone, .. } => {
            if alone {
                list.clear();
            }
            if !list.contains(&stack) {
                list.push(stack);
            }
        }
        PhaseEdit::Remove { stack, .. } => stay(list, &[stack]),
        PhaseEdit::NoHit { .. } | PhaseEdit::Instead { .. } => {}
    }
}

impl SongStacks {
    /// A hit with no cue stack after Remove goes back to the hit of the wider scope: an empty
    /// hit is only what No hit in this song sets.
    fn change(&mut self, edit: PhaseEdit) {
        match edit {
            PhaseEdit::Put {
                cell: PhaseCell::Song { hit: true, .. },
                ..
            } => change(self.hit.get_or_insert_default(), edit),
            PhaseEdit::Remove {
                cell: PhaseCell::Song { hit: true, .. },
                stack,
            } => {
                if let Some(hit) = self.hit.as_mut().filter(|hit| !hit.is_empty()) {
                    stay(hit, &[stack]);
                    if hit.is_empty() {
                        self.hit = None;
                    }
                }
            }
            PhaseEdit::Put { .. } | PhaseEdit::Remove { .. } => change(&mut self.cue_stacks, edit),
            PhaseEdit::NoHit { on: true, .. } => self.hit = Some(Vec::new()),
            PhaseEdit::NoHit { on: false, .. } => {
                self.hit = self.hit.take().filter(|hit| !hit.is_empty());
            }
            PhaseEdit::Instead { on, .. } => self.instead = on,
        }
    }
}

impl SongCue {
    /// The phase of `phases` that it belongs to, and its distance in ms from the start of it.
    fn phase_in<'a>(&self, phases: &'a [Phase]) -> Option<(&'a Phase, u32)> {
        let of = self.phase?;
        let phase =
            (phases.iter()).find(|each| (each.label, each.number) == (of.label, of.number))?;
        Some((phase, of.offset))
    }

    /// The song time in ms at which it plays in a song with the phases `phases`.
    fn time_in(&self, phases: &[Phase]) -> u32 {
        (self.phase_in(phases))
            .filter(|_| !self.pinned)
            .map_or(self.time, |(phase, offset)| {
                millis(phase.start).saturating_add(offset)
            })
    }

    /// A new cue of the cue stack `stack` at `at` ms, up to the end of the phase there. In no phase
    /// it lasts 4 bars of the beat `beat`.
    fn new(at: u32, phases: &[Phase], beat: Duration, stack: u16) -> Self {
        let length = phase_at(phases, at).map_or_else(
            || millis(bar_of(beat).saturating_mul(4)),
            |phase| millis(phase.end) - at,
        );
        Self {
            time: at,
            length,
            phase: None,
            pinned: false,
            fade_in: None,
            under: None,
            stack,
        }
        .put(at, phases)
    }

    /// This cue at `at` ms: it belongs to the phase there.
    fn put(self, at: u32, phases: &[Phase]) -> Self {
        match phase_at(phases, at) {
            Some(phase) => self.in_phase(phase, at - millis(phase.start)),
            None => Self {
                time: at,
                phase: None,
                ..self
            },
        }
    }

    /// This cue at the distance `offset` in ms from the start of `phase`, to which it belongs.
    fn in_phase(self, phase: &Phase, offset: u32) -> Self {
        Self {
            time: millis(phase.start).saturating_add(offset),
            phase: Some(CuePhase {
                label: phase.label,
                number: phase.number,
                offset,
            }),
            ..self
        }
    }

    /// This cue with the same distance from the start of the next phase that has the label of the
    /// phase where it plays, up to the end of that phase at the latest.
    fn in_next(self, phases: &[Phase]) -> Result<Self, Refusal> {
        let at = self.time_in(phases);
        let phase = phase_at(phases, at).ok_or(Refusal::NoNextPhase)?;
        let next = (phases.iter())
            .find(|each| each.label == phase.label && each.start > phase.start)
            .ok_or(Refusal::NoNextPhase)?;
        let length = self.length;
        let copy = self.in_phase(next, at - millis(phase.start));
        let room = (millis(next.end).checked_sub(copy.time))
            .filter(|&room| room > 0)
            .ok_or(Refusal::NoRoomInPhase)?;
        Ok(Self {
            under: None,
            length: length.min(room),
            ..copy
        })
    }

    /// This cue after the phases `before` of its song became `after`. It keeps its phase, also with
    /// another label, and so it goes with the border of it. When its phase is gone, or a new phase is
    /// at its time, it stays at its time and belongs to the phase there. A cue that has no phase
    /// belongs to the one that holds its start.
    fn followed(self, before: &[Phase], after: &[Phase]) -> Self {
        let time = self.time;
        let own = if self.phase.is_none() {
            self.put(time, before)
        } else {
            self
        };
        let at = own.time_in(before);
        let is_new = phase_at(after, at).is_some_and(|phase| phase.was(before, after).is_none());
        let now = (own.phase_in(before))
            .filter(|_| !is_new)
            .and_then(|(phase, offset)| {
                let now = (after.iter())
                    .filter(|each| {
                        (each.was(before, after)).is_some_and(|was| was.start == phase.start)
                    })
                    .max_by_key(|each| each.shares(phase))?;
                Some((now, offset))
            });
        match now {
            Some((now, offset)) => {
                let next = Self {
                    time: own.time,
                    ..own.in_phase(now, offset)
                };
                Self {
                    time: next.time_in(after),
                    ..next
                }
            }
            None => own.put(at, after),
        }
    }
}

/// `time` in ms, as the cues and the takes of a song have it.
pub(crate) fn millis(time: Duration) -> u32 {
    u32::try_from(time.as_millis()).unwrap_or(u32::MAX)
}

impl SongShow {
    /// Each cue follows its phase, after the phases `before` of the song became `after`. The cue
    /// stacks, the hit and Instead of This phase only stay with theirs ([`kept`]), and go with it.
    pub(crate) fn follow_phases(
        &mut self,
        before: Vec<CorrectedPhase>,
        after: Vec<CorrectedPhase>,
    ) {
        let (before, after) = (numbered(before), numbered(after));
        for cue in &mut self.cues {
            *cue = cue.followed(&before, &after);
        }
        let kept = kept(&before, &after);
        let followed = |scope: SongScope| {
            if !matches!(scope, SongScope::One { .. }) {
                return Some(scope);
            }
            if let Some(&(_, now)) = kept.iter().find(|(was, _)| covers(scope, was)) {
                return Some(now.scope());
            }
            // Its phase is gone, or another phase has its number now. Else no phase had this
            // number, and it stays for one.
            (!before
                .iter()
                .chain(&after)
                .any(|phase| covers(scope, phase)))
            .then_some(scope)
        };
        // A new map: a rename one by one writes Drop 3 over Drop 2 before Drop 2 has moved.
        self.stacks = core::mem::take(&mut self.stacks)
            .into_iter()
            .filter_map(|(scope, stacks)| Some((followed(scope)?, stacks)))
            .collect();
    }

    /// Whether the song has a show of its own: a cue stack, a hit, a cue or a take that plays. A
    /// record with only corrections of the phases is none. A song on a deck plays only
    /// with one, and the open song also plays the cue stacks of the show file (DECK-SHOWS).
    fn plays_something(&self) -> bool {
        let lists = |own: &SongStacks| !own.cue_stacks.is_empty() || own.hit.is_some();
        !self.cues.is_empty() || self.plays.is_some() || self.stacks.values().any(lists)
    }

    /// The cue stacks `gone` leave the show, with the cues that refer to them. A hit with no other
    /// cue stack goes back to the hit of the wider scope, and a scope with nothing goes.
    pub(crate) fn remove(&mut self, gone: &[u16]) {
        self.cues.retain(|each| !gone.contains(&each.stack));
        for stacks in self.stacks.values_mut() {
            for &stack in gone {
                for hit in [false, true] {
                    // the list of one scope, whichever it is
                    let of = SongScope::Whole;
                    let cell = PhaseCell::Song { of, hit };
                    stacks.change(PhaseEdit::Remove { cell, stack });
                }
            }
        }
        (self.stacks).retain(|_, stacks| *stacks != SongStacks::default());
    }
}

/// One phase of a song: its label, its number among the phases with this label, counted from 1,
/// and its time.
struct Phase {
    label: PhaseLabel,
    number: u16,
    start: Duration,
    end: Duration,
}

impl Phase {
    const fn scope(&self) -> SongScope {
        let (label, number) = (self.label, self.number);
        SongScope::One { label, number }
    }

    /// How much time it has together with `other`.
    fn shares(&self, other: &Self) -> Duration {
        (self.end.min(other.end)).saturating_sub(self.start.max(other.start))
    }

    /// Whether this phase of `after` has time of `old` because a border moved: no phase of `after`
    /// starts where `old` did.
    fn moved_from(&self, old: &Self, after: &[Self]) -> bool {
        after.iter().all(|phase| phase.start != old.start) && !self.shares(old).is_zero()
    }

    /// The phase of `before` that this phase of `after` was: the one with its start. Where no phase
    /// started, a border moved to: then it is the phase whose own start is gone and that has the most
    /// time of this one. `None` for a new phase.
    fn was<'a>(&self, before: &'a [Self], after: &[Self]) -> Option<&'a Self> {
        let moved = || {
            (before.iter())
                .filter(|each| self.moved_from(each, after))
                .max_by_key(|each| self.shares(each))
        };
        (before.iter().find(|each| each.start == self.start)).or_else(moved)
    }
}

/// Whether a phase of before and a phase of after are the same one, by one rule of [`kept`].
type Same<'a> = &'a dyn Fn(&Phase, &Phase) -> bool;

/// Which phase of `before` is which phase of `after`, for the cue stacks of This phase only. Each
/// phase is in 1 pair at most. The first rule that finds a pair counts, and each rule goes over all
/// phases before the next one starts. [`Phase::was`] goes by the start alone, which is right for a
/// cue, because a cue keeps its time. It is wrong here: when the first phase goes, the next one
/// takes its time, and by its start it would be the phase that is gone.
fn kept<'a>(before: &'a [Phase], after: &'a [Phase]) -> Vec<(&'a Phase, &'a Phase)> {
    let rules: [Same; 4] = [
        &|was, now| (was.label, was.start) == (now.label, now.start),
        &|was, now| (was.label, was.end) == (now.label, now.end),
        &|was, now| was.start == now.start,
        &|was, now| now.moved_from(was, after),
    ];
    let mut pairs: Vec<(&Phase, &Phase)> = Vec::new();
    for rule in rules {
        for now in after {
            // in one list, the start tells each phase from the others
            if pairs.iter().any(|(_, taken)| taken.start == now.start) {
                continue;
            }
            let was = (before.iter())
                .filter(|was| pairs.iter().all(|(taken, _)| taken.start != was.start))
                .filter(|was| rule(was, now))
                .max_by_key(|was| now.shares(was));
            pairs.extend(was.map(|was| (was, now)));
        }
    }
    pairs
}

/// Whether a cue stack with the name `name` is for the phases with `label`: it is one of those that
/// Fill the page makes for them, or the label is in its name.
fn fits(name: &str, label: PhaseLabel) -> bool {
    let (word, names): (&str, &[&str]) = match label {
        PhaseLabel::Intro => ("intro", &["blue", "wave"]),
        PhaseLabel::Buildup => ("buildup", &["violet", "chase"]),
        PhaseLabel::Drop => ("drop", &["colour chase", "circle", "haze"]),
        PhaseLabel::Breakdown => ("breakdown", &["cyan", "line"]),
        PhaseLabel::Outro => ("outro", &["blue", "sparkle"]),
    };
    let name = name.to_lowercase();
    names.contains(&name.as_str()) || name.contains(word)
}

/// The cue with the number `cue` in the list `cues` of a song.
fn cue_of(cues: &mut [SongCue], cue: u16) -> Result<&mut SongCue, Refusal> {
    cues.get_mut(usize::from(cue)).ok_or(Refusal::NotACommand)
}

/// The song time in ms at which a new cue starts, in a song whose data gives `data` and with the
/// Playhead at `playhead`.
fn new_cue_at(data: Option<&PhaseMap>, playhead: Duration) -> u32 {
    millis(data.map_or(playhead, |data| data.new_cue_at(playhead)))
}

/// The phase at the song time `at`. Each border counts in whole ms, as the cues have it: a cue that
/// starts at a border is in the phase after it.
fn phase_at(phases: &[Phase], at: u32) -> Option<&Phase> {
    (phases.iter()).find(|phase| (millis(phase.start)..millis(phase.end)).contains(&at))
}

/// The number of each phase of a song with `labels`, in their order: its place among the phases with
/// its label, counted from 1.
pub fn phase_numbers(labels: impl IntoIterator<Item = PhaseLabel>) -> impl Iterator<Item = u16> {
    let mut counts: BTreeMap<PhaseLabel, u16> = BTreeMap::new();
    labels.into_iter().map(move |label| {
        let count = counts.entry(label).or_default();
        *count = count.saturating_add(1);
        *count
    })
}

/// `phases`, each with its number.
fn numbered(phases: Vec<CorrectedPhase>) -> Vec<Phase> {
    let numbers: Vec<u16> = phase_numbers(phases.iter().map(|phase| phase.label)).collect();
    (phases.into_iter().zip(numbers))
        .map(|(CorrectedPhase { label, time, .. }, number)| Phase {
            label,
            number,
            start: time.start,
            end: time.end,
        })
        .collect()
}

/// The level of the cue stacks that This song has for `scope`.
const fn level_of(scope: SongScope) -> SongLevel {
    match scope {
        SongScope::Whole => SongLevel::WholeSong,
        SongScope::Each { .. } => SongLevel::EachPhase,
        SongScope::One { .. } => SongLevel::OnePhase,
    }
}

fn covers(scope: SongScope, phase: &Phase) -> bool {
    match scope {
        SongScope::Whole => true,
        SongScope::Each { label } => label == phase.label,
        SongScope::One { label, number } => (label, number) == (phase.label, phase.number),
    }
}

/// The cue stacks that the show file and This song have for the phases.
struct Lists<'a> {
    show_file: &'a BTreeMap<Option<PhaseLabel>, PhaseStacks>,
    this_song: Option<&'a BTreeMap<SongScope, SongStacks>>,
}

impl<'a> Lists<'a> {
    /// What This song has for `phase`, from the full song to this phase only.
    fn own(&self, phase: &Phase) -> impl DoubleEndedIterator<Item = (SongScope, &'a SongStacks)> {
        (self.this_song.into_iter().flatten())
            .map(|(scope, stacks)| (*scope, stacks))
            .filter(|(scope, _)| covers(*scope, phase))
    }

    /// What This song has for the full song.
    fn whole(&self) -> Option<&'a SongStacks> {
        self.this_song.and_then(|own| own.get(&SongScope::Whole))
    }

    /// The cue stacks of the show file under all phases: none where This song plays Instead of
    /// them.
    fn under_all(&self) -> &'a [u16] {
        match self.show_file.get(&None) {
            Some(stacks) if !self.whole().is_some_and(|own| own.instead) => &stacks.cue_stacks,
            _ => &[],
        }
    }

    /// The cue stacks that start at `level` with `phase`, a later one above an earlier one. Those
    /// of the show file under all phases are below them ([`Self::under_all`]).
    fn at(&self, level: SongLevel, phase: &Phase) -> &'a [u16] {
        let show_file = self.show_file.get(&Some(phase.label));
        match level {
            SongLevel::ShowFile
                if (self.own(phase))
                    .any(|(scope, own)| own.instead && scope != SongScope::Whole) =>
            {
                &[]
            }
            SongLevel::ShowFile => show_file.map_or(&[], |stacks| &stacks.cue_stacks),
            SongLevel::WholeSong | SongLevel::EachPhase | SongLevel::OnePhase => self
                .own(phase)
                .find(|(scope, _)| level_of(*scope) == level)
                .map_or(&[], |(_, own)| &own.cue_stacks),
            SongLevel::Hit => (self.own(phase).rev())
                .find_map(|(_, own)| own.hit.as_deref())
                .or(show_file.map(|stacks| stacks.hit.as_slice()))
                .unwrap_or_default(),
            SongLevel::Rules
            | SongLevel::Cues
            | SongLevel::Take
            | SongLevel::TakeValues
            | SongLevel::LaterCues => &[],
        }
    }

    /// The runs at `level`, in the order of their start, and those that start together in the
    /// order of their list. A cue stack in 2 phases that follow each other plays on: it is one
    /// run. The end of a phase does not end a hit.
    fn runs(&self, level: SongLevel, phases: &[Phase]) -> Vec<Run> {
        let under_all = if level == SongLevel::ShowFile {
            self.under_all()
        } else {
            &[]
        };
        // A song with no phases is one part: the Full song.
        if phases.is_empty() {
            let whole = if level == SongLevel::WholeSong {
                self.whole().map_or(&[][..], |own| &own.cue_stacks)
            } else {
                under_all
            };
            return (whole.iter())
                .map(|&stack| Run::new(stack, Duration::ZERO, Duration::MAX))
                .collect();
        }
        let mut runs: Vec<Run> = Vec::new();
        for phase in phases {
            for &stack in under_all.iter().chain(self.at(level, phase)) {
                let before = runs
                    .iter_mut()
                    .find(|run| run.stack == stack && run.end == phase.start);
                match before {
                    Some(run) => run.end = phase.end,
                    None => {
                        let end = if level == SongLevel::Hit {
                            Duration::MAX
                        } else {
                            phase.end
                        };
                        runs.push(Run::new(stack, phase.start, end));
                    }
                }
            }
        }
        runs
    }
}

/// A cue stack in the song from `start` to `end`: the phases, a cue or a take gives it.
pub(crate) struct Run {
    pub(crate) stack: u16,
    pub(crate) start: Duration,
    pub(crate) end: Duration,
    /// How long it played before `start`.
    pub(crate) age: Duration,
    /// The song time at which its Fade in is over at the latest.
    pub(crate) full: Duration,
    /// The song time at which it is gone, also from its Fade out.
    pub(crate) gone: Duration,
    /// As [`SongCue::fade_in`].
    pub(crate) fade_in: Option<Real>,
}

impl Run {
    pub(crate) const fn new(stack: u16, start: Duration, end: Duration) -> Self {
        Self {
            stack,
            start,
            end,
            age: Duration::ZERO,
            full: Duration::MAX,
            gone: Duration::MAX,
            fade_in: None,
        }
    }

    /// It stops at `at`, or before, with no Fade out when `at_once`.
    pub(crate) fn stop(&mut self, at: Duration, at_once: bool) {
        let stops = if at_once {
            &mut self.gone
        } else {
            &mut self.end
        };
        *stops = at.min(*stops);
    }

    /// The song time at which it stops.
    pub(crate) fn stops(&self) -> Duration {
        self.end.min(self.gone)
    }

    /// Whether it starts before it stops.
    pub(crate) fn plays(&self) -> bool {
        self.start < self.stops()
    }
}

fn bar_of(beat: Duration) -> Duration {
    beat.saturating_mul(BEATS_PER_BAR as u32)
}

/// How long `plan` plays in a song whose beat lasts `beat`, when it stops by itself. A pass with no
/// length lasts 1 bar.
fn pass(plan: &Plan, beat: Duration) -> Option<Duration> {
    (plan.pass(beat)).map(|pass| if pass.is_zero() { bar_of(beat) } else { pass })
}

/// The cue stacks of the show for a take, in a song whose data gives `data` and whose beat lasts
/// `beat`.
struct Today<'a> {
    show: &'a Show,
    data: Option<&'a PhaseMap>,
    beat: Duration,
}

impl<'a> Today<'a> {
    fn new(show: &'a Show, data: Option<&'a PhaseMap>) -> Self {
        let beat = beat_of(data);
        Self { show, data, beat }
    }
}

/// How long a beat of a song lasts whose data gives `data`.
pub(crate) fn beat_of(data: Option<&PhaseMap>) -> Duration {
    data.map_or(Duration::from_secs(1), |data| data.beat)
}

/// [`PhaseMap::since_bar`] in a song whose data gives `data`: nothing with no data.
fn since_bar(data: Option<&PhaseMap>, at: Duration, age: Duration) -> Duration {
    data.map_or(Duration::ZERO, |data| data.since_bar(at, age))
}

impl Stacks for Today<'_> {
    fn start(&self, stack: u16, at: Duration) -> Duration {
        let when = (self.show.button(stack)).map_or(When::Now, |button| button.start);
        self.data.map_or(at, |data| data.next(when, at))
    }

    fn pass(&self, stack: u16) -> Option<Duration> {
        pass(self.show.plans.get(&stack)?, self.beat)
    }

    fn solo_group(&self, stack: u16) -> Option<Text> {
        self.show.stack(stack).solo_group
    }
}

/// The song data rounds the start of a phase to 1 ms, so a phase can end less than this time after
/// its last beat.
const ROUNDING: Duration = Duration::from_millis(1);

/// 1 beat of a song with no tempo, for [`ShowOfSong::switched`].
const NEAR: Duration = Duration::from_millis(500);

/// What a take says about a part. The parts of a cue stack that is on share its lines and its steps.
#[derive(Debug, PartialEq, Eq)]
struct Taken {
    /// The song time of the action that started the cue stack.
    on: Duration,
    levels: Arc<Levels>,
    /// The cues of the cue stack from its start on, one for each Go and Back.
    rows: Arc<[Rows]>,
    /// The place in `rows` of the first cue that the part fades from, and of its own cue.
    before: usize,
    shows: usize,
}

impl Taken {
    /// The cues that the part still fades from, the oldest one first, and then its own cue.
    fn rows(&self) -> &[Rows] {
        (self.rows.get(self.before..=self.shows)).unwrap_or_default()
    }

    /// At the song time `place`, while the hand did what `hands` say with the cue stack `stack`. A
    /// level of the hand goes from one line of the take up to the next one.
    fn at(&self, place: Duration, (stack, hands): (u16, &Hands)) -> Own<'_> {
        let level = |place| {
            self.levels.at(place).map_or(u8::MAX, |(during, level)| {
                (hands.level(Held::Stack(stack), &during)).unwrap_or(level)
            })
        };
        let rows = self.rows();
        Own {
            level: level(place),
            active: (rows.last()).map_or_else(ActiveCues::default, |row| row.active),
            before: Passed::new(rows, level),
        }
    }
}

/// The order of a part of a take, from the lowest. The first 2 give its rank.
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord)]
struct Order {
    layer: PassLayer,
    source: OfTake,
    /// Its start or Go in this layer.
    start: Duration,
    /// Its own start or Go, which decides between the parts of a pass after the end of the pass.
    own: Duration,
}

/// What gives a part of a take, from the lowest: as live, the programmer is above each cue stack.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum OfTake {
    CueStack(PriorityLevel),
    Programmer,
}

/// The parts of a take from the lowest to the highest, each with its place in its level and with its
/// rank: the Mixer compares 2 ranks as it compares 2 priority levels.
fn ranked(mut parts: Vec<(Order, Part)>) -> impl Iterator<Item = Part> {
    parts.sort_by(|(one, _), (other, _)| one.cmp(other));
    let (mut places, mut rank, mut last) = (BTreeMap::new(), 0_u16, None);
    parts.into_iter().map(move |(order, mut part)| {
        let of = (order.layer, order.source);
        if last.as_ref().is_some_and(|last| *last != of) {
            rank = rank.saturating_add(1);
        }
        last = Some(of);
        let place: &mut u16 = places.entry(part.at.level).or_default();
        part.at.place = *place;
        *place = place.saturating_add(1);
        part.rank = rank;
        part
    })
}

/// The time from `start` to `end` of something that is in `layer` of a take: with its layer, and cut
/// where it comes down.
fn layers(
    (start, end): (Duration, Duration),
    layer: &PassLayer,
) -> impl Iterator<Item = (PassLayer, [Duration; 2])> {
    let cuts = move || {
        layer
            .ends()
            .rev()
            .filter(move |at| start < *at && *at < end)
    };
    (core::iter::once(start).chain(cuts()))
        .zip(cuts().chain([end]))
        .map(|(from, to)| (layer.at(from), [from, to]))
}

/// A plan that sounds in the song from `start` to `end`, and then in its Fade out.
#[derive(Debug, PartialEq, Eq)]
struct Part {
    at: SongPlace,
    /// As [`Sounding::rank`].
    rank: u16,
    /// As [`Sounding::fx_of`].
    fx_of: SongPlace,
    plan: Arc<Plan>,
    start: Duration,
    end: Duration,
    fade_out: Duration,
    /// The end of its Fade out, or the time at which it is gone before.
    until: Duration,
    /// The time at which its cue stack is gone, also from the Fade out of a stop by the hand.
    gone: Duration,
    /// How long it played before `start`.
    age: Duration,
    /// How long its intensity comes in from nothing when it goes on after an own cue of the song: the Fade in of
    /// a rule.
    comes_in: Duration,
    /// How long after a bar its beats start for a script.
    since_bar: Duration,
    /// From here it has no Fade in.
    full: Duration,
    /// As [`Sounding::fade_in`].
    fade_in: Option<Duration>,
    /// The song times in which its cue sets an intensity, in order ([`Self::with_intensities`]).
    intensities: Vec<Range<Duration>>,
    take: Option<Taken>,
    values: Option<Values>,
}

/// When a part plays.
#[derive(Clone, Copy, Debug)]
struct Time {
    start: Duration,
    end: Duration,
    /// As [`Part::until`].
    until: Duration,
}

/// What a part has that plays the values that a take holds in the programmer.
#[derive(Debug, PartialEq, Eq)]
struct Values {
    name: HoldName,
    /// The names of the values that had its lights before a split, and were equal.
    split_from: Vec<HoldName>,
    /// The thing whose values it has from each song time in ms on, by its place in the take.
    of: Vec<(u32, u16)>,
    /// The values of the parts of its colour that its plan has, each from this song time on, and its
    /// plan without them.
    parts: Vec<(Duration, HoldName)>,
    alone: Option<Arc<Plan>>,
}

impl Values {
    /// The plan without the values of the parts.
    fn alone(&self) -> Option<&Plan> {
        self.alone.as_deref()
    }
}

impl Part {
    /// A part with no Fade out, whose beats start `since_bar` after a bar for a script.
    const fn new(
        at: SongPlace,
        plan: Arc<Plan>,
        (start, end): (Duration, Duration),
        since_bar: Duration,
    ) -> Self {
        Self {
            at,
            rank: 0,
            fx_of: at,
            plan,
            start,
            end,
            fade_out: Duration::ZERO,
            until: end,
            gone: Duration::MAX,
            age: Duration::ZERO,
            comes_in: Duration::ZERO,
            since_bar,
            full: Duration::MAX,
            fade_in: None,
            intensities: Vec::new(),
            take: None,
            values: None,
        }
    }

    /// The time since its cue stack started, at the Playhead `at`.
    fn age_at(&self, at: Duration) -> Duration {
        at.saturating_sub(self.start).saturating_add(self.age)
    }

    /// From its start to its end, and the end of its Fade out, while the hand did what `hands` say. `None` when
    /// the hand stopped its cue stack before it starts.
    fn time(&self, hands: &Hands) -> Option<Time> {
        let taken = self.take.as_ref().zip(self.plan.stack());
        let stop = taken.and_then(|(take, stack)| hands.stop(Held::Stack(stack), take.on));
        let (end, until) = match stop {
            Some(stop) if stop.at < self.start => return None,
            Some(stop) if stop.at_once => (self.end.min(stop.at), self.until.min(stop.at)),
            Some(stop) if stop.at < self.end => (
                stop.at,
                (stop.at.saturating_add(self.fade_out)).min(self.gone),
            ),
            Some(_) | None => (self.end, self.until),
        };
        let start = self.start;
        Some(Time { start, end, until })
    }

    /// This part, which is no rule, with the times in which its cue sets an intensity, in a song whose data gives
    /// `data`. Values that a take holds in the programmer are no cue.
    fn with_intensities(mut self, data: Option<&PhaseMap>) -> Self {
        if self.values.is_some() {
            return self;
        }
        let row = (self.take.as_ref()).and_then(|take| take.rows().last());
        let active = ActiveCues {
            fade_in: self.fade_in,
            ..row.map_or_else(ActiveCues::default, |row| row.active)
        };
        let end = data.and_then(|data| data.bars.last());
        let end = end.map(|end| self.end.min(*end).saturating_sub(self.start));
        let times =
            (self.plan).intensity_times((active, row.is_some()), (self.age, end), beat_of(data));
        let in_song = |at: Duration| at.saturating_add(self.start).min(self.end);
        self.intensities = (times.into_iter())
            .map(|time| in_song(time.start)..in_song(time.end))
            .collect();
        self
    }

    /// The times in which no rule plays because of it, when it is one of `parts`: its cue sets an intensity. A Fade
    /// out does not count.
    fn stops_rules(&self, parts: SongParts<'_>) -> impl Iterator<Item = Range<Duration>> + use<'_> {
        let end = self.own_time(parts).map_or(Duration::ZERO, |own| own.end);
        (self.intensities.iter())
            .map(move |time| time.start..time.end.min(end))
            .filter(|time| !time.is_empty())
    }

    /// The time in which it plays a cue stack of the song, when it is one of `parts`. A Fade out does not count,
    /// and values that a take holds in the programmer are no cue stack.
    fn own_time(&self, parts: SongParts<'_>) -> Option<Range<Duration>> {
        let hands = parts.hands_on(self.at.level);
        let time = self.stopped(self.time(hands.filter(|_| self.values.is_none())?)?, parts)?;
        Some(time.start..time.end.min(self.gone)).filter(|time| !time.is_empty())
    }

    /// `time` up to the Stop of the operator on the cue stack of a part of no take ([`SongParts::stopped`]). A part of a
    /// take has its Stop in [`Self::time`]. `None` when he stopped it before it starts.
    fn stopped(&self, time: Time, parts: SongParts<'_>) -> Option<Time> {
        let stop = (self.plan.stack())
            .filter(|_| self.take.is_none())
            .and_then(|stack| parts.stopped(stack, self.start));
        match stop {
            Some(at) if at < time.start => None,
            Some(at) if at < time.end => Some(Time {
                end: at,
                until: (at.saturating_add(self.fade_out)).min(self.gone),
                ..time
            }),
            Some(_) | None => Some(time),
        }
    }

    /// The part of its time in `gap`, in which the desk plays no cue of the song with an intensity: for a rule.
    fn in_gap(&self, gap: &Range<Duration>) -> Option<Time> {
        let (start, end) = (self.start.max(gap.start), self.end.min(gap.end));
        (start.saturating_add(NEAR_A_BAR) < end).then(|| Time {
            start,
            end,
            until: end.saturating_add(self.fade_out),
        })
    }

    /// As [`Sounding::level`], at the Playhead `at`, when it plays from `start`.
    fn level_at(&self, at: Duration, start: Duration) -> u8 {
        if start == self.start {
            return u8::MAX;
        }
        let comes = Progress {
            elapsed: at.saturating_sub(start),
            time: self.comes_in,
        };
        // a cast cuts the decimals
        (comes.part() * f64::from(u8::MAX) + 0.5) as u8
    }

    /// What sounds of it at the Playhead `at` when it plays in `time`, in a song whose beat lasts `beat`, while the
    /// hand has what `hands` say. In its Fade out the time stays before its last beat ends, so a loop stays in
    /// its last cue and does not start its next round, and the fader of a take stays before its 0.
    /// With `alone`, the hand let a part of its colour go.
    fn sounding(
        &self,
        at: Duration,
        Time { start, end, until }: Time,
        beat: Duration,
        (hands, alone): (&Hands, bool),
    ) -> Option<Sounding<'_>> {
        if at < start || until <= at || self.is_let_go(at, hands) {
            return None;
        }
        let let_go = self.let_go(hands);
        let taken = self.take.as_ref().zip(self.plan.stack());
        let last = if at < end {
            at
        } else {
            end.saturating_sub(ROUNDING)
        };
        let since = Since::at_tempo(self.age_at(last), beat);
        Some(Sounding {
            part: Some(self.at),
            rank: self.rank,
            fx_of: Some(self.fx_of),
            plan: self.alone().filter(|_| alone).unwrap_or(&self.plan),
            since,
            moving: Since::at_tempo(self.age_at(at), beat),
            beat: Some(
                Since::at_tempo(self.age_at(at).saturating_add(self.since_bar), beat)
                    .of(TimeUnit::Beats)
                    .as_secs_f64(),
            ),
            fade_out: at.checked_sub(end).map(|elapsed| Progress {
                elapsed,
                time: self.fade_out,
            }),
            level: self.level_at(last, start),
            at_once: self.full <= at,
            fade_in: self.fade_in,
            own: (taken.map(|(take, stack)| {
                let own = take.at(last, (stack, hands));
                let active = self.plan.walked(&own.active, since);
                Own { active, ..own }
            }))
            .or_else(|| {
                let active = ActiveCues {
                    at: Some(Since::at_tempo(let_go?, beat)),
                    ..ActiveCues::default()
                };
                Some(Own {
                    level: u8::MAX,
                    active,
                    before: Passed::default(),
                })
            }),
            values: self.values.as_ref().map(|values| values.name),
            split_from: (self.values.as_ref()).map_or(&[], |values| &values.split_from),
        })
    }

    /// The plan of its colour without the values of the parts, when these have another plan.
    fn alone(&self) -> Option<&Plan> {
        self.values.as_ref()?.alone()
    }

    /// Whether the hand let its values go after their last action up to the Playhead `at`. A new value
    /// of a part is no action on the colour.
    fn is_let_go(&self, at: Duration, hands: &Hands) -> bool {
        let last = || {
            let own = self.alone().unwrap_or(&self.plan);
            let last = own.cue_since(self.age_at(at))?;
            // the first value of a palette with a Fade waits for its end, and its action is the start
            let from = ms(self.values.as_ref()?.name.from);
            let waited = own.cue_since(from).is_none()
                && (last.checked_sub(ROUNDING))
                    .is_none_or(|before| own.cue_since(before).is_none());
            Some(if waited { from } else { last })
        };
        (self.let_go(hands)).is_some_and(|gone| last().is_none_or(|last| last <= gone))
    }

    /// The last time at which the hand let its values go, also before a split of its lights.
    fn let_go(&self, hands: &Hands) -> Option<Duration> {
        let Values {
            name, split_from, ..
        } = self.values.as_ref()?;
        hands.let_go(split_from.iter().chain([name]).copied())
    }

    /// How often a frame visits the lights of its plan: once, and once for each cue that it still
    /// fades from.
    fn visits(&self) -> usize {
        self.take.as_ref().map_or(1, |take| take.rows().len())
    }
}

/// The times in which the cue stacks of `own` that are in `parts` stop the rules ([`Part::stops_rules`]), in order
/// and with no overlap.
fn times_of(own: &[Part], parts: SongParts<'_>) -> Vec<Range<Duration>> {
    let mut each: Vec<_> = (own.iter())
        .flat_map(|part| part.stops_rules(parts))
        .collect();
    each.sort_unstable_by_key(|part| part.start);
    let mut times: Vec<Range<Duration>> = Vec::new();
    for part in each {
        match times.last_mut() {
            Some(last) if part.start <= last.end => last.end = last.end.max(part.end),
            _ => times.push(part),
        }
    }
    times
}

/// The parts of a song, from the lowest to the highest, and how long a beat of the song lasts.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct ShowOfSong {
    parts: Box<[Part]>,
    /// The start of each part, the first one before the others.
    starts: Box<[Duration]>,
    beat: Duration,
    /// The start of a bar of its beat grid. `None` with no beat grid.
    bar: Option<Duration>,
    /// How long after an action of the take a press can be for the same moment: 1 beat of the song.
    near: Duration,
    /// The levels of each master of its take.
    masters: Vec<(Thing, Levels)>,
}

impl ShowOfSong {
    pub(crate) fn is_empty(&self) -> bool {
        self.parts.is_empty()
    }

    /// The rules, and the other parts, which are all over them.
    fn rules_and_own(&self) -> (&[Part], &[Part]) {
        let is_rule = |part: &Part| part.at.level == SongLevel::Rules;
        self.parts.split_at(self.parts.partition_point(is_rule))
    }

    /// Whether the song plays a cue of its own with an intensity at `at`, when `parts` of it sound: then no rule
    /// plays.
    pub(crate) fn plays_own(&self, at: Duration, parts: SongParts<'_>) -> bool {
        let (_, own) = self.rules_and_own();
        (own.iter()).any(|part| part.stops_rules(parts).any(|time| time.contains(&at)))
    }

    /// The times in which no cue of the song stops the rules when `parts` of it sound, the latest one first: the one
    /// before the first start after the Playhead `at`, and those before it in which a rule can still sound. What the
    /// desk does not play makes no end of such a time, and a Stop is the start of one. Allocates nothing.
    fn gaps<'a>(
        &'a self,
        at: Duration,
        parts: SongParts<'a>,
    ) -> impl Iterator<Item = Range<Duration>> + use<'a> {
        let (rules, own) = self.rules_and_own();
        let fade_out = rules.iter().map(|part| part.fade_out).max();
        let times = move || own.iter().flat_map(move |part| part.stops_rules(parts));
        let first = fade_out.map(|_| {
            let later = times().map(|time| time.start).filter(|start| at < *start);
            later.min().unwrap_or(Duration::MAX)
        });
        let before = move |end: &Duration| {
            let end = *end;
            (times().map(|time| time.start).filter(|start| *start < end)).max()
        };
        core::iter::successors(first, before)
            .take_while(move |end| at < end.saturating_add(fade_out.unwrap_or_default()))
            .filter_map(move |end| {
                let before = times().filter(|time| time.start < end);
                let start = before.map(|time| time.end).max().unwrap_or_default();
                (start.saturating_add(NEAR_A_BAR) < end).then_some(start..end)
            })
    }

    /// The first time after `at` at which a cue stack starts that does not play before it, with all
    /// that start then, or at which the last one stops, with none, when `parts` of the song sound. And whether only
    /// rules play them. `None`: nothing changes up to the end of the song.
    pub(crate) fn next_stacks(
        &self,
        at: Duration,
        parts: SongParts<'_>,
    ) -> Option<(Duration, Vec<u16>, bool)> {
        let (rules, own) = self.rules_and_own();
        let of_song = (own.iter()).filter_map(|part| {
            let time = part.own_time(parts)?;
            Some((time, part.plan.stack()?, false))
        });
        let times = times_of(own, parts);
        let starts = core::iter::once(Duration::ZERO).chain(times.iter().map(|own| own.end));
        let ends = (times.iter().map(|own| own.start)).chain([Duration::MAX]);
        let by_rules = (starts.zip(ends)).flat_map(|(start, end)| {
            rules.iter().filter_map(move |part| {
                let time = part.stopped(part.in_gap(&(start..end))?, parts)?;
                Some((time.start..time.end, part.plan.stack()?, true))
            })
        });
        let runs: Vec<(Range<Duration>, u16, bool)> = of_song.chain(by_rules).collect();
        let plays = |at: Duration| {
            let mut now: BTreeMap<u16, bool> = BTreeMap::new();
            for (_, stack, by_rule) in runs.iter().filter(|(time, ..)| time.contains(&at)) {
                *now.entry(*stack).or_insert(true) &= by_rule;
            }
            now
        };
        let times: BTreeSet<Duration> = (runs.iter())
            .flat_map(|(time, ..)| [time.start, time.end])
            .filter(|time| at < *time && *time < Duration::MAX)
            .collect();
        let mut before = plays(at);
        times.into_iter().find_map(|time| {
            let now = plays(time);
            let (new, by_rules): (Vec<u16>, Vec<bool>) = (now.iter())
                .filter(|(stack, _)| !before.contains_key(stack))
                .unzip();
            let stops = now.is_empty() && !before.is_empty();
            before = now;
            let by_rules = !new.is_empty() && by_rules.into_iter().all(|by_rule| by_rule);
            (!new.is_empty() || stops).then_some((time, new, by_rules))
        })
    }

    /// The beat grid that the show counts on.
    pub(crate) fn grid(&self) -> Option<BeatGrid> {
        let ms = |time: Duration| time.as_secs_f64() * 1000.0;
        Some(BeatGrid {
            bar_1_ms: ms(self.bar?),
            period_ms: ms(self.beat),
        })
    }

    /// Each part that goes on from the show `before` keeps the place of its FX ([`Sounding::fx_of`]).
    /// An edit moves the parts to other places, and the FX that sound must run on. The parts of a run
    /// of a take share one place. A part or a run goes on from the one of its cue stack with its
    /// start, else from another one of its cue stack that is gone, as after a drag. A new one gets a
    /// place that no other one has.
    pub(crate) fn keep_fx(&mut self, before: &Self) {
        let start = |part: &Part| part.take.as_ref().map_or(part.start, |take| take.on);
        let mut left: BTreeSet<_> = (before.parts.iter())
            .filter(|part| part.values.is_none())
            .map(|part| {
                (
                    part.at.level,
                    part.plan.stack(),
                    start(part),
                    part.fx_of.place,
                )
            })
            .collect();
        let mut runs: BTreeMap<SongPlace, _> = (self.parts.iter())
            .filter(|part| part.values.is_none())
            .map(|part| (part.fx_of, (part.plan.stack(), start(part))))
            .collect();
        let mut places: BTreeMap<SongPlace, u16> = BTreeMap::new();
        let mut used: BTreeSet<SongPlace> = BTreeSet::new();
        for same_start in [true, false] {
            runs.retain(|at, (stack, start)| {
                let (from, to) = if same_start {
                    (*start, *start)
                } else {
                    (Duration::ZERO, Duration::MAX)
                };
                let range = (at.level, *stack, from, 0)..=(at.level, *stack, to, u16::MAX);
                let Some(goes_on) = left.range(range).next().copied() else {
                    return true;
                };
                left.remove(&goes_on);
                places.insert(*at, goes_on.3);
                used.insert(SongPlace {
                    place: goes_on.3,
                    ..*at
                });
                false
            });
        }
        let mut free: BTreeMap<SongLevel, u16> = BTreeMap::new();
        for at in runs.into_keys() {
            let next = free.entry(at.level).or_default();
            while used.contains(&SongPlace { place: *next, ..at }) {
                *next = next.saturating_add(1);
            }
            places.insert(at, *next);
            *next = next.saturating_add(1);
        }
        for part in self.parts.iter_mut().filter(|part| part.values.is_none()) {
            if let Some(place) = places.get(&part.fx_of) {
                part.fx_of.place = *place;
            }
        }
    }

    /// Each one of `parts` that sounds at the Playhead `at`, from the lowest to the highest.
    pub(crate) fn sounding<'a>(
        &'a self,
        at: Duration,
        parts: SongParts<'a>,
    ) -> impl Iterator<Item = Sounding<'a>> {
        let (rules, own) = self.rules_and_own();
        // a later start of the same rule is over its Fade out before
        let by_rules = (rules.iter())
            .filter(move |part| part.start <= at && at < part.until)
            .filter_map(move |part| {
                self.gaps(at, parts)
                    .find_map(|gap| self.sounds(part, at, part.in_gap(&gap)?, parts))
            });
        by_rules.chain((own.iter()).filter_map(move |part| self.own_sounds(part, at, parts)))
    }

    /// What sounds of `part`, which is no rule, at the Playhead `at`, when it is one of `parts`.
    fn own_sounds<'a>(
        &self,
        part: &'a Part,
        at: Duration,
        parts: SongParts<'_>,
    ) -> Option<Sounding<'a>> {
        if at < part.start || part.end.saturating_add(part.fade_out) <= at {
            return None;
        }
        self.sounds(part, at, part.time(parts.hands_on(part.at.level)?)?, parts)
    }

    /// What sounds of `part` at the Playhead `at` when it plays in `time` and is one of `parts`.
    fn sounds<'a>(
        &self,
        part: &'a Part,
        at: Duration,
        time: Time,
        parts: SongParts<'_>,
    ) -> Option<Sounding<'a>> {
        let hands = parts.hands_on(part.at.level)?;
        let time = part.stopped(time, parts)?;
        let alone = self.lost_a_part(part, at, hands);
        let sounding = part.sounding(at, time, self.beat, (hands, alone))?;
        let more = parts.runs_on.of(TimeUnit::Beats).as_secs_f64();
        Some(Sounding {
            moving: sounding.moving.and(parts.runs_on),
            beat: sounding.beat.map(|beat| beat + more),
            ..sounding
        })
    }

    /// Whether the hand let the value go that `colour` has at the Playhead `at` for a part of it: the
    /// last hold of this part up to there.
    fn lost_a_part(&self, colour: &Part, at: Duration, hands: &Hands) -> bool {
        let Some(values) = (colour.values.as_ref()).filter(|values| values.alone.is_some()) else {
            return false;
        };
        let until = values.parts.partition_point(|(from, _)| *from <= at);
        let joined = values.parts.get(..until).unwrap_or_default();
        joined.iter().enumerate().any(|(n, (_, name))| {
            let later = joined.iter().skip(n + 1);
            let is_last = !later
                .clone()
                .any(|(_, other)| other.property == name.property);
            let holds = |part: &&Part| (part.values.as_ref()).is_some_and(|of| of.name == *name);
            is_last && (self.parts.iter().find(holds)).is_some_and(|part| part.is_let_go(at, hands))
        })
    }

    /// How long the Playhead has from `at` to the next beat of a part that sounds
    /// ([`Sounding::beat`]) and that is one of `parts`.
    pub(crate) fn until_beat(&self, at: Duration, parts: SongParts<'_>) -> Option<Duration> {
        self.sounding(at, parts)
            .filter_map(|part| part.beat)
            .map(|beat| {
                // a cast cuts the decimals
                let part = beat - beat as u64 as f64;
                let left = if part > 0.0 { 1.0 - part } else { 0.0 };
                self.beat.mul_f64(left)
            })
            .min()
    }

    /// Writes the level that the take gives each modifier slot at the Playhead `at` into `levels`: none before
    /// its first action on it, and while the hand has it. `slot` gives the place of the group master of
    /// a group.
    pub(crate) fn master_levels(
        &self,
        at: Duration,
        hands: &Hands,
        slot: impl Fn(&Text) -> Option<usize>,
        levels: &mut [Option<u8>],
    ) {
        for (thing, lines) in &self.masters {
            if let Some(modifier) = thing.modifier(&slot)
                && let Some(level) = levels.get_mut(modifier)
                && let Some((during, line)) = lines.at(at)
                && hands.level(Held::Modifier(modifier), &during).is_none()
            {
                *level = Some(line);
            }
        }
    }

    /// What the take did last with the cue stack `stack` up to the Playhead `at`, when this was less than
    /// 1 beat before: `true` for its start and `false` for its stop. The end of a cue stack that stops by
    /// itself is no stop of the take.
    pub(crate) fn switched(&self, stack: u16, at: Duration) -> Option<bool> {
        let runs = || {
            (self.parts.iter())
                .filter(|part| part.plan.stack() == Some(stack))
                .filter_map(|part| Some((part.take.as_ref()?.on, part)))
                .filter(|(on, _)| *on <= at)
        };
        let last = runs().map(|(on, _)| on).max()?;
        let parts = || (runs().filter(|(on, _)| *on == last)).map(|(_, part)| part);
        let stops = parts().map(|part| part.end.min(part.gone)).max()?;
        let ends = |part: &Part| {
            pass(&part.plan, self.beat).is_some_and(|pass| stops.saturating_sub(last) >= pass)
        };
        let is_near = |time| at.saturating_sub(time) < self.near;
        if at < stops {
            is_near(last).then_some(true)
        } else {
            (is_near(stops) && !parts().any(ends)).then_some(false)
        }
    }

    /// The plan of the values `name` that the take holds in the programmer.
    pub(crate) fn held(&self, name: HoldName) -> Option<&Plan> {
        let of = |part: &&Part| {
            part.values
                .as_ref()
                .is_some_and(|values| values.name == name)
        };
        Some(&self.parts.iter().find(of)?.plan)
    }

    /// Each time in which `take`, which it plays, has a thing on: a cue stack before its Fade out, or
    /// a value in the programmer. In the order of the things, and then of the time.
    pub(crate) fn take_times(&self, take: &Take) -> Vec<TakeTime> {
        let mut times: Vec<TakeTime> = Vec::new();
        let mut parts: Vec<&Part> = self.parts.iter().collect();
        parts.sort_by_key(|part| part.start);
        for part in parts {
            let start = millis(part.start);
            let end = (part.end < Duration::MAX).then(|| millis(part.end));
            if let Some(values) = &part.values {
                let ends = values
                    .of
                    .iter()
                    .skip(1)
                    .map(|(at, _)| Some(*at))
                    .chain([None]);
                let of = values
                    .of
                    .iter()
                    .zip(ends)
                    .map(|(&(from, thing), to)| TakeTime {
                        thing,
                        start: start.max(from),
                        end: to.into_iter().chain(end).min(),
                    });
                // a palette gives the colour and its parts
                let of: Vec<_> = of
                    .filter(|time| time.end.is_none_or(|end| time.start < end))
                    .filter(|time| !times.contains(time))
                    .collect();
                times.extend(of);
            } else if let Some((of, stack)) = part.take.as_ref().zip(part.plan.stack())
                && let Some(thing) = take.place_of_stack(stack)
            {
                // a Go is a part of its own, and so is the time after the end of a pass
                let goes_on = (of.rows.first()).is_some_and(|first| first.place < part.start);
                let before = (times.iter_mut())
                    .find(|time| goes_on && time.thing == thing && time.end == Some(start));
                match before {
                    Some(before) => before.end = end,
                    None => times.push(TakeTime { thing, start, end }),
                }
            }
        }
        times.sort_by_key(|time| (time.thing, time.start));
        // the lights of a palette can have parts of their own
        let values = |thing: u16| {
            let thing = take.things.get(usize::from(thing));
            thing.is_some_and(|thing| thing.held().is_some())
        };
        times.dedup_by(|next, last| {
            let joins = next.thing == last.thing
                && values(next.thing)
                && last.end.is_none_or(|end| next.start <= end);
            if joins {
                last.end = last.end.zip(next.end).map(|(last, next)| last.max(next));
            }
            joins
        });
        times
    }

    /// Whether a part needs the intensities before the other values, or the take holds an intensity in the
    /// programmer over other values there. A fade of these values reads this intensity.
    pub(crate) fn intensities_first(&self) -> bool {
        let held = |part: &&Part| part.values.is_some();
        let lowest = (self.parts.iter().filter(held)).map(|part| part.rank).min();
        let over = |part: &Part| {
            (part.values.as_ref()).is_some_and(|values| values.name.property == Property::Intensity)
                && lowest.is_some_and(|lowest| lowest < part.rank)
        };
        (self.parts.iter()).any(|part| part.plan.intensities_first() || over(part))
    }

    pub(crate) fn plans(&self) -> impl Iterator<Item = &Plan> {
        (self.parts.iter()).flat_map(|part| {
            [Some(part.plan.as_ref()), part.alone()]
                .into_iter()
                .flatten()
        })
    }

    /// Each one of `parts` with an FX that starts after the Playhead `at`, as it sounds at its start, with
    /// the number of all parts that start before it from now on. A rule under a cue stack of the song can start
    /// now: the operator can stop this cue stack.
    pub(crate) fn coming<'a>(
        &'a self,
        at: Duration,
        parts: SongParts<'a>,
    ) -> impl Iterator<Item = (usize, Sounding<'a>)> {
        let started = self.starts.partition_point(|start| *start <= at);
        let before = move |part: &Part| {
            let before = self.starts.partition_point(|start| *start < part.start);
            before.saturating_sub(started)
        };
        let (rules, own) = self.rules_and_own();
        let plays = self.gaps(at, parts).any(|gap| gap.contains(&at));
        let by_rules = (rules.iter())
            .filter(move |part| at < part.start || !plays && at < part.end)
            .filter(|part| part.plan.has_fx())
            .filter_map(move |part| {
                let time = part.time(&Hands::NONE)?;
                let sounding = self.sounds(part, at.max(part.start), time, parts)?;
                Some((before(part), sounding))
            });
        let later = (own.iter()).filter(move |part| at < part.start && part.plan.has_fx());
        by_rules.chain(later.filter_map(move |part| {
            let sounding = self.own_sounds(part, part.start, parts)?;
            Some((before(part), sounding))
        }))
    }

    /// The most work of the parts that sound together.
    pub(crate) fn work(&self) -> usize {
        self.most(|part| part.plan.work().saturating_mul(part.visits()))
    }

    /// The most FX of the parts that sound together ([`Plan::fx_most`]). After a jump the parts of the place
    /// before still have their FX in the first frame.
    pub(crate) fn fx_most(&self) -> usize {
        2 * self.most(|part| part.plan.fx_most())
    }

    /// The parts of a take in 1 of its 2 levels, at most ([`Plan::take_parts`]).
    pub(crate) fn take_parts(&self) -> usize {
        let places = (self.parts.iter()).filter(|part| part.at.level.of_take().is_some());
        places
            .map(|part| usize::from(part.at.place) + 1)
            .max()
            .unwrap_or(0)
    }

    /// The most presses that a part with cue stacks beside each other, or with parts of an FX, fades in from.
    pub(crate) fn most_presses(&self) -> usize {
        let parts = self
            .parts
            .iter()
            .filter(|part| part.plan.beside() > 1 || part.plan.has_parts());
        let before = parts.filter_map(|part| Some(part.take.as_ref()?.rows().len() - 1));
        before.max().unwrap_or(0)
    }

    /// How many parts it has.
    pub(crate) fn count(&self) -> usize {
        self.parts.len()
    }

    /// The plan of the part at `place`.
    pub(crate) fn plan_of(&self, place: SongPlace) -> Option<&Plan> {
        let part = self.parts.iter().find(|part| part.at == place)?;
        Some(&part.plan)
    }

    /// The most of what `of` gives the parts that sound together, summed over them.
    fn most(&self, of: impl Fn(&Part) -> usize) -> usize {
        let mut changes: Vec<(Duration, bool, usize)> = (self.parts.iter())
            .flat_map(|part| {
                let count = of(part);
                [(part.start, true, count), (part.until, false, count)]
            })
            .collect();
        // at one moment, the parts that end go before the others start
        changes.sort_unstable();
        let mut now = 0_usize;
        (changes.into_iter())
            .map(|(_, starts, count)| {
                now = if starts {
                    now.saturating_add(count)
                } else {
                    now.saturating_sub(count)
                };
                now
            })
            .max()
            .unwrap_or(0)
    }
}

impl Show {
    /// This show with the change `edit` of the cue stacks of the phases. A change of This song
    /// is for the song with the audio hash `song`.
    pub fn with_phase_edit(
        &self,
        song: Option<&[u8; 32]>,
        edit: PhaseEdit,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        if let PhaseEdit::Put { stack, .. } = edit {
            self.cue_stack(stack)?;
        }
        let mut next = self.clone();
        match edit {
            PhaseEdit::Put {
                cell: PhaseCell::Show { label, hit },
                ..
            }
            | PhaseEdit::Remove {
                cell: PhaseCell::Show { label, hit },
                ..
            } => {
                if label.is_none() && hit {
                    return Err(Refusal::NotACommand);
                }
                let stacks = next.phases.entry(label).or_default();
                let list = if hit {
                    &mut stacks.hit
                } else {
                    &mut stacks.cue_stacks
                };
                change(list, edit);
                if *stacks == PhaseStacks::default() {
                    next.phases.remove(&label);
                }
            }
            PhaseEdit::Put {
                cell: PhaseCell::Song { of, .. },
                ..
            }
            | PhaseEdit::Remove {
                cell: PhaseCell::Song { of, .. },
                ..
            }
            | PhaseEdit::NoHit { of, .. }
            | PhaseEdit::Instead { of, .. } => {
                let song = *song.ok_or(Refusal::NotACommand)?;
                next.change_song(song, |show| {
                    show.stacks.entry(of).or_default().change(edit);
                    show.stacks
                        .retain(|_, stacks| *stacks != SongStacks::default());
                });
            }
        }
        next.recompile_hits(patch)?;
        Ok(next)
    }

    /// This show with the cue stacks of Execute on the phases with each label (Fill the phases): for the
    /// song with the audio hash `song`, or for all songs with `None`. The name of a cue stack says its
    /// labels ([`fits`]). The other cue stacks go round the labels that no name says, in the order of
    /// their buttons, so that each phase has light. `NoSuchStack` when Execute has no cue stack.
    pub fn with_filled_phases(
        &self,
        song: Option<&[u8; 32]>,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        let mut buttons: Vec<_> = (self.numbers())
            .filter_map(|stack| Some((self.button(stack)?, stack)))
            .collect();
        buttons.sort_by_key(|(at, _)| (at.page, at.cell.1, at.cell.0));
        let stacks: Vec<u16> = buttons.into_iter().map(|(_, stack)| stack).collect();
        let named: Vec<(PhaseLabel, u16)> = (PhaseLabel::ALL.into_iter())
            .flat_map(|label| stacks.iter().map(move |&stack| (label, stack)))
            .filter(|&(label, stack)| fits(self.stack(stack).name.as_str(), label))
            .collect();
        if stacks.is_empty() {
            return Err(Refusal::NoSuchStack);
        }
        let bare: Vec<PhaseLabel> = (PhaseLabel::ALL.into_iter())
            .filter(|&label| named.iter().all(|&(of, _)| of != label))
            .collect();
        let mut others = stacks.clone();
        others.retain(|&stack| named.iter().all(|&(_, taken)| taken != stack));
        if others.is_empty() {
            others = stacks;
        }
        let rounds = if bare.is_empty() {
            0
        } else {
            others.len().max(bare.len())
        };
        let round = (bare.into_iter().cycle())
            .zip(others.into_iter().cycle())
            .take(rounds);
        (named.into_iter().chain(round)).try_fold(self.clone(), |show, (label, stack)| {
            let of = SongScope::Each { label };
            let hit = false;
            let of_all = PhaseCell::Show {
                label: Some(label),
                hit,
            };
            let cell = song.map_or(of_all, |_| PhaseCell::Song { of, hit });
            let alone = false;
            show.with_phase_edit(song, PhaseEdit::Put { cell, stack, alone }, patch)
        })
    }

    /// The times in which the song with the audio hash `song`, whose data gives `data`, plays a cue of its own
    /// that stops the rules ([`times_of`]).
    pub(crate) fn own_times(
        &self,
        song: &[u8; 32],
        data: Option<&PhaseMap>,
    ) -> Vec<Range<Duration>> {
        if !self.has_own_show(song) {
            return Vec::new();
        }
        times_of(
            &self.parts_over(&BTreeMap::new(), song, data),
            SongParts::ALL,
        )
    }

    /// The cue stacks `show_file` of the show file in the song with the audio hash `song`, and over them
    /// what the song has of its own, from the lowest.
    fn parts_over(
        &self,
        show_file: &BTreeMap<Option<PhaseLabel>, PhaseStacks>,
        song: &[u8; 32],
        data: Option<&PhaseMap>,
    ) -> Vec<Part> {
        let lists = Lists {
            show_file,
            this_song: self.song_shows.get(song).map(|show| &show.stacks),
        };
        let each = self.numbered_phases(song, data);
        let stacks = SongLevel::ALL.into_iter().flat_map(|level| {
            (0..)
                .zip(lists.runs(level, &each))
                .filter_map(move |(place, run)| self.part(SongPlace { level, place }, &run, data))
        });
        stacks
            .chain(self.cue_parts(song, &each, data, false))
            .chain(ranked(
                self.take_parts(song, data)
                    .chain(self.held_parts(song, data))
                    .collect(),
            ))
            .chain(self.cue_parts(song, &each, data, true))
            .filter(|part| part.start < part.until)
            .map(|part| part.with_intensities(data))
            .collect()
    }

    /// This show with the Song link of the song with the audio hash `song` (DECK-SHOWS): `stack`
    /// is the one cue stack of This song for the Full song, and `None` takes each one away. The
    /// rest of This song stays.
    pub fn with_song_link(&self, song: [u8; 32], stack: Option<u16>) -> Result<Self, Refusal> {
        if let Some(stack) = stack {
            self.cue_stack(stack)?;
        }
        let mut next = self.clone();
        next.change_song(song, |show| {
            show.stacks.entry(SongScope::Whole).or_default().cue_stacks =
                stack.into_iter().collect();
            show.stacks
                .retain(|_, stacks| *stacks != SongStacks::default());
        });
        Ok(next)
    }

    /// Whether the song with the audio hash `song` has a show of its own
    /// ([`SongShow::plays_something`]).
    pub fn has_own_show(&self, song: &[u8; 32]) -> bool {
        (self.song_shows.get(song)).is_some_and(|show| show.plays_something())
    }

    /// Changes what the show has for the song with the audio hash `song`. A record with nothing in
    /// it goes.
    pub(crate) fn change_song(&mut self, song: [u8; 32], change: impl FnOnce(&mut SongShow)) {
        let show = Arc::make_mut(self.song_shows.entry(song).or_default());
        change(show);
        if *show == SongShow::default() {
            self.song_shows.remove(&song);
        }
    }

    /// The phases of the song with the audio hash `song`, each with its number: none when the
    /// song has no data.
    fn numbered_phases(&self, song: &[u8; 32], data: Option<&PhaseMap>) -> Vec<Phase> {
        data.map_or_else(Vec::new, |data| numbered(self.phases_of(song, data)))
    }

    /// The cues of the song with the audio hash `song`, whose data gives the phases `data`, each
    /// with its number in the list of the song and the song time at which it plays, in the order of
    /// this time.
    pub fn song_cues(&self, song: &[u8; 32], data: Option<&PhaseMap>) -> Vec<(u16, SongCue)> {
        let phases = self.numbered_phases(song, data);
        let stored = (self.song_shows.get(song).into_iter()).flat_map(|show| &show.cues);
        let mut cues: Vec<(u16, SongCue)> = (0..=u16::MAX)
            .zip(stored)
            .map(|(number, each)| {
                let time = each.time_in(&phases);
                (number, SongCue { time, ..*each })
            })
            .collect();
        cues.sort_by_key(|(_, cue)| cue.time);
        cues
    }

    /// The Fade in in s with which a song whose data gives `data` starts `cue`: its own one, or the one
    /// of the first cue of its cue stack.
    pub fn song_cue_fade_in(&self, cue: &SongCue, data: Option<&PhaseMap>) -> Real {
        let of_stack = || {
            let first = self.plans.get(&cue.stack)?.first_fade_in();
            let time = self.stack(cue.stack).unit.time(first, beat_of(data));
            Some(Real::of_millis(millis(time)))
        };
        cue.fade_in.or_else(of_stack).unwrap_or_default()
    }

    /// This show after `edit` of the cues of the song with the audio hash `song`, whose data gives
    /// the phases `data`, with the Playhead at `playhead` ([`SongCueEdit`]). `NotACommand` for a new
    /// cue with no Playhead.
    pub fn with_song_cue_edit(
        &self,
        song: &[u8; 32],
        data: Option<&PhaseMap>,
        playhead: Option<Duration>,
        edit: SongCueEdit,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        let phases = self.numbered_phases(song, data);
        self.with_song_cues(song, patch, |cues| {
            let before = cues.len();
            match edit {
                SongCueEdit::Add { stacks, at } => {
                    let at = at.map(|at| Duration::from_millis(at.into())).or(playhead);
                    let at = new_cue_at(data, at.ok_or(Refusal::NotACommand)?);
                    let mut plays_there = false;
                    for stack in (stacks.as_slice().iter()).flat_map(|&(first, last)| first..=last)
                    {
                        self.cue_stack(stack)?;
                        let mut new = SongCue::new(at, &phases, beat_of(data), stack);
                        // Nobody wants a flash to the end of a phase: it starts with 2 bars.
                        if self.flashes(stack) {
                            let most = millis(bar_of(beat_of(data)).saturating_mul(2));
                            new.length = new.length.min(most);
                        }
                        let end = at.saturating_add(new.length);
                        if cues.iter().any(|cue| {
                            let from = cue.time_in(&phases);
                            cue.stack == stack && from < end && at < from.saturating_add(cue.length)
                        }) {
                            plays_there = true;
                        } else {
                            cues.push(new);
                        }
                    }
                    if plays_there && cues.len() == before {
                        return Err(Refusal::PlaysThere);
                    }
                }
                SongCueEdit::Place { cue, start, end } => {
                    let cue = cue_of(cues, cue)?;
                    let length = end.checked_sub(start).filter(|&length| length > 0);
                    *cue = SongCue {
                        under: None,
                        length: length.ok_or(Refusal::NotACommand)?,
                        ..cue.put(start, &phases)
                    };
                }
                SongCueEdit::FadeIn { cue, seconds } => {
                    cue_of(cues, cue)?.fade_in = seconds;
                }
                SongCueEdit::Pin { cue, on } => {
                    let cue = cue_of(cues, cue)?;
                    *cue = SongCue {
                        pinned: on,
                        ..cue.put(cue.time_in(&phases), &phases)
                    };
                }
                SongCueEdit::Copy { cue } => {
                    let cue = *cue_of(cues, cue)?;
                    cues.push(cue.in_next(&phases)?);
                }
                SongCueEdit::Delete { cue } => {
                    cue_of(cues, cue)?;
                    cues.remove(usize::from(cue));
                }
            }
            Ok(())
        })
    }

    /// The cue stacks whose light flashes: a song gives a new cue of one at most 2 bars.
    pub fn flashing(&self) -> impl Iterator<Item = u16> {
        self.numbers().filter(|&stack| self.flashes(stack))
    }

    /// Whether the light of the cue stack `stack` flashes: a button plays it with Flash, or each of
    /// its cues has the Strobe FX.
    fn flashes(&self, stack: u16) -> bool {
        let is_strobe = |row: &FxRow| {
            let fx = match &row.fx {
                Which::Own(fx) => Some(fx),
                Which::Stored(id) => self.things.fx(*id).map(|named| &named.fx),
                Which::Off => None,
            };
            fx.is_some_and(|fx| {
                (fx.layers.iter()).any(|layer| {
                    layer.on && matches!(&layer.draws, Draws::Script(file) if file == STROBE)
                })
            })
        };
        let mut cues = self.things.cues(stack).peekable();
        (self.things.cells())
            .any(|(_, cell)| cell.stack == Some(stack) && cell.press == Press::Flash)
            || (cues.peek().is_some() && cues.all(|(_, cue)| cue.values.fx.iter().any(is_strobe)))
    }

    /// This show after `change` of the list of the cues of the song with the audio hash `song`.
    fn with_song_cues(
        &self,
        song: &[u8; 32],
        patch: &Patch,
        change: impl FnOnce(&mut Vec<SongCue>) -> Result<(), Refusal>,
    ) -> Result<Self, Refusal> {
        let mut cues = (self.song_shows.get(song)).map_or_else(Vec::new, |show| show.cues.clone());
        change(&mut cues)?;
        let mut next = self.clone();
        next.change_song(*song, |show| show.cues = cues);
        next.with_take_values(patch)
    }

    /// The plan of the show of the song with the audio hash `song`, whose data gives the phases
    /// `data`: the corrections of the operator lie on them. A song with no phases, as with `None`,
    /// has the cue stacks under all phases of the show file, its Full song cue stacks and its cues.
    /// A play of the plan samples at the Playhead.
    pub fn song_show(&self, song: &[u8; 32], data: Option<&PhaseMap>) -> Arc<Plan> {
        let beat = beat_of(data);
        let parts: Box<[Part]> = if self.auto_dj() {
            let own = self.parts_over(&BTreeMap::new(), song, data);
            let rules = self.rules_beside(Vec::new(), song, data).runs();
            let level = SongLevel::Rules;
            ((0..).zip(rules))
                .filter_map(|(place, run)| self.part(SongPlace { level, place }, &run, data))
                .chain(own)
                .collect()
        } else {
            self.parts_over(&self.phases, song, data).into()
        };
        let mut starts: Box<[Duration]> = parts.iter().map(|part| part.start).collect();
        starts.sort_unstable();
        let masters = self.take(song).map_or_else(Vec::new, |take| take.masters());
        Arc::new(Plan::show(ShowOfSong {
            parts,
            starts,
            beat,
            bar: data.and_then(PhaseMap::a_bar),
            near: data.map_or(NEAR, |data| data.beat),
            masters,
        }))
    }

    /// The parts of the cues of the song with the audio hash `song`, from the lowest. With `later`
    /// those that play over the take ([`SongCue::under`]).
    fn cue_parts(
        &self,
        song: &[u8; 32],
        phases: &[Phase],
        data: Option<&PhaseMap>,
        later: bool,
    ) -> Vec<Part> {
        let Some(show) = self.song_shows.get(song) else {
            return Vec::new();
        };
        let plays = self.playing_take(song);
        let is_later =
            |cue: &SongCue| plays.is_some_and(|take| cue.under.is_none_or(|first| take < first));
        let mut runs: Vec<Run> = (show.cues.iter())
            .filter(|each| is_later(each) == later)
            .map(|each| {
                let start = Duration::from_millis(each.time_in(phases).into());
                let end = start.saturating_add(Duration::from_millis(each.length.into()));
                let [start, end] = [start, end].map(|at| data.map_or(at, |data| data.on_line(at)));
                Run {
                    fade_in: each.fade_in,
                    ..Run::new(each.stack, start, end)
                }
            })
            .collect();
        runs.sort_by_key(|run| (self.stack(run.stack).priority, run.start));
        let level = if later {
            SongLevel::LaterCues
        } else {
            SongLevel::Cues
        };
        (0..=u16::MAX)
            .zip(&runs)
            .filter_map(|(place, run)| self.part(SongPlace { level, place }, run, data))
            .collect()
    }

    /// The parts of the cue stacks of the take that the song with the audio hash `song` plays: in a
    /// layer the priority level wins, then the latest start or Go, and what a pass had over the take
    /// counts as a start at the end of this time. A cue stack whose button has Start Beat or Bar waits
    /// for the beat or the bar of the song.
    fn take_parts(
        &self,
        song: &[u8; 32],
        data: Option<&PhaseMap>,
    ) -> impl Iterator<Item = (Order, Part)> {
        let runs = (self.take(song)).map(|take| take.runs(&Today::new(self, data)));
        (0..=u16::MAX)
            .zip(runs.into_iter().flatten())
            .flat_map(move |(place, of)| self.stepped(place, of, data))
    }

    /// The parts of what the take that the song with the audio hash `song` plays holds in the
    /// programmer. The time of such a plan is the song time.
    fn held_parts(
        &self,
        song: &[u8; 32],
        data: Option<&PhaseMap>,
    ) -> impl Iterator<Item = (Order, Part)> {
        let plays = self.playing_take(song);
        let held =
            (self.take_plans.iter()).filter(move |(key, _)| Some(key.take) == plays && !key.alone);
        let level = SongLevel::TakeValues;
        held.flat_map(move |(key, plan)| {
            let alone = HoldKey {
                alone: true,
                ..key.clone()
            };
            let alone = self.take_plans.get(&alone).cloned();
            let times = layers((ms(key.name.from), key.until), &key.layer);
            times.map(move |(layer, [from, end])| {
                let order = Order {
                    layer,
                    source: OfTake::Programmer,
                    start: Duration::ZERO,
                    own: Duration::ZERO,
                };
                let part = Part {
                    age: from,
                    values: Some(Values {
                        name: key.name,
                        split_from: key.split_from.clone(),
                        of: key.of.clone(),
                        parts: key.parts.clone(),
                        alone: alone.clone(),
                    }),
                    ..Part::new(
                        SongPlace { level, place: 0 },
                        Arc::clone(plan),
                        (from, end),
                        since_bar(data, from, from),
                    )
                };
                (order, part)
            })
        })
    }

    /// The parts of a cue stack while a take has it on: one for its start and one for each Go, Back and
    /// Go to cue, which goes on with the time of the cue stack and with its FX, at `place`. The end of the
    /// pass that has it over the take cuts a part. Each part has its order in the show: a Go and a Go to
    /// cue are the latest start (M17), and a Back is none.
    fn stepped(&self, place: u16, of: TakeRun, data: Option<&PhaseMap>) -> Vec<(Order, Part)> {
        let level = SongLevel::Take;
        let at = SongPlace { level, place };
        let Some(whole) = self.part(at, &of.run, data) else {
            return Vec::new();
        };
        let stack = of.run.stack;
        let goes_to = |active: &ActiveCues, cue: u32, at: Since| {
            let place = self.things.cues(stack).position(|(id, _)| id == cue)?;
            (whole.plan).went_to(active, u16::try_from(place).ok()?, at)
        };
        let first = ActiveCues {
            cues: of.cues,
            ..ActiveCues::default()
        };
        let to = (of.cue).and_then(|cue| goes_to(&first, cue, Since::default()));
        let mut starts = Vec::from([(whole.start, whole.start)]);
        let mut rows = Vec::from([Rows {
            active: to.unwrap_or(first),
            place: whole.start,
        }]);
        for press in of.presses {
            let (Some(last), Some((_, order))) = (rows.last(), starts.last()) else {
                break;
            };
            let at = Since::at_tempo(whole.age_at(press.at), beat_of(data));
            let (active, order) = match press.step {
                Step::Go { row } => (
                    (whole.plan).stepped(&last.active, (row, false), at),
                    press.at,
                ),
                Step::Back { row } => ((whole.plan).stepped(&last.active, (row, true), at), *order),
                Step::GoTo { cue } => (goes_to(&last.active, cue, at), press.at),
            };
            if let Some(active) = active
                && press.at < whole.end
            {
                starts.push((press.at, order));
                rows.push(Rows {
                    active,
                    place: press.at,
                });
            }
        }
        let (levels, rows) = (Arc::new(of.levels), Arc::<[Rows]>::from(rows));
        let priority = self.stack(stack).priority;
        let ends = (starts.iter().skip(1)).map(|(start, _)| Some(*start));
        let mut parts = Vec::new();
        for (shows, (&(start, own), next)) in starts.iter().zip(ends.chain([None])).enumerate() {
            let end = next.unwrap_or(whole.end);
            let before = whole.plan.fades_from(&rows, shows);
            for (layer, [from, to]) in layers((start, end), &of.layer) {
                let part = Part {
                    end: to,
                    until: if to < whole.end { to } else { whole.until },
                    age: whole.age_at(from),
                    fade_out: whole.fade_out,
                    gone: whole.gone,
                    full: whole.full,
                    take: Some(Taken {
                        on: of.on,
                        levels: Arc::clone(&levels),
                        rows: Arc::clone(&rows),
                        before,
                        shows,
                    }),
                    ..Part::new(at, Arc::clone(&whole.plan), (from, to), whole.since_bar)
                };
                let order = Order {
                    layer,
                    source: OfTake::CueStack(priority),
                    start: own.max(of.layer.since(from)),
                    own,
                };
                parts.push((order, part));
            }
        }
        parts
    }

    /// The part of `run` at the place `at` of the show, in a song whose data gives `data`. A hit
    /// and a cue stack with the order One time end after their pass.
    fn part(&self, at: SongPlace, run: &Run, data: Option<&PhaseMap>) -> Option<Part> {
        let plans = if at.level == SongLevel::Hit {
            &self.hit_plans
        } else {
            &self.plans
        };
        let plan = Arc::clone(plans.get(&run.stack)?);
        // the Fade in that the cue has in place of its first one makes a pass longer or shorter
        let beat = beat_of(data);
        let of_stack = self.stack(run.stack).unit.time(plan.first_fade_in(), beat);
        let pass = pass(&plan, beat).map(|pass| {
            run.fade_in.map_or(pass, |own| {
                (pass.saturating_sub(of_stack)).saturating_add(own.duration())
            })
        });
        let end = pass.map_or(run.stops(), |pass| {
            (run.stops()).min(run.start.saturating_add(pass.saturating_sub(run.age)))
        });
        let stack = self.stack(run.stack);
        let fade_out = stack.fade_out.duration();
        let in_unit = |seconds: Real| Since::at_tempo(seconds.duration(), beat).of(stack.unit);
        Some(Part {
            fade_out,
            fade_in: run.fade_in.map(in_unit),
            until: end.saturating_add(fade_out).min(run.gone),
            gone: run.gone,
            age: run.age,
            comes_in: of_stack,
            full: run.full,
            ..Part::new(
                at,
                plan,
                (run.start, end),
                since_bar(data, run.start, run.age),
            )
        })
    }

    /// The takes of the show, by their numbers.
    pub fn takes(&self) -> impl Iterator<Item = (u16, &Take)> {
        (self.takes.iter()).map(|(number, take)| (*number, take.as_ref()))
    }

    /// The takes of the song with the audio hash `song`, by their numbers.
    pub fn takes_of(&self, song: &[u8; 32]) -> impl Iterator<Item = (u16, &Take)> {
        let numbers = self.song_shows.get(song).map(|show| show.takes.as_slice());
        (numbers.unwrap_or_default().iter())
            .filter_map(|number| Some((*number, self.takes.get(number)?.as_ref())))
    }

    /// The take that the song with the audio hash `song` plays.
    pub fn take(&self, song: &[u8; 32]) -> Option<&Arc<Take>> {
        self.takes.get(&self.playing_take(song)?)
    }

    /// The number of the take that the song with the audio hash `song` plays.
    pub fn playing_take(&self, song: &[u8; 32]) -> Option<u16> {
        self.song_shows.get(song)?.plays
    }

    /// This show with each take of `takes`, by its number. Refused with `NoSuchStack` when a take
    /// has the number of a cue stack that is not in the show.
    pub fn with_takes(
        &self,
        takes: impl IntoIterator<Item = (u16, Take)>,
    ) -> Result<Self, Refusal> {
        let mut next = self.clone();
        for (number, mut take) in takes {
            if take.stacks().any(|stack| self.cue_stack(stack).is_err()) {
                return Err(Refusal::NoSuchStack);
            }
            take.actions.sort_by_key(|action| action.at);
            next.takes.insert(number, Arc::new(take));
        }
        Ok(next)
    }

    /// The numbers that no take has. Each new take gets the next one.
    pub fn free_takes(&self) -> impl Iterator<Item = u16> {
        (1..=u16::MAX).filter(|number| !self.takes.contains_key(number))
    }

    /// The actions of all `passes` of 1 use of Record live in a song, in the order of the song. Where 2 of
    /// them have the same song time, only the later one counts.
    pub fn actions_of(&self, passes: &[Pass]) -> Vec<(Thing, Action)> {
        let today = Today::new(self, passes.iter().find_map(Pass::song));
        let parts = joined(passes, &today);
        parts.iter().flat_map(Pass::actions).collect()
    }

    /// This show with all `passes` of 1 use of Record live in the take `number` of the song with the
    /// audio hash `song`. A new take starts as the take that the song plays, which stays as it is. The song plays the take
    /// from now on when `plays`, else it does not play it. [`Self::with_take_values`] then gives it
    /// its values of the programmer.
    #[must_use]
    pub fn with_passes(&self, song: [u8; 32], number: u16, passes: &[Pass], plays: bool) -> Self {
        let mut next = self.clone();
        let before = self.takes.get(&number).or_else(|| self.take(&song));
        let mut take = before.map_or_else(Take::default, |take| take.as_ref().clone());
        next.change_song(song, |show| {
            if !show.takes.contains(&number) {
                take.name = self.free_name(&show.takes);
                show.takes.push(number);
            }
            show.plays = if plays {
                Some(number)
            } else {
                show.plays.filter(|other| *other != number)
            };
        });
        let today = Today::new(self, passes.iter().find_map(Pass::song));
        let parts = joined(passes, &today);
        for part in &parts {
            take = take.with(part, &today);
        }
        // a cue whose place this recording has is below the take from now on
        let phases = self.numbered_phases(&song, passes.iter().find_map(Pass::song));
        let is_new = !(self.song_shows.get(&song)).is_some_and(|show| show.takes.contains(&number));
        next.change_song(song, |show| {
            for cue in &mut show.cues {
                // a take with this number that was here before is gone, after Undo
                if is_new {
                    cue.under = cue.under.filter(|&first| first < number);
                }
                let from = cue.time_in(&phases);
                let to = from.saturating_add(cue.length);
                if cue.under.is_none() && parts.iter().any(|part| part.records(from, to)) {
                    cue.under = Some(number);
                }
            }
        });
        take.recorded = (passes.iter().map(Pass::recorded).max().flatten()).or(take.recorded);
        // a cue stack can leave the show between the press and the end of the recording
        for (gone, name) in take.stacks_gone(|stack| self.cue_stack(stack).is_ok()) {
            take.remove(&[gone], |_| Some(name));
        }
        next.takes.insert(number, Arc::new(take));
        next
    }

    /// [`Self::with_passes`] with the values of the programmer as `patch` gives them. Refused when the
    /// plans have no room for them.
    pub fn with_recorded(
        &self,
        song: [u8; 32],
        number: u16,
        passes: &[Pass],
        plays: bool,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        (self.with_passes(song, number, passes, plays)).with_take_values(patch)
    }

    /// This show with the values of the programmer of each take that a song plays as `patch` gives
    /// them: after a change of a take, or of the take that a song plays.
    pub fn with_take_values(mut self, patch: &Patch) -> Result<Self, Refusal> {
        self.recompile_takes(patch)?;
        Ok(self)
    }

    /// This show after `edit` of the take `number` ([`TakeEdit`]).
    pub fn with_take_edit(
        &self,
        number: u16,
        edit: TakeEdit,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        let take = self.takes.get(&number);
        let edited =
            take.and_then(|take| take.edited(edit, |stack| Some(self.cue_stack(stack).ok()?.name)));
        let mut next = self.clone();
        (next.takes).insert(number, Arc::new(edited.ok_or(Refusal::NotACommand)?));
        next.with_take_values(patch)
    }

    /// What `edit` does with the take `number`, for its step of Undo.
    pub fn take_step(&self, number: u16, edit: &TakeEdit) -> Option<show::Did> {
        Some(self.takes.get(&number)?.step_of(edit))
    }

    /// This show in which the song with the audio hash `song` plays the take `number`, which is one
    /// of its takes, or no take.
    pub fn with_chosen_take(
        &self,
        song: [u8; 32],
        number: Option<u16>,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        let has = |number| self.takes_of(&song).any(|(take, _)| take == number);
        if number.is_some_and(|number| !has(number)) {
            return Err(Refusal::NotACommand);
        }
        let mut next = self.clone();
        next.change_song(song, |show| show.plays = number);
        next.with_take_values(patch)
    }

    /// The first name `Take 1`, `Take 2` and so on that no take of `takes` has.
    fn free_name(&self, takes: &[u16]) -> Text {
        let used: Vec<Text> = (takes.iter())
            .filter_map(|take| Some(self.takes.get(take)?.name))
            .collect();
        (1..=takes.len() + 1)
            .filter_map(|n| Text::new(&format!("Take {n}")))
            .find(|name| !used.contains(name))
            .unwrap_or_default()
    }

    /// Each cue stack that is a hit in the show file or in This song.
    pub(crate) fn hits(&self) -> BTreeSet<u16> {
        let show_file = self.phases.values().flat_map(|stacks| &stacks.hit);
        let this_song = (self.song_shows.values())
            .flat_map(|show| show.stacks.values())
            .flat_map(|stacks| stacks.hit.iter().flatten());
        show_file.chain(this_song).copied().collect()
    }
}
