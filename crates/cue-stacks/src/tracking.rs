//! Tracking: a cue stores only what changes. What it shows is what the cues before it in the list set, with its
//! own values on top. This is the 1 place that calculates it. Only calculations.

use crate::compile::fx_tracked;
use crate::fx::RowFx;
use alloc::boxed::Box;
use alloc::collections::BTreeSet;
use alloc::vec::Vec;
use engine_core::{CueShows, Refusal};
use rig::{Patch, Places, contents};
use show::{Contained, Fx, FxRow, Kind, Of, Ref, Row, Values, What};

/// A cue as it plays: its settings, with its complete values, FX and cue stacks.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Look {
    pub(crate) cue: show::Cue,
    /// The FX of `cue` as they join: what a later cue took from an earlier one is out of it.
    pub(crate) rows: Box<[RowFx]>,
}

/// What each cue of the cue stack `stack` shows, Cue 1 first, by the id of the cue.
pub(crate) fn looks(
    things: &show::Show,
    stack: u16,
    patch: &Patch,
    places: &Places<'_>,
) -> Result<Vec<(u32, Look)>, Refusal> {
    let on = On {
        things,
        patch,
        places,
    };
    let mut before = Tracked::default();
    let cues = things.cues(stack);
    cues.map(|(id, cue)| Ok((id, before.step(cue, &on)?)))
        .collect()
}

/// What each cue of the cue stack `stack` has as it plays, by the id of the cue. `looks` are its [`looks`], and
/// `light_of` gives the lights of a cue.
pub(crate) fn shows<'a>(
    things: &show::Show,
    stack: u16,
    look_of: &dyn Fn(u32) -> Option<&'a Look>,
    light_of: &dyn Fn(u32) -> Option<&'a engine_core::Cue>,
    patch: &Patch,
    places: &Places<'_>,
) -> Vec<(u32, CueShows)> {
    let inside = |of| places.inside(of);
    let fixtures = patch.fixtures();
    let cues: Vec<_> = things.cues(stack).collect();
    let shows = |(at, &(id, _)): (usize, &(u32, &show::Cue))| {
        let look = look_of(id)?;
        let running =
            (look.cue.values.fx.iter().zip(&look.rows)).filter(|(_, row)| row.fx.is_some());
        let mut on: BTreeSet<u16> = BTreeSet::new();
        let mut fx = Vec::new();
        for (source, row) in running {
            let of_fx = places_of(row, &inside).into_iter();
            on.extend(
                of_fx
                    .filter(|place| place.kind == Kind::Fixture)
                    .filter_map(|place| u16::try_from(place.id).ok()),
            );
            let upto = cues.get(..=at).unwrap_or_default().iter().rev();
            let mut stored = upto.filter_map(|(id, cue)| Some((*id, stored(cue, source)?.key)));
            fx.extend(stored.next());
        }
        if let Some(light) = light_of(id) {
            on.extend(light.channels().iter().map(|channel| channel.fixture));
            let lit = fixtures.iter().filter(|each| {
                (light.as_slice().iter()).any(|entry| {
                    entry.light < each.first.saturating_add(each.lights)
                        && each.first < entry.light.saturating_add(entry.count)
                })
            });
            on.extend(lit.map(|each| each.fixture));
        }
        let shows = CueShows {
            fixtures: on.into_iter().collect(),
            fx,
            contains: look.cue.contains.iter().map(|each| each.stack).collect(),
        };
        Some((id, shows))
    };
    cues.iter().enumerate().filter_map(shows).collect()
}

/// The FX of `cue` itself that is the FX `row`.
fn stored<'a>(cue: &'a show::Cue, row: &FxRow) -> Option<&'a FxRow> {
    (cue.values.fx.iter()).find(|own| (&own.on, &own.fx) == (&row.on, &row.fx))
}

