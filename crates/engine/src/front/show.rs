//! A show file into a front at start or in place of the current show: its outputs, patch and cue stacks. Checked first on a
//! copy of the project, then queued in one chunk, so the first frame of each output of
//! the show has the patch.

use super::*;

impl Sender {
    /// Checks the outputs of `show` before any device of it opens, then begins each one.
    pub fn begin_show(&mut self, show: &Show) -> Result<Vec<Opening>, Refusal> {
        if !self.as_it_starts() {
            return Err(Refusal::Stale);
        }
        let wishes = wishes(show.things());
        configured(self.project.clone(), &wishes)?;
        let mut openings = Vec::new();
        while let Some(command) = self.project.step_to(&wishes, |_| false) {
            let Prepared {
                project, change, ..
            } = self.base().route(command, &[])?;
            let begun = self.apply(Hand::ENGINE, change, &project)?;
            self.project = project;
            if let Begun::Opening(opening) = begun {
                openings.push(opening);
            }
        }
        Ok(openings)
    }

    /// Takes the devices of a show's outputs (`opened`, each begun as `SetOutput`), its
    /// `patch` and its `show` in place of no outputs, the empty patch and no cue stacks: all of
    /// it in one chunk of the queue, or nothing. `patch` is made from [`Sender::patch`], so
    /// it has this engine's universes and lights.
    ///
    /// | The front | `opened`, `patch` and `show` | Result |
    /// |---|---|---|
    /// | the tick failed | any | `TickFailed` |
    /// | the outputs stopped | any | `Stopping` |
    /// | not as it starts: a fixture patched, or Mixer settings other than the defaults | any | `Stale`: an open never replaces work |
    /// | as it starts | a device did not open | the other outputs open. [`Sender::try_again`] tries this one again |
    /// | as it starts | the patch is refused against the opened outputs, or a cue stack names nothing in it | that refusal |
    /// | as it starts | fine, but no room in the queue | `QueueFull` |
    /// | as it starts | fine | writers, rules, tempo, whether it hears an Audio input, Beat offset, Start on audio beats, BPM range, group masters and each output's attach in one chunk, then the patch and cue stacks |
    ///
    /// On a refusal no output is attached and no frame goes out: each device is freed off
    /// this thread, each output goes back to what it was (`OpenFailed`), the patch and the
    /// cue stacks stay empty. Every group master of `patch` opens at full.
    pub fn open(&mut self, opened: Vec<Opened>, patch: Patch, show: Show) -> Result<(), Unsent> {
        self.open_with_masters(opened, patch, show, &[])
    }

    /// [`Sender::open`], with the level of each group master of `patch`, by slot: the
    /// first frame of each output has them.
    pub fn open_with_masters(
        &mut self,
        opened: Vec<Opened>,
        patch: Patch,
        show: Show,
        group_masters: &[u8],
    ) -> Result<(), Unsent> {
        let mut devices = Vec::with_capacity(opened.len());
        for Opened {
            lease,
            output,
            kind,
            rate,
            opened,
            ..
        } in opened
        {
            let (_, reserved, lane) = lease.finish();
            if reserved {
                self.commands.end_reserve();
            }
            let device = opened.and_then(|()| lane.ok_or(OpenFailure::Unavailable));
            if device.is_err() {
                self.not_open.push((output, kind));
                self.project = self
                    .project
                    .clone()
                    .update(ProjectEvent::OpenFailed { output })?
                    .0;
                continue;
            }
            devices.push((output, kind, EngineCommand::Attach { output, rate }, device));
        }
        let numbers: Vec<OutputNumber> = devices.iter().map(|(output, ..)| *output).collect();
        let checked = self.check_open(&devices, &patch, show);
        let pushed = checked.and_then(|(project, show)| {
            let mut commands = settings(&patch, &show, group_masters);
            commands.extend(devices.drain(..).filter_map(|(_, _, attach, device)| {
                device.ok().map(|device| (attach, Brings::Device(device)))
            }));
            self.push_all(commands, &[])?;
            Ok((project, show))
        });
        for (.., device) in devices {
            if let Ok(device) = device {
                free_elsewhere(Brings::Device(device));
            }
        }
        match pushed {
            Ok((project, show)) => {
                self.project = project;
                self.patch = Arc::new(patch);
                self.show.set(Arc::new(show));
                self.steps.clear();
                self.waiting = Arc::default();
                Ok(())
            }
            Err(why) => {
                for output in numbers {
                    self.project = self
                        .project
                        .clone()
                        .update(ProjectEvent::OpenFailed { output })?
                        .0;
                }
                Err(why)
            }
        }
    }

