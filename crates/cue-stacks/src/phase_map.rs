//! The phases of a song and the corrections of the operator (PHASE-EDIT). Only calculations.
//!
//! ```text
//! the phases of the data + the corrections --> the corrected phases: a correction wins in its range
//! the corrected phases + one change --> the next corrections
//! ```
//!
//! The corrections that count are the draft of the show, else those that Save wrote, which the data
//! has. A draft that says nothing more than the saved ones is none.
//!
//! A correction has the mark `changed` when the analysis under it is another one than at its Save
//! (PHASE-PROJECT). A part that no edit touched keeps its mark, also as a piece, and a part that an
//! edit lays has none.
//!
//! A border is always on a bar of the song. The corrections are in ms, so each keeps its time when
//! the data gives the song other bars, and it goes to the nearest one. In a song with no beat grid a
//! border stays at its time.

use crate::song_show::millis;
use crate::{Show, SongShow};
use alloc::vec;
use alloc::vec::Vec;
use core::ops::Range;
use core::time::Duration;
use engine_core::{BEATS_PER_BAR, PhaseChange, PhaseLabel, Refusal, SelectedGrid, When};

/// The bars of a song on its beat grid, its phases as its data gives them, in the order of the
/// song, and the saved corrections. A song with a grid and no such data has no phases.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PhaseMap {
    /// The label and the time of each phase, without the corrections of Bossylights. Bars between 2 phases can have no phase: there no cue
    /// stack runs through a phase.
    pub phases: Vec<(PhaseLabel, Range<Duration>)>,
    /// The start of each bar in the order of the song: the first is 0, and the last is the length
    /// of the song. A song with no beat grid has only its length here.
    pub bars: Vec<Duration>,
    /// How long a beat of the song lasts: 1 s with no beat grid.
    pub beat: Duration,
    /// The corrections of Bossylights that Save wrote for the song.
    pub saved: Vec<Correction>,
}

/// The phases of a song on the beat grid of each source that has one, in the order in which the
/// sources count (PHASE-GRID). A song with no grid has none, or the one of [`Self::with_no_grid`].
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SongMaps(pub Vec<(SelectedGrid, PhaseMap)>);

impl SongMaps {
    /// A song of `length` with no beat grid: its phases count in time. The operator cannot select the
    /// source that the list has for it.
    pub fn with_no_grid(length: Duration) -> Self {
        let map = PhaseMap {
            phases: Vec::new(),
            bars: vec![length],
            beat: Duration::from_secs(1),
            saved: Vec::new(),
        };
        Self(vec![(SelectedGrid::Tag, map)])
    }

    /// The phases on the grid that counts, while the operator selected `selected`.
    pub fn counts(&self, selected: Option<SelectedGrid>) -> Option<&PhaseMap> {
        SelectedGrid::counts(selected, &self.0)
    }
}

/// What the operator says for a part of a song, in ms from the start of the song.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Correction {
    pub start: u32,
    pub end: u32,
    pub label: PhaseLabel,
    pub changed: bool,
}

/// A phase of a song with the corrections of the operator.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CorrectedPhase {
    pub label: PhaseLabel,
    pub time: Range<Duration>,
    /// The place in the data of the phase that this is, or is a piece of. `None` for a correction.
    pub of: Option<usize>,
    /// A correction with the mark [`Correction::changed`].
    pub changed: bool,
}

impl CorrectedPhase {
    const fn correction(label: PhaseLabel, time: Range<Duration>) -> Self {
        Self {
            label,
            time,
            of: None,
            changed: false,
        }
    }
}

impl From<&Correction> for CorrectedPhase {
    fn from(correction: &Correction) -> Self {
        let at = |ms| Duration::from_millis(u64::from(ms));
        Self {
            changed: correction.changed,
            ..Self::correction(correction.label, at(correction.start)..at(correction.end))
        }
    }
}

impl From<CorrectedPhase> for Correction {
    fn from(
        CorrectedPhase {
            label,
            time,
            changed,
            ..
        }: CorrectedPhase,
    ) -> Self {
        let ms = |at: Duration| u32::try_from(at.as_millis()).unwrap_or(u32::MAX);
        Self {
            start: ms(time.start),
            end: ms(time.end),
            label,
            changed,
        }
    }
}