/// Cue only: each cue of the cue stack `stack` that `wanted` has a look for shows that look. The answer has
/// the cues that need other values of their own for it.
pub(crate) fn kept<'a>(
    things: &show::Show,
    stack: u16,
    wanted: &dyn Fn(u32) -> Option<&'a Look>,
    patch: &Patch,
    places: &Places<'_>,
) -> Result<Vec<(u32, show::Cue)>, Refusal> {
    let on = On {
        things,
        patch,
        places,
    };
    let mut before = Tracked::default();
    let mut others = Vec::new();
    for (id, cue) in things.cues(stack) {
        let mut own = cue.clone();
        if let Some(want) = wanted(id) {
            before.keep(&mut own, want, &on)?;
        }
        before.step(&own, &on)?;
        if own != *cue {
            others.push((id, own));
        }
    }
    Ok(others)
}

/// The number of the cue of the cue stack `stack` from which its cue `number` has a value (tracking): the last cue
/// up to it whose own lights `gives` takes. `number` when none does, as for a value of a cue stack that it contains.
pub fn comes_from(
    things: &show::Show,
    (stack, number): (u16, u16),
    patch: &Patch,
    gives: &dyn Fn(&engine_core::Cue) -> bool,
) -> u16 {
    let places = Places::of(patch);
    let upto: Vec<_> = things.cues(stack).take(number.into()).collect();
    let found = upto.iter().rposition(|(_, cue)| {
        let rows = rig::lower(&things.with_palettes(&cue.values), &places);
        rows.cue(patch).is_ok_and(|light| gives(&light))
    });
    found
        .and_then(|at| u16::try_from(at + 1).ok())
        .unwrap_or(number)
}

/// The values `new` in the place of the own values of the cue `id`: what this cue releases stays released,
/// where `new` has no value. The programmer holds no release, so Update would lose it.
pub fn releasing(things: &show::Show, id: u32, patch: &Patch, mut new: Values) -> Values {
    let places = Places::of(patch);
    let rows = things.cue(id).into_iter().flat_map(|cue| &cue.values.rows);
    let mut kept = Values {
        rows: rows.filter(|row| row.what.is_release()).cloned().collect(),
        fx: Vec::new(),
    };
    let expand = |row: &Row| {
        let alone = Values {
            rows: [row.clone()].into(),
            fx: Vec::new(),
        };
        things.with_palettes(&alone).rows
    };
    kept.track(
        &new,
        &|of| places.inside(of),
        patch.controls().parts(),
        &expand,
    );
    let releases = kept.rows.into_iter().filter(|row| row.what.is_release());
    new.rows.extend(releases);
    new
}

/// What a cue has from the cues before it in its cue stack.
#[derive(Debug, Default)]
pub struct Earlier {
    /// For each earlier cue with something that still shows: its id, and its values and FX that show. The
    /// nearest cue is first.
    pub from: Vec<(u32, Values)>,
    /// Whether the cue shows something other than the cue before it.
    pub changes: bool,
}

/// What the cue `id` has from the cues before it, on `patch`. Nothing for a cue that is not there.
pub fn earlier(things: &show::Show, id: u32, patch: &Patch) -> Result<Earlier, Refusal> {
    let Some(of) = things.cue(id) else {
        return Ok(Earlier::default());
    };
    let places = Places::of(patch);
    let on = On {
        things,
        patch,
        places: &places,
    };
    let expand = |row: &Row| {
        let alone = Values {
            rows: [row.clone()].into(),
            fx: Vec::new(),
        };
        things.with_palettes(&alone).rows
    };
    let parts = patch.controls().parts();
    let inside = |of| places.inside(of);
    let mut before = Tracked::default();
    let mut shown: Option<show::Cue> = None;
    let mut from: Vec<(u32, &show::Cue, Values)> = Vec::new();
    for (each, cue) in things.cues(of.stack) {
        let look = before.step(cue, &on)?;
        // what this cue sets ends what the cues before it set there
        let own = things.with_palettes(&cue.values).rows;
        let taken = (own.iter().chain(&before.ends)).filter_map(|row| {
            Some(Row {
                on: row.on.clone(),
                what: What::Release(row.what.of()?),
                to: None,
            })
        });
        let taken = Values {
            rows: taken.collect(),
            fx: Vec::new(),
        };
        for (.., values) in &mut from {
            let left = contents::without_replaced_channels(core::mem::take(values), &own, patch);
            *values = left;
            values.track(&taken, &inside, parts, &expand);
        }
        if each != id {
            let mut values = Values::default();
            values.track(&cue.values, &inside, parts, &expand);
            from.push((each, cue, values));
            shown = Some(look.cue);
            continue;
        }
        let nothing = Values::default();
        let (values, fx, contains) = match &shown {
            Some(cue) => (
                &cue.values,
                cue.values.fx.as_slice(),
                cue.contains.as_slice(),
            ),
            None => (&nothing, [].as_slice(), [].as_slice()),
        };
        let same_fx =
            |a: &FxRow, b: &FxRow| (&a.on, &a.without, &a.fx) == (&b.on, &b.without, &b.fx);
        let changes = !values
            .changes(&look.cue.values, &inside, &expand)
            .is_empty()
            || fx.len() != look.cue.values.fx.len()
            || !(fx.iter().zip(&look.cue.values.fx)).all(|(a, b)| same_fx(a, b))
            || contains != look.cue.contains.as_slice();
        // an FX that it does not store itself comes from the last cue that stores it
        for row in &look.cue.values.fx {
            if stored(cue, row).is_some() {
                continue;
            }
            let mut before = from.iter_mut().rev();
            if let Some((.., values)) = before.find(|(_, cue, _)| stored(cue, row).is_some()) {
                values.fx.push(row.clone());
            }
        }
        let from = (from.into_iter().rev())
            .filter(|(.., values)| !values.rows.is_empty() || !values.fx.is_empty())
            .map(|(id, _, values)| (id, values))
            .collect();
        return Ok(Earlier { from, changes });
    }
    Ok(Earlier::default())
}

