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

use crate::controls::{ControlTake, PartRest};
use crate::table::Shown;
use crate::writer::{Less, Part, Scale, Sense, Take, Writer, pick, times};
use alloc::vec::Vec;
use core::num::NonZeroU8;
use engine_core::{
    Control, Controls, Dimmed, DimmerCurve, Field, FixtureOptions, FxWhite, Light, Pair, Position,
    Property, Rgb, Setting, Wheel, White,
};
use show::Of;

/// One light's fields in channel order, what a value of the light offers on each, and how
/// the options of its fixture change the brightness of the value.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LightFields {
    feeds: Vec<(Field, Feed)>,
    dimming: Dimming,
    /// The light, an index, when no dimmer carries it: the Mixer holds its intensity.
    dimmerless: Option<u32>,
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
    /// The brightness of the joined colours, as the intensity.
    Dimmer(IntensityTake),
    /// The same, as the amount of a control.
    Amount(AmountTake),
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
            Part::Intensity | Part::Pan | Part::Tilt => 0,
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

/// How the field of a control takes an amount: from `low` to `high`, and `off` with none.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct AmountTake {
    off: u16,
    low: u16,
    high: u16,
    /// Its values do not fade into each other between off and an amount, as those of a shutter.
    pub jumps: bool,
}

impl AmountTake {
    /// A control that jumps is off below this amount, 5 %.
    const LEAST: u16 = u16::MAX / 20;

    fn of(take: &ControlTake) -> Option<Self> {
        let flash = |amount: u8| {
            let step = NonZeroU8::MIN;
            take.word(Setting::In { step, amount }, None)
        };
        let jumps = take.moves.fixed;
        let word = |amount: u16| {
            if jumps {
                flash(if amount == 0 { 0 } else { u8::MAX })
            } else {
                take.word(Setting::Amount(amount.max(1)), None)
            }
        };
        Some(Self {
            off: take.word(Setting::Amount(0), None)?,
            low: word(0)?,
            high: word(u16::MAX)?,
            jumps,
        })
    }

    /// The word for `amount`.
    pub fn word(&self, amount: u16) -> u16 {
        if amount == 0 || (self.jumps && amount < Self::LEAST) {
            return self.off;
        }
        let (low, high) = (i64::from(self.low), i64::from(self.high));
        let word = low + (high - low) * i64::from(amount) / i64::from(u16::MAX);
        u16::try_from(word).unwrap_or(self.low)
    }
}

/// What a light shows on one field.
#[derive(Clone, Debug, PartialEq, Eq)]
enum Feed {
    /// A part of the value, taken as `Take` says, scaled only when the value has a
    /// brightness.
    Takes(Take),
    /// The value of a control, or its rest while the value has a colour and the control is a
    /// part of it (ALL-FADERS).
    Sets(ControlTake),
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

