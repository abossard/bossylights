//! The values of rows for each light: a value with a meaning becomes the numbers of the type of the fixture.
//! What a fixture cannot show is lost, with the reason, and it changes nothing.

use crate::choices::{ChoiceRange, Lost, Why, byte_at, gobos_of, is_same, moving, steps_of};
use crate::patch::{Entry, travel_of};
use crate::places::{Places, Rank};
use crate::{LightFields, PaletteNumbers, Patch};
use alloc::collections::BTreeMap;
use alloc::vec::Vec;
use core::num::NonZeroU8;
use engine_core::{
    ControlSet, ControlValue, Cue, CueColour, Field, Gobo, Light, LightNumber, LightRun, Lights,
    PaletteKind, Position, Property, Real, Refusal, Rgb, Setting, Value,
};
use show::{Is, Of, Place, Ref, Values, What};

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Lowered {
    /// The lights of each row, as if it were alone.
    pub rows: Vec<Vec<(LightNumber, Light)>>,
    /// The lights of all rows together.
    pub all: Vec<(LightNumber, Light)>,
    /// The palettes of the patch that give the values of `all`, in its order.
    pub palettes: Vec<PaletteNumbers>,
    /// The channels with a value of their own, counted from 0, by channel.
    pub raw: Vec<(u32, u8)>,
    /// By row, then by place.
    pub lost: Vec<Lost>,
}

impl Lowered {
    /// The values of all rows as the old form of a cue.
    pub fn cue(&self, patch: &Patch) -> Result<Cue, Refusal> {
        let lights: Vec<_> = (self.all.iter().zip(&self.palettes))
            .filter_map(|((light, is), palettes)| {
                let run = LightRun::new(*light, 1, Lights::MOST)?;
                Some((run, *is, *palettes))
            })
            .collect();
        let raw: BTreeMap<u32, u8> = self.raw.iter().copied().collect();
        let raw = |at: usize| raw.get(&u32::try_from(at).ok()?).copied();
        let cue = patch.cue(&lights, &[], &[])?;
        // most cues have no channel value, and a look at each channel of the patch takes time
        if self.raw.is_empty() {
            return Ok(cue);
        }
        Ok(cue.with_channels(patch.cue_channels(raw)))
    }
}

/// A value of a light, with the place in its row that gives it.
struct Given {
    rank: Rank,
    place: Ref,
    light: LightNumber,
    value: Value,
    /// The number of the palette of the patch that gave `value`.
    palette: Option<u16>,
    /// The fixture has no colour on any light.
    colourless: bool,
}

