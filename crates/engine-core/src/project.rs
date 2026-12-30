//! The project: what the engine was asked to be, owned by the engine front, off the tick
//! thread. Today its outputs; patch and groups come with their tickets.
//!
//! ```text
//! client Command --> Project::update --> new project + effect --> the front performs it:
//!                                                                 send an EngineCommand,
//!                                                                 or open a device, then Opened / OpenFailed
//! ```
//!
//! One output, as the project sees it, is one machine (`Setup`): every state and event
//! in the `match` below, walked by a test.

use crate::{
    ChannelRuns, Command, EngineCommand, OutputKind, OutputNumber, PatchCommand, Press, Property,
    Rate, Refusal, Rgb, StoredLayout, Target, Text, UniverseSet, Universes, Value,
};
use alloc::vec::Vec;
use core::time::Duration;
use serde::Serialize;

/// What the front owns. Only [`Project::update`] changes it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Project {
    // made from `slots` by `with` alone
    /// The outputs, by number. `None` where none is set.
    #[cfg_attr(feature = "ts", ts(type = "Array<ProjectOutput | null>"))]
    outputs: Vec<Option<ProjectOutput>>,
    /// The engine's universes: what a command is checked against.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    universes: Universes,
    /// Each output's state, and what its last switch replaced.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    slots: Vec<Slot>,
}

/// One output: its state and `before`, the settled state its last switch replaced, the
/// only one [`ProjectEvent::Restore`] goes back to.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
struct Slot {
    setup: Setup,
    before: Option<Settled>,
}

/// Where one output is: settled, or switching to a device being opened.
#[derive(Clone, Debug, PartialEq, Eq)]
enum Setup {
    Settled(Settled),
    /// The wire still shows `was`; `to` is what `Opened` makes it.
    Switching {
        was: Settled,
        to: Opening,
    },
}

impl Default for Setup {
    fn default() -> Self {
        Self::Settled(Settled::Empty)
    }
}

impl Setup {
    fn settled(self) -> Settled {
        match self {
            Self::Settled(settled) | Self::Switching { was: settled, .. } => settled,
        }
    }
}

/// An output with no device change under way.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
enum Settled {
    #[default]
    Empty,
    /// A device the engine opened for this kind, sending at `rate`.
    Kind {
        kind: OutputKind,
        universes: UniverseSet,
        rate: Rate,
    },
    /// A device a test brought.
    Attached { universes: UniverseSet },
}

impl Settled {
    fn wire(self) -> Option<ProjectOutput> {
        match self {
            Self::Empty => None,
            Self::Kind {
                kind, universes, ..
            } => Some(ProjectOutput::Kind { kind, universes }),
            Self::Attached { universes } => Some(ProjectOutput::Attached { universes }),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum Opening {
    Open(OutputKind, UniverseSet, Rate),
    Restart(OutputKind, UniverseSet, Rate),
}

impl Opening {
    fn next(self) -> (OutputKind, UniverseSet, Rate) {
        match self {
            Self::Open(kind, universes, rate) | Self::Restart(kind, universes, rate) => {
                (kind, universes, rate)
            }
        }
    }
}

/// An output with a device, as the show has it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Wish {
    pub output: OutputNumber,
    pub kind: OutputKind,
    pub universes: UniverseSet,
    pub rate: Rate,
}

/// What an output sends to.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ProjectOutput {
    /// A device the engine opened for this kind: where it sends is in the kind.
    Kind {
        kind: OutputKind,
        #[cfg_attr(feature = "ts", ts(type = "Array<number>"))]
        universes: UniverseSet,
    },
    /// A device a test brought itself. Its kind is not known.
    Attached {
        #[cfg_attr(feature = "ts", ts(type = "Array<number>"))]
        universes: UniverseSet,
    },
}

/// What happens to the project: a client's command, or what came of an effect.
#[derive(Clone, Debug, PartialEq, Eq)]
#[expect(
    clippy::large_enum_variant,
    reason = "a client's command has no heap: `Patch` carries its four names in place, `SetGroup` its members. Moved once per request, off the tick thread"
)]
pub enum ProjectEvent {
    Client(Command),
    /// The device of an `Open` effect is open and on its way to the tick thread.
    Opened {
        output: OutputNumber,
        kind: OutputKind,
    },
    /// The device of an `Open` effect could not be opened or sent.
    OpenFailed {
        output: OutputNumber,
    },
    /// A device a test brought takes the place of `output`.
    Attached {
        output: OutputNumber,
        universes: UniverseSet,
    },
    /// Back to the settled state the output's last switch replaced, for a view of the
    /// project before that switch is visible. Refused (`Stale`) when there is none.
    Restore {
        output: OutputNumber,
    },
}

