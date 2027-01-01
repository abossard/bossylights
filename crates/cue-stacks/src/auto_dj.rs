//! What the rules of Auto-DJ select in a song. Only calculations.
//!
//! ```text
//! the phases of the song on its bars + the rules --> pieces, each with the rule that plays
//!                                                --> choices, each with 1 cue stack
//! the choices + the times of the own cues of the song --> the runs of the song, and its empty bars
//! ```

use crate::Show;
use crate::phase_map::{CorrectedPhase, PhaseMap};
use crate::song_show::{Run, millis};
use alloc::collections::BTreeMap;
use alloc::vec;
use alloc::vec::Vec;
use core::ops::Range;
use core::time::Duration;
use engine_core::BEATS_PER_BAR;
use rules::{Part, Piece, Song, choose};

/// A rest with fewer bars than this at the end of a piece stays with the choice before it.
const LEAST_BARS: u32 = 4;
/// An own cue can start or end some ms beside its bar line, or beside the next one. A rule does not play in
/// so short a time.
const NEAR: Duration = Duration::from_millis(5);

/// What the rules do in a song.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RulesInSong {
    /// The song as the rules see it.
    pub song: Song,
    pub pieces: Vec<Piece>,
    /// From the start of the song to its end.
    pub choices: Vec<Choice>,
    /// The times in which the song plays a cue stack of its own, in order and with no overlap. There the
    /// rules play nothing.
    pub own: Vec<Range<Duration>>,
    /// The start of each bar, and then the end of the song.
    bars: Vec<Duration>,
}

/// A part of a piece with 1 cue stack, or with none.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Choice {
    pub bars: Range<u32>,
    /// In ms from the start of the song.
    pub time: Range<u32>,
    /// The place of its phase in the song, from 0.
    pub part: usize,
    pub rule: Option<u32>,
    /// The other rules that fit there, the top one first.
    pub under: Vec<u32>,
    pub stack: Option<u16>,
}

impl RulesInSong {
    /// The bar at the song time `at`, from 0: `None` after the end of the song.
    pub fn bar_at(&self, at: Duration) -> Option<u32> {
        let after = self.bars.partition_point(|bar| *bar <= at);
        let bar = after.checked_sub(1).filter(|_| after < self.bars.len())?;
        u32::try_from(bar).ok()
    }

    /// Whether the same rules play in the same bars as in `other`.
    pub fn same_rules(&self, other: &Self) -> bool {
        self.song == other.song && self.pieces == other.pieces
    }

    /// Whether the song plays a cue stack of its own at the song time `at`.
    pub fn plays_own(&self, at: Duration) -> bool {
        let next = self.own.partition_point(|own| own.end <= at);
        self.own.get(next).is_some_and(|own| own.start <= at)
    }

    /// The bars in which nothing plays: no rule and no cue stack of the song.
    pub fn empty_bars(&self) -> Vec<Range<u32>> {
        let plays_own = |bar: u32| {
            let [start, end] = [bar, bar + 1].map(|bar| self.start_of(bar));
            let next = (self.own).partition_point(|own| own.end <= start.saturating_add(NEAR));
            (self.own.get(next)).is_some_and(|own| own.start.saturating_add(NEAR) < end)
        };
        let no_rule = self.choices.iter().filter(|choice| choice.rule.is_none());
        let mut empty: Vec<Range<u32>> = Vec::new();
        for bar in no_rule.flat_map(|choice| choice.bars.clone()) {
            if plays_own(bar) {
                continue;
            }
            match empty.last_mut() {
                Some(last) if last.end == bar => last.end = bar + 1,
                _ => empty.push(bar..bar + 1),
            }
        }
        empty
    }

    fn start_of(&self, bar: u32) -> Duration {
        let bar = usize::try_from(bar).ok().and_then(|bar| self.bars.get(bar));
        bar.or(self.bars.last()).copied().unwrap_or_default()
    }

    /// The cue stacks in the order of the song, in the times with no own cue. Choices of the same cue stack
    /// that follow each other are 1 run, as in 2 phases that follow each other.
    pub(crate) fn runs(&self) -> Vec<Run> {
        let mut runs: Vec<Run> = Vec::new();
        for choice in &self.choices {
            let Some(stack) = choice.stack else { continue };
            let [start, end] = [choice.bars.start, choice.bars.end].map(|bar| self.start_of(bar));
            match runs.last_mut() {
                Some(run) if run.stack == stack && run.end == start => run.end = end,
                _ => runs.push(Run::new(stack, start, end)),
            }
        }
        runs.iter().flat_map(|run| self.beside_own(run)).collect()
    }

    /// The parts of `run` with no own cue. Each one is at the place where `run` is without the own cues.
    fn beside_own(&self, run: &Run) -> impl Iterator<Item = Run> {
        let starts = self.own.iter().map(|own| own.end);
        let ends = self.own.iter().map(|own| own.start).chain([Duration::MAX]);
        (core::iter::once(Duration::ZERO).chain(starts).zip(ends)).filter_map(|(start, end)| {
            let (start, end) = (start.max(run.start), end.min(run.end));
            (start.saturating_add(NEAR) < end).then(|| Run {
                age: start.saturating_sub(run.start),
                ..Run::new(run.stack, start, end)
            })
        })
    }
}

