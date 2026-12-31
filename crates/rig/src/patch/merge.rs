//! What a step of Undo has of the patch, the patch without a step, and 2 steps as 1 ([`How`]).

use super::{Entry, Group, NamedColour, NamedPositions, Patch, Placed, PositionHeads};
use alloc::boxed::Box;
use alloc::string::String;
use alloc::sync::Arc;
use alloc::vec::Vec;
use core::mem::{size_of, size_of_val};
use core::ops::Range;
use engine_core::{
    Changed, Controls, Grid, GridCell, LightNumber, LightRun, Member, Position, Property, Refusal,
    Rgb,
};
use show::{Act, Did, How, Part, trim_list};

impl Entry {
    fn merge(how: How, of: [&Arc<Self>; 4]) -> Arc<Self> {
        let name = how.one(of.map(|entry| &entry.name));
        let user_number = how.one(of.map(|entry| &entry.user_number));
        // The type, the options and the address belong together: the channels are made of them.
        let rest = of.map(|entry| {
            let name = name.clone();
            Self {
                name,
                user_number,
                ..(**entry).clone()
            }
        });
        Arc::new(how.one(rest.each_ref()))
    }
}

fn number(entry: &Arc<Entry>) -> u16 {
    entry.number
}

fn name_of_group(group: &Group) -> String {
    group.name.clone()
}

fn name_of_palette(palette: &NamedColour) -> String {
    palette.name.clone()
}

fn name_of_positions(palette: &NamedPositions) -> String {
    palette.name.clone()
}

impl Patch {
    /// The changes of 2 steps as 1 step. Each version has only the things that its step changed, and no
    /// writers and no table.
    #[must_use]
    pub fn merge(how: How, of: [&Self; 4]) -> Self {
        let mut fixtures = how.list(of.map(|patch| &*patch.fixtures), number, Entry::merge);
        fixtures.sort_by_key(number);
        Self {
            fixtures,
            groups: how.list(of.map(|patch| &*patch.groups), name_of_group, Group::merge),
            next_group: of
                .map(|patch| patch.next_group)
                .into_iter()
                .fold(1, u32::max),
            palettes: how.list(of.map(|patch| &*patch.palettes), name_of_palette, How::one),
            position_palettes: how.list(
                of.map(|patch| &*patch.position_palettes),
                name_of_positions,
                How::one,
            ),
            types: how.list(of.map(|patch| &*patch.types), |own| own.id, How::one),
            group_masters: how.list(
                of.map(|patch| &*patch.group_masters),
                String::clone,
                How::one,
            ),
            ..of[3].bare()
        }
    }

    /// A patch with nothing in it.
    fn bare(&self) -> Self {
        Self {
            universes: self.universes,
            lights: self.lights,
            fixtures: Vec::new(),
            by_light: Vec::new(),
            writers: Vec::new(),
            table: Box::default(),
            groups: Vec::new(),
            next_group: 1,
            group_masters: Vec::new(),
            palettes: Vec::new(),
            position_palettes: Vec::new(),
            types: Vec::new(),
            controls: Arc::clone(&self.controls),
        }
    }

    /// What the step from this patch to `after` changed: the 2 versions of it. `None` when it is nothing.
    pub fn step_to(&self, after: &Self) -> Option<[Self; 2]> {
        let mut versions = [self, after].map(|patch| Self {
            fixtures: patch.fixtures.clone(),
            groups: patch.groups.clone(),
            group_masters: patch.group_masters.clone(),
            palettes: patch.palettes.clone(),
            position_palettes: patch.position_palettes.clone(),
            types: patch.types.clone(),
            ..patch.bare()
        });
        let [was, now] = &mut versions;
        trim_list(&mut was.fixtures, &mut now.fixtures, number);
        trim_list(&mut was.groups, &mut now.groups, name_of_group);
        trim_list(&mut was.palettes, &mut now.palettes, name_of_palette);
        trim_list(
            &mut was.position_palettes,
            &mut now.position_palettes,
            name_of_positions,
        );
        trim_list(&mut was.types, &mut now.types, |own| own.id);
        trim_list(
            &mut was.group_masters,
            &mut now.group_masters,
            String::clone,
        );
        (was != now).then_some(versions)
    }

