//! The values of the Programmer, of a cue and of a palette: rows of places with 1 value each. A place in
//! a fixture has priority over the fixture, the fixture over its groups, and a small group over a larger
//! one. Between equal places the later row counts.

use crate::fx::{self, FxRow, Stored};
use crate::{Kind, Of, Place, Ref, What, Which};
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::vec::Vec;
use core::cmp::Reverse;
use engine_core::{ControlSet, CueColour, CuePosition, PaletteKind, Real};
use serde::de::IntoDeserializer;
use serde::de::value::{Error, F64Deserializer};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Values {
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(inline))]
    pub rows: Vec<Row>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "ts", ts(as = "Option<Vec<FxRow>>", optional))]
    pub fx: Vec<FxRow>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Row {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub on: Vec<Ref>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub what: What,
    /// The value of the last place. The places between get the values between.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional, inline))]
    pub to: Option<What>,
}

/// The places in a place: the members of a group in the order of its grid, the parts of a fixture with
/// heads, else nothing.
pub(crate) type Inside<'a> = &'a dyn Fn(Ref) -> Vec<Ref>;

impl Values {
    pub const fn is_empty(&self) -> bool {
        self.rows.is_empty() && self.fx.is_empty()
    }

    /// The values without those that `gone` names on 1 place, and without the rows that then have no place.
    #[must_use]
    pub fn without(&self, gone: impl Fn(Ref, Option<Of>) -> bool) -> Self {
        let mut kept = self.clone();
        kept.rows.retain_mut(|row| {
            let of = row.what.of();
            row.on.retain(|on| !gone(*on, of));
            !row.on.is_empty()
        });
        kept.fx.retain_mut(|row| {
            row.on.retain(|on| !gone(*on, None));
            row.without.retain(|on| !gone(*on, None));
            !row.on.is_empty()
        });
        kept
    }

    /// The values where each fixture of `copies` also gives its values to its copy: `(fixture, copy)`.
    #[must_use]
    pub fn with_copies(&self, copies: &[(u32, u32)]) -> Self {
        let mut all = self.clone();
        let rows = all.rows.iter_mut().map(|row| &mut row.on);
        for on in rows.chain(all.fx.iter_mut().map(|row| &mut row.on)) {
            let of_copies: Vec<Ref> = (copies.iter())
                .flat_map(|&(of, id)| {
                    let same = move |on: &&Ref| on.kind == Kind::Fixture && on.id == of;
                    on.iter().filter(same).map(move |on| Ref { id, ..*on })
                })
                .collect();
            on.extend(of_copies);
        }
        all
    }

    /// Puts each row of `new` after the rows that are there. An older value goes when a new row sets all of
    /// its places, and a place goes out of an older row when it is inside a new place. A colour also
    /// takes the place of the controls `parts`, which are a part of it, and of an FX that drives the colour.
    /// `stored` has the FX of the show.
    pub fn put(&mut self, new: Self, inside: Inside, parts: ControlSet, stored: Stored) {
        for row in new.rows {
            if row.what.of() == Some(Of::Colour) {
                self.take_colour_fx_out(&row.on, inside, stored);
            }
            let covers = leaves(&row.on, inside);
            let over = |place: Ref| -> Vec<Ref> {
                let is_inside = !row.on.contains(&place)
                    && (row.on.iter()).any(|new| {
                        let new = leaves(&[*new], inside);
                        leaves(&[place], inside).is_subset(&new)
                    });
                if is_inside {
                    Vec::new()
                } else {
                    [place].into()
                }
            };
            self.rows = (core::mem::take(&mut self.rows).into_iter())
                .flat_map(|old| {
                    if !replaces(&row.what, &old.what, parts) {
                        [old].into()
                    } else if leaves(&old.on, inside).is_subset(&covers) {
                        Vec::new()
                    } else {
                        old.keep(over, inside)
                    }
                })
                .collect();
            self.rows.push(row);
        }
        for row in new.fx {
            fx::put(&mut self.fx, row, inside);
        }
    }

    /// Puts these values, which a cue shows, over by the values of the next cue `own` (tracking): what `own` sets
    /// wins on each place, what it releases is gone, and the rest stays on. The result has no release. The FX are
    /// not part of it. `expand` gives the rows of a palette in the place of its row, as [`crate::Show::with_palettes`].
    pub fn track(
        &mut self,
        own: &Self,
        inside: Inside,
        parts: ControlSet,
        expand: &dyn Fn(&Row) -> Vec<Row>,
    ) {
        for new in own.rows.iter().flat_map(expand) {
            let covers = leaves(&new.on, inside);
            let over = |old: &What| replaces(&new.what, old, parts);
            self.rows = (core::mem::take(&mut self.rows).into_iter())
                .flat_map(|old| {
                    if leaves(&old.on, inside).is_disjoint(&covers) {
                        return [old].into();
                    }
                    let each = expand(&old);
                    if !each.iter().any(|each| over(&each.what)) {
                        return [old].into();
                    }
                    let stays = |row: Row| {
                        if over(&row.what) {
                            row.keep(|place| without(place, &covers, inside), inside)
                        } else {
                            [row].into()
                        }
                    };
                    each.into_iter().flat_map(stays).collect::<Vec<_>>()
                })
                .collect();
        }
        let set = own.rows.iter().filter(|row| !row.what.is_release());
        self.rows.extend(set.cloned());
    }

