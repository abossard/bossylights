//! Immutable plans cross to the tick by shared ownership. A plan names lights by index
//! and holds words per field of each light: the field table (`rig::Targets`) gives each
//! light's fields on the tick, so a Move swaps the table and the plan follows. A cue
//! stack offers the words of the cue that shows, with the words of the cue before it to
//! fade from; a wave is sampled per light into the table's scratch, and each
//! word goes to the Mixer.

use alloc::{boxed::Box, collections::BTreeMap, vec::Vec};
use core::iter::once;
use core::mem::{size_of, size_of_val};
use core::time::Duration;
use engine_core::{
    ADDRESSES, AtPress, Binding, CUE_STARTS, ChannelSet, ChaseOrder, Cue, CueEntry, CueGroupEntry,
    CueSteps, Elapsed, Fade, FadeStart, Field, Light, LightNumber, Lights, Node, Program, Progress,
    Refusal, Sampled, Since, Speed, StackTiming, StepRow, Swatches, TimeUnit, Use, next_cue,
};
use rig::{LightFields, Patch, Targets, WaveBinding, Words};

/// Maximum visits booked for one wake. The engine keeps a reserve of it for the
/// programmer, a palette store and Record, and the plays get the rest.
pub const WORK_LIMIT: usize = 65_536;

/// A play reserves its frame sample and a possible terminal sample in the same wake.
pub const fn play_work(sample: usize) -> usize {
    sample.saturating_mul(2)
}

pub(crate) fn sample_work(lights: usize, visits_per_light: usize) -> Result<usize, Refusal> {
    lights
        .checked_mul(visits_per_light)
        .filter(|&sample| play_work(sample) <= WORK_LIMIT)
        .ok_or(Refusal::WorkLimit)
}

/// Maximum compiled storage in a saved revision. Queued and retired plan references
/// share the same immutable objects until their last owner lets go.
pub const PLAN_BYTES: usize = 64 * 1024 * 1024;

/// What a plan keeps of the time of a cue: its Fade in and its Hold. A plan keeps no note of
/// a cue (A 57), so a change of a note leaves the plans as they are.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Times {
    fade_in: Duration,
    hold: Duration,
}

impl Times {
    fn of(cue: &Cue) -> Self {
        Self {
            fade_in: cue.fade_in(),
            hold: cue.hold(),
        }
    }

    /// The times that the Speed of the cue stack gives (A 132): twice as long at Half, half as
    /// long at Double.
    fn at(self, speed: Speed) -> Self {
        let scaled = |time: Duration| match speed {
            Speed::Half => time.saturating_mul(2),
            Speed::Normal => time,
            Speed::Double => time / 2,
        };
        Self {
            fade_in: scaled(self.fade_in),
            hold: scaled(self.hold),
        }
    }

    /// The time from the start of the cue to the end of its Hold.
    fn length(self) -> Duration {
        self.fade_in.saturating_add(self.hold)
    }
}

/// The entries of a cue, its times and its words on the checked lights of its entries, shared
/// by static playback and timed compilation, for validating changes against held samples.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Leaf {
    entries: Box<[CueEntry]>,
    groups: Box<[CueGroupEntry]>,
    times: Times,
    pub words: Words,
}

impl Leaf {
    pub fn new(cue: &Cue, patch: &Patch) -> Result<Self, Refusal> {
        if cue.too_many() {
            return Err(Refusal::WorkLimit);
        }
        Ok(Self {
            entries: cue.as_slice().into(),
            groups: cue.groups().into(),
            times: Times::of(cue),
            words: patch.bind_cue(cue)?,
        })
    }

    fn matches(&self, patch: &Patch) -> bool {
        Cue::new(&self.entries)
            .and_then(|cue| cue.with_groups(&self.groups))
            .and_then(|cue| patch.bind_cue(&cue).ok())
            .is_some_and(|now| now == self.words)
    }
}

/// What a node shows: the words of each light bound to it come from it.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Shows {
    /// Each light of a cue and its values, sorted by light.
    Cue(Box<[(u16, Light)]>),
    Wave(Swatches),
}

impl Shows {
    /// The words that light `light` of `fields` takes from this node, after `into`: the
    /// value of a cue on each field, a wave's swatches one set after the other.
    pub fn words(&self, light: u16, fields: &LightFields, into: &mut Vec<Option<u16>>) {
        match self {
            Shows::Cue(lights) => {
                if let Some((_, values)) = lights
                    .binary_search_by_key(&light, |(at, _)| *at)
                    .ok()
                    .and_then(|at| lights.get(at))
                {
                    into.extend(fields.words(values));
                }
            }
            Shows::Wave(swatches) => {
                for colour in swatches.as_slice() {
                    let swatch = Light {
                        colour: Some(*colour),
                        ..Light::DARK
                    };
                    into.extend(fields.words(&swatch));
                }
            }
        }
    }
}

/// One light of a timed plan, by index, and its bindings sorted by node.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Target {
    pub light: u16,
    pub bindings: Box<[Binding]>,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Timed {
    pub root: usize,
    /// Stable authored IDs, sorted for checking a retained generation under the sender lock.
    pub saved: Box<[u16]>,
    pub palettes: Box<[u16]>,
    pub nodes: Box<[Node]>,
    /// What each node shows, to check a retained plan against a changed patch.
    pub shows: Box<[Shows]>,
    /// Sorted by light.
    pub targets: Box<[Target]>,
    /// The words of every binding. Equal words are kept once.
    pub words: Box<[Option<u16>]>,
    pub leaves: Box<[Leaf]>,
    pub waves: Box<[WaveBinding]>,
}

impl Timed {
    fn program(&self) -> Program<'_> {
        Program {
            root: self.root,
            nodes: &self.nodes,
            words: &self.words,
        }
    }

    /// Each light still has the words of each of its bindings: a light whose fields
    /// changed (another mode, unpatched) does not.
    fn fits(&self, patch: &Patch) -> bool {
        let mut words = Vec::new();
        self.targets.iter().all(|target| {
            let Some(fields) =
                LightNumber::new(target.light, Lights::MOST).and_then(|light| patch.fields(light))
            else {
                return false;
            };
            target.bindings.iter().all(|binding| {
                words.clear();
                let Some(show) = self.shows.get(binding.node as usize) else {
                    return false;
                };
                show.words(target.light, fields, &mut words);
                let at = binding.words as usize;
                self.words.get(at..at + words.len()) == Some(words.as_slice())
            })
        })
    }
}

