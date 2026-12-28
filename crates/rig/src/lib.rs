//! The Rig: a mode of a fixture at an address becomes writers and each light's fields. The
//! only crate that knows an address belongs to a fixture. A calculation: it runs off the
//! tick thread and may use the heap. The tick reads the field table ([`FieldPlan`]) every
//! frame: a light index to the channels its words go to.
//!
//! ```text
//! mode + address + first light --compile--> writers + how many lights + fields | Unfit
//! patch + command + library --Patch::update--> new patch + effects | Refusal
//! ```
//!
//! Each light's fields ([`LightFields`]) say what a value of it offers on each channel:
//! the bytes its writers write, but a colour alone is not dimmed (cx-4). The tick does
//! not use them until one mixer decides per channel (#250).
//!
//! A fixture has one light per declared head or named beam, in the order of the mode.
//! The fixture itself comes first when it has a shared channel. A mode without heads
//! or beams is one light.
//!
//! Each channel of a light, by what it does and what else the light has:
//!
//! | Channel | Writer |
//! |---|---|
//! | any that [drives a laser](fixture_library::Channel::drives_a_laser) | fixed: its dark value. Only Channels sets it |
//! | dimmer | intensity; none on a Smoke or Hazer channel that runs fog ([`runs_fog`](fixture_library::Channel::runs_fog)) |
//! | red, green, blue | its part of the colour, less the shared part when the light has white, times intensity when no dimmer carries it |
//! | white | the part red, green and blue share, times intensity when no dimmer carries it |
//! | cyan, magenta, yellow | full less red, green, blue (times intensity when no dimmer carries it) |
//! | pan, tilt | its part of the position; full less it when the channel runs down |
//! | a colour or gobo wheel | the slot of the colour or gobo the light holds (`capabilities.rs`) |
//! | a fine byte | joins the first coarse channel of the light that does the same and has no fine byte yet |
//! | shutter, strobe | fixed: the value that lets light out |
//! | white, amber or UV when nothing in the mode mixes a colour | intensity, or fixed at full beside a dimmer |
//! | a shutter in a mode with no dimmer and no emitter | intensity: closed at 0%, else open |
//! | what a line of the configuration moves | the value of the control (`controls.rs`): only [`LightFields`] has it, and no writer |
//! | anything else | fixed: its default, else 0 |
//!
//! A writer that takes from a light writes the rest of its channel while nothing holds the
//! part it takes.
//!
//! Every channel of the mode is written by one writer. A channel two heads name is the
//! fixture's own (a shared dimmer, a strobe): the fixture's light writes it, so no two
//! writers reach one channel (decision 48, `docs/design/who-wins.md`).

#![cfg_attr(not(any(test, feature = "ts")), no_std)] // the TypeScript types may use std
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

extern crate alloc;

mod capabilities;
pub mod channels;
mod controls;
mod fields;
mod patch;
pub mod room;
pub mod stage;
mod table;
pub mod writer;

pub use capabilities::{gobos, supports};
pub use controls::{ControlFault, ControlKind, ControlLine, ControlLines, ControlPlace};
pub use fields::{ColourTake, IntensityTake, LayerField, LightFields, Shows};
pub use patch::{
    Axis, Cells, ChannelUse, Given, GroupHold, GroupProperties, LayerLight, LayerLights, LayerStep,
    Limit, LitFixture, NewTravel, PaletteNumbers, Patch, PatchEffect, Placed, Swing, Unplaced,
    Whole, properties_in,
};
pub use table::{FieldPlan, Targets, Words};

use capabilities::Wheels;

use alloc::collections::BTreeMap;
use alloc::format;
use alloc::string::String;
use alloc::vec;
use alloc::vec::Vec;
use channels::Carry;
use engine_core::{
    ADDRESSES, Channel, ChannelNumbers, Color, Configured, Field, Flags, Follows, LightNumber,
    Lights, Pair, Pixels, Refusal, Universes,
};
use fixture_library::{Byte, Function, Layout, Mode};
pub use writer::Part;
use writer::{Less, Place, Scale, Sense, Take, Travel, Writer};

