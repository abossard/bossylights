//! Update (UPDATE-CUE, UPDATE-PALETTE, UPDATE-ADD). The answer to `UpdateSources`, a calculation on
//! one picture: for each value that the programmer holds, the cue that gives the value below the
//! programmer and the palette that the cue refers to for it, and the cues that are active. And what
//! Confirm stores.

use super::song_show::SongShow;
use super::{HeldLights, Picture, shown_cue};
use engine::Origin;
use engine_core::{
    ADDRESSES, ChannelRuns, Command, ControlSet, Controls, Cue, HeldLight, Member, MemberList,
    Members, Property, Rgb, SongPart, Target, Text, Wheel,
};
use rig::Patch;
use std::collections::{BTreeMap, BTreeSet};
use wire::{ActiveCue, HeldValue, SourceCue, UpdateLine, UpdateSource};

/// The cues that sound, each from a play, by its slot, or from a part of the show of a song
/// (SONG-SHOW, DECK-SHOWS).
struct Shown<'a> {
    picture: &'a Picture,
    plays: BTreeMap<usize, ShownCue<'a>>,
    parts: BTreeMap<SongPart, ShownCue<'a>>,
}

struct ShownCue<'a> {
    at: ActiveCue,
    values: &'a Cue,
    /// Whether it is in its Fade out.
    ends: bool,
}

impl<'a> Shown<'a> {
    fn of(picture: &'a Picture) -> Self {
        let shown = |(stack, cue, values), ends| ShownCue {
            at: ActiveCue { stack, cue },
            values,
            ends,
        };
        let sounding = picture.snapshot.active_plays();
        let plays = sounding
            .filter(|play| play.state.sounds())
            .filter_map(|play| {
                let cue = shown_cue(picture, &play)?;
                Some((play.play.slot(), shown(cue, !play.state.runs())))
            });
        let shows = SongShow::in_picture(picture);
        let parts = shows.iter().flat_map(|show| {
            show.parts().filter_map(|(part, sounding)| {
                let cue = show.cue(picture, &sounding)?;
                Some((part, shown(cue, sounding.fade_out.is_some())))
            })
        });
        Self {
            picture,
            plays: plays.collect(),
            parts: parts.collect(),
        }
    }

    /// The cue that gives the channel `at` of the Mixer its value below the programmer, as the
    /// Mixer decided it, while the cue has a value there: `has` gives the palette of this value.
    fn below(&self, at: u32, has: impl FnOnce(&Cue) -> Option<Option<Text>>) -> Option<SourceCue> {
        let shown = match self.picture.snapshot.below_programmer(at) {
            Origin::Play(play) => self.plays.get(&play.play.slot()),
            Origin::Song(part) => self.parts.get(&part),
            Origin::Home | Origin::Programmer => None,
        }?;
        let ActiveCue { stack, cue } = shown.at;
        let palette = has(shown.values)?;
        Some(SourceCue {
            stack,
            cue,
            palette,
        })
    }
}

/// The held values of the picture, each with the cue that gives it: first those that a cue
/// controls, in the order of the cue stacks and of their cues, and then the others. A colour
/// or a position that the cue takes from a palette has its name. With them the active
/// cues: those of the cue stacks that run, also in the shows of the songs, in the same order.
pub(super) fn sources(picture: &Picture) -> (Vec<UpdateSource>, Vec<ActiveCue>) {
    let shown = Shown::of(picture);
    let mut sources = light_sources(picture, &shown);
    sources.extend(channel_sources(picture, &shown));
    sources.sort_by_key(|source| {
        (
            source.cue.is_none(),
            source.cue.map(|cue| (cue.stack, cue.cue)),
        )
    });
    // A cue stack in its Fade out is stopped for the operator (A 40).
    let active: BTreeSet<ActiveCue> = (shown.plays.values().chain(shown.parts.values()))
        .filter(|each| !each.ends)
        .map(|each| each.at)
        .collect();
    (sources, active.into_iter().collect())
}

