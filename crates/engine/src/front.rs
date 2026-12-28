//! Command admission and installation. This is the engine front: it owns the project,
//! patch, plays reserved for admission, and output openings before the tick sees them.

use crate::blackout::{self, Blackout};
use crate::doctor_light::{self, DoctorLight, DoctorWaits};
use crate::fx_lane::LiveShow;
use crate::grabs::{Change as GrabSet, Changes, CueStart, Grabs, HeldPart, InFlight, NewCue};
use crate::lane::Lane;
use crate::*;
use cue_stacks::{CorrectedPhase, CueMove, Deed, Pass, PhaseMap, Plan, SongMaps};
use engine_core::record::PartKind;
use engine_core::{
    ActiveCues, BLACKOUT, ButtonDown, ButtonUp, CHANNELS, ChannelHold, ChannelSet, Cue, CueRow,
    Hands, Held, HoldName, LEVELS, LONG_PRESS, Light, Member, NameChange, PageSize, PaletteKind,
    PatchCommand, PhaseChange, PhaseEdit, RawChange, RecordOption, RowPress, StopWay, StoredLayout,
    Target, Transport, rows_after_back, rows_after_go,
};
use rig::{ControlLines, FieldPlan, Part, PatchEffect, Whole};
use std::collections::{BTreeMap, BTreeSet};

mod opening;
mod queue;
mod show;
mod undo;
use opening::{
    Abandon, Abandoned, DeviceSource, Lease, Opener, Recovery, Retry, Unfinished, free_elsewhere,
    on_their_way,
};
pub use opening::{Handoff, Open, Opened, Opening};
pub(crate) use opening::{LaneDelivery, free, recover};
use queue::CommandQueue;
pub(crate) use queue::Sent;
pub use show::{Replacement, ShowBase, ShowHandoff};
use undo::{Step, Steps};

/// Who sends: one per connection ([`Sender::hand`]), and the engine's own. What a hand
/// holds is its own, and goes in the next frame once the hand drops
/// ([`Sender::drop_hand`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Hand(pub(crate) u64);

impl Hand {
    /// The engine's own: [`Sender::begin`], [`Sender::send`] and [`Sender::admit`] send
    /// with it. Never given to a connection.
    pub const ENGINE: Self = Self(0);
}

/// A press on the button of a cue stack that a hand holds down (A 35, A 42): the settings
/// of the button at the press, whether the press started the cue stack, the play that the
/// release can stop, and when the press becomes a long press on the clock of the engine.
#[derive(Clone, Copy, Debug)]
struct Pressed {
    hand: Hand,
    stack: u16,
    press: Press,
    held: HeldPress,
    started: bool,
    /// The play that the press started, or the play of the cue stack that ran.
    play: Option<PlayId>,
    long: Duration,
}

/// What a hand did, as the front took it (RECORD-LIVE). Record live makes an action of a take from
/// it. An edit, Undo and a stop that a start causes are none, but each gives a new name.
#[derive(Clone, Copy, Debug)]
pub struct Done {
    /// When the press arrived at the engine.
    pub at: Duration,
    /// A snapshot that [applied](Snapshot::applied) as many commands has what it did.
    pub sent: u64,
    pub what: What,
}

/// The programmer let each of its values go, as Record does with those that it takes.
const NOTHING_HELD: Deed = Deed::Release {
    target: None,
    property: None,
};

#[derive(Clone, Copy, Debug)]
#[expect(
    clippy::large_enum_variant,
    reason = "a press makes one of these, and it waits in a short list"
)]
pub enum What {
    /// It changed a cue stack, a master or Blackout.
    Did(Deed),
    /// The Playhead of the open song has another course.
    Moved,
}

/// A value that lights hold in the programmer: the palette that gives it, and the group that it was
/// set on.
struct Kept {
    value: Value,
    palette: Option<(PaletteKind, Text)>,
    group: Option<Text>,
    lights: Vec<LightRun>,
}

/// What the lights show now, before the Grand Master, the group masters and Blackout (A 126).
#[derive(Clone)]
pub struct LightsNow(Arc<Shared>);

impl LightsNow {
    /// The value that the light `light` of `patch`, counted from 1, shows. `raw` gives the value that
    /// Channels holds on a channel, counted from 0 over the whole space. `None` for a light that no
    /// fixture has.
    pub fn light(
        &self,
        patch: &Patch,
        light: u16,
        raw: impl Fn(usize) -> Option<u8>,
    ) -> Option<Light> {
        let light = engine_core::LightNumber::new(light.checked_sub(1)?, Lights::MOST)?;
        let before = &self.0.before_masters;
        let fields = patch.fields(light)?;
        Some(fields.seen(|field| before.word(field, &raw), before.intensity(light)))
    }
}

pub struct Sender {
    /// Each [`Opening`] has a copy. The device calls wait for each other at its lock.
    open: Opener,
    /// An opening dropped unfinished sends its place back here ([`Lease`]).
    abandon: Abandon,
    abandoned: Abandoned,
    lanes: [Option<lane::Control>; MAX_OUTPUTS],
    generations: [u64; MAX_OUTPUTS],
    previous_outputs: [Option<PriorOutput>; MAX_OUTPUTS],
    retry: Retry,
    #[cfg(feature = "test-support")]
    lane_pause: Option<(OutputNumber, lane::StartPause)>,
    commands: CommandQueue,
    project: Project,
    /// Explicit routes brought by attach_route. The project carries only their bounds.
    routed: Arc<AttachedRoutes>,
    /// The fixtures, their lights and writers. Shared with readers as it is: a change
    /// makes a new one.
    patch: Arc<Patch>,
    /// The saved cue stacks. Shared with readers as they are: a change makes new ones.
    show: LiveShow,
    /// What Undo takes back (UNDO).
    steps: Steps,
    /// The cue stack that the last Record made (RECORD-RESULT). [`Self::follow_recorded`] ends it.
    /// The show file does not keep it.
    recorded: Option<u16>,
    /// The raw channels that the programmer holds until a cue takes them over, each with this cue and
    /// its value. A channel with another value is the hand's ([`Self::channel_waits`]).
    raw_until: BTreeMap<usize, (NewCue, u8)>,
    /// The song that opened last, with its phases. [`Self::current_song`] says whether it is open.
    last_song: Option<Arc<OpenSong>>,
    /// The song on each side of the crossfader ([`engine_core::Side::ALL`]), as VirtualDJ said last. One of
    /// them can be the open song too (DECK-SHOWS).
    sides: [Option<Arc<OpenSong>>; 2],
    /// The song of each side that has no show for want of room, and why. It counts only while
    /// PERFORM is on ([`Self::no_room`]).
    no_room: NoRoom,
    /// The plays queued for the tick thread, by slot: the tick thread's plays once it
    /// applied every command sent.
    plays: [Option<Live>; PLAYS],
    /// Visits booked for expanded light commands and retiring plans until their FIFO prefix completes.
    prefix_work: std::collections::VecDeque<(u64, PrefixWork)>,
    /// Bytes of immutable plans sent, including versions still waiting for reclamation.
    plan_bytes: u64,
    /// The generation of the last play started.
    generation: u32,
    /// The live grabs: those that still hold a light.
    grabs: Grabs,
    /// Where the grab boxes on their way to the tick go when this sender drops: the
    /// engine keeps them until its tick thread ended. One place.
    in_flight: rtrb::Producer<InFlight>,
    /// The generation of the last grab.
    grabbed: u32,
    /// The last hand given to a connection.
    hands: u64,
    /// The hands that are not gone.
    here: Vec<Hand>,
    /// The presses on buttons that the hands hold down, in the order of the presses.
    presses: Vec<Pressed>,
    /// The press that is admitted now ([`Sender::arrived`]).
    arrival: Option<Arrived>,
    /// What the hands did since the last [`Sender::take_done`].
    done: Vec<Done>,
    /// Who keeps Blackout on.
    blackout: Blackout,
    /// Who permitted the light of Doctor.
    doctor: DoctorLight,
    /// Boxes this sender sent back from the tick thread, so far. The free thread counts
    /// the ones it freed in `Shared::freed`.
    retired: u64,
    /// Of them, the devices: an opening waits for each (`Shared::devices_freed`).
    devices: u64,
    shared: Arc<Shared>,
    free: Thread,
    clock: Clock,
    /// Bounds for a new project and patch.
    universes: Universes,
}

enum PrefixWork {
    Plan(usize),
    Lights(usize),
}

/// When a press arrived at the engine ([`crate::OutputWaits::now`]), and the input that gave it.
#[derive(Clone, Copy, Debug)]
pub struct Arrived {
    pub at: Duration,
    /// `None` for a command that the engine gives itself.
    pub from: Option<PartKind>,
    /// The time from the press in the window to `at`, when the window told it.
    pub ago: Option<Duration>,
}

/// The arrival of a command that is queued at `at`: the one of its press, or `at` itself for a
/// command that no press gave.
fn arrival_of(press: Option<Arrived>, at: Duration) -> Arrived {
    press.unwrap_or(Arrived {
        at,
        from: None,
        ago: None,
    })
}

/// A stopped output still permits a final frame. After a tick failure no command can apply.
fn require_tick(life: &EngineLife) -> Result<(), Refusal> {
    if life.get() == life::Life::TickFailed {
        Err(Refusal::TickFailed)
    } else {
        Ok(())
    }
}

/// What a command brings the tick thread, made before it is sent.
pub(crate) enum Brings {
    Nothing,
    /// An opened device on its own thread, for `Attach`.
    Device(LaneDelivery),
    /// Take a live device from another output or universe, with the same frame size.
    Reuse {
        from: OutputNumber,
        span: Span,
    },
    /// An accepted route change to the same adapter, in its new lane.
    Reroute(LaneDelivery, bool),
    /// Tell the opener when prior attachments passed the tick and reclaimer.
    Probe(Arc<AtomicBool>),
    /// The field table of the patch, for `Fields`.
    Fields(FieldPlan),
    /// The grab changes of one press, for `Grabs`: nothing goes back, the front keeps
    /// them until the tick applied them.
    Grabs(Changes),
    /// The plan of a play, for `Start` and `Plan`, with the cue that moved or went in it since
    /// the plan before.
    Plan(Version, Option<CueMove>),
}

/// What goes back from the tick thread, to be freed on the free thread.
#[expect(
    dead_code,
    reason = "held only to be dropped on the free thread, never read"
)]
pub(crate) enum Retired {
    Probe(Arc<AtomicBool>),
    Device(Box<Lane>),
    Fields(FieldPlan),
    Plan(Arc<Plan>),
}

/// Why a command was not queued: refused, or the engine's outputs stopped (T13).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Unsent {
    Refused(Refusal),
    /// The outputs stopped ([`Sender::stop_outputs`]): an output switch is not published.
    Stopping,
}

impl From<Refusal> for Unsent {
    fn from(reason: Refusal) -> Self {
        Self::Refused(reason)
    }
}

/// What came of [`Sender::begin`].
pub enum Begun {
    /// Queued for the very next wake.
    Queued,
    /// Patched as `fixture`, its writers queued for the very next wake.
    Patched { fixture: u16 },
    /// The cue stack plays as `play` from the very next wake.
    Started { play: PlayId },
    /// The grab holds from the very next wake.
    Grabbed { grab: GrabId },
    /// The desk shows this layout: Undo took back a change of it, or it is new.
    Layout(StoredLayout),
    /// A device must be opened first: [`Opening::open`], then [`Sender::finish`].
    Opening(Opening),
}

/// The project, the patch and the show as the front had them: what a command is
/// prepared against, without the front ([`Sender::base`]).
///
/// ```text
/// under the lock: base  -->  off it: prepare (check, compile, measure the file)  -->  under the lock: admit
///                                     another client's press is admitted meanwhile      the base still the front's, or Stale
/// ```
#[derive(Clone)]
pub struct Base {
    reservations: [Option<Live>; PLAYS],
    project: Project,
    pending: [Option<PriorOutput>; MAX_OUTPUTS],
    routed: Arc<AttachedRoutes>,
    patch: Arc<Patch>,
    show: Arc<Show>,
    locked: bool,
    /// The open song: This song and the corrections of the phases are for it.
    song: Option<Arc<OpenSong>>,
    /// The place of the Playhead, which only the engine thread knows ([`Base::at_playhead`]).
    playhead: Option<Duration>,
    /// The audio hash of the song of the Song list that a command names, which only the server
    /// knows ([`Base::linking`]).
    linked: Option<[u8; 32]>,
    /// The step that Undo takes back.
    step: Option<Arc<Step>>,
}

/// Only explicit attachments need a span list here. A run from `SetOutput` supplies its own span.
#[derive(Clone, Default)]
struct AttachedRoutes([Option<Arc<[Span]>>; MAX_OUTPUTS]);

impl AttachedRoutes {
    /// Refuse a route edit that moves or discards a byte belonging to a patched fixture.
    fn check_edit(
        &self,
        patch: &Patch,
        project: &Project,
        output: OutputNumber,
        after: &[Span],
    ) -> Result<(), Refusal> {
        let run;
        let before = match project.output(output) {
            Some(ProjectOutput::Kind { kind, universes }) => {
                run = universes.span(outputs::limits(kind).whole);
                std::slice::from_ref(&run)
            }
            Some(ProjectOutput::Attached { universes }) => {
                run = universes.span(outputs::Limits::RAW.whole);
                self.0
                    .get(output.slot())
                    .and_then(Option::as_deref)
                    .unwrap_or(std::slice::from_ref(&run))
            }
            None => return Ok(()),
        };
        if before == after {
            return Ok(());
        }
        let mut patched: Vec<_> = patch
            .fixtures()
            .into_iter()
            .map(|fixture| {
                let start = u32::from(fixture.universe - 1) * ADDRESSES as u32
                    + u32::from(fixture.address - 1);
                (start..start + u32::from(fixture.channels), fixture.fixture)
            })
            .collect();
        // Patched fixtures do not overlap, so their ends are also in address order.
        patched.sort_unstable_by_key(|(range, _)| range.start);
        let mut next = after.iter().copied().peekable();
        for mut old in before.iter().copied() {
            while old.len > 0 {
                // Walk the two streams in step, stopping at each span boundary.
                let len = next.peek().map_or(old.len, |new| old.len.min(new.len));
                if next.peek().is_none_or(|new| old.start != new.start) {
                    let first = patched.partition_point(|(range, _)| range.end <= old.start);
                    if let Some((range, fixture)) = patched.get(first)
                        && range.start < old.start + len
                    {
                        return Err(Refusal::StreamsFixture { fixture: *fixture });
                    }
                }
                old.start += len;
                old.len -= len;
                if let Some(new) = next.peek_mut() {
                    new.start += len;
                    new.len -= len;
                    if new.len == 0 {
                        next.next();
                    }
                }
            }
        }
        Ok(())
    }

    /// A patch added during an open must fit both the current and requested routes.
    fn check_patch(&self, patch: &Patch, project: &Project) -> Result<(), Refusal> {
        if let Some((_, reason)) = patch.unstreamed(project) {
            return Err(reason);
        }
        for (number, kind, run) in project.sends() {
            if let (Ok(output), Some(kind)) = (OutputNumber::try_from(number), kind) {
                self.check_edit(
                    patch,
                    project,
                    output,
                    &[run.span(outputs::limits(kind).whole)],
                )?;
            }
        }
        Ok(())
    }
}

#[derive(Clone, Copy)]
struct PriorOutput {
    number: OutputNumber,
    generation: u64,
}

impl PriorOutput {
    /// The project as it was before this output's switch: the project goes back to what
    /// the switch replaced (`Restore`). With nothing to go back to, it stays.
    fn restore(self, project: Project) -> Project {
        project
            .update(ProjectEvent::Restore {
                output: self.number,
            })
            .map_or(project, |(restored, _)| restored)
    }
}

/// An immutable project revision. A published cutover becomes visible at the
/// same output generation in both the project and the sampled engine state.
#[derive(Clone, Copy)]
pub struct ProjectView {
    project: Project,
    previous: [Option<PriorOutput>; MAX_OUTPUTS],
}

impl ProjectView {
    /// Whether publishing these two revisions changes an output descriptor or an output's
    /// acceptable delay.
    pub fn same_outputs(&self, other: &Self) -> bool {
        self.project.outputs() == other.project.outputs()
            && self.project.acceptable_delays_us() == other.project.acceptable_delays_us()
    }

    /// Each output the engine opened, as the show file keeps it: while one switches,
    /// what it switches from ([`Project::kept_outputs`]).
    pub fn kept_outputs(&self) -> impl Iterator<Item = (OutputNumber, OutputKind, Run, Rate)> {
        self.project.kept_outputs()
    }

    pub fn at(&self, snapshot: &Snapshot) -> Project {
        let mut project = self.project;
        for (slot, prior) in self.previous.iter().enumerate() {
            if let Some(old) = prior
                && snapshot.generation(slot) == old.generation
            {
                project = old.restore(project);
            }
        }
        project
    }
}

/// A command checked and compiled against its [`Base`], for [`Sender::admit`].
pub struct Prepared {
    base: Base,
    /// The project once admitted.
    project: Project,
    change: Change,
    /// The number of the step of Undo that it is a part of ([`Prepared::part_of`]).
    step: Option<u32>,
}

/// What a prepared command changes, made before it is admitted.
enum Change {
    Nothing,
    /// The front refuses it for this reason.
    Refused(Refusal),
    Send(EngineCommand),
    /// `dark` is the last frame of the output, or `None` when it sends no more frame.
    RemoveOutput {
        output: OutputNumber,
        dark: Option<Box<[u8]>>,
    },
    /// The level of the group master at `slot`.
    GroupMaster {
        slot: usize,
        level: u8,
    },
    /// Execute locked when `on`, or unlocked.
    Lock {
        on: bool,
    },
    /// The Record option of the programmer.
    RecordOption {
        option: RecordOption,
    },
    /// Who keeps Blackout on: the front decides with who asks.
    Blackout {
        on: bool,
        press: Press,
    },
    /// The system took the press with Hybrid.
    BlackoutLost,
    Open {
        output: OutputNumber,
        kind: OutputKind,
        universes: Run,
        rate: Rate,
    },
    /// The raw channels of these sets, by universe counted from 0, take the hold.
    Channels {
        sets: Vec<(u16, ChannelSet)>,
        hold: ChannelHold,
    },
    /// Another patch, other cue stacks or values of the programmer.
    Edit(Box<Edit>),
    /// The show as it was before `step`, which `change` gives back.
    Undo {
        step: Arc<Step>,
        change: Box<Change>,
    },
    /// The layout as the desk showed it before a change of it.
    KeepLayout(StoredLayout),
    /// The show in which the stored layout `from` has the name `to`, or is gone.
    NameLayout {
        show: Arc<Show>,
        from: Text,
        to: Option<Text>,
    },
    /// The values of the programmer, read when the change is admitted.
    Record,
    /// The values of the programmer, read when the change is admitted, as a new cue after
    /// the last cue of the cue stack `stack`.
    RecordCue {
        stack: u16,
    },
    /// The values of the programmer, read when the change is admitted, as a cue of the open song
    /// with the Playhead at `playhead` (SONG-CUES). `now` is the place of the Playhead when the change
    /// is admitted: it says whether the cue gives light already.
    RecordSongCue {
        song: [u8; 32],
        playhead: Duration,
        now: Duration,
    },
    /// The stores of Update or 1 of them, on top of `edit`: all of them, or none.
    Stores {
        edit: Box<Edit>,
        stores: Vec<Store>,
    },
    StartStack {
        stack: u16,
        priority: PriorityLevel,
        when: When,
        plan: Arc<Plan>,
        at_once: bool,
        level: u8,
    },
    /// A press on the button of `stack` goes down: its cue stack, if it starts, at
    /// `priority` with `plan` and `start`, and the settings of the button.
    PressButton {
        stack: u16,
        priority: PriorityLevel,
        plan: Arc<Plan>,
        press: Press,
        held: HeldPress,
        start: When,
    },
    /// The press on the button of `stack` comes up.
    ReleaseButton {
        stack: u16,
    },
    /// The fader of `stack` moves to `level`: its cue stack, if it starts, at `priority`
    /// with `plan`.
    SetFader {
        stack: u16,
        priority: PriorityLevel,
        plan: Arc<Plan>,
        level: u8,
    },
    PlayLevel {
        play: PlayId,
        level: u8,
    },
    /// The cue stack `stack` goes to its next cue, or starts with Cue 1: at `priority` with
    /// `plan`.
    Go {
        stack: u16,
        priority: PriorityLevel,
        plan: Arc<Plan>,
    },
    /// Back in the row of `play`: the row of its cue stack when `row` is `None` (A 147).
    Back {
        play: PlayId,
        row: Option<CueRow>,
    },
    /// Go in the row `row` of `play` (A 147).
    GoRow {
        play: PlayId,
        row: CueRow,
    },
    StopPlay {
        play: PlayId,
    },
    /// The cue stack `stack` stops in Execute, or in the take of the open song.
    StopStack {
        stack: u16,
    },
    ReleaseHold {
        play: PlayId,
    },
    ReleaseAll,
    /// Every property when `property` is `None`: the Release of the programmer. It also lets
    /// the raw channels of `channels` go.
    ReleaseProperty {
        target: Box<Target>,
        property: Option<Property>,
        runs: Vec<LightRun>,
        channels: Vec<(u16, ChannelSet)>,
        fade: Duration,
    },
    /// Each value of the programmer goes, read when the change is admitted (RELEASE-NOTHING).
    ReleaseHeld {
        fade: Duration,
    },
}

/// What the programmer stores, read when the change is admitted.
enum Store {
    /// The values of `property` that the programmer holds on the lights of `runs`, read when
    /// the change is admitted, as values of the cue `cue` of the cue stack `stack`
    /// (UPDATE-CUE).
    UpdateCue {
        stack: u16,
        cue: u16,
        property: Property,
        runs: Vec<LightRun>,
    },
    /// The values that the programmer holds on the raw channels of `sets`, read when the
    /// change is admitted, as channel values of the cue (UPDATE-ADD).
    UpdateCueChannels {
        stack: u16,
        cue: u16,
        sets: Vec<(u16, ChannelSet)>,
    },
    /// The positions that the programmer holds on the lights of `runs`, read when the
    /// change is admitted, as the position palette `name`.
    PositionPalette { name: Text, runs: Vec<LightRun> },
}

impl Prepared {
    /// The edit is a part of the step `step` of Undo: the edits of one hand with the number of the
    /// last step join it. `None` for a step of its own.
    #[must_use]
    pub fn part_of(self, step: Option<u32>) -> Self {
        Self { step, ..self }
    }

    /// The Playhead is at `playhead` when the edit is admitted. It can have jumped since the press.
    #[must_use]
    pub fn admitted_at(mut self, playhead: Duration) -> Self {
        if let Change::RecordSongCue { now, .. } = &mut self.change {
            *now = playhead;
        }
        self
    }

    /// Plan bytes that snapshot history will pin if this edit is admitted.
    /// Measured outside the sender lock, against the same base admission checks.
    pub fn replaced_plan_bytes(&self) -> usize {
        self.change
            .show()
            .map_or(0, |show| self.base.show.replaced_bytes(show))
    }
}

impl Change {
    /// The show that an edit, or Undo of one, puts in place of those of now.
    fn show(&self) -> Option<&Show> {
        if let Self::Undo { change, .. } = self {
            change.show()
        } else if let Self::Edit(edit) = self {
            edit.show.as_ref()
        } else if let Self::Stores { edit, .. } = self {
            edit.show.as_ref()
        } else {
            None
        }
    }

    /// Whether Lock protects what it changes (Q23): the layout of Execute, the mappings and the
    /// stored layouts, and each part of the show that it takes out.
    fn protected(&self) -> bool {
        if let Self::Edit(edit) = self {
            edit.protected
        } else if let Self::Undo { step, .. } = self {
            step.protected
        } else {
            matches!(self, Self::NameLayout { .. })
        }
    }
}

