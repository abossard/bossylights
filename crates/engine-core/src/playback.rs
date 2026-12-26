//! Saved looks and the plays of them, as the tick thread keeps them: fixed in size.
//!
//! Where a play is, what each event does to it and each answer about it are in [`PlayState`]. A new
//! plan for a play installs only where [`Plays::takes_plan`] says so.
//!
//! A stop the Mixer would keep cancels a waiting play: it ends, and its plan goes back.
//! The front cannot tell whether the stop came before the launch: it books the play as
//! kept until the tick thread says it ended (`engine`).
//!
//! Start orders: a later start wins. Each instant the clock reaches keeps [`PLAYS`] orders
//! before the commands sent at it ([`Launches`]): a launch at that instant takes the next,
//! unless its request was sent at that instant too, then it keeps its request's order. So
//! starts at one instant go by the order they were asked in, launches first.
//!
//! The Mixer reads one source sample per sounding play. A cue supplies static runs.
//! A Wave supplies entries sampled at its local beat. A natural end or stop can
//! freeze that sample. The Mixer owns priority level, start order and the end rules.

use crate::clock::{
    BeatCount, BeatOffset, BeatTime, Bpm, BpmRange, Clock, Since, TempoSource, When, whole_nanos,
};
use crate::mix::{End, stops};
use crate::{GrabId, MixRules, OtherEnd, TimeUnit, Value};
use core::time::Duration;
use serde::{Deserialize, Serialize};

/// The most plays at once.
pub const PLAYS: usize = 32;

/// The most rows of saved looks: each cue of a cue stack is one row (A 51).
pub const LOOKS: usize = 1024;

/// The most rows of Go and Back that a play keeps: the row of its cue stack and one row for
/// each level of reference to a cue stack with cue timing below it (A 147). A cue stack with
/// cue timing at a deeper level gets no row: it stays on Cue 1.
pub const LEVELS: usize = 8;

/// The most starts of cues that a play keeps ([`CueSteps::starts`]): 2 for each of the first 2
/// levels of a cue that refers to a cue stack.
pub const CUE_STARTS: usize = 4;

/// The most cue stacks whose place a play keeps after a change of their cues
/// ([`CueSteps::chases`]): one for each of the first levels of reference that show.
pub const CHASES: usize = LEVELS;

