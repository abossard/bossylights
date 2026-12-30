//! What a client watches, and the light that it gets before the press. Only data, and the plan that
//! shows a cue alone: [`crate::light::light`] calculates the light.

use crate::{PLAN_BYTES, Plan, Show};
use alloc::sync::Arc;
use alloc::vec::Vec;
use engine_core::{FxFault, LEVELS, Refusal, StackTiming};
use rig::Patch;
use rig::stage::Light;
use serde::{Deserialize, Serialize};

/// A light that a client watches. The client selects `id`.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Topic {
    pub id: u32,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub light: Of,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub at: At,
}

/// What gives the light of a topic: nothing else plays, and the masters are full.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Of {
    /// The cue `cue` of the cue stack `stack`, from a dark stage. Each counts from 1.
    Cue { stack: u16, cue: u16 },
    /// A press on the button of the cue stack `stack`.
    Stack { stack: u16 },
}

impl Of {
    /// The cue stack, and the cue that shows first, counted from 1.
    pub const fn first(self) -> (u16, u16) {
        match self {
            Self::Cue { stack, cue } => (stack, cue),
            Self::Stack { stack } => (stack, 1),
        }
    }
}

/// The times of a topic.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum At {
    /// Each time in ms after the press.
    After(Vec<u32>),
    /// The time goes on from the press, which is the first light of a new id.
    Now,
}

/// The light of the topic `id` at each of its times. `at` is empty when the show does not have the
/// cue any more.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct TopicLight {
    pub id: u32,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub at: Vec<LightAt>,
}

/// The light `ms` after the press.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct LightAt {
    pub ms: u32,
    /// In the order of the patch.
    pub fixtures: Vec<Light>,
    /// Each FX whose script gives no good picture here.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub scripts: Vec<ScriptShown>,
}

impl LightAt {
    /// What it shows, at any time.
    pub fn shows(&self) -> (&[Light], &[ScriptShown]) {
        (&self.fixtures, &self.scripts)
    }
}

/// The FX `at` of the cue `cue` of the cue stack `stack`, each counted from 1, and what its script
/// shows.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ScriptShown {
    pub stack: u16,
    pub cue: u16,
    pub at: u8,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub shows: ScriptShows,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ScriptShows {
    /// It has no picture yet.
    Waits,
    /// It draws for too long. The last picture stays.
    NoAnswer,
    Fault(#[cfg_attr(feature = "ts", ts(inline))] FxFault),
}

impl Show {
    /// Refused with `NoSuchCue` when the show does not have the cue of `of`.
    pub fn has(&self, of: Of) -> Result<(), Refusal> {
        let (stack, cue) = of.first();
        let cues = self.saved.get(&stack).map_or(0, |rows| rows.len());
        if (1..=cues).contains(&cue.into()) {
            Ok(())
        } else {
            Err(Refusal::NoSuchCue { stack, cue })
        }
    }

    /// The plan that shows `of` and nothing else, and the cue of each row of Go and Back, counted
    /// from 0. In a chase the time selects the cue, so a cue of a chase gets a plan of its own.
    pub fn plan_alone(&self, of: Of, patch: &Patch) -> Result<(Arc<Plan>, [u16; LEVELS]), Refusal> {
        self.has(of)?;
        let (stack, cue) = of.first();
        let mut cues = [0; LEVELS];
        let [first, ..] = &mut cues;
        *first = cue - 1;
        let plan = if matches!(of, Of::Stack { .. })
            || self.stack(stack).timing == StackTiming::Cue
            || self.cue_stack(stack)?.len() == 1
        {
            self.plan(stack)?
        } else {
            let fade_out = self.stack(stack).fade_out.duration();
            let room = Plan::content_room(PLAN_BYTES)?;
            let plan = Plan::cues(stack, fade_out, &|each| self.cues_of(each), patch, room)?;
            Arc::new(plan.with_cue_timing())
        };
        Ok((plan, cues))
    }
}
