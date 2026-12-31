//! The attribute, the selection and the page of Channels of the programmer. The desk has one of
//! each: every window and the MIDI controller show them, and a press on any of them changes them for
//! all. The rules of a press are only here. The values of the programmer are in the engine: the
//! faders and the colours that the controller has for them are here.
//!
//! ```text
//! a press in a window, on the controller --> press()   --+
//! a value from a window or the controller --> act() ------+--> the engine, then applied()
//! what the controller set ------------------> changed() --+
//! an edit of the show ---------------------> follow()  --+--> Api::program --> each picture
//! ```

use crate::Picture;
use crate::update;
use engine::Sender;
use engine_core::room::PlaceAct;
use engine_core::{
    ADDRESSES, ChannelRun, ChannelRuns, Command, Control, ControlValue, Controls, Grouped,
    HeldLight, Light, Member, Members, PaletteKind, Patched, Position, Property, Real, Refusal,
    Rgb, Setting, Target, Text, Value,
};
use rig::room::{Aimed, fixture_of};
use rig::{ControlLine, ControlPlace, GroupValue, Part, Patch};
use std::cmp::Ordering;
use std::collections::BTreeSet;
use std::num::NonZeroU8;
use std::ops::Range;
use wire::{
    Act, Attribute, Band, ControlKind, ControlShown, HeldGroup, Linear, Ring, Select, Sense,
    StepShown,
};

/// The word of the level 1.
const LEVEL: u16 = 257;

/// The attribute that shows, and what the values of the programmer go to.
#[derive(Clone, PartialEq, Eq)]
pub(crate) struct Programmer {
    attribute: Attribute,
    selection: Selection,
    /// The first channel of the page of Channels that shows, from 1 in the fixture. The first
    /// selected fixture has it.
    channel: u16,
    /// The first selected fixture that has the attribute: its controls show. Made again with the
    /// faders at each transition, and `None` when no selected fixture has the attribute.
    shows: Option<u16>,
    /// The light, from 1, whose values the faders show, made again with them.
    light: Option<u32>,
    /// How many of the selected fixtures take a colour palette, made again with them.
    coloured: u16,
    /// The groups whose fixtures are the selection, made again with them.
    groups: Vec<Text>,
    /// The faders of the attribute, from left to right as on the screen.
    faders: Vec<Fader>,
    /// What the controller changed last.
    ring: Vec<Ring>,
}

impl Default for Programmer {
    /// Intensity shows, with nothing selected and the first page of Channels.
    fn default() -> Self {
        Self {
            attribute: Attribute::default(),
            selection: Selection::default(),
            channel: 1,
            shows: None,
            light: None,
            coloured: 0,
            groups: Vec::new(),
            faders: Vec::new(),
            ring: Vec::new(),
        }
    }
}

/// A fader of the attribute that shows: a linear value, as the fixture that shows has it.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct Fader {
    fixture: u16,
    sets: Linear,
    /// The channel with this value at the output, and its values, for a value that the programmer
    /// does not tell.
    output: Option<(u16, Band)>,
}

/// What an act of the programmer gives the engine.
pub(crate) enum Change {
    /// Each target gets its value, all in one frame.
    Values(Vec<(Target, Value)>),
    /// As `Values`, and each of `lines` gives a group with no fixture the 2 ends of a line. `far` heads
    /// cannot reach the point that they look at.
    Aimed {
        values: Vec<(Target, Value)>,
        lines: Vec<Command>,
        far: u16,
    },
    /// As `Values`, and only this part of each value is new.
    Moved(Part, Vec<(Target, Value)>),
    Commands(Vec<Command>),
}

impl Change {
    /// The commands that do the same, one after the other.
    pub fn commands(self) -> Vec<Command> {
        let set = |(target, value)| Command::SetProperty { target, value };
        match self {
            Self::Values(values) | Self::Moved(_, values) => values.into_iter().map(set).collect(),
            Self::Aimed { values, lines, .. } => values.into_iter().map(set).chain(lines).collect(),
            Self::Commands(commands) => commands,
        }
    }
}

/// What the programmer holds and what the outputs send now, for the parts of a value that the hand
/// did not change. The front has the held values: the picture comes later, so 2 fast hands would
/// lose the value of the first one.
pub(crate) struct Now<'a> {
    pub sender: &'a Sender,
    /// The picture for a hand on the screen: a step of its fader starts from the value of a channel
    /// that the programmer does not hold.
    pub picture: Option<&'a Picture>,
}

/// The position of each head of `members`, and of each group of `groups` with no fixture, that looks
/// at `at`, or along the line from there to `to`.
fn aimed(
    (members, groups): (&[Member], &[Text]),
    at: [i32; 3],
    to: Option<[i32; 3]>,
    now: &Now,
) -> Result<Change, Refusal> {
    let (show, patch) = (now.sender.show(), now.sender.patch());
    let aims = if members.is_empty() && !groups.is_empty() {
        Vec::new()
    } else {
        show.venue().aims(members, at, to, &patch)?
    };
    let mut far = aims.iter().filter(|(_, aim)| !aim.reaches).count();
    let value = |&(fixture, aim): &(u16, Aimed)| {
        let target = Target::Fixture { fixture };
        (target, Value::Position(aim.position))
    };
    let mut values: Vec<_> = aims.iter().map(value).collect();
    let mut lines = Vec::new();
    for &group in groups {
        let ends = show.venue().aims_of_group(group.as_str(), at, to, &patch)?;
        far += usize::from(ends.iter().any(|aim| !aim.reaches));
        match ends[..] {
            [all] => values.push((Target::Group { group }, Value::Position(all.position))),
            [first, last] => lines.push(Command::Spread {
                group,
                from: Value::Position(first.position),
                to: Value::Position(last.position),
            }),
            _ => {}
        }
    }
    Ok(Change::Aimed {
        values,
        lines,
        far: u16::try_from(far).unwrap_or(u16::MAX),
    })
}

impl Now<'_> {
    /// The lights of `fixture`, counted from 1.
    fn lights(&self, fixture: u16) -> Option<Range<u32>> {
        let patch = self.sender.patch();
        let patched = patch.fixtures();
        let own = patched.iter().find(|each| each.fixture == fixture)?;
        Some(own.first..own.first + own.lights)
    }

    /// The byte of the channel `channel` of `fixture` that a step starts from: the held one, else the
    /// one at the output.
    fn byte(&self, fixture: u16, channel: u16) -> Option<u8> {
        let picture = self.picture?;
        let patched = picture.patch.fixtures();
        let fixture = patched.iter().find(|each| each.fixture == fixture)?;
        let held = self.sender.held_channel(place_of(channel, fixture));
        Some(held.unwrap_or_else(|| byte_of(channel, fixture, picture)))
    }
}