/// What a client asks of looks and plays. The front checks it against the saved looks
/// and the patch.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LookCommand {
    /// A pattern as the saved look `look`. The command holds only the pattern: a saved look
    /// keeps room for a cue in place, and that room is too large for each command.
    PutPattern {
        look: u16,
        name: crate::Text,
        pattern: crate::Pattern,
    },
    RemoveLook {
        look: u16,
    },
    /// The values of the programmer as a new cue stack that starts.
    Record,
    /// The values of the programmer as a new cue after the last cue of the cue stack
    /// `look` (A 49).
    RecordCue {
        look: u16,
    },
    /// The cue `cue` of the cue stack `look` goes (CUE-REMOVE).
    RemoveCue {
        look: u16,
        cue: u16,
    },
    /// The cue `cue` of the cue stack `look` goes to the place `to` (CUE-ORDER).
    MoveCue {
        look: u16,
        cue: u16,
        to: u16,
    },
    /// The values of `property` that the programmer holds on the lights `target` names, as
    /// the values of the cue `cue` of the cue stack `look` (UPDATE-CUE).
    UpdateCue {
        look: u16,
        cue: u16,
        target: crate::Target,
        property: crate::Property,
    },
    /// The values that the programmer holds on the raw channels `channels` of the fixture
    /// `fixture`, as channel values of the cue `cue` of the cue stack `look` (UPDATE-ADD).
    UpdateCueChannels {
        look: u16,
        cue: u16,
        fixture: u16,
        channels: crate::ChannelRuns,
    },
    /// A new cue after the last cue of the cue stack `look` that refers to the cue stack
    /// `to` (A 59).
    ReferCue {
        look: u16,
        to: u16,
    },
    /// The pan and tilt that the programmer holds on each light of `members` as the
    /// position palette `name`.
    SetPositionPalette {
        name: crate::Text,
        members: crate::Members,
    },
    MoveButton {
        look: u16,
        page: u16,
        cell: crate::GridCell,
    },
    SetButtonSize {
        look: u16,
        columns: Option<u16>,
        rows: Option<u16>,
    },
    SetPageSize {
        page: u16,
        columns: u16,
        rows: u16,
    },
    AddPage,
    SetPageName {
        page: u16,
        name: crate::Text,
    },
    RemovePage {
        page: u16,
    },
    PutControl {
        page: u16,
        cell: crate::GridCell,
        control: crate::CellControl,
    },
    RemoveControl {
        page: u16,
        cell: crate::GridCell,
    },
    SetButtonPress {
        look: u16,
        press: crate::Press,
    },
    SetHeldPress {
        look: u16,
        held: crate::HeldPress,
    },
    SetPlayback {
        look: u16,
        playback: crate::Playback,
    },
    SetButtonStart {
        look: u16,
        start: When,
    },
    SetPriorityLevel {
        look: u16,
        priority: PriorityLevel,
    },
    SetFadeIn {
        look: u16,
        cue: u16,
        seconds: crate::Real,
    },
    SetHold {
        look: u16,
        cue: u16,
        seconds: crate::Real,
    },
    SetNote {
        look: u16,
        cue: u16,
        note: crate::Text,
    },
    AddFx {
        look: u16,
        cue: u16,
        group: crate::Text,
    },
    SetFx {
        look: u16,
        cue: u16,
        at: u16,
        change: crate::FxChange,
    },
    RemoveFx {
        look: u16,
        cue: u16,
        at: u16,
    },
    MoveFx {
        look: u16,
        cue: u16,
        at: u16,
        to: u16,
    },
    SetFadeOut {
        look: u16,
        seconds: crate::Real,
    },
    SetSoloGroup {
        look: u16,
        group: crate::Text,
    },
    SetName {
        look: u16,
        name: crate::Text,
    },
    SetTiming {
        look: u16,
        timing: crate::StackTiming,
    },
    SetChaseOrder {
        look: u16,
        order: crate::ChaseOrder,
    },
    SetSpeed {
        look: u16,
        speed: crate::Speed,
    },
    SetTimeUnit {
        look: u16,
        unit: TimeUnit,
    },
    /// One change of the cue stacks of the phases (SONG-SHOW).
    Phase(crate::PhaseEdit),
    /// One correction of the phases of the open song (PHASE-EDIT).
    CorrectPhase(crate::PhaseChange),
    /// The saved corrections of the open song count again (PHASE-SAVE).
    DiscardCorrections,
    /// The beat grid on which the open song counts (PHASE-GRID).
    SelectGrid(crate::SelectedGrid),
    EditSongCues(crate::SongCueEdit),
    /// The values of the programmer as a cue of the open song at the Playhead.
    RecordSongCue,
    LabelPlayhead(crate::PhaseLabel),
    EditTake {
        take: u16,
        edit: crate::TakeEdit,
    },
    ChooseTake {
        take: Option<u16>,
    },
    SetStackColour {
        look: u16,
        colour: Option<crate::Rgb>,
    },
    SetDefaultFadeOut {
        seconds: crate::Real,
    },
    StoreLayout(crate::StoredLayout),
    AddLayout(crate::StoredLayout),
    RenameLayout {
        from: crate::Text,
        to: crate::Text,
    },
    RemoveLayout {
        name: crate::Text,
    },
    /// The layout as the desk showed it before a change of it (A 92).
    KeepLayout(crate::StoredLayout),
    MapControl(crate::Mapping),
    SetMapping {
        profile: crate::Text,
        control: crate::Text,
        shift: bool,
        change: crate::MappingChange,
    },
    UnmapControl {
        profile: crate::Text,
        control: crate::Text,
        shift: bool,
    },
    /// The press on the button of the cue stack `look` goes down, with `press` in place of the
    /// setting "Press" of the button.
    PressButton {
        look: u16,
        press: Option<crate::Press>,
    },
    /// The press on the button of the cue stack `look` comes up.
    ReleaseButton {
        look: u16,
    },
    /// The fader of the cue stack `look` moves to `level`.
    SetFader {
        look: u16,
        level: u8,
    },
    StartLook {
        look: u16,
        when: When,
        usage: crate::Use,
        at_once: bool,
        level: u8,
    },
    EndFadeIn {
        play: PlayId,
    },
    SetPlayLevel {
        play: PlayId,
        level: u8,
    },
    Go {
        look: u16,
    },
    Back {
        play: PlayId,
    },
    /// Go in the row `row` of `play` (A 147).
    GoRow {
        play: PlayId,
        row: CueRow,
    },
    /// Back in the row `row` of `play` (A 147).
    BackRow {
        play: PlayId,
        row: CueRow,
    },
    StopLook {
        play: PlayId,
    },
    ReleaseHold {
        play: PlayId,
    },
    /// Every play, every direct hold and every raw channel let go.
    ReleaseAll,
    UpdateGrab {
        grab: GrabId,
        value: Value,
    },
    EndGrab {
        grab: GrabId,
    },
    SetOtherEnd {
        other_end: OtherEnd,
    },
    SetTempo {
        bpm: Bpm,
    },
    SetTempoSource {
        source: TempoSource,
    },
    SetBeatOffset {
        offset: BeatOffset,
    },
    SetStartOnAudio {
        on: bool,
    },
    SetBpmRange {
        range: BpmRange,
    },
    SetAudioInput {
        input: Option<crate::Text>,
    },
    SetReportPeriod {
        period: crate::ReportPeriod,
    },
}

/// The priority level of a cue stack (M14, M16). A higher level has control of each
/// channel that it sets, also with a lower intensity (M15). The programmer is above High.
#[derive(
    Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize,
)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum PriorityLevel {
    Low,
    #[default]
    Normal,
    High,
}

/// The start that a waiting play waits for: from the beat `beat` of the grid count on, Beat or
/// Bar ([`Clock::due`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Waits {
    beat: u64,
    when: When,
}

/// The Fade out of a play (M20): it stopped at the frame `since`, where it samples `at`, and its
/// channels go to the value below in `time`. Then it ends.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Fade {
    pub since: Duration,
    pub time: Duration,
    pub at: Since,
}

#[derive(Clone, Copy, Debug)]
enum Stage<W, F> {
    Waiting(W),
    Playing,
    Kept,
    FadingOut(F),
}

