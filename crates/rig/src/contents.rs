//! The contents of a cue: 1 line for each value or FX with the places that have it, and the removal of values.
//! A cue has values in the old form, by light, and rows, which win. A calculation.
//!
//! Each value goes on the smallest places: a fixture, a part of a fixture, or a group with no fixture. A line
//! then names these places by as few groups as possible.

use crate::choices::{amount, angles, colour, flash, gobos_of, steps_of};
use crate::patch::Parts;
use crate::places::Places;
use crate::{ControlPlace, Patch};
use alloc::borrow::ToOwned;
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::format;
use alloc::string::String;
use alloc::vec::Vec;
use engine_core::{
    Control, Cue, CueChannels, CueEntry, CueValues, Gobo, LightNumber, Lights, PaletteKind,
    Property, Real, Setting, Wheel,
};
use serde::Serialize;
use show::{Draws, Is, Kind, Of, Place, Ref, Row, ValueKind, Values, What, Which};

/// 1 line of the contents of a cue.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Line {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub kind: ValueKind,
    /// The groups, the largest first, then the fixtures and the parts of fixtures.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub on: Vec<Ref>,
    /// How many fixtures have it.
    pub fixtures: u32,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub is: LineIs,
}

/// What a line has.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum LineIs {
    Value {
        #[cfg_attr(feature = "ts", ts(inline))]
        what: What,
        /// The value of the last place of a spread.
        #[serde(skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(optional, inline))]
        to: Option<What>,
        /// The name of the palette that gives the value.
        #[serde(skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(optional))]
        palette: Option<String>,
    },
    Fx {
        key: u32,
        #[cfg_attr(feature = "ts", ts(inline))]
        fx: Which,
    },
}

/// The smallest places of a patch.
struct Leaves<'a> {
    patch: &'a Patch,
    places: Places<'a>,
    /// Those of each fixture, in the order of its lights.
    fixtures: BTreeMap<u32, Vec<Ref>>,
    /// The place of each light, counted from 1, and the light of each place.
    places_of: BTreeMap<u32, Ref>,
    lights_of: BTreeMap<Ref, u32>,
    /// Those of each group, by its id. All is 0 and has no group with no fixture.
    groups: BTreeMap<u32, Vec<Ref>>,
}

impl<'a> Leaves<'a> {
    fn of(patch: &'a Patch) -> Self {
        let places = Places::of(patch);
        let mut all = Self {
            patch,
            places,
            fixtures: BTreeMap::new(),
            places_of: BTreeMap::new(),
            lights_of: BTreeMap::new(),
            groups: BTreeMap::new(),
        };
        for entry in patch.all_entries() {
            let fixture = Ref::new(Kind::Fixture, entry.number.into());
            let mut parts = all.places.inside(fixture);
            if parts.is_empty() {
                parts.push(fixture);
            }
            for (light, place) in Parts::of(entry).lights().zip(&parts) {
                all.places_of.insert(light, *place);
                all.lights_of.insert(*place, light);
            }
            all.fixtures.insert(fixture.id, parts);
        }
        let ids = patch.groups().into_iter().map(|group| group.id);
        for id in core::iter::once(0).chain(ids) {
            let group = Ref::new(Kind::Group, id);
            let mut own = all.under(group);
            if id == 0 {
                own.retain(|place| place.kind == Kind::Fixture);
            }
            all.groups.insert(id, own);
        }
        all
    }

    /// The smallest places of `of`.
    fn under(&self, of: Ref) -> Vec<Ref> {
        // All has its groups with no fixture too, so it is not the one in `groups`
        let known = self.groups.get(&of.id).filter(|_| of.id != 0);
        if let (Kind::Group, None, Some(own)) = (of.kind, of.part, known) {
            return own.clone();
        }
        match (of.kind, of.part) {
            (Kind::Fixture, None) => {
                let own = self.fixtures.get(&of.id).cloned();
                own.unwrap_or_else(|| [of].into())
            }
            (Kind::Group, _) => {
                let inside = self.places.inside(of);
                if inside.is_empty() {
                    return [of].into();
                }
                inside.into_iter().flat_map(|at| self.under(at)).collect()
            }
            _ => [of].into(),
        }
    }

