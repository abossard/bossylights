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
//! | [`SongLevel::ShowFile`] | the cue stacks of its label in the show file, except where This song plays Instead of the show file |
//! | [`SongLevel::WholeSong`], [`SongLevel::EachPhase`], [`SongLevel::OnePhase`] | the cue stacks of This song for this [`SongScope`] |
//! | [`SongLevel::Hit`] | one pass of the hit from the start of the phase, also past its end: the hit of the narrowest scope of This song that has one, else of the show file |
//! | [`SongLevel::Cues`] | the cues of the song at their song time |
//!
//! A cue stack in a song has no clock. Its time is the time from the start of its part to the
//! Playhead, and its beats are this time in the beat of the song. So a place gives the same light
//! after a jump and after a run.

use crate::compile::Plan;
use crate::phase_map::{CorrectedPhase, Correction, PhaseMap};
use crate::{Looks, Patch, SongCue};
use alloc::boxed::Box;
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::sync::Arc;
use alloc::vec::Vec;
use core::mem::size_of_val;
use core::time::Duration;
use engine_core::{
    BEATS_PER_BAR, PhaseCell, PhaseEdit, PhaseLabel, Progress, Refusal, SelectedGrid, Since,
    SongLevel, SongPart, SongScope,
};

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
    /// Instead of the show file: the cue stacks of the show file do not play in these phases.
    pub instead: bool,
}

/// What the show has for one song.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SongShow {
    /// The cues of the song, in the order of their song time (SONG-PLAY-RUN, A 168).
    pub cues: Vec<SongCue>,
    pub stacks: BTreeMap<SongScope, SongStacks>,
    /// The beat grid that the operator selected, `None` while the desk selects it.
    pub grid: Option<SelectedGrid>,
    /// What the operator corrected in the phases of its data (PHASE-EDIT).
    pub corrections: Vec<Correction>,
}

/// What sounds of a plan at one moment ([`Plan::sounding`]).
#[derive(Clone, Copy, Debug)]
pub struct Sounding<'a> {
    /// The part of the show of a song: `None` for a plan that is no show.
    pub part: Option<SongPart>,
    pub plan: &'a Plan,
    /// The time and the beats since its start. In a Fade out they stay just before its end.
    pub since: Since,
    /// As `since`, and it counts on in a Fade out: the FX of the plan run on.
    pub moving: Since,
    /// How far the Fade out of a part is.
    pub fade_out: Option<Progress>,
}

