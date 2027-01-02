//! The hand over a take (RECORD-LIVE): the take that gives the light that the operator saw in a pass.
//! Only calculations.
//!
//! ```text
//! the pass --> the replay in Execute, over the runs of the take --> which actions of the take stay --> the take with the pass over it
//! ```
//!
//! In a pass the hand is above the take. A cue stack that it starts is in Execute, and its values are
//! in the programmer, until it lets them go. So an action of the take on the same thing goes. One on
//! another thing stays, and what the hand has on goes [over](Action::over) it up to one time, which is
//! the same for each action of the pass. After it, this is a part of the passes below that end later.

use crate::replay::{Below, Stacks, TakeRun};
use crate::song_show::millis;
use crate::take::{Action, Did, Pass, Take, Thing, ms};
use alloc::collections::BTreeSet;
use alloc::vec::Vec;

impl Take {
    /// This take with `pass` over it, with the cue stacks of today. The take was `first` before the
    /// recording.
    pub(crate) fn with(&self, first: &Self, pass: &Pass, stacks: &impl Stacks) -> Self {
        let (hand, back) = pass.over_take((first, self), stacks);
        let hand = Hand::new(self, hand, pass.ends(), stacks);
        let mut actions: Vec<Action> = (self.actions.iter())
            .filter_map(|old| hand.leaves(old))
            .collect();
        actions.extend(back);
        let new = hand.over(&actions, pass.ends());
        actions.extend(new);
        actions.sort_by_key(|action| action.at);
        Self {
            name: self.name,
            things: hand.did.things,
            actions,
            recorded: self.recorded,
        }
    }
}

/// What the hand did in a pass over a take.
struct Hand {
    /// Its actions, and the things of the take with those of the hand.
    did: Take,
    /// The song time in ms up to which each of its actions hides its thing of the take ([`hides`]).
    until: Vec<Option<u32>>,
    /// The times in which Execute has a cue stack on.
    execute: Vec<TakeRun>,
    /// The times in which the take has a cue stack on.
    below: Vec<Below>,
}

impl Hand {
    /// The hand did `did` in a pass that ends at `ends`.
    fn new(take: &Take, did: Take, ends: u32, stacks: &impl Stacks) -> Self {
        let below = take.runs(stacks).iter().map(Below::from).collect();
        let (execute, below) = did.runs_over(stacks, below);
        let until = (0..did.actions.len())
            .map(|place| hides(&did, &execute, (place, ends)))
            .collect();
        Self {
            did,
            until,
            execute,
            below,
        }
    }

    /// Each action that hides its thing of the take, with the time up to which it does.
    fn spans(&self) -> impl Iterator<Item = (&Action, u32)> {
        (self.did.actions.iter())
            .zip(&self.until)
            .filter_map(|(hand, until)| Some((hand, (*until)?)))
    }

    /// What the hand leaves of the action `old` of the take.
    fn leaves(&self, old: &Action) -> Option<Action> {
        let same = || {
            self.spans()
                .filter(|(hand, _)| takes_all(&self.did, hand, old))
        };
        let has = |(hand, until): (&Action, u32)| hand.at <= old.at && old.at <= until;
        if same().any(has) || self.stopped(old) {
            return None;
        }
        let next = same().map(|(hand, _)| hand.at).filter(|at| *at > old.at);
        Some(match next.min() {
            Some(at) => old.clone().cut(at),
            None => old.clone(),
        })
    }

    /// Whether `old` only changes a cue stack that the hand stopped before it: this stays off up to
    /// its next start in the take.
    fn stopped(&self, old: &Action) -> bool {
        let changes = matches!(
            old.did,
            Did::Line(_) | Did::Go { .. } | Did::Back { .. } | Did::GoTo { .. }
        );
        let stack = self.did.thing(old).and_then(Thing::stack);
        changes
            && (self.below.iter()).any(|run| Some(run.stack) == stack && run.stopped_at(old.at()))
    }

    /// The actions of the hand in a pass that ends at `ends`, over the actions `kept` of the take. Each
    /// goes over them up to the same time: the end of the pass, or the next ms that is not the end of an
    /// earlier pass there. Then each is a part of the earlier passes there that end later.
    fn over(&self, kept: &[Action], ends: u32) -> Vec<Action> {
        let below = || kept.iter().filter(|old| old.at < ends);
        let earlier: BTreeSet<u32> = below().flat_map(Action::ends_over).collect();
        let end = (ends..=u32::MAX).find(|end| !earlier.contains(end));
        let end = end.filter(|_| below().next().is_some());
        let later = || {
            end.into_iter()
                .flat_map(|end| earlier.range(end..).copied())
        };
        (self.did.actions.iter())
            .map(|hand| {
                let goes = self.goes_over(hand);
                let ends = end.into_iter().chain(later()).filter(|_| goes);
                hand.clone().with_over(ends)
            })
            .collect()
    }