/// A mode at an address, compiled.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Rigged {
    /// One per channel a light writes, or one per coarse and fine pair. A channel no light
    /// writes shows its rest.
    pub writers: Vec<Writer>,
    /// How many lights the mode makes, numbered on from the first.
    pub lights: u16,
    /// Each channel of the mode as its file says ([`channels::lower`]), in channel order.
    pub configured: Vec<Configured>,
    /// Its channels that follow a modifier, in channel order, a pair as one word.
    pub followers: Vec<Field>,
    /// One per light, in light order: its fields and what a value offers on them.
    pub fields: Vec<LightFields>,
    /// The channels that make its body and its light.
    pub(crate) lamps: stage::Lamps,
}

/// Why a mode does not fit where it was put.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Unfit {
    /// The address is not one of this engine.
    Refused(Refusal),
    /// The mode's `channels` run past the end of the universe.
    PastTheEnd { channels: usize },
    /// The mode makes `needs` lights from the first: past the engine's last light.
    TooManyLights { needs: usize },
}

/// The writers of `mode` at `at`, its lights numbered from `first`, and its channels as
/// its file says. The address and the light numbers are checked against this engine's
/// `universes` and `lights`. A fine byte joins its coarse only where the lowering pairs
/// them: a pair only when certain (#249).
pub fn compile(
    mode: &Mode,
    at: ChannelNumbers,
    first: LightNumber,
    universes: Universes,
    lights: Lights,
) -> Result<Rigged, Unfit> {
    compile_with(
        &ControlLines::shipped(),
        mode,
        at,
        first,
        (universes, lights),
    )
}

