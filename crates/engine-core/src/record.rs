//! What the engine writes of its work (ENGINE-RECORDS): records of a fixed size, for a reader
//! that never holds the engine up. Only a part that works writes. A state is written when it
//! changes: [`Told`] knows what the reader has.
//!
//! The parts are data: one line of `part_kinds!` is one kind of part, with its word in the rules
//! and in the answer, the group of the rules, what the engine measures there, and whether the
//! show needs it.

use crate::{
    ADDRESSES, BLACKOUT, Channels, EngineCommand, Held, MASTER, Outcome, Output, OutputNumber,
    Page, Pages, Rows, SourceTag, Status, Transport,
};
use alloc::vec::Vec;
use core::time::Duration;
use serde::{Deserialize, Serialize};

/// One piece of work, or one change of a state.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Record {
    /// Nanoseconds since the engine started.
    pub at: u64,
    /// The number of the last press that is in it: how many presses the engine had applied.
    pub cause: u32,
    pub what: What,
}

const _: () = assert!(size_of::<Record>() == 32);

impl Record {
    pub fn new(at: Duration, cause: u32, what: What) -> Self {
        let at = u64::try_from(at.as_nanos()).unwrap_or(u64::MAX);
        Self { at, cause, what }
    }
}

/// `time` as a record has it: in whole ns, at most 4.29 s.
pub fn nanos(time: Duration) -> u32 {
    u32::try_from(time.as_nanos()).unwrap_or(u32::MAX)
}

/// A count as a record has it: its low 32 bits. A reader compares counts that are near each other.
pub const fn number(count: u64) -> u32 {
    count as u32
}

/// What a record tells. Each time is in ns.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum What {
    /// An engine frame, the last record of its wake: how late the computer woke the engine, and
    /// the time that the engine worked. `rest`: how long it worked after the record of the wake
    /// before, for the picture that the front gets and for the asks of the scripts.
    Frame { late: u32, work: u32, rest: u32 },
    /// What came of a frame of an output, and how late its device got it.
    Sent {
        output: OutputNumber,
        outcome: Outcome,
        late: u32,
    },
    /// How long all FX worked in the wake.
    AllFx { ns: u32 },
    /// How long a part worked in the wake: each play that gave values, and the Playhead while it
    /// runs. An FX tells its time when it starts and then 2 times in 1 s, so many FX give few
    /// records; [`What::AllFx`] has it too. For the desk window it is how late the window drew a picture. No time of a
    /// part in the group Play is inside the time of another one, because the projection takes each
    /// one off the time of the frame.
    Took { part: Part, ns: u32 },
    /// Data of an input came.
    Came { part: Part },
    /// A beat of the Tempo source, before the clock followed it: how far it was from the nearest
    /// beat of the tempo, above 0 when it came late.
    Beat { off: i32 },
    /// The beat of the sound in the next record, at its time in the sound: the time until its block
    /// came from the device, and until the analysis found the beat in it.
    Detected { came: u32, found: u32 },
    /// A beat of the sound that the clock followed, at its time in the sound: the time until the
    /// engine took it, and from there to the next beat of the grid, where an FX steps: the grid of
    /// the open song while it plays, else the one of the tempo.
    Heard { read: u32, next: u32 },
    /// A press, at the time when it arrived at the engine, and the time until the engine took it.
    /// The next engine frame has it. `act` is what it does, `from` the input that gave it, and
    /// `play` the cue stack or the programmer that it changes or ends. `None` for a press that has
    /// no such part, for example the Master.
    Press {
        act: Act,
        read: u32,
        from: Option<PartKind>,
        play: Option<Part>,
    },
    /// The time from the press in the window to its arrival at the engine, for the press in the
    /// next record. Only when the window told it.
    Pressed { ago: u32 },
    /// A report of the deck that has the open song, at the time when it came, and the time until
    /// the engine frame that uses it. `off` is how far the course of the deck was from it, in whole
    /// µs: a jump of the deck can be longer than the 4.29 s of [`nanos`].
    Report { read: u32, off: u32 },
    /// A part changed its state.
    State { part: Part, state: Condition },
    /// A cue stack starts or ends to give values.
    Play { sound: Sound, on: bool },
    /// Channels in a row went from one play to another, also under the programmer. The first
    /// channel counts from 0 at address 1 of universe 1.
    Control {
        first: u32,
        count: u16,
        from: SourceTag,
        to: SourceTag,
    },
    /// The programmer takes channels in a row, or lets them go to the play under it.
    Hold { first: u32, count: u16, on: bool },
    /// From this wake on, the engine plays this revision of the show.
    Show { revision: u32 },
    /// The ring was full: from `at` to the next record, this many records are not there.
    Lost { count: u32 },
}

