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

use crate::writer::{Less, Part, Scale, Sense, Take, Writer, pick, times};
use alloc::vec::Vec;
use engine_core::{
    Dimmed, DimmerCurve, Field, FixtureOptions, FxWhite, Light, Pair, Position, Property, Rgb,
    Wheel,
};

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

/// A field of a light that shows the joined layers of a cue (FX-LAYERS).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LayerField {
    /// Its place in the targets of the light ([`LightFields::targets`]).
    pub place: usize,
    pub shows: Shows,
}

/// What the field takes from the layers.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shows {
    Colour(ColourTake),
    Intensity(IntensityTake),
}

/// How a field takes a part of a colour.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ColourTake(Take);

impl ColourTake {
    /// The word for `colour`, whole. On a light with a white of its own `white` says how the colour
    /// uses it.
    pub fn word(&self, colour: Rgb, white: FxWhite) -> u16 {
        let Self(take) = self;
        let Rgb { red, green, blue } = colour;
        let [red, green, blue, shared] = white.of([red, green, blue]);
        take.laid(match take.of {
            Part::Red => red,
            Part::Green => green,
            Part::Blue => blue,
            Part::Shared => shared,
            Part::Intensity | Part::Pan | Part::Tilt | Part::Zoom => 0,
        })
    }
}

/// How a dimmer takes an intensity. `None` for the intensity in the Mixer of a light that no dimmer
/// carries, which has it as it is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct IntensityTake(Option<(Take, Dimming)>);

impl IntensityTake {
    /// The word for `intensity`.
    pub fn word(&self, intensity: u16) -> u16 {
        let Self(dimmer) = self;
        dimmer.map_or(intensity, |(take, dimming)| {
            take.laid(dimming.intensity(intensity))
        })
    }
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

    /// The channels of its fields, counted from 0 over the space, each with the property that
    /// its field shows.
    pub(crate) fn properties(&self) -> impl Iterator<Item = (u32, Property)> + '_ {
        self.feeds.iter().flat_map(|(field, feed)| {
            let (first, fine) = match *field {
                Field::Byte(at) => (at, None),
                Field::Word(pair) => (pair.coarse, Some(pair.fine)),
            };
            let channels = [Some(first), fine].into_iter().flatten();
            channels.filter_map(|at| Some((at, feed.property()?)))
        })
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

    /// The channel of the Mixer that has `property`: the coarse one of its first field, or the
    /// place of the intensity of a light that no dimmer carries.
    pub(crate) fn channel_of(&self, property: Property) -> Option<u32> {
        let intensity = self.intensity().filter(|_| property == Property::Intensity);
        let field = || (self.feeds.iter()).find(|(_, feed)| feed.property() == Some(property));
        match intensity.map(Field::Word).or_else(|| Some(field()?.0))? {
            Field::Byte(at) => Some(at),
            Field::Word(pair) => Some(pair.coarse),
        }
    }

