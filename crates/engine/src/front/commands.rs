//! The commands that are edits of the show, until each client sends edits. The names of the fields are
//! those of the records in the crate `show`.

use ::show::{Deed, Edit, Fields, New, Ref, Show};
use engine_core::{Command, CueFx, Refusal};

/// The show of now, and the one that the client saw when it sent its command: there a command names a cue
/// by its place.
pub(super) struct Seen<'a> {
    pub(super) now: &'a Show,
    pub(super) saw: &'a Show,
}

impl Seen<'_> {
    /// The edits of `command`. `None` for a command that changes no record, or more than records.
    #[expect(
        clippy::wildcard_enum_match_arm,
        reason = "a table: each command that is not in it goes its own way in `Base`"
    )]
    pub(super) fn edits_of(&self, command: Command) -> Result<Option<Vec<Edit>>, Refusal> {
        let of_stack = |stack, to: Result<_, _>| set(Ref::stack(stack), to?);
        let of_cue = |stack, cue, to: Result<_, _>| set(self.cue(stack, cue)?, to?);
        let edit = match command {
            Command::SetPriorityLevel { stack, priority } => {
                of_stack(stack, Fields::one("priority", priority))
            }
            Command::SetFadeOut { stack, seconds } => {
                of_stack(stack, Fields::one("fade_out", seconds))
            }
            Command::SetSoloGroup { stack, group } => {
                of_stack(stack, Fields::one("solo_group", group))
            }
            Command::SetTiming { stack, timing } => of_stack(stack, Fields::one("timing", timing)),
            Command::SetChaseOrder { stack, order } => of_stack(stack, Fields::one("order", order)),
            Command::SetSpeed { stack, speed } => of_stack(stack, Fields::one("speed", speed)),
            Command::SetTimeUnit { stack, unit } => of_stack(stack, Fields::one("unit", unit)),
            Command::SetStackColour { stack, colour } => {
                of_stack(stack, Fields::one("colour", colour))
            }
            Command::SetName { stack, name } => of_stack(stack, Fields::one("name", name)),
            Command::RemoveStack { stack } => Ok(Edit::Remove(Ref::stack(stack).into())),
            Command::SetFadeIn {
                stack,
                cue,
                seconds,
            } => of_cue(stack, cue, Fields::one("fade_in", seconds)),
            Command::SetHold {
                stack,
                cue,
                seconds,
            } => of_cue(stack, cue, Fields::one("hold", seconds)),
            Command::SetNote { stack, cue, note } => of_cue(stack, cue, Fields::one("name", note)),
            Command::RemoveCue { stack, cue } => Ok(Edit::Remove(self.cue(stack, cue)?.into())),
            Command::AddCue { stack, cue } => {
                Ok(Edit::Do(Deed::Copy(self.cue(stack, cue)?.into())))
            }
            Command::MoveCue { stack, cue, to } => self.move_cue(stack, cue, to),
            Command::ReferCue { stack, to } => {
                Fields::one("stack", stack)?.and("refers", to).map(new_cue)
            }
            Command::AddFx { stack, cue, group } => self.change_fx(stack, cue, None, |fx| {
                fx.push(CueFx::added(group));
                Some(())
            }),
            Command::SetFx {
                stack,
                cue,
                at,
                change,
            } => self.change_fx(stack, cue, Some(at), |fx| {
                let fx = fx.get_mut(place(at)?)?;
                *fx = fx.with(change)?;
                Some(())
            }),
            Command::RemoveFx { stack, cue, at } => self.change_fx(stack, cue, Some(at), |fx| {
                let at = place(at).filter(|at| *at < fx.len())?;
                fx.remove(at);
                Some(())
            }),
            Command::MoveFx { stack, cue, at, to } => self.change_fx(stack, cue, Some(at), |fx| {
                let there = |number| place(number).filter(|at| *at < fx.len());
                let (at, to) = (there(at)?, there(to)?);
                let moved = fx.remove(at);
                fx.insert(to, moved);
                Some(())
            }),
            _ => return Ok(None),
        };
        Ok(Some(vec![edit?]))
    }

    /// The cue at the place `number` of the cue stack `stack`, as the client saw it: Cue 1 is 1.
    /// `NoSuchStack` when it saw no such cue, and when the cue stack is gone.
    pub(super) fn cue(&self, stack: u16, number: u16) -> Result<Ref, Refusal> {
        let cue = place(number).and_then(|at| self.saw.cues(stack).nth(at));
        let here = cue.filter(|_| self.now.stack(stack).is_some());
        here.map(|(id, _)| Ref::cue(id)).ok_or(Refusal::NoSuchStack)
    }

    /// The cue `cue` goes to the place `to` of the order that the client saw: before the cue that comes
    /// after it there.
    fn move_cue(&self, stack: u16, cue: u16, to: u16) -> Result<Edit, Refusal> {
        self.cue(stack, to)?;
        let next = to.saturating_add(u16::from(to >= cue));
        Ok(Edit::Order {
            of: self.cue(stack, cue)?.into(),
            before: self.cue(stack, next).ok().map(Into::into),
        })
    }

    /// The cue `cue` with the FX that `change` makes of its own. `Stale` when it makes none, when the cue
    /// refers to a cue stack, and when the FX at the place `at` can be another one than the client saw.
    fn change_fx(
        &self,
        stack: u16,
        cue: u16,
        at: Option<u16>,
        change: impl FnOnce(&mut Vec<CueFx>) -> Option<()>,
    ) -> Result<Edit, Refusal> {
        let of = self.cue(stack, cue)?;
        let record = self.now.cue(of.id).ok_or(Refusal::NotInShow)?;
        let light = &record.light;
        let saw = self.saw.cue(of.id).map_or(light, |saw| &saw.light);
        let same = |at| keeps_place(saw.fx(), light.fx(), at);
        if record.refers.is_some() || !at.and_then(place).is_none_or(same) {
            return Err(Refusal::Stale);
        }
        let mut fx = light.fx().to_vec();
        change(&mut fx).ok_or(Refusal::Stale)?;
        let light = light.with_fx(&fx).ok_or(Refusal::TooManyLayers)?;
        set(of, Fields::one("light", light)?)
    }
}

/// The place in a list of the number that a command has, which counts from 1.
fn place(number: u16) -> Option<usize> {
    usize::from(number).checked_sub(1)
}

fn set(of: Ref, to: Fields) -> Result<Edit, Refusal> {
    Ok(Edit::Set { of: of.into(), to })
}

/// A new cue with `fields`.
pub(super) const fn new_cue(fields: Fields) -> Edit {
    Edit::Put {
        new: 1,
        is: New::Cue(fields),
    }
}

/// Whether the thing at the place `at` of `was`, counted from 0, still has this place in `now`. One
/// thing with other values moved nothing. Between equal neighbours nothing says which one went, so
/// then the answer is no.
fn keeps_place<T: PartialEq>(was: &[T], now: &[T], at: usize) -> bool {
    let equal = |(was, now): &(&T, &T)| was == now;
    let head = was.iter().zip(now).take_while(equal).count();
    let rest = |list| <[T]>::iter(list).skip(head).rev();
    let tail = rest(was).zip(rest(now)).take_while(equal).count();
    let changed_end = was.len() - tail;
    if was.len() == now.len() && changed_end <= head + 1 {
        return true;
    }
    if at < head {
        // a list that only got longer at its end has `head == was.len()`
        let to_change = was.iter().skip(at).take(head + 1 - at);
        return head == was.len() || to_change.clone().any(|thing| was.get(at) != Some(thing));
    }
    was.len() == now.len() && at >= changed_end
}