/// Whether the phases `draft` say more than the phases `saved`: another phase, or the end of a mark.
/// A mark that only `draft` has is old, because the data says which saved corrections have one.
fn is_more(draft: &[CorrectedPhase], saved: &[CorrectedPhase]) -> bool {
    draft.len() != saved.len()
        || (draft.iter().zip(saved)).any(|(draft, saved)| {
            (saved.changed && !draft.changed)
                || (draft.label, &draft.time, draft.of) != (saved.label, &saved.time, saved.of)
        })
}

/// The pieces of `phases` outside `gone`.
fn cut(phases: Vec<CorrectedPhase>, gone: &Range<Duration>) -> Vec<CorrectedPhase> {
    (phases.into_iter())
        .flat_map(|phase| {
            let Range { start, end } = phase.time;
            [start..end.min(gone.start), start.max(gone.end)..end].map(|time| CorrectedPhase {
                time,
                ..phase.clone()
            })
        })
        .filter(|piece| !piece.time.is_empty())
        .collect()
}

/// `phases` with `part` in place of what they had in its time. A part with no time changes nothing.
fn lay(mut phases: Vec<CorrectedPhase>, part: CorrectedPhase) -> Vec<CorrectedPhase> {
    if !part.time.is_empty() {
        phases = cut(phases, &part.time);
        phases.push(part);
        phases.sort_by_key(|phase| phase.time.start);
    }
    phases
}

impl PhaseMap {
    /// The length of a song with no beat grid: `None` when the song has bars.
    pub(crate) fn length_with_no_grid(&self) -> Option<Duration> {
        match *self.bars {
            [length] => Some(length),
            _ => None,
        }
    }

    /// The start of the first bar that is not the start of the song: before it, the song can have more time
    /// than its beats. `None` with no beat grid.
    pub(crate) fn a_bar(&self) -> Option<Duration> {
        let bars = self.bars.split_last()?.1;
        bars.get(1).copied()
    }

    /// The place of a border at `at`, as a [`PhaseChange`] names it: the bar that starts nearest,
    /// counted from 0, and the later one when `at` is between two. With no beat grid the time in ms.
    pub fn place_of(&self, at: Duration) -> u32 {
        self.length_with_no_grid().map_or_else(
            || u32::try_from(self.bar_of(at)).unwrap_or(u32::MAX),
            |length| millis(at.min(length)),
        )
    }

    /// Where a new cue at `at` starts: on the first beat of the nearest bar, and at `at` with no beat
    /// grid.
    pub(crate) fn new_cue_at(&self, at: Duration) -> Duration {
        if self.length_with_no_grid().is_some() {
            at
        } else {
            self.downbeat(self.bar_of(at))
        }
    }

    fn bar_of(&self, at: Duration) -> usize {
        let after = self.bars.partition_point(|bar| *bar < at);
        let before = after.saturating_sub(1);
        if after < self.bars.len()
            && at.abs_diff(self.downbeat(before)) >= at.abs_diff(self.downbeat(after))
        {
            after
        } else {
            before
        }
    }

    /// The first beat of the bar `bar`, counted from 0. The first bar also has the time of the song
    /// before its first beat.
    fn downbeat(&self, bar: usize) -> Duration {
        let start = |bar| self.bars.get(bar).copied().unwrap_or_default();
        if bar == 0 {
            start(1).saturating_sub(self.beat.saturating_mul(BEATS_PER_BAR as u32))
        } else {
            start(bar)
        }
    }

    /// The first beat or bar of the song from `at` on, as `when` says: `at` itself after the last
    /// bar, and with no beat grid. The beats count back from the next bar, because the first bar of a
    /// song can have more time than its beats.
    pub(crate) fn next(&self, when: When, at: Duration) -> Duration {
        if self.length_with_no_grid().is_some() {
            return at;
        }
        let after = self.bars.partition_point(|bar| *bar < at);
        let Some(bar) = self.bars.get(after).filter(|_| when != When::Now) else {
            return at;
        };
        let beats = if when == When::Beat {
            (*bar - at).as_nanos().checked_div(self.beat.as_nanos())
        } else {
            None
        };
        let beats = beats.and_then(|beats| u32::try_from(beats).ok());
        *bar - self.beat.saturating_mul(beats.unwrap_or(0))
    }