/// One step of a cue stack with chase timing: the index of its cue, and the time from the
/// start of the round to the end of the Hold of the cue.
#[derive(Debug, PartialEq, Eq)]
struct Step {
    cue: usize,
    end: Duration,
}

/// A random round has this number of steps for each cue: then the same steps come again.
const RANDOM_STEPS: usize = 16;

/// What a plan needs of a saved cue stack: its cues, Cue 1 first, its order (A 52), its Speed
/// (A 132), its timing (A 54) and its Time unit (CHASE-BEATS).
pub(crate) struct StackSource<'a> {
    pub(crate) cues: Vec<&'a Cue>,
    pub(crate) order: ChaseOrder,
    pub(crate) speed: Speed,
    pub(crate) timing: StackTiming,
    pub(crate) unit: TimeUnit,
}

/// Each cue stack of the show, by look.
pub(crate) type Stacks<'a> = dyn Fn(u16) -> Result<StackSource<'a>, Refusal> + 'a;

/// When the cues of a cue stack start: with chase timing from cue to cue on time, with cue
/// timing at Go (A 54), and in the show of a song each at its song time (SONG-PLAY-RUN).
#[derive(Debug, PartialEq, Eq)]
enum Timing {
    Chase,
    Cue,
    /// The song time of each cue, Cue 1 first, in the order of time.
    Song(Box<[Duration]>),
}

impl From<StackTiming> for Timing {
    fn from(timing: StackTiming) -> Self {
        match timing {
            StackTiming::Chase => Self::Chase,
            StackTiming::Cue => Self::Cue,
        }
    }
}

/// A cue of a cue stack: its own values, or the cue stack `look` that it refers to and plays
/// (M4, A 60). The plan keeps the cue stack once, in [`Cues::shared`], for all the cues that
/// refer to it.
#[derive(Debug, PartialEq, Eq)]
enum Item {
    Own(Leaf),
    Refers { times: Times, look: u16 },
}