    fn set_of(&self, on: &[Ref]) -> BTreeSet<Ref> {
        on.iter().flat_map(|of| self.under(*of)).collect()
    }

    /// The smallest places of the group `name`.
    fn of_group(&self, name: &str) -> &[Ref] {
        let group = self.patch.groups().into_iter().find(|of| of.name == name);
        let own = group.and_then(|group| self.groups.get(&group.id));
        own.map_or(&[], Vec::as_slice)
    }

    /// Whether the light at `place` shows a value of `of`.
    fn shows(&self, place: Ref, of: Of) -> bool {
        let property = match of {
            Of::Intensity => Property::Intensity,
            Of::Colour => Property::Colour,
            Of::Position => Property::Position,
            Of::Gobo(wheel) => Property::Gobo(wheel),
            Of::Control(control) => Property::Control(control),
            Of::Raw(_) => return true,
        };
        let light = self.lights_of.get(&place);
        let light = light.and_then(|light| LightNumber::new(light - 1, Lights::MOST));
        let fields = light.and_then(|light| self.patch.fields(light));
        fields.is_none_or(|fields| fields.shows(property))
    }

    /// The names of the places `set`, and the number of their fixtures. A part of a fixture that `can` not have
    /// the value goes with the other parts.
    fn named(&self, mut set: BTreeSet<Ref>, can: impl Fn(Ref) -> bool) -> (Vec<Ref>, u32) {
        let ids: BTreeSet<u32> = (set.iter())
            .filter(|place| place.kind == Kind::Fixture)
            .map(|place| place.id)
            .collect();
        let count = u32::try_from(ids.len()).unwrap_or(u32::MAX);
        for id in &ids {
            let parts = self.fixtures.get(id).map_or(&[][..], Vec::as_slice);
            if parts.iter().all(|part| set.contains(part) || !can(*part)) {
                set.extend(parts);
            }
        }
        let mut groups: Vec<(&u32, &Vec<Ref>)> = self.groups.iter().collect();
        // the sort keeps All before a group with the same places
        groups.sort_by_key(|(_, own)| core::cmp::Reverse(own.len()));
        let mut names = Vec::new();
        for (&id, own) in groups {
            let is_empty = own.first().is_none_or(|first| first.kind == Kind::Group);
            if is_empty || own.len() > set.len() || !own.iter().all(|place| set.contains(place)) {
                continue;
            }
            for place in own {
                set.remove(place);
            }
            if id == 0 {
                set.retain(|place| place.kind != Kind::Group);
            }
            names.push(Ref::new(Kind::Group, id));
        }
        let mut whole = BTreeSet::new();
        for place in &set {
            let fixture = Ref {
                part: None,
                ..*place
            };
            let parts = self.fixtures.get(&place.id);
            let is_whole = place.kind == Kind::Fixture
                && parts.is_some_and(|parts| parts.iter().all(|part| set.contains(part)));
            if !is_whole {
                names.push(*place);
            } else if whole.insert(fixture) {
                names.push(fixture);
            }
        }
        (names, count)
    }

    fn kind_of(&self, of: Of) -> ValueKind {
        match of {
            Of::Intensity => ValueKind::Intensity,
            Of::Colour => ValueKind::Colour,
            Of::Position => ValueKind::Position,
            Of::Gobo(_) | Of::Raw(_) => ValueKind::Beam,
            Of::Control(control) => {
                let mut lines = self.patch.controls().lines().iter();
                match lines
                    .find(|line| line.control == control)
                    .map(|line| line.place)
                {
                    Some(ControlPlace::Intensity) => ValueKind::Intensity,
                    Some(ControlPlace::Colour) => ValueKind::Colour,
                    Some(ControlPlace::Position) => ValueKind::Position,
                    Some(ControlPlace::Beam) | None => ValueKind::Beam,
                }
            }
        }
    }

    /// The kind of what the FX drives.
    fn kind_of_fx(&self, which: &Which, show: &show::Show) -> ValueKind {
        let fx = match which {
            Which::Off => return ValueKind::StopFx,
            Which::Own(fx) => Some(fx),
            Which::Stored(id) => show.fx(*id).map(|stored| &stored.fx),
        };
        let Some(fx) = fx else {
            return ValueKind::Colour;
        };
        let moves = |layer: &show::Layer| matches!(layer.draws, Draws::Move(_));
        match fx.drives.first() {
            _ if fx.drives.contains(&Of::Colour) => ValueKind::Colour,
            Some(of) => self.kind_of(*of),
            None if fx.layers.iter().any(moves) => ValueKind::Position,
            None => ValueKind::Colour,
        }
    }

