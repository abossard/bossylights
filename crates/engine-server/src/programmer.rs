//! The attribute, the selection and the page of Channels of the programmer. The desk has one of
//! each: every window and the MIDI controller show them, and a press on any of them changes them for
//! all. The rules of a press are only here. The values of the programmer are in the engine: the
//! faders and the colours that the controller has for them are here.
//!
//! ```text
//! a press in a window, on the controller --> press()   --+
//! a press or a value on the controller ----> changed() --+
//! an edit of the show ---------------------> follow()  --+--> Api::program --> each picture
//! ```

use crate::Picture;
use engine_core::{
    ADDRESSES, ChannelNumbers, ChannelRuns, Command, Grouped, HeldLight, Levels, Member, Members,
    NameChange, Patched, Position, Rgb, Target, Text, Value,
};
use rig::Patch;
use wire::{Attribute, Band, Control, Linear, Ring, Select, Sense};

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
            faders: Vec::new(),
            ring: Vec::new(),
        }
    }
}

/// A fader of the attribute that shows: a linear value, as the first selected fixture has it.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct Fader {
    fixture: u16,
    sets: Linear,
    /// The channel with this value at the output, and its values, for a value that the programmer
    /// does not tell.
    output: Option<(u16, Band)>,
}

/// What a fader of the programmer gives the engine.
pub(crate) enum Change {
    /// Each target gets its value.
    Values(Vec<(Target, Value)>),
    /// `Command::SetChannels`.
    Channel(Box<Command>),
}

/// Fixtures of the patch, in the order of selection.
#[derive(Clone, Default, PartialEq, Eq)]
struct Selection {
    fixtures: Vec<u16>,
    /// The group whose button selected them.
    group: Option<Text>,
    /// It got a value: the next press on a fixture starts a new selection, as in `MagicQ`.
    applied: bool,
    /// The fixtures with the maker, the model and the mode of the first one.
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
            Select::Applied => Selection {
                applied: true,
                ..before.clone()
            },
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

    /// The programmer after the last change on the controller, which set `ring`. A press sets
    /// nothing of it, and so it ends the ring.
    pub fn changed(&self, ring: Vec<Ring>) -> Self {
        let mut changed = self.clone();
        changed.selection.applied |= ring.iter().any(|each| matches!(each, Ring::Value(_)));
        changed.ring = ring;
        changed
    }

