//! What the operator can set on the fixtures that a client selected, by name and picture, and what they
//! show now. A calculation.
//!
//! [`Choices::of`] says once for each patch which controls the fixtures have, with the ranges that all types
//! with the control share. [`Choices::now`] then reads the value of each control.
//!
//! | Order | Control | A range |
//! |---|---|---|
//! | 1 | the intensity, the colour and the position | none |
//! | 2 | each line of the configuration, by number | Off, and each step or flash |
//! | 3 | each gobo wheel | open, and each gobo. A shake and a rotation are none |
//! | 4 | with 1 type and mode: each coarse channel with no control, and each colour wheel | each range of the file |
//!
//! No channel of a laser is a control.

use crate::capabilities::{is_colour_wheel, is_open_gobo, slot_byte};
use crate::controls::ControlTake;
use crate::patch::{Entry, Parts, travel_of};
use crate::{ControlLine, ControlPlace, LightFields, Patch};
use alloc::borrow::ToOwned;
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::string::String;
use alloc::vec::Vec;
use engine_core::{
    CueColour, CuePosition, Field, Gobo, HeldLight, Light, LightNumber, Lights, Member, Property,
    Real, Refusal, Setting, Wheel,
};
use fixture_library::{Byte, Does, Function, Range, Step};
use serde::Serialize;
use show::{Flash, Is, Kind, Of, Place, Ref, What};

/// The controls of the selected fixtures.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Choices {
    pub controls: Vec<Choice>,
    pub lost: Vec<Lost>,
    /// In the order of the selection.
    seats: Vec<Seat>,
}

/// A control, as the operator finds it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Choice {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub of: Of,
    pub name: String,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub group: ControlGroup,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub unit: Option<&'static str>,
    /// The amount at the top, in its unit.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub most: Option<u16>,
    /// How far the position goes, in degrees: the longest travel of all types.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional, inline))]
    pub travel: Option<Travel>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub ranges: Vec<ChoiceRange>,
    /// How many of the selected fixtures have it.
    pub has: u16,
    /// How many fixtures are selected.
    pub from: u16,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ControlGroup {
    Intensity,
    Colour,
    Position,
    Beam,
    Other,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Travel {
    pub pan: u16,
    pub tilt: u16,
}

/// A value that a press on a button sets.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ChoiceRange {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub what: What,
    pub name: String,
    /// The file of the picture in the fixture library.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub picture: Option<String>,
    /// Red, green and blue of each colour.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "ts", ts(as = "Option<Vec<[u8; 3]>>", optional))]
    pub colours: Vec<[u8; 3]>,
    /// The first and the last value of a range of a raw channel.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub values: Option<[u8; 2]>,
    /// The operator can also set an amount.
    #[serde(skip_serializing_if = "core::ops::Not::not")]
    #[cfg_attr(feature = "ts", ts(as = "Option<bool>", optional))]
    pub amount: bool,
}

/// What the selected fixtures show on a control now.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ChoiceNow {
    /// The value of the first light with the control: the one in the programmer, else the one before the
    /// masters and Blackout. `None` between 2 ranges.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub now: Option<What>,
    /// 2 lights have different values.
    pub mixed: bool,
    /// The programmer has a value for 1 light or more.
    pub held: bool,
}

