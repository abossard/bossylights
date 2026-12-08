//! The in-browser engine: one implementation of the engine port (docs/design/port.md).
//! It runs the same calculations as `crates/engine`: the core checks a command
//! (`Project::update`), the Rig keeps the patch, the looks crate keeps the looks and
//! their plans, and the core mixes each frame. It runs them on one thread, with no
//! clock: time comes in with each call.
//!
//! | In | Out |
//! |---|---|
//! | a `wire::Request` as JSON, and the time | the `wire::Reply` texts, in order |
//! | the time of the next frame | `Changed` with the whole frame, while a client subscribed |
//!
//! It has no outputs, no fixture library and no show file. A command it does not do
//! yet is refused as `NotACommand`: direct holds of a light, end rules of a play,
//! outputs. The contract suite (`contract/`) runs every implementation of the port on
//! the same table.

// No `forbid(unsafe_code)`: the exports need `no_mangle`. The workspace denies unsafe
// code; each export expects it, with its reason (`exports.rs`).

#[cfg(target_arch = "wasm32")]
mod exports;

use core::time::Duration;
use engine_core::{
    BestEffort, BlackoutEvent, BlackoutHold, BlackoutStep, Brightness, ChannelSet, Channels,
    Command, End, EngineCommand, Grabs, Levels, Lights, LookCommand, PLAYS, PatchCommand, PlayId,
    PlayState, Priority, Project, ProjectEffect, ProjectEvent, Rank, Refusal, Repeat, ShowFile,
    State, Universes, stops, update,
};
use fixture_library::Fixture;
use looks::{Looks, Plan};
use rig::{FieldPlan, Patch, PatchEffect, Whole};
use std::num::NonZeroU16;
use std::sync::Arc;
use wire::{Health, Library, Reply, Request};

/// The engine and what it keeps between calls.
pub struct Browser {
    project: Project,
    patch: Patch,
    looks: Looks,
    state: State,
    /// The raw channels held, and which of them: the core changes them in place.
    held: Vec<Levels>,
    holds: Vec<ChannelSet>,
    grabs: Box<Grabs>,
    table: FieldPlan,
    channels: Box<Channels>,
    /// The plan of each play slot, with its use.
    plans: Vec<Option<(Arc<Plan>, engine_core::Use)>>,
    /// The generation of the last play started: no play is generation zero.
    generation: u32,
    /// Who keeps Blackout on. This engine has one client.
    blackout: BlackoutHold,
    /// The held levels the last `Changed` carried, while a client subscribed.
    subscribed: Option<Vec<Levels>>,
}

/// The channels at rest, on the heap. Its own frame: the stack never holds them.
#[inline(never)]
fn channels() -> Box<Channels> {
    Box::new(Channels::NEW)
}

impl Browser {
    /// An engine of `universes`, with nothing patched, Master full, Blackout off.
    pub fn new(universes: Universes) -> Self {
        let count = usize::from(universes.count());
        Self {
            project: Project::new(universes),
            patch: Patch::new(universes, Lights::MOST, Whole(|_| NonZeroU16::MIN)),
            looks: Looks::new(),
            state: State::new(Priority::BestEffort {
                reason: BestEffort::NotSupported,
            }),
            held: vec![Levels::ZERO; count],
            holds: vec![ChannelSet::NONE; count],
            grabs: Box::new(Grabs::NONE),
            table: FieldPlan::default(),
            channels: channels(),
            plans: vec![None; PLAYS],
            generation: 0,
            blackout: BlackoutHold::NONE,
            subscribed: None,
        }
    }

    /// The replies to `text`, a request as JSON, at `at` since the engine started. A
    /// `Query` and a `Subscribe` make the frame of `at` first: the picture carries every
    /// command sent before.
    pub fn request(&mut self, text: &str, at: Duration) -> String {
        let Ok(request) = serde_json::from_str::<Request>(text) else {
            return json(&Reply::Refused {
                reason: Refusal::NotACommand,
            });
        };
        match request {
            Request::Send { command } => match self.send(command, at) {
                Ok(reply) => json(&reply),
                Err(reason) => json(&Reply::Refused { reason }),
            },
            Request::Query => {
                self.frame(at);
                self.picture()
            }
            Request::Subscribe => {
                self.frame(at);
                self.subscribed = Some(self.held.clone());
                self.picture()
            }
            Request::Stop => json(&Reply::Stopping),
            Request::RetrySave | Request::SaveShowAs { .. } => json(&Reply::SaveFailed {
                why: wire::SaveFailure::CannotWrite,
            }),
            Request::Search { .. } => json(&Reply::Found { fixtures: &[] }),
            Request::Failures => json(&Reply::Failures { failures: &[] }),
            Request::Fixture { .. } => json(&Reply::Refused {
                reason: Refusal::NoSuchFixture,
            }),
            Request::Controls { .. } => json(&Reply::Refused {
                reason: Refusal::NotACommand,
            }),
        }
    }

