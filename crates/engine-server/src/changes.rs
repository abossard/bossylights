//! The changes that wait for the operator, as the windows show them: what was, what is now and what uses it.
//! A calculation.

use cue_stacks::Show;
use engine::{Waiting, Waits};
use engine_core::{Changed, Cue as Light, Property};
use rig::Patch;
use std::collections::{BTreeMap, BTreeSet};
use std::ops::Range;
use wire::{ChangeOf, ChangeUse, LostUse, WaitingChange};

pub(crate) fn shown(waiting: &Waiting, patch: &Patch, show: &Show) -> Vec<WaitingChange> {
    (waiting.iter())
        .map(|(of, waits)| {
            let [before, _] = &waits.show;
            let was = (waits.patch.as_ref()).and_then(|[was, _]| settings(of, was));
            let now = settings(of, patch).filter(|_| !waits.removed);
            WaitingChange {
                of: of.clone(),
                name: name_now(of, patch).unwrap_or_else(|| waits.name.clone()),
                removed: waits.removed,
                used: ChangeUse {
                    stacks: waits.used.stacks,
                    songs: waits.used.songs,
                    all_songs: waits.used.all_songs,
                    controls: waits.used.controls,
                },
                was: was.or_else(|| universes(of, before)),
                now: now.or_else(|| universes(of, show)),
                lost: lost(of, waits, patch, show),
            }
        })
        .collect()
}

fn name_now(of: &Changed, patch: &Patch) -> Option<String> {
    let Changed::Fixture(number) = of else {
        return None;
    };
    let fixtures = patch.fixtures();
    let fixture = fixtures.iter().find(|fixture| fixture.fixture == *number)?;
    Some(fixture.name.to_owned())
}

fn settings(of: &Changed, patch: &Patch) -> Option<ChangeOf> {
    match of {
        Changed::Fixture(number) => {
            let fixtures = patch.fixtures();
            let fixture = fixtures.iter().find(|fixture| fixture.fixture == *number)?;
            Some(ChangeOf::Fixture {
                universe: fixture.universe,
                address: fixture.address,
                maker: fixture.maker.to_owned(),
                model: fixture.model.to_owned(),
                mode: fixture.mode.to_owned(),
                panel: fixture.panel,
            })
        }
        Changed::ColourPalette(name) => {
            let number = patch.palette_number(true, name)?;
            Some(ChangeOf::Colour(patch.colour_palette(number)?.0))
        }
        Changed::Group(_)
        | Changed::PositionPalette(_)
        | Changed::CueStack(_)
        | Changed::Output(_)
        | Changed::Controller(_) => None,
    }
}

fn universes(of: &Changed, show: &Show) -> Option<ChangeOf> {
    let Changed::Output(id) = of else { return None };
    let (_, output) = show.things().outputs().find(|(other, _)| other == id)?;
    Some(ChangeOf::Universes(output.universes.iter().collect()))
}

/// What the cues used of the fixture and its new type or mode does not have.
fn lost(of: &Changed, waits: &Waits, patch: &Patch, show: &Show) -> Vec<LostUse> {
    let (Changed::Fixture(number), Some([was, now]), false) = (of, &waits.patch, waits.removed)
    else {
        return Vec::new();
    };
    let has = |patch: &Patch| patch.properties_of(*number).unwrap_or_default();
    let (had, has) = (has(was), has(now));
    let gone: Vec<Property> = had
        .into_iter()
        .filter(|property| !has.contains(property))
        .collect();
    if gone.is_empty() {
        return Vec::new();
    }
    let groups = patch.groups_of(*number);
    let on = |cue: &Light, lights: Range<u32>| {
        let entries = cue.as_slice().iter().filter(move |entry| {
            entry.light < lights.end && lights.start < entry.light.saturating_add(entry.count)
        });
        entries.map(|entry| entry.values).collect::<Vec<_>>()
    };
    let mut cues: BTreeMap<String, BTreeSet<u32>> = BTreeMap::new();
    let mut uses = |cue: u32, values: &engine_core::CueValues| {
        for property in gone.iter().filter(|property| values.has(**property)) {
            cues.entry(was.name_of(*property)).or_default().insert(cue);
        }
    };
    // what the change took out of a cue, and what is still in it with no effect
    let [before, after] = &waits.show;
    for (id, cue, _) in before.things().cues_of_step(after.things()) {
        let values = on(&cue.light, was.lights_of(*number));
        values.iter().for_each(|values| uses(id, values));
    }
    for (id, cue) in show.numbers().flat_map(|stack| show.things().cues(stack)) {
        let light = show.light_of(id, cue);
        let values = on(light, patch.lights_of(*number));
        values.iter().for_each(|values| uses(id, values));
        let of_groups = light.groups().iter();
        of_groups
            .filter(|entry| groups.contains(&entry.group.as_str()))
            .for_each(|entry| uses(id, &entry.values));
    }
    (cues.into_iter())
        .map(|(name, cues)| LostUse {
            name,
            cues: cues.len(),
        })
        .collect()
}
