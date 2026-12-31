//! saved cue stacks and the plays of them, as the tick thread keeps them: fixed in size.
//!
//! Where a play is, what each event does to it and each answer about it are in [`PlayState`]. A new
//! plan for a play installs only where [`Plays::takes_plan`] says so.
//!
//! A stop the Mixer would keep cancels a waiting play: it ends, and its plan goes back.
//! The front cannot tell whether the stop came before the launch: it books the play as
//! kept until the tick thread says it ended (`engine`).
//!
//! Start orders: a later start wins. Each instant the clock reaches keeps [`ORDERS`] orders
//! before the commands sent at it ([`Launches`]): a launch at that instant takes the next,
//! unless its request was sent at that instant too, then it keeps its request's order. So
//! starts at one instant go by the order they were asked in, launches first.
//!
//! The Mixer reads one source sample per sounding play. A natural end or stop can
//! freeze that sample. The Mixer owns priority level, start order and the end rules.

use crate::clock::{BeatCount, BeatTime, Clock, Since, When, whole_nanos};
use crate::mix::{End, stops};
use crate::{BeatGrid, MixRules, TimeUnit};
use alloc::vec::Vec;
use core::time::Duration;
use serde::{Deserialize, Serialize};

/// The most rows of Go and Back that a play keeps: the row of its cue stack and one row for
/// each level of reference to a cue stack with cue timing below it (A 147). A cue stack with
/// cue timing at a deeper level gets no row: it stays on Cue 1.
pub const LEVELS: usize = 8;

/// The most starts of cues that a play keeps ([`ActiveCues::starts`]): 2 for each of the first 2
/// levels of a cue that refers to a cue stack.
pub const CUE_STARTS: usize = 4;

/// The most cue stacks whose place a play keeps after a change of their cues
/// ([`ActiveCues::chases`]): one for each of the first levels of reference that show.
pub const CHASES: usize = LEVELS;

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
    pub slot: u32,
    pub generation: u32,
}

impl PlayId {
    pub fn new(slot: usize, generation: u32) -> Option<Self> {
        Some(Self {
            slot: u32::try_from(slot).ok()?,
            generation,
        })
    }

    pub const fn slot(self) -> usize {
        self.slot as usize
    }

    /// Returns the play that a pad press starts. This is the statechart of the play of a
    /// pad (`docs/design/slice.md`). It uses the slot that holds the same cue stack, playing or
    /// kept. If there is none, it uses the first free slot, or a new one after the last. The generation is `last` plus
    /// one, and never 0. `slots` gives what plays in each slot: a cue stack, or the show of a
    /// song.
    pub fn next<T, I>(slots: I, stack: T, last: u32) -> Self
    where
        T: Copy + PartialEq,
        I: Iterator<Item = Option<T>> + Clone,
    {
        let slot = slots
            .clone()
            .position(|held| held == Some(stack))
            .or_else(|| slots.clone().position(|held| held.is_none()))
            .unwrap_or_else(|| slots.count());
        Self {
            slot: slot as u32,
            generation: last.wrapping_add(1).max(1),
        }
    }
}

/// The cue that a play of a cue stack with cue timing shows (A 55): the index of the cue,
/// Cue 1 at 0, and the time from the start of the play to the last press on Go or Back.
/// At the start it shows Cue 1, and no press came yet.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct GoCue {
    pub cue: u16,
    pub at: Option<Duration>,
}