/// `places` are those of the patch: 1 of them serves all cues of a show.
pub fn lower(values: &Values, places: &Places<'_>) -> Lowered {
    let patch = places.patch;
    let mut lowered = Lowered::default();
    let mut given: Vec<Given> = Vec::new();
    let mut raw: BTreeMap<u32, (Rank, u8)> = BTreeMap::new();
    // the colour of each place, for the fixtures with no colour
    let mut colours: BTreeMap<Ref, CueColour> = BTreeMap::new();
    for (row, of) in values.rows.iter().enumerate() {
        let first = given.len();
        // a release sets no value
        if of.what.is_release() {
            continue;
        }
        for (place, what) in of.each(&|of| places.inside(of)) {
            let rank = places.rank(place);
            if let What::Colour(colour) = what {
                colours.insert(place, colour);
            }
            let mut lose = |on: Ref, why: Why| {
                let lost = Lost { on, row, why };
                if !lowered.lost.contains(&lost) {
                    lowered.lost.push(lost);
                }
            };
            let fixtures = places.fixtures(place).unwrap_or_else(|why| {
                lose(place, why);
                Vec::new()
            });
            for on in fixtures {
                let (entry, lights) = match places.fixture(on) {
                    Ok(found) => found,
                    Err(why) => {
                        lose(on, why);
                        continue;
                    }
                };
                if let What::Raw { channel, value } = what {
                    let at = usize::from(channel).checked_sub(1);
                    match at.and_then(|at| entry.taken.at(at)) {
                        Some(at) if raw.get(&at).is_none_or(|(old, _)| *old <= rank) => {
                            raw.insert(at, (rank, value));
                        }
                        Some(_) => {}
                        None => lose(on, Why::NoChannel(Of::Raw(channel))),
                    }
                    continue;
                }
                let colourless = !(entry.fields.iter()).any(|f| f.shows(Property::Colour));
                let mut shown = false;
                let mut why = None;
                for at in lights {
                    let Some((light, fields)) = light_of(entry, at) else {
                        continue;
                    };
                    if let Some((at, value)) = moves(&what, entry, fields) {
                        shown = true;
                        if raw.get(&at).is_none_or(|(old, _)| *old <= rank) {
                            raw.insert(at, (rank, value));
                        }
                        continue;
                    }
                    let found = if let What::PatchPalette { kind, number } = what {
                        linked(kind, number, light, fields, patch)
                            .map(|values| (values, Some(number), false))
                    } else {
                        value_of(&what, entry, fields, patch)
                            .map(|(value, past)| (Vec::from([value]), None, past))
                    };
                    match found {
                        Ok((values, palette, past)) => {
                            shown = true;
                            // a gobo that stands still takes the place of its shake
                            let on = what.of().and_then(|of| wheel_of(of, fields));
                            if let Some(at) = on
                                && raw.get(&at).is_some_and(|(old, _)| *old <= rank)
                            {
                                raw.remove(&at);
                            }
                            why = why.or(past.then_some(Why::PastTheEnd));
                            given.extend(values.into_iter().map(|value| Given {
                                rank,
                                place,
                                light,
                                value,
                                palette,
                                colourless,
                            }));
                        }
                        // a light that has the channel says more than one that does not
                        Err(own @ Why::NoChoice(_)) if !shown => why = Some(own),
                        Err(own) if !shown => why = why.or(Some(own)),
                        Err(_) => {}
                    }
                }
                match why {
                    Some(Why::PastTheEnd) => lose(on, Why::PastTheEnd),
                    Some(why) if !shown => lose(on, why),
                    _ => {}
                }
            }
        }
        let own = given.get(first..).unwrap_or_default();
        lowered.rows.push(joined(own.iter(), patch).0);
    }
    // equal places keep the order of the rows
    given.sort_by_key(|given| given.rank);
    let lit = given.iter().filter(|given| {
        let own = colours.get(&given.place);
        !(given.colourless
            && matches!(given.value, Value::Intensity(_))
            && own.is_some_and(is_saturated))
    });
    (lowered.all, lowered.palettes) = joined(lit, patch);
    lowered.raw = (raw.into_iter())
        .map(|(at, (_, value))| (at, value))
        .collect();
    lowered
}

/// Whether a lamp with no colour stays dark in it: it shows a colour, and not a white.
fn is_saturated(colour: &CueColour) -> bool {
    let parts = [colour.red, colour.green, colour.blue].map(Real::units);
    let most = parts.into_iter().fold(0.0, f64::max);
    let least = parts.into_iter().fold(100.0, f64::min);
    most - least > 30.0
}

/// The values of each light, where a later value takes the place of an earlier one. A colour is complete, so
/// it also takes the place of the controls that are a part of it. With them, the palettes that give them.
fn joined<'a>(
    given: impl Iterator<Item = &'a Given>,
    patch: &Patch,
) -> (Vec<(LightNumber, Light)>, Vec<PaletteNumbers>) {
    let parts = patch.controls().parts();
    let mut lights: BTreeMap<u32, ((LightNumber, Light), PaletteNumbers)> = BTreeMap::new();
    for Given {
        light,
        value,
        palette,
        ..
    } in given
    {
        let ((_, held), numbers) = (lights.entry(light.index()))
            .or_insert(((*light, Light::DARK), PaletteNumbers::default()));
        match value {
            Value::Colour(_) => {
                held.controls = held.controls.without(parts);
                (numbers.colour, numbers.parts) = (*palette, ControlSet::NONE);
            }
            Value::Control(part) if parts.has(part.control) => {
                if palette.is_none() {
                    let others = numbers.parts.iter().filter(|own| *own != part.control);
                    numbers.parts = others.collect();
                } else {
                    if numbers.colour != *palette {
                        (numbers.colour, numbers.parts) = (*palette, ControlSet::NONE);
                    }
                    numbers.parts = numbers.parts.with(part.control);
                }
            }
            Value::Position(_) => numbers.position = *palette,
            Value::Intensity(_) | Value::Gobo(_) | Value::Control(_) => {}
        }
        *held = held.with(value.property(), &value.light());
    }
    lights.into_values().unzip()
}

