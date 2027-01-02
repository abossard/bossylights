//! Command admission and installation. This is the engine front: it owns the project,
//! patch, plays reserved for admission, and output openings before the tick sees them.

use crate::blackout::{self, Blackout};
use crate::doctor_light::{self, DoctorLight, DoctorWaits};
use crate::fx_lane::LiveShow;
use crate::grabs::{Change as GrabSet, Changes, Grabs, InFlight};
use crate::lane::Lane;
use crate::lit::Lit;
use crate::*;
use ::show::{Act, Did, Edit, Fields, Part as Of, Ref, Row};
use cue_stacks::light::Version;
use cue_stacks::{CorrectedPhase, Correction, Deed, Pass, PhaseMap, Plan, ProgrammerFx, SongMaps};
use engine_core::record::PartKind;
use engine_core::{
    ActiveCues, AtPress, BLACKOUT, ButtonDown, ButtonUp, ChannelHold, ChannelNumbers, ChannelSet,
    Cue, CueRow, Fixtures, Held, HoldName, LEVELS, LONG_PRESS, Level, Light, LightNumber,
    MappingAction, Member, NameChange, Naming, PaletteKind, PatchCommand, PhaseChange, PhaseEdit,
    RawChange, RecordOption, RowPress, StopWay, Target, Transport, Wish, rows_after_back,
    rows_after_go,
};
use rig::{ControlLines, Copied, FieldPlan, GroupValue, PaletteNumbers, Part, PatchEffect};
use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet};
use std::num::NonZeroU16;

mod commands;
use commands::Seen;
mod dark;
mod levels;
mod named;
mod opening;
mod queue;
mod show;
mod undo;
mod values;
mod waiting;
use named::{act_of, named};
use opening::{
    Abandon, Abandoned, DeviceSource, Lease, Opener, Recovery, Retry, Unfinished, free_elsewhere,
    on_their_way,
};
pub use opening::{Handoff, Open, Opened, Opening};
pub(crate) use opening::{LaneDelivery, free, recover};
use queue::CommandQueue;
pub(crate) use queue::{Queued, Sent};
pub use show::{Replacement, ShowBase, ShowHandoff};
use undo::{Step, Steps, Way};
pub use waiting::{Used, Waiting, Waits};

/// Who sends: one per connection ([`Sender::hand`]), and the engine's own. What a hand
/// holds is its own, and goes in the next frame once the hand drops
/// ([`Sender::drop_hand`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Hand(pub(crate) u64);

impl Hand {
    /// The engine's own: [`Sender::begin`], [`Sender::send`] and [`Sender::admit`] send
    /// with it. Never given to a connection.
    pub const ENGINE: Self = Self(0);
}

/// What the command of a press names, and so its release.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Spot {
    Cell(u32),
    Stack(u16),
}

/// The button of a press, as it is at the press.
#[derive(Clone, Copy, Debug)]
struct Button {
    spot: Spot,
    /// Its cell. `None` for a cue stack that is on no page.
    cell: Option<u32>,
    press: Press,
    held: HeldPress,
    start: When,
}

/// What keeps a play on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum KeptBy {
    /// A command that names no button.
    Command,
    /// Only the hands that hold it with Flash.
    Flash,
    /// A press with Hybrid or Toggle on the button of this cell.
    Button(Option<u32>),
    Fader,
}

/// A press on the button of a cue stack that a hand holds down (A 35, A 42): the settings
/// of the button at the press, whether the press started the cue stack, the play that the
/// release can stop, and when the press becomes a long press on the clock of the engine.
#[derive(Clone, Copy, Debug)]
struct Pressed {
    hand: Hand,
    spot: Spot,
    cell: Option<u32>,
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
#[derive(Clone, Debug)]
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

#[expect(
    clippy::large_enum_variant,
    reason = "there is 1 for each press, off the tick thread"
)]
#[derive(Clone, Debug)]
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
    /// The value that the light `light` of `patch`, counted from 1, shows, with only the value of `only`
    /// beside its intensity. `raw` gives the value that Channels holds on a channel, counted from 0 over
    /// the whole space. `None` for a light that no fixture has.
    pub fn light(
        &self,
        patch: &Patch,
        light: u32,
        only: Property,
        raw: impl Fn(usize) -> Option<u8>,
    ) -> Option<Light> {
        let light = engine_core::LightNumber::new(light.checked_sub(1)?, Lights::MOST)?;
        let fields = patch.fields(light)?;
        Some(fields.seen_of(
            Some(only),
            |field| self.word(field, &raw),
            self.intensity(light),
        ))
    }

    /// The word on `field`, below the values `raw` of Channels.
    pub fn word(&self, field: engine_core::Field, raw: impl Fn(usize) -> Option<u8>) -> u16 {
        self.0.before_masters.word(field, raw)
    }

    /// The intensity of `light` when no dimmer carries it and a source offered one.
    pub fn intensity(&self, light: engine_core::LightNumber) -> Option<u16> {
        self.0.before_masters.intensity(light)
    }
}

pub struct Sender {
    /// Each [`Opening`] has a copy. The device calls wait for each other at its lock.
    open: Opener,
    /// An opening dropped unfinished sends its place back here ([`Lease`]).
    abandon: Abandon,
    abandoned: Abandoned,
    /// Each by the slot of the output ([`Self::room_for`]).
    lanes: Vec<Option<lane::Control>>,
    generations: Vec<u64>,
    previous_outputs: Vec<Option<PriorOutput>>,
    retry: Retry,
    #[cfg(feature = "test-support")]
    lane_pause: Option<(OutputNumber, lane::StartPause)>,
    commands: CommandQueue,
    project: Project,
    /// The devices that did not open: they open again after a change of the output or [`Self::try_again`].
    not_open: Vec<(OutputNumber, OutputKind)>,
    /// The outputs of the show at the last [`Self::next_opening`], which shows it each change of an output.
    wished: Vec<Wish>,
    /// [`Self::begin_openings`].
    to_open: Vec<Opening>,
    /// Explicit routes brought by attach_route. The project carries only their bounds.
    /// The fixtures, their lights and writers. Shared with readers as it is: a change
    /// makes a new one.
    patch: Arc<Patch>,
    /// The saved cue stacks. Shared with readers as they are: a change makes new ones.
    show: LiveShow,
    /// What Undo takes back (UNDO).
    steps: Steps,
    /// The changes that wait until the operator accepts or rejects them.
    waiting: Arc<Waiting>,
    /// The cue stack that the last Record made (RECORD-RESULT). [`Self::follow_recorded`] ends it.
    /// The show file does not keep it.
    recorded: Option<u16>,
    /// [`Command::SetCueOnly`].
    cue_only: bool,
    /// The song that opened last, with its phases. [`Self::current_song`] says whether it is open.
    last_song: Option<Arc<OpenSong>>,
    /// The songs that were open and whose shows go on while another song is open (SONG-OPEN): the one that
    /// plays, and while PERFORM is on each one on a deck.
    behind: Vec<Arc<OpenSong>>,
    /// The song on each side of the crossfader ([`engine_core::Side::ALL`]), as VirtualDJ said last. One of
    /// them can be the open song too (DECK-SHOWS).
    sides: [Option<Arc<OpenSong>>; 2],
    /// The song whose light stays on because the master song has no cues ([`engine_core::State::stays_on`]). Its
    /// show goes on in `behind` when no deck has it any more.
    stays_on: Option<[u8; 32]>,
    /// The song of each side that has no show for want of room, and why. It counts only while
    /// PERFORM is on ([`Self::no_room`]).
    no_room: NoRoom,
    /// The plays queued for the tick thread, by slot: the tick thread's plays once it
    /// applied every command sent.
    /// A [`Base`] can have it too, and then the next change makes a copy.
    plays: Arc<Vec<Option<Live>>>,
    /// What [`Shared::told`] was at the last [`Self::reap`].
    reaped: u64,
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
    /// The fixtures of Find and Highlight.
    lit: Lit,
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
        universes: UniverseSet,
    },
    /// An accepted route change to the same adapter, in its new lane.
    Reroute(LaneDelivery, bool),
    /// Tell the opener when prior attachments passed the tick and reclaimer.
    Probe(Arc<AtomicBool>),
    /// The field table of the patch, for `Fields`. When a field moved, also the room of each play for its
    /// output at a press ([`AtPress::follow`]).
    Fields(FieldPlan, Box<[(PlayId, AtPress)]>),
    /// The level of each group master, by its slot, for `GroupMasters`.
    GroupMasters(Box<[u8]>),
    /// Each thing that the hand takes, with its level, for `HandTakes`.
    HandTakes(Taken),
    /// For `ProgrammerFx`. `None`: the programmer has no FX.
    ProgrammerFx(Option<Arc<ProgrammerFx>>),
    /// The grab changes of one press, for `Grabs`: nothing goes back, the front keeps
    /// them until the tick applied them.
    Grabs(Changes),
    /// The plan of a play, for `Start` and `Plan`, and the room for its output at a press when the play has
    /// not each page of it yet.
    Plan(Version, Option<AtPress>),
}

/// Things of the take of the open song, each with the level that the hand gives it.
pub(crate) type Taken = Box<[(Held, Option<u8>)]>;

/// What goes back from the tick thread, to be freed on the free thread.
#[expect(
    dead_code,
    reason = "held only to be dropped on the free thread, never read"
)]
pub(crate) enum Retired {
    Probe(Arc<AtomicBool>),
    Device(Box<Lane>),
    Fields(FieldPlan, Box<[(PlayId, AtPress)]>),
    GroupMasters(Box<[u8]>),
    HandTakes(Taken),
    /// What a chunk had after its first command. Nothing that a command brought is in it any more.
    Rest(Box<[Queued]>),
    ProgrammerFx(Arc<ProgrammerFx>),
    Plan(Arc<Plan>, AtPress),
    Universes(UniverseSet),
    Room(Box<crate::capacity::Room>),
    /// The way back that a longer one took the place of. Its end for the free thread went there with the room.
    Way(rtrb::Producer<Self>),
    Picture(Box<Snapshot>),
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
    /// Undo or Redo is done, but a part that somebody changed later stays as it is.
    Kept,
    /// Patched as `fixture`, its writers queued for the very next wake.
    Patched { fixture: u16 },
    /// Patched as these fixtures, more than one.
    Added(Vec<u16>),
    /// Patched as these copies, and how many cues use one of them.
    Copied { fixtures: Vec<u16>, cues: usize },
    /// The cue stack plays as `play` from the very next wake.
    Started { play: PlayId },
    /// The grab holds from the very next wake.
    Grabbed { grab: GrabId },
    /// The show has the edits of a client, which made these things.
    Made(Vec<Ref>),
    /// The screen with this id: it is stored, or Undo took back a change of it.
    Screen(u32),
    /// A device must be opened first: [`Opening::open`], then [`Sender::finish`].
    Opening(Opening),
}

/// What a client does to a screen of the show. It is no [`Command`], because the text has no fixed
/// size.
#[derive(Debug, PartialEq, Eq)]
pub enum ScreenEdit {
    /// The name and the text of the screen `screen`, or of a new one with `None`. A `quiet` change is no
    /// step of Undo, and Lock does not refuse it.
    Put {
        screen: Option<u32>,
        name: String,
        data: String,
        quiet: bool,
    },
    Remove {
        screen: u32,
    },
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
    reservations: Arc<Vec<Option<Live>>>,
    project: Project,
    patch: Arc<Patch>,
    show: Arc<Show>,
    locked: bool,
    /// [`Command::SetCueOnly`].
    cue_only: bool,
    /// The open song: This song and the corrections of the phases are for it.
    song: Option<Arc<OpenSong>>,
    /// The place of the Playhead, which only the engine thread knows ([`Base::at_playhead`]).
    playhead: Option<Duration>,
    /// The audio hash of the song of the Song list that a command names, which only the server
    /// knows ([`Base::linking`]).
    linked: Option<[u8; 32]>,
    /// The changes that wait for the operator.
    waiting: Arc<Waiting>,
    /// The steps that Undo and Redo take back.
    undo: Option<Arc<Step>>,
    redo: Option<Arc<Step>>,
    /// The things that the client saw, by whose places its commands name a cue ([`Base::seen_as`]).
    saw: Arc<::show::Show>,
}

/// Cue only: `next`, the show after a change of the cues of `was`, on the patch `patch`, in which each cue that
/// the change did not touch shows what it showed.
fn kept(was: &Show, next: Show, patch: &Patch) -> Result<Show, Refusal> {
    let keeps = next.cue_only(was, patch)?;
    if keeps.is_empty() {
        return Ok(next);
    }
    Ok(next.changed(&keeps, patch)?.0)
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
            .clone()
            .update(ProjectEvent::Restore {
                output: self.number,
            })
            .map_or(project, |(restored, _)| restored)
    }
}

/// An immutable project revision. A published cutover becomes visible at the
/// same output generation in both the project and the sampled engine state.
#[derive(Clone)]
pub struct ProjectView {
    project: Project,
    previous: Vec<Option<PriorOutput>>,
}

impl ProjectView {
    /// Whether publishing these two revisions changes an output descriptor.
    pub fn same_outputs(&self, other: &Self) -> bool {
        self.project.outputs() == other.project.outputs()
    }

    /// Each output the engine opened, as the show file keeps it: while one switches,
    /// what it switches from ([`Project::kept_outputs`]).
    pub fn kept_outputs(
        &self,
    ) -> impl Iterator<Item = (OutputNumber, OutputKind, UniverseSet, Rate)> {
        self.project.kept_outputs()
    }

    /// The universes that `output` sent in `snapshot`: those of the old lane until its switch is visible.
    pub fn universes_at(&self, snapshot: &Snapshot, output: OutputNumber) -> Option<UniverseSet> {
        match self.at(snapshot).output(output)? {
            ProjectOutput::Kind { universes, .. } | ProjectOutput::Attached { universes } => {
                Some(universes)
            }
        }
    }