/// What a press does, for a reader that knows no command. The presses that the front sends with
/// the start of a play do the same as the start.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Act {
    Start,
    Stop,
    HeldPress,
    Go,
    Back,
    Fader,
    CueStack,
    PriorityLevel,
    Priority,
    Programmer,
    Channels,
    ReleaseChannels,
    ReleaseAll,
    /// Also Highlight.
    Find,
    BlackoutOn,
    BlackoutOff,
    GrandMaster,
    GroupMaster,
    Lock,
    RecordOption,
    Patch,
    OpenSong,
    Play,
    Pause,
    Jump,
    SongSpeed,
    Perform,
    Tap,
    Downbeat,
    Tempo,
    TempoSource,
    BeatOffset,
    StartOnAudio,
    BpmRange,
}

impl Act {
    /// `None` for a command that is no press: Load does not count a change of an output or the light
    /// of Doctor, and the engine gives itself the time, its frames and the beats.
    pub const fn of(command: &EngineCommand) -> Option<Self> {
        Some(match command {
            EngineCommand::Attach { .. }
            | EngineCommand::RemoveOutput { .. }
            | EngineCommand::Test { .. }
            | EngineCommand::Tick { .. }
            | EngineCommand::Handed { .. }
            | EngineCommand::Sent { .. }
            | EngineCommand::Settle { .. }
            | EngineCommand::Doctor(_)
            | EngineCommand::Beat(_) => return None,
            EngineCommand::Shine { .. } => Self::Find,
            EngineCommand::Start { .. }
            | EngineCommand::ShowCues { .. }
            | EngineCommand::CountOnBeat { .. }
            | EngineCommand::FollowPlayhead { .. } => Self::Start,
            EngineCommand::Stop(_)
            | EngineCommand::Release { .. }
            | EngineCommand::StopOnLaunch { .. } => Self::Stop,
            EngineCommand::LongPress { .. } => Self::HeldPress,
            EngineCommand::Go(_) | EngineCommand::GoTo { .. } => Self::Go,
            EngineCommand::Back(_) => Self::Back,
            EngineCommand::Level { .. } => Self::Fader,
            EngineCommand::Plan { .. } => Self::CueStack,
            EngineCommand::Priority { .. } => Self::PriorityLevel,
            EngineCommand::Rules { .. } => Self::Priority,
            EngineCommand::Grab { .. } | EngineCommand::Grabs | EngineCommand::ProgrammerFx => {
                Self::Programmer
            }
            EngineCommand::SetChannel { .. } | EngineCommand::Raw(_) => Self::Channels,
            EngineCommand::ReleaseChannel { .. } | EngineCommand::ReleaseChannels => {
                Self::ReleaseChannels
            }
            EngineCommand::ReleaseAll => Self::ReleaseAll,
            EngineCommand::Blackout { hold } if hold.dark() => Self::BlackoutOn,
            EngineCommand::Blackout { .. } => Self::BlackoutOff,
            EngineCommand::Master { .. } => Self::GrandMaster,
            EngineCommand::GroupMasters => Self::GroupMaster,
            EngineCommand::Lock { .. } => Self::Lock,
            EngineCommand::RecordOption { .. } => Self::RecordOption,
            EngineCommand::HandTakes(act) => *act,
            EngineCommand::Fields => Self::Patch,
            EngineCommand::Transport(transport) => match transport {
                Transport::Open(_) | Transport::End(_) => Self::OpenSong,
                Transport::Play => Self::Play,
                Transport::Pause => Self::Pause,
                Transport::Stop(_) | Transport::StopStack { .. } => Self::Stop,
                Transport::Jump(_) => Self::Jump,
                Transport::Speed(_) => Self::SongSpeed,
                // the window reports it, the operator presses nothing
                Transport::Sound { .. } => return None,
                Transport::Perform(_) => Self::Perform,
                Transport::Show => Self::Start,
            },
            EngineCommand::Tap => Self::Tap,
            EngineCommand::SetDownbeat => Self::Downbeat,
            EngineCommand::Feed { .. } => Self::Tempo,
            EngineCommand::AutomaticTempo | EngineCommand::Hears { .. } => Self::TempoSource,
            EngineCommand::Offset { .. } => Self::BeatOffset,
            EngineCommand::StartOnAudio { .. } => Self::StartOnAudio,
            EngineCommand::BpmRange { .. } => Self::BpmRange,
        })
    }