    /// Whether it shows `property`: on a field, or as the intensity of a light that no dimmer
    /// carries.
    pub(crate) fn shows(&self, property: Property) -> bool {
        let of = Some(property);
        self.feeds.iter().any(|(_, feed)| feed.property() == of)
            || (property == Property::Intensity && self.dimmerless.is_some())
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

    /// [`Self::words`] on a light on which a script paints: a colour wheel shows white, so the light
    /// has the colours of the picture.
    pub(crate) fn words_below_paint(&self, value: &Light) -> Vec<Option<u16>> {
        let white = Light {
            colour: Some(Rgb::WHITE),
            ..*value
        };
        let wheels = (self.dimmerless.iter().map(|_| false))
            .chain((self.feeds.iter()).map(|(_, feed)| matches!(feed, Feed::Picks(_))));
        (self.words(value).zip(self.words(&white)).zip(wheels))
            .map(|((word, white), wheel)| if wheel { white } else { word })
            .collect()
    }

    /// Whether it mixes its colour from red, green and blue.
    pub(crate) fn mixes_colour(&self) -> bool {
        let has = |of: Part| self.takes().any(|(_, take)| take.of == of);
        has(Part::Red) && has(Part::Green) && has(Part::Blue)
    }

    /// Whether a channel takes a part of a colour: not a colour wheel, and not amber or UV.
    pub(crate) fn takes_colour(&self) -> bool {
        (self.takes()).any(|(_, take)| take.of.property() == Property::Colour)
    }

    /// Whether it has a white of its own for the part that red, green and blue have together.
    pub(crate) fn has_white(&self) -> bool {
        self.takes().any(|(_, take)| take.of == Part::Shared)
    }

    /// How a colour of a cue uses the white of the light.
    pub(crate) fn white_of_a_cue(&self) -> FxWhite {
        let less = self.takes().any(|(_, take)| take.less == Less::Shared);
        match (self.has_white(), less) {
            (false, _) => FxWhite::Rgb,
            (true, true) => FxWhite::Rgbw,
            // cyan, magenta and yellow keep the part that the white has
            (true, false) => FxWhite::RgbwBrighter,
        }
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

    /// Each field that takes a part of a value: its place in the targets ([`Self::targets`]), the
    /// field, and how it takes the part.
    pub(crate) fn travels(&self) -> impl Iterator<Item = (usize, Field, Take)> + '_ {
        let first = usize::from(self.dimmerless.is_some());
        (first..)
            .zip(&self.feeds)
            .filter_map(|(place, (at, feed))| match feed {
                Feed::Takes(take) => Some((place, *at, *take)),
                Feed::Picks(_) => None,
            })
    }

    /// Each field that shows a part of a colour or the intensity, and how it takes this part.
    pub(crate) fn layered(&self) -> impl Iterator<Item = (Field, LayerField)> + '_ {
        let own = self.intensity().map(|pair| {
            let shows = Shows::Intensity(IntensityTake(None));
            (Field::Word(pair), LayerField { place: 0, shows })
        });
        let fields = self.travels().filter_map(|(place, at, take)| {
            let shows = match take.of.property() {
                Property::Colour => Shows::Colour(ColourTake(take)),
                Property::Intensity if self.dimmerless.is_none() => {
                    Shows::Intensity(IntensityTake(Some((take, self.dimming))))
                }
                Property::Intensity | Property::Position | Property::Zoom | Property::Gobo(_) => {
                    return None;
                }
            };
            Some((at, LayerField { place, shows }))
        });
        own.into_iter().chain(fields)
    }

    /// What `value` offers: a word on each field it has one for, in channel order.
    pub fn offers<'a>(&'a self, value: &'a Light) -> impl Iterator<Item = (Field, u16)> + 'a {
        let value = self.dimming.light(value);
        self.feeds
            .iter()
            .filter_map(move |(at, feed)| feed.word(&value).map(|word| (*at, word)))
    }

    /// The value that the light shows when each of its fields holds the word that `word`
    /// gives, a byte on a field of one channel, as the Mixer holds them before the Grand
    /// Master, the group masters and Blackout (A 126): the value that offers these words
    /// ([`Self::offers`]). Each part is the amount whose word on its field is nearest
    /// ([`amount`]). A wheel gives the colour or the gobo of the slot that it shows. On a
    /// light that no dimmer carries, `intensity` is its intensity in the Mixer, `None` when no
    /// source offered one, and it scales the colour (A 19). A part of a colour with no field
    /// of its own is the shared part, a part of a position with no field is 0.
    pub fn shown(&self, word: impl Fn(Field) -> u16, intensity: Option<u16>) -> Light {
        let take = |of: Part| {
            self.feeds.iter().find_map(|(at, feed)| match feed {
                Feed::Takes(take) if take.of == of => Some((*at, *take)),
                Feed::Takes(_) | Feed::Picks(_) => None,
            })
        };
        let intensity = match self.dimmerless {
            Some(_) => intensity,
            None => take(Part::Intensity).map(|(at, take)| {
                let part = amount(at, word(at), take.sense, |part| {
                    take.laid(self.dimming.intensity(part))
                });
                match take.scale {
                    // an open shutter is at 100%, and not at the least intensity that opens it
                    Scale::Opens if part > 0 => u16::MAX,
                    Scale::Opens | Scale::Whole | Scale::ByIntensity => part,
                }
            }),
        };
        // a colour that the intensity of the light scales, as `Take::value` scales it
        let by = intensity.map(|part| self.dimming.intensity(part));
        let part = |of: Part| {
            take(of).map(|(at, take)| {
                let scaled = |part| match (take.scale, by) {
                    (Scale::ByIntensity, Some(by)) => times(part, by),
                    (Scale::ByIntensity, None) | (Scale::Whole | Scale::Opens, Some(_) | None) => {
                        part
                    }
                };
                (
                    amount(at, word(at), take.sense, |part| take.laid(scaled(part))),
                    take.less,
                )
            })
        };
        let shared = part(Part::Shared).map_or(0, |(shared, _)| shared);
        let mixed = |of: Part| {
            part(of).map_or(shared, |(part, less)| match less {
                Less::Shared => part.saturating_add(shared),
                Less::Nothing => part,
            })
        };
        let colour = if [Part::Red, Part::Green, Part::Blue, Part::Shared]
            .into_iter()
            .any(|of| take(of).is_some())
        {
            Some(Rgb {
                red: mixed(Part::Red),
                green: mixed(Part::Green),
                blue: mixed(Part::Blue),
            })
        } else {
            self.slots(&word).find_map(|slot| match *slot {
                Writer::ColourSlot { colour, .. } => Some(colour),
                Writer::Fixed { .. }
                | Writer::Takes { .. }
                | Writer::Picks { .. }
                | Writer::GoboSlot { .. } => None,
            })
        };
        let (pan, tilt) = (part(Part::Pan), part(Part::Tilt));
        let mut gobos = [None; Wheel::COUNT];
        for slot in self.slots(&word) {
            if let Writer::GoboSlot { gobo, .. } = *slot
                && let Some(held) = gobos.get_mut(gobo.wheel.index())
            {
                *held = Some(gobo.slot);
            }
        }
        Light {
            intensity,
            colour,
            position: (pan.is_some() || tilt.is_some()).then(|| Position {
                pan: pan.map_or(0, |(pan, _)| pan),
                tilt: tilt.map_or(0, |(tilt, _)| tilt),
            }),
            zoom: part(Part::Zoom).map(|(zoom, _)| zoom),
            gobos,
        }
    }