/// [`compile`] with the controls `lines` of the configuration.
pub(crate) fn compile_with(
    lines: &ControlLines,
    mode: &Mode,
    at: ChannelNumbers,
    first: LightNumber,
    (universes, lights): (Universes, Lights),
) -> Result<Rigged, Unfit> {
    let places = places(mode.channels.len(), at, universes)?;
    let first_channel = flat(at);
    let space = usize::from(universes.count()) * ADDRESSES;
    let lowered = u32::try_from(first_channel)
        .ok()
        .zip(u32::try_from(space).ok())
        .and_then(|(first, space)| channels::lower(mode, first, space).ok())
        .ok_or(Unfit::PastTheEnd {
            channels: mode.channels.len(),
        })?;
    let needs = lights_of(mode);
    let numbers = (0..needs)
        .map(|offset| {
            u16::try_from(offset)
                .ok()
                .and_then(|offset| first.index().checked_add(offset))
                .and_then(|index| LightNumber::new(index, lights))
        })
        .collect::<Option<Vec<_>>>()
        .ok_or(Unfit::TooManyLights { needs })?;
    let mut of_light: Vec<Vec<(usize, &fixture_library::Channel)>> = vec![vec![]; needs];
    // what carries each channel of a light, beside it
    let mut carries: Vec<Vec<Carry>> = vec![vec![]; needs];
    let carried = channels::carries(&mode.channels, mode.heads());
    for (((index, channel), owner), carry) in mode
        .channels
        .iter()
        .enumerate()
        .zip(owners(mode))
        .zip(carried)
    {
        if let (Some(channels), Some(carries)) = (of_light.get_mut(owner), carries.get_mut(owner)) {
            channels.push((index, channel));
            carries.push(carry);
        }
    }
    let field = |index: usize| {
        let at = u32::try_from(first_channel + index).unwrap_or(u32::MAX);
        lowered
            .pairs
            .iter()
            .find(|pair| pair.coarse == at)
            .map_or(Field::Byte(at), |&pair| Field::Word(pair))
    };
    let rest = |index: usize| lowered.channels.get(index).map_or(0, |config| config.rest);
    let every: Vec<_> = mode.channels.iter().enumerate().collect();
    // the channels of a field, from 1 in the fixture, with their values at rest
    let homes = |at: Field| {
        let home = |at: u32| {
            let index = usize::try_from(at).ok()?.checked_sub(first_channel)?;
            Some((u16::try_from(index + 1).ok()?, rest(index)))
        };
        match at {
            Field::Byte(at) => [home(at), None],
            Field::Word(pair) => [home(pair.coarse), home(pair.fine)],
        }
    };
    let mut writers: Vec<(usize, Writer)> = Vec::new();
    let mut fields = Vec::with_capacity(needs);
    for ((channels, carries), number) in of_light.iter().zip(&carries).zip(&numbers) {
        let has = Has::of(channels.iter().map(|(_, c)| *c));
        let own = has_own(mode) && *number == first;
        let wheels = Wheels::of(channels, if own { &every } else { channels });
        // the writers of each channel: none yet for a fine byte
        let bound: Vec<Vec<Writer>> = channels
            .iter()
            .zip(carries)
            .map(
                |(&(index, channel), &carry)| match (channel.byte, places.get(index)) {
                    (Byte::Coarse, Some(&place)) => wheels
                        .bind(index, channel, *number, place, rest(index))
                        .unwrap_or_else(|| {
                            Ok(coarse(channel, has, carry, *number, place, rest(index))
                                .into_iter()
                                .collect())
                        }),
                    (Byte::Coarse | Byte::Fine, _) => Ok(vec![]),
                },
            )
            .collect::<Result<_, _>>()?;
        let every: Vec<_> = channels.iter().map(|(_, channel)| *channel).collect();
        let controls = lines.takes(&every, carries, has.dimmer);
        fields.push(LightFields::of(
            number.index(),
            channels
                .iter()
                .zip(&bound)
                .enumerate()
                .map(|(place, (&(index, _), bound))| {
                    let control = controls.iter().find(|(at, _)| *at == place);
                    let at = field(index);
                    let control = control.map(|(_, take)| take.clone().on(homes(at)));
                    (at, bound.as_slice(), control)
                }),
        ));
        writers.extend(
            channels
                .iter()
                .zip(bound)
                .flat_map(|(&(index, _), bound)| bound.into_iter().map(move |w| (index, w))),
        );
    }
    // a channel no light writes shows its rest: a wheel's bypass is its rest too
    writers.retain(|(_, writer)| !matches!(writer, Writer::Fixed { .. }));
    let index_of = |channel: u32| {
        usize::try_from(channel)
            .ok()
            .and_then(|channel| channel.checked_sub(first_channel))
    };
    for pair in &lowered.pairs {
        let (Some(coarse), Some(fine)) = (index_of(pair.coarse), index_of(pair.fine)) else {
            continue;
        };
        let Some(&place) = places.get(fine) else {
            continue;
        };
        let first = writers.iter_mut().find(|(index, _)| *index == coarse);
        join(first.map(|(_, writer)| writer), place, rest(fine));
    }
    let bands = (fields.iter().flat_map(LightFields::controls))
        .filter_map(|(at, take)| {
            let (Field::Byte(at) | Field::Word(Pair { coarse: at, .. })) = at;
            let named = lines.function_of(take.control);
            Some((index_of(at)?, (take.band()?, named)))
        })
        .collect();
    // in channel order, a wheel's slots right after it (the sort is stable)
    writers.sort_by_key(|&(index, _)| index);
    Ok(Rigged {
        writers: writers.into_iter().map(|(_, writer)| writer).collect(),
        lights: u16::try_from(needs).unwrap_or(u16::MAX),
        configured: configured(&lowered, &fields),
        followers: followers(&lowered),
        fields,
        lamps: stage::Lamps::of(mode, &lowered, first_channel, &bands),
    })
}

