//! Plain Mixer settings and grab identity.

use serde::{Deserialize, Serialize};

/// The Mixer's setting, saved with the show. An edit takes effect in the frame that
/// applies it. An ended grab stays until released: a fixed rule, no setting (#416).
/// The highest intensity wins on one priority level: a fixed rule, no setting.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct MixRules {
    pub other_end: OtherEnd,
}

/// What a stopped play leaves.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum OtherEnd {
    /// Nothing: what is underneath shows.
    #[default]
    Reveal,
    /// Its values, at its priority level and start, until released or started again.
    Stay,
}

/// One direct grab, by the generation the front gave it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct GrabId {
    pub generation: u32,
}
