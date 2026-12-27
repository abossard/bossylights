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
    ADDRESSES, ChannelNumbers, ChannelRuns, Command, Grouped, HeldLight, Levels, Member,
    MemberList, Members, PaletteKind, Patched, Position, Property, Refusal, Rgb, Target, Text,
    Value,
};
use rig::Patch;
use rig::room::fixture_of;
use std::cmp::Ordering;
use std::collections::BTreeSet;
use std::ops::Range;
use wire::{Act, Attribute, Band, Degrees, Linear, Ring, Select, Sense};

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
    light: Option<u16>,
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
            faders: Vec::new(),
            ring: Vec::new(),
        }
    }
}

/// A fader of the attribute that shows: a linear value, as the fixture that shows has it.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct Fader {
    fixture: u16,
    /// The light with this value, for a value that the programmer tells.
    light: Option<u16>,
    sets: Linear,
    /// The channel with this value at the output, and its values, for a value that the programmer
    /// does not tell.
    output: Option<(u16, Band)>,
}

/// What an act of the programmer gives the engine.
pub(crate) enum Change {
    /// Each target gets its value, all in one frame.
    Values(Vec<(Target, Value)>),
    Commands(Vec<Command>),
}

impl Change {
    /// The commands that do the same, one after the other.
    pub fn commands(self) -> Vec<Command> {
        match self {
            Self::Values(values) => {
                let set = |(target, value)| Command::SetProperty { target, value };
                values.into_iter().map(set).collect()
            }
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

impl Now<'_> {
    /// The lights of `fixture`, counted from 1.
    fn lights(&self, fixture: u16) -> Option<Range<u16>> {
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

impl Programmer {
    /// The programmer after a press on a button of `patch`. A press on a fixture adds it to the
    /// selection, and a second press removes it. A press on a group selects its fixtures, and a
    /// second press clears the selection. Each press ends the ring.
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
            Select::Group { group } if before.group == Some(group) => Selection::default(),
            Select::Group { group } => {
                Selection::of_group(group, patch).unwrap_or_else(|| before.clone())
            }
        };
        self.with(self.attribute, selection, self.channel, patch)
    }

    /// The programmer after the selection got a value.
    pub fn applied(&self) -> Self {
        let mut applied = self.clone();
        applied.selection.applied = self.has_fixtures();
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

    /// The programmer after the edit `command`, which made `patch` of the patch `was`. A new cue has the
    /// values, so the selection ends. A selected group has its name and its fixtures of now, and
    /// when it is gone they stay selected. A fixture that is gone leaves the selection.
    pub fn follow(&self, command: &Command, was: &Patch, patch: &Patch) -> Self {
        if matches!(
            command,
            Command::Record | Command::RecordCue { .. } | Command::RecordSongCue
        ) {
            return self.with(self.attribute, Selection::default(), self.channel, patch);
        }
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
            Select::Group { group } => self.selection.group == Some(group),
        }
    }

    pub fn shown(&self) -> wire::Programmer<'_> {
        wire::Programmer {
            attribute: self.attribute,
            fixtures: &self.selection.fixtures,
            group: self.selection.group,
            applied: self.selection.applied,
            alike: &self.selection.alike,
            channel: self.channel,
            shows: self.shows,
            light: self.light,
            ring: &self.ring,
        }
    }

    pub fn has_fixtures(&self) -> bool {
        !self.selection.fixtures.is_empty()
    }

    /// The faders of the attribute that shows, from left to right as on the screen.
    pub fn faders(&self) -> &[Fader] {
        &self.faders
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
        let command = match *act {
            Act::Move { fader, to } => return self.moved(fader, to, now),
            Act::Step { channel, band, by } => {
                let first = *(self.selection.alike.first()).ok_or(Refusal::EmptyGroup)?;
                let held = now.byte(first, channel).ok_or(Refusal::NoSuchChannel)?;
                return self.act(&channel_at(channel, stepped(held, band, by))?, now);
            }
            Act::Set(value) => return Ok(Change::Values(self.each(value)?)),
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
                let order = |light: u16| {
                    let at = selected.iter().position(|lights| lights.contains(&light));
                    (at.unwrap_or(usize::MAX), light)
                };
                let colour = |light| now.sender.held_light(light)?.colour;
                return Ok(Change::Commands(update::stores(lines, cue, order, colour)));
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
                target: self.has_fixtures().then(|| self.target()).transpose()?,
                fade,
            },
            Act::StoreGroup { name } => Command::SetGroup {
                name,
                members: member_list(&self.selection.fixtures)?,
            },
            Act::StoreColour { name } => {
                let patch = now.sender.patch();
                let light = first_with(Attribute::Colour, &self.selection.fixtures, &patch)
                    .and_then(|first| self.selection.light(Attribute::Colour, first, &patch));
                let held = light.and_then(|light| now.sender.held_light(light));
                let held = held.and_then(|held| held.colour);
                let Rgb { red, green, blue } = held.ok_or(Refusal::EmptyProgrammer)?;
                Command::SetColourPalette {
                    name,
                    red,
                    green,
                    blue,
                }
            }
            Act::StorePositions { name } => Command::SetPositionPalette {
                name,
                members: member_list(&self.selection.fixtures)?,
            },
            Act::Place(PlaceAct::AsGroup(apart)) => Command::PlaceAsGroup {
                group: self.selection.group.ok_or(Refusal::NoGroupSelected)?,
                apart,
            },
            Act::Place(act) => Command::Place {
                members: member_list(&self.selection.fixtures)?.fitting()?,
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
        if let Linear::Channel { channel, band } = fader {
            return self.act(&channel_at(channel, byte_at(to, band))?, now);
        }
        if !self.has_fixtures() {
            return Err(Refusal::EmptyGroup);
        }
        let patch = now.sender.patch();
        let value = value_of(fader, to, None).ok_or(Refusal::Stale)?;
        let grouped = self.selection.grouped(&patch)?;
        let mut first = None;
        let mut values = Vec::new();
        for (fixture, lights) in self.lights_with(value.property(), &patch) {
            let first = *first.get_or_insert(fixture);
            let turned = patch.turned(Position { pan: to, tilt: to }, first, fixture)?;
            let to = if fader == Linear::Pan {
                turned.pan
            } else if fader == Linear::Tilt {
                turned.tilt
            } else {
                to
            };
            let of = |light| value_of(fader, to, now.sender.held_light(light));
            let selected = lights.iter().copied().filter(|light| {
                let within = |all: &BTreeSet<u16>| all.contains(light);
                grouped.as_ref().is_none_or(within)
            });
            let own: Vec<_> = selected
                .filter_map(|light| Some((light, of(light)?)))
                .collect();
            match one_value(own.iter().map(|(_, value)| *value)) {
                Some(value) if own.len() == lights.len() => {
                    values.push((Target::Fixture { fixture }, value));
                }
                _ => values.extend(
                    own.into_iter()
                        .map(|(light, value)| (Target::Light { light }, value)),
                ),
            }
        }
        if values.is_empty() {
            return Err(Refusal::Stale);
        }
        let same = one_value(values.iter().map(|(_, value)| *value));
        Ok(Change::Values(
            same.map_or(Ok(values), |value| self.each(value))?,
        ))
    }

    /// Each selected fixture with lights that a value of `property` can change, with these lights, in
    /// the order of selection.
    fn lights_with(
        &self,
        property: Property,
        patch: &Patch,
    ) -> impl Iterator<Item = (u16, Vec<u16>)> {
        let fixtures = self.selection.fixtures.iter();
        fixtures.filter_map(move |&fixture| {
            let lights = patch.lights_with(fixture, property).ok()?;
            (!lights.is_empty()).then_some((fixture, lights))
        })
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
        let faders = |shown| faders(attribute, (shown, light), channel, patch);
        Self {
            shows,
            light,
            faders: shows.map_or_else(Vec::new, faders),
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

    /// The word of the value in `picture`, as its fader on the screen: what the programmer holds on
    /// its light, else 0. The other values are the ones at the output.
    pub fn word(self, picture: &Picture) -> u16 {
        if let Some((channel, band)) = self.output {
            let patched = picture.patch.fixtures();
            let fixture = patched.iter().find(|each| each.fixture == self.fixture);
            return fixture.map_or(0, |fixture| {
                word_of(level_in(byte_of(channel, fixture, picture), band))
            });
        }
        let held = (picture.held.iter()).find(|held| Some(held.light) == self.light);
        let held = held.copied().map(HeldLight::from);
        let colour = held.and_then(|held| held.colour).unwrap_or(Rgb::BLACK);
        let position = held.and_then(|held| held.position);
        match self.sets {
            Linear::Intensity => held.and_then(|held| held.intensity).unwrap_or(0),
            Linear::Red => colour.red,
            Linear::Green => colour.green,
            Linear::Blue => colour.blue,
            Linear::Pan => position.map_or(0, |position| position.pan),
            Linear::Tilt => position.map_or(0, |position| position.tilt),
            Linear::Zoom | Linear::Channel { .. } => 0,
        }
    }
}

/// The word of `level`: the level 255 is the word 65,535.
pub(crate) fn word_of(level: u8) -> u16 {
    u16::from(level) * LEVEL
}

/// The nearest level to `word`.
pub(crate) fn level_of(word: u16) -> u8 {
    u8::try_from(word.saturating_add(LEVEL / 2) / LEVEL).unwrap_or(u8::MAX)
}

/// What a move of `fader` to `to` gives a light that holds `held`: its other parts of a colour and of
/// a position stay, and are 0 when it holds none. `None` for a channel, which has no such value.
fn value_of(fader: Linear, to: u16, held: Option<HeldLight>) -> Option<Value> {
    let colour = held.and_then(|held| held.colour).unwrap_or(Rgb::BLACK);
    let position = held.and_then(|held| held.position);
    let position = position.unwrap_or(Position { pan: 0, tilt: 0 });
    Some(match fader {
        Linear::Intensity => Value::Intensity(to),
        Linear::Red => Value::Colour(Rgb { red: to, ..colour }),
        Linear::Green => Value::Colour(Rgb {
            green: to,
            ..colour
        }),
        Linear::Blue => Value::Colour(Rgb { blue: to, ..colour }),
        Linear::Pan => Value::Position(Position {
            pan: to,
            ..position
        }),
        Linear::Tilt => Value::Position(Position {
            tilt: to,
            ..position
        }),
        Linear::Zoom => Value::Zoom(to),
        Linear::Channel { .. } => return None,
    })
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
    fixtures.iter().copied().find(|&fixture| match attribute {
        Attribute::Channels => true,
        Attribute::Fx => wire::with_cells(patch, fixture, effect) == Ok(true),
        // a gobo has no fader
        Attribute::Beam => {
            let gobo = |property: &Property| matches!(property, Property::Gobo(_));
            (patch.properties_of(fixture)).is_ok_and(|all| all.iter().any(gobo))
                || !faders(attribute, (fixture, None), 1, patch).is_empty()
        }
        Attribute::Intensity | Attribute::Colour | Attribute::Palettes | Attribute::Position => {
            let lights = property_of(attribute).map(|of| patch.lights_with(fixture, of));
            matches!(lights, Some(Ok(lights)) if !lights.is_empty())
        }
    })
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

/// The faders of `attribute` for `fixture`, which has it, from left to right as on the screen.
/// `light` is the light that they show.
fn faders(
    attribute: Attribute,
    (fixture, light): (u16, Option<u16>),
    channel: u16,
    patch: &Patch,
) -> Vec<Fader> {
    let held = |sets| Fader {
        fixture,
        light,
        sets,
        output: None,
    };
    let sent = |channel, band| Fader {
        fixture,
        light: None,
        sets: Linear::Channel { channel, band },
        output: Some((channel, band)),
    };
    let of = |cells: &[wire::Cell]| match attribute {
        Attribute::Intensity => vec![held(Linear::Intensity)],
        Attribute::Colour => [Linear::Red, Linear::Green, Linear::Blue].map(held).into(),
        Attribute::Position => {
            let Degrees { pan, tilt } = wire::travel(cells);
            let axes = [(Linear::Pan, pan), (Linear::Tilt, tilt)].into_iter();
            axes.filter(|(_, most)| *most > 0)
                .map(|(axis, _)| held(axis))
                .collect()
        }
        Attribute::Beam => {
            let zoom = wire::zoom(cells).map(|output| Fader {
                fixture,
                light: None,
                sets: Linear::Zoom,
                output: Some(output),
            });
            let speeds = wire::speeds(cells).into_iter().flat_map(|speed| {
                let bands = speed.faders.into_iter().map(|fader| fader.band);
                bands.map(move |band| sent(speed.channel, band))
            });
            zoom.into_iter().chain(speeds).collect()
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
        Attribute::Fx | Attribute::Palettes => Vec::new(),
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
    let first = rig::flat(ChannelNumbers {
        universe: fixture.universe,
        address: fixture.address,
    });
    first + usize::from(channel.saturating_sub(1))
}

/// The value at the output of the channel `channel` of `fixture`, from 1. The Grand Master and the
/// group masters do not change it while the programmer holds the channel.
fn byte_of(channel: u16, fixture: &Patched, picture: &Picture) -> u8 {
    let at = place_of(channel, fixture);
    let (universe, address) = (at / ADDRESSES, at % ADDRESSES);
    let holds = picture.snapshot.holds().get(universe);
    let rows = if holds.is_some_and(|holds| holds.has(address)) {
        picture.snapshot.universes()
    } else {
        picture.snapshot.bytes()
    };
    let byte = |Levels(row): &Levels| row.get(address).copied();
    rows.get(universe).and_then(byte).unwrap_or(0)
}

/// The act that gives `value` to the channel `channel`.
fn channel_at(channel: u16, value: u8) -> Result<Act, Refusal> {
    let channels = ChannelRuns::new(&[(channel, channel)]).ok_or(Refusal::NoSuchChannel)?;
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
    fn grouped(&self, patch: &Patch) -> Result<Option<BTreeSet<u16>>, Refusal> {
        let Some(group) = self.group else {
            return Ok(None);
        };
        let runs = patch.runs(Target::Group { group })?;
        let lights = runs
            .into_iter()
            .flat_map(|run| (run.first().index() + 1..).take(run.count().into()));
        Ok(Some(lights.collect()))
    }

    /// The first selected light of `fixture` that has `attribute`: its own light can be without it.
    fn light(&self, attribute: Attribute, fixture: u16, patch: &Patch) -> Option<u16> {
        let lights = patch.lights_with(fixture, property_of(attribute)?).ok()?;
        let grouped = self.grouped(patch).ok()?;
        let selected = |light: &u16| grouped.as_ref().is_none_or(|all| all.contains(light));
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
fn member_list(fixtures: &[u16]) -> Result<MemberList, Refusal> {
    if fixtures.is_empty() {
        return Err(Refusal::EmptyGroup);
    }
    let members: Vec<_> = (fixtures.iter())
        .map(|&fixture| Member::Fixture { fixture })
        .collect();
    Ok(Members::new(&members).map_or(MemberList::TooMany, MemberList::Fits))
}

/// `fixtures` as one target.
fn members(fixtures: &[u16]) -> Result<Target, Refusal> {
    match member_list(fixtures)? {
        MemberList::Fits(members) => Ok(Target::Members { members }),
        MemberList::TooMany => Err(Refusal::TooManyMembers {
            most: u16::try_from(Members::MOST).unwrap_or(u16::MAX),
        }),
    }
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