    /// The project with each of `devices` open, and `show` bound to `patch`, or why the
    /// show does not open. Changes nothing.
    fn check_open(
        &self,
        devices: &[(
            OutputNumber,
            OutputKind,
            EngineCommand,
            Result<LaneDelivery, OpenFailure>,
        )],
        patch: &Patch,
        show: Show,
    ) -> Result<(Project, Show), Unsent> {
        require_tick(&self.shared.life)?;
        if !self.shared.life.get().sends() {
            return Err(Unsent::Stopping);
        }
        if !self.as_it_starts() {
            return Err(Refusal::Stale.into());
        }
        if let Some(why) = devices
            .iter()
            .find_map(|(.., device)| device.as_ref().err())
        {
            return Err(Refusal::CannotOpen { why: *why }.into());
        }
        let mut project = self.project.clone();
        for (output, kind, ..) in devices {
            project = project
                .update(ProjectEvent::Opened {
                    output: *output,
                    kind: *kind,
                })?
                .0;
        }
        Ok((project, show.rebind(patch)?))
    }
}

/// `project` with each of `wishes` open.
fn configured(mut project: Project, wishes: &[Wish]) -> Result<Project, Refusal> {
    for wish in wishes {
        let universes = wish.universes.clone().check(project.universes())?;
        outputs::limits(wish.kind).check(universes, Some(wish.rate))?;
    }
    while let Some(command) = project.step_to(wishes, |_| false) {
        let (next, effect) = project.update(ProjectEvent::Client(command))?;
        project = next;
        if let Some(
            ProjectEffect::Open { output, kind, .. } | ProjectEffect::Restart { output, kind, .. },
        ) = effect
        {
            project = project.update(ProjectEvent::Opened { output, kind })?.0;
        }
    }
    Ok(project)
}

/// The outputs of `things` that have a device.
pub(super) fn wishes(things: &::show::Show) -> Vec<Wish> {
    let wish = |(_, output): (u32, &::show::Output)| {
        let kind = output.device?;
        Some(Wish {
            output: output.number,
            kind,
            universes: output.universes.clone(),
            rate: output.rate.unwrap_or(kind.default_rate()),
        })
    };
    things.outputs().filter_map(wish).collect()
}

/// The field table and settings that must take effect with the first frame of the show.
fn settings(patch: &Patch, show: &Show, group_masters: &[u8]) -> Vec<(EngineCommand, Brings)> {
    // no play goes on in another show
    let fields = Brings::Fields(patch.prepare(), [].into());
    core::iter::once((EngineCommand::Fields, fields))
        .chain(settings_of(show).map(|command| (command, Brings::Nothing)))
        .chain([(
            EngineCommand::GroupMasters,
            Brings::GroupMasters(group_masters.into()),
        )])
        .collect()
}

/// The settings of `show` that the tick has too, each as the command that sets it.
fn settings_of(show: &Show) -> [EngineCommand; 6] {
    [
        EngineCommand::Rules {
            rules: show.rules(),
        },
        EngineCommand::Feed { bpm: show.tempo() },
        EngineCommand::Hears {
            on: show.audio_input().is_some(),
        },
        EngineCommand::Offset {
            offset: show.beat_offset(),
        },
        EngineCommand::StartOnAudio {
            on: show.start_on_audio(),
        },
        EngineCommand::BpmRange {
            range: show.bpm_range(),
        },
    ]
}