/// The cue of each row of Go and Back of a play (A 55, A 147): the row of its cue stack
/// first, then the row of each level of reference to a cue stack with cue timing, and the
/// last press on Go or Back. The plan of the play gives the cue stack of each row.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ActiveCues {
    /// The cue of each row, counted from 0. A press in a row sets each row below it to Cue 1,
    /// because the cue that refers to its cue stack starts again (A 60).
    pub cues: [u16; LEVELS],
    /// The row of the last press or of the last cue that came by itself, counted from 0.
    pub row: u8,
    /// The time and the beats from the start of the play to the last press, or to the moment at which a
    /// cue came by itself after it (`from`). The cue of its row and the cue of each row below it start
    /// there. At the start no press came yet. In the values
    /// of a take, the time at which the hand let them go: those up to it are gone.
    pub at: Option<Since>,
    /// The start of the cue of each row, from the start of the play: its Hold counts from there.
    pub since: [Since; LEVELS],
    /// The cue of each row before the last cue came by itself, at the end of the Hold of the cue before
    /// it: the cue of `row` fades in from them. `None` after a press.
    pub from: Option<[u16; LEVELS]>,
    /// The start of the cue that shows and of the cue before it, from the start of the play, for
    /// the first levels of reference between cue stacks with 2 Time units (CHASE-BEATS). A start
    /// keeps the time and the beats that it had when its cue came, so a new tempo moves no cue.
    /// The tick sets them from the plan of the play ([`crate::State::set_active`]).
    pub starts: [Since; CUE_STARTS],
    /// The place of each cue stack whose cues or Speed changed while the play showed it, the last
    /// change first.
    pub chases: [Option<ChasePlace>; CHASES],
    /// The Fade in of the cue that started last, in the Time unit of the cue stack, when the start or the
    /// press has its own: a cue of a song can say how its cue stack fades in, and Record shows the new cue
    /// at once.
    pub fade_in: Option<Duration>,
}

