//! The phases of a song and the corrections of the operator (PHASE-EDIT). Only calculations.
//!
//! ```text
//! the phases of the data + the corrections --> the corrected phases: a correction wins in its range
//! the corrected phases + one change --> the next corrections
//! ```
//!
//! A border is always on a bar of the song. The corrections are in ms, so each keeps its time when
//! the data gives the song other bars, and it goes to the nearest one.

use crate::Looks;
use alloc::vec;
use alloc::vec::Vec;
use core::ops::Range;
use core::time::Duration;
use engine_core::{BEATS_PER_BAR, PhaseChange, PhaseLabel, Refusal, When};

/// The bars of a song on its beat grid, and its phases as its data gives them, in the order of the
/// song. A song with a grid and no such data has no phases.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PhaseMap {
    /// The label and the time of each phase. Bars between 2 phases can have no phase: there no cue
    /// stack runs through a phase.
    pub phases: Vec<(PhaseLabel, Range<Duration>)>,
    /// The start of each bar in the order of the song: the first is 0, and the last is the length
    /// of the song.
    pub bars: Vec<Duration>,
    /// How long a beat of the song lasts.
    pub beat: Duration,
}

/// What the operator says for a part of a song, in ms from the start of the song.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Correction {
    pub start: u32,
    pub end: u32,
    pub label: PhaseLabel,
}

/// A phase of a song with the corrections of the operator.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CorrectedPhase {
    pub label: PhaseLabel,
    pub time: Range<Duration>,
    /// The place in the data of the phase that this is, or is a piece of. `None` for a correction.
    pub of: Option<usize>,
}

impl CorrectedPhase {
    const fn correction(label: PhaseLabel, time: Range<Duration>) -> Self {
        Self {
            label,
            time,
            of: None,
        }
    }
}

impl From<&Correction> for CorrectedPhase {
    fn from(correction: &Correction) -> Self {
        let at = |ms| Duration::from_millis(u64::from(ms));
        Self::correction(correction.label, at(correction.start)..at(correction.end))
    }
}