/// Another patch, other cue stacks or values of the programmer, made before it is admitted. All of it
/// goes in one chunk of the queue, or nothing ([`Sender::install`]).
#[derive(Default)]
struct Edit {
    /// `None` when it stays.
    patch: Option<Arc<Patch>>,
    /// `None` when they stay.
    show: Option<Show>,
    /// What it does to the engine besides, in this order.
    effects: Vec<PatchEffect>,
    /// The plans that are not right on the new patch: a play that keeps one refuses the edit.
    invalid: Vec<Arc<Plan>>,
    /// The show that go: each play of them ends.
    gone: Vec<u16>,
    /// The cue that goes, comes or takes another place (CUE-REMOVE, CUE-ORDER), or the cue stack
    /// in which each cue goes on from its place, as after a new Speed (CELL-SPEED).
    moved: Option<CueMove>,
    /// What a press on a value or on a palette does in the programmer (RECORD-LIVE).
    holds: Option<Deed>,
    /// What it does to the name of a group or a palette.
    names: Option<NameChange>,
    /// The layout that comes, for the desk to show.
    added: Option<StoredLayout>,
    /// [`Change::protected`].
    protected: bool,
}

impl Edit {
    /// `show` with the setting that `command` gives the tick.
    fn setting(show: Show, command: EngineCommand) -> Self {
        Self {
            effects: vec![PatchEffect::Send(command)],
            ..Self::from(show)
        }
    }

    fn moving(show: Show, moved: CueMove) -> Self {
        Self {
            moved: Some(moved),
            ..Self::from(show)
        }
    }
}

impl From<Store> for Change {
    fn from(store: Store) -> Self {
        Self::Stores {
            edit: Box::default(),
            stores: vec![store],
        }
    }
}

impl From<Show> for Edit {
    fn from(show: Show) -> Self {
        Self {
            show: Some(show),
            ..Self::default()
        }
    }
}

/// What `command` does in the programmer, for a take of a song.
fn held_by(command: &PatchCommand) -> Option<Deed> {
    let palette = |kind, target, palette, fade| {
        Some(Deed::Palette {
            kind,
            palette,
            target,
            fade,
        })
    };
    if let PatchCommand::Grab { target, value } = *command {
        Some(Deed::Value { target, value })
    } else if let PatchCommand::ApplyPalette {
        target,
        palette: name,
        fade,
    } = *command
    {
        palette(PaletteKind::Colour, target, name, fade)
    } else if let PatchCommand::ApplyPositionPalette {
        target,
        palette: name,
        fade,
    } = *command
    {
        palette(PaletteKind::Position, target, name, fade)
    } else {
        None
    }
}

impl<E: Into<Edit>> From<E> for Change {
    fn from(edit: E) -> Self {
        Self::Edit(Box::new(edit.into()))
    }
}

/// Keep the old stream in the patch checks until T9, including overlap with
/// independent switches on other outputs. Project already checks both sides of
/// a pending SetOutput. Explicit routes cannot guarantee a cross-universe stream.
fn check_pending_patch(
    patch: &Patch,
    mut project: Project,
    pending: &[Option<PriorOutput>; MAX_OUTPUTS],
    routed: &AttachedRoutes,
) -> Result<(), Refusal> {
    routed.check_patch(patch, &project)?;
    for (slot, old) in pending.iter().enumerate() {
        let Some(old) = old else { continue };
        let output = old.number;
        let next = project.output(output);
        project = old.restore(project);
        match next {
            Some(ProjectOutput::Kind { kind, universes }) => {
                project = project
                    .update(ProjectEvent::Client(Command::SetOutput {
                        output,
                        kind,
                        universes: RunNumbers {
                            first: universes.first(),
                            count: universes.count(),
                        },
                        rate: None,
                    }))?
                    .0;
            }
            Some(ProjectOutput::Attached { .. }) | None => {
                // a route attached now: the old run is no stream to count on either
                if routed.0.get(slot).is_some_and(Option::is_some)
                    && let Some(
                        ProjectOutput::Kind { universes, .. }
                        | ProjectOutput::Attached { universes },
                    ) = project.output(output)
                {
                    project = project
                        .update(ProjectEvent::Routed {
                            output,
                            bounds: universes,
                        })?
                        .0;
                }
            }
        }
    }
    if pending.iter().any(Option::is_some) {
        routed.check_patch(patch, &project)?;
    }
    Ok(())
}

/// The frame of `output` with the rig at rest in Blackout.
fn at_rest(project: &Project, patch: &Patch, output: OutputNumber) -> Option<Box<[u8]>> {
    let span = match project.output(output)? {
        ProjectOutput::Kind { kind, universes } => universes.span(outputs::limits(kind).whole),
        ProjectOutput::Attached { universes } => universes.span(outputs::Limits::RAW.whole),
    };
    let mut dark = vec![0; span.len as usize].into_boxed_slice();
    for channel in patch.prepare().configured() {
        if let Some(at) = channel.at.checked_sub(span.start)
            && let Some(byte) = dark.get_mut(at as usize)
        {
            *byte = channel.rest_in_blackout();
        }
    }
    Some(dark)
}

impl Base {
    /// Checks `command` against this base and makes what it changes: a calculation,
    /// which may take long (a patch measures its show file, a cue stack compiles). `library`
    /// is where `Patch` looks up its fixture. Nothing is queued until it is admitted.
    pub fn prepare(&self, command: Command, library: &[Fixture]) -> Result<Prepared, Refusal> {
        let (project, effect) = self.project.update(ProjectEvent::Client(command))?;
        // Check an output edit against the run it will actually install. The
        // pending project stays conservative for other clients' patch edits.
        let checked = match effect {
            Some(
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
            ) => {
                let limits = outputs::limits(kind);
                limits.check(universes, Some(rate))?;
                // the show file keeps the outputs in their own room: a patch and cue stacks
                // that leave it the room (`fits_cues`) leave room for every output
                self.patch.fits_cues(self.show.rows())?;
                self.routed.check_edit(
                    &self.patch,
                    &self.project,
                    output,
                    &[universes.span(limits.whole)],
                )?;
                Some(project.update(ProjectEvent::Opened { output, kind })?.0)
            }
            Some(ProjectEffect::Send(EngineCommand::RemoveOutput { .. })) => Some(project),
            Some(
                ProjectEffect::Send(_)
                | ProjectEffect::GroupMaster { .. }
                | ProjectEffect::Lock { .. }
                | ProjectEffect::RecordOption { .. }
                | ProjectEffect::Blackout { .. }
                | ProjectEffect::BlackoutLost
                | ProjectEffect::Show(_)
                | ProjectEffect::Undo
                | ProjectEffect::Patch(_)
                | ProjectEffect::Channels { .. }
                | ProjectEffect::Release { .. },
            )
            | None => None,
        };
        if let Some((fixture, _)) = checked.and_then(|p| self.patch.unstreamed(&p)) {
            return Err(Refusal::StreamsFixture { fixture });
        }
        let change = match effect {
            None => Change::Nothing,
            Some(ProjectEffect::Send(EngineCommand::RemoveOutput { output })) => {
                Change::RemoveOutput {
                    output,
                    dark: self.dark_frame(output),
                }
            }
            Some(ProjectEffect::Send(command)) => Change::Send(command),
            Some(ProjectEffect::GroupMaster { group, level }) => Change::GroupMaster {
                slot: self.patch.group_master_slot(group.as_str())?,
                level,
            },
            Some(ProjectEffect::Lock { on }) => Change::Lock { on },
            Some(ProjectEffect::RecordOption { option }) => Change::RecordOption { option },
            Some(ProjectEffect::Blackout { on, press }) => Change::Blackout { on, press },
            Some(ProjectEffect::BlackoutLost) => Change::BlackoutLost,
            Some(ProjectEffect::Show(command)) => self.stack(command)?,
            Some(ProjectEffect::Undo) => return self.undo(),
            Some(ProjectEffect::Patch(engine_core::PatchCommand::Release {
                target,
                property,
                fade,
            })) => Change::ReleaseProperty {
                target: Box::new(target),
                property: Some(property),
                runs: self.patch.runs(target)?,
                channels: vec![],
                fade,
            },
            Some(ProjectEffect::Release {
                target: Some(target),
                fade,
            }) => Change::ReleaseProperty {
                target: Box::new(target),
                property: None,
                runs: self.patch.runs(target)?,
                channels: self.patch.channel_sets(target, None)?,
                fade,
            },
            Some(ProjectEffect::Release { target: None, fade }) => Change::ReleaseHeld { fade },
            Some(ProjectEffect::Channels {
                target,
                channels,
                hold,
            }) => Change::Channels {
                sets: self.patch.channel_sets(target, Some(&channels))?,
                hold,
            },
            Some(ProjectEffect::Patch(command)) => {
                let names = self.patch.name_change(&command);
                let protected = names.is_some_and(NameChange::removes);
                if protected {
                    self.unlocked()?;
                }
                let (patch, mut effects) =
                    self.patch
                        .update_with_cues(command, library, self.show.rows())?;
                // and a change of the patch that would make one is refused
                if let Some(patch) = &patch {
                    check_pending_patch(patch, project, &self.pending, &self.routed)?;
                }
                // as is one that would leave a saved cue stack naming nothing. Remove fixture
                // takes the lights of the fixture out of each cue (FR2.1), each cue follows a
                // change of the names with its values, and another type or mode takes the
                // values of the fixture to its new lights (A 227).
                let gone = effects.iter().find_map(|effect| {
                    if let PatchEffect::Gone { lights } = effect {
                        Some(*lights)
                    } else {
                        None
                    }
                });
                let show = patch
                    .as_ref()
                    .map(|new| match (gone, command) {
                        (_, engine_core::PatchCommand::ChangeType { fixture, .. }) => {
                            let show = self.show.retyped(fixture, &self.patch, new)?;
                            new.fits_cues(show.rows())?;
                            Ok(show)
                        }
                        (Some(lights), _) => self.show.without_lights(lights, new),
                        (None, _) => match names {
                            Some(change) => {
                                let show = self.show.after(change, &self.patch, new)?;
                                new.fits_cues(show.rows())?;
                                Ok(show)
                            }
                            None => self.show.rebind(new),
                        },
                    })
                    .transpose()?;
                let invalid = patch
                    .as_ref()
                    .map_or(Ok(Vec::new()), |new| self.invalid_on(new))?;
                // also when no channel is held: a raw channel that is in its Fade ends it
                effects.extend(patch.iter().flat_map(|new| self.patch.raw_to(new)));
                Change::from(Edit {
                    patch: patch.map(Arc::new),
                    show,
                    effects,
                    invalid,
                    holds: held_by(&command),
                    names,
                    protected,
                    ..Edit::default()
                })
            }
            Some(ProjectEffect::Keep {
                output,
                kind: _,
                universes,
                rate,
            }) => Change::Send(EngineCommand::Attach {
                output,
                universes,
                rate,
            }),
            Some(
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
                },
            ) => Change::Open {
                output,
                kind,
                universes,
                rate,
            },
        };
        Ok(Prepared {
            base: self.clone(),
            project,
            change,
            step: None,
        })
    }

    /// The plans that are not right on the patch `new`. A new colour of a palette, new options of a
    /// fixture and a new name keep the lights and fields of each plan, and give only new words:
    /// each running cue stack takes them (Q21).
    fn invalid_on(&self, new: &Patch) -> Result<Vec<Arc<Plan>>, Refusal> {
        let mut invalid = Vec::new();
        if self.patch.same_lights(new) {
            return Ok(invalid);
        }
        // A press can start or stop any saved root while this prepare runs.
        // Check its bindings, and those of earlier versions a stop could freeze.
        for stack in self.show.numbers() {
            let plan = self.show.plan(stack)?;
            if !plan.bindings_match(new) {
                invalid.push(plan);
            }
        }
        for live in self.reservations.iter().flatten() {
            for version in live.versions() {
                if !version.plan.bindings_match(new) {
                    invalid.push(Arc::clone(&version.plan));
                }
            }
        }
        Ok(invalid)
    }

    /// The last frame of `output` when the operator removes it. `None` when another output feeds
    /// the same device with at least as many universes: the device stays lit.
    fn dark_frame(&self, output: OutputNumber) -> Option<Box<[u8]>> {
        if let ProjectOutput::Kind { kind, universes } = self.project.output(output)?
            && self.project.kept_outputs().any(|(other, sends, run, _)| {
                other != output && sends.same_device(kind) && run.count() >= universes.count()
            })
        {
            return None;
        }
        at_rest(&self.project, &self.patch, output)
    }

    /// The show, for a change that Lock protects: `Locked` while Execute is locked.
    fn unlocked(&self) -> Result<&Show, Refusal> {
        if self.locked {
            Err(Refusal::Locked)
        } else {
            Ok(&self.show)
        }
    }

    /// The edit that `edit` makes of the show, a change that Lock protects.
    fn protected<E: Into<Edit>>(
        &self,
        edit: impl FnOnce(&Show) -> Result<E, Refusal>,
    ) -> Result<Change, Refusal> {
        Ok(Change::from(Edit {
            protected: true,
            ..edit(self.unlocked()?)?.into()
        }))
    }

    /// The show of this base.
    pub fn show(&self) -> &Show {
        &self.show
    }

    /// The edit that puts `pass` into the take `take` of a song ([`Show::with_recorded`]). No command
    /// says it: Record live makes it. The front refuses it when the plans have no room for the
    /// values of the programmer in it.
    pub fn prepare_take(&self, song: [u8; 32], take: u16, pass: &Pass, plays: bool) -> Prepared {
        let show = (self.show).with_recorded(song, take, pass, plays, &self.patch);
        Prepared {
            base: self.clone(),
            project: self.project,
            change: show.map_or_else(Change::Refused, Change::from),
            step: None,
        }
    }

    /// This base with the Playhead of the open song at `playhead`.
    #[must_use]
    pub fn at_playhead(self, playhead: Duration) -> Self {
        Self {
            playhead: Some(playhead),
            ..self
        }
    }

    /// This base with `song` as the song whose Song link a command sets, `None` when the Song list
    /// has no song at the place that the command names.
    #[must_use]
    pub fn linking(self, song: Option<[u8; 32]>) -> Self {
        Self {
            linked: song,
            ..self
        }
    }

    /// Prepares the stores of Update as one change: the front makes all of `commands`, in their
    /// order, or none. `NotACommand` for a command that is no store.
    pub fn prepare_stores(&self, commands: &[Command]) -> Result<Prepared, Refusal> {
        // each palette of a colour is on the base with the palettes before it
        let mut after = self.clone();
        let (mut edit, mut stores) = (Edit::default(), Vec::new());
        for command in commands {
            let change = after.prepare(*command, &[])?.change;
            if let Change::Stores { stores: more, .. } = change {
                stores.extend(more);
            } else if let (Command::StoreColourPalette { .. }, Change::Edit(palette)) =
                (command, change)
            {
                if let Some(patch) = &palette.patch {
                    after.patch = Arc::clone(patch);
                }
                if let Some(show) = &palette.show {
                    after.show = Arc::new(show.clone());
                }
                edit = Edit {
                    patch: palette.patch,
                    show: palette.show,
                    ..edit
                };
            } else {
                return Err(Refusal::NotACommand);
            }
        }
        Ok(Prepared {
            base: self.clone(),
            project: self.project,
            change: Change::Stores {
                edit: Box::new(edit),
                stores,
            },
            step: None,
        })
    }

    /// The show after the change that `change` makes of the phases of the open song.
    fn with_phase_change(
        &self,
        change: impl FnOnce(&PhaseMap) -> PhaseChange,
    ) -> Result<Show, Refusal> {
        let (song, data) = self.open_phases()?;
        (self.show).with_phase_change(song, data, change(data))
    }

    /// The audio hash of the open song, and its phases as its data gives them.
    fn open_phases(&self) -> Result<(&[u8; 32], &PhaseMap), Refusal> {
        let song = self.song.as_ref().ok_or(Refusal::NotACommand)?;
        let data = song.phases(&self.show).ok_or(Refusal::NotACommand)?;
        Ok((&song.hash, data))
    }

    /// One change of the cue stacks of the phases (SONG-SHOW).
    fn phase_edit(&self, edit: PhaseEdit) -> Result<Change, Refusal> {
        let song = self.song.as_ref().map(|song| &song.hash);
        Ok((self.show).with_phase_edit(song, edit, &self.patch)?.into())
    }

    /// The button of the cue stack `stack` goes down, with `press` in place of its setting "Press".
    fn press_button(&self, stack: u16, press: Option<Press>) -> Result<Change, Refusal> {
        let button = self.show.button(stack).ok_or(Refusal::NoSuchStack)?;
        Ok(Change::PressButton {
            stack,
            priority: self.show.priority(stack),
            plan: self.show.plan(stack)?,
            press: press.unwrap_or(button.press),
            held: button.held,
            start: button.start,
        })
    }

    fn stack(&self, command: Command) -> Result<Change, Refusal> {
        Ok(match command {
            Command::RemoveStack { stack } => self.protected(|show| {
                Ok(Edit {
                    gone: vec![stack],
                    ..show.remove(stack)?.into()
                })
            })?,
            Command::Record => Change::Record,
            Command::RecordCue { stack } => Change::RecordCue { stack },
            Command::RecordSongCue => Change::RecordSongCue {
                song: self.song.as_ref().ok_or(Refusal::NotACommand)?.hash,
                playhead: self.playhead.ok_or(Refusal::NotACommand)?,
                now: self.playhead.ok_or(Refusal::NotACommand)?,
            },
            Command::RemoveCue { stack, cue } => self.protected(|show| {
                let (show, moved) = show.move_cue((stack, cue), None, &self.patch)?;
                Ok(Edit::moving(show, moved))
            })?,
            Command::MoveCue { stack, cue, to } => {
                let (show, moved) = self.show.move_cue((stack, cue), Some(to), &self.patch)?;
                Edit::moving(show, moved).into()
            }
            Command::UpdateCue {
                stack,
                cue,
                target,
                property,
            } => Change::from(Store::UpdateCue {
                stack,
                cue,
                property,
                runs: self.patch.runs(target)?,
            }),
            Command::UpdateCueChannels {
                stack,
                cue,
                fixture,
                channels,
            } => Change::from(Store::UpdateCueChannels {
                stack,
                cue,
                sets: (self.patch).channel_sets(Target::Fixture { fixture }, Some(&channels))?,
            }),
            Command::ReferCue { stack, to } => {
                let show = self.show.refer(stack, to, &self.patch)?;
                self.patch.fits_cues(show.rows())?;
                Edit::moving(show, CueMove::in_place(stack)).into()
            }
            Command::SetPositionPalette { name, members } => {
                let members = members.fitting()?;
                Change::from(Store::PositionPalette {
                    name: name.given(Refusal::InvalidName)?,
                    runs: members
                        .as_slice()
                        .iter()
                        .map(|member| self.patch.member(*member))
                        .collect::<Result<Vec<_>, _>>()?,
                })
            }
            Command::MoveButton { stack, page, cell } => {
                self.protected(|show| show.move_button(stack, page, cell))?
            }
            Command::SetButtonSize {
                stack,
                columns,
                rows,
            } => self.protected(|show| show.size_button(stack, columns, rows))?,
            Command::SetPageSize {
                page,
                columns,
                rows,
            } => self.protected(|show| show.size_page(page, PageSize(columns, rows)))?,
            Command::AddPage => self.protected(|show| show.add_page())?,
            Command::SetPageName { page, name } => self.show.name_page(page, name)?.into(),
            Command::RemovePage { page } => self.protected(|show| {
                let (show, gone) = show.remove_page(page)?;
                Ok(Edit {
                    gone,
                    ..Edit::from(show)
                })
            })?,
            Command::PutControl {
                page,
                cell,
                control,
            } => self.protected(|show| show.put_control(page, cell, control, &self.patch))?,
            Command::RemoveControl { page, cell } => {
                self.protected(|show| Ok(show.without_control(page, cell)))?
            }
            Command::SetButtonPress { stack, press } => {
                self.protected(|show| show.set_press(stack, press))?
            }
            Command::SetHeldPress { stack, held } => {
                self.protected(|show| show.set_held(stack, held))?
            }
            Command::SetPlayback { stack, playback } => {
                self.protected(|show| show.set_playback(stack, playback))?
            }
            Command::SetButtonStart { stack, start } => {
                self.protected(|show| show.set_start(stack, start))?
            }
            Command::SetPriorityLevel { stack, priority } => Edit::setting(
                self.show.prioritise(stack, priority)?,
                EngineCommand::Priority { stack, priority },
            )
            .into(),
            Command::SetFadeIn {
                stack,
                cue,
                seconds,
            } => {
                let show = self.show.fade_in((stack, cue), seconds, &self.patch)?;
                self.patch.fits_cues(show.rows())?;
                show.into()
            }
            Command::SetHold {
                stack,
                cue,
                seconds,
            } => {
                let show = self.show.hold((stack, cue), seconds, &self.patch)?;
                self.patch.fits_cues(show.rows())?;
                show.into()
            }
            Command::AddFx { stack, cue, group } => {
                let show = self.show.add_fx((stack, cue), group, &self.patch)?;
                self.patch.fits_cues(show.rows())?;
                show.into()
            }
            Command::SetFx {
                stack,
                cue,
                at,
                change,
            } => {
                let show = (self.show).change_fx((stack, cue), at, change, &self.patch)?;
                self.patch.fits_cues(show.rows())?;
                show.into()
            }
            Command::RemoveFx { stack, cue, at } => {
                let show = self.show.remove_fx((stack, cue), at, &self.patch)?;
                self.patch.fits_cues(show.rows())?;
                show.into()
            }
            Command::MoveFx { stack, cue, at, to } => {
                let show = (self.show).move_fx((stack, cue), (at, to), &self.patch)?;
                self.patch.fits_cues(show.rows())?;
                show.into()
            }
            Command::SetNote { stack, cue, note } => {
                let show = self.show.note((stack, cue), note)?;
                self.patch.fits_cues(show.rows())?;
                show.into()
            }
            Command::SetFadeOut { stack, seconds } => {
                self.show.with_fade_out(stack, seconds, &self.patch)?.into()
            }
            Command::SetTiming { stack, timing } => {
                self.show.with_timing(stack, timing, &self.patch)?.into()
            }
            Command::SetChaseOrder { stack, order } => self
                .show
                .with_chase_order(stack, order, &self.patch)?
                .into(),
            Command::SetSpeed { stack, speed } => Edit::moving(
                self.show.with_speed(stack, speed, &self.patch)?,
                CueMove::in_place(stack),
            )
            .into(),
            Command::PutPhaseStack { cell, stack, alone } => {
                self.phase_edit(PhaseEdit::Put { cell, stack, alone })?
            }
            Command::LinkSong { stack, .. } => {
                let song = self.linked.ok_or(Refusal::NotACommand)?;
                self.show.with_song_link(song, stack)?.into()
            }
            Command::RemovePhaseStack { cell, stack } => {
                self.phase_edit(PhaseEdit::Remove { cell, stack })?
            }
            Command::SetNoHit { of, on } => self.phase_edit(PhaseEdit::NoHit { of, on })?,
            Command::SetInstead { of, on } => self.phase_edit(PhaseEdit::Instead { of, on })?,
            Command::CorrectPhase { change } => self.with_phase_change(|_| change)?.into(),
            Command::DiscardCorrections => {
                let (song, data) = self.open_phases()?;
                self.show.with_no_draft(song, data).into()
            }
            Command::LabelPlayhead { label } => {
                let playhead = self.playhead.ok_or(Refusal::NotACommand)?;
                let put = |data: &PhaseMap| PhaseChange::Put {
                    at: u32::try_from(data.bar_of(playhead)).unwrap_or(u32::MAX),
                    label,
                };
                self.with_phase_change(put)?.into()
            }
            Command::SelectGrid { grid } => {
                let song = self.song.as_ref().ok_or(Refusal::NotACommand)?;
                (self.show)
                    .with_selected_grid(&song.hash, &song.maps, grid)?
                    .into()
            }
            Command::EditSongCues { edit } => {
                let song = self.song.as_ref().ok_or(Refusal::NotACommand)?;
                let data = song.phases(&self.show);
                (self.show)
                    .with_song_cue_edit(&song.hash, data, self.playhead, edit, &self.patch)?
                    .into()
            }
            Command::EditTake { take, edit } => {
                (self.show).with_take_edit(take, edit, &self.patch)?.into()
            }
            Command::ChooseTake { take } => {
                let song = self.song.as_ref().ok_or(Refusal::NotACommand)?;
                (self.show)
                    .with_chosen_take(song.hash, take, &self.patch)?
                    .into()
            }
            Command::SetTimeUnit { stack, unit } => {
                self.show.with_time_unit(stack, unit, &self.patch)?.into()
            }
            Command::SetSoloGroup { stack, group } => {
                self.show.with_solo_group(stack, group)?.into()
            }
            Command::SetName { stack, name } => self.show.with_name(stack, name)?.into(),
            Command::SetStackColour { stack, colour } => {
                self.show.with_colour(stack, colour)?.into()
            }
            Command::Place { members, act } => self
                .show
                .with_placed(members.as_slice(), act, &self.patch)?
                .into(),
            Command::PlaceAsGroup { group, apart } => self
                .show
                .with_placed_as_group(group.as_str(), apart, &self.patch)?
                .into(),
            Command::ShapeStrip { members, act } => self
                .show
                .with_strip_shaped(members.as_slice(), act, &self.patch)?
                .into(),
            Command::EditRoom(edit) => self.show.with_room_edited(edit, &self.patch)?.into(),
            Command::SetDefaultFadeOut { seconds } => {
                self.show.with_default_fade_out(seconds).into()
            }
            Command::SetAudioInput { input } => self.show.with_audio_input(input).into(),
            Command::SetReportPeriod { period } => self.show.with_vdj_report_period(period).into(),
            Command::StoreLayout(layout) => self.protected(|show| show.with_layout(layout))?,
            Command::AddLayout(layout) => self.protected(|show| {
                let (show, added) = show.with_added_layout(layout)?;
                Ok(Edit {
                    added: Some(added),
                    ..show.into()
                })
            })?,
            Command::RenameLayout { from, to } => Change::NameLayout {
                show: Arc::new(self.unlocked()?.with_layout_renamed(&from, to)?),
                from,
                to: Some(to),
            },
            // it has its default regions again, and its changes in Undo stay
            Command::RemoveLayout { name } if Show::is_built_in(&name) => {
                self.protected(|show| Ok(show.without_layout(&name)))?
            }
            Command::RemoveLayout { name } => Change::NameLayout {
                show: Arc::new(self.unlocked()?.without_layout(&name)),
                from: name,
                to: None,
            },
            Command::KeepLayout(layout) => Change::KeepLayout(layout),
            Command::MapControl(mapping) => {
                self.protected(|show| show.with_mapping(mapping, &self.patch))?
            }
            Command::SetMapping {
                profile,
                control,
                shift,
                change,
            } => self.protected(|show| show.change_mapping(&profile, &control, shift, change))?,
            Command::UnmapControl {
                profile,
                control,
                shift,
            } => self.protected(|show| Ok(show.without_mapping(&profile, &control, shift)))?,
            Command::StartStack {
                stack,
                when,
                at_once,
                level,
            } => {
                let plan = self.show.plan(stack)?;
                Change::StartStack {
                    stack,
                    priority: self.show.priority(stack),
                    when,
                    plan,
                    at_once,
                    level,
                }
            }
            Command::PressButton { stack } => self.press_button(stack, None)?,
            Command::PressMapping { stack, press } => self.press_button(stack, Some(press))?,
            Command::ReleaseButton { stack } => Change::ReleaseButton { stack },
            Command::SetFader { stack, level } => Change::SetFader {
                stack,
                priority: self.show.priority(stack),
                plan: self.show.plan(stack)?,
                level,
            },
            Command::SetPlayLevel { play, level } => Change::PlayLevel { play, level },
            Command::Go { stack } => Change::Go {
                stack,
                priority: self.show.priority(stack),
                plan: self.show.plan(stack)?,
            },
            Command::Back { play } => Change::Back { play, row: None },
            Command::GoRow { play, level, stack } => Change::GoRow {
                play,
                row: CueRow { level, stack },
            },
            Command::BackRow { play, level, stack } => Change::Back {
                play,
                row: Some(CueRow { level, stack }),
            },
            Command::StopPlay { play } => Change::StopPlay { play },
            Command::StopStack { stack } => Change::StopStack { stack },
            Command::ReleaseHold { play } => Change::ReleaseHold { play },
            Command::ReleaseAll => Change::ReleaseAll,
            Command::SetOtherEnd { other_end } => {
                self.patch.fits_cues(self.show.rows())?;
                let rules = MixRules { other_end };
                Edit::setting(self.show.with_rules(rules), EngineCommand::Rules { rules }).into()
            }
            Command::SetInternalTempo { bpm } => {
                Edit::setting(self.show.with_tempo(bpm), EngineCommand::Feed { bpm }).into()
            }
            Command::SetTempoSource { source } => Edit::setting(
                self.show.with_tempo_source(source),
                EngineCommand::Select { source },
            )
            .into(),
            Command::SetBeatOffset { offset } => Edit::setting(
                self.show.with_beat_offset(offset),
                EngineCommand::Offset { offset },
            )
            .into(),
            Command::SetStartOnAudio { on } => Edit::setting(
                self.show.with_start_on_audio(on),
                EngineCommand::StartOnAudio { on },
            )
            .into(),
            Command::SetBpmRange { range } => Edit::setting(
                self.show.with_bpm_range(range),
                EngineCommand::BpmRange { range },
            )
            .into(),
            Command::SetChannel { .. }
            | Command::ReleaseChannel { .. }
            | Command::ReleaseChannels
            | Command::SetChannels { .. }
            | Command::ReleaseFixtureChannels { .. }
            | Command::Blackout { .. }
            | Command::BlackoutLost
            | Command::SetMaster { .. }
            | Command::AddGroupMaster { .. }
            | Command::RemoveGroupMaster { .. }
            | Command::SetGroupMaster { .. }
            | Command::SetOutput { .. }
            | Command::AddOutput { .. }
            | Command::RemoveOutput { .. }
            | Command::SetAcceptableDelay { .. }
            | Command::Patch { .. }
            | Command::PatchMany { .. }
            | Command::PatchStrip { .. }
            | Command::PatchPanel { .. }
            | Command::Move { .. }
            | Command::ChangeType { .. }
            | Command::Unpatch { .. }
            | Command::Rename { .. }
            | Command::SetOption { .. }
            | Command::SetIntensity { .. }
            | Command::SetColour { .. }
            | Command::ReleaseIntensity { .. }
            | Command::ReleaseColour { .. }
            | Command::SetProperty { .. }
            | Command::ReleaseProperty { .. }
            | Command::Release { .. }
            | Command::SetGroup { .. }
            | Command::SetColourPalette { .. }
            | Command::StoreColourPalette { .. }
            | Command::ApplyPalette { .. }
            | Command::ApplyPositionPalette { .. }
            | Command::RenameGroup { .. }
            | Command::RemoveGroup { .. }
            | Command::RenamePalette { .. }
            | Command::RemovePalette { .. }
            | Command::SetGroupGrid { .. }
            | Command::MoveInGroup { .. }
            | Command::SetRecordOption { .. }
            | Command::Undo
            | Command::LockExecute { .. }
            | Command::TapTempo => {
                return Err(Refusal::NotACommand);
            }
        })
    }
}