    /// The slot that each wheel shows: the slot whose byte its channel holds in `word`.
    fn slots<'a>(&'a self, word: &'a impl Fn(Field) -> u16) -> impl Iterator<Item = &'a Writer> {
        self.feeds.iter().filter_map(|(at, feed)| match feed {
            Feed::Picks(slots) => slots.iter().find(|slot| match **slot {
                Writer::ColourSlot { value, .. } | Writer::GoboSlot { value, .. } => {
                    u16::from(value) == word(*at)
                }
                Writer::Fixed { .. } | Writer::Takes { .. } | Writer::Picks { .. } => false,
            }),
            Feed::Takes(_) => None,
        })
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
            intensity: value.intensity.map(|intensity| self.intensity(intensity)),
            ..*value
        }
    }

    /// `intensity` through the curve, times the maximum.
    fn intensity(self, intensity: u16) -> u16 {
        engine_core::dimmed(intensity, self.curve, self.maximum)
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

/// The amount, 0 to full, that `laid` turns into the word `held` on the field `at` (A 126).
/// `laid` rises with the amount, or falls with [`Sense::Falling`]. On a field of one
/// channel `held` is the byte: the amount gives a word with that high byte, the one nearest
/// to the word of two such bytes, so 255 gives full. Where no amount gives it, the amount
/// with the nearest word.
fn amount(at: Field, held: u16, sense: Sense, laid: impl Fn(u16) -> u16) -> u16 {
    let byte = match at {
        Field::Byte(_) => u8::try_from(held).ok(),
        Field::Word(_) => None,
    };
    let rising = |word: u16| match sense {
        Sense::Rising => word,
        Sense::Falling => u16::MAX - word,
    };
    let target = rising(byte.map_or(held, |byte| u16::from_be_bytes([byte, byte])));
    let key = |amount: u16| rising(laid(amount));
    // the first amount whose word reaches the target
    let (mut low, mut high) = (0_u32, 1_u32 << 16);
    while low < high {
        let middle = low + (high - low) / 2;
        if u16::try_from(middle).is_ok_and(|amount| key(amount) >= target) {
            high = middle;
        } else {
            low = middle + 1;
        }
    }
    let shows = |amount: u16| {
        let [high, _] = laid(amount).to_be_bytes();
        byte.is_none_or(|byte| byte == high)
    };
    [Some(low), low.checked_sub(1)]
        .into_iter()
        .flatten()
        .filter_map(|amount| u16::try_from(amount).ok())
        .min_by_key(|&amount| (!shows(amount), key(amount).abs_diff(target)))
        .unwrap_or(0)
}