    /// Each value in the old form of the light at `place`, with the name of its palette.
    fn old_values(&self, place: Ref, values: &CueValues) -> Vec<(Of, What, Option<String>)> {
        let light = self.lights_of.get(&place);
        let light = light.and_then(|light| LightNumber::new(light - 1, Lights::MOST));
        let name = |kind, number| {
            let name = self.patch.palette_name(kind, number);
            name.map(|name| name.as_str().to_owned())
        };
        let mut all = Vec::new();
        if let Some(at) = values.intensity {
            let of = Of::Intensity;
            all.push((of, What::Amount { of, at }, None));
        }
        let palette = values.colour_palette;
        let of_palette = palette.and_then(|number| {
            let (rgb, _) = self.patch.colour_palette(number)?;
            colour(rgb)
        });
        if let Some(what) = of_palette.or_else(|| values.colour.map(What::Colour)) {
            let palette = palette.and_then(|number| name(PaletteKind::Colour, number));
            all.push((Of::Colour, what, palette));
        }
        let palette = values.position_palette;
        let of_palette = palette.and_then(|number| {
            let light = light?;
            let at = self.patch.position_in(number, light)?;
            Some(angles(at, self.patch.travel(light)))
        });
        let own = values.position.map(|at| What::Position(Place::Angles(at)));
        if let Some(what) = of_palette.or(own) {
            let palette = palette.and_then(|number| name(PaletteKind::Position, number));
            all.push((Of::Position, what, palette));
        }
        let fixture = self.places.fixture(place).ok();
        let fields = fixture.and_then(|(entry, lights)| {
            let fields = entry.fields.get(*lights.first()?)?;
            Some((entry, fields))
        });
        for (number, slot) in (1..).zip(values.gobos) {
            let Some((wheel, slot)) = Wheel::new(number).zip(slot) else {
                continue;
            };
            let gobo = Gobo { wheel, slot };
            let of = Of::Gobo(wheel);
            let ranges = fields.map(|(entry, fields)| gobos_of(entry, fields));
            let range = ranges.and_then(|ranges| ranges.into_iter().find(|(own, _)| *own == gobo));
            let what = range.map_or_else(
                || What::Choice {
                    of,
                    is: Is::Gobo {
                        picture: None,
                        slot,
                    },
                    amount: None,
                },
                |(_, range)| range.what,
            );
            all.push((of, what, None));
        }
        for control in values.controls.held().iter() {
            let Some(setting) = values.controls.get(control) else {
                continue;
            };
            let what = self.control_value(control, setting, fields);
            all.extend(what.map(|what| (Of::Control(control), what, None)));
        }
        all
    }

    fn control_value(
        &self,
        control: Control,
        setting: Setting,
        fields: Option<(&crate::patch::Entry, &crate::LightFields)>,
    ) -> Option<What> {
        let of = Of::Control(control);
        let choice = |is, amount| Some(What::Choice { of, is, amount });
        let step = match setting {
            Setting::Amount(word) => {
                let mut lines = self.patch.controls().lines().iter();
                let line = lines.find(|line| line.control == control);
                return amount(of, word, line.map_or(100, |line| line.most));
            }
            Setting::Off => return choice(Is::Open, None),
            Setting::Step(step) | Setting::In { step, .. } => step.get(),
        };
        let range = fields.and_then(|(entry, fields)| {
            let (at, take) = fields
                .controls()
                .find(|(_, take)| take.control == control)?;
            let steps = steps_of(entry, at, take).into_iter();
            steps
                .map(|(number, range)| (number, range.what))
                .find(|(number, _)| *number == step)
        });
        let is = match range {
            Some((_, What::Choice { is, .. })) => is,
            _ => flash(step),
        };
        let part = if let Setting::In { .. } = setting {
            setting.amount().and_then(|word| Real::of(word, 100))
        } else {
            None
        };
        choice(is, part)
    }
}