/// The values that the palette `number` of the patch gives a light with `fields`: its colour with each part
/// of it, or its position of `light`.
fn linked(
    kind: PaletteKind,
    number: u16,
    light: LightNumber,
    fields: &LightFields,
    patch: &Patch,
) -> Result<Vec<Value>, Why> {
    let shows = |property: Property| fields.shows(property);
    match kind {
        PaletteKind::Colour => {
            let (rgb, parts) = patch.colour_palette(number).ok_or(Why::NotInShow)?;
            let colour = shows(Property::Colour).then_some(Value::Colour(rgb));
            let parts = (parts.held().iter())
                .filter(|part| shows(Property::Control(*part)))
                .filter_map(|control| {
                    let setting = parts.get(control)?;
                    Some(Value::Control(ControlValue { control, setting }))
                });
            let values: Vec<_> = colour.into_iter().chain(parts).collect();
            if values.is_empty() {
                return Err(Why::NoChannel(Of::Colour));
            }
            Ok(values)
        }
        // a palette with no position for a head gives it nothing
        PaletteKind::Position if shows(Property::Position) => {
            let at = patch.position_in(number, light);
            Ok(at.map(Value::Position).into_iter().collect())
        }
        PaletteKind::Position => Err(Why::NoChannel(Of::Position)),
    }
}

fn light_of(entry: &Entry, at: usize) -> Option<(LightNumber, &LightFields)> {
    let index = entry.first.index().checked_add(u32::try_from(at).ok()?)?;
    Some((
        LightNumber::new(index, Lights::MOST)?,
        entry.fields.get(at)?,
    ))
}

/// The coarse channel of the wheel or the control `of`, counted from 0 over the space.
fn wheel_of(of: Of, fields: &LightFields) -> Option<u32> {
    field_of(of, fields).map(|at| match at {
        Field::Byte(at) => at,
        Field::Word(pair) => pair.coarse,
    })
}

fn field_of(of: Of, fields: &LightFields) -> Option<Field> {
    match of {
        Of::Gobo(wheel) => fields.wheel(wheel).map(|(at, _)| at),
        Of::Control(control) => {
            let mut takes = fields.controls();
            takes
                .find(|(_, take)| take.control == control)
                .map(|(at, _)| at)
        }
        Of::Intensity | Of::Colour | Of::Position | Of::Raw(_) => None,
    }
}

/// The channel and the byte of a shake or a rotation.
fn moves(what: &What, entry: &Entry, fields: &LightFields) -> Option<(u32, u8)> {
    let What::Choice { of, is, amount } = what else {
        return None;
    };
    let ranges = moving(entry, *of, field_of(*of, fields)?);
    let range = (ranges.into_iter()).find(|range| match (meaning(range), is) {
        // a shake with no picture is its slot
        (
            Some(Is::Shake { slot: own, .. }),
            Is::Shake {
                picture: None,
                slot,
            },
        ) => own == slot,
        (own, _) => own.is_some_and(|own| is_same(own, is)),
    })?;
    let amount = amount.map(|amount| amount.word(100).unwrap_or(u16::MAX));
    let amount = amount.filter(|_| range.amount);
    Some((wheel_of(*of, fields)?, byte_at(range.values?, amount)))
}