/// What happens to a play.
#[derive(Clone, Copy, Debug)]
pub enum PlayEvent<F = Fade> {
    /// The grid reached its beat.
    Launch,
    /// It stops and its values stay.
    Keep,
    /// It stops with its Fade out.
    FadeOut(F),
}

/// Where a play is: it waits for its Start, it plays, it was stopped and the Mixer keeps its last
/// values until it is released or started again, or it is in its Fade out. The stage is closed:
/// other code asks one of the questions below, and each question names each stage. The front has
/// a `PlayState<(), ()>`: the same stages and the same table, with no times. It has no `==`, so
/// other code cannot compare 2 stages.
#[derive(Clone, Copy, Debug)]
pub struct PlayState<W = Waits, F = Fade>(Stage<W, F>);

impl<W: Copy, F: Copy> PlayState<W, F> {
    /// The start of a play: it waits, or it plays at once.
    pub const fn start(waits: Option<W>) -> Self {
        Self(match waits {
            Some(waits) => Stage::Waiting(waits),
            None => Stage::Playing,
        })
    }

    /// Where a play is to which `event` came while it played. The front takes the reports of the
    /// tick with it: they win over what the front knew.
    pub const fn reached(event: PlayEvent<F>) -> Self {
        Self(match event {
            PlayEvent::Launch => Stage::Playing,
            PlayEvent::Keep => Stage::Kept,
            PlayEvent::FadeOut(fade) => Stage::FadingOut(fade),
        })
    }

    /// The table of the play. `None`: it ends, because a play that waits has nothing to keep and
    /// nothing to fade. A kept play and a play in its Fade out were stopped before.
    pub const fn after(self, event: PlayEvent<F>) -> Option<Self> {
        match (self.0, event) {
            (Stage::Waiting(_), PlayEvent::Keep | PlayEvent::FadeOut(_)) => None,
            (Stage::Waiting(_), PlayEvent::Launch) | (Stage::Playing, _) => {
                Some(Self::reached(event))
            }
            (Stage::Kept | Stage::FadingOut(_), _) => Some(self),
        }
    }

    /// Whether its cue stack runs for the operator: a play in its Fade out is stopped (A 40).
    pub const fn runs(self) -> bool {
        match self.0 {
            Stage::Waiting(_) | Stage::Playing | Stage::Kept => true,
            Stage::FadingOut(_) => false,
        }
    }

    /// Whether it waits for its Start (A 134): no value of it is in the output.
    pub const fn waits(self) -> bool {
        match self.0 {
            Stage::Waiting(_) => true,
            Stage::Playing | Stage::Kept | Stage::FadingOut(_) => false,
        }
    }

    /// Whether the Mixer hears it.
    pub const fn sounds(self) -> bool {
        match self.0 {
            Stage::Playing | Stage::Kept | Stage::FadingOut(_) => true,
            Stage::Waiting(_) => false,
        }
    }

    /// Whether its cues go on: Go and Back step it (A 55, A 56), and it can end by itself.
    pub const fn plays(self) -> bool {
        match self.0 {
            Stage::Playing => true,
            Stage::Waiting(_) | Stage::Kept | Stage::FadingOut(_) => false,
        }
    }

    /// Whether Stop, its solo group or the end of its press changes it: it was not stopped yet.
    pub const fn takes_stop(self) -> bool {
        match self.0 {
            Stage::Waiting(_) | Stage::Playing => true,
            Stage::Kept | Stage::FadingOut(_) => false,
        }
    }

    /// A press on Go or Back in the row `row` of `play`, which is in this state and has `cues` cues in
    /// the row. `None`: the press changes nothing.
    pub fn press(self, play: PlayId, row: CueRow, cues: u16) -> Option<RowPress> {
        (self.plays()).then_some(RowPress { play, row, cues })
    }

    /// The stop of `play`, which is in this state, under `rules`: it is kept, or it has its Fade out of
    /// the time `fade_out`. `None`: Stop changes nothing.
    pub fn stop(self, play: PlayId, rules: MixRules, fade_out: Duration) -> Option<Stop> {
        let way = match stops(rules) {
            End::Keep => StopWay::Keep,
            End::Remove if fade_out.is_zero() => StopWay::Release,
            End::Remove => StopWay::FadeOut(fade_out),
        };
        self.takes_stop().then_some(Stop { play, way })
    }

    /// Whether a change of its cue stack gives it a new plan. A kept play and a play in its Fade out
    /// keep their plan, so the light goes out as it was.
    pub const fn takes_plan(self) -> bool {
        match self.0 {
            Stage::Waiting(_) | Stage::Playing => true,
            Stage::Kept | Stage::FadingOut(_) => false,
        }
    }

    /// Whether it holds the last sample that it gave: it samples nothing.
    pub const fn holds_sample(self) -> bool {
        match self.0 {
            Stage::Kept => true,
            Stage::Waiting(_) | Stage::Playing | Stage::FadingOut(_) => false,
        }
    }

    /// Its Fade out, while it is in it.
    pub const fn fade(self) -> Option<F> {
        match self.0 {
            Stage::FadingOut(fade) => Some(fade),
            Stage::Waiting(_) | Stage::Playing | Stage::Kept => None,
        }
    }
}

