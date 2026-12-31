//! The edits of a take (RECORD-LIVE): each gives another take. Only calculations.

use crate::line::Line;
use crate::take::{Action, Did, Take, Thing};
use core::ops::RangeInclusive;
use engine_core::{ActionRuns, TakeEdit, Text};
use show::{Act, Did as Step, Part};

impl Take {
    /// What `edit` does with this take, for its step of Undo.
    pub(crate) fn step_of(&self, edit: &TakeEdit) -> Step {
        let (act, first, count) = match edit {
            TakeEdit::Move { actions, .. } => (Act::Move, first_of(actions), count_of(actions)),
            TakeEdit::Delete { actions } => (Act::Remove, first_of(actions), count_of(actions)),
            TakeEdit::Length { action, .. }
            | TakeEdit::Start { action, .. }
            | TakeEdit::Off { action, .. }
            | TakeEdit::MovePoints { action, .. }
            | TakeEdit::AddPoint { action, .. }
            | TakeEdit::RemovePoints { action, .. } => (Act::Change, *action, 1),
            TakeEdit::Give { .. } => (Act::Change, u16::MAX, 1),
        };
        let name = self.name_of(first);
        Step {
            count,
            ..Step::one(act, Part::Action, name.as_str())
        }
    }

    /// This take after `edit`. `name` gives the name of a cue stack of the show. `None` when the
    /// take does not have what `edit` names, or cannot take it.
    pub(crate) fn edited(
        &self,
        edit: TakeEdit,
        name: impl Fn(u16) -> Option<Text>,
    ) -> Option<Self> {
        let mut take = self.clone();
        match edit {
            TakeEdit::Move { actions, by } => {
                take.has(&actions)?;
                for (place, action) in take.actions.iter_mut().enumerate() {
                    if actions.has(place) {
                        let at = action.at.checked_add_signed(by)?;
                        // the end of its pass stays
                        let moved = Action {
                            at,
                            ..action.clone()
                        };
                        *action = moved.with_over(action.ends_over());
                    }
                }
                take.actions.sort_by_key(|action| action.at);
            }
            TakeEdit::Delete { actions } => {
                take.has(&actions)?;
                let mut places = 0..;
                (take.actions).retain(|_| places.next().is_some_and(|place| !actions.has(place)));
            }
            TakeEdit::Length { action, length } => {
                let Did::Held { length: of, .. } = &mut take.action(action)?.did else {
                    return None;
                };
                *of = Some(length).filter(|length| *length > 0)?;
            }
            TakeEdit::Start { action, at } => {
                let pressed = take.action(action)?;
                let ends = pressed.ends_over();
                let mut later = Action {
                    at,
                    ..pressed.clone()
                }
                .with_over(ends);
                let Did::Held { length, .. } = &mut later.did else {
                    return None;
                };
                let end = pressed.at.saturating_add(*length);
                *length = end.checked_sub(at).filter(|length| *length > 0)?;
                *pressed = later;
                take.actions.sort_by_key(|action| action.at);
            }
            TakeEdit::Off { action, at } => {
                let on = (take.action(action)?).clone();
                if !matches!(on.did, Did::On(_)) || at <= on.at {
                    return None;
                }
                let ends = on.ends_over();
                let off = Action {
                    at,
                    did: Did::Off { at_once: false },
                    ..on.clone()
                };
                take.actions.push(off.with_over(ends));
                take.actions.sort_by_key(|action| action.at);
            }
            TakeEdit::MovePoints {
                action,
                first,
                last,
                by,
                up,
            } => take.line(action, |line| line.with_moved(places(first, last), by, up))?,
            TakeEdit::AddPoint { action, ms } => {
                take.line(action, |line| line.with_new_point(ms))?;
            }
            TakeEdit::RemovePoints {
                action,
                first,
                last,
            } => {
                take.line(action, |line| line.without_points(places(first, last)))?;
            }
            TakeEdit::Give { thing, stack } => take.give(thing, stack, name(stack)?)?,
        }
        Some(take)
    }

    /// The name of the thing of the action `action`.
    fn name_of(&self, action: u16) -> Text {
        let action = self.actions.get(usize::from(action));
        let thing = action.and_then(|action| self.things.get(usize::from(action.thing)));
        match thing {
            Some(
                Thing::Stack { name, .. } | Thing::Palette { name, .. } | Thing::GroupMaster(name),
            ) => *name,
            Some(Thing::GrandMaster) => Text::new("Grand Master").unwrap_or_default(),
            Some(Thing::Blackout) => Text::new("Blackout").unwrap_or_default(),
            _ => Text::default(),
        }
    }

    /// Whether the take has each of `actions`: `None` when it does not.
    fn has(&self, actions: &ActionRuns) -> Option<()> {
        let runs = actions.as_slice();
        let has = |(_, last): &(u16, u16)| usize::from(*last) < self.actions.len();
        (!runs.is_empty() && runs.iter().all(has)).then_some(())
    }

    fn action(&mut self, place: u16) -> Option<&mut Action> {
        self.actions.get_mut(usize::from(place))
    }

    /// The action `place`, whose line is as `change` gives it.
    fn line(&mut self, place: u16, change: impl FnOnce(&Line) -> Option<Line>) -> Option<()> {
        let Did::Line(line) = &mut self.action(place)?.did else {
            return None;
        };
        *line = change(line)?;
        Some(())
    }

    /// The actions of `thing`, a cue stack that is not in the show, are for the cue stack `stack` with
    /// the name `name`: a take has each thing one time.
    fn give(&mut self, thing: u16, stack: u16, name: Text) -> Option<()> {
        let given = Thing::Stack {
            stack: Some(stack),
            name,
        };
        let same = self
            .things
            .iter()
            .position(|other| other.stack() == Some(stack));
        let gone = (self.things.get_mut(usize::from(thing)))
            .filter(|gone| matches!(gone, Thing::Stack { stack: None, .. }))?;
        let Some(same) = same.and_then(|same| u16::try_from(same).ok()) else {
            *gone = given;
            return Some(());
        };
        for action in self
            .actions
            .iter_mut()
            .filter(|action| action.thing == thing)
        {
            action.thing = same;
        }
        Some(())
    }
}

fn places(first: u16, last: u16) -> RangeInclusive<usize> {
    first.into()..=last.into()
}

fn first_of(actions: &ActionRuns) -> u16 {
    actions
        .as_slice()
        .first()
        .map_or(u16::MAX, |(first, _)| *first)
}

fn count_of(actions: &ActionRuns) -> usize {
    let count = |(first, last): &(u16, u16)| usize::from(last.saturating_sub(*first)) + 1;
    actions.as_slice().iter().map(count).sum()
}