    /// What a press does that takes `thing` from the take of the open song and gives it `level`.
    pub const fn of_taken((thing, level): (Held, Option<u8>)) -> Self {
        match (thing, level) {
            (Held::Stack(_), Some(1..)) => Self::Fader,
            (Held::Stack(_), Some(0) | None) => Self::Stop,
            (Held::Modifier(MASTER), _) => Self::GrandMaster,
            (Held::Modifier(BLACKOUT), Some(0)) => Self::BlackoutOn,
            (Held::Modifier(BLACKOUT), _) => Self::BlackoutOff,
            (Held::Modifier(_), _) => Self::GroupMaster,
            (Held::Values(_), _) => Self::Programmer,
        }
    }

    /// Its term in the glossary.
    pub const fn word(self) -> &'static str {
        match self {
            Self::Start => "Start",
            Self::Stop => "Stop",
            Self::HeldPress => "Held press",
            Self::Go => "Go",
            Self::Back => "Back",
            Self::Fader => "Fader",
            Self::CueStack => "Cue stack",
            Self::PriorityLevel => "Priority level",
            Self::Priority => "Priority",
            Self::Programmer => "Programmer",
            Self::Channels => "Channels",
            Self::ReleaseChannels => "Release channels",
            Self::ReleaseAll => "Release all",
            Self::Find => "Find, Highlight",
            Self::BlackoutOn => "Blackout on",
            Self::BlackoutOff => "Blackout off",
            Self::GrandMaster => "Grand Master",
            Self::GroupMaster => "Group master",
            Self::Lock => "Lock",
            Self::RecordOption => "Record option",
            Self::Patch => "Patch",
            Self::OpenSong => "Open song",
            Self::Play => "Play",
            Self::Pause => "Pause",
            Self::Jump => "Jump",
            Self::SongSpeed => "Speed of the song",
            Self::Perform => "PERFORM",
            Self::Tap => "Tap tempo",
            Self::Downbeat => "Beat 1",
            Self::Tempo => "Tempo",
            Self::TempoSource => "Tempo source",
            Self::BeatOffset => "Beat offset",
            Self::StartOnAudio => "Start on audio beats",
            Self::BpmRange => "BPM range",
        }
    }
}

/// A cue stack that gives values, by itself or in the show of the open song: its entry of the
/// source table, and its number.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Sound {
    pub entry: u32,
    pub stack: u16,
}

/// A part of the engine or of the show: the number of an output, of a cue stack, of the place of an
/// FX, and of a fixture for a light.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Deserialize, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Part {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub kind: PartKind,
    pub number: u16,
}

