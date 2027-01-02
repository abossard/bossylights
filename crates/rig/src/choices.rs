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
//! | 3 | each gobo wheel | open, each gobo, each shake and the rotation of the wheel |
//! | 4 | with 1 type and mode: each coarse channel with no control, and each colour wheel | each range of the file |
//!
//! No channel of a laser is a control. A selection of groups with no fixture has the controls of
//! [`planned`], and the cue keeps their values for the group.

use crate::capabilities::{is_colour_wheel, is_open_gobo, slot_byte};
use crate::channels::ranges::sweep;
use crate::channels::{Sense, Travel as Band};
use crate::controls::ControlTake;
use crate::patch::{Entry, Parts, travel_of};
use crate::stage::Form;
use crate::{ControlKind, ControlLine, ControlPlace, GroupValue, LightFields, Patch};
use alloc::borrow::ToOwned;
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::string::String;
use alloc::vec::Vec;
use engine_core::{
    CueColour, CuePosition, Field, Gobo, HeldLight, Light, LightNumber, Lights, Member,
    PaletteKind, Position, Property, Real, Refusal, Rgb, Setting, Text, Wheel,
};
use fixture_library::{Byte, Channel, Does, Function, Range, Step};
use serde::Serialize;
use show::{Flash, Is, Kind, Of, Place, Ref, Turn, What};

/// The controls of the selected fixtures.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Choices {
    pub controls: Vec<Choice>,
    pub lost: Vec<Lost>,
    /// In the order of the selection.
    seats: Vec<Seat>,
    /// The names of the selected groups, when no fixture is selected.
    groups: Vec<String>,
}

