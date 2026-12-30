//! The answer to `Controls` (#396): a patched fixture's lowered mode in, every channel in
//! exactly one control out, the controls in cells, and the rules of each channel. A
//! calculation: no engine, no state.
//!
//! | The rig has (`Shape`) | The control | Order when a channel fits two |
//! |---|---|---|
//! | `Xy` | `Position`; a channel that is also a `Slot` puts its other ranges in `beyond` | 1 |
//! | `Rgb`, `Rgbw`, `Rgba`, `Cmy`, `Components` | `Colour`, a part per role and channel | 2 |
//! | `Slot` | `Choice`; one range that sweeps every byte is a `Level` | 3 |
//! | a `Word` or `Byte` no row above took | `Level` | 4 |
//!
//! Neighbouring cells equal in everything but their addresses, shifted by one stride in
//! one universe, are one run: a strip of 170 pixels is one row.

use crate::library::function;
use crate::{
    Axis, Band, Cell, Change, ChannelFollows, ChannelFunction, ChannelRange, ChannelRule,
    ChoiceItem, ColourPart, Control, ControlValue, Degrees, Direction, Does, Pace, RangeColour,
    Sense, SpeedChannel, SpeedFader, Ties, Turn,
};
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::vec;
use alloc::vec::Vec;
use engine_core::{ChannelNumbers, Field, Follows, LightNumber, Lights, Pair, Refusal, Target};
use fixture_library::{
    Channel, Does as FileDoes, Function, Mode, Pace as FilePace, Range, Turn as FileTurn,
};
use rig::Patch;
use rig::channels::{self, Config, Lowered, Shape, Slot, Ties as RigTies};

/// One channel of the mode: where it is, what the file says, how the rig lowered it.
#[derive(Clone, Copy)]
struct Info<'a> {
    at: ChannelNumbers,
    channel: &'a Channel,
    role: &'a Function,
    config: Config,
    cell: Option<u16>,
    pair: Option<u32>,
}

/// Gives the cells of `fixture` of `patch` to `read`.
pub fn with_cells<T>(
    patch: &Patch,
    fixture: u16,
    read: impl FnOnce(&[Cell]) -> T,
) -> Result<T, Refusal> {
    let (mode, lowered) = lowered_fixture(patch, fixture)?;
    let roles: Vec<_> = mode.channels.iter().map(Channel::role).collect();
    let cells = cells(mode, &roles, &lowered).ok_or(Refusal::PastTheEnd {
        channels: u16::try_from(mode.channels.len()).unwrap_or(u16::MAX),
    })?;
    Ok(read(&cells))
}

/// How far a fixture pans and tilts, from its `cells`: 0 on an axis that it does not have, and that its
/// file gives no degrees for.
pub fn travel(cells: &[Cell]) -> Degrees {
    let controls = cells.iter().flat_map(|cell| &cell.controls);
    let none = Degrees { pan: 0, tilt: 0 };
    controls.fold(none, |all, control| {
        let Control::Position {
            pan,
            tilt,
            degrees: Some(degrees),
        } = control
        else {
            return all;
        };
        Degrees {
            pan: pan.as_ref().map_or(all.pan, |_| degrees.pan),
            tilt: tilt.as_ref().map_or(all.tilt, |_| degrees.tilt),
        }
    })
}

/// The number of the channel at `at` in the fixture with the cells `cells`, from 1.
fn number_of(at: ChannelNumbers, cells: &[Cell]) -> Option<u16> {
    let first = cells.iter().filter_map(lowest).map(rig::flat).min()?;
    u16::try_from(rig::flat(at).checked_sub(first)? + 1).ok()
}