    /// How long after a bar of the song a cue stack started that is `age` old at `at`. The beats count
    /// back from the next bar, as in [`Self::next`], and after the last bar on from it. Nothing with
    /// no beat grid.
    pub(crate) fn since_bar(&self, at: Duration, age: Duration) -> Duration {
        if self.length_with_no_grid().is_some() {
            return Duration::ZERO;
        }
        let after = self.bars.partition_point(|bar| *bar <= at);
        let bar = (self.bars.get(after).or(self.bars.last())).map_or(at, |bar| *bar);
        let ahead = bar.saturating_sub(at).saturating_add(age).as_nanos();
        let behind = at.saturating_sub(bar).as_nanos();
        let every = self.beat.saturating_mul(BEATS_PER_BAR as u32).as_nanos();
        let since = (ahead.checked_rem(every)).map_or(0, |ahead| (behind + every - ahead) % every);
        Duration::from_nanos(u64::try_from(since).unwrap_or(0))
    }

    /// The phases of the song with `corrections`, each on the nearest bars. A correction with no
    /// bar left changes nothing, and a later one wins. While the data gives no phase, the
    /// corrections count alone.
    fn corrected(&self, corrections: &[Correction]) -> Vec<CorrectedPhase> {
        let data = (self.phases.iter().enumerate())
            .map(|(place, (label, time))| CorrectedPhase {
                label: *label,
                time: time.clone(),
                of: Some(place),
                changed: false,
            })
            .collect();
        let on_bar = |at| self.start_of(self.place_of(at)).unwrap_or(at);
        (corrections.iter().map(CorrectedPhase::from))
            .map(|phase| CorrectedPhase {
                time: on_bar(phase.time.start)..on_bar(phase.time.end),
                ..phase
            })
            .fold(data, lay)
    }

    /// The phases with the saved corrections.
    pub fn saved_phases(&self) -> Vec<CorrectedPhase> {
        self.corrected(&self.saved)
    }

    /// The phases that lie on `phases` after they get the label `label` from the place `at`. The first
    /// phase of a song that has none is over the full song.
    fn put(
        &self,
        phases: &[CorrectedPhase],
        at: u32,
        label: PhaseLabel,
    ) -> Option<Vec<CorrectedPhase>> {
        let start = self.start_of(at)?;
        let end = (phases.iter())
            .flat_map(|phase| [phase.time.start, phase.time.end])
            .chain(self.bars.last().copied())
            .find(|border| *border > start)?;
        let start = if phases.is_empty() {
            Duration::ZERO
        } else {
            start
        };
        let before = (phases.iter())
            .find(|phase| phase.time.contains(&start))
            .map(|phase| CorrectedPhase::correction(phase.label, phase.time.start..start));
        let part = CorrectedPhase::correction(label, start..end);
        Some(before.into_iter().chain([part]).collect())
    }

    /// The 2 phases at the border at the place `from` after it moved to the place `to`, or as far as
    /// each keeps 1 bar, and 1 s with no beat grid. The first one takes the bars before the border that
    /// have no phase.
    fn moved(&self, phases: &[CorrectedPhase], from: u32, to: u32) -> Option<Vec<CorrectedPhase>> {
        let place = self.starts(phases, from)?;
        let before = phases.get(place.checked_sub(1)?)?;
        let phase = phases.get(place)?;
        let (least, most) = if self.length_with_no_grid().is_some() {
            // A phase that is shorter than 1 s gets no shorter.
            let start = phase.time.start;
            (
                before.time.start.saturating_add(self.beat).min(start),
                phase.time.end.saturating_sub(self.beat).max(start),
            )
        } else {
            (
                *self.bars.iter().find(|bar| **bar > before.time.start)?,
                *self.bars.iter().rfind(|bar| **bar < phase.time.end)?,
            )
        };
        let to = self.start_of(to).unwrap_or(most).min(most).max(least);
        Some(vec![
            CorrectedPhase::correction(before.label, before.time.start..to),
            CorrectedPhase::correction(phase.label, to..phase.time.end),
        ])
    }