/// The cue stacks in `list` that are not in `gone`.
fn stay(list: &mut Vec<u16>, gone: &[u16]) {
    list.retain(|look| !gone.contains(look));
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
        PhaseEdit::Put { look, alone, .. } => {
            if alone {
                list.clear();
            }
            if !list.contains(&look) {
                list.push(look);
            }
        }
        PhaseEdit::Remove { look, .. } => stay(list, &[look]),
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
                look,
            } => {
                if let Some(hit) = self.hit.as_mut().filter(|hit| !hit.is_empty()) {
                    stay(hit, &[look]);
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

impl SongShow {
    /// The cue stacks `gone` leave the show. A hit with no other cue stack goes back to the hit
    /// of the wider scope, and a scope with nothing goes.
    pub(crate) fn remove(&mut self, gone: &[u16]) {
        self.stacks.retain(|of, stacks| {
            for &look in gone {
                for hit in [false, true] {
                    let cell = PhaseCell::Song { of: *of, hit };
                    stacks.change(PhaseEdit::Remove { cell, look });
                }
            }
            *stacks != SongStacks::default()
        });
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

/// `phases`, each with its number.
fn numbered(phases: Vec<CorrectedPhase>) -> Vec<Phase> {
    let mut counts: BTreeMap<PhaseLabel, u16> = BTreeMap::new();
    (phases.into_iter())
        .map(|CorrectedPhase { label, time, .. }| {
            let count = counts.entry(label).or_default();
            *count = count.saturating_add(1);
            Phase {
                label,
                number: *count,
                start: time.start,
                end: time.end,
            }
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
    show_file: &'a BTreeMap<PhaseLabel, PhaseStacks>,
    this_song: Option<&'a BTreeMap<SongScope, SongStacks>>,
}

impl<'a> Lists<'a> {
    /// What This song has for `phase`, from the full song to this phase only.
    fn own(&self, phase: &Phase) -> impl DoubleEndedIterator<Item = (SongScope, &'a SongStacks)> {
        (self.this_song.into_iter().flatten())
            .map(|(scope, stacks)| (*scope, stacks))
            .filter(|(scope, _)| covers(*scope, phase))
    }

    /// The cue stacks that start at `level` with `phase`, a later one above an earlier one.
    fn at(&self, level: SongLevel, phase: &Phase) -> &'a [u16] {
        let show_file = self.show_file.get(&phase.label);
        match level {
            SongLevel::ShowFile if self.own(phase).any(|(_, own)| own.instead) => &[],
            SongLevel::ShowFile => show_file.map_or(&[], |stacks| &stacks.cue_stacks),
            SongLevel::WholeSong | SongLevel::EachPhase | SongLevel::OnePhase => self
                .own(phase)
                .find(|(scope, _)| level_of(*scope) == level)
                .map_or(&[], |(_, own)| &own.cue_stacks),
            SongLevel::Hit => (self.own(phase).rev())
                .find_map(|(_, own)| own.hit.as_deref())
                .or(show_file.map(|stacks| stacks.hit.as_slice()))
                .unwrap_or_default(),
            SongLevel::Cues => &[],
        }
    }

    /// The runs at `level`, in the order of their start, and those that start together in the
    /// order of their list. A cue stack in 2 phases that follow each other plays on: it is one
    /// run. The end of a phase does not end a hit.
    fn runs(&self, level: SongLevel, phases: &[Phase]) -> Vec<Run> {
        let mut runs: Vec<Run> = Vec::new();
        for phase in phases {
            for &look in self.at(level, phase) {
                let before = runs
                    .iter_mut()
                    .find(|run| run.look == look && run.end == phase.start);
                match before {
                    Some(run) => run.end = phase.end,
                    None => runs.push(Run {
                        look,
                        start: phase.start,
                        end: if level == SongLevel::Hit {
                            Duration::MAX
                        } else {
                            phase.end
                        },
                    }),
                }
            }
        }
        runs
    }
}

/// A cue stack in the song from the start of a phase to the end of this phase or a later one.
struct Run {
    look: u16,
    start: Duration,
    end: Duration,
}

/// The song data rounds the start of a phase to 1 ms, so a phase can end less than this time after
/// its last beat.
const ROUNDING: Duration = Duration::from_millis(1);

/// A plan that sounds in the song from `start` to `end`, and then in its Fade out.
#[derive(Debug, PartialEq, Eq)]
struct Part {
    at: SongPart,
    plan: Arc<Plan>,
    start: Duration,
    end: Duration,
    fade_out: Duration,
}

impl Part {
    /// The end of its Fade out.
    fn until(&self) -> Duration {
        self.end.saturating_add(self.fade_out)
    }

    /// How long it has played at the Playhead `at`. In its Fade out the time stays before its
    /// last beat ends, so a loop stays in its last cue and does not start its next round.
    fn played(&self, at: Duration) -> Duration {
        if at < self.end {
            at - self.start
        } else {
            (self.end - self.start).saturating_sub(ROUNDING)
        }
    }
}

/// The parts of a song, from the lowest to the highest, and how long a beat of the song lasts.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Show {
    parts: Box<[Part]>,
    beat: Duration,
}

impl Show {
    /// Each part that sounds at the Playhead `at`.
    pub(crate) fn sounding(&self, at: Duration) -> impl Iterator<Item = Sounding<'_>> {
        (self.parts.iter())
            .filter(move |part| part.start <= at && at < part.until())
            .map(move |part| Sounding {
                part: Some(part.at),
                plan: &part.plan,
                since: Since::at_tempo(part.played(at), self.beat),
                moving: Since::at_tempo(at.saturating_sub(part.start), self.beat),
                fade_out: at.checked_sub(part.end).map(|elapsed| Progress {
                    elapsed,
                    time: part.fade_out,
                }),
            })
    }

    pub(crate) fn plans(&self) -> impl Iterator<Item = &Plan> {
        self.parts.iter().map(|part| part.plan.as_ref())
    }

    /// The most work of the parts that sound together.
    pub(crate) fn work(&self) -> usize {
        self.most(Plan::work)
    }

    /// The most of what `of` gives the parts that sound together, summed over them.
    pub(crate) fn most(&self, of: impl Fn(&Plan) -> usize) -> usize {
        let mut changes: Vec<(Duration, bool, usize)> = (self.parts.iter())
            .flat_map(|part| {
                let count = of(&part.plan);
                [(part.start, true, count), (part.until(), false, count)]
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

    /// What the parts keep in memory, with each plan once: a play of the show can be the last
    /// that has it.
    pub(crate) fn storage(&self) -> usize {
        let plans: BTreeMap<*const Plan, usize> = (self.parts.iter())
            .map(|part| (Arc::as_ptr(&part.plan), part.plan.bytes()))
            .collect();
        size_of_val(self.parts.as_ref()) + plans.values().sum::<usize>()
    }
}

impl Looks {
    /// These looks with the change `edit` of the cue stacks of the phases. A change of This song
    /// is for the song with the audio hash `song`.
    pub fn with_phase_edit(
        &self,
        song: Option<&[u8; 32]>,
        edit: PhaseEdit,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        if let PhaseEdit::Put { look, .. } = edit {
            self.cue_stack(look)?;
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

    /// Changes what the show has for the song with the audio hash `song`. A record with nothing in
    /// it goes.
    pub(crate) fn change_song(&mut self, song: [u8; 32], change: impl FnOnce(&mut SongShow)) {
        let show = Arc::make_mut(self.song_shows.entry(song).or_default());
        change(show);
        if *show == SongShow::default() {
            self.song_shows.remove(&song);
        }
    }

    /// The plan of the show of the song with the audio hash `song`, whose data gives the phases
    /// `data`: the corrections of the operator lie on them. With `None` the song has only its cues.
    /// A play of the plan samples at the Playhead.
    pub fn song_show(&self, song: &[u8; 32], data: Option<&PhaseMap>) -> Arc<Plan> {
        let lists = Lists {
            show_file: &self.phases,
            this_song: self.song_shows.get(song).map(|show| &show.stacks),
        };
        let each = data.map_or_else(Vec::new, |data| numbered(self.phases_of(song, data)));
        let beat = data.map_or(Duration::from_secs(1), |data| data.beat);
        let stacks = SongLevel::ALL.into_iter().flat_map(|level| {
            (0..)
                .zip(lists.runs(level, &each))
                .filter_map(move |(place, run)| self.part(SongPart { level, place }, &run, beat))
        });
        let cues = self.song_plans.get(song).map(|plan| Part {
            at: SongPart {
                level: SongLevel::Cues,
                place: 0,
            },
            plan: Arc::clone(plan),
            start: Duration::ZERO,
            end: Duration::MAX,
            fade_out: Duration::ZERO,
        });
        let parts = stacks
            .chain(cues)
            .filter(|part| part.start < part.until())
            .collect();
        Arc::new(Plan::show(Show { parts, beat }))
    }

    /// The part of `run` at the place `at` of the show, in a song whose beat lasts `beat`. A hit
    /// and a cue stack with the order One time end after their pass. A pass with no length lasts
    /// 1 bar.
    fn part(&self, at: SongPart, run: &Run, beat: Duration) -> Option<Part> {
        let plans = if at.level == SongLevel::Hit {
            &self.hit_plans
        } else {
            &self.plans
        };
        let plan = Arc::clone(plans.get(&run.look)?);
        let bar = beat.saturating_mul(BEATS_PER_BAR as u32);
        let end = plan.pass(beat).map_or(run.end, |pass| {
            let pass = if pass.is_zero() { bar } else { pass };
            run.end.min(run.start.saturating_add(pass))
        });
        Some(Part {
            at,
            plan,
            start: run.start,
            end,
            fade_out: self.fade_out(run.look).duration(),
        })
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