impl PlayState {
    /// The times since its start at which its values and its FX sample in a frame with the time `now`
    /// since then: in its Fade out the values stay at its stop, and the FX go on. `None` when it
    /// waits, and when it holds its last sample.
    pub const fn samples_at(self, now: Since) -> Option<(Since, Since)> {
        match self.0 {
            Stage::Playing => Some((now, now)),
            Stage::FadingOut(fade) => Some((fade.at, now)),
            Stage::Waiting(_) | Stage::Kept => None,
        }
    }
}

/// A stop of one play, as Stop stops it (M20). A play of a solo group stops this way when another
/// cue stack of the group starts (A 48). Only [`PlayState::stop`] makes one, so other code
/// must ask a state first.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Stop {
    play: PlayId,
    way: StopWay,
}

/// How a play stops.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StopWay {
    /// Its values stay.
    Keep,
    /// Its channels go to the value below in this time.
    FadeOut(Duration),
    /// It ends at once.
    Release,
}

impl Stop {
    /// The play that stops.
    pub const fn play(self) -> PlayId {
        self.play
    }

    pub const fn way(self) -> StopWay {
        self.way
    }
}

/// A press on Go or Back in the row `row` of `play`, whose cue stack has `cues` cues. Only
/// [`PlayState::press`] makes one, so other code must ask a state first.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RowPress {
    play: PlayId,
    row: CueRow,
    cues: u16,
}

impl RowPress {
    pub const fn play(self) -> PlayId {
        self.play
    }

    pub const fn row(self) -> CueRow {
        self.row
    }

    /// The level of the row and its number of cues, for [`rows_after_go`] and [`rows_after_back`].
    pub const fn step(self) -> (u8, u16) {
        (self.row.level, self.cues)
    }
}

/// One play: a slot and the generation of the play in it. An ended generation names
/// nothing: a late finger-up cannot end the play that took its slot.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct PlayId {
    pub slot: u8,
    pub generation: u32,
}

impl PlayId {
    /// `None` past [`PLAYS`].
    pub fn new(slot: usize, generation: u32) -> Option<Self> {
        (slot < PLAYS).then_some(Self {
            slot: u8::try_from(slot).ok()?,
            generation,
        })
    }

    pub const fn slot(self) -> usize {
        self.slot as usize
    }

    /// Returns the play that a pad press starts. This is the statechart of the play of a
    /// pad (`docs/design/slice.md`). It uses the slot that holds the same look, playing or
    /// kept. If there is none, it uses the first free slot. The generation is `last` plus
    /// one, and never 0. `slots` gives what plays in each slot: a look, or the show of a
    /// song. It returns `None` when every slot is taken.
    pub fn next<T, I>(slots: I, look: T, last: u32) -> Option<Self>
    where
        T: Copy + PartialEq,
        I: Iterator<Item = Option<T>> + Clone,
    {
        let slot = slots
            .clone()
            .position(|held| held == Some(look))
            .or_else(|| slots.take(PLAYS).position(|held| held.is_none()))?;
        Self::new(slot, last.wrapping_add(1).max(1))
    }
}

/// The cue that a play of a cue stack with cue timing shows (A 55): the index of the cue,
/// Cue 1 at 0, and the time from the start of the play to the last press on Go or Back.
/// At the start it shows Cue 1, and no press came yet.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct CueStep {
    pub cue: u16,
    pub at: Option<Duration>,
}

/// The cue of each row of Go and Back of a play (A 55, A 147): the row of its cue stack
/// first, then the row of each level of reference to a cue stack with cue timing, and the
/// last press on Go or Back. The plan of the play gives the cue stack of each row.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct CueSteps {
    /// The cue of each row, counted from 0. A press in a row sets each row below it to Cue 1,
    /// because the cue that refers to its cue stack starts again (A 60).
    pub cues: [u16; LEVELS],
    /// The row of the last press, counted from 0.
    pub row: u8,
    /// The time and the beats from the start of the play to the last press. The cue of its row
    /// and the cue of each row below it start there. At the start no press came yet. In the values
    /// of a take, the time at which the hand let them go: those up to it are gone.
    pub at: Option<Since>,
    /// The start of the cue that shows and of the cue before it, from the start of the play, for
    /// the first levels of reference between cue stacks with 2 Time units (CHASE-BEATS). A start
    /// keeps the time and the beats that it had when its cue came, so a new tempo moves no cue.
    /// The tick sets them from the plan of the play ([`crate::State::with_steps`]).
    pub starts: [Since; CUE_STARTS],
    /// The place of each cue stack whose cues or Speed changed while the play showed it, the last
    /// change first.
    pub chases: [Option<ChasePlace>; CHASES],
}

/// The place in the chase of the cue stack `look`, which started at `start`, after a change of
/// its cues or its Speed while the play showed it (CUE-REMOVE, CUE-ORDER, CELL-SPEED): it is
/// `place` after the start of a round at `at`, and it counts on from there. `waits_on` is the cue,
/// counted from 0, of a cue stack that waits on one cue or for Go, and has no round: `place` is
/// then after the start of this cue. `begins` says that a cue has its own Fade in from then on,
/// because the cue that showed is gone, or because it was in its Fade in. Else the cue that showed
/// goes on: `light` is its place in the last frame, whose output it fades from. Each moment is
/// from the start of the play. The times are in whole nanoseconds of `unit`, the Time unit of the
/// cue stack, because each copy of the state holds the places of each play.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ChasePlace {
    look: u16,
    waits_on: Option<u16>,
    begins: bool,
    unit: TimeUnit,
    start: u64,
    at: u64,
    place: u64,
    light: u64,
}

