//! Undo (UNDO): the last changes of the show, each as the show was before it. A change is a step
//! when the patch, the show or an output are other after it, so no list says which command is
//! one. The desk keeps a layout before each change of it with `KeepLayout`, and these steps are in
//! the same list. Undo takes the last step back.

use super::*;
use cue_stacks::Screens;

/// One step, as it was before it.
#[derive(Clone)]
pub(super) struct Step {
    was: Was,
    /// Lock protects what the step changed, so Undo of it is refused while Execute is locked.
    pub(super) protected: bool,
    /// Who made the step, and the number that the page gave it: the next edit with both is a part
    /// of the same step.
    part: Option<(Hand, u32)>,
}

#[derive(Clone)]
enum Was {
    Show {
        patch: Arc<Patch>,
        /// [`Show::authored`].
        show: Box<Show>,
        /// The values that the programmer held and that Record took, each as the change that
        /// holds it again.
        held: Vec<PatchEffect>,
        /// The new names that the step gave, in their order.
        names: Vec<NameChange>,
        /// Each screen that the step changed. A screen with a quiet change only is not here, so Undo
        /// leaves it as it is.
        screens: Vec<ScreenBefore>,
    },
    /// The layout as the desk showed it.
    Layout(StoredLayout),
    /// The command that gives the output back: [`Project::output_back`].
    Output(Box<Command>),
}

impl Step {
    /// The command that Undo of the step sends, when it is a change of an output.
    pub(super) fn output_command(&self) -> Option<&Command> {
        match &self.was {
            Was::Output(command) => Some(command),
            Was::Show { .. } | Was::Layout(_) => None,
        }
    }
}

/// The steps, the last one at the end.
#[derive(Default)]
pub(super) struct Steps(std::collections::VecDeque<Arc<Step>>);

impl Steps {
    pub(super) fn last(&self) -> Option<&Arc<Step>> {
        self.0.back()
    }

    fn keep(&mut self, step: Step) {
        self.0.push_back(Arc::new(step));
        if self.0.len() > Screens::UNDOS {
            self.0.pop_front();
        }
    }

    /// `step` is taken back. A step that came after it stays.
    fn done(&mut self, step: &Arc<Step>) {
        self.0.retain(|kept| !Arc::ptr_eq(kept, step));
    }

    /// The change of an output, a step of its own. Lock does not protect the outputs.
    fn keep_output(&mut self, back: Command) {
        self.keep(Step {
            was: Was::Output(Box::new(back)),
            protected: false,
            part: None,
        });
    }

    /// The layout as the desk showed it before a change of it.
    pub(super) fn keep_layout(&mut self, layout: StoredLayout) {
        self.keep(Step {
            was: Was::Layout(layout),
            protected: true,
            part: None,
        });
    }

    /// The stored layout `from` has the name `to` in each step (A 93). When it is gone, its
    /// changes are gone too, so Undo gives back no layout that the show does not have.
    pub(super) fn follow_layout(&mut self, from: &Text, to: Option<Text>) {
        self.0.retain(|step| {
            to.is_some() || !matches!(&step.was, Was::Layout(layout) if layout.name == *from)
        });
        // A step of an output has no layout. It stays the one that its opening holds.
        for step in (self.0.iter_mut()).filter(|step| step.output_command().is_none()) {
            match &mut Arc::make_mut(step).was {
                Was::Show { show, .. } => show.follow_layout(from, to),
                Was::Layout(layout) => {
                    if let Some(name) = to.filter(|_| layout.name == *from) {
                        layout.name = name;
                    }
                }
                Was::Output(_) => {}
            }
        }
    }

    /// Each step has the show that `change` gives for its own, when it gives some.
    pub(super) fn change_show(&mut self, change: impl Fn(&Show) -> Option<Show>) {
        for step in &mut self.0 {
            if let Was::Show { show, .. } = &step.was
                && let Some(next) = change(show)
                && let Was::Show { show, .. } = &mut Arc::make_mut(step).was
            {
                **show = next;
            }
        }
    }

    pub(super) fn clear(&mut self) {
        self.0.clear();
    }
}