/// A thing of the selection that gives no fixture.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Lost {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub on: Ref,
    /// Its place in the selection, from 0.
    pub row: usize,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub why: Why,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Why {
    NotInShow,
    NoPart,
    /// The fixture has no channel for it.
    NoChannel(#[cfg_attr(feature = "ts", ts(inline))] Of),
    /// The channel does not have this choice.
    NoChoice(#[cfg_attr(feature = "ts", ts(inline))] Is),
    /// The position is past the end of the travel, so the head stops there.
    PastTheEnd,
}

/// The values of 1 moment.
pub trait Values {
    /// What the programmer holds of the light `light`, counted from 1.
    fn held(&self, light: u32) -> Option<HeldLight>;
    /// What the programmer holds on the channel `at`, counted from 0 over the space.
    fn raw(&self, at: u32) -> Option<u8>;
    /// The word on `field` before the masters and Blackout.
    fn word(&self, field: Field) -> u16;
    /// The intensity of a light that no dimmer carries.
    fn intensity(&self, light: LightNumber) -> Option<u16>;
}

/// A selected light, or a fixture for its raw channels, with the places of its controls in
/// [`Choices::controls`].
#[derive(Clone, Debug, PartialEq, Eq)]
struct Seat {
    /// The place of the fixture in the patch.
    fixture: usize,
    /// The place of the light in the fixture. `None` for the raw channels.
    light: Option<usize>,
    controls: Vec<usize>,
}

/// A selected fixture: its place in the patch, and the places of its selected lights in it.
struct Selected<'a> {
    fixture: usize,
    entry: &'a Entry,
    lights: BTreeSet<usize>,
}

impl Selected<'_> {
    /// The fields of the first selected light that has `of`.
    fn first_with(&self, of: Of) -> Option<&LightFields> {
        let mut lights = (self.lights.iter()).filter_map(|at| self.entry.fields.get(*at));
        lights.find(|fields| has(fields, of))
    }
}

/// Whether a light with `fields` has `of`, which is no raw channel.
fn has(fields: &LightFields, of: Of) -> bool {
    match of {
        Of::Intensity => fields.shows(Property::Intensity),
        Of::Colour => fields.shows(Property::Colour),
        Of::Position => fields.shows(Property::Position),
        Of::Gobo(wheel) => fields.shows(Property::Gobo(wheel)),
        Of::Control(control) => fields.shows(Property::Control(control)),
        Of::Raw(_) => false,
    }
}

/// The fixtures that `on` names, each with its lights by their places.
fn found(on: Ref, patch: &Patch) -> Result<Vec<(usize, Vec<usize>)>, Why> {
    let entries = patch.all_entries();
    let whole = |at: usize| Some((at, (0..entries.get(at)?.fields.len()).collect()));
    let member = |member: &Member| {
        let at = entries.iter().position(|entry| entry.holds(*member))?;
        match *member {
            Member::Fixture { .. } => whole(at),
            Member::Light { light } => {
                let first = Parts::of(entries.get(at)?).lights().start;
                Some((at, [(light - first) as usize].into()))
            }
        }
    };
    let place = |part: u32| usize::try_from(part).ok()?.checked_sub(1);
    match (on.kind, on.id) {
        (Kind::Fixture, id) => {
            let at = entries
                .iter()
                .position(|entry| u32::from(entry.number) == id);
            let at = at.ok_or(Why::NotInShow)?;
            match on.part {
                None => whole(at).map(|all| [all].into()),
                Some(part) => (entries.get(at))
                    .and_then(|entry| Parts::of(entry).place_of(part))
                    .map(|light| [(at, [light].into())].into()),
            }
            .ok_or(Why::NoPart)
        }
        (Kind::Group, 0) => match on.part {
            None => Ok((0..entries.len()).filter_map(whole).collect()),
            Some(part) => (place(part).and_then(whole))
                .map(|one| [one].into())
                .ok_or(Why::NoPart),
        },
        (Kind::Group, id) => {
            let groups = patch.groups();
            let group = place(id)
                .and_then(|at| groups.get(at))
                .ok_or(Why::NotInShow)?;
            let mut members: Vec<_> = group.grid.cells.iter().zip(group.members).collect();
            members.sort_by_key(|(cell, _)| (cell.1, cell.0));
            let mut members = members.into_iter().map(|(_, of)| of);
            match on.part {
                None => Ok(members.filter_map(member).collect()),
                Some(part) => (place(part).and_then(|at| members.nth(at)))
                    .and_then(member)
                    .map(|one| [one].into())
                    .ok_or(Why::NoPart),
            }
        }
        (
            Kind::Stack
            | Kind::Cue
            | Kind::Input
            | Kind::Output
            | Kind::Page
            | Kind::Cell
            | Kind::Fx
            | Kind::Hand,
            _,
        ) => Err(Why::NotInShow),
    }
}