/// What the front must do after an update, as data.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ProjectEffect {
    /// Send this to the tick thread.
    Send(EngineCommand),
    /// The front counts who keeps Blackout on and tells the tick (`BlackoutHold`).
    Blackout { on: bool, press: Press },
    /// The system took the press with Hybrid.
    BlackoutLost,
    /// The patch checks this and says what follows (`crates/rig`).
    Patch(PatchCommand),
    /// The front lets go of each property that the programmer holds on the lights `target`
    /// names, and of each raw channel of their fixtures, in one change, with the Fade `fade`
    /// (A 65). With no `target` it lets go of each value of the programmer.
    Release {
        target: Option<Target>,
        fade: Duration,
    },
    /// The raw channels `channels` of each fixture that `target` names take `hold`, in one
    /// chunk.
    Channels {
        target: Target,
        channels: ChannelRuns,
        hold: ChannelHold,
    },
    /// The front sets the level of the group master of `group` and tells the tick. The
    /// patch only names the group of each slot.
    GroupMaster { group: Text, level: u8 },
    /// The front locks Execute when `on`, or unlocks it, and tells the tick. The saved cue stacks
    /// and the show file do not keep it (Q23).
    Lock { on: bool },
    /// The front keeps the Record option of the programmer and tells the tick. The show file
    /// does not keep it (A 126).
    RecordOption { option: crate::RecordOption },
    /// The saved cue stacks and the plays check this and say what follows (`crates/cue-stacks`).
    Show(Command),
    /// The front gives the show back as it was before its last change (UNDO).
    Undo,
    /// The front does the last change again that Undo took back.
    Redo,
    /// The output keeps its lane and universes. Its rate may change.
    Keep {
        output: OutputNumber,
        kind: OutputKind,
        universes: UniverseSet,
        rate: Rate,
    },
    /// Take the device back, start its new lane, then report `Opened` or `OpenFailed`.
    Restart {
        output: OutputNumber,
        kind: OutputKind,
        universes: UniverseSet,
        rate: Rate,
    },
    /// Open a device of `kind`, off the tick thread and off the API, then attach it and
    /// tell the project `Opened`, or `OpenFailed`.
    Open {
        output: OutputNumber,
        kind: OutputKind,
        universes: UniverseSet,
        rate: Rate,
    },
}

/// What the attribute Channels of the programmer does to raw channels.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ChannelHold {
    /// Held at this value.
    At(u8),
    /// Held no more, with this Fade.
    Leave(Duration),
}

impl Project {
    /// An empty project for an engine of `universes`.
    pub fn new(universes: Universes) -> Self {
        Self {
            outputs: Vec::new(),
            universes,
            slots: Vec::new(),
        }
    }

