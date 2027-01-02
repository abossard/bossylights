//! Undo and Redo of all changes since the show opened. A step has only the things that it changed, as they
//! were before it and after it. Undo takes this difference out of the show of now, and all that another
//! client changed stays. A change is a step
//! when the patch or the show are other after it, so no list says which command is one.

use super::levels::{self, Levels};
use super::values::{self, Own, Values};
use super::waiting::{self, Waiting};
use super::*;
use ::show::{Act, Did, How};
use cue_stacks::{Correction, Screens};
use engine_core::Changed;

/// Which list a step comes from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Way {
    Undo,
    Redo,
}

pub(super) struct Step {
    is: Is,
    did: Did,
    /// Lock protects what the step changed, so Undo of it is refused while Execute is locked.
    pub(super) protected: bool,
    /// Who made the step, and the number that this client gave its gesture: each later change with both
    /// is a part of the step.
    who: Hand,
    gesture: Option<u32>,
    /// Its memory when it was made.
    bytes: usize,
}

enum Is {
    Show(Box<Versions>),
    /// Only values of the Programmer, and its rows and FX when they changed.
    Values(Values, Option<Box<Own>>),
    /// Only levels.
    Levels(Levels),
}

/// What the step changed, before it and after it. Redo has the 2 the other way round.
#[derive(Clone)]
struct Versions {
    /// [`Patch::step_to`]. `None` when the patch is the same.
    patch: Option<[Patch; 2]>,
    /// [`Show::trim`].
    show: [Show; 2],
    /// The values that the programmer held and that Record took, each as the change that holds it
    /// again.
    held: Vec<PatchEffect>,
    /// The new names that the step gave, in their order.
    names: Vec<NameChange>,
    /// The plays that the step started, ended or took to another cue.
    plays: Vec<Played>,
    /// The changes that wait for the operator.
    waiting: [Waiting; 2],
}

/// The id of the cue in each row of Go and Back of a play.
type Shown = [Option<u32>; LEVELS];

/// A play of a cue stack, and what a step did to it.
#[derive(Clone, Copy)]
pub(super) struct Played {
    stack: u16,
    level: u8,
    play: PlayId,
    /// The cues before the step. `None`: the step started it.
    was: Option<Shown>,
    /// The cues to which the step took the play. `None`: the step ended it.
    then: Option<Shown>,
}

/// A cue stack that Undo starts again: its number, its level, its cues and its plan.
type Again = (u16, u8, [u16; LEVELS], Arc<Plan>);

impl Versions {
    fn is_nothing(&self) -> bool {
        let [before, after] = &self.show;
        self.patch.is_none() && before == after && self.waiting[0] == self.waiting[1]
    }

    fn did(&self) -> Did {
        let patch = self.patch.as_ref();
        let [before, after] = &self.show;
        (patch.and_then(|[before, after]| after.did(before))).unwrap_or_else(|| after.did(before))
    }

    fn bytes(&self) -> usize {
        let patch = self.patch.iter().flatten().map(Patch::bytes);
        let held = size_of_val(&*self.held) + size_of_val(&*self.plays);
        size_of::<Step>()
            + patch
                .chain(self.show.iter().map(Show::bytes))
                .sum::<usize>()
            + held
    }

    /// This step and the later change `next` of the same gesture as 1 step. Other clients can have
    /// changed the show between them.
    fn with(&self, next: Self) -> Self {
        let patch = match (&self.patch, next.patch) {
            (Some([a, b]), Some([c, d])) => {
                let [a, b] = [How::Before, How::After].map(|how| Patch::merge(how, [a, b, &c, &d]));
                a.step_to(&b)
            }
            (one, two) => two.or_else(|| one.clone()),
        };
        let ([a, b], [c, d]) = (&self.show, &next.show);
        let [mut before, mut after] =
            [How::Before, How::After].map(|how| Show::merge(how, [a, b, c, d]));
        Show::trim(&mut before, &mut after);
        // each play stays as it was before the gesture
        let mut plays = self.plays.clone();
        for play in next.plays {
            match plays.iter_mut().find(|kept| kept.stack == play.stack) {
                Some(kept) => kept.then = play.then,
                None => plays.push(play),
            }
        }
        let ([a, b], [c, d]) = (&self.waiting, &next.waiting);
        let mut waiting = [How::Before, How::After].map(|how| how.map([a, b, c, d], How::one));
        let [was, now] = &mut waiting;
        ::show::trim_map(was, now);
        Self {
            waiting,
            patch,
            show: [before, after],
            held: [&*self.held, &*next.held].concat(),
            names: [&*self.names, &*next.names].concat(),
            plays,
        }
    }
}

