//! The hand over a take (RECORD-LIVE): the take that gives the light that the operator saw in a pass.
//! Only calculations.
//!
//! ```text
//! the pass --> the replay in Execute, over the runs of the take --> which actions of the take stay --> the take with the pass over it
//! ```
//!
//! In a pass the hand is above the take. A cue stack that it starts is in Execute, and its values are
//! in the programmer, until it lets them go. So an action of the take on the same thing goes. One on
//! another thing stays, and the action of the hand says how far it goes [over](Action::over) it.

use crate::replay::{Below, Stacks, TakeRun};
use crate::song_show::millis;
use crate::take::{Action, Did, Pass, Take, Thing, ms, place_of};
use alloc::vec::Vec;
use engine_core::Property;

impl Take {
    /// This take with `pass` over it, with the cue stacks of today.
    pub(crate) fn with(&self, pass: &Pass, stacks: &impl Stacks) -> Self {
        let hand = Hand::new(self, pass, stacks);
        let mut actions: Vec<Action> = (self.actions.iter())
            .filter_map(|old| hand.leaves(old))
            .collect();
        let new = hand.over(&actions);
        actions.extend(new);
        actions.sort_by_key(|action| action.at);
        Self {
            name: self.name,
            things: hand.did.things,
            actions,
        }
    }
}

/// What the hand did in a pass over a take.
struct Hand {
    /// Its actions, and the things of the take with those of the hand.
    did: Take,
    /// The song time in ms up to which the hand has the thing of each of its actions.
    until: Vec<u32>,
    /// The times in which Execute has a cue stack on.
    execute: Vec<TakeRun>,
    /// The times in which the take has a cue stack on.
    below: Vec<Below>,
}

impl Hand {
    fn new(take: &Take, pass: &Pass, stacks: &impl Stacks) -> Self {
        let mut did = Take {
            things: take.things.clone(),
            ..Take::default()
        };
        for (thing, action) in pass.actions() {
            let thing = place_of(&mut did.things, thing);
            did.actions.push(Action { thing, ..action });
        }
        let below = take.runs(stacks).iter().map(Below::from).collect();
        let (execute, below) = did.runs_over(stacks, below);
        let until = (0..did.actions.len())
            .map(|place| until(&did, &execute, place).unwrap_or(u32::MAX))
            .map(|until| until.min(pass.ends()))
            .collect();
        Self {
            did,
            until,
            execute,
            below,
        }
    }

    /// Each action with the time up to which the hand has its thing.
    fn spans(&self) -> impl Iterator<Item = (&Action, u32)> {
        (self.did.actions.iter()).zip(self.until.iter().copied())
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
        let changes = matches!(old.did, Did::Line(_) | Did::Go { .. } | Did::Back { .. });
        let look = self.did.thing(old).and_then(Thing::look);
        changes && (self.below.iter()).any(|run| Some(run.look) == look && run.stopped_at(old.at()))
    }

    /// The actions of the hand, each with how far it goes over the actions `kept` of the take. A
    /// Release or a value of the hand goes as far as the values that the hand had before it.
    fn over(&self, kept: &[Action]) -> Vec<Action> {
        let reaches: Vec<_> = kept.iter().map(|old| (old, self.reach(old))).collect();
        let mut held = 0;
        self.spans()
            .map(|(hand, until)| {
                let kind = self.kind(hand);
                let below = (reaches.iter())
                    .filter(|(old, _)| old.at <= until && self.goes_over(hand, kind, old))
                    .map(|(_, (comes, over))| (*comes).min(until).max(*over));
                let mut far = below.max().unwrap_or(0);
                if let Kind::Held(_) = kind {
                    if held >= hand.at {
                        far = far.max(held);
                    }
                    held = held.max(far);
                }
                Action {
                    over: far.checked_sub(hand.at).filter(|over| *over > 0),
                    ..hand.clone()
                }
            })
            .collect()
    }