impl ChasePlace {
    pub fn new(
        (look, unit): (u16, TimeUnit),
        [start, at]: [Since; 2],
        [place, light]: [Duration; 2],
        (waits_on, begins): (Option<usize>, bool),
    ) -> Self {
        Self {
            look,
            waits_on: waits_on.and_then(|cue| u16::try_from(cue).ok()),
            begins,
            unit,
            start: whole_nanos(start.of(unit)),
            at: whole_nanos(at.of(unit)),
            place: whole_nanos(place),
            light: whole_nanos(light),
        }
    }

    /// The count of the chase at `now`, in its Time unit.
    pub fn count(&self, now: Since) -> Duration {
        let since = whole_nanos(now.of(self.unit)).saturating_sub(self.at);
        Duration::from_nanos(since.saturating_add(self.place))
    }

    pub const fn light(&self) -> Duration {
        Duration::from_nanos(self.light)
    }

    pub fn waits_on(&self) -> Option<usize> {
        self.waits_on.map(usize::from)
    }

    pub const fn begins(&self) -> bool {
        self.begins
    }
}

impl CueSteps {
    /// The place of the chase of the cue stack `look` that started at `start`, in `unit`. `None`
    /// when its cues did not change since then.
    pub fn chase(&self, look: Option<u16>, start: Since, unit: TimeUnit) -> Option<&ChasePlace> {
        let start = whole_nanos(start.of(unit));
        (self.chases.iter().flatten())
            .find(|each| (Some(each.look), each.unit, each.start) == (look, unit, start))
    }

    /// The steps after a change of the cues of the chase `place`, while the cue stacks `shows`
    /// show. When there is no room, the oldest place of a cue stack that does not show gives way.
    pub fn with_chase(mut self, place: ChasePlace, shows: &[Option<u16>]) -> Self {
        let own = |each: &Option<ChasePlace>| each.is_none_or(|each| each.look == place.look);
        let dark =
            |each: &Option<ChasePlace>| each.is_some_and(|each| !shows.contains(&Some(each.look)));
        let gone =
            (self.chases.iter().position(own)).or_else(|| self.chases.iter().rposition(dark));
        if let Some(newer) = gone.and_then(|gone| self.chases.get_mut(..=gone)) {
            newer.rotate_right(1);
            if let Some(first) = newer.first_mut() {
                *first = Some(place);
            }
        }
        self
    }
}

impl From<CueStep> for CueSteps {
    /// The row of the cue stack of the play shows `step`, and each row below it Cue 1.
    fn from(step: CueStep) -> Self {
        let mut cues = [0; LEVELS];
        cues[0] = step.cue;
        Self {
            cues,
            row: 0,
            at: step.at.map(Since::from),
            starts: Default::default(),
            chases: Default::default(),
        }
    }
}

/// A row of Go and Back in the cell of a play (A 147): its level, 0 for the row of the cue
/// stack of the play, and the cue stack that it steps.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CueRow {
    pub level: u8,
    pub look: u16,
}

/// A row of Go and Back of a play in a picture (A 147): the cue stack that it steps, its
/// active cue and the cue that its Go starts next, counted from 0. `next` is `None` when Go
/// starts no cue.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct StepRow {
    pub look: u16,
    pub cue: u16,
    pub next: Option<u16>,
}

/// As the commands count: the cue and the next cue from 1.
impl Serialize for StepRow {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut row = serializer.serialize_struct("StepRow", 3)?;
        row.serialize_field("look", &self.look)?;
        row.serialize_field("cue", &(u32::from(self.cue) + 1))?;
        row.serialize_field("next", &self.next.map(|next| u32::from(next) + 1))?;
        row.end()
    }
}

/// The cue that Go starts after the cue `cue` of a cue stack with cue timing and `cues`
/// cues, both counted from 0: the next cue, and after the last cue Cue 1 (A 56, A 146).
pub fn next_cue(cue: u16, cues: u16) -> u16 {
    cue.saturating_add(1) % cues.max(1)
}

/// The cue of each row of Go and Back after a Go in the row `row`, whose cue stack has `cues`
/// cues (A 55, A 60): `None` for a row past the last one.
pub fn rows_after_go(rows: [u16; LEVELS], (row, cues): (u8, u16)) -> Option<[u16; LEVELS]> {
    rows_after(rows, row, |cue| next_cue(cue, cues))
}

/// As [`rows_after_go`], after a Back: before Cue 1 comes the last cue (A 55).
pub fn rows_after_back(rows: [u16; LEVELS], (row, cues): (u8, u16)) -> Option<[u16; LEVELS]> {
    rows_after(rows, row, |cue| {
        cue.checked_sub(1).unwrap_or_else(|| cues.saturating_sub(1))
    })
}

/// The row `row` shows the cue `next` gives from the cue that it shows, and each row below it
/// shows Cue 1 again (A 60).
fn rows_after(
    mut rows: [u16; LEVELS],
    row: u8,
    next: impl FnOnce(u16) -> u16,
) -> Option<[u16; LEVELS]> {
    let (above, below) = rows.split_at_mut_checked(usize::from(row) + 1)?;
    let cue = above.last_mut()?;
    *cue = next(*cue);
    below.fill(0);
    Some(rows)
}