/// The values of the old form on each smallest place: those of the group entries, then those of the head
/// entries over them.
fn old_by_place(leaves: &Leaves, light: &Cue) -> BTreeMap<Ref, CueValues> {
    let parts = leaves.patch.controls().parts();
    let mut all: BTreeMap<Ref, CueValues> = BTreeMap::new();
    for entry in light.groups() {
        for place in leaves.of_group(entry.group.as_str()) {
            let below = all.entry(*place).or_default();
            *below = below.with_held(&entry.values, parts);
        }
    }
    for entry in light.as_slice() {
        for number in entry.light..entry.light.saturating_add(entry.count) {
            if let Some(place) = leaves.places_of.get(&number) {
                let below = all.entry(*place).or_default();
                *below = below.with_held(&entry.values, parts);
            }
        }
    }
    all
}

/// The value of each property on each smallest place.
#[derive(Default)]
struct Held {
    /// Each value 1 time: what its line has.
    values: Vec<LineIs>,
    /// The place of a value in `values`, by what makes it one line.
    seen: BTreeMap<String, usize>,
    on: BTreeMap<(Of, Ref), usize>,
}

impl Held {
    fn value(&mut self, same: String, is: impl FnOnce() -> LineIs) -> usize {
        *self.seen.entry(same).or_insert_with(|| {
            self.values.push(is());
            self.values.len() - 1
        })
    }

    fn set(&mut self, of: Of, place: Ref, value: usize, patch: &Patch) {
        // a colour is complete, so no part of a colour below it stays
        if of == Of::Colour {
            for part in patch.controls().parts().iter() {
                self.on.remove(&(Of::Control(part), place));
            }
        }
        self.on.insert((of, place), value);
    }
}

/// The lines of `cue` on `patch`, by kind.
pub fn contents(show: &show::Show, cue: &show::Cue, patch: &Patch) -> Vec<Line> {
    let leaves = Leaves::of(patch);
    let mut held = Held::default();
    for (place, values) in old_by_place(&leaves, &cue.light) {
        for (of, what, palette) in leaves.old_values(place, &values) {
            // each head has its own position in a position palette
            let same = match (&palette, of) {
                (Some(name), Of::Position) => format!("position palette {name}"),
                _ => format!("{what:?} {palette:?}"),
            };
            let is = || LineIs::Value {
                what,
                to: None,
                palette,
            };
            let value = held.value(same, is);
            held.set(of, place, value, patch);
        }
    }
    for channels in cue.light.channels() {
        let last = channels.channel.saturating_add(channels.count);
        for channel in channels.channel..last {
            let what = What::Raw {
                channel,
                value: channels.value,
            };
            let value = held.value(format!("{what:?} None"), || LineIs::Value {
                what,
                to: None,
                palette: None,
            });
            let fixture = Ref::new(Kind::Fixture, channels.fixture.into());
            for place in leaves.under(fixture) {
                held.set(Of::Raw(channel), place, value, patch);
            }
        }
    }

    // the rows in the order in which each one takes the place of those before
    let inside = |of| leaves.places.inside(of);
    let mut rows = Vec::new();
    for (at, row) in cue.values.rows.iter().enumerate() {
        for (place, what) in row.each(&inside) {
            rows.push((leaves.places.rank(place), at, place, what));
        }
    }
    rows.sort_by_key(|(rank, ..)| *rank);
    for (_, at, place, what) in rows {
        let Some(row) = cue.values.rows.get(at) else {
            continue;
        };
        let palette = if let What::Palette(id) = what {
            show.palette(id)
        } else {
            None
        };
        let name = if let What::PatchPalette { kind, number } = what {
            patch
                .palette_name(kind, number)
                .map(|name| name.as_str().to_owned())
        } else {
            palette.map(|palette| palette.name.as_str().to_owned())
        };
        let same = match &row.to {
            Some(_) => format!("row {at}"),
            None => format!("{what:?} {name:?}"),
        };
        let value = held.value(same, || LineIs::Value {
            what: row.what.clone(),
            to: row.to.clone(),
            palette: name.clone(),
        });
        let own = match palette {
            Some(palette) => palette.values.iter().filter_map(What::of).collect(),
            None => Vec::from_iter(what.of()),
        };
        for of in own {
            // a channel is one of the whole fixture
            let on = if let Of::Raw(_) = of {
                Ref {
                    part: None,
                    ..place
                }
            } else {
                place
            };
            for place in leaves.under(on) {
                held.set(of, place, value, patch);
            }
        }
    }

    let mut lines: BTreeMap<(ValueKind, usize), (BTreeSet<Ref>, BTreeSet<Of>)> = BTreeMap::new();
    for ((of, place), value) in &held.on {
        let line = lines.entry((leaves.kind_of(*of), *value)).or_default();
        line.0.insert(*place);
        line.1.insert(*of);
    }
    let mut all: Vec<Line> = (lines.into_iter())
        .filter_map(|((kind, value), (set, properties))| {
            let can = |place| properties.iter().any(|of| leaves.shows(place, *of));
            let (on, fixtures) = leaves.named(set, can);
            let is = held.values.get(value)?.clone();
            Some(Line {
                kind,
                on,
                fixtures,
                is,
            })
        })
        .collect();
    for row in &cue.values.fx {
        let without = leaves.set_of(&row.without);
        let mut set = leaves.set_of(&row.on);
        set.retain(|place| !without.contains(place));
        let (named, fixtures) = leaves.named(set, |_| true);
        all.push(Line {
            kind: leaves.kind_of_fx(&row.fx, show),
            on: if without.is_empty() {
                row.on.clone()
            } else {
                named
            },
            fixtures,
            is: LineIs::Fx {
                key: row.key,
                fx: row.fx.clone(),
            },
        });
    }
    all.sort_by_key(|line| line.kind);
    all
}

