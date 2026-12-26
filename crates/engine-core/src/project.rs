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
    ChannelRuns, Command, CueRow, EngineCommand, LookCommand, MAX_OUTPUTS, MemberList, Members,
    OutputKind, OutputNumber, PatchCommand, PhaseEdit, Press, Property, Rate, Refusal, Rgb, Run,
    RunNumbers, StoredLayout, Target, Text, Universes, Value,
};
use core::num::NonZeroU32;
use core::time::Duration;
use serde::Serialize;

/// What the front owns. Only [`Project::update`] changes it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Project {
    // made from `slots` by `with` alone
    /// The outputs, by number. `None` where none is set.
    #[cfg_attr(feature = "ts", ts(type = "Array<ProjectOutput | null>"))]
    outputs: [Option<ProjectOutput>; MAX_OUTPUTS],
    /// Each output's acceptable delay in µs, by number, as the user set it
    /// (`SetAcceptableDelay`). `None` where none is set: an empty output has none.
    #[cfg_attr(feature = "ts", ts(type = "Array<number | null>"))]
    acceptable_delays_us: [Option<NonZeroU32>; MAX_OUTPUTS],
    /// The engine's universes: what a command is checked against.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    universes: Universes,
    /// Each output's state, and what its last switch replaced.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    slots: [Slot; MAX_OUTPUTS],
}

/// One output: its state and `before`, the settled state its last switch replaced, the
/// only one [`ProjectEvent::Restore`] goes back to.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Slot {
    setup: Setup,
    before: Option<Settled>,
}

/// Where one output is: settled, or switching to a device being opened.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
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
    const fn settled(self) -> Settled {
        match self {
            Self::Settled(settled) | Self::Switching { was: settled, .. } => settled,
        }
    }
}

/// An output with no device change under way.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
enum Settled {
    #[default]
    Empty,
    /// A device the engine opened for this kind, sending at `rate`.
    Kind {
        kind: OutputKind,
        run: Run,
        rate: Rate,
    },
    /// A device a test brought, sending the whole run.
    Attached { run: Run },
    /// A device a test brought with its own route: its bounds are display data, never a
    /// stream a patch check can count on (a route can have holes).
    Routed { bounds: Run },
}

impl Settled {
    const fn wire(self) -> Option<ProjectOutput> {
        match self {
            Self::Empty => None,
            Self::Kind { kind, run, .. } => Some(ProjectOutput::Kind {
                kind,
                universes: run,
            }),
            Self::Attached { run } | Self::Routed { bounds: run } => {
                Some(ProjectOutput::Attached { universes: run })
            }
        }
    }

