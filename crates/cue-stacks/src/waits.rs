//! The changes that wait until the operator accepts or rejects them, as the engine and the show file keep
//! them.

use crate::Show;
use alloc::collections::BTreeMap;
use alloc::string::String;
use alloc::sync::Arc;
use engine_core::Changed;
use rig::Patch;
use serde::{Deserialize, Serialize};
use show::How;

/// How many cue stacks, songs and controls of a controller use a thing.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Used {
    pub stacks: usize,
    pub songs: usize,
    pub all_songs: bool,
    pub controls: usize,
}

/// 1 change that waits: what the step changed, before it and after it. The thing itself is in it, as the
/// operator accepted it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Waits {
    pub name: String,
    pub removed: bool,
    pub used: Used,
    pub patch: Option<[Patch; 2]>,
    pub show: [Show; 2],
}

pub type Waiting = BTreeMap<Changed, Arc<Waits>>;

impl Waits {
    /// This change and a later one of the same thing.
    #[must_use]
    pub fn with(&self, next: Self) -> Self {
        let patch = match (&self.patch, &next.patch) {
            (Some([a, b]), Some([c, d])) => {
                let [before, after] =
                    [How::Before, How::After].map(|how| Patch::merge(how, [a, b, c, d]));
                before.step_to(&after)
            }
            (one, two) => two.clone().or_else(|| one.clone()),
        };
        let ([a, b], [c, d]) = (&self.show, &next.show);
        let [mut before, mut after] =
            [How::Before, How::After].map(|how| Show::merge(how, [a, b, c, d]));
        Show::trim(&mut before, &mut after);
        Self {
            patch,
            show: [before, after],
            name: self.name.clone(),
            used: if next.removed { next.used } else { self.used },
            removed: next.removed,
        }
    }
}