/// The start of each bar of a song with the phases `phases`, and then its end. With no beat grid the bars
/// count from the start of each phase, a rest of less than half a bar stays with the bar before it, and with no
/// data the song is 1 bar.
fn bars_of(data: Option<&PhaseMap>, phases: &[CorrectedPhase]) -> Vec<Duration> {
    let Some(data) = data else {
        return vec![Duration::ZERO, Duration::MAX];
    };
    let Some(length) = data.length_with_no_grid() else {
        return data.bars.clone();
    };
    let bar = data.beat.saturating_mul(BEATS_PER_BAR as u32);
    let later = || phases.iter().skip(1).map(|phase| phase.time.start);
    let starts = core::iter::once(Duration::ZERO).chain(later());
    (starts.zip(later().chain([length])))
        .flat_map(|(start, end)| {
            (0..)
                .map(move |n| start.saturating_add(bar.saturating_mul(n)))
                .take_while(move |at| *at == start || at.saturating_add(bar / 2) <= end)
        })
        .chain([length])
        .collect()
}

/// The song as the rules see it. A phase lasts up to the next one, and the first one starts with the song.
/// A song with no phases is 1 phase that nobody knows.
fn in_bars(data: Option<&PhaseMap>, phases: &[CorrectedPhase], bars: &[Duration]) -> Song {
    let count = |count: usize| u32::try_from(count).unwrap_or(u32::MAX);
    let grid = data.filter(|data| data.length_with_no_grid().is_none());
    let bar_of = |at: Duration| {
        grid.map_or_else(
            || count(bars.partition_point(|bar| *bar < at)),
            |data| data.place_of(at),
        )
    };
    let labels = phases.iter().map(|phase| Some(phase.label));
    let labels = labels.chain(phases.is_empty().then_some(None));
    let later = || phases.iter().skip(1).map(|phase| bar_of(phase.time.start));
    let ends = later().chain([count(bars.len().saturating_sub(1))]);
    let tempo = grid.and_then(|data| 60_000_000_000_000_u128.checked_div(data.beat.as_nanos()));
    Song {
        tempo: tempo.and_then(|tempo| u32::try_from(tempo).ok()),
        parts: (labels.zip(core::iter::once(0).chain(later()).zip(ends)))
            .map(|(is, (start, end))| Part {
                is,
                bars: start..end,
            })
            .collect(),
    }
}

/// `bars` in parts of `every` bars.
fn cut(bars: &Range<u32>, every: Option<u16>) -> impl Iterator<Item = Range<u32>> + use<> {
    let Range { start, end } = *bars;
    let long = end.saturating_sub(start);
    let every = every.map_or(long, u32::from).max(1);
    let last = long.div_ceil(every).saturating_sub(1);
    let last = if last > 0 && long - last * every < LEAST_BARS {
        last - 1
    } else {
        last
    };
    (0..=last).map(move |n| {
        let from = start + n * every;
        from..if n == last { end } else { from + every }
    })
}

/// The seed of the rule `rule` in the song with the audio hash `song`.
fn seed(song: &[u8; 32], rule: u32) -> u32 {
    (song.iter().copied().chain(rule.to_le_bytes())).fold(0x811c_9dc5, |seed, byte| {
        (seed ^ u32::from(byte)).wrapping_mul(0x0100_0193)
    })
}

impl Show {
    /// What the rules select in the song with the audio hash `song`, whose data gives `data`, also while
    /// Auto-DJ is off. A rule that is off or has no cue stack plays nowhere.
    pub fn rules_in(&self, song: &[u8; 32], data: Option<&PhaseMap>) -> RulesInSong {
        self.rules_beside(self.own_times(song, data), song, data)
    }

    /// As [`Self::rules_in`], in a song that plays cue stacks of its own in the times `own`. They do not
    /// change what the rules select.
    pub(crate) fn rules_beside(
        &self,
        own: Vec<Range<Duration>>,
        song: &[u8; 32],
        data: Option<&PhaseMap>,
    ) -> RulesInSong {
        let phases = data.map_or_else(Vec::new, |data| self.phases_of(song, data));
        let bars = bars_of(data, &phases);
        let of_song = in_bars(data, &phases, &bars);
        let playing: BTreeMap<u32, &show::Rule> = self.playing_rules().collect();
        let places = self.playing_rules().map(|(id, rule)| (id, &rule.place));
        let mut found = RulesInSong {
            pieces: rules::plan(places, &of_song),
            song: of_song,
            choices: Vec::new(),
            own,
            bars,
        };
        let mut turns: BTreeMap<u32, u32> = BTreeMap::new();
        let mut choices = Vec::new();
        for piece in &found.pieces {
            let rule = piece.rule.and_then(|id| Some((id, *playing.get(&id)?)));
            for bars in cut(&piece.bars, rule.and_then(|(_, rule)| rule.every)) {
                let stack = rule.and_then(|(id, rule)| {
                    let turn = turns.entry(id).or_default();
                    let place = choose(rule.stacks.len(), rule.pick, *turn, seed(song, id))?;
                    *turn += 1;
                    rule.stacks.get(place).copied()
                });
                choices.push(Choice {
                    time: millis(found.start_of(bars.start))..millis(found.start_of(bars.end)),
                    bars,
                    part: piece.part,
                    rule: piece.rule,
                    under: piece.under.clone(),
                    stack,
                });
            }
        }
        found.choices = choices;
        found
    }

    /// The rules that can play, the top one first.
    fn playing_rules(&self) -> impl Iterator<Item = (u32, &show::Rule)> + Clone {
        (self.things.rules()).filter(|(_, rule)| !rule.off && !rule.stacks.is_empty())
    }
}