/// The channels of a fixture with strobes or speeds, from its `cells`. A strobe is here also when
/// only a hand moves its channel (a guarded channel), and another speed is not. An effect channel
/// is only in FX and Channels, and a channel that can turn a laser on only in Channels.
pub fn speeds<'a>(cells: &[Cell<'a>]) -> Vec<SpeedChannel<'a>> {
    let speed = |cell: &Cell<'a>, control: &Control<'a>| {
        let (Control::Level { label, value, .. } | Control::Choice { label, value, .. }) = control
        else {
            return None;
        };
        let (ControlValue::Byte { channel: at } | ControlValue::Word { coarse: at, .. }) = *value;
        let rule = cell.channels.iter().find(|rule| rule.channel == at);
        let rule = rule.filter(|rule| !rule.laser)?;
        // On these channels a label that gives a range from slow to fast is of a strobe.
        let flashes = matches!(
            rule.function,
            ChannelFunction::Dimmer | ChannelFunction::Shutter | ChannelFunction::Strobe
        );
        let faders = match control {
            Control::Level { does, guarded, .. } => {
                let strobe = matches!(does, ChannelFunction::Strobe | ChannelFunction::Shutter);
                let speed = strobe || (*does == ChannelFunction::Speed && !guarded);
                let band = rule.travel;
                speed
                    .then_some(SpeedFader { label, band })
                    .into_iter()
                    .collect()
            }
            Control::Choice {
                guarded, choices, ..
            } if rule.function != ChannelFunction::Effect => {
                let speed = |item: &ChoiceItem<'a>| {
                    let strobe = match item.does {
                        Some(Does::Strobe { .. }) => true,
                        None => flashes,
                        Some(_) => false,
                    };
                    let band = item.band.filter(|_| strobe || !guarded)?;
                    Some(SpeedFader {
                        label: item.label,
                        band,
                    })
                };
                choices.iter().filter_map(speed).collect()
            }
            Control::Choice { .. } | Control::Colour { .. } | Control::Position { .. } => {
                Vec::new()
            }
        };
        let strobe = match control {
            Control::Level { does, .. } => {
                matches!(does, ChannelFunction::Strobe | ChannelFunction::Shutter)
            }
            Control::Choice { choices, .. } => {
                flashes
                    || (choices.iter()).any(|item| matches!(item.does, Some(Does::Strobe { .. })))
            }
            Control::Colour { .. } | Control::Position { .. } => false,
        };
        let prism =
            rule.function == ChannelFunction::Prism || label.to_ascii_lowercase().contains("prism");
        // the order on the screen and on the controller: strobes, prisms, then each other speed
        let rank = if strobe {
            0
        } else if prism {
            1
        } else {
            2
        };
        (!faders.is_empty()).then_some((
            rank,
            SpeedChannel {
                name: label,
                channel: number_of(at, cells)?,
                strobe,
                faders,
            },
        ))
    };
    let of = |cell: &Cell<'a>| -> Vec<_> {
        cell.controls
            .iter()
            .filter_map(|control| speed(cell, control))
            .collect()
    };
    let mut all: Vec<_> = cells.iter().flat_map(of).collect();
    // stable: the channels of one kind keep their order
    all.sort_by_key(|(rank, _)| *rank);
    all.into_iter().map(|(_, speed)| speed).collect()
}

/// Lower the requested fixture for a Controls reply. Use the same compiled dimmer
/// fields that the Mixer uses: the highest intensity wins on each of them.
fn lowered_fixture(patch: &Patch, fixture: u16) -> Result<(&Mode, Lowered), Refusal> {
    let (mode, lowered) = patch.lowered(fixture)?;
    let dimmers = patch
        .runs(Target::Fixture { fixture })?
        .into_iter()
        .flat_map(|run| run.first().index()..run.first().index() + run.count())
        .filter_map(|index| LightNumber::new(index, Lights::MOST))
        .filter_map(|light| patch.fields(light))
        .flat_map(rig::LightFields::dimmers);
    Ok((mode, lowered.with_dimmer_ties(dimmers, RigTies::Highest)))
}