    /// The rows that make a cue which shows `self` show what `to` shows, when [`Self::track`] puts them over it:
    /// a value where `to` has another one, and a release where `to` has none. Both are values that cues show.
    pub fn changes(
        &self,
        to: &Self,
        inside: Inside,
        expand: &dyn Fn(&Row) -> Vec<Row>,
    ) -> Vec<Row> {
        // for each smallest place and property: the value as it shows, the one to store, and how near its row is
        type Shown = BTreeMap<(Ref, Of), (What, What, (u8, Reverse<usize>))>;
        let shown = |values: &Self| {
            let mut shown = Shown::new();
            for row in &values.rows {
                for each in expand(row) {
                    for (place, what) in each.each(inside) {
                        let on = leaves(&[place], inside);
                        let near = match (place.kind, place.part) {
                            (Kind::Group, _) => (0, Reverse(on.len())),
                            (_, None) => (1, Reverse(0)),
                            (_, Some(_)) => (2, Reverse(0)),
                        };
                        let Some(of) = what.of() else { continue };
                        // a palette stays a palette
                        let is_palette = matches!(row.what, What::Palette(_));
                        let store = if is_palette { &row.what } else { &what }.clone();
                        for place in on {
                            let is_nearer = |(.., own): &(What, What, _)| *own > near;
                            if !shown.get(&(place, of)).is_some_and(is_nearer) {
                                shown.insert((place, of), (what.clone(), store.clone(), near));
                            }
                        }
                    }
                }
            }
            shown
        };
        let (from, to) = (shown(self), shown(to));
        let keys: BTreeSet<&(Ref, Of)> = from.keys().chain(to.keys()).collect();
        // the palettes first, so that a value beside one wins
        let mut palettes: Vec<Row> = Vec::new();
        let mut values: Vec<Row> = Vec::new();
        for key @ &(place, of) in keys {
            let (before, after) = (from.get(key), to.get(key));
            if before.map(|(what, ..)| what) == after.map(|(what, ..)| what) {
                continue;
            }
            let what = after.map_or(What::Release(of), |(_, store, _)| store.clone());
            let is_palette = matches!(what, What::Palette(_));
            let rows = if is_palette {
                &mut palettes
            } else {
                &mut values
            };
            match rows.iter_mut().find(|row| row.what == what) {
                Some(row) if !row.on.contains(&place) => row.on.push(place),
                Some(_) => {}
                None => rows.push(Row {
                    on: [place].into(),
                    what,
                    to: None,
                }),
            }
        }
        palettes.extend(values);
        palettes
    }

    /// Takes the values of the properties `of` out at the places `on`. `None` is each property and each FX, and
    /// no place is all of them. The other places keep their values.
    pub fn take_out(&mut self, on: &[Ref], of: Option<&[Of]>, inside: Inside) {
        let named =
            |what: &What| of.is_none_or(|of| what.of().is_some_and(|own| of.contains(&own)));
        self.take_rows(on, named, inside);
        if of.is_none() {
            self.take_fx_out(on, inside);
        }
    }

    /// Takes the values that are `named` out at the places `on`, and no place is all of them. The other places
    /// keep their values.
    pub fn take_rows(&mut self, on: &[Ref], named: impl Fn(&What) -> bool, inside: Inside) {
        let gone = leaves(on, inside);
        self.rows = (core::mem::take(&mut self.rows).into_iter())
            .flat_map(|row| {
                if !named(&row.what) {
                    [row].into()
                } else if on.is_empty() {
                    Vec::new()
                } else {
                    row.keep(|place| without(place, &gone, inside), inside)
                }
            })
            .collect();
    }

    /// Takes the FX that drive the colour out at the places `on`: a new colour takes their place.
    pub fn take_colour_fx_out(&mut self, on: &[Ref], inside: Inside, stored: Stored) {
        if !on.is_empty() {
            let is = |fx: &_| fx::drives_colour(fx, stored);
            fx::leave(&mut self.fx, on, is, inside);
        }
    }

    /// Takes the FX out at the places `on`, and no place is all of them.
    pub fn take_fx_out(&mut self, on: &[Ref], inside: Inside) {
        self.take_fx_where(on, |_| true, inside);
    }

    /// As [`Self::take_fx_out`], for the FX that `is` names.
    pub fn take_fx_where(&mut self, on: &[Ref], is: impl Fn(&Which) -> bool, inside: Inside) {
        fx::leave(&mut self.fx, on, is, inside);
    }
}

impl Row {
    /// Each place with its value: `what` at the first one and `to` at the last one. In a spread a group is
    /// its members, and a place that is there 2 times counts 1 time.
    pub fn each(&self, inside: Inside) -> Vec<(Ref, What)> {
        let Some(to) = &self.to else {
            return (self.on.iter())
                .map(|on| (*on, self.what.clone()))
                .collect();
        };
        let mut places = Vec::new();
        for on in &self.on {
            members(*on, inside, &mut places);
        }
        let last = places.len().saturating_sub(1);
        (places.into_iter().enumerate())
            .map(|(at, on)| (on, self.what.between(to, at, last)))
            .collect()
    }