/// The steps that Undo takes back and those that Redo does again, the next one at the end.
#[derive(Default)]
pub(super) struct Steps {
    undo: Vec<Arc<Step>>,
    redo: Vec<Arc<Step>>,
}

impl Steps {
    /// How many steps there are, and their memory.
    pub(super) fn load(&self) -> (usize, usize) {
        let steps = self.undo.iter().chain(&self.redo);
        steps.fold((0, 0), |(count, bytes), step| {
            (count + 1, bytes + step.bytes)
        })
    }

    fn list(&mut self, way: Way) -> &mut Vec<Arc<Step>> {
        match way {
            Way::Undo => &mut self.undo,
            Way::Redo => &mut self.redo,
        }
    }

    pub(super) fn next(&self, way: Way) -> Option<&Arc<Step>> {
        match way {
            Way::Undo => self.undo.last(),
            Way::Redo => self.redo.last(),
        }
    }

    /// Keeps a new step. Redo has nothing after it.
    fn keep(&mut self, step: Step) {
        self.redo.clear();
        self.undo.push(Arc::new(step));
    }

    /// `step` went the way `way`: `back` takes it the other way. A step that came after it stays.
    fn went(&mut self, way: Way, step: &Arc<Step>, back: Option<Step>) {
        self.list(way).retain(|kept| !Arc::ptr_eq(kept, step));
        let other = match way {
            Way::Undo => Way::Redo,
            Way::Redo => Way::Undo,
        };
        self.list(other).extend(back.map(Arc::new));
    }

    /// Keeps `values` as a step, or as a part of the last step of its client.
    pub(super) fn keep_values(
        &mut self,
        who: Hand,
        gesture: Option<u32>,
        (values, own): (Values, Option<Box<Own>>),
        name: impl FnOnce(&Values, Option<&Own>) -> Did,
    ) {
        let open = self.undo.iter().rposition(|step| step.who == who);
        let last = open.and_then(|at| Some((at, self.undo.get(at)?)));
        if let Some((at, last)) = last
            && last.gesture == gesture
            && let Is::Values(first, first_own) = &last.is
            && (gesture.is_some() || values::same_place(first, &values))
        {
            let whole = values::joined(first, values);
            let own = match (first_own, own) {
                (Some(first), Some(own)) => {
                    let ([before, _], [_, after]) = (*first.clone(), *own);
                    Some(Box::new([before, after]))
                }
                (first, own) => own.or_else(|| first.clone()),
            };
            let step = Step {
                did: name(&whole, own.as_deref()),
                bytes: size_of::<Step>() + values::bytes(&whole),
                is: Is::Values(whole, own),
                ..**last
            };
            self.redo.clear();
            if let Some(last) = self.undo.get_mut(at) {
                *last = Arc::new(step);
            }
            return;
        }
        // Update stores the values and then lets them go: 1 press is 1 step, as with Record
        if let Some((at, last)) = last
            && last.gesture == gesture
            && gesture.is_some()
            && let Is::Show(first) = &last.is
            && let [before, after] = &values
            && after.is_empty()
        {
            let show = first.show[1].clone();
            let show = own.map_or_else(
                || [show.clone(), show.clone()],
                |own| own.map(|own| show.with_programmer(own)),
            );
            let whole = first.with(Versions {
                patch: None,
                show,
                held: before.clone(),
                names: Vec::new(),
                plays: Vec::new(),
                waiting: Default::default(),
            });
            let step = Step {
                bytes: whole.bytes(),
                is: Is::Show(Box::new(whole)),
                did: last.did.clone(),
                ..**last
            };
            if let Some(last) = self.undo.get_mut(at) {
                *last = Arc::new(step);
            }
            return;
        }
        self.keep(Step {
            did: name(&values, own.as_deref()),
            bytes: size_of::<Step>() + values::bytes(&values),
            is: Is::Values(values, own),
            protected: false,
            who,
            gesture,
        });
    }

    /// Keeps `levels` as a step, or as a part of the last step of its client.
    pub(super) fn keep_levels(
        &mut self,
        who: Hand,
        gesture: Option<u32>,
        levels: Levels,
        show: &Show,
    ) {
        let step = |levels: Levels| Step {
            did: levels::did(&levels, show),
            bytes: size_of::<Step>() + size_of_val(&levels) * levels.len(),
            is: Is::Levels(levels),
            protected: false,
            who,
            gesture,
        };
        let open = self.undo.iter().rposition(|step| step.who == who);
        if let Some(at) = open
            && let Some(last) = self.undo.get_mut(at)
            && last.gesture == gesture
            && let Is::Levels(first) = &last.is
            && (gesture.is_some() || first.keys().eq(levels.keys()))
        {
            let whole = levels::joined(first, levels);
            self.redo.clear();
            if whole.is_empty() {
                self.undo.remove(at);
            } else {
                *last = Arc::new(step(whole));
            }
            return;
        }
        self.keep(step(levels));
    }

