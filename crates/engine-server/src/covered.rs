//! The cue stacks that play and give no channel, because newer ones have all of their channels. Such a cue
//! stack waits: its light comes back when the ones above it stop. And the cue stacks that others override now,
//! fully or partly. It is a calculation on 1 picture.

use engine::Snapshot;
use engine_core::{ActiveCues, Play, PlayId};
use rig::Patch;
use std::collections::{BTreeMap, BTreeSet};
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
        // each channel in order with the play that has it
        let owned: Vec<(u32, usize)> = snapshot.played().collect();
        let with_channels: BTreeSet<usize> = owned.iter().map(|(_, slot)| *slot).collect();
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
        let by_slot: BTreeMap<usize, &Play> =
            plays.iter().map(|play| (play.play.slot(), play)).collect();
        // the plays with a channel that the programmer does not have
        let below_hand: BTreeSet<usize> = (owned.iter())
            .filter(|(at, _)| hand.binary_search(at).is_err())
            .map(|(_, slot)| *slot)
            .collect();
        let owner = |at: u32| {
            let place = owned.binary_search_by_key(&at, |(at, _)| *at).ok()?;
            by_slot.get(&owned.get(place)?.1).copied()
        };
        let mut overridden = Vec::new();
        let (mut stacks, mut ids) = (Vec::new(), Vec::new());
        for play in &plays {
            let (Some(stack), Some(since)) = (play.stack(), snapshot.moment(play)) else {
                continue;
            };
            let Ok(plan) = show.plan(stack) else {
                continue;
            };
            let given = plan.given((play.active, since), patch);
            let owners = given.iter().filter_map(|at| owner(*at));
            if has(play) {
                let place = |of: &Play| (of.priority, of.order);
                let mut seen = BTreeSet::new();
                let by_hand = given.iter().any(|at| hand.binary_search(at).is_ok());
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
                    let all = !below_hand.contains(&play.play.slot());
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
            plays: now,
            stacks,
            ids,
            hand,
            overridden,
        }
    }
}