    /// The only place the project changes: event in, new project and effect out, or why
    /// not. On a refusal nothing changed.
    pub fn update(self, event: ProjectEvent) -> Result<(Self, Option<ProjectEffect>), Refusal> {
        let universes = self.universes;
        match event {
            ProjectEvent::Client(command) => {
                // Each arm builds into this one value: a call in each arm keeps its own copy
                // of the command on the stack of a debug build.
                let effect = match command {
                    Command::SetChannel { channel, value } => {
                        ProjectEffect::Send(EngineCommand::SetChannel {
                            channel: channel.check(universes)?,
                            value,
                        })
                    }
                    Command::ReleaseChannel { channel } => {
                        ProjectEffect::Send(EngineCommand::ReleaseChannel {
                            channel: channel.check(universes)?,
                        })
                    }
                    Command::ReleaseChannels => ProjectEffect::Send(EngineCommand::ReleaseChannels),
                    Command::SetChannels {
                        target,
                        channels,
                        value,
                    } => ProjectEffect::Channels {
                        target,
                        channels,
                        hold: ChannelHold::At(value),
                    },
                    Command::ReleaseFixtureChannels {
                        target,
                        channels,
                        fade,
                    } => ProjectEffect::Channels {
                        target,
                        channels,
                        hold: ChannelHold::Leave(fade.duration()),
                    },
                    Command::Blackout { on, press } => ProjectEffect::Blackout { on, press },
                    Command::BlackoutLost => ProjectEffect::BlackoutLost,
                    Command::SetMaster { level } => {
                        ProjectEffect::Send(EngineCommand::Master { level })
                    }
                    Command::AddOutput { kind, universes } => {
                        let output = self.free_output().ok_or(Refusal::NoSuchOutput)?;
                        return self.update(ProjectEvent::Client(Command::SetOutput {
                            output,
                            kind,
                            universes,
                            rate: None,
                        }));
                    }
                    Command::SetOutput {
                        output,
                        kind,
                        universes: asked,
                        rate,
                    } => {
                        let universes = asked.check(universes)?;
                        self.idle(output)?;
                        let rate = rate.unwrap_or(kind.default_rate());
                        let was = self.settled(output);
                        let (to, effect) = match was.clone() {
                            Settled::Kind {
                                kind: same,
                                universes: now,
                                ..
                            } if same == kind => {
                                if now == universes {
                                    let kept = self.with(output, |slot| Slot {
                                        setup: Setup::Settled(Settled::Kind {
                                            kind,
                                            universes: universes.clone(),
                                            rate,
                                        }),
                                        ..slot
                                    });
                                    return Ok((
                                        kept,
                                        Some(ProjectEffect::Keep {
                                            output,
                                            kind,
                                            universes,
                                            rate,
                                        }),
                                    ));
                                }
                                (
                                    Opening::Restart(kind, universes.clone(), rate),
                                    ProjectEffect::Restart {
                                        output,
                                        kind,
                                        universes,
                                        rate,
                                    },
                                )
                            }
                            Settled::Empty | Settled::Kind { .. } | Settled::Attached { .. } => (
                                Opening::Open(kind, universes.clone(), rate),
                                ProjectEffect::Open {
                                    output,
                                    kind,
                                    universes,
                                    rate,
                                },
                            ),
                        };
                        let project = self.with(output, |_| Slot {
                            setup: Setup::Switching {
                                was: was.clone(),
                                to,
                            },
                            before: Some(was),
                        });
                        return Ok((project, Some(effect)));
                    }
                    Command::Patch {
                        name,
                        maker,
                        model,
                        mode,
                        at,
                    } => ProjectEffect::Patch(PatchCommand::Patch {
                        name: name.given(Refusal::InvalidName)?,
                        maker,
                        model,
                        mode,
                        at,
                    }),
                    Command::PatchMany {
                        name,
                        maker,
                        model,
                        mode,
                        at,
                        quantity,
                        into,
                        number,
                        naming,
                    } => ProjectEffect::Patch(PatchCommand::PatchMany {
                        name: name.given(Refusal::InvalidName)?,
                        maker,
                        model,
                        mode,
                        at,
                        quantity,
                        into: into
                            .map(|into| into.given(Refusal::InvalidName))
                            .transpose()?,
                        number,
                        naming,
                    }),
                    Command::PatchStrip {
                        name,
                        pixels,
                        color,
                        at,
                    } => ProjectEffect::Patch(PatchCommand::PatchStrip {
                        name: name.given(Refusal::InvalidName)?,
                        pixels,
                        color,
                        at,
                    }),
                    Command::PatchPanel {
                        name,
                        panel,
                        at,
                        quantity,
                        into,
                        number,
                        naming,
                    } => ProjectEffect::Patch(PatchCommand::PatchPanel {
                        name: name.given(Refusal::InvalidName)?,
                        panel,
                        at,
                        quantity,
                        into: into
                            .map(|into| into.given(Refusal::InvalidName))
                            .transpose()?,
                        number,
                        naming,
                    }),
                    Command::Move {
                        fixtures,
                        at,
                        in_line,
                    } => ProjectEffect::Patch(PatchCommand::Move {
                        fixtures,
                        at,
                        in_line,
                    }),
                    Command::CopyFixtures {
                        fixtures,
                        at,
                        quantity,
                    } => ProjectEffect::Patch(PatchCommand::CopyFixtures {
                        fixtures,
                        at,
                        quantity,
                    }),
                    Command::ChangeType {
                        fixtures,
                        maker,
                        model,
                        mode,
                    } => ProjectEffect::Patch(PatchCommand::ChangeType {
                        fixtures,
                        maker,
                        model,
                        mode,
                    }),
                    Command::ChangePanel { fixtures, panel } => {
                        ProjectEffect::Patch(PatchCommand::ChangePanel { fixtures, panel })
                    }
                    Command::MakeType { name, channels } => {
                        ProjectEffect::Patch(PatchCommand::MakeType {
                            name: name.given(Refusal::InvalidName)?,
                            channels,
                        })
                    }
                    Command::EditType { id, name, channels } => {
                        let name = name.map(|name| name.given(Refusal::InvalidName));
                        ProjectEffect::Patch(PatchCommand::EditType {
                            id,
                            name: name.transpose()?,
                            channels,
                        })
                    }
                    Command::Unpatch { fixtures } => {
                        ProjectEffect::Patch(PatchCommand::Unpatch { fixtures })
                    }
                    Command::SetNumbers { fixtures, first } => {
                        ProjectEffect::Patch(PatchCommand::SetNumbers { fixtures, first })
                    }
                    Command::Rename { fixtures, name } => {
                        ProjectEffect::Patch(PatchCommand::Rename {
                            fixtures,
                            name: name.given(Refusal::InvalidName)?,
                        })
                    }
                    Command::SetOption { fixtures, option } => {
                        ProjectEffect::Patch(PatchCommand::SetOption { fixtures, option })
                    }
                    Command::SetIntensity { target, intensity } => {
                        ProjectEffect::Patch(PatchCommand::Grab {
                            target,
                            value: Value::Intensity(intensity),
                        })
                    }
                    Command::SetColour {
                        target,
                        red,
                        green,
                        blue,
                    } => ProjectEffect::Patch(PatchCommand::Grab {
                        target,
                        value: Value::Colour(Rgb { red, green, blue }),
                    }),
                    Command::SetProperty { target, value } => {
                        ProjectEffect::Patch(PatchCommand::Grab { target, value })
                    }
                    Command::ReleaseIntensity { target } => {
                        ProjectEffect::Patch(PatchCommand::Release {
                            target,
                            property: Property::Intensity,
                            fade: Duration::ZERO,
                        })
                    }
                    Command::ReleaseColour { target } => {
                        ProjectEffect::Patch(PatchCommand::Release {
                            target,
                            property: Property::Colour,
                            fade: Duration::ZERO,
                        })
                    }
                    Command::ReleaseProperty {
                        target,
                        property,
                        fade,
                    } => ProjectEffect::Patch(PatchCommand::Release {
                        target,
                        property,
                        fade: fade.duration(),
                    }),
                    Command::Release { target, fade } => ProjectEffect::Release {
                        target,
                        fade: fade.duration(),
                    },
                    stack @ (Command::SetPositionPalette { .. }
                    | Command::RemoveStack { .. }
                    | Command::Record
                    | Command::RecordCue { .. }
                    | Command::RecordAndGo { .. }
                    | Command::EditCue { .. }
                    | Command::Spread { .. }
                    | Command::HoldPalette { .. }
                    | Command::RemoveCue { .. }
                    | Command::MoveCue { .. }
                    | Command::UpdateCue { .. }
                    | Command::UpdateCueChannels { .. }
                    | Command::ReferCue { .. }
                    | Command::AddStack { .. }
                    | Command::AddCue { .. }
                    | Command::MoveButton { .. }
                    | Command::SetButtonSize { .. }
                    | Command::SetPageSize { .. }
                    | Command::AddPage
                    | Command::RemovePage { .. }
                    | Command::PutControl { .. }
                    | Command::RemoveControl { .. }
                    | Command::SetButtonPress { .. }
                    | Command::SetHeldPress { .. }
                    | Command::SetPlayback { .. }
                    | Command::SetButtonStart { .. }
                    | Command::SetPriorityLevel { .. }
                    | Command::SetFadeIn { .. }
                    | Command::AddFx { .. }
                    | Command::SetFx { .. }
                    | Command::RemoveFx { .. }
                    | Command::MoveFx { .. }
                    | Command::SetHold { .. }
                    | Command::SetNote { .. }
                    | Command::SetFadeOut { .. }
                    | Command::SetTiming { .. }
                    | Command::SetChaseOrder { .. }
                    | Command::SetSpeed { .. }
                    | Command::SetTimeUnit { .. }
                    | Command::PutPhaseStack { .. }
                    | Command::LinkSong { .. }
                    | Command::RemovePhaseStack { .. }
                    | Command::SetNoHit { .. }
                    | Command::SetInstead { .. }
                    | Command::EditTake { .. }
                    | Command::ChooseTake { .. }
                    | Command::CorrectPhase { .. }
                    | Command::DiscardCorrections
                    | Command::SelectGrid { .. }
                    | Command::EditSongCues { .. }
                    | Command::FillPhases { .. }
                    | Command::RecordSongCue
                    | Command::LabelPlayhead { .. }
                    | Command::SetStackColour { .. }
                    | Command::Place { .. }
                    | Command::PlaceAsGroup { .. }
                    | Command::ShapeStrip { .. }
                    | Command::EditRoom(_)
                    | Command::SetDefaultFadeOut { .. }
                    | Command::AddLayout(_)
                    | Command::RemoveLayout { .. }
                    | Command::KeepLayout(_)
                    | Command::MapControl(_)
                    | Command::SetMapping { .. }
                    | Command::UnmapControl { .. }
                    | Command::PressCell { .. }
                    | Command::ReleaseCell { .. }
                    | Command::PressButton { .. }
                    | Command::PressMapping { .. }
                    | Command::ReleaseButton { .. }
                    | Command::SetFader { .. }
                    | Command::StartStack { .. }
                    | Command::SetPlayLevel { .. }
                    | Command::Go { .. }
                    | Command::GoToCue { .. }
                    | Command::GoLatest
                    | Command::Back { .. }
                    | Command::BackStack { .. }
                    | Command::GoRow { .. }
                    | Command::BackRow { .. }
                    | Command::SetInternalTempo { .. }
                    | Command::SetTempoSource { .. }
                    | Command::SetBeatOffset { .. }
                    | Command::SetStartOnAudio { .. }
                    | Command::SetBpmRange { .. }
                    | Command::SetAudioInput { .. }
                    | Command::SetReportPeriod { .. }
                    | Command::Accept { .. }
                    | Command::Reject { .. }
                    | Command::StopPlay { .. }
                    | Command::StopStack { .. }
                    | Command::StopAll
                    | Command::Find { .. }
                    | Command::Highlight { .. }
                    | Command::ReleaseHold { .. }
                    | Command::ReleaseAll
                    | Command::SetOtherEnd { .. }) => ProjectEffect::Show(stack),
                    Command::SetGroup { name, members } => {
                        ProjectEffect::Patch(PatchCommand::SetGroup {
                            name: name.given(Refusal::InvalidName)?,
                            members,
                        })
                    }
                    Command::AddToGroup { group, fixtures } => {
                        let group = group.map(|group| group.given(Refusal::InvalidName));
                        ProjectEffect::Patch(PatchCommand::AddToGroup {
                            group: group.transpose()?,
                            fixtures,
                        })
                    }
                    Command::RemoveFromGroup { group, fixtures } => {
                        ProjectEffect::Patch(PatchCommand::RemoveFromGroup { group, fixtures })
                    }
                    Command::RenameGroup { from, to } => {
                        ProjectEffect::Patch(PatchCommand::RenameGroup {
                            from,
                            to: to.given(Refusal::InvalidName)?,
                        })
                    }
                    Command::RemoveGroup { name } => {
                        ProjectEffect::Patch(PatchCommand::RemoveGroup { name })
                    }
                    Command::RenamePalette { kind, from, to } => {
                        ProjectEffect::Patch(PatchCommand::RenamePalette {
                            kind,
                            from,
                            to: to.given(Refusal::InvalidName)?,
                        })
                    }
                    Command::RemovePalette { kind, name } => {
                        ProjectEffect::Patch(PatchCommand::RemovePalette { kind, name })
                    }
                    Command::AddGroupMaster { group } => {
                        ProjectEffect::Patch(PatchCommand::AddGroupMaster { group })
                    }
                    Command::RemoveGroupMaster { group } => {
                        ProjectEffect::Patch(PatchCommand::RemoveGroupMaster { group })
                    }
                    Command::SetGroupMaster { group, level } => {
                        ProjectEffect::GroupMaster { group, level }
                    }
                    Command::SetGroupGrid {
                        name,
                        columns,
                        rows,
                    } => ProjectEffect::Patch(PatchCommand::SetGroupGrid {
                        name,
                        columns,
                        rows,
                    }),
                    Command::MoveInGroup { name, member, cell } => {
                        ProjectEffect::Patch(PatchCommand::MoveInGroup { name, member, cell })
                    }
                    Command::AddBasicColours => ProjectEffect::Patch(PatchCommand::AddBasicColours),
                    Command::SetColourPalette {
                        name,
                        red,
                        green,
                        blue,
                    } => ProjectEffect::Patch(PatchCommand::SetColourPalette {
                        name: name.given(Refusal::InvalidName)?,
                        colour: Rgb { red, green, blue },
                    }),
                    Command::StoreColourPalette {
                        name,
                        colour,
                        parts,
                    } => ProjectEffect::Patch(PatchCommand::StoreColourPalette {
                        name: name.given(Refusal::InvalidName)?,
                        colour,
                        parts,
                    }),
                    Command::ApplyPalette {
                        target,
                        palette,
                        fade,
                    } => ProjectEffect::Patch(PatchCommand::ApplyPalette {
                        target,
                        palette,
                        fade: fade.duration(),
                    }),
                    Command::ApplyPositionPalette {
                        target,
                        palette,
                        fade,
                    } => ProjectEffect::Patch(PatchCommand::ApplyPositionPalette {
                        target,
                        palette,
                        fade: fade.duration(),
                    }),
                    Command::Undo => ProjectEffect::Undo,
                    Command::Redo => ProjectEffect::Redo,
                    Command::SetPageName { page, name } => {
                        ProjectEffect::Show(Command::SetPageName {
                            page,
                            name: name.trimmed(),
                        })
                    }
                    Command::LockExecute { on } => ProjectEffect::Lock { on },
                    Command::SetRecordOption { option } => ProjectEffect::RecordOption { option },
                    Command::SetSoloGroup { stack, group } => {
                        ProjectEffect::Show(Command::SetSoloGroup {
                            stack,
                            group: group.trimmed(),
                        })
                    }
                    Command::SetName { stack, name } => ProjectEffect::Show(Command::SetName {
                        stack,
                        name: name.given(Refusal::InvalidStackName)?,
                    }),
                    Command::StoreLayout(layout) => {
                        ProjectEffect::Show(Command::StoreLayout(StoredLayout {
                            name: layout.name.given(Refusal::InvalidLayoutName)?,
                            ..layout
                        }))
                    }
                    Command::RenameLayout { from, to } => {
                        ProjectEffect::Show(Command::RenameLayout {
                            from,
                            to: to.given(Refusal::InvalidLayoutName)?,
                        })
                    }
                    Command::TapTempo => ProjectEffect::Send(EngineCommand::Tap),
                    Command::RemoveOutput { output } => {
                        self.idle(output)?;
                        let project = self.with(output, |_| Slot::default());
                        return Ok((
                            project,
                            Some(ProjectEffect::Send(EngineCommand::RemoveOutput { output })),
                        ));
                    }
                    Command::TestChannels {
                        output,
                        channels,
                        value,
                    } => {
                        if self.settled(output) == Settled::Empty {
                            return Err(Refusal::NoSuchOutput);
                        }
                        let set = channels.addresses().ok_or(Refusal::NoSuchAddress)?;
                        let change = Some((set, value));
                        ProjectEffect::Send(EngineCommand::Test { output, change })
                    }
                    Command::EndTest { output } => ProjectEffect::Send(EngineCommand::Test {
                        output,
                        change: None,
                    }),
                };
                Ok((self, Some(effect)))
            }
            ProjectEvent::Opened { output, kind } => {
                let project = self.with(output, |slot| match slot.setup {
                    Setup::Switching { to, .. } => Slot {
                        setup: Setup::Settled(Settled::Kind {
                            kind,
                            universes: to.clone().next().1,
                            rate: to.next().2,
                        }),
                        ..slot
                    },
                    Setup::Settled(_) => slot,
                });
                Ok((project, None))
            }
            ProjectEvent::OpenFailed { output } => {
                let project = self.with(output, |slot| match slot.setup {
                    Setup::Switching { was, .. } => Slot {
                        setup: Setup::Settled(was),
                        before: None,
                    },
                    Setup::Settled(_) => slot,
                });
                Ok((project, None))
            }
            ProjectEvent::Attached { output, universes } => {
                self.idle(output)?;
                Ok((self.attach(output, Settled::Attached { universes }), None))
            }
            ProjectEvent::Restore { output } => {
                let before = self.slot(output).and_then(|slot| slot.before);
                let before = before.ok_or(Refusal::Stale)?;
                let project = self.with(output, |_| Slot {
                    setup: Setup::Settled(before),
                    before: None,
                });
                Ok((project, None))
            }
        }
    }

