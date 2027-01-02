//! What a client watches, and the light that it gets before the press. Only data, and the plan that
//! shows a cue alone: [`crate::light::light`] calculates the light.

use crate::compile::StackSource;
use crate::{Plan, Show};
use alloc::boxed::Box;
use alloc::sync::Arc;
use alloc::vec;
use alloc::vec::Vec;
use core::time::Duration;
use engine_core::{Cue, FxFault, LEVELS, Refusal, StackTiming};
use rig::stage::Light;
use rig::{Patch, Places};
use serde::{Deserialize, Serialize};
use show::{Add, Next, Stack, Values};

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
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Of {
    /// The cue `cue` of the cue stack `stack`, from a dark stage. Each counts from 1.
    Cue { stack: u16, cue: u16 },
    /// A press on the button of the cue stack `stack`.
    Stack { stack: u16 },
    /// These values, which are in no cue.
    Values(Values),
    /// The cue that this adds from the Library. The show does not change. Dark when no fixture can show
    /// the thing.
    Add(#[cfg_attr(feature = "ts", ts(inline))] Box<Add>),
}

impl Of {
    /// The cue stack, and the cue that shows first, counted from 1. `None` for what is in no cue stack.
    pub const fn first(&self) -> Option<(u16, u16)> {
        match self {
            Self::Cue { stack, cue } => Some((*stack, *cue)),
            Self::Stack { stack } => Some((*stack, 1)),
            Self::Values(_) | Self::Add(_) => None,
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
    /// [`Show::sets_intensity`].
    pub sets_intensity: bool,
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
    /// Refused with `NoSuchCue` when the show does not have the cue of `of`, and with `NotInShow` when `patch`
    /// does not have a place of its values.
    pub fn has(&self, of: &Of, patch: &Patch) -> Result<(), Refusal> {
        let (stack, cue) = match of {
            Of::Values(Values { rows, fx }) => {
                let places = rows.iter().map(|row| &row.on);
                let mut places = places.chain(fx.iter().map(|row| &row.on));
                return places.try_for_each(|on| rig::choices::check(on, patch));
            }
            Of::Add(_) => return Ok(()),
            Of::Cue { stack, cue } => (*stack, *cue),
            Of::Stack { stack } => (*stack, 1),
        };
        let cues = self.things.cues(stack).count();
        if (1..=cues).contains(&cue.into()) {
            Ok(())
        } else {
            Err(Refusal::NoSuchCue { stack, cue })
        }
    }

    /// Whether `of` sets the intensity of a light, also to 0, in its cue or in a cue before it (tracking).
    /// A picture with no light shows its colours and movements in white only when it does not.
    pub fn sets_intensity(&self, of: &Of, patch: &Patch) -> bool {
        let places = Places::of(patch);
        let sets = |values: &Values| {
            let light = rig::lower(&self.things.with_palettes(values), &places).cue(patch);
            light.is_ok_and(|light| {
                let own = light.as_slice().iter().map(|entry| entry.values.intensity);
                let mut all = own.chain(light.groups().iter().map(|each| each.values.intensity));
                all.any(|intensity| intensity.is_some())
            })
        };
        let up_to = |stack: u16, cue: u16| {
            let mut cues = self.things.cues(stack).take(cue.into());
            cues.any(|(_, each)| sets(&each.values))
        };
        match of {
            Of::Values(values) => sets(values),
            Of::Add(add) => self.look_of(add, patch).is_ok_and(|look| sets(&look)),
            Of::Cue { stack, cue } => up_to(*stack, *cue),
            Of::Stack { stack } => up_to(*stack, 1),
        }
    }

    /// The plan that shows `of` and nothing else, and the cue of each row of Go and Back, counted
    /// from 0. A cue that goes on after its Hold gets a plan of its own, in which it stays.
    pub fn plan_alone(
        &self,
        of: &Of,
        patch: &Patch,
    ) -> Result<(Arc<Plan>, [u16; LEVELS]), Refusal> {
        self.has(of, patch)?;
        let (stack, cue) = match of {
            Of::Values(values) => {
                return Ok((self.plan_of(values, patch)?, [0; LEVELS]));
            }
            Of::Add(add) => {
                let look = self.look_of(add, patch)?;
                return Ok((self.plan_of(&look, patch)?, [0; LEVELS]));
            }
            Of::Cue { stack, cue } => (*stack, *cue),
            Of::Stack { stack } => (*stack, 1),
        };
        let mut cues = [0; LEVELS];
        let [first, ..] = &mut cues;
        *first = cue - 1;
        let is_whole = matches!(of, Of::Stack { .. });
        let waits = || self.things.cues(stack).all(|(_, cue)| cue.next == Next::Go);
        let plan = if is_whole || waits() {
            self.plan(stack)?
        } else {
            let fade_out = self.stack(stack).fade_out.duration();
            let plan = Plan::cues(stack, fade_out, &|each| self.cues_of(each), patch)?;
            Arc::new(plan.with_cue_timing())
        };
        Ok((plan, cues))
    }

    /// The plan of a cue with `values` that waits for Go.
    fn plan_of(&self, values: &Values, patch: &Patch) -> Result<Arc<Plan>, Refusal> {
        let places = Places::of(patch);
        let light = rig::lower(&self.things.with_palettes(values), &places).cue(patch)?;
        let (fade_in, hold, name, _) = Cue::default().own();
        let cue = show::Cue {
            stack: 0,
            name,
            auto_name: false,
            fade_in,
            hold,
            next: Next::Go,
            contains: Vec::new(),
            values: values.clone(),
        };
        let stack = Stack::default();
        let source = |_| {
            Ok(StackSource {
                cues: vec![(0, &cue, &light)],
                fx: self.fx_of([&cue]),
                timing: StackTiming::Cue,
                ..StackSource::of(&stack)
            })
        };
        Plan::cues(0, Duration::ZERO, &source, patch).map(Arc::new)
    }
}