/// What a cue shows at one moment: the leaf whose words show, and the fade of a later cue of
/// a cue stack that it refers to: from the leaf of the cue before it, or from the value below
/// when there is none, and how far the fade is (A 63).
type Showing<'a> = (&'a Leaf, Option<(Option<&'a Leaf>, Progress)>);

impl Item {
    fn times(&self) -> Times {
        match self {
            Self::Own(leaf) => leaf.times,
            Self::Refers { times, .. } => *times,
        }
    }
}

/// A cue stack: its timing (M3, A 54), its cues, Cue 1 first, with the Fade in and the Hold
/// that its Speed gives (A 132), the steps of one round in its order with chase timing
/// (A 52), and the Fade out with which it stops after one round when it has chase timing and
/// the order One time. With cue timing it waits for Go. The Fade in and the Hold are in its
/// Time unit: with Beats, 1 s of them is 1 beat, as [`Since`] counts it (CHASE-BEATS).
#[derive(Debug, PartialEq, Eq)]
struct Stack {
    timing: Timing,
    unit: TimeUnit,
    cues: Box<[Item]>,
    steps: Box<[Step]>,
    ends: Option<Duration>,
}

impl Stack {
    /// The cue stack `look` with the cues, the order, the Speed, the timing and the Time unit
    /// from `stacks`: with chase timing and One time it stops after one round with `fade_out`. A cue that
    /// refers to a cue stack plays that cue stack with its own timing (A 60, owner
    /// 2026-12-17): `shared` takes it, once for all the cues that refer to it. `path` holds
    /// the cue stacks on the way to `look`: a cue that refers to one of them or to `look`
    /// makes a loop of references (A 61). Each cue takes its storage from `room`.
    fn compile(
        look: u16,
        fade_out: Duration,
        stacks: &Stacks<'_>,
        patch: &Patch,
        (path, room, shared): (&mut Vec<u16>, &mut usize, &mut BTreeMap<u16, Self>),
    ) -> Result<Self, Refusal> {
        let StackSource {
            cues,
            order,
            speed,
            timing,
            unit,
        } = stacks(look)?;
        path.push(look);
        let items = Self::items(cues, speed, stacks, patch, (&mut *path, room, shared))?;
        path.pop();
        Ok(Self::new(items, look, (timing, unit), (order, fade_out)))
    }

    /// The item of each cue of `cues` with the Fade in and the Hold that `speed` gives: a cue
    /// with its own values, or one that refers to a cue stack, which `shared` takes as
    /// [`Self::compile`] says. Each item takes its storage from `room`.
    fn items<'a>(
        cues: impl IntoIterator<Item = &'a Cue>,
        speed: Speed,
        stacks: &Stacks<'_>,
        patch: &Patch,
        (path, room, shared): (&mut Vec<u16>, &mut usize, &mut BTreeMap<u16, Self>),
    ) -> Result<Box<[Item]>, Refusal> {
        let cues = cues.into_iter();
        let mut items = Vec::with_capacity(cues.size_hint().0);
        for cue in cues {
            let times = Times::of(cue).at(speed);
            let item = match cue.refers_to() {
                None => Item::Own(Leaf {
                    times,
                    ..Leaf::new(cue, patch)?
                }),
                Some(to) if path.contains(&to) => return Err(Refusal::LookCycle),
                Some(to) => {
                    if !shared.contains_key(&to) {
                        let stack = Self::compile(
                            to,
                            Duration::ZERO,
                            stacks,
                            patch,
                            (&mut *path, &mut *room, &mut *shared),
                        )?;
                        shared.insert(to, stack);
                    }
                    Item::Refers { times, look: to }
                }
            };
            let bytes = match &item {
                Item::Own(leaf) => leaf.words.bytes(),
                Item::Refers { .. } => 0,
            };
            *room = room
                .checked_sub(size_of::<Item>().saturating_add(bytes))
                .ok_or(Refusal::WorkLimit)?;
            items.push(item);
        }
        Ok(items.into())
    }

    fn new(
        cues: Box<[Item]>,
        look: u16,
        (timing, unit): (StackTiming, TimeUnit),
        (order, fade_out): (ChaseOrder, Duration),
    ) -> Self {
        let length = |cue: usize| {
            cues.get(cue)
                .map_or(Duration::ZERO, |item| item.times().length())
        };
        let mut end = Duration::ZERO;
        let steps = cues_of(order, cues.len(), look)
            .into_iter()
            .map(|cue| {
                end = end.saturating_add(length(cue));
                Step { cue, end }
            })
            .collect();
        Self {
            timing: timing.into(),
            unit,
            cues,
            steps,
            ends: (timing == StackTiming::Chase && order == ChaseOrder::OneTime)
                .then_some(fade_out),
        }
    }

    /// The leaf of each cue that has its own values.
    fn leaves(&self) -> impl Iterator<Item = &Leaf> {
        self.cues.iter().filter_map(|item| match item {
            Item::Own(leaf) => Some(leaf),
            Item::Refers { .. } => None,
        })
    }

    /// What the steps, the song times and the words of the cues keep in memory.
    fn storage(&self) -> usize {
        let times = match &self.timing {
            Timing::Song(times) => size_of_val(times.as_ref()),
            Timing::Chase | Timing::Cue => 0,
        };
        size_of_val(self.steps.as_ref())
            + times
            + self.leaves().map(|leaf| leaf.words.bytes()).sum::<usize>()
    }

    /// The time of one round: the end of its last step.
    fn round(&self) -> Duration {
        self.steps.last().map_or(Duration::ZERO, |step| step.end)
    }

    /// Where the cue stack is `since` its start (A 50, A 52): the cue that shows, the cue
    /// before it, and how far the Fade in of the cue is. Each cue fades in, stays for its
    /// Hold, and then the cue of the next step starts. After the last step the round starts
    /// again, and One time stays on its last cue until its Fade out ends it. The first step
    /// has no cue before it: it fades in from the value below. A cue stack with one cue thus
    /// keeps its values, and one whose cues take no time stays on Cue 1.
    fn chase(&self, since: Duration) -> (usize, Option<usize>, Progress) {
        let round = self.round().as_nanos();
        if round == 0 {
            let time = self
                .cues
                .first()
                .map_or(Duration::ZERO, |item| item.times().fade_in);
            return (
                0,
                None,
                Progress {
                    elapsed: since,
                    time,
                },
            );
        }
        let (rounds, into) = if self.ends.is_some() && since.as_nanos() >= round {
            (0, self.round())
        } else {
            let into = u64::try_from(since.as_nanos() % round).unwrap_or(u64::MAX);
            (since.as_nanos() / round, Duration::from_nanos(into))
        };
        let last = self.steps.len().saturating_sub(1);
        let at = self
            .steps
            .partition_point(|step| step.end <= into)
            .min(last);
        let earlier = at.checked_sub(1).and_then(|before| self.steps.get(before));
        let before = match earlier {
            Some(step) => Some(step.cue),
            None => (rounds > 0)
                .then(|| self.steps.last().map(|step| step.cue))
                .flatten(),
        };
        let cue = self.steps.get(at).map_or(0, |step| step.cue);
        let fade_in = Progress {
            elapsed: into.saturating_sub(earlier.map_or(Duration::ZERO, |step| step.end)),
            time: self
                .cues
                .get(cue)
                .map_or(Duration::ZERO, |item| item.times().fade_in),
        };
        (cue, before, fade_in)
    }

    /// The Fade in of the cue `cue`.
    fn fade_in(&self, cue: usize) -> Duration {
        self.cues
            .get(cue)
            .map_or(Duration::ZERO, |item| item.times().fade_in)
    }

    /// Where the cue stack is `since` its start when no row of Go and Back steps it: with
    /// chase timing the cue of the chase ([`Self::chase`]). With cue timing it waits on Cue 1
    /// for a Go that does not come (A 55, A 147): Cue 1 fades in from the value below. The
    /// show of a song is on its cue with the latest song time at or before `since`, the
    /// Playhead, and fades in from the cue before it since that song time ([`Self::song`]).
    /// `since` is the count of `span` in the Time unit of the cue stack. The last value is the
    /// span of the cue ([`Span::cue`]).
    fn at(&self, span: Span, starts: &[Since]) -> Option<(usize, Option<usize>, Progress, Span)> {
        let since = span.of(self.unit);
        let (cue, before, fade_in) = match &self.timing {
            Timing::Chase => self.chase(since),
            Timing::Cue => (
                0,
                None,
                Progress {
                    elapsed: since,
                    time: self.fade_in(0),
                },
            ),
            Timing::Song(times) => self.song(times, since)?,
        };
        let shown = span.cue((self.unit, fade_in.elapsed), starts);
        Some((cue, before, fade_in, shown))
    }

    /// The cue of the show of a song at the Playhead `at` (SONG-PLAY-RUN, A 168): the cue with
    /// the latest song time of `times` at or before it, the cue before it, and how far its
    /// Fade in is from its song time. `None` before the first song time: no cue plays. Only the
    /// Playhead gives the cue, so the show at a place does not depend on the way there.
    fn song(&self, times: &[Duration], at: Duration) -> Option<(usize, Option<usize>, Progress)> {
        let cue = times.partition_point(|time| *time <= at).checked_sub(1)?;
        let start = times.get(cue)?;
        let fade_in = Progress {
            elapsed: at.saturating_sub(*start),
            time: self.fade_in(cue),
        };
        Some((cue, cue.checked_sub(1), fade_in))
    }
}

/// A row of Go and Back (A 147): the cue stack that it steps, its cue, counted from 0, and
/// the cue stack.
#[derive(Clone, Copy)]
struct Row<'a> {
    /// `None` for the show of a song, which is no saved cue stack.
    look: Option<u16>,
    cue: usize,
    stack: &'a Stack,
}

