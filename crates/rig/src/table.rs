//! The field table: the one place a light becomes channels on the tick (#250). A light is
//! an index; the table gives its fields, and which of them fade. Plans and grabs carry
//! words per field of a light, never an address, so a Move swaps the table and every
//! playing look and grab follows its fixture. The interim step from a light index to
//! channels, until looks name fixtures (#253).
//!
//! ```text
//! light index --FieldPlan--> its fields (a channel, or a pair as one word), fade or jump
//! Words: (lights, words index) runs + a pool --offer--> (field, word) for the Mixer
//! ```

use alloc::boxed::Box;
use alloc::collections::BTreeMap;
use alloc::vec::Vec;
use core::fmt;
use core::iter::once;
use engine_core::{
    Configured, Dimmed, Field, Flags, Follows, GROUP_MASTERS, LightRun, Limited, Pair,
    PatchedChannels, Text,
};

/// The patch as the tick needs it, made off the tick for each patch edit and swapped in
/// whole: every patched channel as its file says, the channels that follow a modifier,
/// the fields in limits, the dimmer channels (`highest` sets them), each light's fields
/// and fades, and the scratch a timed plan samples into. A light that no dimmer carries
/// also has the pair of its intensity in the Mixer, before its fields, and its colour
/// channels that this intensity scales after the mix (Q24).
#[derive(Clone, Default, PartialEq, Eq)]
pub struct FieldPlan {
    configured: Vec<Configured>,
    /// The follower index: every channel that follows a modifier, in channel order, a
    /// pair as one word. The modifier pass visits only these.
    followers: Vec<Field>,
    limited: Box<[Limited]>,
    dimmers: Vec<u32>,
    /// The colour channels that the intensity of their light scales after the mix, in the
    /// order of their light.
    dimmed: Box<[Dimmed]>,
    /// By light index: where its fields start, and how many.
    spans: Vec<(u32, u16)>,
    fields: Vec<Field>,
    fades: Box<[bool]>,
    /// Each channel of `fields` in order, both channels of a pair, with its [`Owner`].
    by_channel: Box<[(u32, Owner)]>,
    /// Room to sample the light with the most fields.
    scratch: Box<[Option<u16>]>,
    /// The group of each group master, by its slot.
    group_masters: Box<[Option<Text>; GROUP_MASTERS]>,
}

impl fmt::Debug for FieldPlan {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("FieldPlan")
    }
}

/// The field of a channel, the light of the field, and its place in the fields of this light.
pub type Owner = (Field, u16, usize);

/// Each light's fields and fades, the field at each channel, and the colour channels that
/// the intensity of their light scales after the mix, borrowed from a [`FieldPlan`].
#[derive(Clone, Copy)]
pub struct Targets<'a> {
    spans: &'a [(u32, u16)],
    fields: &'a [Field],
    fades: &'a [bool],
    by_channel: &'a [(u32, Owner)],
    dimmed: &'a [Dimmed],
}