    /// The programmer after the edit `command`, which gave the show `patch`. A new cue has the
    /// values, so the selection ends. A selected group has its name and its fixtures of now, and
    /// when it is gone they stay selected. A fixture that is gone leaves the selection.
    pub fn follow(&self, command: &Command, patch: &Patch) -> Self {
        if matches!(command, Command::Record | Command::RecordCue { .. }) {
            return self.with(self.attribute, Selection::default(), self.channel, patch);
        }
        let before = &self.selection;
        let group = if let Command::RenameGroup { from, to } = *command {
            let renamed = NameChange::GroupRenamed { from, to };
            before.group.and_then(|group| renamed.group(group))
        } else {
            before.group
        };
        let group = group.and_then(|group| Selection::of_group(group, patch));
        let selection = Selection {
            applied: before.applied,
            ..group.unwrap_or_else(|| Selection::of(before.fixtures.clone(), patch))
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
            Select::Applied => self.selection.applied,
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
    pub fn coloured(&self, first: Rgb, last: Rgb) -> Vec<(Target, Value)> {
        if first == last {
            return self.each(Value::Colour(first));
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
        targets
            .zip((0..).map(|step| Value::Colour(colour(step))))
            .collect()
    }

    /// What the engine gets when `fader` moves. `word` gives the word of a fader of now: a colour and
    /// a position go with all their parts. `None` when the fader does not show any more.
    pub fn moved(&self, fader: Fader, word: impl Fn(Fader) -> u16) -> Option<Change> {
        if !self.faders.contains(&fader) {
            return None;
        }
        let word_of = |sets| word(Fader { sets, ..fader });
        let value = match fader.sets {
            Linear::Intensity => Value::Intensity(word(fader)),
            Linear::Red | Linear::Green | Linear::Blue => Value::Colour(Rgb {
                red: word_of(Linear::Red),
                green: word_of(Linear::Green),
                blue: word_of(Linear::Blue),
            }),
            Linear::Pan | Linear::Tilt => Value::Position(Position {
                pan: word_of(Linear::Pan),
                tilt: word_of(Linear::Tilt),
            }),
            Linear::Zoom => Value::Zoom(word(fader)),
            Linear::Channel { channel, band } => {
                let alike = self.selection.alike.iter();
                let members: Vec<_> = alike.map(|&fixture| Member::Fixture { fixture }).collect();
                return Some(Change::Channel(Box::new(Command::SetChannels {
                    target: Target::Members {
                        members: Members::new(&members)?,
                    },
                    channels: ChannelRuns::new(&[(channel, channel)])?,
                    value: byte_at(level_of(word(fader)), band),
                })));
            }
        };
        Some(Change::Values(self.each(value)))
    }

    /// `value` for the group when its button made the selection, else for each selected fixture.
    fn each(&self, value: Value) -> Vec<(Target, Value)> {
        if let Some(group) = self.selection.group {
            return vec![(Target::Group { group }, value)];
        }
        let fixtures = self.selection.fixtures.iter();
        fixtures
            .map(|&fixture| (Target::Fixture { fixture }, value))
            .collect()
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
        let first = selection.fixtures.first();
        let all = first.map_or(0, |&first| channels_of(first, patch));
        let stays = selection.fixtures == self.selection.fixtures && (1..=all).contains(&channel);
        let channel = if stays { channel } else { 1 };
        Self {
            faders: first.map_or_else(Vec::new, |&first| faders(attribute, first, channel, patch)),
            attribute,
            selection,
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
        self.output
            .map_or(level, |(_, band)| level_in(byte_at(level, band), band))
    }

    /// The word of the value in `picture`, as its fader on the screen: what the programmer holds on
    /// the first light of the fixture, else 0. The other values are the ones at the output.
    pub fn word(self, picture: &Picture) -> u16 {
        let patched = picture.patch.fixtures();
        let Some(fixture) = patched.iter().find(|each| each.fixture == self.fixture) else {
            return 0;
        };
        if let Some((channel, band)) = self.output {
            return word_of(level_in(byte_of(channel, fixture, picture), band));
        }
        let held = picture.held.iter().find(|held| held.light == fixture.first);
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

/// The faders of `attribute` for `fixture`, the first selected one, from left to right as on the
/// screen: those of the values that it has.
fn faders(attribute: Attribute, fixture: u16, channel: u16, patch: &Patch) -> Vec<Fader> {
    let held = |sets| Fader {
        fixture,
        sets,
        output: None,
    };
    let sent = |channel, band| Fader {
        fixture,
        sets: Linear::Channel { channel, band },
        output: Some((channel, band)),
    };
    let of = |cells: &[wire::Cell]| {
        let has = |is: fn(&Control) -> bool| cells.iter().any(|cell| cell.controls.iter().any(is));
        match attribute {
            Attribute::Intensity => vec![held(Linear::Intensity)],
            Attribute::Colour if has(|each| matches!(each, Control::Colour { .. })) => {
                [Linear::Red, Linear::Green, Linear::Blue].map(held).into()
            }
            Attribute::Position
                if has(|each| {
                    matches!(
                        each,
                        Control::Position {
                            degrees: Some(_),
                            ..
                        }
                    )
                }) =>
            {
                [Linear::Pan, Linear::Tilt].map(held).into()
            }
            Attribute::Beam => {
                let zoom = wire::zoom(cells).map(|output| Fader {
                    fixture,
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
            Attribute::Colour | Attribute::Position | Attribute::Fx | Attribute::Palettes => {
                Vec::new()
            }
        }
    };
    wire::with_cells(patch, fixture, of).unwrap_or_default()
}

/// How many channels `fixture` has.
fn channels_of(fixture: u16, patch: &Patch) -> u16 {
    let patched = patch.fixtures();
    let own = patched.iter().find(|each| each.fixture == fixture);
    own.map_or(0, |own| own.channels)
}

/// The value at the output of the channel `channel` of `fixture`, from 1. The Grand Master and the
/// group masters do not change it while the programmer holds the channel.
fn byte_of(channel: u16, fixture: &Patched, picture: &Picture) -> u8 {
    let first = rig::flat(ChannelNumbers {
        universe: fixture.universe,
        address: fixture.address,
    });
    let at = first + usize::from(channel) - 1;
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

/// The DMX value of `level` in `band`, as the fader on the screen (`byteIn` in
/// `ui/src/fixture-controls.ts`).
fn byte_at(level: u8, Band { low, high, sense }: Band) -> u8 {
    let up = scaled(level, u8::MAX, high.saturating_sub(low));
    match sense {
        Sense::Rising => low + up,
        Sense::Falling => high - up,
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
    scaled(up, high - low, u8::MAX)
}

/// `part` of `of` as a part of `to`, rounded.
fn scaled(part: u8, of: u8, to: u8) -> u8 {
    let [part, of, to] = [part, of.max(1), to].map(u32::from);
    u8::try_from((part * to + of / 2) / of).unwrap_or(u8::MAX)
}

impl Selection {
    /// Those of `fixtures` that `patch` has, with no value yet.
    fn of(fixtures: Vec<u16>, patch: &Patch) -> Self {
        let patched = patch.fixtures();
        let own = |fixture: u16| patched.iter().find(|each| each.fixture == fixture);
        let selected: Vec<_> = fixtures.into_iter().filter_map(own).collect();
        let first = selected.first().map(|first| kind(first));
        let alike = selected.iter().filter(|each| Some(kind(each)) == first);
        Self {
            alike: alike.map(|each| each.fixture).collect(),
            fixtures: selected.iter().map(|each| each.fixture).collect(),
            group: None,
            applied: false,
        }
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

const fn kind<'a>(fixture: &Patched<'a>) -> [&'a str; 3] {
    [fixture.maker, fixture.model, fixture.mode]
}

/// The fixtures of a group, in its order: a member that is a light gives the fixture that has it.
fn fixtures_of(group: &Grouped, patch: &Patch) -> Vec<u16> {
    let patched = patch.fixtures();
    let mut fixtures = Vec::new();
    for member in group.members {
        let has = |each: &&Patched| match *member {
            Member::Fixture { fixture } => each.fixture == fixture,
            Member::Light { light } => {
                (light.checked_sub(each.first)).is_some_and(|at| at < each.lights)
            }
        };
        if let Some(own) = patched.iter().find(has)
            && !fixtures.contains(&own.fixture)
        {
            fixtures.push(own.fixture);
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