/// The settings and the priority levels of `next` that `now` has other, each as the command that
/// sets it.
pub(super) fn changed_settings(now: &Show, next: &Show) -> Vec<EngineCommand> {
    let priorities = (now.numbers())
        .filter(|&stack| {
            next.things().stack(stack).is_some()
                && next.stack(stack).priority != now.stack(stack).priority
        })
        .map(|stack| EngineCommand::Priority {
            stack,
            priority: next.stack(stack).priority,
        });
    (settings_of(next).into_iter().zip(settings_of(now)))
        .filter(|(next, now)| next != now)
        .map(|(next, _)| next)
        .chain(priorities)
        .collect()
}

/// The parts of the front needed to prepare a show off the publisher thread.
pub struct ShowBase {
    universes: Universes,
    empty: Patch,
    project: Project,
    lanes: Vec<Option<lane::Control>>,
    generations: Vec<u64>,
    open: Opener,
    shared: Arc<Shared>,
    devices: u64,
    free: Thread,
    clock: Clock,
}

/// A whole show ready to publish. No change has reached the running desk yet.
pub struct Replacement {
    base: ShowBase,
    project: Project,
    not_open: Vec<(OutputNumber, OutputKind)>,
    patch: Patch,
    show: Show,
    /// The changes of the show that wait for the operator.
    pub waiting: Waiting,
    commands: Vec<(EngineCommand, Brings)>,
    transfers: Vec<Transfer>,
}

/// The show is committed. Complete its output switches off the publisher.
pub struct ShowHandoff(Vec<Handoff>);

impl ShowHandoff {
    /// One slow device must not hold up another. Use the caller for the last transfer.
    pub fn wait(mut self) {
        let Some(last) = self.0.pop() else { return };
        thread::scope(|scope| {
            for transfer in self.0 {
                // If no thread is available, dropping the receipt completes it here.
                let _ = thread::Builder::new()
                    .name("output handoff".into())
                    .spawn_scoped(scope, move || transfer.wait());
            }
            last.wait();
        });
    }
}

/// A device at the same destination needs a new lane. The old lane keeps sending
/// until publication. Only then does this become a handoff that can drain it.
struct Transfer {
    previous: lane::Control,
    next: Recovery,
    old: lane::OldDevice,
}

impl Transfer {
    fn refuse(&self) {
        self.previous.cutover().apply(CutoverEvent::Refuse);
    }
}

impl ShowBase {
    pub fn empty_patch(&self) -> Patch {
        self.empty.clone()
    }