/// The command number identifies the precise plan that supplied a frozen sample.
#[derive(Clone)]
pub(crate) struct Version {
    pub(crate) play: PlayId,
    pub(crate) sent: u64,
    pub(crate) plan: Arc<Plan>,
}

/// The open song (SONG-SHOW): its audio hash, and its phases on each grid that its data gives.
#[derive(PartialEq)]
struct OpenSong {
    hash: [u8; 32],
    maps: SongMaps,
}

impl OpenSong {
    /// Its phases on the grid that counts in `show`: `None` while its data gives no grid.
    fn phases(&self, show: &Show) -> Option<&PhaseMap> {
        self.maps.counts(show.selected_grid(&self.hash))
    }
}

/// A Save of the phases of the open song: the song with its data from before the Save, and the show
/// that the Save has.
pub struct SaveOfPhases {
    song: Arc<OpenSong>,
    show: Arc<Show>,
}

/// The song on each side of the crossfader that has no show for want of room, by its audio hash, and
/// why (DECK-SHOWS).
pub type NoRoom = [Option<([u8; 32], Refusal)>; 2];

/// The songs whose shows can play: the open song, and the song on each side of the crossfader.
#[derive(Clone, Copy)]
struct Songs<'a> {
    open: Option<&'a OpenSong>,
    sides: [Option<&'a OpenSong>; 2],
}

impl<'a> Songs<'a> {
    /// The song with the audio hash `hash`.
    fn with(self, hash: &[u8; 32]) -> Option<&'a OpenSong> {
        let mut songs = self
            .open
            .into_iter()
            .chain(self.sides.into_iter().flatten());
        songs.find(|song| song.hash == *hash)
    }

    fn is_open(self, hash: &[u8; 32]) -> bool {
        self.open.is_some_and(|open| open.hash == *hash)
    }

    /// Whether the song with the audio hash `hash` has a show in `show`: the open song always has
    /// one, and a song on a deck only its own ([`Show::has_own_show`]).
    fn have_show(self, hash: &[u8; 32], show: &Show) -> bool {
        self.is_open(hash) || (self.with(hash).is_some() && show.has_own_show(hash))
    }
}

/// What a play plays: a saved cue stack, or the show of the song with this audio hash (SONG-PLAY-RUN,
/// A 168, DECK-SHOWS). So the show goes on when its song opens, and when another song opens while a
/// deck plays it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Source {
    Stack(u16),
    Song([u8; 32]),
}

impl Source {
    /// The saved cue stack: `None` for the show of a song, which is no saved cue stack.
    const fn stack(self) -> Option<u16> {
        match self {
            Self::Stack(stack) => Some(stack),
            Self::Song(_) => None,
        }
    }

    /// The song whose show it is.
    const fn song(self) -> Option<[u8; 32]> {
        match self {
            Self::Stack(_) => None,
            Self::Song(song) => Some(song),
        }
    }

    /// The plan of it in `show`, with the data that `songs` have: none for a song that has no show.
    fn plan(self, show: &Show, songs: Songs<'_>) -> Result<Arc<Plan>, Refusal> {
        match self {
            Self::Stack(stack) => show.plan(stack),
            Self::Song(hash) => songs
                .with(&hash)
                .filter(|_| songs.have_show(&hash, show))
                .map(|song| show.song_show(&hash, song.phases(show)))
                .ok_or(Refusal::NotACommand),
        }
    }
}

#[derive(Clone)]
struct Live {
    play: PlayId,
    source: Source,
    /// Where the play is once the tick applied each command sent. The front runs before the tick, so
    /// it does not know when a waiting play launched ([`Live::sends`]), and the tick says it, and
    /// what a play did by itself ([`Sender::reap`]).
    state: PlayState<(), ()>,
    /// The work of the play goes first into the part of Record (RECORD-ROOM): Record started
    /// it, or Play again had no other room for it.
    recorded: bool,
    current: Version,
    /// The cue of each row of Go and Back, counted from 0, as the tick has it once it applied
    /// every command sent (FX-ITEM).
    rows: [u16; LEVELS],
    /// The number of the last Go or Back, and the FX that still fade out after it beside those of
    /// `rows`: each keeps its place until its fade ends (FX-ITEM).
    leaving: (u64, usize),
    /// A once-use can finish just before a pending plan swap. The tick publishes
    /// the version it kept before acknowledging that FIFO prefix.
    earlier: Option<Arc<Vec<Version>>>,
}

impl Live {
    /// The front sends `event`. A waiting play can have launched by now, and its slot and its work
    /// stay booked until the tick says that it ended: so for the front it launched.
    fn sends(&mut self, event: PlayEvent<()>) {
        self.state = (self.state.after(PlayEvent::Launch))
            .and_then(|launched| launched.after(event))
            .unwrap_or(self.state);
    }

    /// A press in the row `row` of Go and Back of this play, the row of its cue stack when `row` is
    /// `None`: only while it plays, and only when the play shows this row with this cue stack
    /// (A 55, A 147). The tick steps the same rows, so `rows` goes on with it.
    fn row(&self, row: Option<CueRow>) -> Option<RowPress> {
        let row = match row {
            Some(row) => row,
            None => CueRow {
                level: 0,
                stack: self.source.stack()?,
            },
        };
        let plan = &self.current.plan;
        let active = ActiveCues {
            cues: self.rows,
            ..ActiveCues::default()
        };
        (plan.rows(active).nth(usize::from(row.level)))
            .filter(|shown| shown.stack == row.stack)
            .and_then(|shown| plan.go_cues(shown.stack))
            .and_then(|cues| self.state.press(self.play, row, cues))
    }

    /// What a Go sends to this play: the move of the row `row` to its next cue ([`Self::row`]),
    /// with the cue of each row after it. Any other play ignores Go.
    fn go_of(&self, row: Option<CueRow>) -> Option<(EngineCommand, [u16; LEVELS])> {
        let press = self.row(row)?;
        let rows = rows_after_go(self.rows, press.step())?;
        Some((EngineCommand::Go(press), rows))
    }

    /// What a Back sends to this play: the move of the row `row` to the cue before
    /// ([`Self::row`]), with the cue of each row after it. Any other play ignores Back.
    fn back_of(&self, row: Option<CueRow>) -> Option<(EngineCommand, [u16; LEVELS])> {
        let press = self.row(row)?;
        let rows = rows_after_back(self.rows, press.step())?;
        Some((EngineCommand::Back(press), rows))
    }

    /// The places of FX that the play takes, the kept versions of it and the FX that still fade
    /// out after a Go or Back included (FX-ITEM).
    fn fx_places(&self) -> usize {
        let places = self.versions().map(|v| v.plan.fx_places(self.rows));
        places.max().unwrap_or(0) + self.leaving.1
    }

    fn versions(&self) -> impl Iterator<Item = &Version> {
        core::iter::once(&self.current).chain(self.earlier.iter().flat_map(|v| v.iter()))
    }

    /// The versions that stay with the play after a publish of `show`, with the songs `songs`: a
    /// playing play that gets a new plan lets its current version go, unless the tick can
    /// keep it (`keeps`) when the play ends by itself before the tick takes the new plan.
    fn versions_after(
        &self,
        show: Option<&Show>,
        songs: Songs<'_>,
        keeps: bool,
    ) -> impl Iterator<Item = &Version> {
        let replaced = !(keeps && self.current.plan.ends())
            && show.is_some_and(|show| self.new_plan(show, songs, None).is_some());
        self.versions().skip(usize::from(replaced))
    }

    /// The plan that a publish of `show` gives the play with the songs `songs`: `None`
    /// when it keeps its plan, because its state takes none, because its plan stays the same or because
    /// `show` has no plan for it. After `moved` a play of its cue stack gets an equal plan too,
    /// because the place of the cue that it shows can be another.
    fn new_plan(&self, show: &Show, songs: Songs<'_>, moved: Option<CueMove>) -> Option<Arc<Plan>> {
        if !self.state.takes_plan() {
            return None;
        }
        let plan = self.source.plan(show, songs).ok()?;
        let plan = plan.after(&self.current.plan);
        let shows = moved.is_some_and(|moved| plan.uses(moved.stack));
        (shows || plan != self.current.plan).then_some(plan)
    }

    fn work(&self) -> usize {
        self.versions().map(|v| v.plan.work()).max().unwrap_or(0)
    }

    /// A once-use may finish at a FIFO event before the frame installs its replacement.
    fn work_after_edit(&self, plan: &Plan) -> usize {
        if self.current.plan.ends() {
            self.work().max(plan.work())
        } else {
            plan.work()
        }
    }

    /// Once released, only a possible natural end before the release can still sample.
    /// An explicit stop books its terminal sample when the Keep command is queued.
    fn work_before_release(&self) -> usize {
        if !self.state.holds_sample() && self.current.plan.ends() {
            self.work()
        } else {
            0
        }
    }

    fn wake_work(&self) -> usize {
        if self.state.holds_sample() {
            self.work()
        } else {
            cue_stacks::play_work(self.work())
        }
    }
}

impl Drop for Sender {
    /// The grab boxes on their way to the tick go to the engine, which frees them after
    /// its tick thread ended: the tick never frees a box.
    fn drop(&mut self) {
        // one place and one drop: it always fits
        let _ = self.in_flight.push(self.grabs.in_flight());
    }
}