/// What the calculation reads.
struct On<'a> {
    things: &'a show::Show,
    patch: &'a Patch,
    places: &'a Places<'a>,
}

/// What the cues up to one cue of a cue stack set.
#[derive(Clone, Default)]
struct Tracked {
    values: Values,
    fx: Vec<(FxRow, RowFx)>,
    contains: Vec<Contained>,
    /// The releases for the cue stacks that came in with the last cue.
    ends: Vec<Row>,
}

impl Tracked {
    /// Puts `cue`, the next cue of the list, over it, and gives what this cue shows.
    fn step(&mut self, cue: &show::Cue, on: &On<'_>) -> Result<Look, Refusal> {
        let On {
            things,
            patch,
            places,
        } = *on;
        let expand = |row: &Row| {
            let alone = Values {
                rows: [row.clone()].into(),
                fx: Vec::new(),
            };
            things.with_palettes(&alone).rows
        };
        let parts = patch.controls().parts();
        let inside = |of| places.inside(of);
        let stored = |id| Some(things.fx(id)?.fx.clone());

        // a cue stack that comes in here wins over what the cues before it set
        let mut ends = Values::default();
        let comes = |each: &&Contained| {
            !each.release && !self.contains.iter().any(|old| old.stack == each.stack)
        };
        for each in cue.contains.iter().filter(comes) {
            let mut seen = BTreeSet::new();
            releases_of(things, each.stack, &stored, &mut seen, &mut ends.rows);
        }
        self.values.track(&ends, &inside, parts, &expand);
        let own = things.with_palettes(&cue.values).rows;
        let values = core::mem::take(&mut self.values);
        self.values = contents::without_replaced_channels(values, &own, patch);
        self.values.track(&cue.values, &inside, parts, &expand);

        let carried = (self.contains.iter())
            .filter(|old| !cue.contains.iter().any(|own| own.stack == old.stack));
        self.contains = (cue.contains.iter().filter(|own| !own.release))
            .chain(carried)
            .copied()
            .collect();

        let own_fx = (cue.values.fx.iter()).filter_map(|row| {
            let mut bound = RowFx::all(core::slice::from_ref(row), &stored).into_vec();
            Some((row.clone(), bound.pop()?))
        });
        let releases: Vec<&Row> = (cue.values.rows.iter().chain(&ends.rows))
            .filter(|row| row.what.is_release())
            .collect();
        let light = (!self.fx.is_empty())
            .then(|| rig::lower(&things.with_palettes(&cue.values), places).cue(patch))
            .transpose()?;
        let carried = core::mem::take(&mut self.fx);
        self.fx = fx_tracked(own_fx.collect(), carried, (light, &releases), patch)?;

        let (sources, rows): (Vec<_>, Vec<_>) = self.fx.iter().cloned().unzip();
        let cue = show::Cue {
            values: Values {
                rows: self.values.rows.clone(),
                fx: sources,
            },
            contains: self.contains.clone(),
            ..cue.clone()
        };
        let rows = rows.into();
        self.ends = ends.rows.to_vec();
        Ok(Look { cue, rows })
    }