    /// A version of a step from the show file: this patch, with nothing in it, gives the universes and the
    /// controls. It has only what the step changed, so a member of a group can have no fixture here, and 2
    /// fixtures can have the same channel.
    pub fn version<'a>(
        &self,
        placed: impl IntoIterator<Item = Placed>,
        groups: impl IntoIterator<Item = (u32, &'a str, &'a [Member], Option<Grid<'a>>)>,
        group_masters: Vec<String>,
        palettes: impl IntoIterator<Item = (&'a str, Rgb, Controls)>,
        positions: impl IntoIterator<Item = PositionHeads<'a>>,
    ) -> Result<Self, Refusal> {
        let fixtures = placed.into_iter();
        let groups = groups.into_iter().map(|(id, name, members, grid)| {
            let group = Group {
                id,
                ..Group::list(name.into(), members.to_vec())
            };
            grid.map_or(Ok(group.clone()), |grid| group.arranged(grid))
        });
        let palettes = palettes
            .into_iter()
            .map(|(name, colour, parts)| NamedColour {
                name: name.into(),
                colour,
                parts,
            });
        let positions = positions.into_iter().map(|(name, heads, other, look)| {
            let head = |(light, at): (u32, Position)| {
                let light = LightNumber::new(light.checked_sub(1)?, self.lights)?;
                Some((light, at))
            };
            NamedPositions {
                name: name.into(),
                heads: heads.into_iter().filter_map(head).collect(),
                other,
                look,
            }
        });
        Ok(Self {
            fixtures: fixtures
                .map(|new| self.placed(&[], new).map(Arc::new))
                .collect::<Result<_, _>>()?,
            groups: groups.collect::<Result<_, _>>()?,
            group_masters,
            palettes: palettes.collect(),
            position_palettes: positions.collect(),
            ..self.bare()
        })
    }

    /// The memory of a version of a step. A fixture that is in the patch too counts only its place.
    pub fn bytes(&self) -> usize {
        let members = |group: &Group| size_of_val(&*group.members) + size_of_val(&*group.cells);
        let heads = |palette: &NamedPositions| size_of_val(&*palette.heads);
        let fixtures = self.fixtures.iter().map(|entry| {
            let alone = Arc::strong_count(entry) == 1;
            size_of_val(entry) + if alone { size_of_val(&**entry) } else { 0 }
        });
        size_of::<Self>()
            + fixtures.sum::<usize>()
            + self.groups.iter().map(members).sum::<usize>()
            + size_of_val(&*self.groups)
            + size_of_val(&*self.palettes)
            + self.position_palettes.iter().map(heads).sum::<usize>()
    }

    /// Whether a part of this patch is no longer as the step left it, so that it stays without the step.
    pub fn keeps_of(&self, [was, after]: &[Self; 2]) -> bool {
        let of = [was, after, self, self];
        Self::merge(How::Back, of) != Self::merge(How::Over, of)
    }

    /// This patch without `steps` ([`Self::step_to`]). Refused when 2 fixtures then have the same channel or
    /// light.
    pub fn without_steps<'a>(
        &self,
        steps: impl IntoIterator<Item = &'a [Self; 2]>,
    ) -> Result<Self, Refusal> {
        let mut patch = self.clone();
        for [was, after] in steps {
            patch = Self::merge(How::Back, [was, after, &patch, &patch]);
        }
        for new in &patch.fixtures {
            let old = self.fixtures.iter().any(|entry| Arc::ptr_eq(entry, new));
            let mut others = (patch.fixtures.iter()).filter(|other| other.number != new.number);
            let meets = |other: &&Arc<Entry>| {
                other.taken.meets(&new.taken).is_some() || other.shares_lights(new)
            };
            if let Some(other) = others.find(|other| !old && meets(other)) {
                return Err(Refusal::Overlaps {
                    fixture: other.number,
                });
            }
        }
        // a member goes with its fixture
        let whole = patch.clone();
        for group in &mut patch.groups {
            group.leave(|member| whole.member(*member).is_err());
        }
        let groups = &patch.groups;
        (patch.group_masters).retain(|name| groups.iter().any(|group| group.name == *name));
        Ok(patch.with(patch.fixtures.clone()))
    }