    /// The channels of its fields that a value of `property` changes, counted from 0 over the space. A
    /// colour also changes each part of it. With `moved`, only this part of the value is new.
    pub(crate) fn channels_of(
        &self,
        property: Property,
        moved: Option<Part>,
    ) -> impl Iterator<Item = u32> + '_ {
        let changes = move |feed: &Feed| {
            if let Some(moved) = moved {
                return feed.moves(moved);
            }
            feed.changes(property)
        };
        (self.feeds.iter())
            .filter(move |(_, feed)| changes(feed))
            .flat_map(|(at, _)| {
                let (first, fine) = match *at {
                    Field::Byte(at) => (at, None),
                    Field::Word(pair) => (pair.coarse, Some(pair.fine)),
                };
                [Some(first), fine].into_iter().flatten()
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

    /// Whether the field that shows `property` also shows the intensity: an LED that is the light.
    pub(crate) fn is_lit_by_intensity(&self, property: Property) -> bool {
        (self.feeds.iter())
            .any(|(_, feed)| feed.property() == Some(property) && feed.shows(Property::Intensity))
    }

    /// The channel of the Mixer that has `property`: the coarse one of its first field, or the
    /// place of the intensity of a light that no dimmer carries.
    pub(crate) fn channel_of(&self, property: Property) -> Option<u32> {
        let intensity = self.intensity().filter(|_| property == Property::Intensity);
        let field = || (self.feeds.iter()).find(|(_, feed)| feed.shows(property));
        match intensity.map(Field::Word).or_else(|| Some(field()?.0))? {
            Field::Byte(at) => Some(at),
            Field::Word(pair) => Some(pair.coarse),
        }
    }

    /// Whether it shows `property`: on a field, or as the intensity of a light that no dimmer
    /// carries.
    pub fn shows(&self, property: Property) -> bool {
        self.feeds.iter().any(|(_, feed)| feed.shows(property))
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
    pub fn mixes_colour(&self) -> bool {
        let has = |of: Part| self.takes().any(|(_, take)| take.of == of);
        has(Part::Red) && has(Part::Green) && has(Part::Blue)
    }

    /// Whether a channel takes a part of a colour: not a colour wheel, and not amber or UV.
    pub(crate) fn takes_colour(&self) -> bool {
        self.has_white() || (self.takes()).any(|(_, take)| take.of.property() == Property::Colour)
    }

    /// Whether it has a white of its own for the part that red, green and blue have together.
    pub(crate) fn has_white(&self) -> bool {
        (self.feeds.iter())
            .filter_map(|(_, feed)| feed.mixes())
            .any(|take| take.of == Part::Shared)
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
    /// (A 19). A colour also offers the rest of each control that is a part of it and that
    /// `value` does not have.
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
                let rest = match feed {
                    Feed::Sets(take) if !value.controls.has(take.control) => match take.rest {
                        Some(PartRest::Off | PartRest::Shared(_)) => property == Property::Colour,
                        Some(PartRest::Light(_)) => property == Property::Intensity,
                        None => false,
                    },
                    Feed::Sets(_) | Feed::Takes(_) | Feed::Picks(_) => false,
                };
                (rest || feed.property() == Some(property))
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

    /// How many of its fields show a control.
    pub(crate) fn controls_shown(&self) -> usize {
        (self.feeds.iter())
            .filter(|(_, feed)| matches!(feed, Feed::Sets(_)))
            .count()
    }

    /// Whether a value of `property`, or any value when `None`, changes each of its targets, in the
    /// order of [`Self::targets`].
    pub(crate) fn changed_by(&self, property: Option<Property>) -> impl Iterator<Item = bool> + '_ {
        let of_intensity = property.is_none_or(|property| property == Property::Intensity);
        let intensity = self.dimmerless.map(|_| of_intensity);
        let changes = move |feed: &Feed| property.is_none_or(|property| feed.changes(property));
        let fields = self.feeds.iter().map(move |(_, feed)| changes(feed));
        intensity.into_iter().chain(fields)
    }

    /// What each of its targets shows, in the order of [`Self::targets`].
    pub(crate) fn shown_on(&self) -> impl Iterator<Item = Shown> + '_ {
        let intensity = self.dimmerless.map(|_| Shown::Part(Part::Intensity));
        let fields = self.feeds.iter().map(|(_, feed)| match feed {
            Feed::Takes(take) => Shown::Part(take.of),
            Feed::Sets(take) => Shown::Control(take.control),
            Feed::Picks(_) => Shown::Wheel,
        });
        intensity.into_iter().chain(fields)
    }

    /// Whether 2 or more LEDs are the light, each with a control: the brightest one shows the
    /// intensity.
    fn has_a_balance(&self) -> bool {
        self.controls().any(|(_, take)| take.is_the_light())
    }

    /// The pair of its intensity in the Mixer, on a light that no dimmer carries.
    pub fn intensity(&self) -> Option<Pair> {
        self.dimmerless.map(Pair::intensity)
    }

    /// The colour fields that the intensity of a light that no dimmer carries scales after
    /// the mix, with the dimmer curve and the maximum intensity of its fixture.
    pub fn scaled(&self) -> impl Iterator<Item = Dimmed> + '_ {
        let light = self.dimmerless;
        (self.feeds.iter())
            .filter(|(_, feed)| feed.scaled())
            .filter_map(move |(at, _)| {
                Some(Dimmed {
                    light: light?,
                    colour: *at,
                    curve: self.dimming.curve,
                    maximum: self.dimming.maximum,
                })
            })
    }

    /// The fields that carry its brightness: its dimmers.
    pub fn dimmers(&self) -> impl Iterator<Item = Field> + '_ {
        self.feeds.iter().filter_map(|(at, feed)| match feed {
            Feed::Takes(take) if take.of == Part::Intensity => Some(*at),
            Feed::Sets(take) if take.is_the_light() => Some(*at),
            Feed::Takes(_) | Feed::Sets(_) | Feed::Picks(_) => None,
        })
    }

