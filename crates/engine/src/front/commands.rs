//! The commands that are edits of the show, until each client sends edits. The names of the fields are
//! those of the records in the crate `show`.

use ::show::{Cell, Deed, Edit, Fields, Kind, New, Next, Ref, Show};
use engine_core::{CellControl, Command, CueFx, OutputNumber, Refusal, StackTiming, Text};

/// The show of now, and the one that the client saw when it sent its command: there a command names a cue
/// by its place.
pub(super) struct Seen<'a> {
    pub(super) now: &'a Show,
    pub(super) saw: &'a Show,
}

impl Seen<'_> {
    fn output(&self, number: OutputNumber) -> Option<Ref> {
        let mut outputs = self.now.outputs();
        let (id, _) = outputs.find(|(_, output)| output.number == number)?;
        Some(Ref::new(Kind::Output, id))
    }

    /// The edits of `command`. `None` for a command that changes no record, or more than records.
    #[expect(
        clippy::wildcard_enum_match_arm,
        reason = "a table: each command that is not in it goes its own way in `Base`"
    )]
    pub(super) fn edits_of(&self, command: Command) -> Result<Option<Vec<Edit>>, Refusal> {
        let of_stack = |stack, to: Result<_, _>| set(Ref::stack(stack), to?);
        let of_cue = |stack, cue, to: Result<_, _>| set(self.cue(stack, cue)?, to?);
        let edit = match command {
            Command::SetOutput {
                output,
                kind,
                universes,
                rate,
            } => {
                let to = Fields::one("device", kind)?
                    .and("universes", universes)?
                    .and("rate", rate)?;
                match self.output(output) {
                    Some(of) => set(of, to),
                    None => to.and("number", output).map(new_output),
                }
            }
            Command::AddOutput { kind, universes } => Fields::one("device", kind)?
                .and("universes", universes)
                .map(new_output),
            // an output that a test brought is not in the show
            Command::RemoveOutput { output } => match self.output(output) {
                Some(of) => Ok(Edit::Remove(of.into())),
                None => return Ok(None),
            },
            Command::SetPriorityLevel { stack, priority } => {
                of_stack(stack, Fields::one("priority", priority))
            }
            Command::SetFadeOut { stack, seconds } => {
                of_stack(stack, Fields::one("fade_out", seconds))
            }
            Command::SetSoloGroup { stack, group } => {
                of_stack(stack, Fields::one("solo_group", group))
            }
            Command::SetTiming { stack, timing } => {
                let next = match timing {
                    StackTiming::Chase => Next::Hold,
                    StackTiming::Cue => Next::Go,
                };
                self.now.stack(stack).ok_or(Refusal::NoSuchStack)?;
                let cues = self.now.cues(stack);
                let edits = cues.map(|(id, _)| set(Ref::cue(id), Fields::one("next", next)?));
                return edits.collect::<Result<_, _>>().map(Some);
            }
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
            Command::MoveButton { stack, page, cell } => {
                let to = Fields::one("page", self.page(page)?)?.and("cell", cell)?;
                match self.now.first_cell(stack) {
                    Some((id, _)) => set(Ref::new(Kind::Cell, id), to),
                    None => to.and("stack", stack).map(new_cell),
                }
            }
            Command::SetButtonSize {
                stack,
                columns,
                rows,
            } => {
                let was = self.first_cell(stack)?.1;
                let to = Fields::one("columns", columns.unwrap_or(was.columns))?;
                self.set_button(stack, to.and("rows", rows.unwrap_or(was.rows)))
            }
            Command::SetButtonPress { stack, press } => {
                self.set_button(stack, Fields::one("press", press))
            }
            Command::SetHeldPress { stack, held } => {
                self.set_button(stack, Fields::one("held", held))
            }
            Command::SetPlayback { stack, playback } => {
                self.set_button(stack, Fields::one("playback", playback))
            }
            Command::SetButtonStart { stack, start } => {
                self.set_button(stack, Fields::one("start", start))
            }
            Command::AddPage => Ok(Edit::Put {
                new: 1,
                is: New::Page(Fields::default()),
            }),
            Command::SetPageName { page, name } => set(
                Ref::new(Kind::Page, self.page(page)?),
                Fields::one("name", name)?,
            ),
            Command::SetPageSize {
                page,
                columns,
                rows,
            } => {
                let to = Fields::one("columns", columns)?.and("rows", rows)?;
                set(Ref::new(Kind::Page, self.page(page)?), to)
            }
            Command::RemovePage { page } => {
                Ok(Edit::Remove(Ref::new(Kind::Page, self.page(page)?).into()))
            }
            // here each control is on 1 place, so it leaves the one that it has
            Command::PutControl {
                page,
                cell,
                control,
            } => {
                let to = Fields::one("page", self.page(page)?)?.and("cell", cell)?;
                let mut cells = self.now.cells();
                match cells.find(|(_, cell)| cell.control == Some(control)) {
                    Some((id, _)) => set(Ref::new(Kind::Cell, id), to),
                    None => to.and("control", control).map(new_cell),
                }
            }
            Command::RemoveControl { page, cell } => {
                let page = self.page(page)?;
                let is_it = |(_, at): &(u32, &Cell)| {
                    (at.page, at.cell) == (page, cell) && at.control.is_some()
                };
                let Some((id, _)) = self.now.cells().find(is_it) else {
                    return Ok(Some(Vec::new()));
                };
                Ok(Edit::Remove(Ref::new(Kind::Cell, id).into()))
            }
            _ => return Ok(None),
        };
        Ok(Some(vec![edit?]))
    }

    /// The id of the page with the number `number`, as the client saw it.
    pub(super) fn page(&self, number: u16) -> Result<u32, Refusal> {
        self.saw.page_id(number)
    }

    /// The button that a command means which names only its cue stack.
    fn first_cell(&self, stack: u16) -> Result<(u32, &Cell), Refusal> {
        self.now.first_cell(stack).ok_or(Refusal::NoSuchStack)
    }

    fn set_button(&self, stack: u16, to: Result<Fields, Refusal>) -> Result<Edit, Refusal> {
        set(Ref::new(Kind::Cell, self.first_cell(stack)?.0), to?)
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
        let light = engine_core::Cue::clone(light).with_fx(fx);
        set(
            of,
            Fields::one("light", light)?.and("values", record.values.clone())?,
        )
    }
}

