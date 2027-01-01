//! The field table: the one place a light becomes channels on the tick (#250). A light is
//! an index; the table gives its fields, and which of them fade. Plans and grabs carry
//! words per field of a light, never an address, so a Move swaps the table and every
//! playing cue stack and grab follows its fixture. The interim step from a light index to
//! channels, until cue stacks name fixtures (#253).
//!
//! ```text
//! light index --FieldPlan--> its fields (a channel, or a pair as one word), fade or jump
//! Words: (lights, words index) runs + a pool --offer--> (field, word) for the Mixer
//! ```

use crate::writer::Part;
use alloc::boxed::Box;
use alloc::collections::BTreeMap;
use alloc::vec::Vec;
use core::fmt;
use core::iter::once;
use engine_core::{
    ADDRESSES, Configured, Control, Dimmed, Ends, Field, Flags, Followers, Follows, INTENSITIES,
    LightRun, Limited, Pair, PatchedChannels, Rows, Text, White,
};

/// The patch as the tick needs it, made off the tick for each patch edit and swapped in
/// whole: every patched channel as its file says, the channels that follow a modifier,
/// the fields in limits, the dimmer channels (`highest` sets them), and each light's
/// fields. A light that no dimmer carries
/// also has the pair of its intensity in the Mixer, before its fields, and its colour
/// channels that this intensity scales after the mix (Q24).
#[derive(Clone, Default, PartialEq, Eq)]
pub struct FieldPlan {
    configured: Vec<Configured>,
    /// The follower index: every channel that follows a modifier, a pair as one word. The modifier
    /// pass visits only these.
    followers: Vec<Followers>,
    limited: Box<[Limited]>,
    dimmers: Vec<u32>,
    /// What the colour channels need after the mix. In a box of its own: the engine sends a table between its
    /// threads, and it stays small.
    after: Box<After>,
    /// By light index: where its fields start, and how many.
    spans: Vec<(u32, u16)>,
    fields: Vec<Field>,
    /// What each of `fields` shows, in the same order.
    shows: Vec<Shown>,
    /// Each channel of `fields` in order, both channels of a pair, with its [`Owner`].
    by_channel: Box<[(u32, Owner)]>,
    /// The group of each group master, by its slot.
    group_masters: Box<[Text]>,
    ends: Box<Ends>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
struct After {
    /// The colour channels that the intensity of their light scales, in the order of their light.
    dimmed: Box<[Dimmed]>,
    /// What is white with no colour ([`engine_core::Offers::whiten`]).
    whites: Box<[White]>,
    /// The channel of each colour of `whites`, the coarse one of a pair, in order, with the intensity.
    lit_by: Box<[(u32, LitBy)]>,
}

/// The intensity that gives a colour its light.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LitBy {
    pub intensity: Field,
    /// Its word for no light.
    pub dark: u16,
}

impl fmt::Debug for FieldPlan {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("FieldPlan")
    }
}

/// What a field shows of its light: a part of a value, a control, or a wheel. The intensity in the
/// Mixer of a light that no dimmer carries is a part too.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Shown {
    Part(Part),
    Control(Control),
    Wheel,
}

/// The field of a channel, the light of the field, and its place in the fields of this light.
pub type Owner = (Field, u32, usize);

/// Each light's fields, the field at each channel, and the colour channels that
/// the intensity of their light scales after the mix, borrowed from a [`FieldPlan`].
#[derive(Clone, Copy)]
pub struct Targets<'a> {
    spans: &'a [(u32, u16)],
    fields: &'a [Field],
    shows: &'a [Shown],
    by_channel: &'a [(u32, Owner)],
    dimmed: &'a [Dimmed],
    whites: &'a [White],
    lit_by: &'a [(u32, LitBy)],
}