/// A play on the tick thread: which look, its priority level, where it is, its start order,
/// the elapsed count of the clock at its start (its own beat is the clock's less this), the
/// time of its start (its Fade in counts from it), its beats since then (CHASE-BEATS), whether
/// it has no Fade in (A 42), when the press on a button that started it becomes a long press
/// (A 42), how much of the intensity of its cue shows, 255 full (A 45), the cue of each of its rows of Go and Back
/// with cue timing (A 55, A 147), and in a picture each row with its cue and the cue that Go
/// starts next (A 146). A waiting play takes its order and start at its launch; until then
/// `order` is its request's.
#[derive(Clone, Copy, Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Play {
    pub play: PlayId,
    pub look: u16,
    pub priority: PriorityLevel,
    /// The picture has the answer that the window needs: whether it waits for its Start.
    #[serde(rename = "waits", serialize_with = "whether_it_waits")]
    #[cfg_attr(feature = "ts", ts(rename = "waits", type = "boolean"))]
    pub state: PlayState,
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub order: u64,
    /// In beats, as the picture shows it.
    #[serde(serialize_with = "in_beats")]
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub start: BeatTime,
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub begun: Duration,
    /// Its beats since its start, for a cue stack with the Time unit Beats (CHASE-BEATS).
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    beats: BeatCount,
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub at_once: bool,
    /// While the press on a button that started it is down: the time when the press
    /// becomes a long press and its Fade in ends (A 42).
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub long_press: Option<Duration>,
    /// The level of the fader of its cue stack: the picture shows it.
    pub level: u8,
    /// The cue of each row of Go and Back (A 55, A 147).
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub steps: CueSteps,
    /// Each row of Go and Back, from the row of its cue stack, with its active cue and the
    /// cue that Go starts next, counted from 1 as in the commands: the picture shows them
    /// (A 58, A 146, A 147). A play of a cue stack with chase timing has none. Only a
    /// picture has them: the tick sets them from the plan of the play when it publishes the
    /// state ([`Plays::with_rows`]).
    #[serde(serialize_with = "in_rows")]
    #[cfg_attr(
        feature = "ts",
        ts(type = "Array<{ look: number, cue: number, next: number | null }>")
    )]
    pub rows: [Option<StepRow>; LEVELS],
    /// Whether it plays the show of the open song (SONG-PLAY-RUN): then it samples at the
    /// Playhead and not at the time since it began, and its `look` is 0, because the show is
    /// no saved look. A picture does not show it: Running shows the cue stacks of Execute.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub song: bool,
}

impl Play {
    /// The time and the beats since its start, at `now` on `clock`.
    pub(crate) fn since(&self, clock: &Clock, now: Duration) -> Since {
        self.beats.since(clock, self.begun, now)
    }
}

fn in_rows<S: serde::Serializer>(
    rows: &[Option<StepRow>; LEVELS],
    serializer: S,
) -> Result<S::Ok, S::Error> {
    serializer.collect_seq(rows.iter().flatten())
}

fn whether_it_waits<S: serde::Serializer>(
    state: &PlayState,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    serializer.serialize_bool(state.waits())
}

fn in_beats<S: serde::Serializer>(count: &BeatTime, serializer: S) -> Result<S::Ok, S::Error> {
    serializer.serialize_f64(count.beats())
}

/// The start orders kept for launches at the instant the clock is at: `next` is the
/// one the next launch takes, `end` the first a command sent at this instant took.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Launches {
    next: u64,
    end: u64,
}

impl Launches {
    /// The orders from `order` on kept for the launches of a new instant, and the order
    /// its first command takes.
    pub const fn from(order: u64) -> (Self, u64) {
        let end = order.saturating_add(PLAYS as u64);
        (Self { next: order, end }, end)
    }

    /// The start order of a launch asked for at `asked`.
    fn take(&mut self, asked: u64) -> u64 {
        if asked >= self.end {
            return asked;
        }
        let order = self.next;
        // no more than PLAYS launches at one instant: each play launches once
        self.next = self.next.saturating_add(1).min(self.end.saturating_sub(1));
        order
    }
}

/// Every play, by slot.
#[derive(Clone, Copy, Debug)]
pub struct Plays([Option<Play>; PLAYS]);

impl Plays {
    pub const NONE: Self = Self([None; PLAYS]);

    /// `play` starts in its slot at `priority`, asked for as start order `order`, in place
    /// of whatever played there: now, beat zero at the frame `now`, or waiting for the
    /// first beat or bar `when` names on or after the time it was sent. A beat the grid
    /// already reached plays at once, from the frame `now`. With `at_once` it has no Fade in.
    /// It offers `level` of the intensity of its cue.
    pub fn start(
        &mut self,
        (play, look, priority): (PlayId, u16, PriorityLevel),
        (when, at_once, level): (When, bool, u8),
        clock: &Clock,
        now: Duration,
        (order, launches): (u64, &mut Launches),
    ) {
        let waits = (clock.next(when)).filter(|&beat| !clock.reached(clock.due(beat, when)));
        let state = PlayState::start(waits.map(|beat| Waits { beat, when }));
        if let Some(slot) = self.0.get_mut(play.slot()) {
            *slot = Some(Play {
                play,
                look,
                priority,
                state,
                order,
                start: clock.beat_at(now),
                begun: now,
                beats: BeatCount::start(clock, now, when != When::Now),
                at_once,
                long_press: None,
                level,
                steps: CueSteps::default(),
                rows: [None; LEVELS],
                song: false,
            });
        }
        self.launch(clock, launches);
    }