impl Part {
    pub const ENGINE: Self = Self::only(PartKind::Engine);

    /// The part of a kind that the desk has once.
    pub const fn only(kind: PartKind) -> Self {
        Self { kind, number: 1 }
    }

    pub const fn output(output: OutputNumber) -> Self {
        Self {
            kind: PartKind::Output,
            number: output.slot() as u16 + 1,
        }
    }

    /// The FX at the place `place`, counted from 0 ([`crate::FxPlaces`]).
    pub const fn fx(place: u16) -> Self {
        Self {
            kind: PartKind::Fx,
            number: place + 1,
        }
    }

    pub const fn cue_stack(stack: u16) -> Self {
        Self {
            kind: PartKind::CueStack,
            number: stack,
        }
    }
}

/// Where a kind of part has its place, from the inputs to the lights. A rule can name it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Group {
    Engine,
    Input,
    Read,
    Play,
    Frame,
    Output,
    Light,
}

impl Group {
    pub const fn word(self) -> &'static str {
        match self {
            Self::Engine => "engine",
            Self::Input => "input",
            Self::Read => "read",
            Self::Play => "play",
            Self::Frame => "frame",
            Self::Output => "output",
            Self::Light => "light",
        }
    }
}

/// What the engine measures at a part. A time is in ms.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Measure {
    /// How late the computer woke it.
    Late,
    /// The part of the time that the engine works, in percent. Above 100 it sends fewer frames.
    Load,
    Time,
    /// Frames that did not go out.
    Missed,
    /// The time since the last data came.
    Gap,
    /// How far the beats of the source are from the beats of the tempo.
    Jitter,
    /// How often another cue stack got the light.
    Flips,
    /// The part of its channels that a play has, in percent.
    Control,
    State,
}

impl Measure {
    pub const ALL: [Self; 9] = [
        Self::Late,
        Self::Load,
        Self::Time,
        Self::Missed,
        Self::Gap,
        Self::Jitter,
        Self::Flips,
        Self::Control,
        Self::State,
    ];

    pub const fn word(self) -> &'static str {
        match self {
            Self::Late => "late",
            Self::Load => "load",
            Self::Time => "time",
            Self::Missed => "missed",
            Self::Gap => "gap",
            Self::Jitter => "jitter",
            Self::Flips => "flips",
            Self::Control => "control",
            Self::State => "state",
        }
    }
}

/// Whether the show plays without a part.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Need {
    Needed,
    Optional,
}

/// What is the same for each part of a kind.
pub struct Row {
    /// Its word in the rules and in the answer.
    pub word: &'static str,
    pub group: Group,
    pub measures: &'static [Measure],
    pub need: Option<Need>,
}

