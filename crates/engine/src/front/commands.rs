//! The commands that are edits of the show, until each client sends edits. The names of the fields are
//! those of the records in the crate `show`.

use ::show::{Cell, Deed, Edit, Fields, Kind, New, Next, Ref, Show};
use engine_core::{CellControl, Command, OutputNumber, Refusal, StackTiming, Text};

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
            Command::SetButtonPress { stack, press } => {
                self.set_button(stack, Fields::one("press", press))
            }
            Command::AddPage => Ok(Edit::Put {
                new: 1,
                is: New::Page(Fields::default()),
            }),
            Command::SetPageName { page, name } => set(
                Ref::new(Kind::Page, self.page(page)?),
                Fields::one("name", name)?,
            ),
            Command::RemovePage { page } => {
                Ok(Edit::Remove(Ref::new(Kind::Page, self.page(page)?).into()))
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

/// Whether `edit` changes what a cue stores, or which cues a cue stack has and in what order.
pub(super) fn is_of_cues(edit: &Edit) -> bool {
    match edit {
        Edit::Put { is, .. } => matches!(is, New::Cue(_)),
        Edit::Set { of, .. } | Edit::Order { of, .. } | Edit::Remove(of) => of.kind == Kind::Cue,
        Edit::Do(Deed::Copy(of) | Deed::Give { to: of, .. }) => of.kind == Kind::Cue,
        Edit::Do(Deed::TakeFxOut { from: of, .. } | Deed::TakeOut { from: of, .. }) => {
            of.kind == Kind::Cue
        }
        Edit::Do(Deed::Add(add)) => add.into.is_some(),
        Edit::Do(Deed::Fill(_) | Deed::Panel { .. }) | Edit::Saw { .. } => false,
    }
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
        Edit::Remove(of) => !matches!(of.kind, Kind::Output | Kind::Rule),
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
            | Kind::Rule
            | Kind::Hand => false,
        },
        // with `into` it changes a cue, as Give does
        Edit::Do(Deed::Add(add)) => add.into.is_none(),
        Edit::Do(Deed::Fill(_)) => true,
        Edit::Order { .. }
        | Edit::Do(
            Deed::Copy(_)
            | Deed::Panel { .. }
            | Deed::Give { .. }
            | Deed::TakeFxOut { .. }
            | Deed::TakeOut { .. },
        )
        | Edit::Saw { .. } => false,
    }
}

fn new_output(fields: Fields) -> Edit {
    Edit::Put {
        new: 1,
        is: New::Output(fields),
    }
}

/// A new cue with `fields`.
pub(super) const fn new_cue(fields: Fields) -> Edit {
    Edit::Put {
        new: 1,
        is: New::Cue(fields),
    }
}