/// A control, as the operator finds it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Choice {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub of: Of,
    /// The light of each fixture that it sets, from 1, when the lamps of a fixture have a channel each, for
    /// example the strobe of the spot and the strobe of the wash.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub part: Option<u32>,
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
    /// The values of the channel from 0 to 100 %. The first one is the higher one when the file goes from fast
    /// to slow.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub values: Option<[u8; 2]>,
    /// The channel of `values`, from 1 in the first type of the selection, for a choice of a wheel or a prism
    /// that moves.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub channel: Option<u16>,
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
    /// What the programmer holds for the group `group`, which has no light for it.
    fn group(&self, group: &str) -> Option<HeldLight>;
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
    /// This fixture with no other light than `light`.
    fn only(&self, light: usize) -> Self {
        let lights = self.lights.iter().copied().filter(|own| *own == light);
        Self {
            lights: lights.collect(),
            ..*self
        }
    }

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
        (Kind::Group, 0) => {
            // a haze machine gives no light
            let lit = (patch.bodies().into_iter().enumerate())
                .filter(|(_, body)| body.form != Form::Hazer)
                .map(|(at, _)| at);
            let mut lit = lit.filter_map(whole);
            match on.part {
                None => Ok(lit.collect()),
                Some(part) => (place(part).and_then(|at| lit.nth(at)))
                    .map(|one| [one].into())
                    .ok_or(Why::NoPart),
            }
        }
        (Kind::Group, id) => {
            let groups = patch.groups();
            let group = (groups.iter())
                .find(|group| group.id == id)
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
            | Kind::Palette
            | Kind::Rule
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
        | Kind::Palette
        | Kind::Rule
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
        if fixtures.is_empty() {
            let groups = patch.groups().into_iter();
            let groups = groups.filter(|group| {
                (selection.iter())
                    .any(|on| (on.kind, on.id, on.part) == (Kind::Group, group.id, None))
            });
            let groups: Vec<String> = groups.map(|group| group.name.to_owned()).collect();
            return Self {
                controls: if groups.is_empty() {
                    Vec::new()
                } else {
                    planned(lines())
                },
                lost,
                seats: Vec::new(),
                groups,
            };
        }
        let line_of = |of: Of| lines().find(|line| of == Of::Control(line.control));
        let values = [Of::Intensity, Of::Colour, Of::Position].into_iter();
        let own = lines().filter(|line| line.part_of_value().is_none());
        let wheels = (1..).map_while(Wheel::new).map(Of::Gobo);
        let all = values
            .chain(own.map(|line| Of::Control(line.control)))
            .chain(wheels);
        let mut controls: Vec<Choice> = Vec::new();
        for of in all {
            let lamps = lamps(of, &fixtures);
            if lamps.is_empty() {
                controls.extend(choice(of, line_of(of), &fixtures));
            }
            for (light, name) in lamps {
                let only: Vec<Selected> = fixtures.iter().map(|each| each.only(light)).collect();
                controls.extend(choice(of, line_of(of), &only).map(|control| Choice {
                    name,
                    part: u32::try_from(light + 1).ok(),
                    ..control
                }));
            }
        }
        let mut seats: Vec<Seat> = Vec::new();
        for selected in &fixtures {
            for &light in &selected.lights {
                let Some(fields) = selected.entry.fields.get(light) else {
                    continue;
                };
                let own = (controls.iter().enumerate()).filter(|(_, each)| {
                    let part = each.part.and_then(|part| usize::try_from(part).ok());
                    has(fields, each.of) && part.is_none_or(|part| part == light + 1)
                });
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
        for control in &mut controls {
            control.name = in_words(&control.name);
            for range in &mut control.ranges {
                range.name = in_words(&range.name);
            }
        }
        Self {
            controls,
            lost,
            seats,
            groups: Vec::new(),
        }
    }

    /// Whether `is` holds for one of the selected lights, each as its index.
    pub fn any_light(&self, patch: &Patch, is: impl Fn(u32) -> bool) -> bool {
        self.seats.iter().any(|seat| {
            let entry = patch.all_entries().get(seat.fixture);
            let light = entry
                .zip(seat.light)
                .and_then(|(entry, at)| entry.first.index().checked_add(u32::try_from(at).ok()?));
            light.is_some_and(&is)
        })
    }

    /// What each control shows, in the order of `controls`. `patch` is the one of [`Self::of`].
    pub fn now(&self, patch: &Patch, values: &impl Values) -> Vec<ChoiceNow> {
        if !self.groups.is_empty() {
            let held: Vec<_> = self
                .groups
                .iter()
                .map(|group| values.group(group))
                .collect();
            let controls = self.controls.iter();
            return controls
                .map(|control| planned_now(control, &held))
                .collect();
        }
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

/// The controls of a group with no fixture: those that mean the same on each type.
fn planned<'a>(lines: impl Iterator<Item = &'a ControlLine>) -> Vec<Choice> {
    let plain = |of: Of, name: &str, group: ControlGroup| Choice {
        of,
        part: None,
        name: name.to_owned(),
        group,
        unit: None,
        most: None,
        travel: None,
        ranges: Vec::new(),
        has: 0,
        from: 0,
    };
    let (pan, tilt) = GroupValue::TRAVEL;
    let mut all: Vec<Choice> = [
        Choice {
            unit: Some("%"),
            most: Some(100),
            ..plain(Of::Intensity, "Intensity", ControlGroup::Intensity)
        },
        plain(Of::Colour, "Colour", ControlGroup::Colour),
        Choice {
            unit: Some("degrees"),
            travel: Some(Travel { pan, tilt }),
            ..plain(Of::Position, "Position", ControlGroup::Position)
        },
    ]
    .into();
    all.extend(lines.filter_map(|line| {
        let of = Of::Control(line.control);
        let own = plain(of, &line.name, group_of(line.place));
        match line.kind {
            ControlKind::Fader if line.part_of_value().is_none() && !line.part => Some(Choice {
                unit: Some(line.unit),
                most: Some(line.most),
                ..own
            }),
            ControlKind::Ranges => {
                let strobe = |number, name| ChoiceRange {
                    amount: true,
                    ..choose(of, flash(number), name)
                };
                Some(Choice {
                    ranges: [
                        choose(of, Is::Open, "Off"),
                        strobe(1, "Strobe"),
                        strobe(5, "Random strobe"),
                    ]
                    .into(),
                    ..own
                })
            }
            ControlKind::Fader | ControlKind::FaderWithOff | ControlKind::Buttons => None,
        }
    }));
    all
}

/// What the control `of` of [`planned`] shows, where `held` has the values of each group.
fn planned_now(of: &Choice, held: &[Option<HeldLight>]) -> ChoiceNow {
    const MIDDLE: Position = Position {
        pan: u16::MAX / 2,
        tilt: u16::MAX / 2,
    };
    let shown = held.iter().map(|held| {
        let held = held.as_ref();
        match of.of {
            Of::Intensity => {
                let own = held.and_then(|held| held.intensity);
                (amount(of.of, own.unwrap_or(0), 100), own.is_some())
            }
            Of::Colour => {
                let own = held.and_then(|held| held.colour);
                (colour(own.unwrap_or(Rgb::BLACK)), own.is_some())
            }
            Of::Position => {
                let own = held.and_then(|held| held.position);
                let at = angles(own.unwrap_or(MIDDLE), GroupValue::TRAVEL);
                (Some(at), own.is_some())
            }
            Of::Control(control) => {
                let own = held.and_then(|held| held.controls.get(control));
                let setting = own.unwrap_or(Setting::Off);
                let what = if let Some(most) = of.most {
                    amount(of.of, setting.amount().unwrap_or(0), most)
                } else {
                    let (number, amount) = chosen(setting);
                    Some(What::Choice {
                        of: of.of,
                        is: if number == 0 { Is::Open } else { flash(number) },
                        amount: amount.and_then(|amount| Real::of(amount, 100)),
                    })
                };
                (what, own.is_some())
            }
            Of::Gobo(_) | Of::Raw(_) => (None, false),
        }
    });
    let shown: Vec<(Option<What>, bool)> = shown.collect();
    let first = shown.first().and_then(|(what, _)| what.clone());
    ChoiceNow {
        mixed: shown.iter().any(|(what, _)| *what != first),
        now: first,
        held: shown.iter().any(|(_, held)| *held),
    }
}

/// The row that gives the group `group` the values from `from` to `to`. `None` for a choice, which has no
/// value between.
pub fn spread(
    group: &str,
    [from, to]: [engine_core::Value; 2],
    patch: &Patch,
) -> Option<show::Row> {
    let what = |value: engine_core::Value| match value {
        engine_core::Value::Intensity(word) => amount(Of::Intensity, word, 100),
        engine_core::Value::Colour(rgb) => colour(rgb),
        engine_core::Value::Position(at) => Some(angles(at, crate::GroupValue::TRAVEL)),
        engine_core::Value::Control(engine_core::ControlValue {
            control,
            setting: Setting::Amount(word),
        }) => {
            let mut lines = patch.controls().lines().iter();
            let line = lines.find(|line| line.control == control);
            amount(
                Of::Control(control),
                word,
                line.map_or(100, |line| line.most),
            )
        }
        engine_core::Value::Gobo(_) | engine_core::Value::Control(_) => None,
    };
    let id = patch.groups().iter().find(|of| of.name == group)?.id;
    Some(show::Row {
        on: [Ref::new(Kind::Group, id)].into(),
        what: what(from)?,
        to: Some(what(to)?),
    })
}

pub(crate) fn amount(of: Of, word: u16, most: u16) -> Option<What> {
    Real::of(word, most).map(|at| What::Amount { of, at })
}

pub(crate) fn colour(rgb: Rgb) -> Option<What> {
    let percent = |word| Real::of(word, 100);
    Some(What::Colour(CueColour {
        red: percent(rgb.red)?,
        green: percent(rgb.green)?,
        blue: percent(rgb.blue)?,
    }))
}

pub(crate) fn angles(at: Position, (pan, tilt): (u16, u16)) -> What {
    What::Position(Place::Angles(CuePosition {
        pan: Real::of(at.pan, pan).unwrap_or_default(),
        tilt: Real::of(at.tilt, tilt).unwrap_or_default(),
    }))
}

/// What the group of `row` holds while no light of it has the value: that of the first head.
pub fn first_of(row: &show::Row, patch: &Patch) -> Option<GroupValue> {
    let on = row.on.iter().find(|on| on.kind == Kind::Group)?;
    let groups = patch.groups();
    let group = groups.iter().find(|of| of.id == on.id)?;
    let mut palette = None;
    let value = match &row.what {
        What::Amount {
            of: Of::Intensity,
            at,
        } => engine_core::Value::Intensity(at.word(100)?),
        What::Amount {
            of: Of::Control(control),
            at,
        } => {
            let mut lines = patch.controls().lines().iter();
            let line = lines.find(|line| line.control == *control);
            engine_core::Value::Control(engine_core::ControlValue {
                control: *control,
                setting: Setting::Amount(at.word(line.map_or(100, |line| line.most))?),
            })
        }
        What::Colour(own) => engine_core::Value::Colour(Rgb {
            red: own.red.word(100)?,
            green: own.green.word(100)?,
            blue: own.blue.word(100)?,
        }),
        What::Position(Place::Angles(own)) => {
            let (pan, tilt) = GroupValue::TRAVEL;
            engine_core::Value::Position(Position {
                pan: own.pan.word(pan)?,
                tilt: own.tilt.word(tilt)?,
            })
        }
        What::PatchPalette { kind, number } => {
            let value = match kind {
                PaletteKind::Colour => engine_core::Value::Colour(patch.colour_palette(*number)?.0),
                PaletteKind::Position => {
                    let at = usize::from(*number).checked_sub(1)?;
                    engine_core::Value::Position(patch.position_palettes().get(at)?.at)
                }
            };
            palette = Some(*number);
            value
        }
        What::Setting {
            of: Of::Control(control),
            setting,
        } => engine_core::Value::Control(engine_core::ControlValue {
            control: *control,
            setting: *setting,
        }),
        What::Amount { .. }
        | What::Choice { .. }
        | What::Palette(_)
        | What::Setting { .. }
        | What::Raw { .. }
        | What::Release(_) => {
            return None;
        }
    };
    Some(GroupValue {
        group: Text::new(group.name)?,
        value,
        palette,
    })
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
                let steps = steps.into_iter().map(|(_, range)| range);
                steps.chain(moving(selected.entry, of, at)).collect()
            }
            Of::Gobo(wheel) => {
                let (at, slots) = fields.wheel(wheel)?;
                name = name.or_else(|| Some(channel(selected.entry, at)?.name.clone()));
                slots
                    .filter_map(|(slot, value)| gobo(selected.entry, at, (wheel, slot), value))
                    .chain(moving(selected.entry, of, at))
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
        part: None,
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
pub(crate) fn same(one: &What, other: &What) -> bool {
    match (one, other) {
        (What::Choice { is: one, .. }, What::Choice { is: other, .. }) => is_same(one, other),
        _ => one == other,
    }
}

pub(crate) fn is_same(one: &Is, other: &Is) -> bool {
    match (one, other) {
        (
            Is::Gobo {
                picture: Some(one), ..
            },
            Is::Gobo {
                picture: Some(other),
                ..
            },
        )
        | (
            Is::Shake {
                picture: Some(one), ..
            },
            Is::Shake {
                picture: Some(other),
                ..
            },
        ) => one == other,
        _ => one == other,
    }
}

/// The lights of a fixture with a control `of` each, and the names of their channels in the file. Empty when
/// the names have only other numbers, as the heads of a bar, and with more than 1 type.
fn lamps(of: Of, fixtures: &[Selected]) -> Vec<(usize, String)> {
    let Of::Control(control) = of else {
        return Vec::new();
    };
    let mut with = fixtures.iter().filter(|one| one.first_with(of).is_some());
    let Some(first) = with.next() else {
        return Vec::new();
    };
    let is_alike =
        |other: &Selected| other.entry.same_type(first.entry) && other.lights == first.lights;
    if !with.all(is_alike) {
        return Vec::new();
    }
    let name = |light: usize| {
        let mut takes = first.entry.fields.get(light)?.controls();
        let (at, _) = takes.find(|(_, take)| take.control == control)?;
        Some((light, channel(first.entry, at)?.name.clone()))
    };
    let lamps: Vec<_> = first
        .lights
        .iter()
        .filter_map(|light| name(*light))
        .collect();
    let words = |name: &str| name.replace(|c: char| c.is_ascii_digit(), "");
    let kinds: BTreeSet<String> = lamps.iter().map(|(_, name)| words(name)).collect();
    if lamps.len() > 1 && kinds.len() == lamps.len() {
        lamps
    } else {
        Vec::new()
    }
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
            part: None,
            name: channel.name.clone(),
            group: raw_group(channel),
            unit: None,
            most: None,
            travel: None,
            ranges: raw_ranges(number, channel),
            has: count,
            from: count,
        })
    })
    .collect()
}