macro_rules! part_kinds {
    ($($kind:ident $word:tt $group:ident [$($measure:ident)*] $need:expr;)*) => {
        /// The kinds of parts, from the engine and the inputs to the lights.
        #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Deserialize, Serialize)]
        #[cfg_attr(feature = "ts", derive(ts_rs::TS))]
        pub enum PartKind {
            $(#[serde(rename = $word)] $kind,)*
        }

        impl PartKind {
            pub const ALL: &'static [Self] = &[$(Self::$kind),*];

            pub const fn row(self) -> Row {
                match self {
                    $(Self::$kind => Row {
                        word: $word,
                        group: Group::$group,
                        measures: &[$(Measure::$measure),*],
                        need: $need,
                    },)*
                }
            }
        }
    };
}

part_kinds! {
    Engine     "engine"     Engine [Late State]        None;
    Window     "window"     Input  [Time]              None;
    Controller "controller" Input  [State]             Some(Need::Optional);
    VirtualDj  "virtualdj"  Input  [Gap State]         Some(Need::Optional);
    Audio      "audio"      Input  [Gap State]         Some(Need::Optional);
    Press      "press"      Read   [Time]              None;
    Tempo      "tempo"      Read   [Jitter]            None;
    Playhead   "playhead"   Read   [Time]              None;
    Programmer "programmer" Play   [Control]           None;
    CueStack   "cuestack"   Play   [Time Control]      None;
    Song       "song"       Play   [Time Control]      None;
    Fx         "fx"         Play   [Time]              None;
    Frame      "frame"      Frame  [Load Time]         None;
    Output     "output"     Output [Time Missed State] Some(Need::Needed);
    Light      "light"      Light  [Flips State]       None;
    LightGroup "group"      Light  []                  None;
}

/// The state of a part. In one reading the worst state counts, and the last one here is the worst.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
pub enum Condition {
    /// It was not there since the engine started or since the operator set it. This is no fault.
    #[default]
    Absent,
    Ok,
    /// A light that keeps its last values.
    Held,
    /// It was there and is gone.
    Lost,
    /// It starts again after an end by force. The state is [`Condition::Ok`] directly after it.
    Again,
}

impl Condition {
    pub const ALL: [Self; 5] = [Self::Absent, Self::Ok, Self::Held, Self::Lost, Self::Again];

    pub const fn word(self) -> &'static str {
        match self {
            Self::Absent => "absent",
            Self::Ok => "ok",
            Self::Held => "held",
            Self::Lost => "lost",
            Self::Again => "again",
        }
    }

    /// The state of `output`. An output that starts has no fault before one of its frames fails.
    pub fn of_output(output: Output) -> Self {
        match output.connection() {
            Status::Running => Self::Ok,
            Status::Reconnecting { .. } => Self::Lost,
            Status::NotFound if output.counters.failed > 0 => Self::Lost,
            Status::NotFound | Status::Connecting => Self::Absent,
        }
    }
}

/// What the tick has after a frame.
pub struct News<'a, O> {
    pub revision: u32,
    /// The outputs, by number.
    pub outputs: O,
    /// The cue stacks that gave values.
    pub sounds: &'a [Sound],
    /// The play that each channel has while the programmer does not hold it.
    pub plays: &'a Pages<[SourceTag; ADDRESSES]>,
    /// Who set each channel.
    pub sources: &'a Channels,
}

/// What the reader of the records knows: only a change is a new record.
pub struct Told {
    revision: Option<u32>,
    outputs: Vec<Condition>,
    sounds: Vec<Sound>,
    plays: Pages<[SourceTag; ADDRESSES]>,
    sources: Pages<[SourceTag; ADDRESSES]>,
}

impl Told {
    /// The reader knows nothing. There is room for `outputs` outputs and for `sounds` cue stacks that give
    /// values in 1 frame.
    pub fn new(rows: &Rows, had: &Rows, (outputs, sounds): (usize, usize)) -> Self {
        let nobody = || Pages::new(&rows.only_universes(), had, || [SourceTag::REST; ADDRESSES]);
        Self {
            revision: None,
            outputs: alloc::vec![Condition::Absent; outputs],
            sounds: Vec::with_capacity(sounds),
            plays: nobody(),
            sources: nobody(),
        }
    }

    /// [`Pages::take_room`].
    pub fn take_room(&mut self, room: &mut Self) {
        self.plays.take_room(&mut room.plays);
        self.sources.take_room(&mut room.sources);
        for (own, new) in self.outputs.iter().zip(&mut room.outputs) {
            *new = *own;
        }
        core::mem::swap(&mut self.outputs, &mut room.outputs);
        room.sounds.clear();
        room.sounds.extend_from_slice(&self.sounds);
        core::mem::swap(&mut self.sounds, &mut room.sounds);
    }

    /// The reader knows nothing after a lost record.
    pub fn forget(&mut self) {
        self.revision = None;
        self.outputs.fill(Condition::Absent);
        self.sounds.clear();
        for (_, row) in self.plays.iter_mut().chain(self.sources.iter_mut()) {
            *row = [SourceTag::REST; ADDRESSES];
        }
    }

