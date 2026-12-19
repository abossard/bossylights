//! A show file into a front as it starts: its outputs, patch and looks. Checked first on a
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
        let mut project = self.project;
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
            let mut commands = vec![
                (EngineCommand::Fields, Brings::Fields(patch.prepare())),
                (
                    EngineCommand::Rules {
                        rules: looks.rules(),
                    },
                    Brings::Nothing,
                ),
                (EngineCommand::Feed { bpm: looks.tempo() }, Brings::Nothing),
                (
                    EngineCommand::Select {
                        source: looks.tempo_source(),
                    },
                    Brings::Nothing,
                ),
                (
                    EngineCommand::Offset {
                        offset: looks.beat_offset(),
                    },
                    Brings::Nothing,
                ),
                (
                    EngineCommand::StartOnAudio {
                        on: looks.start_on_audio(),
                    },
                    Brings::Nothing,
                ),
                (
                    EngineCommand::BpmRange {
                        range: looks.bpm_range(),
                    },
                    Brings::Nothing,
                ),
                (
                    EngineCommand::GroupMasters {
                        levels: group_masters,
                    },
                    Brings::Nothing,
                ),
            ];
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
                self.looks = Arc::new(looks);
                self.group_masters = group_masters;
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