    /// Whether the action `hand` of the hand has something over the take: a cue stack that it starts in
    /// Execute, the programmer, or Release all. The take gets a master back with its next action on it.
    fn goes_over(&self, hand: &Action) -> bool {
        let thing = self.did.thing(hand);
        let starts = |run: &TakeRun| {
            Some(run.run.stack) == thing.and_then(Thing::stack) && hand.during(run.on)
        };
        hand.did == Did::ReleaseAll
            || thing.and_then(Thing::held).is_some()
            || self.execute.iter().any(starts)
    }
}

/// Whether the action `hand` of the hand is on the thing of `old`: the colour of some lights is one
/// thing here, by a palette and by a value, and so is each other property. After Release all the take
/// gives no light, so it takes each thing.
fn takes_all(did: &Take, hand: &Action, old: &Action) -> bool {
    let sets = |action| did.thing(action).and_then(Thing::sets);
    let of = sets(old);
    hand.did == Did::ReleaseAll || hand.thing == old.thing || of.is_some() && sets(hand) == of
}

/// The song time in ms up to which the action `place` of `did` hides its thing of the take, in a pass
/// that ends at `ends`. `None` when the take can show there before the hand lets all of the thing go.
/// `execute` are the times in which Execute has a cue stack on.
fn hides(did: &Take, execute: &[TakeRun], (place, ends): (usize, u32)) -> Option<u32> {
    let action = did.actions.get(place)?;
    let until = match (&action.did, did.thing(action)?) {
        (Did::ReleaseAll, _) => ends,
        (Did::Apply { .. } | Did::Values(_), thing) => {
            let mut later = did.actions.iter().skip(place + 1);
            match later.find_map(|other| Some((lets_go(did, other, thing)?, other.at))) {
                Some((Goes::Part, _)) => return None,
                Some((Goes::All, at)) => at,
                None => ends,
            }
        }
        (_, thing) => {
            let runs = execute
                .iter()
                .filter(|run| Some(run.run.stack) == thing.stack() && run.on <= ms(action.end()));
            let stops = runs.map(|run| millis(run.run.stops())).max();
            stops.unwrap_or(0).max(action.end())
        }
    };
    Some(until.min(ends))
}

impl Take {
    /// The Release `by` lets go of `held`, and gives whether it takes only a part of one.
    pub(crate) fn release(&self, held: &mut Vec<&Action>, by: &Action) -> bool {
        let goes = |of: &Action| lets_go(self, by, self.thing(of)?);
        held.retain(|of| !matches!(goes(of), Some(Goes::All)));
        held.iter().any(|of| goes(of).is_some())
    }

    /// Whether the action `by` stops all of what the action `of` did.
    pub(crate) fn stops(&self, by: &Action, of: &Action) -> bool {
        let is_stop = |did: &Did| matches!(did, Did::Off { .. } | Did::Release | Did::ReleaseAll);
        let Some(thing) = self.thing(of).filter(|_| !is_stop(&of.did)) else {
            return false;
        };
        if matches!(by.did, Did::Off { .. }) {
            by.thing == of.thing
        } else {
            !thing.is_master() && matches!(lets_go(self, by, thing), Some(Goes::All))
        }
    }
}

/// What a Release lets go of the values of a thing.
enum Goes {
    All,
    /// It is on other lights than the values, and these can be a part of them, or it is of the colour
    /// alone, and a palette also gives parts of it.
    Part,
}

/// What the action `by` of `did` lets go of the values of `thing`, if it is a Release of them.
fn lets_go(did: &Take, by: &Action, thing: &Thing) -> Option<Goes> {
    if by.did == Did::ReleaseAll {
        return Some(Goes::All);
    }
    let release = did.thing(by).filter(|_| by.did == Did::Release)?;
    let ((property, target), (of, lights)) = (release.held()?, thing.held()?);
    property.is_none_or(|_| property == of).then(|| {
        let parts = property.is_some() && matches!(thing, Thing::Palette { .. });
        if !parts && target.is_none_or(|_| target == lights) {
            Goes::All
        } else {
            Goes::Part
        }
    })
}