    /// The frame at `at`: `Changed` with its bytes while a client subscribed, else
    /// nothing.
    pub fn tick(&mut self, at: Duration) -> Option<String> {
        self.frame(at);
        let last = self.subscribed.replace(self.held.clone())?;
        let channels: Vec<_> = engine_core::changes(&last, &self.held).collect();
        Some(json(&Reply::Changed {
            state: self.state,
            project: self.project,
            library: Library::NoFolder,
            patch: None,
            groups: None,
            looks: None,
            show: ShowFile::None,
            channels: &channels,
            frame: self.bytes(),
            lights: &[],
        }))
    }

    /// The bytes of the last frame, every universe.
    pub fn bytes(&self) -> &[Levels] {
        self.channels
            .values()
            .get(..self.held.len())
            .unwrap_or_default()
    }

    /// The core checks `command` against the project; then the patch, the looks and the
    /// state change, all or nothing.
    fn send(&mut self, command: Command, at: Duration) -> Result<Reply<'static>, Refusal> {
        let (project, effect) = self.project.update(ProjectEvent::Client(command))?;
        let reply = match effect {
            None => Reply::Accepted,
            Some(ProjectEffect::Send(engine)) => {
                self.apply(EngineCommand::Settle { at });
                self.apply(engine);
                Reply::Accepted
            }
            Some(ProjectEffect::Blackout(ask)) => {
                // The browser has one hand. Blackout is held while the holder count is not 0.
                let held = self.blackout.holders > 0;
                match self.blackout.step(held, BlackoutEvent::Ask(ask)) {
                    BlackoutStep::Same => {}
                    BlackoutStep::Latch(hold)
                    | BlackoutStep::Holds(hold)
                    | BlackoutStep::LetsGo(hold) => {
                        self.blackout = hold;
                        self.apply(EngineCommand::Blackout { hold });
                    }
                }
                Reply::Accepted
            }
            Some(ProjectEffect::Patch(command)) => self.patch(command, project)?,
            Some(ProjectEffect::Look(command)) => self.look(command, at)?,
            Some(
                ProjectEffect::Open { .. }
                | ProjectEffect::Restart { .. }
                | ProjectEffect::Keep { .. },
            ) => return Err(Refusal::NotACommand),
        };
        self.project = project;
        Ok(reply)
    }

    fn apply(&mut self, command: EngineCommand) {
        self.state = update(
            self.state,
            &mut self.held,
            &mut self.holds,
            &mut self.grabs,
            command,
        );
    }

    /// A patch edit: the Rig checks it, the looks follow the new patch, the field table
    /// takes its place. With no outputs, a fixture in more than one universe is not
    /// streamed (`unstreamed`). An edit that would grab a light is not done here yet.
    fn patch(
        &mut self,
        command: PatchCommand,
        project: Project,
    ) -> Result<Reply<'static>, Refusal> {
        const NO_LIBRARY: &[Fixture] = &[];
        let (patch, effects) =
            self.patch
                .update_with_looks(command, NO_LIBRARY, self.looks.rows())?;
        if let Some((_, reason)) = patch.as_ref().and_then(|new| new.unstreamed(&project)) {
            return Err(reason);
        }
        if effects
            .iter()
            .any(|effect| matches!(effect, PatchEffect::Grab { .. }))
        {
            return Err(Refusal::NotACommand);
        }
        let rebound = patch
            .as_ref()
            .map(|new| self.looks.rebind(new))
            .transpose()?;
        if let Some(new) = &patch
            && let Some(play) = self.state.active_plays().find(|play| {
                self.plans
                    .get(play.play.slot())
                    .and_then(Option::as_ref)
                    .is_some_and(|(plan, _)| !plan.bindings_match(new))
            })
        {
            return Err(Refusal::LookInUse { look: play.look });
        }
        let mut reply = Reply::Accepted;
        for effect in effects {
            match effect {
                PatchEffect::Patched { fixture } => reply = Reply::Patched { fixture },
                PatchEffect::Fields(table) => {
                    self.channels
                        .configure(self.table.configured(), table.configured());
                    self.channels.highest(
                        table.dimmers(),
                        self.state.rules.brightness == Brightness::Highest,
                    );
                    self.table = table;
                }
                PatchEffect::Send(command) => self.apply(command),
                // no grab holds a light here, so there is nothing to let go
                PatchEffect::Release { .. }
                | PatchEffect::Gone { .. }
                | PatchEffect::Grab { .. } => {}
            }
        }
        if let Some(patch) = patch {
            self.patch = patch;
        }
        if let Some(looks) = rebound {
            self.looks = looks;
        }
        Ok(reply)
    }

    /// A look edit or a play: the looks crate checks it; a play takes the slot of the
    /// same look at the same rank, else a free one.
    fn look(&mut self, command: LookCommand, at: Duration) -> Result<Reply<'static>, Refusal> {
        match command {
            LookCommand::Put(saved) => {
                let looks = self.looks.put(saved, &self.patch)?;
                self.patch.fits_looks(looks.rows())?;
                // each live play takes the new plan of its look (docs/engine.md)
                let mut plans = self.plans.clone();
                for play in self.state.active_plays() {
                    if self.state.takes_plan(play.play)
                        && let Some(Some((plan, _))) = plans.get_mut(play.play.slot())
                    {
                        *plan = looks.plan(play.look)?;
                    }
                }
                self.plans = plans;
                self.looks = looks;
                Ok(Reply::Accepted)
            }
            LookCommand::RemoveLook { look } => {
                if self.state.active_plays().any(|play| play.look == look) {
                    return Err(Refusal::LookInUse { look });
                }
                self.looks = self.looks.remove(look)?;
                Ok(Reply::Accepted)
            }
            LookCommand::StartLook {
                look,
                rank,
                when,
                usage,
            } => {
                let plan = self.looks.plan(look)?;
                if plan.is_step() && usage.repeat == Repeat::Once {
                    return Err(Refusal::InvalidTiming);
                }
                let held =
                    (0..PLAYS).map(|slot| self.state.play_at(slot).map(|p| (p.look, p.rank)));
                let play =
                    PlayId::next(held, look, rank, self.generation).ok_or(Refusal::PlayFull)?;
                let slot = play.slot();
                self.generation = play.generation;
                self.apply(EngineCommand::Settle { at });
                self.apply(EngineCommand::Start {
                    play,
                    look,
                    rank,
                    when,
                });
                if self.state.takes_plan(play)
                    && let Some(place) = self.plans.get_mut(slot)
                {
                    *place = Some((plan, usage));
                }
                Ok(Reply::Started { play })
            }
            LookCommand::StopLook { play } => {
                if self.state.takes_plan(play)
                    && let Some(now) = self.state.play_at(play.slot())
                {
                    match stops(now.rank, self.looks.rules()) {
                        // a kept play needs its frozen sample: not done here yet
                        End::Keep => return Err(Refusal::NotACommand),
                        End::Remove => {
                            self.apply(EngineCommand::Settle { at });
                            self.apply(EngineCommand::Release { play });
                            self.forget_ended();
                        }
                    }
                }
                Ok(Reply::Accepted)
            }
            LookCommand::EndFlash { play } => {
                if self
                    .state
                    .play_at(play.slot())
                    .is_some_and(|now| now.play == play && now.rank == Rank::Manual)
                {
                    self.apply(EngineCommand::Settle { at });
                    self.apply(EngineCommand::Release { play });
                    self.forget_ended();
                }
                Ok(Reply::Accepted)
            }
            LookCommand::ReleaseHold { play } => {
                self.apply(EngineCommand::Release { play });
                self.forget_ended();
                Ok(Reply::Accepted)
            }
            LookCommand::ReleaseAll => {
                self.apply(EngineCommand::ReleaseAll);
                self.forget_ended();
                Ok(Reply::Accepted)
            }
            LookCommand::UpdateGrab { .. }
            | LookCommand::EndGrab { .. }
            | LookCommand::SetMixRules { .. } => Err(Refusal::NotACommand),
        }
    }

    /// The plans of the slots no play holds go.
    fn forget_ended(&mut self) {
        for (slot, plan) in self.plans.iter_mut().enumerate() {
            if !self.state.has_play(slot) {
                *plan = None;
            }
        }
    }

    /// The frame at `at`: each playing look offers its words through the field table,
    /// the core decides each channel, the raw holds and the modifiers follow.
    fn frame(&mut self, at: Duration) {
        self.apply(EngineCommand::Settle { at });
        self.apply(EngineCommand::Tick { now: at });
        let Self {
            state,
            held,
            holds,
            grabs,
            table,
            channels,
            plans,
            ..
        } = self;
        let (patch, targets, scratch) = table.parts();
        engine_core::frame(state, grabs, (held, holds), patch, channels, |offers| {
            for play in state.sounding_plays() {
                let slot = play.play.slot();
                if play.state != PlayState::Playing {
                    continue;
                }
                if let Some(Some((plan, usage))) = plans.get(slot) {
                    plan.offer(
                        (state.elapsed_since(play.start), *usage),
                        (targets, &mut *scratch),
                        |field, word| offers.play(slot, field, word),
                    );
                }
            }
        });
    }

    fn picture(&self) -> String {
        let looks = self.looks.all();
        json(&Reply::Picture {
            state: self.state,
            project: self.project,
            library: Library::NoFolder,
            patch: &self.patch.fixtures(),
            groups: &self.patch.groups(),
            looks: &looks,
            show: ShowFile::None,
            universes: &self.held,
            frame: self.bytes(),
            lights: &[],
            health: Health {
                window_ms: 0,
                outputs: &[],
            },
        })
    }
}

fn json(reply: &Reply<'_>) -> String {
    serde_json::to_string(reply).unwrap_or_default()
}
