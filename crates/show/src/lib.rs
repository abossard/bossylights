//! The show as things: each has an id and 1 record, which has the same form in the show, in the show
//! file and in a message. [`Show::after`] makes each edit.

#![cfg_attr(not(any(test, feature = "ts")), no_std)] // the TypeScript types may use std
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

extern crate alloc;

mod stack;

use alloc::collections::BTreeMap;
use alloc::string::String;
use alloc::sync::Arc;
use alloc::vec::Vec;
use engine_core::Refusal;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
pub use stack::Stack;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Kind {
    Stack,
}

/// A thing of the show. The id of a cue stack is its number.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Ref {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub kind: Kind,
    pub id: u32,
}

impl Ref {
    pub const fn stack(id: u32) -> Self {
        Self {
            kind: Kind::Stack,
            id,
        }
    }

    /// Why an edit of it is refused when the show does not have it.
    const fn missing(self) -> Refusal {
        match self.kind {
            Kind::Stack => Refusal::NoSuchStack,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Record {
    Stack(#[cfg_attr(feature = "ts", ts(inline))] Stack),
}

impl Record {
    const fn kind(&self) -> Kind {
        match self {
            Self::Stack(_) => Kind::Stack,
        }
    }

    /// This record with the fields `to`. `InvalidField` for a field that it does not have, and for a
    /// value that does not fit.
    fn with(&self, to: &Fields) -> Result<Self, Refusal> {
        let mut json = serde_json::to_value(self).map_err(|_| Refusal::InvalidField)?;
        // the name of the kind is around the fields
        (json.as_object_mut())
            .and_then(|record| record.values_mut().next()?.as_object_mut())
            .ok_or(Refusal::InvalidField)?
            .extend(to.0.clone());
        serde_json::from_value(json).map_err(|_| Refusal::InvalidField)
    }
}

/// A thing with its record, as a message and a line of the show file have it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Thing {
    pub id: u32,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub is: Arc<Record>,
}

/// The fields that an edit changes, each with its new value.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[cfg_attr(
    feature = "ts",
    derive(ts_rs::TS),
    ts(type = "Record<string, unknown>")
)]
pub struct Fields(Map<String, Value>);

impl Fields {
    pub fn one(name: &str, value: impl Serialize) -> Result<Self, Refusal> {
        let value = serde_json::to_value(value).map_err(|_| Refusal::InvalidField)?;
        Ok(Self(Map::from_iter([(name.into(), value)])))
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Edit {
    Set {
        #[cfg_attr(feature = "ts", ts(inline))]
        of: Ref,
        #[cfg_attr(feature = "ts", ts(inline))]
        to: Fields,
    },
}

/// The things of a show. The show after an edit shares each record that stays the same.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Show {
    things: BTreeMap<Ref, Arc<Record>>,
}

impl Show {
    /// Each thing, by kind and id.
    pub fn things(&self) -> impl Iterator<Item = Thing> {
        self.things.iter().map(thing)
    }

    /// Each cue stack with its number.
    pub fn stacks(&self) -> impl Iterator<Item = (u32, &Stack)> {
        self.things.iter().map(|(of, is)| match &**is {
            Record::Stack(stack) => (of.id, stack),
        })
    }

    pub fn stack(&self, id: u32) -> Option<&Stack> {
        self.things.get(&Ref::stack(id)).map(|is| match &**is {
            Record::Stack(stack) => stack,
        })
    }

    /// Adds the thing `is` with the id `id`. `false` when the show has one of its kind with this id:
    /// then that one stays.
    pub fn add(&mut self, id: u32, is: Arc<Record>) -> bool {
        let kind = is.kind();
        let new = !self.things.contains_key(&Ref { kind, id });
        if new {
            self.things.insert(Ref { kind, id }, is);
        }
        new
    }

    pub fn remove(&mut self, of: Ref) {
        self.things.remove(&of);
    }

    /// The show after all of `edits`, and the things that they made. When one is refused, all are.
    pub fn after(&self, edits: &[Edit]) -> Result<(Self, Vec<Ref>), Refusal> {
        let mut next = self.clone();
        for edit in edits {
            match edit {
                Edit::Set { of, to } => {
                    let is = next.things.get_mut(of).ok_or(of.missing())?;
                    let set = is.with(to)?;
                    if set != **is {
                        *is = Arc::new(set);
                    }
                }
            }
        }
        Ok((next, Vec::new()))
    }

    /// The things that are new or other than in `was`, and those that only `was` has.
    pub fn changed_from(&self, was: &Self) -> (Vec<Thing>, Vec<Ref>) {
        // `==` of an `Arc` compares the pointers first
        let changed = (self.things.iter()).filter(|(of, is)| was.things.get(of) != Some(is));
        let gone = was.things.keys().filter(|of| !self.things.contains_key(of));
        (changed.map(thing).collect(), gone.copied().collect())
    }
}

fn thing((of, is): (&Ref, &Arc<Record>)) -> Thing {
    Thing {
        id: of.id,
        is: Arc::clone(is),
    }
}
