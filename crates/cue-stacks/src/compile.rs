//! Immutable plans cross to the tick by shared ownership. A plan names lights by index
//! and holds words per field of each light: the field table (`rig::Targets`) gives each
//! light's fields on the tick, so a Move swaps the table and the plan follows. A cue
//! stack offers the words of the cue that shows, with the words of the cue before it to
//! fade from, and each word goes to the Mixer.

use crate::fx::{LeafFx, RowFx, place_after};
use crate::song_show::{ShowOfSong, Sounding};
use crate::take::{Take, TakeTime};
use crate::trail::{Origin, Passed, Pressed, Rows, Showed, TRAIL, Trail};
use alloc::{
    borrow::Cow,
    boxed::Box,
    collections::{BTreeMap, BTreeSet},
    sync::Arc,
    vec::Vec,
};
use core::array;
use core::borrow::Borrow;
use core::iter::{from_fn, once, successors};
use core::time::Duration;
use engine_core::{
    ActiveCues, ActiveRow, BeatGrid, CHASES, CUE_STARTS, ChannelSet, ChaseOrder, ChasePlace, Cue,
    CueChannels, CueEntry, CueFx, CueGroupEntry, CueOwn, CueWord, Fade, FadeStart, Field, FxFade,
    FxItem, FxNow, FxPlaces, Hands, HoldName, LEVELS, Member, Pages, Pair, Progress, Refusal,
    Since, SongParts, SongPlace, Speed, StackTiming, Text, TimeUnit, next_cue, rows_after_back,
    rows_after_go,
};
use rig::{Patch, Places, Targets, Words};
use show::{Advance, Contained, Fx, Next, Of, Ref};

/// What a plan keeps of the time of a cue: its Fade in and its Hold. A plan keeps no note of
/// a cue (A 57), so a change of a note leaves the plans as they are.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Times {
    fade_in: Duration,
    hold: Duration,
    /// The Hold as the operator set it, before the Speed.
    own_hold: Duration,
    /// The cue waits for Go, and its Hold does nothing.
    waits: bool,
}

impl Times {
    fn of((fade_in, hold, ..): CueOwn, next: Next) -> Self {
        Self {
            fade_in: fade_in.duration(),
            hold: hold.duration(),
            own_hold: hold.duration(),
            waits: next == Next::Go,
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
            ..self
        }
    }

    /// The time from the start of the cue to the end of its Hold.
    fn length(self) -> Duration {
        self.fade_in.saturating_add(self.hold)
    }

    /// The time after the start of a cue with the times `next`, at the place in the cue where a
    /// cue with these times is `into` after its start: as far in its Fade in, or in its Hold. So new
    /// times move no value (CELL-SPEED). A new time to the next cue counts from now. A cue that waits, or
    /// that `rests` in a chase whose cues take no time, has no end, so its Hold stays as it is.
    fn same_place(self, next: Self, into: Duration, rests: bool) -> Duration {
        let comes = |times: Self| (times.waits, times.own_hold);
        let still = self.waits && next.waits;
        let (start, into, from, to) = match into.checked_sub(self.fade_in) {
            Some(held) if still => return next.fade_in.saturating_add(held),
            Some(_) if comes(self) != comes(next) => return next.fade_in,
            Some(held) if rests => return next.fade_in.saturating_add(held),
            Some(held) => (next.fade_in, held, self.hold, next.hold),
            None => (Duration::ZERO, into, self.fade_in, next.fade_in),
        };
        let scaled = (into.as_nanos().saturating_mul(to.as_nanos())).checked_div(from.as_nanos());
        let scaled = scaled.map_or(into, |time| {
            Duration::from_nanos(u64::try_from(time).unwrap_or(u64::MAX))
        });
        start.saturating_add(scaled)
    }
}

/// The entries of a cue, its times and its words on the checked lights of its entries, shared
/// by each play of the cue stack, for validating changes against held samples.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Leaf {
    entries: Box<[CueEntry]>,
    groups: Box<[CueGroupEntry]>,
    channels: Box<[CueChannels]>,
    /// The FX of the cue. The colours of an FX are in the words.
    fx: Box<[LeafFx]>,
    /// The rows of FX of the cue: with one of them, `fx` has their layers.
    rows: Box<[RowFx]>,
    times: Times,
    pub words: Words,
    /// The words with no FX, for the lights where the Programmer stops them. `None` for a cue with no FX.
    plain: Option<Words>,
    /// Each channel, counted from 0 over the space, that a channel value of the cue holds, in
    /// order, with its value (PROGRAMMER-CHANNELS). A Move of a fixture gives a new plan.
    direct: Box<[(u32, u8)]>,
}

impl Leaf {
    /// Its FX with a script.
    fn scripts(&self) -> impl Iterator<Item = &LeafFx> {
        self.fx.iter().filter(|fx| fx.drawing().is_some())
    }

    /// The leaf of the values of `cue` with `times`, the cue `at` of the cue stack `number`,
    /// which has the Speed `speed`.
    fn new(
        cue: &Cue,
        rows: Box<[RowFx]>,
        (number, at): (Option<u16>, usize),
        times: Times,
        speed: Speed,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        let (fx, words) = if rows.is_empty() {
            let fx = LeafFx::bind(cue, (number, at), speed, patch)?;
            (fx, patch.bind_cue(cue)?)
        } else {
            LeafFx::bind_rows((cue, &rows), (number, at), speed, patch)?
        };
        let plain = (!rows.is_empty()).then(|| patch.bind_cue(cue));
        Ok(Self {
            entries: cue.as_slice().into(),
            groups: cue.groups().into(),
            channels: cue.channels().into(),
            fx,
            rows,
            times,
            words,
            plain: plain.transpose()?,
            direct: patch.bind_channels(cue)?.into(),
        })
    }

    /// The words on a light: `is_plain` where No FX stops its FX.
    fn words_on(&self, is_plain: bool) -> &Words {
        let plain = self.plain.as_ref().filter(|_| is_plain);
        plain.unwrap_or(&self.words)
    }

    /// Each word of the cue on its field, with that of `earlier` on the same field of the same light. The lights
    /// in `no_fx` have the words with no FX. Allocates nothing.
    fn offer(
        &self,
        earlier: Option<&Self>,
        (targets, no_fx): (Targets<'_>, &BTreeSet<u32>),
        mut emit: impl FnMut(Field, u16, Option<u16>),
    ) {
        let none = Words::default();
        let parts: &[bool] = if no_fx.is_empty() {
            &[false]
        } else {
            &[false, true]
        };
        for &is_plain in parts {
            let before = earlier.map_or(&none, |leaf| leaf.words_on(is_plain));
            let on = |light: u32| no_fx.contains(&light) == is_plain;
            self.words_on(is_plain)
                .offer_from(before, targets, on, &mut emit);
        }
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
        let fields = targets.of(light);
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
    /// ([`Plan::fx_most`]) and no visits: a cue stack can have an FX in each cue, and only those of the cues
    /// that show run.
    fn visits(&self) -> usize {
        self.words.lights().saturating_add(self.direct.len())
    }

    /// Its cue, with the FX `fx`.
    fn cue(&self, fx: &[CueFx]) -> Cue {
        Cue::new(&*self.entries)
            .with_groups(&*self.groups)
            .with_channels(&*self.channels)
            .with_fx(fx)
    }

    /// Each channel, counted from 0 over the space and in order, that the cue gives a value on `patch` or
    /// that an FX of the cue changes.
    fn given(&self, patch: &Patch) -> Vec<u32> {
        let targets = patch.targets();
        let mut given = Vec::new();
        let mut give = |field| match field {
            Field::Byte(at) => given.push(at),
            Field::Word(Pair { coarse, fine }) => given.extend([coarse, fine]),
        };
        self.fields(targets, &mut give);
        for fx in &self.fx {
            // a colour of a light that no dimmer carries shows its intensity too
            fx.fields(targets, |field| targets.faded(field, &mut give));
        }
        // an FX that covers a channel has its values there also with nothing below it
        let covers = (self.fx.iter().filter_map(|fx| fx.own.old())).filter(|fx| fx.covers());
        for fx in covers {
            let cue = Cue::default().with_fx([*fx]);
            given.extend(
                targets
                    .channels()
                    .filter(|at| patch.given(&cue, *at).is_some()),
            );
        }
        given.sort_unstable();
        given.dedup();
        given
    }

    fn matches(&self, patch: &Patch) -> bool {
        let fx: Vec<CueFx> = self
            .fx
            .iter()
            .filter_map(|fx| fx.own.old().copied())
            .collect();
        let cue = self.cue(&fx);
        if let Some(first) = self.fx.first().filter(|_| !self.rows.is_empty()) {
            let FxItem { stack, cue: at, .. } = first.item;
            let bound = LeafFx::bind_rows((&cue, &self.rows), (stack, at), first.speed, patch);
            return bound.is_ok_and(|(fx, words)| *fx == *self.fx && words == self.words)
                && (patch.bind_channels(&cue))
                    .is_ok_and(|direct| direct.as_slice() == self.direct.as_ref());
        }
        patch.bind_cue(&cue).is_ok_and(|words| words == self.words)
            && (patch.bind_channels(&cue))
                .is_ok_and(|direct| direct.as_slice() == self.direct.as_ref())
            && LeafFx::match_all(&self.fx, &cue, patch)
    }
}

/// One turn of a cue stack with chase timing: the index of its cue, and the time from the
/// start of the round to the end of the Hold of the cue.
#[derive(Debug, PartialEq, Eq)]
struct Turn {
    cue: usize,
    end: Duration,
}

/// A random round has this number of turns for each cue: then the same turns come again.
const RANDOM_CUES: usize = 16;

/// What a plan needs of a saved cue stack: its cues with their ids, Cue 1 first, its order (A 52), its Speed
/// (A 132), its timing (A 54) and its Time unit (CHASE-BEATS).
#[derive(PartialEq)]
pub(crate) struct StackSource<'a> {
    /// Each cue with its id and the old form of its values.
    pub(crate) cues: Vec<(u32, &'a show::Cue, &'a Cue)>,
    /// The stored FX that the cues use, by id.
    pub(crate) fx: BTreeMap<u32, &'a Fx>,
    pub(crate) order: ChaseOrder,
    pub(crate) speed: Speed,
    pub(crate) timing: StackTiming,
    pub(crate) unit: TimeUnit,
}

impl StackSource<'_> {
    /// What a plan needs of the settings `stack`, with no cues.
    pub(crate) const fn of(stack: &show::Stack) -> Self {
        Self {
            cues: Vec::new(),
            fx: BTreeMap::new(),
            order: stack.order,
            speed: stack.speed,
            timing: StackTiming::Chase,
            unit: stack.unit,
        }
    }
}

/// Each cue stack of the show, by cue stack.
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

/// A cue of a cue stack: its own values, or the cue stack `number` that it contains and plays
/// (M4, A 60). The plan keeps the cue stack at `key` in [`Cues::shared`]: at its number once for all
/// the cues that contain it as its cues say, in the order Loop and with no values of their own on it,
/// and a copy for each other cue.
#[derive(Debug, PartialEq, Eq)]
enum Item {
    Own(Leaf),
    Refers { times: Times, number: u16, key: u16 },
}

/// The values of a cue by light and its FX.
#[derive(Clone, Default)]
struct Contents {
    light: Cue,
    rows: Box<[RowFx]>,
}