/// The channels of a lowered mode as the tick keeps them: rest, dark, flags and what
/// each follows, all from the file. A channel that follows the Grand Master carries the
/// intensity of its light: the fader of a cue stack scales it too (A 45). The values of a control
/// fade in its band, and its steps jump.
fn configured(lowered: &channels::Lowered, fields: &[LightFields]) -> Vec<Configured> {
    let controls: BTreeMap<u32, Option<[u8; 2]>> = (fields.iter())
        .flat_map(LightFields::controls)
        .flat_map(|(at, take)| {
            let (first, fine) = match at {
                Field::Byte(at) => (at, None),
                Field::Word(pair) => (pair.coarse, Some(pair.fine)),
            };
            let fades = take.fades();
            [Some(first), fine]
                .into_iter()
                .flatten()
                .map(move |at| (at, fades))
        })
        .collect();
    let paired = |at: u32| lowered.pairs.iter().any(|p| p.coarse == at || p.fine == at);
    lowered
        .channels
        .iter()
        .map(|c| {
            let fades = controls.get(&c.at).copied().unwrap_or(match c.change {
                channels::Change::Fade => Some(c.fades),
                channels::Change::Jump => None,
            });
            let fade = fades.map_or(Flags::NONE, |fades| Flags::FADE.within(fades));
            let pair = if paired(c.at) {
                Flags::PAIR
            } else {
                Flags::NONE
            };
            let intensity = if c.follows.has(Follows::MASTER) {
                Flags::INTENSITY
            } else {
                Flags::NONE
            };
            Configured {
                at: c.at,
                rest: c.rest,
                dark: c.dark,
                flags: fade.with(pair).with(intensity),
                follows: c.follows,
            }
        })
        .collect()
}

/// The channels of a lowered mode that follow a modifier, in channel order: a pair as
/// one word at its coarse byte, so the modifiers move it as one 16-bit value.
fn followers(lowered: &channels::Lowered) -> Vec<Field> {
    lowered
        .channels
        .iter()
        .filter(|c| c.follows != Follows::NONE)
        .filter_map(|c| {
            if lowered.pairs.iter().any(|p| p.fine == c.at) {
                return None;
            }
            Some(
                lowered
                    .pairs
                    .iter()
                    .find(|p| p.coarse == c.at)
                    .map_or(Field::Byte(c.at), |pair| Field::Word(*pair)),
            )
        })
        .collect()
}

/// How many lights `mode` makes: one per head, and the fixture itself when it has a
/// channel of its own.
fn lights_of(mode: &Mode) -> usize {
    mode.heads().len() + usize::from(has_own(mode))
}

/// True when the fixture itself is a light: it has no heads, or a channel in none.
fn has_own(mode: &Mode) -> bool {
    mode.heads().is_empty() || heads(mode).iter().any(Option::is_none)
}

/// The one head of each channel. `None` for a channel in no head, and for one two heads
/// name: it is the fixture's own.
fn heads(mode: &Mode) -> Vec<Option<usize>> {
    let mut heads: Vec<Vec<usize>> = vec![Vec::new(); mode.channels.len()];
    for (head, channels) in mode.heads().iter().enumerate() {
        for &channel in channels {
            if let Some(slot) = heads.get_mut(usize::from(channel))
                && slot.last() != Some(&head)
            {
                slot.push(head);
            }
        }
    }
    heads
        .into_iter()
        .map(|heads| match heads.as_slice() {
            &[head] => Some(head),
            _ => None,
        })
        .collect()
}

/// A generic strip of `pixels` pixels without a definition file: its model's name, and a
/// mode of one head per pixel in one row.
fn strip(pixels: Pixels, color: Color) -> (&'static str, Mode) {
    let model = match color {
        Color::Rgb => "RGB strip",
        Color::Rgbw => "RGBW strip",
    };
    let name = format!("{} pixels", pixels.count());
    (model, pixel_grid(name, pixels.count(), 1, color))
}

/// A generic pixel panel of `columns` by `rows` pixels without a definition file: its
/// model's name, and a mode of one head per pixel, row by row.
fn panel(columns: Pixels, rows: Pixels, color: Color) -> (&'static str, Mode) {
    let model = match color {
        Color::Rgb => "Pixel panel",
        Color::Rgbw => "RGBW pixel panel",
    };
    let name = format!("{} columns, {} rows", columns.count(), rows.count());
    let mode = pixel_grid(name, columns.count(), rows.count(), color);
    (model, mode)
}