impl Sender {
    /// The sender, and where its drop leaves the grab boxes on their way to the tick:
    /// the engine keeps that end until its tick thread ended.
    #[expect(
        clippy::too_many_arguments,
        reason = "each is another part of the engine that starts"
    )]
    pub(crate) fn new(
        universes: Universes,
        open: Open,
        retry: Retry,
        commands: rtrb::Producer<Sent>,
        shared: Arc<Shared>,
        free: Thread,
        clock: Clock,
        show: LiveShow,
    ) -> (Self, rtrb::Consumer<InFlight>) {
        let (abandon, abandoned) = std::sync::mpsc::channel();
        let (in_flight, kept) = rtrb::RingBuffer::new(1);
        let sender = Self {
            open: Opener(Arc::new(open.into())),
            abandon,
            abandoned,
            lanes: std::array::from_fn(|_| None),
            generations: [0; MAX_OUTPUTS],
            previous_outputs: [None; MAX_OUTPUTS],
            retry,
            #[cfg(feature = "test-support")]
            lane_pause: None,
            commands: CommandQueue::new(commands, universes),
            project: Project::new(universes),
            routed: Arc::default(),
            patch: Arc::new(Patch::new(
                universes,
                LIGHTS,
                Whole(|kind| outputs::limits(kind).whole),
            )),
            show,
            steps: Steps::default(),
            recorded: None,
            raw_until: BTreeMap::new(),
            sides: [None, None],
            no_room: [None, None],
            last_song: None,
            plays: std::array::from_fn(|_| None),
            prefix_work: Default::default(),
            plan_bytes: 0,
            generation: 0,
            grabs: Grabs::new(),
            in_flight,
            grabbed: 0,
            hands: 0,
            here: Vec::new(),
            presses: Vec::new(),
            arrival: None,
            done: Vec::new(),
            blackout: Blackout::new(),
            doctor: DoctorLight::default(),
            retired: 0,
            devices: 0,
            shared,
            free,
            clock,
            universes,
        };
        (sender, kept)
    }

    /// An output still transferring its device cannot begin another output edit.
    fn check_handoff(&self, output: OutputNumber) -> Result<(), Refusal> {
        if self
            .lanes
            .get(output.slot())
            .and_then(Option::as_ref)
            .is_some_and(lane::Control::waits_to_serve)
        {
            return Err(Refusal::Opening);
        }
        Ok(())
    }

    /// Queues a command for the very next wake, or says why not. Nothing changes on a
    /// refusal. `SetOutput` opens its device here and waits for it: a caller that must
    /// not wait uses [`Sender::begin`], [`Opening::open`] and [`Sender::finish`]. With no
    /// library: `Patch` is refused (`NoSuchFixture`), use [`Sender::begin`] for it.
    pub fn send(&mut self, command: Command) -> Result<(), Unsent> {
        match self.begin(command, &[])? {
            Begun::Queued
            | Begun::Patched { .. }
            | Begun::Started { .. }
            | Begun::Grabbed { .. }
            | Begun::Layout(_) => Ok(()),
            Begun::Opening(opening) => self.finish(opening.open()),
        }
    }

    /// Checks `command` against the project and sends what follows. `library` is where
    /// `Patch` looks up its fixture. [`Begun::Opening`] when a device must be opened
    /// first: until [`Sender::finish`] the output is `Opening`. Prepares and admits in
    /// one step: a caller that shares the front behind a lock prepares without it
    /// ([`Sender::base`], [`Base::prepare`], [`Sender::admit`]).
    pub fn begin(&mut self, command: Command, library: &[Fixture]) -> Result<Begun, Refusal> {
        self.begin_as(Hand::ENGINE, command, library)
    }

    /// [`Sender::begin`], sent by `hand`: what it holds is its own.
    pub fn begin_as(
        &mut self,
        hand: Hand,
        command: Command,
        library: &[Fixture],
    ) -> Result<Begun, Refusal> {
        self.take_back_abandoned();
        let prepared = self.base().prepare(command, library)?;
        self.admit_as(hand, prepared)
    }

    /// The own lines `text` of the operator for the controls, for an engine that has no show yet: it
    /// reads them at its start.
    pub fn use_controls(&mut self, text: &str) {
        let lines = ControlLines::shipped().with_own(text);
        self.patch = Arc::new(self.patch.emptied().with_controls(lines));
    }

    /// Holds each of `values` on the lights of its target, all in one frame. A target that does not
    /// have the property stays as it is. The first refusal when no target takes its value.
    pub fn hold(&mut self, values: &[(Target, Value)]) -> Result<(), Refusal> {
        self.hold_moved(values, None)
    }

    /// [`Self::hold`] for a hand that moved only the part `moved` of each value, when it is given:
    /// the other parts keep their values from Channels.
    pub fn hold_moved(
        &mut self,
        values: &[(Target, Value)],
        moved: Option<Part>,
    ) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        self.take_back_abandoned();
        self.reap();
        let mut grabs = Vec::with_capacity(values.len());
        let mut taken = Vec::with_capacity(values.len());
        let mut refused = None;
        for &(target, value) in values {
            match (self.patch).update(PatchCommand::Grab { target, value }, &[]) {
                Ok((_, effects)) => {
                    grabs.extend(effects);
                    taken.push(Deed::Value { target, value });
                }
                Err(reason) => refused = refused.or(Some(reason)),
            }
        }
        if let Some(reason) = refused.filter(|_| grabs.is_empty()) {
            return Err(reason);
        }
        self.last_hand(&mut grabs, moved);
        self.publish(grabs, None, None, &[], None)?;
        self.follow_recorded();
        for deed in taken {
            self.did(What::Did(deed));
        }
        Ok(())
    }

    /// The last hand wins (ALL-FADERS): each channel that a value of `effects` drives lets go of its
    /// value from Channels, also where the value gives the rest. With `moved`, only the channels of
    /// this part.
    fn last_hand(&self, effects: &mut Vec<PatchEffect>, moved: Option<Part>) {
        let raw = &self.commands.desk().raw;
        let gone = raw.leave(self.driven(effects, moved), Duration::ZERO);
        let gone = gone.into_iter().map(EngineCommand::Raw);
        effects.splice(0..0, gone.map(PatchEffect::Send));
    }

    /// The channels that the grabs of `effects` drive, also where a value gives the rest. With `moved`,
    /// only the channels of this part.
    fn driven<'a>(
        &'a self,
        effects: &'a [PatchEffect],
        moved: Option<Part>,
    ) -> impl Iterator<Item = usize> + 'a {
        let channels = effects.iter().filter_map(move |effect| match effect {
            PatchEffect::Grab { value, runs, .. } => {
                Some(self.patch.channels_given(runs, value.property(), moved))
            }
            PatchEffect::Patched { .. }
            | PatchEffect::Fields(_)
            | PatchEffect::Send(_)
            | PatchEffect::Release { .. }
            | PatchEffect::Gone { .. }
            | PatchEffect::Rebind { .. } => None,
        });
        channels.flatten()
    }

    /// Admits with `press` a press that `arrived` at the engine: Load counts each command that it
    /// queues from there, with its wait for the front.
    pub fn arrived<T>(&mut self, arrived: Arrived, press: impl FnOnce(&mut Self) -> T) -> T {
        self.arrival = Some(arrived);
        let admitted = press(self);
        self.arrival = None;
        admitted
    }

    /// What the programmer holds, as the presses that give it again with no Fade (RECORD-LIVE).
    pub fn programmer(&self) -> Vec<Deed> {
        let mut held: Vec<Kept> = Vec::new();
        for grab in self.grabs.again() {
            let PatchEffect::Grab {
                value,
                mut runs,
                palette,
                group,
                ..
            } = grab
            else {
                continue;
            };
            // The controls come last. One that a palette gives comes again with the palette, on each
            // light whose colour is from it.
            if let (Some(number), Property::Control(_)) = (palette, value.property()) {
                let name = self.patch.palette_name(PaletteKind::Colour, number);
                let gives = name.map(|name| (PaletteKind::Colour, name));
                let of_palette = |light| {
                    (held.iter())
                        .filter(|kept| kept.palette.is_some() && kept.palette == gives)
                        .any(|kept| grabs::lights(&kept.lights).any(|its| its == light))
                };
                runs = grabs::selected(&runs, |light| !of_palette(light));
                if runs.is_empty() {
                    continue;
                }
            }
            let palette = palette.and_then(|number| {
                let kind = match value.property() {
                    Property::Colour => PaletteKind::Colour,
                    Property::Position => PaletteKind::Position,
                    Property::Intensity | Property::Gobo(_) | Property::Control(_) => return None,
                };
                // the palette gives each of its parts that a light shows, so each light holds them
                let parts = (self.patch.colour_palette(number))
                    .filter(|_| kind == PaletteKind::Colour)
                    .map(|(_, parts)| parts.held());
                let whole = |part| {
                    let part = Property::Control(part);
                    !self.patch.shows(&runs, part)
                        || grabs::lights(&runs).all(|light| self.grabs.holds(light, part))
                };
                (parts.is_none_or(|parts| parts.iter().all(whole)))
                    .then_some((kind, self.patch.palette_name(kind, number)?))
            });
            // a position palette has a grab for each head
            let same = held.iter_mut().find(|other| {
                palette.is_some() && (other.palette, other.group) == (palette, group)
            });
            match same {
                Some(other) => other.lights.extend(runs),
                None => held.push(Kept {
                    value,
                    palette,
                    group,
                    lights: runs,
                }),
            }
        }
        let press = |kept: Kept| {
            let target = self.patch.target_of(kept.group, &kept.lights)?;
            Some(match kept.palette {
                Some((kind, palette)) => Deed::Palette {
                    kind,
                    palette,
                    target,
                    fade: Duration::ZERO,
                },
                None => Deed::Value {
                    target,
                    value: kept.value,
                },
            })
        };
        held.into_iter().filter_map(press).collect()
    }

    /// What the hands did since the last call, in the order in which the front took it.
    pub fn take_done(&mut self) -> Vec<Done> {
        std::mem::take(&mut self.done)
    }

    /// The front keeps `what` the press that is admitted now did, after it queued it.
    fn did(&mut self, what: What) {
        if let What::Did(deed) = what
            // a start took its things in its own chunk ([`Self::start_at`])
            && !matches!(deed, Deed::On { .. })
        {
            self.take_over(deed);
        }
        self.note(what);
    }

    /// [`Self::did`] of what is no press: the hand takes nothing from the take.
    fn note(&mut self, what: What) {
        self.done.push(Done {
            at: arrival_of(self.arrival, self.clock.now()).at,
            sent: self.commands.sent(),
            what,
        });
    }

    /// Whether `deed` lets each of the values `name` go that the take holds (RECORD-LIVE).
    fn lets_go(&self, deed: Deed, name: HoldName) -> bool {
        let Deed::Release { target, property } = deed else {
            return false;
        };
        let song = self.song_shows().next();
        let held = song.and_then(|song| song.current.plan.held(name));
        let Some(mut lights) = held else {
            return false;
        };
        let runs = target.map(|target| self.patch.runs(target).unwrap_or_default());
        // the runs of a target do not touch, and the lights of a cue count from 1
        let has = |(light, count): (u16, u16)| {
            let inside = |run: &LightRun| {
                let first = run.first().index() + 1;
                first <= light && light + count <= first + run.count()
            };
            runs.as_ref().is_none_or(|runs| runs.iter().any(inside))
        };
        property.is_none_or(|property| property == name.property) && lights.all(has)
    }

    /// Whether the take of the open song had `thing` in the last frame (RECORD-LIVE).
    fn take_has(&self, thing: Held) -> bool {
        self.shared
            .before_masters
            .take()
            .any(|other| other == thing)
    }

    /// What the hand takes from the take of the open song with `deed`, each thing with its level
    /// (RECORD-LIVE).
    fn taken(&self, deed: Deed) -> Vec<(Held, Option<u8>)> {
        let of = |thing| {
            let level = match thing {
                Held::Modifier(slot) => (self.master_of(deed))
                    .filter(|(of, _)| *of == slot)
                    .map(|(_, level)| Some(level)),
                Held::Stack(stack) => {
                    let runs = self.runs(stack).is_some();
                    deed.takes((stack, runs), |stack| self.show.solo_group(stack))
                }
                Held::Values(name) => self.lets_go(deed, name).then_some(None),
            };
            level.map(|level| (thing, level))
        };
        self.shared.before_masters.take().filter_map(of).collect()
    }

    /// The hand takes from the take of the open song each thing that `deed` changes. A press for which
    /// the take would show its light on asks [`Self::room_to_take`] first.
    fn take_over(&mut self, deed: Deed) {
        for taken in self.taken(deed) {
            let (command, brings) = hand_takes(taken);
            let _ = self.push(command, brings);
        }
    }

    /// `QueueFull` unless the queue has `places` for a press and 1 for each thing that its `deed` takes
    /// from the take, and unless the hand has a place for each value that `deed` lets go. A press asks
    /// before it changes anything.
    fn room_to_take(&self, places: usize, deed: Deed) -> Result<(), Refusal> {
        let taken = self.taken(deed);
        let is_values = |(thing, _): &&(Held, Option<u8>)| matches!(thing, Held::Values(_));
        let values = taken.iter().filter(is_values).count();
        if values > 0 && self.shared.before_masters.gone() + values > Hands::OF_A_PASS {
            return Err(Refusal::QueueFull);
        }
        self.room(places + taken.len(), 0)
    }

    /// The modifier slot that `deed` sets, and its level.
    fn master_of(&self, deed: Deed) -> Option<(usize, u8)> {
        let (thing, level) = deed.master()?;
        let slot = thing.modifier(|group| self.patch.group_master_slot(group.as_str()).ok())?;
        Some((slot, level))
    }

    /// A new hand, for one connection.
    pub fn hand(&mut self) -> Hand {
        self.hands += 1;
        let hand = Hand(self.hands);
        self.here.push(hand);
        hand
    }

    /// `hand` is gone: what it holds goes in the next frame. Each button that it holds
    /// comes up as at its release ([`Press::up`]), then its Blackout goes. Each let-go
    /// kept a place in the queue since the hand first held it, so it is never refused
    /// for room.
    pub fn drop_hand(&mut self, hand: Hand) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        self.here.retain(|here| *here != hand);
        self.reap();
        let show: Vec<u16> = self
            .presses
            .iter()
            .filter(|pressed| pressed.hand == hand)
            .map(|pressed| pressed.stack)
            .collect();
        for stack in show {
            self.release_button(hand, stack)?;
        }
        if self.doctor.is_of(hand) {
            self.end_doctor()?;
        }
        self.blackout(hand, blackout::Event::Drops)
    }

    /// Why Doctor can have no light now. `None` when a press can permit it.
    pub fn doctor_waits(&mut self) -> Option<DoctorWaits> {
        self.reap();
        let plays = self.plays.iter().any(Option::is_some);
        DoctorWaits::of(
            plays,
            self.commands.desk().master,
            self.blackout.hold().dark(),
            self.commands.desk().perform,
        )
    }

    /// `hand` permits the light of Doctor. It keeps a place in the queue for the end of the light,
    /// so nothing that ends it is refused for room. A hand that is gone permits nothing: its request
    /// can wait while its window closes, and then nothing would end the light.
    pub fn permit_doctor(&mut self, hand: Hand) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        if !self.here.contains(&hand) {
            return Err(Refusal::NotACommand);
        }
        if self.doctor_waits().is_some() {
            return Err(Refusal::DoctorNeedsQuiet);
        }
        if !self.doctor.is_permitted() {
            self.room(1, 0)?;
            self.commands.keep(1);
        }
        self.doctor.permit(hand);
        Ok(())
    }

    /// Whether the light of Doctor is still permitted.
    pub fn doctor_is_permitted(&self) -> bool {
        self.doctor.is_permitted()
    }

    /// Doctor gives each fixture of `lights` its values, and no other fixture a light. Nothing
    /// changes once the permission ended.
    pub fn light_doctor(&mut self, lights: &[(String, Light)]) -> Result<(), Refusal> {
        if !self.doctor.is_permitted() {
            return Ok(());
        }
        let commands = doctor_light::shows(&self.patch, lights).into_iter();
        self.push_all(commands.map(|each| (each, Brings::Nothing)).collect(), &[])
    }

    /// The light of Doctor and its permission end.
    pub fn end_doctor(&mut self) -> Result<(), Refusal> {
        let Some(end) = self.doctor.end() else {
            return Ok(());
        };
        self.doctor_ended();
        self.push(end, Brings::Nothing)
    }

    /// The Grand Master takes `level`. Below full it ends the light of Doctor.
    fn set_master(&mut self, level: u8) -> Result<(), Refusal> {
        let deed = Deed::Master { level };
        self.room_to_take(1, deed)?;
        self.push(EngineCommand::Master { level }, Brings::Nothing)?;
        self.did(What::Did(deed));
        if level < u8::MAX {
            self.end_doctor()?;
        }
        Ok(())
    }

    /// The permission ends, and its place in the queue is free.
    fn doctor_ended(&mut self) {
        self.commands.give_back(1);
        self.doctor.ended();
    }

    /// Tells the tick who keeps Blackout on after `event` from `hand`, when that changes.
    /// A press that goes down keeps a place for its end too; refused
    /// (`QueueFull`), nothing changes.
    ///
    /// It is a press also when it changes nothing but the take has Blackout, and it needs the room to
    /// take it (RECORD-LIVE).
    fn blackout(&mut self, hand: Hand, event: blackout::Event) -> Result<(), Refusal> {
        let step = self.blackout.step(hand, event, self.clock.now());
        let was = self.blackout.hold();
        let takes = event.is_press() && self.take_has(Held::Modifier(BLACKOUT));
        let changes = step.hold != was;
        let (before, after) = step.presses();
        // a press that comes up kept its place
        if takes && after >= before {
            self.room(3, 0)?;
        }
        if after > before && self.commands.slots() < after - before + usize::from(changes) {
            return Err(Refusal::QueueFull);
        }
        self.commands.give_back(before);
        self.commands.keep(after);
        if changes {
            let hold = step.hold;
            if let Err(refused) = self.push(EngineCommand::Blackout { hold }, Brings::Nothing) {
                self.commands.give_back(after);
                self.commands.keep(before);
                return Err(refused);
            }
        }
        self.blackout.take(step);
        let on = self.blackout.hold().dark();
        if on {
            self.end_doctor()?;
        }
        if on != was.dark() || takes {
            self.did(What::Did(Deed::Blackout { on }));
        }
        Ok(())
    }

    /// What a command is checked against now: the project, the patch and the show.
    /// Immutable handles pin the definitions and the versions a live play can keep.
    pub fn base(&self) -> Base {
        Base {
            reservations: self.plays.clone(),
            project: self.project,
            pending: self.pending_outputs(),
            routed: Arc::clone(&self.routed),
            patch: Arc::clone(&self.patch),
            show: Arc::clone(&self.show),
            locked: self.commands.desk().locked,
            song: self.current_song().cloned(),
            playhead: None,
            linked: None,
            step: self.steps.last().cloned(),
        }
    }

    /// Queues what `prepared` does, all of it or none of it. `Stale` when another change
    /// replaced its base since: nothing changes, prepare it again. Checks here only what
    /// a play, Lock or the queue decides: which plays a change touches, a play slot, a
    /// change of the layout or a removal while Execute is locked, room.
    pub fn admit(&mut self, prepared: Prepared) -> Result<Begun, Refusal> {
        self.admit_as(Hand::ENGINE, prepared)
    }

    /// [`Sender::admit`], sent by `hand`.
    pub fn admit_as(&mut self, hand: Hand, prepared: Prepared) -> Result<Begun, Refusal> {
        require_tick(&self.shared.life)?;
        let Prepared {
            base,
            project,
            mut change,
            step,
        } = prepared;
        // An abandoned opening undoes its edit: a base from before that is stale.
        self.take_back_abandoned();
        if !(base.project == self.project
            && Arc::ptr_eq(&base.routed, &self.routed)
            && Arc::ptr_eq(&base.patch, &self.patch)
            && Arc::ptr_eq(&base.show, &self.show))
        {
            return Err(Refusal::Stale);
        }
        drop(base);
        self.reap();
        if self.commands.desk().locked && change.protected() {
            return Err(Refusal::Locked);
        }
        let before = self.before(&change, step.map(|step| (hand, step)));
        if let Change::Edit(edit) = &mut change {
            self.last_hand(&mut edit.effects, None);
        }
        let begun = self.apply(hand, change, &project)?;
        self.follow_recorded();
        self.project = project;
        if let Some(before) = before {
            self.keep_step(before);
        }
        Ok(begun)
    }

    /// The recorded cue stack ends when the programmer holds a value again and when the show loses
    /// it. Runs after each change that can do one of them, so it does not come back.
    fn follow_recorded(&mut self) {
        self.recorded = self
            .recorded
            .filter(|stack| self.show.get(*stack).is_some() && self.held_values().is_empty());
    }

    /// Queues what `change`, sent by `hand`, does, all of it or none of it. `project` is the
    /// project after it.
    fn apply(&mut self, hand: Hand, change: Change, project: &Project) -> Result<Begun, Refusal> {
        Ok(match change {
            Change::Nothing => Begun::Queued,
            Change::Refused(reason) => return Err(reason),
            Change::Blackout { on, press } => {
                self.blackout(hand, blackout::Event::Press { on, press })?;
                Begun::Queued
            }
            Change::BlackoutLost => {
                self.blackout(hand, blackout::Event::Lost)?;
                Begun::Queued
            }
            Change::GroupMaster { slot, level } => {
                let mut levels = self.commands.desk().group_masters;
                if let Some(at) = levels.get_mut(slot) {
                    *at = level;
                }
                let deed = (self.patch.group_masters(&levels).get(slot))
                    .and_then(|master| Text::new(master.group))
                    .map(|group| Deed::GroupMaster { group, level });
                if let Some(deed) = deed {
                    self.room_to_take(1, deed)?;
                }
                self.push(EngineCommand::GroupMasters { levels }, Brings::Nothing)?;
                if let Some(deed) = deed {
                    self.did(What::Did(deed));
                }
                Begun::Queued
            }
            Change::Lock { on } => {
                self.push(EngineCommand::Lock { on }, Brings::Nothing)?;
                Begun::Queued
            }
            Change::RecordOption { option } => {
                self.push(EngineCommand::RecordOption { option }, Brings::Nothing)?;
                Begun::Queued
            }
            Change::Send(EngineCommand::Master { level }) => {
                self.set_master(level)?;
                Begun::Queued
            }
            Change::Send(command) => {
                if let EngineCommand::Attach { output, .. } = command {
                    self.check_handoff(output)?;
                }
                self.push(command, Brings::Nothing)?;
                Begun::Queued
            }
            Change::RemoveOutput { output, dark } => {
                self.check_handoff(output)?;
                let lane = self.lanes.get(output.slot()).cloned().flatten();
                // Before the push: after it, the free thread can end the lane at once.
                if let Some(lane) = &lane {
                    lane.set_last_frame(dark);
                }
                let pushed = self.push(EngineCommand::RemoveOutput { output }, Brings::Nothing);
                if let (Err(_), Some(lane)) = (&pushed, &lane) {
                    lane.set_last_frame(None);
                }
                pushed?;
                self.set_attached_route(output, None);
                Begun::Queued
            }
            Change::Open {
                output,
                kind,
                universes,
                rate,
            } => {
                // A receipt may be accepted while its visible switch still awaits
                // T9. The opener waits off the publisher before starting that lane.
                if self
                    .lanes
                    .get(output.slot())
                    .and_then(Option::as_ref)
                    .is_none_or(|old| old.cutover().state() != CutoverState::Returned)
                {
                    self.check_handoff(output)?;
                }
                // prepare checked the run against the kind's limits already
                let route = Route::of_run(universes, outputs::limits(kind)).map_err(|_| {
                    Refusal::TooManyUniverses {
                        most: outputs::limits(kind).universes,
                    }
                })?;
                let source = if project.restarting(output) {
                    if outputs::exclusive(kind) {
                        DeviceSource::Exclusive
                    } else {
                        self.room(2, 2)?;
                        let ready = Arc::new(AtomicBool::new(false));
                        self.push(
                            EngineCommand::Attach {
                                output,
                                universes,
                                rate,
                            },
                            Brings::Probe(Arc::clone(&ready)),
                        )?;
                        DeviceSource::Reusable(ready)
                    }
                } else {
                    DeviceSource::Fresh
                };
                let reserved = self.project.output(output).is_some();
                if reserved {
                    self.room(1, 1)?;
                    self.commands.reserve();
                }
                let previous = self.lanes.get(output.slot()).cloned().flatten();
                match previous
                    .as_ref()
                    .map(|old| old.cutover().apply(CutoverEvent::Begin))
                {
                    // T1, or a new output; T12 after T8: the opener begins after T9
                    None | Some(CutoverEffect::Open | CutoverEffect::Wait) => {}
                    // stopped (T13): no switch begins
                    Some(_) => {
                        if reserved {
                            self.commands.end_reserve();
                        }
                        return Err(Refusal::Opening);
                    }
                }
                Begun::Opening(Opening {
                    lease: Lease {
                        open: self.open.clone(),
                        reserved,
                        output,
                        previous,
                        lane: None,
                        undoes: None,
                        back: self.abandon.clone(),
                        finished: false,
                    },
                    retry: self.retry.clone(),
                    #[cfg(feature = "test-support")]
                    lane_pause: self
                        .lane_pause
                        .take_if(|(at, _)| *at == output)
                        .map(|(_, pause)| pause),
                    output,
                    kind,
                    universes,
                    rate,
                    shared: Arc::clone(&self.shared),
                    free: self.free.clone(),
                    devices: self.devices,
                    clock: self.clock.clone(),
                    route,
                    source,
                })
            }
            Change::Channels { sets, hold } => {
                let changes = match hold {
                    ChannelHold::At(value) => (sets.into_iter())
                        .map(|(universe, set)| RawChange::Hold {
                            universe,
                            set,
                            value,
                        })
                        .collect(),
                    ChannelHold::Leave(fade) => self.raw_leave(sets, fade),
                };
                self.push_all(changes.into_iter().map(raw_command).collect(), &[])?;
                Begun::Queued
            }
            Change::Edit(edit) => {
                let (holds, names, added) = (edit.holds, edit.names, edit.added);
                let begun = self.install(*edit)?;
                if let Some(change) = names {
                    self.did(What::Did(Deed::Named(change)));
                }
                if let Some(deed) = holds {
                    self.did(What::Did(deed));
                }
                added.map_or(begun, Begun::Layout)
            }
            Change::Undo { step, change } => self.undo(hand, step, *change, project)?,
            Change::KeepLayout(layout) => {
                self.steps.keep_layout(layout);
                Begun::Queued
            }
            Change::NameLayout { show, from, to } => {
                self.show.set(show);
                self.steps.follow_layout(&from, to);
                Begun::Queued
            }
            Change::Record => self.record_cue()?,
            Change::RecordCue { stack } => self.record_into(stack)?,
            Change::RecordSongCue {
                song,
                playhead,
                now,
            } => self.record_song_cue(song, playhead, now)?,
            Change::Stores { edit, stores } => self.store_all(*edit, stores)?,
            Change::StartStack {
                stack,
                priority,
                when,
                plan,
                at_once,
                level,
            } => {
                let play = self.start(
                    (Source::Stack(stack), priority),
                    (when, at_once, level),
                    plan,
                    None,
                    None,
                    None,
                )?;
                let full = at_once.then_some(Duration::ZERO);
                self.started((stack, level, [0; LEVELS]), full);
                Begun::Started { play }
            }
            Change::PressButton {
                stack,
                priority,
                plan,
                press,
                held,
                start,
            } => self.press_button(hand, (stack, priority), plan, (press, held), start)?,
            Change::ReleaseButton { stack } => {
                self.release_button(hand, stack)?;
                Begun::Queued
            }
            Change::SetFader {
                stack,
                priority,
                plan,
                level,
            } => self.set_fader((stack, priority), plan, level)?,
            Change::PlayLevel { play, level } => {
                if self.live(play).is_some() {
                    let deed =
                        (self.stack_that_runs(play)).map(|stack| Deed::Level { stack, level });
                    if let Some(deed) = deed {
                        self.room_to_take(1, deed)?;
                    }
                    self.push(EngineCommand::Level { play, level }, Brings::Nothing)?;
                    if let Some(deed) = deed {
                        self.did(What::Did(deed));
                    }
                }
                Begun::Queued
            }
            Change::Go {
                stack,
                priority,
                plan,
            } => self.go((stack, priority), plan)?,
            Change::Back { play, row } => {
                if let Some(back) = self.live(play).and_then(|live| live.back_of(row)) {
                    self.press_row(play, back)?;
                }
                Begun::Queued
            }
            Change::GoRow { play, row } => {
                if let Some(go) = self.live(play).and_then(|live| live.go_of(Some(row))) {
                    self.press_row(play, go)?;
                }
                Begun::Queued
            }
            Change::StopPlay { play } => self.off(play, false)?,
            Change::StopStack { stack } => self.stop_stack(stack)?,
            Change::ReleaseHold { play } => self.off(play, true)?,
            Change::ReleaseAll => {
                let performs = self.commands.desk().perform;
                // the show of the song ends too, so PERFORM turns off (SONG-FOLLOW)
                let off = EngineCommand::Transport(Transport::Perform(false));
                let commands = std::iter::once(EngineCommand::ReleaseAll)
                    .chain(performs.then_some(off))
                    .map(|command| (command, Brings::Nothing))
                    .collect();
                self.push_all(commands, &[])?;
                self.released_all();
                self.did(What::Did(Deed::ReleaseAll));
                if performs {
                    self.did(What::Moved);
                }
                Begun::Queued
            }
            Change::ReleaseProperty {
                target,
                property,
                runs,
                channels,
                fade,
            } => {
                let raw = self.raw_leave(channels, fade);
                self.let_go((Some(*target), property), &runs, raw, fade)?;
                Begun::Queued
            }
            Change::ReleaseHeld { fade } => {
                let runs = self.patch.light_runs();
                // with no Fade also a channel that is in the fade of an earlier release ends
                let raw = if fade.is_zero() {
                    vec![RawChange::Clear]
                } else {
                    self.commands.desk().raw.leave(0..CHANNELS, fade)
                };
                self.let_go((None, None), &runs, raw, fade)?;
                Begun::Queued
            }
        })
    }

    /// Queues `edit` in one chunk and takes its patch and its cue stacks, or refuses it and changes
    /// nothing. `StackInUse` when a play that stays keeps a plan that is not right after it.
    fn install(&mut self, edit: Edit) -> Result<Begun, Refusal> {
        let Edit {
            patch,
            show,
            mut effects,
            invalid,
            gone,
            moved,
            holds: _,
            added: _,
            names: _,
            protected: _,
        } = edit;
        // The show of a song on a deck ends when its song has none any more (DECK-SHOWS).
        let unlinked = (show.as_ref()).map_or_else(Vec::new, |show| self.shows_without_song(show));
        let goes = |live: &Live| match live.source {
            Source::Stack(stack) => gone.contains(&stack),
            Source::Song(_) => unlinked.contains(&live.play),
        };
        // A play that takes its new plan in the chunk of the edit never meets the new patch with
        // its old plan (FR2.1). The show of the open song takes its plan from the new cue stacks. A
        // play of a cue stack that stays and refers to one of `gone` keeps it (A 61).
        let wrong = |version: &Version| {
            invalid.iter().any(|plan| Arc::ptr_eq(plan, &version.plan))
                || gone.iter().any(|&stack| version.plan.uses(stack))
        };
        let keeps = stops(self.show.rules()) == End::Keep;
        if let Some(stack) = (self.plays.iter().flatten())
            .filter(|live| {
                !goes(live)
                    && live
                        .versions_after(show.as_ref(), self.songs(), keeps)
                        .any(wrong)
            })
            .find_map(|live| live.source.stack())
        {
            return Err(Refusal::StackInUse { stack });
        }
        // The live levels move with their slots, in the chunk of the new table.
        let before = self.commands.desk().group_masters;
        let levels = patch
            .as_ref()
            .map_or(before, |new| new.remastered_levels(&self.patch, &before));
        if levels != before {
            effects.push(PatchEffect::Send(EngineCommand::GroupMasters { levels }));
        }
        // Each play of `gone` ends in the frame of the edit, also in its Fade out (A 31). In the
        // same chunk the show of the open song loses `gone`.
        effects.extend(
            (self.plays.iter().flatten())
                .filter(|live| goes(live))
                .map(|live| PatchEffect::Send(EngineCommand::Release { play: live.play })),
        );
        // The light of Doctor is on the channels that the fixtures had before.
        let doctor = patch.as_ref().and_then(|_| self.doctor.end());
        effects.extend(doctor.map(PatchEffect::Send));
        let begun = self.publish(effects, show.as_ref(), patch.as_deref(), &[], moved)?;
        if doctor.is_some() {
            self.doctor_ended();
        }
        let rules = show.as_ref().map_or(self.show.rules(), Show::rules);
        if !gone.is_empty() || !unlinked.is_empty() || rules != self.show.rules() {
            self.forget(|live| goes(live) || unkept(live.state, rules));
        }
        if let Some(patch) = patch {
            self.patch = patch;
        }
        if let Some(show) = show {
            let before = self.show();
            self.show.set(Arc::new(show));
            self.follow_cues(&before);
            self.start_side_shows();
        }
        Ok(begun)
    }

    /// [`Self::start_at`] Cue 1 of each cue stack.
    fn start(
        &mut self,
        (source, priority): (Source, PriorityLevel),
        timing: (When, bool, u8),
        plan: Arc<Plan>,
        long_press: Option<Duration>,
        record: Option<&Released>,
        transport: Option<Transport>,
    ) -> Result<PlayId, Refusal> {
        self.start_at(
            (source, priority, [0; LEVELS]),
            timing,
            plan,
            long_press,
            record,
            transport,
        )
    }

    /// Starts the play of `stack` at `priority` with `plan`: with no Fade in when `at_once`,
    /// and with `level` of the intensity of its cue. With `long_press`, its Fade in ends at
    /// that time unless the press that started it comes up before (A 42). Each other cue
    /// stack of its solo group that runs stops in the same frame, as Stop stops it (A 48).
    /// With `record`, the work of the play goes into the part of Record, and the programmer
    /// lets go of these values in the chunk of the start ([`Sender::push_all`]). Each row of
    /// Go and Back starts with its cue of `cues`, counted from 0, in the frame of the start. A
    /// cue stack that starts now counts its beats on the beat when its button has Start Beat or
    /// Bar (CHASE-BEATS). The show of the open song brings the `transport` of its Playhead.
    fn start_at(
        &mut self,
        (source, priority, cues): (Source, PriorityLevel, [u16; LEVELS]),
        (when, at_once, level): (When, bool, u8),
        plan: Arc<Plan>,
        long_press: Option<Duration>,
        record: Option<&Released>,
        transport: Option<Transport>,
    ) -> Result<PlayId, Refusal> {
        // No play has generation zero. The `Shared::ended` of each slot starts at zero.
        let held = self
            .plays
            .iter()
            .map(|live| live.as_ref().map(|l| l.source));
        let play = PlayId::next(held, source, self.generation).ok_or(Refusal::PlayFull)?;
        let (slot, generation) = (play.slot(), play.generation);
        self.check_work(
            self.playing_work() + cue_stacks::play_work(plan.work()),
            0,
            record.is_some(),
        )?;
        let solo = (source.stack()).map_or_else(Vec::new, |stack| self.solo_stops(stack));
        // A start takes the slot of the same cue stack, and a cue stack of its solo group with no
        // Fade out ends in the frame of the start: these plays do not count.
        self.check_fx(plan.fx_places(cues), |live| {
            live.play.slot() == slot
                || (solo.iter())
                    .any(|stop| stop.play() == live.play && stop.way() == StopWay::Release)
        })?;
        let bytes = plan.bytes() as u64;
        self.check_plan_bytes(bytes)?;
        let version = Version {
            play,
            sent: self.commands.sent() + 1,
            plan,
        };
        // the show of a song is no saved cue stack: its play has the cue stack 0 ([`Play::song`])
        let start = EngineCommand::Start {
            play,
            stack: source.stack().unwrap_or(0),
            priority,
            when,
            at_once,
            level,
        };
        let mut commands = vec![(start, Brings::Plan(version.clone(), None))];
        if cues != [0; LEVELS] {
            commands.push((EngineCommand::ShowCues { play, cues }, Brings::Nothing));
        }
        let button = source.stack().and_then(|stack| self.show.button(stack));
        if when == When::Now && button.is_some_and(|button| button.start != When::Now) {
            commands.push((EngineCommand::CountOnBeat { play }, Brings::Nothing));
        }
        // the show of a song starts with Play or PERFORM: from this frame it samples at the
        // Playhead, which takes `transport`: it runs or follows the deck (SONG-PLAY-RUN,
        // SONG-FOLLOW). Record as cue starts it too, and the Playhead stays as it is (SONG-CUES).
        // A deck gives the Playhead of the show of another song (DECK-SHOWS)
        if let Source::Song(song) = source {
            let follows = EngineCommand::FollowPlayhead { play, song };
            commands.push((follows, Brings::Nothing));
        }
        commands.extend(
            transport.map(|transport| (EngineCommand::Transport(transport), Brings::Nothing)),
        );
        commands.extend(long_press.map(|at| {
            let long = EngineCommand::LongPress { play, at: Some(at) };
            (long, Brings::Nothing)
        }));
        // A start that waits for a beat takes the place of the others only when it launches
        // (A 134): the tick stops them in the frame of the launch and the front learns it
        // from the tick, as it learns the end of a Fade out.
        let waits = when != When::Now;
        commands.extend(solo.iter().map(|&stop| {
            let command = if waits {
                EngineCommand::StopOnLaunch { launch: play, stop }
            } else {
                EngineCommand::Stop(stop)
            };
            (command, Brings::Nothing)
        }));
        if let Some(released) = record {
            commands.extend(released.raw.iter().copied().map(raw_command));
        }
        let doctor = self.doctor.end();
        commands.extend(doctor.map(|end| (end, Brings::Nothing)));
        // The hand takes its cue stack and those of its solo group from the take of the open song in
        // the frame of the start, so no frame has the light of both (A 48, RECORD-LIVE).
        if let Some(stack) = source.stack() {
            let (full, holds) = (None, None);
            let taken = self.taken(Deed::On { stack, full, holds });
            commands.extend(taken.into_iter().map(hand_takes));
        }
        self.push_all(commands, record.map_or(&[], |released| &released.runs))?;
        if doctor.is_some() {
            self.doctor_ended();
        }
        if !waits {
            for stop in solo {
                self.stopped(stop);
            }
        }
        self.plan_bytes += bytes;
        self.generation = generation;
        if let Some(live) = self.plays.get_mut(slot) {
            if let Some(old) = live.as_ref() {
                self.prefix_work
                    .push_back((self.commands.sent(), PrefixWork::Plan(old.wake_work())));
            }
            *live = Some(Live {
                play,
                source,
                state: PlayState::start(waits.then_some(())),
                recorded: record.is_some(),
                current: version,
                rows: cues,
                leaving: (0, 0),
                earlier: None,
            });
        }
        Ok(play)
    }

    /// The press of `hand` on the button of the cue stack `stack` goes down, with the
    /// settings `press` and `held` of the button ([`Press::down`]). The cue stack starts at
    /// `priority` with `plan` as `when` says (A 134), stops, or does not change. The hand
    /// holds the press until its release: a new press of the hand on the same button takes
    /// its place. The press keeps a place in the queue for its release; refused
    /// (`QueueFull`), nothing changes.
    fn press_button(
        &mut self,
        hand: Hand,
        (stack, priority): (u16, PriorityLevel),
        plan: Arc<Plan>,
        (press, held): (Press, HeldPress),
        when: When,
    ) -> Result<Begun, Refusal> {
        let long = self.clock.now() + LONG_PRESS;
        // A new press on the same button keeps the place of the press that it replaces.
        let keeps = !self
            .presses
            .iter()
            .any(|pressed| (pressed.hand, pressed.stack) == (hand, stack));
        if keeps {
            if self.commands.slots() == 0 {
                return Err(Refusal::QueueFull);
            }
            self.commands.keep(1);
        }
        let runs = self.runs(stack);
        // The press takes a cue stack from the take of the song that only the take has on. A Flash
        // button has it on in Execute until its release, with no Fade in, because it is on already.
        let taken = runs.is_none() && self.take_has(Held::Stack(stack));
        let down = match press.down(held, runs.is_some() || taken && press != Press::Flash) {
            ButtonDown::Start { long, .. } if taken => ButtonDown::Start {
                at_once: true,
                long,
            },
            down @ (ButtonDown::Start { .. } | ButtonDown::Stop | ButtonDown::Nothing) => down,
        };
        let pressed = match down {
            ButtonDown::Start {
                at_once,
                long: ends,
            } => self
                .start(
                    (Source::Stack(stack), priority),
                    (when, at_once, u8::MAX),
                    plan,
                    ends.then_some(long),
                    None,
                    None,
                )
                .map(|play| (Some(play), Begun::Started { play })),
            ButtonDown::Stop => self.stop_stack(stack).map(|begun| (runs, begun)),
            ButtonDown::Nothing => Ok((runs, Begun::Queued)),
        };
        let (play, begun) = pressed.inspect_err(|_| {
            if keeps {
                self.commands.give_back(1);
            }
        })?;
        match down {
            ButtonDown::Start { at_once, long } => {
                let full = if at_once {
                    Some(Duration::ZERO)
                } else {
                    long.then_some(LONG_PRESS)
                };
                let holds = press.holds();
                self.did(What::Did(Deed::On { stack, full, holds }));
            }
            ButtonDown::Stop | ButtonDown::Nothing => {}
        }
        self.presses
            .retain(|pressed| (pressed.hand, pressed.stack) != (hand, stack));
        self.presses.push(Pressed {
            hand,
            stack,
            press,
            held,
            started: matches!(down, ButtonDown::Start { .. }),
            play,
            long,
        });
        Ok(begun)
    }

    /// The press of `hand` on the button of the cue stack `stack` comes up, with the settings
    /// of the button at the press ([`Press::up`]). It is a long press from 350 ms after the
    /// press on the clock of the engine. Nothing happens when the hand holds no press on it.
    /// The release goes in the place in the queue that the press kept.
    fn release_button(&mut self, hand: Hand, stack: u16) -> Result<(), Refusal> {
        let Some((at, pressed)) = self
            .presses
            .iter()
            .copied()
            .enumerate()
            .find(|(_, pressed)| (pressed.hand, pressed.stack) == (hand, stack))
        else {
            return Ok(());
        };
        self.commands.give_back(1);
        self.button_up(pressed)
            .inspect_err(|_| self.commands.keep(1))?;
        self.presses.remove(at);
        Ok(())
    }

    /// Whether another button that a hand holds down with Flash keeps the play of `pressed` on. A
    /// press from before a stop has an earlier play, so it keeps none on.
    fn another_holds(&self, pressed: Pressed) -> bool {
        self.presses.iter().any(|other| {
            other.press == Press::Flash
                && other.play == pressed.play
                && (other.hand, other.stack) != (pressed.hand, pressed.stack)
        })
    }

    /// Queues what the release of `pressed` does ([`Press::up`]): at most one command. The play stays
    /// on while another hand holds it with Flash.
    fn button_up(&mut self, pressed: Pressed) -> Result<(), Refusal> {
        let Pressed {
            stack,
            press,
            held,
            started,
            play,
            long,
            ..
        } = pressed;
        if let Some(play) = play {
            match press.up(held, started, self.clock.now() >= long) {
                ButtonUp::Nothing => {
                    if started {
                        self.did(What::Did(Deed::Tap { stack }));
                    }
                }
                ButtonUp::Tap => {
                    if self.live(play).is_some() {
                        let tap = EngineCommand::LongPress { play, at: None };
                        self.push(tap, Brings::Nothing)?;
                        self.did(What::Did(Deed::Tap { stack }));
                    }
                }
                ButtonUp::Stop { .. } if self.another_holds(pressed) => {}
                ButtonUp::Stop { at_once } => {
                    if let Some(stack) = self.end(play, at_once)? {
                        self.did(What::Did(Deed::Up { stack, at_once }));
                    }
                }
            }
        }
        Ok(())
    }

    /// The fader of the cue stack `stack` moves to `level` (A 45). At 0 the cue stack that
    /// runs stops with its Fade out, as Stop stops it. Above 0 the play that runs offers
    /// `level` of its intensity and keeps its start order. If no play runs, also when the
    /// last play is in its Fade out (A 40), the cue stack starts at `priority` with `plan` as
    /// the latest start with `level`, and each other cue stack of its solo group stops. A cue stack
    /// that only the take of the open song has on goes on there with `level` (RECORD-LIVE).
    fn set_fader(
        &mut self,
        (stack, priority): (u16, PriorityLevel),
        plan: Arc<Plan>,
        level: u8,
    ) -> Result<Begun, Refusal> {
        let deed = Deed::Level { stack, level };
        let runs = self.runs(stack);
        self.room_to_take(usize::from(runs.is_some()), deed)?;
        let begun = match (runs, level) {
            (None, _) if self.take_has(Held::Stack(stack)) => Begun::Queued,
            (Some(play), 0) => {
                self.stop(play)?;
                Begun::Queued
            }
            (Some(play), level) => {
                self.push(EngineCommand::Level { play, level }, Brings::Nothing)?;
                Begun::Queued
            }
            (None, 0) => return Ok(Begun::Queued),
            (None, level) => {
                let play = self.start(
                    (Source::Stack(stack), priority),
                    (When::Now, false, level),
                    plan,
                    None,
                    None,
                    None,
                )?;
                Begun::Started { play }
            }
        };
        self.did(What::Did(deed));
        Ok(begun)
    }

    /// The cue stack `stack` started with the level `level` of its fader and with the cue of each row
    /// of Go and Back in `cues`. Its Fade in ends `full` after the press.
    fn started(&mut self, (stack, level, cues): (u16, u8, [u16; LEVELS]), full: Option<Duration>) {
        let holds = None;
        self.did(What::Did(Deed::On { stack, full, holds }));
        if (level, cues) != (u8::MAX, [0; LEVELS]) {
            self.did(What::Did(Deed::Shows { stack, level, cues }));
        }
    }

    /// Go on the cue stack `stack` (A 56). The play that runs starts its next cue. If no play
    /// runs, also when the last play is in its Fade out (A 40), a cue stack with cue timing
    /// starts at `priority` with `plan` as the latest start, with Cue 1 and the full level,
    /// and each other cue stack of its solo group stops. Chase timing and a play that is
    /// kept do nothing.
    fn go(
        &mut self,
        (stack, priority): (u16, PriorityLevel),
        plan: Arc<Plan>,
    ) -> Result<Begun, Refusal> {
        match self.runs(stack) {
            Some(play) => {
                if let Some(go) = self.live(play).and_then(|live| live.go_of(None)) {
                    self.press_row(play, go)?;
                }
                Ok(Begun::Queued)
            }
            None if plan.go_cues(stack).is_some() => {
                let play = self.start(
                    (Source::Stack(stack), priority),
                    (When::Now, false, u8::MAX),
                    plan,
                    None,
                    None,
                    None,
                )?;
                self.started((stack, u8::MAX, [0; LEVELS]), None);
                Ok(Begun::Started { play })
            }
            None => Ok(Begun::Queued),
        }
    }

    /// Play in the transport of the layout Song (SONG-PLAY-RUN, A 168): the Playhead of the
    /// open song runs from its place on the engine time. The show of the open song starts when it
    /// does not play: from then on its cue stacks and its cues at the Playhead play, also while
    /// Pause holds the Playhead, below each cue stack of Execute (SONG-SHOW). Refused, nothing
    /// changes: with `NotACommand` while no song is open.
    pub fn play_song(&mut self) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        self.require_no_perform()?;
        if self.has_song_show() {
            self.push(EngineCommand::Transport(Transport::Play), Brings::Nothing)?;
        } else {
            self.start_song_show(self.open_plan()?, Transport::Play, None)?;
        }
        self.did(What::Moved);
        Ok(())
    }

    /// Whether the show of the open song plays, or starts with the first run of the Playhead.
    pub fn has_song_show(&mut self) -> bool {
        self.reap();
        self.song_shows().next().is_some()
    }

    /// The plan of the show of the open song.
    fn open_plan(&self) -> Result<Arc<Plan>, Refusal> {
        let open = self.current_song().ok_or(Refusal::NotACommand)?;
        Source::Song(open.hash).plan(&self.show, self.songs())
    }

    /// Starts the show of the open song with `plan`, with `transport` in the chunk of the start. With
    /// `record`, the programmer lets go of these values.
    fn start_song_show(
        &mut self,
        plan: Arc<Plan>,
        transport: Transport,
        record: Option<&Released>,
    ) -> Result<PlayId, Refusal> {
        let open = self.current_song().ok_or(Refusal::NotACommand)?.hash;
        self.start(
            (Source::Song(open), PriorityLevel::Normal),
            (When::Now, false, u8::MAX),
            plan,
            None,
            record,
            Some(transport),
        )
    }

    /// Play again (A 213): the Grand Master takes `master`, then each cue stack of `stacks`
    /// starts now, in their order: with the level of its fader and with the cue of each row of
    /// Go and Back, counted from 0. Its cue has its Fade in, as after a press on its button. A
    /// cue stack that the show does not have starts nothing. All of them had room before the
    /// end, the plays of Record too: what does not fit in the [`play_room`] of the rig goes into
    /// the part of Record. Refused, nothing changes.
    pub fn play_again(
        &mut self,
        master: u8,
        stacks: impl IntoIterator<Item = (u16, u8, [u16; LEVELS])>,
    ) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        self.reap();
        let starts: Vec<_> = stacks
            .into_iter()
            .filter_map(|(stack, level, cues)| {
                Some((stack, level, cues, self.show.plan(stack).ok()?))
            })
            .collect();
        // All the checks of the starts come first, so no start after them is refused.
        if self.plays.iter().filter(|live| live.is_none()).count() < starts.len() {
            return Err(Refusal::PlayFull);
        }
        let (work, bytes) = starts.iter().fold((0, 0), |(work, bytes), (.., plan)| {
            let booked = cue_stacks::play_work(plan.work());
            (work + booked, bytes + plan.bytes() as u64)
        });
        self.check_work(self.playing_work() + work, 0, true)?;
        let places = (starts.iter())
            .map(|(_, _, cues, plan)| plan.fx_places(*cues))
            .sum();
        self.check_fx(places, |_| false)?;
        self.check_plan_bytes(bytes)?;
        // The Grand Master, then for each cue stack its start, its cues, its count on the beat and
        // a stop in its solo group, and all that they take from the take.
        let (full, holds) = (None, None);
        let taken: usize = (starts.iter())
            .map(|&(stack, ..)| Deed::On { stack, full, holds })
            .chain([Deed::Master { level: master }])
            .map(|deed| self.taken(deed).len())
            .sum();
        self.room(1 + 4 * starts.len() + taken, starts.len())?;
        self.set_master(master)?;
        for (stack, level, cues, plan) in starts {
            let work = self.playing_work() + cue_stacks::play_work(plan.work());
            let record = self.check_work(work, 0, false).is_err();
            self.start_at(
                (Source::Stack(stack), self.show.priority(stack), cues),
                (When::Now, false, level),
                plan,
                None,
                record.then_some(&Released::default()),
                None,
            )?;
            self.started((stack, level, cues), None);
        }
        Ok(())
    }

    /// Pause in the transport of the layout Song (SONG-PLAY-RUN, A 168): the Playhead of the
    /// open song holds at its place, and so does the cue of its show.
    pub fn pause_song(&mut self) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        self.require_no_perform()?;
        self.push(EngineCommand::Transport(Transport::Pause), Brings::Nothing)?;
        self.did(What::Moved);
        Ok(())
    }

    /// Jump in the layout Song (SONG-JUMP, A 170): the Playhead of the open song takes the song
    /// time `at` from this frame, forward or back, and it keeps its state. The show of the open
    /// song samples at the Playhead, so its cue at the new place plays from this frame, and the
    /// cues between the old place and the new place do not play.
    pub fn jump_song(&mut self, at: Duration) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        self.require_no_perform()?;
        self.push(
            EngineCommand::Transport(Transport::Jump(at)),
            Brings::Nothing,
        )?;
        self.did(What::Moved);
        Ok(())
    }

    /// PERFORM in the transport of the layout Song (SONG-PERFORM, A 175) turns `on` or off. While
    /// it is on, the Playhead of the open song follows the deck of VirtualDJ that has the song
    /// (SONG-FOLLOW). The show of the song starts now when it does not play, and gives light from
    /// the first run of the Playhead. Play, Pause and Jump are refused, so they move no Playhead
    /// and change no output. When PERFORM turns off, the Playhead holds at its place, and the show
    /// keeps its cue there. The shows of the other songs on the decks start and end with PERFORM
    /// (DECK-SHOWS). Refused, nothing changes.
    pub fn perform_song(&mut self, on: bool) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        let changed = if on && !self.has_song_show() {
            (self.open_plan())
                .and_then(|plan| self.start_song_show(plan, Transport::Perform(true), None))
                .map(drop)
        } else {
            let ends = if on { Vec::new() } else { self.side_shows() };
            self.end_shows(&ends, Transport::Perform(on))
        };
        if changed.is_ok() {
            self.did(What::Moved);
        }
        if self.commands.desk().perform {
            self.end_doctor()?;
        }
        self.start_side_shows();
        changed
    }

    /// Play, Pause and Jump take no press while PERFORM is on (SONG-PERFORM, A 175).
    fn require_no_perform(&self) -> Result<(), Refusal> {
        if self.commands.desk().perform {
            Err(Refusal::Perform)
        } else {
            Ok(())
        }
    }

    /// The song with the audio hash `hash` and the phases `maps` opens (SONG-OPEN,
    /// SONG-PLAY-RUN): the show of the song that was open ends at once, and the Playhead is at the
    /// start of the song and holds, in one chunk. While PERFORM is on, the show of the song starts
    /// then, and it follows the deck that has the song (SONG-FOLLOW). Refused, nothing changes.
    pub fn open_song(&mut self, hash: [u8; 32], maps: SongMaps) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        self.reap();
        let song = Arc::new(OpenSong { hash, maps });
        // The show of a song on a deck goes on, also when its song opens, and when it was open.
        let after = Songs {
            open: Some(&song),
            ..self.songs()
        };
        let stays = |live: &Live| {
            let has_show = |of: [u8; 32]| after.have_show(&of, &self.show);
            self.commands.desk().perform && live.source.song().is_some_and(has_show)
        };
        let (goes_on, shows): (Vec<&Live>, Vec<&Live>) = (self.plays.iter().flatten())
            .filter(|live| live.source.song().is_some())
            .partition(|live| stays(live));
        let plays = (goes_on.iter()).any(|live| live.source == Source::Song(hash));
        // All the checks of the start come first, so the start after them is not refused.
        let starts = (self.commands.desk().perform && !plays)
            .then(|| self.next_song_show(after, &shows))
            .transpose()?;
        let shows: Vec<PlayId> = shows.iter().map(|live| live.play).collect();
        self.end_shows(&shows, Transport::Open(Some(hash)))?;
        self.last_song = Some(song);
        self.did(What::Moved);
        if let Some(plan) = starts {
            self.start_song_show(plan, Transport::Perform(true), None)?;
        } else if plays {
            // The data of the song can be newer than the one that its deck gave. With no room for it the
            // show keeps its plan up to the next change: the song is open.
            let show = self.show();
            let _ = self.publish(Vec::new(), Some(&show), None, &[], None);
        }
        self.start_side_shows();
        Ok(())
    }

    /// The shows `shows` end in the chunk of `transport`.
    fn end_shows(&mut self, shows: &[PlayId], transport: Transport) -> Result<(), Refusal> {
        let commands = (shows.iter())
            .map(|&play| (EngineCommand::Release { play }, Brings::Nothing))
            .chain([(EngineCommand::Transport(transport), Brings::Nothing)])
            .collect();
        self.push_all(commands, &[])?;
        for &play in shows {
            self.released(play);
        }
        Ok(())
    }

    /// The open song: the queue says which one, and `last_song` has its phases.
    fn current_song(&self) -> Option<&Arc<OpenSong>> {
        (self.last_song.as_ref()).filter(|song| Some(song.hash) == self.song())
    }

    /// The audio hash of the open song, after every admitted command.
    pub const fn song(&self) -> Option<[u8; 32]> {
        self.commands.desk().song
    }

    /// The songs whose shows can play.
    fn songs(&self) -> Songs<'_> {
        Songs {
            open: self.current_song().map(Arc::as_ref),
            sides: self.sides.each_ref().map(Option::as_deref),
        }
    }

    /// The plays of the shows whose songs have no show in `show`.
    fn shows_without_song(&self, show: &Show) -> Vec<PlayId> {
        let songs = self.songs();
        (self.plays.iter().flatten())
            .filter(|live| (live.source.song()).is_some_and(|song| !songs.have_show(&song, show)))
            .map(|live| live.play)
            .collect()
    }

    /// The plays of the shows of the songs on the decks but the open song.
    fn side_shows(&self) -> Vec<PlayId> {
        let songs = self.songs();
        (self.plays.iter().flatten())
            .filter(|live| (live.source.song()).is_some_and(|song| !songs.is_open(&song)))
            .map(|live| live.play)
            .collect()
    }

    /// VirtualDJ has `sides` on the sides of the crossfader, each with the phases that its data gives
    /// (DECK-SHOWS). While PERFORM is on, the show of a song that comes starts now, so that it is
    /// ready before its deck plays, and the show of a song that goes ends. With the same songs only a
    /// show starts that had no room before. Refused, nothing changes.
    pub fn deck_songs(&mut self, sides: [Option<([u8; 32], SongMaps)>; 2]) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        self.reap();
        let sides = sides.map(|side| side.map(|(hash, maps)| Arc::new(OpenSong { hash, maps })));
        if sides != self.sides {
            let before = std::mem::replace(&mut self.sides, sides);
            let show = self.show();
            let gone = self.shows_without_song(&show);
            let ends = (gone.iter())
                .map(|&play| PatchEffect::Send(EngineCommand::Release { play }))
                .collect();
            if let Err(refused) = self.publish(ends, Some(&show), None, &[], None) {
                self.sides = before;
                return Err(refused);
            }
            self.forget(|live| gone.contains(&live.play));
        }
        self.start_side_shows();
        Ok(())
    }

    /// While PERFORM is on, the show of each song on a deck starts when it does not play. With no
    /// room for it the song has no show, and the other show goes on ([`Self::no_room`]).
    fn start_side_shows(&mut self) {
        if !self.commands.desk().perform {
            return;
        }
        self.no_room = [None, None];
        for (side, song) in self.sides.clone().into_iter().enumerate() {
            let Some(hash) = song.map(|song| song.hash) else {
                continue;
            };
            let source = Source::Song(hash);
            let plays = (self.plays.iter().flatten()).any(|live| live.source == source);
            if plays || !self.songs().have_show(&hash, &self.show) {
                continue;
            }
            let follows = (self.songs().is_open(&hash)).then_some(Transport::Perform(true));
            let started = source.plan(&self.show, self.songs()).and_then(|plan| {
                self.start(
                    (source, PriorityLevel::Normal),
                    (When::Now, false, u8::MAX),
                    plan,
                    None,
                    None,
                    follows,
                )
            });
            if let (Err(refused), Some(no_room)) = (started, self.no_room.get_mut(side)) {
                *no_room = Some((hash, refused));
            }
        }
    }

    /// The songs on the decks that have no show for want of room, and why (DECK-SHOWS): none
    /// while PERFORM is off.
    pub const fn no_room(&self) -> NoRoom {
        if self.commands.desk().perform {
            self.no_room
        } else {
            [None, None]
        }
    }

    /// The plays of the show of the open song.
    fn song_shows(&self) -> impl Iterator<Item = &Live> {
        let open = self.current_song().map(|song| Source::Song(song.hash));
        (self.plays.iter().flatten()).filter(move |live| Some(live.source) == open)
    }

    /// The plan of the show of the open song of `songs`, which can start when the shows `ending` end.
    /// Refused, when it has no room then.
    fn next_song_show(&self, songs: Songs<'_>, ending: &[&Live]) -> Result<Arc<Plan>, Refusal> {
        let open = songs.open.ok_or(Refusal::NotACommand)?;
        let plan = Source::Song(open.hash).plan(&self.show, songs)?;
        let ends = ending.len();
        if ends == 0 && self.plays.iter().all(Option::is_some) {
            return Err(Refusal::PlayFull);
        }
        let ended: usize = ending.iter().map(|live| live.wake_work()).sum();
        let playing = self.playing_work() - ended + cue_stacks::play_work(plan.work());
        // The start adds its work after the end, so its show needs the room also when it is smaller.
        self.check_play_room(playing, false)?;
        self.check_work(playing, 0, false)?;
        self.check_fx(plan.fx_places([0; LEVELS]), |live| {
            ending.iter().any(|ended| ended.play == live.play)
        })?;
        self.check_plan_bytes(plan.bytes() as u64)?;
        // The end of each show and the song that opens, then the start, which follows the Playhead
        // and turns PERFORM on.
        self.room(ends + 1 + 3, 1)?;
        Ok(plan)
    }

    /// The phases of the open song as its data gives them on each grid: `None` while no song is open.
    pub fn phases(&self) -> Option<&SongMaps> {
        Some(&self.current_song()?.maps)
    }

    /// The data of the open song gives it the phases `maps` now (SONG-SHOW): its show follows
    /// them from the next frame, and the Playhead does not move. Refused, nothing changes. Nothing
    /// happens while no song is open.
    pub fn set_phases(&mut self, maps: SongMaps) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        self.reap();
        let Some(before) = self.current_song().cloned() else {
            return Ok(());
        };
        let hash = before.hash;
        self.last_song = Some(Arc::new(OpenSong { hash, maps }));
        let show = self.show();
        let published = self.publish(Vec::new(), Some(&show), None, &[], None);
        if published.is_err() {
            self.last_song = Some(before);
        }
        published.map(drop)
    }

    /// The corrected phases of the open song for Save, and the Save for [`Self::saved`]: `None` when
    /// they are no draft (PHASE-SAVE).
    pub fn corrections_to_save(&self) -> Option<(Vec<CorrectedPhase>, SaveOfPhases)> {
        let song = self.current_song().cloned()?;
        let show = self.show();
        let draft = show.draft_of(&song.hash, song.phases(&show)?)?;
        Some((draft, SaveOfPhases { song, show }))
    }

    /// The desk wrote `save`. Each step of Undo keeps its phases as a draft of this Save: so Undo gives
    /// the old phases also after it, and then Discard those of the Save.
    pub fn saved(&mut self, save: &SaveOfPhases) {
        let SaveOfPhases { song, show: saved } = save;
        self.steps.change_show(|show| {
            let data = song.phases(show)?;
            Some(show.after_save(&song.hash, data, saved))
        });
    }

    /// Each draft that Save wrote ends in the show ([`Show::without_saved_drafts`]). No phase changes,
    /// and it is no step of Undo.
    pub fn end_saved_drafts<'a>(&mut self, maps: impl Fn(&[u8; 32]) -> Option<&'a SongMaps>) {
        if let Some(show) = self.show().without_saved_drafts(maps) {
            self.show.set(Arc::new(show));
        }
    }

    /// As [`Self::end_saved_drafts`], in each step of Undo: so no Undo gives such a draft back. The
    /// show does not change.
    pub fn end_saved_drafts_of_steps<'a>(
        &mut self,
        maps: impl Fn(&[u8; 32]) -> Option<&'a SongMaps>,
    ) {
        (self.steps).change_show(|show| show.without_saved_drafts(&maps));
    }

    /// The play of the cue stack `stack` that runs. A play in its Fade out does not run (A 40).
    fn runs(&self, stack: u16) -> Option<PlayId> {
        self.plays
            .iter()
            .flatten()
            .find(|live| live.source == Source::Stack(stack) && live.state.runs())
            .map(|live| live.play)
    }

    /// The cue stack of `play`, if it runs ([`Self::runs`]).
    fn stack_that_runs(&self, play: PlayId) -> Option<u16> {
        let stack = self.live(play)?.source.stack()?;
        (self.runs(stack) == Some(play)).then_some(stack)
    }

    /// Stops the cue stack `stack` where it runs, or in the take of the song when only the take has it on.
    fn stop_stack(&mut self, stack: u16) -> Result<Begun, Refusal> {
        if let Some(play) = self.runs(stack) {
            return self.off(play, false);
        }
        if self.take_has(Held::Stack(stack)) {
            let at_once = false;
            let deed = Deed::Off { stack, at_once };
            self.room_to_take(0, deed)?;
            self.did(What::Did(deed));
        }
        Ok(Begun::Queued)
    }

    /// A press ends `play` as [`Self::end`] does.
    fn off(&mut self, play: PlayId, at_once: bool) -> Result<Begun, Refusal> {
        if let Some(stack) = self.live(play).and_then(|live| live.source.stack()) {
            self.room_to_take(1, Deed::Off { stack, at_once })?;
        }
        if let Some(stack) = self.end(play, at_once)? {
            self.did(What::Did(Deed::Off { stack, at_once }));
        }
        Ok(Begun::Queued)
    }

    /// Stops `play` as Stop does, or ends it `at_once` with what it left. Gives its cue stack when
    /// that changes something.
    fn end(&mut self, play: PlayId, at_once: bool) -> Result<Option<u16>, Refusal> {
        let stack = self.live(play).and_then(|live| live.source.stack());
        let changes = if at_once {
            self.release_hold(play)?;
            true
        } else {
            self.stop(play)?
        };
        Ok(stack.filter(|_| changes))
    }

    /// Stops `play` as Stop does. Gives whether that changes something ([`Self::stop_of`]).
    fn stop(&mut self, play: PlayId) -> Result<bool, Refusal> {
        let Some(stop) = self.live(play).and_then(|live| self.stop_of(live)) else {
            return Ok(false);
        };
        self.push(EngineCommand::Stop(stop), Brings::Nothing)?;
        self.stopped(stop);
        Ok(true)
    }

    /// Ends `play`, playing or kept, if it is there: what it held shows what is underneath
    /// in the next frame.
    fn release_hold(&mut self, play: PlayId) -> Result<(), Refusal> {
        if self.live(play).is_some() {
            self.release(play)?;
        }
        Ok(())
    }

    /// Record: every value of the programmer becomes the cue of a new cue stack, in real
    /// units (M5), at the first free number. The cue stack starts first, then the
    /// programmer lets its values go, in the same chunk: the cue stack is the latest start,
    /// so the output does not change.
    fn record_cue(&mut self) -> Result<Begun, Refusal> {
        let (cue, released) = self.programmer_cue()?;
        let stack = (1..=u16::MAX)
            .find(|stack| self.show.get(*stack).is_none())
            .ok_or(Refusal::TooManyCues {
                most: engine_core::CUES as u16,
            })?;
        let (page, cell) = self.show.free_cell().ok_or(Refusal::CellTaken)?;
        let name = self.show.new_name(stack)?;
        let show = self
            .show
            .put(SavedCue { stack, name, cue }, &self.patch)?
            .place(Button {
                stack,
                page,
                cell,
                columns: 1,
                rows: 1,
                press: Press::Hybrid,
                held: HeldPress::AtOnce,
                playback: Playback::Button,
                start: When::Now,
            })?;
        self.patch.fits_cues(show.rows())?;
        let plan = show.plan(stack)?;
        // No play uses a new cue stack number: its cue stacks need no publish.
        let play = self.start(
            (Source::Stack(stack), show.priority(stack)),
            (When::Now, false, u8::MAX),
            plan,
            None,
            Some(&released),
            None,
        )?;
        self.show.set(Arc::new(show));
        self.recorded = Some(stack);
        self.started((stack, u8::MAX, [0; LEVELS]), None);
        self.did_record(&released);
        Ok(Begun::Started { play })
    }

    /// Record a cue into the cue stack `stack`: every value of the programmer becomes a new
    /// cue after its last cue, in real units (M5), and the programmer lets its values go
    /// (A 49). The cue stack does not start or stop: a play of it that runs takes the new
    /// cue at once.
    fn record_into(&mut self, stack: u16) -> Result<Begun, Refusal> {
        let (cue, released) = self.programmer_cue()?;
        let show = self.show.record_cue(stack, cue, &self.patch)?;
        self.patch.fits_cues(show.rows())?;
        let begun = self.store(show, &released, Some(CueMove::in_place(stack)), Vec::new())?;
        self.did_record(&released);
        Ok(begun)
    }

    /// Record as cue: every value of the programmer becomes a cue of the open song with
    /// the Playhead at `playhead` (SONG-CUES), and the programmer lets its values go. The show of the song gives light from then
    /// on, so that the light stays: it starts when it does not play. The Playhead stays as it is. When
    /// the cue starts after `now`, the place of the Playhead now, the programmer lets its values go only
    /// there ([`Self::hand_over`]).
    /// `Stale` when the open song is not `pressed`, the one of the press.
    fn record_song_cue(
        &mut self,
        pressed: [u8; 32],
        playhead: Duration,
        now: Duration,
    ) -> Result<Begun, Refusal> {
        let song = (self.current_song().cloned())
            .filter(|song| song.hash == pressed)
            .ok_or(Refusal::Stale)?;
        let (cue, released) = self.programmer_cue()?;
        let before = self.show();
        let data = song.phases(&before);
        let show = before.with_song_cue(&song.hash, data, playhead, cue, &self.patch)?;
        // the new cue has the last number
        let new = (show.song_cues(&song.hash, data).into_iter()).max_by_key(|(number, _)| *number);
        let (number, cue) = new.ok_or(Refusal::NotACommand)?;
        if Duration::from_millis(cue.time.into()) <= now {
            let begun = self.store_song_cue(show, song.hash, &released)?;
            self.did_record(&released);
            return Ok(begun);
        }
        let begun = self.store_song_cue(show, song.hash, &Released::default())?;
        let new = NewCue {
            song: song.hash,
            cue: number,
        };
        self.grabs.hold_until(new);
        for at in released.channels() {
            if let Some(value) = self.held_channel(at).filter(|_| !self.channel_waits(at)) {
                self.raw_until.insert(at, (new, value));
            }
        }
        Ok(begun)
    }

    /// The show `show` with a new cue of the open song `song`, whose show gives light from now on.
    /// The programmer lets the values `released` go in the same change.
    fn store_song_cue(
        &mut self,
        show: Show,
        song: [u8; 32],
        released: &Released,
    ) -> Result<Begun, Refusal> {
        if self.has_song_show() {
            let light = PatchEffect::Send(EngineCommand::Transport(Transport::Show));
            return self.store(show, released, None, vec![light]);
        }
        // No play has the cues of this song: the cue stacks need no publish.
        let plan = Source::Song(song).plan(&show, self.songs())?;
        let play = self.start_song_show(plan, Transport::Show, Some(released))?;
        self.show.set(Arc::new(show));
        Ok(Begun::Started { play })
    }

    /// The hand let the values `released` go, because Record took them. What waits for a cue stays.
    fn did_record(&mut self, released: &Released) {
        if self.grabs.waits().next().is_none() {
            return self.did(What::Did(NOTHING_HELD));
        }
        for deed in self.releases(&released.held) {
            self.did(What::Did(deed));
        }
    }

    /// The deeds that let the values `held` go, and no other value.
    fn releases(&self, held: &[HeldPart]) -> Vec<Deed> {
        (held.iter())
            .filter_map(|(property, group, runs)| {
                let target = self.patch.target_of(*group, runs)?;
                Some(Deed::Release {
                    target: Some(target),
                    property: Some(*property),
                })
            })
            .collect()
    }

    /// Each cue that takes light of the programmer over, with its start as it is now.
    fn cue_starts(&self) -> BTreeMap<NewCue, CueStart> {
        let raw = self.raw_until.values().map(|(cue, _)| *cue);
        let cues: BTreeSet<NewCue> = self.grabs.waits().chain(raw).collect();
        (cues.into_iter())
            .map(|new| {
                let song = self.current_song().filter(|song| song.hash == new.song);
                let data = song.and_then(|song| song.phases(&self.show));
                let cues = self.show.song_cues(&new.song, data);
                let cue = cues.iter().find(|(number, _)| *number == new.cue);
                let at = Duration::from_millis(cue.map_or(0, |(_, cue)| cue.time.into()));
                (new, CueStart { song: new.song, at })
            })
            .collect()
    }

    /// The start of the first cue that takes light of the programmer over.
    pub fn waits_for_cue(&self) -> Option<CueStart> {
        self.cue_starts().into_values().min_by_key(|start| start.at)
    }

    /// Whether the programmer holds the raw channel `at`, counted from 0, only until a cue takes it
    /// over.
    fn channel_waits(&self, at: usize) -> bool {
        (self.raw_until.get(&at)).is_some_and(|(_, value)| self.held_channel(at) == Some(*value))
    }

    /// The cues changed from the show `before`. A value that waits for a cue goes with it. When the
    /// cue is gone, the hand holds the value.
    fn follow_cues(&mut self, before: &Show) {
        let show = self.show();
        let now = |new: NewCue| {
            let cue = show.song_cue_after(before, &new.song, new.cue)?;
            Some(NewCue { cue, ..new })
        };
        self.grabs.follow_cues(now);
        self.raw_until = (core::mem::take(&mut self.raw_until).into_iter())
            .filter_map(|(at, (new, value))| Some((at, (now(new)?, value))))
            .collect();
    }

    /// The programmer lets go of each value that waits for a cue where the Playhead is now, at
    /// `playhead` in the song `song`, or for a cue of another song. A newer value of the hand stays.
    pub fn hand_over(&mut self, song: Option<[u8; 32]>, playhead: Duration) -> Result<(), Refusal> {
        let mut starts = self.cue_starts();
        starts.retain(|_, start| start.ends(song, playhead));
        if starts.is_empty() {
            return Ok(());
        }
        let ends = |new: NewCue| starts.contains_key(&new);
        let held = self.grabs.held_until(|new| new.is_some_and(ends));
        let channels = (self.raw_until.iter())
            .filter(|(at, (new, _))| ends(*new) && self.channel_waits(**at))
            .map(|(at, _)| *at);
        let raw = (self.commands.desk().raw).leave(channels, Duration::ZERO);
        if !held.is_empty() || !raw.is_empty() {
            let patch = Arc::clone(&self.patch);
            let visits = held.iter().map(|(.., runs)| run_visits(runs)).sum();
            self.let_go_grabs(raw, None, visits, |grabs| {
                (held.iter())
                    .flat_map(|(property, _, runs)| {
                        grabs.let_go(Some(*property), runs, &patch, Duration::ZERO)
                    })
                    .collect()
            })?;
        }
        self.raw_until.retain(|_, (new, _)| !ends(*new));
        for deed in self.releases(&held) {
            self.note(What::Did(deed));
        }
        Ok(())
    }

    /// The show `show`, which have the values `released` of the programmer, and the programmer lets
    /// these values go in the same change, with `effects`.
    fn store(
        &mut self,
        show: Show,
        released: &Released,
        moved: Option<CueMove>,
        mut effects: Vec<PatchEffect>,
    ) -> Result<Begun, Refusal> {
        effects.extend(
            (released.raw.iter()).map(|change| PatchEffect::Send(EngineCommand::Raw(*change))),
        );
        let begun = self.publish(effects, Some(&show), None, &released.runs, moved)?;
        self.show.set(Arc::new(show));
        Ok(begun)
    }

    /// Makes each of `stores` on top of `edit`, in their order, as one change: all of them, or none.
    /// The programmer keeps its values, so the output does not change until it lets them go
    /// (UPDATE-CUE). Each running cue stack that refers to a palette takes its new positions (Q21).
    fn store_all(&mut self, mut edit: Edit, stores: Vec<Store>) -> Result<Begun, Refusal> {
        for store in stores {
            let patch = edit.patch.as_ref().unwrap_or(&self.patch);
            let show = edit.show.as_ref().unwrap_or(&self.show);
            // the grabs are on the patch of now, so it gives their values
            let (cue, held) = match store {
                Store::UpdateCue {
                    stack,
                    cue,
                    property,
                    runs,
                } => {
                    let parts = self.patch.colour_parts();
                    let held = self.grabs.held_property(property, &runs, parts);
                    ((stack, cue), self.patch.cue(&held, &[])?)
                }
                Store::UpdateCueChannels { stack, cue, sets } => {
                    let named = |at: usize| {
                        sets.iter().any(|(universe, set)| {
                            usize::from(*universe) == at / ADDRESSES && set.has(at % ADDRESSES)
                        })
                    };
                    let channels = (self.patch)
                        .cue_channels(|at| named(at).then(|| self.held_channel(at)).flatten());
                    let held = (self.patch.cue(&[], &[])?).with_channels(&channels).ok_or(
                        Refusal::TooManyEntries {
                            most: engine_core::Cue::MOST as u16,
                        },
                    )?;
                    ((stack, cue), held)
                }
                Store::PositionPalette { name, runs } => {
                    let heads = self.grabs.held_positions(&runs);
                    if heads.is_empty() {
                        return Err(Refusal::EmptyProgrammer);
                    }
                    let patch = patch.with_position_palette(name.as_str(), heads);
                    edit.show = Some(show.rebind(&patch)?);
                    edit.patch = Some(Arc::new(patch));
                    continue;
                }
            };
            if held.as_slice().is_empty() && held.channels().is_empty() {
                return Err(Refusal::EmptyProgrammer);
            }
            let show = show.update_cue(cue, &held, patch)?;
            patch.fits_cues(show.rows())?;
            edit.show = Some(show);
        }
        self.install(edit)
    }

    /// The cue that Record stores, in real units (M5), and the values of the programmer. The Record option says what the cue holds (M7, A 126): each value of
    /// the programmer, or each attribute of each fixture with a light that holds one, or of
    /// every fixture, with the value of the output before the Grand Master, the group
    /// masters and Blackout. A value that the programmer set on a group gives a group entry
    /// when all heads of the group have one value of it (M6). The cue also holds each raw
    /// channel of a fixture that is held, as a channel value, with each Record option, and with
    /// the values of the output also each channel value of a cue that plays
    /// (PROGRAMMER-CHANNELS). A value that waits for its cue is no value of the programmer here: it
    /// is in that cue. `EmptyProgrammer` when the cue has no light and no channel.
    fn programmer_cue(&self) -> Result<(engine_core::Cue, Released), Refusal> {
        let held = self.grabs.held_runs();
        let runs: Vec<LightRun> = held.iter().map(|(run, _, _)| *run).collect();
        let hand_channel = |at| self.held_channel(at).filter(|_| !self.channel_waits(at));
        let raw = self.patch.cue_channels(hand_channel);
        let of_channels: Vec<LightRun> = (raw.iter())
            .map(|held| held.fixture)
            .filter_map(|fixture| self.patch.member(Member::Fixture { fixture }).ok())
            .collect();
        let ends = |run: LightRun| {
            let first = u32::from(run.first().index());
            (first, first + u32::from(run.count()))
        };
        let touched = |lights: LightRun| {
            let (first, end) = ends(lights);
            (runs.iter().chain(&of_channels))
                .map(|run| ends(*run))
                .any(|(from, to)| from < end && first < to)
        };
        let shown = |of: &dyn Fn(LightRun) -> bool| {
            let before = self.shared.before_masters.read();
            let values = self.patch.shown(
                of,
                |field| before.word(field),
                |light| before.intensity(light),
            );
            // the channel values of the cues that play are values of the output too
            let mut channels =
                (self.patch).cue_channels(|at| self.held_channel(at).or_else(|| before.direct(at)));
            channels.retain(|held| {
                let fixture = Member::Fixture {
                    fixture: held.fixture,
                };
                self.patch.member(fixture).is_ok_and(of)
            });
            (values, channels)
        };
        let (values, channels) = match self.commands.desk().record_option {
            RecordOption::ChangedAttributes => (held, raw),
            RecordOption::TouchedFixtures => shown(&touched),
            RecordOption::FullOutput => shown(&|_| true),
        };
        if values.is_empty() && channels.is_empty() {
            return Err(Refusal::EmptyProgrammer);
        }
        let cue = (self.patch.cue(&values, &self.grabs.group_holds())?)
            .with_channels(&channels)
            .ok_or(Refusal::TooManyEntries {
                most: engine_core::Cue::MOST as u16,
            })?;
        let bound = self.patch.bind_channels(&cue)?;
        let raw = self
            .commands
            .desk()
            .raw
            .leave(bound.iter().map(|(at, _)| *at as usize), Duration::ZERO);
        let held = self.grabs.held_until(|new| new.is_none());
        Ok((cue, Released { runs, raw, held }))
    }

    /// Lets go of `property`, or of each property when `None`, on the lights of `runs`, and
    /// of the raw holds that `raw` ends, in one change, with the Fade `fade` (A 65).
    fn let_go(
        &mut self,
        (target, property): (Option<Target>, Option<Property>),
        runs: &[LightRun],
        raw: Vec<RawChange>,
        fade: Duration,
    ) -> Result<(), Refusal> {
        let held = self.grabs.releasing(property, runs);
        let deed = Deed::Release { target, property };
        if !held.is_empty() {
            self.room_to_take(raw.len() + 1, deed)?;
        }
        let patch = Arc::clone(&self.patch);
        // with no Fade also a value that is in the fade of an earlier release ends
        let cut = (fade.is_zero() && !runs.is_empty())
            .then(|| Grabs::cut(property, runs, &patch))
            .flatten();
        // with no Fade the tick only drops the words of these lights
        let visits = if fade.is_zero() { 0 } else { run_visits(&held) };
        self.let_go_grabs(raw, cut, visits, |grabs| {
            grabs.let_go(property, &held, &patch, fade)
        })?;
        if !held.is_empty() {
            self.did(What::Did(deed));
        }
        Ok(())
    }

    /// The end of the hold of each held channel of `sets`, with the Fade `fade`. With no Fade also a
    /// channel that is in the fade of an earlier release ends.
    fn raw_leave(&self, sets: Vec<(u16, ChannelSet)>, fade: Duration) -> Vec<RawChange> {
        if fade.is_zero() {
            return (sets.into_iter())
                .map(|(universe, set)| RawChange::Leave {
                    universe,
                    set,
                    fade,
                })
                .collect();
        }
        let channels = (sets.into_iter()).flat_map(|(universe, set)| set.channels(universe));
        self.commands.desk().raw.leave(channels, fade)
    }

    fn playing_work(&self) -> usize {
        self.plays.iter().flatten().map(Live::wake_work).sum()
    }

    /// The work of the plays that Record started (RECORD-ROOM).
    fn record_work(&self) -> usize {
        self.plays
            .iter()
            .flatten()
            .filter(|live| live.recorded)
            .map(Live::wake_work)
            .sum()
    }

    /// Checks the work of a command: the plays book `playing` after it, and the lights it
    /// changes `extra_lights` more. A command that adds play work keeps the plays of the
    /// wake in the [`play_room`] of the rig and a part of its [`record_room`]: all of it
    /// for a start in the part of Record (`record`), else only the part that the plays of
    /// Record use. So the plays never take the reserve of the programmer and a palette
    /// store, and the cue stacks leave the record room to Record (RECORD-ROOM).
    /// Even a full set of plans leaves room to write one light property and release it.
    fn check_work(
        &self,
        mut playing: usize,
        extra_lights: usize,
        record: bool,
    ) -> Result<(), Refusal> {
        if playing > self.playing_work() {
            self.check_play_room(playing, record)?;
        }
        let mut lights = self.grabs.reserved() + extra_lights;
        for (_, work) in &self.prefix_work {
            match work {
                PrefixWork::Plan(visits) => playing += visits,
                PrefixWork::Lights(visits) => lights += visits,
            }
        }
        let remaining = cue_stacks::WORK_LIMIT
            .checked_sub(playing)
            .ok_or(Refusal::WorkLimit)?;
        if lights > remaining.max(ONE_GRAB) {
            return Err(Refusal::WorkLimit);
        }
        Ok(())
    }

    /// Checks that the FX of the plays but those of `ending`, with `places` more, keep in the
    /// [`Cue::FX`] that run at the same time (FX-ITEM). A play in its Fade out and a kept play
    /// keep their places. A command that needs no place is never refused.
    fn check_fx(&self, places: usize, ending: impl Fn(&Live) -> bool) -> Result<(), Refusal> {
        let others: usize = (self.plays.iter().flatten())
            .filter(|live| !ending(live))
            .map(Live::fx_places)
            .sum();
        if places > 0 && others + places > Cue::FX {
            return Err(Refusal::NoFreeFx);
        }
        Ok(())
    }

    /// Sends `press`, a Go or a Back, to `play`, after which its rows show the cues `rows`: the
    /// cue that comes needs places for its FX, with the cue that fades out (FX-ITEM). Refused,
    /// the active cue stays.
    fn press_row(
        &mut self,
        play: PlayId,
        (press, rows): (EngineCommand, [u16; LEVELS]),
    ) -> Result<(), Refusal> {
        let Some(live) = self.live(play) else {
            return Ok(());
        };
        let plan = &live.current.plan;
        let last = plan.fx_leaving(live.rows, rows);
        // what fades out since an earlier press ends first when the places are not enough
        let leaving = last.map_or(0, |last| last + live.leaving.1);
        let places = plan.fx_places(rows) + last.unwrap_or(0);
        let deed = match (press, live.source.stack()) {
            (EngineCommand::Go(press), Some(stack)) => {
                let (row, _) = press.step();
                Some(Deed::Go { stack, row })
            }
            (EngineCommand::Back(press), Some(stack)) => {
                let (row, _) = press.step();
                Some(Deed::Back { stack, row })
            }
            _ => None,
        };
        self.check_fx(places, |live| live.play == play)?;
        if let Some(deed) = deed {
            self.room_to_take(1, deed)?;
        }
        self.push(press, Brings::Nothing)?;
        let sent = self.commands.sent();
        if let Some(Some(live)) = self.plays.get_mut(play.slot()) {
            (live.rows, live.leaving) = (rows, (sent, leaving));
        }
        if let Some(deed) = deed {
            self.did(What::Did(deed));
        }
        Ok(())
    }

    /// Checks that the plays, which book `playing`, keep in their room ([`Self::check_work`]).
    fn check_play_room(&self, playing: usize, record: bool) -> Result<(), Refusal> {
        let queued: usize = (self.prefix_work.iter())
            .map(|(_, work)| match work {
                PrefixWork::Plan(visits) => *visits,
                PrefixWork::Lights(_) => 0,
            })
            .sum();
        let rig = self.patch.patched_lights();
        let records = if record {
            record_room(rig)
        } else {
            self.record_work().min(record_room(rig))
        };
        let room = play_room(rig).saturating_sub(self.control_room(rig));
        if playing + queued > room + records {
            return Err(Refusal::WorkLimit);
        }
        Ok(())
    }

    /// The visits of the reserve for the controls that the `rig` lights show, inside the cap of
    /// [`reserve`].
    fn control_room(&self, rig: usize) -> usize {
        let left = (cue_stacks::WORK_LIMIT / 4).saturating_sub(reserve(rig));
        (self.patch.controls_shown() * ONE_GRAB).min(left)
    }

    fn check_plan_bytes(&self, extra: u64) -> Result<(), Refusal> {
        let freed = self.shared.plan_bytes_freed.load(Ordering::Acquire);
        if self.plan_bytes.saturating_sub(freed) + extra > cue_stacks::PLAN_BYTES as u64 {
            return Err(Refusal::WorkLimit);
        }
        Ok(())
    }

    fn live(&self, play: PlayId) -> Option<&Live> {
        self.plays
            .get(play.slot())?
            .as_ref()
            .filter(|live| live.play == play)
    }

    /// What stops `live`, as Stop does: its Fade out is the one of its cue stack.
    fn stop_of(&self, live: &Live) -> Option<Stop> {
        let fade_out = (live.source.stack())
            .map_or(Duration::ZERO, |stack| self.show.fade_out(stack).duration());
        (live.state).stop(live.play, self.show.rules(), fade_out)
    }

    /// What stops each other cue stack of the solo group of `stack` that runs (A 48).
    fn solo_stops(&self, stack: u16) -> Vec<Stop> {
        let Some(group) = self.show.solo_group(stack) else {
            return Vec::new();
        };
        self.plays
            .iter()
            .flatten()
            .filter(|live| {
                live.source.stack().is_some_and(|other| {
                    other != stack && self.show.solo_group(other) == Some(group)
                })
            })
            .filter_map(|live| self.stop_of(live))
            .collect()
    }

    /// The front keeps up with `stop` of [`Self::stop_of`], which the queue took.
    fn stopped(&mut self, stop: Stop) {
        let Some(Some(live)) = self.plays.get_mut(stop.play().slot()) else {
            return;
        };
        match stop.way() {
            StopWay::FadeOut(_) => live.sends(PlayEvent::FadeOut(())),
            StopWay::Keep => {
                self.prefix_work
                    .push_back((self.commands.sent(), PrefixWork::Plan(live.work())));
                live.sends(PlayEvent::Keep);
            }
            StopWay::Release => self.released(stop.play()),
        }
    }

    /// Ends `play`, which is live: its plan goes back.
    fn release(&mut self, play: PlayId) -> Result<(), Refusal> {
        self.push(EngineCommand::Release { play }, Brings::Nothing)?;
        self.released(play);
        Ok(())
    }

    /// The front keeps up with the Release of `play`, which the queue took.
    fn released(&mut self, play: PlayId) {
        if let Some(old) = self.plays.get_mut(play.slot()).and_then(Option::take) {
            let terminal = old.work_before_release();
            if terminal > 0 {
                self.prefix_work
                    .push_back((self.commands.sent(), PrefixWork::Plan(terminal)));
            }
        }
    }

    /// Reconcile ended and frozen versions before checking the next admission.
    fn reap(&mut self) {
        let applied = self.shared.applied.load(Ordering::Acquire);
        self.grabs.passed(applied);
        while self
            .prefix_work
            .front()
            .is_some_and(|(sent, _)| *sent <= applied)
        {
            self.prefix_work.pop_front();
        }
        for (((((slot, ended), kept), fading), launched), leaving) in self
            .plays
            .iter_mut()
            .zip(&self.shared.ended)
            .zip(&self.shared.kept)
            .zip(&self.shared.fading)
            .zip(&self.shared.launched)
            .zip(&self.shared.leaving)
        {
            let Some(live) = slot else { continue };
            if live.play.generation == ended.load(Ordering::Acquire) {
                *slot = None;
                self.retired += 1;
                continue;
            }
            if live.play.generation == fading.load(Ordering::Acquire) {
                live.state = PlayState::reached(PlayEvent::FadeOut(()));
            }
            if live.play.generation == launched.load(Ordering::Acquire) {
                live.state = live.state.after(PlayEvent::Launch).unwrap_or(live.state);
            }
            let (sent, booked) = live.leaving;
            if sent <= applied {
                live.leaving = (sent, booked.min(leaving.load(Ordering::Acquire)));
            }
            let frozen = kept.load(Ordering::Acquire);
            let version = live.versions().find(|v| v.sent == frozen).cloned();
            if let Some(version) = version {
                live.current = version;
                live.earlier = None;
                live.state = PlayState::reached(PlayEvent::Keep);
            } else if live.current.sent <= applied {
                live.earlier = None;
            } else if let Some(history) = &mut live.earlier {
                // Keep the plan the last completed prefix installed, plus its
                // queued successors. Continuous edits cannot pin every old plan.
                let installed = history.partition_point(|version| version.sent <= applied);
                if installed > 1 {
                    Arc::make_mut(history).drain(..installed - 1);
                }
            }
        }
    }

    fn released_all(&mut self) {
        self.forget(|_| true);
        self.grabs.clear();
        self.raw_until.clear();
        self.grabs.sent(self.commands.sent(), None);
    }

    fn forget(&mut self, ends: impl Fn(&Live) -> bool) {
        for slot in &mut self.plays {
            if slot.as_ref().is_some_and(&ends)
                && let Some(old) = slot.take()
            {
                let terminal = old.work_before_release();
                if terminal > 0 {
                    self.prefix_work
                        .push_back((self.commands.sent(), PrefixWork::Plan(terminal)));
                }
                self.retired += 1;
            }
        }
        self.free.unpark();
    }

    /// `QueueFull` unless `places` of the command queue are free now and `returns`
    /// more boxes may go back.
    fn room(&self, places: usize, returns: usize) -> Result<(), Refusal> {
        let held = self.plays.iter().flatten().count() as u64;
        if self.commands.slots() < places
            || returns > 0
                && on_their_way(&self.shared, self.retired)
                    + held
                    + returns as u64
                    + self.commands.reserved() as u64
                    > RETIRED as u64
        {
            self.free.unpark();
            return Err(Refusal::QueueFull);
        }
        Ok(())
    }

    /// Set the file budget used to admit edits before serving a desk that can save
    /// its show. Only the front's patch metadata changes; the live rig stays put.
    pub fn keep_show_in(&mut self, limit: rig::Limit) {
        self.patch = Arc::new((*self.patch).clone().kept_in(limit));
    }

    /// No fixture patched and the Mixer's default settings: nothing an open could
    /// replace. A saved cue stack, a play and a live or kept grab each need a patched fixture
    /// (an unpatch lets the grabs of its lights go), so none is left either.
    fn as_it_starts(&self) -> bool {
        self.patch.fixtures().is_empty() && self.show.rules() == MixRules::default()
    }

    /// The saved cue stacks as they are now.
    pub fn show(&self) -> Arc<Show> {
        Arc::clone(&self.show)
    }

    /// Publish every effect of one edit in one FIFO chunk. Starts admitted since
    /// prepare participate. Each replacement reserves a return even if the play
    /// naturally ends or keeps its older version before the chunk is applied. The
    /// programmer lets go of `released` in the same chunk, as Record does (M12): their
    /// holds are booked already, so they add no work to the check. `moved` is the cue that
    /// moved or went in `show`.
    fn publish(
        &mut self,
        effects: Vec<PatchEffect>,
        show: Option<&Show>,
        patch: Option<&Patch>,
        released: &[LightRun],
        moved: Option<CueMove>,
    ) -> Result<Begun, Refusal> {
        let news = (patch.filter(|patch| patch.palettes_differ(&self.patch)))
            .map(|patch| self.grabs.news(&self.patch, patch))
            .unwrap_or_default();
        let grabbing = !released.is_empty()
            || !news.is_empty()
            || effects.iter().any(|e| {
                matches!(
                    e,
                    PatchEffect::Grab { .. }
                        | PatchEffect::Release { .. }
                        | PatchEffect::Gone { .. }
                        | PatchEffect::Rebind { .. }
                )
            });
        let places = effects.iter().map(places).sum::<usize>() + usize::from(grabbing);
        let mut changed = Vec::new();
        let mut playing = self.playing_work();
        let fx_before: usize = self.plays.iter().flatten().map(Live::fx_places).sum();
        let mut fx = fx_before;
        let mut moved_rows = Vec::new();
        if let Some(show) = show {
            for live in self.plays.iter().flatten() {
                if let Some(plan) = live.new_plan(show, self.songs(), moved) {
                    let rows = moved.map_or(live.rows, |moved| {
                        let active = ActiveCues {
                            cues: live.rows,
                            ..ActiveCues::default()
                        };
                        live.current
                            .plan
                            .active_after(moved, &plan, active, None)
                            .0
                            .cues
                    });
                    let ends = (live.current.plan.ends()).then(|| live.fx_places());
                    let places = plan.fx_places(rows) + live.leaving.1;
                    fx = fx - live.fx_places() + places.max(ends.unwrap_or(0));
                    moved_rows.push((live.play, rows));
                    playing = playing - live.wake_work()
                        + cue_stacks::play_work(live.work_after_edit(&plan));
                    changed.push(Version {
                        play: live.play,
                        sent: self.commands.sent() + places as u64 + changed.len() as u64 + 1,
                        plan,
                    });
                }
            }
        }
        let tables = effects
            .iter()
            .filter(|e| matches!(e, PatchEffect::Fields(_)))
            .count();
        let returns = tables + changed.len();
        self.room(places + changed.len(), returns)?;
        let bytes = changed.iter().map(|v| v.plan.bytes() as u64).sum();
        let visits = effects.iter().map(light_visits).sum::<usize>() + news.visits();
        let mut book = visits;
        for effect in &effects {
            if let PatchEffect::Grab { value, runs, .. } = effect {
                book += self.grabs.fits(value.property(), runs)?;
            }
        }
        for held in &news.set {
            book += self.grabs.fits(held.value.property(), &held.runs)?;
        }
        if fx > fx_before && fx > Cue::FX {
            return Err(Refusal::NoFreeFx);
        }
        if !changed.is_empty() || book > 0 {
            self.check_work(playing, book, !released.is_empty())?;
            self.check_plan_bytes(bytes)?;
        }
        let room = self.commands.places(places + changed.len(), &self.shared)?;
        let mut queued = Vec::with_capacity(places + changed.len());
        let mut begun = Begun::Queued;
        let mut sets = Vec::new();
        let named = patch;
        let patch = patch.unwrap_or(self.patch.as_ref());
        for effect in effects {
            match effect {
                PatchEffect::Patched { fixture } => begun = Begun::Patched { fixture },
                PatchEffect::Fields(table) => {
                    queued.push((EngineCommand::Fields, Brings::Fields(table)));
                }
                PatchEffect::Send(command) => queued.push((command, Brings::Nothing)),
                PatchEffect::Gone { lights } => {
                    sets.extend(self.grabs.let_go(None, &[lights], patch, Duration::ZERO));
                }
                PatchEffect::Rebind { lights } => {
                    sets.extend(self.grabs.rebind(&[lights], patch));
                }
                PatchEffect::Release {
                    property,
                    runs,
                    fade,
                } => {
                    let held = self.grabs.releasing(Some(property), &runs);
                    sets.extend(self.grabs.let_go(Some(property), &held, patch, fade));
                }
                PatchEffect::Grab {
                    value,
                    runs,
                    palette,
                    fade,
                    group,
                } => {
                    let grab = GrabId {
                        generation: self.grabbed.wrapping_add(1),
                    };
                    self.grabbed = grab.generation;
                    let held = grabs::Held {
                        value,
                        palette,
                        group,
                        runs,
                        until: None,
                    };
                    sets.extend(self.grabs.hold(held, fade, patch));
                    begun = Begun::Grabbed { grab };
                }
            }
        }
        if let Some(patch) = named {
            sets.extend(self.grabs.follow(&self.patch, patch, news));
        }
        sets.extend(self.grabs.recorded(released, patch));
        // one command for every grab change of the edit, in the place booked for it
        let sets: Option<Changes> = grabbing.then(|| sets.into());
        if let Some(sets) = &sets {
            queued.push((EngineCommand::Grabs, Brings::Grabs(Arc::clone(sets))));
        }
        queued.extend(changed.iter().map(|v| {
            let plan = EngineCommand::Plan { play: v.play };
            (plan, Brings::Plan(v.clone(), moved))
        }));
        room.send(queued, self.clock.now(), self.arrival);
        if grabbing {
            self.grabs.sent(self.commands.sent(), sets);
        }
        self.retired += returns as u64;
        self.plan_bytes += bytes;
        let lights = visits + run_visits(released);
        if lights > 0 {
            self.prefix_work
                .push_back((self.commands.sent(), PrefixWork::Lights(lights)));
        }
        for version in changed {
            if let Some(Some(live)) = self.plays.get_mut(version.play.slot()) {
                if live.current.plan.ends() {
                    Arc::make_mut(live.earlier.get_or_insert_with(Default::default))
                        .push(live.current.clone());
                }
                live.current = version;
            }
        }
        for (play, rows) in moved_rows {
            if let Some(Some(live)) = self.plays.get_mut(play.slot()) {
                live.rows = rows;
            }
        }
        if returns != 0 {
            self.free.unpark();
        }
        Ok(begun)
    }

    /// Queues the changes `raw` of the raw holds, `cut`, and the grab changes that `make` makes in the
    /// book, all in one wake: one place of the queue for each change of `raw` and one for the grabs,
    /// and the book keeps every box until the tick applied them. `visits` are booked for the lights
    /// that fade. A cut books none: the tick skips it while nothing fades. Nothing changes when there
    /// is no room.
    fn let_go_grabs(
        &mut self,
        raw: Vec<RawChange>,
        cut: Option<GrabSet>,
        visits: usize,
        make: impl FnOnce(&mut Grabs) -> Vec<GrabSet>,
    ) -> Result<(), Refusal> {
        if visits == 0 && cut.is_none() {
            return self.push_all(raw.into_iter().map(raw_command).collect(), &[]);
        }
        let room = self.commands.places(raw.len() + 1, &self.shared)?;
        let sets: Changes = cut.into_iter().chain(make(&mut self.grabs)).collect();
        let grabs = (EngineCommand::Grabs, Brings::Grabs(Arc::clone(&sets)));
        let commands = raw.into_iter().map(raw_command).chain([grabs]);
        room.send(commands.collect(), self.clock.now(), self.arrival);
        self.grabs.sent(self.commands.sent(), Some(sets));
        if visits > 0 {
            self.prefix_work
                .push_back((self.commands.sent(), PrefixWork::Lights(visits)));
        }
        Ok(())
    }

    /// Holds the next start of this output's lane until the test releases it.
    #[cfg(feature = "test-support")]
    #[expect(
        clippy::disallowed_types,
        reason = "only the test and the blocking opener rendezvous"
    )]
    pub fn pause_lane_start(
        &mut self,
        output: OutputNumber,
        reached: std::sync::mpsc::Sender<()>,
        release: std::sync::mpsc::Receiver<()>,
    ) {
        self.lane_pause = Some((output, lane::StartPause { reached, release }));
    }

    /// Undoes each output edit whose opening was dropped unfinished, as a failed open
    /// (output-cutover T4): its reserved place is back, the old lane serves on, the
    /// project is as before, a new lane goes to be freed.
    fn take_back_abandoned(&mut self) {
        while let Ok(Unfinished {
            reserved,
            output,
            previous,
            lane,
        }) = self.abandoned.try_recv()
        {
            if reserved {
                self.commands.end_reserve();
            }
            if let Some(lane) = lane {
                free_elsewhere(Brings::Device(lane));
            }
            if let Some(old) = previous {
                old.cutover().apply(CutoverEvent::Refuse);
            }
            if let Ok((project, _)) = self.project.update(ProjectEvent::OpenFailed { output }) {
                self.project = project;
            }
        }
    }

    /// Publishes the prepared output and waits for the old adapter's last write.
    /// `Stopping` once the outputs stopped: nothing was queued (T13).
    pub fn finish(&mut self, opened: Opened) -> Result<(), Unsent> {
        match self.publish_output(opened)?.map(Handoff::wait) {
            Some(false) => Err(Unsent::Stopping),
            Some(true) | None => Ok(()),
        }
    }

    /// Queues the switch in one step. A shared front completes the returned handoff
    /// outside its publisher lock before it answers the command. Once the outputs
    /// stopped nothing is queued, the project goes back to what it was, and the
    /// handoff's [`Handoff::wait`] says `false` (T13).
    pub fn publish_output(&mut self, opened: Opened) -> Result<Option<Handoff>, Refusal> {
        let Opened {
            lease,
            output,
            kind,
            universes,
            rate,
            opened,
            old,
        } = opened;
        let undoes = lease.undoes.clone();
        let (open, reserved, lane) = lease.finish();
        let lane = opened.and_then(|()| lane.ok_or(OpenFailure::Unavailable));
        if reserved {
            self.commands.end_reserve();
        }
        if !self.shared.life.get().sends() {
            if let Ok(lane) = lane {
                free_elsewhere(Brings::Device(lane));
            }
            self.project = self.project.update(ProjectEvent::OpenFailed { output })?.0;
            require_tick(&self.shared.life)?;
            return Ok(Some(Handoff {
                stopped: true,
                previous: None,
                next: None,
                retry: self.retry.clone(),
                old,
                shared: Arc::clone(&self.shared),
                unfinished_wake: None,
            }));
        }
        let command = EngineCommand::Attach {
            output,
            universes,
            rate,
        };
        let previous = self.lanes.get(output.slot()).cloned().flatten();
        let sent = lane
            .map_err(|why| Refusal::CannotOpen { why })
            .and_then(|delivery| {
                let next = delivery.control.clone();
                let brings = if previous.is_some() {
                    Brings::Reroute(delivery, old.reused())
                } else {
                    Brings::Device(delivery)
                };
                self.push(command, brings)?;
                Ok(previous.as_ref().map(|previous| {
                    self.handoff(
                        previous.clone(),
                        Recovery {
                            output,
                            kind,
                            open,
                            lane: next,
                        },
                        old,
                    )
                }))
            });
        let event = if sent.is_ok() {
            self.set_attached_route(output, None);
            ProjectEvent::Opened { output, kind }
        } else {
            if let Some(old) = previous {
                old.cutover().apply(CutoverEvent::Refuse);
            }
            ProjectEvent::OpenFailed { output }
        };
        let before = self.project;
        self.project = before.update(event)?.0;
        self.keep_opened(&before, undoes.as_ref());
        sent
    }

    /// The switch is in the FIFO. Fence the last old frame before starting the drain.
    fn handoff(&self, previous: lane::Control, next: Recovery, old: lane::OldDevice) -> Handoff {
        let unfinished_wake = self.shared.published();
        if unfinished_wake.is_none() {
            previous.publish();
        }
        Handoff {
            stopped: false,
            previous: Some(previous),
            next: Some(next),
            retry: self.retry.clone(),
            old,
            shared: Arc::clone(&self.shared),
            unfinished_wake,
        }
    }

    /// Attaches a test device which takes every channel in the wire run. Tests only:
    /// the product opens every device from the project (`publish_output`).
    #[cfg(any(test, feature = "test-support"))]
    pub fn attach(
        &mut self,
        output: OutputNumber,
        device: Box<dyn Device>,
        universes: Run,
        rate: Rate,
    ) -> Result<(), Refusal> {
        let route = Route::of_run(universes, outputs::Limits::RAW).map_err(|_| REFUSED_ROUTE)?;
        self.attach_device(
            output,
            device,
            route,
            rate,
            ProjectEvent::Attached { output, universes },
        )
    }

    /// Attaches a device with its validated route. The project shows the route bounds.
    /// Tests only, as [`Engine::attach`].
    #[cfg(any(test, feature = "test-support"))]
    pub fn attach_route(
        &mut self,
        output: OutputNumber,
        device: Box<dyn Device>,
        route: Route,
        rate: Rate,
    ) -> Result<(), Refusal> {
        device
            .limits()
            .route(route.spans())
            .map_err(|_| REFUSED_ROUTE)?;
        let bounds = route.bounds();
        self.attach_device(
            output,
            device,
            route,
            rate,
            ProjectEvent::Routed { output, bounds },
        )
    }

    #[cfg(any(test, feature = "test-support"))]
    fn attach_device(
        &mut self,
        output: OutputNumber,
        device: Box<dyn Device>,
        route: Route,
        rate: Rate,
        event: ProjectEvent,
    ) -> Result<(), Refusal> {
        self.check_handoff(output)?;
        let universes = route.bounds();
        RunNumbers {
            first: universes.first(),
            count: universes.count(),
        }
        .check(self.universes)?;
        let (project, _) = self.project.update(event)?;
        self.routed
            .check_edit(&self.patch, &self.project, output, route.spans())?;
        if let Some((fixture, _)) = self.patch.unstreamed(&project) {
            return Err(Refusal::StreamsFixture { fixture });
        }
        let explicit =
            matches!(event, ProjectEvent::Routed { .. }).then(|| Arc::from(route.spans()));
        let previous = self.lanes.get(output.slot()).cloned().flatten();
        if let Some(old) = &previous
            && old.cutover().apply(CutoverEvent::Begin) != CutoverEffect::Open
        {
            return Err(Refusal::Opening);
        }
        let (lane, control) = Lane::start(
            Some(device),
            route,
            self.clock.clone(),
            &self.shared,
            previous.as_ref(),
            #[cfg(feature = "test-support")]
            None,
        )
        .map_err(|_| {
            if let Some(old) = &previous {
                old.cutover().apply(CutoverEvent::Refuse);
            }
            Refusal::CannotOpen {
                why: OpenFailure::Thread,
            }
        })?;
        let next = control.clone();
        let delivery = LaneDelivery {
            lane: Box::new(lane),
            control,
        };
        let brings = if previous.is_some() {
            Brings::Reroute(delivery, false)
        } else {
            Brings::Device(delivery)
        };
        if let Err(reason) = self.push(
            EngineCommand::Attach {
                output,
                universes,
                rate,
            },
            brings,
        ) {
            if let Some(old) = previous {
                old.cutover().apply(CutoverEvent::Refuse);
            }
            return Err(reason);
        }
        if let Some(previous) = previous {
            self.shared.finish_wake(self.shared.published());
            previous.publish();
            previous.finish_handoff(&next, lane::OldDevice::Retired);
        }
        self.set_attached_route(output, explicit);
        self.project = project;
        Ok(())
    }

    fn set_attached_route(&mut self, output: OutputNumber, spans: Option<Arc<[Span]>>) {
        let current = self.routed.0.get(output.slot()).and_then(Option::as_deref);
        if current != spans.as_deref()
            && let Some(slot) = Arc::make_mut(&mut self.routed).0.get_mut(output.slot())
        {
            *slot = spans;
        }
    }

    /// The project with each route as of its last visible switch.
    pub fn project(&self) -> Project {
        let mut project = self.project;
        for (prior, lane) in self.previous_outputs.iter().zip(&self.lanes) {
            if let Some(old) = prior
                && lane.as_ref().is_some_and(lane::Control::waits_to_serve)
            {
                project = old.restore(project);
            }
        }
        project
    }

    fn pending_outputs(&self) -> [Option<PriorOutput>; MAX_OUTPUTS] {
        std::array::from_fn(|slot| {
            let prior = self.previous_outputs.get(slot).copied().flatten()?;
            self.lanes
                .get(slot)?
                .as_ref()?
                .waits_to_serve()
                .then_some(prior)
        })
    }

    /// Capture the descriptors that can be visible in a snapshot of this revision.
    pub fn project_for_snapshot(&self) -> ProjectView {
        ProjectView {
            project: self.project,
            previous: self.previous_outputs,
        }
    }

    /// Whether the output that `command` changes still switches. Undo changes the output of the
    /// last step.
    pub fn waits_for_cutover(&self, command: &Command) -> bool {
        let command = if matches!(command, Command::Undo) {
            self.steps.last().and_then(|step| step.output_command())
        } else {
            Some(command)
        };
        matches!(
            command,
            Some(Command::SetOutput { output, .. } | Command::RemoveOutput { output })
                if self.cutover_pending(*output)
        )
    }

    /// A second client must prepare its output change against the next visible run.
    pub fn cutover_pending(&self, output: OutputNumber) -> bool {
        self.lanes
            .get(output.slot())
            .and_then(Option::as_ref)
            .is_some_and(|lane| lane.cutover().effect(CutoverEvent::Begin) == CutoverEffect::Wait)
    }

    /// Cancel pending transfers and stop sending: the last frame of each output is the rig at
    /// rest in Blackout. An output that was removed just before keeps the last frame that it has.
    /// The tick can still supply a final report.
    pub fn stop_outputs(&self) {
        if self.shared.life.get().sends() {
            for (slot, lane) in self.lanes.iter().enumerate() {
                if let (Some(output), Some(lane)) = (OutputNumber::from_slot(slot), lane) {
                    lane.set_last_frame(at_rest(&self.project, &self.patch, output));
                }
            }
        }
        self.shared.life.apply(LifeEvent::StopOutputs);
        for lane in self.lanes.iter().flatten() {
            lane.cutover().stop();
        }
    }

    /// The cue stack that the last Record made, until the programmer holds a value again.
    pub fn recorded(&self) -> Option<u16> {
        self.recorded
    }

    /// What the lights show now, for as long as the client keeps it.
    pub fn lights_now(&self) -> LightsNow {
        LightsNow(Arc::clone(&self.shared))
    }

    /// Every light a grab holds, after every admitted command: what the
    /// picture shows.
    pub fn held_lights(&self) -> Vec<engine_core::HeldLight> {
        self.grabs.held_lights()
    }

    /// What the programmer holds on the light `light`, counted from 1, after every admitted
    /// command. `None` when it holds nothing.
    pub fn held_light(&self, light: u16) -> Option<engine_core::HeldLight> {
        self.grabs.held_light(light)
    }

    /// The value of the raw channel `at`, counted from 0 over all universes, while the programmer
    /// holds it.
    pub fn held_channel(&self, at: usize) -> Option<u8> {
        self.commands.desk().raw.value(at)
    }

    /// One more for each admitted command that changed the grabs: [`Sender::held_lights`]
    /// changes only with it.
    pub fn grabs_revision(&self) -> u64 {
        self.grabs.revision()
    }

    /// The level of each group master slot of the patch, as it is now.
    pub fn group_masters(&self) -> [u8; GROUP_MASTERS] {
        self.commands.desk().group_masters
    }

    /// The patch as it is now.
    pub fn patch(&self) -> Arc<Patch> {
        Arc::clone(&self.patch)
    }

    /// How many commands this sender queued for the tick thread, so far. A snapshot whose
    /// [`Snapshot::applied`] is this number was taken under the project and the patch as
    /// they are now, or as they were when this number was last read.
    pub fn sent(&self) -> u64 {
        self.commands.sent()
    }

    /// Waits until the tick applied every command this sender queued: the number that a
    /// fresh picture carries as [`Snapshot::applied`]. The work that a grab, a release or
    /// a plan held until then is free for the next admission. Needs a running clock: a
    /// held clock never applies. [`TickFailed`] once the tick thread is gone.
    pub fn wait_applied(&self) -> Result<(), TickFailed> {
        while self.shared.applied.load(Ordering::Acquire) < self.commands.sent() {
            if self.shared.life.get() == life::Life::TickFailed {
                return Err(TickFailed);
            }
            std::thread::yield_now();
        }
        Ok(())
    }

    /// Ends a change, once its commands are queued: the project, the patch and the show
    /// as they are now are the next revision. A change that queues nothing (a rename of a
    /// cue stack no play shows) is told apart from the one before by it. A wake reads the
    /// revision at its cutoff ([`Snapshot::revision`]): a change ended after it is not in
    /// that snapshot.
    pub fn revise(&mut self) {
        self.shared.revision.fetch_add(1, Ordering::Release);
    }

    /// The changes ended so far ([`Sender::revise`]).
    pub fn revision(&self) -> u64 {
        self.shared.revision.load(Ordering::Relaxed)
    }

    /// Queues `command` with what it `brings`. A device `Attach` brings and
    /// `RemoveOutput` send the old one back; `Attach` with no device keeps it. `Writers`
    /// send the old writers back.
    fn push(&mut self, command: EngineCommand, brings: Brings) -> Result<(), Refusal> {
        self.push_all(vec![(command, brings)], &[])
    }

    /// A refused chunk can own devices. Never wait for them to close under the front.
    fn refuse_chunk<T>(
        commands: Vec<(EngineCommand, Brings)>,
        reason: Refusal,
    ) -> Result<T, Refusal> {
        for (_, brings) in commands {
            free_elsewhere(brings);
        }
        Err(reason)
    }

    /// Queues `commands` in one chunk, in order: the tick takes all of them in one wake.
    /// The programmer lets go of `released` in the same chunk, after them (M12): their
    /// holds are booked already, so they add no work to the check. All or nothing: with
    /// no room, each device they bring is freed off this thread.
    fn push_all(
        &mut self,
        mut commands: Vec<(EngineCommand, Brings)>,
        released: &[LightRun],
    ) -> Result<(), Refusal> {
        let needs: Vec<Needs> = commands
            .iter()
            .map(|(command, brings)| self.needs(*command, brings))
            .collect();
        let adds = needs.iter().filter(|needs| needs.adds).count();
        let places = commands.len() + usize::from(!released.is_empty());
        if let Err(reason) = self.room(places, adds) {
            return Self::refuse_chunk(commands, reason);
        }
        let room = match self.commands.places(places, &self.shared) {
            Ok(room) => room,
            Err(reason) => return Self::refuse_chunk(commands, reason),
        };
        let sets: Option<Changes> =
            (!released.is_empty()).then(|| self.grabs.recorded(released, &self.patch).into());
        let grabs = (sets.iter()).map(|of| (EngineCommand::Grabs, Brings::Grabs(Arc::clone(of))));
        commands.extend(grabs);
        room.send(commands, self.clock.now(), self.arrival);
        self.clock.queued();
        for needs in needs {
            self.record(needs);
        }
        if let Some(sets) = sets {
            self.grabs.sent(self.commands.sent(), Some(sets));
            self.prefix_work.push_back((
                self.commands.sent(),
                PrefixWork::Lights(run_visits(released)),
            ));
        }
        Ok(())
    }

    /// What queueing `command` with `brings` asks of the queue and changes in the front.
    /// Changes nothing.
    fn needs(&self, command: EngineCommand, brings: &Brings) -> Needs {
        // The output this command changes, and whether the device there goes back.
        let (changes, sends_back) = match command {
            EngineCommand::Attach { output, .. } => (
                Some(output),
                matches!(brings, Brings::Device(_) | Brings::Reroute(_, _)),
            ),
            EngineCommand::RemoveOutput { output } => (Some(output), true),
            EngineCommand::Tick { .. }
            | EngineCommand::Handed { .. }
            | EngineCommand::Sent { .. }
            | EngineCommand::SetChannel { .. }
            | EngineCommand::ReleaseChannel { .. }
            | EngineCommand::ReleaseChannels
            | EngineCommand::Raw(_)
            | EngineCommand::Doctor(_)
            | EngineCommand::ReleaseAll
            | EngineCommand::Blackout { .. }
            | EngineCommand::Master { .. }
            | EngineCommand::GroupMasters { .. }
            | EngineCommand::Lock { .. }
            | EngineCommand::RecordOption { .. }
            | EngineCommand::Fields
            | EngineCommand::Grab { .. }
            | EngineCommand::Grabs
            | EngineCommand::Start { .. }
            | EngineCommand::Priority { .. }
            | EngineCommand::LongPress { .. }
            | EngineCommand::Level { .. }
            | EngineCommand::Go(_)
            | EngineCommand::Back(_)
            | EngineCommand::Stop(_)
            | EngineCommand::Rules { .. }
            | EngineCommand::Plan { .. }
            | EngineCommand::Release { .. }
            | EngineCommand::StopOnLaunch { .. }
            | EngineCommand::Settle { .. }
            | EngineCommand::Tap
            | EngineCommand::ShowCues { .. }
            | EngineCommand::CountOnBeat { .. }
            | EngineCommand::FollowPlayhead { .. }
            | EngineCommand::Transport(_)
            | EngineCommand::HandTakes { .. }
            | EngineCommand::Feed { .. }
            | EngineCommand::Select { .. }
            | EngineCommand::Offset { .. }
            | EngineCommand::StartOnAudio { .. }
            | EngineCommand::BpmRange { .. }
            | EngineCommand::Beat(_) => (None, false),
        };
        let removes = matches!(command, EngineCommand::RemoveOutput { .. });
        // What goes back now: a start, the plan of a play in its slot; a new plan or a
        // release, the play's plan. A plan the tick thread keeps has its return kept from
        // its start on, so a release takes no more of the queue back: it needs only a
        // place in the command queue. (ReleaseAll, Rules and the removal of cue stacks:
        // their plays go back through `forget`, kept the same way.)
        let device = sends_back
            && changes
                .is_some_and(|output| self.lanes.get(output.slot()).is_some_and(Option::is_some));
        let releases = matches!(command, EngineCommand::Release { .. })
            || matches!(command, EngineCommand::Stop(stop) if stop.way() == StopWay::Release);
        let back = if let EngineCommand::Start { play, .. } = command {
            self.plays.get(play.slot()).is_some_and(Option::is_some)
        } else {
            device
                || releases
                || matches!(brings, Brings::Probe(_))
                || matches!(command, EngineCommand::Plan { .. } | EngineCommand::Fields)
        };
        // one more box on its way back or held by the tick thread: all but a release
        let adds = back && !releases || matches!(command, EngineCommand::Start { .. });
        let next = if let Brings::Device(delivery) | Brings::Reroute(delivery, _) = brings {
            Some(Some(delivery.control.clone()))
        } else {
            removes.then_some(None)
        };
        let generation = if !removes
            && (sends_back || matches!(brings, Brings::Nothing | Brings::Reuse { .. }))
        {
            Generation::Next {
                cutover: matches!(brings, Brings::Reroute(_, _)),
            }
        } else {
            Generation::Same
        };
        Needs {
            changes,
            back: match (back, device) {
                (false, _) => Back::Nothing,
                (true, false) => Back::Box,
                (true, true) => Back::Device,
            },
            adds,
            next,
            generation,
        }
    }

    /// Records in the front one command that is in the queue now: the one place that
    /// does, for [`Sender::push`] and for a chunk of the show.
    fn record(&mut self, needs: Needs) {
        if let (Some(slot), Some(next)) = (
            needs
                .changes
                .and_then(|output| self.lanes.get_mut(output.slot())),
            needs.next,
        ) {
            *slot = next;
        }
        if let Some(output) = needs.changes
            && let Generation::Next { cutover } = needs.generation
            && let Some(generation) = self.generations.get_mut(output.slot())
            && let Some(prior) = self.previous_outputs.get_mut(output.slot())
        {
            *prior = cutover.then_some(PriorOutput {
                number: output,
                generation: *generation,
            });
            *generation = generation.wrapping_add(1);
        }
        if needs.back != Back::Nothing {
            self.retired += 1;
            self.devices += u64::from(needs.back == Back::Device);
            self.free.unpark();
        }
    }
}