    /// The phase that takes the time of the deleted phase that starts at the place `at`: the one
    /// before it, and the next one for the first phase.
    fn deleted(&self, phases: &[CorrectedPhase], at: u32) -> Option<Vec<CorrectedPhase>> {
        let place = self.starts(phases, at)?;
        let first = place.saturating_sub(1);
        let [before, phase] = phases.get(first..=first + 1)? else {
            return None;
        };
        let label = if place == first { phase } else { before }.label;
        let time = before.time.start..phase.time.end;
        Some(vec![CorrectedPhase::correction(label, time)])
    }

    /// The times that go back to the data with the phase that starts at the place `at`: its own time,
    /// and that of each phase of the data that it touches. So a border that moved goes back too.
    fn back(&self, phases: &[CorrectedPhase], at: u32) -> Option<Vec<Range<Duration>>> {
        let own = &phases.get(self.starts(phases, at)?)?.time;
        let touched = (self.phases.iter().map(|(_, time)| time))
            .filter(|time| time.start < own.end && own.start < time.end);
        Some(touched.chain([own]).cloned().collect())
    }

    /// The time of the place `at`, the opposite of [`Self::place_of`]: `None` after the end of the song.
    fn start_of(&self, at: u32) -> Option<Duration> {
        if let Some(length) = self.length_with_no_grid() {
            return Some(Duration::from_millis(u64::from(at))).filter(|at| *at <= length);
        }
        self.bars.get(usize::try_from(at).ok()?).copied()
    }

    /// Where in `phases` the phase is that starts at the place `at`.
    fn starts(&self, phases: &[CorrectedPhase], at: u32) -> Option<usize> {
        let start = self.start_of(at)?;
        phases.iter().position(|phase| phase.time.start == start)
    }

    /// `corrections` after `change`. Refused with `NotACommand` when the song has no bar, no phase or
    /// no border where the change says, and when the change would delete its only phase.
    fn edit(
        &self,
        corrections: &[Correction],
        change: PhaseChange,
    ) -> Result<Vec<Correction>, Refusal> {
        let phases = self.corrected(corrections);
        let list = || corrections.iter().map(CorrectedPhase::from).collect();
        let laid = |parts: Vec<CorrectedPhase>| parts.into_iter().fold(list(), lay);
        match change {
            PhaseChange::Put { at, label } => self.put(&phases, at, label).map(laid),
            PhaseChange::Move { from, to } => self.moved(&phases, from, to).map(laid),
            PhaseChange::Delete { at } => self.deleted(&phases, at).map(laid),
            // The data has no phase to go back to, and each bar keeps one while another phase is left.
            PhaseChange::Back { at } if self.phases.is_empty() && phases.len() > 1 => {
                self.deleted(&phases, at).map(laid)
            }
            PhaseChange::Back { at } => {
                (self.back(&phases, at)).map(|gone| gone.iter().fold(list(), cut))
            }
        }
        .map(|next| next.into_iter().map(Correction::from).collect())
        .ok_or(Refusal::NotACommand)
    }
}

impl Show {
    /// The beat grid that the operator selected for the song with the audio hash `song`.
    pub fn selected_grid(&self, song: &[u8; 32]) -> Option<SelectedGrid> {
        self.song_shows.get(song)?.grid
    }

    /// This show with the grid `grid` selected for the song, whose data gives `maps`. A cue of a
    /// phase keeps its place in the phase, so it moves with it, and the corrections keep their times.
    /// Refused with `NotACommand` when the song has no such grid.
    pub fn with_selected_grid(
        &self,
        song: &[u8; 32],
        maps: &SongMaps,
        grid: SelectedGrid,
    ) -> Result<Self, Refusal> {
        let has_grid = |(from, map): &(SelectedGrid, PhaseMap)| {
            *from == grid && map.length_with_no_grid().is_none()
        };
        if !maps.0.iter().any(has_grid) {
            return Err(Refusal::NotACommand);
        }
        let mut next = self.clone();
        next.change_song(*song, |show| show.grid = Some(grid));
        Ok(next)
    }

    /// The corrections of the song that count: the draft of the show, else the saved ones.
    fn corrections_of<'a>(&'a self, song: &[u8; 32], data: &'a PhaseMap) -> &'a [Correction] {
        (self.song_shows.get(song))
            .and_then(|show| show.corrections.as_deref())
            .unwrap_or(&data.saved)
    }

