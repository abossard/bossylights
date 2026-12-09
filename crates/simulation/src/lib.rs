//! The simulation harness (`research/simulation-testing.md`). A runner plays a script on the real
//! core and writes what it sees. A calculation: this crate reads no clock, no files and no OS entropy.
#![no_std]

extern crate alloc;

mod check;
mod model;
mod plan;
mod sometimes;
mod trace;

pub use check::{Checker, Failure, Invariant};
pub use model::MARK;
pub use plan::{LOOKS, TICK_US, UNSAVED, marker, plan, plan_with_faults};
pub use sometimes::{Situation, Sometimes};
pub use trace::{Event, Mark, Observation, Play, Refusal, Reply};

use alloc::string::String;
use alloc::vec::Vec;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// What a runner plays. The script is data: it replays a run also after the generator changes.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Script {
    /// The name of the run. For a shared list, its case.
    pub case: String,
    /// The setup: each saved look and the bytes of its pixel.
    pub looks: Vec<(u16, [u8; 3])>,
    pub steps: Vec<Step>,
}

/// One wire command of one hand, or one fault, at a time on the logical clock.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Step {
    pub at_us: u64,
    pub hand: u8,
    #[serde(flatten)]
    pub action: Action,
}

/// What a step does. In JSON a step has the field `command` or the field `fault`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Command(Value),
    Fault(Fault),
}

/// A fault of the fault plan (`research/simulation-testing.md`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Fault {
    /// The first tick at or after the step comes `late_us` late. Less than one tick period, so
    /// it comes before the tick after it.
    LateTick { late_us: u64 },
    /// The connection of the hand closes. The hand connects again for its next command.
    Drop,
    /// The output drops the next frame it takes.
    LoseFrame,
}

impl Script {
    /// A shared list of slice commands: one hand, all at time 0, on the setup of the slice. Look 1
    /// is red and half green, look 2 is blue.
    pub fn from_list(case: &str, commands: &[Value]) -> Self {
        Self {
            case: case.into(),
            looks: Vec::from([(1, [255, 128, 0]), (2, [0, 0, 255])]),
            steps: commands
                .iter()
                .map(|command| Step {
                    at_us: 0,
                    hand: 0,
                    action: Action::Command(command.clone()),
                })
                .collect(),
        }
    }

    /// The case and the commands, in order, without the faults.
    pub fn list(&self) -> (&str, Vec<Value>) {
        (
            &self.case,
            self.steps
                .iter()
                .filter_map(|step| match &step.action {
                    Action::Command(command) => Some(command.clone()),
                    Action::Fault(_) => None,
                })
                .collect(),
        )
    }
}