    fn all(&mut self) -> impl Iterator<Item = &mut Arc<Step>> {
        self.undo.iter_mut().chain(&mut self.redo)
    }

    /// Each version of each step that `change` changes.
    fn change_versions(&mut self, change: impl Fn(&Versions) -> Option<Versions>) {
        for step in self.all() {
            if let Is::Show(versions) = &step.is
                && let Some(next) = change(versions)
            {
                *step = Arc::new(Step {
                    is: Is::Show(Box::new(next)),
                    did: step.did.clone(),
                    ..**step
                });
            }
        }
    }

    /// Each step has the show that `change` gives for its own, when it gives some.
    pub(super) fn change_show(&mut self, change: impl Fn(&Show) -> Option<Show>) {
        self.change_versions(|versions| {
            let [before, after] = &versions.show;
            let (new_before, new_after) = (change(before), change(after));
            (new_before.is_some() || new_after.is_some()).then(|| Versions {
                show: [
                    new_before.unwrap_or_else(|| before.clone()),
                    new_after.unwrap_or_else(|| after.clone()),
                ],
                ..versions.clone()
            })
        });
    }

    /// The data of `song` has the corrections `now` in place of `was`: each step keeps its phases.
    pub(super) fn song_corrected(
        &mut self,
        song: &[u8; 32],
        was: &[Correction],
        now: &[Correction],
    ) {
        self.change_versions(|versions| {
            let has_song = |show: &Show| show.song_shows().any(|(of, _)| of == song);
            let keeps = |show: &Show| show.with_data_corrected(song, was, now);
            (versions.show.iter().any(has_song)).then(|| Versions {
                show: versions.show.each_ref().map(keeps),
                ..versions.clone()
            })
        });
    }

    /// The screens `was` are the screens `now` after a quiet change, which is in no step.
    fn follow_screens(&mut self, was: &Screens, now: &Screens) {
        self.change_show(|show| {
            let mut screens = Screens::clone(show.screens());
            (screens.follow(was, now)).then(|| show.with_screens(screens))
        });
    }

    /// All stopped, so Undo starts nothing of what played before.
    pub(super) fn all_stopped(&mut self) {
        self.change_versions(|versions| {
            (!versions.plays.is_empty()).then(|| Versions {
                plays: Vec::new(),
                ..versions.clone()
            })
        });
        for list in [&mut self.undo, &mut self.redo] {
            list.retain(|step| !matches!(&step.is, Is::Levels(of) if levels::is_of_stacks(of)));
        }
    }

    pub(super) fn clear(&mut self) {
        self.undo.clear();
        self.redo.clear();
    }
}

/// The show before a change that is a step when it changes the show.
pub(super) struct Before {
    patch: Arc<Patch>,
    show: Arc<Show>,
    held: Vec<PatchEffect>,
    names: Option<NameChange>,
    plays: Vec<Played>,
    quiet: bool,
    /// The changes that the operator decides about, and how.
    decides: Option<(Act, Vec<Changed>)>,
    protected: bool,
    who: Hand,
    gesture: Option<u32>,
    /// What the client did, when the show does not say it.
    act: Option<Act>,
    /// The name of the step, when the show does not say it.
    named: Option<Did>,
}

impl Base {
    /// The change that takes the last step of `way` back. An output comes back or goes with its own
    /// command, so its opening, its handoff and its last frame are those of that command.
    pub(super) fn travel(&self, way: Way) -> Result<Prepared, Refusal> {
        let (step, none) = match way {
            Way::Undo => (&self.undo, Refusal::NothingToUndo),
            Way::Redo => (&self.redo, Refusal::NothingToRedo),
        };
        let step = Arc::clone(step.as_ref().ok_or(none)?);
        let (project, change) = match &step.is {
            Is::Show(versions) => (self.project.clone(), self.without(versions)?.into()),
            Is::Values(..) | Is::Levels(_) => (self.project.clone(), Change::Nothing),
        };
        Ok(Prepared {
            base: self.clone(),
            project,
            change: Change::Travel {
                way,
                step,
                change: Box::new(change),
            },
            step: None,
        })
    }

    /// The change from this show to the one without the step `versions`.
    fn without(&self, versions: &Versions) -> Result<Chunk, Refusal> {
        let [before, after] = &versions.show;
        let screen = before.screens().changed_from(after.screens()).last();
        let kept = self.show.keeps_of(before, after)
            || (versions.patch.as_ref()).is_some_and(|step| self.patch.keeps_of(step));
        Ok(Chunk {
            answer: screen.map(Begun::Screen).or(kept.then_some(Begun::Kept)),
            ..self.without_steps(
                versions.patch.as_slice(),
                std::slice::from_ref(&versions.show),
            )?
        })
    }