/// Fixtures of the patch, in the order of selection.
#[derive(Clone, Default, PartialEq, Eq)]
struct Selection {
    fixtures: Vec<u16>,
    /// The group whose button selected them.
    group: Option<Text>,
    /// It got a value: the next press on a fixture starts a new selection, as in `MagicQ`.
    applied: bool,
    /// The fixtures with the maker, the model and the mode of the one that shows, else of the first
    /// one: the values of a channel go to them.
    alike: Vec<u16>,
}

/// What a control of the attribute that shows moves.
pub(crate) struct Moves {
    control: Control,
    fixtures: Vec<Moved>,
}

/// A selected fixture that a control moves.
struct Moved {
    fixture: u16,
    /// The number at the top of the fader.
    top: u16,
    /// Its selected lights, counted from 1.
    lights: Vec<u32>,
}

/// The lights of a fixture, counted from 1, that a value can change.
struct Lights {
    /// How many the fixture has.
    all: usize,
    selected: Vec<u32>,
}

impl Programmer {
    /// The programmer after a press on a button of `patch`. A press on a fixture adds it to the
    /// selection, and a second press removes it. A press on a group selects its fixtures, and a press
    /// on a group whose fixtures are the selection clears it. Each press ends the ring.
    pub fn press(&self, press: Select, patch: &Patch) -> Self {
        let before = &self.selection;
        let selection = match press {
            Select::Attribute { attribute } => {
                return self.with(attribute, before.clone(), self.channel, patch);
            }
            Select::Channel { channel } => {
                return self.with(self.attribute, before.clone(), channel, patch);
            }
            Select::Fixture { fixture } => {
                let mut fixtures = if before.applied {
                    Vec::new()
                } else {
                    before.fixtures.clone()
                };
                if let Some(at) = fixtures.iter().position(|each| *each == fixture) {
                    fixtures.remove(at);
                } else {
                    fixtures.push(fixture);
                }
                Selection::of(fixtures, patch)
            }
            Select::Group { .. } if self.has(press) => Selection::default(),
            Select::Group { group } => {
                Selection::of_group(group, patch).unwrap_or_else(|| before.clone())
            }
        };
        self.with(self.attribute, selection, self.channel, patch)
    }

    /// The programmer after a window selected `group`, else `fixtures`.
    pub fn selected(&self, fixtures: Vec<u16>, group: Option<Text>, patch: &Patch) -> Self {
        let group = group.and_then(|group| Selection::of_group(group, patch));
        let selection = group.unwrap_or_else(|| Selection::of(fixtures, patch));
        if self.selects_same(&selection) {
            return self.clone();
        }
        self.with(self.attribute, selection, self.channel, patch)
    }

    fn selects_same(&self, other: &Selection) -> bool {
        (&self.selection.fixtures, self.selection.group) == (&other.fixtures, other.group)
    }

    /// Whether `other` has the same fixtures and the same group selected.
    pub fn same_selection(&self, other: &Self) -> bool {
        self.selects_same(&other.selection)
    }

    /// The programmer after the selection got a value.
    pub fn applied(&self) -> Self {
        let mut applied = self.clone();
        applied.selection.applied = self.selects();
        applied
    }

    /// The programmer after the last change, where the controller set `ring`. A press and a change in
    /// a window set nothing of it, and so they end the ring.
    pub fn changed(&self, ring: Vec<Ring>) -> Self {
        Self {
            ring,
            ..self.clone()
        }
    }

    /// The programmer after an edit made `patch` of the patch `was`. A selected group has its name and
    /// its fixtures of now, and when it is gone they stay selected. A fixture that is gone leaves the
    /// selection.
    pub fn follow(&self, was: &Patch, patch: &Patch) -> Self {
        let before = &self.selection;
        let group = (before.group)
            .and_then(|group| patch.group_after(was, group))
            .and_then(|group| Selection::of_group(group, patch));
        let after = group.unwrap_or_else(|| Selection::of(before.fixtures.clone(), patch));
        let selection = Selection {
            applied: before.applied && !after.fixtures.is_empty(),
            ..after
        };
        Self {
            ring: self.ring.clone(),
            ..self.with(self.attribute, selection, self.channel, patch)
        }
    }

    /// Whether what `press` selects is selected.
    pub fn has(&self, press: Select) -> bool {
        match press {
            Select::Attribute { attribute } => self.attribute == attribute,
            Select::Channel { channel } => self.channel == channel,
            Select::Fixture { fixture } => self.selection.fixtures.contains(&fixture),
            Select::Group { group } => self.groups.contains(&group),
        }
    }