    /// Every waiting play whose beat the grid reached by now plays, in the order of their
    /// beats, then of their requests: each takes its start order from `launches` and
    /// starts at its crossing.
    pub fn launch(&mut self, clock: &Clock, launches: &mut Launches) {
        while let Some(play) = self
            .0
            .iter_mut()
            .flatten()
            .filter_map(|play| match play.state.0 {
                Stage::Waiting(Waits { beat, when }) => {
                    let due = clock.due(beat, when);
                    clock.reached(due).then_some((due, play))
                }
                Stage::Playing | Stage::Kept | Stage::FadingOut(_) => None,
            })
            .min_by_key(|(beat, play)| (*beat, play.order))
            .map(|(beat, play)| {
                play.begun = clock.crossing(beat);
                play.start = clock.beat_at(play.begun);
                play.beats = BeatCount::start(clock, play.begun, true);
                play
            })
        {
            play.state = PlayState::reached(PlayEvent::Launch);
            play.order = launches.take(play.order);
        }
    }

    /// The plays started at once since the clock was last at the frame `now`, kept or
    /// not, begin at it on `clock`, which changed tempo since they were asked for: beat
    /// zero in their applying frame. The beats of each other play go to the grid
    /// ([`BeatCount::follow`]).
    pub fn begin_at(&mut self, clock: &Clock, now: Duration) {
        let settled = clock.beat_at(clock.at());
        for play in self.0.iter_mut().flatten() {
            // a start past the clock's count is one made for the frame ahead; a waiting
            // play takes its start at its launch
            if play.start.after(settled) {
                play.start = clock.beat_at(now);
                play.beats = play.beats.again(clock, now);
            } else {
                play.beats = play.beats.follow(clock);
            }
        }
    }

    /// `stop` takes place at the frame `since` of `clock`, as the table says. A play that waits ends.
    /// A kept play and a play in its Fade out go on, and only a Release ends them.
    pub fn stop(&mut self, stop: Stop, (clock, since): (&Clock, Duration)) {
        match stop.way {
            StopWay::Keep => self.on(stop.play, |_| PlayEvent::Keep),
            StopWay::FadeOut(time) => self.on(stop.play, |now| {
                PlayEvent::FadeOut(Fade {
                    since,
                    time,
                    at: now.since(clock, since),
                })
            }),
            StopWay::Release => {
                self.release(stop.play);
            }
        }
    }

    /// `play` goes on as the table says after `event` ([`PlayState::after`]), if it is there.
    fn on(&mut self, play: PlayId, event: impl FnOnce(&Play) -> PlayEvent) {
        if let Some(slot) = self.0.get_mut(play.slot())
            && let Some(now) = slot
            && now.play == play
        {
            match now.state.after(event(now)) {
                Some(state) => now.state = state,
                None => *slot = None,
            }
        }
    }

    /// The rest of the Fade in of `play` goes, if it waits or plays (A 42). A kept play and
    /// a play in its Fade out keep their values.
    pub fn end_fade_in(&mut self, play: PlayId) {
        if let Some(Some(now)) = self.0.get_mut(play.slot())
            && now.play == play
            && now.state.takes_stop()
        {
            now.at_once = true;
        }
    }

    /// The press on a button that started `play` becomes a long press at `at`, if the play
    /// is there. `None`: the press was a tap, and the play keeps its Fade in (A 42).
    pub fn long_press(&mut self, play: PlayId, at: Option<Duration>) {
        if let Some(Some(now)) = self.0.get_mut(play.slot())
            && now.play == play
        {
            now.long_press = at;
        }
    }

    /// Each press on a button that is a long press by `at` ends the Fade in of the play that
    /// it started, if the play waits or plays (A 42).
    pub fn pressed_long(&mut self, at: Duration) {
        for play in self.0.iter_mut().flatten() {
            if play.long_press.is_some_and(|long| long <= at) {
                play.long_press = None;
                if play.state.takes_stop() {
                    play.at_once = true;
                }
            }
        }
    }

    /// `play` offers `level` of the intensity of its cue, if it is there (A 45). It keeps its
    /// start order.
    pub fn set_level(&mut self, play: PlayId, level: u8) {
        if let Some(Some(now)) = self.0.get_mut(play.slot())
            && now.play == play
        {
            now.level = level;
        }
    }

    /// The row `row` of `play`, whose cue stack has `cues` cues, starts its next cue at the
    /// frame `now` of the clock, after the last cue Cue 1, if it plays (A 55, A 56, A 147). It takes the
    /// start order `order`: it is the latest (M17). Whether it did.
    pub fn go(&mut self, press: RowPress, now: (&Clock, Duration), order: u64) -> bool {
        self.step(press, now, rows_after_go)
            .map(|stepped| stepped.order = order)
            .is_some()
    }

    /// The row `row` of `play`, whose cue stack has `cues` cues, starts the cue before at the
    /// frame `now` of the clock, before Cue 1 the last cue, if it plays (A 55, A 56, A 147). It keeps its
    /// start order.
    pub fn back(&mut self, press: RowPress, now: (&Clock, Duration)) {
        self.step(press, now, rows_after_back);
    }