    /// Gives `tell` each change from what the reader knows to `now`. Then the reader knows it.
    pub fn news<O: Fn(OutputNumber) -> Option<Output>>(
        &mut self,
        now: &News<'_, O>,
        mut tell: impl FnMut(What),
    ) {
        if self.revision.replace(now.revision) != Some(now.revision) {
            tell(What::Show {
                revision: now.revision,
            });
        }
        let outputs = self.outputs.iter_mut().enumerate();
        let outputs = outputs.filter_map(|(slot, known)| {
            let number = OutputNumber::from_slot(slot)?;
            let state = (now.outputs)(number).map_or(Condition::Absent, Condition::of_output);
            Some((Part::output(number), known, state))
        });
        for (part, known, state) in outputs {
            if core::mem::replace(known, state) != state {
                tell(What::State { part, state });
            }
        }
        self.sounds(now.sounds, &mut tell);
        let play = |tag| tag;
        changed(
            &mut self.plays,
            |universe| now.plays.universe(universe),
            play,
            |first, count, from, to| {
                tell(What::Control {
                    first,
                    count,
                    from,
                    to,
                });
            },
        );
        let held = SourceTag::is_programmer;
        changed(
            &mut self.sources,
            |universe| now.sources.universe(universe).map(Page::sources),
            held,
            |first, count, _, on| {
                tell(What::Hold { first, count, on });
            },
        );
    }

    /// The cue stacks that ended go before those that start: a new one can have the entry of an
    /// old one.
    fn sounds(&mut self, now: &[Sound], mut tell: impl FnMut(What)) {
        // only those between the first change and the last one can be new or gone
        let (mut known, mut of_now) = (&*self.sounds, now);
        while let ([old, known_rest @ ..], [new, now_rest @ ..]) = (known, of_now)
            && old == new
        {
            (known, of_now) = (known_rest, now_rest);
        }
        while let ([known_rest @ .., old], [now_rest @ .., new]) = (known, of_now)
            && old == new
        {
            (known, of_now) = (known_rest, now_rest);
        }
        for &sound in known.iter().filter(|sound| !of_now.contains(sound)) {
            tell(What::Play { sound, on: false });
        }
        for &sound in of_now.iter().filter(|sound| !known.contains(sound)) {
            tell(What::Play { sound, on: true });
        }
        self.sounds.clear();
        self.sounds.extend_from_slice(now);
    }
}

/// Makes `known` the same as `now`, and gives `tell` each run of channels in a row in which `of` a
/// source went from one value to another one: its first channel, its length and the 2 values.
fn changed<'a, T: Copy + PartialEq>(
    known: &mut Pages<[SourceTag; ADDRESSES]>,
    now: impl Fn(usize) -> Option<&'a [SourceTag; ADDRESSES]>,
    of: impl Fn(SourceTag) -> T,
    mut tell: impl FnMut(u32, u16, T, T),
) {
    let rows = known.iter_mut();
    let rows = rows.filter_map(|(first, known)| Some((first, known, now(first / ADDRESSES)?)));
    for (first, known, now) in rows.filter(|(_, known, now)| *known != *now) {
        let mut run: Option<(usize, u16, (T, T))> = None;
        let mut end = |run: Option<(usize, u16, (T, T))>| {
            if let Some((first, count, (from, to))) = run.filter(|(_, _, (from, to))| from != to) {
                tell(first as u32, count, from, to);
            }
        };
        for (at, (known, now)) in (first..).zip(known.iter().zip(now)) {
            let values = (of(*known), of(*now));
            match &mut run {
                Some((_, count, same)) if *same == values => *count += 1,
                _ => end(run.replace((at, 1, values))),
            }
        }
        end(run);
        known.copy_from_slice(now);
    }
}