    pub const fn universes(&self) -> Universes {
        self.universes
    }

    /// What `output` sends to, if it is set.
    pub fn output(&self, output: OutputNumber) -> Option<ProjectOutput> {
        self.outputs.get(output.slot()).cloned().flatten()
    }

    /// The outputs, by number, as the wire shows them.
    pub fn outputs(&self) -> &[Option<ProjectOutput>] {
        &self.outputs
    }

    /// The same outputs, with what `shown` makes of the kind of each one: for a client.
    #[must_use]
    pub fn with_kinds(mut self, shown: impl Fn(OutputKind) -> OutputKind) -> Self {
        for output in self.outputs.iter_mut().flatten() {
            if let ProjectOutput::Kind { kind, .. } = output {
                *kind = shown(*kind);
            }
        }
        self
    }

    /// Each output the engine opened, as a show file keeps it: its number, kind,
    /// universes and rate. While one switches, what it switches from. A test's own device is not kept.
    pub fn kept_outputs(
        &self,
    ) -> impl Iterator<Item = (OutputNumber, OutputKind, UniverseSet, Rate)> {
        self.slots.iter().enumerate().filter_map(|(slot, s)| {
            let Settled::Kind {
                kind,
                universes,
                rate,
            } = s.setup.clone().settled()
            else {
                return None;
            };
            Some((OutputNumber::from_slot(slot)?, kind, universes, rate))
        })
    }