    /// Check the show as at startup. Open only devices not in use already. A USB adapter
    /// can move to a different output or universe without opening the port twice.
    pub fn prepare(
        mut self,
        patch: Patch,
        show: Show,
        group_masters: &[u8],
    ) -> Result<Replacement, Refusal> {
        let project = configured(Project::new(self.universes), &wishes(show.things()))?;
        let mut not_open = Vec::new();
        let show = show.rebind(&patch)?;
        let mut commands = vec![
            // with PERFORM on, Release all leaves the shows of the songs
            (
                EngineCommand::Transport(Transport::Perform(false)),
                Brings::Nothing,
            ),
            (EngineCommand::ReleaseAll, Brings::Nothing),
            (
                EngineCommand::Transport(Transport::Open(None)),
                Brings::Nothing,
            ),
        ];
        commands.extend(settings(&patch, &show, group_masters));
        // Move the lanes we keep first. Each swap also moves the unused lane at the
        // destination. Remove or replace the remaining lanes only after all the moves.
        let mut unused = Vec::new();
        for (output, ..) in self.project.kept_outputs().chain(project.kept_outputs()) {
            room_for(&mut unused, output);
            room_for(&mut self.lanes, output);
        }
        for route @ (output, ..) in self.project.kept_outputs() {
            if let Some(slot) = unused.get_mut(output.slot()) {
                *slot = Some(route);
            }
        }
        let mut with_history = project.clone();
        let mut transfers = Vec::new();
        let mut fresh = Vec::new();
        for (output, kind, universes, rate) in project.kept_outputs() {
            let attach = EngineCommand::Attach { output, rate };
            let source = unused.iter().enumerate().find_map(|(slot, route)| {
                let route @ (_, was, ..) = route.clone()?;
                let from = OutputNumber::from_slot(slot)?;
                outputs::same_destination(kind, was).then_some((from, route))
            });
            let Some((from, (origin, was, sent, old_rate))) = source else {
                fresh.push((attach, kind, universes));
                continue;
            };
            unused.swap(from.slot(), output.slot());
            self.lanes.swap(from.slot(), output.slot());
            if let Some(used) = unused.get_mut(output.slot()) {
                *used = None;
            }
            if kind == was && sent.count() == universes.count() {
                commands.push((attach, Brings::Reuse { from, universes }));
                continue;
            }
            // A reroute drains the previous lane at the target output. If it moved,
            // bring its old route there first, in the same chunk as the switch.
            with_history = with_history.with_previous_output(output, &self.project, origin);
            if origin != output {
                commands.push((
                    EngineCommand::Attach {
                        output,
                        rate: old_rate,
                    },
                    Brings::Reuse {
                        from,
                        universes: sent,
                    },
                ));
            }
            let previous = self
                .lanes
                .get(output.slot())
                .and_then(Option::as_ref)
                .ok_or(Refusal::Stale)?;
            let old = if kind == was {
                lane::OldDevice::Reused
            } else {
                lane::OldDevice::Terminated
            };
            let lane = self.open_lane(kind, universes, Some((previous, old)))?;
            transfers.push(Transfer {
                previous: previous.clone(),
                next: Recovery {
                    output,
                    kind,
                    open: self.open.clone(),
                    lane: lane.control.clone(),
                },
                old,
            });
            commands.push((attach, Brings::Reroute(lane, old.reused())));
        }
        // A move can leave an empty slot with an old schedule, or a device in a
        // slot that used to be empty. Remove either if the new project has no output there.
        for (slot, old) in self.lanes.iter().enumerate() {
            if let Some(output) = OutputNumber::from_slot(slot)
                && (old.is_some() || self.project.output(output).is_some())
                && project.output(output).is_none()
            {
                commands.push((EngineCommand::RemoveOutput { output }, Brings::Nothing));
            }
        }
        for (attach, kind, universes) in fresh {
            match self.open_lane(kind, universes, None) {
                Ok(lane) => commands.push((attach, Brings::Device(lane))),
                // the other outputs open
                Err(Refusal::CannotOpen { .. }) => {
                    let EngineCommand::Attach { output, .. } = attach else {
                        continue;
                    };
                    not_open.push((output, kind));
                    with_history = with_history.without(output);
                }
                Err(reason) => return Err(reason),
            }
        }
        Ok(Replacement {
            base: self,
            project: with_history,
            not_open,
            patch,
            show,
            waiting: Waiting::new(),
            commands,
            transfers,
        })
    }

    fn open_lane(
        &self,
        kind: OutputKind,
        universes: UniverseSet,
        transfer: Option<(&lane::Control, lane::OldDevice)>,
    ) -> Result<LaneDelivery, Refusal> {
        let route = Route::new(universes, outputs::limits(kind));
        let device = if transfer.is_some_and(|(_, old)| old.reused()) {
            None
        } else {
            opening::ready(
                &DeviceSource::Fresh,
                &self.shared,
                self.devices,
                &self.free,
                std::time::Instant::now(),
            );
            Some(
                self.open
                    .device(kind, &self.shared.life)
                    .map_err(|why| Refusal::CannotOpen { why })?,
            )
        };
        let (lane, control) = Lane::start(
            device,
            route,
            self.clock.clone(),
            &self.shared,
            transfer.map(|(previous, _)| previous),
            #[cfg(feature = "test-support")]
            None,
        )
        .map_err(|_| Refusal::CannotOpen {
            why: OpenFailure::Thread,
        })?;
        Ok(LaneDelivery {
            lane: Box::new(lane),
            control,
        })
    }
}

