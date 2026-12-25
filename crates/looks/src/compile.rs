//! Immutable plans cross to the tick by shared ownership. A plan names lights by index
//! and holds words per field of each light: the field table (`rig::Targets`) gives each
//! light's fields on the tick, so a Move swaps the table and the plan follows. A cue
//! stack offers the words of the cue that shows, with the words of the cue before it to
//! fade from; a wave is sampled per light into the table's scratch, and each
//! word goes to the Mixer.

use crate::fx::{LeafFx, place_after};
use crate::song_show::{Show, Sounding};
use crate::take::{Take, TakeTime};
use crate::trail::{Origin, Passed, Pressed, Rows, Showed, TRAIL, Trail};
use alloc::{boxed::Box, collections::BTreeMap, sync::Arc, vec::Vec};
use core::array;
use core::borrow::Borrow;
use core::iter::{from_fn, once, successors};
use core::mem::{size_of, size_of_val};
use core::time::Duration;
use engine_core::{
    ADDRESSES, Binding, CHASES, CUE_STARTS, ChannelSet, ChaseOrder, ChasePlace, Cue, CueChannels,
    CueEntry, CueFx, CueGroupEntry, CueSteps, CueWord, Elapsed, Fade, FadeStart, Field, FxFade,
    FxItem, FxNow, FxPlaces, Hands, HoldName, LEVELS, Light, LightNumber, Lights, MODIFIERS, Node,
    Pair, Program, Progress, Refusal, Sampled, Since, Speed, StackTiming, StepRow, Swatches, Text,
    TimeUnit, Use, next_cue, rows_after_back, rows_after_go,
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

    /// The time after the start of a cue with the times `next`, at the place in the cue where a
    /// cue with these times is `into` after its start: a new Speed moves no value (CELL-SPEED).
    /// A cue that `waits` has no end, so only its Fade in takes the new Speed.
    fn same_place(self, next: Self, into: Duration, waits: bool) -> Duration {
        let (from, to) = if !waits {
            (self.length(), next.length())
        } else if let Some(held) = into.checked_sub(self.fade_in) {
            return next.fade_in.saturating_add(held);
        } else {
            (self.fade_in, next.fade_in)
        };
        let scaled = (into.as_nanos().saturating_mul(to.as_nanos())).checked_div(from.as_nanos());
        scaled.map_or(into, |time| {
            Duration::from_nanos(u64::try_from(time).unwrap_or(u64::MAX))
        })
    }
}

/// The entries of a cue, its times and its words on the checked lights of its entries, shared
/// by static playback and timed compilation, for validating changes against held samples.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Leaf {
    entries: Box<[CueEntry]>,
    groups: Box<[CueGroupEntry]>,
    channels: Box<[CueChannels]>,
    /// The FX of the cue. The colours of an FX are in the words.
    fx: Box<[LeafFx]>,
    times: Times,
    pub words: Words,
    /// Each channel, counted from 0 over the space, that a channel value of the cue holds, in
    /// order, with its value (PROGRAMMER-CHANNELS). A Move of a fixture gives a new plan.
    direct: Box<[(u32, u8)]>,
}

impl Leaf {
    /// Its FX with a script.
    fn scripts(&self) -> impl Iterator<Item = &LeafFx> {
        self.fx.iter().filter(|fx| fx.drawing().is_some())
    }

    /// The leaf of `cue`, the cue `at` of the cue stack `look`, which has the Speed `speed`.
    pub fn new(
        cue: &Cue,
        (look, at): (Option<u16>, usize),
        speed: Speed,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        if cue.too_many() {
            return Err(Refusal::WorkLimit);
        }
        Ok(Self {
            entries: cue.as_slice().into(),
            groups: cue.groups().into(),
            channels: cue.channels().into(),
            fx: LeafFx::bind(cue, (look, at), speed, patch)?,
            times: Times::of(cue).at(speed),
            words: patch.bind_cue(cue)?,
            direct: patch.bind_channels(cue)?.into(),
        })
    }

    /// The word of the channel value on the channel `at`: a byte takes its high byte.
    fn direct_at(&self, at: u32) -> Option<u16> {
        let place = (self.direct.binary_search_by_key(&at, |(at, _)| *at)).ok()?;
        let (_, value) = self.direct.get(place)?;
        Some(u16::from_be_bytes([*value; 2]))
    }

    /// The parts of `field` that no channel value of the cue holds, because a channel value has
    /// priority over the other values of its cue (PROGRAMMER-CHANNELS): the field, or the other
    /// channel of its pair.
    fn free(&self, field: Field) -> impl Iterator<Item = Field> + '_ {
        let free = |at: u32| self.direct_at(at).is_none();
        let parts = match field {
            Field::Word(Pair { coarse, fine }) if !(free(coarse) && free(fine)) => {
                [coarse, fine].map(|at| free(at).then_some(Field::Byte(at)))
            }
            Field::Byte(at) if !free(at) => [None; 2],
            Field::Byte(_) | Field::Word(_) => [Some(field), None],
        };
        parts.into_iter().flatten()
    }

    /// What the cue gives the channel `at`: its channel value, else the word of an attribute on
    /// the field that has the channel.
    fn channel_at(&self, at: u32, targets: Targets<'_>) -> Option<CueWord> {
        if let Some(word) = self.direct_at(at) {
            return Some(CueWord::Channel { word });
        }
        let (field, light, place) = targets.owner(at)?;
        let (fields, _) = targets.of(light);
        let intensity = (fields.first())
            .filter(|field| field.is_intensity())
            .and_then(|_| self.words.word(light, 0));
        let word = field.part(Field::Byte(at), self.words.word(light, place)?);
        Some(CueWord::Attribute { word, intensity })
    }

    /// What the cue gives `field`: on a pair, the word of its two channels in the form of the
    /// coarse channel.
    pub fn word_at(&self, field: Field, targets: Targets<'_>) -> Option<CueWord> {
        let Pair { coarse, fine } = match field {
            Field::Byte(at) => return self.channel_at(at, targets),
            Field::Word(pair) => pair,
        };
        let low = (self.channel_at(fine, targets)).map_or(0, |low| low.word() & 0xff);
        let paired = |word: u16| (word & 0xff00) | low;
        Some(match self.channel_at(coarse, targets)? {
            CueWord::Attribute { word, intensity } => CueWord::Attribute {
                word: paired(word),
                intensity,
            },
            CueWord::Channel { word } => CueWord::Channel { word: paired(word) },
        })
    }

    /// Each field that the cue holds.
    pub fn fields(&self, targets: Targets<'_>, mut emit: impl FnMut(Field)) {
        self.words.offer(targets, |field, _| emit(field));
        for &(at, _) in &self.direct {
            emit(Field::Byte(at));
        }
    }

    /// The visits of a sample: its lights and its channel values. Its FX book a place
    /// ([`Plan::fx_places`]) and no visits: a cue stack can have an FX in each cue, and only the
    /// [`Cue::FX`] of them that have a place run.
    fn visits(&self) -> usize {
        self.words.lights().saturating_add(self.direct.len())
    }

    /// What its words, its channel values and its FX keep in memory.
    fn bytes(&self) -> usize {
        self.words.bytes()
            + size_of_val(self.direct.as_ref())
            + size_of_val(self.channels.as_ref())
            + self.fx.iter().map(LeafFx::bytes).sum::<usize>()
    }

    fn matches(&self, patch: &Patch) -> bool {
        let fx: Vec<CueFx> = self.fx.iter().map(|fx| fx.fx).collect();
        let cue = Cue::new(&self.entries)
            .and_then(|cue| cue.with_groups(&self.groups))
            .and_then(|cue| cue.with_channels(&self.channels))
            .and_then(|cue| cue.with_fx(&fx));
        cue.is_some_and(|cue| {
            patch.bind_cue(&cue).is_ok_and(|words| words == self.words)
                && (patch.bind_channels(&cue))
                    .is_ok_and(|direct| direct.as_slice() == self.direct.as_ref())
                && self.fx.iter().all(|fx| fx.matches(&cue, patch))
        })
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

/// The change of the cues of the cue stack `look` (CUE-REMOVE, CUE-ORDER): the cue `from`,
/// counted from 0, goes to the place `to`, or it is gone when `to` is `None`. Without `from`
/// each cue keeps its place ([`Self::in_place`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CueMove {
    pub look: u16,
    pub from: Option<usize>,
    pub to: Option<usize>,
}

impl CueMove {
    /// Each cue of `look` keeps its place: a cue comes after the last one, or the cue stack has a
    /// new Speed (CELL-SPEED).
    pub const fn in_place(look: u16) -> Self {
        Self {
            look,
            from: None,
            to: None,
        }
    }

    /// The change of the cue stack `look` from the cues `now` to the cues `next`: one cue that
    /// comes, one that goes, or one that takes another place. Else each cue keeps its place.
    pub(crate) fn between<T: PartialEq>(look: u16, now: &[T], next: &[T]) -> Self {
        let other = |(now, next): (&T, &T)| now != next;
        let shared = now.len().min(next.len());
        let first = now.iter().zip(next).position(other).unwrap_or(shared);
        let last = now.iter().zip(next).rposition(other).unwrap_or(first);
        let goes = |from: usize, to: usize| {
            let mut rows: Vec<&T> = now.iter().collect();
            let row = rows.remove(from);
            rows.insert(to, row);
            rows.into_iter().eq(next)
        };
        let (from, to) = if next.len() == now.len() + 1 {
            (None, Some(first))
        } else if now.len() == next.len() + 1 {
            (Some(first), None)
        } else if first < last && goes(first, last) {
            (Some(first), Some(last))
        } else if first < last && goes(last, first) {
            (Some(last), Some(first))
        } else {
            (None, None)
        };
        Self { look, from, to }
    }

