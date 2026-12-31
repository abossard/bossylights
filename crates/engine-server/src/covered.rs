//! The cue stacks that play and give no channel, because newer ones have all of their channels. Such a cue
//! stack waits: its light comes back when the ones above it stop. And the cue stacks that others override now,
//! fully or partly. It is a calculation on 1 picture.

use crate::Picture;
use engine::Snapshot;
use engine_core::{Play, PlayId};
use rig::Patch;
use std::collections::BTreeSet;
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
    /// What each play gives and whether it has a channel, by slot.
    plays: Vec<Option<Given>>,
}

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
        last: Option<&Picture>,
    ) -> Self {
        let mut plays: Vec<&Play> = plays_of(snapshot).collect();
        let hand: Vec<u32> = snapshot.programmed().collect();
        if plays.is_empty() || plays.len() < 2 && hand.is_empty() {
            return Self::default();
        }
        let slots = plays.last().map_or(0, |play| play.play.slot() + 1);
        // each channel in order with the play that has it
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
                    && known(now).is_some_and(|known| known.has == has(now))
            };
            (plays.iter()).all(|now| before.next().is_some_and(|was| same(now, was)))
                && before.next().is_none()
        };
        if let Some(last) = last.filter(|last| last.covered.hand == hand && same_plays(last)) {
            let Self {
                stacks,
                ids,
                overridden,
                plays,
                ..
            } = &last.covered;
            return Self {
                stacks: stacks.clone(),
                ids: ids.clone(),
                hand,
                overridden: overridden.clone(),
                plays: plays.clone(),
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
        plays.sort_unstable_by_key(|play| play.order);
        // the plays with a channel that the programmer does not have
        let below_hand = {
            let below = owned
                .iter()
                .filter(|(at, _)| hand.binary_search(at).is_err());
            of_slots(&mut below.map(|(_, slot)| *slot))
        };
        let owner = |at: u32| {
            let place = owned.binary_search_by_key(&at, |(at, _)| *at).ok()?;
            let play = snapshot.performance().play_at(owned.get(place)?.1)?;
            (play.state.runs() && play.state.sounds()).then_some(play)
        };
        let mut overridden = Vec::new();
        let (mut stacks, mut ids) = (Vec::new(), Vec::new());
        for play in &plays {
            let slot = play.play.slot();
            let (Some(stack), Some(Some(Given { channels, .. }))) = (play.stack(), given.get(slot))
            else {
                continue;
            };
            let owners = channels.iter().filter_map(|at| owner(*at));
            if has(play) {
                let place = |of: &Play| (of.priority, of.order);
                let mut seen = BTreeSet::new();
                let by_hand = channels.iter().any(|at| hand.binary_search(at).is_ok());
                let by: Vec<Option<u16>> = (by_hand.then_some(None).into_iter())
                    .chain(
                        owners
                            .filter(|above| place(above) > place(play))
                            .filter_map(Play::stack)
                            .filter(|above| seen.insert(*above))
                            .map(Some),
                    )
                    .collect();
                if !by.is_empty() {
                    let all = below_hand.get(slot) != Some(&true);
                    overridden.push(OverriddenStack { stack, by, all });
                }
            } else {
                // the newest one of those that have its channels
                let above = owners
                    .filter(|above| above.order > play.order)
                    .max_by_key(|above| above.order);
                if let Some(under) = above.and_then(Play::stack) {
                    stacks.push(CoveredStack { stack, under });
                    ids.push(play.play);
                }
            }
        }
        Self {
            stacks,
            ids,
            hand,
            overridden,
            plays: given,
        }
    }
}
