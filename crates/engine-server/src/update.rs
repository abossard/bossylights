//! The answer to `UpdateSources` (UPDATE-CUE, UPDATE-PALETTE, UPDATE-ADD): for each value
//! that the programmer holds, the cue that gives the value below the programmer and the
//! palette that the cue refers to for it, and the cues that are active. A calculation on one
//! picture.

use super::song_show::SongShow;
use super::{Picture, shown_cue};
use engine_core::{
    ADDRESSES, Cue, CueValues, HeldLight, OfferLevel, Play, PlayState, Property, Wheel,
};
use rig::Given;
use std::collections::BTreeSet;
use wire::{ActiveCue, HeldValue, SourceCue, UpdateSource};

/// A cue that sounds, from a play or from the show of the open song (SONG-SHOW).
struct Shown<'a> {
    at: ActiveCue,
    values: &'a Cue,
    /// What the Mixer compares: the level, and the start or the place in the show of the song.
    level: OfferLevel,
    order: u64,
    /// The level of the fader of its play.
    fader: u8,
    /// Whether it is in its Fade out.
    ends: bool,
}

fn shown(picture: &Picture) -> Vec<Shown<'_>> {
    let plays = (picture.snapshot.active_plays().filter(Play::sounds)).filter_map(|play| {
        let (look, cue, values) = shown_cue(picture, &play)?;
        Some(Shown {
            at: ActiveCue { look, cue },
            values,
            level: OfferLevel::CueStack(play.priority),
            order: play.order,
            fader: play.level,
            ends: matches!(play.state, PlayState::FadingOut { .. }),
        })
    });
    let show = SongShow::in_picture(picture);
    let parts = (show.iter()).flat_map(|show| {
        show.parts().filter_map(|(part, sounding)| {
            let (look, cue, values) = show.cue(picture, &sounding)?;
            Some(Shown {
                at: ActiveCue { look, cue },
                values,
                level: OfferLevel::Song(part.level),
                order: part.place.into(),
                fader: u8::MAX,
                ends: sounding.fade_out.is_some(),
            })
        })
    });
    plays.chain(parts).collect()
}

/// The held values of the picture, each with the cue that gives it: first those that a cue
/// controls, in the order of the cue stacks and of their cues, and then the others. A colour
/// or a position that the cue takes from a palette has its number. With them the active
/// cues: those of the cue stacks that run, also in the show of the open song, in the same order.
pub(super) fn sources(picture: &Picture) -> (Vec<UpdateSource>, Vec<ActiveCue>) {
    let shown = shown(picture);
    let mut sources = light_sources(picture, &shown);
    sources.extend(channel_sources(picture, &shown));
    sources.sort_by_key(|source| {
        (
            source.cue.is_none(),
            source.cue.map(|cue| (cue.look, cue.cue)),
        )
    });
    // A cue stack in its Fade out is stopped for the operator (A 40).
    let active: BTreeSet<ActiveCue> = (shown.iter())
        .filter(|each| !each.ends)
        .map(|each| each.at)
        .collect();
    (sources, active.into_iter().collect())
}

/// The cue that gives a value below the programmer, as the Mixer decides: the higher
/// level, then the greater brightness, then the later start. `offered` gives the
/// brightness and the palette of the value that a cue offers at the fader level of its play,
/// `None` when the cue has no such value.
fn below(
    shown: &[Shown<'_>],
    offered: impl Fn(&Cue, u8) -> Option<(u64, Option<u16>)>,
) -> Option<SourceCue> {
    (shown.iter())
        .filter_map(|each| {
            let (brightness, palette) = offered(each.values, each.fader)?;
            let ActiveCue { look, cue } = each.at;
            Some((
                (each.level, brightness, each.order),
                SourceCue { look, cue, palette },
            ))
        })
        .max_by_key(|(rank, _)| *rank)
        .map(|(_, cue)| cue)
}

/// The held values of the lights.
fn light_sources(picture: &Picture, shown: &[Shown<'_>]) -> Vec<UpdateSource> {
    let mut sources = Vec::new();
    for held in picture.held.iter().copied().map(HeldLight::from) {
        let held_properties = [
            (Property::Intensity, held.intensity.is_some()),
            (Property::Colour, held.colour.is_some()),
            (Property::Position, held.position.is_some()),
            (Property::Zoom, held.zoom),
        ]
        .into_iter()
        .chain(((1..).map_while(Wheel::new).map(Property::Gobo)).zip(held.gobos));
        for (property, _) in held_properties.filter(|(_, held)| *held) {
            sources.push(UpdateSource {
                held: HeldValue::Light {
                    light: held.light,
                    property,
                },
                cue: below(shown, |cue, level| {
                    let values = picture.patch.cue_values_at(cue, held.light)?;
                    offered(&values, property, level)
                }),
            });
        }
    }
    sources
}

/// The held raw channels of each fixture: channels one after the other with the same cue
/// are one value. A channel belongs to the cue that has a value for it, as a channel value or
/// as a value of a light. A held channel stores into the cue, so it names no palette.
fn channel_sources(picture: &Picture, shown: &[Shown<'_>]) -> Vec<UpdateSource> {
    let holds = picture.snapshot.holds();
    let held = |at: usize| (holds.get(at / ADDRESSES)).is_some_and(|set| set.has(at % ADDRESSES));
    let owner = |at: u32| {
        below(shown, |cue, level| match picture.patch.given(cue, at)? {
            Given::Channel { brightness } => Some((
                u64::from(u16::from_be_bytes([brightness; 2])) * u64::from(level),
                None,
            )),
            Given::Light { property, values } => {
                offered(&values, property, level).map(|(brightness, _)| (brightness, None))
            }
        })
    };
    let runs = picture
        .patch
        .channel_runs(|at| held(at).then(|| u32::try_from(at).ok().and_then(owner)));
    (runs.into_iter())
        .map(|((fixture, first, count), cue)| UpdateSource {
            held: HeldValue::Channels {
                fixture,
                first,
                last: first + count - 1,
            },
            cue,
        })
        .collect()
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
        Property::Colour => values.has(property).then_some((0, values.colour_palette)),
        Property::Position => values.has(property).then_some((0, values.position_palette)),
        Property::Zoom | Property::Gobo(_) => values.has(property).then_some((0, None)),
    }
}