/// Refused with `InvalidField` when a thing of `selection` is no fixture and no group, and with `NotInShow`
/// when the show does not have it. A part that is not there is lost and not refused, because another mode
/// can take it away.
pub fn check(selection: &[Ref], patch: &Patch) -> Result<(), Refusal> {
    selection.iter().try_for_each(|on| match on.kind {
        Kind::Stack
        | Kind::Cue
        | Kind::Input
        | Kind::Output
        | Kind::Page
        | Kind::Cell
        | Kind::Fx
        | Kind::Hand => Err(Refusal::InvalidField),
        Kind::Fixture | Kind::Group => match found(*on, patch) {
            Err(Why::NotInShow) => Err(Refusal::NotInShow),
            Ok(_) | Err(_) => Ok(()),
        },
    })
}

/// The fixtures of `selection`, each 1 time, and what gives none.
fn selected<'a>(selection: &[Ref], patch: &'a Patch) -> (Vec<Selected<'a>>, Vec<Lost>) {
    let mut lost = Vec::new();
    let mut fixtures: Vec<Selected> = Vec::new();
    let mut places: BTreeMap<usize, usize> = BTreeMap::new();
    for (row, on) in selection.iter().enumerate() {
        let named = found(*on, patch).unwrap_or_else(|why| {
            lost.push(Lost { on: *on, row, why });
            Vec::new()
        });
        for (fixture, lights) in named {
            let Some(entry) = patch.all_entries().get(fixture) else {
                continue;
            };
            let place = *places.entry(fixture).or_insert(fixtures.len());
            if place == fixtures.len() {
                fixtures.push(Selected {
                    fixture,
                    entry,
                    lights: BTreeSet::new(),
                });
            }
            if let Some(selected) = fixtures.get_mut(place) {
                selected.lights.extend(lights);
            }
        }
    }
    (fixtures, lost)
}

impl Choices {
    pub fn of(selection: &[Ref], patch: &Patch) -> Self {
        let (fixtures, lost) = selected(selection, patch);
        let lines = || patch.controls().lines().iter();
        let line_of = |of: Of| lines().find(|line| of == Of::Control(line.control));
        let values = [Of::Intensity, Of::Colour, Of::Position].into_iter();
        let own = lines().filter(|line| line.part_of_value().is_none());
        let wheels = (1..).map_while(Wheel::new).map(Of::Gobo);
        let all = values
            .chain(own.map(|line| Of::Control(line.control)))
            .chain(wheels);
        let mut controls: Vec<Choice> = all
            .filter_map(|of| choice(of, line_of(of), &fixtures))
            .collect();
        let mut seats: Vec<Seat> = Vec::new();
        for selected in &fixtures {
            for &light in &selected.lights {
                let Some(fields) = selected.entry.fields.get(light) else {
                    continue;
                };
                let own = (controls.iter().enumerate()).filter(|(_, each)| has(fields, each.of));
                let own: Vec<usize> = own.map(|(at, _)| at).collect();
                if !own.is_empty() {
                    seats.push(Seat {
                        fixture: selected.fixture,
                        light: Some(light),
                        controls: own,
                    });
                }
            }
        }
        let raw = raw_choices(&fixtures);
        let places: Vec<usize> = (controls.len()..controls.len() + raw.len()).collect();
        if !raw.is_empty() {
            seats.extend(fixtures.iter().map(|selected| Seat {
                fixture: selected.fixture,
                light: None,
                controls: places.clone(),
            }));
        }
        controls.extend(raw);
        Self {
            controls,
            lost,
            seats,
        }
    }

    /// What each control shows, in the order of `controls`. `patch` is the one of [`Self::of`].
    pub fn now(&self, patch: &Patch, values: &impl Values) -> Vec<ChoiceNow> {
        let mut now: Vec<Option<ChoiceNow>> = self.controls.iter().map(|_| None).collect();
        for seat in &self.seats {
            let Some(entry) = patch.all_entries().get(seat.fixture) else {
                continue;
            };
            let shown = seat.light.and_then(|at| Shown::of(entry, at, values));
            for &at in &seat.controls {
                let (Some(control), Some(now)) = (self.controls.get(at), now.get_mut(at)) else {
                    continue;
                };
                let (what, held) = match (control.of, &shown) {
                    (Of::Raw(channel), _) => raw_now(entry, channel, values),
                    (of, Some(shown)) => shown.value(of, control.most.unwrap_or(100), values),
                    (_, None) => (None, false),
                };
                match now {
                    None => {
                        *now = Some(ChoiceNow {
                            now: what,
                            mixed: false,
                            held,
                        });
                    }
                    Some(now) => {
                        now.mixed |= now.now != what;
                        now.held |= held;
                    }
                }
            }
        }
        // each control has a light, so none is left out
        now.into_iter().flatten().collect()
    }
}