    /// What the step from `was` to this patch did with a fixture, a group or a palette.
    pub fn did(&self, was: &Self) -> Option<Did> {
        let fixtures = [was, self].map(|patch| {
            patch.fixtures.iter().map(|entry| {
                let kind = (&entry.maker, &entry.model, &entry.mode, &entry.wiring);
                let is = (kind, &entry.taken, &entry.options);
                (entry.number, entry.name.clone(), is)
            })
        });
        let groups = [was, self].map(|patch| {
            patch.groups.iter().map(|group| {
                let is = (&group.members, group.columns, group.rows, &group.cells);
                (&group.name, group.name.clone(), is)
            })
        });
        let palettes = [was, self].map(|patch| {
            let colours = patch.palettes.iter().map(|palette| {
                let is = (Some((palette.colour, palette.parts)), None);
                ((0, &palette.name), palette.name.clone(), is)
            });
            let positions = patch.position_palettes.iter().map(|palette| {
                let is = (None, Some((&palette.heads, palette.other)));
                ((1, &palette.name), palette.name.clone(), is)
            });
            colours.chain(positions)
        });
        let masters = [was, self]
            .map(|patch| (patch.group_masters.iter()).map(|group| (group, group.clone(), ())));
        let [a, b] = fixtures;
        let mut fixtures = Did::compare(Part::Fixture, a, b);
        let has_new_type = self.fixtures.iter().any(|now| {
            let old = was.fixtures.iter().find(|entry| entry.number == now.number);
            old.is_some_and(|old| old.mode != now.mode || old.wiring != now.wiring)
        });
        let moves = was.severe(self).any(|(_, removed)| !removed) && !has_new_type;
        if let Some(did) = fixtures
            .as_mut()
            .filter(|did| did.act == Act::Change && moves)
        {
            did.act = Act::Move;
        }
        let [a, b] = groups;
        let groups = || Did::compare(Part::Group, a, b);
        let [a, b] = palettes;
        let palettes = || Did::compare(Part::Palette, a, b);
        let types = [was, self].map(|patch| {
            (patch.types.iter()).map(|own| (own.id, own.name().into(), own.channels.as_slice()))
        });
        let [a, b] = types;
        let types = Did::compare(Part::Type, a, b);
        let [a, b] = masters;
        let masters = || Did::compare(Part::Control, a, b);
        types
            .or(fixtures)
            .or_else(groups)
            .or_else(palettes)
            .or_else(masters)
    }

    /// Whether the step from this version to `after` moves a fixture, changes its type or its options, or
    /// changes the values of a palette or the fixtures of a group.
    pub fn gives_other_light(&self, after: &Self) -> bool {
        let fixtures = |patch: &Self| {
            let entries = patch.fixtures.iter();
            let is = entries.map(|of| {
                (
                    of.number,
                    of.taken.clone(),
                    of.mode.clone(),
                    of.options.clone(),
                )
            });
            is.collect::<Vec<_>>()
        };
        fixtures(self) != fixtures(after)
            || self.palettes != after.palettes
            || self.position_palettes != after.position_palettes
            || self.groups != after.groups
    }

