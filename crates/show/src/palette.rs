use crate::What;
use alloc::vec::Vec;
use engine_core::Text;
use serde::{Deserialize, Serialize};

/// Values with a name for any fixture: each one has its meaning and not a place.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Palette {
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub name: Text,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub values: Vec<What>,
}