/// Where the operator looks for a channel with no control.
fn raw_group(channel: &Channel) -> ControlGroup {
    let name = channel.name.to_lowercase();
    let has = |words: &[&str]| words.iter().any(|word| name.contains(word));
    let role = channel.role();
    if matches!(role, Function::Gobo | Function::Prism) {
        ControlGroup::Beam
    } else if role == Function::ColorWheel || has(&["color", "colour"]) {
        ControlGroup::Colour
    } else if role == Function::Speed && has(&["pan", "tilt"]) {
        ControlGroup::Position
    } else {
        ControlGroup::Other
    }
}

/// A name of the fixture file as the screen shows it: 1 capital at the start, short forms as they are, and
/// British English.
fn in_words(name: &str) -> String {
    let mut words = String::new();
    for part in name.split_inclusive(|c: char| !c.is_alphabetic()) {
        let mut letters = part.chars();
        let is_a_word = letters.next().is_some_and(char::is_uppercase)
            && part.chars().filter(|c| c.is_alphabetic()).count() > 1
            && letters.all(|c| !c.is_uppercase());
        if is_a_word {
            words.push_str(&part.to_lowercase());
        } else {
            words.push_str(part);
        }
    }
    let words = (words.replace("color", "colour"))
        .replace("stroboscope", "strobe")
        .replace("preprogrammed ", "");
    let mut letters = words.chars();
    letters.next().map_or_else(String::new, |first| {
        first.to_uppercase().chain(letters).collect()
    })
}