    /// The place of the cue `cue` after the change, `None` for the cue that is gone.
    pub fn place(self, cue: usize) -> Option<usize> {
        if self.from == Some(cue) {
            return self.to;
        }
        let cue = cue - usize::from(self.from.is_some_and(|from| from < cue));
        Some(cue + usize::from(self.to.is_some_and(|to| to <= cue)))
    }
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
/// a cue stack that it refers to (A 63).
type Showing<'a> = (&'a Leaf, Later<'a>);

/// The fade of a later cue of a cue stack that a cue refers to, and how far it is.
enum Later<'a> {
    None,
    /// From the leaf of the cue before it, or from the value below when there is none.
    Cue(Option<&'a Leaf>, Progress),
    /// From the output at a change of the cues ([`FromOutput`]).
    Output(Progress),
}

/// The Fade in of a cue from the output at a moment, as far as it is since then: at a press on
/// Go or Back (A 55), or at a change of the cues of a chase ([`ChasePlace`]). `begins`: the cue
/// began then, so it has its Fade in also in the Fade in of a cue that refers to its cue stack.
#[derive(Clone, Copy)]
struct FromOutput {
    fade_in: Progress,
    begins: bool,
}

/// The cue that a cue stack shows at one moment with no row of Go and Back ([`Stack::at`]): the
/// cue before it, how far its Fade in is, and its span.
struct Shown {
    cue: usize,
    before: Option<usize>,
    fade_in: Progress,
    from_output: Option<FromOutput>,
    span: Span,
}

impl Item {
    /// The cue. None for a cue that refers to a cue stack.
    fn leaf(&self) -> Option<&Leaf> {
        match self {
            Self::Own(leaf) => Some(leaf),
            Self::Refers { .. } => None,
        }
    }

    fn times(&self) -> Times {
        match self {
            Self::Own(leaf) => leaf.times,
            Self::Refers { times, .. } => *times,
        }
    }
}

impl Shown {
    /// The rest of the Fade in `covers` of the cue that refers to the cue stack and that started
    /// at `start`, from the start of this cue on. `None` when this cue has its own Fade in: it
    /// started after that Fade in, or at a change of the cues.
    fn covered(&self, start: Since, (covers, unit): (Duration, TimeUnit)) -> Option<Duration> {
        let begins = self.from_output.is_some_and(|from| from.begins);
        covers
            .checked_sub(self.span.start.after(start).of(unit))
            .filter(|left| !left.is_zero() && !begins)
    }
}

/// A cue stack that a play shows at one moment with no row of Go and Back ([`Cues::runs`]): its
/// span, the cue that it shows, and whether this cue is in its own Fade in, which is not the
/// Fade in of a cue that refers to the cue stack.
struct Run<'a> {
    look: u16,
    stack: &'a Stack,
    span: Span,
    shown: Shown,
    fades: bool,
}

impl Run<'_> {
    /// Whether the cue fades in from the light of a cue that refers to a cue stack.
    fn fades_from_reference(&self) -> bool {
        let before = self.shown.before.and_then(|at| self.stack.cues.get(at));
        self.fades
            && self.shown.from_output.is_none()
            && matches!(before, Some(Item::Refers { .. }))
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
        let items = Self::items(
            cues,
            (Some(look), speed),
            stacks,
            patch,
            (&mut *path, room, shared),
        )?;
        path.pop();
        Ok(Self::new(items, look, (timing, unit), (order, fade_out)))
    }

    /// The item of each cue of `cues`, the cues of the cue stack `look`, with the times that `speed`
    /// gives: a cue with its own values, or one that refers to a cue stack, which `shared` takes as
    /// [`Self::compile`] says. Each item takes its storage from `room`.
    fn items<C: Borrow<Cue>>(
        cues: impl IntoIterator<Item = C>,
        (look, speed): (Option<u16>, Speed),
        stacks: &Stacks<'_>,
        patch: &Patch,
        (path, room, shared): (&mut Vec<u16>, &mut usize, &mut BTreeMap<u16, Self>),
    ) -> Result<Box<[Item]>, Refusal> {
        let cues = cues.into_iter();
        let mut items = Vec::with_capacity(cues.size_hint().0);
        for (at, cue) in cues.enumerate() {
            let cue = cue.borrow();
            let item = match cue.refers_to() {
                None => Item::Own(Leaf::new(cue, (look, at), speed, patch)?),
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
                    Item::Refers {
                        times: Times::of(cue).at(speed),
                        look: to,
                    }
                }
            };
            let bytes = match &item {
                Item::Own(leaf) => leaf.bytes(),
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
        // Go steps through the cues from Cue 1 to the last one in each order (A 56)
        let order = match timing {
            StackTiming::Chase => order,
            StackTiming::Cue => ChaseOrder::Loop,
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
        self.cues.iter().filter_map(Item::leaf)
    }

    /// What the steps, the song times and the words of the cues keep in memory.
    fn storage(&self) -> usize {
        let times = match &self.timing {
            Timing::Song(times) => size_of_val(times.as_ref()),
            Timing::Chase | Timing::Cue => 0,
        };
        size_of_val(self.steps.as_ref()) + times + self.leaves().map(Leaf::bytes).sum::<usize>()
    }

    /// The cue of its first step.
    fn first_cue(&self) -> usize {
        self.steps.first().map_or(0, |step| step.cue)
    }

    /// The cue that Go starts after the cue `cue` ([`next_cue`]).
    fn cue_after(&self, cue: usize) -> u16 {
        let number = |count| u16::try_from(count).unwrap_or(u16::MAX);
        next_cue(number(cue), number(self.cues.len()))
    }

    /// The time of one round: the end of its last step.
    fn round(&self) -> Duration {
        self.steps.last().map_or(Duration::ZERO, |step| step.end)
    }

    /// Whether the cue stack waits on one cue, when no row of Go and Back steps it: with cue
    /// timing, and with chase timing when its cues take no time.
    fn waits(&self) -> bool {
        self.timing == Timing::Cue || self.round().is_zero()
    }

    /// Where the chase is `since` its start (A 50, A 52): the cue that shows, the cue
    /// before it, and how far the Fade in of the cue is. Each cue fades in, stays for its
    /// Hold, and then the cue of the next step starts. After the last step the round starts
    /// again, and One time stays on its last cue until its Fade out ends it. The first step
    /// has no cue before it: it fades in from the value below. A cue stack with one cue thus
    /// keeps its values.
    fn chase(&self, since: Duration) -> (usize, Option<usize>, Progress) {
        let (rounds, at, elapsed) = self.step(since);
        let before = match at.checked_sub(1) {
            Some(before) => self.steps.get(before),
            None => self.steps.last().filter(|_| rounds > 0),
        };
        let cue = self.steps.get(at).map_or(0, |step| step.cue);
        let fade_in = Progress {
            elapsed,
            time: self.fade_in(cue),
        };
        (cue, before.map(|step| step.cue), fade_in)
    }

    /// The step of the chase `since` its start: the rounds before it, its place in the round and
    /// the time since its start.
    fn step(&self, since: Duration) -> (u128, usize, Duration) {
        let round = self.round().as_nanos();
        if round == 0 {
            return (0, 0, since);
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
        (rounds, at, into.saturating_sub(self.start_of(at)))
    }

    /// The cues that come after the cue `shown`, `since` the start of the cue stack, in the order
    /// in which they start: as many as the cue stack has, so one can come 2 times.
    fn coming(&self, shown: usize, since: Duration) -> impl Iterator<Item = &Item> {
        let chase = self.timing == Timing::Chase && !self.waits();
        let after = move |at: usize| {
            if chase {
                (at + 1) % self.steps.len()
            } else {
                self.cue_after(at).into()
            }
        };
        let at = if chase { self.step(since).1 } else { shown };
        successors(Some(after(at)), move |at| Some(after(*at)))
            .take(self.cues.len())
            .filter_map(move |at| {
                let cue = if chase { self.steps.get(at)?.cue } else { at };
                self.cues.get(cue)
            })
    }

    /// The time from the start of the round to the start of the step `at`.
    fn start_of(&self, at: usize) -> Duration {
        at.checked_sub(1)
            .and_then(|before| self.steps.get(before))
            .map_or(Duration::ZERO, |step| step.end)
    }

    /// Where the cue stack goes on in `next`, this cue stack after `moved`, when it shows the cue
    /// `shown` `since` its start in the last frame, `passed` before now: its cue, its place, and
    /// whether the cue that shows is still there. `span` is the span of the cue stack in `next`
    /// now, and `begins` is whether the cue starts a Fade in from the light now. That cue
    /// goes on at its new place, as far as it is ([`Times::same_place`]). When it is gone, the
    /// next cue that stays starts. A cue that has more than one step takes the nearest one. A cue
    /// stack that waits has no round: its place is the time after the start of its cue.
    fn place_after(
        &self,
        moved: CueMove,
        next: &Self,
        (shown, since, passed): (usize, Duration, Duration),
        (span, begins): (Span, bool),
    ) -> Option<(usize, ChasePlace, bool)> {
        let (at, elapsed) = if self.waits() {
            (self.steps.iter().position(|step| step.cue == shown)?, since)
        } else {
            let (_, at, elapsed) = self.step(since);
            (at, elapsed)
        };
        let stays = moved.place(shown);
        let cue = stays.or_else(|| {
            let later = self.steps.iter().cycle().skip(at + 1);
            later
                .take(self.steps.len())
                .find_map(|step| moved.place(step.cue))
        })?;
        let (before, after) = (self.cues.get(shown)?.times(), next.cues.get(cue)?.times());
        let (start, room) = if next.waits() {
            (Duration::ZERO, Duration::MAX)
        } else {
            let (to, _) = (next.steps.iter().enumerate())
                .filter(|(_, step)| step.cue == cue)
                .min_by_key(|(to, _)| to.abs_diff(at))?;
            (next.start_of(to), after.length())
        };
        let places = if stays.is_some() {
            let [lit, now] = [elapsed, elapsed.saturating_add(passed)]
                .map(|into| before.same_place(after, into, self.waits()));
            let light = start.saturating_add(lit.min(room));
            [light.saturating_add(now.saturating_sub(lit)), light]
        } else {
            [start; 2]
        };
        let place = ChasePlace::new(
            (moved.look, next.unit),
            [span.start, span.now],
            places,
            (next.waits().then_some(cue), begins || stays.is_none()),
        );
        Some((cue, place, stays.is_some()))
    }

    /// The Fade in of the cue `cue`.
    fn fade_in(&self, cue: usize) -> Duration {
        self.cues
            .get(cue)
            .map_or(Duration::ZERO, |item| item.times().fade_in)
    }

    /// Where the cue stack is `since` its start when no row of Go and Back steps it: with
    /// chase timing the cue of the chase ([`Self::chase`]). With cue timing it waits on Cue 1
    /// for a Go that does not come (A 55, A 147): Cue 1 fades in from the value below. A chase
    /// whose cues take no time waits on Cue 1 too. After a change of its cues, a cue stack that
    /// waits stays on the cue that showed, or on the cue that started then. The
    /// show of a song is on its cue with the latest song time at or before `since`, the
    /// Playhead, and fades in from the cue before it since that song time ([`Self::song`]).
    /// The cue stack `look` started and shows as `span` says, and after a change of its cues
    /// in this time the chase counts on from its place in `steps` ([`CueSteps::chase`]).
    fn at(&self, look: Option<u16>, span: Span, steps: &CueSteps) -> Option<Shown> {
        let place = self.place(look, span.start, steps);
        let since = self.count(look, span, steps);
        let (cue, before, fade_in) = match &self.timing {
            Timing::Song(times) => self.song(times, since, steps)?,
            Timing::Chase | Timing::Cue if self.waits() => {
                let cue = place.and_then(ChasePlace::waits_on).unwrap_or(0);
                let fade_in = Progress {
                    elapsed: since,
                    time: self.fade_in(cue),
                };
                (cue, None, fade_in)
            }
            Timing::Chase | Timing::Cue => self.chase(since),
        };
        let from_output = place.and_then(|place| {
            // how far the Fade in was at the change, if this cue showed then
            let start = since.saturating_sub(fade_in.elapsed);
            let gone = place.light().checked_sub(start)?;
            Some(FromOutput {
                fade_in: Progress {
                    elapsed: fade_in.elapsed.saturating_sub(gone),
                    time: fade_in.time.saturating_sub(gone),
                },
                begins: place.begins(),
            })
        });
        Some(Shown {
            cue,
            before,
            fade_in,
            from_output,
            span: span.cue((self.unit, fade_in.elapsed), &steps.starts),
        })
    }

    /// The place of this cue stack `look` that started at `start`, after a change of its cues.
    fn place<'a>(
        &self,
        look: Option<u16>,
        start: Since,
        steps: &'a CueSteps,
    ) -> Option<&'a ChasePlace> {
        steps.chase(look, start, self.unit)
    }

    /// The count of this cue stack `look` in its Time unit in `span`.
    fn count(&self, look: Option<u16>, span: Span, steps: &CueSteps) -> Duration {
        self.place(look, span.start, steps).map_or_else(
            || span.now.after(span.start).of(self.unit),
            |place| place.count(span.now),
        )
    }

    /// The cue of the show of a song at the Playhead `at` (SONG-PLAY-RUN, A 168): the cue with
    /// the latest song time of `times` at or before it, the cue before it, and how far its
    /// Fade in is from its song time. `None` before the first song time: no cue plays. Only the
    /// Playhead gives the cue, so the show at a place does not depend on the way there. No cue
    /// fades in from one that the hand let go ([`stays`]).
    fn song(
        &self,
        times: &[Duration],
        at: Duration,
        steps: &CueSteps,
    ) -> Option<(usize, Option<usize>, Progress)> {
        let cue = times.partition_point(|time| *time <= at).checked_sub(1)?;
        let start = times.get(cue)?;
        let fade_in = Progress {
            elapsed: at.saturating_sub(*start),
            time: self.fade_in(cue),
        };
        let before = cue.checked_sub(1).filter(|cue| *cue >= stays(times, steps));
        Some((cue, before, fade_in))
    }
}