/// The cells of `mode` lowered as `lowered`: the fixture's own first, then each cell in
/// order, neighbours in runs. `roles` holds each channel's [`Channel::role`], in mode order.
/// `None` only for a channel past the last universe, which a patched fixture never has.
fn cells<'a>(mode: &'a Mode, roles: &'a [Function], lowered: &'a Lowered) -> Option<Vec<Cell<'a>>> {
    let infos = infos(mode, roles, lowered)?;
    let by_at: BTreeMap<u32, Info<'a>> = infos.iter().map(|i| (i.config.at, *i)).collect();
    let mut used = BTreeSet::new();
    let mut controls: BTreeMap<Option<u16>, Vec<Control>> = BTreeMap::new();
    let slots: BTreeMap<u32, &[Slot]> = lowered
        .compounds
        .iter()
        .filter_map(|c| match &c.shape {
            Shape::Slot { at, slots } => Some((*at, slots.as_slice())),
            Shape::Byte(_)
            | Shape::Word(_)
            | Shape::Xy { .. }
            | Shape::Rgb(_)
            | Shape::Rgbw(_)
            | Shape::Rgba(_)
            | Shape::Cmy(_)
            | Shape::Components(_) => None,
        })
        .collect();

    for compound in &lowered.compounds {
        if let Shape::Xy { pan, tilt, degrees } = &compound.shape {
            let axis = |field: &Field| axis(field, &by_at, &slots);
            if let (Some(pan_axis), Some(tilt_axis)) = (axis(pan), axis(tilt)) {
                take(*pan, &mut used);
                take(*tilt, &mut used);
                controls
                    .entry(compound.head)
                    .or_default()
                    .push(Control::Position {
                        pan: Some(pan_axis),
                        tilt: Some(tilt_axis),
                        degrees: degrees.map(travel_in_degrees),
                    });
            }
        }
    }
    for info in infos
        .iter()
        .filter(|info| channels::has_position(info.channel))
    {
        let field = field(info);
        let own = controls.entry(info.cell).or_default();
        if own.iter().any(|c| matches!(c, Control::Position { .. })) {
            continue; // the first axis of a head gives its position
        }
        let Some(axis) = axis(&field, &by_at, &slots) else {
            continue;
        };
        take(field, &mut used);
        let (pan, tilt) = if *info.role == Function::Pan {
            (Some(axis), None)
        } else {
            (None, Some(axis))
        };
        own.push(Control::Position {
            pan,
            tilt,
            degrees: mode.degrees.map(travel_in_degrees),
        });
    }
    for compound in &lowered.compounds {
        let fields: Vec<Field> = match &compound.shape {
            Shape::Rgb(f) | Shape::Cmy(f) => f.to_vec(),
            Shape::Rgbw(f) | Shape::Rgba(f) => f.to_vec(),
            Shape::Components(parts) => parts.iter().map(|(_, f)| *f).collect(),
            Shape::Byte(_) | Shape::Word(_) | Shape::Xy { .. } | Shape::Slot { .. } => continue,
        };
        if fields
            .iter()
            .any(|f| ats(*f).iter().any(|at| used.contains(at)))
        {
            continue;
        }
        let parts: Option<Vec<ColourPart>> = fields
            .iter()
            .map(|f| {
                let info = by_at.get(&coarse(*f))?;
                Some(ColourPart {
                    role: function(info.role),
                    label: &info.channel.name,
                    value: value(*f, &by_at)?,
                })
            })
            .collect();
        if let Some(parts) = parts {
            fields.iter().for_each(|f| take(*f, &mut used));
            controls
                .entry(compound.head)
                .or_default()
                .push(Control::Colour { parts });
        }
    }
    let fines: BTreeSet<u32> = lowered.pairs.iter().map(|p| p.fine).collect();
    for compound in &lowered.compounds {
        let Shape::Slot { at, slots } = &compound.shape else {
            continue;
        };
        let Some(info) = by_at.get(at) else { continue };
        if used.contains(at) || fader(slots) {
            continue;
        }
        // a slot is always on a coarse byte: its pair is its fine
        let field = match info.pair {
            Some(fine) => Field::Word(Pair { coarse: *at, fine }),
            None => Field::Byte(*at),
        };
        let Some(value) = value(field, &by_at) else {
            continue;
        };
        take(field, &mut used);
        controls
            .entry(compound.head)
            .or_default()
            .push(Control::Choice {
                label: &info.channel.name,
                value,
                guarded: info.channel.guarded(),
                choices: picks(slots, info, &infos),
            });
    }
    for info in &infos {
        let at = info.config.at;
        if used.contains(&at) || fines.contains(&at) {
            continue;
        }
        let field = field(info);
        let Some(value) = value(field, &by_at) else {
            continue;
        };
        take(field, &mut used);
        controls.entry(info.cell).or_default().push(Control::Level {
            label: &info.channel.name,
            does: function(info.role),
            value,
            guarded: info.channel.guarded(),
        });
    }

    let mut rules: BTreeMap<Option<u16>, Vec<ChannelRule>> = BTreeMap::new();
    for info in &infos {
        rules.entry(info.cell).or_default().push(rule(info, &by_at));
    }
    let mut cells: Vec<Cell> = Vec::new();
    let keys: BTreeSet<Option<u16>> = controls.keys().chain(rules.keys()).copied().collect();
    for key in keys {
        let cell = Cell {
            cell: key,
            count: 1,
            stride: 0,
            controls: controls.remove(&key).unwrap_or_default(),
            channels: rules.remove(&key).unwrap_or_default(),
        };
        match cells
            .last_mut()
            .and_then(|run| Some((joins(run, &cell)?, run)))
        {
            Some((stride, run)) => {
                run.stride = stride;
                run.count = run.count.saturating_add(1);
            }
            None => cells.push(cell),
        }
    }
    Some(cells)
}