/// The moment before the end of a cue at which it shows its last values: longer than the
/// rounding of a time to beats and back.
const LAST: Duration = Duration::from_micros(1);

/// The start of a cue stack or of a cue and the moment that it shows, both from the start of
/// the play.
#[derive(Clone, Copy)]
struct Span {
    start: Since,
    now: Since,
}

impl Span {
    /// The count of `unit` from the start.
    const fn of(self, unit: TimeUnit) -> Duration {
        self.now.after(self.start).of(unit)
    }

    /// The span of a cue of this cue stack that started `elapsed` ago in `unit`. When its start
    /// is the start of the cue stack or one of `starts`, it takes the time and the beats from
    /// there, so a new tempo does not move it. Else the length of a beat now gives the count of
    /// the other unit (CHASE-BEATS).
    fn cue(self, (unit, elapsed): (TimeUnit, Duration), starts: &[Since]) -> Self {
        let start = self.now.before(unit, elapsed);
        let known = once(&self.start)
            .chain(starts)
            .find(|known| known.of(unit) == start.of(unit));
        Self {
            start: known.copied().unwrap_or(start),
            ..self
        }
    }
}

/// The cue that a plan shows at one moment: the cue stack of the cue, its cue, counted from
/// 0, the cue before it to fade from, how far its Fade in is, the Time unit of this Fade in,
/// the start of the cue stack, and the span of the cue.
struct Now<'a> {
    row: Row<'a>,
    before: Option<usize>,
    fade_in: Progress,
    unit: TimeUnit,
    start: Since,
    span: Span,
}

/// The cue stack of a plan with each cue stack that its cues refer to, also through other
/// cue stacks. A cue stack that many cues refer to is here once, by its number: the cues that
/// refer to it name it, and no cue holds a copy.
#[derive(Debug, PartialEq, Eq)]
struct Cues {
    top: Stack,
    /// Sorted by the number of the cue stack.
    shared: Box<[(u16, Stack)]>,
    /// Whether the cue stacks have 2 Time units (CHASE-BEATS).
    mixed: bool,
}

impl Cues {
    fn new(top: Stack, shared: BTreeMap<u16, Stack>) -> Self {
        Self {
            mixed: shared.values().any(|stack| stack.unit != top.unit),
            top,
            shared: shared.into_iter().collect(),
        }
    }

    /// The cue stack of the plan and each cue stack that it refers to, once.
    fn stacks(&self) -> impl Iterator<Item = &Stack> {
        once(&self.top).chain(self.shared.iter().map(|(_, stack)| stack))
    }

    /// Each leaf, once, also of each cue stack that a cue refers to.
    fn leaves(&self) -> impl Iterator<Item = &Leaf> {
        self.stacks().flat_map(Stack::leaves)
    }

    /// What the stacks keep in memory.
    fn storage(&self) -> usize {
        self.stacks().map(Stack::storage).sum::<usize>()
    }

    /// Whether a cue of the plan refers to the cue stack `look`, also through another cue stack.
    fn refers_to(&self, look: u16) -> bool {
        self.shared
            .binary_search_by_key(&look, |(at, _)| *at)
            .is_ok()
    }

    /// The cue stack `look`, which a cue of the plan refers to.
    fn stack(&self, look: u16) -> Option<&Stack> {
        let at = self
            .shared
            .binary_search_by_key(&look, |(at, _)| *at)
            .ok()?;
        self.shared.get(at).map(|(_, stack)| stack)
    }