impl Contents {
    fn is_empty(&self) -> bool {
        self.light.is_empty() && self.rows.is_empty()
    }

    /// These on top of `below`: they win on each light where they set a thing, and where their FX run.
    fn on(&self, below: &Self, patch: &Patch) -> Result<Self, Refusal> {
        if self.is_empty() {
            return Ok(below.clone());
        }
        if below.is_empty() {
            return Ok(self.clone());
        }
        let places = Places::of(patch);
        // with no group entry, so that each value also wins over a head entry below
        let mut entries = Vec::new();
        // the places where a value sets a thing: no FX below changes this thing there
        let mut set = Vec::new();
        for (light, values) in patch.cue_values(&self.light)? {
            entries.push(CueEntry {
                light,
                count: 1,
                values,
            });
            let on = places.of_lights(&[patch.member(Member::Light { light })?]);
            let intensity = values.intensity.map(|_| Of::Intensity);
            let has_colour = values.colour.is_some() || values.colour_palette.is_some();
            let colour = has_colour.then_some(Of::Colour);
            let controls = values.controls.held().iter().map(Of::Control);
            for of in intensity.into_iter().chain(colour).chain(controls) {
                set.extend(on.iter().map(|on| (of, *on)));
            }
        }
        // the places of the FX: no FX below runs there
        let inside = |of| places.inside(of);
        let taken: Vec<Ref> = (self.rows.iter())
            .flat_map(|row| {
                let without = show::leaves(&row.without, &inside);
                let on = show::leaves(&row.on, &inside).into_iter();
                on.filter(move |on| !without.contains(on))
            })
            .collect();
        let top = Cue::new(entries).with_channels(self.light.channels());
        let fx = [below.light.fx(), self.light.fx()].concat();
        let light = patch.updated(&below.light, &top)?.with_fx(fx);
        let rows = below.rows.iter().map(|row| {
            let mut row = row.clone();
            row.without.extend(&taken);
            if let Some(fx) = &row.fx {
                let set = set.iter().filter(|(of, _)| fx.drives.contains(of));
                row.without.extend(set.map(|(_, on)| *on));
            }
            row
        });
        let rows = rows.chain(self.rows.iter().cloned()).collect();
        Ok(Self { light, rows })
    }

    /// The contents of the cue stack `number` when it stands still: it has 1 cue, and each cue stack in it
    /// stands still too. `path` as for [`Stack::compile`].
    fn still(
        number: u16,
        stacks: &Stacks<'_>,
        patch: &Patch,
        path: &mut Vec<u16>,
    ) -> Result<Option<Self>, Refusal> {
        if path.contains(&number) {
            return Err(Refusal::StackCycle);
        }
        let StackSource { cues, fx, .. } = stacks(number)?;
        let &[(_, cue, light)] = cues.as_slice() else {
            return Ok(None);
        };
        path.push(number);
        let mut below = Self::default();
        // the one that was added first is on top
        for each in cue.contains.iter().rev() {
            let Some(contents) = Self::still(each.stack, stacks, patch, path)? else {
                path.pop();
                return Ok(None);
            };
            below = contents.on(&below, patch)?;
        }
        path.pop();
        let own = Self {
            light: light.clone(),
            rows: RowFx::all(&cue.values.fx, &|id| fx.get(&id).copied().cloned()),
        };
        own.on(&below, patch).map(Some)
    }
}

/// A cue stack as a cue contains it: how it goes on there, and what is below and on top of each of its
/// cues.
struct Within {
    advance: Advance,
    order: ChaseOrder,
    below: Contents,
    over: Contents,
}

impl Within {
    /// The cue stack that a cue with the values and the FX `own` plays, of those that it contains, and what
    /// is below and on top of it: 1 of them can have more than 1 cue, and those that stand still are in each
    /// cue of it. The one that was added first wins. `None` for a cue that contains no cue stack.
    fn of(
        own: Contents,
        contains: &[Contained],
        stacks: &Stacks<'_>,
        patch: &Patch,
        path: &mut Vec<u16>,
    ) -> Result<Option<(u16, Self)>, Refusal> {
        let Some(first) = contains.first() else {
            return Ok(None);
        };
        let mut moving = None;
        let mut still = Vec::new();
        if contains.len() > 1 {
            for (at, each) in contains.iter().enumerate() {
                match Contents::still(each.stack, stacks, patch, path)? {
                    Some(contents) => still.push((at, contents)),
                    None if moving.is_none() => moving = Some((at, *each)),
                    // 2 cue stacks with more than 1 cue do not play at the same time yet
                    None => return Err(Refusal::InvalidField),
                }
            }
        }
        let (at, plays) = moving.unwrap_or((0, *first));
        let mut below = Contents::default();
        let mut over = Contents::default();
        for (place, contents) in still.iter().rev().filter(|(place, _)| *place != at) {
            let onto = if *place < at { &mut over } else { &mut below };
            *onto = contents.on(onto, patch)?;
        }
        let over = own.on(&over, patch)?;
        let Contained {
            stack,
            advance,
            order,
        } = plays;
        Ok(Some((
            stack,
            Self {
                advance,
                order,
                below,
                over,
            },
        )))
    }

    /// Whether it is as each other cue plays it that contains the cue stack this way.
    fn is_shared(&self) -> bool {
        self.advance == Advance::AsCues
            && self.order == ChaseOrder::Loop
            && self.below.is_empty()
            && self.over.is_empty()
    }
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
    number: u16,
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
/// that its Speed gives (A 132), the turns of one round in its order with chase timing
/// (A 52), and the Fade out with which it stops after one round when it has chase timing and
/// the order One time. With cue timing it waits for Go. The Fade in and the Hold are in its
/// Time unit: with Beats, 1 s of them is 1 beat, as [`Since`] counts it (CHASE-BEATS).
#[derive(Debug, PartialEq, Eq)]
struct Stack {
    /// The number of the cue stack in the show and its key in [`Cues::shared`]. 0 for the cues of a song.
    number: u16,
    key: u16,
    timing: Timing,
    unit: TimeUnit,
    /// The id of each cue in the show, by which a play finds its cue in the next plan. None for the
    /// cues of a song.
    ids: Box<[u32]>,
    cues: Box<[Item]>,
    round: Box<[Turn]>,
    ends: Option<Duration>,
}

impl Stack {
    /// The cue stack `number` with the cues, the order, the Speed, the timing and the Time unit
    /// from `stacks`: with chase timing and One time it stops after one round with `fade_out`. A cue that
    /// refers to a cue stack plays that cue stack with its own timing (A 60, owner
    /// 2026-12-17): `shared` takes it, once for all the cues that refer to it. `path` holds
    /// the cue stacks on the way to `number`: a cue that refers to one of them or to `number`
    /// makes a loop of references (A 61). `key` is the place of the cue stack in `shared`, and `within`
    /// says how a cue contains it. `copy` is the key of the next copy.
    fn compile(
        (number, key): (u16, u16),
        fade_out: Duration,
        within: Option<&Within>,
        stacks: &Stacks<'_>,
        patch: &Patch,
        (path, shared, copy): (&mut Vec<u16>, &mut BTreeMap<u16, Self>, &mut u16),
    ) -> Result<Self, Refusal> {
        let StackSource {
            cues,
            fx,
            order,
            speed,
            timing,
            unit,
        } = stacks(number)?;
        path.push(number);
        let ids = cues.iter().map(|(id, ..)| *id).collect();
        let advance = within.map_or(Advance::AsCues, |within| within.advance);
        let order = within.map_or(order, |within| within.order);
        let timing = match advance {
            Advance::AsCues => timing,
            Advance::Automatic => StackTiming::Chase,
            Advance::Go => StackTiming::Cue,
        };
        let cues = cues.iter().map(|(_, cue, light)| {
            let rows = RowFx::all(&cue.values.fx, &|id| fx.get(&id).copied().cloned());
            let (light, rows) = match within {
                Some(within) if !(within.below.is_empty() && within.over.is_empty()) => {
                    let own = Contents {
                        light: (*light).clone(),
                        rows,
                    };
                    let all = within.over.on(&own.on(&within.below, patch)?, patch)?;
                    (Cow::Owned(all.light), all.rows)
                }
                Some(_) | None => (Cow::Borrowed(*light), rows),
            };
            let next = if advance == Advance::Go {
                Next::Go
            } else {
                cue.next
            };
            Ok((light, rows, cue.own(), next, Cow::Borrowed(&*cue.contains)))
        });
        let items = Self::items(
            cues.collect::<Result<Vec<_>, Refusal>>()?,
            (Some(key), speed),
            stacks,
            patch,
            (&mut *path, shared, copy),
        )?;
        path.pop();
        Ok(Self::new(
            (ids, items),
            (number, key),
            (timing, unit),
            (order, fade_out),
        ))
    }

    /// The item of each cue of `cues`, the cues of the cue stack `number`, with the times that `speed`
    /// gives, and with what it has beside its values: a cue with its own values, or one that contains cue
    /// stacks, of which `shared` takes the one that it plays, as [`Self::compile`] says.
    fn items<'a, C: Borrow<Cue>>(
        cues: impl IntoIterator<Item = (C, Box<[RowFx]>, CueOwn, Next, Cow<'a, [Contained]>)>,
        (number, speed): (Option<u16>, Speed),
        stacks: &Stacks<'_>,
        patch: &Patch,
        (path, shared, copy): (&mut Vec<u16>, &mut BTreeMap<u16, Self>, &mut u16),
    ) -> Result<Box<[Item]>, Refusal> {
        let cues = cues.into_iter();
        let mut items = Vec::with_capacity(cues.size_hint().0);
        for (at, (cue, rows, own, next, contains)) in cues.enumerate() {
            let times = Times::of(own, next).at(speed);
            if contains.is_empty() {
                let leaf = Leaf::new(cue.borrow(), rows, (number, at), times, speed, patch)?;
                items.push(Item::Own(leaf));
                continue;
            }
            let values = Contents {
                light: cue.borrow().clone(),
                rows,
            };
            let Some((to, within)) = Within::of(values, &contains, stacks, patch, path)? else {
                continue;
            };
            if path.contains(&to) {
                return Err(Refusal::StackCycle);
            }
            // the keys of the copies count down from the last number, so they meet no cue stack
            let key = if within.is_shared() {
                to
            } else {
                let key = *copy;
                *copy = copy.saturating_sub(1);
                key
            };
            if !shared.contains_key(&key) {
                let stack = Self::compile(
                    (to, key),
                    Duration::ZERO,
                    Some(&within),
                    stacks,
                    patch,
                    (&mut *path, &mut *shared, &mut *copy),
                )?;
                shared.insert(key, stack);
            }
            items.push(Item::Refers {
                times,
                number: to,
                key,
            });
        }
        Ok(items.into())
    }

    fn new(
        (ids, cues): (Box<[u32]>, Box<[Item]>),
        (number, key): (u16, u16),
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
        let round = cues_of(order, cues.len(), number)
            .into_iter()
            .map(|cue| {
                end = end.saturating_add(length(cue));
                Turn { cue, end }
            })
            .collect();
        Self {
            number,
            key,
            timing: timing.into(),
            unit,
            ids,
            cues,
            round,
            ends: (timing == StackTiming::Chase && order == ChaseOrder::OneTime)
                .then_some(fade_out),
        }
    }

    /// The leaf of each cue that has its own values.
    fn leaves(&self) -> impl Iterator<Item = &Leaf> {
        self.cues.iter().filter_map(Item::leaf)
    }