    /// The fields that take a part of the value, with how each takes it.
    pub(crate) fn takes(&self) -> impl Iterator<Item = (Field, Take)> + '_ {
        self.feeds.iter().filter_map(|(at, feed)| match feed {
            Feed::Takes(take) => Some((*at, *take)),
            Feed::Sets(_) | Feed::Picks(_) => None,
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
                Feed::Sets(_) | Feed::Picks(_) => None,
            })
    }

    /// Each field that shows a part of a colour or the intensity on a light with `controls`, and how
    /// it takes this part. A white LED with a value of its own shows this value.
    pub(crate) fn layered(
        &self,
        controls: Controls,
    ) -> impl Iterator<Item = (Field, LayerField)> + '_ {
        let own = self.intensity().map(|pair| {
            let shows = Shows::Intensity(IntensityTake(None));
            (Field::Word(pair), LayerField { place: 0, shows })
        });
        let first = usize::from(self.dimmerless.is_some());
        let mixes = (first..).zip(&self.feeds);
        let mixes = mixes.filter_map(move |(place, (at, feed))| match feed {
            Feed::Sets(take) if controls.has(take.control) => None,
            Feed::Takes(_) | Feed::Sets(_) | Feed::Picks(_) => Some((place, *at, feed.mixes()?)),
        });
        let fields = mixes.filter_map(|(place, at, take)| {
            let shows = match take.of.property() {
                Property::Colour => Shows::Colour(ColourTake(take)),
                Property::Intensity if self.dimmerless.is_none() => {
                    Shows::Intensity(IntensityTake(Some((take, self.dimming))))
                }
                Property::Intensity
                | Property::Position
                | Property::Gobo(_)
                | Property::Control(_) => return None,
            };
            Some((at, LayerField { place, shows }))
        });
        own.into_iter().chain(fields)
    }

    /// Each field that an FX with `drives` sets, and how it takes the picture. A control with a name in
    /// `drives` takes no part of the colour.
    pub(crate) fn driven<'a>(
        &'a self,
        drives: &'a [Of],
    ) -> impl Iterator<Item = (Field, LayerField)> + 'a {
        let own = self.intensity().filter(|_| drives.contains(&Of::Intensity));
        let own = own.map(|pair| {
            let shows = Shows::Dimmer(IntensityTake(None));
            (Field::Word(pair), LayerField { place: 0, shows })
        });
        let first = usize::from(self.dimmerless.is_some());
        let fields = (first..).zip(&self.feeds);
        let fields = fields.filter_map(move |(place, (at, feed))| {
            if let Feed::Sets(take) = feed
                && drives.contains(&Of::Control(take.control))
            {
                let shows = Shows::Amount(AmountTake::of(take)?);
                return Some((*at, LayerField { place, shows }));
            }
            let take = feed.mixes()?;
            let shows = match take.of.property() {
                Property::Colour if drives.contains(&Of::Colour) => Shows::Colour(ColourTake(take)),
                Property::Intensity
                    if self.dimmerless.is_none() && drives.contains(&Of::Intensity) =>
                {
                    Shows::Dimmer(IntensityTake(Some((take, self.dimming))))
                }
                Property::Colour
                | Property::Intensity
                | Property::Position
                | Property::Gobo(_)
                | Property::Control(_) => return None,
            };
            Some((*at, LayerField { place, shows }))
        });
        own.into_iter().chain(fields)
    }

    /// Whether `control` is an LED that is a part of its colour.
    pub(crate) fn is_a_colour(&self, control: Control) -> bool {
        (self.controls())
            .any(|(_, take)| take.control == control && take.rest.is_some() && !take.is_the_light())
    }

    /// Whether `at` has a control that sets a colour beside the parts of it.
    fn is_a_colour_on(&self, at: Field) -> bool {
        self.controls()
            .any(|(field, take)| field == at && self.is_a_colour(take.control))
    }

    /// Whether the range 1 of its shutter flashes.
    pub(crate) fn has_shutter(&self, shutter: Control) -> bool {
        self.controls()
            .any(|(_, take)| take.control == shutter && take.moves.fixed)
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
    /// A control whose step or whose 0% has another byte gives nothing, as a wheel between 2 slots.
    /// Beside a white with a value of its own, the colour has only the white that leaves red, green
    /// and blue as they are: red at full beside white stays red.
    pub fn shown(&self, word: impl Fn(Field) -> u16, intensity: Option<u16>) -> Light {
        let mut light = self.seen(&word, intensity);
        for (at, take) in self.controls() {
            let setting = light.controls.get(take.control);
            if setting.is_some_and(|setting| !take.gives(setting, at, word(at))) {
                light.controls.set(take.control, None);
            }
        }
        let own_white = self.controls().any(|(_, take)| {
            matches!(take.rest, Some(PartRest::Shared(_))) && light.controls.has(take.control)
        });
        if own_white && let Some(colour) = self.mixed(&word, light.intensity, true) {
            light.colour = Some(colour);
        }
        light
    }

    /// How it takes `of`, and on which field.
    pub(crate) fn take(&self, of: Part) -> Option<(Field, Take)> {
        let mut feeds = self.feeds.iter();
        feeds.find_map(|(at, feed)| Some((*at, feed.mixes().filter(|take| take.of == of)?)))
    }

    /// The amount of `of` that its field shows, on a light with the intensity `intensity`.
    fn part(
        &self,
        of: Part,
        word: impl Fn(Field) -> u16,
        intensity: Option<u16>,
    ) -> Option<(u16, Less)> {
        // a colour that the intensity of the light scales, as `Take::value` scales it
        let by = intensity.map(|part| self.dimming.intensity(part));
        self.take(of).map(|(at, take)| {
            let scaled = |part| match (take.scale, by) {
                (Scale::ByIntensity, Some(by)) => times(part, by),
                (Scale::ByIntensity, None) | (Scale::Whole | Scale::Opens, Some(_) | None) => part,
            };
            (
                amount(at, word(at), take.sense, |part| take.laid(scaled(part))),
                take.less,
            )
        })
    }

    /// The colour that red, green, blue and white mix, `None` with none of them. With `own_white` it
    /// has only as much of the white as fits beside the brightest one that gives a part to it.
    fn mixed(
        &self,
        word: impl Fn(Field) -> u16,
        intensity: Option<u16>,
        own_white: bool,
    ) -> Option<Rgb> {
        let [red, green, blue, white] = [Part::Red, Part::Green, Part::Blue, Part::Shared]
            .map(|of| self.part(of, &word, intensity));
        red.or(green).or(blue).or(white)?;
        let room = [red, green, blue].into_iter().flatten();
        let room = room.filter(|(_, less)| own_white && *less == Less::Shared);
        let room = room.map(|(part, _)| u16::MAX - part).min();
        let shared = white.map_or(0, |(white, _)| white);
        let shared = shared.min(room.unwrap_or(u16::MAX));
        let mixed = |part: Option<(u16, Less)>| {
            part.map_or(shared, |(part, less)| match less {
                Less::Shared => part.saturating_add(shared),
                Less::Nothing => part,
            })
        };
        Some(Rgb {
            red: mixed(red),
            green: mixed(green),
            blue: mixed(blue),
        })
    }

    /// [`Self::shown`] for an eye: each byte of the values of a step is this step.
    pub fn seen(&self, word: impl Fn(Field) -> u16, intensity: Option<u16>) -> Light {
        self.seen_of(None, word, intensity)
    }

    /// [`Self::seen`] with only the value of `only`, and with the intensity. `None` for each value.
    pub fn seen_of(
        &self,
        only: Option<Property>,
        word: impl Fn(Field) -> u16,
        intensity: Option<u16>,
    ) -> Light {
        let wants = |property| only.is_none_or(|only| only == property);
        let intensity = match self.dimmerless {
            Some(_) => intensity,
            None if self.has_a_balance() => (self.dimmers())
                .map(|at| {
                    let laid = |part| self.dimming.intensity(part);
                    amount(at, word(at), Sense::Rising, laid)
                })
                .max(),
            None => self.take(Part::Intensity).map(|(at, take)| {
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
        let by = intensity.map(|part| self.dimming.intensity(part));
        let colour = || {
            self.mixed(&word, intensity, false).or_else(|| {
                let wheels = self.slots(&word).filter_map(|slot| match *slot {
                    Writer::ColourSlot { colour, .. } => Some(colour),
                    Writer::Fixed { .. }
                    | Writer::Takes { .. }
                    | Writer::Picks { .. }
                    | Writer::GoboSlot { .. } => None,
                });
                // the light goes through each colour wheel, and an open one takes nothing away
                wheels.reduce(|first, next| Rgb {
                    red: first.red.min(next.red),
                    green: first.green.min(next.green),
                    blue: first.blue.min(next.blue),
                })
            })
        };
        let colour = wants(Property::Colour).then(colour).flatten();
        let mut controls = Controls::NONE;
        for (at, feed) in &self.feeds {
            if let Feed::Sets(take) = feed
                && wants(Property::Control(take.control))
            {
                let by = by.filter(|_| take.scaled || take.is_the_light());
                controls.set(take.control, take.setting(*at, word(*at), by));
            }
        }
        let axis = |of| self.part(of, &word, intensity);
        let axis = |of| wants(Property::Position).then(|| axis(of)).flatten();
        let [pan, tilt] = [Part::Pan, Part::Tilt].map(axis);
        let mut gobos = [None; Wheel::COUNT];
        for slot in self.slots(&word).filter(|_| only.is_none()) {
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
            gobos,
            controls,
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
            Feed::Takes(_) | Feed::Sets(_) => None,
        })
    }

    /// These fields on a light of a fixture with `options`: they take the brightness of a
    /// value through its dimmer curve, times its maximum intensity, and Off of a control goes to the
    /// home value.
    #[must_use]
    pub(crate) fn dimmed(self, options: &FixtureOptions) -> Self {
        let at_home = |(at, feed)| match feed {
            Feed::Sets(take) => (at, Feed::Sets(take.at_home(options))),
            Feed::Takes(_) | Feed::Picks(_) => (at, feed),
        };
        Self {
            dimming: Dimming::of(options),
            feeds: self.feeds.into_iter().map(at_home).collect(),
            ..self
        }
    }

    /// Each field that a control sets, and how it takes the value.
    pub(crate) fn controls(&self) -> impl Iterator<Item = (Field, &ControlTake)> {
        self.feeds.iter().filter_map(|(at, feed)| match feed {
            Feed::Sets(take) => Some((*at, take)),
            Feed::Takes(_) | Feed::Picks(_) => None,
        })
    }

    /// The field of the gobo wheel `wheel`, and the number and the byte of each slot.
    pub(crate) fn wheel(&self, wheel: Wheel) -> Option<(Field, impl Iterator<Item = (u8, u8)>)> {
        self.feeds.iter().find_map(|(at, feed)| {
            let Feed::Picks(slots) = feed else {
                return None;
            };
            let own = feed.property() == Some(Property::Gobo(wheel));
            let slots = slots.iter().filter_map(|slot| match *slot {
                Writer::GoboSlot { gobo, value } => Some((gobo.slot, value)),
                Writer::Fixed { .. }
                | Writer::Takes { .. }
                | Writer::Picks { .. }
                | Writer::ColourSlot { .. } => None,
            });
            own.then_some((*at, slots))
        })
    }

    /// The fields of light `light` (an index), in channel order, from each of its coarse
    /// channels: the lowering's field there, and the writers and the control that `compile` binds to
    /// it. A wheel
    /// picks on its coarse byte alone, as its writer does. No dimmer carries the light when
    /// its intensity scales one of its fields.
    pub(crate) fn of<'a>(
        light: u32,
        bound: impl Iterator<Item = (Field, &'a [Writer], Option<ControlTake>)>,
    ) -> Self {
        let mut fields = Self {
            feeds: bound
                .filter_map(|(at, writers, control)| {
                    if let Some(mut take) = control {
                        if let (Some(rest @ PartRest::Off), Some(Writer::Takes { take: own, .. })) =
                            (&mut take.rest, writers.first())
                        {
                            *rest = PartRest::Shared(*own);
                        }
                        return Some((at, Feed::Sets(take)));
                    }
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
        let scaled = fields.feeds.iter().any(|(_, feed)| feed.scaled());
        fields.dimmerless = scaled.then_some(light);
        // on a light with no colour, a part of the colour keeps the rest of its channel
        let coloured = fields.shows(Property::Colour);
        for (_, feed) in &mut fields.feeds {
            if let Feed::Sets(take) = feed {
                take.rest = take.rest.filter(|_| coloured || take.is_the_light());
            }
        }
        fields
    }
}

/// The colour channels of the lights of 1 fixture, where `first` is the index of its first light, by each intensity
/// that a light shows, its own or that of a light with no colour beside it, as a dimmer that the heads share. The
/// heads of 1 dimmer are 1 entry, so a colour on 1 of them leaves the others dark. A light that is black without a
/// colour has the word of white on its channels; one that is white at rest, as with CMY, has no word. None where a
/// light of the fixture is white by itself, as a colour wheel is at rest.
pub(crate) fn whites(first: u32, lights: &[LightFields]) -> Vec<White> {
    type Colours = Vec<(Field, Option<u16>)>;
    let at_rest = |light: &LightFields| light.seen(|_| 0, Some(u16::MAX)).colour;
    let by_itself = |light: &LightFields| {
        !light.mixes_colour() && at_rest(light).is_some_and(|colour| colour != Rgb::BLACK)
    };
    if lights.iter().any(by_itself) {
        return Vec::new();
    }
    let white = Light {
        colour: Some(Rgb::WHITE),
        ..Light::default()
    };
    let mut whites: Vec<(Field, Colours)> = Vec::new();
    for (at, light) in (first..).zip(lights) {
        let Some(rest) = at_rest(light) else {
            continue;
        };
        let words = light.words_of(Property::Colour, &white);
        let colours: Colours = (light.targets().zip(words))
            .filter(|(field, word)| word.is_some() || light.is_a_colour_on(*field))
            .map(|(field, word)| (field, word.filter(|_| rest == Rgb::BLACK)))
            .collect();
        let shares = |other: &LightFields| {
            other.shows(Property::Intensity) && !other.shows(Property::Colour)
        };
        let own = light.shows(Property::Intensity);
        let beside = (first..)
            .zip(lights)
            .filter(|(of, other)| if own { *of == at } else { shares(other) });
        for (_, other) in beside {
            let mixer = other.intensity().map(Field::Word);
            for intensity in mixer.into_iter().chain(other.dimmers()) {
                match whites.iter_mut().find(|(of, _)| *of == intensity) {
                    Some((_, all)) => all.extend_from_slice(&colours),
                    None => whites.push((intensity, colours.clone())),
                }
            }
        }
    }
    let white = |(intensity, colours): (_, Colours)| White {
        intensity,
        colours: colours.into(),
    };
    whites.into_iter().map(white).collect()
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
            Self::Sets(take) => Some(Property::Control(take.control)),
            Self::Picks(slots) => slots.first().and_then(Writer::picks),
        }
    }

    /// Whether a value of `property` changes it: its own property, the colour of a white LED, and the
    /// intensity of an LED that is the light.
    fn shows(&self, property: Property) -> bool {
        let takes = self.mixes().map(|take| take.of.property());
        [self.property(), takes].contains(&Some(property))
    }

    /// Whether a value of `property` changes it: what it shows, and for a colour also a part that has
    /// only the rest Off.
    fn changes(&self, property: Property) -> bool {
        let part = matches!(self, Self::Sets(take) if take.rest == Some(PartRest::Off));
        self.shows(property) || part && property == Property::Colour
    }

    /// Whether a move of `part` alone changes it. A wheel shows the whole value.
    fn moves(&self, part: Part) -> bool {
        match self {
            Self::Takes(_) | Self::Sets(_) => self.mixes().is_some_and(|take| take.of == part),
            Self::Picks(_) => self.property() == Some(part.property()),
        }
    }

    /// How it takes a part of a value while no control sets it.
    fn mixes(&self) -> Option<Take> {
        match self {
            Self::Takes(take) => Some(*take),
            Self::Sets(ControlTake {
                rest: Some(PartRest::Shared(take) | PartRest::Light(take)),
                ..
            }) => Some(*take),
            Self::Sets(_) | Self::Picks(_) => None,
        }
    }

    /// Whether the intensity of the light scales it: no dimmer carries the light.
    fn scaled(&self) -> bool {
        match self {
            Self::Takes(take) => take.scale == Scale::ByIntensity,
            Self::Sets(take) => take.scaled,
            Self::Picks(_) => false,
        }
    }

    /// The word `value` offers here. `None` when it has nothing for it.
    fn word(&self, value: &Light) -> Option<u16> {
        let part = |take: Take| {
            let scale = value.intensity.map_or(Scale::Whole, |_| take.scale);
            Take { scale, ..take }.value(value)
        };
        match self {
            Self::Takes(take) => part(*take),
            Self::Sets(take) => {
                let by = value.intensity;
                let by = by.filter(|_| take.scaled || take.is_the_light());
                match (value.controls.get(take.control), take.rest) {
                    (Some(setting), _) => take.word(setting, by),
                    (None, Some(PartRest::Shared(take) | PartRest::Light(take))) => part(take),
                    (None, Some(PartRest::Off)) => {
                        value.colour.and_then(|_| take.word(Setting::Off, by))
                    }
                    (None, None) => None,
                }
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
pub(crate) fn amount(at: Field, held: u16, sense: Sense, laid: impl Fn(u16) -> u16) -> u16 {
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