    /// The row with what `stays` leaves of each place. A spread that changes becomes 1 row for each place.
    fn keep(self, stays: impl Fn(Ref) -> Vec<Ref>, inside: Inside) -> Vec<Self> {
        let on: Vec<Ref> = self.on.iter().copied().flat_map(&stays).collect();
        if on == self.on {
            return [self].into();
        }
        let rows = if self.to.is_some() {
            (self.each(inside).into_iter())
                .map(|(place, what)| (stays(place), what))
                .collect()
        } else {
            Vec::from([(on, self.what)])
        };
        (rows.into_iter())
            .filter(|(on, _)| !on.is_empty())
            .map(|(on, what)| Self { on, what, to: None })
            .collect()
    }
}

impl What {
    /// What it sets. `None` for a palette, which can set several things.
    pub const fn of(&self) -> Option<Of> {
        match self {
            Self::Amount { of, .. } | Self::Choice { of, .. } | Self::Setting { of, .. } => {
                Some(*of)
            }
            Self::Colour(_)
            | Self::PatchPalette {
                kind: PaletteKind::Colour,
                ..
            } => Some(Of::Colour),
            Self::Position(_)
            | Self::PatchPalette {
                kind: PaletteKind::Position,
                ..
            } => Some(Of::Position),
            Self::Raw { channel, .. } => Some(Of::Raw(*channel)),
            Self::Release(of) => Some(*of),
            Self::Palette(_) => None,
        }
    }

    pub const fn is_release(&self) -> bool {
        matches!(self, Self::Release(_))
    }

    /// The value at the place `at` of a spread from this value to `to`, whose last place is `last`. A
    /// choice has no value between.
    fn between(&self, to: &Self, at: usize, last: usize) -> Self {
        let real = |from: Real, to: Real| between(from, to, at, last);
        match (self, to) {
            (Self::Amount { of, at: from }, Self::Amount { at: to, .. }) => Self::Amount {
                of: *of,
                at: real(*from, *to),
            },
            (Self::Colour(from), Self::Colour(to)) => Self::Colour(CueColour {
                red: real(from.red, to.red),
                green: real(from.green, to.green),
                blue: real(from.blue, to.blue),
            }),
            (Self::Position(Place::Angles(from)), Self::Position(Place::Angles(to))) => {
                Self::Position(Place::Angles(CuePosition {
                    pan: real(from.pan, to.pan),
                    tilt: real(from.tilt, to.tilt),
                }))
            }
            _ => self.clone(),
        }
    }
}

/// Whether `new` takes the place of `old` on the same place.
fn replaces(new: &What, old: &What, parts: ControlSet) -> bool {
    match (new.of(), old.of()) {
        (Some(Of::Colour), Some(Of::Control(part))) => parts.has(part),
        (Some(new), Some(old)) => new == old,
        (None, None) => new == old,
        _ => false,
    }
}

/// The value at the part `at` of `last` parts from `from` to `to`, to the nearest ten-thousandth.
fn between(from: Real, to: Real, at: usize, last: usize) -> Real {
    const UNIT: f64 = 10_000.0;
    let whole = |of: Real| (of.units() * UNIT + 0.5) as i64;
    let (Ok(at), Ok(last)) = (i64::try_from(at), i64::try_from(last)) else {
        return from;
    };
    if last == 0 {
        return from;
    }
    let way = (whole(to) - whole(from)) * at;
    let value = whole(from) + (2 * way + last).div_euclid(2 * last);
    let read: F64Deserializer<Error> = (value as f64 / UNIT).into_deserializer();
    Real::deserialize(read).unwrap_or(from)
}

/// The smallest places in `on`.
pub fn leaves(on: &[Ref], inside: Inside) -> BTreeSet<Ref> {
    (on.iter())
        .flat_map(|place| {
            let own = inside(*place);
            if own.is_empty() {
                BTreeSet::from([*place])
            } else {
                leaves(&own, inside)
            }
        })
        .collect()
}

/// What stays of `place` without the smallest places `gone`.
fn without(place: Ref, gone: &BTreeSet<Ref>, inside: Inside) -> Vec<Ref> {
    let own = leaves(&[place], inside);
    if own.is_disjoint(gone) {
        [place].into()
    } else if own.is_subset(gone) {
        Vec::new()
    } else {
        (inside(place).into_iter())
            .flat_map(|part| without(part, gone, inside))
            .collect()
    }
}

/// Adds the members of a group, or the place itself, each 1 time.
fn members(on: Ref, inside: Inside, places: &mut Vec<Ref>) {
    let own = if on.kind == Kind::Group {
        inside(on)
    } else {
        Vec::new()
    };
    if own.is_empty() {
        if !places.contains(&on) {
            places.push(on);
        }
    } else {
        for member in own {
            members(member, inside, places);
        }
    }
}
