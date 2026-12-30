//! The cue stacks that play and give no channel, because newer ones have all of their channels. Such a cue
//! stack waits: its light comes back when the ones above it stop. And the cue stacks that others override now,
//! fully or partly. It is a calculation on 1 picture.

use engine::Snapshot;
use engine_core::{ActiveCues, Play, PlayId};
use rig::Patch;
use std::collections::BTreeSet;
use wire::{CoveredStack, OverriddenStack};

/// What decides which cue stacks wait: each play in the order of the starts, with its cue, its level and
/// whether it has a channel.
type Plays = Vec<(u64, ActiveCues, u8, bool)>;

#[derive(Default)]
pub(super) struct Covered {
    plays: Plays,
    pub stacks: Vec<CoveredStack>,
    /// The plays of `stacks`.
    pub ids: Vec<PlayId>,
    /// The channels that the programmer has.
    hand: Vec<u32>,
    pub overridden: Vec<OverriddenStack>,
}

impl Covered {
    /// `last` is the answer of the picture before, for the same show and the same patch. It counts again when
    /// the plays are the same.
    pub(super) fn of(
        snapshot: &Snapshot,
        (show, patch): (&cue_stacks::Show, &Patch),
        last: Option<&Self>,
    ) -> Self {
        let mut plays: Vec<Play> = (snapshot.active_plays())
            .filter(|play| play.state.runs() && play.state.sounds())
            .collect();
        let hand: Vec<u32> = snapshot.programmed().collect();
        if plays.is_empty() || plays.len() < 2 && hand.is_empty() {
            return Self::default();
        }
        plays.sort_unstable_by_key(|play| play.order);
        let with_channels: BTreeSet<usize> = snapshot.played().map(|(_, slot)| slot).collect();
        let has = |play: &Play| with_channels.contains(&play.play.slot());
        let now: Plays = (plays.iter())
            .map(|play| (play.order, play.active, play.level, has(play)))
            .collect();
        if let Some(last) = last.filter(|last| last.plays == now && last.hand == hand) {
            return Self {
                plays: now,
                stacks: last.stacks.clone(),
                ids: last.ids.clone(),
                hand,
                overridden: last.overridden.clone(),
            };
        }
        let overridden = (plays.iter().filter(|play| has(play)))
            .filter_map(|play| {
                let stack = play.stack()?;
                let plan = show.plan(stack).ok()?;
                let moment = (play.active, snapshot.moment(play)?);
                let gives = |at: u32| {
                    (plan.gives(moment, (patch, at)))
                        .is_some_and(|gives| gives.word.is_some() || !gives.fx.is_empty())
                };
                let mut by: Vec<Option<u16>> = Vec::new();
                if hand.iter().any(|&at| gives(at)) {
                    by.push(None);
                }
                let mut all = true;
                for (at, slot) in snapshot.played() {
                    if slot == play.play.slot() {
                        all = all && hand.binary_search(&at).is_ok();
                        continue;
                    }
                    let above = plays.iter().find(|play| play.play.slot() == slot);
                    let above = above.filter(|above| {
                        (above.priority, above.order) > (play.priority, play.order)
                    });
                    let Some(above) = above.and_then(Play::stack) else {
                        continue;
                    };
                    if !by.contains(&Some(above)) && gives(at) {
                        by.push(Some(above));
                    }
                }
                (!by.is_empty()).then_some(OverriddenStack { stack, by, all })
            })
            .collect();
        let (stacks, ids) = (plays.iter().filter(|play| !has(play)))
            .filter_map(|play| {
                let stack = play.stack()?;
                let plan = show.plan(stack).ok()?;
                let moment = (play.active, snapshot.moment(play)?);
                let gives = |at: u32| {
                    (plan.gives(moment, (patch, at)))
                        .is_some_and(|gives| gives.word.is_some() || !gives.fx.is_empty())
                };
                // the newest one of those that have its channels
                let above = (snapshot.played())
                    .filter(|&(at, _)| gives(at))
                    .filter_map(|(_, slot)| plays.iter().find(|play| play.play.slot() == slot))
                    .filter(|above| above.order > play.order)
                    .max_by_key(|above| above.order)?;
                let under = above.stack()?;
                Some((CoveredStack { stack, under }, play.play))
            })
            .unzip();
        Self {
            plays: now,
            stacks,
            ids,
            hand,
            overridden,
        }
    }
}