/// The show before a change that is a step when it changes the show.
pub(super) struct Before {
    project: Project,
    patch: Arc<Patch>,
    show: Arc<Show>,
    held: Vec<PatchEffect>,
    names: Option<NameChange>,
    screen: Option<ScreenBefore>,
    protected: bool,
    part: Option<(Hand, u32)>,
}

impl Base {
    /// The change that takes the last step back. An output comes back or goes with its own
    /// command, so its opening, its handoff and its last frame are those of that command.
    pub(super) fn undo(&self) -> Result<Prepared, Refusal> {
        let step = Arc::clone(self.step.as_ref().ok_or(Refusal::NothingToUndo)?);
        let (project, change) = match &step.was {
            Was::Show {
                patch,
                show,
                screens,
                ..
            } => (self.project, self.back_to(patch, show, screens)?.into()),
            Was::Layout(_) => (self.project, Change::Nothing),
            Was::Output(command) => {
                let prepared = self.prepare(**command, &[])?;
                (prepared.project, prepared.change)
            }
        };
        Ok(Prepared {
            base: self.clone(),
            project,
            change: Change::Undo {
                step,
                change: Box::new(change),
            },
            step: None,
        })
    }

    /// The change from this show to the patch `was` and the show `authored`, with `screens` as they
    /// were.
    fn back_to(
        &self,
        was: &Arc<Patch>,
        authored: &Show,
        screens: &[ScreenBefore],
    ) -> Result<Edit, Refusal> {
        let patch = (*was != self.patch).then(|| Arc::clone(was));
        let show = self
            .show
            .back_to(authored, patch.as_ref().unwrap_or(&self.patch))?
            .with_screens(self.show.screens().back_to(screens));
        let (mut effects, mut invalid) = (Vec::new(), Vec::new());
        if let Some(patch) = &patch {
            effects = self.patch.effects_to(patch);
            invalid = self.invalid_on(patch)?;
        }
        effects.extend(
            show::changed_settings(&self.show, &show)
                .into_iter()
                .map(PatchEffect::Send),
        );
        Ok(Edit {
            gone: (self.show.numbers())
                .filter(|stack| show.get(*stack).is_none())
                .collect(),
            moved: self.show.moved_to(&show),
            patch,
            show: Some(show),
            effects,
            invalid,
            answer: screens.last().map(|(id, _)| Begun::Screen(*id)),
            ..Edit::default()
        })
    }
}

impl Sender {
    /// Whether Undo has a step to take back.
    pub fn can_undo(&self) -> bool {
        self.steps.last().is_some()
    }

    /// The show before `change`, which is a part of the step `part`. `None` for a change of the
    /// steps themselves.
    pub(super) fn before(&self, change: &Change, part: Option<(Hand, u32)>) -> Option<Before> {
        if let Change::Undo { .. } | Change::KeepLayout(_) | Change::NameLayout { .. } = change {
            return None;
        }
        let records = matches!(
            change,
            Change::Record | Change::RecordCue { .. } | Change::RecordSongCue { .. }
        );
        let edit = if let Change::Edit(edit) = change {
            Some(edit)
        } else {
            None
        };
        Some(Before {
            project: self.project,
            patch: Arc::clone(&self.patch),
            show: Arc::clone(&self.show),
            held: if records {
                self.held_values()
            } else {
                Vec::new()
            },
            names: edit.and_then(|edit| edit.names),
            screen: edit.and_then(|edit| edit.screen.clone()),
            protected: change.protected(),
            part,
        })
    }