impl Sender {
    /// A switch cannot take a device from an output edit in progress.
    pub fn show_base(&mut self) -> Result<ShowBase, Refusal> {
        self.take_back_abandoned();
        for output in (0..self.lanes.len()).filter_map(OutputNumber::from_slot) {
            self.project.idle(output)?;
            self.check_handoff(output)?;
        }
        Ok(ShowBase {
            universes: self.universes,
            empty: self.patch.emptied(),
            project: self.project.clone(),
            lanes: self.lanes.clone(),
            generations: self.generations.clone(),
            open: self.open.clone(),
            shared: Arc::clone(&self.shared),
            devices: self.devices,
            free: self.free.clone(),
            clock: self.clock.clone(),
        })
    }

    /// Release the old show, install the new one and switch devices in one queue chunk.
    /// Desk controls such as Blackout and the Grand Master stay with the operator.
    pub fn replace_show(&mut self, next: Replacement) -> Result<(), Refusal> {
        self.publish_show(next)?.wait();
        Ok(())
    }

    /// Like [`Sender::replace_show`], but the caller finishes the transfers outside
    /// the publisher lock, as for [`Sender::publish_output`].
    pub fn publish_show(&mut self, mut next: Replacement) -> Result<ShowHandoff, Refusal> {
        if let Err(reason) = require_tick(&self.shared.life) {
            return Self::refuse_chunk(next.commands, reason);
        }
        if !self.shared.life.get().sends()
            || !Arc::ptr_eq(&self.shared, &next.base.shared)
            || self.project != next.base.project
            || self.generations != next.base.generations
        {
            return Self::refuse_chunk(next.commands, Refusal::Stale);
        }
        self.reap();
        for (i, transfer) in next.transfers.iter().enumerate() {
            if transfer.previous.cutover().apply(CutoverEvent::Begin) != CutoverEffect::Open {
                for begun in next.transfers.iter().take(i) {
                    begun.refuse();
                }
                return Self::refuse_chunk(next.commands, Refusal::Opening);
            }
        }
        let doctor = self.doctor.end();
        next.commands
            .extend(doctor.map(|end| (end, Brings::Nothing)));
        let dark = self.dark().into_iter();
        next.commands.extend(dark.map(|end| (end, Brings::Nothing)));
        // Before the push: after it, the free thread can end a lane at once.
        for (output, kind, ..) in self.project.kept_outputs() {
            let stays = (next.project.kept_outputs()).any(|(_, now, ..)| now == kind);
            if let Some(lane) = self.lanes.get(output.slot()).and_then(Option::as_ref) {
                let rest = || at_rest(&self.project, &self.patch, output);
                lane.set_last_frame(if stays { None } else { rest() });
            }
        }
        let before = std::mem::replace(&mut self.lanes, next.base.lanes);
        self.push_all(next.commands, &[]).inspect_err(|_| {
            for lane in before.iter().flatten() {
                lane.set_last_frame(None);
            }
            self.lanes = before;
            for transfer in &next.transfers {
                transfer.refuse();
            }
        })?;
        let handoffs = next
            .transfers
            .into_iter()
            .map(|transfer| self.handoff(transfer.previous, transfer.next, transfer.old))
            .collect();
        if doctor.is_some() {
            self.doctor_ended();
        }
        self.lit = Lit::default();
        self.released_all();
        self.commands.give_back(self.presses.len());
        self.presses.clear();
        self.steps.clear();
        self.waiting = Arc::new(next.waiting);
        self.recorded = None;
        self.project = next.project;
        self.not_open = next.not_open;
        self.patch = Arc::new(next.patch);
        self.show.set(Arc::new(next.show));
        self.wished = wishes(self.show.things());
        Ok(ShowHandoff(handoffs))
    }
}
