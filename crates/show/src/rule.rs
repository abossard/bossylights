use alloc::vec::Vec;
use rules::{Pick, Where};
use serde::{Deserialize, Serialize};

/// A rule of Auto-DJ: where in a song it plays, and the cue stacks that it selects from.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Rule {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub place: Where,
    /// Each 1 time. A rule with none plays nowhere.
    #[serde(default)]
    pub stacks: Vec<u16>,
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(inline))]
    pub pick: Pick,
    /// It selects again after this many bars. `None`: 1 time for each phase.
    #[serde(default)]
    pub every: Option<u16>,
    /// The rule stays in the list and does not play.
    #[serde(default)]
    pub off: bool,
}

impl Rule {
    pub(crate) fn is_valid(&self) -> bool {
        let is_new = |(place, stack)| !self.stacks.iter().take(place).any(|other| other == stack);
        self.place.is_valid() && self.every != Some(0) && self.stacks.iter().enumerate().all(is_new)
    }
}