impl<'a> Targets<'a> {
    /// The fields of light `light` (an index) and whether each fades. Empty for a light
    /// nothing patched.
    pub fn of(&self, light: u16) -> (&'a [Field], &'a [bool]) {
        let Some(&(start, count)) = self.spans.get(usize::from(light)) else {
            return (&[], &[]);
        };
        let range = start as usize..start as usize + usize::from(count);
        (
            self.fields.get(range.clone()).unwrap_or_default(),
            self.fades.get(range).unwrap_or_default(),
        )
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

    /// Each field that a Move took to other channels, from `old` to these targets: a light
    /// that both have keeps its fields in order, and a field that differs is a pair of its
    /// old field and its new field. A light that only one has, and a field that stays, are not
    /// in it.
    pub fn moved_from(self, old: Targets<'a>) -> impl Iterator<Item = (Field, Field)> + Clone + 'a {
        let lights = self.spans.len().min(old.spans.len());
        (0..lights).flat_map(move |light| {
            let light = u16::try_from(light).unwrap_or(u16::MAX);
            old.of(light)
                .0
                .iter()
                .zip(self.of(light).0)
                .filter(|(from, to)| from != to)
                .map(|(from, to)| (*from, *to))
        })
    }

    /// The colour channels that the intensity of their light scales after the mix
    /// ([`engine_core::Offers::dim`]).
    pub fn dimmed(&self) -> &'a [Dimmed] {
        self.dimmed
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
    /// The table of `lights`, by index: each light's targets ([`LightFields::targets`]),
    /// their fades (from the flags of `configured`) and which are dimmers; `followers`, put
    /// in channel order; and the fields in limits. The pair of the intensity of a light
    /// that no dimmer carries fades, rests at 0 and follows no modifier: the fader of a
    /// cue stack scales it (A 45).
    ///
    /// [`LightFields::targets`]: crate::LightFields::targets
    pub(crate) fn new<'a>(
        mut configured: Vec<Configured>,
        mut followers: Vec<Field>,
        lights: impl Iterator<Item = (u16, &'a crate::LightFields)>,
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
        let fades_at: BTreeMap<u32, bool> =
            configured.iter().map(|c| (c.at, c.flags.fades())).collect();
        followers.sort_unstable_by_key(|field| coarse(*field));
        let mut dimmed: Vec<Dimmed> = lights
            .iter()
            .flat_map(|(_, fields)| fields.scaled())
            .collect();
        dimmed.sort_by_key(|dimmed| dimmed.light);
        let mut plan = Self {
            configured,
            followers,
            limited: limited.into_boxed_slice(),
            dimmed: dimmed.into_boxed_slice(),
            ..Self::default()
        };
        let mut most = 0;
        let mut fades = Vec::new();
        let mut by_channel = Vec::new();
        for (light, fields) in lights {
            let index = usize::from(light);
            if plan.spans.len() <= index {
                plan.spans.resize(index + 1, (0, 0));
            }
            let start = u32::try_from(plan.fields.len()).unwrap_or(u32::MAX);
            let count = fields.targets().count();
            if let Some(span) = plan.spans.get_mut(index) {
                *span = (start, u16::try_from(count).unwrap_or(u16::MAX));
            }
            most = most.max(count);
            for (place, field) in fields.targets().enumerate() {
                let (coarse_at, fine) = match field {
                    Field::Byte(at) => (at, None),
                    Field::Word(pair) => (pair.coarse, Some(pair.fine)),
                };
                let channels = once(coarse_at).chain(fine);
                by_channel.extend(channels.map(|at| (at, (field, light, place))));
                plan.fields.push(field);
                fades.push(fades_at.get(&coarse(field)).copied().unwrap_or(false));
            }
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
        plan.fades = fades.into_boxed_slice();
        by_channel.sort_unstable_by_key(|(at, _)| *at);
        plan.by_channel = by_channel.into_boxed_slice();
        plan.scratch = alloc::vec![None; most].into_boxed_slice();
        plan
    }

    /// Every patched channel as its file says, for [`engine_core::Channels::configure`].
    pub fn configured(&self) -> &[Configured] {
        &self.configured
    }

    /// The follower index: the channels that follow a modifier, in channel order, a pair
    /// as one word, for [`engine_core::frame`].
    pub fn followers(&self) -> &[Field] {
        &self.followers
    }

    /// The dimmer channels, for [`engine_core::Channels::highest`].
    pub fn dimmers(&self) -> &[u32] {
        &self.dimmers
    }

    /// The coarse byte of each pair that holds the intensity of a light that no dimmer
    /// carries, once for each colour channel that it scales, for
    /// [`engine_core::Channels::highest`].
    pub fn intensities(&self) -> impl Iterator<Item = u32> + '_ {
        self.dimmed
            .iter()
            .map(|dimmed| Pair::intensity(dimmed.light).coarse)
    }

    /// The colour channels that the intensity of their light scales after the mix, for
    /// [`engine_core::Channels::scaled`].
    pub fn dimmed(&self) -> &[Dimmed] {
        &self.dimmed
    }

    /// This table with the group masters of the groups `groups`, in the order of their slots.
    pub(crate) fn with_group_masters(mut self, groups: impl Iterator<Item = Text>) -> Self {
        for (slot, group) in self.group_masters.iter_mut().zip(groups) {
            *slot = Some(group);
        }
        self
    }

    /// The slot of the group master of the group `group`.
    pub fn group_master(&self, group: &Text) -> Option<usize> {
        (self.group_masters.iter()).position(|name| name.as_ref() == Some(group))
    }

    /// Each light's fields, and the scratch to sample one light into.
    pub fn split(&mut self) -> (Targets<'_>, &mut [Option<u16>]) {
        let (_, targets, scratch) = self.parts();
        (targets, scratch)
    }

    /// Every patched channel, the followers and the fields in limits, each light's fields,
    /// and the scratch to sample one light into: what a frame needs at once.
    pub fn parts(&mut self) -> (PatchedChannels<'_>, Targets<'_>, &mut [Option<u16>]) {
        (
            (&self.configured, &self.followers, &self.limited),
            Targets {
                spans: &self.spans,
                fields: &self.fields,
                fades: &self.fades,
                by_channel: &self.by_channel,
                dimmed: &self.dimmed,
            },
            &mut self.scratch,
        )
    }

    /// Each light's fields.
    pub fn targets(&self) -> Targets<'_> {
        Targets {
            spans: &self.spans,
            fields: &self.fields,
            fades: &self.fades,
            by_channel: &self.by_channel,
            dimmed: &self.dimmed,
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
        self.offer_from(&Self::default(), targets, |field, word, _| {
            emit(field, word)
        });
    }

    /// Each word on its field, through `targets`, with the word of `before` on the same
    /// field of the same light if it has one: `emit` takes them. The runs of `before` are
    /// in light order and do not overlap, as the words of a cue.
    pub fn offer_from(
        &self,
        before: &Self,
        targets: Targets<'_>,
        mut emit: impl FnMut(Field, u16, Option<u16>),
    ) {
        for (run, start) in &self.runs {
            let first = run.first().index();
            for light in first..first.saturating_add(run.count()) {
                let (fields, _) = targets.of(light);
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
    fn words_of(&self, light: u16) -> &[Option<u16>] {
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
    pub fn word(&self, light: u16, place: usize) -> Option<u16> {
        self.words_of(light).get(place).copied().flatten()
    }

    /// The lights it names.
    pub fn lights(&self) -> usize {
        self.runs
            .iter()
            .map(|(run, _)| usize::from(run.count()))
            .sum()
    }

    /// What it keeps in memory.
    pub fn bytes(&self) -> usize {
        core::mem::size_of_val(self.runs.as_slice()) + core::mem::size_of_val(self.pool.as_slice())
    }
}
