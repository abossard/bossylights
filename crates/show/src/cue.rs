use crate::Values;
use alloc::collections::BTreeSet;
use alloc::sync::Arc;
use alloc::vec::Vec;
use engine_core::{ChaseOrder, Cue as Light, CueOwn, Real, Text};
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
}

impl Contained {
    /// The cue stack `stack` as its cues say, in the order Loop.
    pub const fn plain(stack: u16) -> Self {
        Self {
            stack,
            advance: Advance::AsCues,
            order: ChaseOrder::Loop,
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
    /// In seconds, as the Hold.
    #[serde(default)]
    pub fade_in: Real,
    #[serde(default = "Light::first_hold")]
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
    /// Its values in the old form, by light. The fields above have the rest of this form, which is that of a
    /// new cue here. The rows of `values` have priority over it.
    #[serde(default)]
    pub light: Arc<Light>,
    /// Its values, by fixture and by group, and its FX.
    #[serde(default, skip_serializing_if = "Values::is_empty")]
    #[cfg_attr(feature = "ts", ts(as = "Option<Values>", optional))]
    pub values: Values,
}

impl Cue {
    /// The record of `cue`, the old form of a cue of the cue stack `stack`.
    pub fn of(stack: u16, cue: &Light) -> Self {
        let (fade_in, hold, name, refers) = cue.own();
        let light = cue.clone().with_own(Light::default().own());
        Self {
            stack,
            name,
            fade_in,
            hold,
            next: Next::default(),
            contains: refers.map(Contained::plain).into_iter().collect(),
            light: Arc::new(light),
            values: Values::default(),
        }
    }

    /// What it has beside its values, with the first cue stack that it contains.
    pub fn own(&self) -> CueOwn {
        let refers = self.contains.first().map(|each| each.stack);
        (self.fade_in, self.hold, self.name, refers)
    }

    /// Whether no value and no field of the light gets lost in [`Self::saved`] or in a play, and it contains no
    /// cue stack 2 times.
    pub(crate) fn fits(&self) -> bool {
        let mut stacks = BTreeSet::new();
        self.light.own() == Light::default().own()
            && self.contains.iter().all(|each| stacks.insert(each.stack))
    }

    /// A new light that comes with no rows has all of its values, so the rows of `was` go.
    pub(crate) fn follow(&mut self, was: &Self) {
        if self.light != was.light {
            self.values.rows.clear();
        }
    }
}