    fn without_steps(&self, patches: &[[Patch; 2]], shows: &[[Show; 2]]) -> Result<Chunk, Refusal> {
        let patch = if patches.is_empty() {
            None
        } else {
            Some(self.patch.without_steps(patches)?).filter(|patch| *patch != *self.patch)
        };
        let patch = patch.map(Arc::new);
        let show = (self.show).without_steps(shows, patch.as_ref().unwrap_or(&self.patch))?;
        self.handover(patch, show)
    }

    /// The operator decides about `changes`, which wait: with [`Act::Accept`] they stay, and with
    /// [`Act::Reject`] the show is as it was before them.
    pub(super) fn decide(&self, act: Act, changes: Vec<Changed>) -> Result<Change, Refusal> {
        let waits = changes.iter().map(|of| self.waiting.get(of));
        let waits = waits
            .collect::<Option<Vec<_>>>()
            .ok_or(Refusal::NotInShow)?;
        let chunk = if act == Act::Reject {
            let patches: Vec<_> = waits.iter().filter_map(|of| of.patch.clone()).collect();
            let shows: Vec<_> = waits.iter().map(|of| of.show.clone()).collect();
            self.without_steps(&patches, &shows)?
        } else {
            Chunk::default()
        };
        Ok(Change::from(Chunk {
            decides: Some((act, changes)),
            ..chunk
        }))
    }
}

impl Sender {
    /// What Undo takes back. `None` when it has nothing.
    pub fn undoes(&self) -> Option<&Did> {
        self.steps.next(Way::Undo).map(|step| &step.did)
    }

    /// What Redo does again. `None` when it has nothing.
    pub fn redoes(&self) -> Option<&Did> {
        self.steps.next(Way::Redo).map(|step| &step.did)
    }

    /// Whether Undo changes the light now.
    pub fn undo_is_live(&self) -> bool {
        let Some(step) = self.steps.next(Way::Undo) else {
            return false;
        };
        if self.blackout.hold().dark() {
            return false;
        }
        match &step.is {
            Is::Values(values, own) => {
                !self.values_back(values).is_empty()
                    || own.as_ref().is_some_and(|own| self.own_back(own).is_some())
            }
            Is::Levels(levels) => self.levels_change_light(levels),
            Is::Show(versions) => self.changes_light(versions),
        }
    }

    /// Whether the light is other without the step `versions`: a cue stack that it ended plays again, a cue
    /// that shows gets another light, or a fixture that gives light has another address or type.
    fn changes_light(&self, versions: &Versions) -> bool {
        let [before, after] = &versions.show;
        let runs = || self.plays.iter().flatten().filter(|live| live.state.runs());
        if self.gives_light()
            && (versions.patch.as_ref()).is_some_and(|[was, now]| was.gives_other_light(now))
        {
            return true;
        }
        // Record: the values of the Programmer give the same light again
        if !versions.held.is_empty() {
            return false;
        }
        let ended = |of: &Played| match of.then {
            None => self.runs(of.stack).is_none(),
            then => self.live(of.play).map(|live| self.cues_of(live)) == then,
        };
        if versions.plays.iter().any(ended) {
            return true;
        }
        let other: Vec<_> = (after.things().other_lights(before.things())).collect();
        !other.is_empty()
            && runs().any(|live| {
                let shows = self.cues_of(live);
                let chase = shows.iter().all(Option::is_none);
                other.iter().any(|(stack, cue)| {
                    live.current.plan.uses(*stack) && (chase || shows.contains(&Some(*cue)))
                })
            })
    }

    /// Whether a cue stack runs or the Programmer has a value.
    pub(super) fn gives_light(&self) -> bool {
        let mut plays = self.plays.iter().flatten();
        plays.any(|live| live.state.runs()) || !self.grabs.held_runs().is_empty()
    }

    /// How many steps Undo and Redo have, and their memory in bytes.
    pub fn steps_load(&self) -> (usize, usize) {
        self.steps.load()
    }