    /// The next command that brings the outputs closer to `wishes`, those of the show. `None` when there is
    /// nothing to do now: each output is as it is wished, or it opens its device, or `is_left` says that
    /// its device did not open. An output that a test brought stays.
    ///
    /// A device opens for 1 output only ([`Self::has_device`]). When another output still sends to it, this
    /// output waits until the other one let it go.
    pub fn step_to(&self, wishes: &[Wish], is_left: impl Fn(&Wish) -> bool) -> Option<Command> {
        let numbers = (0..self.slots.len()).filter_map(OutputNumber::from_slot);
        let is_idle = |output| self.idle(output).is_ok();
        let mut outputs = numbers.filter(|output| is_idle(*output));
        let gone = outputs.find(|output| {
            matches!(self.settled(*output), Settled::Kind { .. })
                && !(wishes.iter())
                    .any(|wish| wish.output == *output && self.has_device(wish, wishes))
        });
        if let Some(output) = gone {
            return Some(Command::RemoveOutput { output });
        }
        let mut holder = None;
        for wish in wishes {
            let is_so = self.settled(wish.output)
                == Settled::Kind {
                    kind: wish.kind,
                    universes: wish.universes.clone(),
                    rate: wish.rate,
                };
            if is_so || !is_idle(wish.output) || is_left(wish) || !self.has_device(wish, wishes) {
                continue;
            }
            match self.sender_to(wish.kind, wish.output) {
                None => {
                    return Some(Command::SetOutput {
                        output: wish.output,
                        kind: wish.kind,
                        universes: wish.universes.clone(),
                        rate: Some(wish.rate),
                    });
                }
                Some(other) => holder = holder.or(Some(other).filter(|other| is_idle(*other))),
            }
        }
        // each one waits for the device of another one: 1 of them lets its device go
        holder.map(|output| Command::RemoveOutput { output })
    }

