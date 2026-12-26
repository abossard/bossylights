//! A show file into a front at start or in place of the current show: its outputs, patch and looks. Checked first on a
//! copy of the project, then queued in one chunk, so the first frame of each output of
//! the show has the patch.

use super::*;

impl Sender {
    /// Checks a show before any device of it opens: each of `outputs` (`SetOutput`) as
    /// the project and its kind take it, settled as if open, then `patch` against them. A
    /// calculation: the front does not change.
    pub fn check_show(&self, outputs: &[Command], patch: &Patch) -> Result<(), Refusal> {
        if !self.as_it_starts() {
            return Err(Refusal::Stale);
        }
        let project = configured(self.project, outputs)?;
        check_pending_patch(patch, project, &self.pending_outputs(), &self.routed)
    }

    /// Takes the devices of a show's outputs (`opened`, each begun as `SetOutput`), its
    /// `patch` and its `looks` in place of no outputs, the empty patch and no looks: all of
    /// it in one chunk of the queue, or nothing. `patch` is made from [`Sender::patch`], so
    /// it has this engine's universes and lights.
    ///
    /// | The front | `opened`, `patch` and `looks` | Result |
    /// |---|---|---|
    /// | the tick failed | any | `TickFailed` |
    /// | the outputs stopped | any | `Stopping` |
    /// | not as it starts: a fixture patched, or Mixer settings other than the defaults | any | `Stale`: an open never replaces work |
    /// | as it starts | a device did not open | `CannotOpen`, of the first |
    /// | as it starts | the patch is refused against the opened outputs, or a look names nothing in it | that refusal |
    /// | as it starts | fine, but no room in the queue | `QueueFull` |
    /// | as it starts | fine | writers, rules, tempo, tempo source, Beat offset, Start on audio beats, BPM range, group masters and each output's attach in one chunk, then the patch and looks |
    ///
    /// On a refusal no output is attached and no frame goes out: each device is freed off
    /// this thread, each output goes back to what it was (`OpenFailed`), the patch and the
    /// looks stay empty. Every group master of `patch` opens at full.
    pub fn open(&mut self, opened: Vec<Opened>, patch: Patch, looks: Looks) -> Result<(), Unsent> {
        self.open_with_masters(opened, patch, looks, [u8::MAX; GROUP_MASTERS])
    }

    /// [`Sender::open`], with the level of each group master of `patch`, by slot: the
    /// first frame of each output has them.
    pub fn open_with_masters(
        &mut self,
        opened: Vec<Opened>,
        patch: Patch,
        looks: Looks,
        group_masters: [u8; GROUP_MASTERS],
    ) -> Result<(), Unsent> {
        let mut devices = Vec::with_capacity(opened.len());
        for Opened {
            lease,
            output,
            kind,
            universes,
            rate,
            opened,
            old: _,
        } in opened
        {
            let (_, reserved, lane) = lease.finish();
            if reserved {
                self.commands.reserved -= 1;
            }
            let device = opened.and_then(|()| lane.ok_or(OpenFailure::Unavailable));
            devices.push((
                output,
                kind,
                EngineCommand::Attach {
                    output,
                    universes,
                    rate,
                },
                device,
            ));
        }
        let numbers: Vec<OutputNumber> = devices.iter().map(|(output, ..)| *output).collect();
        let checked = self.check_open(&devices, &patch, looks);
        let pushed = checked.and_then(|(project, looks)| {
            let mut commands = settings(&patch, &looks, group_masters);
            commands.extend(devices.drain(..).filter_map(|(_, _, attach, device)| {
                device.ok().map(|device| (attach, Brings::Device(device)))
            }));
            self.push_all(commands, &[])?;
            Ok((project, looks))
        });
        for (.., device) in devices {
            if let Ok(device) = device {
                free_elsewhere(Brings::Device(device));
            }
        }
        match pushed {
            Ok((project, looks)) => {
                self.project = project;
                for output in numbers {
                    self.set_attached_route(output, None);
                }
                self.patch = Arc::new(patch);
                self.looks.set(Arc::new(looks));
                self.group_masters = group_masters;
                self.steps.clear();
                Ok(())
            }
            Err(why) => {
                for output in numbers {
                    self.project = self.project.update(ProjectEvent::OpenFailed { output })?.0;
                }
                Err(why)
            }
        }
    }