/// The control `of`, which `line` of the configuration describes when it is one of its controls. `None` when
/// no fixture has it.
fn choice(of: Of, line: Option<&ControlLine>, fixtures: &[Selected]) -> Option<Choice> {
    let mut types: Vec<&Entry> = Vec::new();
    let mut ranges: Option<Vec<ChoiceRange>> = None;
    let mut name = line.map(|line| line.name.clone());
    let (mut has, mut has_an_amount) = (0, matches!(of, Of::Intensity));
    for selected in fixtures {
        let Some(fields) = selected.first_with(of) else {
            continue;
        };
        has += 1;
        if types.iter().any(|entry| entry.same_type(selected.entry)) {
            continue;
        }
        types.push(selected.entry);
        let own: Vec<ChoiceRange> = match of {
            Of::Control(control) => {
                let (at, take) = fields
                    .controls()
                    .find(|(_, take)| take.control == control)?;
                has_an_amount |= take.only_band().is_some();
                let steps = steps_of(selected.entry, at, take);
                steps.into_iter().map(|(_, range)| range).collect()
            }
            Of::Gobo(wheel) => {
                let (at, slots) = fields.wheel(wheel)?;
                name = name.or_else(|| Some(channel(selected.entry, at)?.name.clone()));
                slots
                    .filter_map(|(slot, value)| gobo(selected.entry, at, (wheel, slot), value))
                    .collect()
            }
            Of::Intensity | Of::Colour | Of::Position | Of::Raw(_) => Vec::new(),
        };
        ranges = Some(match ranges {
            None => own,
            Some(all) => shared(all, &own),
        });
    }
    let of_a_value = |group: ControlGroup, name: &str| (group, name.to_owned());
    let (group, name) = match of {
        Of::Intensity => of_a_value(ControlGroup::Intensity, "Intensity"),
        Of::Colour => of_a_value(ControlGroup::Colour, "Colour"),
        Of::Position => of_a_value(ControlGroup::Position, "Position"),
        Of::Gobo(_) | Of::Raw(_) => (ControlGroup::Beam, name?),
        Of::Control(_) => (group_of(line?.place), name?),
    };
    let travels = types.iter().map(|entry| travel_of(&entry.mode));
    let travel = (of == Of::Position).then(|| {
        travels.fold(Travel { pan: 0, tilt: 0 }, |most, (pan, tilt)| Travel {
            pan: most.pan.max(pan),
            tilt: most.tilt.max(tilt),
        })
    });
    let amount = has_an_amount.then(|| line.map_or(("%", 100), |line| (line.unit, line.most)));
    Some(Choice {
        of,
        name,
        group,
        unit: travel.map(|_| "degrees").or(amount.map(|(unit, _)| unit)),
        most: amount.map(|(_, most)| most),
        travel,
        ranges: ranges?,
        has,
        from: count(fixtures),
    })
}

fn count(fixtures: &[Selected]) -> u16 {
    u16::try_from(fixtures.len()).unwrap_or(u16::MAX)
}

const fn group_of(place: ControlPlace) -> ControlGroup {
    match place {
        ControlPlace::Intensity => ControlGroup::Intensity,
        ControlPlace::Colour => ControlGroup::Colour,
        ControlPlace::Position => ControlGroup::Position,
        ControlPlace::Beam => ControlGroup::Beam,
    }
}

/// The ranges of `all` that `own`, the ranges of another type, has too.
fn shared(all: Vec<ChoiceRange>, own: &[ChoiceRange]) -> Vec<ChoiceRange> {
    let both = all.into_iter().filter_map(|range| {
        let other = own.iter().find(|other| same(&range.what, &other.what))?;
        Some(ChoiceRange {
            amount: range.amount && other.amount,
            ..range
        })
    });
    both.collect()
}