    /// The show before `change` of `who`, which is a part of the gesture `gesture`. `None` for a change
    /// of the steps themselves and for one that is never a step.
    pub(super) fn before(
        &self,
        change: &Change,
        who: Hand,
        gesture: Option<u32>,
    ) -> Option<Before> {
        // a release is a step of the values of the programmer, with its rows and its FX
        let is_release = matches!(
            change,
            Change::ReleaseHeld { .. } | Change::ReleaseProperty { .. }
        );
        if matches!(change, Change::Travel { .. })
            || change.is_press()
            || change.is_of_programmer()
            || is_release
        {
            return None;
        }
        let records = matches!(
            change,
            Change::Record(_) | Change::RecordCue { .. } | Change::RecordAndGo { .. }
        );
        let act = if records {
            Some(Act::Record)
        } else if matches!(
            change,
            Change::Stores { .. } | Change::UpdateEditedCue { .. }
        ) {
            Some(Act::Update)
        } else {
            None
        };
        let edit = if let Change::Edit(edit) = change {
            Some(edit)
        } else {
            None
        };
        Some(Before {
            patch: Arc::clone(&self.patch),
            show: Arc::clone(&self.show),
            // Undo of a change that lets the programmer values go holds them again
            held: if records || matches!(change, Change::UpdateEditedCue { .. }) {
                self.held_values()
            } else {
                Vec::new()
            },
            names: edit.and_then(|edit| edit.names),
            plays: self.played(),
            quiet: edit.is_some_and(|edit| edit.quiet),
            decides: edit.and_then(|edit| edit.decides.clone()),
            protected: change.protected(),
            who,
            gesture,
            act,
            named: edit.and_then(|edit| edit.named.clone()),
        })
    }

    /// Keeps the change from `before` to the show of now as a step, or as a part of the last step of its
    /// client when it is the same gesture: other clients can have made steps after this one. A change
    /// that changed nothing is no step.
    pub(super) fn keep_step(&mut self, before: Before) {
        if Arc::ptr_eq(&before.patch, &self.patch)
            && Arc::ptr_eq(&before.show, &self.show)
            && before.decides.is_none()
        {
            return;
        }
        if before.quiet {
            let now = self.show();
            return (self.steps).follow_screens(before.show.screens(), now.screens());
        }
        let patch = (!Arc::ptr_eq(&before.patch, &self.patch))
            .then(|| before.patch.step_to(&self.patch))
            .flatten();
        let (mut was, mut now) = (before.show.authored(), self.show.authored());
        let did = patch.as_ref().and_then(|[was, now]| now.did(was));
        let did = did.unwrap_or_else(|| now.did(&was));
        Show::trim(&mut was, &mut now);
        let show = [was, now];
        let mut waits = Waiting::clone(&self.waiting);
        let did = if let Some((act, changes)) = before.decides {
            waits.retain(|of, _| !changes.contains(of));
            waiting::did(act, &changes, &self.waiting)
        } else {
            let patches = [&*before.patch, &*self.patch];
            waits = waiting::after_step(&waits, patches, &before.show, patch.as_ref(), &show);
            did
        };
        let waiting = [Waiting::clone(&self.waiting), waits];
        self.waiting = Arc::new(waiting[1].clone());
        let versions = Versions {
            waiting: trimmed(waiting),
            patch,
            show,
            held: before.held,
            names: before.names.into_iter().collect(),
            plays: self.taken_from(before.plays),
        };
        if versions.is_nothing() {
            return;
        }
        // A store that makes a new palette adds it, and updates nothing.
        let stored = (before.act).filter(|&act| act != Act::Update || did.act != Act::Add);
        let did = before.named.clone().unwrap_or(Did {
            act: stored.unwrap_or(did.act),
            ..did
        });
        let open = (self.steps.undo.iter())
            .rposition(|step| step.who == before.who)
            .filter(|_| before.gesture.is_some());
        if let Some(at) = open
            && let Some(last) = self.steps.undo.get(at)
            && last.gesture == before.gesture
            && let Is::Show(first) = &last.is
        {
            let whole = first.with(versions);
            self.steps.redo.clear();
            if whole.is_nothing() {
                self.steps.undo.remove(at);
            } else {
                // a step has no name of a thing that it did not change
                let of_all = whole.did();
                let name = (Some(of_all.name).filter(|name| !name.is_empty()))
                    .unwrap_or_else(|| last.did.name.clone());
                let step = Step {
                    did: before.named.unwrap_or(Did {
                        name,
                        act: before.act.unwrap_or(of_all.act),
                        ..of_all
                    }),
                    bytes: whole.bytes(),
                    is: Is::Show(Box::new(whole)),
                    protected: last.protected || before.protected,
                    ..**last
                };
                if let Some(last) = self.steps.undo.get_mut(at) {
                    *last = Arc::new(step);
                }
            }
            return;
        }
        self.steps.keep(Step {
            did,
            bytes: versions.bytes(),
            is: Is::Show(Box::new(versions)),
            protected: before.protected,
            who: before.who,
            gesture: before.gesture,
        });
    }

    /// Takes `step` back with `change`, which [`Base::travel`] made with the project `project` after
    /// it. Refused, the step stays, and also until the device of an output is open. `Stale` when
    /// it is not the last one now.
    pub(super) fn travel(
        &mut self,
        hand: Hand,
        step: (Way, Arc<Step>),
        change: Change,
        project: &Project,
    ) -> Result<Begun, Refusal> {
        let held = self.programmer();
        let begun = self.take_step(hand, step, change, project)?;
        self.tell_held(held);
        Ok(begun)
    }