/// The place in the chase of the cue stack `stack`, which started at `start`, after a change of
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
    stack: u16,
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
        (stack, unit): (u16, TimeUnit),
        [start, at]: [Since; 2],
        [place, light]: [Duration; 2],
        (waits_on, begins): (Option<usize>, bool),
    ) -> Self {
        Self {
            stack,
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

impl ActiveCues {
    /// The cues after a press at `at` in a row, which has the cues that `after` gives for `step`: the
    /// row, and how many cues its cue stack has. `None` for a row past the last one.
    pub fn stepped(
        self,
        after: impl FnOnce([u16; LEVELS], (u8, u16)) -> Option<[u16; LEVELS]>,
        step: (u8, u16),
        at: Since,
    ) -> Option<Self> {
        let cues = after(self.cues, step)?;
        let (row, _) = step;
        Some(Self { cues, ..self }.restart(row, at))
    }

    /// The cues after the next cue of a row came by itself at `at` ([`Self::stepped`]).
    pub fn goes_on(self, step: (u8, u16), at: Since) -> Option<Self> {
        let from = Some(self.cues);
        let next = self.stepped(rows_after_go, step, at)?;
        Some(Self { from, ..next })
    }

    /// The cue of the row `row` starts at `at`, as after a press.
    pub fn restart(self, row: u8, at: Since) -> Self {
        let next = Self {
            row,
            at: Some(at),
            from: None,
            fade_in: None,
            ..self
        };
        next.start_from(row, at)
    }

    /// The cue of the row `row` and of each row below it starts at `at`.
    pub fn start_from(mut self, row: u8, at: Since) -> Self {
        for since in self.since.iter_mut().skip(row.into()) {
            *since = at;
        }
        self
    }

    /// The place of the chase of the cue stack `stack` that started at `start`, in `unit`. `None`
    /// when its cues did not change since then.
    pub fn chase(&self, stack: Option<u16>, start: Since, unit: TimeUnit) -> Option<&ChasePlace> {
        let start = whole_nanos(start.of(unit));
        (self.chases.iter().flatten())
            .find(|each| (Some(each.stack), each.unit, each.start) == (stack, unit, start))
    }

    /// The active cues after a change of the cues of the chase `place`, while the cue stacks `shows`
    /// show. When there is no room, the oldest place of a cue stack that does not show gives way.
    pub fn with_chase(mut self, place: ChasePlace, shows: &[Option<u16>]) -> Self {
        let own = |each: &Option<ChasePlace>| each.is_none_or(|each| each.stack == place.stack);
        let dark =
            |each: &Option<ChasePlace>| each.is_some_and(|each| !shows.contains(&Some(each.stack)));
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

impl From<GoCue> for ActiveCues {
    /// The row of the cue stack of the play shows the cue of `go`, and each row below it Cue 1.
    fn from(go: GoCue) -> Self {
        let mut cues = [0; LEVELS];
        cues[0] = go.cue;
        Self {
            cues,
            row: 0,
            at: go.at.map(Since::from),
            since: [go.at.map(Since::from).unwrap_or_default(); LEVELS],
            from: None,
            starts: Default::default(),
            chases: Default::default(),
            fade_in: None,
        }
    }
}

/// A row of Go and Back in the cell of a play (A 147): its level, 0 for the row of the cue
/// stack of the play, and the cue stack that it steps.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CueRow {
    pub level: u8,
    pub stack: u16,
}

/// A row of Go and Back of a play in a picture (A 147): the cue stack that it steps, its
/// active cue and the cue that its Go starts next, counted from 0. `next` is `None` when Go
/// starts no cue.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ActiveRow {
    pub stack: u16,
    pub cue: u16,
    pub next: Option<u16>,
}

/// As the commands count: the cue and the next cue from 1.
impl Serialize for ActiveRow {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut row = serializer.serialize_struct("ActiveRow", 3)?;
        row.serialize_field("stack", &self.stack)?;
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

/// A play on the tick thread: which cue stack, its priority level, where it is, its start order,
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
    // 0 for the show of a song: `stack` gives the answer.
    stack: u16,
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
    pub active: ActiveCues,
    /// Each row of Go and Back, from the row of its cue stack, with its active cue and the
    /// cue that Go starts next, counted from 1 as in the commands: the picture shows them
    /// (A 58, A 146, A 147). A play of a cue stack with chase timing has none. Only a
    /// picture has them: the tick sets them from the plan of the play when it publishes the
    /// state ([`Plays::set_rows`]).
    #[serde(serialize_with = "in_rows")]
    #[cfg_attr(
        feature = "ts",
        ts(type = "Array<{ stack: number, cue: number, next: number | null }>")
    )]
    pub rows: [Option<ActiveRow>; LEVELS],
    /// The cue of its cue stack that shows, counted from 1, also with chase timing. Only a picture has it,
    /// as the rows.
    pub cue: Option<u32>,
    /// How long this cue still stays, in whole seconds or beats, as its cue stack counts: the next one comes by
    /// itself then. `None` for a cue that waits for Go. Only a picture has it, as the rows.
    pub next_in: Option<u32>,
    /// This cue is still in its Fade in. Only a picture has it, as the rows.
    pub fades: bool,
    /// The audio hash of the song whose show it plays (SONG-PLAY-RUN, DECK-SHOWS): then it samples
    /// at the Playhead of the song and not at the time since it began, and it has no cue stack
    /// ([`Self::stack`]). The song can be the open song, a song on a deck, or both, one after
    /// the other: the play goes on ([`crate::State::is_open`]). A picture does not show it: Running
    /// shows the cue stacks of Execute.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub song: Option<[u8; 32]>,
    /// Whether something plays at some time of the song. The tick sets it from the plan of the play
    /// ([`crate::State::set_song_plan`]).
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub(crate) has_cues: bool,
    /// The beat grid of the song that the plan counts on, as `has_cues`. `None` for a song with no grid.
    #[serde(skip)]
    #[cfg_attr(feature = "ts", ts(skip))]
    pub(crate) grid: Option<BeatGrid>,
}

impl Play {
    /// The cue stack that it plays: `None` for the show of a song, which is no saved cue stack.
    pub fn stack(&self) -> Option<u16> {
        self.song.is_none().then_some(self.stack)
    }

    /// The time and the beats since its start, at `now` on `clock`.
    pub(crate) fn since(&self, clock: &Clock, now: Duration) -> Since {
        self.beats.since(clock, self.begun, now)
    }
}