impl<'a> Targets<'a> {
    /// The fields of light `light` (an index). Empty for a light
    /// nothing patched.
    pub fn of(&self, light: u32) -> &'a [Field] {
        let Some(&(start, count)) = self.spans.get(light as usize) else {
            return &[];
        };
        let range = start as usize..start as usize + (count as usize);
        self.fields.get(range).unwrap_or_default()
    }

    /// The fields of light `light` as [`Self::of`], each with what it shows.
    fn shown(self, light: u32) -> impl Iterator<Item = (Field, Shown)> + Clone + 'a {
        let start = (self.spans.get(light as usize)).map_or(0, |(start, _)| *start as usize);
        let shows = self.shows.get(start..).unwrap_or_default();
        self.of(light).iter().copied().zip(shows.iter().copied())
    }

    /// Each field of `old` that does not show the same of the same light here: its light is gone,
    /// is at another address, or has another type or mode.
    pub fn gone_from(self, old: Targets<'a>) -> impl Iterator<Item = Field> + 'a {
        let lights = u32::try_from(old.spans.len()).unwrap_or(u32::MAX);
        (0..lights).flat_map(move |light| {
            (old.shown(light)
                .filter(move |was| self.shown(light).all(|now| now != *was)))
            .map(|(field, _)| field)
        })
    }

    /// The field with the channel `channel`, counted from 0 over the space. `None` for a channel
    /// that no field has.
    pub fn owner(&self, channel: u32) -> Option<Owner> {
        let at = self
            .by_channel
            .binary_search_by_key(&channel, |(at, _)| *at)
            .ok()?;
        self.by_channel.get(at).map(|(_, owner)| *owner)
    }

    /// Each channel that a field has, counted from 0 over the space, in order.
    pub fn channels(&self) -> impl Iterator<Item = u32> + 'a {
        self.by_channel.iter().map(|(at, _)| *at)
    }

    /// Each field that a Move took to other channels, from `old` to these targets: a light
    /// that both have keeps its fields in order, and a field that differs is a pair of its
    /// old field and its new field. A light that only one has, and a field that stays, are not
    /// in it.
    pub fn moved_from(self, old: Targets<'a>) -> impl Iterator<Item = (Field, Field)> + Clone + 'a {
        let lights = self.spans.len().min(old.spans.len());
        (0..lights).flat_map(move |light| {
            let light = u32::try_from(light).unwrap_or(u32::MAX);
            old.of(light)
                .iter()
                .zip(self.of(light))
                .filter(|(from, to)| from != to)
                .map(|(from, to)| (*from, *to))
        })
    }

    /// The colour channels that the intensity of their light scales after the mix
    /// ([`engine_core::Offers::dim`]).
    pub fn dimmed(&self) -> &'a [Dimmed] {
        self.dimmed
    }

    /// The lights that are white with no colour ([`engine_core::Offers::whiten`]).
    pub fn whites(&self) -> &'a [White] {
        self.whites
    }

    /// The intensity that gives the colour `field` its light. `None` for a field of no colour.
    pub fn lit_by(&self, field: Field) -> Option<LitBy> {
        let at = self
            .lit_by
            .binary_search_by_key(&coarse(field), |(at, _)| *at)
            .ok()?;
        self.lit_by.get(at).map(|(_, by)| *by)
    }

    /// The fields that a grab of `field` fades when it lets go: the field itself, and for the
    /// intensity of a light that no dimmer carries ([`Pair::intensity`]) each colour field
    /// that this intensity scales after the mix.
    pub fn faded(&self, field: Field, mut each: impl FnMut(Field)) {
        match field {
            Field::Word(pair) if field.is_intensity() => {
                let from = self
                    .dimmed
                    .partition_point(|dimmed| Pair::intensity(dimmed.light).coarse < pair.coarse);
                self.dimmed
                    .get(from..)
                    .unwrap_or_default()
                    .iter()
                    .take_while(|dimmed| Pair::intensity(dimmed.light) == pair)
                    .for_each(|dimmed| each(dimmed.colour));
            }
            Field::Byte(_) | Field::Word(_) => each(field),
        }
    }
}

/// The channel of `field`, the coarse channel of a pair.
pub(crate) fn coarse(field: Field) -> u32 {
    match field {
        Field::Byte(at) => at,
        Field::Word(pair) => pair.coarse,
    }
}