/// What [`take_out`] takes: the values and the FX of `kinds`, and no kind is all of them. With `values_only`
/// each FX stays. With `of` only the values that set one of these go, and each FX stays.
#[derive(Clone, Copy, Debug)]
pub struct Taken<'a> {
    pub kinds: &'a [ValueKind],
    pub values_only: bool,
    pub of: &'a [Of],
}

/// `cue` without what `which` says on the places `on`. No place is all of them. A palette goes when 1 of its
/// values goes.
pub fn take_out(
    show: &show::Show,
    cue: &show::Cue,
    on: &[Ref],
    which: &Taken,
    patch: &Patch,
) -> show::Cue {
    let leaves = Leaves::of(patch);
    let gone = leaves.set_of(on);
    let is_gone = |place: &Ref| on.is_empty() || gone.contains(place);
    let goes = |kind| which.kinds.is_empty() || which.kinds.contains(&kind);
    let goes_of = |of| (which.of.is_empty() || which.of.contains(&of)) && goes(leaves.kind_of(of));
    let named = |what: &What| {
        if let What::Palette(id) = what {
            let palette = show.palette(*id);
            let mut own = palette.into_iter().flat_map(|palette| &palette.values);
            which.kinds.is_empty() && which.of.is_empty()
                || own.any(|what| what.of().is_some_and(goes_of))
        } else {
            what.of().is_some_and(goes_of)
        }
    };
    let inside = |of| leaves.places.inside(of);
    let mut values: Values = cue.values.clone();
    values.take_rows(on, named, &inside);
    let fx_stay = which.values_only || !which.of.is_empty();
    let goes_fx = |fx: &Which| !fx_stay && goes(leaves.kind_of_fx(fx, show));
    values.take_fx_where(on, goes_fx, &inside);

    let strip = |mut values: CueValues| {
        if goes_of(Of::Intensity) {
            values.intensity = None;
        }
        if goes_of(Of::Colour) {
            (values.colour, values.colour_palette) = (None, None);
        }
        if goes_of(Of::Position) {
            (values.position, values.position_palette) = (None, None);
        }
        for (number, slot) in (1..).zip(&mut values.gobos) {
            if Wheel::new(number).is_some_and(|wheel| goes_of(Of::Gobo(wheel))) {
                *slot = None;
            }
        }
        for control in values.controls.held().iter() {
            if goes_of(Of::Control(control)) {
                values.controls.set(control, None);
            }
        }
        values
    };
    // A group entry that stays on a part of its group becomes head entries, and so does each one that shares
    // a light with it, so that their order stays.
    let groups = cue.light.groups();
    let mut split: BTreeSet<Ref> = BTreeSet::new();
    let mut single = BTreeSet::new();
    for (at, entry) in groups.iter().enumerate() {
        let own = leaves.of_group(entry.group.as_str());
        let is_partial = own.iter().any(&is_gone) && !own.iter().all(&is_gone);
        if is_partial && strip(entry.values) != entry.values {
            single.insert(at);
            split.extend(own);
        }
    }
    let mut more = !split.is_empty();
    while more {
        more = false;
        for (at, entry) in groups.iter().enumerate() {
            let own = leaves.of_group(entry.group.as_str());
            if !single.contains(&at) && own.iter().any(|place| split.contains(place)) {
                single.insert(at);
                split.extend(own);
                more = true;
            }
        }
    }
    let (mut stay, mut apart) = (Vec::new(), Vec::new());
    for (at, entry) in groups.iter().enumerate() {
        let mut entry = *entry;
        if single.contains(&at) {
            apart.push(entry);
            continue;
        }
        if leaves.of_group(entry.group.as_str()).iter().all(&is_gone) {
            entry.values = strip(entry.values);
        }
        if entry.values != CueValues::default() {
            stay.push(entry);
        }
    }
    let heads = Cue::default()
        .with_groups(apart)
        .with_entries(cue.light.as_slice().to_vec());
    let mut by_light: BTreeMap<u32, CueValues> = (old_by_place(&leaves, &heads).into_iter())
        .filter_map(|(place, values)| {
            let values = if is_gone(&place) {
                strip(values)
            } else {
                values
            };
            Some((*leaves.lights_of.get(&place)?, values))
        })
        .collect();
    by_light.retain(|_, values| *values != CueValues::default());
    let mut entries: Vec<CueEntry> = Vec::new();
    for (light, values) in by_light {
        match entries.last_mut() {
            Some(last) if last.values == values && last.light + last.count == light => {
                last.count += 1;
            }
            _ => entries.push(CueEntry {
                light,
                count: 1,
                values,
            }),
        }
    }
    // 1 entry for each channel, so that 1 channel of a run can go
    let each_channel = |run: &CueChannels| {
        let run = *run;
        (0..run.count).map(move |at| CueChannels {
            channel: run.channel.saturating_add(at),
            count: 1,
            ..run
        })
    };
    let channels: Vec<_> = (cue.light.channels().iter())
        .flat_map(each_channel)
        .filter(|channels| {
            let fixture = Ref::new(Kind::Fixture, channels.fixture.into());
            !goes_of(Of::Raw(channels.channel)) || !leaves.under(fixture).iter().all(&is_gone)
        })
        .collect();
    let light = (cue.light.as_ref().clone())
        .with_groups(stay)
        .with_entries(entries)
        .with_channels(channels);
    show::Cue {
        light: alloc::sync::Arc::new(light),
        values,
        ..cue.clone()
    }
}

