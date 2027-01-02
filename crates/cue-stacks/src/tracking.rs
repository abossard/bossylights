//! Tracking: a cue stores only what changes. What it shows is what the cues before it in the list set, with its
//! own values on top. This is the 1 place that calculates it. Only calculations.

use crate::compile::fx_tracked;
use crate::fx::RowFx;
use alloc::boxed::Box;
use alloc::collections::BTreeSet;
use alloc::vec::Vec;
use engine_core::Refusal;
use rig::{Patch, Places, contents};
use show::{Contained, Fx, Of, Row, Values, What};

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
    let mut values = Values::default();
    let mut fx = Vec::new();
    let mut contains: Vec<Contained> = Vec::new();
    let mut looks = Vec::new();
    for (id, cue) in things.cues(stack) {
        // a cue stack that comes in here wins over what the cues before it set
        let mut ends = Values::default();
        let comes = |each: &&Contained| {
            !each.release && !contains.iter().any(|old| old.stack == each.stack)
        };
        for each in cue.contains.iter().filter(comes) {
            let mut seen = BTreeSet::new();
            releases_of(things, each.stack, &stored, &mut seen, &mut ends.rows);
        }
        values.track(&ends, &inside, parts, &expand);
        let own = things.with_palettes(&cue.values).rows;
        values = contents::without_replaced_channels(values, &own, patch);
        values.track(&cue.values, &inside, parts, &expand);

        let carried =
            (contains.iter()).filter(|old| !cue.contains.iter().any(|own| own.stack == old.stack));
        contains = (cue.contains.iter().filter(|own| !own.release))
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
        let light = (!fx.is_empty())
            .then(|| rig::lower(&things.with_palettes(&cue.values), places).cue(patch))
            .transpose()?;
        fx = fx_tracked(own_fx.collect(), fx, (light, &releases), patch)?;

        let (sources, rows): (Vec<_>, Vec<_>) = fx.iter().cloned().unzip();
        let cue = show::Cue {
            values: Values {
                rows: values.rows.clone(),
                fx: sources,
            },
            contains: contains.clone(),
            ..cue.clone()
        };
        let rows = rows.into();
        looks.push((id, Look { cue, rows }));
    }
    Ok(looks)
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