    /// Whether the device of `wish` is for its output. When 2 outputs have the same device, it stays at the
    /// one that has it now, else the first one gets it.
    pub fn has_device(&self, wish: &Wish, wishes: &[Wish]) -> bool {
        let has = |wish: &Wish| {
            self.kinds(wish.output)
                .any(|kind| kind.same_device(wish.kind))
        };
        let own = has(wish);
        let mut others = wishes
            .iter()
            .filter(|other| other.output != wish.output && other.kind.same_device(wish.kind));
        others.all(|other| match (own, has(other)) {
            (true, false) => true,
            (false, true) => false,
            _ => wish.output.slot() < other.output.slot(),
        })
    }

    /// The output that sends to the device of `kind` now, other than `not`.
    fn sender_to(&self, kind: OutputKind, not: OutputNumber) -> Option<OutputNumber> {
        let numbers = (0..self.slots.len()).filter_map(OutputNumber::from_slot);
        let mut others = numbers.filter(|output| *output != not);
        others.find(|output| self.kinds(*output).any(|sends| sends.same_device(kind)))
    }

    /// The device of `output`, and the one that it opens.
    fn kinds(&self, output: OutputNumber) -> impl Iterator<Item = OutputKind> {
        let setup = self.slot(output).unwrap_or_default().setup;
        let settled = match setup.clone().settled() {
            Settled::Kind { kind, .. } => Some(kind),
            Settled::Empty | Settled::Attached { .. } => None,
        };
        let opens = match setup {
            Setup::Switching { to, .. } => Some(to.next().0),
            Setup::Settled(_) => None,
        };
        settled.into_iter().chain(opens)
    }