fn infos<'a>(mode: &'a Mode, roles: &'a [Function], lowered: &Lowered) -> Option<Vec<Info<'a>>> {
    let cells: BTreeMap<u32, Option<u16>> = lowered
        .compounds
        .iter()
        .filter_map(|c| match c.shape {
            Shape::Byte(at) => Some((at, c.head)),
            Shape::Word(_)
            | Shape::Xy { .. }
            | Shape::Rgb(_)
            | Shape::Rgbw(_)
            | Shape::Rgba(_)
            | Shape::Cmy(_)
            | Shape::Components(_)
            | Shape::Slot { .. } => None,
        })
        .collect();
    let partner: BTreeMap<u32, u32> = lowered
        .pairs
        .iter()
        .flat_map(|p| [(p.coarse, p.fine), (p.fine, p.coarse)])
        .collect();
    mode.channels
        .iter()
        .zip(roles)
        .zip(&lowered.channels)
        .map(|((channel, role), config)| {
            Some(Info {
                at: numbers(config.at)?,
                channel,
                role,
                config: *config,
                cell: cells.get(&config.at).copied().flatten(),
                pair: partner.get(&config.at).copied(),
            })
        })
        .collect()
}

/// The stride at which a run takes `cell`: `cell` is the next one and equals the run's
/// first moved by one more stride, in everything but its addresses, in the same universe.
fn joins(run: &Cell, cell: &Cell) -> Option<u16> {
    let (first, next) = (run.cell?, cell.cell?);
    if u32::from(first) + u32::from(run.count) != u32::from(next) {
        return None;
    }
    let (start, here) = (lowest(run)?, lowest(cell)?);
    if start.universe != here.universe {
        return None;
    }
    let by = here.address.checked_sub(start.address)?;
    let stride = if run.count == 1 { by } else { run.stride };
    if stride == 0 || stride.checked_mul(run.count)? != by {
        return None;
    }
    let controls: Vec<Control> = run.controls.iter().map(|c| moved_control(c, by)).collect();
    let channels: Vec<ChannelRule> = run.channels.iter().map(|r| moved_rule(r, by)).collect();
    (controls == cell.controls && channels == cell.channels).then_some(stride)
}

/// One named range that sweeps every byte: a fader, no choice.
fn fader(slots: &[Slot]) -> bool {
    matches!(slots, [slot] if slot.sweep.is_some_and(|t| t.low == 0 && t.high == u8::MAX))
}

fn lowest(cell: &Cell) -> Option<ChannelNumbers> {
    cell.channels
        .iter()
        .map(|r| r.channel)
        .min_by_key(|c| (c.universe, c.address))
}

fn moved(at: ChannelNumbers, by: u16) -> ChannelNumbers {
    ChannelNumbers {
        universe: at.universe,
        address: at.address.saturating_add(by),
    }
}

fn moved_value(value: ControlValue, by: u16) -> ControlValue {
    match value {
        ControlValue::Byte { channel } => ControlValue::Byte {
            channel: moved(channel, by),
        },
        ControlValue::Word { coarse, fine } => ControlValue::Word {
            coarse: moved(coarse, by),
            fine: moved(fine, by),
        },
    }
}