    /// The rows of Go and Back of the cue stack `look` of the plan with the cue of each row
    /// from `cues` (A 147): its own row when it has cue timing, then one row for each level
    /// where the cue of the row above refers to a cue stack with cue timing. A cue stack with
    /// chase timing ends the rows: it has no Go and no Back (A 54). At most one row for each
    /// cue of `cues`. A cue past the last cue, after a change of a cue stack, shows as the
    /// last cue.
    fn rows(
        &self,
        look: Option<u16>,
        cues: impl IntoIterator<Item = u16>,
    ) -> impl Iterator<Item = Row<'_>> {
        let mut next = look
            .map(|look| (look, &self.top))
            .filter(|(_, top)| top.timing == Timing::Cue);
        cues.into_iter().map_while(move |cue| {
            let (look, stack) = next?;
            let cue = usize::from(cue).min(stack.cues.len().saturating_sub(1));
            next = match stack.cues.get(cue) {
                Some(Item::Refers { look, .. }) => self
                    .stack(*look)
                    .filter(|inner| inner.timing == Timing::Cue)
                    .map(|inner| (*look, inner)),
                Some(Item::Own(_)) | None => None,
            };
            Some(Row {
                look: Some(look),
                cue,
                stack,
            })
        })
    }

    /// The cue that the cue stack `look` of the plan shows `since` its start with `steps`.
    /// With chase timing the cue of its chase (A 50, A 52). With cue timing the cue of its
    /// deepest row of Go and Back (A 55, A 147): it fades in since the last press, in the
    /// Fade in of the cue that the press started. A cue of a row below the row of the press
    /// starts in this Fade in, so it has no Fade in of its own (A 63).
    fn now(&self, look: Option<u16>, steps: &CueSteps, since: Since) -> Option<Now<'_>> {
        let play = Span {
            start: Since::default(),
            now: since,
        };
        if self.top.timing != Timing::Cue {
            let (cue, before, fade_in, span) = self.top.at(play, &steps.starts)?;
            let row = Row {
                look,
                cue,
                stack: &self.top,
            };
            return Some(Now {
                row,
                before,
                fade_in,
                unit: self.top.unit,
                start: play.start,
                span,
            });
        }
        let (mut pressed, mut deepest) = (None, None);
        for (level, row) in self.rows(look, steps.cues).enumerate() {
            if level <= usize::from(steps.row) {
                pressed = Some(row);
            }
            deepest = Some(row);
        }
        let (pressed, row) = (pressed?, deepest?);
        let unit = pressed.stack.unit;
        let start = steps.at.unwrap_or(play.start);
        let span = Span { start, ..play };
        Some(Now {
            row,
            before: None,
            fade_in: Progress {
                elapsed: span.of(unit),
                time: pressed.stack.fade_in(pressed.cue),
            },
            unit,
            start,
            span,
        })
    }

    /// What `item` shows in its `span`. A cue that refers to a cue stack shows the cue of
    /// that cue stack, which starts with Cue 1 at the start of the cue: with chase timing it
    /// runs from cue to cue on time (A 60), and with cue timing and no row of Go and Back it
    /// stays on Cue 1 ([`Stack::at`]). A cue of that cue stack that starts in `covered`, the
    /// Fade in of the cue that refers to it in `unit`, has no Fade in of its own. Each later cue
    /// fades in its Fade in from the cue before it (A 63). Each cue stack counts in its own Time
    /// unit (CHASE-BEATS).
    fn shows<'a>(
        &'a self,
        item: &'a Item,
        span: Span,
        (covered, unit): (Duration, TimeUnit),
        starts: &[Since],
    ) -> Option<Showing<'a>> {
        let stack = match item {
            Item::Own(leaf) => return Some((leaf, None)),
            Item::Refers { look, .. } => self.stack(*look)?,
        };
        let (cue, before, fade_in, shown) = stack.at(span, starts)?;
        let inner = stack.cues.get(cue)?;
        let start = shown.start.after(span.start).of(unit);
        if start < covered {
            let covered = covered.saturating_sub(start);
            return self.shows(inner, shown, (covered, unit), starts);
        }
        let (leaf, later) = self.shows(inner, shown, (fade_in.time, stack.unit), starts)?;
        if fade_in.elapsed < fade_in.time {
            let earlier = before
                .and_then(|at| stack.cues.get(at))
                .and_then(|item| self.last(item, (span.start, shown.start), stack.unit, starts));
            Some((leaf, Some((earlier, fade_in))))
        } else {
            Some((leaf, later))
        }
    }

    /// The cue stack and its cue, counted from 0, whose own values `item` shows in its
    /// `span` ([`Self::shows`]): `at`, the cue stack and the cue of `item`, for a cue with its
    /// own values. A cue that refers to a cue stack shows the cue of that cue stack, also
    /// through other cue stacks (A 60).
    fn shown(
        &self,
        (look, cue): (Option<u16>, usize),
        item: &Item,
        span: Span,
        starts: &[Since],
    ) -> Option<(u16, usize)> {
        let to = match item {
            Item::Own(_) => return look.map(|look| (look, cue)),
            Item::Refers { look, .. } => *look,
        };
        let stack = self.stack(to)?;
        let (cue, _, _, shown) = stack.at(span, starts)?;
        self.shown((Some(to), cue), stack.cues.get(cue)?, shown, starts)
    }

    /// The leaf that `item` shows at the end of its Fade in and its Hold, which are in `unit`.
    /// Its cue stack started at `start`, and the cue after it starts at `end`. The moment is
    /// [`LAST`] before the end.
    fn last<'a>(
        &'a self,
        item: &'a Item,
        (start, end): (Since, Since),
        unit: TimeUnit,
        starts: &[Since],
    ) -> Option<&'a Leaf> {
        let ended = Span { start, now: end }.cue((unit, item.times().length()), starts);
        let last = Span {
            now: end.before(unit, LAST),
            ..ended
        };
        self.shows(item, last, (Duration::MAX, unit), starts)
            .map(|(leaf, _)| leaf)
    }

    /// The start of the cue that shows and of the cue before it, `since` the start of the play
    /// with `steps`, for the first levels of reference ([`CueSteps::starts`]).
    fn starts(&self, steps: &CueSteps, since: Since) -> Option<[Since; CUE_STARTS]> {
        let mut starts = [Since::default(); CUE_STARTS];
        let mut rest = starts.iter_mut();
        let Now {
            row,
            before,
            start,
            span,
            ..
        } = self.now(None, steps, since)?;
        let mut shows = Some((row.stack, row.cue, before, start, span));
        while let Some((stack, cue, before, start, span)) = shows {
            let earlier = before.and_then(|at| stack.cues.get(at)).map(|item| {
                let ended = Span {
                    start,
                    now: span.start,
                };
                let length = (stack.unit, item.times().length());
                ended.cue(length, &steps.starts).start
            });
            for (start, place) in once(span.start).chain(earlier).zip(rest.by_ref()) {
                *place = start;
            }
            shows = match stack.cues.get(cue)? {
                Item::Refers { look, .. } => {
                    let stack = self.stack(*look)?;
                    let (cue, before, _, shown) = stack.at(span, &steps.starts)?;
                    Some((stack, cue, before, span.start, shown))
                }
                Item::Own(_) => None,
            };
        }
        Some(starts)
    }
}

/// Each word of `leaf` on its field through `targets`, and where its Fade in starts: the word
/// of `earlier` on the same field, else the value below (A 50).
fn offer_after(
    leaf: &Leaf,
    earlier: Option<&Leaf>,
    targets: Targets<'_>,
    mut emit: impl FnMut(Field, u16, FadeStart),
) {
    match earlier {
        Some(earlier) => leaf
            .words
            .offer_from(&earlier.words, targets, |field, word, from| {
                emit(field, word, from.map_or(FadeStart::Below, FadeStart::Cue));
            }),
        None => leaf
            .words
            .offer(targets, |field, word| emit(field, word, FadeStart::Below)),
    }
}