    /// Keeps the change from `before` to the show of now as a step, or as a part of the last one:
    /// that one keeps how the show was before its first part. A change that changed nothing is no
    /// step.
    pub(super) fn keep_step(&mut self, before: Before) {
        if let Some(back) = before.project.output_back(&self.project) {
            return self.steps.keep_output(back);
        }
        if Arc::ptr_eq(&before.patch, &self.patch) && Arc::ptr_eq(&before.show, &self.show) {
            return;
        }
        let show = before.show.authored();
        if before.patch == self.patch && before.screen.is_none() && show == self.show.authored() {
            return;
        }
        if let Some(last) = self.steps.0.back_mut()
            && before.part.is_some()
            && last.part == before.part
            && let Was::Show { screens: kept, .. } = &last.was
        {
            let is_new = |(id, _): &&ScreenBefore| kept.iter().all(|(other, _)| other != id);
            let new = before.screen.as_ref().filter(is_new);
            if Screens::one_undo(kept.iter().chain(new)) {
                let new = new.cloned();
                let last = Arc::make_mut(last);
                last.protected |= before.protected;
                if let Was::Show { names, screens, .. } = &mut last.was {
                    names.extend(before.names);
                    screens.extend(new);
                }
                return;
            }
        }
        self.steps.keep(Step {
            was: Was::Show {
                patch: before.patch,
                show: Box::new(show),
                held: before.held,
                names: before.names.into_iter().collect(),
                screens: before.screen.into_iter().collect(),
            },
            protected: before.protected,
            part: before.part,
        });
    }

    /// The opening of an output ended, and `before` is the project before its end. When the output
    /// is other now, this is a step, or the end of the step `undoes`, which it takes back.
    pub(super) fn keep_opened(&mut self, before: &Project, undoes: Option<&Arc<Step>>) {
        let Some(back) = before.output_back(&self.project) else {
            return;
        };
        match undoes {
            Some(step) => self.steps.done(step),
            None => self.steps.keep_output(back),
        }
    }

    /// Takes `step` back with `change`, which [`Base::undo`] made with the project `project` after
    /// it. Refused, the step stays, and also until the device of an output is open. `Stale` when
    /// it is not the last one now.
    pub(super) fn undo(
        &mut self,
        hand: Hand,
        step: Arc<Step>,
        mut change: Change,
        project: &Project,
    ) -> Result<Begun, Refusal> {
        if !(self.steps.last()).is_some_and(|last| Arc::ptr_eq(last, &step)) {
            return Err(Refusal::Stale);
        }
        // Record took the values of the programmer. They come back in the chunk in which its cue
        // goes, so no frame is dark. Each newer value of the programmer stays, and a cue stack that
        // does not run gives no light to keep.
        if let (Was::Show { held, .. }, Change::Edit(edit)) = (&step.was, &mut change)
            && edit.patch.is_none()
            && edit.gone.iter().all(|stack| self.runs(*stack).is_some())
        {
            // a channel that is held now, or that a value of the programmer drives, has a newer value
            let driven = self.driven(&self.grabs.again(), None).collect();
            let raw = |effect: PatchEffect| {
                let PatchEffect::Send(EngineCommand::Raw(change)) = effect else {
                    return Some(effect);
                };
                let change = self.commands.desk().raw.below(change, &driven)?;
                Some(PatchEffect::Send(EngineCommand::Raw(change)))
            };
            let back = self.grabs.below(held, &self.patch);
            edit.effects.extend(back.into_iter().filter_map(raw));
        }
        let begun = self.apply(hand, change, project)?;
        if let Begun::Opening(mut opening) = begun {
            opening.lease.undoes = Some(step);
            return Ok(Begun::Opening(opening));
        }
        self.steps.done(&step);
        if let Was::Show { names, .. } = &step.was {
            for back in names.iter().rev().filter_map(|change| change.back()) {
                self.did(What::Did(Deed::Named(back)));
            }
        }
        Ok(match &step.was {
            Was::Show { .. } | Was::Output(_) => begun,
            Was::Layout(layout) => Begun::Layout(*layout),
        })
    }

    /// Each value that Record takes from the programmer, as the change that holds it again: the
    /// grabs, and the raw channels of the fixtures. None of them waits for a cue.
    pub(super) fn held_values(&self) -> Vec<PatchEffect> {
        let channels = self.patch.channels().filter(|at| !self.channel_waits(*at));
        let raw = self.commands.desk().raw.again(channels);
        let raw = raw.into_iter().map(EngineCommand::Raw);
        self.grabs
            .hand_again()
            .into_iter()
            .chain(raw.map(PatchEffect::Send))
            .collect()
    }
}