fn moved_control<'a>(control: &Control<'a>, by: u16) -> Control<'a> {
    let axis = |a: &Axis<'a>| Axis {
        value: moved_value(a.value, by),
        ..a.clone()
    };
    match control {
        Control::Colour { parts } => Control::Colour {
            parts: parts
                .iter()
                .map(|p| ColourPart {
                    value: moved_value(p.value, by),
                    ..*p
                })
                .collect(),
        },
        Control::Position { pan, tilt, degrees } => Control::Position {
            pan: pan.as_ref().map(axis),
            tilt: tilt.as_ref().map(axis),
            degrees: *degrees,
        },
        Control::Choice {
            label,
            value,
            guarded,
            choices,
        } => Control::Choice {
            label,
            value: moved_value(*value, by),
            guarded: *guarded,
            choices: choices.clone(),
        },
        Control::Level {
            label,
            does,
            value,
            guarded,
        } => Control::Level {
            label,
            does: *does,
            value: moved_value(*value, by),
            guarded: *guarded,
        },
    }
}

fn moved_rule<'a>(rule: &ChannelRule<'a>, by: u16) -> ChannelRule<'a> {
    ChannelRule {
        channel: moved(rule.channel, by),
        pair: rule.pair.map(|at| moved(at, by)),
        acts_on: rule.acts_on.map(|at| moved(at, by)),
        ..rule.clone()
    }
}

fn axis<'a>(
    field: &Field,
    by_at: &BTreeMap<u32, Info<'a>>,
    slots: &BTreeMap<u32, &'a [Slot]>,
) -> Option<Axis<'a>> {
    let at = coarse(*field);
    let info = by_at.get(&at)?;
    let travel = info.config.travel;
    let beyond = slots
        .get(&at)
        .map(|slots| {
            // no two ranges of a channel overlap: one that starts outside the travel stays outside
            choices(slots, &info.channel.ranges, |range| {
                !(travel.low..=travel.high).contains(&range.min)
            })
        })
        .unwrap_or_default();
    Some(Axis {
        value: value(*field, by_at)?,
        travel: band(travel),
        beyond,
    })
}

/// The named ranges of a channel, as many as the rig named, that `keep` keeps. The rig
/// names each range of the channel in order.
fn choices<'a>(
    slots: &'a [Slot],
    ranges: &'a [Range],
    keep: impl Fn(&Range) -> bool,
) -> Vec<ChoiceItem<'a>> {
    slots
        .iter()
        .zip(ranges)
        .filter(|(_, range)| keep(range))
        .map(|(slot, range)| ChoiceItem {
            label: &slot.label,
            low: range.min,
            high: range.max,
            byte: slot.byte,
            gobo: None,
            band: slot.sweep.map(band),
            does: range.does.as_ref().map(does),
        })
        .collect()
}

/// Every named range of the channel `info`, each with the gobo that it picks on its light.
fn picks<'a>(slots: &'a [Slot], info: &Info<'a>, infos: &[Info<'a>]) -> Vec<ChoiceItem<'a>> {
    let light = infos
        .iter()
        .filter(|other| other.cell == info.cell)
        .map(|other| other.channel);
    choices(slots, &info.channel.ranges, |_| true)
        .into_iter()
        .zip(rig::gobos(light, info.channel))
        .map(|(item, gobo)| ChoiceItem { gobo, ..item })
        .collect()
}

fn rule<'a>(info: &Info<'a>, by_at: &BTreeMap<u32, Info<'a>>) -> ChannelRule<'a> {
    let config = info.config;
    ChannelRule {
        channel: info.at,
        name: &info.channel.name,
        function: function(info.role),
        rest: config.rest,
        dark: config.dark,
        change: match config.change {
            channels::Change::Fade => Change::Fade,
            channels::Change::Jump => Change::Jump,
        },
        ties: match config.ties {
            RigTies::Latest => Ties::Latest,
            RigTies::Highest => Ties::Highest,
        },
        follows: ChannelFollows {
            master: config.follows.has(Follows::MASTER),
            blackout: config.follows.has(Follows::BLACKOUT),
        },
        travel: band(config.travel),
        pair: info.pair.and_then(|at| by_at.get(&at)).map(|i| i.at),
        acts_on: config.acts_on.and_then(|at| by_at.get(&at)).map(|i| i.at),
        ranges: (info.channel.ranges.iter())
            .map(|range| ChannelRange {
                low: range.min,
                high: range.max,
                label: &range.label,
            })
            .collect(),
        laser: info.channel.drives_a_laser(),
    }
}

