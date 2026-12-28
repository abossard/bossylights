//! The edits of a take (RECORD-LIVE): each gives another take. Only calculations.

use crate::line::Line;
use crate::take::{Action, Did, Take, Thing};
use engine_core::{ActionRuns, TakeEdit, Text};

impl Take {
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
            TakeEdit::Point {
                action,
                point,
                ms,
                level,
            } => take.line(action, |line| line.with_point(point.into(), (ms, level)))?,
            TakeEdit::AddPoint { action, ms } => {
                take.line(action, |line| line.with_new_point(ms))?;
            }
            TakeEdit::RemovePoint { action, point } => {
                take.line(action, |line| line.without_point(point.into()))?;
            }
            TakeEdit::Give { thing, stack } => take.give(thing, stack, name(stack)?)?,
        }
        Some(take)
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