impl FieldPlan {
    /// The table of `lights`, by index: each light's targets ([`LightFields::targets`])
    /// and which are dimmers; `followers`, where those of the same group masters come together in
    /// channel order; and the fields in limits. The pair of the intensity of a light
    /// that no dimmer carries fades, rests at 0 and follows no modifier: the fader of a
    /// cue stack scales it (A 45).
    ///
    /// [`LightFields::targets`]: crate::LightFields::targets
    pub(crate) fn new<'a>(
        mut configured: Vec<Configured>,
        followers: impl Iterator<Item = Followers>,
        lights: impl Iterator<Item = (u32, &'a crate::LightFields)>,
        limited: Vec<Limited>,
    ) -> Self {
        let lights: Vec<_> = lights.collect();
        let intensity = Flags::FADE.with(Flags::PAIR).with(Flags::INTENSITY);
        configured.extend(
            lights
                .iter()
                .filter_map(|(_, fields)| fields.intensity())
                .flat_map(|Pair { coarse, fine }| [coarse, fine])
                .map(|at| Configured {
                    at,
                    rest: 0,
                    dark: 0,
                    flags: intensity,
                    follows: Follows::NONE,
                }),
        );
        let mut by_masters: BTreeMap<Vec<usize>, Vec<Field>> = BTreeMap::new();
        for Followers { masters, fields } in followers.filter(|each| !each.fields.is_empty()) {
            by_masters.entry(masters).or_default().extend(fields);
        }
        let followers = by_masters.into_iter().map(|(masters, mut fields)| {
            fields.sort_unstable_by_key(|field| coarse(*field));
            Followers { masters, fields }
        });
        let mut dimmed: Vec<Dimmed> = lights
            .iter()
            .flat_map(|(_, fields)| fields.scaled())
            .collect();
        dimmed.sort_by_key(|dimmed| dimmed.light);
        let mut plan = Self {
            configured,
            followers: followers.collect(),
            limited: limited.into_boxed_slice(),
            after: Box::new(After {
                dimmed: dimmed.into_boxed_slice(),
                ..After::default()
            }),
            ..Self::default()
        };
        let mut by_channel = Vec::new();
        for (light, fields) in lights {
            let index = light as usize;
            if plan.spans.len() <= index {
                plan.spans.resize(index + 1, (0, 0));
            }
            let start = u32::try_from(plan.fields.len()).unwrap_or(u32::MAX);
            let count = fields.targets().count();
            if let Some(span) = plan.spans.get_mut(index) {
                *span = (start, u16::try_from(count).unwrap_or(u16::MAX));
            }
            for (place, field) in fields.targets().enumerate() {
                let (coarse_at, fine) = match field {
                    Field::Byte(at) => (at, None),
                    Field::Word(pair) => (pair.coarse, Some(pair.fine)),
                };
                let channels = once(coarse_at).chain(fine);
                by_channel.extend(channels.map(|at| (at, (field, light, place))));
                plan.fields.push(field);
            }
            plan.shows.extend(fields.shown_on());
            plan.dimmers.extend(
                fields
                    .dimmers()
                    .flat_map(|field| match field {
                        Field::Byte(at) => [Some(at), None],
                        Field::Word(pair) => [Some(pair.coarse), Some(pair.fine)],
                    })
                    .flatten(),
            );
        }
        by_channel.sort_unstable_by_key(|(at, _)| *at);
        plan.by_channel = by_channel.into_boxed_slice();
        plan
    }

    /// Every patched channel as its file says, for [`engine_core::Channels::configure`].
    pub fn configured(&self) -> &[Configured] {
        &self.configured
    }

    /// The follower index: the channels that follow a modifier, a pair as one word, for
    /// [`engine_core::frame`].
    pub fn followers(&self) -> &[Followers] {
        &self.followers
    }

    /// The universes with a patched channel, and the lights.
    pub fn rows(&self) -> Rows {
        let mut universes: Vec<u16> = Vec::new();
        for at in self.configured.iter().map(|channel| channel.at as usize) {
            let universe = u16::try_from(at / ADDRESSES).ok();
            if at < INTENSITIES && universe.is_some() && universes.last().copied() != universe {
                universes.extend(universe);
            }
        }
        Rows::new(universes, self.spans.len())
    }

    /// The dimmer channels, for [`engine_core::Channels::highest`].
    pub fn dimmers(&self) -> &[u32] {
        &self.dimmers
    }

    /// The coarse byte of each pair that holds the intensity of a light that no dimmer
    /// carries, once for each colour channel that it scales, for
    /// [`engine_core::Channels::highest`].
    pub fn intensities(&self) -> impl Iterator<Item = u32> + '_ {
        self.after
            .dimmed
            .iter()
            .map(|dimmed| Pair::intensity(dimmed.light).coarse)
    }

    /// The colour channels that the intensity of their light scales after the mix, for
    /// [`engine_core::Channels::scaled`].
    pub fn dimmed(&self) -> &[Dimmed] {
        &self.after.dimmed
    }

    /// This table with `whites`, the lights of its patch that are white with no colour.
    pub(crate) fn with_whites(mut self, whites: impl Iterator<Item = White>) -> Self {
        self.after.whites = whites.collect();
        let darks: BTreeMap<u32, u8> = (self.configured.iter())
            .map(|channel| (channel.at, channel.dark))
            .collect();
        let dark = |intensity: Field| {
            let byte = |at| darks.get(&at).copied().unwrap_or(0);
            u16::from_be_bytes(match intensity {
                Field::Byte(at) => [byte(at); 2],
                Field::Word(_) if intensity.is_intensity() => [0; 2],
                Field::Word(pair) => [byte(pair.coarse), byte(pair.fine)],
            })
        };
        let lit_by = self.after.whites.iter().flat_map(|white| {
            let intensity = white.intensity;
            let dark = dark(intensity);
            let by = LitBy { intensity, dark };
            white
                .colours
                .iter()
                .map(move |(field, _)| (coarse(*field), by))
        });
        let mut lit_by: Vec<_> = lit_by.collect();
        lit_by.sort_by_key(|(at, _)| *at);
        lit_by.dedup_by_key(|(at, _)| *at);
        self.after.lit_by = lit_by.into();
        self
    }

    /// This table with the group masters of the groups `groups`, in the order of their slots.
    /// This plan for a patch that leaves the ends of universes free as `ends` says.
    pub(crate) fn with_ends(self, ends: Ends) -> Self {
        let ends = Box::new(ends);
        Self { ends, ..self }
    }

    /// How many channels of each universe go into a stream that goes on after it.
    pub fn ends(&self) -> &Ends {
        &self.ends
    }

    pub(crate) fn with_group_masters(mut self, groups: impl Iterator<Item = Text>) -> Self {
        self.group_masters = groups.collect();
        self
    }

    /// The slot of the group master of the group `group`.
    pub fn group_master(&self, group: &Text) -> Option<usize> {
        (self.group_masters.iter()).position(|name| name == group)
    }

    /// How many group masters there are.
    pub fn group_masters(&self) -> usize {
        self.group_masters.len()
    }

    /// Every patched channel, the followers and the fields in limits, and each light's
    /// fields: what a frame needs at once.
    pub fn parts(&self) -> (PatchedChannels<'_>, Targets<'_>) {
        (
            (&self.configured, &self.followers, &self.limited),
            self.targets(),
        )
    }

    /// Each light's fields.
    pub fn targets(&self) -> Targets<'_> {
        Targets {
            spans: &self.spans,
            fields: &self.fields,
            shows: &self.shows,
            by_channel: &self.by_channel,
            dimmed: &self.after.dimmed,
            whites: &self.after.whites,
            lit_by: &self.after.lit_by,
        }
    }
}

