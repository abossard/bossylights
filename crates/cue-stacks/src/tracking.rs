//! Tracking: a cue stores only what changes. What it shows is what the cues before it in the list set, with its
//! own values on top. This is the 1 place that calculates it. Only calculations.

use crate::compile::fx_tracked;
use crate::fx::RowFx;
use alloc::boxed::Box;
use alloc::collections::BTreeSet;
use alloc::vec::Vec;
use engine_core::Refusal;
use rig::{Patch, Places, contents};
use show::{Contained, Fx, FxRow, Of, Ref, Row, Values, What};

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
