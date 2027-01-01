use alloc::string::String;
use engine_core::{ChaseOrder, PriorityLevel, Real, Rgb, Speed, Text, TimeUnit};
use serde::{Deserialize, Deserializer, Serialize};

/// The name and the settings of a cue stack.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, default)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Stack {
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub name: Text,
    /// Nobody typed the name, so it follows the contents of its first cue (`rig::names`).
    #[serde(skip_serializing_if = "core::ops::Not::not")]
    #[cfg_attr(feature = "ts", ts(as = "Option<bool>", optional))]
    pub auto_name: bool,
    pub priority: PriorityLevel,
    /// In seconds.
    pub fade_out: Real,
    /// An empty name is no solo group.
    #[serde(deserialize_with = "solo_group")]
    #[cfg_attr(feature = "ts", ts(type = "string | null"))]
    pub solo_group: Option<Text>,
    pub order: ChaseOrder,
    pub speed: Speed,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub unit: TimeUnit,
    /// `None` for the first colour of its light.
    pub colour: Option<Rgb>,
    /// What the operator wrote about it.
    pub note: String,
}

fn solo_group<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Text>, D::Error> {
    let name = Option::<Text>::deserialize(d)?;
    Ok(name.filter(|name| !name.as_str().is_empty()))
}