/// The values of the programmer that Record takes: it lets them go in the chunk of the record.
#[derive(Default)]
struct Released {
    runs: Vec<LightRun>,
    raw: Vec<RawChange>,
    /// What the hand held on `runs`.
    held: Vec<HeldPart>,
}

impl Released {
    /// The raw channels, each counted from 0 over the full space.
    fn channels(&self) -> impl Iterator<Item = usize> + '_ {
        let sets = self.raw.iter().filter_map(|change| match change {
            RawChange::Leave { universe, set, .. } => Some((usize::from(*universe), set)),
            RawChange::Hold { .. } | RawChange::Move { .. } | RawChange::Clear => None,
        });
        sets.flat_map(|(universe, set)| {
            (set.addresses()).map(move |address| universe * ADDRESSES + address)
        })
    }
}

/// The hand takes `thing` from the take of the open song, with its level.
fn hand_takes((thing, level): (Held, Option<u8>)) -> (EngineCommand, Brings) {
    (EngineCommand::HandTakes { thing, level }, Brings::Nothing)
}

/// `change` as a command that brings nothing.
fn raw_command(change: RawChange) -> (EngineCommand, Brings) {
    (EngineCommand::Raw(change), Brings::Nothing)
}

/// What one queued command asks of the queue and changes in the front ([`Sender::needs`]).
struct Needs {
    /// The output the command changes.
    changes: Option<OutputNumber>,
    back: Back,
    /// One more box on its way back or held by the tick thread.
    adds: bool,
    /// The new control of the lane at `changes`: `Some(None)` takes it away.
    next: Option<Option<lane::Control>>,
    generation: Generation,
}

