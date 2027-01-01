//! Takes a group out of values, and their light stays: its members get in its place what the group had.
//! A palette of the patch that goes is taken out in the same way.

use crate::Patch;
use crate::choices::{angles, colour};
use crate::lower::lower;
use crate::pictures::{FxOn, grid_of, lights_of, owners};
use crate::places::{Places, Rank};
use alloc::collections::BTreeSet;
use alloc::vec;
use alloc::vec::Vec;
use engine_core::{LightRun, Lights, PaletteKind};
use show::{FxRow, Kind, Of, Ref, Row, Show, Values, What, Which};

/// `values` without the group `group` of `patch`. `show` has their palettes and their stored FX. The values of a group
/// with no fixture go.
pub fn ungrouped(values: &Values, group: u32, patch: &Patch, show: &Show) -> Values {
    let is_gone = |on: &Ref| on.kind == Kind::Group && on.id == group;
    let rows = values.rows.iter().flat_map(|row| &row.on);
    let fx = (values.fx.iter()).flat_map(|row| row.on.iter().chain(&row.without));
    if !rows.chain(fx).any(is_gone) {
        return values.clone();
    }
    let places = Places::of(patch);
    Values {
        rows: rows_without(&values.rows, &is_gone, &places, patch, show),
        fx: fx_without(&values.fx, group, &is_gone, &places, patch, show),
    }
}

/// `values` after a change of the palettes that made the patch `now` of `before`, and their light stays.
/// `show` has the palettes of the show. A row follows the number of its palette. A colour palette that goes leaves
/// its colour and its parts in the row. A position palette that goes leaves each light its position, in a row
/// for the light.
pub fn repaletted(values: &Values, before: &Patch, now: &Patch, show: &Show) -> Values {
    let follows = |kind, number| now.palette_after(before, kind, number);
    let mut rows: Vec<Row> = (values.rows.iter())
        .flat_map(|row| {
            let What::PatchPalette { kind, number } = row.what else {
                return vec![row.clone()];
            };
            let with = |what| Row {
                what,
                ..row.clone()
            };
            match (follows(kind, number), kind) {
                (Some(number), _) => vec![with(What::PatchPalette { kind, number })],
                (None, PaletteKind::Position) => Vec::new(),
                (None, PaletteKind::Colour) => {
                    let gone = before.colour_palette(number);
                    let own = gone.and_then(|(rgb, _)| colour(rgb));
                    let parts = gone.into_iter().flat_map(|(_, parts)| {
                        (parts.held().iter()).filter_map(move |control| {
                            let of = Of::Control(control);
                            let setting = parts.get(control)?;
                            Some(What::Setting { of, setting })
                        })
                    });
                    own.into_iter().chain(parts).map(with).collect()
                }
            }
        })
        .collect();

    // each light whose position came from a palette that goes
    let places = Places::of(before);
    let was = lower(&show.with_palettes(values), &places);
    let held = was.all.iter().zip(&was.palettes);
    rows.extend(held.filter_map(|((light, is), palettes)| {
        let number = palettes.position?;
        if follows(PaletteKind::Position, number).is_some() {
            return None;
        }
        Some(Row {
            on: places.of_lights(&[LightRun::new(*light, 1, Lights::MOST)?]),
            what: angles(is.position?, before.travel(*light)),
            to: None,
        })
    }));
    Values {
        rows,
        fx: values.fx.clone(),
    }
}