/// `light`, the old form of a cue, without each channel value on a channel that a value of `rows` changes. A
/// channel value has priority over each other value, so it would hide the new one. `None` when none goes.
pub fn without_replaced_channels(light: &Cue, rows: &[Row], patch: &Patch) -> Option<Cue> {
    if light.channels().is_empty() {
        return None;
    }
    let leaves = Leaves::of(patch);
    let mut gone = BTreeSet::new();
    for row in rows {
        let property = match row.what.of() {
            Some(Of::Intensity) => Property::Intensity,
            Some(Of::Colour) => Property::Colour,
            Some(Of::Position) => Property::Position,
            Some(Of::Gobo(wheel)) => Property::Gobo(wheel),
            Some(Of::Control(control)) => Property::Control(control),
            Some(Of::Raw(_)) | None => continue,
        };
        for place in leaves.set_of(&row.on) {
            if let Some(light) = leaves.lights_of.get(&place) {
                gone.extend(patch.channels_moved(*light, property));
            }
        }
    }
    let mut channels: BTreeMap<u32, u8> = patch.bind_channels(light).ok()?.into_iter().collect();
    let count = channels.len();
    channels.retain(|at, _| !gone.contains(at));
    (channels.len() != count).then(|| {
        let left = patch.cue_channels(|at| channels.get(&u32::try_from(at).ok()?).copied());
        light.clone().with_channels(left)
    })
}