/// The cue of each step of one round of a cue stack with `cues` cues in `order` (A 52).
/// Loop and One time play Cue 1 to the last cue. Ping-pong then plays back to Cue 2, so the
/// next round starts with Cue 1 and the first and the last cue play once at each turn.
/// Random starts with Cue 1, and each next cue is a random cue that is not the cue before
/// it: the last step is not Cue 1, which starts the next round. The random steps come from
/// the number `look` of the cue stack, so a cue stack plays the same steps at each start.
fn cues_of(order: ChaseOrder, cues: usize, look: u16) -> Vec<usize> {
    match order {
        ChaseOrder::Loop | ChaseOrder::OneTime => (0..cues).collect(),
        ChaseOrder::PingPong => (0..cues).chain((1..cues.saturating_sub(1)).rev()).collect(),
        ChaseOrder::Random if cues <= 2 => (0..cues).collect(),
        ChaseOrder::Random => {
            let mut random = Random(u64::from(look));
            let count = cues * RANDOM_STEPS;
            let mut steps = Vec::with_capacity(count);
            let mut before = 0;
            steps.push(before);
            for step in 1..count {
                before = if step + 1 < count {
                    (before + 1 + random.below(cues - 1)) % cues
                } else {
                    // a cue from Cue 2 to the last cue that is not the cue before it
                    let skips = usize::from(before != 0);
                    let cue = 1 + random.below(cues - 1 - skips);
                    cue + usize::from(skips == 1 && cue >= before)
                };
                steps.push(before);
            }
            steps
        }
    }
}

/// The SplitMix64 generator of random numbers.
struct Random(u64);