    /// The phases of the song with the audio hash `song`: those of its data `data`, with the
    /// corrections of the operator.
    pub fn phases_of(&self, song: &[u8; 32], data: &PhaseMap) -> Vec<CorrectedPhase> {
        data.corrected(self.corrections_of(song, data))
    }

    /// This show with the change `change` of the phases of the song with the audio hash `song`,
    /// whose data gives the phases `data`. The cues of the song and the cue stacks of This phase
    /// only follow their phases.
    pub fn with_phase_change(
        &self,
        song: &[u8; 32],
        data: &PhaseMap,
        change: PhaseChange,
    ) -> Result<Self, Refusal> {
        let corrections = data.edit(self.corrections_of(song, data), change)?;
        let saved = !is_more(&data.corrected(&corrections), &data.saved_phases());
        let draft = (!saved).then_some(corrections);
        Ok(self.with_corrections(song, data, draft, SongShow::follow_phases))
    }

    /// This show with the saved corrections of the song in place of its draft: Discard. As after
    /// each change of the phases, what belongs to a phase follows it, and a saved phase that is gone
    /// comes back with its cue stacks.
    #[must_use]
    pub fn with_no_draft(&self, song: &[u8; 32], data: &PhaseMap) -> Self {
        self.with_corrections(song, data, None, SongShow::discard)
    }

    fn with_corrections(
        &self,
        song: &[u8; 32],
        data: &PhaseMap,
        draft: Option<Vec<Correction>>,
        follow: fn(&mut SongShow, Vec<CorrectedPhase>, Vec<CorrectedPhase>),
    ) -> Self {
        let before = self.phases_of(song, data);
        let after = data.corrected(draft.as_deref().unwrap_or(&data.saved));
        let mut next = self.clone();
        next.change_song(*song, |show| {
            if show.corrections.is_none() {
                show.start_draft(&before);
            }
            show.corrections = draft;
            follow(show, before, after);
            if show.corrections.is_none() {
                show.saved_phases.clear();
            }
        });
        next.drop_hit_plans();
        next
    }

    /// The corrected phases of the song when they are a draft: Save did not write them. `None` when
    /// they say nothing more than the saved corrections.
    pub fn draft_of(&self, song: &[u8; 32], data: &PhaseMap) -> Option<Vec<CorrectedPhase>> {
        let phases = self.phases_of(song, data);
        is_more(&phases, &data.saved_phases()).then_some(phases)
    }

    /// This show without each draft that Save wrote: the saved corrections in `maps`, the data of
    /// the song, say all that it says, on each grid. `None` when there is no such draft. No phase
    /// changes.
    pub fn without_saved_drafts<'a>(
        &self,
        maps: impl Fn(&[u8; 32]) -> Option<&'a SongMaps>,
    ) -> Option<Self> {
        let is_saved = |song: &[u8; 32]| {
            maps(song).is_some_and(|maps| {
                (maps.0.iter()).all(|(_, data)| self.draft_of(song, data).is_none())
            })
        };
        let mut next = None;
        for (song, show) in &self.song_shows {
            if show.corrections.is_some() && is_saved(song) {
                let data = maps(song).and_then(|maps| maps.counts(show.grid));
                let phases = data.map_or_else(Vec::new, |data| self.phases_of(song, data));
                next.get_or_insert_with(|| self.clone())
                    .change_song(*song, |show| show.end_draft(phases));
            }
        }
        next
    }

    /// This show, which a step of Undo has, after a Save of the song in the show `saved`. They keep
    /// their phases as a draft of this Save, also when they left them to the data: `data` has the
    /// corrections from before it.
    #[must_use]
    pub fn after_save(&self, song: &[u8; 32], data: &PhaseMap, saved: &Self) -> Self {
        let Some(of_save) = saved.song_shows.get(song) else {
            return self.clone();
        };
        let before = self.phases_of(song, data);
        let after = saved.phases_of(song, data);
        let mut next = self.clone();
        next.change_song(*song, |show| {
            show.corrections.get_or_insert_with(|| data.saved.clone());
            show.rebase_draft(before, after, of_save);
        });
        next
    }
}
