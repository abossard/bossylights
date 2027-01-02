use crate::Values;
use alloc::collections::BTreeSet;
use alloc::vec::Vec;
use engine_core::{ChaseOrder, CueOwn, Real, Text};
use serde::{Deserialize, Serialize};

/// What comes after a cue.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Next {
    /// The cue waits for Go.
    Go,
    /// The next cue comes by itself, after the Fade in and the Hold of this one.
    #[default]
    Hold,
}

/// When the next cue of a contained cue stack comes.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Advance {
    /// As the Go and the Hold of its cues say.
    #[default]
    AsCues,
    /// Each cue goes on after its Fade in and its Hold.
    Automatic,
    /// Each cue waits for Go.
    Go,
}

/// A cue stack that a cue contains, with how it goes on there.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Contained {
    pub stack: u16,
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(inline))]
    pub advance: Advance,
    /// In place of the order of the cue stack.
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(inline))]
    pub order: ChaseOrder,
    /// From this cue on, the cue stack is not in the cue stack any more (tracking).
    #[serde(default, skip_serializing_if = "core::ops::Not::not")]
    #[cfg_attr(feature = "ts", ts(as = "Option<bool>", optional))]
    pub release: bool,
}

impl Contained {
    /// The cue stack `stack` as its cues say, in the order Loop.
    pub const fn plain(stack: u16) -> Self {
        Self {
            stack,
            advance: Advance::AsCues,
            order: ChaseOrder::Loop,
            release: false,
        }
    }
}

/// A cue of a cue stack.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Cue {
    /// The number of its cue stack.
    pub stack: u16,
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub name: Text,
    /// Nobody typed the name, so it follows the contents (`rig::names`).
    #[serde(default, skip_serializing_if = "core::ops::Not::not")]
    #[cfg_attr(feature = "ts", ts(as = "Option<bool>", optional))]
    pub auto_name: bool,
    /// In seconds, as the Hold.
    #[serde(default)]
    pub fade_in: Real,
    #[serde(default = "engine_core::Cue::first_hold")]
    pub hold: Real,
    /// With Go it keeps its Hold for later. A new cue takes this from the last cue of its cue stack, and the first one
    /// waits for Go.
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(inline))]
    pub next: Next,
    /// The cue stacks that it contains, in the order in which they were added: on a channel its own values
    /// win, then the first of these.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "ts", ts(as = "Option<Vec<Contained>>", optional, inline))]
    pub contains: Vec<Contained>,
    /// Its values, by fixture and by group, and its FX.
    #[serde(default, skip_serializing_if = "Values::is_empty")]
    #[cfg_attr(feature = "ts", ts(as = "Option<Values>", optional))]
    pub values: Values,
}

impl Cue {
    /// What it has beside its values, with the first cue stack that it contains.
    pub fn own(&self) -> CueOwn {
        let refers = self.contains.first().map(|each| each.stack);
        (self.fade_in, self.hold, self.name, refers)
    }

    /// Whether it contains no cue stack 2 times.
    pub(crate) fn fits(&self) -> bool {
        let mut stacks = BTreeSet::new();
        self.contains.iter().all(|each| stacks.insert(each.stack))
    }
}