/// Whether 2 types show the same with `one` and `other`. A gobo with a picture can have another slot.
fn same(one: &What, other: &What) -> bool {
    let picture = |what: &What| {
        let What::Choice {
            is: Is::Gobo { picture, .. },
            ..
        } = what
        else {
            return None;
        };
        picture.clone()
    };
    let pictures = picture(one).zip(picture(other));
    pictures.map_or_else(|| one == other, |(one, other)| one == other)
}

/// The channels that are no control of another kind, when all fixtures have 1 type and mode.
fn raw_choices(fixtures: &[Selected]) -> Vec<Choice> {
    let Some((first, others)) = fixtures.split_first() else {
        return Vec::new();
    };
    let entry = first.entry;
    if !others.iter().all(|other| other.entry.same_type(entry)) {
        return Vec::new();
    }
    let has_a_control = |at: usize| {
        let at = entry.taken.at(at);
        at.is_some_and(|at| {
            entry
                .fields
                .iter()
                .any(|light| light.property_on(at).is_some())
        })
    };
    let raw = (entry.mode.channels.iter().enumerate()).filter(|(at, channel)| {
        channel.byte == Byte::Coarse
            && !channel.drives_a_laser()
            && (is_colour_wheel(channel) || !has_a_control(*at))
    });
    raw.filter_map(|(at, channel)| {
        let number = u16::try_from(at + 1).ok()?;
        let count = count(fixtures);
        Some(Choice {
            of: Of::Raw(number),
            name: channel.name.clone(),
            group: ControlGroup::Other,
            unit: None,
            most: None,
            travel: None,
            ranges: (channel.ranges.iter())
                .map(|range| raw_range(number, range))
                .collect(),
            has: count,
            from: count,
        })
    })
    .collect()
}

fn raw_range(channel: u16, range: &Range) -> ChoiceRange {
    let value = slot_byte(range);
    let rgb = |of: &fixture_library::Rgb| [of.red, of.green, of.blue];
    ChoiceRange {
        what: What::Raw { channel, value },
        name: range.label.clone(),
        picture: picture(range),
        colours: if let Some(Does::Color(one)) = &range.does {
            [rgb(one)].into()
        } else if let Some(Does::Colors(one, other)) = &range.does {
            [rgb(one), rgb(other)].into()
        } else {
            Vec::new()
        },
        values: Some([range.min, range.max]),
        amount: false,
    }
}

fn picture(range: &Range) -> Option<String> {
    if let Some(Does::Gobo { picture, .. }) = &range.does {
        picture.clone()
    } else {
        None
    }
}

/// The channel of `entry` that the field `at` starts on.
fn channel(entry: &Entry, at: Field) -> Option<&fixture_library::Channel> {
    let at = match at {
        Field::Byte(at) => at,
        Field::Word(pair) => pair.coarse,
    };
    entry.mode.channels.get(entry.taken.index(at)?)
}

fn choose(of: Of, is: Is, name: &str) -> ChoiceRange {
    ChoiceRange {
        what: What::Choice {
            of,
            is,
            amount: None,
        },
        name: name.to_owned(),
        picture: None,
        colours: Vec::new(),
        values: None,
        amount: false,
    }
}

/// The ranges of `take` on the field `at` of `entry`, each with the number of its step. A fader has only its
/// Off, when it has one.
pub(crate) fn steps_of(entry: &Entry, at: Field, take: &ControlTake) -> Vec<(u8, ChoiceRange)> {
    let of = Of::Control(take.control);
    if take.only_band().is_some() {
        let off = take.off.then(|| (0, choose(of, Is::Open, "Off")));
        return off.into_iter().collect();
    }
    let mut steps: Vec<(u8, ChoiceRange)> = Vec::new();
    for step in &take.moves.steps {
        let is = match step.number {
            0 => Is::Open,
            number if take.moves.fixed => flash(number),
            _ => prism(entry, at, step).unwrap_or_else(|| Is::Named(step.name.clone())),
        };
        let mut range = choose(of, is, &step.name);
        // 2 prisms with the same number of faces need their names
        if steps.iter().any(|(_, other)| other.what == range.what) {
            range = choose(of, Is::Named(step.name.clone()), &step.name);
        }
        range.amount = step.amount.is_some();
        steps.push((step.number, range));
    }
    steps
}