/// Each range of `channel`, and Stop 1 time.
fn raw_ranges(number: u16, channel: &Channel) -> Vec<ChoiceRange> {
    let mut stops = false;
    let each = channel.ranges.iter().filter_map(|range| {
        let plain = raw_range(number, range);
        let Some(turn) = turn_of(channel, range) else {
            return Some(plain);
        };
        if turn == Turn::Stop && core::mem::replace(&mut stops, true) {
            return None;
        }
        let values = values_of(channel, range, turn == Turn::Index);
        Some(ChoiceRange {
            name: turn_name(channel, turn),
            amount: values.is_some(),
            values: values.or(plain.values),
            ..plain
        })
    });
    each.collect()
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
        channel: None,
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
        channel: None,
        amount: false,
    }
}

/// How `range` turns the wheel, the gobo or the prism of `channel`. A prism with no preset says it in words.
fn turn_of(channel: &Channel, range: &Range) -> Option<Turn> {
    if let Some(Does::Rotation(turn)) = &range.does {
        return Some(match turn {
            fixture_library::Turn::Stop => Turn::Stop,
            fixture_library::Turn::Indexed => Turn::Index,
            fixture_library::Turn::Clockwise(_) => Turn::Clockwise,
            fixture_library::Turn::CounterClockwise(_) => Turn::CounterClockwise,
        });
    }
    if range.does.is_some() || channel.role() != Function::Prism {
        return None;
    }
    let text = range.label.to_lowercase();
    let has = |words: &[&str]| words.iter().any(|word| text.contains(word));
    if !text.contains("clockwise") {
        None
    } else if has(&["counter", "anti"]) {
        Some(Turn::CounterClockwise)
    } else {
        Some(Turn::Clockwise)
    }
}

