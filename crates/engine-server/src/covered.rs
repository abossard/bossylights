//! The cue stacks that play and give no channel, because newer ones have all of their channels. Such a cue
//! stack waits: its light comes back when the ones above it stop. And the cue stacks that others override now,
//! fully or partly: the ones that the operator started and the ones that a song plays. It is a calculation on
//! 1 picture.

use crate::Picture;
use crate::song_show::SongShow;
use cue_stacks::Plan;
use engine::Snapshot;
use engine_core::{
    ActiveCues, GRAB_ENTRIES, Play, PlayId, PriorityLevel, Since, SongLevel, SongPart,
};
use rig::Patch;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;
use wire::{CoveredStack, OverriddenStack};

#[derive(Default)]
pub(super) struct Covered {
    pub stacks: Vec<CoveredStack>,
    /// The plays of `stacks`.
    pub ids: Vec<PlayId>,
    /// The channels that the programmer has.
    hand: Vec<u32>,
    pub overridden: Vec<OverriddenStack>,
    /// The same for the cue stacks that the shows of the songs play, each with the number of its show.
    pub songs: Vec<(usize, OverriddenStack)>,
    /// What each play gives and whether it has a channel, by slot.
    plays: Vec<Option<Given>>,
    /// The same for the parts of the shows of the songs.
    parts: Vec<(Part, Given)>,
}

/// A part of the show of a song with a cue stack, and what names the channels to which it gives a value.
#[derive(Clone, PartialEq, Eq)]
struct Part {
    show: usize,
    part: SongPart,
    /// The rank of a part of a take.
    rank: u16,
    stack: u16,
    /// The crossfader and the volume give its show no light.
    hidden: bool,
    /// [`Plan::shown`].
    shown: Vec<usize>,
}

/// The place of a source in the Mixer: the higher one has a channel that both give a value.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Place {
    /// A part of the show of a song: the number of its show, from the lowest, then the level, where both levels
    /// of a take are one and compare by rank first.
    Part(usize, SongLevel, u16, SongLevel, u16),
    Play(PriorityLevel, u64),
}

impl Part {
    fn place(&self) -> Place {
        let level = self.part.level;
        let group = level.of_take().map_or(level, |_| SongLevel::Take);
        Place::Part(self.show, group, self.rank, level, self.part.place)
    }
}

/// The line of Running of a source: the show of a song, or `None` for a play, and its cue stack.
type Line = (Option<usize>, u16);

/// What the line of 1 cue stack of a song says: who has its channels, and whether it keeps one of them.
type Says = (Vec<Option<u16>>, bool);

#[derive(Clone)]
struct Given {
    /// Each channel that its cue gives a value, in order.
    channels: Arc<[u32]>,
    has: bool,
}

/// The plays that count, by slot.
fn plays_of(snapshot: &Snapshot) -> impl Iterator<Item = &Play> {
    let plays = snapshot.performance().active_plays();
    plays.filter(|play| play.state.runs() && play.state.sounds())
}

/// The parts of `shows` that have a cue stack, each with its plan and the place in its cue stack.
fn parts_of<'a>(
    shows: &'a [SongShow<'a>],
) -> impl Iterator<Item = (Part, &'a Plan, (ActiveCues, Since))> {
    shows.iter().enumerate().flat_map(|(number, show)| {
        show.parts().filter_map(move |(part, sounding)| {
            let plan = sounding.plan;
            let at = (sounding.active(show.play.active), sounding.since);
            let part = Part {
                show: number,
                part,
                rank: sounding.rank,
                stack: plan.stack()?,
                hidden: show.level_percent() == Some(0),
                shown: plan.shown(at).collect(),
            };
            Some((part, plan, at))
        })
    })
}

/// Whether both are the same play with the same cue.
fn same_cue(one: &Play, other: &Play) -> bool {
    one.play == other.play && one.active == other.active
}