/// What goes back from the tick thread for one queued command.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Back {
    Nothing,
    /// A box: a plan, a field table, a probe.
    Box,
    /// The device of a project output.
    Device,
}

/// The generation of the output a command changes.
#[derive(Clone, Copy)]
enum Generation {
    Same,
    /// The next one; with `cutover`, the readers keep the output as it was until then.
    Next {
        cutover: bool,
    },
}

/// The visits to write one light property and release it.
const ONE_GRAB: usize = 2;

/// The Records of the full rig that the part of Record holds (RECORD-ROOM).
const RECORDS: usize = 9;

/// The visits of the part of Record for one light: the plays of [`RECORDS`] Records.
const RECORD_EACH: usize = RECORDS * cue_stacks::play_work(1);

/// The visits of the reserve for one light: a grab of each property
/// with a type of its own for the programmer and a palette store, and the part of Record. A
/// group gives such a value to each of its lights. The controls count on each light that shows them
/// ([`Sender::control_room`]).
const RESERVE_EACH: usize = Property::TYPED * ONE_GRAB + RECORD_EACH;

/// The visits of one wake that the work limit keeps from the cue stacks on a rig of
/// `lights`: the reserve of the programmer and a palette store, and the part of Record.
/// It takes at most a quarter of the work limit, so the plays keep three quarters on a
/// very large rig.
const fn reserve(lights: usize) -> usize {
    let full = lights.saturating_mul(RESERVE_EACH);
    let most = cue_stacks::WORK_LIMIT / 4;
    if full < most { full } else { most }
}