/// The name of `turn`. A wheel with slots turns as a whole.
fn turn_name(channel: &Channel, turn: Turn) -> String {
    let has_slots = (channel.ranges.iter()).any(|range| {
        matches!(
            range.does,
            Some(Does::Gobo { .. } | Does::Color(_) | Does::Colors(..))
        )
    });
    let (clockwise, counter) = if has_slots {
        ("Wheel clockwise", "Wheel counter-clockwise")
    } else {
        ("Clockwise", "Counter-clockwise")
    };
    let name = match turn {
        Turn::Stop => "Stop",
        Turn::Index => "Angle",
        Turn::Clockwise => clockwise,
        Turn::CounterClockwise => counter,
    };
    name.to_owned()
}

/// The values of `range` from 0 to 100 %. `always`: also when the file does not say the direction.
fn values_of(channel: &Channel, range: &Range, always: bool) -> Option<[u8; 2]> {
    let up = Band {
        low: range.min,
        high: range.max,
        sense: Sense::Rising,
    };
    let band = sweep(channel, &channel.role(), range).or(always.then_some(up))?;
    Some(match band.sense {
        Sense::Rising => [band.low, band.high],
        Sense::Falling => [band.high, band.low],
    })
}

/// Each shake and each rotation of the wheel or the prism `of` on the field `at`.
pub(crate) fn moving(entry: &Entry, of: Of, at: Field) -> Vec<ChoiceRange> {
    let on = channel(entry, at);
    let Some(on) = on.filter(|on| matches!(on.role(), Function::Gobo | Function::Prism)) else {
        return Vec::new();
    };
    let coarse = match at {
        Field::Byte(at) => at,
        Field::Word(pair) => pair.coarse,
    };
    let number = (entry.taken.index(coarse)).and_then(|at| u16::try_from(at + 1).ok());
    let still = |picture: &Option<String>| {
        let mut slots = (1..).zip(on.ranges.iter().filter(|range| {
            matches!(range.does, Some(Does::Gobo { shakes: false, .. })) || is_open_gobo(range)
        }));
        let same = slots.find(|(_, range)| picture.is_some() && self::picture(range) == *picture);
        same.map(|(slot, _)| slot)
    };
    let mut shakes = 1;
    let mut all: Vec<ChoiceRange> = Vec::new();
    for range in &on.ranges {
        let (is, name) = if let Some(Does::Gobo {
            picture,
            shakes: true,
        }) = &range.does
        {
            shakes += 1;
            let slot = still(picture).unwrap_or(shakes);
            let picture = picture.clone();
            let name = range.label.split(',').next().unwrap_or_default().trim();
            (Is::Shake { picture, slot }, name.replace("Shake", "shake"))
        } else if let Some(turn) = turn_of(on, range) {
            (Is::Turn(turn), turn_name(on, turn))
        } else {
            continue;
        };
        let has_an_amount = matches!(is, Is::Shake { .. } | Is::Turn(Turn::Index));
        let values = values_of(on, range, has_an_amount);
        let range = ChoiceRange {
            picture: picture(range),
            values: values.or(Some([range.min, range.max])),
            channel: number,
            amount: values.is_some(),
            ..choose(of, is, &name)
        };
        if !all.iter().any(|other| other.what == range.what) {
            all.push(range);
        }
    }
    all
}