impl Random {
    /// A random number from 0 to less than `most`, which is more than 0.
    fn below(&mut self, most: usize) -> usize {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut mixed = self.0;
        mixed = (mixed ^ (mixed >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        mixed = (mixed ^ (mixed >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        mixed ^= mixed >> 31;
        usize::try_from(mixed % u64::try_from(most).unwrap_or(u64::MAX)).unwrap_or(0)
    }
}

#[derive(Debug, PartialEq, Eq)]
enum PlanKind {
    Cues(Cues),
    Timed(Timed),
}

impl PlanKind {
    fn storage(&self) -> usize {
        match self {
            PlanKind::Cues(cues) => cues.storage(),
            PlanKind::Timed(timed) => {
                size_of_val(timed.saved.as_ref())
                    + size_of_val(timed.palettes.as_ref())
                    + size_of_val(timed.nodes.as_ref())
                    + size_of_val(timed.shows.as_ref())
                    + size_of_val(timed.targets.as_ref())
                    + size_of_val(timed.words.as_ref())
                    + timed.waves.iter().map(WaveBinding::bytes).sum::<usize>()
                    + size_of_val(timed.leaves.as_ref())
                    + timed
                        .targets
                        .iter()
                        .map(|target| size_of_val(target.bindings.as_ref()))
                        .sum::<usize>()
                    + timed
                        .leaves
                        .iter()
                        .map(|leaf| leaf.words.bytes())
                        .sum::<usize>()
            }
        }
    }
}

/// One root and every child it reaches in a particular revision.
#[derive(Debug, PartialEq, Eq)]
pub struct Plan {
    /// `None` for the show of a song, which is no saved look.
    look: Option<u16>,
    kind: PlanKind,
    work: usize,
    bytes: usize,
}

impl Plan {
    pub(crate) fn content_room(room: usize) -> Result<usize, Refusal> {
        room.checked_sub(size_of::<Self>())
            .ok_or(Refusal::WorkLimit)
    }

    /// The plan of the cue stack `look` with the cues, the order, the Speed and the timing
    /// (A 54) from `stacks`: with One time it stops after one round with `fade_out`. The plan
    /// holds each cue stack that a cue refers to (A 60). Refused with `LookCycle` for a loop
    /// of references (A 61).
    pub(crate) fn cues(
        look: u16,
        fade_out: Duration,
        stacks: &Stacks<'_>,
        patch: &Patch,
        room: usize,
    ) -> Result<Self, Refusal> {
        let mut left = room;
        let mut shared = BTreeMap::new();
        let top = Stack::compile(
            look,
            fade_out,
            stacks,
            patch,
            (&mut Vec::new(), &mut left, &mut shared),
        )?;
        Self::of_cues(Some(look), Cues::new(top, shared), room)
    }

    /// The plan of the show of a song (SONG-PLAY-RUN, A 168): `cues`, each with its song time,
    /// in the order of time. A play of it offers the cue with the latest song time at or before
    /// the Playhead, its sample time, and nothing before the first song time. A cue replaces the
    /// cue before it: it fades in from it in its Fade in, and a channel that it does not hold
    /// goes to the value below (Q20). A cue holds its own values: a cue that refers to a cue
    /// stack is refused with `NoSuchLook`, because the show of a song knows no cue stack.
    pub(crate) fn song(
        cues: &[(Duration, &Cue)],
        patch: &Patch,
        room: usize,
    ) -> Result<Self, Refusal> {
        let mut left = room;
        let mut shared = BTreeMap::new();
        let items = Stack::items(
            cues.iter().map(|(_, cue)| *cue),
            Speed::Normal,
            &|_| Err(Refusal::NoSuchLook),
            patch,
            (&mut Vec::new(), &mut left, &mut shared),
        )?;
        let top = Stack {
            timing: Timing::Song(cues.iter().map(|(time, _)| *time).collect()),
            unit: TimeUnit::Seconds,
            cues: items,
            steps: Box::default(),
            ends: None,
        };
        Self::of_cues(None, Cues::new(top, shared), room)
    }

    /// The plan of `cues`, when its storage fits `room`.
    fn of_cues(look: Option<u16>, cues: Cues, room: usize) -> Result<Self, Refusal> {
        let most = cues
            .leaves()
            .map(|leaf| leaf.words.lights())
            .max()
            .unwrap_or(0);
        let lights = match cues.top.timing {
            Timing::Chase | Timing::Song(_) => most,
            // in the Fade in after a Go or Back, the new cue and the channels that the cue
            // stack had control of at the press (A 55): a Go in a Fade in keeps the channels
            // that still go to the value below, so these can come from each cue, each shared
            // cue stack once
            Timing::Cue => cues
                .leaves()
                .map(|leaf| leaf.words.lights())
                .fold(most, usize::saturating_add),
        };
        let kind = PlanKind::Cues(cues);
        if kind.storage() > room {
            return Err(Refusal::WorkLimit);
        }
        Ok(Self::new(look, kind, sample_work(lights, 1)?))
    }

    /// A timed plan whose storage fits `room`: the words are known only once built.
    pub(crate) fn timed(
        look: u16,
        timed: Timed,
        work: usize,
        room: usize,
    ) -> Result<Self, Refusal> {
        let kind = PlanKind::Timed(timed);
        if kind.storage() > room {
            return Err(Refusal::WorkLimit);
        }
        Ok(Self::new(Some(look), kind, work))
    }

    fn new(look: Option<u16>, kind: PlanKind, work: usize) -> Self {
        let bytes = size_of::<Self>() + kind.storage();
        Self {
            look,
            kind,
            work,
            bytes,
        }
    }

    /// A frozen play retains its original linked IDs even when the saved graph changes.
    pub fn uses(&self, look: u16) -> bool {
        self.look == Some(look)
            || self.uses_palette(look)
            || matches!(&self.kind, PlanKind::Timed(timed) if timed.saved.binary_search(&look).is_ok())
            || matches!(&self.kind, PlanKind::Cues(cues) if cues.refers_to(look))
    }

    /// A retained Wave still needs its palette even if the currently saved Wave
    /// has switched to inline swatches.
    pub fn uses_palette(&self, look: u16) -> bool {
        matches!(&self.kind, PlanKind::Timed(timed) if timed.palettes.binary_search(&look).is_ok())
    }

    /// A cue stack with one cue that holds its own values: its values stay the same in time.
    pub fn is_static(&self) -> bool {
        matches!(&self.kind, PlanKind::Cues(cues) if matches!(&*cues.top.cues, [Item::Own(_)]))
    }

    /// The number of cues that Go and Back step through in the row of the cue stack `look`
    /// (A 55, A 147): the cue stack of the plan, or a cue stack that a cue of the plan refers
    /// to, with cue timing. `None` for a cue stack with chase timing, for a cue stack that the
    /// plan does not hold and for a timed plan.
    pub fn cue_steps(&self, look: u16) -> Option<u16> {
        let PlanKind::Cues(cues) = &self.kind else {
            return None;
        };
        let stack = if Some(look) == self.look {
            Some(&cues.top)
        } else {
            cues.stack(look)
        };
        stack
            .filter(|stack| stack.timing == Timing::Cue)
            .and_then(|stack| u16::try_from(stack.cues.len()).ok())
    }

    /// The rows of Go and Back of a play of the plan with `steps` (A 147, [`Cues::rows`]):
    /// each with its cue stack, its cue and the cue that Go starts next in it, after the last
    /// cue Cue 1 (A 56, A 146). A cue stack with chase timing and a timed plan have none.
    pub fn rows(&self, steps: CueSteps) -> impl Iterator<Item = StepRow> + '_ {
        let cues = match &self.kind {
            PlanKind::Cues(cues) => Some(cues),
            PlanKind::Timed(_) => None,
        };
        cues.into_iter()
            .flat_map(move |cues| cues.rows(self.look, steps.cues))
            .filter_map(|row| {
                let cue = u16::try_from(row.cue).unwrap_or(u16::MAX);
                let cues = u16::try_from(row.stack.cues.len()).unwrap_or(u16::MAX);
                Some(StepRow {
                    look: row.look?,
                    cue,
                    next: Some(next_cue(cue, cues)),
                })
            })
    }

    /// The cue stack and its cue, counted from 0, whose values [`Self::offer`] offers `since`
    /// the start of the cue stack with `steps` ([`Cues::now`]): with chase timing the cue of
    /// the chase at that time (A 50, A 52), with cue timing the cue of its deepest row of Go
    /// and Back (A 55, A 147). When that cue refers to a cue stack, the cue that this cue
    /// stack shows ([`Cues::shown`]). `since` is `None` when the time is not known: then a cue
    /// stack with chase timing has no cue, and a cue stack with cue timing gives the cue of
    /// its deepest row, because the time of the cue stack that it refers to is not known. A
    /// timed plan has no cue.
    pub fn shown_cue(&self, steps: CueSteps, since: Option<Since>) -> Option<(u16, usize)> {
        let PlanKind::Cues(cues) = &self.kind else {
            return None;
        };
        match since {
            Some(since) => {
                let Now { row, span, .. } = cues.now(self.look, &steps, since)?;
                let item = row.stack.cues.get(row.cue)?;
                cues.shown((row.look, row.cue), item, span, &steps.starts)
            }
            None => cues
                .rows(self.look, steps.cues)
                .last()
                .and_then(|row| Some((row.look?, row.cue))),
        }
    }

    /// The starts of the cues that the plan shows `since` its start with `steps`
    /// ([`CueSteps::starts`]). `None` when each cue stack of the plan has the same Time unit:
    /// then no cue reads the count of the other unit.
    pub fn cue_starts(&self, steps: CueSteps, since: Since) -> Option<[Since; CUE_STARTS]> {
        match &self.kind {
            PlanKind::Cues(cues) if cues.mixed => cues.starts(&steps, since),
            PlanKind::Cues(_) | PlanKind::Timed(_) => None,
        }
    }

    /// Whether the plan can stop by itself: a cue stack with chase timing and the order One
    /// time (A 52).
    pub fn ends(&self) -> bool {
        matches!(&self.kind, PlanKind::Cues(cues) if cues.top.ends.is_some())
    }

    /// The Fade out with which a cue stack with the order One time stops `since` its start,
    /// when its round is done: after the Hold of its last cue (A 52). `None` while it plays.
    pub fn ended(&self, since: impl Into<Since>) -> Option<Duration> {
        match &self.kind {
            PlanKind::Cues(cues) => cues
                .top
                .ends
                .filter(|_| since.into().of(cues.top.unit) >= cues.top.round()),
            PlanKind::Timed(_) => None,
        }
    }

    /// Worst-case visits of a sample and its mix.
    pub const fn work(&self) -> usize {
        self.work
    }

    /// Storage booked at admission; measured once, off the sender lock.
    pub const fn bytes(&self) -> usize {
        self.bytes
    }

    /// Whether the plan still means the same on `patch`: each cue names the same lights
    /// with the same words, each wave the same lights, each light of a timed plan the
    /// same words. A Move keeps every word: only the table's fields move.
    pub fn bindings_match(&self, patch: &Patch) -> bool {
        match &self.kind {
            PlanKind::Cues(cues) => cues.leaves().all(|leaf| leaf.matches(patch)),
            PlanKind::Timed(timed) => {
                timed.leaves.iter().all(|leaf| leaf.matches(patch))
                    && timed.waves.iter().all(|wave| wave.matches(patch))
                    && timed.fits(patch)
            }
        }
    }

    pub fn finished(&self, elapsed: impl Into<Elapsed>, usage: Use) -> bool {
        match &self.kind {
            PlanKind::Cues(_) => false,
            PlanKind::Timed(timed) => timed.program().finished(elapsed, usage),
        }
    }

    /// Each word the plan offers at `elapsed` and `since` its start on its field, through
    /// `targets`: `emit` takes it and how far its fade is, with no Fade out. A cue stack
    /// with chase timing offers the cue that shows `since` its start ([`Stack::chase`]), and
    /// one with cue timing the cue of the deepest row of `steps` ([`Cues::now`]); with
    /// `at_once` a cue has no Fade in from the value below. A timed plan samples each light into `scratch` (the
    /// table's, room for the light with the most fields at every depth) and has no Fade in.
    /// Whether it offered anything: a sample with nothing has nothing to keep. Allocates
    /// nothing.
    ///
    /// After a Go or Back in any row, a cue stack with cue timing goes from the value at the
    /// output at the press, `pressed` (A 55, A 147): each channel of its cue fades from the value of the
    /// channel at the press when the cue stack had control of it, else from the value below.
    /// In the Fade in each other channel that it had control of goes from its value at the
    /// press to the value below, because the cue stack does not track (Q20). `unclaimed` is
    /// room for one set for each universe: the channels that it had control of and that its
    /// cue does not hold. Only these channels are visited, not the other cues.
    ///
    /// A cue that refers to a cue stack offers the words of the cue that this cue stack shows
    /// (A 60), with the Fade in of the cue. After it, a later cue of that cue stack fades from
    /// the cue before it (A 63).
    pub fn offer(
        &self,
        (elapsed, usage): (Elapsed, Use),
        (since, at_once): (impl Into<Since>, bool),
        (steps, pressed, unclaimed): (impl Into<CueSteps>, &AtPress, &mut [ChannelSet]),
        (targets, scratch): (Targets<'_>, &mut [Option<u16>]),
        mut emit: impl FnMut(Field, u16, Fade),
    ) -> bool {
        let since = since.into();
        let mut offered = false;
        let mut each = |field, word, fade| {
            offered = true;
            emit(field, word, fade);
        };
        match &self.kind {
            PlanKind::Cues(cues) => {
                let steps = steps.into();
                let Some(Now {
                    row,
                    before,
                    fade_in,
                    unit,
                    start,
                    span,
                }) = cues.now(self.look, &steps, since)
                else {
                    return false;
                };
                let Some((leaf, later)) =
                    row.stack.cues.get(row.cue).and_then(|item| {
                        cues.shows(item, span, (fade_in.time, unit), &steps.starts)
                    })
                else {
                    return false;
                };
                let fade = |from: FadeStart, fade_in: Progress| Fade {
                    from,
                    to_below: false,
                    fade_in: match from {
                        FadeStart::Below if at_once => Progress {
                            time: Duration::ZERO,
                            ..fade_in
                        },
                        FadeStart::Below | FadeStart::Cue(_) | FadeStart::Output(_) => fade_in,
                    },
                    fade_out: None,
                };
                if let Some((earlier, progress)) = later {
                    offer_after(leaf, earlier, targets, |field, word, from| {
                        each(field, word, fade(from, progress));
                    });
                } else if cues.top.timing == Timing::Cue && steps.at.is_some() {
                    for (set, controlled) in unclaimed.iter_mut().zip(pressed.controlled()) {
                        *set = *controlled;
                    }
                    leaf.words.offer(targets, |field, word| {
                        field.take_from(unclaimed);
                        let from = pressed
                            .word(field)
                            .map_or(FadeStart::Below, FadeStart::Output);
                        each(field, word, fade(from, fade_in));
                    });
                    if fade_in.elapsed < fade_in.time && !at_once {
                        let left = (0..).zip(&*unclaimed).flat_map(|(universe, set)| {
                            set.addresses()
                                .map(move |address| universe * ADDRESSES + address)
                        });
                        for field in left.filter_map(|at| targets.at(u32::try_from(at).ok()?)) {
                            if let Some(word) = pressed.word(field) {
                                let to_below = Fade {
                                    to_below: true,
                                    ..fade(FadeStart::Output(word), fade_in)
                                };
                                each(field, word, to_below);
                            }
                        }
                    }
                } else {
                    let earlier = before
                        .and_then(|at| row.stack.cues.get(at))
                        .and_then(|item| cues.last(item, (start, span.start), unit, &steps.starts));
                    offer_after(leaf, earlier, targets, |field, word, from| {
                        each(field, word, fade(from, fade_in));
                    });
                }
            }
            PlanKind::Timed(timed) => {
                let fade = Fade {
                    from: FadeStart::Below,
                    to_below: false,
                    fade_in: Progress {
                        elapsed: since.of(TimeUnit::Seconds),
                        time: Duration::ZERO,
                    },
                    fade_out: None,
                };
                let program = timed.program();
                for target in &timed.targets {
                    let (fields, fades) = targets.of(target.light);
                    let Some(out) = scratch.get_mut(..fields.len()) else {
                        continue;
                    };
                    let sampled = Sampled {
                        bindings: &target.bindings,
                        fades,
                    };
                    program.sample(sampled, elapsed, usage, out);
                    for (field, word) in fields.iter().zip(out.iter()) {
                        if let Some(word) = word {
                            each(*field, *word, fade);
                        }
                    }
                }
            }
        }
        offered
    }
}