/// The names of the palettes, in the order of their numbers.
struct PaletteNames {
    colours: Vec<Option<Text>>,
    positions: Vec<Option<Text>>,
}

impl PaletteNames {
    fn of(picture: &Picture) -> Self {
        let colours = picture.patch.palettes().into_iter();
        let positions = picture.patch.position_palettes().into_iter();
        Self {
            colours: colours.map(|each| Text::new(each.name)).collect(),
            positions: positions.map(|each| Text::new(each.name)).collect(),
        }
    }

    /// The name of the palette `number` of `property`, from 1 (Q21).
    fn name(&self, property: Property, number: Option<u16>) -> Option<Text> {
        let names = match property {
            Property::Colour => &self.colours,
            Property::Position => &self.positions,
            Property::Intensity | Property::Gobo(_) | Property::Control(_) => {
                return None;
            }
        };
        *names.get(usize::from(number?).checked_sub(1)?)?
    }
}

/// What Confirm stores (A 119, A 122). Each held value of `lines` goes into its cue, or into the cue
/// `add_to` when no cue controls it. In a line with `palette` a value goes into the palette that the
/// cue has it from, as the Store buttons do: the colour, and each of the controls `parts` that are a
/// part of it, is the one of the first light in `order` that holds one, and `held` gives it. With no
/// new colour the palette keeps its colour and its other parts, and `palette` gives them.
pub(super) fn stores<Place: Ord>(
    lines: &[UpdateLine],
    add_to: Option<ActiveCue>,
    order: impl Fn(u16) -> Place,
    held: impl Fn(u16) -> Option<HeldLight>,
    (parts, palette_now): (ControlSet, impl Fn(&Text) -> Option<(Rgb, Controls)>),
) -> Vec<Command> {
    let mut palettes: Vec<((Text, Property), Vec<u16>)> = Vec::new();
    let mut lights: BTreeMap<_, Vec<_>> = BTreeMap::new();
    let mut channels: BTreeMap<_, Vec<_>> = BTreeMap::new();
    for line in lines {
        for UpdateSource { held, cue } in &line.sources {
            let palette = cue.and_then(|cue| cue.palette).filter(|_| line.palette);
            let own = cue.map(|SourceCue { stack, cue, .. }| ActiveCue { stack, cue });
            match (*held, palette, own.or(add_to)) {
                (HeldValue::Light { light, property }, Some(palette), _) => {
                    // the palette of a part is the one of its colour
                    let part = matches!(property, Property::Control(_));
                    let of = (palette, if part { Property::Colour } else { property });
                    if let Some((_, lights)) = palettes.iter_mut().find(|(each, _)| *each == of) {
                        lights.push(light);
                    } else {
                        palettes.push((of, vec![light]));
                    }
                }
                (HeldValue::Light { light, property }, None, Some(cue)) => {
                    let members = lights.entry((cue, property)).or_default();
                    members.push(Member::Light { light });
                }
                (
                    HeldValue::Channels {
                        fixture,
                        first,
                        last,
                    },
                    _,
                    Some(cue),
                ) => {
                    let runs = channels.entry((cue, fixture)).or_default();
                    runs.push((first, last));
                }
                (_, _, None) => {}
            }
        }
    }
    let palettes = palettes
        .into_iter()
        .filter_map(|((name, property), mut lights)| {
            if property == Property::Position {
                let members: Vec<_> = (lights.into_iter())
                    .map(|light| Member::Light { light })
                    .collect();
                let members = Members::new(&members).map_or(MemberList::TooMany, MemberList::Fits);
                return Some(Command::SetPositionPalette {
                    name,
                    members,
                    group: None,
                });
            }
            lights.sort_by_key(|light| order(*light));
            let lights: Vec<_> = lights.into_iter().filter_map(&held).collect();
            let mut own = Controls::NONE;
            for part in parts.iter() {
                own.set(part, lights.iter().find_map(|held| held.controls.get(part)));
            }
            let (colour, parts) = match lights.iter().find_map(|held| held.colour) {
                Some(colour) => (colour, own),
                None => {
                    let (colour, now) = palette_now(&name)?;
                    (colour, now.with(&own))
                }
            };
            Some(Command::StoreColourPalette {
                name,
                colour,
                parts,
            })
        });
    // a command carries a part of the lights or of the channels when they are too many for it
    let lights = lights.iter().flat_map(|((at, property), members)| {
        let parts = members.chunks(Members::MOST).filter_map(Members::new);
        parts.map(|members| Command::UpdateCue {
            stack: at.stack,
            cue: at.cue,
            property: *property,
            target: Target::Members { members },
        })
    });
    let channels = channels.iter().flat_map(|((at, fixture), runs)| {
        let parts = runs.chunks(ChannelRuns::MOST).filter_map(ChannelRuns::new);
        parts.map(|channels| Command::UpdateCueChannels {
            stack: at.stack,
            cue: at.cue,
            fixture: *fixture,
            channels,
        })
    });
    palettes.chain(lights).chain(channels).collect()
}

