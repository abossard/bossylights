//! A light's value as words on its fields: what a play or a grab will offer on each
//! channel once one mixer decides per channel (#250). A calculation off the tick.
//!
//! ```text
//! light value --LightFields::offers--> a word on each field the value has one for
//! ```
//!
//! A field is one channel, or a coarse and fine pair as one 16-bit word
//! ([`Field`], from the lowering). On one channel the word's high byte goes out.
//!
//! Each field shows what the light's writer there shows (`crate::compile`), but for a
//! colour alone (cx-4, `docs/design/channel-model.md`): on a light no dimmer carries, the
//! brightness is in its colour bytes, and a colour without one is not dimmed. A shared
//! dimmer carries a cell without a dimmer of its own when no cell has a dimmer (#395).
//! A colour on a light with a dimmer of its own stays whole.
//! Where a step's brightness goes is an interim rule until light values leave (#253).
//!
//! | Value | On a colour channel of a light no dimmer carries | Of a carried light |
//! |---|---|---|
//! | colour and brightness | the colour scaled by the brightness | the colour |
//! | colour alone | the colour as it is | the colour |
//! | brightness alone | nothing | nothing |
//!
//! A part the value does not have offers nothing: the channel shows what is underneath,
//! else its rest.
//!
//! The options of its fixture change the brightness of a value before a field takes it:
//! through the dimmer curve, times the maximum intensity (A 12). So a dimmer and a colour
//! scaled by the brightness both follow them.
//!
//! A play mixes a light that no dimmer carries apart (Q24): its words
//! ([`LightFields::words`]) start with its intensity as it is, for the pair of the light in
//! the Mixer ([`Pair::intensity`]), and give its colour whole. The Mixer mixes the
//! intensity HTP and the colour LTP, then scales the colour channels through the dimmer
//! curve and the maximum intensity ([`LightFields::scaled`]). A value with no intensity
//! offers none: its colour takes the level of its cue stack (A 19, A 45). A grab of the
//! intensity offers it on the same pair, so it dims the colour of a cue stack as a dimmer
//! does. A grab of the colour still offers the colour scaled as the table says
//! ([`LightFields::words_of`]).

use crate::writer::{Part, Scale, Take, Writer, pick};
use alloc::vec::Vec;
use engine_core::{Dimmed, DimmerCurve, Field, FixtureOptions, Light, Pair, Property};

/// One light's fields in channel order, what a value of the light offers on each, and how
/// the options of its fixture change the brightness of the value.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LightFields {
    feeds: Vec<(Field, Feed)>,
    dimming: Dimming,
    /// The light, an index, when no dimmer carries it: the Mixer holds its intensity.
    dimmerless: Option<u16>,
}

/// The dimmer curve and the maximum intensity, in percent, of a fixture.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Dimming {
    curve: DimmerCurve,
    maximum: u8,
}

/// What a light shows on one field.
#[derive(Clone, Debug, PartialEq, Eq)]
enum Feed {
    /// A part of the value, taken as `Take` says, scaled only when the value has a
    /// brightness.
    Takes(Take),
    /// A wheel: the byte of the slot that [`pick`] gives for the value.
    Picks(Vec<Writer>),
}