/// The first cue of the show of a song with the song times `times` that the hand did not let go
/// ([`CueSteps::at`]).
fn stays(times: &[Duration], steps: &CueSteps) -> usize {
    steps.at.map_or(0, |gone| {
        let gone = gone.of(TimeUnit::Seconds);
        times.partition_point(|time| *time <= gone)
    })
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

    /// The time from the start of this span to the end of `fade_in`, the Fade in of its cue in
    /// `unit`: the Fade in, and more or less than it when a new Speed came in it (CELL-SPEED).
    fn covers(self, fade_in: Progress, unit: TimeUnit) -> (Duration, TimeUnit) {
        let until = self.now.after(self.start).of(unit);
        let covers = (fade_in.time.saturating_add(until)).saturating_sub(fade_in.elapsed);
        (covers, unit)
    }
}

/// The cue that a plan shows at one moment: the cue stack of the cue, its cue, counted from
/// 0, the cue before it to fade from, how far its Fade in is, the Time unit of this Fade in,
/// the start of the cue stack, and the span of the cue. `from_output` is the Fade in from the
/// output, for a cue that started with Go or Back or that showed at a change of the cues.
struct Now<'a> {
    row: Row<'a>,
    before: Option<usize>,
    fade_in: Progress,
    from_output: Option<FromOutput>,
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
    /// The places of FX of `stack`, a cue stack of the plan, while the rows of Go and Back from
    /// its row show the cues `rows`, and whether the cue that shows has a Fade in
    /// ([`Plan::fx_places`]).
    fn fx_at(&self, stack: &Stack, rows: &[u16]) -> (usize, bool) {
        let Some((&cue, below)) = rows.split_first() else {
            return (self.fx_most(stack), false);
        };
        if stack.timing != Timing::Cue {
            return (self.fx_most(stack), false);
        }
        let last = stack.cues.len().saturating_sub(1);
        match stack.cues.get(usize::from(cue).min(last)) {
            Some(Item::Own(leaf)) => (leaf.fx.len(), !leaf.times.fade_in.is_zero()),
            Some(Item::Refers { times, look }) => {
                let (places, fades) =
                    (self.stack(*look)).map_or((0, false), |inner| self.fx_at(inner, below));
                (places, fades || !times.fade_in.is_zero())
            }
            None => (0, false),
        }
    }

    /// The most FX of the cues of `stack` at one time: of 2 cues together when a cue has a Fade
    /// in.
    fn fx_most(&self, stack: &Stack) -> usize {
        let (mut first, mut second, mut fades) = (0, 0, false);
        for item in &stack.cues {
            let (places, times) = match item {
                Item::Own(leaf) => (leaf.fx.len(), leaf.times),
                Item::Refers { times, look } => {
                    let inner = self.stack(*look);
                    (inner.map_or(0, |inner| self.fx_most(inner)), *times)
                }
            };
            fades |= !times.fade_in.is_zero();
            if places > first {
                (first, second) = (places, first);
            } else {
                second = second.max(places);
            }
        }
        if fades { first + second } else { first }
    }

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
            let shown = self.top.at(look, play, steps)?;
            let row = Row {
                look,
                cue: shown.cue,
                stack: &self.top,
            };
            return Some(Now {
                row,
                before: shown.before,
                fade_in: shown.fade_in,
                from_output: shown.from_output,
                unit: self.top.unit,
                start: play.start,
                span: shown.span,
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
        let fade_in = Progress {
            elapsed: pressed.stack.count(pressed.look, span, steps),
            time: pressed.stack.fade_in(pressed.cue),
        };
        Some(Now {
            row,
            before: None,
            fade_in,
            from_output: steps.at.map(|_| FromOutput {
                fade_in,
                begins: true,
            }),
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
        steps: &CueSteps,
    ) -> Option<Showing<'a>> {
        let (look, stack) = match item {
            Item::Own(leaf) => return Some((leaf, Later::None)),
            Item::Refers { look, .. } => (Some(*look), self.stack(*look)?),
        };
        let shown = stack.at(look, span, steps)?;
        let inner = stack.cues.get(shown.cue)?;
        if let Some(covered) = shown.covered(span.start, (covered, unit)) {
            return self.shows(inner, shown.span, (covered, unit), steps);
        }
        let fade_in = shown.fade_in;
        let covers = shown.span.covers(fade_in, stack.unit);
        let (leaf, later) = self.shows(inner, shown.span, covers, steps)?;
        let fades = fade_in.elapsed < fade_in.time;
        let later = match (shown.from_output, later) {
            (Some(from), _) if fades => Later::Output(from.fade_in),
            // the Fade in of the cue that refers to this one does not go on
            (Some(from), Later::None) if from.begins => Later::Output(from.fade_in),
            (None, _) if fades => {
                let ends = (span.start, shown.span.start);
                let earlier = (shown.before)
                    .and_then(|at| stack.cues.get(at))
                    .and_then(|item| self.last(item, ends, stack.unit, steps));
                Later::Cue(earlier, fade_in)
            }
            (_, later) => later,
        };
        Some((leaf, later))
    }

    /// Each cue stack that a play of the cue stack `top` shows with no row of Go and Back `since`
    /// its start: the cue stack of a cue comes after the cue stack that has the cue.
    fn runs<'a>(
        &'a self,
        top: Option<u16>,
        steps: &CueSteps,
        since: Since,
    ) -> impl Iterator<Item = Run<'a>> {
        let refers = |stack: &Stack, cue: usize| match stack.cues.get(cue)? {
            Item::Refers { look, .. } => Some((*look, self.stack(*look)?)),
            Item::Own(_) => None,
        };
        let mut next = if self.top.timing == Timing::Cue {
            self.now(top, steps, since).and_then(|now| {
                let inner = refers(now.row.stack, now.row.cue)?;
                Some((inner, now.span, now.span.covers(now.fade_in, now.unit)))
            })
        } else {
            let play = Span {
                start: Since::default(),
                now: since,
            };
            top.map(|look| ((look, &self.top), play, (Duration::ZERO, self.top.unit)))
        };
        from_fn(move || {
            let ((look, stack), span, covers) = next.take()?;
            let shown = stack.at(Some(look), span, steps)?;
            let covered = shown.covered(span.start, covers);
            let covers = covered.map_or_else(
                || shown.span.covers(shown.fade_in, stack.unit),
                |left| (left, covers.1),
            );
            next = refers(stack, shown.cue).map(|inner| (inner, shown.span, covers));
            Some(Run {
                look,
                stack,
                span,
                fades: covered.is_none() && shown.fade_in.elapsed < shown.fade_in.time,
                shown,
            })
        })
    }

    /// The cues that a play of the cue stack `top` starts after those that it shows `since` its
    /// start: the next one of each cue stack that steps, by a row of Go and Back or on time, then
    /// those after it in the deepest one ([`Stack::coming`]). Only the first [`LEVELS`] of them count.
    /// None before the first cue of the cues of a song.
    fn coming<'a>(
        &'a self,
        top: Option<u16>,
        steps: &CueSteps,
        since: Since,
    ) -> impl Iterator<Item = &'a Leaf> + use<'a> {
        let of_row = |row: Row<'a>| (row.stack, row.cue, Duration::ZERO);
        let rows = self.rows(top, steps.cues).map(of_row);
        let runs = (self.runs(top, steps, since))
            .filter(|run| !run.stack.waits())
            .map(|run| {
                let count = run.stack.count(Some(run.look), run.span, steps);
                (run.stack, run.shown.cue, count)
            });
        let of_song = match top {
            Some(_) => None,
            None => self.now(top, steps, since).map(|now| of_row(now.row)),
        };
        let mut stacks = rows.chain(runs).chain(of_song);
        let stacks: [_; LEVELS] = array::from_fn(|_| stacks.next());
        let coming = |(stack, cue, count): (&'a Stack, _, _)| stack.coming(cue, count);
        let next = (stacks.into_iter().flatten()).filter_map(move |stack| coming(stack).next());
        let deepest = stacks.into_iter().flatten().last();
        next.chain(deepest.into_iter().flat_map(coming))
            .filter_map(|item| self.starts_with(item))
    }

    /// The cues that a play of the cue stack `top` can start `since` its start with `steps`: first the
    /// one that it shows then when it `starts`, else those of [`Self::coming`], then each cue. When a
    /// Go starts it, only the first one: the play before the Go has the others.
    fn next<'a>(
        &'a self,
        top: Option<u16>,
        (steps, since): (&CueSteps, Since),
        starts: bool,
    ) -> impl Iterator<Item = &'a Leaf> + use<'a> {
        let first = starts.then(|| self.leaf(top, steps, since)).flatten();
        let coming = (!starts).then(|| self.coming(top, steps, since));
        let others = (!starts || steps.at.is_none()).then(|| self.leaves());
        (first.map(|(leaf, ..)| leaf).into_iter())
            .chain(coming.into_iter().flatten())
            .chain(others.into_iter().flatten())
    }

    /// The cue that shows when `item` starts: `item`, or the first cue of the cue stack that it
    /// refers to.
    fn starts_with<'a>(&'a self, item: &'a Item) -> Option<&'a Leaf> {
        match item {
            Item::Own(leaf) => Some(leaf),
            Item::Refers { look, .. } => {
                let stack = self.stack(*look)?;
                self.starts_with(stack.cues.get(stack.first_cue())?)
            }
        }
    }

    /// The cue stacks that show `since` the start of a play of the cue stack `top`, for the first
    /// levels of reference: the one of the last Go or Back, then each of [`Self::runs`].
    fn showing(&self, top: Option<u16>, steps: &CueSteps, since: Since) -> [Option<u16>; CHASES] {
        let pressed = (self.rows(top, steps.cues).take(usize::from(steps.row) + 1))
            .last()
            .and_then(|row| row.look);
        let runs = self.runs(top, steps, since).map(|run| run.look);
        let mut looks = pressed.into_iter().chain(runs);
        array::from_fn(|_| looks.next())
    }

    /// The leaf that `item` shows at the end of its Fade in and its Hold, which are in `unit`.
    /// Its cue stack started at `start`, and the cue after it starts at `end`. The moment is
    /// [`LAST`] before the end.
    fn last<'a>(
        &'a self,
        item: &'a Item,
        (start, end): (Since, Since),
        unit: TimeUnit,
        steps: &CueSteps,
    ) -> Option<&'a Leaf> {
        let ended = Span { start, now: end }.cue((unit, item.times().length()), &steps.starts);
        let last = Span {
            now: end.before(unit, LAST),
            ..ended
        };
        self.shows(item, last, (Duration::MAX, unit), steps)
            .map(|(leaf, _)| leaf)
    }

    /// Where the cue stack `look` fades in from with `steps`, when [`Self::leaf`] gives `before` and
    /// `fade_in`. A Fade in that is over needs no cue before it.
    fn origin<'a>(
        &'a self,
        look: Option<u16>,
        (before, fade_in): (Before<'a>, Progress),
        (pressed, steps): (Pressed<'a>, &CueSteps),
        at_once: bool,
    ) -> Origin<'a> {
        match (before, pressed) {
            (Before::Leaf(earlier), _) => Origin::Cue(earlier),
            (Before::Song { cue }, _) => {
                Origin::Trail(Trail::new(self.passed(cue, steps), at_once))
            }
            (Before::Output { .. }, Pressed::Output(pressed)) => Origin::Output(pressed),
            (Before::Output { .. }, Pressed::Cues(_)) if fade_in.elapsed >= fade_in.time => {
                Origin::Cue(None)
            }
            (Before::Output { .. }, Pressed::Cues(before)) => {
                let cues = self.trail(look, before, steps.at.unwrap_or_default());
                Origin::Trail(Trail::new(cues, at_once))
            }
        }
    }

    /// The leaf whose values the cue stack `look` of the plan offers `since` its start with
    /// `steps`, where they fade in from, and how far this Fade in is.
    fn leaf(
        &self,
        look: Option<u16>,
        steps: &CueSteps,
        since: Since,
    ) -> Option<(&Leaf, Before<'_>, Progress)> {
        let Now {
            row,
            before,
            fade_in,
            from_output,
            unit,
            start,
            span,
        } = self.now(look, steps, since)?;
        let item = row.stack.cues.get(row.cue)?;
        let (leaf, later) = self.shows(item, span, span.covers(fade_in, unit), steps)?;
        let (before, fade_in) = match (later, from_output) {
            (Later::Output(fade_in), _) => (Before::Output { lets_go: false }, fade_in),
            (Later::Cue(earlier, fade_in), _) => (Before::Leaf(earlier), fade_in),
            (Later::None, Some(from)) => {
                let lets_go = self.top.timing == Timing::Cue;
                (Before::Output { lets_go }, from.fade_in)
            }
            (Later::None, None)
                if fade_in.elapsed < fade_in.time
                    && (self.passed(row.cue, steps).next()).is_some_and(|last| last.part < 1.0) =>
            {
                (Before::Song { cue: row.cue }, fade_in)
            }
            (Later::None, None) => {
                let earlier = before
                    .filter(|_| fade_in.elapsed < fade_in.time)
                    .and_then(|at| row.stack.cues.get(at))
                    .and_then(|item| self.last(item, (start, span.start), unit, steps));
                (Before::Leaf(earlier), fade_in)
            }
        };
        Some((leaf, before, fade_in))
    }

    /// The cues of the show of a song before its cue `cue`, the newest one first: each as far as it
    /// came in its Fade in when the cue after it started, back to one that came to its end, or to the
    /// first one that the hand did not let go ([`stays`]). The oldest of too many counts as at its
    /// end.
    fn passed(&self, cue: usize, steps: &CueSteps) -> impl Iterator<Item = Showed<'_>> {
        let times: &[Duration] = match &self.top.timing {
            Timing::Song(times) => times,
            Timing::Chase | Timing::Cue => &[],
        };
        let first = stays(times, steps);
        let mut ended = false;
        (1..=TRAIL).map_while(move |back| {
            let at = (cue.checked_sub(back)).filter(|at| !ended && *at >= first)?;
            let (Item::Own(leaf), [from, until]) = (self.top.cues.get(at)?, times.get(at..at + 2)?)
            else {
                return None;
            };
            let fade_in = Progress {
                elapsed: until.saturating_sub(*from),
                time: leaf.times.fade_in,
            };
            let part = if back == TRAIL && at > 0 {
                1.0
            } else {
                fade_in.part()
            };
            ended = part >= 1.0;
            let level = u8::MAX;
            Some(Showed { leaf, part, level })
        })
    }

    /// The cues that the cue of the last press at `pressed` fades from, the newest one first, when a
    /// take showed `before` up to this press, and how many of `before` they are.
    fn trail<'a>(
        &'a self,
        look: Option<u16>,
        before: Passed<'a>,
        pressed: Since,
    ) -> impl Iterator<Item = Showed<'a>> {
        let mut until = pressed;
        let mut rest = before;
        let mut earlier = None;
        from_fn(move || {
            if earlier.is_some() {
                return earlier.take();
            }
            let (step, level, older) = rest.split_last()?;
            rest = older;
            let (leaf, from, fade_in) = self.leaf(look, &CueSteps::from(*step), until)?;
            let showed = |leaf, part| Showed { leaf, part, level };
            let part = fade_in.part();
            match from {
                _ if part >= 1.0 => rest = Passed::default(),
                // the oldest of them counts as at the end of its Fade in
                Before::Output { .. } if rest.is_empty() => return Some(showed(leaf, 1.0)),
                Before::Output { .. } => until = step.at.unwrap_or_default(),
                Before::Leaf(cue) => {
                    earlier = cue.map(|cue| showed(cue, 1.0));
                    rest = Passed::default();
                }
                // a take has rows of cue stacks, and none of the show of a song
                Before::Song { .. } => rest = Passed::default(),
            }
            Some(showed(leaf, part))
        })
    }

    /// The start of the cue that shows and of the cue before it, `since` the start of the play
    /// of the cue stack `look` with `steps`, for the first levels of reference
    /// ([`CueSteps::starts`]).
    fn starts(
        &self,
        look: Option<u16>,
        steps: &CueSteps,
        since: Since,
    ) -> Option<[Since; CUE_STARTS]> {
        let mut starts = [Since::default(); CUE_STARTS];
        let mut rest = starts.iter_mut();
        let Now {
            row,
            before,
            start,
            span,
            ..
        } = self.now(look, steps, since)?;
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
                    let shown = stack.at(Some(*look), span, steps)?;
                    Some((stack, shown.cue, shown.before, span.start, shown.span))
                }
                Item::Own(_) => None,
            };
        }
        Some(starts)
    }
}