    /// The cue of its first turn.
    fn first_cue(&self) -> usize {
        self.round.first().map_or(0, |turn| turn.cue)
    }

    /// The cue that Go starts after the cue `cue` ([`next_cue`]).
    fn cue_after(&self, cue: usize) -> u16 {
        let number = |count| u16::try_from(count).unwrap_or(u16::MAX);
        next_cue(number(cue), number(self.cues.len()))
    }

    /// How long ago the cue `cue` was over, `elapsed` after its start. `None` while it shows, and for a cue
    /// that waits for Go.
    fn over(&self, cue: usize, elapsed: Duration) -> Option<Duration> {
        let times = self.cues.get(cue).map(Item::times);
        let times = times.filter(|times| self.timing == Timing::Cue && !times.waits)?;
        elapsed.checked_sub(times.length())
    }

    /// The cue that shows `elapsed` after the start of the cue `cue`, when no press comes: the cue before
    /// it, which showed since then, and the time since its start.
    fn goes_on(&self, mut cue: usize, mut elapsed: Duration) -> (usize, Option<usize>, Duration) {
        let mut before = None;
        for _ in &self.cues {
            let Some(over) = self.over(cue, elapsed) else {
                break;
            };
            (before, cue, elapsed) = (Some(cue), self.cue_after(cue).into(), over);
        }
        (cue, before, elapsed)
    }

    /// The time of one round: the end of its last turn.
    fn round(&self) -> Duration {
        self.round.last().map_or(Duration::ZERO, |turn| turn.end)
    }

    /// Whether the cue stack waits on one cue, when no row of Go and Back steps it: with cue
    /// timing, and with chase timing when its cues take no time.
    fn waits(&self) -> bool {
        self.timing == Timing::Cue || self.round().is_zero()
    }

    /// Where the chase is `since` its start (A 50, A 52): the cue that shows, the cue
    /// before it, and how far the Fade in of the cue is. Each cue fades in, stays for its
    /// Hold, and then the cue of the next turn starts. After the last turn the round starts
    /// again, and One time stays on its last cue until its Fade out ends it. The first turn
    /// has no cue before it: it fades in from the value below. A cue stack with one cue thus
    /// keeps its values.
    fn chase(&self, since: Duration) -> (usize, Option<usize>, Progress) {
        let (rounds, at, elapsed) = self.turn(since);
        let before = match at.checked_sub(1) {
            Some(before) => self.round.get(before),
            None => self.round.last().filter(|_| rounds > 0),
        };
        let cue = self.round.get(at).map_or(0, |turn| turn.cue);
        let fade_in = Progress {
            elapsed,
            time: self.fade_in(cue),
        };
        (cue, before.map(|turn| turn.cue), fade_in)
    }

    /// As [`Self::chase`], and the first turn has the Fade in `time` in place of the one of its cue.
    fn chase_from(&self, time: Duration, since: Duration) -> (usize, Option<usize>, Progress) {
        let first = self.first_cue();
        let own = self.fade_in(first);
        let turn = self.round.first().map_or(Duration::ZERO, |turn| turn.end);
        let later = since.checked_sub(time.saturating_add(turn.saturating_sub(own)));
        later.map_or_else(
            || {
                let elapsed = since;
                (first, None, Progress { elapsed, time })
            },
            |later| self.chase(turn.saturating_add(later)),
        )
    }

    /// The turn of the chase `since` its start: the rounds before it, its place in the round and
    /// the time since its start.
    fn turn(&self, since: Duration) -> (u128, usize, Duration) {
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
        let last = self.round.len().saturating_sub(1);
        let at = self
            .round
            .partition_point(|turn| turn.end <= into)
            .min(last);
        (rounds, at, into.saturating_sub(self.start_of(at)))
    }

    /// The cues that come after the cue `shown`, `since` the start of the cue stack, in the order
    /// in which they start: as many as the cue stack has, so one can come 2 times.
    fn coming(&self, shown: usize, since: Duration) -> impl Iterator<Item = &Item> {
        let chase = self.timing == Timing::Chase && !self.waits();
        let after = move |at: usize| {
            if chase {
                (at + 1) % self.round.len()
            } else {
                self.cue_after(at).into()
            }
        };
        let at = if chase { self.turn(since).1 } else { shown };
        successors(Some(after(at)), move |at| Some(after(*at)))
            .take(self.cues.len())
            .filter_map(move |at| {
                let cue = if chase { self.round.get(at)?.cue } else { at };
                self.cues.get(cue)
            })
    }

    /// The time from the start of the round to the start of the turn `at`.
    fn start_of(&self, at: usize) -> Duration {
        at.checked_sub(1)
            .and_then(|before| self.round.get(before))
            .map_or(Duration::ZERO, |turn| turn.end)
    }

    /// Whether a play that shows this cue stack finds other cues, times or turns in `next`, the cue
    /// stack in the next plan. A cue with other values only is no change.
    fn moves_in(&self, next: &Self) -> bool {
        (&self.ids, &self.timing, self.unit) != (&next.ids, &next.timing, next.unit)
            || self.round != next.round
            || !(self.cues.iter().map(Item::times)).eq(next.cues.iter().map(Item::times))
    }

    /// The place of the cue `cue` in `next`: that of its id. `None` for a cue that is gone.
    fn place_in(&self, next: &Self, cue: usize) -> Option<usize> {
        let id = self.ids.get(cue)?;
        next.ids.iter().position(|each| each == id)
    }

    /// Where the cue stack `number` goes on in `next`, this cue stack in the next plan, when it shows
    /// the cue `shown` `since` its start in the last frame, `passed` before now: its cue, its place, and
    /// whether the cue that shows is still there. `span` is the span of the cue stack in `next`
    /// now, and `begins` is whether the cue starts a Fade in from the light now. That cue
    /// goes on at its new place, as far as it is ([`Times::same_place`]). When it is gone, the
    /// next cue that stays starts. A cue that has more than one turn takes the nearest one. A cue
    /// stack that waits has no round: its place is the time after the start of its cue.
    fn place_after(
        &self,
        number: u16,
        next: &Self,
        (shown, since, passed): (usize, Duration, Duration),
        (span, begins): (Span, bool),
    ) -> Option<(usize, ChasePlace, bool)> {
        let (at, elapsed) = if self.waits() {
            (self.round.iter().position(|turn| turn.cue == shown)?, since)
        } else {
            let (_, at, elapsed) = self.turn(since);
            (at, elapsed)
        };
        let stays = self.place_in(next, shown);
        let cue = stays.or_else(|| {
            let later = self.round.iter().cycle().skip(at + 1);
            later
                .take(self.round.len())
                .find_map(|turn| self.place_in(next, turn.cue))
        })?;
        let (before, after) = (self.cues.get(shown)?.times(), next.cues.get(cue)?.times());
        let (start, room) = if next.waits() {
            (Duration::ZERO, Duration::MAX)
        } else {
            let (to, _) = (next.round.iter().enumerate())
                .filter(|(_, turn)| turn.cue == cue)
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
            (number, next.unit),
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
    /// chase timing the cue of the chase ([`Self::chase`]). With cue timing it goes on to the first cue
    /// that waits, for a Go that does not come (A 55, A 147): Cue 1 fades in from the value below. A chase
    /// whose cues take no time waits on Cue 1 too. After a change of its cues, a cue stack that
    /// waits stays on the cue that showed, or on the cue that started then. The
    /// show of a song is on its cue with the latest song time at or before `since`, the
    /// Playhead, and fades in from the cue before it since that song time ([`Self::song`]).
    /// The cue stack `number` started and shows as `span` says, and after a change of its cues
    /// in this time the chase counts on from its place in `active` ([`ActiveCues::chase`]).
    fn at(&self, number: Option<u16>, span: Span, active: &ActiveCues) -> Option<Shown> {
        let place = self.place(number, span.start, active);
        let since = self.count(number, span, active);
        let of_start = (active.fade_in).filter(|_| span.start == Since::default());
        let (cue, before, fade_in) = match &self.timing {
            Timing::Song(times) => self.song(times, since, active)?,
            Timing::Chase | Timing::Cue if self.waits() => {
                let cue = place.and_then(ChasePlace::waits_on).unwrap_or(0);
                let (cue, before, elapsed) = self.goes_on(cue, since);
                let fade_in = Progress {
                    elapsed,
                    time: of_start.unwrap_or_else(|| self.fade_in(cue)),
                };
                (cue, before, fade_in)
            }
            Timing::Chase | Timing::Cue => match of_start {
                Some(time) => self.chase_from(time, since),
                None => self.chase(since),
            },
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
            span: span.cue((self.unit, fade_in.elapsed), &active.starts),
        })
    }

    /// The place of this cue stack `number` that started at `start`, after a change of its cues.
    fn place<'a>(
        &self,
        number: Option<u16>,
        start: Since,
        active: &'a ActiveCues,
    ) -> Option<&'a ChasePlace> {
        active.chase(number, start, self.unit)
    }

    /// The count of this cue stack `number` in its Time unit in `span`.
    fn count(&self, number: Option<u16>, span: Span, active: &ActiveCues) -> Duration {
        self.place(number, span.start, active).map_or_else(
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
        active: &ActiveCues,
    ) -> Option<(usize, Option<usize>, Progress)> {
        let cue = times.partition_point(|time| *time <= at).checked_sub(1)?;
        let start = times.get(cue)?;
        let fade_in = Progress {
            elapsed: at.saturating_sub(*start),
            time: self.fade_in(cue),
        };
        let before = cue
            .checked_sub(1)
            .filter(|cue| *cue >= stays(times, active));
        Some((cue, before, fade_in))
    }
}

/// The first cue of the show of a song with the song times `times` that the hand did not let go
/// ([`ActiveCues::at`]).
fn stays(times: &[Duration], active: &ActiveCues) -> usize {
    active.at.map_or(0, |gone| {
        let gone = gone.of(TimeUnit::Seconds);
        times.partition_point(|time| *time <= gone)
    })
}

/// A row of Go and Back (A 147): the cue stack that it steps, its cue, counted from 0, and
/// the cue stack.
#[derive(Clone, Copy)]
struct Row<'a> {
    /// `None` for the show of a song, which is no saved cue stack.
    number: Option<u16>,
    cue: usize,
    stack: &'a Stack,
}