impl LightFields {
    /// Its fields, in channel order.
    pub fn fields(&self) -> impl Iterator<Item = Field> + '_ {
        self.feeds.iter().map(|&(at, _)| at)
    }

    /// The property that the field on channel `at`, counted from 0 over the space, shows.
    /// `None` when no field of this light is on `at`.
    pub fn property_on(&self, at: u32) -> Option<Property> {
        self.feeds
            .iter()
            .find(|(field, _)| match field {
                Field::Byte(on) => *on == at,
                Field::Word(pair) => pair.coarse == at || pair.fine == at,
            })
            .and_then(|(_, feed)| feed.property())
    }

    /// What a play of `value` offers on each of its targets ([`Self::targets`]): `None`
    /// where it has nothing. On a light that no dimmer carries, first the intensity of
    /// `value` as it is, then each field with the colour whole: the Mixer scales the colour
    /// after the mix. Else on each field in channel order.
    pub fn words<'a>(&'a self, value: &'a Light) -> impl Iterator<Item = Option<u16>> + 'a {
        let (intensity, value) = match self.dimmerless {
            Some(_) => (
                Some(value.intensity),
                Light {
                    intensity: None,
                    ..*value
                },
            ),
            None => (None, self.dimming.light(value)),
        };
        intensity
            .into_iter()
            .chain(self.feeds.iter().map(move |(_, feed)| feed.word(&value)))
    }

    /// What a grab of `value` offers for `property` alone, on each of its targets
    /// ([`Self::targets`]): `None` on a field of another property. On a light that no dimmer
    /// carries, a grab of the intensity offers it as it is on the pair of the Mixer, as a
    /// play does ([`Self::words`]). `value` can hold more than `property`: a colour with
    /// the intensity of the same source, which scales it where no dimmer carries the light
    /// (A 19).
    pub fn words_of<'a>(
        &'a self,
        property: Property,
        value: &'a Light,
    ) -> impl Iterator<Item = Option<u16>> + 'a {
        let intensity = self
            .dimmerless
            .map(|_| value.intensity.filter(|_| property == Property::Intensity));
        let value = self.dimming.light(value);
        intensity
            .into_iter()
            .chain(self.feeds.iter().map(move |(_, feed)| {
                (feed.property() == Some(property))
                    .then(|| feed.word(&value))
                    .flatten()
            }))
    }

    /// Where its words go, in their order ([`Self::words`]): on a light that no dimmer
    /// carries, first the pair of its intensity in the Mixer, then its fields.
    pub fn targets(&self) -> impl Iterator<Item = Field> + '_ {
        let intensity = self.intensity().map(Field::Word);
        intensity.into_iter().chain(self.fields())
    }

    /// The pair of its intensity in the Mixer, on a light that no dimmer carries.
    pub fn intensity(&self) -> Option<Pair> {
        self.dimmerless.map(Pair::intensity)
    }

    /// The colour fields that the intensity of a light that no dimmer carries scales after
    /// the mix, with the dimmer curve and the maximum intensity of its fixture.
    pub fn scaled(&self) -> impl Iterator<Item = Dimmed> + '_ {
        let light = self.dimmerless;
        self.feeds.iter().filter_map(move |(at, feed)| match feed {
            Feed::Takes(take) if take.scale == Scale::ByIntensity => Some(Dimmed {
                light: light?,
                colour: *at,
                curve: self.dimming.curve,
                maximum: self.dimming.maximum,
            }),
            Feed::Takes(_) | Feed::Picks(_) => None,
        })
    }

    /// The fields that carry its brightness: its dimmers.
    pub fn dimmers(&self) -> impl Iterator<Item = Field> + '_ {
        self.feeds.iter().filter_map(|(at, feed)| match feed {
            Feed::Takes(take) if take.of == Part::Intensity => Some(*at),
            Feed::Takes(_) | Feed::Picks(_) => None,
        })
    }

    /// The fields that take a part of the value, with how each takes it.
    pub(crate) fn takes(&self) -> impl Iterator<Item = (Field, Take)> + '_ {
        self.feeds.iter().filter_map(|(at, feed)| match feed {
            Feed::Takes(take) => Some((*at, *take)),
            Feed::Picks(_) => None,
        })
    }

    /// What `value` offers: a word on each field it has one for, in channel order.
    pub fn offers<'a>(&'a self, value: &'a Light) -> impl Iterator<Item = (Field, u16)> + 'a {
        let value = self.dimming.light(value);
        self.feeds
            .iter()
            .filter_map(move |(at, feed)| feed.word(&value).map(|word| (*at, word)))
    }

    /// These fields on a light of a fixture with `options`: they take the brightness of a
    /// value through its dimmer curve, times its maximum intensity.
    #[must_use]
    pub(crate) fn dimmed(self, options: &FixtureOptions) -> Self {
        Self {
            dimming: Dimming::of(options),
            ..self
        }
    }

    /// The fields of light `light` (an index), in channel order, from each of its coarse
    /// channels: the lowering's field there and the writers `compile` binds to it. A wheel
    /// picks on its coarse byte alone, as its writer does. No dimmer carries the light when
    /// its intensity scales one of its fields.
    pub(crate) fn of<'a>(light: u16, bound: impl Iterator<Item = (Field, &'a [Writer])>) -> Self {
        let mut fields = Self {
            feeds: bound
                .filter_map(|(at, writers)| {
                    let (at, feed) = match writers.split_first()? {
                        (Writer::Picks { .. }, slots) => {
                            let coarse = match at {
                                Field::Byte(at) => at,
                                Field::Word(pair) => pair.coarse,
                            };
                            (Field::Byte(coarse), Feed::Picks(slots.to_vec()))
                        }
                        (Writer::Takes { take, .. }, _) => (at, Feed::Takes(*take)),
                        (
                            Writer::Fixed { .. }
                            | Writer::ColourSlot { .. }
                            | Writer::GoboSlot { .. },
                            _,
                        ) => return None,
                    };
                    Some((at, feed))
                })
                .collect(),
            dimming: Dimming::default(),
            dimmerless: None,
        };
        let scaled = fields
            .feeds
            .iter()
            .any(|(_, feed)| matches!(feed, Feed::Takes(take) if take.scale == Scale::ByIntensity));
        fields.dimmerless = scaled.then_some(light);
        fields
    }
}

impl Dimming {
    fn of(options: &FixtureOptions) -> Self {
        Self {
            curve: options.dimmer_curve,
            maximum: options.maximum_intensity,
        }
    }

    /// `value` with its brightness through the curve, times the maximum, rounded to the
    /// nearest: Square law gives the square, so 50% gives 25%.
    fn light(self, value: &Light) -> Light {
        Light {
            intensity: value
                .intensity
                .map(|intensity| engine_core::dimmed(intensity, self.curve, self.maximum)),
            ..*value
        }
    }
}

impl Default for Dimming {
    /// The options of a new fixture: Linear and 100%, the brightness unchanged.
    fn default() -> Self {
        Self::of(&FixtureOptions::default())
    }
}

impl Feed {
    /// The property of a light that it shows.
    fn property(&self) -> Option<Property> {
        match self {
            Self::Takes(take) => Some(take.of.property()),
            Self::Picks(slots) => slots.first().and_then(Writer::picks),
        }
    }

    /// The word `value` offers here. `None` when it has nothing for it.
    fn word(&self, value: &Light) -> Option<u16> {
        match self {
            Self::Takes(take) => {
                let take = match value.intensity {
                    Some(_) => *take,
                    None => Take {
                        scale: Scale::Whole,
                        ..*take
                    },
                };
                take.value(value)
            }
            Self::Picks(slots) => pick(slots, value).map(|byte| u16::from(byte) << 8),
        }
    }
}