    /// The project with each of `devices` open, and `looks` bound to `patch`, or why the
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
        looks: Looks,
    ) -> Result<(Project, Looks), Unsent> {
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
        let mut project = self.project;
        for (output, kind, ..) in devices {
            project = project
                .update(ProjectEvent::Opened {
                    output: *output,
                    kind: *kind,
                })?
                .0;
        }
        check_pending_patch(patch, project, &self.pending_outputs(), &self.routed)?;
        Ok((project, looks.rebind(patch)?))
    }
}

fn configured(mut project: Project, outputs: &[Command]) -> Result<Project, Refusal> {
    for command in outputs {
        let (next, effect) = project.update(ProjectEvent::Client(*command))?;
        project = next;
        if let Some(
            ProjectEffect::Open {
                output,
                kind,
                universes,
                rate,
            }
            | ProjectEffect::Restart {
                output,
                kind,
                universes,
                rate,
            }
            | ProjectEffect::Keep {
                output,
                kind,
                universes,
                rate,
            },
        ) = effect
        {
            outputs::limits(kind).check(universes, Some(rate))?;
            project = project.update(ProjectEvent::Opened { output, kind })?.0;
        }
    }
    Ok(project)
}

/// The field table and settings that must take effect with the first frame of the show.
fn settings(
    patch: &Patch,
    looks: &Looks,
    group_masters: [u8; GROUP_MASTERS],
) -> Vec<(EngineCommand, Brings)> {
    let masters = EngineCommand::GroupMasters {
        levels: group_masters,
    };
    core::iter::once((EngineCommand::Fields, Brings::Fields(patch.prepare())))
        .chain(
            (settings_of(looks).into_iter().chain([masters]))
                .map(|command| (command, Brings::Nothing)),
        )
        .collect()
}

/// The settings of `looks` that the tick has too, each as the command that sets it.
fn settings_of(looks: &Looks) -> [EngineCommand; 6] {
    [
        EngineCommand::Rules {
            rules: looks.rules(),
        },
        EngineCommand::Feed { bpm: looks.tempo() },
        EngineCommand::Select {
            source: looks.tempo_source(),
        },
        EngineCommand::Offset {
            offset: looks.beat_offset(),
        },
        EngineCommand::StartOnAudio {
            on: looks.start_on_audio(),
        },
        EngineCommand::BpmRange {
            range: looks.bpm_range(),
        },
    ]
}

