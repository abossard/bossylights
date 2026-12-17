//! The answer to `UpdateSources` (UPDATE-CUE): for each value that the programmer holds, the
//! cue that gives the value below the programmer. A calculation on one picture.

use super::{Picture, shown_cue};
use engine_core::{Cue, HeldLight, Play, Property};
use wire::UpdateSource;

/// The held values of the picture and the cue that gives each of them, in the order of the
/// cue stacks and of their cues. A value that no cue gives is not in it.
pub(super) fn sources(picture: &Picture) -> Vec<UpdateSource> {
    let plays: Vec<(Play, u16, u16, &Cue)> = picture
        .snapshot
        .active_plays()
        .filter(Play::sounds)
        .filter_map(|play| {
            shown_cue(picture, &play).map(|(stack, number, cue)| (play, stack, number, cue))
        })
        .collect();
    let mut sources = Vec::new();
    for held in picture.held.iter().copied().map(HeldLight::from) {
        let held_properties = [
            (Property::Intensity, held.intensity.is_some()),
            (Property::Colour, held.colour.is_some()),
            (Property::Position, held.position.is_some()),
        ];
        for (property, _) in held_properties.into_iter().filter(|(_, held)| *held) {
            // As the Mixer decides: the higher priority level, then for intensity the
            // greater brightness, then the later start.
            let below = plays
                .iter()
                .filter_map(|(play, stack, number, cue)| {
                    let brightness = offered(cue, held.light, property, play.level)?;
                    Some(((play.priority, brightness, play.order), *stack, *number))
                })
                .max_by_key(|(rank, _, _)| *rank);
            if let Some((_, look, cue)) = below {
                sources.push(UpdateSource {
                    light: held.light,
                    property,
                    look,
                    cue,
                });
            }
        }
    }
    sources.sort_by_key(|source| (source.look, source.cue));
    sources
}

/// Whether `cue` gives `property` to the light `light`, counted from 1. For an intensity it
/// gives the brightness that the play offers at its fader level, else 0.
fn offered(cue: &Cue, light: u16, property: Property, level: u8) -> Option<u64> {
    let entry = cue.as_slice().iter().find(|entry| {
        light >= entry.light && u32::from(light) < u32::from(entry.light) + u32::from(entry.count)
    })?;
    let values = &entry.values;
    match property {
        Property::Intensity => values
            .intensity
            .map(|value| u64::from(value.word(100).unwrap_or(0)) * u64::from(level)),
        Property::Colour => {
            (values.colour.is_some() || values.colour_palette.is_some()).then_some(0)
        }
        Property::Position => {
            (values.position.is_some() || values.position_palette.is_some()).then_some(0)
        }
        Property::Zoom | Property::Gobo(_) => None,
    }
}