    pub fn at(&self, snapshot: &Snapshot) -> Project {
        let mut project = self.project.clone();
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
    /// [`Command::SetCueOnly`].
    CueOnly {
        on: bool,
    },
    /// Who keeps Blackout on: the front decides with who asks.
    Blackout {
        on: bool,
        press: Press,
    },
    Open {
        output: OutputNumber,
        kind: OutputKind,
        universes: UniverseSet,
        rate: Rate,
        /// The last frame of the device that the output has now, or `None` when it stays lit.
        dark: Option<Box<[u8]>>,
    },
    /// The raw channels of these sets, by universe counted from 0, take the hold.
    Channels {
        sets: Vec<(u16, ChannelSet)>,
        hold: ChannelHold,
    },
    /// Another patch, other cue stacks or values of the programmer.
    Edit(Box<Chunk>),
    /// Undo or Redo: the show without `step`, which `change` makes.
    Travel {
        way: Way,
        step: Arc<Step>,
        change: Box<Change>,
    },
    /// The values of the programmer, read when the change is admitted, as a new cue stack: with this name and on
    /// this cell of the page with this id, or on the first free cell.
    Record(Option<(Option<(u32, engine_core::GridCell)>, Text)>),
    /// The values of the programmer, read when the change is admitted, as a new cue after
    /// the last cue of the cue stack `stack`.
    RecordCue {
        stack: u16,
    },
    /// [`Command::RecordAndGo`], with the id of the cue.
    RecordAndGo {
        stack: u16,
        cue: Option<u32>,
        name: Text,
    },
    /// [`Command::Spread`] and [`Command::HoldPalette`]: a row for the programmer.
    HoldRow(Box<Row>),
    /// [`Command::EditCue`], with the id of the cue.
    EditCue {
        cue: u32,
    },
    /// [`Command::GoToCue`], with the id of the cue.
    GoToCue {
        stack: u16,
        cue: u32,
    },
    /// [`Command::UpdateEditedCue`], with the id of the cue.
    UpdateEditedCue {
        cue: u32,
    },
    /// The stores of Update or 1 of them, on top of `edit`: all of them, or none.
    Stores {
        edit: Box<Chunk>,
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
    /// A press on a button of `stack` goes down: its cue stack, if it starts, at `priority` with
    /// `plan`.
    PressButton {
        stack: u16,
        priority: PriorityLevel,
        plan: Arc<Plan>,
        button: Button,
    },
    /// The press on a button comes up.
    ReleaseButton(Spot),
    /// The fader of `stack` moves to `level`: its cue stack, if it starts, at `priority`
    /// with `plan`.
    SetFader {
        stack: u16,
        priority: PriorityLevel,
        plan: Arc<Plan>,
        level: u8,
    },
    /// The cue stack `stack` goes to its next cue, or starts with Cue 1: at `priority` with
    /// `plan`.
    Go {
        stack: u16,
        priority: PriorityLevel,
        plan: Arc<Plan>,
    },
    /// Back on the cue stack `stack`, when it runs.
    BackStack {
        stack: u16,
    },
    /// The cue stack `stack` stops in Execute, or in the take of the open song.
    StopStack {
        stack: u16,
    },
    StopAll,
    /// [`Command::Find`].
    Find {
        fixtures: Vec<u16>,
    },
    /// [`Command::Highlight`].
    Highlight {
        fixtures: Vec<u16>,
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
    /// the change is admitted, as values of the cue `cue`
    /// (UPDATE-CUE).
    UpdateCue {
        cue: Ref,
        property: Property,
        runs: Vec<LightRun>,
        /// The group of the target, for its values that no light has.
        group: Option<Text>,
    },
    /// The values that the programmer holds on the raw channels of `sets`, read when the
    /// change is admitted, as channel values of the cue (UPDATE-ADD).
    UpdateCueChannels {
        cue: Ref,
        sets: Vec<(u16, ChannelSet)>,
    },
    /// The FX of the programmer with these keys, as FX of the cue.
    UpdateCueFx { cue: Ref, keys: Vec<u32> },
    /// The positions that the programmer holds on the lights of `runs`, read when the
    /// change is admitted, as the position palette `name`.
    PositionPalette {
        name: Text,
        runs: Vec<LightRun>,
        group: Option<Text>,
        look: Option<engine_core::room::Look>,
    },
}

impl Prepared {
    /// The edit is a part of the step `step` of Undo: the edits of one hand with the number of the
    /// last step join it. `None` for a step of its own.
    #[must_use]
    pub fn part_of(self, step: Option<u32>) -> Self {
        Self { step, ..self }
    }
}

impl Change {
    /// Whether Lock protects what it changes (Q23): the layout of Execute, the mappings and
    /// each part of the show that it takes out.
    fn protected(&self) -> bool {
        if let Self::Edit(edit) = self {
            edit.protected
        } else if let Self::Travel { step, .. } = self {
            step.protected
        } else {
            false
        }
    }

    /// Whether it changes only what plays and the levels: then it is no step of Undo.
    const fn is_press(&self) -> bool {
        matches!(
            self,
            Self::Send(_)
                | Self::GroupMaster { .. }
                | Self::Channels { .. }
                | Self::StartStack { .. }
                | Self::PressButton { .. }
                | Self::ReleaseButton(_)
                | Self::SetFader { .. }
                | Self::Go { .. }
                | Self::BackStack { .. }
                | Self::StopStack { .. }
                | Self::StopAll
        )
    }

    /// Whether it changes only the values, the rows and the FX of the programmer.
    fn is_of_programmer(&self) -> bool {
        matches!(self, Self::HoldRow(_) | Self::EditCue { .. })
            || matches!(self, Self::Edit(edit) if edit.programmer == InProgrammer::Fx)
    }
}

/// Another patch, other cue stacks or values of the programmer, made before it is admitted. All of it
/// goes in one chunk of the queue, or nothing ([`Sender::install`]).
#[derive(Default)]
struct Chunk {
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
    /// What a press on a value or on a palette does in the programmer (RECORD-LIVE).
    holds: Option<Deed>,
    /// What it does to the name of a group or a palette.
    names: Option<NameChange>,
    /// What the client gets as the answer, when it is not [`Begun::Queued`].
    answer: Option<Begun>,
    /// It is no step of Undo.
    quiet: bool,
    /// The operator accepts or rejects these changes.
    decides: Option<(::show::Act, Vec<engine_core::Changed>)>,
    /// The name of its step of Undo, when the 2 shows do not say it.
    named: Option<::show::Did>,
    /// [`Change::protected`].
    protected: bool,
    programmer: InProgrammer,
}

/// What an edit changes in the programmer.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
enum InProgrammer {
    /// Nothing, or exactly the value of SetIntensity or of SetColour.
    #[default]
    Exact,
    /// Values, which also light a dark fixture.
    Values,
    /// Only its FX, which also light a dark fixture.
    Fx,
}

impl Chunk {
    /// `show` with the setting that `command` gives the tick.
    fn setting(show: Show, command: EngineCommand) -> Self {
        Self {
            effects: vec![PatchEffect::Send(command)],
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

impl From<Show> for Chunk {
    fn from(show: Show) -> Self {
        Self {
            show: Some(show),
            ..Self::default()
        }
    }
}

/// The copies that a change of the patch made.
fn copies_in(effects: &[PatchEffect]) -> &[Copied] {
    let copies = effects.iter().find_map(|effect| {
        if let PatchEffect::Copied(copies) = effect {
            Some(copies.as_slice())
        } else {
            None
        }
    });
    copies.unwrap_or_default()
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
    if let PatchCommand::Grab { target, value } = command.clone() {
        Some(Deed::Value { target, value })
    } else if let PatchCommand::ApplyPalette {
        target,
        palette: name,
        fade,
    } = command.clone()
    {
        palette(PaletteKind::Colour, target, name, fade)
    } else if let PatchCommand::ApplyPositionPalette {
        target,
        palette: name,
        fade,
    } = command.clone()
    {
        palette(PaletteKind::Position, target, name, fade)
    } else {
        None
    }
}

impl<E: Into<Chunk>> From<E> for Change {
    fn from(edit: E) -> Self {
        Self::Edit(Box::new(edit.into()))
    }
}

/// The frame of `output` with the rig at rest in Blackout.
fn at_rest(project: &Project, patch: &Patch, output: OutputNumber) -> Option<Box<[u8]>> {
    let (limits, universes) = match project.output(output)? {
        ProjectOutput::Kind { kind, universes } => (outputs::limits(kind), universes),
        ProjectOutput::Attached { universes } => (outputs::Limits::RAW, universes),
    };
    let mut dark = vec![0; limits.length(universes.clone())].into_boxed_slice();
    for channel in patch.prepare().configured() {
        if let Some(at) = universes.place_of(limits.ends(patch.ends()), channel.at as usize)
            && let Some(byte) = dark.get_mut(at)
        {
            *byte = channel.rest_in_blackout();
        }
    }
    Some(dark)
}

impl Base {
    /// `show` with another room, and the position palettes whose heads look at a place in it.
    fn looking_again(&self, show: Show) -> Result<Chunk, Refusal> {
        let Some(patch) = self.patch.looking_again(show.venue()) else {
            return Ok(show.into());
        };
        let show = show.rebind(&patch)?;
        Ok(Chunk {
            patch: Some(Arc::new(patch)),
            ..show.into()
        })
    }

    /// Checks `command` against this base and makes what it changes: a calculation,
    /// which may take long (a cue stack compiles). `library` is where `Patch` looks up its
    /// fixture. Nothing is queued until it is admitted.
    pub fn prepare(&self, command: Command, library: &[Fixture]) -> Result<Prepared, Refusal> {
        if matches!(
            command,
            Command::SetOutput { .. } | Command::AddOutput { .. } | Command::RemoveOutput { .. }
        ) && let Some(edits) = self.seen().edits_of(command.clone())?
        {
            return Ok(Prepared {
                base: self.clone(),
                project: self.project.clone(),
                change: self.changed(&edits)?.0.into(),
                step: None,
            });
        }
        self.route(command, library)
    }

    /// [`Self::prepare`] of a command that is no edit of an output of the show: it brings the output itself
    /// to what the show has ([`Sender::next_opening`]).
    fn route(&self, command: Command, library: &[Fixture]) -> Result<Prepared, Refusal> {
        let exact = matches!(
            command,
            Command::SetIntensity { .. } | Command::SetColour { .. }
        );
        let programmer = if exact {
            InProgrammer::Exact
        } else {
            InProgrammer::Values
        };
        let (project, effect) = self.project.clone().update(ProjectEvent::Client(command))?;
        if let Some(
            ProjectEffect::Open {
                kind,
                universes,
                rate,
                ..
            }
            | ProjectEffect::Restart {
                kind,
                universes,
                rate,
                ..
            }
            | ProjectEffect::Keep {
                kind,
                universes,
                rate,
                ..
            },
        ) = effect.clone()
        {
            outputs::limits(kind).check(universes, Some(rate))?;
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
            Some(ProjectEffect::CueOnly { on }) => Change::CueOnly { on },
            Some(ProjectEffect::Blackout { on, press }) => Change::Blackout { on, press },
            Some(ProjectEffect::Show(command)) => self.stack(command)?,
            Some(ProjectEffect::Undo) => return self.travel(Way::Undo),
            Some(ProjectEffect::Redo) => return self.travel(Way::Redo),
            Some(ProjectEffect::Patch(PatchCommand::Release {
                target,
                property,
                fade,
            })) => Change::ReleaseProperty {
                target: Box::new(target.clone()),
                property: Some(property),
                runs: self.patch.runs(target)?,
                channels: vec![],
                fade,
            },
            Some(ProjectEffect::Release {
                target: Some(target),
                fade,
            }) => Change::ReleaseProperty {
                target: Box::new(target.clone()),
                property: None,
                runs: self.patch.runs(target.clone())?,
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
                let (patch, effects) = self.patch.update(command.clone(), library)?;
                // A change is refused that would leave a saved cue stack naming nothing. Remove fixture
                // takes the lights of the fixture out of each cue (FR2.1), each cue follows a
                // change of the names with its values, and another type or mode takes the
                // values of the fixture to its new lights (A 227).
                let is_gone = |effect: &PatchEffect| matches!(effect, PatchEffect::Gone { .. });
                let show = patch
                    .as_ref()
                    .map(|new| match (command.clone(), names) {
                        (PatchCommand::CopyFixtures { .. }, _) => {
                            self.show.with_copies(copies_in(&effects), new)
                        }
                        _ if let Some(fixtures) = self.patch.retypes(&command) => {
                            self.show.retyped(&fixtures, new)
                        }
                        (_, Some(change)) => self.show.after(change, &self.patch, new),
                        _ if effects.iter().any(is_gone) => self.show.without_gone_fixtures(new),
                        _ => self.show.rebind(new),
                    })
                    .transpose()?;
                let invalid = patch
                    .as_ref()
                    .map_or(Ok(Vec::new()), |new| self.invalid_on(new))?;
                Change::from(Chunk {
                    answer: patch
                        .as_ref()
                        .and_then(|new| self.made_in(&command, new, show.as_ref())),
                    patch: patch.map(Arc::new),
                    show,
                    effects,
                    invalid,
                    holds: held_by(&command),
                    names,
                    protected,
                    programmer,
                    ..Chunk::default()
                })
            }
            Some(ProjectEffect::Keep { output, rate, .. }) => {
                Change::Send(EngineCommand::Attach { output, rate })
            }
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
                dark: self.dark_frame_before(output, kind, &universes),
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

    /// What `command` made in the patch `new`, for a client that needs more than `Accepted` or the
    /// number of 1 fixture.
    fn made_in(&self, command: &PatchCommand, new: &Patch, show: Option<&Show>) -> Option<Begun> {
        if let PatchCommand::CopyFixtures { .. } = command {
            let fixtures = self.patch.added_in(new);
            let cues = show.map_or(0, |show| show.cues_with(&fixtures, new));
            Some(Begun::Copied { fixtures, cues })
        } else if let PatchCommand::PatchMany { quantity, .. }
        | PatchCommand::PatchPanel { quantity, .. } = command
            && quantity.get() > 1
        {
            Some(Begun::Added(self.patch.added_in(new)))
        } else if let PatchCommand::AddToGroup { group: None, .. } = command {
            // a new group is the last one
            let id = new.groups().last()?.id;
            Some(Begun::Made(vec![Ref::new(::show::Kind::Group, id)]))
        } else {
            None
        }
    }

    /// The change that `edits` make of the show: all of them, or none. The answer has what they made.
    /// `then` gives what else follows from them: it is a part of the same change.
    pub fn prepare_change(
        &self,
        edits: &[Edit],
        then: impl FnOnce(Show) -> Result<Show, Refusal>,
    ) -> Result<Prepared, Refusal> {
        let (mut chunk, made) = self.changed(edits)?;
        chunk.show = chunk.show.map(then).transpose()?;
        let change = Change::from(Chunk {
            answer: Some(Begun::Made(made)),
            ..chunk
        });
        Ok(Prepared {
            base: self.clone(),
            project: self.project.clone(),
            change,
            step: None,
        })
    }

    /// The show after `edits`, and what they made. Lock protects each thing that goes.
    fn changed(&self, edits: &[Edit]) -> Result<(Chunk, Vec<Ref>), Refusal> {
        let protected = edits.iter().any(commands::is_protected);
        let show = if protected {
            self.unlocked()?
        } else {
            &self.show
        };
        let (patch, edits) = self.with_panels(edits)?;
        let groups = edits.iter().filter_map(commands::master_of);
        let of_cues = edits.iter().any(commands::is_of_cues);
        let (change, made) = self.with_masters((show, patch), groups, |show, patch| {
            let (next, made) = show.changed(&edits, patch)?;
            let next = if of_cues && self.cue_only {
                kept(show, next, patch)?
            } else {
                next
            };
            Ok((next, made))
        })?;
        let chunk = Chunk {
            protected,
            programmer: if !edits.is_empty() && edits.iter().all(commands::is_of_programmer) {
                InProgrammer::Fx
            } else {
                InProgrammer::Exact
            },
            ..change
        };
        Ok((chunk, made))
    }

    /// The patch with the pixel panel of each `Deed::Panel` of `edits`, `None` when it stays, and the
    /// edits with the universes of this panel for its output in the place of each one.
    fn with_panels<'a>(
        &self,
        edits: &'a [Edit],
    ) -> Result<(Option<Patch>, Cow<'a, [Edit]>), Refusal> {
        let is_panel = |edit: &Edit| matches!(edit, Edit::Do(::show::Deed::Panel { .. }));
        if !edits.iter().any(is_panel) {
            return Ok((None, Cow::Borrowed(edits)));
        }
        let mut patched: Option<Patch> = None;
        let mut all = Vec::new();
        for edit in edits {
            let Edit::Do(::show::Deed::Panel { on, name, panel }) = edit else {
                all.push(edit.clone());
                continue;
            };
            let patch = patched.as_ref().unwrap_or(&self.patch);
            let others = (self.show.things().outputs())
                .filter(|(id, _)| ::show::Named::from(Ref::new(::show::Kind::Output, *id)) != *on);
            let used = UniverseSet::of(others.flat_map(|(_, output)| output.universes.iter()));
            let own = (self.show.things().outputs())
                .find(|(id, _)| ::show::Named::from(Ref::new(::show::Kind::Output, *id)) == *on)
                .map(|(_, output)| output.universes.clone())
                .unwrap_or_default();
            let universes = match patch.only_panel_in(&own) {
                // the output keeps its other universes, and sends those of the panel in its new size
                Some(fixture) => {
                    let command = PatchCommand::ChangePanel {
                        fixtures: Fixtures::new(&[fixture]),
                        panel: *panel,
                    };
                    let (next, _) = patch.update(command, &[])?;
                    let was = patch.universes_of(fixture);
                    let now = next.as_ref().unwrap_or(patch).universes_of(fixture);
                    let kept = own.iter().filter(|universe| !was.has(*universe));
                    let universes = UniverseSet::of(kept.chain(now.iter()));
                    patched = next.or(patched);
                    universes
                }
                None => {
                    let universes = patch.free_universes(panel, &used)?;
                    let command = PatchCommand::PatchPanel {
                        name: *name,
                        panel: *panel,
                        at: ChannelNumbers {
                            universe: universes.iter().next().unwrap_or(1),
                            address: 1,
                        },
                        quantity: NonZeroU16::MIN,
                        into: None,
                        number: None,
                        naming: Naming::Group,
                    };
                    let (next, _) = patch.update(command, &[])?;
                    patched = next.or(patched);
                    universes
                }
            };
            all.push(Edit::Set {
                of: *on,
                to: Fields::one("universes", universes)?,
            });
        }
        Ok((patched, Cow::Owned(all)))
    }

    /// What `change` makes of `show` and of `patch`, which takes the place of the patch of now, with a
    /// group master for each group of `groups` that has none: a group needs no group master before a cell
    /// of a page or a control of a controller sets one.
    fn with_masters<T>(
        &self,
        (show, patch): (&Show, Option<Patch>),
        groups: impl IntoIterator<Item = Text>,
        change: impl FnOnce(&Show, &Patch) -> Result<(Show, T), Refusal>,
    ) -> Result<(Chunk, T), Refusal> {
        let mut mastered = patch;
        for group in groups {
            let patch = mastered.as_ref().unwrap_or(&self.patch);
            let (next, _) = patch.update(PatchCommand::AddGroupMaster { group }, &[])?;
            mastered = next.or(mastered);
        }
        let mastered = mastered.map(Arc::new);
        let rebound = mastered
            .as_ref()
            .map(|patch| show.rebind(patch))
            .transpose()?;
        let patch = mastered.as_deref().unwrap_or(&self.patch);
        let (show, made) = change(rebound.as_ref().unwrap_or(show), patch)?;
        Ok((self.handover(mastered, show)?, made))
    }

    fn seen(&self) -> Seen<'_> {
        Seen {
            now: self.show.things(),
            saw: &self.saw,
        }
    }

    /// What the engine thread must get when `patch` and `show` take the place of those of now. `None` for
    /// a patch that stays.
    fn handover(&self, patch: Option<Arc<Patch>>, show: Show) -> Result<Chunk, Refusal> {
        let (mut effects, mut invalid) = (Vec::new(), Vec::new());
        if let Some(patch) = &patch {
            effects = self.patch.effects_to(patch);
            invalid = self.invalid_on(patch)?;
        }
        self.check_outputs(&show)?;
        let settings = show::changed_settings(&self.show, &show);
        effects.extend(settings.into_iter().map(PatchEffect::Send));
        Ok(Chunk {
            gone: (self.show.numbers())
                .filter(|stack| show.things().stack(*stack).is_none())
                .collect(),
            patch,
            show: Some(show),
            effects,
            invalid,
            ..Chunk::default()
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

    /// Checks each output of `show` that is other in the show of now.
    fn check_outputs(&self, show: &Show) -> Result<(), Refusal> {
        for (id, output) in show.things().outputs() {
            if self.show.things().outputs().any(|was| was == (id, output)) {
                continue;
            }
            let universes = output.universes.clone().check(self.project.universes())?;
            if let Some(kind) = output.device {
                let rate = output.rate.unwrap_or(kind.default_rate());
                outputs::limits(kind).check(universes, Some(rate))?;
            }
        }
        Ok(())
    }

    /// The last frame of `output` when it lets its device go. `None` when another output of the show gets
    /// the device, with at least as many universes: the device stays lit.
    fn dark_frame(&self, output: OutputNumber) -> Option<Box<[u8]>> {
        if let ProjectOutput::Kind { kind, universes } = self.project.output(output)?
            && show::wishes(self.show.things()).iter().any(|wish| {
                wish.output != output
                    && wish.kind.same_device(kind)
                    && wish.universes.count() >= universes.count()
            })
        {
            return None;
        }
        at_rest(&self.project, &self.patch, output)
    }

    /// The last frame of `output` at its device of now, before it sends `universes` to `kind`. `None` when
    /// the device stays and no universe is less: its next frame has the new values.
    fn dark_frame_before(
        &self,
        output: OutputNumber,
        kind: OutputKind,
        universes: &UniverseSet,
    ) -> Option<Box<[u8]>> {
        if let ProjectOutput::Kind {
            kind: was,
            universes: sent,
        } = self.project.output(output)?
            && outputs::same_destination(was, kind)
            && universes.count() >= sent.count()
        {
            return None;
        }
        self.dark_frame(output)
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
    fn protected<E: Into<Chunk>>(
        &self,
        edit: impl FnOnce(&Show) -> Result<E, Refusal>,
    ) -> Result<Change, Refusal> {
        Ok(Change::from(Chunk {
            protected: true,
            ..edit(self.unlocked()?)?.into()
        }))
    }

    /// The show of this base.
    pub fn show(&self) -> &Show {
        &self.show
    }

    /// The edit that puts all `passes` of 1 use of Record live into the take `take` of the song `title` ([`Show::with_recorded`]). No command
    /// says it: Record live makes it. The front refuses it when the plans have no room for the
    /// values of the programmer in it.
    pub fn prepare_take(
        &self,
        song: [u8; 32],
        take: u16,
        passes: &[Pass],
        plays: bool,
        title: &str,
    ) -> Prepared {
        let show = (self.show).with_recorded(song, take, passes, plays, &self.patch);
        let did = Did::one(Act::Record, Of::Take, title);
        Prepared {
            base: self.clone(),
            project: self.project.clone(),
            change: show.map_or_else(Change::Refused, |show| named(show, Some(did))),
            step: None,
        }
    }

    /// The change that `edit` makes of the screens.
    pub fn prepare_screen(&self, edit: &ScreenEdit) -> Result<Prepared, Refusal> {
        let quiet = matches!(edit, ScreenEdit::Put { quiet: true, .. });
        let show = if quiet { &self.show } else { self.unlocked()? };
        let now = show.screens();
        let (next, answer) = match edit {
            ScreenEdit::Put {
                screen, name, data, ..
            } => {
                let (id, next) = now.put(*screen, name, data)?;
                (next, Some(Begun::Screen(id)))
            }
            ScreenEdit::Remove { screen } => (Some(now.without(*screen)?), None),
        };
        Ok(Prepared {
            base: self.clone(),
            project: self.project.clone(),
            change: Change::from(Chunk {
                quiet,
                show: next.map(|screens| show.with_screens(screens)),
                answer,
                protected: !quiet,
                ..Chunk::default()
            }),
            step: None,
        })
    }

    /// The show with the tempo `bpm`, which the operator tapped: the clock has it already, and it is no
    /// step of Undo.
    pub fn prepare_tapped(self, bpm: engine_core::Bpm) -> Prepared {
        Prepared {
            project: self.project.clone(),
            change: Change::from(Chunk {
                quiet: true,
                ..Chunk::from(self.show.with_tempo(bpm))
            }),
            base: self,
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

    /// This base for a client that saw the show `saw`: its commands name a cue by the place there.
    #[must_use]
    pub fn seen_as(self, saw: &Show) -> Self {
        Self {
            saw: Arc::clone(saw.things()),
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
        let (mut edit, mut stores) = (Chunk::default(), Vec::new());
        for command in commands {
            let change = after.prepare(command.clone(), &[])?.change;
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
                edit = Chunk {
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
            project: self.project.clone(),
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
        let data = song.phases().ok_or(Refusal::NotACommand)?;
        Ok((&song.hash, data))
    }

    /// One change of the cue stacks of the phases (SONG-SHOW).
    fn phase_edit(&self, edit: PhaseEdit) -> Result<Change, Refusal> {
        let song = self.song.as_ref().map(|song| &song.hash);
        let did = self.phase_stack_did(&edit);
        let show = (self.show).with_phase_edit(song, edit, &self.patch)?;
        Ok(named(show, did))
    }

    /// The button at `spot` goes down, with `press` in place of its setting "Press". A cue stack that is
    /// on no page works as with a new button.
    fn press_button(&self, spot: Spot, press: Option<Press>) -> Result<Change, Refusal> {
        let things = self.show.things();
        let (stack, cell) = match spot {
            Spot::Stack(stack) => (stack, things.first_cell(stack)),
            Spot::Cell(id) => {
                let cell = things.cell(id).ok_or(Refusal::NotInShow)?;
                (cell.stack.ok_or(Refusal::NoSuchStack)?, Some((id, cell)))
            }
        };
        let (id, of) = cell.unzip();
        let press = press.or(of.map(|of| of.press)).unwrap_or_default();
        if press == Press::Go {
            return self.stack(Command::Go { stack });
        }
        Ok(Change::PressButton {
            stack,
            priority: self.show.stack(stack).priority,
            plan: self.show.plan(stack)?,
            button: Button {
                spot,
                cell: id,
                press,
                held: of.map(|of| of.held).unwrap_or_default(),
                start: of.map(|of| of.start).unwrap_or_default(),
            },
        })
    }

    fn stack(&self, command: Command) -> Result<Change, Refusal> {
        if let Some(edits) = self.seen().edits_of(command.clone())? {
            return Ok(self.changed(&edits)?.0.into());
        }
        Ok(match command {
            Command::Record => Change::Record(None),
            Command::RecordAt { at, name } => {
                let at = at.map(|(page, cell)| Ok((self.seen().page(page)?, cell)));
                Change::Record(Some((at.transpose()?, name)))
            }
            Command::RecordCue { stack } => Change::RecordCue { stack },
            Command::RecordAndGo { stack, cue, name } => Change::RecordAndGo {
                stack,
                name,
                cue: cue
                    .map(|cue| Ok(self.seen().cue(stack, cue)?.id))
                    .transpose()?,
            },
            Command::Spread { group, from, to } => {
                let row = rig::choices::spread(group.as_str(), [from, to], &self.patch);
                Change::HoldRow(Box::new(row.ok_or(Refusal::InvalidField)?))
            }
            Command::HoldPalette { target, palette } => Change::HoldRow(Box::new(Row {
                on: self.patch.refs_of(&target)?,
                what: ::show::What::Palette(palette),
                to: None,
            })),
            Command::EditCue { stack, cue } => Change::EditCue {
                cue: self.seen().cue(stack, cue)?.id,
            },
            Command::UpdateEditedCue { stack, cue } => Change::UpdateEditedCue {
                cue: self.seen().cue(stack, cue)?.id,
            },
            Command::GoToCue { stack, cue } => Change::GoToCue {
                stack,
                cue: self.seen().cue(stack, cue)?.id,
            },
            Command::UpdateCue {
                stack,
                cue,
                target,
                property,
            } => Change::from(Store::UpdateCue {
                cue: self.seen().cue(stack, cue)?,
                property,
                runs: self.patch.runs(target.clone())?,
                group: target.group(),
            }),
            Command::UpdateCueChannels {
                stack,
                cue,
                fixture,
                channels,
            } => Change::from(Store::UpdateCueChannels {
                cue: self.seen().cue(stack, cue)?,
                sets: (self.patch).channel_sets(Target::Fixture { fixture }, Some(&channels))?,
            }),
            Command::UpdateCueFx { stack, cue, keys } => Change::from(Store::UpdateCueFx {
                cue: self.seen().cue(stack, cue)?,
                keys,
            }),
            Command::SetPositionPalette {
                name,
                members,
                group,
                look,
            } => {
                Change::from(Store::PositionPalette {
                    name: name.given(Refusal::InvalidName)?,
                    runs: members
                        .as_slice()
                        .iter()
                        .map(|member| self.patch.member(*member))
                        .collect::<Result<Vec<_>, _>>()?,
                    group,
                    look,
                })
            }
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
            Command::CorrectPhase { change } => {
                named(self.with_phase_change(|_| change)?, self.phase_did(change)?)
            }
            Command::LabelPlayhead { label } => {
                let playhead = self.playhead.ok_or(Refusal::NotACommand)?;
                let at = self.open_phases()?.1.place_of(playhead);
                let change = PhaseChange::Put { at, label };
                named(self.with_phase_change(|_| change)?, self.phase_did(change)?)
            }
            Command::EditSongCues { edit } => {
                let song = self.song.as_ref().ok_or(Refusal::NotACommand)?;
                let data = song.phases();
                let did = self.song_cue_did(&song.hash, data, &edit);
                let show = (self.show).with_song_cue_edit(
                    &song.hash,
                    data,
                    self.playhead,
                    edit,
                    &self.patch,
                )?;
                named(show, did)
            }
            Command::FillPhases { all } => {
                let open = self.song.as_ref().map(|song| &song.hash);
                let song = if all {
                    None
                } else {
                    Some(open.ok_or(Refusal::NotACommand)?)
                };
                let show = (self.show).with_filled_phases(song, &self.patch)?;
                named(show, Some(Did::one(Act::Fill, Of::Phase, "")))
            }
            Command::EditTake { take, edit } => {
                let did = self.show.take_step(take, &edit);
                named((self.show).with_take_edit(take, edit, &self.patch)?, did)
            }
            Command::ChooseTake { take } => {
                let song = self.song.as_ref().ok_or(Refusal::NotACommand)?;
                (self.show)
                    .with_chosen_take(song.hash, take, &self.patch)?
                    .into()
            }
            Command::Place { members, act } => {
                let did = self.placed_did(act_of(act), members.as_slice());
                let show = (self.show).with_placed(members.as_slice(), act, &self.patch)?;
                named(self.looking_again(show)?, Some(did))
            }
            Command::ShapeStrip { members, act } => {
                let did = self.placed_did(Act::Change, members.as_slice());
                let show = (self.show).with_strip_shaped(members.as_slice(), act, &self.patch)?;
                named(show, Some(did))
            }
            Command::EditRoom(edit) => {
                let did = self.room_did(edit);
                let show = self.show.with_room_edited(edit, &self.patch)?;
                named(self.looking_again(show)?, did)
            }
            Command::SetDefaultFadeOut { seconds } => {
                self.show.with_default_fade_out(seconds).into()
            }
            Command::SetAudioInput { input } => Chunk::setting(
                self.show.with_audio_input(input),
                EngineCommand::Hears {
                    on: input.is_some(),
                },
            )
            .into(),
            Command::Accept { changes } => self.decide(::show::Act::Accept, changes)?,
            Command::Reject { changes } => self.decide(::show::Act::Reject, changes)?,
            Command::SetReportPeriod { period } => self.show.with_vdj_report_period(period).into(),
            Command::MapControl(mapping) => {
                let group = if let MappingAction::Level(Level::GroupMaster { group }) = &mapping.action
                {
                    Some(*group)
                } else {
                    None
                };
                let (change, ()) = self.with_masters((self.unlocked()?, None), group, |show, patch| {
                    Ok((show.with_mapping(mapping, patch)?, ()))
                })?;
                Change::from(Chunk {
                    protected: true,
                    ..change
                })
            }
            Command::UnmapControl {
                input,
                control,
                shift,
            } => self.protected(|show| Ok(show.without_mapping(input, &control, shift)))?,
            Command::StartStack {
                stack,
                when,
                at_once,
                level,
            } => {
                let plan = self.show.plan(stack)?;
                Change::StartStack {
                    stack,
                    priority: self.show.stack(stack).priority,
                    when,
                    plan,
                    at_once,
                    level,
                }
            }
            Command::PressCell { cell, press } => self.press_button(Spot::Cell(cell), press)?,
            Command::ReleaseCell { cell } => Change::ReleaseButton(Spot::Cell(cell)),
            Command::PressButton { stack } => self.press_button(Spot::Stack(stack), None)?,
            Command::PressMapping { stack, press } => {
                self.press_button(Spot::Stack(stack), Some(press))?
            }
            Command::ReleaseButton { stack } => Change::ReleaseButton(Spot::Stack(stack)),
            Command::SetFader { stack, level } => Change::SetFader {
                stack,
                priority: self.show.stack(stack).priority,
                plan: self.show.plan(stack)?,
                level,
            },
            Command::Go { stack } => Change::Go {
                stack,
                priority: self.show.stack(stack).priority,
                plan: self.show.plan(stack)?,
            },
            Command::BackStack { stack } => Change::BackStack { stack },
            Command::StopStack { stack } => Change::StopStack { stack },
            Command::StopAll => Change::StopAll,
            Command::Find { fixtures } => Change::Find {
                fixtures: fixtures.numbers().collect(),
            },
            Command::Highlight { fixtures } => Change::Highlight {
                fixtures: fixtures.numbers().collect(),
            },
            Command::ReleaseHold { play } => Change::ReleaseHold { play },
            Command::ReleaseAll => Change::ReleaseAll,
            Command::SetOtherEnd { other_end } => {
                let rules = MixRules { other_end };
                Chunk::setting(self.show.with_rules(rules), EngineCommand::Rules { rules }).into()
            }
            Command::SetInternalTempo { bpm } => {
                Chunk::setting(self.show.with_tempo(bpm), EngineCommand::Feed { bpm }).into()
            }
            Command::SetBeatOffset { offset } => Chunk::setting(
                self.show.with_beat_offset(offset),
                EngineCommand::Offset { offset },
            )
            .into(),
            Command::SetStartOnAudio { on } => Chunk::setting(
                self.show.with_start_on_audio(on),
                EngineCommand::StartOnAudio { on },
            )
            .into(),
            Command::SetAutoDj { on } => self.show.with_auto_dj(on).into(),
            Command::SetBpmRange { range } => Chunk::setting(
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
            | Command::SetMaster { .. }
            | Command::AddGroupMaster { .. }
            | Command::RemoveGroupMaster { .. }
            | Command::SetGroupMaster { .. }
            | Command::SetOutput { .. }
            | Command::AddOutput { .. }
            | Command::RemoveOutput { .. }
            | Command::TestChannels { .. }
            | Command::EndTest { .. }
            | Command::Patch { .. }
            | Command::PatchMany { .. }
            | Command::PatchStrip { .. }
            | Command::PatchPanel { .. }
            | Command::Move { .. }
            | Command::CopyFixtures { .. }
            | Command::ChangeType { .. }
            | Command::ChangePanel { .. }
            | Command::Unpatch { .. }
            | Command::Rename { .. }
            | Command::SetNumbers { .. }
            | Command::MakeType { .. }
            | Command::EditType { .. }
            | Command::SetOption { .. }
            | Command::SetIntensity { .. }
            | Command::SetColour { .. }
            | Command::ReleaseColour { .. }
            | Command::SetProperty { .. }
            | Command::ReleaseProperty { .. }
            | Command::Release { .. }
            | Command::SetGroup { .. }
            | Command::SetColourPalette { .. }
            | Command::AddBasicColours
            | Command::StoreColourPalette { .. }
            | Command::ApplyPalette { .. }
            | Command::ApplyPositionPalette { .. }
            | Command::AddToGroup { .. }
            | Command::RemoveFromGroup { .. }
            | Command::RenameGroup { .. }
            | Command::RemoveGroup { .. }
            | Command::RenamePalette { .. }
            | Command::RemovePalette { .. }
            | Command::SetGroupGrid { .. }
            | Command::MoveInGroup { .. }
            | Command::SetRecordOption { .. }
            | Command::SetCueOnly { .. }
            | Command::Undo
            | Command::Redo
            | Command::LockExecute { .. }
            | Command::TapTempo
            | Command::SetDownbeat
            | Command::AutomaticTempo
            // the edits of `commands`
            | Command::RemoveStack { .. }
            | Command::SetButtonPress { .. }
            | Command::AddPage
            | Command::SetPageName { .. }
            | Command::RemovePage { .. }
            | Command::SetFadeIn { .. }
            | Command::SetHold { .. }
            | Command::SetName { .. }
            | Command::SetPriorityLevel { .. }
            | Command::SetFadeOut { .. }
            | Command::SetSoloGroup { .. }
            | Command::SetTiming { .. }
            | Command::SetChaseOrder { .. }
            | Command::SetSpeed { .. }
            | Command::SetTimeUnit { .. }
            | Command::SetStackColour { .. } => {
                return Err(Refusal::NotACommand);
            }
        })
    }
}

/// The open song (SONG-SHOW): its audio hash, and its phases on each grid that its data gives.
#[derive(PartialEq)]
struct OpenSong {
    hash: [u8; 32],
    maps: SongMaps,
}

impl OpenSong {
    /// Its phases on the grid that counts: `None` while its data gives no grid.
    fn phases(&self) -> Option<&PhaseMap> {
        self.maps.counts()
    }
}

/// The song on each side of the crossfader that has no show for want of room, by its audio hash, and
/// why (DECK-SHOWS).
pub type NoRoom = [Option<([u8; 32], Refusal)>; 2];

/// The songs whose shows can play: the open song, those that were open, and the song on each side of the
/// crossfader.
#[derive(Clone, Copy)]
struct Songs<'a> {
    open: Option<&'a OpenSong>,
    behind: &'a [Arc<OpenSong>],
    sides: [Option<&'a OpenSong>; 2],
}

impl<'a> Songs<'a> {
    /// The song with the audio hash `hash`.
    fn with(self, hash: &[u8; 32]) -> Option<&'a OpenSong> {
        let mut songs = self
            .open
            .into_iter()
            .chain(self.sides.into_iter().flatten())
            .chain(self.behind.iter().map(Arc::as_ref));
        songs.find(|song| song.hash == *hash)
    }

    fn is_open(self, hash: &[u8; 32]) -> bool {
        self.open.is_some_and(|open| open.hash == *hash)
    }

    /// Whether the song with the audio hash `hash` has a show in `show`: the open song and one that
    /// was open always have one, and another song on a deck only its own ([`Show::has_own_show`]), or any
    /// while Auto-DJ is on.
    fn have_show(self, hash: &[u8; 32], show: &Show) -> bool {
        self.is_open(hash)
            || self.behind.iter().any(|song| song.hash == *hash)
            || (self.with(hash).is_some() && (show.auto_dj() || show.has_own_show(hash)))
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
                .map(|song| show.song_show(&hash, song.phases()))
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
    /// The level of its fader.
    level: u8,
    kept: KeptBy,
    current: Version,
    /// The pages for its output at a press that the tick has once it applied every command sent
    /// ([`Plan::pages`]).
    pages: Arc<[usize]>,
    /// The parts of its FX that the tick has room for then ([`Plan::fx_parts`]).
    parts: usize,
    /// The cue of each row of Go and Back, counted from 0, as the tick has it once it applied every command
    /// sent. In a chase the first one is the cue that shows. A cue that comes by itself is known only by
    /// the tick, which says it after each frame ([`Shared::cues`]).
    rows: [u16; LEVELS],
    /// The number of the last command that changed `rows`.
    rows_sent: u64,
    /// A once-use can finish just before a pending plan swap. The tick publishes
    /// the version it kept before acknowledging that FIFO prefix.
    earlier: Option<Arc<Vec<Version>>>,
}

impl Live {
    /// The room for the output at a press with `plan` on `patch`, and with the pages that it has: the tick
    /// gets it with the next command. `None` when it has each page already.
    fn room_for(&mut self, plan: &Plan, patch: &Patch) -> Option<AtPress> {
        let mut pages = plan.pages(patch);
        let parts = self.parts.max(plan.fx_parts(patch));
        if parts == self.parts && (pages.iter()).all(|page| self.pages.binary_search(page).is_ok())
        {
            return None;
        }
        pages.extend(self.pages.iter());
        self.pages = pages.into_iter().collect();
        self.parts = parts;
        Some(AtPress::new(&self.pages, parts))
    }

    /// The front sends `event`. A waiting play can have launched by now, and its slot and its work
    /// stay booked until the tick says that it ended: so for the front it launched.
    fn sends(&mut self, event: PlayEvent<()>) {
        self.state = (self.state.after(PlayEvent::Launch))
            .and_then(|launched| launched.after(event))
            .unwrap_or(self.state);
    }

    /// A Go of this play, or a Back when `back`, in the row that it steps ([`Plan::row_to_step`]): only
    /// while it plays, and only for a cue stack with Go (A 55, A 147). `None` also when Go starts no cue.
    fn row(&self, back: bool) -> Option<RowPress> {
        let (level, stack, cues) = self.current.plan.row_to_step(self.rows, back)?;
        self.state.press(self.play, CueRow { level, stack }, cues)
    }

    /// Whether Go stops this play: it shows the last cue of a cue stack with Go and the order One time.
    fn go_ends(&self) -> bool {
        let stack = self.source.stack();
        let goes = stack.and_then(|stack| self.current.plan.go_cues(stack));
        self.state.plays()
            && goes.is_some()
            && self.current.plan.row_to_step(self.rows, false).is_none()
    }

    /// What a Go sends to this play: the move of the row `row` to its next cue ([`Self::row`]). Any
    /// other play ignores Go.
    fn go_of(&self) -> Option<EngineCommand> {
        self.row(false).map(EngineCommand::Go)
    }

    /// What a Back sends to this play: the move of the row `row` to the cue before
    /// ([`Self::row`]). Any other play ignores Back.
    fn back_of(&self) -> Option<EngineCommand> {
        self.row(true).map(EngineCommand::Back)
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
            && show.is_some_and(|show| self.new_plan(show, songs).is_some());
        self.versions().skip(usize::from(replaced))
    }

    /// The plan that a publish of `show` gives the play with the songs `songs`: `None`
    /// when it keeps its plan, because its state takes none, because its plan stays the same or because
    /// `show` has no plan for it.
    fn new_plan(&self, show: &Show, songs: Songs<'_>) -> Option<Arc<Plan>> {
        if !self.state.takes_plan() {
            return None;
        }
        let plan = self.source.plan(show, songs).ok()?;
        let plan = plan.after(&self.current.plan);
        (plan != self.current.plan).then_some(plan)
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
            lanes: Vec::new(),
            generations: Vec::new(),
            previous_outputs: Vec::new(),
            retry,
            #[cfg(feature = "test-support")]
            lane_pause: None,
            commands: CommandQueue::new(commands, universes),
            project: Project::new(universes),
            not_open: Vec::new(),
            wished: Vec::new(),
            to_open: Vec::new(),
            patch: Arc::new(Patch::new(universes, Lights::MOST)),
            show,
            steps: Steps::default(),
            waiting: Arc::default(),
            recorded: None,
            cue_only: false,
            sides: [None, None],
            stays_on: None,
            no_room: [None, None],
            last_song: None,
            behind: Vec::new(),
            plays: Arc::default(),
            reaped: 0,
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
            lit: Lit::default(),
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
            | Begun::Kept
            | Begun::Patched { .. }
            | Begun::Added(_)
            | Begun::Copied { .. }
            | Begun::Started { .. }
            | Begun::Grabbed { .. }
            | Begun::Made(_)
            | Begun::Screen(_) => Ok(()),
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
        self.begin_part(hand, None, command, library)
    }

    /// [`Sender::begin_as`], as a part of the gesture `step` of `hand`.
    pub fn begin_part(
        &mut self,
        hand: Hand,
        step: Option<u32>,
        command: Command,
        library: &[Fixture],
    ) -> Result<Begun, Refusal> {
        self.take_back_abandoned();
        if let Command::SetOutput { output, .. } | Command::RemoveOutput { output } = command {
            self.project.idle(output)?;
            self.check_returned(output)?;
        }
        let prepared = self.base().prepare(command, library)?.part_of(step);
        let begun = self.admit_as(hand, prepared)?;
        Ok(match self.next_opening()? {
            Some(opening) => Begun::Opening(opening),
            None => begun,
        })
    }

    /// Brings the outputs closer to those of the show: it removes and changes each one that needs no
    /// device, until 1 has to open one. `None` when there is nothing to do now. The device opens off this
    /// thread ([`Opening::open`]), then [`Self::publish_output`] takes it. `Opening` while the last
    /// switch of an output is not at its device yet: ask again.
    pub fn next_opening(&mut self) -> Result<Option<Opening>, Refusal> {
        loop {
            require_tick(&self.shared.life)?;
            self.take_back_abandoned();
            let wishes = show::wishes(self.show().things());
            if wishes != self.wished {
                let stays = |(output, kind): &(OutputNumber, OutputKind)| {
                    let same = |wish: &&Wish| wish.output == *output && wish.kind == *kind;
                    let now = wishes.iter().find(same);
                    now.is_some() && now == self.wished.iter().find(same)
                };
                self.not_open.retain(stays);
                self.wished.clone_from(&wishes);
            }
            let not_open = |wish: &Wish| self.not_open.contains(&(wish.output, wish.kind));
            let Some(command) = self.project.step_to(&wishes, not_open) else {
                return Ok(None);
            };
            let Prepared {
                project, change, ..
            } = self.base().route(command, &[])?;
            let begun = self.apply(Hand::ENGINE, change, &project)?;
            self.project = project;
            if let Begun::Opening(opening) = begun {
                return Ok(Some(opening));
            }
        }
    }

    /// Brings the outputs closer to those of the show in the turn of a change, so an edit needs no other
    /// turn: each device that must open waits in [`Self::take_openings`].
    pub fn begin_openings(&mut self) {
        while let Ok(Some(opening)) = self.next_opening() {
            self.to_open.push(opening);
        }
    }

    /// The devices to open after the last changes.
    pub fn take_openings(&mut self) -> Vec<Opening> {
        std::mem::take(&mut self.to_open)
    }

    /// Whether an output is other than the show has it, and [`Self::next_opening`] can change that now.
    pub fn has_output_steps(&self) -> bool {
        let wishes = show::wishes(self.show.things());
        (self.project)
            .step_to(&wishes, |wish| {
                self.not_open.contains(&(wish.output, wish.kind))
            })
            .is_some()
    }

    /// The devices that did not open can be there now, so [`Self::next_opening`] tries them again.
    pub fn try_again(&mut self) {
        self.not_open.clear();
    }

    /// A switch may be accepted while its visible one still awaits T9. The opener waits off the publisher.
    fn check_returned(&self, output: OutputNumber) -> Result<(), Refusal> {
        let lane = self.lanes.get(output.slot()).and_then(Option::as_ref);
        if lane.is_none_or(|old| old.cutover().state() != CutoverState::Returned) {
            self.check_handoff(output)?;
        }
        Ok(())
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
        for (target, value) in values.iter().cloned() {
            let grab = PatchCommand::Grab {
                target: target.clone(),
                value,
            };
            match (self.patch).update(grab, &[]) {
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
        let show = self.with_new_colour(&self.show, &grabs);
        self.last_hand(&mut grabs, moved);
        self.keep_fx_light(&mut grabs);
        self.publish(grabs, show.as_ref(), None, &[])?;
        if let Some(show) = show {
            self.show.set(Arc::new(show));
        }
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
        let gone = grabs::leave(raw, self.driven(effects, moved), Duration::ZERO);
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
            | PatchEffect::Copied(_)
            | PatchEffect::Fields(_)
            | PatchEffect::GroupMasters(_)
            | PatchEffect::Send(_)
            | PatchEffect::Release { .. }
            | PatchEffect::Gone { .. }
            | PatchEffect::GroupValue(_)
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
        if let What::Did(deed) = &what
            // a start took its things in its own chunk ([`Self::start_at`])
            && !matches!(deed, Deed::On { .. })
        {
            self.take_over(std::slice::from_ref(deed));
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
    fn lets_go(&self, deed: &Deed, name: HoldName) -> bool {
        let Deed::Release { target, property } = deed else {
            return false;
        };
        let song = (self.shared.before_masters.led()).and_then(|play| self.live(play));
        let held = song.and_then(|song| song.current.plan.held(name));
        let Some(mut lights) = held else {
            return false;
        };
        let runs =
            (target.as_ref()).map(|target| self.patch.runs(target.clone()).unwrap_or_default());
        // the runs of a target do not touch, and the lights of a cue count from 1
        let has = |(light, count): (u32, u32)| {
            let inside = |run: &LightRun| {
                let first = run.first().index() + 1;
                first <= light && light + count <= first + run.count()
            };
            runs.as_ref().is_none_or(|runs| runs.iter().any(inside))
        };
        property.is_none_or(|property| property == name.property) && lights.all(has)
    }

    /// Whether the take of the song that plays had `thing` in the last frame (RECORD-LIVE).
    fn take_has(&self, thing: Held) -> bool {
        self.shared.before_masters.take().contains(&thing)
    }

    /// What the take of the song that plays did with the cue stack `stack` less than 1 beat before the
    /// last frame ([`Plan::take_switched`]).
    fn take_switched(&self, stack: u16) -> Option<bool> {
        let before = &self.shared.before_masters;
        let song = self.live(before.led()?)?;
        song.current.plan.take_switched(stack, before.place())
    }

    /// What the hand takes from the take of the open song with `deed`, each thing with its level
    /// (RECORD-LIVE).
    fn taken(&self, deed: &Deed) -> Vec<(Held, Option<u8>)> {
        let of = |thing| {
            let level = match thing {
                Held::Modifier(slot) => (self.master_of(deed))
                    .filter(|(of, _)| *of == slot)
                    .map(|(_, level)| Some(level)),
                Held::Stack(stack) => {
                    let runs = self.runs(stack).is_some();
                    deed.takes((stack, runs), |stack| self.show.stack(stack).solo_group)
                }
                Held::Values(name) => self.lets_go(deed, name).then_some(None),
            };
            level.map(|level| (thing, level))
        };
        (self.shared.before_masters.take().into_iter())
            .filter_map(of)
            .collect()
    }

    /// The hand takes from the take of the open song each thing that a deed of `deeds` changes, in 1
    /// command. A press for which the take would show its light on asks [`Self::room_to_take`] first.
    fn take_over(&mut self, deeds: &[Deed]) {
        let taken = deeds.iter().flat_map(|deed| self.taken(deed)).collect();
        if let Some((command, brings)) = hand_takes(taken) {
            let _ = self.push(command, brings);
        }
    }

    /// `QueueFull` unless the queue has `places` for a press and 1 for what its `deed` takes from the
    /// take. A press asks before it changes anything.
    fn room_to_take(&self, places: usize, deed: &Deed) -> Result<(), Refusal> {
        self.room(places + usize::from(!self.taken(deed).is_empty()), 0)
    }

    /// The modifier slot that `deed` sets, and its level.
    fn master_of(&self, deed: &Deed) -> Option<(usize, u8)> {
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
        let holds: Vec<Spot> = self
            .presses
            .iter()
            .filter(|pressed| pressed.hand == hand)
            .map(|pressed| pressed.spot)
            .collect();
        for spot in holds {
            self.release_button(hand, spot)?;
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
        self.room_to_take(1, &deed)?;
        self.push(EngineCommand::Master { level }, Brings::Nothing)?;
        self.did(What::Did(deed));
        if level < u8::MAX {
            self.end_doctor()?;
        }
        Ok(())
    }

    /// The group master of `slot` takes `level`.
    fn set_group_master(&mut self, slot: usize, level: u8) -> Result<(), Refusal> {
        let masters = self.patch.group_masters(self.group_masters());
        let mut levels: Vec<u8> = masters.iter().map(|master| master.level).collect();
        if let Some(at) = levels.get_mut(slot) {
            *at = level;
        }
        let deed = (self.patch.group_masters(&levels).get(slot))
            .and_then(|master| Text::new(master.group))
            .map(|group| Deed::GroupMaster { group, level });
        if let Some(deed) = &deed {
            self.room_to_take(1, deed)?;
        }
        self.push(
            EngineCommand::GroupMasters,
            Brings::GroupMasters(levels.into()),
        )?;
        if let Some(deed) = deed {
            self.did(What::Did(deed));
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
            reservations: Arc::clone(&self.plays),
            project: self.project.clone(),
            patch: Arc::clone(&self.patch),
            show: Arc::clone(&self.show),
            locked: self.commands.desk().locked,
            cue_only: self.cue_only,
            song: self.current_song().cloned(),
            playhead: None,
            linked: None,
            saw: Arc::clone(self.show.things()),
            waiting: Arc::clone(&self.waiting),
            undo: self.steps.next(Way::Undo).cloned(),
            redo: self.steps.next(Way::Redo).cloned(),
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
        // A change of the show goes on while an output opens its device.
        let routes = project != base.project;
        if !((!routes || base.project == self.project)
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
        let before = self.before(&change, hand, step);
        let level = self.level_before(&change);
        let mut lit = Vec::new();
        // an FX gives intensities and takes them back
        let of_fx = matches!(&change, Change::Edit(edit) if edit.programmer == InProgrammer::Fx);
        let held = of_fx.then(|| self.programmer());
        if let Change::Edit(edit) = &mut change {
            let fx = (edit.show.as_ref()).filter(|_| edit.programmer == InProgrammer::Fx);
            let fx = fx.map_or_else(Vec::new, |show| self.new_light(show));
            if edit.patch.is_none() {
                let show = edit.show.as_ref().unwrap_or(&self.show);
                let without = self.with_new_colour(show, &edit.effects);
                edit.show = without.or(edit.show.take());
            }
            if edit.programmer != InProgrammer::Exact {
                lit = self.light_dark(&mut edit.effects, &fx);
            }
            self.last_hand(&mut edit.effects, None);
            self.keep_fx_light(&mut edit.effects);
        }
        let begun = if change.is_of_programmer() {
            let did = self.did_in_programmer(&change);
            self.values_did(hand, step, did, |own| own.apply(hand, change, &project))
        } else {
            self.apply(hand, change, &project)
        }?;
        if let Some(held) = held {
            self.tell_held(held);
        } else {
            for deed in lit {
                self.did(What::Did(deed));
            }
        }
        self.follow_recorded();
        if routes {
            self.project = project;
        }
        if let Some(before) = before {
            self.keep_step(before);
        }
        if let Some(level) = level {
            self.keep_level(hand, step, level);
        }
        Ok(begun)
    }

    /// The recorded cue stack ends when the programmer holds a value again and when the show loses
    /// it. Runs after each change that can do one of them, so it does not come back.
    fn follow_recorded(&mut self) {
        self.recorded = self.recorded.filter(|stack| {
            self.show.things().stack(*stack).is_some() && self.held_values().is_empty()
        });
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
            Change::GroupMaster { slot, level } => {
                self.set_group_master(slot, level)?;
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
            Change::CueOnly { on } => {
                self.cue_only = on;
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
                Begun::Queued
            }
            Change::Open {
                output,
                kind,
                universes,
                rate,
                dark,
            } => {
                self.check_returned(output)?;
                let route = Route::new(universes.clone(), outputs::limits(kind));
                let source = if project.restarting(output) {
                    if outputs::exclusive(kind) {
                        DeviceSource::Exclusive
                    } else {
                        self.room(2, 2)?;
                        let ready = Arc::new(AtomicBool::new(false));
                        self.push(
                            EngineCommand::Attach { output, rate },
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
                if let Some(old) = &previous {
                    old.set_last_frame(dark);
                }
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
            Change::Edit(mut edit) => {
                let (holds, names, answer) = (edit.holds.take(), edit.names, edit.answer.take());
                let begun = self.install(*edit)?;
                if let Some(change) = names {
                    self.did(What::Did(Deed::Named(change)));
                }
                if let Some(deed) = holds {
                    self.did(What::Did(deed));
                }
                answer.unwrap_or(begun)
            }
            Change::Travel { way, step, change } => {
                self.travel(hand, (way, step), *change, project)?
            }
            Change::Record(at) => self.record_cue(at)?,
            Change::RecordCue { stack } => self.record_into(stack)?,
            Change::RecordAndGo { stack, cue, name } => self.record_and_go(stack, cue, &name)?,
            Change::HoldRow(row) => self.hold_row(*row)?,
            Change::EditCue { cue } => self.edit_cue(cue)?,
            Change::UpdateEditedCue { cue } => self.update_edited_cue(cue)?,
            Change::GoToCue { stack, cue } => self.go_to(stack, cue)?,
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
                button,
            } => self.press_button(hand, (stack, priority), plan, button)?,
            Change::ReleaseButton(spot) => {
                self.release_button(hand, spot)?;
                Begun::Queued
            }
            Change::SetFader {
                stack,
                priority,
                plan,
                level,
            } => self.set_fader((stack, priority), plan, level)?,
            Change::Go {
                stack,
                priority,
                plan,
            } => self.go((stack, priority), plan)?,
            Change::BackStack { stack } => match self.runs(stack) {
                Some(play) => self.back(play)?,
                None => Begun::Queued,
            },
            Change::StopStack { stack } => self.stop_stack(stack)?,
            Change::StopAll => self.stop_all()?,
            Change::Find { fixtures: find } => self.light(Lit {
                find,
                ..self.lit.clone()
            })?,
            Change::Highlight {
                fixtures: highlight,
            } => self.light(Lit {
                highlight,
                ..self.lit.clone()
            })?,
            Change::ReleaseHold { play } => self.off(play, true)?,
            Change::ReleaseAll => {
                self.push(EngineCommand::ReleaseAll, Brings::Nothing)?;
                self.released_all();
                self.show.set(Arc::new(self.show.without_programmer()));
                self.did(What::Did(Deed::ReleaseAll));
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
                if property.is_none()
                    && let Some(show) = self.show.without_programmer_on(&target, &self.patch)
                {
                    self.take_own(show)?;
                }
                self.let_go((Some(*target), property), &runs, raw, fade)?;
                Begun::Queued
            }
            Change::ReleaseHeld { fade } => {
                if self.show.things().hand().is_some() {
                    self.take_own(self.show.without_programmer())?;
                }
                let runs = self.patch.light_runs();
                // with no Fade also a channel that is in the fade of an earlier release ends
                let raw = if fade.is_zero() {
                    vec![RawChange::Clear]
                } else {
                    {
                        let raw = &self.commands.desk().raw;
                        grabs::leave(raw, grabs::held_channels(raw), fade)
                    }
                };
                self.let_go((None, None), &runs, raw, fade)?;
                Begun::Queued
            }
        })
    }

    /// Queues `edit` in one chunk and takes its patch and its cue stacks, or refuses it and changes
    /// nothing. `StackInUse` when a play that stays keeps a plan that is not right after it.
    fn install(&mut self, edit: Chunk) -> Result<Begun, Refusal> {
        let Chunk {
            patch,
            show,
            mut effects,
            invalid,
            gone,
            holds: _,
            answer: _,
            quiet: _,
            decides: _,
            names: _,
            protected: _,
            programmer: _,
            named: _,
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
        // The held channels go with their fixtures.
        if let Some(new) = &patch {
            let channels: Vec<_> = self.patch.channels_to(new).collect();
            let raw = grabs::moved(&self.commands.desk().raw, &channels);
            let raw = raw.into_iter().map(EngineCommand::Raw);
            effects.extend(raw.map(PatchEffect::Send));
        }
        // The live levels move with their slots, in the chunk of the new table.
        let before = self.group_masters();
        let levels = (patch.as_ref()).map(|new| new.remastered_levels(&self.patch, before));
        if let Some(levels) = levels.filter(|levels| levels != before) {
            effects.push(PatchEffect::GroupMasters(levels));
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
        // Find and Highlight stay on their fixtures, which can be at other channels now.
        let lit = patch.as_ref().filter(|_| !self.lit.is_empty());
        let lit = lit.map(|new| (self.lit.within(new), new));
        if let Some((lit, new)) = &lit {
            effects.extend(lit.shines(new).into_iter().map(PatchEffect::Send));
        }
        let lit = lit.map(|(lit, _)| lit);
        let begun = self.publish(effects, show.as_ref(), patch.as_deref(), &[])?;
        if doctor.is_some() {
            self.doctor_ended();
        }
        let rules = show.as_ref().map_or(self.show.rules(), Show::rules);
        if !gone.is_empty() || !unlinked.is_empty() || rules != self.show.rules() {
            self.forget(|live| goes(live) || unkept(live.state, rules));
        }
        // An edit that changes nothing leaves the show as it is, so the show file stays saved.
        let is_same = patch.is_none() && show.as_ref() == Some(&*self.show);
        if let Some(patch) = patch {
            self.patch = patch;
        }
        if let Some(lit) = lit {
            self.lit = lit;
        }
        if let Some(show) = show.filter(|_| !is_same) {
            self.show.set(Arc::new(show));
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
        record: Option<(&Released, &Show)>,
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
    /// With `record`, the programmer
    /// lets go of these values in the chunk of the start ([`Sender::push_all`]), and its FX are those of
    /// the show there. Each row of
    /// Go and Back starts with its cue of `cues`, counted from 0, in the frame of the start. A
    /// cue stack that starts now counts its beats on the beat when its button has Start Beat or
    /// Bar (CHASE-BEATS). The show of the open song brings the `transport` of its Playhead.
    fn start_at(
        &mut self,
        (source, priority, cues): (Source, PriorityLevel, [u16; LEVELS]),
        (when, at_once, level): (When, bool, u8),
        plan: Arc<Plan>,
        long_press: Option<Duration>,
        record: Option<(&Released, &Show)>,
        transport: Option<Transport>,
    ) -> Result<PlayId, Refusal> {
        // No play has generation zero. The `Shared::ended` of each slot starts at zero.
        let held = self
            .plays
            .iter()
            .map(|live| live.as_ref().map(|l| l.source));
        let play = PlayId::next(held, source, self.generation);
        let (slot, generation) = (play.slot(), play.generation);
        let plays = Arc::make_mut(&mut self.plays);
        plays.resize_with(plays.len().max(slot + 1), || None);
        let solo = (source.stack()).map_or_else(Vec::new, |stack| self.solo_stops(stack));
        if plan.fx_most() > 0 {
            self.reserve_fx([&*plan]);
        }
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
        let pages: Arc<[usize]> = version.plan.pages(&self.patch).into_iter().collect();
        let parts = version.plan.fx_parts(&self.patch);
        let room = Some(AtPress::new(&pages, parts));
        let mut commands = vec![(start, Brings::Plan(version.clone(), room))];
        if cues != [0; LEVELS] {
            let [cue, ..] = cues;
            let steps = (source.stack()).and_then(|stack| version.plan.go_cues(stack));
            let shows = if steps.is_some() {
                EngineCommand::ShowCues { play, cues }
            } else {
                EngineCommand::GoTo { play, cue, at_once }
            };
            commands.push((shows, Brings::Nothing));
        }
        let button = source.stack().and_then(|stack| self.show.button(stack));
        if when == When::Now && button.is_some_and(|button| button.start != When::Now) {
            commands.push((EngineCommand::CountOnBeat { play }, Brings::Nothing));
        }
        // the show of a song starts with Play or PERFORM: from this frame it samples at the
        // Playhead, which takes `transport`: it runs or follows the deck (SONG-PLAY-RUN,
        // SONG-FOLLOW).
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
        if let Some((released, show)) = record {
            commands.extend(released.raw.iter().copied().map(raw_command));
            commands.extend(self.fx_of(show, &self.patch));
        }
        let doctor = self.doctor.end();
        commands.extend(doctor.map(|end| (end, Brings::Nothing)));
        // The hand takes its cue stack and those of its solo group from the take of the open song in
        // the frame of the start, so no frame has the light of both (A 48, RECORD-LIVE).
        if let Some(stack) = source.stack() {
            let (full, holds) = (None, None);
            let taken = self.taken(&Deed::On { stack, full, holds });
            commands.extend(hand_takes(taken));
        }
        self.push_all(commands, record.map_or(&[], |(released, _)| &released.runs))?;
        if doctor.is_some() {
            self.doctor_ended();
        }
        if !waits {
            for stop in solo {
                self.stopped(stop);
            }
        }
        self.generation = generation;
        if let Some(live) = Arc::make_mut(&mut self.plays).get_mut(slot) {
            *live = Some(Live {
                play,
                source,
                state: PlayState::start(waits.then_some(())),
                level,
                kept: KeptBy::Command,
                current: version,
                pages,
                parts,
                rows: cues,
                rows_sent: self.commands.sent(),
                earlier: None,
            });
        }
        Ok(play)
    }

    /// The press of `hand` on `button` of the cue stack `stack` goes down ([`Press::down`]). The cue
    /// stack starts at `priority` with `plan` as the button says (A 134), stops, or stays on. When only a
    /// Flash of another button has it on, Hybrid and Toggle keep it on. A Flash gives a cue stack that is
    /// on the full level, and its release stops the cue stack. The hand holds the press until its release: a new press of the hand on the same
    /// button takes its place. The press keeps a place in the queue for its release; refused
    /// (`QueueFull`), nothing changes. A cue stack that waits under newer ones starts again above them, with its
    /// cue and its level.
    fn press_button(
        &mut self,
        hand: Hand,
        (stack, priority): (u16, PriorityLevel),
        plan: Arc<Plan>,
        button: Button,
    ) -> Result<Begun, Refusal> {
        let Button {
            spot,
            cell,
            press,
            held,
            start: when,
        } = button;
        let long = self.clock.now() + LONG_PRESS;
        // A new press on the same button keeps the place of the press that it replaces.
        let keeps = !self
            .presses
            .iter()
            .any(|pressed| (pressed.hand, pressed.spot) == (hand, spot));
        if keeps {
            if self.commands.slots() == 0 {
                return Err(Refusal::QueueFull);
            }
            self.commands.keep(1);
        }
        let runs = self.runs(stack);
        // a press on a cue stack that waits under newer ones brings it to the front, as it is
        let below = (runs.filter(|play| self.is_covered(*play)))
            .and_then(|play| self.live(play))
            .map(|live| (live.rows, live.level));
        let kept = runs.and_then(|play| self.live(play)).map(|live| live.kept);
        // The press takes a cue stack from the take of the song that only the take has on. A Flash
        // button has it on in Execute until its release, with no Fade in, because it is on already.
        // Less than 1 beat after the take started or stopped it, Hybrid and Toggle are for the same
        // moment: the cue stack stays on, or off.
        let taken = runs.is_none() && self.take_has(Held::Stack(stack));
        let switched = (runs.is_none() && matches!(press, Press::Hybrid | Press::Toggle))
            .then(|| self.take_switched(stack))
            .flatten();
        let stays_on = taken && press != Press::Flash && switched != Some(true);
        let down = match press.down(held, runs.is_some() && below.is_none() || stays_on) {
            ButtonDown::Start { .. } if !taken && switched == Some(false) => ButtonDown::Nothing,
            ButtonDown::Start { long, .. } if taken => ButtonDown::Start {
                at_once: true,
                long,
            },
            down @ (ButtonDown::Start { .. } | ButtonDown::Stop | ButtonDown::Nothing) => down,
        };
        let keeps_on = kept == Some(KeptBy::Flash)
            && down == ButtonDown::Stop
            && !(self.presses.iter()).any(|other| other.play == runs && other.cell == cell);
        let pressed = match down {
            ButtonDown::Start {
                at_once,
                long: ends,
            } => self
                .start_at(
                    (
                        Source::Stack(stack),
                        priority,
                        below.map_or([0; LEVELS], |(rows, _)| rows),
                    ),
                    below.map_or((when, at_once, u8::MAX), |(_, level)| {
                        (When::Now, at_once, level)
                    }),
                    plan,
                    ends.then_some(long),
                    None,
                    None,
                )
                .map(|play| (Some(play), Begun::Started { play })),
            ButtonDown::Stop if keeps_on => Ok((runs, Begun::Queued)),
            ButtonDown::Stop => self.stop_stack(stack).map(|begun| (runs, begun)),
            ButtonDown::Nothing => self.flash_up(stack, runs).map(|()| (runs, Begun::Queued)),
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
        let started = keeps_on || matches!(down, ButtonDown::Start { .. });
        if (started || down == ButtonDown::Nothing)
            && let Some(live) = play.and_then(|play| self.live_mut(play))
        {
            live.kept = match press {
                Press::Flash => KeptBy::Flash,
                Press::Hybrid | Press::Toggle | Press::Go => KeptBy::Button(cell),
            };
        }
        self.presses
            .retain(|pressed| (pressed.hand, pressed.spot) != (hand, spot));
        self.presses.push(Pressed {
            hand,
            spot,
            cell,
            stack,
            press,
            held,
            started,
            play,
            long,
        });
        Ok(begun)
    }

    /// Whether newer plays had all channels of `play` in the last picture.
    fn is_covered(&self, play: PlayId) -> bool {
        (self.shared.plays.get(play.slot()))
            .is_some_and(|shared| shared.covered.load(Ordering::Acquire) == play.generation)
    }

    /// The play `play` of `stack` gets the full level while a hand holds it with Flash.
    fn flash_up(&mut self, stack: u16, play: Option<PlayId>) -> Result<(), Refusal> {
        let Some(play) = play else {
            return Ok(());
        };
        let level = self.live(play).map_or(u8::MAX, |live| live.level);
        if level < u8::MAX {
            self.set_level(play, u8::MAX)?;
            self.did(What::Did(Deed::Level {
                stack,
                level: u8::MAX,
            }));
        }
        Ok(())
    }

    fn live_mut(&mut self, play: PlayId) -> Option<&mut Live> {
        let live = Arc::make_mut(&mut self.plays)
            .get_mut(play.slot())?
            .as_mut();
        live.filter(|live| live.play == play)
    }

    /// The press of `hand` on the button at `spot` comes up, with the settings
    /// of the button at the press ([`Press::up`]). It is a long press from 350 ms after the
    /// press on the clock of the engine. Nothing happens when the hand holds no press on it.
    /// The release goes in the place in the queue that the press kept.
    fn release_button(&mut self, hand: Hand, spot: Spot) -> Result<(), Refusal> {
        let Some((at, pressed)) = self
            .presses
            .iter()
            .cloned()
            .enumerate()
            .find(|(_, pressed)| (pressed.hand, pressed.spot) == (hand, spot))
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
                && (other.hand, other.spot) != (pressed.hand, pressed.spot)
        })
    }

    /// Whether a fader or a button other than the one of `cell` keeps `play` on.
    fn other_keeps(&self, play: PlayId, cell: Option<u32>) -> bool {
        self.live(play).is_some_and(|live| match live.kept {
            KeptBy::Command | KeptBy::Flash => false,
            KeptBy::Button(other) => other != cell,
            KeptBy::Fader => true,
        })
    }

    /// Queues what the release of `pressed` does ([`Press::up`]): at most one command. The play stays
    /// on while another hand holds it with Flash.
    fn button_up(&mut self, pressed: Pressed) -> Result<(), Refusal> {
        let Pressed {
            cell,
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
                ButtonUp::Stop { .. } if self.another_holds(pressed) => {
                    let of_button = KeptBy::Button(cell);
                    if let Some(live) = self.live_mut(play).filter(|live| live.kept == of_button) {
                        live.kept = KeptBy::Flash;
                    }
                }
                // another button or the fader took it over while the hand held it
                ButtonUp::Stop { .. } if self.other_keeps(play, cell) => {}
                ButtonUp::Stop { at_once } => {
                    if let Some(stack) = self.end(play, at_once)? {
                        self.did(What::Did(Deed::Up { stack, at_once }));
                    }
                }
            }
        }
        Ok(())
    }

    fn set_level(&mut self, play: PlayId, level: u8) -> Result<(), Refusal> {
        self.push(EngineCommand::Level { play, level }, Brings::Nothing)?;
        if let Some(Some(live)) = Arc::make_mut(&mut self.plays).get_mut(play.slot()) {
            live.level = level;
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
        self.room_to_take(usize::from(runs.is_some()), &deed)?;
        let begun = match (runs, level) {
            (None, _) if self.take_has(Held::Stack(stack)) => Begun::Queued,
            (Some(play), 0) => {
                self.stop(play)?;
                Begun::Queued
            }
            (Some(play), level) => {
                self.set_level(play, level)?;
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
        let on = self.runs(stack);
        if let Some(live) = on.and_then(|play| self.live_mut(play)) {
            live.kept = KeptBy::Fader;
        }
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
    /// and each other cue stack of its solo group stops. With chase timing the next cue comes now, and the
    /// chase goes on from there. A play that is kept does nothing.
    fn go(
        &mut self,
        (stack, priority): (u16, PriorityLevel),
        plan: Arc<Plan>,
    ) -> Result<Begun, Refusal> {
        match self.runs(stack) {
            Some(play) if self.chase_of(play).is_some() => {
                self.step_chase(play, stack, engine_core::next_cue)
            }
            Some(play) if self.live(play).is_some_and(|live| live.go_ends()) => {
                self.stop_stack(stack)
            }
            Some(play) => {
                if let Some(go) = self.live(play).and_then(|live| live.go_of()) {
                    self.press_row(play, go)?;
                }
                Ok(Begun::Queued)
            }
            None => {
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
        }
    }

    /// The cue stack of `play` when it plays with chase timing.
    fn chase_of(&self, play: PlayId) -> Option<u16> {
        let live = self.live(play).filter(|live| live.state.plays())?;
        let stack = live.source.stack()?;
        live.current.plan.go_cues(stack).is_none().then_some(stack)
    }

    /// The chase `play` of `stack` goes to the cue that `to` gives for the cue that shows, both counted from
    /// 0, and the number of its cues.
    fn step_chase(
        &mut self,
        play: PlayId,
        stack: u16,
        to: impl Fn(u16, u16) -> u16,
    ) -> Result<Begun, Refusal> {
        let Some([shows, ..]) = self.live(play).map(|live| live.rows) else {
            return Ok(Begun::Queued);
        };
        let cues: Vec<u32> = (self.show.things().cues(stack)).map(|(id, _)| id).collect();
        let count = u16::try_from(cues.len()).unwrap_or(u16::MAX);
        match cues.get(usize::from(to(shows, count))) {
            Some(cue) => self.go_to(stack, *cue),
            None => Ok(Begun::Queued),
        }
    }

    /// Back in the row `row` of `play`, when it runs. With chase timing the cue before comes now, and the chase
    /// goes on from there.
    fn back(&mut self, play: PlayId) -> Result<Begun, Refusal> {
        if let Some(stack) = self.chase_of(play) {
            return self.step_chase(play, stack, |cue, cues| {
                cue.checked_sub(1).unwrap_or(cues.saturating_sub(1))
            });
        }
        if let Some(back) = self.live(play).and_then(|live| live.back_of()) {
            self.press_row(play, back)?;
        }
        Ok(Begun::Queued)
    }

    /// Play in the transport of the layout Song (SONG-PLAY-RUN, A 168): the Playhead of the
    /// open song runs from its place on the engine time. The show of the open song starts when it
    /// does not play: from then on its cue stacks and its cues at the Playhead play, also while
    /// Pause holds the Playhead, below each cue stack of Execute (SONG-SHOW). The song that played
    /// while this one was open ends (SONG-OPEN). While PERFORM is on and no deck plays, PERFORM turns off
    /// first, unless it waits for the first deck. Refused, nothing changes: with `NotACommand` while no
    /// song is open.
    pub fn play_song(&mut self) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        if self.follows_decks() {
            if self.shared.before_masters.deck_plays() {
                return Err(Refusal::Perform);
            }
            self.current_song().ok_or(Refusal::NotACommand)?;
            self.perform_song(false)?;
        }
        if self.has_song_show() {
            self.push(EngineCommand::Transport(Transport::Play), Brings::Nothing)?;
        } else {
            self.lead(Transport::Play)?;
            self.start_side_shows();
        }
        self.did(What::Moved);
        Ok(())
    }

    /// Whether the show of the open song plays, or starts with the first run of the Playhead.
    pub fn has_song_show(&mut self) -> bool {
        self.reap();
        self.song_shows().next().is_some()
    }

    /// The show of the open song starts with `transport`, and the show of the song that played while this
    /// one was open ends. While PERFORM comes on, the show of a song on a deck goes on.
    fn lead(&mut self, transport: Transport) -> Result<(), Refusal> {
        let performs = matches!(transport, Transport::Perform(true));
        let goes_on = |song: &[u8; 32]| performs && self.on_side(song);
        let ends: Vec<&Live> = (self.plays.iter().flatten())
            .filter(|live| live.source.song().is_some_and(|song| !goes_on(&song)))
            .collect();
        let plan = self.next_song_show(self.songs(), &ends)?;
        let ends: Vec<PlayId> = ends.iter().map(|live| live.play).collect();
        let mut behind = self.behind.clone();
        behind.retain(|song| goes_on(&song.hash));
        for play in ends {
            self.release(play)?;
        }
        self.behind = behind;
        self.start_song_show(plan, transport).map(drop)
    }

    /// The plays of the shows of the songs that play while another one is open.
    fn shows_behind(&self) -> Vec<PlayId> {
        let plays =
            |live: &&Live| (self.behind.iter()).any(|song| live.source == Source::Song(song.hash));
        (self.plays.iter().flatten())
            .filter(plays)
            .map(|live| live.play)
            .collect()
    }

    /// Whether PERFORM is on and the decks have the song. While PERFORM waits for the first deck, the
    /// player of the desk has it, as with PERFORM off.
    fn follows_decks(&self) -> bool {
        self.commands.desk().perform && !self.shared.before_masters.player_leads()
    }

    /// Whether the song with the audio hash `song` is on a side of the crossfader.
    fn on_side(&self, song: &[u8; 32]) -> bool {
        (self.sides.iter().flatten()).any(|side| side.hash == *song)
    }

    /// Whether the song with the audio hash `song` is on a side of the crossfader, or its light stays on.
    fn keeps_show(&self, song: &[u8; 32]) -> bool {
        self.on_side(song) || self.stays_on.as_ref() == Some(song)
    }

    /// Starts the show of the open song with `plan`, with `transport` in the chunk of the start.
    fn start_song_show(
        &mut self,
        plan: Arc<Plan>,
        transport: Transport,
    ) -> Result<PlayId, Refusal> {
        let open = self.current_song().ok_or(Refusal::NotACommand)?.hash;
        self.start(
            (Source::Song(open), PriorityLevel::Normal),
            (When::Now, false, u8::MAX),
            plan,
            None,
            None,
            Some(transport),
        )
    }

    /// Play again (A 213): the Grand Master takes `master`, then each cue stack of `stacks`
    /// starts now, in their order: with the level of its fader and with the cue of each row of
    /// Go and Back, counted from 0. Its cue has its Fade in, as after a press on its button. A
    /// cue stack that the show does not have starts nothing. Refused, nothing changes.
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
        self.reserve_fx(starts.iter().map(|(.., plan)| &**plan));
        self.room(1, starts.len())?;
        self.in_one_chunk(|sender| {
            sender.set_master(master)?;
            for start in starts {
                let (stack, level, cues, _) = start;
                sender.start_again(start, false)?;
                sender.started((stack, level, cues), None);
            }
            Ok(())
        })?
    }

    /// Starts a cue stack with its level and its cues, after [`Self::check_starts`].
    fn start_again(
        &mut self,
        (stack, level, cues, plan): (u16, u8, [u16; LEVELS], Arc<Plan>),
        at_once: bool,
    ) -> Result<PlayId, Refusal> {
        self.start_at(
            (Source::Stack(stack), self.show.stack(stack).priority, cues),
            (When::Now, at_once, level),
            plan,
            None,
            None,
            None,
        )
    }

    /// The file of the open song ends at `end`: there the Playhead stops and the show of the song ends.
    /// `None` for a song with no file.
    pub fn end_song_at(&mut self, end: Option<Duration>) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        self.push(
            EngineCommand::Transport(Transport::End(end)),
            Brings::Nothing,
        )
    }

    /// Pause in the transport of the layout Song (SONG-PLAY-RUN, A 168): the Playhead of the
    /// open song holds at its place, and so does the cue of its show.
    pub fn pause_song(&mut self) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        self.song().ok_or(Refusal::NotACommand)?;
        self.require_no_perform()?;
        self.push(EngineCommand::Transport(Transport::Pause), Brings::Nothing)?;
        self.did(What::Moved);
        Ok(())
    }

    /// Stop at the song that plays in Running: the shows of the songs stop as Stop all stops them, and each other
    /// cue stack plays on.
    pub fn stop_song(&mut self) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        let stops = self.stops(|live| live.source.song().is_some());
        let commands = ended(&stops, self.song_ends());
        self.push_all(commands, &[])?;
        for stop in stops {
            self.stopped(stop);
        }
        self.did(What::Moved);
        Ok(())
    }

    /// Stop at the line of a cue stack that the show of `song` plays, in Running: this cue stack ends in the show,
    /// and the rest of the song goes on. `leads`: `song` has the take, which lets go of the cue stack too.
    pub fn stop_in_song(&mut self, song: [u8; 32], stack: u16, leads: bool) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        let deed = (leads && self.take_has(Held::Stack(stack))).then_some(Deed::Off {
            stack,
            at_once: false,
        });
        if let Some(deed) = &deed {
            self.room_to_take(1, deed)?;
        }
        self.push(
            EngineCommand::Transport(Transport::StopStack { song, stack }),
            Brings::Nothing,
        )?;
        self.did(deed.map_or(What::Moved, What::Did));
        Ok(())
    }

    /// The stop of each play for which `of` holds.
    fn stops(&self, of: impl Fn(&Live) -> bool) -> Vec<Stop> {
        (self.plays.iter().flatten())
            .filter(|live| of(live))
            .filter_map(|live| self.stop_of(live))
            .collect()
    }

    /// Stop at a song in Running that is not the one that plays: only its show ends, as
    /// [`Transport::Stop`] says. The other song, PERFORM and each cue stack play on.
    pub fn stop_song_beside(&mut self, song: [u8; 32]) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        self.push(
            EngineCommand::Transport(Transport::Stop(song)),
            Brings::Nothing,
        )
    }

    /// What ends PERFORM and holds the Playhead when the shows of the songs stop. While PERFORM waits for the
    /// first deck, the player of the desk still has the song.
    fn song_ends(&self) -> Vec<Transport> {
        let performs = self.commands.desk().perform;
        let holds = !self.follows_decks() && self.song_shows().next().is_some();
        (performs.then_some(Transport::Perform(false)).into_iter())
            .chain(holds.then_some(Transport::Pause))
            .collect()
    }

    /// Jump in the layout Song (SONG-JUMP, A 170): the Playhead of the open song takes the song
    /// time `at` from this frame, forward or back, and it keeps its state. The show of the open
    /// song samples at the Playhead, so its cue at the new place plays from this frame, and the
    /// cues between the old place and the new place do not play.
    pub fn jump_song(&mut self, at: Duration) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        self.song().ok_or(Refusal::NotACommand)?;
        self.require_no_perform()?;
        self.push(
            EngineCommand::Transport(Transport::Jump(at)),
            Brings::Nothing,
        )?;
        self.did(What::Moved);
        Ok(())
    }

    /// The player of the desk plays with `speed`, 1 at first. PERFORM sets it to 1.
    pub fn speed_song(&mut self, speed: u8) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        if speed == 0 {
            return Err(Refusal::NotACommand);
        }
        self.require_no_perform()?;
        self.push(
            EngineCommand::Transport(Transport::Speed(speed)),
            Brings::Nothing,
        )?;
        self.did(What::Moved);
        Ok(())
    }

    /// The sound of the song that plays is at `at`: the Playhead with this `placed` goes on from there,
    /// counted from the arrival of the report, so that a slow frame does not set it back.
    /// It is no press, so nothing is refused for it: a late report moves nothing.
    pub fn sound_song(&mut self, placed: u32, at: Duration) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        let heard = self.arrival.ok_or(Refusal::NotACommand)?.at;
        self.push(
            EngineCommand::Transport(Transport::Sound { placed, at, heard }),
            Brings::Nothing,
        )
    }

    /// PERFORM in the transport of the layout Song (SONG-PERFORM, A 175) turns `on` or off. While
    /// it is on, the Playhead of the open song follows the deck of VirtualDJ that has the song
    /// (SONG-FOLLOW). The show of the song starts now when it does not play, and gives light from
    /// the first run of the Playhead. Play, Pause and Jump are refused, so they move no Playhead
    /// and change no output. When PERFORM turns off, the Playhead holds at its place, and the show
    /// keeps its cue there. The shows of the other songs on the decks start and end with PERFORM
    /// (DECK-SHOWS), also while no song is open. While the player of the desk plays a song and no deck
    /// does, PERFORM moves nothing: the song goes on until a deck plays. Refused, nothing changes.
    pub fn perform_song(&mut self, on: bool) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        let player_leads = self.shared.before_masters.player_leads();
        let starts = on && !player_leads && !self.has_song_show();
        let changed = if starts && self.current_song().is_some() {
            self.lead(Transport::Perform(true))
        } else {
            let mut ends = if on { Vec::new() } else { self.side_shows() };
            if player_leads {
                let stay = self.shows_behind();
                ends.retain(|play| !stay.contains(play));
            }
            self.end_shows(&ends, Transport::Perform(on))
        };
        if changed.is_ok() {
            if !on && !player_leads {
                self.behind.clear();
            }
            self.did(What::Moved);
        }
        if self.commands.desk().perform {
            self.end_doctor()?;
        }
        self.start_side_shows();
        changed
    }

    /// Pause and Jump take no press while the decks have the song (SONG-PERFORM, A 175).
    fn require_no_perform(&self) -> Result<(), Refusal> {
        if self.follows_decks() {
            Err(Refusal::Perform)
        } else {
            Ok(())
        }
    }

    /// The song with the audio hash `hash` and the phases `maps` opens (SONG-OPEN,
    /// SONG-PLAY-RUN): its Playhead is at the start of the song and holds. The light follows the song
    /// that plays, so the show of the song that was open goes on, and when that song opens again it is at
    /// its place. While PERFORM is on, only the shows of the songs on the decks go on. The show of the
    /// song starts then, and it follows the deck that has the song (SONG-FOLLOW). Refused, nothing
    /// changes.
    pub fn open_song(&mut self, hash: [u8; 32], maps: SongMaps) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        self.reap();
        let song = Arc::new(OpenSong { hash, maps });
        let performs = self.follows_decks();
        let mut behind = self.behind.clone();
        behind.extend(self.current_song().cloned());
        behind.retain(|old| {
            let source = Some(Source::Song(old.hash));
            let plays = (self.plays.iter().flatten()).any(|live| Some(live.source) == source);
            plays && old.hash != hash && (!performs || self.keeps_show(&old.hash))
        });
        let after = Songs {
            open: Some(&song),
            behind: &behind,
            ..self.songs()
        };
        let stays = |live: &Live| {
            (live.source.song()).is_some_and(|song| after.have_show(&song, &self.show))
        };
        let (goes_on, shows): (Vec<&Live>, Vec<&Live>) = (self.plays.iter().flatten())
            .filter(|live| live.source.song().is_some())
            .partition(|live| stays(live));
        let plays = (goes_on.iter()).any(|live| live.source == Source::Song(hash));
        // All the checks of the start come first, so the start after them is not refused.
        let starts = (performs && !plays)
            .then(|| self.next_song_show(after, &shows))
            .transpose()?;
        let shows: Vec<PlayId> = shows.iter().map(|live| live.play).collect();
        self.end_shows(&shows, Transport::Open(Some(hash)))?;
        self.last_song = Some(song);
        self.behind = behind;
        self.did(What::Moved);
        if let Some(plan) = starts {
            self.start_song_show(plan, Transport::Perform(true))?;
        } else if plays {
            // The data of the song can be newer than the one that its deck gave. With no room for it the
            // show keeps its plan up to the next change: the song is open.
            let show = self.show();
            let _ = self.publish(Vec::new(), Some(&show), None, &[]);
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
            behind: &self.behind,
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
    /// ready before its deck plays, and the show of a song that goes ends, but not the one of `stays_on`
    /// ([`engine_core::State::stays_on`]). With the same songs only a show starts that had no room before.
    /// Refused, nothing changes.
    pub fn deck_songs(
        &mut self,
        sides: [Option<([u8; 32], SongMaps)>; 2],
        stays_on: Option<[u8; 32]>,
    ) -> Result<(), Refusal> {
        require_tick(&self.shared.life)?;
        self.reap();
        let sides = sides.map(|side| side.map(|(hash, maps)| Arc::new(OpenSong { hash, maps })));
        if sides != self.sides || stays_on != self.stays_on {
            let before = std::mem::replace(&mut self.sides, sides);
            let stayed_on = std::mem::replace(&mut self.stays_on, stays_on);
            let was_behind = self.behind.clone();
            if self.follows_decks() {
                let mut behind = was_behind.clone();
                let left = (before.iter().flatten())
                    .filter(|song| was_behind.iter().all(|other| other.hash != song.hash));
                behind.extend(left.filter(|song| !self.on_side(&song.hash)).cloned());
                behind.retain(|song| self.keeps_show(&song.hash));
                self.behind = behind;
            }
            let show = self.show();
            let gone = self.shows_without_song(&show);
            let ends = (gone.iter())
                .map(|&play| PatchEffect::Send(EngineCommand::Release { play }))
                .collect();
            if let Err(refused) = self.publish(ends, Some(&show), None, &[]) {
                self.sides = before;
                self.stays_on = stayed_on;
                self.behind = was_behind;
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
        // The end of each show, the song that opens and the start.
        self.room(ends + 2, 1)?;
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
        let published = self.publish(Vec::new(), Some(&show), None, &[]);
        if published.is_err() {
            self.last_song = Some(before);
        }
        published.map(drop)
    }

    /// The data of the song `hash` has the corrections `now` in place of `was`, for each show. The show
    /// and each step of Undo keep their phases, so nothing changes in the light.
    pub fn song_corrected(&mut self, hash: [u8; 32], was: &[Correction], now: &[Correction]) {
        let songs = (self.last_song.iter_mut()).chain(&mut self.behind);
        for song in songs.chain(self.sides.iter_mut().flatten()) {
            if song.hash == hash {
                let maps = song.maps.clone().with_corrections(now);
                *song = Arc::new(OpenSong { hash, maps });
            }
        }
        let show = self.show().with_data_corrected(&hash, was, now);
        self.show.set(Arc::new(show));
        self.steps.song_corrected(&hash, was, now);
    }

    /// The play of the cue stack `stack` that runs. A play in its Fade out does not run (A 40).
    fn runs(&self, stack: u16) -> Option<PlayId> {
        self.plays
            .iter()
            .flatten()
            .find(|live| live.source == Source::Stack(stack) && live.state.runs())
            .map(|live| live.play)
    }

    /// Stops the cue stack `stack` where it runs, or in the take of the song when only the take has it on.
    fn stop_stack(&mut self, stack: u16) -> Result<Begun, Refusal> {
        if let Some(play) = self.runs(stack) {
            return self.off(play, false);
        }
        if self.take_has(Held::Stack(stack)) {
            let at_once = false;
            let deed = Deed::Off { stack, at_once };
            self.room_to_take(0, &deed)?;
            self.did(What::Did(deed));
        }
        Ok(Begun::Queued)
    }

    /// Stop in each line of Running, in one chunk: each cue stack stops with its Fade out, the songs end as
    /// [`Self::stop_song`] ends them, and PERFORM goes off. It also ends the test of each output.
    fn stop_all(&mut self) -> Result<Begun, Refusal> {
        let stops = self.stops(|_| true);
        let stacks: BTreeSet<u16> = (stops.iter())
            .filter_map(|stop| self.live(stop.play())?.source.stack())
            .collect();
        let deeds: Vec<Deed> = (stacks.into_iter())
            .map(|stack| Deed::Off {
                stack,
                at_once: false,
            })
            .collect();
        let takes = deeds.iter().any(|deed| !self.taken(deed).is_empty());
        let ends = self.song_ends();
        let moves = !ends.is_empty();
        let tests = (self.project.kept_outputs()).map(|(output, ..)| EngineCommand::Test {
            output,
            change: None,
        });
        let more = tests.chain(self.dark());
        let mut commands = ended(&stops, ends);
        commands.extend(more.map(|command| (command, Brings::Nothing)));
        self.room(1 + usize::from(takes), 0)?;
        self.push_all(commands, &[])?;
        self.lit = Lit::default();
        for stop in stops {
            self.stopped(stop);
        }
        self.take_over(&deeds);
        for deed in deeds {
            self.note(What::Did(deed));
        }
        if moves {
            self.did(What::Moved);
        }
        Ok(Begun::Queued)
    }

    /// The fixtures of `lit` get the light of Find and Highlight, and no other one.
    fn light(&mut self, lit: Lit) -> Result<Begun, Refusal> {
        if lit.within(&self.patch) != lit {
            return Err(Refusal::NoSuchFixture);
        }
        let shines = lit.shines(&self.patch).into_iter();
        self.push_all(shines.map(|each| (each, Brings::Nothing)).collect(), &[])?;
        self.lit = lit;
        Ok(Begun::Queued)
    }

    /// The commands that end Find and Highlight. None while they are off.
    fn dark(&self) -> Vec<EngineCommand> {
        if self.lit.is_empty() {
            return Vec::new();
        }
        Lit::default().shines(&self.patch)
    }

    /// The fixtures of Find and Highlight.
    pub const fn lit(&self) -> &Lit {
        &self.lit
    }

    /// A press ends `play` as [`Self::end`] does.
    fn off(&mut self, play: PlayId, at_once: bool) -> Result<Begun, Refusal> {
        if let Some(stack) = self.live(play).and_then(|live| live.source.stack()) {
            self.room_to_take(1, &Deed::Off { stack, at_once })?;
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
    fn record_cue(
        &mut self,
        at: Option<(Option<(u32, engine_core::GridCell)>, Text)>,
    ) -> Result<Begun, Refusal> {
        let (cue, rows, released) = self.programmer_cue()?;
        // the cues that Record of the old window makes go on by themselves
        let next = at.as_ref().map_or(::show::Next::Hold, |_| ::show::Next::Go);
        let (place, name) = at.unzip();
        let values = self.recorded_values(&cue, rows, None);
        let (mut show, stack) =
            (self.show).with_stack((values, next), name.as_ref(), place.flatten(), &self.patch)?;
        if self.show.things().hand().is_some() {
            show = show.without_programmer();
        }
        let plan = show.plan(stack)?;
        // No play uses a new cue stack number: its cue stacks need no publish.
        let play = self.start(
            (Source::Stack(stack), show.stack(stack).priority),
            (When::Now, false, u8::MAX),
            plan,
            None,
            Some((&released, &show)),
            None,
        )?;
        self.show.set(Arc::new(show));
        self.recorded = Some(stack);
        self.started((stack, u8::MAX, [0; LEVELS]), None);
        self.did_record();
        Ok(Begun::Started { play })
    }

    /// How many buttons Fill the page puts on the page `page` now.
    pub fn fills(&self, page: u32) -> Result<usize, Refusal> {
        self.show.fills(page, &self.patch)
    }

    /// The name that Record gives a cue with the values of the programmer.
    pub fn record_name(&self) -> Result<String, Refusal> {
        let (light, rows, _) = self.programmer_cue()?;
        let values = self.recorded_values(&light, rows, None);
        Ok(rig::names::of_values(
            self.show.things(),
            &values,
            &self.patch,
        ))
    }

    /// What Record stores of the programmer with `light` and `rows`, and with no FX of the cue below. `before`:
    /// the cue before in the same cue stack.
    fn recorded_values(
        &self,
        light: &engine_core::Cue,
        rows: Vec<Row>,
        before: Option<&::show::Values>,
    ) -> ::show::Values {
        let values = ::show::Values {
            rows: rig::contents::recorded(light, rows, &self.patch),
            ..self.show.with_programmer_fx(Vec::new(), &self.patch)
        };
        self.show.with_fx_intensity(values, before, &self.patch)
    }

    /// The cue of the cue stack `stack` that comes before the cue `cue`, as it plays. With no `cue`: the last one.
    fn cue_before(&self, stack: u16, cue: Option<u32>) -> Option<&::show::Values> {
        let cues = self.show.shown_cues(stack);
        let before = cues.take_while(|(id, _)| Some(*id) != cue).last();
        before.map(|(_, cue)| &cue.values)
    }

    /// Record a cue into the cue stack `stack`: every value of the programmer becomes a new
    /// cue after its last cue, in real units (M5), and the programmer lets its values go
    /// (A 49). The cue stack does not start or stop: a play of it that runs takes the new
    /// cue at once.
    fn record_into(&mut self, stack: u16) -> Result<Begun, Refusal> {
        let (cue, rows, released) = self.programmer_cue()?;
        let edit = if let Some(empty) = self.only_empty_cue(stack) {
            Edit::Set {
                of: Ref::cue(empty).into(),
                to: self.values_in_place(empty, cue, rows)?,
            }
        } else {
            let values = self.recorded_values(&cue, rows, self.cue_before(stack, None));
            commands::new_cue(Fields::one("stack", stack)?.and("values", values)?)
        };
        let (show, _) = (self.show).changed(&[edit], &self.patch)?;
        let show = self.with_cue_only(show, &self.patch)?;
        let begun = self.store(show.without_programmer(), &released, Vec::new())?;
        self.did_record();
        Ok(begun)
    }

    /// The cue that Record fills in place of a new one: the only cue of the cue stack `stack`, when it is
    /// empty. Else the first Go would show nothing.
    fn only_empty_cue(&self, stack: u16) -> Option<u32> {
        let mut cues = self.show.shown_cues(stack);
        let (id, cue) = cues.next()?;
        let is_empty =
            cue.values.rows.is_empty() && cue.values.fx.is_empty() && cue.contains.is_empty();
        (is_empty && cues.next().is_none()).then_some(id)
    }

    /// [`Command::RecordAndGo`]: the show, the cue that shows and the release of the programmer are 1 change.
    fn record_and_go(
        &mut self,
        stack: u16,
        cue: Option<u32>,
        name: &Text,
    ) -> Result<Begun, Refusal> {
        let (light, rows, released) = self.programmer_cue()?;
        let play = self.runs(stack);
        let cue = cue.or_else(|| self.only_empty_cue(stack));
        let edit = if let Some(cue) = cue {
            let mut to = self.values_in_place(cue, light, rows)?;
            // the name that he typed, on the empty cue that Record fills
            if name.trimmed() != Text::default() {
                to = to.and("name", name)?.and("auto_name", false)?;
            }
            Edit::Set {
                of: Ref::cue(cue).into(),
                to,
            }
        } else {
            let shown = play
                .and_then(|play| self.live(play))
                .map(|live| live.current.plan.cue_of_step(live.rows[0]));
            let last = self.show.shown_cues(stack).last();
            // the cue that shows, when it is not the last one: the new cue goes on from it
            let base = shown
                .and_then(|at| self.show.shown_cues(stack).nth(at.into()))
                .filter(|(id, _)| last.is_none_or(|(last, _)| last != *id));
            let (values, contains) = match (base, last) {
                (Some((_, base)), Some((_, last))) => self.as_after(base, last, &light, rows),
                _ => {
                    let before =
                        base.map_or(self.cue_before(stack, None), |(_, cue)| Some(&cue.values));
                    (self.recorded_values(&light, rows, before), Vec::new())
                }
            };
            let cue = Fields::one("stack", stack)?.and("name", name)?;
            let cue = cue.and("auto_name", name.trimmed() == Text::default())?;
            let cue = cue.and("contains", contains)?;
            commands::new_cue(cue.and("values", values)?)
        };
        let (show, made) = (self.show).changed(&[edit], &self.patch)?;
        let show = self.with_cue_only(show, &self.patch)?;
        let cue = cue.or_else(|| made.first().map(|made| made.id));
        let at = place_of(&show, stack, cue.ok_or(Refusal::NoSuchStack)?)?;
        let begun = if let Some(play) = play {
            let go = Some((play, at));
            self.store_and_go(show.without_programmer(), &released, Vec::new(), go)?
        } else {
            let plan = show.plan(stack)?;
            let of = (Source::Stack(stack), show.stack(stack).priority);
            // its other plays take their new plans first: the light of this cue stack comes with its start,
            // and the programmer keeps its values and its FX until then
            let next = show.without_programmer();
            self.store(show, &Released::default(), Vec::new())?;
            let cues = first_row(plan.step_of_cue(at));
            let timing = (When::Now, true, u8::MAX);
            let play = self.start_at(
                (of.0, of.1, cues),
                timing,
                plan,
                None,
                Some((&released, &next)),
                None,
            )?;
            self.show.set(Arc::new(next));
            self.started_with(stack, at, Some(Duration::ZERO));
            Begun::Started { play }
        };
        self.did_record();
        Ok(begun)
    }

    /// What a new cue after the cue `last` stores, so that it shows the values of the programmer over those of the
    /// cue `base`: its values, and the cue stacks in it.
    fn as_after(
        &self,
        base: &::show::Cue,
        last: &::show::Cue,
        light: &engine_core::Cue,
        rows: Vec<Row>,
    ) -> (::show::Values, Vec<::show::Contained>) {
        let mut values = self.recorded_values(light, rows, Some(&base.values));
        values.fx = self
            .show
            .with_programmer_fx(base.values.fx.clone(), &self.patch)
            .fx;
        let changes = self
            .show
            .changes((&last.values, &base.values), &values, &self.patch);
        values.rows.extend(changes);
        let gone = (last.contains.iter())
            .filter(|last| !base.contains.iter().any(|each| each.stack == last.stack));
        let gone = gone.map(|last| ::show::Contained {
            release: true,
            ..*last
        });
        (values, base.contains.iter().copied().chain(gone).collect())
    }

    /// The fields of the cue `cue` with these values of the programmer in place of its own.
    fn values_in_place(
        &self,
        cue: u32,
        light: engine_core::Cue,
        rows: Vec<Row>,
    ) -> Result<Fields, Refusal> {
        let stack = self.show.things().cue(cue).ok_or(Refusal::NotInShow)?.stack;
        let values = self.recorded_values(&light, rows, self.cue_before(stack, Some(cue)));
        // the programmer holds no release: what the cue releases stays released
        let values = cue_stacks::releasing(self.show.things(), cue, &self.patch, values);
        Fields::one("values", values)
    }

    /// [`Command::UpdateEditedCue`]: the cue and the release of the programmer are 1 change. The cue keeps
    /// the cue stacks that it contains.
    fn update_edited_cue(&mut self, cue: u32) -> Result<Begun, Refusal> {
        let (light, rows, released) = self.programmer_cue()?;
        let edit = Edit::Set {
            of: Ref::cue(cue).into(),
            to: self.values_in_place(cue, light, rows)?,
        };
        let (show, _) = (self.show).changed(&[edit], &self.patch)?;
        let show = self.with_cue_only(show, &self.patch)?;
        let begun = self.store(show.without_programmer(), &released, Vec::new())?;
        self.did_record();
        Ok(begun)
    }

    /// The programmer has `row`, and each light holds its value of it.
    fn hold_row(&mut self, row: Row) -> Result<Begun, Refusal> {
        let light = (self.show.lowered(vec![row.clone()], &self.patch)).cue(&self.patch)?;
        let mut held = self.patch.held_of(&light)?;
        let raw = self.raw_of(&light)?;
        if held.is_empty() && raw.is_empty() {
            let of_group = self.show.group_values(&row, &self.patch);
            if of_group.is_empty() {
                return Err(Refusal::EmptyGroup);
            }
            held.extend(of_group.into_iter().map(PatchEffect::GroupValue));
        }
        let show = (self.show).with_programmer(self.show.with_row(row, &self.patch));
        let show = self.with_new_colour(&show, &held).unwrap_or(show);
        let mut taken = self.values_of(&held);
        taken.extend(self.light_dark(&mut held, &[]));
        self.last_hand(&mut held, None);
        self.keep_fx_light(&mut held);
        held.extend(raw);
        let begun = self.publish(held, Some(&show), None, &[])?;
        self.show.set(Arc::new(show));
        for deed in taken {
            self.did(What::Did(deed));
        }
        Ok(begun)
    }

    /// The changes that hold the channel values of `cue`.
    fn raw_of(&self, cue: &engine_core::Cue) -> Result<Vec<PatchEffect>, Refusal> {
        let bytes = self.patch.bind_channels(cue)?;
        let bytes = grabs::holds_of(bytes.into_iter().map(|(at, value)| (at as usize, value)));
        let raw = bytes.into_iter().map(EngineCommand::Raw);
        Ok(raw.map(PatchEffect::Send).collect())
    }

    /// The rows of the programmer whose values the lights still hold, each with its values. A
    /// newer value on 1 light, a release or Undo makes a row of no use.
    fn held_rows(&self) -> Vec<(Row, rig::Lowered)> {
        let own = self.show.things().hand();
        let rows = own.into_iter().flat_map(|own| &own.rows);
        if own.is_none_or(|own| own.rows.is_empty()) {
            return Vec::new();
        }
        let mut held: BTreeMap<u32, Light> = BTreeMap::new();
        for (run, light, _) in self.grabs.held_runs() {
            held.extend(grabs::lights(&[run]).map(|at| (at, light)));
        }
        // what all rows give together: a row of a group also holds when a smaller place in it has its own value
        let all = self.show.lowered(
            own.map_or_else(Vec::new, |own| own.rows.clone()),
            &self.patch,
        );
        let given: BTreeMap<u32, Light> = (all.all.iter())
            .map(|(at, light)| (at.index(), *light))
            .collect();
        let holds = |of: &rig::Lowered| {
            let lights = of.all.iter().all(|(at, light)| {
                let own = held.get(&at.index());
                let given = given.get(&at.index()).unwrap_or(light);
                (Property::ALL.into_iter().filter(|of| light.has(*of)))
                    .all(|of| own.is_some_and(|own| own.with(of, given) == *own))
            });
            let mut raw = of.raw.iter();
            lights && raw.all(|(at, value)| self.held_channel(*at as usize) == Some(*value))
        };
        rows.map(|row| {
            let values = self.show.lowered(vec![row.clone()], &self.patch);
            (row.clone(), values)
        })
        .filter(|(row, of)| {
            if of.all.is_empty() && of.raw.is_empty() {
                self.is_held_by(row, self.grabs.group_values())
            } else {
                holds(of)
            }
        })
        .collect()
    }

    /// Whether a group with no light for `row` holds it with `values`.
    fn is_held_by(&self, row: &Row, values: &[GroupValue]) -> bool {
        let own = self.show.group_values(row, &self.patch);
        !own.is_empty() && own.iter().all(|own| values.contains(own))
    }

    /// `values` without those that `rows` give.
    fn without_groups(&self, values: &[GroupValue], rows: &[Row]) -> Vec<GroupValue> {
        let gives = |row| self.show.group_values(row, &self.patch);
        let given: Vec<GroupValue> = rows.iter().flat_map(gives).collect();
        let left = values.iter().filter(|own| !given.contains(own));
        left.copied().collect()
    }

    /// [`Command::EditCue`]: from the values of now to those of the cue, as Undo goes from one to the other.
    fn edit_cue(&mut self, cue: u32) -> Result<Begun, Refusal> {
        // the stage shows all that the cue shows, also what it has from earlier cues: the cue stack goes to it
        let stack = self.show.things().cue(cue).ok_or(Refusal::NotInShow)?.stack;
        self.go_to(stack, cue)?;
        let of = self.show.things().cue(cue).ok_or(Refusal::NotInShow)?;
        // its own values only: what it has from earlier cues stays with them (tracking)
        let light = self.show.lowered(of.values.rows.clone(), &self.patch);
        let light = light.cue(&self.patch)?;
        let mut held = self.patch.held_of(&light)?;
        held.extend(self.raw_of(&light)?);
        let of_groups = of.values.rows.iter().filter(|row| {
            let own = self.show.lowered(vec![(*row).clone()], &self.patch);
            own.all.is_empty() && own.raw.is_empty()
        });
        let of_groups = of_groups.flat_map(|row| self.show.group_values(row, &self.patch));
        held.extend(of_groups.map(PatchEffect::GroupValue));
        let show = self.show.with_programmer(of.values.clone());
        let back = self.values_back(&[held, self.held_values()]);
        self.take_own(show)?;
        self.take_values_back(back)?;
        Ok(Begun::Queued)
    }

    /// [`Command::GoToCue`].
    fn go_to(&mut self, stack: u16, cue: u32) -> Result<Begun, Refusal> {
        let at = place_of(&self.show, stack, cue)?;
        let Some(play) = self.runs(stack) else {
            let priority = self.show.stack(stack).priority;
            let plan = self.show.plan(stack)?;
            let cues = first_row(plan.step_of_cue(at));
            let of = (Source::Stack(stack), priority, cues);
            let play = self.start_at(of, (When::Now, false, u8::MAX), plan, None, None, None)?;
            self.started_with(stack, at, None);
            return Ok(Begun::Started { play });
        };
        self.room_to_take(1, &Deed::GoTo { stack, cue })?;
        let goes = EngineCommand::GoTo {
            play,
            cue: at,
            at_once: false,
        };
        self.push(goes, Brings::Nothing)?;
        self.went_to(play, at);
        Ok(Begun::Queued)
    }

    /// The cue stack `stack` started with the cue at the place `at`, as [`Self::started`].
    fn started_with(&mut self, stack: u16, at: u16, full: Option<Duration>) {
        self.started((stack, u8::MAX, [0; LEVELS]), full);
        if let Some(deed) = self.goes_to(stack, at) {
            // the start took the cue stack from the take
            self.note(What::Did(deed));
        }
    }

    /// Go to the cue at the place `at` of the cue stack `stack`, as a take keeps it.
    fn goes_to(&self, stack: u16, at: u16) -> Option<Deed> {
        let (cue, _) = self.show.things().cues(stack).nth(at.into())?;
        Some(Deed::GoTo { stack, cue })
    }

    /// `play` shows the cue at the place `at` of its cue stack from the last command on.
    fn went_to(&mut self, play: PlayId, at: u16) {
        let sent = self.commands.sent();
        let Some(Some(live)) = Arc::make_mut(&mut self.plays).get_mut(play.slot()) else {
            return;
        };
        live.rows = first_row(live.current.plan.step_of_cue(at));
        live.rows_sent = sent;
        let stack = live.source.stack();
        if let Some(deed) = stack.and_then(|stack| self.goes_to(stack, at)) {
            self.did(What::Did(deed));
        }
    }

    /// The hand let its values go, because Record took them.
    fn did_record(&mut self) {
        self.grabs.let_go_group(None, None);
        self.did(What::Did(NOTHING_HELD));
    }

    /// The show `show`, which have the values `released` of the programmer, and the programmer lets
    /// these values go in the same change, with `effects`.
    fn store(
        &mut self,
        show: Show,
        released: &Released,
        effects: Vec<PatchEffect>,
    ) -> Result<Begun, Refusal> {
        self.store_and_go(show, released, effects, None)
    }

    /// As [`Self::store`]. In the same change the play of `go` shows the cue at this place of its cue stack
    /// at once.
    fn store_and_go(
        &mut self,
        show: Show,
        released: &Released,
        mut effects: Vec<PatchEffect>,
        go: Option<(PlayId, u16)>,
    ) -> Result<Begun, Refusal> {
        effects.extend(
            (released.raw.iter()).map(|change| PatchEffect::Send(EngineCommand::Raw(*change))),
        );
        let begun = self.publish_and_go(effects, Some(&show), None, &released.runs, go)?;
        self.show.set(Arc::new(show));
        if let Some((play, at)) = go {
            self.went_to(play, at);
        }
        Ok(begun)
    }

    /// Makes each of `stores` on top of `edit`, in their order, as one change: all of them, or none.
    /// The programmer keeps its values, so the output does not change until it lets them go
    /// (UPDATE-CUE). Each running cue stack that refers to a palette takes its new positions (Q21).
    fn store_all(&mut self, mut edit: Chunk, stores: Vec<Store>) -> Result<Begun, Refusal> {
        let of_cues = (stores.iter()).any(|store| !matches!(store, Store::PositionPalette { .. }));
        for store in stores {
            let patch = edit.patch.as_ref().unwrap_or(&self.patch);
            let show = edit.show.as_ref().unwrap_or(&self.show);
            let mut rows = Vec::new();
            // the grabs are on the patch of now, so it gives their values
            let (cue, held) = match store {
                Store::UpdateCue {
                    cue,
                    property,
                    runs,
                    group,
                } => {
                    let parts = self.patch.colour_parts();
                    let held = self.grabs.held_property(property, &runs, parts);
                    let is_part = |own| matches!(own, Property::Control(part) if parts.has(part));
                    let mut values = self.grabs.group_values().to_vec();
                    values.retain(|of| {
                        let own = of.value.property();
                        let named = own == property || property == Property::Colour && is_part(own);
                        Some(of.group) == group && named
                    });
                    // a spread goes into the cue as a spread
                    let of_runs: BTreeSet<u32> = grabs::lights(&runs).collect();
                    let spreads = self.held_rows().into_iter();
                    let spreads: Vec<_> = spreads
                        .filter(|(row, of)| {
                            if of.all.is_empty() && of.raw.is_empty() {
                                return self.is_held_by(row, &values);
                            }
                            of.raw.is_empty()
                                && of.all.iter().all(|(at, light)| {
                                    let mut has = Property::ALL.into_iter();
                                    of_runs.contains(&at.index())
                                        && has.all(|own| own == property || !light.has(own))
                                })
                        })
                        .collect();
                    let held = without_rows(held, &spreads);
                    rows = spreads.into_iter().map(|(row, ..)| row).collect();
                    let values = self.without_groups(&values, &rows);
                    (cue, self.patch.cue(&held, &[], &values)?)
                }
                Store::UpdateCueChannels { cue, sets } => {
                    let named = |at: usize| {
                        sets.iter().any(|(universe, set)| {
                            usize::from(*universe) == at / ADDRESSES && set.has(at % ADDRESSES)
                        })
                    };
                    let channels = (self.patch)
                        .cue_channels(|at| named(at).then(|| self.held_channel(at)).flatten());
                    let held = (self.patch.cue(&[], &[], &[])?).with_channels(channels);
                    (cue, held)
                }
                Store::UpdateCueFx { cue, keys } => {
                    let own = self.show.things().hand().cloned().unwrap_or_default();
                    let fx: Vec<_> = (own.fx.into_iter())
                        .filter(|row| keys.contains(&row.key))
                        .collect();
                    if fx.is_empty() {
                        return Err(Refusal::EmptyProgrammer);
                    }
                    let was = show.things().cue(cue.id).ok_or(Refusal::NotInShow)?;
                    let of_these = self.show.with_programmer(::show::Values {
                        rows: Vec::new(),
                        fx,
                    });
                    let values = ::show::Values {
                        rows: was.values.rows.clone(),
                        ..of_these.with_programmer_fx(was.values.fx.clone(), patch)
                    };
                    let update = Edit::Set {
                        of: cue.into(),
                        to: Fields::one("values", values)?,
                    };
                    edit.show = Some(show.changed(&[update], patch)?.0);
                    continue;
                }
                Store::PositionPalette {
                    name,
                    runs,
                    group,
                    look,
                } => {
                    let heads = self.grabs.held_positions(&runs);
                    let held = self.grabs.held_groups().into_iter();
                    let mut held = held.filter(|(of, _)| Some(*of) == group);
                    let other = held.find_map(|(_, held)| held.position);
                    if heads.is_empty() && other.is_none() {
                        return Err(Refusal::EmptyProgrammer);
                    }
                    // the operator can have turned the heads after he aimed them
                    let look =
                        look.filter(|look| patch.looking(&heads, *look, show.venue()) == heads);
                    patch.is_new_position(name.as_str(), &heads, other, look)?;
                    let patch = patch.with_position_palette(name.as_str(), heads, other, look);
                    let patch = patch.looking_again(show.venue()).unwrap_or(patch);
                    edit.show = Some(show.rebind(&patch)?);
                    edit.patch = Some(Arc::new(patch));
                    continue;
                }
            };
            let is_empty = held.as_slice().is_empty() && held.channels().is_empty();
            if is_empty && held.groups().is_empty() && rows.is_empty() {
                return Err(Refusal::EmptyProgrammer);
            }
            let was = show.things().cue(cue.id).ok_or(Refusal::NotInShow)?;
            let rows = show.over(Some(was), (&held, rows), patch);
            let values = ::show::Values {
                rows,
                fx: was.values.fx.clone(),
            };
            let update = Edit::Set {
                of: cue.into(),
                to: Fields::one("values", values)?,
            };
            edit.show = Some(show.changed(&[update], patch)?.0);
        }
        // 1 time for all stores: a cue that 1 of them changed keeps what it stores
        if of_cues && let Some(next) = edit.show.take() {
            let patch = edit.patch.as_deref().unwrap_or(&self.patch);
            edit.show = Some(self.with_cue_only(next, patch)?);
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
    /// (PROGRAMMER-CHANNELS). `EmptyProgrammer` when the cue has no light and no channel.
    fn programmer_cue(&self) -> Result<(engine_core::Cue, Vec<Row>, Released), Refusal> {
        let held = self.grabs.held_runs();
        let runs: Vec<LightRun> = held.iter().map(|(run, _, _)| *run).collect();
        let spreads = self.held_rows();
        let of_rows: BTreeSet<u32> = (spreads.iter())
            .flat_map(|(_, of)| of.raw.iter().map(|(at, _)| *at))
            .collect();
        let raw = self.patch.cue_channels(|at| {
            let is_free = u32::try_from(at).is_ok_and(|at| !of_rows.contains(&at));
            self.held_channel(at).filter(|_| is_free)
        });
        let of_channels: Vec<LightRun> = (raw.iter())
            .map(|held| held.fixture)
            .filter_map(|fixture| self.patch.member(Member::Fixture { fixture }).ok())
            .collect();
        let ends = |run: LightRun| {
            let first = run.first().index();
            (first, first + run.count())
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
        let mut rows = Vec::new();
        let (values, channels) = match self.commands.desk().record_option {
            RecordOption::ChangedAttributes => {
                let held = without_rows(held, &spreads);
                rows = spreads.into_iter().map(|(row, ..)| row).collect();
                (held, raw)
            }
            RecordOption::TouchedFixtures => shown(&touched),
            RecordOption::FullOutput => shown(&|_| true),
        };
        let groups = self.without_groups(self.grabs.group_values(), &rows);
        let has_fx = self.show.has_programmer_fx();
        let is_empty = values.is_empty() && channels.is_empty() && groups.is_empty();
        if is_empty && rows.is_empty() && !has_fx {
            return Err(Refusal::EmptyProgrammer);
        }
        let cue = (self
            .patch
            .cue(&values, &self.grabs.group_holds(), &groups)?)
        .with_channels(channels);
        let bound = self.patch.bind_channels(&cue)?;
        let bound = bound.iter().map(|(at, _)| *at);
        // the channels of the rows too: the programmer lets go of all that the cue takes
        let bound = bound.chain(of_rows).map(|at| at as usize);
        let raw = grabs::leave(&self.commands.desk().raw, bound, Duration::ZERO);
        Ok((cue, rows, Released { runs, raw }))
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
        let deed = Deed::Release {
            target: target.clone(),
            property,
        };
        if !held.is_empty() {
            self.room_to_take(1, &deed)?;
        }
        let patch = Arc::clone(&self.patch);
        // with no Fade also a value that is in the fade of an earlier release ends
        let cut = (fade.is_zero() && !runs.is_empty())
            .then(|| Grabs::cut(property, runs, &patch))
            .flatten();
        self.let_go_grabs(raw, cut, |grabs| {
            grabs.let_go(property, &held, &patch, fade)
        })?;
        let of_group = match target {
            None => self.grabs.let_go_group(None, property),
            Some(Target::Group { group }) => self.grabs.let_go_group(Some(group), property),
            Some(_) => false,
        };
        if !held.is_empty() || of_group {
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
        grabs::leave(&self.commands.desk().raw, channels, fade)
    }

    /// Makes the memory and the threads for the FX of the plays that start or change with `plans`, beside
    /// those of the plays that run.
    fn reserve_fx<'a>(&mut self, plans: impl IntoIterator<Item = &'a Plan>) {
        let runs = (self.plays.iter().flatten()).map(|live| live.current.plan.fx_most());
        let count: usize = runs.sum();
        let more: usize = plans.into_iter().map(Plan::fx_most).sum();
        self.show
            .reserve(count + more + self.show.programmer_layers());
    }

    /// Sends `press`, a Go or a Back, to `play`. Refused, the active cue stays.
    fn press_row(&mut self, play: PlayId, press: EngineCommand) -> Result<(), Refusal> {
        let Some(live) = self.live(play) else {
            return Ok(());
        };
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
        if let Some(deed) = &deed {
            self.room_to_take(1, deed)?;
        }
        self.push(press, Brings::Nothing)?;
        let sent = self.commands.sent();
        if let Some(Some(live)) = Arc::make_mut(&mut self.plays).get_mut(play.slot()) {
            let rows = if let EngineCommand::Go(press) = press {
                rows_after_go(live.rows, press.step())
            } else if let EngineCommand::Back(press) = press {
                rows_after_back(live.rows, press.step())
            } else {
                None
            };
            (live.rows, live.rows_sent) = (rows.unwrap_or(live.rows), sent);
        }
        if let Some(deed) = deed {
            self.did(What::Did(deed));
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
        let fade_out = (live.source.stack()).map_or(Duration::ZERO, |stack| {
            self.show.stack(stack).fade_out.duration()
        });
        (live.state).stop(live.play, self.show.rules(), fade_out)
    }

    /// What stops each other cue stack of the solo group of `stack` that runs (A 48).
    fn solo_stops(&self, stack: u16) -> Vec<Stop> {
        let Some(group) = self.show.stack(stack).solo_group else {
            return Vec::new();
        };
        self.plays
            .iter()
            .flatten()
            .filter(|live| {
                live.source.stack().is_some_and(|other| {
                    other != stack && self.show.stack(other).solo_group == Some(group)
                })
            })
            .filter_map(|live| self.stop_of(live))
            .collect()
    }

    /// The front keeps up with `stop` of [`Self::stop_of`], which the queue took.
    fn stopped(&mut self, stop: Stop) {
        let Some(Some(live)) = Arc::make_mut(&mut self.plays).get_mut(stop.play().slot()) else {
            return;
        };
        match stop.way() {
            StopWay::FadeOut(_) => live.sends(PlayEvent::FadeOut(())),
            StopWay::Keep => {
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
        if let Some(live) = Arc::make_mut(&mut self.plays).get_mut(play.slot()) {
            *live = None;
        }
    }

    /// Reconcile ended and frozen versions before checking the next admission.
    fn reap(&mut self) {
        let applied = self.shared.applied.load(Ordering::Acquire);
        self.grabs.passed(applied);
        // the tick says something new only at the end of a wake
        let wakes = self.shared.told.load(Ordering::Acquire);
        if std::mem::replace(&mut self.reaped, wakes) == wakes {
            return;
        }
        for (at, slot) in Arc::make_mut(&mut self.plays).iter_mut().enumerate() {
            let (Some(live), Some(shared)) = (&mut *slot, self.shared.plays.get(at)) else {
                continue;
            };
            let SharedPlay {
                ended,
                kept,
                fading,
                launched,
                cues,
                covered: _,
            } = shared;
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
            if live.rows_sent <= applied {
                live.rows = cues.each_ref().map(|cue| cue.load(Ordering::Acquire));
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

    /// Release all: while PERFORM is on, the shows of the songs go on.
    fn released_all(&mut self) {
        self.steps.all_stopped();
        if self.commands.desk().perform {
            self.forget(|live| live.source.song().is_none());
        } else {
            self.forget(|_| true);
            self.behind.clear();
        }
        self.grabs.clear();
        self.grabs.sent(self.commands.sent(), None);
    }

    fn forget(&mut self, ends: impl Fn(&Live) -> bool) {
        for slot in Arc::make_mut(&mut self.plays) {
            if slot.as_ref().is_some_and(&ends) {
                *slot = None;
                self.retired += 1;
            }
        }
        self.free.unpark();
    }

    /// Whether the queue has room for any press. When not, it has room again after the next frames.
    pub fn has_room(&self) -> bool {
        self.room(QUEUE / 8, QUEUE / 8).is_ok()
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
                    > capacity::returns(self.commands.plays()) as u64
        {
            self.free.unpark();
            return Err(Refusal::QueueFull);
        }
        Ok(())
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

    /// What gives the output thread the FX of the programmer of `show` on `patch`. Each chunk that takes
    /// `show` has it, or the output thread runs FX that the programmer has no more. `None` when there are
    /// no FX before and after it. [`Sender::light_dark`] gave the dark lights their intensity.
    fn fx_of(&self, show: &Show, patch: &Patch) -> Option<(EngineCommand, Brings)> {
        (self.show.has_programmer_fx() || show.has_programmer_fx()).then(|| {
            let fx = show.programmer_fx(patch, |_| true).map(Arc::new);
            (EngineCommand::ProgrammerFx, Brings::ProgrammerFx(fx))
        })
    }

    /// Publish every effect of one edit in one FIFO chunk. Starts admitted since
    /// prepare participate. Each replacement reserves a return even if the play
    /// naturally ends or keeps its older version before the chunk is applied. The
    /// programmer lets go of `released` in the same chunk, as Record does (M12): their
    /// holds are booked already, so they add no work to the check.
    fn publish(
        &mut self,
        effects: Vec<PatchEffect>,
        show: Option<&Show>,
        patch: Option<&Patch>,
        released: &[LightRun],
    ) -> Result<Begun, Refusal> {
        self.publish_and_go(effects, show, patch, released, None)
    }

    /// As [`Self::publish`]. After the new plans the play of `go` shows the cue at this place of its cue
    /// stack at once.
    fn publish_and_go(
        &mut self,
        mut effects: Vec<PatchEffect>,
        show: Option<&Show>,
        patch: Option<&Patch>,
        released: &[LightRun],
        go: Option<(PlayId, u16)>,
    ) -> Result<Begun, Refusal> {
        // an FX that goes takes its intensity with it in the same frame
        if show.is_some() || patch.is_some() {
            let gone = self.without_fx_light(
                show.unwrap_or(&self.show),
                patch.unwrap_or(self.patch.as_ref()),
            );
            effects.splice(0..0, gone);
        }
        let news = patch.map(|patch| self.grabs.news(&self.patch, patch));
        let news = news.unwrap_or_default();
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
        // the FX of the programmer follow the patch, the stored FX and the intensities of the programmer
        let fx = self.fx_of(
            show.unwrap_or(&self.show),
            patch.unwrap_or(self.patch.as_ref()),
        );
        let before = effects.iter().map(commands_of).sum::<usize>()
            + usize::from(grabbing)
            + usize::from(fx.is_some());
        let mut changed = Vec::new();
        if let Some(show) = show {
            for live in self.plays.iter().flatten() {
                if let Some(plan) = live.new_plan(show, self.songs()) {
                    changed.push(Version {
                        play: live.play,
                        sent: self.commands.sent() + before as u64 + changed.len() as u64 + 1,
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
        let count = before + changed.len() + usize::from(go.is_some());
        self.room(1, returns)?;
        self.reserve_fx(changed.iter().map(|version| &*version.plan));
        let room = self.commands.place(&self.shared)?;
        let mut queued = Vec::with_capacity(count);
        let mut begun = Begun::Queued;
        let mut sets = Vec::new();
        let named = patch;
        let patch = patch.unwrap_or(self.patch.as_ref());
        for effect in effects {
            match effect {
                PatchEffect::Patched { fixture } => begun = Begun::Patched { fixture },
                PatchEffect::Copied(_) => {}
                PatchEffect::Fields(table) => {
                    let was = self.patch.targets();
                    let rooms = if table.targets().moved_from(was).next().is_some() {
                        (Arc::make_mut(&mut self.plays).iter_mut().flatten())
                            .map(|live| {
                                // a new plan has the channel values on the new channels
                                let new = changed.iter().find(|new| new.play == live.play);
                                let plan =
                                    Arc::clone(new.map_or(&live.current.plan, |new| &new.plan));
                                let more = live.room_for(&plan, patch);
                                (
                                    live.play,
                                    more.unwrap_or_else(|| AtPress::new(&live.pages, live.parts)),
                                )
                            })
                            .collect()
                    } else {
                        Box::default()
                    };
                    queued.push((EngineCommand::Fields, Brings::Fields(table, rooms)));
                }
                PatchEffect::GroupMasters(levels) => queued.push((
                    EngineCommand::GroupMasters,
                    Brings::GroupMasters(levels.into()),
                )),
                PatchEffect::Send(command) => queued.push((command, Brings::Nothing)),
                PatchEffect::Gone { lights } => {
                    sets.extend(self.grabs.let_go(None, &[lights], patch, Duration::ZERO));
                }
                PatchEffect::Rebind { lights } => {
                    sets.extend(self.grabs.rebind(&[lights], patch));
                }
                PatchEffect::GroupValue(value) => self.grabs.hold_group(value, patch),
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
                    by_fx,
                } => {
                    let grab = GrabId {
                        generation: self.grabbed.wrapping_add(1),
                    };
                    self.grabbed = grab.generation;
                    let held = grabs::Held {
                        value,
                        palette,
                        group,
                        by_fx,
                        runs,
                    };
                    sets.extend(self.grabs.hold(held, fade, patch));
                    begun = Begun::Grabbed { grab };
                }
            }
        }
        if let Some(patch) = named {
            sets.extend(self.grabs.follow(&self.patch, patch, news));
        }
        sets.extend(self.grabs.let_go(None, released, patch, Duration::ZERO));
        // one command for every grab change of the edit
        let sets: Option<Changes> = grabbing.then(|| sets.into());
        if let Some(sets) = &sets {
            queued.push((EngineCommand::Grabs, Brings::Grabs(Arc::clone(sets))));
        }
        queued.extend(fx);
        if !changed.is_empty() {
            let plays = Arc::make_mut(&mut self.plays);
            queued.extend(changed.iter().map(|v| {
                let plan = EngineCommand::Plan { play: v.play };
                let live = plays.get_mut(v.play.slot()).and_then(Option::as_mut);
                let room = live.and_then(|live| live.room_for(&v.plan, patch));
                (plan, Brings::Plan(v.clone(), room))
            }));
        }
        queued.extend(go.map(|(play, cue)| {
            let at_once = true;
            (EngineCommand::GoTo { play, cue, at_once }, Brings::Nothing)
        }));
        room.send(queued, self.clock.now(), self.arrival);
        if grabbing {
            self.grabs.sent(self.commands.sent(), sets);
        }
        self.retired += returns as u64;
        for version in changed {
            if let Some(Some(live)) = Arc::make_mut(&mut self.plays).get_mut(version.play.slot()) {
                if live.current.plan.ends() {
                    Arc::make_mut(live.earlier.get_or_insert_with(Default::default))
                        .push(live.current.clone());
                }
                let shows = ActiveCues {
                    cues: live.rows,
                    ..ActiveCues::default()
                };
                let (shows, _) = (live.current.plan).active_after(&version.plan, shows, None);
                (live.rows, live.rows_sent) = (shows.cues, version.sent);
                live.current = version;
            }
        }
        if returns != 0 {
            self.free.unpark();
        }
        Ok(begun)
    }

    /// Queues the changes `raw` of the raw holds, `cut`, and the grab changes that `make` makes in the
    /// book, in one chunk. The book keeps every box until the tick applied them. Nothing changes when
    /// there is no room.
    fn let_go_grabs(
        &mut self,
        raw: Vec<RawChange>,
        cut: Option<GrabSet>,
        make: impl FnOnce(&mut Grabs) -> Vec<GrabSet>,
    ) -> Result<(), Refusal> {
        let fx = self.fx_of(&self.show, &self.patch);
        let room = self.commands.place(&self.shared)?;
        let sets: Changes = cut.into_iter().chain(make(&mut self.grabs)).collect();
        let grabs = (EngineCommand::Grabs, Brings::Grabs(Arc::clone(&sets)));
        let commands = (raw.into_iter().map(raw_command)).chain([grabs]).chain(fx);
        room.send(commands.collect(), self.clock.now(), self.arrival);
        self.grabs.sent(self.commands.sent(), Some(sets));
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
            if let Ok((project, _)) = self
                .project
                .clone()
                .update(ProjectEvent::OpenFailed { output })
            {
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
            rate,
            opened,
            old,
            ..
        } = opened;
        let (open, reserved, lane) = lease.finish();
        let lane = opened.and_then(|()| lane.ok_or(OpenFailure::Unavailable));
        if reserved {
            self.commands.end_reserve();
        }
        if !self.shared.life.get().sends() {
            if let Ok(lane) = lane {
                free_elsewhere(Brings::Device(lane));
            }
            self.project = self
                .project
                .clone()
                .update(ProjectEvent::OpenFailed { output })?
                .0;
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
        let command = EngineCommand::Attach { output, rate };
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
            ProjectEvent::Opened { output, kind }
        } else {
            if let Some(old) = previous {
                old.cutover().apply(CutoverEvent::Refuse);
            }
            ProjectEvent::OpenFailed { output }
        };
        self.project = self.project.clone().update(event)?.0;
        // A switch that got no room or waited too long begins again at once.
        if let Err(Refusal::CannotOpen { why }) = sent
            && why != OpenFailure::Unavailable
        {
            self.not_open.push((output, kind));
        }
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

    /// Attaches a test device which takes every channel of its universes. Tests only:
    /// the product opens every device from the project (`publish_output`).
    #[cfg(any(test, feature = "test-support"))]
    pub fn attach(
        &mut self,
        output: OutputNumber,
        device: Box<dyn Device>,
        universes: UniverseSet,
        rate: Rate,
    ) -> Result<(), Refusal> {
        self.check_handoff(output)?;
        let route = Route::new(
            universes.clone().check(self.universes)?,
            outputs::Limits::RAW,
        );
        let (project, _) = (self.project)
            .clone()
            .update(ProjectEvent::Attached { output, universes })?;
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
        if let Err(reason) = self.push(EngineCommand::Attach { output, rate }, brings) {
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
        self.project = project;
        Ok(())
    }
    /// The project with each route as of its last visible switch.
    pub fn project(&self) -> Project {
        let mut project = self.project.clone();
        for (prior, lane) in self.previous_outputs.iter().zip(&self.lanes) {
            if let Some(old) = prior
                && lane.as_ref().is_some_and(lane::Control::waits_to_serve)
            {
                project = old.restore(project);
            }
        }
        project
    }

    /// Capture the descriptors that can be visible in a snapshot of this revision.
    pub fn project_for_snapshot(&self) -> ProjectView {
        ProjectView {
            project: self.project.clone(),
            previous: self.previous_outputs.clone(),
        }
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

    /// Whether the switch "Cue only" is on.
    pub fn cue_only(&self) -> bool {
        self.cue_only
    }

    /// `next`, the show after a change of cues, with the rule of Cue only when the switch is on.
    fn with_cue_only(&self, next: Show, patch: &Patch) -> Result<Show, Refusal> {
        if self.cue_only {
            kept(&self.show, next, patch)
        } else {
            Ok(next)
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

    /// What the programmer holds for each group that has no light for it.
    pub fn held_groups(&self) -> Vec<(Text, engine_core::HeldLight)> {
        self.grabs.held_groups()
    }

    /// What the programmer holds on the light `light`, counted from 1, after every admitted
    /// command. `None` when it holds nothing.
    pub fn held_light(&self, light: u32) -> Option<engine_core::HeldLight> {
        self.grabs.held_light(light)
    }

    /// The value of the raw channel `at`, counted from 0 over all universes, while the programmer
    /// holds it.
    pub fn held_channel(&self, at: usize) -> Option<u8> {
        self.commands.desk().raw.held(at)
    }

    /// One more for each admitted command that changed the grabs: [`Sender::held_lights`]
    /// changes only with it.
    pub fn grabs_revision(&self) -> u64 {
        self.grabs.revision()
    }

    /// The level of each group master slot of the patch, as it is now.
    pub fn group_masters(&self) -> &[u8] {
        &self.commands.desk().group_masters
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

    /// How many presses Load counts of the commands sent so far.
    #[cfg(feature = "test-support")]
    pub fn pressed(&self) -> u64 {
        self.shared.waits.pressed()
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
        if commands.is_empty() && released.is_empty() {
            return require_tick(&self.shared.life);
        }
        if let Err(reason) = self.room(1, adds) {
            return Self::refuse_chunk(commands, reason);
        }
        let room = match self.commands.place(&self.shared) {
            Ok(room) => room,
            Err(reason) => return Self::refuse_chunk(commands, reason),
        };
        let sets: Option<Changes> = (!released.is_empty()).then(|| {
            self.grabs
                .let_go(None, released, &self.patch, Duration::ZERO)
                .into()
        });
        let grabs = (sets.iter()).map(|of| (EngineCommand::Grabs, Brings::Grabs(Arc::clone(of))));
        commands.extend(grabs);
        room.send(commands, self.clock.now(), self.arrival);
        self.clock.queued();
        for needs in needs {
            self.record(needs);
        }
        if let Some(sets) = sets {
            self.grabs.sent(self.commands.sent(), Some(sets));
        }
        Ok(())
    }

    /// Queues all that `act` queues in one chunk, which takes 1 place of the queue.
    fn in_one_chunk<T>(&mut self, act: impl FnOnce(&mut Self) -> T) -> Result<T, Refusal> {
        self.room(1, 0)?;
        self.commands.gather();
        let done = act(self);
        (self.commands).end_gather(self.clock.now(), self.arrival, &self.shared);
        self.clock.queued();
        Ok(done)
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
            | EngineCommand::Shine { .. }
            | EngineCommand::ReleaseAll
            | EngineCommand::Test { .. }
            | EngineCommand::Blackout { .. }
            | EngineCommand::Master { .. }
            | EngineCommand::GroupMasters
            | EngineCommand::Lock { .. }
            | EngineCommand::RecordOption { .. }
            | EngineCommand::Fields
            | EngineCommand::ProgrammerFx
            | EngineCommand::Grab { .. }
            | EngineCommand::Grabs
            | EngineCommand::Start { .. }
            | EngineCommand::Priority { .. }
            | EngineCommand::LongPress { .. }
            | EngineCommand::Level { .. }
            | EngineCommand::Go(_)
            | EngineCommand::GoTo { .. }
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
            | EngineCommand::HandTakes(_)
            | EngineCommand::Feed { .. }
            | EngineCommand::SetDownbeat
            | EngineCommand::AutomaticTempo
            | EngineCommand::Hears { .. }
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
                || matches!(brings, Brings::Probe(_) | Brings::Reuse { .. })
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
        if let Some(output) = needs.changes {
            room_for(&mut self.lanes, output);
            room_for(&mut self.generations, output);
            room_for(&mut self.previous_outputs, output);
        }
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

/// Makes the place of `output` in `slots`, which has 1 for each output by its slot.
fn room_for<T: Default>(slots: &mut Vec<T>, output: OutputNumber) {
    slots.resize_with(slots.len().max(output.slot() + 1), T::default);
}

/// The values of the programmer that Record takes: it lets them go in the chunk of the record.
#[derive(Default)]
struct Released {
    runs: Vec<LightRun>,
    raw: Vec<RawChange>,
}

/// The hand takes the things of 1 press from the take of the open song. `None` when there are none.
fn hand_takes(mut taken: Vec<(Held, Option<u8>)>) -> Option<(EngineCommand, Brings)> {
    // a take can have a cue stack in both of its levels
    taken.sort_unstable_by_key(|(thing, _)| *thing);
    taken.dedup_by_key(|(thing, _)| *thing);
    let act = engine_core::record::Act::of_taken(*taken.first()?);
    Some((
        EngineCommand::HandTakes(act),
        Brings::HandTakes(taken.into()),
    ))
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

/// How many commands `effect` gives of its own. The grab changes of an edit share one more.
fn commands_of(effect: &PatchEffect) -> usize {
    match effect {
        PatchEffect::Fields(_) | PatchEffect::GroupMasters(_) | PatchEffect::Send(_) => 1,
        PatchEffect::Patched { .. }
        | PatchEffect::Copied(_)
        | PatchEffect::Release { .. }
        | PatchEffect::Gone { .. }
        | PatchEffect::Grab { .. }
        | PatchEffect::GroupValue(_)
        | PatchEffect::Rebind { .. } => 0,
    }
}

/// The place of the cue `cue` in the cue stack `stack`, counted from 0.
fn place_of(show: &Show, stack: u16, cue: u32) -> Result<u16, Refusal> {
    let at = show.things().cues(stack).position(|(id, _)| id == cue);
    at.and_then(|at| u16::try_from(at).ok())
        .ok_or(Refusal::NoSuchStack)
}

/// The commands of `stops`, and then of what ends the songs.
fn ended(stops: &[Stop], ends: Vec<Transport>) -> Vec<(EngineCommand, Brings)> {
    (stops.iter().map(|stop| EngineCommand::Stop(*stop)))
        .chain(ends.into_iter().map(EngineCommand::Transport))
        .map(|command| (command, Brings::Nothing))
        .collect()
}

/// The rows of Go and Back with the cue at the place `at` in the row of the cue stack itself.
const fn first_row(at: u16) -> [u16; LEVELS] {
    let mut rows = [0; LEVELS];
    rows[0] = at;
    rows
}

/// The values `held` without those that `rows` give.
fn without_rows(
    held: Vec<(LightRun, Light, PaletteNumbers)>,
    rows: &[(Row, rig::Lowered)],
) -> Vec<(LightRun, Light, PaletteNumbers)> {
    if rows.is_empty() {
        return held;
    }
    let mut left = Vec::new();
    for (run, light, palettes) in held {
        for at in grabs::lights(&[run]) {
            let has = |of: Property| {
                (rows.iter().flat_map(|(_, of)| &of.all))
                    .any(|(light, is)| light.index() == at && is.has(of))
            };
            let kept = (Property::ALL.into_iter())
                .filter(|of| light.has(*of) && !has(*of))
                .fold(Light::DARK, |kept, of| kept.with(of, &light));
            let run = LightNumber::new(at, Lights::MOST)
                .and_then(|first| LightRun::new(first, 1, Lights::MOST));
            if let Some(run) = run.filter(|_| kept != Light::DARK) {
                let palettes = PaletteNumbers {
                    colour: palettes.colour.filter(|_| !has(Property::Colour)),
                    position: palettes.position.filter(|_| !has(Property::Position)),
                    ..palettes
                };
                left.push((run, kept, palettes));
            }
        }
    }
    left
}