    /// Record live hears what the programmer holds now in place of the values `held`.
    pub(super) fn tell_held(&mut self, held: Vec<Deed>) {
        let now = self.programmer();
        let place = |deed: &Deed| {
            if let Deed::Value { target, value } = deed {
                Some((target.clone(), value.property()))
            } else if let Deed::Palette { target, kind, .. } = deed {
                let property = match kind {
                    PaletteKind::Colour => Property::Colour,
                    PaletteKind::Position => Property::Position,
                };
                Some((target.clone(), property))
            } else {
                None
            }
        };
        let mut told: Vec<_> = (held.iter())
            .filter_map(|deed| {
                let at = place(deed)?;
                let (target, property) = at.clone();
                (!now.iter().any(|now| place(now).as_ref() == Some(&at))).then_some(Deed::Release {
                    target: Some(target),
                    property: Some(property),
                })
            })
            .collect();
        told.extend(now.into_iter().filter(|deed| !held.contains(deed)));
        for deed in told {
            self.did(What::Did(deed));
        }
    }

    fn take_step(
        &mut self,
        hand: Hand,
        (way, step): (Way, Arc<Step>),
        mut change: Change,
        project: &Project,
    ) -> Result<Begun, Refusal> {
        if !(self.steps.next(way)).is_some_and(|last| Arc::ptr_eq(last, &step)) {
            return Err(Refusal::Stale);
        }
        let versions = match &step.is {
            Is::Show(versions) => versions,
            Is::Levels(levels) => {
                let begun = self.take_levels_back(levels)?;
                let turned = levels.iter().map(|(of, at)| (of.clone(), turned(*at)));
                let back = Step {
                    is: Is::Levels(turned.collect()),
                    did: step.did.clone(),
                    gesture: None,
                    ..*step
                };
                self.steps.went(way, &step, Some(back));
                return Ok(begun);
            }
            Is::Values(values, own) => {
                let back = self.values_back(values);
                let show = own.as_ref().and_then(|own| self.own_back(own));
                let begun = if back.kept || own.is_some() && show.is_none() {
                    Begun::Kept
                } else {
                    Begun::Queued
                };
                // no frame has the values of before with the FX of after
                self.in_one_chunk(|own| {
                    own.take_values_back(back)?;
                    show.map_or(Ok(()), |show| own.take_own(show))
                })??;
                let [before, after] = values.clone();
                let back = Step {
                    is: Is::Values(
                        [after, before],
                        own.clone().map(|own| Box::new(turned(*own))),
                    ),
                    did: step.did.clone(),
                    gesture: None,
                    ..*step
                };
                self.steps.went(way, &step, Some(back));
                return Ok(begun);
            }
        };
        let played = self.played();
        let mut again = Vec::new();
        let mut taken = Vec::new();
        let moved = self.as_left(&versions.plays);
        if let Change::Edit(edit) = &mut change {
            let show = edit.show.clone().map_or_else(|| self.show(), Arc::new);
            again = self.to_start(&versions.plays, &show);
            // in the chunk of the new plans, so each frame has the cue of before
            edit.effects.extend(self.cues_before(&moved, &show));
            if way == Way::Redo {
                taken = self.taken_again(&versions.held);
            } else if edit.patch.is_none()
                && edit.gone.iter().all(|stack| self.runs(*stack).is_some())
            {
                // The values that Record took come back in the chunk in which its cue goes, so no frame
                // is dark. A cue stack that does not run gives no light to keep.
                edit.effects.extend(self.held_again(&versions.held));
            }
        }
        let begun = self.apply(hand, change, project)?;
        let [before, after] = &versions.waiting;
        let of = [before, after, &*self.waiting, &*self.waiting];
        self.waiting = Arc::new(How::Back.map(of, How::one));
        // The show is the one without the step now. With no room in the queue the plays stay as they are.
        let _ = self.in_one_chunk(|sender| {
            sender.show_again(&moved);
            for start in again {
                let (stack, level, cues, _) = start;
                if sender.start_again(start, true).is_ok() {
                    sender.started((stack, level, cues), Some(Duration::ZERO));
                }
            }
        });
        if !taken.is_empty() {
            let _ = self.publish(taken, None, None, &[]);
        }
        let names: Vec<NameChange> = match way {
            Way::Undo => (versions.names.iter().rev())
                .filter_map(|change| change.back())
                .collect(),
            Way::Redo => versions.names.clone(),
        };
        for name in names {
            self.did(What::Did(Deed::Named(name)));
        }
        let back = Versions {
            patch: versions.patch.clone().map(turned),
            show: turned(versions.show.clone()),
            plays: self.taken_from(played),
            waiting: turned(versions.waiting.clone()),
            ..(**versions).clone()
        };
        let back = Step {
            is: Is::Show(Box::new(back)),
            did: step.did.clone(),
            gesture: None,
            ..*step
        };
        self.steps.went(way, &step, Some(back));
        Ok(begun)
    }