    pub fn shown<'a>(
        &'a self,
        controls: &'a [ControlShown],
        groups: &'a [HeldGroup],
    ) -> wire::Programmer<'a> {
        wire::Programmer {
            attribute: self.attribute,
            fixtures: &self.selection.fixtures,
            group: self.selection.group,
            applied: self.selection.applied,
            alike: &self.selection.alike,
            channel: self.channel,
            shows: self.shows,
            light: self.light,
            coloured: self.coloured,
            groups,
            controls,
            ring: &self.ring,
        }
    }

    fn has_fixtures(&self) -> bool {
        !self.selection.fixtures.is_empty()
    }

    /// Whether something is selected: fixtures, or a group with no fixture yet.
    pub fn selects(&self) -> bool {
        self.has_fixtures() || self.selection.group.is_some()
    }

    /// The selected group when it has no fixture: it takes each value for the fixtures to come.
    fn open_group(&self) -> Option<Text> {
        self.selection.group.filter(|_| !self.has_fixtures())
    }

    /// The faders of the attribute that shows, from left to right as on the screen.
    pub fn faders(&self) -> &[Fader] {
        &self.faders
    }

    /// What each control of the attribute that shows moves.
    pub fn moves(&self, patch: &Patch) -> Vec<Moves> {
        let moves = |line: &ControlLine| Moves {
            control: line.control,
            fixtures: self.selection.moved_by(line, patch),
        };
        lines_of(self.attribute, patch).map(moves).collect()
    }

    /// Whether the controls of `other` move the same, on the same patch.
    pub fn moves_same(&self, other: &Self) -> bool {
        self.attribute == other.attribute && self.selects_same(&other.selection)
    }

    /// The controls of the attribute that shows that a selected fixture has, from [`Self::moves`]. The
    /// value is what `held` has for a light, counted from 1, else what `shown` says that the light shows.
    /// A group with no fixture shows each fader, with what `groups` has for it.
    pub fn controls(
        &self,
        patch: &Patch,
        moves: &[Moves],
        held: impl Fn(u32) -> Option<HeldLight>,
        groups: &[HeldGroup],
        shown: impl Fn(u32, Property) -> Option<Light>,
    ) -> Vec<ControlShown> {
        if let Some(group) = self.open_group() {
            let held = held_for(group, groups);
            let lines = lines_of(self.attribute, patch);
            return lines
                .filter_map(|line| fader_of_group(line, held))
                .collect();
        }
        let control = |line: &ControlLine| {
            let part = line.part_of_value();
            let moves = moves.iter().find(|moves| moves.control == line.control)?;
            let fixtures = &moves.fixtures;
            let shows = fixtures.first()?;
            let (first, most) = (*shows.lights.first()?, shows.top);
            let shown = |light| shown(light, property_moved(line));
            let (mut is_held, mut settings) = (false, Vec::new());
            let (mut numbers, mut starts) = (Vec::new(), Vec::new());
            for &Moved {
                top, ref lights, ..
            } in fixtures
            {
                for &light in lights {
                    let (own, now) = match part {
                        Some(part) => {
                            let own = held(light).and_then(|held| part.value_in(&as_light(held)));
                            // Red, Green and Blue show what the programmer holds, as before
                            let below = || match part {
                                Part::Red | Part::Green | Part::Blue | Part::Shared => Some(0),
                                Part::Intensity | Part::Pan | Part::Tilt => {
                                    part.value_in(&shown(light)?)
                                }
                            };
                            (own.is_some(), own.or_else(below).map(Setting::Amount))
                        }
                        None => {
                            let own = held(light).and_then(|held| held.controls.get(line.control));
                            let below = || {
                                let setting = shown(light)?.controls.get(line.control)?;
                                Some(patch.control_read(line.control, light, setting))
                            };
                            (own.is_some(), own.or_else(below))
                        }
                    };
                    is_held |= own;
                    settings.push(now);
                    let amount = now.and_then(Setting::amount);
                    numbers.extend(amount.and_then(|amount| Real::of(amount, top)));
                    starts.extend(Real::of(started(now, line.control, light, patch), top));
                }
            }
            let count = |all: usize| u16::try_from(all).unwrap_or(u16::MAX);
            let steps = patch.control_steps(line.control, first);
            let step = |setting: &Option<Setting>| match (*setting)? {
                Setting::Off => Some(0),
                Setting::Step(step) | Setting::In { step, .. } => Some(step.get()),
                Setting::Amount(_) => None,
            };
            let picked = settings.first().and_then(step);
            Some(ControlShown {
                number: line.control,
                name: line.name.clone(),
                kind: if steps.is_some() {
                    ControlKind::Buttons
                } else {
                    ControlKind::Fader
                },
                most,
                unit: line.unit,
                step: line.by,
                steps: match (steps, line.kind) {
                    (Some(steps), _) => (steps.into_iter())
                        .map(|(step, name)| StepShown {
                            step,
                            name: name.to_owned(),
                        })
                        .collect(),
                    (None, rig::ControlKind::FaderWithOff) => vec![StepShown::off()],
                    (
                        None,
                        rig::ControlKind::Fader
                        | rig::ControlKind::Buttons
                        | rig::ControlKind::Ranges,
                    ) => Vec::new(),
                },
                picked: picked.filter(|_| settings.iter().all(|setting| step(setting) == picked)),
                start: starts.into_iter().min()?,
                lowest: numbers.iter().copied().min(),
                highest: numbers.into_iter().max(),
                held: is_held,
                off: settings.contains(&Some(Setting::Off)),
                fixtures: count(fixtures.len()),
                of: count(self.selection.fixtures.len()),
            })
        };
        (lines_of(self.attribute, patch))
            .filter_map(control)
            .collect()
    }

    /// The colour of the pad at `column` and `row` of a field with `columns` and `rows`, while
    /// Colour shows. The columns are the hue from red on. The rows are the saturation, from the
    /// full colour at the top to white at the bottom. Each part is a whole level.
    pub fn field(&self, [column, row]: [u16; 2], [columns, rows]: [u16; 2]) -> Option<Rgb> {
        if self.attribute != Attribute::Colour {
            return None;
        }
        // The circle of the hue has 6 parts, each with `columns` steps. Red, green and blue each go
        // down in 1 part, are 0 in 2, go up in 1 and are full in 2, from another start.
        let [column, row, columns, rows] =
            [column, row, columns, rows].map(|each| u32::from(each.max(1)));
        let steps = (rows - 1).max(1);
        let all = steps * columns;
        let part = |from: u32| {
            let at = (from * columns + 6 * (column - 1)) % (6 * columns);
            let less = at.min((4 * columns).saturating_sub(at)).min(columns);
            let left = all - less * (steps + 1).saturating_sub(row);
            let level = (u32::from(u8::MAX) * left + all / 2) / all;
            word_of(u8::try_from(level).unwrap_or(u8::MAX))
        };
        Some(Rgb {
            red: part(5),
            green: part(3),
            blue: part(1),
        })
    }

    /// The selection with the colours from `first` to `last`, in the order of selection: the first
    /// fixture gets `first`, and the last one gets `last`. One fixture gets `first`.
    pub fn coloured(&self, first: Rgb, last: Rgb) -> Result<Change, Refusal> {
        if first == last {
            return Ok(Change::Values(self.each(Value::Colour(first))?));
        }
        let fixtures = &self.selection.fixtures;
        let steps = u32::try_from(fixtures.len().saturating_sub(1)).unwrap_or(u32::MAX);
        let steps = steps.max(1);
        let between = |step: u32, first: u16, last: u16| {
            let sum = u32::from(first) * (steps - step) + u32::from(last) * step;
            u16::try_from((sum + steps / 2) / steps).unwrap_or(u16::MAX)
        };
        let colour = |step| Rgb {
            red: between(step, first.red, last.red),
            green: between(step, first.green, last.green),
            blue: between(step, first.blue, last.blue),
        };
        let targets = fixtures.iter().map(|&fixture| Target::Fixture { fixture });
        let colours = (0..).map(|step| Value::Colour(colour(step)));
        Ok(Change::Values(targets.zip(colours).collect()))
    }

    /// What the engine gets for `act`, on the selection of now. This is the one table of the
    /// controls of the programmer: each window and the MIDI controller ask it. `EmptyGroup` when
    /// nothing is selected and the act needs a fixture.
    pub fn act(&self, act: &Act, now: &Now) -> Result<Change, Refusal> {
        let command = match act.clone() {
            Act::Move { fader, to } => return self.moved(fader, to, now),
            Act::Step { channel, band, by } => {
                let first = *(self.selection.alike.first()).ok_or(Refusal::EmptyGroup)?;
                let held = now.byte(first, channel).ok_or(Refusal::NoSuchChannel)?;
                return self.act(&channel_at(channel, stepped(held, band, by))?, now);
            }
            Act::Set(value) => return Ok(Change::Values(self.each(value)?)),
            Act::Aim {
                members,
                groups,
                at,
                to,
            } => return aimed((members.as_slice(), &groups), at, to, now),
            Act::Apply { kind, name, fade } => {
                let target = self.target()?;
                match kind {
                    PaletteKind::Colour => Command::ApplyPalette {
                        target,
                        palette: name,
                        fade,
                    },
                    PaletteKind::Position => Command::ApplyPositionPalette {
                        target,
                        palette: name,
                        fade,
                    },
                }
            }
            Act::Confirm { ref lines, cue } => {
                let fixtures = self.selection.fixtures.iter();
                let selected: Vec<_> = fixtures.filter_map(|&each| now.lights(each)).collect();
                let order = |light: u32| {
                    let at = selected.iter().position(|lights| lights.contains(&light));
                    (at.unwrap_or(usize::MAX), light)
                };
                let patch = now.sender.patch();
                let palette = |name: &Text| {
                    let names = patch.palettes();
                    let at = names.iter().position(|each| each.name == name.as_str())?;
                    patch.colour_palette(u16::try_from(at + 1).ok()?)
                };
                let held = |light| now.sender.held_light(light);
                let parts = patch.colour_parts();
                let stores = update::stores(lines, cue, order, held, (parts, palette));
                return Ok(Change::Commands(stores));
            }
            Act::SetChannels { channels, value } => Command::SetChannels {
                target: members(&self.selection.alike)?,
                channels,
                value,
            },
            Act::ReleaseChannels { channels, fade } => Command::ReleaseFixtureChannels {
                target: members(&self.selection.alike)?,
                channels,
                fade,
            },
            Act::Release { fade } => Command::Release {
                target: self.selects().then(|| self.target()).transpose()?,
                fade,
            },
            Act::Press {
                control,
                step,
                fade,
            } => {
                let patch = now.sender.patch();
                let lights_now = now.sender.lights_now();
                let shown = self.controls(
                    &patch,
                    &self.moves(&patch),
                    |light| now.sender.held_light(light),
                    &[],
                    |light, of| {
                        lights_now.light(&patch, light, of, |at| now.sender.held_channel(at))
                    },
                );
                // the same rule as for the mark on the screen
                let again = |each: &ControlShown| each.held && each.picked == Some(step);
                if (shown.iter()).any(|each| each.number == control && again(each)) {
                    return self.act(&Act::ReleaseControl { control, fade }, now);
                }
                let setting = NonZeroU8::new(step).map_or(Setting::Off, Setting::Step);
                let value = Value::Control(ControlValue { control, setting });
                return Ok(Change::Values(self.each(value)?));
            }
            Act::ReleaseControl { control, fade } => {
                let part = now.sender.patch().controls().part_of_value(control);
                Command::ReleaseProperty {
                    target: self.target()?,
                    property: part.map_or(Property::Control(control), Part::property),
                    fade,
                }
            }
            Act::StoreGroup { name } => Command::SetGroup {
                name,
                members: member_list(&self.selection.fixtures)?,
            },
            Act::StoreColour { name } => {
                let patch = now.sender.patch();
                // the colour and each part of it, each from the first light that holds it
                let first = |property| -> Result<Option<HeldLight>, Refusal> {
                    let fixtures = self.selection.lights_with(property, &patch)?;
                    let lights = fixtures.iter().flat_map(|(_, lights)| &lights.selected);
                    let mut held = lights.filter_map(|&light| now.sender.held_light(light));
                    Ok(held.find(|held| {
                        if let Property::Control(part) = property {
                            held.controls.has(part)
                        } else {
                            held.colour.is_some()
                        }
                    }))
                };
                let of_group = self.open_group();
                let of_group = of_group.and_then(|of| held_for(of, &held_groups(now.sender)));
                let first = |property| Ok(first(property)?.or(of_group));
                let colour = first(Property::Colour)?.and_then(|held| held.colour);
                let mut parts = Controls::NONE;
                for part in patch.colour_parts().iter() {
                    let held: Option<HeldLight> = first(Property::Control(part))?;
                    parts.set(part, held.and_then(|held| held.controls.get(part)));
                }
                Command::StoreColourPalette {
                    name,
                    colour: colour.ok_or(Refusal::EmptyProgrammer)?,
                    parts,
                }
            }
            Act::StorePositions { name } => {
                let group = self.open_group();
                let members = group.is_some().then(|| Members::new(&[]));
                Command::SetPositionPalette {
                    name,
                    members: members.map_or_else(|| member_list(&self.selection.fixtures), Ok)?,
                    group,
                    look: None,
                }
            }
            Act::Place(PlaceAct::AsGroup(apart)) => Command::PlaceAsGroup {
                group: self.selection.group.ok_or(Refusal::NoGroupSelected)?,
                apart,
            },
            Act::Place(act) => Command::Place {
                members: member_list(&self.selection.fixtures)?,
                act,
            },
            Act::Strip(act) => Command::ShapeStrip {
                members: member_list(&self.selection.fixtures)?,
                act,
            },
        };
        Ok(Change::Commands(vec![command]))
    }

    /// [`Self::act`] for the fader `fader` of the controller, which goes to `level`. `Stale` when it
    /// does not show any more: the fixture that shows or the attribute is another one since the move.
    pub fn slid(&self, fader: Fader, level: u8, sender: &Sender) -> Result<Change, Refusal> {
        if !self.faders.contains(&fader) {
            return Err(Refusal::Stale);
        }
        let act = Act::Move {
            fader: fader.sets,
            to: word_of(level),
        };
        let now = Now {
            sender,
            picture: None,
        };
        self.act(&act, &now)
    }

    /// The value `fader` goes to the word `to`. Each light keeps its own other parts of a colour and
    /// of a position, and turns to the same degrees as the fixture that shows. When that is one value
    /// for all, the target is the selection, so a cue has it as one entry. `Stale` when no selected
    /// light has the value.
    fn moved(&self, fader: Linear, to: u16, now: &Now) -> Result<Change, Refusal> {
        let control = match fader {
            Linear::Channel { channel, band } => {
                return self.act(&channel_at(channel, byte_at(to, band))?, now);
            }
            Linear::Control(control) => control,
        };
        let patch = now.sender.patch();
        if let Some(group) = self.open_group() {
            let held = held_for(group, &held_groups(now.sender));
            let value = match patch.controls().part_of_value(control) {
                Some(part) => value_of(part, to, held),
                None => Value::Control(ControlValue {
                    control,
                    setting: Setting::Amount(to),
                }),
            };
            return Ok(Change::Values(self.each(value)?));
        }
        if !self.has_fixtures() {
            return Err(Refusal::EmptyGroup);
        }
        let Some(part) = patch.controls().part_of_value(control) else {
            return self.moved_control(control, to, now);
        };
        let fixtures = self.selection.lights_with(part.property(), &patch)?;
        // a fixture without the axis shows no fader of it, so it says nothing of the degrees
        let shows = (patch.controls().lines().iter())
            .find(|line| line.control == control)
            .and_then(|line| {
                let mut all = fixtures.iter().map(|(fixture, _)| *fixture);
                all.find(|fixture| most_of_line(line, *fixture, &patch) > 0)
            });
        let mut own = Vec::new();
        for (fixture, lights) in &fixtures {
            let turned = patch.turned(
                Position { pan: to, tilt: to },
                shows.unwrap_or(*fixture),
                *fixture,
            )?;
            let to = match part {
                Part::Pan => turned.pan,
                Part::Tilt => turned.tilt,
                Part::Intensity | Part::Red | Part::Green | Part::Blue | Part::Shared => to,
            };
            let of = |light: &u32| Some(value_of(part, to, now.sender.held_light(*light)));
            own.push((*fixture, lights, lights.selected.iter().map(of).collect()));
        }
        let mut values = self.spread(own)?;
        if values.is_empty() {
            return Err(Refusal::Stale);
        }
        // a new colour lets go of the parts of the old one, and this fader changes only its own part,
        // also on a selected light that has a part and no red, green or blue
        if part.property() == Property::Colour {
            for part in patch.colour_parts().iter() {
                let with_part = (self.selection).lights_with(Property::Control(part), &patch)?;
                let of = |light: &u32| {
                    let setting = now.sender.held_light(*light)?.controls.get(part)?;
                    Some(Value::Control(ControlValue {
                        control: part,
                        setting,
                    }))
                };
                let own = with_part.iter().map(|(fixture, lights)| {
                    (*fixture, lights, lights.selected.iter().map(of).collect())
                });
                values.extend(self.spread(own.collect())?);
            }
        }
        Ok(Change::Moved(part, values))
    }

    /// `control` goes to the word `to` on its fader, which shows the lowest amount of the lights. Each
    /// light goes by the same distance up to its end, from the amount that it holds, else from the one
    /// that it shows, else from its rest. The ends are for all. `Stale` when no selected light has it.
    fn moved_control(&self, control: Control, to: u16, now: &Now) -> Result<Change, Refusal> {
        let patch = now.sender.patch();
        let fixtures = (self.selection).lights_with(Property::Control(control), &patch)?;
        let lights_now = now.sender.lights_now();
        let start = |light: &u32| {
            let held = (now.sender.held_light(*light)).and_then(|held| held.controls.get(control));
            let raw = |at| now.sender.held_channel(at);
            let of = Property::Control(control);
            let shown = || (lights_now.light(&patch, *light, of, raw)?.controls).get(control);
            started(held.or_else(shown), control, *light, &patch)
        };
        let starts: Vec<Vec<u16>> = (fixtures.iter())
            .map(|(_, lights)| lights.selected.iter().map(start).collect())
            .collect();
        let lowest = *(starts.iter().flatten().min()).ok_or(Refusal::Stale)?;
        let by = i32::from(to) - i32::from(lowest);
        let moved = |start: &u16| {
            let amount = match to {
                0 | u16::MAX => to,
                _ => u16::try_from((i32::from(*start) + by).max(0)).unwrap_or(u16::MAX),
            };
            let setting = Setting::Amount(amount);
            Some(Value::Control(ControlValue { control, setting }))
        };
        let own = (fixtures.iter().zip(&starts)).map(|((fixture, lights), starts)| {
            (*fixture, lights, starts.iter().map(moved).collect())
        });
        Ok(Change::Values(self.spread(own.collect())?))
    }

    /// The value of each selected light of each fixture, `None` for a light that gets none, as the
    /// fewest targets: the selection when all get the same one.
    fn spread(
        &self,
        own: Vec<(u16, &Lights, Vec<Option<Value>>)>,
    ) -> Result<Vec<(Target, Value)>, Refusal> {
        let mut values = Vec::new();
        let mut each = own.iter().flat_map(|(_, _, values)| values.iter().copied());
        let same = one_value(each.clone().flatten()).filter(|_| each.all(|value| value.is_some()));
        if let Some(value) = same {
            return self.each(value);
        }
        for (fixture, lights, own) in own {
            let same = one_value(own.iter().copied().flatten());
            match same.filter(|_| own.len() == lights.all && !own.contains(&None)) {
                Some(value) => values.push((Target::Fixture { fixture }, value)),
                None => values.extend(
                    (lights.selected.iter().zip(own))
                        .filter_map(|(&light, value)| Some((Target::Light { light }, value?))),
                ),
            }
        }
        Ok(values)
    }

    /// `value` for each target of the selection.
    fn each(&self, value: Value) -> Result<Vec<(Target, Value)>, Refusal> {
        let targets = self.targets()?.into_iter();
        Ok(targets.map(|target| (target, value)).collect())
    }

    /// The group when its button made the selection, else each selected fixture.
    fn targets(&self) -> Result<Vec<Target>, Refusal> {
        if let Some(group) = self.selection.group {
            return Ok(vec![Target::Group { group }]);
        }
        if !self.has_fixtures() {
            return Err(Refusal::EmptyGroup);
        }
        let fixtures = self.selection.fixtures.iter();
        Ok(fixtures
            .map(|&fixture| Target::Fixture { fixture })
            .collect())
    }

    /// The selection as one target.
    fn target(&self) -> Result<Target, Refusal> {
        let group = self.selection.group.map(|group| Target::Group { group });
        group.map_or_else(|| members(&self.selection.fixtures), Ok)
    }

    /// The programmer with this attribute, this selection and the page of Channels from `channel`
    /// on. The first page shows for other fixtures than before, and for a first fixture that does
    /// not have `channel`. The ring ends.
    fn with(
        &self,
        attribute: Attribute,
        selection: Selection,
        channel: u16,
        patch: &Patch,
    ) -> Self {
        let first = of_channels(&selection.fixtures);
        let all = first.map_or(0, |first| channels_of(first, patch));
        let stays = selection.fixtures == self.selection.fixtures && (1..=all).contains(&channel);
        let channel = if stays { channel } else { 1 };
        let shows = first_with(attribute, &selection.fixtures, patch);
        let light = shows.and_then(|shown| selection.light(attribute, shown, patch));
        // the controls of each selected fixture come first, as on the screen
        let mut all = selection.controls(attribute, patch);
        if let Some(shown) = shows {
            all.extend(faders(attribute, shown, channel, patch));
        }
        let coloured = selection.lights_with(Property::Colour, patch);
        let coloured = coloured.map_or(0, |fixtures| fixtures.len());
        let sorted = |mut fixtures: Vec<u16>| {
            fixtures.sort_unstable();
            fixtures
        };
        let selected = sorted(selection.fixtures.clone());
        let is_selected =
            |group: &Grouped| !selected.is_empty() && sorted(fixtures_of(group, patch)) == selected;
        let groups = patch.groups();
        let groups = (groups.iter())
            .filter(|group| is_selected(group))
            .filter_map(|group| Text::new(group.name));
        let own = selection.group.into_iter();
        let groups = own.chain(groups).collect();
        Self {
            groups,
            shows,
            light,
            coloured: u16::try_from(coloured).unwrap_or(u16::MAX),
            faders: all,
            attribute,
            selection: selection.alike_to(shows, patch),
            channel,
            ring: Vec::new(),
        }
    }
}