impl Covered {
    /// `last` is the picture before, of the same show and the same patch. Its answer counts again when
    /// the plays are the same, and each play that stays as it is gives the same channels.
    pub(super) fn of(
        snapshot: &Snapshot,
        (show, patch): (&cue_stacks::Show, &Patch),
        shows: &[SongShow<'_>],
        last: Option<&Picture>,
    ) -> Self {
        let mut plays: Vec<&Play> = plays_of(snapshot).collect();
        let hand: Vec<u32> = snapshot.programmed().collect();
        let parts: Vec<_> = parts_of(shows).collect();
        if plays.is_empty() || parts.is_empty() && plays.len() < 2 && hand.is_empty() {
            return Self::default();
        }
        let slots = plays.last().map_or(0, |play| play.play.slot() + 1);
        // each channel in order with the play or the part that has it
        let owned: Vec<(u32, usize)> = snapshot.played().collect();
        let of_slots = |slots_of: &mut dyn Iterator<Item = usize>| {
            let mut all = vec![false; slots];
            slots_of.for_each(|slot| {
                if let Some(it) = all.get_mut(slot) {
                    *it = true;
                }
            });
            all
        };
        let has = of_slots(&mut owned.iter().map(|(_, slot)| *slot));
        let has = |play: &Play| has.get(play.play.slot()) == Some(&true);
        let known = |play: &Play| last?.covered.plays.get(play.play.slot())?.as_ref();
        let same_plays = |last: &Picture| {
            let mut before = plays_of(&last.snapshot);
            let same = |now: &Play, was: &Play| {
                (now.order, now.level) == (was.order, was.level)
                    && same_cue(now, was)
                    // the show of a song has no cue stack of its own: its parts are compared below
                    && (now.stack().is_none() || known(now).is_some_and(|known| known.has == has(now)))
            };
            (plays.iter()).all(|now| before.next().is_some_and(|was| same(now, was)))
                && before.next().is_none()
        };
        let entries: BTreeSet<usize> = (owned.iter().map(|(_, entry)| *entry))
            .filter(|entry| *entry >= GRAB_ENTRIES)
            .collect();
        let part_has = |part: &Part| entries.contains(&part.part.entry());
        let same_parts = |last: &Picture| {
            let before = &last.covered.parts;
            before.len() == parts.len()
                && (parts.iter().zip(before))
                    .all(|((now, ..), (was, given))| now == was && given.has == part_has(now))
        };
        let same =
            |last: &&Picture| last.covered.hand == hand && same_plays(last) && same_parts(last);
        if let Some(last) = last.filter(same) {
            let Self {
                stacks,
                ids,
                overridden,
                songs,
                plays,
                parts,
                ..
            } = &last.covered;
            return Self {
                stacks: stacks.clone(),
                ids: ids.clone(),
                hand,
                overridden: overridden.clone(),
                songs: songs.clone(),
                plays: plays.clone(),
                parts: parts.clone(),
            };
        }
        let mut given: Vec<Option<Given>> = vec![None; slots];
        for play in &plays {
            let stays = || {
                let was = last?.snapshot.performance().play_at(play.play.slot())?;
                known(play).filter(|_| same_cue(play, was))
            };
            let channels = stays()
                .map(|known| Arc::clone(&known.channels))
                .or_else(|| {
                    let plan = show.plan(play.stack()?).ok()?;
                    Some(
                        plan.given((play.active, snapshot.moment(play)?), patch)
                            .into(),
                    )
                });
            if let (Some(channels), Some(place)) = (channels, given.get_mut(play.play.slot())) {
                let has = has(play);
                *place = Some(Given { channels, has });
            }
        }
        let parts: Vec<(Part, Given)> = (parts.into_iter())
            .map(|(part, plan, at)| {
                let known = last.and_then(|last| {
                    let mut before = last.covered.parts.iter();
                    before.find(|(was, _)| *was == part)
                });
                let channels = known.map_or_else(
                    || plan.given(at, patch).into(),
                    |(_, given)| Arc::clone(&given.channels),
                );
                let has = part_has(&part);
                (part, Given { channels, has })
            })
            .collect();
        plays.sort_unstable_by_key(|play| play.order);
        // the plays with a channel that the programmer does not have
        let below_hand = {
            let below = owned
                .iter()
                .filter(|(at, _)| hand.binary_search(at).is_err());
            of_slots(&mut below.map(|(_, slot)| *slot))
        };
        let places: BTreeMap<usize, (Place, Line)> = (parts.iter())
            .map(|(part, _)| {
                let line = (Some(part.show), part.stack);
                (part.part.entry(), (part.place(), line))
            })
            .collect();
        let entry_of = |at: u32| {
            let place = owned.binary_search_by_key(&at, |(at, _)| *at).ok()?;
            Some(owned.get(place)?.1)
        };
        let play_of = |at: u32| {
            let play = snapshot.performance().play_at(entry_of(at)?)?;
            (play.state.runs() && play.state.sounds()).then_some(play)
        };
        let owner = |at: u32| {
            let of_play = |play: &Play| {
                let line = (None, play.stack()?);
                Some((Place::Play(play.priority, play.order), line))
            };
            (play_of(at).and_then(of_play)).or_else(|| places.get(&entry_of(at)?).copied())
        };
        // who has a channel of `channels`, which the source at `place` gives a value: the programmer, and each
        // other cue stack above it
        let above = |channels: &[u32], (place, line): (Place, Line)| {
            let mut seen = BTreeSet::new();
            let by_hand = channels.iter().any(|at| hand.binary_search(at).is_ok());
            let stacks = (channels.iter())
                .filter_map(|at| owner(*at))
                .filter(|(above, of)| *above > place && *of != line)
                .map(|(_, (_, stack))| stack)
                .filter(|stack| seen.insert(*stack))
                .map(Some);
            (by_hand.then_some(None).into_iter())
                .chain(stacks)
                .collect::<Vec<Option<u16>>>()
        };
        let mut overridden = Vec::new();
        let (mut stacks, mut ids) = (Vec::new(), Vec::new());
        for play in &plays {
            let slot = play.play.slot();
            let (Some(stack), Some(Some(Given { channels, .. }))) = (play.stack(), given.get(slot))
            else {
                continue;
            };
            if has(play) {
                let place = Place::Play(play.priority, play.order);
                let by = above(channels, (place, (None, stack)));
                if !by.is_empty() {
                    let all = below_hand.get(slot) != Some(&true);
                    overridden.push(OverriddenStack { stack, by, all });
                }
            } else {
                // the newest one of those that have its channels
                let above = (channels.iter())
                    .filter_map(|at| play_of(*at))
                    .filter(|above| above.order > play.order)
                    .max_by_key(|above| above.order);
                if let Some(under) = above.and_then(Play::stack) {
                    stacks.push(CoveredStack { stack, under });
                    ids.push(play.play);
                }
            }
        }
        // 1 cue stack of a song can sound in more than 1 part: its line says what others have of all of them
        let mut lines: BTreeMap<(usize, u16), Says> = BTreeMap::new();
        let below: BTreeSet<usize> = (owned.iter())
            .filter(|(at, entry)| *entry >= GRAB_ENTRIES && hand.binary_search(at).is_err())
            .map(|(_, entry)| *entry)
            .collect();
        for (part, Given { channels, .. }) in parts.iter().filter(|(part, _)| !part.hidden) {
            let line = (Some(part.show), part.stack);
            let (by, keeps) = lines.entry((part.show, part.stack)).or_default();
            for winner in above(channels, (part.place(), line)) {
                if !by.contains(&winner) {
                    by.push(winner);
                }
            }
            *keeps |= below.contains(&part.part.entry());
        }
        let songs = (lines.into_iter())
            .filter(|(_, (by, _))| !by.is_empty())
            .map(|((show, stack), (by, keeps))| {
                let all = !keeps;
                (show, OverriddenStack { stack, by, all })
            })
            .collect();
        Self {
            stacks,
            ids,
            hand,
            overridden,
            songs,
            plays: given,
            parts,
        }
    }
}