    /// The values `held` that the programmer holds again. Each newer value of the programmer stays.
    fn held_again(&self, held: &[PatchEffect]) -> Vec<PatchEffect> {
        // a channel that is held now, or that a value of the programmer drives, has a newer value
        let driven = self.driven(&self.grabs.again(), None).collect();
        let raw = |effect: PatchEffect| {
            let PatchEffect::Send(EngineCommand::Raw(change)) = effect else {
                return Some(effect);
            };
            let change = grabs::below(&self.commands.desk().raw, change, &driven)?;
            Some(PatchEffect::Send(EngineCommand::Raw(change)))
        };
        let back = self.grabs.below(held, &self.patch);
        back.into_iter().filter_map(raw).collect()
    }

    /// What takes the values `held` from the programmer again. A value that is other now stays.
    fn taken_again(&self, held: &[PatchEffect]) -> Vec<PatchEffect> {
        let now = self.held_values();
        let (mut effects, mut channels) = (Vec::new(), Vec::new());
        for effect in held.iter().filter(|effect| now.contains(effect)) {
            match effect {
                PatchEffect::Grab { value, runs, .. } => effects.push(PatchEffect::Release {
                    property: value.property(),
                    runs: runs.clone(),
                    fade: Duration::ZERO,
                }),
                PatchEffect::Send(EngineCommand::Raw(RawChange::Hold {
                    universe, set, ..
                })) => {
                    channels.push((*universe, *set));
                }
                PatchEffect::Patched { .. }
                | PatchEffect::Copied(_)
                | PatchEffect::Fields(_)
                | PatchEffect::GroupMasters(_)
                | PatchEffect::Send(_)
                | PatchEffect::Release { .. }
                | PatchEffect::Gone { .. }
                | PatchEffect::GroupValue(_)
                | PatchEffect::Rebind { .. } => {}
            }
        }
        let raw = self.raw_leave(channels, Duration::ZERO).into_iter();
        effects.extend(raw.map(|change| PatchEffect::Send(EngineCommand::Raw(change))));
        effects
    }

    /// The id of the cue in each row of Go and Back of `live`.
    fn cues_of(&self, live: &Live) -> Shown {
        let active = ActiveCues {
            cues: live.rows,
            ..ActiveCues::default()
        };
        let mut ids = [None; LEVELS];
        for (id, row) in ids.iter_mut().zip(live.current.plan.rows(active)) {
            let mut cues = self.show.things().cues(row.stack);
            *id = cues.nth(row.cue.into()).map(|(id, _)| id);
        }
        ids
    }

    /// Each cue stack that runs.
    fn played(&self) -> Vec<Played> {
        let runs = self.plays.iter().flatten().filter(|live| live.state.runs());
        runs.filter_map(|live| self.played_of(live)).collect()
    }

    pub(super) fn played_of(&self, live: &Live) -> Option<Played> {
        Some(Played {
            stack: live.source.stack()?,
            level: live.level,
            play: live.play,
            was: Some(self.cues_of(live)),
            then: None,
        })
    }

    /// What a change did to the plays: `played` has those before it.
    fn taken_from(&self, played: Vec<Played>) -> Vec<Played> {
        let mut plays = self.played();
        for of in &mut plays {
            let before = played.iter().find(|before| before.play == of.play);
            (of.was, of.then) = (before.and_then(|before| before.was), of.was);
        }
        let ended = |of: &Played| plays.iter().all(|now| now.play != of.play);
        let mut taken: Vec<_> = played.into_iter().filter(ended).collect();
        let moved = |of: &Played| of.was != of.then && !self.keeps_cue(of);
        taken.extend(plays.into_iter().filter(moved));
        taken
    }

    /// Whether only the timing of the cue stack of `of` changed, so its row of Go and Back came or went: the plans
    /// keep the cue that shows, and Undo has no cue to show again.
    fn keeps_cue(&self, of: &Played) -> bool {
        match (of.was, of.then) {
            (Some([None, ..]), Some([Some(_), ..])) => true,
            (Some([Some(cue), ..]), Some([None, ..])) => {
                let cue = self.show.things().cue(cue);
                cue.is_some_and(|cue| cue.stack == of.stack)
            }
            _ => false,
        }
    }