/// The place in a list of the number that a command has, which counts from 1.
fn place(number: u16) -> Option<usize> {
    usize::from(number).checked_sub(1)
}

fn set(of: Ref, to: Fields) -> Result<Edit, Refusal> {
    Ok(Edit::Set { of: of.into(), to })
}

/// Whether `edit` changes only the FX of the programmer.
pub(super) fn is_of_programmer(edit: &Edit) -> bool {
    matches!(edit, Edit::Do(Deed::Give { to: of, .. } | Deed::TakeFxOut { from: of, .. }) if of.kind == Kind::Hand)
}

/// The group whose group master `edit` puts on a cell of a page.
pub(super) fn master_of(edit: &Edit) -> Option<Text> {
    let fields = if let Edit::Put {
        is: New::Cell(fields),
        ..
    } = edit
    {
        fields
    } else if let Edit::Set { of, to } = edit
        && of.kind == Kind::Cell
    {
        to
    } else {
        return None;
    };
    if let Some(CellControl::GroupMaster { group }) = fields.get("control") {
        Some(group)
    } else {
        None
    }
}

/// Whether Lock protects what `edit` does: each thing that goes, and what is on the pages.
pub(super) fn is_protected(edit: &Edit) -> bool {
    match edit {
        Edit::Remove(of) => of.kind != Kind::Output,
        Edit::Put { is, .. } => matches!(is, New::Page(_) | New::Cell(_)),
        Edit::Set { of, to } => match of.kind {
            Kind::Cell => true,
            Kind::Page => !to.are_only("name"),
            Kind::Stack
            | Kind::Cue
            | Kind::Fixture
            | Kind::Group
            | Kind::Input
            | Kind::Output
            | Kind::Fx
            | Kind::Palette
            | Kind::Hand => false,
        },
        Edit::Do(Deed::Add(_) | Deed::Fill(_)) => true,
        Edit::Order { .. }
        | Edit::Do(Deed::Copy(_) | Deed::Give { .. } | Deed::TakeFxOut { .. })
        | Edit::Saw { .. } => false,
    }
}

fn new_output(fields: Fields) -> Edit {
    Edit::Put {
        new: 1,
        is: New::Output(fields),
    }
}

fn new_cell(fields: Fields) -> Edit {
    Edit::Put {
        new: 1,
        is: New::Cell(fields),
    }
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