/// The flash with the number `number` of `fixture_library::Asks::Flashes`: the second 4 are at random.
const fn flash(number: u8) -> Is {
    let kind = match (number - 1) % 4 {
        0 => Flash::Strobe,
        1 => Flash::Pulse,
        2 => Flash::RampUp,
        _ => Flash::RampDown,
    };
    Is::Flash {
        kind,
        random: number > 4,
    }
}

/// The prism that `step` puts into the beam, on a channel of a prism.
fn prism(entry: &Entry, at: Field, step: &Step) -> Option<Is> {
    let channel = channel(entry, at).filter(|channel| channel.role() == Function::Prism)?;
    let range = channel.ranges.iter().find(|range| range.min == step.low)?;
    let Some(Does::Prism { faces: Some(faces) }) = range.does else {
        return Some(Is::Prism { faces: 0 });
    };
    Some(Is::Prism { faces })
}

/// The slot `slot` of the gobo wheel `wheel`, which the byte `value` selects on the field `at`.
fn gobo(entry: &Entry, at: Field, (wheel, slot): (Wheel, u8), value: u8) -> Option<ChoiceRange> {
    let mut ranges = channel(entry, at)?.ranges.iter();
    let range = ranges.find(|range| (range.min..=range.max).contains(&value))?;
    let picture = picture(range);
    let is = if is_open_gobo(range) {
        Is::Open
    } else {
        Is::Gobo {
            picture: picture.clone(),
            slot,
        }
    };
    Some(ChoiceRange {
        picture,
        ..choose(Of::Gobo(wheel), is, &range.label)
    })
}

/// Each gobo of a light, and open.
pub(crate) fn gobos_of(entry: &Entry, fields: &LightFields) -> Vec<(Gobo, ChoiceRange)> {
    let wheels = (1..).map_while(Wheel::new);
    let slots = wheels.filter_map(|wheel| Some((wheel, fields.wheel(wheel)?)));
    let each = slots.flat_map(|(wheel, (at, slots))| {
        slots.filter_map(move |(slot, value)| {
            let range = gobo(entry, at, (wheel, slot), value)?;
            Some((Gobo { wheel, slot }, range))
        })
    });
    each.collect()
}

/// What a selected light shows.
struct Shown<'a> {
    entry: &'a Entry,
    fields: &'a LightFields,
    held: Option<HeldLight>,
    light: Light,
}

impl<'a> Shown<'a> {
    fn of(entry: &'a Entry, at: usize, values: &impl Values) -> Option<Self> {
        let fields = entry.fields.get(at)?;
        let index = entry.first.index().checked_add(u32::try_from(at).ok()?)?;
        let intensity = values.intensity(LightNumber::new(index, Lights::MOST)?);
        Some(Self {
            entry,
            fields,
            held: values.held(index + 1),
            light: fields.seen(|field| values.word(field), intensity),
        })
    }