/// The most cues that come by themselves in 1 frame. The next frame goes on from there.
const STEPS: usize = 1024;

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
    before: Option<Row<'a>>,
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

    /// Whether a cue of the plan refers to the cue stack `number`, also through another cue stack.
    fn refers_to(&self, number: u16) -> bool {
        self.stack(number).is_some()
    }

    /// The cue stack at `key`, which a cue of the plan contains. A number with only copies gives the
    /// first of them.
    fn stack(&self, key: u16) -> Option<&Stack> {
        let at = self.shared.binary_search_by_key(&key, |(at, _)| *at);
        (at.ok().and_then(|at| self.shared.get(at)))
            .or_else(|| self.shared.iter().find(|(_, stack)| stack.number == key))
            .map(|(_, stack)| stack)
    }

    /// The rows of Go and Back of the cue stack `number` of the plan with the cue of each row
    /// from `cues` (A 147): its own row when it has cue timing, then one row for each level
    /// where the cue of the row above refers to a cue stack with cue timing. A cue stack with
    /// chase timing ends the rows: it has no Go and no Back (A 54). At most one row for each
    /// cue of `cues`. A cue past the last cue, after a change of a cue stack, shows as the
    /// last cue.
    fn rows(
        &self,
        number: Option<u16>,
        cues: impl IntoIterator<Item = u16>,
    ) -> impl Iterator<Item = Row<'_>> {
        let mut next = number
            .map(|number| (number, &self.top))
            .filter(|(_, top)| top.timing == Timing::Cue);
        cues.into_iter().map_while(move |cue| {
            let (number, stack) = next?;
            let cue = usize::from(cue).min(stack.cues.len().saturating_sub(1));
            next = match stack.cues.get(cue) {
                Some(Item::Refers { number, key, .. }) => self
                    .stack(*key)
                    .filter(|inner| inner.timing == Timing::Cue)
                    .map(|inner| (*number, inner)),
                Some(Item::Own(_)) | None => None,
            };
            Some(Row {
                number: Some(number),
                cue,
                stack,
            })
        })
    }

    /// `active` of the cue stack `number`, `since` its start: when the Hold of the cue of a row is over, the
    /// next cue of this row came then, also when no frame was there. The row above it comes first.
    /// `None` when they are still `active`.
    fn walked(&self, number: Option<u16>, active: &ActiveCues, since: Since) -> Option<ActiveCues> {
        let mut walked = None;
        for _ in 0..STEPS {
            let active = walked.as_ref().unwrap_or(active);
            let over = |(level, row): (u8, Row<'_>)| {
                let start = *active.since.get(usize::from(level))?;
                let span = Span { start, now: since };
                let elapsed = row.stack.count(row.number, span, active);
                let end = since.before(row.stack.unit, row.stack.over(row.cue, elapsed)?);
                Some((end, (level, u16::try_from(row.stack.cues.len()).ok()?)))
            };
            let next = (0..)
                .zip(self.rows(number, active.cues))
                .filter_map(over)
                .min_by_key(|(end, _)| end.of(TimeUnit::Seconds));
            let Some(later) = next.and_then(|(end, step)| active.goes_on(step, end)) else {
                break;
            };
            walked = Some(later);
        }
        walked
    }

    /// The cue that the cue stack `number` of the plan shows `since` its start with `active`.
    /// With chase timing the cue of its chase (A 50, A 52). With cue timing the cue of its
    /// deepest row of Go and Back (A 55, A 147): it fades in since the last press, in the
    /// Fade in of the cue that the press started. A cue of a row below the row of the press
    /// starts in this Fade in, so it has no Fade in of its own (A 63).
    fn now(&self, number: Option<u16>, active: &ActiveCues, since: Since) -> Option<Now<'_>> {
        let play = Span {
            start: Since::default(),
            now: since,
        };
        if self.top.timing != Timing::Cue {
            let shown = self.top.at(number, play, active)?;
            let row = Row {
                number,
                cue: shown.cue,
                stack: &self.top,
            };
            return Some(Now {
                row,
                before: shown.before.map(|cue| Row { cue, ..row }),
                fade_in: shown.fade_in,
                from_output: shown.from_output,
                unit: self.top.unit,
                start: play.start,
                span: shown.span,
            });
        }
        let (mut pressed, mut deepest) = (None, None);
        for (level, row) in self.rows(number, active.cues).enumerate() {
            if level <= usize::from(active.row) {
                pressed = Some(row);
            }
            deepest = Some(row);
        }
        let (pressed, row) = (pressed?, deepest?);
        let unit = pressed.stack.unit;
        let start = active.at.unwrap_or(play.start);
        let span = Span { start, ..play };
        // a cue that came by itself fades in from the cue before it, as in a chase
        let before = (active.from).and_then(|from| self.rows(number, from).last());
        let fade_in = Progress {
            elapsed: pressed.stack.count(pressed.number, span, active),
            time: (active.fade_in).unwrap_or_else(|| pressed.stack.fade_in(pressed.cue)),
        };
        Some(Now {
            row,
            before,
            fade_in,
            from_output: active.at.filter(|_| before.is_none()).map(|_| FromOutput {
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
        active: &ActiveCues,
    ) -> Option<Showing<'a>> {
        let (number, stack) = match item {
            Item::Own(leaf) => return Some((leaf, Later::None)),
            Item::Refers { number, key, .. } => (Some(*number), self.stack(*key)?),
        };
        let shown = stack.at(number, span, active)?;
        let inner = stack.cues.get(shown.cue)?;
        if let Some(covered) = shown.covered(span.start, (covered, unit)) {
            return self.shows(inner, shown.span, (covered, unit), active);
        }
        let fade_in = shown.fade_in;
        let covers = shown.span.covers(fade_in, stack.unit);
        let (leaf, later) = self.shows(inner, shown.span, covers, active)?;
        let fades = fade_in.elapsed < fade_in.time;
        let later = match (shown.from_output, later) {
            (Some(from), _) if fades => Later::Output(from.fade_in),
            // the Fade in of the cue that refers to this one does not go on
            (Some(from), Later::None) if from.begins => Later::Output(from.fade_in),
            (None, _) if fades => {
                let ends = (span.start, shown.span.start);
                let earlier = (shown.before)
                    .and_then(|at| stack.cues.get(at))
                    .and_then(|item| self.last(item, ends, stack.unit, active));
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
        active: &ActiveCues,
        since: Since,
    ) -> impl Iterator<Item = Run<'a>> {
        let refers = |stack: &Stack, cue: usize| match stack.cues.get(cue)? {
            Item::Refers { number, key, .. } => Some((*number, self.stack(*key)?)),
            Item::Own(_) => None,
        };
        let mut next = if self.top.timing == Timing::Cue {
            self.now(top, active, since).and_then(|now| {
                let inner = refers(now.row.stack, now.row.cue)?;
                Some((inner, now.span, now.span.covers(now.fade_in, now.unit)))
            })
        } else {
            let play = Span {
                start: Since::default(),
                now: since,
            };
            top.map(|number| ((number, &self.top), play, (Duration::ZERO, self.top.unit)))
        };
        from_fn(move || {
            let ((number, stack), span, covers) = next.take()?;
            let shown = stack.at(Some(number), span, active)?;
            let covered = shown.covered(span.start, covers);
            let covers = covered.map_or_else(
                || shown.span.covers(shown.fade_in, stack.unit),
                |left| (left, covers.1),
            );
            next = refers(stack, shown.cue).map(|inner| (inner, shown.span, covers));
            Some(Run {
                number,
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
        active: &ActiveCues,
        since: Since,
    ) -> impl Iterator<Item = &'a Leaf> + use<'a> {
        let of_row = |row: Row<'a>| (row.stack, row.cue, Duration::ZERO);
        let rows = self.rows(top, active.cues).map(of_row);
        let runs = (self.runs(top, active, since))
            .filter(|run| !run.stack.waits())
            .map(|run| {
                let count = run.stack.count(Some(run.number), run.span, active);
                (run.stack, run.shown.cue, count)
            });
        let of_song = match top {
            Some(_) => None,
            None => self.now(top, active, since).map(|now| of_row(now.row)),
        };
        let mut stacks = rows.chain(runs).chain(of_song);
        let stacks: [_; LEVELS] = array::from_fn(|_| stacks.next());
        let coming = |(stack, cue, count): (&'a Stack, _, _)| stack.coming(cue, count);
        let next = (stacks.into_iter().flatten()).filter_map(move |stack| coming(stack).next());
        let deepest = stacks.into_iter().flatten().last();
        next.chain(deepest.into_iter().flat_map(coming))
            .filter_map(|item| self.starts_with(item))
    }

    /// The cues that a play of the cue stack `top` can start `since` its start with `active`: first the
    /// one that it shows then when it `starts`, else those of [`Self::coming`], then each cue. When a
    /// Go starts it, only the first one: the play before the Go has the others.
    fn next<'a>(
        &'a self,
        top: Option<u16>,
        (active, since): (&ActiveCues, Since),
        starts: bool,
    ) -> impl Iterator<Item = &'a Leaf> + use<'a> {
        let first = starts.then(|| self.leaf(top, active, since)).flatten();
        let coming = (!starts).then(|| self.coming(top, active, since));
        let others = (!starts || active.at.is_none()).then(|| self.leaves());
        (first.map(|(leaf, ..)| leaf).into_iter())
            .chain(coming.into_iter().flatten())
            .chain(others.into_iter().flatten())
    }

    /// The cue that shows when `item` starts: `item`, or the first cue of the cue stack that it
    /// refers to.
    fn starts_with<'a>(&'a self, item: &'a Item) -> Option<&'a Leaf> {
        match item {
            Item::Own(leaf) => Some(leaf),
            Item::Refers { key, .. } => {
                let stack = self.stack(*key)?;
                self.starts_with(stack.cues.get(stack.first_cue())?)
            }
        }
    }

    /// The cue stacks that show `since` the start of a play of the cue stack `top`, for the first
    /// levels of reference: the one of the last Go or Back, then each of [`Self::runs`].
    fn showing(
        &self,
        top: Option<u16>,
        active: &ActiveCues,
        since: Since,
    ) -> [Option<u16>; CHASES] {
        let pressed = (self
            .rows(top, active.cues)
            .take(usize::from(active.row) + 1))
        .last()
        .and_then(|row| row.number);
        let runs = self.runs(top, active, since).map(|run| run.number);
        let mut stacks = pressed.into_iter().chain(runs);
        array::from_fn(|_| stacks.next())
    }

    /// The leaf that `item` shows at the end of its Fade in and its Hold, which are in `unit`.
    /// Its cue stack started at `start`, and the cue after it starts at `end`. The moment is
    /// [`LAST`] before the end.
    fn last<'a>(
        &'a self,
        item: &'a Item,
        (start, end): (Since, Since),
        unit: TimeUnit,
        active: &ActiveCues,
    ) -> Option<&'a Leaf> {
        let ended = Span { start, now: end }.cue((unit, item.times().length()), &active.starts);
        let last = Span {
            now: end.before(unit, LAST),
            ..ended
        };
        self.shows(item, last, (Duration::MAX, unit), active)
            .map(|(leaf, _)| leaf)
    }

    /// Where the cue stack `number` fades in from with `active`, when [`Self::leaf`] gives `before` and
    /// `fade_in`. A Fade in that is over needs no cue before it.
    fn origin<'a>(
        &'a self,
        number: Option<u16>,
        (before, fade_in): (Before<'a>, Progress),
        (pressed, active): (Pressed<'a>, &ActiveCues),
        at_once: bool,
    ) -> Origin<'a> {
        match (before, pressed) {
            (Before::Leaf(earlier), _) => Origin::Cue(earlier),
            (Before::Song { cue }, _) => {
                Origin::Trail(Trail::new(self.passed(cue, active), at_once))
            }
            (Before::Output { .. }, Pressed::Output(pressed)) => Origin::Output(pressed),
            (Before::Output { .. }, Pressed::Cues(_)) if fade_in.elapsed >= fade_in.time => {
                Origin::Cue(None)
            }
            (Before::Output { .. }, Pressed::Cues(before)) => {
                let cues = self.trail(number, before, active.at.unwrap_or_default());
                Origin::Trail(Trail::new(cues, at_once))
            }
        }
    }

    /// The leaf whose values the cue stack `number` of the plan offers `since` its start with
    /// `active`, where they fade in from, and how far this Fade in is.
    fn leaf(
        &self,
        number: Option<u16>,
        active: &ActiveCues,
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
        } = self.now(number, active, since)?;
        let item = row.stack.cues.get(row.cue)?;
        let (leaf, later) = self.shows(item, span, span.covers(fade_in, unit), active)?;
        let (before, fade_in) = match (later, from_output) {
            (Later::Output(fade_in), _) => (Before::Output { lets_go: false }, fade_in),
            (Later::Cue(earlier, fade_in), _) => (Before::Leaf(earlier), fade_in),
            (Later::None, Some(from)) => {
                let lets_go = self.top.timing == Timing::Cue;
                (Before::Output { lets_go }, from.fade_in)
            }
            (Later::None, None)
                if fade_in.elapsed < fade_in.time
                    && (self.passed(row.cue, active).next())
                        .is_some_and(|last| last.part < 1.0) =>
            {
                (Before::Song { cue: row.cue }, fade_in)
            }
            (Later::None, None) => {
                let earlier = before
                    .filter(|_| fade_in.elapsed < fade_in.time)
                    .and_then(|row| Some((row.stack.cues.get(row.cue)?, row.stack.unit)))
                    .and_then(|(item, unit)| self.last(item, (start, span.start), unit, active));
                (Before::Leaf(earlier), fade_in)
            }
        };
        Some((leaf, before, fade_in))
    }

    /// The cues of the show of a song before its cue `cue`, the newest one first: each as far as it
    /// came in its Fade in when the cue after it started, back to one that came to its end, or to the
    /// first one that the hand did not let go ([`stays`]). The oldest of too many counts as at its
    /// end.
    fn passed(&self, cue: usize, active: &ActiveCues) -> impl Iterator<Item = Showed<'_>> {
        let times: &[Duration] = match &self.top.timing {
            Timing::Song(times) => times,
            Timing::Chase | Timing::Cue => &[],
        };
        let first = stays(times, active);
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
        number: Option<u16>,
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
            let (row, level, older) = rest.split_last()?;
            rest = older;
            let walked = self.walked(number, &row.active, until);
            let active = walked.as_ref().unwrap_or(&row.active);
            let (leaf, from, fade_in) = self.leaf(number, active, until)?;
            let showed = |leaf, part| Showed { leaf, part, level };
            let part = fade_in.part();
            match from {
                _ if part >= 1.0 => rest = Passed::default(),
                // the oldest of them counts as at the end of its Fade in
                Before::Output { .. } if rest.is_empty() => return Some(showed(leaf, 1.0)),
                Before::Output { .. } => until = active.at.unwrap_or_default(),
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
    /// of the cue stack `number` with `active`, for the first levels of reference
    /// ([`ActiveCues::starts`]).
    fn starts(
        &self,
        number: Option<u16>,
        active: &ActiveCues,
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
        } = self.now(number, active, since)?;
        let before = before.filter(|before| core::ptr::eq(before.stack, row.stack));
        let before = before.map(|before| before.cue);
        let mut shows = Some((row.stack, row.cue, before, start, span));
        while let Some((stack, cue, before, start, span)) = shows {
            let earlier = before.and_then(|at| stack.cues.get(at)).map(|item| {
                let ended = Span {
                    start,
                    now: span.start,
                };
                let length = (stack.unit, item.times().length());
                ended.cue(length, &active.starts).start
            });
            for (start, place) in once(span.start).chain(earlier).zip(rest.by_ref()) {
                *place = start;
            }
            shows = match stack.cues.get(cue)? {
                Item::Refers { number, key, .. } => {
                    let stack = self.stack(*key)?;
                    let shown = stack.at(Some(*number), span, active)?;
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
    on: (Targets<'_>, &BTreeSet<u32>),
    mut emit: impl FnMut(Field, u16, FadeStart),
) {
    leaf.offer(earlier, on, |field, word, from| {
        let cued = |word| {
            FadeStart::Cue(CueWord::Attribute {
                word,
                intensity: None,
            })
        };
        emit(field, word, from.map_or(FadeStart::Below, cued));
    });
}

/// The field of each channel in `sets`: a pair once, and one channel of
/// a pair when the other channel is not in `sets`. A channel that no field has is one that a
/// channel value held.
fn left<'a>(sets: &'a Pages<ChannelSet>, targets: Targets<'a>) -> impl Iterator<Item = Field> + 'a {
    let has = |at: u32| (sets.get(at as usize)).is_some_and(|(set, at)| set.has(at));
    let all = (sets.iter())
        .flat_map(|(first, set)| set.addresses().map(move |place| (first + place) as u32));
    all.filter_map(move |at| match targets.owner(at) {
        Some((field @ Field::Word(Pair { coarse, fine }), ..)) if has(coarse) && has(fine) => {
            (at == coarse).then_some(field)
        }
        Some((field @ Field::Byte(_), ..)) => Some(field),
        Some((Field::Word(_), ..)) | None => Some(Field::Byte(at)),
    })
}

/// The cue of each turn of one round of a cue stack with `cues` cues in `order` (A 52).
/// Loop and One time play Cue 1 to the last cue. Ping-pong then plays back to Cue 2, so the
/// next round starts with Cue 1 and the first and the last cue play once at each turn.
/// Random starts with Cue 1, and each next cue is a random cue that is not the cue before
/// it: the last turn is not Cue 1, which starts the next round. The random turns come from
/// the number `number` of the cue stack, so a cue stack plays the same turns at each start.
fn cues_of(order: ChaseOrder, cues: usize, number: u16) -> Vec<usize> {
    match order {
        ChaseOrder::Loop | ChaseOrder::OneTime => (0..cues).collect(),
        ChaseOrder::PingPong => (0..cues).chain((1..cues.saturating_sub(1)).rev()).collect(),
        ChaseOrder::Random if cues <= 2 => (0..cues).collect(),
        ChaseOrder::Random => {
            let mut random = Random(u64::from(number));
            let count = cues * RANDOM_CUES;
            let mut round = Vec::with_capacity(count);
            let mut before = 0;
            round.push(before);
            for at in 1..count {
                before = if at + 1 < count {
                    (before + 1 + random.below(cues - 1)) % cues
                } else {
                    // a cue from Cue 2 to the last cue that is not the cue before it
                    let skips = usize::from(before != 0);
                    let cue = 1 + random.below(cues - 1 - skips);
                    cue + usize::from(skips == 1 && cue >= before)
                };
                round.push(before);
            }
            round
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
    /// The show of a song, which plays through its parts only ([`Plan::sounding`]).
    Show(ShowOfSong),
}

/// One root and every child it reaches in a particular revision.
#[derive(Debug, PartialEq, Eq)]
pub struct Plan {
    /// `None` for the show of a song, which is no saved cue stack.
    number: Option<u16>,
    kind: PlanKind,
    work: usize,
    /// Whether a cue of the plan holds a channel value (PROGRAMMER-CHANNELS). For the show of a song, as
    /// [`ShowOfSong::intensities_first`].
    direct: bool,
    /// Whether a cue of the plan has an FX.
    fx: bool,
}

impl Plan {
    /// The cue stack that the plan plays: `None` for the show of a song and for its cues.
    pub const fn stack(&self) -> Option<u16> {
        self.number
    }

    /// The beat grid of the song whose show it is. `None` for a cue stack, and for a song with no beat grid.
    pub fn grid(&self) -> Option<BeatGrid> {
        match &self.kind {
            PlanKind::Show(show) => show.grid(),
            PlanKind::Cues(_) => None,
        }
    }

    /// Whether it is the show of a song in which nothing plays at any time.
    pub fn is_empty_show(&self) -> bool {
        matches!(&self.kind, PlanKind::Show(show) if show.is_empty())
    }

    /// Whether the Mixer needs the intensities of all plays before their other values: a cue of the plan
    /// holds a channel value ([`engine_core::Offers::channel`]), or the plan is a show with such a cue
    /// or with a take that needs it.
    pub const fn intensities_first(&self) -> bool {
        self.direct
    }

    /// The plan of the cue stack `number` with the cues, the order, the Speed and the timing
    /// (A 54) from `stacks`: with One time it stops after one round with `fade_out`. The plan
    /// holds each cue stack that a cue refers to (A 60). Refused with `StackCycle` for a loop
    /// of references (A 61).
    pub(crate) fn cues(
        number: u16,
        fade_out: Duration,
        stacks: &Stacks<'_>,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        let mut shared = BTreeMap::new();
        let top = Stack::compile(
            (number, number),
            fade_out,
            None,
            stacks,
            patch,
            (&mut Vec::new(), &mut shared, &mut { u16::MAX }),
        )?;
        Ok(Self::of_cues(Some(number), Cues::new(top, shared)))
    }

    /// The plan of the show of a song (SONG-PLAY-RUN, A 168): `cues`, each with its song time,
    /// in the order of time. A play of it offers the cue with the latest song time at or before
    /// the Playhead, its sample time, and nothing before the first song time. A cue replaces the
    /// cue before it: it fades in from it in its Fade in, from as far as that one came, and a
    /// channel that it does not hold goes to the value below (Q20). A cue of this plan holds its own values: a cue that refers
    /// to a cue stack is refused with `NoSuchStack`, because the show of a song plays it with the
    /// plan of that cue stack.
    pub(crate) fn song<C: Borrow<Cue>>(
        cues: impl Iterator<Item = (Duration, C)>,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        let mut shared = BTreeMap::new();
        let mut times = Vec::new();
        let items = Stack::items(
            cues.map(|(time, cue)| {
                times.push(time);
                let own = cue.borrow().own();
                let contains: Vec<_> = own.3.map(Contained::plain).into_iter().collect();
                (cue, Box::default(), own, Next::Hold, Cow::Owned(contains))
            }),
            (None, Speed::Normal),
            &|_| Err(Refusal::NoSuchStack),
            patch,
            (&mut Vec::new(), &mut shared, &mut { u16::MAX }),
        )?;
        let top = Stack {
            number: 0,
            key: 0,
            timing: Timing::Song(times.into()),
            unit: TimeUnit::Seconds,
            ids: Box::default(),
            cues: items,
            round: Box::default(),
            ends: None,
        };
        Ok(Self::of_cues(None, Cues::new(top, shared)))
    }

    /// This plan of a chase with the timing of Go, so that it shows the cue of its row of Go and Back
    /// at each time and does not stop by itself. Its work stays that of the chase.
    pub(crate) fn with_cue_timing(mut self) -> Self {
        if let PlanKind::Cues(cues) = &mut self.kind {
            cues.top.timing = Timing::Cue;
            cues.top.ends = None;
            for item in &mut cues.top.cues {
                let (Item::Own(Leaf { times, .. }) | Item::Refers { times, .. }) = item;
                times.waits = true;
            }
        }
        self
    }

    /// The plan of `cues`.
    fn of_cues(number: Option<u16>, cues: Cues) -> Self {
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
        Self::new(number, PlanKind::Cues(cues), visits)
    }

    /// The plan of the show of a song.
    pub(crate) fn show(show: ShowOfSong) -> Self {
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

    fn new(number: Option<u16>, kind: PlanKind, work: usize) -> Self {
        let direct = match &kind {
            PlanKind::Cues(cues) => cues.leaves().any(|leaf| !leaf.direct.is_empty()),
            PlanKind::Show(show) => show.intensities_first(),
        };
        let fx =
            matches!(&kind, PlanKind::Cues(cues) if cues.leaves().any(|leaf| !leaf.fx.is_empty()));
        Self {
            number,
            kind,
            work,
            direct,
            fx,
        }
    }

    /// What sounds `since` the start of a play of the plan, from the lowest to the highest: the
    /// plan itself, or each part of the show of a song at the Playhead `since`, with its own time
    /// and its Fade out (SONG-SHOW). Allocates nothing.
    pub fn sounding(&self, since: Since) -> impl Iterator<Item = Sounding<'_>> {
        self.sounding_with(since, SongParts::ALL)
    }

    /// As [`Self::sounding`], with only the `parts` of the show of a song.
    pub fn sounding_with<'a>(
        &'a self,
        since: Since,
        parts: SongParts<'a>,
    ) -> impl Iterator<Item = Sounding<'a>> {
        let (itself, show) = match &self.kind {
            PlanKind::Show(show) => (None, Some(show)),
            PlanKind::Cues(_) => {
                let itself = Sounding {
                    part: None,
                    rank: 0,
                    fx_of: None,
                    plan: self,
                    since,
                    moving: since,
                    beat: None,
                    fade_out: None,
                    at_once: false,
                    fade_in: None,
                    own: None,
                    values: None,
                    split_from: &[],
                };
                (Some(itself), None)
            }
        };
        let parts = show
            .into_iter()
            .flat_map(move |show| show.sounding(since.of(TimeUnit::Seconds), parts));
        itself.into_iter().chain(parts)
    }

    /// The Fade in of its first cue, in the Time unit of the cue stack.
    pub(crate) fn first_fade_in(&self) -> Duration {
        match &self.kind {
            PlanKind::Cues(cues) => cues.top.fade_in(cues.top.first_cue()),
            PlanKind::Show(_) => Duration::ZERO,
        }
    }

    /// How long the Playhead has from `since` to the next beat on which the FX of the show of a song
    /// step, with only the `parts`. `None` for a plan that is no show, and while
    /// nothing of the show sounds.
    pub fn until_beat(&self, since: Since, parts: SongParts<'_>) -> Option<Duration> {
        match &self.kind {
            PlanKind::Show(show) => show.until_beat(since.of(TimeUnit::Seconds), parts),
            PlanKind::Cues(_) => None,
        }
    }

    /// Writes the level that the take of the song gives each modifier slot at the Playhead `since` into
    /// `levels`, while the hand has what `hands` say (RECORD-LIVE). `slot` gives the place of the group
    /// master of a group.
    pub fn master_levels(
        &self,
        since: Since,
        hands: &Hands,
        slot: impl Fn(&Text) -> Option<usize>,
        levels: &mut [Option<u8>],
    ) {
        if let PlanKind::Show(show) = &self.kind {
            show.master_levels(since.of(TimeUnit::Seconds), hands, slot, levels);
        }
    }

    /// Each time in which `take`, which this show of a song plays, has a thing on ([`TakeTime`]).
    pub fn take_times(&self, take: &Take) -> Vec<TakeTime> {
        match &self.kind {
            PlanKind::Show(show) => show.take_times(take),
            PlanKind::Cues(_) => Vec::new(),
        }
    }

    /// `active` after a press at `at` in the row `row`, a Back when `back`. `None` when the plan has no
    /// such row then.
    pub(crate) fn stepped(
        &self,
        active: &ActiveCues,
        (row, back): (u8, bool),
        at: Since,
    ) -> Option<ActiveCues> {
        let active = self.walked(active, at);
        let number = self.rows(active).nth(usize::from(row))?.stack;
        let step = (row, self.go_cues(number)?);
        if back {
            active.stepped(rows_after_back, step, at)
        } else {
            active.stepped(rows_after_go, step, at)
        }
    }

    /// `active`, `since` the start of the play, after each cue that came by itself: the cues of a cue stack
    /// with a cue that waits for Go go on to this cue. A chase finds its cue from the time alone.
    pub fn walked(&self, active: &ActiveCues, since: Since) -> ActiveCues {
        self.walked_on(active, since).unwrap_or(*active)
    }

    /// As [`Self::walked`]. `None` when no cue came by itself, as in most frames.
    fn walked_on(&self, active: &ActiveCues, since: Since) -> Option<ActiveCues> {
        match &self.kind {
            PlanKind::Cues(cues) => cues.walked(self.number, active, since),
            PlanKind::Show(_) => None,
        }
    }

    /// The active cues of a play that shows `active`, after it goes to the cue `cue` of its cue stack,
    /// counted from 0, at `now` since its start. The cue fades from the output of the last frame, or it
    /// shows with no Fade in when `at_once`. A chase goes on from there. `None` when there is no such cue.
    pub fn goes_to(
        &self,
        active: ActiveCues,
        now: Since,
        (cue, at_once): (u16, bool),
    ) -> Option<ActiveCues> {
        let PlanKind::Cues(Cues { top, .. }) = &self.kind else {
            return None;
        };
        let (number, at) = (self.number?, usize::from(cue));
        let times = top.cues.get(at)?.times();
        if top.timing == Timing::Cue {
            let mut cues = [0; LEVELS];
            cues[0] = cue;
            let next = ActiveCues { cues, ..active }.restart(0, now);
            return Some(ActiveCues {
                fade_in: at_once.then_some(Duration::ZERO),
                ..next
            });
        }
        let start = if top.waits() {
            Duration::ZERO
        } else {
            top.start_of(top.round.iter().position(|turn| turn.cue == at)?)
        };
        let from = if at_once {
            times.fade_in
        } else {
            Duration::ZERO
        };
        let place = ChasePlace::new(
            (number, top.unit),
            [Since::default(), now],
            [start.saturating_add(from); 2],
            (top.waits().then_some(at), true),
        );
        Some(active.with_chase(place, &[Some(number)]))
    }

    /// [`Self::goes_to`] at `at` in a take. The cue of a chase then fades from the cues of the take before
    /// `at` too.
    pub(crate) fn went_to(&self, active: &ActiveCues, cue: u16, at: Since) -> Option<ActiveCues> {
        let next = self.goes_to(self.walked(active, at), at, (cue, false))?;
        Some(ActiveCues {
            at: Some(at),
            ..next
        })
    }

    /// The cue of each row of Go and Back with `active`, `since` the start of the play. A chase has no rows:
    /// the first one is then the cue that shows.
    pub fn rows_now(&self, active: &ActiveCues, since: Since) -> [u16; LEVELS] {
        let mut rows = active.cues;
        if let (PlanKind::Cues(cues), [first, ..]) = (&self.kind, &mut rows)
            && cues.top.timing != Timing::Cue
            && let Some(now) = cues.now(self.number, active, since)
        {
            *first = u16::try_from(now.row.cue).unwrap_or(u16::MAX);
        }
        rows
    }

    /// The cue of its cue stack that a play with `active` shows, counted from 0, `since` its start. `None`
    /// for the show of a song.
    pub fn cue_now(&self, active: &ActiveCues, since: Since) -> Option<u16> {
        let [cue, ..] = self.rows_now(active, since);
        matches!(self.kind, PlanKind::Cues(_)).then_some(cue)
    }

    /// How long the cue that a play with `active` shows still stays, `since` its start, in the Time unit of the
    /// cue stack. `None` for a cue that waits for Go, and for a cue stack with 1 cue.
    pub fn next_in(&self, active: &ActiveCues, since: Since) -> Option<Duration> {
        let PlanKind::Cues(Cues { top, .. }) = &self.kind else {
            return None;
        };
        let (times, elapsed) = self.times_now(active, since)?;
        (top.cues.len() > 1 && !times.waits).then(|| times.length().saturating_sub(elapsed))
    }

    /// Whether the cue that a play with `active` shows is still in its Fade in, `since` the start of the play.
    pub fn fades(&self, active: &ActiveCues, since: Since) -> bool {
        self.times_now(active, since)
            .is_some_and(|(times, elapsed)| elapsed < times.fade_in)
    }

    /// The times of the cue that a play with `active` shows, and how long it shows, in the Time unit of the
    /// cue stack.
    fn times_now(&self, active: &ActiveCues, since: Since) -> Option<(Times, Duration)> {
        let PlanKind::Cues(Cues { top, .. }) = &self.kind else {
            return None;
        };
        let (cue, elapsed) = if top.timing == Timing::Cue {
            let [cue, ..] = active.cues;
            let [start, ..] = active.since;
            let span = Span { start, now: since };
            (usize::from(cue), top.count(self.number, span, active))
        } else {
            let play = Span {
                start: Since::default(),
                now: since,
            };
            let shown = top.at(self.number, play, active)?;
            (shown.cue, since.after(shown.span.start).of(top.unit))
        };
        Some((top.cues.get(cue)?.times(), elapsed))
    }

    /// What a play with `active` shows from now on, `since` its start, when it is other than `active`: the
    /// cues that came by themselves, and the starts of the cues with 2 Time units.
    pub fn active_now(&self, active: &ActiveCues, since: Since) -> Option<ActiveCues> {
        let walked = self.walked_on(active, since);
        let shows = walked.as_ref().unwrap_or(active);
        let starts = (self.cue_starts(shows, since)).unwrap_or(shows.starts);
        if walked.is_none() && starts == active.starts {
            return None;
        }
        let now = ActiveCues { starts, ..*shows };
        (now != *active).then_some(now)
    }

    /// The place in `rows` of the first cue that the cue at `shows` fades from in a take.
    pub(crate) fn fades_from(&self, rows: &[Rows], shows: usize) -> usize {
        let first = shows.saturating_sub(TRAIL);
        let (PlanKind::Cues(cues), Some(at)) =
            (&self.kind, rows.get(shows).and_then(|s| s.active.at))
        else {
            return shows;
        };
        let rows = rows.get(first..=shows).unwrap_or_default();
        // which cues they are does not depend on the fader
        let before = Passed::new(rows, |_| u8::MAX);
        shows - (cues.trail(self.number, before, at).count()).min(shows - first)
    }

    /// A frozen play retains its original linked IDs even when the saved graph changes.
    pub fn uses(&self, number: u16) -> bool {
        self.number == Some(number)
            || match &self.kind {
                PlanKind::Cues(cues) => cues.refers_to(number),
                PlanKind::Show(show) => show.plans().any(|plan| plan.uses(number)),
            }
    }

    /// The number of cues that Go and Back step through in the row of the cue stack `number`
    /// (A 55, A 147): the cue stack of the plan, or a cue stack that a cue of the plan refers
    /// to, with cue timing. `None` for a cue stack with chase timing, and for a cue stack
    /// that the plan does not hold.
    pub fn go_cues(&self, number: u16) -> Option<u16> {
        let PlanKind::Cues(cues) = &self.kind else {
            return None;
        };
        self.stack_of(cues, number)
            .filter(|stack| stack.timing == Timing::Cue)
            // a copy of it can go on with Go also when the first one does not
            .or_else(|| {
                (cues.shared.iter().map(|(_, stack)| stack))
                    .find(|stack| stack.number == number && stack.timing == Timing::Cue)
            })
            .and_then(|stack| u16::try_from(stack.cues.len()).ok())
    }

    /// The cue stack of `cues` in the place of `stack`, a cue stack of another plan: the same copy, else one
    /// with its number.
    fn stack_like<'a>(&self, cues: &'a Cues, stack: &Stack) -> Option<&'a Stack> {
        (cues.stack(stack.key))
            .filter(|own| own.number == stack.number)
            .or_else(|| self.stack_of(cues, stack.number))
    }

    /// The cue stack `number` of `cues`, the cue stacks of the plan.
    fn stack_of<'a>(&self, cues: &'a Cues, number: u16) -> Option<&'a Stack> {
        if Some(number) == self.number {
            Some(&cues.top)
        } else {
            cues.stack(number)
        }
    }

    /// The rows of Go and Back of a play of the plan with `active` (A 147, [`Cues::rows`]):
    /// each with its cue stack, its cue and the cue that Go starts next in it, after the last
    /// cue Cue 1 (A 56, A 146). A cue stack with chase timing has none.
    pub fn rows(&self, active: ActiveCues) -> impl Iterator<Item = ActiveRow> + '_ {
        let cues = match &self.kind {
            PlanKind::Cues(cues) => Some(cues),
            PlanKind::Show(_) => None,
        };
        cues.into_iter()
            .flat_map(move |cues| cues.rows(self.number, active.cues))
            .filter_map(|row| {
                Some(ActiveRow {
                    stack: row.number?,
                    cue: u16::try_from(row.cue).unwrap_or(u16::MAX),
                    next: Some(row.stack.cue_after(row.cue)),
                })
            })
    }

    /// The cue stack and its cue, counted from 0, whose values [`Self::offer`] offers `since`
    /// the start of the cue stack with `active` ([`Cues::now`]): with chase timing the cue of
    /// the chase at that time (A 50, A 52), with cue timing the cue of its deepest row of Go
    /// and Back (A 55, A 147). When that cue refers to a cue stack, the cue that this cue
    /// stack shows ([`Cues::runs`]). `since` is `None` when the time is not known: then a cue
    /// stack with chase timing has no cue, and a cue stack with cue timing gives the cue of
    /// its deepest row, because the time of the cue stack that it refers to is not known.
    pub fn shown_cue(&self, active: ActiveCues, since: Option<Since>) -> Option<(u16, usize)> {
        let [shown, _] = self.showing(active, since);
        shown
    }

    /// The last cue of the rows of Go and Back and of the cue stacks that they refer to, and the cue
    /// before it, which refers to it.
    fn showing(&self, active: ActiveCues, since: Option<Since>) -> [Option<(u16, usize)>; 2] {
        let PlanKind::Cues(cues) = &self.kind else {
            return [None; 2];
        };
        let rows =
            (cues.rows(self.number, active.cues)).filter_map(|row| Some((row.number?, row.cue)));
        let runs = (since.into_iter())
            .flat_map(|since| cues.runs(self.number, &active, since))
            .map(|run| (run.number, run.shown.cue));
        rows.chain(runs)
            .fold([None; 2], |[last, _], shown| [Some(shown), last])
    }

    /// Each channel, counted from 0 over the space and in order, that the cue that the plan shows `since` its
    /// start with `active` gives a value on `patch`, or that an FX of it changes.
    pub fn given(&self, (active, since): (ActiveCues, Since), patch: &Patch) -> Vec<u32> {
        let PlanKind::Cues(cues) = &self.kind else {
            return Vec::new();
        };
        cues.leaf(self.number, &active, since)
            .map_or_else(Vec::new, |(leaf, ..)| leaf.given(patch))
    }

    /// The starts of the cues that the plan shows `since` its start with `active`
    /// ([`ActiveCues::starts`]). `None` when each cue stack of the plan has the same Time unit:
    /// then no cue reads the count of the other unit.
    pub fn cue_starts(&self, active: &ActiveCues, since: Since) -> Option<[Since; CUE_STARTS]> {
        match &self.kind {
            PlanKind::Cues(cues) if cues.mixed => cues.starts(self.number, active, since),
            PlanKind::Cues(_) | PlanKind::Show(_) => None,
        }
    }

    /// The active cues of a play that shows `active`, when `next` takes the place of this plan, and
    /// whether the cue then fades from the output of the last frame. They stay as they are when no cue
    /// stack has other cues, times or turns there ([`Stack::moves_in`]). The cue that shows stays the
    /// active cue at its new place, also in a cue stack that a cue refers to. When it is gone, the next
    /// cue starts, after the last cue Cue 1, as after Go. New times, another order, timing or Time unit
    /// keep each cue at its place too (CELL-SPEED): a cue in its Fade in fades on from the output when
    /// its row of Go and Back comes or goes with the timing.
    /// `moment` is the last frame and now, since the start of the play, and `None` for a play that
    /// waits for its Start.
    pub fn active_after(
        &self,
        next: &Self,
        mut active: ActiveCues,
        moment: Option<(Since, Since)>,
    ) -> (ActiveCues, bool) {
        let (PlanKind::Cues(cues), PlanKind::Cues(after)) = (&self.kind, &next.kind) else {
            return (active, false);
        };
        let top = self.number.map(|_| &cues.top);
        let shared = cues.shared.iter().map(|(_, stack)| stack);
        if !top
            .into_iter()
            .chain(shared)
            .any(|stack| (next.stack_like(after, stack)).is_some_and(|next| stack.moves_in(next)))
        {
            return (active, false);
        }
        let before = active;
        let shows = moment
            .map(|(lit, _)| cues.showing(self.number, &before, lit))
            .unwrap_or_default();
        // whether a cue stack that a row of Go and Back steps moves
        let (mut fades, mut stepped) = (false, false);
        for (level, row) in (0..).zip(cues.rows(self.number, before.cues)) {
            let moved = (row.number)
                .and_then(|number| Some((number, next.stack_like(after, row.stack)?)))
                .filter(|(_, stack)| row.stack.moves_in(stack));
            let Some((number, stack)) = moved else {
                continue;
            };
            let span = Span {
                start: (before.since.get(usize::from(level)).copied()).unwrap_or_default(),
                now: moment.map_or_else(Since::default, |(_, now)| now),
            };
            let since = row.stack.count(row.number, span, &before);
            let showed = (row.cue, since, Duration::ZERO);
            // the chase of the play itself counts from its start, and not from the last press
            let runs = level == 0 && stack.timing == Timing::Chase;
            let start = if runs { Since::default() } else { span.start };
            let goes_on = (Span { start, ..span }, false);
            let Some((cue, place, stays)) = row.stack.place_after(number, stack, showed, goes_on)
            else {
                return (active, false);
            };
            let mut each = active.cues.iter_mut().skip(usize::from(level));
            if let Some(shows) = each.next() {
                *shows = u16::try_from(cue).unwrap_or(u16::MAX);
            }
            if !stays {
                each.for_each(|below| *below = 0);
            }
            if runs {
                if active.at.is_some() {
                    active.fade_in = None;
                }
                (active.row, active.at, active.from) = (0, None, None);
                active = active.start_from(0, start);
            }
            match moment {
                Some(_) if stays => {
                    fades |= runs && since < row.stack.fade_in(row.cue);
                    active = active.with_chase(place, &shows);
                }
                Some((_, now)) => return (active.restart(level, now), true),
                None if stays => {}
                None => return (active, false),
            }
            stepped = true;
            // with another timing the cue stacks below it have other rows
            if stack.timing != row.stack.timing {
                break;
            }
        }
        let Some((lit, now)) = moment else {
            return (active, false);
        };
        if let Some(from) = active.from {
            let places = cues.rows(self.number, from).map(|row| {
                let stack = next.stack_of(after, row.number?)?;
                u16::try_from(row.stack.place_in(stack, row.cue)?).ok()
            });
            let mut from = [0; LEVELS];
            let stay = (from.iter_mut().zip(places))
                .all(|(cue, place)| place.map(|place| *cue = place).is_some());
            let fading = || {
                let shown = cues.now(self.number, &before, lit);
                shown.is_some_and(|now| now.fade_in.elapsed < now.fade_in.time)
            };
            if !stay && fading() {
                // the cue that it fades from is gone: it fades from the light of now
                return (active.restart(active.row, now), true);
            }
            active.from = stay.then_some(from);
        }
        for run in cues.runs(self.number, &before, lit) {
            let after_now = |active: &ActiveCues| {
                (after.runs(next.number, active, now))
                    .find(|new| new.number == run.number)
                    .map(|new| (new.span.start, new.fades))
            };
            let start = after_now(&active).map_or(run.span.start, |(start, _)| start);
            let unit = run.stack.unit;
            let Some(stack) = next.stack_of(after, run.number) else {
                continue;
            };
            // a cue that fades in from the light of the changed cue stack keeps this light, and so
            // does a cue stack whose cue has another start at the new Speed
            let follows =
                || run.fades_from_reference() || start.of(unit) != run.span.start.of(unit);
            if !(run.stack.moves_in(stack) || !stepped && follows()) {
                continue;
            }
            // a cue stack that waits counts from the start of its cue
            let count = if run.stack.waits() {
                run.shown.fade_in.elapsed
            } else {
                run.stack.count(Some(run.number), run.span, &active)
            };
            let showed = (run.shown.cue, count, now.after(lit).of(unit));
            let begins = run.fades || run.shown.from_output.is_some_and(|from| from.begins);
            let goes_on = (Span { start, now }, begins);
            let Some((cue, place, stays)) =
                (run.stack).place_after(run.number, stack, showed, goes_on)
            else {
                continue;
            };
            let row = (after.rows(next.number, active.cues))
                .position(|row| row.number == Some(run.number));
            if let Some(level) = row {
                let mut each = active.cues.iter_mut().skip(level);
                if let Some(shows) = each.next() {
                    *shows = u16::try_from(cue).unwrap_or(u16::MAX);
                }
                each.for_each(|below| *below = 0);
                let level = u8::try_from(level).unwrap_or(u8::MAX);
                if run.fades || !stays {
                    return (active.restart(level, now), true);
                }
                active = active.start_from(level, start);
            }
            active = active.with_chase(place, &shows);
            if !stays {
                return (active, true);
            }
            fades |= begins || after_now(&active).is_some_and(|(_, fades)| fades);
            active.starts = next.cue_starts(&active, now).unwrap_or(active.starts);
        }
        (active, fades)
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
    pub fn held(&self, name: HoldName) -> Option<impl Iterator<Item = (u32, u32)> + '_> {
        let PlanKind::Show(show) = &self.kind else {
            return None;
        };
        let PlanKind::Cues(cues) = &show.held(name)?.kind else {
            return None;
        };
        let entries = &cues.leaves().next()?.entries;
        Some(entries.iter().map(|entry| (entry.light, entry.count)))
    }

    /// What the take of the song did with the cue stack `stack` less than 1 beat before the Playhead `at`:
    /// `true` for its start and `false` for its stop (RECORD-LIVE).
    pub fn take_switched(&self, stack: u16, at: Duration) -> Option<bool> {
        match &self.kind {
            PlanKind::Show(show) => show.switched(stack, at),
            PlanKind::Cues(_) => None,
        }
    }

    /// Whether the plan can stop by itself: a cue stack with chase timing and the order One
    /// time (A 52).
    pub fn ends(&self) -> bool {
        matches!(&self.kind, PlanKind::Cues(cues) if cues.top.ends.is_some())
    }

    /// Whether the light at a time needs the frames before it: a cue that comes with no press can start a
    /// script, or the plan can stop by itself.
    pub fn needs_frames(&self) -> bool {
        let PlanKind::Cues(cues) = &self.kind else {
            return true;
        };
        let draws = || cues.leaves().any(|leaf| leaf.scripts().next().is_some());
        self.ends() || (cues.stacks().any(|stack| stack.timing == Timing::Chase) && draws())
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
    /// play with `active`, when its round is done: after the Hold of its last cue (A 52). `None`
    /// while it plays.
    pub fn ended(&self, active: &ActiveCues, since: impl Into<Since>) -> Option<Duration> {
        let PlanKind::Cues(cues) = &self.kind else {
            return None;
        };
        let span = Span {
            start: Since::default(),
            now: since.into(),
        };
        (cues.top.ends).filter(|_| cues.top.count(self.number, span, active) >= cues.top.round())
    }

    /// Worst-case visits of a sample and its mix.
    pub const fn work(&self) -> usize {
        self.work
    }

    /// Whether the plan still means the same on `patch`: each cue names the same lights
    /// with the same words. A Move keeps every word: only the table's fields move.
    pub fn bindings_match(&self, patch: &Patch) -> bool {
        match &self.kind {
            PlanKind::Cues(cues) => cues.leaves().all(|leaf| leaf.matches(patch)),
            PlanKind::Show(show) => show.plans().all(|plan| plan.bindings_match(patch)),
        }
    }

    /// Each word the plan offers `since` its start on its field, through
    /// `targets`: `emit` takes it and how far its fade is, with no Fade out. A cue stack
    /// with chase timing offers the cue that shows `since` its start ([`Stack::chase`]), and
    /// one with cue timing the cue of the deepest row of `active` ([`Cues::now`]); with
    /// `at_once` a cue has no Fade in from the value below.
    /// Whether it offered anything: a sample with nothing has nothing to keep. Allocates
    /// nothing.
    ///
    /// After a Go or Back in any row, a cue stack with cue timing goes from the value at the
    /// output at the press, `pressed` (A 55, A 147): each channel of its cue fades from the value of the
    /// channel at the press when the cue stack had control of it, else from the value below.
    /// In the Fade in each other channel that it had control of goes from its value at the
    /// press to the value below, because the cue stack does not track (Q20). `unclaimed` is
    /// room for the channels that it had control of and that its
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
    ///
    /// The lights in `no_fx` get the words of the cue with no FX.
    pub fn offer<'a>(
        &self,
        (since, at_once): (impl Into<Since>, bool),
        (active, pressed, unclaimed): (
            impl Into<ActiveCues>,
            impl Into<Pressed<'a>>,
            &mut Pages<ChannelSet>,
        ),
        (targets, no_fx): (Targets<'_>, &BTreeSet<u32>),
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
                let active = active.into();
                let Some((leaf, before, fade_in)) = cues.leaf(self.number, &active, since) else {
                    return false;
                };
                if let Before::Leaf(earlier) = before
                    && !self.direct
                {
                    offer_after(leaf, earlier, (targets, no_fx), |field, word, from| {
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
                    self.number,
                    (before, fade_in),
                    (pressed.into(), &active),
                    at_once,
                );
                if leaves {
                    origin.controlled(unclaimed, targets);
                }
                leaf.offer(None, (targets, no_fx), |field, word, _| {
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
            PlanKind::Show(_) => {}
        }
        offered
    }

    /// Each channel value that the plan offers at the moment that [`Self::offer`] says: `emit`
    /// takes its channel, counted from 0 over the space, the value, and how far its fade is, as
    /// `offer` gives it. A channel has one of the two: `offer` gives no word on a channel with a
    /// channel value of the same cue (PROGRAMMER-CHANNELS).
    pub fn offer_channels<'a>(
        &self,
        (since, at_once): (impl Into<Since>, bool),
        (active, pressed, targets): (impl Into<ActiveCues>, impl Into<Pressed<'a>>, Targets<'_>),
        mut emit: impl FnMut(u32, u8, Fade),
    ) {
        let PlanKind::Cues(cues) = &self.kind else {
            return;
        };
        if !self.direct {
            return;
        }
        let active = active.into();
        let Some((leaf, before, fade_in)) = cues.leaf(self.number, &active, since.into()) else {
            return;
        };
        let origin = cues.origin(
            self.number,
            (before, fade_in),
            (pressed.into(), &active),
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
        (active, pressed): (&ActiveCues, impl Into<Pressed<'a>>),
        mut emit: impl FnMut(&'a LeafFx, FxNow),
    ) {
        let PlanKind::Cues(cues) = &self.kind else {
            return;
        };
        let shows = (self.fx).then(|| cues.leaf(self.number, active, since));
        let Some((leaf, before, fade_in)) = shows.flatten() else {
            return;
        };
        let beats = moving.of(TimeUnit::Beats).as_secs_f64();
        // the FX of a cue run one after the other, the first one first
        let mut run = |places: &mut FxPlaces, cue: &'a Leaf, (from, to)| {
            let fade = FxFade { from, to, fade_in };
            for fx in &cue.fx {
                emit(fx, places.run((entry, fx.item), (beats, fx.rate()), fade));
            }
        };
        let origin = cues.origin(
            self.number,
            (before, fade_in),
            (pressed.into(), active),
            at_once,
        );
        let (from, earlier) = match origin {
            Origin::Trail(trail) => {
                let own = trail.shares().find(|(cue, _)| core::ptr::eq(*cue, leaf));
                run(
                    places,
                    leaf,
                    (Some(own.map_or(0.0, |(_, share)| share)), 1.0),
                );
                let others = trail.shares().filter(|(cue, _)| !core::ptr::eq(*cue, leaf));
                for (cue, share) in others {
                    run(places, cue, (Some(share), 0.0));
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
        run(places, leaf, (from, 1.0));
        if let Some(earlier) = earlier {
            run(places, earlier, (Some(1.0), 0.0));
        }
        if from.is_none() && fade_in.elapsed < fade_in.time {
            for place in 0..places.len() {
                let leaving = places.leaving(entry, place);
                if let Some(cue) = leaving.and_then(|item| self.cue_of(item)) {
                    run(places, cue, (None, 0.0));
                }
            }
        }
    }

    /// The FX with a script that a play of the plan can start next, `since` its start with `active`,
    /// each with what sounds of the plan when it starts. Its place is the number of the cues that
    /// come before its cue: those of the show of a song that start in a later part come after the
    /// parts before it, and a part in its Fade out starts no cue. The FX of a cue that shows are not
    /// in them, because they go on when it starts again ([`Self::run_fx`]). An FX can come more than
    /// once. Of the show of a song only the parts `sounds` sound, and the FX of the others can start too:
    /// the crossfader comes to the song, or it is the next master song. Allocates nothing.
    pub fn fx_next<'a>(
        &'a self,
        active: &ActiveCues,
        since: Since,
        sounds: SongParts<'a>,
    ) -> impl Iterator<Item = (usize, Sounding<'a>, &'a LeafFx)> + use<'a> {
        let active = *active;
        let all = SongParts {
            cues: true,
            take: sounds.take.or(SongParts::ALL.take),
            runs_on: sounds.runs_on,
        };
        let is_silent = move |part: SongPlace| sounds.hands_on(part.level).is_none();
        // the cue that shows with the FX of `sounding`
        let shown = move |sounding: &Sounding<'_>| {
            let mut same =
                (self.sounding_with(since, sounds)).filter(|of| of.fx_of == sounding.fx_of);
            same.find_map(|of| {
                let (leaf, ..) =
                    (of.plan.with_fx()?).leaf(of.plan.number, &of.active(active), of.since)?;
                Some(leaf)
            })
        };
        let now = (self.sounding_with(since, all))
            .filter(|sounding| sounding.fade_out.is_none())
            .map(move |sounding| (0, sounding, sounding.part.is_some_and(is_silent)));
        let show = match &self.kind {
            PlanKind::Show(show) => Some(show),
            PlanKind::Cues(_) => None,
        };
        let later = (show.into_iter())
            .flat_map(move |show| show.coming(since.of(TimeUnit::Seconds), all))
            .map(|(before, sounding)| (before, sounding, true));
        now.chain(later)
            .flat_map(move |(before, sounding, starts)| {
                let Sounding { plan, since, .. } = sounding;
                let at = (&sounding.active(active), since);
                let cues = plan.with_fx();
                let shown = cues.and_then(|_| shown(&sounding));
                let cues = cues.map(|cues| cues.next(plan.number, at, starts));
                (cues.into_iter().flatten())
                    .filter(move |cue| !shown.is_some_and(|shown| core::ptr::eq(shown, *cue)))
                    .enumerate()
                    .map(move |(place, cue)| (before + place, sounding, cue))
            })
            .flat_map(|(place, sounding, cue)| cue.scripts().map(move |fx| (place, sounding, fx)))
    }

    /// The cue stacks of the plan, when a cue of them has an FX.
    fn with_fx(&self) -> Option<&Cues> {
        match &self.kind {
            PlanKind::Cues(cues) if self.has_fx() => Some(cues),
            PlanKind::Cues(_) | PlanKind::Show(_) => None,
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

    /// The FX `item` of this plan as `next` names it, when `next` takes the place of this plan: it goes
    /// on there with its own count. `None` for an FX that is gone. Allocates nothing.
    pub fn fx_after(&self, item: FxItem, next: &Self) -> Option<FxItem> {
        let cue = match (item.stack, &self.kind, &next.kind) {
            (Some(number), PlanKind::Cues(now), PlanKind::Cues(after)) => {
                let stacks = (self.stack_of(now, number), next.stack_of(after, number));
                match stacks {
                    (Some(now), Some(after)) => now.place_in(after, item.cue)?,
                    _ => item.cue,
                }
            }
            _ => item.cue,
        };
        let after = FxItem { cue, ..item };
        let at = match (self.fx_beside(item), next.fx_beside(after)) {
            (Some(now), Some(next)) => place_after(now, next, item.at)?,
            _ => item.at,
        };
        Some(FxItem { at, ..after })
    }

    /// The FX `item` of the part `part` of the show of a song, or of the cue stack of the plan.
    pub fn fx(&self, part: Option<SongPlace>, item: FxItem) -> Option<&LeafFx> {
        let plan = match (&self.kind, part) {
            (PlanKind::Show(show), Some(part)) => show.plan_of(part)?,
            (PlanKind::Cues(_), _) | (PlanKind::Show(_), None) => self,
        };
        plan.fx_beside(item)?.get(item.at)
    }

    /// The most FX that run at one time in a play of the plan, mostly: those of the cue with the most, and
    /// of one that fades out. The memory for them is there before the play starts, and more than these
    /// get theirs when they start.
    pub fn fx_most(&self) -> usize {
        match &self.kind {
            PlanKind::Cues(cues) => 2 * cues.leaves().map(|leaf| leaf.fx.len()).max().unwrap_or(0),
            PlanKind::Show(show) => show.fx_most(),
        }
    }

    /// The parts of the take of the song in 1 of its 2 levels, at most: the memory of a frame has a place for the
    /// rank of each one ([`crate::light::Size::parts`]).
    pub fn take_parts(&self) -> usize {
        match &self.kind {
            PlanKind::Cues(_) => 0,
            PlanKind::Show(show) => show.take_parts(),
        }
    }

    /// The FX of the cue that has the FX `item`.
    fn fx_beside(&self, item: FxItem) -> Option<&[LeafFx]> {
        self.cue_of(item).map(|leaf| &*leaf.fx)
    }

    /// The cue that has the FX `item`.
    fn cue_of(&self, item: FxItem) -> Option<&Leaf> {
        let PlanKind::Cues(cues) = &self.kind else {
            return None;
        };
        let stack = match item.stack {
            Some(number) => self.stack_of(cues, number)?,
            None => &cues.top,
        };
        stack.cues.get(item.cue)?.leaf()
    }
}