impl Fader {
    pub const fn sets(self) -> Linear {
        self.sets
    }

    /// The nearest level to `level` that the value can have: a speed can have less than 256.
    pub fn nearest(self, level: u8) -> u8 {
        self.output.map_or(level, |(_, band)| {
            level_in(byte_at(word_of(level), band), band)
        })
    }

    /// The word of the value in `picture`, as its fader on the screen: the one of its control, else
    /// the one of its channel at the output.
    pub fn word(self, picture: &Picture) -> u16 {
        if let Some((channel, band)) = self.output {
            let patched = picture.patch.fixtures();
            let fixture = patched.iter().find(|each| each.fixture == self.fixture);
            return fixture.map_or(0, |fixture| {
                word_of(level_in(byte_of(channel, fixture, picture), band))
            });
        }
        match self.sets {
            Linear::Control(number) => {
                let mut controls = picture.programmer_controls.iter();
                let control = controls.find(|control| control.number == number);
                control.map_or(0, |control| control.start.word(control.most).unwrap_or(0))
            }
            Linear::Channel { .. } => 0,
        }
    }
}

/// The amount from which a move of `control` starts on `light`, which has the setting `now`.
fn started(now: Option<Setting>, control: Control, light: u32, patch: &Patch) -> u16 {
    let amount = now.and_then(Setting::amount);
    amount.unwrap_or_else(|| patch.control_start(control, light))
}