    /// Keep the old route for `Restore` until the new one is visible. The receiver
    /// can have a different output number in the previous project.
    pub fn with_previous_output(
        self,
        output: OutputNumber,
        previous: &Self,
        from: OutputNumber,
    ) -> Self {
        self.with(output, |slot| Slot {
            before: Some(previous.settled(from)),
            ..slot
        })
    }

    /// This project with nothing at `output`: its device did not open.
    #[must_use]
    pub fn without(self, output: OutputNumber) -> Self {
        self.with(output, |_| Slot::default())
    }

    /// The lane of this output is returning its device for a restart.
    pub fn restarting(&self, output: OutputNumber) -> bool {
        self.slot(output).is_some_and(|slot| {
            matches!(
                slot.setup,
                Setup::Switching {
                    to: Opening::Restart(..),
                    ..
                }
            )
        })
    }

    fn slot(&self, output: OutputNumber) -> Option<Slot> {
        self.slots.get(output.slot()).cloned()
    }

    /// What `output` has settled on: while it switches, what it switches from.
    fn settled(&self, output: OutputNumber) -> Settled {
        self.slot(output)
            .map_or(Settled::Empty, |slot| slot.setup.settled())
    }

    /// The first number that has no output and opens no device.
    fn free_output(&self) -> Option<OutputNumber> {
        (0..=self.slots.len())
            .filter_map(OutputNumber::from_slot)
            .find(|output| self.settled(*output) == Settled::Empty && self.idle(*output).is_ok())
    }