    /// How many fixtures have a light of `runs`.
    pub fn fixtures_on<'a>(&self, runs: impl Iterator<Item = &'a LightRun> + Clone) -> usize {
        let fixtures = self.fixtures.iter().filter(|entry| {
            let (from, lights) = (entry.first.index(), entry.lights);
            (runs.clone()).any(|run| {
                let first = run.first().index();
                first < from + lights && from < first + run.count()
            })
        });
        fixtures.count()
    }

    /// The name of `property` for a step of the Programmer.
    pub fn name_of(&self, property: Property) -> String {
        match property {
            Property::Intensity => "Intensity".into(),
            Property::Colour => "Colour".into(),
            Property::Position => "Position".into(),
            Property::Gobo(_) => "Gobo".into(),
            Property::Control(control) => {
                let line = self.controls.line(control);
                line.map_or_else(String::new, |line| line.name.clone())
            }
        }
    }

    /// Each fixture that is in this version of a step, with the one of `after`.
    fn pairs<'a>(
        &'a self,
        after: &'a Self,
    ) -> impl Iterator<Item = (&'a Entry, Option<&'a Entry>)> {
        self.fixtures.iter().map(|was| {
            let now = after
                .fixtures
                .iter()
                .find(|entry| entry.number == was.number);
            (&**was, now.map(|now| &**now))
        })
    }

    /// Each fixture that the step from this version to `after` removed, and each one to which it gave
    /// another address, another type, another mode or another form of the panel: the real fixture must have
    /// it too. `true` for a removed one.
    pub fn severe<'a>(&'a self, after: &'a Self) -> impl Iterator<Item = (u16, bool)> + 'a {
        self.pairs(after).filter_map(|(was, now)| match now {
            None => Some((was.number, true)),
            Some(now) => (!was.is_set_as(now)).then_some((was.number, false)),
        })
    }

    /// Each group and each palette of this version of a step that `after` does not have (`true`), and each
    /// palette with other values there. One with a new name is still there.
    pub fn names_changed(&self, after: &Self) -> Vec<(Changed, bool)> {
        let mut changed = Vec::new();
        for was in &self.groups {
            let is_there = after.groups.iter().any(|now| {
                now.name == was.name || !self.groups.iter().any(|old| old.name == now.name)
            });
            if !is_there {
                changed.push((Changed::Group(was.name.clone()), true));
            }
        }
        for was in &self.palettes {
            let is = (was.colour, was.parts);
            match after.palettes.iter().find(|now| now.name == was.name) {
                Some(now) if (now.colour, now.parts) == is => {}
                Some(_) => changed.push((Changed::ColourPalette(was.name.clone()), false)),
                None if after
                    .palettes
                    .iter()
                    .any(|now| (now.colour, now.parts) == is) => {}
                None => changed.push((Changed::ColourPalette(was.name.clone()), true)),
            }
        }
        for was in &self.position_palettes {
            let is = (&was.heads, was.other);
            match after
                .position_palettes
                .iter()
                .find(|now| now.name == was.name)
            {
                Some(now) if (&now.heads, now.other) == is => {}
                Some(_) => changed.push((Changed::PositionPalette(was.name.clone()), false)),
                None if after
                    .position_palettes
                    .iter()
                    .any(|now| (&now.heads, now.other) == is) => {}
                None => changed.push((Changed::PositionPalette(was.name.clone()), true)),
            }
        }
        changed
    }

    /// The groups of the fixture `number`.
    pub fn groups_of(&self, number: u16) -> Vec<&str> {
        let lights = self.lights_of(number);
        let is_of = |member: &Member| match member {
            Member::Fixture { fixture } => *fixture == number,
            Member::Light { light } => lights.contains(light),
        };
        let groups = self
            .groups
            .iter()
            .filter(|group| group.members.iter().any(is_of));
        groups.map(|group| group.name.as_str()).collect()
    }

    /// The number of a palette in the cues, from 1: of a colour palette, or of a position palette.
    pub fn palette_number(&self, colour: bool, name: &str) -> Option<u16> {
        let place = if colour {
            self.palettes.iter().position(|of| of.name == name)
        } else {
            self.position_palettes.iter().position(|of| of.name == name)
        };
        u16::try_from(place? + 1).ok()
    }

    /// Whether the fixture `number` has the same address, type and mode in both.
    pub fn same_settings(&self, other: &Self, number: u16) -> bool {
        match (self.entry(number), other.entry(number)) {
            (Ok(a), Ok(b)) => a.is_set_as(b),
            (a, b) => a.is_err() == b.is_err(),
        }
    }

    /// The lights of the fixture `number`, counted from 1.
    pub fn lights_of(&self, number: u16) -> Range<u32> {
        self.entry(number).map_or(0..0, |entry| {
            let first = entry.first.index() + 1;
            first..first + entry.lights
        })
    }

    /// The step from this version to `after` for the fixture `number` only.
    pub fn step_of(&self, after: &Self, number: u16) -> [Self; 2] {
        let is_of = |member: &Member| {
            let lights = self.lights_of(number);
            matches!(member, Member::Fixture { fixture } if *fixture == number)
                || matches!(member, Member::Light { light } if lights.contains(light))
        };
        let mut versions = [self, after].map(|patch| Self {
            fixtures: (patch.fixtures.iter())
                .filter(|entry| entry.number == number)
                .cloned()
                .collect(),
            groups: patch.groups.clone(),
            ..patch.bare()
        });
        let [was, now] = &mut versions;
        // the members of a group that are of other fixtures are as after the step
        for group in &mut was.groups {
            if let Some(after) = now.groups.iter().find(|after| after.name == group.name) {
                group.leave(|member| !is_of(member) && !after.members.contains(member));
            }
        }
        versions
    }
}

impl Entry {
    fn is_set_as(&self, other: &Self) -> bool {
        self.taken == other.taken && self.same_type(other) && self.wiring == other.wiring
    }
}

impl Group {
    /// The members of 4 versions, each with its cell.
    fn merge(how: How, of: [&Self; 4]) -> Self {
        let cells = of.map(|group| {
            let members = group
                .members
                .iter()
                .copied()
                .zip(group.cells.iter().copied());
            members.collect::<Vec<(Member, GridCell)>>()
        });
        let id = |(member, _): &(Member, GridCell)| match member {
            Member::Fixture { fixture } => (0, u32::from(*fixture)),
            Member::Light { light } => (1, *light),
        };
        let (members, cells) = how
            .list(cells.each_ref().map(|of| &**of), id, How::one)
            .into_iter()
            .unzip();
        let (columns, rows) = how.one(of.map(|group| (group.columns, group.rows)).each_ref());
        Self {
            id: of[3].id,
            name: of[3].name.clone(),
            members,
            columns,
            rows,
            cells,
        }
    }
}