/// The word of `level`: the level 255 is the word 65,535.
pub(crate) fn word_of(level: u8) -> u16 {
    u16::from(level) * LEVEL
}

/// The nearest level to `word`.
pub(crate) fn level_of(word: u16) -> u8 {
    u8::try_from(word.saturating_add(LEVEL / 2) / LEVEL).unwrap_or(u8::MAX)
}

/// What `to` on the fader of `part` gives a light that holds `held`: its other parts of a colour and
/// of a position stay, and are 0 when it holds none.
fn value_of(part: Part, to: u16, held: Option<HeldLight>) -> Value {
    let colour = held.and_then(|held| held.colour).unwrap_or(Rgb::BLACK);
    let position = held.and_then(|held| held.position);
    let position = position.unwrap_or(Position { pan: 0, tilt: 0 });
    match part {
        Part::Intensity => Value::Intensity(to),
        Part::Red => Value::Colour(Rgb { red: to, ..colour }),
        Part::Green => Value::Colour(Rgb {
            green: to,
            ..colour
        }),
        Part::Blue => Value::Colour(Rgb { blue: to, ..colour }),
        // no line moves it: it is red, green and blue together
        Part::Shared => Value::Colour(Rgb {
            red: to,
            green: to,
            blue: to,
        }),
        Part::Pan => Value::Position(Position {
            pan: to,
            ..position
        }),
        Part::Tilt => Value::Position(Position {
            tilt: to,
            ..position
        }),
    }
}