    /// The rows of `play` show the cues that `after` gives from the cues that they show, from
    /// the frame `now`, if it plays, after a press in the row `row`.
    fn step(
        &mut self,
        press: RowPress,
        (clock, now): (&Clock, Duration),
        after: impl FnOnce([u16; LEVELS], (u8, u16)) -> Option<[u16; LEVELS]>,
    ) -> Option<&mut Play> {
        let stepped = self
            .0
            .get_mut(press.play.slot())?
            .as_mut()
            .filter(|held| held.play == press.play && held.state.plays())?;
        stepped.steps.cues = after(stepped.steps.cues, press.step())?;
        stepped.steps.row = press.row.level;
        stepped.steps.at = Some(stepped.since(clock, now));
        Some(stepped)
    }

    /// `play` ends, if it is still there. Whether it did.
    pub fn release(&mut self, play: PlayId) -> bool {
        match self.0.get_mut(play.slot()) {
            Some(slot) if slot.is_some_and(|now| now.play == play) => {
                *slot = None;
                true
            }
            _ => false,
        }
    }

    /// Every play of `look` takes the priority level `priority` (M16). The show of the open
    /// song is no look.
    pub fn prioritise(&mut self, look: u16, priority: PriorityLevel) {
        for play in (self.0.iter_mut().flatten()).filter(|play| play.look == look && !play.song) {
            play.priority = priority;
        }
    }

    /// `play` shows `cues` from its start, one cue for each row of Go and Back, counted from 0
    /// (A 213). No press came yet, so the Fade in counts from the start.
    pub fn show_cues(&mut self, play: PlayId, cues: [u16; LEVELS]) {
        if let Some(Some(now)) = self.0.get_mut(play.slot())
            && now.play == play
        {
            now.steps.cues = cues;
        }
    }

    /// The beats of `play`, which started now, go to the beat, as with Start Beat (CHASE-BEATS).
    pub fn count_on_beat(&mut self, play: PlayId, clock: &Clock) {
        if let Some(Some(now)) = self.0.get_mut(play.slot())
            && now.play == play
        {
            now.beats = BeatCount::start(clock, now.begun, true);
        }
    }

    /// `play` shows its cues as `steps` gives them.
    pub fn set_steps(&mut self, play: PlayId, steps: CueSteps) {
        if let Some(Some(now)) = self.0.get_mut(play.slot())
            && now.play == play
        {
            now.steps = steps;
        }
    }

    /// `play` plays the show of the open song: it samples at the Playhead (SONG-PLAY-RUN).
    pub fn follow_playhead(&mut self, play: PlayId) {
        if let Some(Some(now)) = self.0.get_mut(play.slot())
            && now.play == play
        {
            now.song = true;
        }
    }

    /// Every play for which `ends` holds ends.
    pub fn release_where(&mut self, ends: impl Fn(&Play) -> bool) {
        for slot in &mut self.0 {
            if slot.is_some_and(|play| ends(&play)) {
                *slot = None;
            }
        }
    }

    /// The play using this reserved slot on the tick thread.
    pub fn at(&self, slot: usize) -> Option<Play> {
        self.0.get(slot).copied().flatten()
    }

    /// Whether a new plan for `play` installs ([`PlayState::takes_plan`]): not when it ended or
    /// another play has its slot. Then the plan goes back.
    pub fn takes_plan(&self, play: PlayId) -> bool {
        self.at(play.slot())
            .is_some_and(|now| now.play == play && now.state.takes_plan())
    }

    /// Whether a play is in `slot`.
    pub fn has(&self, slot: usize) -> bool {
        self.0.get(slot).is_some_and(Option::is_some)
    }

    /// The plays, by slot, also those in their Fade out.
    pub fn iter(&self) -> impl Iterator<Item = &Play> {
        self.0.iter().flatten()
    }

    /// The plays for a picture, each with its rows of Go and Back (A 147). `rows` gives the
    /// rows of a play from its plan, each with the cue that Go starts next in it (A 146).
    /// Go starts no cue in a play that does not step.
    pub fn with_rows<I: IntoIterator<Item = StepRow>>(mut self, rows: impl Fn(&Play) -> I) -> Self {
        for play in self.0.iter_mut().flatten() {
            let steps = play.state.plays();
            let mut each = rows(play).into_iter().map(|row| StepRow {
                next: row.next.filter(|_| steps),
                ..row
            });
            play.rows = core::array::from_fn(|_| each.next());
        }
        self
    }

    /// The plays the Mixer hears, playing, kept or in their Fade out, from the lowest: the show
    /// of the open song, then by priority level, then by start order. So a play that fades blends
    /// with what the plays below it offer.
    pub fn sounding(&self) -> impl Iterator<Item = Play> {
        let mut plays = self.0;
        plays.sort_unstable_by_key(|play| play.map(|play| (!play.song, play.priority, play.order)));
        (plays.into_iter().flatten()).filter(|play| play.state.sounds())
    }
}

/// The plays of the cue stacks that run, without the show of the open song ([`Play::song`]).
impl Serialize for Plays {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_seq(self.iter().filter(|play| !play.song && play.state.runs()))
    }
}