    /// `Opening` while the device of `output` is being opened.
    pub fn idle(&self, output: OutputNumber) -> Result<(), Refusal> {
        match self.slot(output).map(|slot| slot.setup) {
            Some(Setup::Switching { .. }) => Err(Refusal::Opening),
            Some(Setup::Settled(_)) | None => Ok(()),
        }
    }

    /// A device a test brought: it replaces what was settled there.
    fn attach(self, output: OutputNumber, to: Settled) -> Self {
        self.with(output, |slot| Slot {
            setup: Setup::Settled(to),
            before: Some(slot.setup.settled()),
        })
    }

    /// This project with `change` made to the slot of `output`: the one writer of an
    /// output, so its wire value always follows its state.
    fn with(mut self, output: OutputNumber, change: impl FnOnce(Slot) -> Slot) -> Self {
        let index = output.slot();
        let count = self.slots.len().max(index + 1);
        self.outputs.resize(count, None);
        self.slots.resize(count, Slot::default());
        if let (Some(wire), Some(slot)) = (self.outputs.get_mut(index), self.slots.get_mut(index)) {
            *slot = change(slot.clone());
            *wire = slot.setup.clone().settled().wire();
        }
        // an output that never was needs no place
        let is_free = |slot: &Slot| {
            slot.setup == Setup::Settled(Settled::Empty)
                && matches!(slot.before, None | Some(Settled::Empty))
        };
        while self.slots.last().is_some_and(is_free) {
            self.slots.pop();
            self.outputs.pop();
        }
        self
    }
}