/// What the programmer holds for groups that have no light for it.
pub(crate) fn held_groups(sender: &Sender) -> Vec<HeldGroup> {
    let held = sender.held_groups().into_iter();
    held.map(|(group, held)| HeldGroup { group, held })
        .collect()
}

/// What `groups` has for the group `group`.
fn held_for(group: Text, groups: &[HeldGroup]) -> Option<HeldLight> {
    let own = groups.iter().find(|of| of.group == group);
    own.map(|of| of.held)
}

/// The fader of `line` for a group with no fixture that holds `held`. `None` for a line of buttons
/// or ranges: only a fixture has their names.
fn fader_of_group(line: &ControlLine, held: Option<HeldLight>) -> Option<ControlShown> {
    if matches!(
        line.kind,
        rig::ControlKind::Buttons | rig::ControlKind::Ranges
    ) {
        return None;
    }
    let own = held.and_then(|held| match line.part_of_value() {
        Some(part) => part.value_in(&as_light(held)).map(Setting::Amount),
        None => held.controls.get(line.control),
    });
    let (pan, tilt) = GroupValue::TRAVEL;
    let travel = if line.part_of_value() == Some(Part::Tilt) {
        tilt
    } else {
        pan
    };
    let most = if line.most > 0 { line.most } else { travel };
    let amount = own
        .and_then(Setting::amount)
        .and_then(|at| Real::of(at, most));
    let off = line.kind == rig::ControlKind::FaderWithOff;
    Some(ControlShown {
        number: line.control,
        name: line.name.clone(),
        kind: ControlKind::Fader,
        most,
        unit: line.unit,
        step: line.by,
        steps: if off {
            vec![StepShown::off()]
        } else {
            Vec::new()
        },
        picked: None,
        start: amount.unwrap_or_default(),
        lowest: amount,
        highest: amount,
        held: own.is_some(),
        off: own == Some(Setting::Off),
        fixtures: 0,
        of: 0,
    })
}

/// The values that `held` has, as a light.
fn as_light(held: HeldLight) -> Light {
    Light {
        intensity: held.intensity,
        colour: held.colour,
        position: held.position,
        ..Light::DARK
    }
}

/// The property that `line` moves.
fn property_moved(line: &ControlLine) -> Property {
    let control = Property::Control(line.control);
    line.part_of_value().map_or(control, Part::property)
}

/// The number at the top of the fader of `line` for `fixture`: the one of the line, else its travel
/// in degrees. 0: the fixture has no such axis.
fn most_of_line(line: &ControlLine, fixture: u16, patch: &Patch) -> u16 {
    if line.most > 0 {
        return line.most;
    }
    let axis = line.part_of_value();
    axis.map_or(0, |axis| patch.travel_on(axis, fixture))
}

/// The fixture whose channels Channels shows: the first one of `fixtures`, because a channel number
/// means another channel in another mode (`decisions/layout.md`).
fn of_channels(fixtures: &[u16]) -> Option<u16> {
    fixtures.first().copied()
}

/// The value that all of `values` are. `None` for none, and for different ones.
fn one_value(mut values: impl Iterator<Item = Value>) -> Option<Value> {
    let first = values.next()?;
    values.all(|value| value == first).then_some(first)
}

