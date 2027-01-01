//! The places of a patch by their names: the fixtures, their parts and the groups. It finds each one with no
//! search over all fixtures.

use crate::Patch;
use crate::choices::Why;
use crate::patch::{Entry, Parts, ranged};
use crate::stage::{Body, Form};
use alloc::collections::BTreeMap;
use alloc::vec::Vec;
use engine_core::{Grouped, LightRun, Member};
use show::{Kind, Ref};

pub struct Places<'a> {
    pub(crate) patch: &'a Patch,
    groups: Vec<Grouped<'a>>,
    /// In the order of the patch.
    bodies: Vec<Body>,
    /// The place in the patch of each fixture, by its number.
    numbers: BTreeMap<u32, usize>,
    /// The same by its first light.
    lights: BTreeMap<u32, usize>,
}

/// Which place wins. The highest one has priority: a part of a fixture, the fixture, a small group, a larger
/// one, All. A place of a group has priority over its group.
pub(crate) type Rank = (u8, usize, bool);

impl<'a> Places<'a> {
    pub fn of(patch: &'a Patch) -> Self {
        let entries = || patch.all_entries().iter().enumerate();
        Self {
            patch,
            groups: patch.groups(),
            bodies: patch.bodies(),
            numbers: entries().map(|(at, e)| (e.number.into(), at)).collect(),
            lights: (entries())
                .map(|(at, e)| (Parts::of(e).lights().start, at))
                .collect(),
        }
    }

    /// The members of a group in the order of its grid, or the parts of a fixture with 2 or more of them. All
    /// has each fixture that gives light, and each group with no fixture.
    pub fn inside(&self, of: Ref) -> Vec<Ref> {
        match (of.kind, of.part) {
            (Kind::Group, None) if of.id == 0 => {
                let empty = self.groups.iter().filter(|g| g.members.is_empty());
                let lit = self.bodies.iter().filter(|body| body.form != Form::Hazer);
                lit.map(|body| Ref::new(Kind::Fixture, body.fixture.into()))
                    .chain(empty.map(|g| Ref::new(Kind::Group, g.id)))
                    .collect()
            }
            (Kind::Group, None) => self.members(of.id),
            (Kind::Group, Some(part)) => {
                let member = usize::try_from(part).ok().and_then(|part| {
                    let members = self.members(of.id);
                    members.get(part.checked_sub(1)?).copied()
                });
                member.into_iter().collect()
            }
            (Kind::Fixture, None) => {
                let parts = self.numbers.get(&of.id).map(|at| self.parts(*at));
                let parts = parts.filter(|parts| parts.len() > 1).unwrap_or_default();
                let part = |part| Ref {
                    part: Some(part),
                    ..of
                };
                parts.into_iter().map(part).collect()
            }
            _ => Vec::new(),
        }
    }

    /// The smallest places that have the lights `runs`: the parts of a fixture, or a fixture with only 1.
    pub fn of_lights(&self, runs: &[LightRun]) -> Vec<Ref> {
        let mut places = Vec::new();
        for run in runs {
            let own = ranged(*run);
            let before = self.lights.range(..own.start).next_back();
            for (first, at) in before.into_iter().chain(self.lights.range(own.clone())) {
                let Some(entry) = self.entry(*at) else {
                    continue;
                };
                let fixture = Ref::new(Kind::Fixture, entry.number.into());
                let has = |light: &u32| own.contains(light);
                let parts = self.inside(fixture);
                if parts.is_empty() {
                    let mut lights = Parts::of(entry).lights();
                    places.extend(lights.any(|light| has(&light)).then_some(fixture));
                } else {
                    let lit = (*first..).zip(parts).filter(|(light, _)| has(light));
                    places.extend(lit.map(|(_, part)| part));
                }
            }
        }
        places
    }