/// The value of a range of [`moving`] at `amount`, where the full amount is `u16::MAX`. With no amount it is
/// the one in the middle.
pub(crate) fn byte_at([from, to]: [u8; 2], amount: Option<u16>) -> u8 {
    let (from, to) = (i32::from(from), i32::from(to));
    let amount = i32::from(amount.unwrap_or(u16::MAX / 2));
    let full = i32::from(u16::MAX);
    let way = (to - from) * amount;
    let half = if way < 0 { -full / 2 } else { full / 2 };
    u8::try_from(from + (way + half) / full).unwrap_or_default()
}

/// The choice of [`moving`] that has `byte`, with its amount.
fn moving_at(entry: &Entry, of: Of, at: Field, byte: u8) -> Option<What> {
    let ranges = moving(entry, of, at).into_iter();
    let (range, [from, to]) = ranges
        .filter_map(|range| Some((range.values?, range)))
        .map(|(values, range)| (range, values))
        .find(|(_, [from, to])| (*from.min(to)..=*from.max(to)).contains(&byte))?;
    let What::Choice { of, is, .. } = range.what else {
        return None;
    };
    let part = u32::from(byte.abs_diff(from)) * u32::from(u16::MAX);
    let amount = part / u32::from(from.abs_diff(to)).max(1);
    let amount = u16::try_from(amount).ok().filter(|_| range.amount);
    Some(What::Choice {
        of,
        is,
        amount: amount.and_then(|amount| Real::of(amount, 100)),
    })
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
pub(crate) const fn flash(number: u8) -> Is {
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
        match of {
            Of::Intensity => {
                let own = held.and_then(|held| held.intensity);
                // a light with no dimmer shows a colour of the programmer at 100 %, and each colour while
                // nothing gives it an intensity
                let of_hand = held.and_then(|held| held.colour);
                let whole = if self.fields.intensity().is_none() {
                    None
                } else if of_hand.is_some() || self.light.intensity.is_none() {
                    of_hand.or(self.light.colour)
                } else {
                    None
                };
                let whole = whole.map(|colour| if colour == Rgb::BLACK { 0 } else { u16::MAX });
                let word = own.or(whole).or(self.light.intensity).unwrap_or(0);
                (amount(of, word, 100), own.is_some())
            }
            Of::Colour => {
                let own = held.and_then(|held| held.colour);
                (own.or(self.light.colour).and_then(colour), own.is_some())
            }
            Of::Position => {
                let own = held.and_then(|held| held.position);
                let at = own.or(self.light.position);
                let what = at.map(|at| angles(at, travel_of(&self.entry.mode)));
                (what, own.is_some())
            }
            Of::Control(control) => {
                let own = held.and_then(|held| held.controls.get(control));
                let mut takes = self.fields.controls();
                let take = takes.find(|(_, take)| take.control == control);
                let what = take.and_then(|(at, take)| {
                    let shown = || Some(take.read(self.light.controls.get(control)?, at));
                    let (byte, _) = byte_now(at, values)?;
                    moving_at(self.entry, of, at, byte)
                        .or_else(|| self.setting(at, take, own.or_else(shown)?, most))
                });
                let by_byte = take.and_then(|(at, _)| Some(byte_now(at, values)?.1));
                (what, own.is_some() || by_byte == Some(true))
            }
            Of::Gobo(wheel) => {
                let is_held = held.is_some_and(|held| {
                    (held.gobos.get(wheel.index())).is_some_and(|is_held| *is_held)
                });
                let on = self.fields.wheel(wheel).map(|(at, _)| at);
                let by_byte = on.and_then(|at| Some(byte_now(at, values)?.1));
                (self.gobo(wheel, values), is_held || by_byte == Some(true))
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
        let (byte, _) = byte_now(at, values)?;
        let moves = moving_at(self.entry, Of::Gobo(wheel), at, byte);
        if moves.is_some() {
            return moves;
        }
        let ranges = &channel(self.entry, at)?.ranges;
        let on = ranges
            .iter()
            .find(|range| (range.min..=range.max).contains(&byte))?;
        let (slot, value) = slots.find(|(_, value)| (on.min..=on.max).contains(value))?;
        Some(gobo(self.entry, at, (wheel, slot), value)?.what)
    }
}

/// The coarse byte on the field `at`, and whether the programmer has it as a value of the channel.
fn byte_now(at: Field, values: &impl Values) -> Option<(u8, bool)> {
    let word = values.word(at);
    let (channel, byte) = match at {
        Field::Byte(channel) => (channel, word),
        Field::Word(pair) => (pair.coarse, word >> 8),
    };
    Some((u8::try_from(byte).ok()?, values.raw(channel).is_some()))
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