impl From<CorrectedPhase> for Correction {
    fn from(CorrectedPhase { label, time, .. }: CorrectedPhase) -> Self {
        let ms = |at: Duration| u32::try_from(at.as_millis()).unwrap_or(u32::MAX);
        Self {
            start: ms(time.start),
            end: ms(time.end),
            label,
        }
    }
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
    /// The bar that starts nearest to `at`, counted from 0: the later one when `at` is between two.
    pub fn bar_of(&self, at: Duration) -> usize {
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
    pub(crate) fn downbeat(&self, bar: usize) -> Duration {
        let start = |bar| self.bars.get(bar).copied().unwrap_or_default();
        if bar == 0 {
            start(1).saturating_sub(self.beat.saturating_mul(BEATS_PER_BAR as u32))
        } else {
            start(bar)
        }
    }

    /// The first beat or bar of the song from `at` on, as `when` says: `at` itself after the last
    /// bar. The beats count back from the next bar, because the first bar of a song can have more
    /// time than its beats.
    pub(crate) fn next(&self, when: When, at: Duration) -> Duration {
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
    /// back from the next bar, as in [`Self::next`], and after the last bar on from it.
    pub(crate) fn since_bar(&self, at: Duration, age: Duration) -> Duration {
        let after = self.bars.partition_point(|bar| *bar <= at);
        let bar = (self.bars.get(after).or(self.bars.last())).map_or(at, |bar| *bar);
        let ahead = bar.saturating_sub(at).saturating_add(age).as_nanos();
        let behind = at.saturating_sub(bar).as_nanos();
        let every = self.beat.saturating_mul(BEATS_PER_BAR as u32).as_nanos();
        let since = (ahead.checked_rem(every)).map_or(0, |ahead| (behind + every - ahead) % every);
        Duration::from_nanos(u64::try_from(since).unwrap_or(0))
    }

    /// The phases of the song with `corrections`, each on the nearest bars. A correction with no
    /// bar left changes nothing, and a later one wins. While the data gives no phase, no correction
    /// counts.
    fn corrected(&self, corrections: &[Correction]) -> Vec<CorrectedPhase> {
        if self.phases.is_empty() {
            return Vec::new();
        }
        let data = (self.phases.iter().enumerate())
            .map(|(place, (label, time))| CorrectedPhase {
                label: *label,
                time: time.clone(),
                of: Some(place),
            })
            .collect();
        let on_bar = |at| self.bars.get(self.bar_of(at)).copied().unwrap_or(at);
        (corrections.iter().map(CorrectedPhase::from))
            .map(|CorrectedPhase { label, time, .. }| {
                CorrectedPhase::correction(label, on_bar(time.start)..on_bar(time.end))
            })
            .fold(data, lay)
    }

    /// The phases that lie on `phases` after they get the label `label` from the bar `at`.
    fn put(
        &self,
        phases: &[CorrectedPhase],
        at: u32,
        label: PhaseLabel,
    ) -> Option<Vec<CorrectedPhase>> {
        let start = self.start_of(at)?;
        let end = (phases.iter())
            .flat_map(|phase| [phase.time.start, phase.time.end])
            .find(|border| *border > start)?;
        let before = (phases.iter())
            .find(|phase| phase.time.contains(&start))
            .map(|phase| CorrectedPhase::correction(phase.label, phase.time.start..start));
        let part = CorrectedPhase::correction(label, start..end);
        Some(before.into_iter().chain([part]).collect())
    }

    /// The 2 phases at the border at the bar `from` after it moved to the bar `to`, or as far as
    /// each keeps 1 bar. The first one takes the bars before the border that have no phase.
    fn moved(&self, phases: &[CorrectedPhase], from: u32, to: u32) -> Option<Vec<CorrectedPhase>> {
        let place = self.starts(phases, from)?;
        let before = phases.get(place.checked_sub(1)?)?;
        let phase = phases.get(place)?;
        let least = *self.bars.iter().find(|bar| **bar > before.time.start)?;
        let most = *self.bars.iter().rfind(|bar| **bar < phase.time.end)?;
        let to = self.start_of(to).unwrap_or(most).min(most).max(least);
        Some(vec![
            CorrectedPhase::correction(before.label, before.time.start..to),
            CorrectedPhase::correction(phase.label, to..phase.time.end),
        ])
    }

    /// The phase that takes the time of the deleted phase that starts at the bar `at`: the one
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

    /// The times that go back to the data with the phase that starts at the bar `at`: its own time,
    /// and that of each phase of the data that it touches. So a border that moved goes back too.
    fn back(&self, phases: &[CorrectedPhase], at: u32) -> Option<Vec<Range<Duration>>> {
        let own = &phases.get(self.starts(phases, at)?)?.time;
        let touched = (self.phases.iter().map(|(_, time)| time))
            .filter(|time| time.start < own.end && own.start < time.end);
        Some(touched.chain([own]).cloned().collect())
    }

    fn start_of(&self, bar: u32) -> Option<Duration> {
        self.bars.get(usize::try_from(bar).ok()?).copied()
    }

    /// The place in `phases` of the phase that starts at the bar `at`.
    fn starts(&self, phases: &[CorrectedPhase], at: u32) -> Option<usize> {
        let start = self.start_of(at)?;
        phases.iter().position(|phase| phase.time.start == start)
    }

    /// `corrections` after `change`. Refused with `NotACommand` when the song has no phase or no
    /// border where the change says, and when the change would delete its only phase.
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
            PhaseChange::Back { at } => {
                (self.back(&phases, at)).map(|gone| gone.iter().fold(list(), cut))
            }
        }
        .map(|next| next.into_iter().map(Correction::from).collect())
        .ok_or(Refusal::NotACommand)
    }
}

impl Looks {
    fn corrections_of(&self, song: &[u8; 32]) -> &[Correction] {
        (self.song_shows.get(song)).map_or(&[], |show| show.corrections.as_slice())
    }

    /// The phases of the song with the audio hash `song`: those of its data `data`, with the
    /// corrections of the operator.
    pub fn phases_of(&self, song: &[u8; 32], data: &PhaseMap) -> Vec<CorrectedPhase> {
        data.corrected(self.corrections_of(song))
    }

    /// These looks with the change `change` of the phases of the song with the audio hash `song`,
    /// whose data gives the phases `data`. The cues of the song follow their phases.
    pub fn with_phase_change(
        &self,
        song: &[u8; 32],
        data: &PhaseMap,
        change: PhaseChange,
    ) -> Result<Self, Refusal> {
        let corrections = data.edit(self.corrections_of(song), change)?;
        let (before, after) = (self.phases_of(song, data), data.corrected(&corrections));
        let mut next = self.clone();
        next.change_song(*song, |show| {
            show.corrections = corrections;
            show.follow_phases(before, after);
        });
        Ok(next)
    }
}