fn in_rows<S: serde::Serializer>(
    rows: &[Option<ActiveRow>; LEVELS],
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

/// The start orders kept for the launches of 1 instant: more than there are numbers for a slot.
const ORDERS: u64 = 1 << 16;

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
        let end = order.saturating_add(ORDERS);
        (Self { next: order, end }, end)
    }

    /// The start order of a launch asked for at `asked`.
    fn take(&mut self, asked: u64) -> u64 {
        if asked >= self.end {
            return asked;
        }
        let order = self.next;
        // each play launches once, and there are more orders than slots
        self.next = self.next.saturating_add(1).min(self.end.saturating_sub(1));
        order
    }
}

/// Every play, by slot.
#[derive(Clone, Debug, Default)]
pub struct Plays {
    slots: Vec<Option<Play>>,
    /// Whether a play can wait for its beat, and whether a press can become a long press: only then does
    /// each command look through the plays for them.
    waits: bool,
    presses: bool,
    /// Memory to put the launches of 1 instant in order: the beat, the start order and the slot.
    due: Vec<(u64, u64, usize)>,
}

impl Plays {
    /// Goes on in the memory of `room`, which is longer, and leaves its own there.
    pub(crate) fn take_room(&mut self, room: &mut Self) {
        for (own, new) in self.slots.iter().zip(&mut room.slots) {
            *new = *own;
        }
        (room.waits, room.presses) = (self.waits, self.presses);
        core::mem::swap(self, room);
    }

    /// Room for `count` plays.
    pub(crate) fn new(count: usize) -> Self {
        Self {
            slots: alloc::vec![None; count],
            due: Vec::with_capacity(count),
            ..Self::default()
        }
    }

    pub(crate) fn room(&self) -> usize {
        self.slots.len()
    }

    /// The plays of `from`, in this memory.
    pub(crate) fn copy(&mut self, from: &Self) {
        for (slot, play) in self.slots.iter_mut().enumerate() {
            *play = from.at(slot).copied();
        }
        (self.waits, self.presses) = (from.waits, from.presses);
    }

    /// `play` starts in its slot at `priority`, asked for as start order `order`, in place
    /// of whatever played there: now, beat zero at the frame `now`, or waiting for the
    /// first beat or bar `when` names on or after the time it was sent. A beat the grid
    /// already reached plays at once, from the frame `now`. With `at_once` it has no Fade in.
    /// It offers `level` of the intensity of its cue.
    pub fn start(
        &mut self,
        (play, stack, priority): (PlayId, u16, PriorityLevel),
        (when, at_once, level): (When, bool, u8),
        clock: &Clock,
        now: Duration,
        (order, launches): (u64, &mut Launches),
    ) {
        let waits = (clock.next(when)).filter(|&beat| !clock.reached(clock.due(beat, when)));
        self.waits |= waits.is_some();
        let state = PlayState::start(waits.map(|beat| Waits { beat, when }));
        if let Some(slot) = self.slots.get_mut(play.slot()) {
            *slot = Some(Play {
                play,
                stack,
                priority,
                state,
                order,
                start: clock.beat_at(now),
                begun: now,
                beats: BeatCount::start(clock, now, when != When::Now),
                at_once,
                long_press: None,
                level,
                active: ActiveCues::default(),
                rows: [None; LEVELS],
                cue: None,
                next_in: None,
                fades: false,
                song: None,
                has_cues: false,
                grid: None,
            });
        }
        self.launch(clock, launches);
    }

    /// Every waiting play whose beat the grid reached by now plays, in the order of their
    /// beats, then of their requests: each takes its start order from `launches` and
    /// starts at its crossing.
    pub fn launch(&mut self, clock: &Clock, launches: &mut Launches) {
        if !core::mem::take(&mut self.waits) {
            return;
        }
        for (slot, play) in self.slots.iter().enumerate() {
            if let Some(play) = play
                && let Stage::Waiting(Waits { beat, when }) = play.state.0
            {
                let due = clock.due(beat, when);
                if clock.reached(due) {
                    self.due.push((due, play.order, slot));
                } else {
                    self.waits = true;
                }
            }
        }
        self.due.sort_unstable();
        for (beat, _, slot) in self.due.drain(..) {
            if let Some(Some(play)) = self.slots.get_mut(slot) {
                play.begun = clock.crossing(beat);
                play.start = clock.beat_at(play.begun);
                play.beats = BeatCount::start(clock, play.begun, true);
                play.state = PlayState::reached(PlayEvent::Launch);
                play.order = launches.take(play.order);
            }
        }
    }