/// Where the values of the leaf that shows fade in from.
enum Before<'a> {
    /// The values of this leaf, the one of the cue before it, else the value below (A 50).
    Leaf(Option<&'a Leaf>),
    /// The cues of the show of a song before its cue `cue`, which came in the Fade in of the one
    /// before it ([`Cues::passed`]).
    Song { cue: usize },
    /// What the cue stack showed at the last press on Go or Back (A 55), or at a change of the cues
    /// ([`FromOutput`]). `lets_go`: each other channel that the cue stack had control of then
    /// goes to the value below.
    Output { lets_go: bool },
}

/// A Fade in from `from`, as far as `fade_in` is, with no Fade out. With `at_once` there is no
/// Fade in from the value below.
fn fades_in(from: FadeStart, fade_in: Progress, at_once: bool) -> Fade {
    Fade {
        from,
        to_below: false,
        fade_in: match from {
            FadeStart::Below if at_once => Progress {
                time: Duration::ZERO,
                ..fade_in
            },
            FadeStart::Below
            | FadeStart::Cue(_)
            | FadeStart::Mix(_)
            | FadeStart::Output(_)
            | FadeStart::OutputDirect(_) => fade_in,
        },
        fade_out: None,
    }
}

/// Each word of `leaf` on its field through `targets`, and where its Fade in starts: the word
/// of `earlier` on the same field, else the value below (A 50). For a plan with no channel
/// value: it finds each word of `earlier` with no search for its channel.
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
                let cued = |word| {
                    FadeStart::Cue(CueWord::Attribute {
                        word,
                        intensity: None,
                    })
                };
                emit(field, word, from.map_or(FadeStart::Below, cued));
            }),
        None => leaf
            .words
            .offer(targets, |field, word| emit(field, word, FadeStart::Below)),
    }
}