/// `what` on a light of `entry`, and whether it is past the end of the travel.
fn value_of(
    what: &What,
    entry: &Entry,
    fields: &LightFields,
    patch: &Patch,
) -> Result<(Value, bool), Why> {
    let of = what.of().ok_or(Why::NotInShow)?;
    let shows = |property: Property| {
        if fields.shows(property) {
            Ok(())
        } else {
            Err(Why::NoChannel(of))
        }
    };
    let whole = |at: Real, most: u16| at.word(most).unwrap_or(u16::MAX);
    let inside = |value: Value| Ok((value, false));
    match (what, of) {
        (What::Amount { at, .. }, Of::Intensity) => {
            shows(Property::Intensity)?;
            inside(Value::Intensity(whole(*at, 100)))
        }
        (What::Amount { at, .. }, Of::Control(control)) => {
            shows(Property::Control(control))?;
            let mut lines = patch.controls().lines().iter();
            let line = lines.find(|line| line.control == control);
            let amount = whole(*at, line.map_or(100, |line| line.most));
            let setting = Setting::Amount(amount);
            inside(Value::Control(ControlValue { control, setting }))
        }
        (What::Setting { setting, .. }, Of::Control(control)) => {
            shows(Property::Control(control))?;
            let setting = *setting;
            inside(Value::Control(ControlValue { control, setting }))
        }
        (What::Colour(colour), _) => {
            shows(Property::Colour)?;
            inside(Value::Colour(Rgb {
                red: whole(colour.red, 100),
                green: whole(colour.green, 100),
                blue: whole(colour.blue, 100),
            }))
        }
        (What::Position(Place::Angles(angles)), _) => {
            shows(Property::Position)?;
            let (pan, tilt) = travel_of(&entry.mode);
            let axis = |at: Real, travel: u16| match (at.word(travel), travel) {
                (Some(word), _) => (word, false),
                // an axis that does not move
                (None, 0) => (0, false),
                (None, _) => (u16::MAX, true),
            };
            let ((pan, far), (tilt, high)) = (axis(angles.pan, pan), axis(angles.tilt, tilt));
            Ok((Value::Position(Position { pan, tilt }), far || high))
        }
        (What::Choice { is, amount, .. }, Of::Control(control)) => {
            shows(Property::Control(control))?;
            let mut takes = fields.controls();
            let take = takes.find(|(_, take)| take.control == control);
            let (at, take) = take.ok_or(Why::NoChannel(of))?;
            let (number, range) =
                chosen(is, steps_of(entry, at, take)).ok_or_else(|| Why::NoChoice(is.clone()))?;
            let setting = match (NonZeroU8::new(number), amount) {
                (None, _) => Setting::Off,
                (Some(step), Some(amount)) if range.amount => Setting::In {
                    step,
                    amount: byte_of(*amount),
                },
                (Some(step), _) => Setting::Step(step),
            };
            inside(Value::Control(ControlValue { control, setting }))
        }
        (What::Choice { is, .. }, Of::Gobo(wheel)) => {
            let slots = gobos_of(entry, fields);
            if slots.is_empty() {
                return Err(Why::NoChannel(of));
            }
            let (own, others): (Vec<_>, Vec<_>) =
                slots.into_iter().partition(|(gobo, _)| gobo.wheel == wheel);
            let slot = match is {
                Is::Gobo {
                    picture: Some(_),
                    slot,
                } => {
                    let same = |(_, range): &&(Gobo, ChoiceRange)| shows_picture(range, is);
                    (own.iter().filter(same))
                        .find(|(gobo, _)| gobo.slot == *slot)
                        .or_else(|| own.iter().find(same))
                        .or_else(|| others.iter().find(same))
                }
                Is::Gobo {
                    picture: None,
                    slot,
                } => own.iter().find(|(gobo, _)| gobo.slot == *slot),
                Is::Open
                | Is::Shake { .. }
                | Is::Turn(_)
                | Is::Prism { .. }
                | Is::Flash { .. }
                | Is::Named(_) => (own.iter()).find(|(_, range)| meaning(range) == Some(is)),
            };
            let (gobo, _) = slot.ok_or_else(|| Why::NoChoice(is.clone()))?;
            inside(Value::Gobo(*gobo))
        }
        _ => Err(Why::NoChannel(of)),
    }
}

/// 100 % is 255.
fn byte_of(amount: Real) -> u8 {
    let word = u32::from(amount.word(100).unwrap_or(u16::MAX));
    u8::try_from((word + 128) / 257).unwrap_or(u8::MAX)
}

/// The step that does the same as `is`. A prism with another number of faces is still a prism.
fn chosen(is: &Is, steps: Vec<(u8, ChoiceRange)>) -> Option<(u8, ChoiceRange)> {
    let find = |same: &dyn Fn(&Is) -> bool| {
        (steps.iter())
            .find(|(_, range)| meaning(range).is_some_and(same))
            .cloned()
    };
    find(&|own| own == is).or_else(|| {
        let is_prism = |of: &Is| matches!(of, Is::Prism { .. });
        is_prism(is).then(|| find(&is_prism)).flatten()
    })
}

fn meaning(range: &ChoiceRange) -> Option<&Is> {
    if let What::Choice { is, .. } = &range.what {
        Some(is)
    } else {
        None
    }
}

fn shows_picture(range: &ChoiceRange, is: &Is) -> bool {
    match (meaning(range), is) {
        (Some(Is::Gobo { picture: own, .. }), Is::Gobo { picture, .. }) => own == picture,
        _ => false,
    }
}
