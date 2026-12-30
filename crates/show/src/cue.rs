use alloc::sync::Arc;
use engine_core::{Cue as Light, Real, Text};
use serde::{Deserialize, Serialize};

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
    /// The cue stack that it plays in place of values of its own.
    #[serde(default)]
    pub refers: Option<u16>,
    /// Its values. The fields above have the rest of the old form of a cue, which is that of a new cue
    /// here.
    #[serde(default)]
    pub light: Arc<Light>,
}

impl Cue {
    /// The record of `cue`, the old form of a cue of the cue stack `stack`. A cue that refers to a cue
    /// stack never showed values of its own, so it loses them.
    pub fn of(stack: u16, cue: &Light) -> Self {
        let (fade_in, hold, name, refers) = cue.own();
        let light = match refers {
            Some(_) => Light::default(),
            None => cue.with_own(Light::default().own()),
        };
        Self {
            stack,
            name,
            fade_in,
            hold,
            refers,
            light: Arc::new(light),
        }
    }

    /// The old form of the cue, for a plan and for the picture.
    pub fn saved(&self) -> Light {
        (self.light).with_own((self.fade_in, self.hold, self.name, self.refers))
    }

    /// Whether no value and no field of the light gets lost in [`Self::saved`] or in a play.
    pub(crate) fn fits(&self) -> bool {
        self.light.own() == Light::default().own()
            && (self.refers.is_none() || self.light.is_empty())
    }
}