    /// The plays started at once since the clock was last at the frame `now`, kept or
    /// not, begin at it on `clock`, which changed tempo since they were asked for: beat
    /// zero in their applying frame. The beats of each other play go to the grid
    /// ([`BeatCount::follow`]).
    pub fn begin_at(&mut self, clock: &Clock, now: Duration) {
        let settled = clock.beat_at(clock.at());
        for play in self.slots.iter_mut().flatten() {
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
        if let Some(slot) = self.slots.get_mut(play.slot())
            && let Some(now) = slot
            && now.play == play
        {
            match now.state.after(event(now)) {
                Some(state) => now.state = state,
                None => *slot = None,
            }
        }
    }

    /// The press on a button that started `play` becomes a long press at `at`, if the play
    /// is there. `None`: the press was a tap, and the play keeps its Fade in (A 42).
    pub fn long_press(&mut self, play: PlayId, at: Option<Duration>) {
        if let Some(Some(now)) = self.slots.get_mut(play.slot())
            && now.play == play
        {
            now.long_press = at;
            self.presses |= at.is_some();
        }
    }

    /// Each press on a button that is a long press by `at` ends the Fade in of the play that
    /// it started, if the play waits or plays (A 42).
    pub fn pressed_long(&mut self, at: Duration) {
        if !core::mem::take(&mut self.presses) {
            return;
        }
        for play in self.slots.iter_mut().flatten() {
            if play.long_press.is_some_and(|long| long <= at) {
                play.long_press = None;
                if play.state.takes_stop() {
                    play.at_once = true;
                }
            }
            self.presses |= play.long_press.is_some();
        }
    }

    /// `play` offers `level` of the intensity of its cue, if it is there (A 45). It keeps its
    /// start order.
    pub fn set_level(&mut self, play: PlayId, level: u8) {
        if let Some(Some(now)) = self.slots.get_mut(play.slot())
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
            .slots
            .get_mut(press.play.slot())?
            .as_mut()
            .filter(|held| held.play == press.play && held.state.plays())?;
        let at = stepped.since(clock, now);
        stepped.active = stepped.active.stepped(after, press.step(), at)?;
        Some(stepped)
    }

    /// `play` ends, if it is still there. Whether it did.
    pub fn release(&mut self, play: PlayId) -> bool {
        match self.slots.get_mut(play.slot()) {
            Some(slot) if slot.is_some_and(|now| now.play == play) => {
                *slot = None;
                true
            }
            _ => false,
        }
    }

    /// `play` takes the start order `order`, if it plays: it is the latest (M17). Whether it did.
    pub fn make_latest(&mut self, play: PlayId, order: u64) -> bool {
        let now = self.slots.get_mut(play.slot()).and_then(Option::as_mut);
        now.filter(|now| now.play == play && now.state.plays())
            .map(|now| now.order = order)
            .is_some()
    }

    /// Every play of `stack` takes the priority level `priority` (M16).
    pub fn prioritise(&mut self, stack: u16, priority: PriorityLevel) {
        for play in (self.slots.iter_mut().flatten()).filter(|play| play.stack() == Some(stack)) {
            play.priority = priority;
        }
    }

    /// `play` shows `cues` from its start, one cue for each row of Go and Back, counted from 0
    /// (A 213). No press came yet, so the Fade in counts from the start.
    pub fn show_cues(&mut self, play: PlayId, cues: [u16; LEVELS]) {
        if let Some(Some(now)) = self.slots.get_mut(play.slot())
            && now.play == play
        {
            now.active.cues = cues;
        }
    }

    /// `last` goes on in its slot, where a play is.
    pub fn go_on(&mut self, last: &Play) {
        if let Some(Some(now)) = self.slots.get_mut(last.play.slot()) {
            *now = *last;
            self.waits |= last.state.waits();
            self.presses |= last.long_press.is_some();
        }
    }

    /// The play in the slot of `last` started when `last` did.
    pub fn start_as(&mut self, last: &Play) {
        if let Some(Some(now)) = self.slots.get_mut(last.play.slot()) {
            (now.start, now.begun, now.beats) = (last.start, last.begun, last.beats);
        }
    }

    /// The beats of `play`, which started now, go to the beat, as with Start Beat (CHASE-BEATS).
    pub fn count_on_beat(&mut self, play: PlayId, clock: &Clock) {
        if let Some(Some(now)) = self.slots.get_mut(play.slot())
            && now.play == play
        {
            now.beats = BeatCount::start(clock, now.begun, true);
        }
    }

    /// `play` shows its cues as `active` gives them.
    pub fn set_active(&mut self, play: PlayId, active: ActiveCues) {
        if let Some(Some(now)) = self.slots.get_mut(play.slot())
            && now.play == play
        {
            now.active = active;
        }
    }

    /// The show of a song that `play` plays has cues, or it has none, and it counts on `grid`.
    pub fn set_song_plan(&mut self, play: PlayId, has_cues: bool, grid: Option<BeatGrid>) {
        if let Some(Some(now)) = self.slots.get_mut(play.slot())
            && now.play == play
        {
            now.has_cues = has_cues;
            now.grid = grid;
        }
    }

    /// `play` plays the show of `song`: it samples at the Playhead of the song (SONG-PLAY-RUN).
    pub fn follow_playhead(&mut self, play: PlayId, song: [u8; 32]) {
        if let Some(Some(now)) = self.slots.get_mut(play.slot())
            && now.play == play
        {
            now.song = Some(song);
        }
    }

    /// Every play for which `ends` holds ends.
    pub fn release_where(&mut self, ends: impl Fn(&Play) -> bool) {
        for slot in &mut self.slots {
            if slot.as_ref().is_some_and(&ends) {
                *slot = None;
            }
        }
    }

    /// The play using this reserved slot on the tick thread.
    pub fn at(&self, slot: usize) -> Option<&Play> {
        self.slots.get(slot)?.as_ref()
    }

    /// Whether a new plan for `play` installs ([`PlayState::takes_plan`]): not when it ended or
    /// another play has its slot. Then the plan goes back.
    pub fn takes_plan(&self, play: PlayId) -> bool {
        self.at(play.slot())
            .is_some_and(|now| now.play == play && now.state.takes_plan())
    }

    /// Whether a play is in `slot`.
    pub fn has(&self, slot: usize) -> bool {
        self.slots.get(slot).is_some_and(Option::is_some)
    }

    /// The plays, by slot, also those in their Fade out.
    pub fn iter(&self) -> impl Iterator<Item = &Play> {
        self.slots.iter().flatten()
    }

    /// The plays for a picture, each with its rows of Go and Back (A 147) and the cue that shows. `rows`
    /// gives them from the plan of a play: each row with the cue that Go starts next in it (A 146), and the
    /// cue counted from 0, with how long it still stays and whether it fades. Go starts no cue in a play that does not step.
    pub fn set_rows<I: IntoIterator<Item = ActiveRow>>(
        &mut self,
        rows: impl Fn(&Play) -> (I, Option<u16>, Option<Duration>, bool),
    ) {
        for play in self.slots.iter_mut().flatten() {
            let active = play.state.plays();
            let (rows, cue, left, fades) = rows(play);
            let mut each = rows.into_iter().map(|row| ActiveRow {
                next: row.next.filter(|_| active),
                ..row
            });
            play.rows = core::array::from_fn(|_| each.next());
            play.cue = cue.map(|cue| u32::from(cue) + 1);
            play.fades = fades;
            let whole = |left: Duration| left.as_secs() + u64::from(left.subsec_nanos() > 0);
            play.next_in = left.and_then(|left| u32::try_from(whole(left)).ok());
        }
    }

    /// The plays the Mixer hears, by slot: playing, kept or in their Fade out. `lit` says whether a song
    /// plays its take, and from when on its show gives light: `None` for a show that gives none.
    pub fn sounding(
        &self,
        lit: impl Fn(&[u8; 32]) -> Option<(bool, Duration)>,
    ) -> impl Iterator<Item = &Play> {
        self.iter().filter(move |play| play.place(&lit).is_some())
    }

    /// The places of the plays of [`Self::sounding`] from the lowest, into `places`, which has room for each
    /// play: the shows of the songs, then by priority level, then by start order. So a play that fades blends
    /// with what the plays below it offer. The show with the take is above the other one, and without a take
    /// the later one.
    pub fn sort(
        &self,
        lit: impl Fn(&[u8; 32]) -> Option<(bool, Duration)>,
        places: &mut Vec<PlayPlace>,
    ) {
        places.clear();
        let room = places.capacity();
        places.extend((self.iter().filter_map(|play| play.place(&lit))).take(room));
        places.sort_unstable();
    }
}

/// The place of a play among those that the Mixer hears, the lowest first ([`Plays::sort`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct PlayPlace {
    is_stack: bool,
    /// Of the show of a song.
    lit: Option<(bool, Duration)>,
    priority: PriorityLevel,
    order: u64,
    slot: usize,
}

