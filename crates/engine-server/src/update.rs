//! The answer to `UpdateSources` (UPDATE-CUE, UPDATE-PALETTE): for each value that the
//! programmer holds, the cue that gives the value below the programmer and the palette that
//! the cue refers to for it. A calculation on one picture.

use super::{Picture, shown_cue};
use engine_core::{Cue, CueValues, HeldLight, Play, Property};
use wire::UpdateSource;

/// The held values of the picture and the cue that gives each of them, in the order of the
/// cue stacks and of their cues. A value that no cue gives is not in it. A colour or a
/// position that the cue takes from a palette has its number.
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
                    let values = picture.patch.cue_values_at(cue, held.light)?;
                    let (brightness, palette) = offered(&values, property, play.level)?;
                    Some((
                        (play.priority, brightness, play.order),
                        *stack,
                        *number,
                        palette,
                    ))
                })
                .max_by_key(|(rank, _, _, _)| *rank);
            if let Some((_, look, cue, palette)) = below {
                sources.push(UpdateSource {
                    light: held.light,
                    property,
                    look,
                    cue,
                    palette,
                });
            }
        }
    }
    sources.sort_by_key(|source| (source.look, source.cue));
    sources
}

/// Whether the values `values` that a cue gives a light have `property`, and then the
/// brightness and the palette of the value. For an intensity it gives the brightness that
/// the play offers at its fader level, else 0. A colour or a position gives the number of the
/// palette that gives it, when it has one.
fn offered(values: &CueValues, property: Property, level: u8) -> Option<(u64, Option<u16>)> {
    match property {
        Property::Intensity => values.intensity.map(|value| {
            (
                u64::from(value.word(100).unwrap_or(0)) * u64::from(level),
                None,
            )
        }),
        Property::Colour => (values.colour.is_some() || values.colour_palette.is_some())
            .then_some((0, values.colour_palette)),
        Property::Position => (values.position.is_some() || values.position_palette.is_some())
            .then_some((0, values.position_palette)),
        Property::Zoom | Property::Gobo(_) => None,
    }
}