/// The first of `fixtures` that has `attribute`: the one whose controls show. Channels shows the first
/// fixture, and Palettes the one whose colour "Store colour palette" keeps.
fn first_with(attribute: Attribute, fixtures: &[u16], patch: &Patch) -> Option<u16> {
    let effect = |cells: &[wire::Cell]| {
        let mut rules = cells.iter().flat_map(|cell| &cell.channels);
        rules.any(|rule| rule.function == wire::ChannelFunction::Effect)
    };
    let has = |fixture: u16, of: &dyn Fn(&Property) -> bool| {
        (patch.properties_of(fixture)).is_ok_and(|all| all.iter().any(of))
    };
    let own = fixtures.iter().copied().find(|&fixture| match attribute {
        Attribute::Channels => true,
        Attribute::Fx => wire::with_cells(patch, fixture, effect) == Ok(true),
        // a gobo has no fader
        Attribute::Beam => {
            has(fixture, &|property| matches!(property, Property::Gobo(_)))
                || !faders(attribute, fixture, 1, patch).is_empty()
        }
        Attribute::Intensity | Attribute::Colour | Attribute::Palettes | Attribute::Position => {
            has(fixture, &|property| {
                Some(*property) == property_of(attribute)
            })
        }
    });
    // a lamp with only hue, or with warm and cold white, has no red, green and blue
    let controls = Property::ALL.into_iter().filter(|property| {
        let line = |line: &&ControlLine| *property == Property::Control(line.control);
        (lines_of(attribute, patch).find(line)).is_some()
    });
    let controls: Vec<_> = controls.collect();
    let mut all = fixtures.iter().copied();
    own.or_else(|| all.find(|&fixture| has(fixture, &|property| controls.contains(property))))
}

/// The lines of the controls that show in `attribute`.
fn lines_of(attribute: Attribute, patch: &Patch) -> impl Iterator<Item = &ControlLine> {
    let place = match attribute {
        Attribute::Intensity => Some(ControlPlace::Intensity),
        Attribute::Colour => Some(ControlPlace::Colour),
        Attribute::Position => Some(ControlPlace::Position),
        Attribute::Beam => Some(ControlPlace::Beam),
        Attribute::Fx | Attribute::Channels | Attribute::Palettes => None,
    };
    let lines = patch.controls().lines().iter();
    lines.filter(move |line| Some(line.place) == place)
}

/// The value of a light that the faders of `attribute` show. `None` for an attribute that shows
/// channels. Palettes has the colour that "Store colour palette" keeps.
fn property_of(attribute: Attribute) -> Option<Property> {
    match attribute {
        Attribute::Intensity => Some(Property::Intensity),
        Attribute::Colour | Attribute::Palettes => Some(Property::Colour),
        Attribute::Position => Some(Property::Position),
        Attribute::Beam | Attribute::Fx | Attribute::Channels => None,
    }
}

/// The faders of the strobes, the speeds and the channels of `attribute` for `fixture`, which has
/// it, from left to right as on the screen. They come after the faders of the controls.
fn faders(attribute: Attribute, fixture: u16, channel: u16, patch: &Patch) -> Vec<Fader> {
    let sent = |channel, band| Fader {
        fixture,
        sets: Linear::Channel { channel, band },
        output: Some((channel, band)),
    };
    let of = |cells: &[wire::Cell]| match attribute {
        Attribute::Beam => {
            let speeds = wire::speeds(cells).into_iter().flat_map(|speed| {
                let bands = speed.faders.into_iter().map(|fader| fader.band);
                bands.map(move |band| sent(speed.channel, band))
            });
            speeds.collect()
        }
        Attribute::Channels => {
            let whole = Band {
                low: 0,
                high: u8::MAX,
                sense: Sense::Rising,
            };
            (channel..=channels_of(fixture, patch))
                .map(|channel| sent(channel, whole))
                .collect()
        }
        Attribute::Intensity
        | Attribute::Colour
        | Attribute::Position
        | Attribute::Fx
        | Attribute::Palettes => Vec::new(),
    };
    wire::with_cells(patch, fixture, of).unwrap_or_default()
}

/// How many channels `fixture` has.
fn channels_of(fixture: u16, patch: &Patch) -> u16 {
    let patched = patch.fixtures();
    let own = patched.iter().find(|each| each.fixture == fixture);
    own.map_or(0, |own| own.channels)
}

/// The place of the channel `channel` of `fixture`, from 1, counted from 0 over all universes.
fn place_of(channel: u16, fixture: &Patched) -> usize {
    let at = ChannelRun::at(fixture.runs, channel.saturating_sub(1) as usize);
    at.map_or(usize::MAX, |at| at as usize)
}

/// The value at the output of the channel `channel` of `fixture`, from 1. The Grand Master and the
/// group masters do not change it while the programmer holds the channel.
fn byte_of(channel: u16, fixture: &Patched, picture: &Picture) -> u8 {
    let at = place_of(channel, fixture);
    let snapshot = &picture.snapshot;
    let sent = || {
        snapshot
            .sends(at / ADDRESSES)?
            .0
            .get(at % ADDRESSES)
            .copied()
    };
    snapshot.held(at).or_else(sent).unwrap_or(0)
}

/// The act that gives `value` to the channel `channel`.
fn channel_at(channel: u16, value: u8) -> Result<Act, Refusal> {
    let channels = ChannelRuns::new(&[(channel, channel)]);
    Ok(Act::SetChannels { channels, value })
}

/// The DMX value of the word `to` in `band`.
fn byte_at(to: u16, band: Band) -> u8 {
    let up = part(to.into(), u16::MAX.into(), most_of(band).into());
    turned(band.low + u8::try_from(up).unwrap_or(u8::MAX), band)
}

/// The DMX value `by` percent from the value `held` in `band`. A band with less than 100 values has
/// one value for more than one percent: then the next value, so each step moves the channel. A value
/// outside `band` is at 0%, as on the fader, and a step from it goes into `band`.
fn stepped(held: u8, band: Band, by: i16) -> u8 {
    let most = most_of(band);
    let up = (band.low..=band.high)
        .contains(&held)
        .then(|| turned(held, band) - band.low);
    let percent = part(up.unwrap_or(0).into(), most.into(), 100);
    let to = percent.saturating_add_signed(by.into()).min(100);
    let to = u8::try_from(part(to, 100, most.into())).unwrap_or(u8::MAX);
    let to = match (up, by.cmp(&0)) {
        (Some(up), Ordering::Greater) => to.max(up.saturating_add(1)).min(most),
        (Some(up), Ordering::Less) => to.min(up.saturating_sub(1)),
        (Some(_) | None, _) => to,
    };
    turned(band.low + to, band)
}