impl PlayPlace {
    pub const fn slot(self) -> usize {
        self.slot
    }
}

impl Play {
    /// Its place among the plays that the Mixer hears: `None` for a play that it does not hear.
    fn place(&self, lit: impl Fn(&[u8; 32]) -> Option<(bool, Duration)>) -> Option<PlayPlace> {
        let song = self.song.map(|song| lit(&song));
        (self.state.sounds() && song != Some(None)).then_some(PlayPlace {
            is_stack: self.song.is_none(),
            lit: song.flatten(),
            priority: self.priority,
            order: self.order,
            slot: self.play.slot(),
        })
    }
}

/// The plays that a picture has other than the one before it.
#[derive(Clone, Debug, Default, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct PlaysChanged {
    /// The new ones and those with another value, by slot.
    pub changed: Vec<Play>,
    /// The slots with no play now.
    pub ended: Vec<u32>,
}

impl Play {
    /// Whether a picture shows it: a cue stack that runs, and not the show of a song ([`Play::song`]).
    fn is_shown(&self) -> bool {
        self.stack().is_some() && self.state.runs()
    }

    /// Whether a picture shows the same of both.
    fn shows_same(&self, other: &Self) -> bool {
        let shown = |play: &Self| {
            let of = (play.play, play.stack, play.priority, play.state.waits());
            let cue = (play.rows, play.cue, play.next_in, play.fades);
            (of, play.start, play.level, cue)
        };
        shown(self) == shown(other)
    }
}

impl Plays {
    /// What a picture has other than the one with the plays `last`.
    pub fn since(&self, last: &Self) -> PlaysChanged {
        let shown = |plays: &Self, slot| {
            let play = plays.slots.get(slot).copied().flatten();
            play.filter(Play::is_shown)
        };
        let mut since = PlaysChanged::default();
        for slot in 0..self.slots.len().max(last.slots.len()) {
            match (shown(self, slot), shown(last, slot)) {
                (Some(now), Some(last)) if now.shows_same(&last) => {}
                (Some(now), _) => since.changed.push(now),
                (None, Some(last)) => since.ended.push(last.play.slot),
                (None, None) => {}
            }
        }
        since
    }
}

/// The plays of the cue stacks that run.
impl Serialize for Plays {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_seq(self.iter().filter(|play| play.is_shown()))
    }
}