/// The field of each channel in `sets`, one set for each universe: a pair once, and one channel of
/// a pair when the other channel is not in `sets`. A channel that no field has is one that a
/// channel value held.
fn left<'a>(sets: &'a [ChannelSet], targets: Targets<'a>) -> impl Iterator<Item = Field> + 'a {
    let has = |at: u32| {
        let at = usize::try_from(at).unwrap_or(usize::MAX);
        (sets.get(at / ADDRESSES)).is_some_and(|set| set.has(at % ADDRESSES))
    };
    let all = (0..).zip(sets).flat_map(|(universe, set)| {
        (set.addresses())
            .filter_map(move |address| u32::try_from(universe * ADDRESSES + address).ok())
    });
    all.filter_map(move |at| match targets.owner(at) {
        Some((field @ Field::Word(Pair { coarse, fine }), ..)) if has(coarse) && has(fine) => {
            (at == coarse).then_some(field)
        }
        Some((field @ Field::Byte(_), ..)) => Some(field),
        Some((Field::Word(_), ..)) | None => Some(Field::Byte(at)),
    })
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
    /// The show of a song, which plays through its parts only ([`Plan::sounding`]).
    Show(Show),
}

impl PlanKind {
    fn storage(&self) -> usize {
        match self {
            PlanKind::Cues(cues) => cues.storage(),
            PlanKind::Show(show) => show.storage(),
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
                    + timed.leaves.iter().map(Leaf::bytes).sum::<usize>()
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
    /// Whether a cue of the plan holds a channel value (PROGRAMMER-CHANNELS).
    direct: bool,
    /// Whether a cue of the plan has an FX.
    fx: bool,
}

impl Plan {
    /// The cue stack that the plan plays: `None` for the show of a song and for its cues.
    pub const fn look(&self) -> Option<u16> {
        self.look
    }

    /// Whether a cue of the plan holds a channel value: then the Mixer needs the intensities of
    /// all plays before their other values ([`engine_core::Offers::channel`]).
    pub const fn has_channels(&self) -> bool {
        self.direct
    }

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
    /// cue before it: it fades in from it in its Fade in, from as far as that one came, and a
    /// channel that it does not hold goes to the value below (Q20). A cue of this plan holds its own values: a cue that refers
    /// to a cue stack is refused with `NoSuchLook`, because the show of a song plays it with the
    /// plan of that look.
    pub(crate) fn song<C: Borrow<Cue>>(
        cues: impl Iterator<Item = (Duration, C)>,
        patch: &Patch,
        room: usize,
    ) -> Result<Self, Refusal> {
        let mut left = room;
        let mut shared = BTreeMap::new();
        let mut times = Vec::new();
        let items = Stack::items(
            cues.map(|(time, cue)| {
                times.push(time);
                cue
            }),
            (None, Speed::Normal),
            &|_| Err(Refusal::NoSuchLook),
            patch,
            (&mut Vec::new(), &mut left, &mut shared),
        )?;
        let top = Stack {
            timing: Timing::Song(times.into()),
            unit: TimeUnit::Seconds,
            cues: items,
            steps: Box::default(),
            ends: None,
        };
        Self::of_cues(None, Cues::new(top, shared), room)
    }

    /// The plan of `cues`, when its storage fits `room`.
    fn of_cues(look: Option<u16>, cues: Cues, room: usize) -> Result<Self, Refusal> {
        let most = cues.leaves().map(Leaf::visits).max().unwrap_or(0);
        let visits = match cues.top.timing {
            Timing::Chase | Timing::Song(_) => most,
            // in the Fade in after a Go or Back, the new cue and the channels that the cue
            // stack had control of at the press (A 55): a Go in a Fade in keeps the channels
            // that still go to the value below, so these can come from each cue, each shared
            // cue stack once
            Timing::Cue => cues
                .leaves()
                .map(Leaf::visits)
                .fold(most, usize::saturating_add),
        };
        let kind = PlanKind::Cues(cues);
        if kind.storage() > room {
            return Err(Refusal::WorkLimit);
        }
        Ok(Self::new(look, kind, sample_work(visits, 1)?))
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

    /// The plan of the show of a song.
    pub(crate) fn show(show: Show) -> Self {
        let work = show.work();
        Self::new(None, PlanKind::Show(show), work)
    }

    /// This plan, which takes the place of `before` in a play: the FX of the show of a song that go
    /// on keep their places.
    pub fn after(mut self: Arc<Self>, before: &Self) -> Arc<Self> {
        if let (
            Some(Self {
                kind: PlanKind::Show(show),
                ..
            }),
            PlanKind::Show(before),
        ) = (Arc::get_mut(&mut self), &before.kind)
        {
            show.keep_fx(before);
        }
        self
    }

    fn new(look: Option<u16>, kind: PlanKind, work: usize) -> Self {
        let bytes = size_of::<Self>() + kind.storage();
        let direct = match &kind {
            PlanKind::Cues(cues) => cues.leaves().any(|leaf| !leaf.direct.is_empty()),
            PlanKind::Timed(_) => false,
            PlanKind::Show(show) => show.plans().any(Self::has_channels),
        };
        let fx =
            matches!(&kind, PlanKind::Cues(cues) if cues.leaves().any(|leaf| !leaf.fx.is_empty()));
        Self {
            look,
            kind,
            work,
            bytes,
            direct,
            fx,
        }
    }

    /// What sounds `since` the start of a play of the plan, from the lowest to the highest: the
    /// plan itself, or each part of the show of a song at the Playhead `since`, with its own time
    /// and its Fade out (SONG-SHOW). Allocates nothing.
    pub fn sounding(&self, since: Since) -> impl Iterator<Item = Sounding<'_>> {
        self.sounding_with(since, &Hands::NONE)
    }

    /// As [`Self::sounding`], while the hand has what `hands` say of the take of the song.
    pub fn sounding_with<'a>(
        &'a self,
        since: Since,
        hands: &'a Hands,
    ) -> impl Iterator<Item = Sounding<'a>> {
        let (itself, show) = match &self.kind {
            PlanKind::Show(show) => (None, Some(show)),
            PlanKind::Cues(_) | PlanKind::Timed(_) => {
                let itself = Sounding {
                    part: None,
                    fx_of: None,
                    plan: self,
                    since,
                    moving: since,
                    beat: None,
                    fade_out: None,
                    at_once: false,
                    own: None,
                    values: None,
                };
                (Some(itself), None)
            }
        };
        let parts = show
            .into_iter()
            .flat_map(move |show| show.sounding(since.of(TimeUnit::Seconds), hands));
        itself.into_iter().chain(parts)
    }