    /// Gives `own`, the next cue of the list, the values of its own with which it shows `want`.
    fn keep(&self, own: &mut show::Cue, want: &Look, on: &On<'_>) -> Result<(), Refusal> {
        let inside = |of| on.places.inside(of);
        let shows = |own: &show::Cue| self.clone().step(own, on);

        // the cue stacks
        let got = shows(own)?.cue.contains;
        let lacks = |list: &[Contained], stack| !list.iter().any(|each| each.stack == stack);
        let back = (want.cue.contains.iter()).filter(|each| lacks(&got, each.stack));
        let gone = (got.iter())
            .filter(|each| lacks(&want.cue.contains, each.stack))
            .map(|each| Contained {
                release: true,
                ..*each
            });
        for each in back.copied().chain(gone) {
            own.contains.retain(|old| old.stack != each.stack);
            own.contains.push(each);
        }

        // the FX that it did not show
        let got = shows(own)?;
        for row in got.rows.iter().filter(|row| !has(&want.rows, row)) {
            let places = places_of(row, &inside);
            // a release of any property ends No FX
            let of: Vec<Of> = if row.fx.is_some() {
                row.sets().collect()
            } else {
                [Of::Intensity].into()
            };
            own.values.rows.extend(of.into_iter().map(|of| Row {
                on: places.clone(),
                what: What::Release(of),
                to: None,
            }));
        }

        // the values
        let got = shows(own)?.cue.values;
        let expand = |row: &Row| {
            let alone = Values {
                rows: [row.clone()].into(),
                fx: Vec::new(),
            };
            on.things.with_palettes(&alone).rows
        };
        let changes = got.changes(&want.cue.values, &inside, &expand);
        own.values.rows.extend(changes);

        // the FX that it showed
        let got = shows(own)?;
        for (source, row) in want.cue.values.fx.iter().zip(&want.rows) {
            if has(&got.rows, row) {
                continue;
            }
            let mut source = source.clone();
            if row.fx.is_some() {
                // what a value took from it stays taken
                let taken = places_of(row, &inside)
                    .into_iter()
                    .filter(|place| row.sets().all(|of| row.taken.contains(&(of, *place))));
                source.without.extend(taken);
            }
            own.values.fx.push(source);
        }
        Ok(())
    }
}

/// Whether `rows` has the FX of `row` on the same places.
fn has(rows: &[RowFx], row: &RowFx) -> bool {
    rows.iter().any(|each| {
        each.fx == row.fx
            && each.on == row.on
            && each.without == row.without
            && each.taken == row.taken
    })
}

/// The smallest places that `row` is on.
fn places_of(row: &RowFx, inside: &dyn Fn(Ref) -> Vec<Ref>) -> Vec<Ref> {
    let without = show::leaves(&row.without, inside);
    let places = show::leaves(&row.on, inside).into_iter();
    places.filter(|place| !without.contains(place)).collect()
}

/// A release of each thing that a cue of the cue stack `stack` sets, also through the cue stacks in it.
fn releases_of(
    things: &show::Show,
    stack: u16,
    stored: &dyn Fn(u32) -> Option<Fx>,
    seen: &mut BTreeSet<u16>,
    releases: &mut Vec<Row>,
) {
    if !seen.insert(stack) {
        return;
    }
    let release = |on: &[show::Ref], of: Of| Row {
        on: on.to_vec(),
        what: What::Release(of),
        to: None,
    };
    for (_, cue) in things.cues(stack) {
        for row in &things.with_palettes(&cue.values).rows {
            if let Some(of) = row.what.of().filter(|_| !row.what.is_release()) {
                releases.push(release(&row.on, of));
            }
        }
        for row in &cue.values.fx {
            for bound in RowFx::all(core::slice::from_ref(row), stored) {
                releases.extend(bound.sets().map(|of| release(&row.on, of)));
            }
        }
        for each in &cue.contains {
            releases_of(things, each.stack, stored, seen, releases);
        }
    }
}
