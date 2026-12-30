//! The fixture types that the operator made. They are a part of the show, and a fixture names one as it
//! names a type of the library: by its maker, which is [`MADE_HERE`], and its name.

use super::{Entry, Patch, mode_of};
use crate::made::{MADE_HERE, MADE_MODE, made};
use crate::taken::Kind;
use alloc::collections::BTreeMap;
use alloc::string::{String, ToString};
use alloc::sync::Arc;
use alloc::vec::Vec;
use engine_core::{Fixtures, MadeChannels, MadeType, PatchCommand, Refusal, Text};
use fixture_library::Fixture;

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct OwnType {
    pub id: u32,
    pub channels: MadeChannels,
    /// The same type as the library has its types.
    made: Arc<Fixture>,
}

impl OwnType {
    fn new(id: u32, name: &str, channels: MadeChannels) -> Result<Self, Refusal> {
        if name.is_empty() {
            return Err(Refusal::InvalidName);
        }
        if channels.as_slice().is_empty() {
            return Err(Refusal::NotACommand);
        }
        let made = Arc::new(made(name, channels.as_slice()));
        Ok(Self { id, channels, made })
    }

    pub fn name(&self) -> &str {
        &self.made.model
    }
}

impl Patch {
    /// The fixture types that the operator made, in the order that he made them.
    pub fn types(&self) -> Vec<MadeType<'_>> {
        let types = self.types.iter().map(|own| MadeType {
            id: own.id,
            name: own.name(),
            kind: own.made.kind.name(),
            channels: own.channels.as_slice(),
        });
        types.collect()
    }

    /// This patch with the types of a show file: the id, the name and the channels of each.
    pub fn with_types(
        mut self,
        types: impl IntoIterator<Item = (u32, Text, MadeChannels)>,
    ) -> Result<Self, Refusal> {
        for (id, name, channels) in types {
            self.is_free_name(name, None, &[])?;
            self.types.push(OwnType::new(id, name.as_str(), channels)?);
        }
        Ok(self)
    }

    /// The type and the mode with these names, of the show or of `library`.
    pub(super) fn kind_of<'a>(
        &'a self,
        library: &'a [Fixture],
        named: (&str, &str, &str),
    ) -> Result<Kind<'a>, Refusal> {
        let own = self.types.iter().map(|own| &*own.made);
        mode_of(own.chain(library), named)
    }

    /// This patch with the new type `name`.
    pub(super) fn with_type(
        &self,
        name: Text,
        channels: MadeChannels,
        library: &[Fixture],
    ) -> Result<Self, Refusal> {
        self.is_free_name(name, None, library)?;
        let highest = self.types.iter().map(|own| own.id).max();
        let id = highest.unwrap_or_default().checked_add(1);
        let own = OwnType::new(id.ok_or(Refusal::NotACommand)?, name.as_str(), channels)?;
        let mut patch = self.clone();
        patch.types.push(own);
        Ok(patch)
    }

    /// This patch with another name or other channels for the type `id`. Each fixture of the type
    /// follows.
    pub(super) fn with_type_changed(
        &self,
        id: u32,
        name: Option<Text>,
        channels: Option<MadeChannels>,
        library: &[Fixture],
    ) -> Result<Self, Refusal> {
        let at = (self.types.iter().position(|own| own.id == id)).ok_or(Refusal::NoSuchFixture)?;
        let was = self.types.get(at).ok_or(Refusal::NoSuchFixture)?;
        let fixtures = self.of_type(was.name());
        let mut patch = self.clone();
        if let Some(name) = name {
            self.is_free_name(name, Some(id), library)?;
            let news = fixtures
                .numbers()
                .map(|number| (number, name.as_str().to_string()));
            let news: BTreeMap<u16, String> = news.collect();
            patch = patch.changed(news, |entry, model| entry.model = model);
        }
        let name = name.map_or_else(|| was.name().to_string(), |name| name.as_str().to_string());
        let others = channels.is_some();
        let now = OwnType::new(id, &name, channels.unwrap_or_else(|| was.channels.clone()))?;
        if let Some(own) = patch.types.get_mut(at) {
            *own = now;
        }
        if others {
            let own = patch.clone();
            patch = patch.retyped(&fixtures, own.kind_of(&[], (MADE_HERE, &name, MADE_MODE))?)?;
        }
        Ok(patch)
    }

    /// The fixtures to which `command` gives other channels.
    pub fn retypes(&self, command: &PatchCommand) -> Option<Fixtures> {
        if let PatchCommand::ChangeType { fixtures, .. }
        | PatchCommand::ChangePanel { fixtures, .. } = command
        {
            Some(fixtures.clone())
        } else if let PatchCommand::EditType {
            id,
            channels: Some(_),
            ..
        } = command
        {
            let own = self.types.iter().find(|own| own.id == *id)?;
            Some(self.of_type(own.name()))
        } else {
            None
        }
    }

    /// The fixtures of the type `name` that the operator made.
    fn of_type(&self, name: &str) -> Fixtures {
        let is_one = |entry: &&Arc<Entry>| entry.maker == MADE_HERE && entry.model == name;
        let numbers = self
            .fixtures
            .iter()
            .filter(is_one)
            .map(|entry| entry.number);
        Fixtures::new(&numbers.collect::<Vec<_>>())
    }

    /// 2 types never have 1 name, also not in other letters. `but`: the type that gets the name.
    fn is_free_name(
        &self,
        name: Text,
        but: Option<u32>,
        library: &[Fixture],
    ) -> Result<(), Refusal> {
        let lower = name.as_str().to_lowercase();
        let own = self.types.iter().filter(|own| Some(own.id) != but);
        let mut used = (own.map(OwnType::name)).chain(library.iter().map(|of| of.model.as_str()));
        if used.any(|used| used.to_lowercase() == lower) {
            return Err(Refusal::InvalidName);
        }
        Ok(())
    }
}