/// The visits of one wake that the plays of the cue stacks can book on a rig of `lights`:
/// the work limit less the reserve of the programmer, a palette store and Record.
pub const fn play_room(lights: usize) -> usize {
    cue_stacks::WORK_LIMIT - reserve(lights)
}

/// The part of Record in the reserve on a rig of `lights` (RECORD-ROOM). The plays of
/// Record book it before the room of the cue stacks, so they never take the reserve of the
/// programmer and a palette store. In a reserve at its cap, the part keeps its share.
const fn record_room(lights: usize) -> usize {
    reserve(lights) * RECORD_EACH / RESERVE_EACH
}

fn run_visits(runs: &[LightRun]) -> usize {
    runs.iter().map(|run| usize::from(run.count())).sum()
}

/// The lights an effect's grab changes visit.
fn light_visits(effect: &PatchEffect) -> usize {
    match effect {
        PatchEffect::Release { runs, .. } | PatchEffect::Grab { runs, .. } => run_visits(runs),
        PatchEffect::Gone { lights } | PatchEffect::Rebind { lights } => {
            usize::from(lights.count())
        }
        PatchEffect::Fields(_) | PatchEffect::Send(_) | PatchEffect::Patched { .. } => 0,
    }
}

/// Places of the command queue `effect` takes of its own. The grab changes of an edit
/// share one more.
fn places(effect: &PatchEffect) -> usize {
    match effect {
        PatchEffect::Fields(_) | PatchEffect::Send(_) => 1,
        PatchEffect::Patched { .. }
        | PatchEffect::Release { .. }
        | PatchEffect::Gone { .. }
        | PatchEffect::Grab { .. }
        | PatchEffect::Rebind { .. } => 0,
    }
}
