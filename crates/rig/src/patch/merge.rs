//! What a step of Undo has of the patch, the patch without a step, and 2 steps as 1 ([`How`]).

use super::{Entry, Group, NamedColour, NamedPositions, Patch};
use alloc::boxed::Box;
use alloc::string::String;
use alloc::sync::Arc;
use alloc::vec::Vec;
use core::mem::{size_of, size_of_val};
use engine_core::{Property, Refusal};
use show::{Did, How, Part, trim_list};

impl Entry {
    fn merge(how: How, of: [&Arc<Self>; 4]) -> Arc<Self> {
        let name = how.one(of.map(|entry| &entry.name));
        // The type, the options and the address belong together: the channels are made of them.
        let rest = of.map(|entry| {
            let name = name.clone();
            Self {
                name,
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
        Self {
            fixtures: how.list(of.map(|patch| &*patch.fixtures), number, Entry::merge),
            groups: how.list(of.map(|patch| &*patch.groups), name_of_group, How::one),
            palettes: how.list(of.map(|patch| &*patch.palettes), name_of_palette, How::one),
            position_palettes: how.list(
                of.map(|patch| &*patch.position_palettes),
                name_of_positions,
                How::one,
            ),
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
            writers: Vec::new(),
            table: Box::default(),
            groups: Vec::new(),
            group_masters: Vec::new(),
            palettes: Vec::new(),
            position_palettes: Vec::new(),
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
        trim_list(
            &mut was.group_masters,
            &mut now.group_masters,
            String::clone,
        );
        (was != now).then_some(versions)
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

    /// This patch without the step from `was` to `after` ([`Self::step_to`]). Refused when 2 fixtures then
    /// have the same channel or light.
    pub fn without_step(&self, [was, after]: &[Self; 2]) -> Result<Self, Refusal> {
        let mut patch = Self::merge(How::Back, [was, after, self, self]);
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
        let masters = [was, self].map(|patch| {
            (patch.group_masters.iter()).map(|group| (group, group.clone(), ()))
        });
        let [a, b] = fixtures;
        let fixtures = Did::compare(Part::Fixture, a, b);
        let [a, b] = groups;
        let groups = || Did::compare(Part::Group, a, b);
        let [a, b] = palettes;
        let palettes = || Did::compare(Part::Palette, a, b);
        let [a, b] = masters;
        let masters = || Did::compare(Part::Control, a, b);
        fixtures.or_else(groups).or_else(palettes).or_else(masters)
    }

    /// Whether the step from this version to `after` moves a fixture, changes its type or its options, or
    /// changes the values of a palette or the fixtures of a group.
    pub fn gives_other_light(&self, after: &Self) -> bool {
        let fixtures = |patch: &Self| {
            let entries = patch.fixtures.iter();
            let is = entries.map(|of| (of.number, of.taken.clone(), of.mode.clone(), of.options.clone()));
            is.collect::<Vec<_>>()
        };
        fixtures(self) != fixtures(after)
            || self.palettes != after.palettes
            || self.position_palettes != after.position_palettes
            || self.groups != after.groups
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
}