fn value(field: Field, by_at: &BTreeMap<u32, Info>) -> Option<ControlValue> {
    Some(match field {
        Field::Byte(at) => ControlValue::Byte {
            channel: by_at.get(&at)?.at,
        },
        Field::Word(pair) => ControlValue::Word {
            coarse: by_at.get(&pair.coarse)?.at,
            fine: by_at.get(&pair.fine)?.at,
        },
    })
}

/// The coarse channel `info` with its fine one, when it has one.
fn field(info: &Info) -> Field {
    let coarse = info.config.at;
    info.pair.map_or(Field::Byte(coarse), |fine| {
        Field::Word(Pair { coarse, fine })
    })
}

fn travel_in_degrees(degrees: fixture_library::Degrees) -> Degrees {
    Degrees {
        pan: degrees.pan,
        tilt: degrees.tilt,
    }
}

fn coarse(field: Field) -> u32 {
    match field {
        Field::Byte(at) => at,
        Field::Word(pair) => pair.coarse,
    }
}

fn ats(field: Field) -> Vec<u32> {
    match field {
        Field::Byte(at) => vec![at],
        Field::Word(pair) => vec![pair.coarse, pair.fine],
    }
}

fn take(field: Field, used: &mut BTreeSet<u32>) {
    used.extend(ats(field));
}

fn numbers(at: u32) -> Option<ChannelNumbers> {
    rig::unflat(usize::try_from(at).ok()?)
}

fn band(travel: channels::Travel) -> Band {
    Band {
        low: travel.low,
        high: travel.high,
        sense: match travel.sense {
            channels::Sense::Rising => Sense::Rising,
            channels::Sense::Falling => Sense::Falling,
        },
    }
}

fn does(does: &FileDoes) -> Does<'_> {
    let colour = |c: &fixture_library::Rgb| RangeColour {
        red: c.red,
        green: c.green,
        blue: c.blue,
    };
    match does {
        FileDoes::Open => Does::Open,
        FileDoes::Closed => Does::Closed,
        FileDoes::Strobe(p) | FileDoes::Pulse(p) | FileDoes::RampUp(p) | FileDoes::RampDown(p) => {
            Does::Strobe { pace: pace(*p) }
        }
        FileDoes::Color(c) => Does::Colour { colour: colour(c) },
        FileDoes::Colors(a, b) => Does::Colours {
            first: colour(a),
            second: colour(b),
        },
        FileDoes::Rotation(t) => Does::Rotation { turn: turn(*t) },
        FileDoes::Prism { faces } => Does::Prism { faces: *faces },
        FileDoes::PrismOff => Does::PrismOff,
        FileDoes::Gobo { picture, shakes } => Does::Gobo {
            picture: picture.as_deref(),
            shakes: *shakes,
        },
        FileDoes::LampOn => Does::LampOn,
        FileDoes::LampOff => Does::LampOff,
        FileDoes::Reset => Does::Reset,
        FileDoes::Runs(d) => Does::Runs {
            direction: direction(*d),
        },
    }
}

fn direction(direction: fixture_library::Direction) -> Direction {
    match direction {
        fixture_library::Direction::Up => Direction::Up,
        fixture_library::Direction::Down => Direction::Down,
    }
}

fn pace(pace: FilePace) -> Pace {
    match pace {
        FilePace::Unsaid => Pace::Unsaid,
        FilePace::Goes(d) => Pace::Goes {
            direction: direction(d),
        },
        FilePace::Random => Pace::Random,
        FilePace::Hertz(h) => Pace::Hertz {
            from: h.from,
            to: h.to,
        },
        FilePace::RandomGoes(d) => Pace::RandomGoes {
            direction: direction(d),
        },
    }
}

fn turn(turn: FileTurn) -> Turn {
    match turn {
        FileTurn::Stop => Turn::Stop,
        FileTurn::Indexed => Turn::Indexed,
        FileTurn::Clockwise(p) => Turn::Clockwise { pace: pace(p) },
        FileTurn::CounterClockwise(p) => Turn::CounterClockwise { pace: pace(p) },
    }
}