    /// The value of `of`, whose amount goes to `most`, and whether the programmer has it.
    fn value(&self, of: Of, most: u16, values: &impl Values) -> (Option<What>, bool) {
        let held = self.held.as_ref();
        let percent = |word| Real::of(word, 100);
        match of {
            Of::Intensity => {
                let own = held.and_then(|held| held.intensity);
                // a light with no dimmer has no intensity while nothing gives it one
                let word = own.or(self.light.intensity).unwrap_or(0);
                let at = percent(word);
                (at.map(|at| What::Amount { of, at }), own.is_some())
            }
            Of::Colour => {
                let own = held.and_then(|held| held.colour);
                let colour = own.or(self.light.colour).and_then(|rgb| {
                    Some(CueColour {
                        red: percent(rgb.red)?,
                        green: percent(rgb.green)?,
                        blue: percent(rgb.blue)?,
                    })
                });
                (colour.map(What::Colour), own.is_some())
            }
            Of::Position => {
                let own = held.and_then(|held| held.position);
                let (pan, tilt) = travel_of(&self.entry.mode);
                let angles = own.or(self.light.position).map(|at| CuePosition {
                    pan: Real::of(at.pan, pan).unwrap_or_default(),
                    tilt: Real::of(at.tilt, tilt).unwrap_or_default(),
                });
                let what = angles.map(|angles| What::Position(Place::Angles(angles)));
                (what, own.is_some())
            }
            Of::Control(control) => {
                let own = held.and_then(|held| held.controls.get(control));
                let mut takes = self.fields.controls();
                let take = takes.find(|(_, take)| take.control == control);
                let what = take.and_then(|(at, take)| {
                    let shown = || Some(take.read(self.light.controls.get(control)?, at));
                    self.setting(at, take, own.or_else(shown)?, most)
                });
                (what, own.is_some())
            }
            Of::Gobo(wheel) => {
                let is_held = held.is_some_and(|held| {
                    (held.gobos.get(wheel.index())).is_some_and(|is_held| *is_held)
                });
                (self.gobo(wheel, values), is_held)
            }
            Of::Raw(_) => (None, false),
        }
    }

    /// `setting` of the control of `take`, which is on the field `at`.
    fn setting(&self, at: Field, take: &ControlTake, setting: Setting, most: u16) -> Option<What> {
        let of = Of::Control(take.control);
        if take.only_band().is_some() && !(take.off && setting == Setting::Off) {
            let amount = match setting {
                Setting::Off => 0,
                Setting::Step(_) => u16::MAX,
                Setting::Amount(_) | Setting::In { .. } => setting.amount()?,
            };
            let at = Real::of(amount, most)?;
            return Some(What::Amount { of, at });
        }
        let (number, amount) = match setting {
            // an amount is one of the steps, or the plain strobe
            Setting::Amount(_) => {
                let word = take.word(setting, None)?;
                let word = match at {
                    Field::Byte(_) => word >> 8,
                    Field::Word(_) => word,
                };
                chosen(take.setting(at, word, None)?)
            }
            Setting::Off | Setting::Step(_) | Setting::In { .. } => chosen(setting),
        };
        let steps = steps_of(self.entry, at, take);
        let (_, range) = steps.into_iter().find(|(own, _)| *own == number)?;
        let What::Choice { of, is, .. } = range.what else {
            return None;
        };
        let amount = amount.filter(|_| range.amount);
        Some(What::Choice {
            of,
            is,
            amount: amount.and_then(|amount| Real::of(amount, 100)),
        })
    }

    /// The slot of `wheel` whose range has the byte of the channel.
    fn gobo(&self, wheel: Wheel, values: &impl Values) -> Option<What> {
        let (at, mut slots) = self.fields.wheel(wheel)?;
        let byte = u8::try_from(values.word(at)).ok()?;
        let ranges = &channel(self.entry, at)?.ranges;
        let on = ranges
            .iter()
            .find(|range| (range.min..=range.max).contains(&byte))?;
        let (slot, value) = slots.find(|(_, value)| (on.min..=on.max).contains(value))?;
        Some(gobo(self.entry, at, (wheel, slot), value)?.what)
    }
}

/// The number of the step of `setting`, and its amount.
fn chosen(setting: Setting) -> (u8, Option<u16>) {
    match setting {
        Setting::Off | Setting::Amount(_) => (0, None),
        Setting::Step(step) => (step.get(), None),
        Setting::In { step, .. } => (step.get(), setting.amount()),
    }
}

/// The byte of the channel `channel` of `entry`, and whether the programmer has it.
fn raw_now(entry: &Entry, channel: u16, values: &impl Values) -> (Option<What>, bool) {
    let Some(at) = entry.taken.at(usize::from(channel).saturating_sub(1)) else {
        return (None, false);
    };
    let own = values.raw(at);
    let value = own.or_else(|| u8::try_from(values.word(Field::Byte(at))).ok());
    let what = value.map(|value| What::Raw { channel, value });
    (what, own.is_some())
}
