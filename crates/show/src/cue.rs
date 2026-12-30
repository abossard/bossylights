use crate::Values;
use alloc::sync::Arc;
use engine_core::{Cue as Light, CueOwn, Real, Text};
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
    /// The cue stack that it plays in place of values of its own.
    #[serde(default)]
    pub refers: Option<u16>,
    /// Its values in the old form, by light. The fields above have the rest of this form, which is that of a
    /// new cue here. It is empty when `values` has rows.
    #[serde(default)]
    pub light: Arc<Light>,
    /// Its values, by fixture and by group, and its FX.
    #[serde(default, skip_serializing_if = "Values::is_empty")]
    #[cfg_attr(feature = "ts", ts(as = "Option<Values>", optional))]
    pub values: Values,
}

impl Cue {
    /// The record of `cue`, the old form of a cue of the cue stack `stack`. A cue that refers to a cue
    /// stack never showed values of its own, so it loses them.
    pub fn of(stack: u16, cue: &Light) -> Self {
        let (fade_in, hold, name, refers) = cue.own();
        let light = match refers {
            Some(_) => Light::default(),
            None => cue.clone().with_own(Light::default().own()),
        };
        Self {
            stack,
            name,
            fade_in,
            hold,
            next: Next::default(),
            refers,
            light: Arc::new(light),
            values: Values::default(),
        }
    }

    /// What it has beside its values.
    pub const fn own(&self) -> CueOwn {
        (self.fade_in, self.hold, self.name, self.refers)
    }

    /// Whether no value and no field of the light gets lost in [`Self::saved`] or in a play.
    pub(crate) fn fits(&self) -> bool {
        self.light.own() == Light::default().own()
            && (self.light.is_empty() || self.values.rows.is_empty())
            && (self.refers.is_none() || self.light.is_empty() && self.values.is_empty())
    }

    /// Keeps 1 form of its values: the one that is other than in `was`. The FX stay with both.
    pub(crate) fn follow(&mut self, was: &Self) {
        if self.values.rows != was.values.rows && !self.values.rows.is_empty() {
            self.light = Arc::default();
        } else if self.light != was.light {
            self.values.rows.clear();
        }
    }
}
