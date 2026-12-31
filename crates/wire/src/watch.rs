//! What a connection watches: the list of `Watch`, with topics of 3 kinds.

use alloc::vec::Vec;
use cue_stacks::preview::Topic;
use rig::choices::{Choice, ChoiceNow};
use serde::{Deserialize, Serialize};
use show::Ref;

/// A topic of `Watch`. The client selects its id.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(untagged)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Watched {
    Light(#[cfg_attr(feature = "ts", ts(inline))] Topic),
    Choices(#[cfg_attr(feature = "ts", ts(inline))] ChoicesTopic),
    Cue(#[cfg_attr(feature = "ts", ts(inline))] CueTopic),
}

impl Watched {
    pub const fn id(&self) -> u32 {
        match self {
            Self::Light(topic) => topic.id,
            Self::Choices(topic) => topic.id,
            Self::Cue(topic) => topic.id,
        }
    }
}

/// What the operator can set on the fixtures and groups of `choices`, and what they show now.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ChoicesTopic {
    pub id: u32,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub choices: Vec<Ref>,
}

/// The contents of the cue with the id `cue`.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct CueTopic {
    pub id: u32,
    pub cue: u32,
}

/// A control of a `Choices`: what it is, and what it shows.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ChoiceShown<'a> {
    #[serde(flatten)]
    #[cfg_attr(feature = "ts", ts(flatten))]
    pub control: &'a Choice,
    #[serde(flatten)]
    #[cfg_attr(feature = "ts", ts(flatten))]
    pub shows: &'a ChoiceNow,
}