/// How many values `band` has above its first one.
fn most_of(band: Band) -> u8 {
    band.high.saturating_sub(band.low)
}

/// The value as far from the slow end of `band` as `byte` is from its low end, and the other way
/// round.
fn turned(byte: u8, Band { low, high, sense }: Band) -> u8 {
    match sense {
        Sense::Rising => byte,
        Sense::Falling => high - (byte - low),
    }
}

/// The level of the DMX value `byte` in `band`: 0 for each other value.
fn level_in(byte: u8, Band { low, high, sense }: Band) -> u8 {
    if !(low..=high).contains(&byte) {
        return 0;
    }
    let up = match sense {
        Sense::Rising => byte - low,
        Sense::Falling => high - byte,
    };
    let level = part(up.into(), (high - low).into(), u8::MAX.into());
    u8::try_from(level).unwrap_or(u8::MAX)
}

/// `up` of `of` as a part of `to`, rounded.
fn part(up: u32, of: u32, to: u32) -> u32 {
    let of = of.max(1);
    (up * to + of / 2) / of
}

impl Selection {
    /// The lights of the selected group. `None` when no group is selected.
    fn grouped(&self, patch: &Patch) -> Result<Option<BTreeSet<u32>>, Refusal> {
        let Some(group) = self.group else {
            return Ok(None);
        };
        let runs = patch.runs(Target::Group { group })?;
        let lights = runs
            .into_iter()
            .flat_map(|run| (run.first().index() + 1..).take(run.count() as usize));
        Ok(Some(lights.collect()))
    }

    /// Each selected fixture with a selected light that a value of `property` can change, in the order
    /// of selection.
    fn lights_with(
        &self,
        property: Property,
        patch: &Patch,
    ) -> Result<Vec<(u16, Lights)>, Refusal> {
        let grouped = self.grouped(patch)?;
        let selected = |light: &u32| grouped.as_ref().is_none_or(|all| all.contains(light));
        let fixtures = self.fixtures.iter();
        let own = fixtures.filter_map(|&fixture| {
            let lights = patch.lights_with(fixture, property).ok()?;
            let own = Lights {
                all: lights.len(),
                selected: lights.into_iter().filter(selected).collect(),
            };
            (!own.selected.is_empty()).then_some((fixture, own))
        });
        Ok(own.collect())
    }

    /// Each selected fixture that `line` moves.
    fn moved_by(&self, line: &ControlLine, patch: &Patch) -> Vec<Moved> {
        let fixtures = (self.lights_with(property_moved(line), patch)).unwrap_or_default();
        let moved = fixtures.into_iter().map(|(fixture, lights)| Moved {
            fixture,
            top: most_of_line(line, fixture, patch),
            lights: lights.selected,
        });
        moved.filter(|moved| moved.top > 0).collect()
    }

    /// The faders of the controls of `attribute`: each one shows the first selected fixture that has it
    /// as an amount.
    fn controls(&self, attribute: Attribute, patch: &Patch) -> Vec<Fader> {
        let fader = |line: &ControlLine| {
            let first = self.moved_by(line, patch).into_iter().next()?;
            let light = *first.lights.first()?;
            let is_fader = patch.control_steps(line.control, light).is_none();
            is_fader.then_some(Fader {
                fixture: first.fixture,
                sets: Linear::Control(line.control),
                output: None,
            })
        };
        lines_of(attribute, patch).filter_map(fader).collect()
    }

    /// The first selected light of `fixture` that has `attribute`: its own light can be without it.
    fn light(&self, attribute: Attribute, fixture: u16, patch: &Patch) -> Option<u32> {
        let lights = patch.lights_with(fixture, property_of(attribute)?).ok()?;
        let grouped = self.grouped(patch).ok()?;
        let selected = |light: &u32| grouped.as_ref().is_none_or(|all| all.contains(light));
        lights.into_iter().find(selected)
    }

    /// Those of `fixtures` that `patch` has, with no value yet.
    fn of(fixtures: Vec<u16>, patch: &Patch) -> Self {
        let patched = patch.fixtures();
        let has = |fixture: &u16| patched.iter().any(|each| each.fixture == *fixture);
        Self {
            fixtures: fixtures.into_iter().filter(has).collect(),
            ..Self::default()
        }
    }

    /// This selection with the fixtures alike to `shown`, else to its first one.
    fn alike_to(self, shown: Option<u16>, patch: &Patch) -> Self {
        let patched = patch.fixtures();
        let kind = |fixture: u16| {
            let own = patched.iter().find(|each| each.fixture == fixture)?;
            Some([own.maker, own.model, own.mode])
        };
        let of = shown.or(of_channels(&self.fixtures)).and_then(kind);
        let alike = self.fixtures.iter().copied();
        let alike = alike.filter(|&each| kind(each) == of).collect();
        Self { alike, ..self }
    }

    /// The fixtures of the group with the name `group`, `None` when `patch` does not have it.
    fn of_group(group: Text, patch: &Patch) -> Option<Self> {
        let groups = patch.groups();
        let members = groups.iter().find(|each| each.name == group.as_str())?;
        Some(Self {
            group: Some(group),
            ..Self::of(fixtures_of(members, patch), patch)
        })
    }
}

/// `fixtures` as the members of a group.
fn member_list(fixtures: &[u16]) -> Result<Members, Refusal> {
    if fixtures.is_empty() {
        return Err(Refusal::EmptyGroup);
    }
    let members: Vec<_> = (fixtures.iter())
        .map(|&fixture| Member::Fixture { fixture })
        .collect();
    Ok(Members::new(&members))
}

/// `fixtures` as one target.
fn members(fixtures: &[u16]) -> Result<Target, Refusal> {
    let members = member_list(fixtures)?;
    Ok(Target::Members { members })
}

/// The fixtures of a group, in its order: a member that is a light gives the fixture that has it.
fn fixtures_of(group: &Grouped, patch: &Patch) -> Vec<u16> {
    let patched = patch.fixtures();
    let mut fixtures = Vec::new();
    for &member in group.members {
        if let Some(fixture) = fixture_of(member, &patched)
            && !fixtures.contains(&fixture)
        {
            fixtures.push(fixture);
        }
    }
    fixtures
}

/// What the buttons of the view Fixture selection select, in their order on the screen: the
/// groups, then the fixtures.
pub(crate) fn buttons(patch: &Patch) -> impl Iterator<Item = Select> {
    let groups = patch.groups().into_iter().filter_map(|each| {
        let group = Text::new(each.name)?;
        Some(Select::Group { group })
    });
    let fixtures = patch.fixtures().into_iter().map(|each| Select::Fixture {
        fixture: each.fixture,
    });
    groups.chain(fixtures)
}