/// A mode `name` of `width` by `height` heads, row by row: each head has one channel for
/// red, green and blue, and one for white with `Rgbw`.
fn pixel_grid(name: String, width: u16, height: u16, color: Color) -> Mode {
    let functions: &[Function] = match color {
        Color::Rgb => &[Function::Red, Function::Green, Function::Blue],
        Color::Rgbw => &[
            Function::Red,
            Function::Green,
            Function::Blue,
            Function::White,
        ],
    };
    let channel = |function: &Function| {
        let mut channel = fixture_library::Channel {
            name: format!("{function:?}"),
            declared: Default::default(),
            byte: Byte::Coarse,
            default: None,
            direction: None,
            ranges: vec![],
        };
        channel.declared.colour = Some(function.clone());
        channel
    };
    let size = functions.len();
    let pixels = usize::from(width) * usize::from(height);
    Mode {
        name,
        channels: (0..pixels)
            .flat_map(|_| functions.iter().map(channel))
            .collect(),
        beams: vec![],
        pixels: (0..pixels)
            .map(|pixel| {
                (pixel * size..(pixel + 1) * size)
                    .filter_map(|c| u16::try_from(c).ok())
                    .collect()
            })
            .collect(),
        layout: Some(Layout { width, height }),
        degrees: None,
    }
}

/// Adds `fine`, its rest `rest`, to a writer that takes a light into one byte.
/// False for any other.
fn join(writer: Option<&mut Writer>, fine: Channel, rest: u8) -> bool {
    match writer {
        Some(Writer::Takes { at, unheld, .. }) => match *at {
            Place::Byte(coarse) => {
                *at = Place::Pair { coarse, fine };
                *unheld |= u16::from(rest);
                true
            }
            Place::Pair { .. } => false,
        },
        Some(
            Writer::Fixed { .. }
            | Writer::Picks { .. }
            | Writer::ColourSlot { .. }
            | Writer::GoboSlot { .. },
        )
        | None => false,
    }
}

/// The channel of each of the `count` channels from `at`. Past address 512 a fixture runs
/// on at address 1 of the next universe, as an output streams a run of universes.
fn places(count: usize, at: ChannelNumbers, universes: Universes) -> Result<Vec<Channel>, Unfit> {
    at.check(universes).map_err(Unfit::Refused)?;
    let start = flat(at);
    if start + count > usize::from(universes.count()) * ADDRESSES {
        return Err(Unfit::PastTheEnd { channels: count });
    }
    (start..start + count)
        .map(|channel| {
            unflat(channel)
                .ok_or(Unfit::PastTheEnd { channels: count })?
                .check(universes)
                .map_err(Unfit::Refused)
        })
        .collect()
}

/// A channel counted from 0 over every universe in a row: `at` must be checked.
pub fn flat(at: ChannelNumbers) -> usize {
    usize::from(at.universe.saturating_sub(1)) * ADDRESSES
        + usize::from(at.address.saturating_sub(1))
}

/// The channel `flat` counts, as a client counts it.
pub fn unflat(flat: usize) -> Option<ChannelNumbers> {
    Some(ChannelNumbers {
        universe: u16::try_from(flat / ADDRESSES + 1).ok()?,
        address: u16::try_from(flat % ADDRESSES + 1).ok()?,
    })
}

/// The light that writes each channel, counted from the fixture's first: the fixture
/// itself is 0 when it is a light, then each head in order.
fn owners(mode: &Mode) -> Vec<usize> {
    let first_head = usize::from(has_own(mode));
    heads(mode)
        .into_iter()
        .map(|head| head.map_or(0, |head| first_head + head))
        .collect()
}

/// What else a light's channels do, which changes how each is written.
#[derive(Clone, Copy)]
struct Has {
    /// A dimmer channel: a colour beside it stays whole (`take`).
    dimmer: bool,
    /// White: red, green and blue leave out the part they share.
    white: bool,
}

impl Has {
    fn of<'a>(channels: impl Iterator<Item = &'a fixture_library::Channel>) -> Self {
        let mut has = Self {
            dimmer: false,
            white: false,
        };
        for channel in channels.filter(|c| c.byte == Byte::Coarse && !c.drives_a_laser()) {
            let function = channel.role();
            has.dimmer |= function == Function::Dimmer;
            has.white |= function == Function::White;
        }
        has
    }
}