/// Each property that the programmer holds of the light of `held`.
pub(super) fn held_properties(held: HeldLight) -> impl Iterator<Item = Property> {
    [
        (Property::Intensity, held.intensity.is_some()),
        (Property::Colour, held.colour.is_some()),
        (Property::Position, held.position.is_some()),
    ]
    .into_iter()
    .chain(((1..).map_while(Wheel::new).map(Property::Gobo)).zip(held.gobos))
    .filter_map(|(property, held)| held.then_some(property))
    .chain(held.controls.held().iter().map(Property::Control))
}

/// Whether the programmer holds a value of a light of `held` on a channel, counted from 0 over the
/// space. A colour also holds the channel of each of its parts.
pub(super) fn held_lights(patch: &Patch, held: &HeldLights) -> impl Fn(usize) -> bool {
    let channels: BTreeSet<u32> = (held.iter())
        .flat_map(|held| held_properties(held).map(move |property| (held.light, property)))
        .flat_map(|(light, property)| patch.channels_moved(light, property))
        .collect();
    move |at| u32::try_from(at).is_ok_and(|at| channels.contains(&at))
}

/// The held values of the lights.
fn light_sources(picture: &Picture, shown: &Shown<'_>) -> Vec<UpdateSource> {
    let palettes = PaletteNames::of(picture);
    let parts = picture.patch.colour_parts();
    let mut sources = Vec::new();
    for held in picture.held.iter() {
        // the line of a colour comes with its parts
        let has_line = held.colour.is_some()
            && (picture.patch.channel_of(held.light, Property::Colour)).is_some();
        let own = held_properties(held).filter(
            |property| !matches!(property, Property::Control(part) if has_line && parts.has(*part)),
        );
        for property in own {
            // A group can hold a value for a light that cannot take it: that is no value of it.
            let Some(at) = picture.patch.channel_of(held.light, property) else {
                continue;
            };
            sources.push(UpdateSource {
                held: HeldValue::Light {
                    light: held.light,
                    property,
                },
                cue: shown.below(at, |cue| {
                    let values = picture.patch.shown_values_at(cue, held.light)?;
                    let palette = if property == Property::Position {
                        palettes.name(property, values.position_palette)
                    } else {
                        (values.from_palette(property, parts))
                            .then(|| palettes.name(Property::Colour, values.colour_palette))
                            .flatten()
                    };
                    (picture.patch.gives_light(held.light, &values, property)).then_some(palette)
                }),
            });
        }
    }
    sources
}

/// The held raw channels of each fixture: channels one after the other with the same cue
/// are one value. A channel belongs to the cue that has a value for it, as a channel value or
/// as a value of a light. A held channel stores into the cue, so it names no palette.
fn channel_sources(picture: &Picture, shown: &Shown<'_>) -> Vec<UpdateSource> {
    let holds = picture.snapshot.holds();
    let held = |at: usize| (holds.get(at / ADDRESSES)).is_some_and(|set| set.has(at % ADDRESSES));
    let owner = |at: u32| shown.below(at, |cue| picture.patch.given(cue, at).map(|_| None));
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