    pub(crate) fn rank(&self, of: Ref) -> Rank {
        match (of.kind, of.id) {
            (Kind::Group, 0) => (0, 0, of.part.is_some()),
            (Kind::Group, id) => {
                let count = self.group(id).map_or(0, |group| group.members.len());
                (1, usize::MAX - count, of.part.is_some())
            }
            _ => (2, 0, of.part.is_some()),
        }
    }

    /// The fixture that `of` names, and the places of its lights that are in `of`.
    pub(crate) fn fixture(&self, of: Ref) -> Result<(&'a Entry, Vec<usize>), Why> {
        let entry = self.numbers.get(&of.id).and_then(|at| self.entry(*at));
        let entry = entry
            .filter(|_| of.kind == Kind::Fixture)
            .ok_or(Why::NotInShow)?;
        let lights = match of.part {
            None => (0..entry.fields.len()).collect(),
            Some(part) => [Parts::of(entry).place_of(part).ok_or(Why::NoPart)?].into(),
        };
        Ok((entry, lights))
    }

    /// The fixtures and the parts of fixtures that `of` is, each by its name. A group with no fixture has none.
    pub(crate) fn fixtures(&self, of: Ref) -> Result<Vec<Ref>, Why> {
        if of.kind != Kind::Group {
            return Ok([of].into());
        }
        let is_empty = match of.id {
            0 => false,
            id => self.group(id).ok_or(Why::NotInShow)?.members.is_empty(),
        };
        let mut inside = self.inside(of);
        inside.retain(|place| place.kind == Kind::Fixture);
        if of.part.is_some() && inside.is_empty() && !is_empty {
            return Err(Why::NoPart);
        }
        Ok(inside)
    }

    fn entry(&self, at: usize) -> Option<&'a Entry> {
        self.patch.all_entries().get(at).map(AsRef::as_ref)
    }

    /// The `part` of a [`Ref`] for each light of the fixture at the place `at`, in their order: what
    /// [`Parts::place_of`] reads.
    fn parts(&self, at: usize) -> Vec<u32> {
        let Some((entry, body)) = self.entry(at).zip(self.bodies.get(at)) else {
            return Vec::new();
        };
        let of = Parts::of(entry);
        let own = u32::from(of.place_of(0).is_some());
        let name = |light: u32| {
            let Some(head) = light.checked_sub(own) else {
                return 0;
            };
            let columns = body.columns.map_or(u32::MAX, u32::from).max(1);
            let pixel = 1 + head / columns * 1024 + head % columns;
            let is_pixel = of.place_of(pixel) == usize::try_from(light).ok();
            if is_pixel { pixel } else { 1 + head }
        };
        (0..)
            .zip(&entry.fields)
            .map(|(light, _)| name(light))
            .collect()
    }

    fn group(&self, id: u32) -> Option<&Grouped<'a>> {
        self.groups.iter().find(|group| group.id == id)
    }

    fn members(&self, id: u32) -> Vec<Ref> {
        let Some(group) = self.group(id) else {
            return Vec::new();
        };
        let mut members: Vec<_> = group.grid.cells.iter().zip(group.members).collect();
        members.sort_by_key(|(cell, _)| (cell.1, cell.0));
        (members.into_iter())
            .filter_map(|(_, member)| self.named(*member))
            .collect()
    }

    /// The members of the group `id` in the order in which they came to it.
    pub(crate) fn in_their_order(&self, id: u32) -> Vec<Ref> {
        let members = self.group(id).map_or(&[][..], |group| group.members);
        (members.iter())
            .filter_map(|member| self.named(*member))
            .collect()
    }

    fn named(&self, member: Member) -> Option<Ref> {
        match member {
            Member::Fixture { fixture } => Some(Ref::new(Kind::Fixture, fixture.into())),
            Member::Light { light } => {
                let (first, at) = self.lights.range(..=light).next_back()?;
                let entry = self.entry(*at)?;
                let parts = self.parts(*at);
                let part = parts.get(usize::try_from(light - first).ok()?).copied()?;
                Some(Ref {
                    part: Some(part),
                    ..Ref::new(Kind::Fixture, entry.number.into())
                })
            }
        }
    }
}