    /// How long the Playhead has from `since` to the next beat on which the FX of the show of a song
    /// step, while the hand has what `hands` say. `None` for a plan that is no show, and while
    /// nothing of the show sounds.
    pub fn until_beat(&self, since: Since, hands: &Hands) -> Option<Duration> {
        match &self.kind {
            PlanKind::Show(show) => show.until_beat(since.of(TimeUnit::Seconds), hands),
            PlanKind::Cues(_) | PlanKind::Timed(_) => None,
        }
    }

    /// The level that the take of the song gives each modifier slot ([`engine_core::MODIFIERS`]) at
    /// the Playhead `since`, while the hand has what `hands` say (RECORD-LIVE). `slot` gives the
    /// place of the group master of a group.
    pub fn master_levels(
        &self,
        since: Since,
        hands: &Hands,
        slot: impl Fn(&Text) -> Option<usize>,
    ) -> [Option<u8>; MODIFIERS] {
        match &self.kind {
            PlanKind::Show(show) => show.master_levels(since.of(TimeUnit::Seconds), hands, slot),
            PlanKind::Cues(_) | PlanKind::Timed(_) => [None; MODIFIERS],
        }
    }

    /// Each time in which `take`, which this show of a song plays, has a thing on ([`TakeTime`]).
    pub fn take_times(&self, take: &Take) -> Vec<TakeTime> {
        match &self.kind {
            PlanKind::Show(show) => show.take_times(take),
            PlanKind::Cues(_) | PlanKind::Timed(_) => Vec::new(),
        }
    }

    /// The cue of each row of Go and Back after a press in the row `row` of the cues `cues`, a Back
    /// when `back`. `None` when the plan has no such row.
    pub(crate) fn stepped(
        &self,
        cues: [u16; LEVELS],
        (row, back): (u8, bool),
    ) -> Option<[u16; LEVELS]> {
        let steps = CueSteps {
            cues,
            ..CueSteps::default()
        };
        let look = self.rows(steps).nth(usize::from(row))?.look;
        let row = (row, self.cue_steps(look)?);
        if back {
            rows_after_back(cues, row)
        } else {
            rows_after_go(cues, row)
        }
    }

    /// The place in `steps` of the first cue that the cue at `shows` fades from in a take.
    pub(crate) fn fades_from(&self, steps: &[Rows], shows: usize) -> usize {
        let first = shows.saturating_sub(TRAIL);
        let (PlanKind::Cues(cues), Some(at)) = (&self.kind, steps.get(shows).and_then(|s| s.at))
        else {
            return shows;
        };
        let steps = steps.get(first..=shows).unwrap_or_default();
        // which cues they are does not depend on the fader
        let before = Passed::new(steps, |_| u8::MAX);
        shows - (cues.trail(self.look, before, at).count()).min(shows - first)
    }

    /// A frozen play retains its original linked IDs even when the saved graph changes.
    pub fn uses(&self, look: u16) -> bool {
        self.look == Some(look)
            || self.uses_palette(look)
            || match &self.kind {
                PlanKind::Cues(cues) => cues.refers_to(look),
                PlanKind::Timed(timed) => timed.saved.binary_search(&look).is_ok(),
                PlanKind::Show(show) => show.plans().any(|plan| plan.uses(look)),
            }
    }

    /// A retained Wave still needs its palette even if the currently saved Wave
    /// has switched to inline swatches.
    pub fn uses_palette(&self, look: u16) -> bool {
        matches!(&self.kind, PlanKind::Timed(timed) if timed.palettes.binary_search(&look).is_ok())
    }

    /// A cue stack with one cue that holds its own values and no movement: its values stay the same
    /// in time.
    pub fn is_static(&self) -> bool {
        match &self.kind {
            PlanKind::Cues(cues) => match &*cues.top.cues {
                [Item::Own(leaf)] => !leaf.fx.iter().any(|fx| fx.fx.moves()),
                _ => false,
            },
            PlanKind::Timed(_) | PlanKind::Show(_) => false,
        }
    }

    /// The number of cues that Go and Back step through in the row of the cue stack `look`
    /// (A 55, A 147): the cue stack of the plan, or a cue stack that a cue of the plan refers
    /// to, with cue timing. `None` for a cue stack with chase timing, for a cue stack that the
    /// plan does not hold and for a timed plan.
    pub fn cue_steps(&self, look: u16) -> Option<u16> {
        let PlanKind::Cues(cues) = &self.kind else {
            return None;
        };
        self.stack(cues, look)
            .filter(|stack| stack.timing == Timing::Cue)
            .and_then(|stack| u16::try_from(stack.cues.len()).ok())
    }