    /// What it sends that a patch check can count on: its kind, if known, and its run.
    const fn stream(self) -> Option<(Option<OutputKind>, Run)> {
        match self {
            Self::Kind { kind, run, .. } => Some((Some(kind), run)),
            Self::Attached { run } => Some((None, run)),
            Self::Empty | Self::Routed { .. } => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Opening {
    Open(OutputKind, Run, Rate),
    Restart(OutputKind, Run, Rate),
}

impl Opening {
    const fn next(self) -> (OutputKind, Run, Rate) {
        match self {
            Self::Open(kind, run, rate) | Self::Restart(kind, run, rate) => (kind, run, rate),
        }
    }
}

/// What an output sends to.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ProjectOutput {
    /// A device the engine opened for this kind: where it sends is in the kind.
    Kind { kind: OutputKind, universes: Run },
    /// A device a test brought itself. Its kind is not known.
    Attached { universes: Run },
}

/// What happens to the project: a client's command, or what came of an effect.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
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
    /// A device with its own route. Only its bounds are visible on the wire.
    Routed {
        output: OutputNumber,
        bounds: Run,
    },
    /// A device a test brought takes the place of `output`.
    Attached {
        output: OutputNumber,
        universes: Run,
    },
    /// Back to the settled state the output's last switch replaced, for a view of the
    /// project before that switch is visible. Refused (`Stale`) when there is none.
    Restore {
        output: OutputNumber,
    },
}

/// What the front must do after an update, as data.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[expect(
    clippy::large_enum_variant,
    reason = "no heap in a client's command: the target and the runs of channels travel in place. Moved once per request, off the tick thread"
)]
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
    /// The front locks Execute when `on`, or unlocks it, and tells the tick. The saved looks
    /// and the show file do not keep it (Q23).
    Lock { on: bool },
    /// The front keeps the Record option of the programmer and tells the tick. The show file
    /// does not keep it (A 126).
    RecordOption { option: crate::RecordOption },
    /// The saved looks and the plays check this and say what follows (`crates/looks`).
    Look(LookCommand),
    /// The front gives the show back as it was before its last change (UNDO).
    Undo,
    /// The output keeps its lane and run. Its rate may change.
    Keep {
        output: OutputNumber,
        kind: OutputKind,
        universes: Run,
        rate: Rate,
    },
    /// Take the device back, start its new lane, then report `Opened` or `OpenFailed`.
    Restart {
        output: OutputNumber,
        kind: OutputKind,
        universes: Run,
        rate: Rate,
    },
    /// Open a device of `kind`, off the tick thread and off the API, then attach it and
    /// tell the project `Opened`, or `OpenFailed`.
    Open {
        output: OutputNumber,
        kind: OutputKind,
        universes: Run,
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
    pub const fn new(universes: Universes) -> Self {
        Self {
            outputs: [None; MAX_OUTPUTS],
            acceptable_delays_us: [None; MAX_OUTPUTS],
            universes,
            slots: [Slot {
                setup: Setup::Settled(Settled::Empty),
                before: None,
            }; MAX_OUTPUTS],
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
                        universes: run,
                        rate,
                    } => {
                        let universes = run.check(universes)?;
                        self.idle(output)?;
                        let rate = rate.unwrap_or(kind.default_rate());
                        let was = self.settled(output);
                        let (to, effect) = match was {
                            Settled::Kind {
                                kind: same, run, ..
                            } if same == kind => {
                                if run == universes {
                                    let kept = self.with(output, |slot| Slot {
                                        setup: Setup::Settled(Settled::Kind { kind, run, rate }),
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
                                    Opening::Restart(kind, universes, rate),
                                    ProjectEffect::Restart {
                                        output,
                                        kind,
                                        universes,
                                        rate,
                                    },
                                )
                            }
                            Settled::Empty
                            | Settled::Kind { .. }
                            | Settled::Attached { .. }
                            | Settled::Routed { .. } => (
                                Opening::Open(kind, universes, rate),
                                ProjectEffect::Open {
                                    output,
                                    kind,
                                    universes,
                                    rate,
                                },
                            ),
                        };
                        let project = self.with(output, |_| Slot {
                            setup: Setup::Switching { was, to },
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
                    } => ProjectEffect::Patch(PatchCommand::PatchMany {
                        name: name.given(Refusal::InvalidName)?,
                        maker,
                        model,
                        mode,
                        at,
                        quantity,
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
                        columns,
                        rows,
                        color,
                        at,
                        quantity,
                    } => ProjectEffect::Patch(PatchCommand::PatchPanel {
                        name: name.given(Refusal::InvalidName)?,
                        columns,
                        rows,
                        color,
                        at,
                        quantity,
                    }),
                    Command::Move { fixture, at } => {
                        ProjectEffect::Patch(PatchCommand::Move { fixture, at })
                    }
                    Command::ChangeType {
                        fixture,
                        maker,
                        model,
                        mode,
                    } => ProjectEffect::Patch(PatchCommand::ChangeType {
                        fixture,
                        maker,
                        model,
                        mode,
                    }),
                    Command::Unpatch { fixture } => {
                        ProjectEffect::Patch(PatchCommand::Unpatch { fixture })
                    }
                    Command::Rename { fixture, name } => {
                        ProjectEffect::Patch(PatchCommand::Rename {
                            fixture,
                            name: name.given(Refusal::InvalidName)?,
                        })
                    }
                    Command::SetOption { fixture, option } => {
                        ProjectEffect::Patch(PatchCommand::SetOption { fixture, option })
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
                    Command::UpdateGrab { grab, value } => {
                        ProjectEffect::Look(LookCommand::UpdateGrab { grab, value })
                    }
                    Command::EndGrab { grab } => ProjectEffect::Look(LookCommand::EndGrab { grab }),
                    Command::SetGroup { name, members } => match members {
                        MemberList::Fits(members) => ProjectEffect::Patch(PatchCommand::SetGroup {
                            name: name.given(Refusal::InvalidName)?,
                            members,
                        }),
                        MemberList::TooMany => {
                            return Err(Refusal::TooManyMembers {
                                most: u16::try_from(Members::MOST).unwrap_or(u16::MAX),
                            });
                        }
                    },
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
                    Command::SetColourPalette {
                        name,
                        red,
                        green,
                        blue,
                    } => ProjectEffect::Patch(PatchCommand::SetColourPalette {
                        name: name.given(Refusal::InvalidName)?,
                        colour: Rgb { red, green, blue },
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
                    Command::SetPositionPalette { name, members } => match members {
                        MemberList::Fits(members) => {
                            ProjectEffect::Look(LookCommand::SetPositionPalette {
                                name: name.given(Refusal::InvalidName)?,
                                members,
                            })
                        }
                        MemberList::TooMany => {
                            return Err(Refusal::TooManyMembers {
                                most: u16::try_from(Members::MOST).unwrap_or(u16::MAX),
                            });
                        }
                    },
                    Command::ApplyPositionPalette {
                        target,
                        palette,
                        fade,
                    } => ProjectEffect::Patch(PatchCommand::ApplyPositionPalette {
                        target,
                        palette,
                        fade: fade.duration(),
                    }),
                    Command::PutPattern {
                        look,
                        name,
                        pattern,
                    } => ProjectEffect::Look(LookCommand::PutPattern {
                        look,
                        name,
                        pattern,
                    }),
                    Command::RemoveLook { look } => {
                        ProjectEffect::Look(LookCommand::RemoveLook { look })
                    }
                    Command::Record => ProjectEffect::Look(LookCommand::Record),
                    Command::RecordCue { look } => {
                        ProjectEffect::Look(LookCommand::RecordCue { look })
                    }
                    Command::RemoveCue { look, cue } => {
                        ProjectEffect::Look(LookCommand::RemoveCue { look, cue })
                    }
                    Command::MoveCue { look, cue, to } => {
                        ProjectEffect::Look(LookCommand::MoveCue { look, cue, to })
                    }
                    Command::UpdateCue {
                        look,
                        cue,
                        target,
                        property,
                    } => ProjectEffect::Look(LookCommand::UpdateCue {
                        look,
                        cue,
                        target,
                        property,
                    }),
                    Command::UpdateCueChannels {
                        look,
                        cue,
                        fixture,
                        channels,
                    } => ProjectEffect::Look(LookCommand::UpdateCueChannels {
                        look,
                        cue,
                        fixture,
                        channels,
                    }),
                    Command::Undo => ProjectEffect::Undo,
                    Command::ReferCue { look, to } => {
                        ProjectEffect::Look(LookCommand::ReferCue { look, to })
                    }
                    Command::MoveButton { look, page, cell } => {
                        ProjectEffect::Look(LookCommand::MoveButton { look, page, cell })
                    }
                    Command::SetButtonSize {
                        look,
                        columns,
                        rows,
                    } => ProjectEffect::Look(LookCommand::SetButtonSize {
                        look,
                        columns,
                        rows,
                    }),
                    Command::SetPageSize {
                        page,
                        columns,
                        rows,
                    } => ProjectEffect::Look(LookCommand::SetPageSize {
                        page,
                        columns,
                        rows,
                    }),
                    Command::AddPage => ProjectEffect::Look(LookCommand::AddPage),
                    Command::SetPageName { page, name } => {
                        ProjectEffect::Look(LookCommand::SetPageName {
                            page,
                            name: name.trimmed(),
                        })
                    }
                    Command::RemovePage { page } => {
                        ProjectEffect::Look(LookCommand::RemovePage { page })
                    }
                    Command::PutControl {
                        page,
                        cell,
                        control,
                    } => ProjectEffect::Look(LookCommand::PutControl {
                        page,
                        cell,
                        control,
                    }),
                    Command::RemoveControl { page, cell } => {
                        ProjectEffect::Look(LookCommand::RemoveControl { page, cell })
                    }
                    Command::SetButtonPress { look, press } => {
                        ProjectEffect::Look(LookCommand::SetButtonPress { look, press })
                    }
                    Command::SetHeldPress { look, held } => {
                        ProjectEffect::Look(LookCommand::SetHeldPress { look, held })
                    }
                    Command::SetPlayback { look, playback } => {
                        ProjectEffect::Look(LookCommand::SetPlayback { look, playback })
                    }
                    Command::SetButtonStart { look, start } => {
                        ProjectEffect::Look(LookCommand::SetButtonStart { look, start })
                    }
                    Command::LockExecute { on } => ProjectEffect::Lock { on },
                    Command::SetRecordOption { option } => ProjectEffect::RecordOption { option },
                    Command::SetPriorityLevel { look, priority } => {
                        ProjectEffect::Look(LookCommand::SetPriorityLevel { look, priority })
                    }
                    Command::SetFadeIn { look, cue, seconds } => {
                        ProjectEffect::Look(LookCommand::SetFadeIn { look, cue, seconds })
                    }
                    Command::AddFx { look, cue, group } => {
                        ProjectEffect::Look(LookCommand::AddFx { look, cue, group })
                    }
                    Command::SetFx {
                        look,
                        cue,
                        at,
                        change,
                    } => ProjectEffect::Look(LookCommand::SetFx {
                        look,
                        cue,
                        at,
                        change,
                    }),
                    Command::RemoveFx { look, cue, at } => {
                        ProjectEffect::Look(LookCommand::RemoveFx { look, cue, at })
                    }
                    Command::MoveFx { look, cue, at, to } => {
                        ProjectEffect::Look(LookCommand::MoveFx { look, cue, at, to })
                    }
                    Command::SetHold { look, cue, seconds } => {
                        ProjectEffect::Look(LookCommand::SetHold { look, cue, seconds })
                    }
                    Command::SetNote { look, cue, note } => {
                        ProjectEffect::Look(LookCommand::SetNote { look, cue, note })
                    }
                    Command::SetFadeOut { look, seconds } => {
                        ProjectEffect::Look(LookCommand::SetFadeOut { look, seconds })
                    }
                    Command::SetSoloGroup { look, group } => {
                        ProjectEffect::Look(LookCommand::SetSoloGroup {
                            look,
                            group: group.trimmed(),
                        })
                    }
                    Command::SetName { look, name } => ProjectEffect::Look(LookCommand::SetName {
                        look,
                        name: name.given(Refusal::InvalidStackName)?,
                    }),
                    Command::SetTiming { look, timing } => {
                        ProjectEffect::Look(LookCommand::SetTiming { look, timing })
                    }
                    Command::SetChaseOrder { look, order } => {
                        ProjectEffect::Look(LookCommand::SetChaseOrder { look, order })
                    }
                    Command::SetSpeed { look, speed } => {
                        ProjectEffect::Look(LookCommand::SetSpeed { look, speed })
                    }
                    Command::SetTimeUnit { look, unit } => {
                        ProjectEffect::Look(LookCommand::SetTimeUnit { look, unit })
                    }
                    Command::PutPhaseStack { cell, look, alone } => {
                        ProjectEffect::Look(LookCommand::Phase(PhaseEdit::Put {
                            cell,
                            look,
                            alone,
                        }))
                    }
                    Command::RemovePhaseStack { cell, look } => {
                        ProjectEffect::Look(LookCommand::Phase(PhaseEdit::Remove { cell, look }))
                    }
                    Command::SetNoHit { of, on } => {
                        ProjectEffect::Look(LookCommand::Phase(PhaseEdit::NoHit { of, on }))
                    }
                    Command::SetInstead { of, on } => {
                        ProjectEffect::Look(LookCommand::Phase(PhaseEdit::Instead { of, on }))
                    }
                    Command::EditTake { take, edit } => {
                        ProjectEffect::Look(LookCommand::EditTake { take, edit })
                    }
                    Command::ChooseTake { take } => {
                        ProjectEffect::Look(LookCommand::ChooseTake { take })
                    }
                    Command::CorrectPhase { change } => {
                        ProjectEffect::Look(LookCommand::CorrectPhase(change))
                    }
                    Command::DiscardCorrections => {
                        ProjectEffect::Look(LookCommand::DiscardCorrections)
                    }
                    Command::SelectGrid { grid } => {
                        ProjectEffect::Look(LookCommand::SelectGrid(grid))
                    }
                    Command::EditSongCues { edit } => {
                        ProjectEffect::Look(LookCommand::EditSongCues(edit))
                    }
                    Command::RecordSongCue => ProjectEffect::Look(LookCommand::RecordSongCue),
                    Command::LabelPlayhead { label } => {
                        ProjectEffect::Look(LookCommand::LabelPlayhead(label))
                    }
                    Command::SetStackColour { look, colour } => {
                        ProjectEffect::Look(LookCommand::SetStackColour { look, colour })
                    }
                    Command::SetDefaultFadeOut { seconds } => {
                        ProjectEffect::Look(LookCommand::SetDefaultFadeOut { seconds })
                    }
                    Command::StoreLayout(layout) => {
                        ProjectEffect::Look(LookCommand::StoreLayout(StoredLayout {
                            name: layout.name.given(Refusal::InvalidLayoutName)?,
                            ..layout
                        }))
                    }
                    Command::AddLayout(layout) => {
                        ProjectEffect::Look(LookCommand::AddLayout(layout))
                    }
                    Command::RenameLayout { from, to } => {
                        ProjectEffect::Look(LookCommand::RenameLayout {
                            from,
                            to: to.given(Refusal::InvalidLayoutName)?,
                        })
                    }
                    Command::RemoveLayout { name } => {
                        ProjectEffect::Look(LookCommand::RemoveLayout { name })
                    }
                    Command::KeepLayout(layout) => {
                        ProjectEffect::Look(LookCommand::KeepLayout(layout))
                    }
                    Command::MapControl(mapping) => {
                        ProjectEffect::Look(LookCommand::MapControl(mapping))
                    }
                    Command::SetMapping {
                        profile,
                        control,
                        shift,
                        change,
                    } => ProjectEffect::Look(LookCommand::SetMapping {
                        profile,
                        control,
                        shift,
                        change,
                    }),
                    Command::UnmapControl {
                        profile,
                        control,
                        shift,
                    } => ProjectEffect::Look(LookCommand::UnmapControl {
                        profile,
                        control,
                        shift,
                    }),
                    Command::PressButton { look } => {
                        ProjectEffect::Look(LookCommand::PressButton { look, press: None })
                    }
                    Command::PressMapping { look, press } => {
                        ProjectEffect::Look(LookCommand::PressButton {
                            look,
                            press: Some(press),
                        })
                    }
                    Command::ReleaseButton { look } => {
                        ProjectEffect::Look(LookCommand::ReleaseButton { look })
                    }
                    Command::SetFader { look, level } => {
                        ProjectEffect::Look(LookCommand::SetFader { look, level })
                    }
                    Command::StartLook {
                        look,
                        when,
                        usage,
                        at_once,
                        level,
                    } => ProjectEffect::Look(LookCommand::StartLook {
                        look,
                        when,
                        usage,
                        at_once,
                        level,
                    }),
                    Command::EndFadeIn { play } => {
                        ProjectEffect::Look(LookCommand::EndFadeIn { play })
                    }
                    Command::SetPlayLevel { play, level } => {
                        ProjectEffect::Look(LookCommand::SetPlayLevel { play, level })
                    }
                    Command::Go { look } => ProjectEffect::Look(LookCommand::Go { look }),
                    Command::Back { play } => ProjectEffect::Look(LookCommand::Back { play }),
                    Command::GoRow { play, level, look } => {
                        ProjectEffect::Look(LookCommand::GoRow {
                            play,
                            row: CueRow { level, look },
                        })
                    }
                    Command::BackRow { play, level, look } => {
                        ProjectEffect::Look(LookCommand::BackRow {
                            play,
                            row: CueRow { level, look },
                        })
                    }
                    Command::SetInternalTempo { bpm } => {
                        ProjectEffect::Look(LookCommand::SetTempo { bpm })
                    }
                    Command::SetTempoSource { source } => {
                        ProjectEffect::Look(LookCommand::SetTempoSource { source })
                    }
                    Command::SetBeatOffset { offset } => {
                        ProjectEffect::Look(LookCommand::SetBeatOffset { offset })
                    }
                    Command::SetStartOnAudio { on } => {
                        ProjectEffect::Look(LookCommand::SetStartOnAudio { on })
                    }
                    Command::SetBpmRange { range } => {
                        ProjectEffect::Look(LookCommand::SetBpmRange { range })
                    }
                    Command::SetAudioInput { input } => {
                        ProjectEffect::Look(LookCommand::SetAudioInput { input })
                    }
                    Command::SetReportPeriod { period } => {
                        ProjectEffect::Look(LookCommand::SetReportPeriod { period })
                    }
                    Command::TapTempo => ProjectEffect::Send(EngineCommand::Tap),
                    Command::StopLook { play } => {
                        ProjectEffect::Look(LookCommand::StopLook { play })
                    }
                    Command::ReleaseHold { play } => {
                        ProjectEffect::Look(LookCommand::ReleaseHold { play })
                    }
                    Command::ReleaseAll => ProjectEffect::Look(LookCommand::ReleaseAll),
                    Command::SetOtherEnd { other_end } => {
                        ProjectEffect::Look(LookCommand::SetOtherEnd { other_end })
                    }
                    Command::RemoveOutput { output } => {
                        self.idle(output)?;
                        let project = self.with(output, |_| Slot::default());
                        return Ok((
                            project,
                            Some(ProjectEffect::Send(EngineCommand::RemoveOutput { output })),
                        ));
                    }
                    Command::SetAcceptableDelay { output, delay_us } => {
                        if self.settled(output) == Settled::Empty {
                            return Err(Refusal::NoSuchOutput);
                        }
                        let mut project = self;
                        if let Some(delay) = project.acceptable_delays_us.get_mut(output.slot()) {
                            *delay = delay_us;
                        }
                        return Ok((project, None));
                    }
                };
                Ok((self, Some(effect)))
            }
            ProjectEvent::Opened { output, kind } => {
                let project = self.with(output, |slot| match slot.setup {
                    Setup::Switching { to, .. } => Slot {
                        setup: Setup::Settled(Settled::Kind {
                            kind,
                            run: to.next().1,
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
            ProjectEvent::Attached {
                output,
                universes: run,
            } => {
                self.idle(output)?;
                Ok((self.attach(output, Settled::Attached { run }), None))
            }
            ProjectEvent::Routed { output, bounds } => {
                self.idle(output)?;
                Ok((self.attach(output, Settled::Routed { bounds }), None))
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

    /// What `output` sends to, if it is set.
    pub fn output(&self, output: OutputNumber) -> Option<ProjectOutput> {
        self.outputs.get(output.slot()).copied().flatten()
    }

    /// The outputs, by number, as the wire shows them.
    pub const fn outputs(&self) -> &[Option<ProjectOutput>; MAX_OUTPUTS] {
        &self.outputs
    }

    /// Each output the engine opened, as a show file keeps it: its number, kind, run and
    /// rate. While one switches, what it switches from. A test's own device is not kept.
    pub fn kept_outputs(&self) -> impl Iterator<Item = (OutputNumber, OutputKind, Run, Rate)> {
        self.slots.iter().enumerate().filter_map(|(slot, s)| {
            let Settled::Kind { kind, run, rate } = s.setup.settled() else {
                return None;
            };
            Some((OutputNumber::from_slot(slot)?, kind, run, rate))
        })
    }

    /// The command that gives the output that changed from this project to `now` back, as it is
    /// here (UNDO). `None` when no output that the show file keeps changed: an output that
    /// switches is as it was.
    pub fn output_back(&self, now: &Self) -> Option<Command> {
        let mut slots = self.slots.iter().zip(&now.slots).enumerate();
        slots.find_map(|(slot, (was, now))| {
            let output = OutputNumber::from_slot(slot)?;
            match (was.setup.settled(), now.setup.settled()) {
                (was, now) if was == now => None,
                (Settled::Kind { kind, run, rate }, _) => Some(Command::SetOutput {
                    output,
                    kind,
                    universes: RunNumbers {
                        first: run.first(),
                        count: run.count(),
                    },
                    rate: Some(rate),
                }),
                (_, Settled::Kind { .. }) => Some(Command::RemoveOutput { output }),
                _ => None,
            }
        })
    }

    /// Each output's acceptable delay in µs, by number, as the wire shows them.
    pub const fn acceptable_delays_us(&self) -> &[Option<NonZeroU32>; MAX_OUTPUTS] {
        &self.acceptable_delays_us
    }

    /// Whether one output streams every universe from `first` to `last` as one run. An
    /// output changing kind must cover it before and after opening. A restart retains the old
    /// run on failure, so a patch must fit either outcome. A routed attachment never counts.
    pub fn streams(&self, first: u16, last: u16) -> bool {
        self.slots.iter().any(|slot| {
            slot.setup
                .settled()
                .stream()
                .is_some_and(|(_, run)| run.covers(first, last))
                && match slot.setup {
                    Setup::Settled(_) => true,
                    Setup::Switching { to, .. } => to.next().1.covers(first, last),
                }
        })
    }

    /// What each output sends: its number as a client counts it, its kind and its run. The
    /// kind is `None` for a device a test brought, which sends every channel. An output
    /// changing kind appears with its current and requested runs. The same holds for a
    /// restart until the new lane is ready.
    pub fn sends(&self) -> impl Iterator<Item = (u8, Option<OutputKind>, Run)> + '_ {
        (1_u8..).zip(&self.slots).flat_map(|(number, slot)| {
            let next = match slot.setup {
                Setup::Switching { to, .. } => {
                    let (kind, run, _) = to.next();
                    Some((Some(kind), run))
                }
                Setup::Settled(_) => None,
            };
            slot.setup
                .settled()
                .stream()
                .into_iter()
                .chain(next)
                .map(move |(kind, run)| (number, kind, run))
        })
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
        self.slots.get(output.slot()).copied()
    }

    /// What `output` has settled on: while it switches, what it switches from.
    fn settled(&self, output: OutputNumber) -> Settled {
        self.slot(output)
            .map_or(Settled::Empty, |slot| slot.setup.settled())
    }

    /// The first number that has no output and opens no device.
    fn free_output(&self) -> Option<OutputNumber> {
        (0..MAX_OUTPUTS)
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
        if let (Some(wire), Some(slot)) = (self.outputs.get_mut(index), self.slots.get_mut(index)) {
            *slot = change(*slot);
            *wire = slot.setup.settled().wire();
            // an output that shows nothing has no acceptable delay
            if wire.is_none()
                && let Some(delay) = self.acceptable_delays_us.get_mut(index)
            {
                *delay = None;
            }
        }
        self
    }
}