/// The settings and the priority levels of `next` that `now` has other, each as the command that
/// sets it.
pub(super) fn changed_settings(now: &Looks, next: &Looks) -> Vec<EngineCommand> {
    let priorities = (now.numbers())
        .filter(|&look| next.get(look).is_some() && next.priority(look) != now.priority(look))
        .map(|look| EngineCommand::Priority {
            look,
            priority: next.priority(look),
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
    project: Project,
    lanes: [Option<lane::Control>; MAX_OUTPUTS],
    generations: [u64; MAX_OUTPUTS],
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
    patch: Patch,
    looks: Looks,
    group_masters: [u8; GROUP_MASTERS],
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
        Patch::new(
            self.universes,
            LIGHTS,
            Whole(|kind| outputs::limits(kind).whole),
        )
    }

    /// Check the show as at startup. Open only devices not in use already. A USB adapter
    /// can move to a different output or universe without opening the port twice.
    pub fn prepare(
        mut self,
        outputs: &[Command],
        patch: Patch,
        looks: Looks,
        group_masters: [u8; GROUP_MASTERS],
    ) -> Result<Replacement, Refusal> {
        let project = configured(Project::new(self.universes), outputs)?;
        AttachedRoutes::default().check_patch(&patch, &project)?;
        let looks = looks.rebind(&patch)?;
        let mut commands = vec![
            (EngineCommand::ReleaseAll, Brings::Nothing),
            (
                EngineCommand::Transport(Transport::Perform(false)),
                Brings::Nothing,
            ),
            (
                EngineCommand::Transport(Transport::Open(None)),
                Brings::Nothing,
            ),
        ];
        commands.extend(settings(&patch, &looks, group_masters));
        // Move the lanes we keep first. Each swap also moves the unused lane at the
        // destination. Remove or replace the remaining lanes only after all the moves.
        let mut unused = [None; MAX_OUTPUTS];
        for route @ (output, ..) in self.project.kept_outputs() {
            if let Some(slot) = unused.get_mut(output.slot()) {
                *slot = Some(route);
            }
        }
        let mut with_history = project;
        let mut transfers = Vec::new();
        let mut fresh = Vec::new();
        for (output, kind, universes, rate) in project.kept_outputs() {
            let attach = EngineCommand::Attach {
                output,
                universes,
                rate,
            };
            let source = unused.iter().enumerate().find_map(|(slot, &route)| {
                let route @ (_, was, ..) = route?;
                let from = OutputNumber::from_slot(slot)?;
                outputs::same_destination(kind, was).then_some((from, route))
            });
            let Some((from, (origin, was, run, old_rate))) = source else {
                fresh.push((attach, kind, universes));
                continue;
            };
            unused.swap(from.slot(), output.slot());
            self.lanes.swap(from.slot(), output.slot());
            if let Some(used) = unused.get_mut(output.slot()) {
                *used = None;
            }
            if kind == was && run.count() == universes.count() {
                let span = universes.span(outputs::limits(kind).whole);
                commands.push((attach, Brings::Reuse { from, span }));
                continue;
            }
            // A reroute drains the previous lane at the target output. If it moved,
            // bring its old route there first, in the same chunk as the switch.
            with_history = with_history.with_previous_output(output, &self.project, origin);
            if origin != output {
                let span = run.span(outputs::limits(was).whole);
                commands.push((
                    EngineCommand::Attach {
                        output,
                        universes: run,
                        rate: old_rate,
                    },
                    Brings::Reuse { from, span },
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
        // slot that used to be empty. Remove either if the new project has no run.
        for (slot, old) in self.lanes.iter().enumerate() {
            if let Some(output) = OutputNumber::from_slot(slot)
                && (old.is_some() || self.project.output(output).is_some())
                && project.output(output).is_none()
            {
                commands.push((EngineCommand::RemoveOutput { output }, Brings::Nothing));
            }
        }
        for (attach, kind, run) in fresh {
            let lane = self.open_lane(kind, run, None)?;
            commands.push((attach, Brings::Device(lane)));
        }
        Ok(Replacement {
            base: self,
            project: with_history,
            patch,
            looks,
            group_masters,
            commands,
            transfers,
        })
    }

    fn open_lane(
        &self,
        kind: OutputKind,
        run: Run,
        transfer: Option<(&lane::Control, lane::OldDevice)>,
    ) -> Result<LaneDelivery, Refusal> {
        let limits = outputs::limits(kind);
        let route = Route::of_run(run, limits).map_err(|_| Refusal::TooManyUniverses {
            most: limits.universes,
        })?;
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
        for output in (0..MAX_OUTPUTS).filter_map(OutputNumber::from_slot) {
            self.project.idle(output)?;
            self.check_handoff(output)?;
        }
        Ok(ShowBase {
            universes: self.universes,
            project: self.project,
            lanes: self.lanes.clone(),
            generations: self.generations,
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
        let before = std::mem::replace(&mut self.lanes, next.base.lanes);
        self.push_all(next.commands, &[]).inspect_err(|_| {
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
        self.released_all();
        self.commands.held -= self.presses.len();
        self.presses.clear();
        self.steps.clear();
        self.recorded = None;
        self.perform = false;
        self.song = None;
        self.project = next.project;
        self.routed = Arc::default();
        self.patch = Arc::new(next.patch);
        self.looks.set(Arc::new(next.looks));
        self.group_masters = next.group_masters;
        Ok(ShowHandoff(handoffs))
    }
}