    /// The cue stack `look` of `cues`, the cue stacks of the plan.
    fn stack<'a>(&self, cues: &'a Cues, look: u16) -> Option<&'a Stack> {
        if Some(look) == self.look {
            Some(&cues.top)
        } else {
            cues.stack(look)
        }
    }

    /// The rows of Go and Back of a play of the plan with `steps` (A 147, [`Cues::rows`]):
    /// each with its cue stack, its cue and the cue that Go starts next in it, after the last
    /// cue Cue 1 (A 56, A 146). A cue stack with chase timing and a timed plan have none.
    pub fn rows(&self, steps: CueSteps) -> impl Iterator<Item = StepRow> + '_ {
        let cues = match &self.kind {
            PlanKind::Cues(cues) => Some(cues),
            PlanKind::Timed(_) | PlanKind::Show(_) => None,
        };
        cues.into_iter()
            .flat_map(move |cues| cues.rows(self.look, steps.cues))
            .filter_map(|row| {
                Some(StepRow {
                    look: row.look?,
                    cue: u16::try_from(row.cue).unwrap_or(u16::MAX),
                    next: Some(row.stack.cue_after(row.cue)),
                })
            })
    }

    /// The cue stack and its cue, counted from 0, whose values [`Self::offer`] offers `since`
    /// the start of the cue stack with `steps` ([`Cues::now`]): with chase timing the cue of
    /// the chase at that time (A 50, A 52), with cue timing the cue of its deepest row of Go
    /// and Back (A 55, A 147). When that cue refers to a cue stack, the cue that this cue
    /// stack shows ([`Cues::runs`]). `since` is `None` when the time is not known: then a cue
    /// stack with chase timing has no cue, and a cue stack with cue timing gives the cue of
    /// its deepest row, because the time of the cue stack that it refers to is not known. A
    /// timed plan has no cue.
    pub fn shown_cue(&self, steps: CueSteps, since: Option<Since>) -> Option<(u16, usize)> {
        let PlanKind::Cues(cues) = &self.kind else {
            return None;
        };
        let run = since.and_then(|since| cues.runs(self.look, &steps, since).last());
        run.map(|run| (run.look, run.shown.cue)).or_else(|| {
            let row = cues.rows(self.look, steps.cues).last()?;
            Some((row.look?, row.cue))
        })
    }

    /// The starts of the cues that the plan shows `since` its start with `steps`
    /// ([`CueSteps::starts`]). `None` when each cue stack of the plan has the same Time unit:
    /// then no cue reads the count of the other unit.
    pub fn cue_starts(&self, steps: CueSteps, since: Since) -> Option<[Since; CUE_STARTS]> {
        match &self.kind {
            PlanKind::Cues(cues) if cues.mixed => cues.starts(self.look, &steps, since),
            PlanKind::Cues(_) | PlanKind::Timed(_) | PlanKind::Show(_) => None,
        }
    }

    /// The steps of a play that shows `steps`, when `next` takes the place of this plan after the
    /// change `moved` of the cues of a cue stack (CUE-REMOVE, CUE-ORDER), and whether the cue then
    /// fades from the output of the last frame. The cue that shows stays the active cue at its new
    /// place, also in a cue stack that a cue refers to. When it is gone, the next cue starts, after
    /// the last cue Cue 1, as after Go. A new Speed keeps each cue at its place too (CELL-SPEED).
    /// `moment` is the last frame and now, since the start of the play, and `None` for a play that
    /// waits for its Start.
    pub fn steps_after(
        &self,
        moved: CueMove,
        next: &Self,
        mut steps: CueSteps,
        moment: Option<(Since, Since)>,
    ) -> (CueSteps, bool) {
        let (PlanKind::Cues(cues), PlanKind::Cues(after)) = (&self.kind, &next.kind) else {
            return (steps, false);
        };
        let before = steps;
        let shows = moment
            .map(|(lit, _)| cues.showing(self.look, &before, lit))
            .unwrap_or_default();
        let mut rows = (0..).zip(cues.rows(self.look, steps.cues));
        if let Some((level, row)) = rows.find(|(_, row)| row.look == Some(moved.look)) {
            let span = Span {
                start: steps.at.unwrap_or_default(),
                now: moment.map_or_else(Since::default, |(_, now)| now),
            };
            let since = row.stack.count(row.look, span, &steps);
            let showed = (row.cue, since, Duration::ZERO);
            let Some((cue, place, stays)) = next
                .stack(after, moved.look)
                .and_then(|stack| (row.stack).place_after(moved, stack, showed, (span, false)))
            else {
                return (steps, false);
            };
            let mut each = steps.cues.iter_mut().skip(usize::from(level));
            if let Some(shows) = each.next() {
                *shows = u16::try_from(cue).unwrap_or(u16::MAX);
            }
            if !stays {
                each.for_each(|below| *below = 0);
            }
            return match moment {
                None => (steps, false),
                Some(_) if stays => (steps.with_chase(place, &shows), false),
                Some((_, now)) => {
                    steps.row = level;
                    steps.at = Some(now);
                    (steps, true)
                }
            };
        }
        let Some((lit, now)) = moment else {
            return (steps, false);
        };
        let mut fades = false;
        for run in cues.runs(self.look, &before, lit) {
            let after_now = |steps: &CueSteps| {
                (after.runs(next.look, steps, now))
                    .find(|new| new.look == run.look)
                    .map(|new| (new.span.start, new.fades))
            };
            let start = after_now(&steps).map_or(run.span.start, |(start, _)| start);
            let unit = run.stack.unit;
            // a cue that fades in from the light of the changed cue stack keeps this light, and so
            // does a cue stack whose cue has another start at the new Speed
            let moved = if run.look == moved.look {
                moved
            } else if run.fades_from_reference() || start.of(unit) != run.span.start.of(unit) {
                CueMove::in_place(run.look)
            } else {
                continue;
            };
            let showed = (
                run.shown.cue,
                run.stack.count(Some(run.look), run.span, &steps),
                now.after(lit).of(unit),
            );
            let Some(stack) = next.stack(after, run.look) else {
                continue;
            };
            let begins = run.fades || run.shown.from_output.is_some_and(|from| from.begins);
            let goes_on = (Span { start, now }, begins);
            let Some((_, place, stays)) = run.stack.place_after(moved, stack, showed, goes_on)
            else {
                continue;
            };
            steps = steps.with_chase(place, &shows);
            if !stays {
                return (steps, true);
            }
            fades |= begins || after_now(&steps).is_some_and(|(_, fades)| fades);
            steps.starts = next.cue_starts(steps, now).unwrap_or(steps.starts);
        }
        (steps, fades)
    }

    /// The song time of the cue that shows at the Playhead `at`, in the plan of the cues of a song
    /// ([`Self::song`]).
    pub(crate) fn cue_since(&self, at: Duration) -> Option<Duration> {
        let PlanKind::Cues(cues) = &self.kind else {
            return None;
        };
        let Timing::Song(times) = &cues.top.timing else {
            return None;
        };
        let next = times.partition_point(|time| *time <= at);
        times.get(next.checked_sub(1)?).copied()
    }

    /// The lights of the values `name` that the take of the song holds, as runs of light numbers
    /// counted from 1.
    pub fn held(&self, name: HoldName) -> Option<impl Iterator<Item = (u16, u16)> + '_> {
        let PlanKind::Show(show) = &self.kind else {
            return None;
        };
        let PlanKind::Cues(cues) = &show.held(name)?.kind else {
            return None;
        };
        let entries = &cues.leaves().next()?.entries;
        Some(entries.iter().map(|entry| (entry.light, entry.count)))
    }

    /// Whether the plan can stop by itself: a cue stack with chase timing and the order One
    /// time (A 52).
    pub fn ends(&self) -> bool {
        matches!(&self.kind, PlanKind::Cues(cues) if cues.top.ends.is_some())
    }

    /// The time from the start to the end of the only round of a cue stack that can stop by itself
    /// ([`Self::ends`]), when a beat lasts `beat`.
    pub(crate) fn pass(&self, beat: Duration) -> Option<Duration> {
        let PlanKind::Cues(cues) = &self.kind else {
            return None;
        };
        (cues.top.ends).map(|_| cues.top.unit.time(cues.top.round(), beat))
    }

    /// The Fade out with which a cue stack with the order One time stops `since` the start of a
    /// play with `steps`, when its round is done: after the Hold of its last cue (A 52). `None`
    /// while it plays.
    pub fn ended(&self, steps: &CueSteps, since: impl Into<Since>) -> Option<Duration> {
        let PlanKind::Cues(cues) = &self.kind else {
            return None;
        };
        let span = Span {
            start: Since::default(),
            now: since.into(),
        };
        (cues.top.ends).filter(|_| cues.top.count(self.look, span, steps) >= cues.top.round())
    }

    /// The places of FX that a play of the plan takes while its rows of Go and Back show the
    /// cues `rows` (FX-ITEM). With cue timing the FX of the cue that shows. With chase timing,
    /// which has no Go for each cue, the most FX of its cues at one time: of 2 cues together
    /// when a cue has a Fade in. The show of a song takes the most of its parts that sound
    /// together.
    pub fn fx_places(&self, rows: [u16; LEVELS]) -> usize {
        match &self.kind {
            PlanKind::Cues(cues) => cues.fx_at(&cues.top, &rows).0,
            PlanKind::Timed(timed) => timed.leaves.iter().map(|leaf| leaf.fx.len()).sum(),
            PlanKind::Show(show) => show.fx_places(),
        }
    }

    /// The FX that fade out after a Go or Back from the rows `from` to the rows `to`: those of
    /// the cue that leaves, in the Fade in of the cue that comes. `None` when this cue has no Fade
    /// in: then no FX of the play fades out.
    pub fn fx_leaving(&self, from: [u16; LEVELS], to: [u16; LEVELS]) -> Option<usize> {
        let PlanKind::Cues(cues) = &self.kind else {
            return None;
        };
        let (_, fades) = cues.fx_at(&cues.top, &to);
        // a cue that starts again keeps its FX
        let leaves = |from| cues.fx_at(&cues.top, from).0;
        fades.then(|| if from == to { 0 } else { leaves(&from) })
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
            PlanKind::Show(show) => show.plans().all(|plan| plan.bindings_match(patch)),
        }
    }

    pub fn finished(&self, elapsed: impl Into<Elapsed>, usage: Use) -> bool {
        match &self.kind {
            PlanKind::Cues(_) | PlanKind::Show(_) => false,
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
    /// cue does not hold. Only these channels are visited, not the other cues. With chase timing
    /// the cue that showed at a change of the cues, or that started then, goes from the output of
    /// that moment too ([`ChasePlace`]). It offers only the channels of its cue, as each cue of a
    /// chase does.
    ///
    /// A cue that refers to a cue stack offers the words of the cue that this cue stack shows
    /// (A 60), with the Fade in of the cue. After it, a later cue of that cue stack fades from
    /// the cue before it (A 63).
    ///
    /// In a take `pressed` has the cues before the press in place of the output.
    ///
    /// The show of a song offers nothing itself: each of its parts offers ([`Self::sounding`]).
    pub fn offer<'a>(
        &self,
        (elapsed, usage): (Elapsed, Use),
        (since, at_once): (impl Into<Since>, bool),
        (steps, pressed, unclaimed): (
            impl Into<CueSteps>,
            impl Into<Pressed<'a>>,
            &mut [ChannelSet],
        ),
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
                let Some((leaf, before, fade_in)) = cues.leaf(self.look, &steps, since) else {
                    return false;
                };
                if let Before::Leaf(earlier) = before
                    && !self.direct
                {
                    offer_after(leaf, earlier, targets, |field, word, from| {
                        each(field, word, fades_in(from, fade_in, at_once));
                    });
                    return offered;
                }
                // the channels that the play had at the press and that its cue does not hold go
                // to the value below
                let leaves = matches!(before, Before::Output { lets_go: true })
                    && fade_in.elapsed < fade_in.time
                    && !at_once;
                let origin = cues.origin(
                    self.look,
                    (before, fade_in),
                    (pressed.into(), &steps),
                    at_once,
                );
                if leaves {
                    origin.controlled(unclaimed, targets);
                }
                leaf.words.offer(targets, |field, word| {
                    if leaves {
                        field.take_from(unclaimed);
                    }
                    for part in leaf.free(field) {
                        let from = origin.start(part, targets);
                        let word = field.part(part, word);
                        each(part, word, fades_in(from, fade_in, at_once));
                    }
                });
                if leaves {
                    for (at, _) in &leaf.direct {
                        Field::Byte(*at).take_from(unclaimed);
                    }
                    for field in left(unclaimed, targets) {
                        let from = origin.start(field, targets);
                        if let Some(word) = from.word() {
                            let fade = Fade {
                                to_below: true,
                                ..fades_in(from, fade_in, at_once)
                            };
                            each(field, word, fade);
                        }
                    }
                }
                offered |= !leaf.direct.is_empty();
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
            PlanKind::Show(_) => {}
        }
        offered
    }

    /// Each channel value that the plan offers at the moment that [`Self::offer`] says: `emit`
    /// takes its channel, counted from 0 over the space, the value, and how far its fade is, as
    /// `offer` gives it. A channel has one of the two: `offer` gives no word on a channel with a
    /// channel value of the same cue (PROGRAMMER-CHANNELS). A timed plan has none.
    pub fn offer_channels<'a>(
        &self,
        (since, at_once): (impl Into<Since>, bool),
        (steps, pressed, targets): (impl Into<CueSteps>, impl Into<Pressed<'a>>, Targets<'_>),
        mut emit: impl FnMut(u32, u8, Fade),
    ) {
        let PlanKind::Cues(cues) = &self.kind else {
            return;
        };
        if !self.direct {
            return;
        }
        let steps = steps.into();
        let Some((leaf, before, fade_in)) = cues.leaf(self.look, &steps, since.into()) else {
            return;
        };
        let origin = cues.origin(
            self.look,
            (before, fade_in),
            (pressed.into(), &steps),
            at_once,
        );
        for &(at, value) in &leaf.direct {
            let from = origin.start(Field::Byte(at), targets);
            emit(at, value, fades_in(from, fade_in, at_once));
        }
    }

    /// Runs in `places` each FX that the plan shows at the moment that [`Self::offer`] says, `moving`
    /// since the start of its play, which has the entry `entry`: `emit` takes the FX and how it is
    /// in this frame. In a Fade in the FX of the cue that comes get larger from nothing, and the FX
    /// of the cue before it go to nothing. From a press on Go or Back on, or from a change of the
    /// cues, each FX goes from the part that it had then. The FX of a cue that comes again go on.
    /// The show of a song has only the FX of its parts ([`Self::sounding`]). Allocates nothing.
    pub fn run_fx<'a>(
        &'a self,
        (places, entry): (&mut FxPlaces, usize),
        (since, moving, at_once): (Since, Since, bool),
        (steps, pressed): (&CueSteps, impl Into<Pressed<'a>>),
        mut emit: impl FnMut(&'a LeafFx, FxNow),
    ) {
        let PlanKind::Cues(cues) = &self.kind else {
            return;
        };
        let shows = (self.fx).then(|| cues.leaf(self.look, steps, since));
        let Some((leaf, before, fade_in)) = shows.flatten() else {
            return;
        };
        let beats = moving.of(TimeUnit::Beats).as_secs_f64();
        let mut run = |places: &mut FxPlaces, fx: &'a LeafFx, (from, to)| {
            let fade = FxFade { from, to, fade_in };
            if let Some(now) = places.run((entry, fx.item), (beats, fx.rate()), fade) {
                emit(fx, now);
            }
        };
        let origin = cues.origin(
            self.look,
            (before, fade_in),
            (pressed.into(), steps),
            at_once,
        );
        let (from, earlier) = match origin {
            Origin::Trail(trail) => {
                let own = trail.shares().find(|(cue, _)| core::ptr::eq(*cue, leaf));
                for fx in &leaf.fx {
                    run(places, fx, (Some(own.map_or(0.0, |(_, share)| share)), 1.0));
                }
                let others = trail.shares().filter(|(cue, _)| !core::ptr::eq(*cue, leaf));
                for (cue, share) in others {
                    for fx in &cue.fx {
                        run(places, fx, (Some(share), 0.0));
                    }
                }
                return;
            }
            Origin::Output(_) => (None, None),
            Origin::Cue(Some(earlier)) if !core::ptr::eq(earlier, leaf) => {
                (Some(0.0), Some(earlier))
            }
            Origin::Cue(None) if !at_once => (Some(0.0), None),
            Origin::Cue(_) => (Some(1.0), None),
        };
        for fx in &leaf.fx {
            run(places, fx, (from, 1.0));
        }
        for fx in earlier.into_iter().flat_map(|earlier| &earlier.fx) {
            run(places, fx, (Some(1.0), 0.0));
        }
        if from.is_none() && fade_in.elapsed < fade_in.time {
            for item in places.leaving(entry).into_iter().flatten() {
                if let Some(fx) = self.fx_beside(item).and_then(|fx| fx.get(item.at)) {
                    run(places, fx, (None, 0.0));
                }
            }
        }
    }

    /// The FX with a script that a play of the plan can start next, `since` its start with `steps`,
    /// each with what sounds of the plan when it starts. Its place is the number of the cues that
    /// come before its cue: those of the show of a song that start in a later part come after the
    /// parts before it, and a part in its Fade out starts no cue. The FX of a cue that shows are not
    /// in them, because they go on when it starts again ([`Self::run_fx`]). An FX can come more than
    /// once. The hand has what `hands` say of the take of the song. Allocates nothing.
    pub fn fx_next<'a>(
        &'a self,
        steps: &CueSteps,
        since: Since,
        hands: &'a Hands,
    ) -> impl Iterator<Item = (usize, Sounding<'a>, &'a LeafFx)> + use<'a> {
        let steps = *steps;
        let mut shown = self
            .sounding_with(since, hands)
            .filter_map(move |sounding| {
                let Sounding { plan, since, .. } = sounding;
                let (leaf, ..) =
                    (plan.with_fx()?).leaf(plan.look, &sounding.steps(steps), since)?;
                leaf.scripts().next()?;
                Some((sounding.fx_of, leaf))
            });
        // each has one of the places of the FX
        let shown: [_; Cue::FX] = array::from_fn(|_| shown.next());
        let shows = move |sounding: &Sounding<'_>, cue: &Leaf| {
            let mut of = (shown.iter().flatten()).filter(|(of, _)| *of == sounding.fx_of);
            of.any(|(_, leaf)| core::ptr::eq(*leaf, cue))
        };
        let now = (self.sounding_with(since, hands))
            .filter(|sounding| sounding.fade_out.is_none())
            .map(|sounding| (0, sounding, false));
        let show = match &self.kind {
            PlanKind::Show(show) => Some(show),
            PlanKind::Cues(_) | PlanKind::Timed(_) => None,
        };
        let later = (show.into_iter())
            .flat_map(move |show| show.coming(since.of(TimeUnit::Seconds), hands))
            .map(|(before, sounding)| (before, sounding, true));
        now.chain(later)
            .flat_map(move |(before, sounding, starts)| {
                let Sounding { plan, since, .. } = sounding;
                let at = (&sounding.steps(steps), since);
                let cues = plan.with_fx().map(|cues| cues.next(plan.look, at, starts));
                (cues.into_iter().flatten())
                    .filter(move |cue| !shows(&sounding, cue))
                    .enumerate()
                    .map(move |(place, cue)| (before + place, sounding, cue))
            })
            .flat_map(|(place, sounding, cue)| cue.scripts().map(move |fx| (place, sounding, fx)))
    }

    /// The cue stacks of the plan, when a cue of them has an FX.
    fn with_fx(&self) -> Option<&Cues> {
        match &self.kind {
            PlanKind::Cues(cues) if self.has_fx() => Some(cues),
            PlanKind::Cues(_) | PlanKind::Timed(_) | PlanKind::Show(_) => None,
        }
    }

    /// Whether a cue of the plan has an FX. Not for the show of a song.
    pub(crate) const fn has_fx(&self) -> bool {
        self.fx
    }

    /// The FX with a script of the cues of the cue stack of the plan, without those of a cue stack
    /// that a cue refers to: of the cue with which it starts (`first`), or of the other cues.
    pub(crate) fn fx_starts(&self, first: bool) -> impl Iterator<Item = &LeafFx> {
        (self.with_fx().into_iter()).flat_map(move |Cues { top, .. }| {
            (top.cues.iter().enumerate())
                .filter(move |(cue, _)| (*cue == top.first_cue()) == first)
                .filter_map(|(_, item)| item.leaf())
                .flat_map(Leaf::scripts)
        })
    }

    /// The FX `item` of this plan as `next` names it, when `next` takes the place of this plan
    /// after the change `moved` of the cues of a cue stack, or after a change of the FX of a cue: it
    /// goes on there with its own count. `None` for an FX that is gone. Allocates nothing.
    pub fn fx_after(&self, item: FxItem, moved: Option<CueMove>, next: &Self) -> Option<FxItem> {
        let cue = match moved.filter(|moved| item.look == Some(moved.look)) {
            Some(moved) => moved.place(item.cue)?,
            None => item.cue,
        };
        let after = FxItem { cue, ..item };
        let at = match (self.fx_beside(item), next.fx_beside(after)) {
            (Some(now), Some(next)) => place_after(now, next, item.at)?,
            _ => item.at,
        };
        Some(FxItem { at, ..after })
    }

    /// The FX of the cue that has the FX `item`.
    fn fx_beside(&self, item: FxItem) -> Option<&[LeafFx]> {
        let PlanKind::Cues(cues) = &self.kind else {
            return None;
        };
        let stack = match item.look {
            Some(look) => self.stack(cues, look)?,
            None => &cues.top,
        };
        match stack.cues.get(item.cue)? {
            Item::Own(leaf) => Some(&leaf.fx),
            Item::Refers { .. } => None,
        }
    }
}