/// The writer of a coarse channel a light writes; none for one that shows its rest.
fn coarse(
    channel: &fixture_library::Channel,
    has: Has,
    carry: Carry,
    light: LightNumber,
    place: Channel,
    rest: u8,
) -> Option<Writer> {
    take(channel, has, carry).map(|take| Writer::Takes {
        light,
        take,
        at: Place::Byte(place),
        unheld: u16::from(rest) << 8,
    })
}

/// What a channel takes from its light, using the same travel as its lowered config.
/// Its colour is scaled by intensity only when nothing carries its light: one dimming
/// for each light path (#395).
fn take(channel: &fixture_library::Channel, has: Has, carry: Carry) -> Option<Take> {
    if channel.drives_a_laser() {
        return None;
    }
    let scale = match (carry, has.dimmer) {
        (Carry::Lit, false) => Scale::ByIntensity,
        // A colour on a light with a dimmer of its own stays whole: that dimmer takes the
        // intensity (GLP JDC1 SPix: a channel two cells name is on the fixture's light).
        (Carry::Lit, true) | (Carry::Carried | Carry::SharedBesideHeads, _) => Scale::Whole,
        // a shared dimmer that rests open takes nothing
        (Carry::RestsOpen, _) => return None,
        (Carry::Intensity, _) => {
            return Some(match channels::closes(channel) {
                Some((dark, open)) => Take {
                    scale: Scale::Opens,
                    sense: if dark < open {
                        Sense::Rising
                    } else {
                        Sense::Falling
                    },
                    travel: Travel {
                        low: dark.min(open),
                        high: dark.max(open),
                    },
                    ..Take::INTENSITY
                },
                None => Take::INTENSITY,
            });
        }
    };
    let primary = |of| Take {
        of,
        less: if has.white {
            Less::Shared
        } else {
            Less::Nothing
        },
        scale,
        sense: Sense::Rising,
        travel: Travel::FULL,
    };
    let filter = |of| Take {
        of,
        less: Less::Nothing,
        scale,
        sense: Sense::Falling,
        travel: Travel::FULL,
    };
    let travels = |of, travel: channels::Travel| Take {
        of,
        less: Less::Nothing,
        scale: Scale::Whole,
        sense: match travel.sense {
            channels::Sense::Falling => Sense::Falling,
            channels::Sense::Rising => Sense::Rising,
        },
        travel: Travel {
            low: travel.low,
            high: travel.high,
        },
    };
    let take = match channel.role() {
        Function::Dimmer => travels(Part::Intensity, channels::travel(channel)),
        Function::Pan => travels(Part::Pan, channels::axis::classify(channel).travel()?),
        Function::Tilt => travels(Part::Tilt, channels::axis::classify(channel).travel()?),
        Function::Red => primary(Part::Red),
        Function::Green => primary(Part::Green),
        Function::Blue => primary(Part::Blue),
        Function::White => Take {
            of: Part::Shared,
            less: Less::Nothing,
            scale,
            sense: Sense::Rising,
            travel: Travel::FULL,
        },
        // an LED of such a colour stays at 0, as an amber does
        Function::Cyan | Function::Magenta | Function::Yellow if !channel.filters() => return None,
        Function::Cyan => filter(Part::Red),
        Function::Magenta => filter(Part::Green),
        Function::Yellow => filter(Part::Blue),
        // a control moves each LED past red, green, blue and white, and the beam
        // ([`ControlLines::takes`]). Wheels are bound in `capabilities.rs`
        Function::Amber
        | Function::Uv
        | Function::Indigo
        | Function::Lime
        | Function::Hue
        | Function::Saturation
        | Function::Lightness
        | Function::Value
        | Function::ColorTemperature
        | Function::Zoom
        | Function::Focus
        | Function::Iris
        | Function::Frost
        | Function::Gobo
        | Function::ColorWheel
        | Function::Strobe
        | Function::Shutter
        | Function::Prism
        | Function::Speed
        | Function::Effect
        | Function::Control
        | Function::NoFunction
        | Function::Other(_) => return None,
    };
    Some(take)
}