/// A fixture has priority over each group. So the new rows of the fixtures come first, where the rows that the
/// fixtures already have win. A smaller group with priority over the group that goes gives its fixtures there a
/// row behind these.
fn rows_without(
    rows: &[Row],
    is_gone: &impl Fn(&Ref) -> bool,
    places: &Places<'_>,
    patch: &Patch,
    show: &Show,
) -> Vec<Row> {
    let sets = |row: &Row| -> Vec<Option<Of>> {
        let palette = if let What::Palette(id) = row.what {
            show.palette(id).map(|palette| &*palette.values)
        } else {
            None
        };
        let parts = patch.controls().parts();
        (palette.unwrap_or(core::slice::from_ref(&row.what)).iter())
            .map(|what| match what.of() {
                Some(Of::Control(part)) if parts.has(part) => Some(Of::Colour),
                of => of,
            })
            .collect()
    };
    // a spread already gives its values to the fixtures
    let mut groups: Vec<(Rank, &Row, Ref)> = (rows.iter())
        .filter(|row| row.to.is_none())
        .flat_map(|row| row.on.iter().map(move |on| (places.rank(*on), row, *on)))
        .filter(|(_, _, on)| on.kind == Kind::Group)
        .collect();
    groups.sort_by_key(|(rank, ..)| *rank);
    let mut all: Vec<Row> = Vec::new();
    for (_, row, group) in groups {
        let on = if is_gone(&group) {
            places.inside(group)
        } else {
            let own = sets(row);
            let below = (all.iter()).filter(|old| sets(old).iter().any(|of| own.contains(of)));
            let below: BTreeSet<u32> = (below.flat_map(|old| &old.on))
                .flat_map(|on| lights_of(places, *on))
                .map(|(light, _)| light.index())
                .collect();
            (places.inside(group).into_iter())
                .flat_map(|on| part_of(places, on, &|light| below.contains(&light)))
                .collect()
        };
        if !on.is_empty() {
            all.push(Row {
                on,
                what: row.what.clone(),
                to: None,
            });
        }
    }
    let stay = rows.iter().map(|row| {
        let on = if row.to.is_some() {
            members(&row.on, is_gone, places)
        } else {
            row.on.iter().filter(|on| !is_gone(on)).copied().collect()
        };
        Row { on, ..row.clone() }
    });
    all.extend(stay.filter(|row| !row.on.is_empty()));
    all
}

/// Each FX keeps its key, its picture and its lights. Where another FX had priority over it, the places leave it.
fn fx_without(
    rows: &[FxRow],
    group: u32,
    is_gone: &impl Fn(&Ref) -> bool,
    places: &Places<'_>,
    patch: &Patch,
    show: &Show,
) -> Vec<FxRow> {
    let all: Vec<FxOn<'_>> = (rows.iter())
        .map(|row| FxOn {
            on: &row.on,
            without: &row.without,
            taken: &[],
            depth: 0,
            runs: true,
            fx: None,
        })
        .collect();
    let owners = owners(places, &all);
    let rows = rows.iter().enumerate().filter_map(|(number, row)| {
        let mut own = row.clone();
        own.on = members(&row.on, is_gone, places);
        own.without = members(&row.without, is_gone, places);
        for on in row.on.iter().filter(|on| is_gone(on)) {
            let lost = |light| owners.get(&(light, 0)) != Some(&number);
            for on in places.inside(*on) {
                let lost = part_of(places, on, &lost).into_iter();
                let new: Vec<Ref> = lost.filter(|on| !own.without.contains(on)).collect();
                own.without.extend(new);
            }
        }
        // the group gave the picture its rows and columns
        if let [on] = row.on[..]
            && is_gone(&on)
            && on.part.is_none()
            && let Some(grid) = grid_of(patch, places, group)
        {
            let fx = match &row.fx {
                Which::Own(fx) => Some(fx),
                Which::Stored(id) => show.fx(*id).map(|stored| &stored.fx),
                Which::Off => None,
            };
            if let Some(fx) = fx.filter(|fx| fx.grid.is_none()) {
                let mut fx = fx.clone();
                fx.grid = Some(grid);
                own.fx = Which::Own(fx);
                // a movement goes from head to head in this order
                own.on = places.in_their_order(group);
            }
        }
        (!own.on.is_empty()).then_some(own)
    });
    rows.collect()
}

/// `on` with the members of the group in its place, each 1 time.
fn members(on: &[Ref], is_gone: &impl Fn(&Ref) -> bool, places: &Places<'_>) -> Vec<Ref> {
    let mut all = Vec::new();
    for on in on {
        let own = if is_gone(on) {
            places.inside(*on)
        } else {
            [*on].into()
        };
        for on in own {
            if !all.contains(&on) {
                all.push(on);
            }
        }
    }
    all
}

/// The largest places in `on` with only lights that `is` names.
fn part_of(places: &Places<'_>, on: Ref, is: &impl Fn(u32) -> bool) -> Vec<Ref> {
    let lights = lights_of(places, on);
    let named = lights.iter().filter(|(light, _)| is(light.index())).count();
    if named == 0 {
        Vec::new()
    } else if named == lights.len() {
        [on].into()
    } else {
        (places.inside(on).into_iter())
            .flat_map(|on| part_of(places, on, is))
            .collect()
    }
}