    /// Those of `plays` that a step started or took to another cue, and that show the cues of the step now.
    /// One that somebody stopped or took to another cue after the step stays.
    fn as_left(&self, plays: &[Played]) -> Vec<Played> {
        let left = plays.iter().filter(|of| of.then.is_some());
        left.filter_map(|of| {
            // Undo of a later step can have started the cue stack again, as another play
            let play = self.runs(of.stack)?;
            let shows = self.live(play).map(|live| self.cues_of(live));
            (shows == of.then).then_some(Played { play, ..*of })
        })
        .collect()
    }

    /// The commands that take `moved` back on the plans of now: a cue stack that the step started ends, and
    /// each other one shows its cue again when the plan of now has it. `next` is the show after them.
    fn cues_before(&self, moved: &[Played], next: &Show) -> Vec<PatchEffect> {
        let things = self.show.things();
        let has = |cues: &Shown| cues.iter().flatten().all(|cue| things.cue(*cue).is_some());
        let of_next = |of: &&Played| next.things().stack(of.stack).is_some();
        (moved.iter().filter(of_next))
            .filter_map(|of| match of.was {
                None => Some(EngineCommand::Release { play: of.play }),
                Some(cues) => has(&cues).then(|| EngineCommand::ShowCues {
                    play: of.play,
                    cues: places_of(&self.show, cues),
                }),
            })
            .map(PatchEffect::Send)
            .collect()
    }

    /// The cue stacks that a step ended and that can start again on `show`. One that runs now stays as
    /// it is, and so does one that would stop another one of its solo group.
    pub(super) fn to_start(&self, plays: &[Played], show: &Show) -> Vec<Again> {
        let ended = plays.iter().filter(|of| of.then.is_none());
        // Undo ends those that the step started
        let ends = |live: &Live| {
            let mut started = plays.iter().filter(|of| of.was.is_none());
            started.any(|of| of.play == live.play)
        };
        ended
            .filter(|of| self.runs(of.stack).is_none())
            .filter(|of| {
                let group = show.stack(of.stack).solo_group;
                let of_group = |live: &&Live| {
                    let stack = live.source.stack();
                    !ends(live)
                        && stack.is_some_and(|stack| self.show.stack(stack).solo_group == group)
                };
                group.is_none() || !self.plays.iter().flatten().any(|live| of_group(&live))
            })
            .filter_map(|of| {
                let plan = show.plan(of.stack).ok()?;
                Some((of.stack, of.level, places_of(show, of.was?), plan))
            })
            .collect()
    }

    /// Each cue stack that a step took to another cue shows its cue again, and one that the step started is
    /// not there now. `moved` is of [`Self::as_left`].
    fn show_again(&mut self, moved: &[Played]) {
        for of in moved {
            let play = of.play;
            let Some(cues) = of.was else {
                if self.show.things().stack(of.stack).is_some() {
                    self.released(play);
                }
                self.did(What::Did(Deed::Off {
                    stack: of.stack,
                    at_once: true,
                }));
                continue;
            };
            if let [Some(cue), ..] = cues {
                let stack = of.stack;
                self.did(What::Did(Deed::GoTo { stack, cue }));
            }
            let cues = places_of(&self.show, cues);
            let shows = EngineCommand::ShowCues { play, cues };
            let pushed = self.push(shows, Brings::Nothing).is_ok();
            let sent = self.commands.sent();
            if pushed && let Some(Some(live)) = Arc::make_mut(&mut self.plays).get_mut(play.slot())
            {
                (live.rows, live.rows_sent) = (cues, sent);
            }
        }
    }

    /// Each value that Record takes from the programmer, as the change that holds it again: the
    /// grabs, and the raw channels of the fixtures.
    pub(super) fn held_values(&self) -> Vec<PatchEffect> {
        let raw = grabs::again(&self.commands.desk().raw, self.patch.channels());
        let raw = raw.into_iter().map(EngineCommand::Raw);
        self.grabs
            .again()
            .into_iter()
            .chain(raw.map(PatchEffect::Send))
            .collect()
    }
}

/// The place of each cue in its cue stack, counted from 0: 0 for a cue that `show` does not have.
fn places_of(show: &Show, cues: Shown) -> [u16; LEVELS] {
    cues.map(|id| {
        let things = show.things();
        let place = id.and_then(|id| {
            let stack = things.cue(id)?.stack;
            things.cues(stack).position(|(cue, _)| cue == id)
        });
        place.map_or(0, |place| u16::try_from(place).unwrap_or(0))
    })
}

fn turned<T>([before, after]: [T; 2]) -> [T; 2] {
    [after, before]
}

fn trimmed([mut before, mut after]: [Waiting; 2]) -> [Waiting; 2] {
    ::show::trim_map(&mut before, &mut after);
    [before, after]
}