    /// What the action `hand` of the hand can be over.
    fn kind(&self, hand: &Action) -> Kind {
        let thing = self.did.thing(hand);
        let starts = |run: &TakeRun| {
            Some(run.run.look) == thing.and_then(Thing::look) && hand.during(run.on)
        };
        if hand.did == Did::ReleaseAll {
            Kind::All
        } else if let Some((property, _)) = thing.and_then(Thing::held) {
            Kind::Held(property)
        } else if self.execute.iter().any(starts) {
            Kind::Stack
        } else {
            Kind::Other
        }
    }

    /// Whether `old` can change what `hand` has on, or what `hand` stops can stay on by `old`.
    fn goes_over(&self, hand: &Action, kind: Kind, old: &Action) -> bool {
        let all = old.did == Did::ReleaseAll;
        let thing = self.did.thing(old);
        match kind {
            Kind::All => true,
            Kind::Stack => all || thing.and_then(Thing::look).is_some() && hand.thing != old.thing,
            Kind::Held(property) => {
                let same = |other: Option<Property>| {
                    property.is_none() || other.is_none() || property == other
                };
                all || (thing.and_then(Thing::held)).is_some_and(|(other, _)| same(other))
            }
            Kind::Other => false,
        }
    }

    /// The song time in ms up to which `old` comes above what was on before it, and the one up to which
    /// an earlier pass had it over the take: the hand goes over this too. 0 for none.
    fn reach(&self, old: &Action) -> (u32, u32) {
        let look = self.did.thing(old).and_then(Thing::look);
        let comes = match old.did {
            Did::Off { .. } | Did::Back { .. } => 0,
            Did::On(_) | Did::Held { .. } | Did::Line(_) => (self.below.iter())
                .filter(|run| Some(run.look) == look && old.during(run.on))
                .map(|run| millis(run.start))
                .max()
                .unwrap_or(0),
            Did::Values(_)
            | Did::Go { .. }
            | Did::Apply { .. }
            | Did::Release
            | Did::ReleaseAll => old.end(),
        };
        let over = |over| old.at.saturating_add(over).saturating_add(1);
        (comes, old.over.map_or(0, over))
    }
}

/// What an action of the hand has over the take.
#[derive(Clone, Copy)]
enum Kind {
    /// A cue stack in Execute.
    Stack,
    /// This property of some lights in the programmer, or each one.
    Held(Option<Property>),
    /// Release all: it is over each cue stack and each value.
    All,
    /// Nothing: the take gets a master back with its next action on it.
    Other,
}

/// Whether the action `hand` of the hand is on the thing of `old`: the colour of some lights is one
/// thing here, by a palette and by a value, and so is each other property. After Release all the take
/// gives no light, so it takes each thing.
fn takes_all(did: &Take, hand: &Action, old: &Action) -> bool {
    let sets = |action| did.thing(action).and_then(Thing::sets);
    let of = sets(old);
    hand.did == Did::ReleaseAll || hand.thing == old.thing || of.is_some() && sets(hand) == of
}

/// The song time in ms up to which the hand has the thing of the action `place` of `did`: `None` for
/// up to the end of the pass. `execute` are the times in which Execute has a cue stack on.
fn until(did: &Take, execute: &[TakeRun], place: usize) -> Option<u32> {
    let action = did.actions.get(place)?;
    match (&action.did, did.thing(action)?) {
        (Did::ReleaseAll, _) => None,
        (Did::Apply { .. } | Did::Values(_), thing) => {
            let mut later = did.actions.iter().skip(place + 1);
            let gone = later.find(|other| {
                let by = did.thing(other).filter(|_| other.did == Did::Release);
                other.did == Did::ReleaseAll || by.is_some_and(|by| lets_go(by, thing))
            });
            Some(gone?.at)
        }
        (_, thing) => {
            let runs = execute
                .iter()
                .filter(|run| Some(run.run.look) == thing.look() && run.on <= ms(action.end()));
            let stops = runs.map(|run| millis(run.run.stops())).max();
            stops.max(Some(action.end()))
        }
    }
}

/// Whether a Release of `by` lets each value of `thing` go.
fn lets_go(by: &Thing, thing: &Thing) -> bool {
    let (Some((property, target)), Some((of, lights))) = (by.held(), thing.held()) else {
        return false;
    };
    property.is_none_or(|_| property == of) && target.is_none_or(|_| target == lights)
}