/// Words on runs of lights: what a step or a grab offers. Each run names where its words
/// start in the pool: one word per field of each of its lights, `None` where it offers
/// nothing. Equal words are kept once.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Words {
    runs: Vec<(LightRun, u32)>,
    pool: Vec<Option<u16>>,
}

impl Words {
    /// Each light's words per field, in light order, made into runs: lights one after
    /// the other with equal words share one run.
    pub(crate) fn new(lights: impl Iterator<Item = (LightRun, Vec<Option<u16>>)>) -> Self {
        let mut kept: BTreeMap<Vec<Option<u16>>, u32> = BTreeMap::new();
        let mut words = Self::default();
        for (light, each) in lights {
            let pool = &mut words.pool;
            let start = *kept.entry(each).or_insert_with_key(|each| {
                let start = u32::try_from(pool.len()).unwrap_or(u32::MAX);
                pool.extend_from_slice(each);
                start
            });
            match words.runs.last_mut() {
                Some((run, at))
                    if *at == start
                        && run.first().index() + run.count() == light.first().index() =>
                {
                    *run = run.joined(light.count());
                }
                _ => words.runs.push((light, start)),
            }
        }
        words
    }

    /// Each word on its field, through `targets`: `emit` takes it.
    pub fn offer(&self, targets: Targets<'_>, mut emit: impl FnMut(Field, u16)) {
        self.offer_from(
            &Self::default(),
            targets,
            |_| true,
            |field, word, _| emit(field, word),
        );
    }

    /// Each word on its field, through `targets`, with the word of `before` on the same
    /// field of the same light if it has one: `emit` takes them. Only the lights that `on` has. The runs of
    /// `before` are in light order and do not overlap, as the words of a cue.
    pub fn offer_from(
        &self,
        before: &Self,
        targets: Targets<'_>,
        on: impl Fn(u32) -> bool,
        mut emit: impl FnMut(Field, u16, Option<u16>),
    ) {
        for (run, start) in &self.runs {
            let first = run.first().index();
            for light in (first..first.saturating_add(run.count())).filter(|light| on(*light)) {
                let fields = targets.of(light);
                let words = self.pool.get(*start as usize..).unwrap_or_default();
                let earlier = before.words_of(light);
                for (at, (field, word)) in fields.iter().zip(words).enumerate() {
                    if let Some(word) = word {
                        emit(*field, *word, earlier.get(at).copied().flatten());
                    }
                }
            }
        }
    }

    /// The words of light `light`, from its first field: empty when no run names it.
    fn words_of(&self, light: u32) -> &[Option<u16>] {
        let at = self
            .runs
            .partition_point(|(run, _)| run.first().index().saturating_add(run.count()) <= light);
        match self.runs.get(at) {
            Some((run, start)) if run.first().index() <= light => {
                self.pool.get(*start as usize..).unwrap_or_default()
            }
            Some(_) | None => &[],
        }
    }

    /// The word of light `light` on the field at `place` of its fields.
    pub fn word(&self, light: u32, place: usize) -> Option<u16> {
        self.words_of(light).get(place).copied().flatten()
    }

    /// The lights it names.
    pub fn lights(&self) -> usize {
        self.runs.iter().map(|(run, _)| run.count() as usize).sum()
    }
}
