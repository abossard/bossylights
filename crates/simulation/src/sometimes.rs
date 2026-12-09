//! The sometimes table of `research/simulation-testing.md`: situations that a set of seeds must
//! reach at least once. A set that never reaches one proves nothing about it. These are the rows
//! that the trace of runner 1 shows; the rows of hands, faults and the late tick come with them.

use crate::model::Command;
use crate::trace::{Event, Observation, Reply};
use alloc::collections::BTreeMap;
use alloc::vec::Vec;

/// One row of the sometimes table.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Situation {
    NoSuchLook,
    PlayFull,
    PressAgain,
    MasterWhileDark,
    LatchedHoldLetGo,
}

impl Situation {
    pub const ALL: [Self; 5] = [
        Self::NoSuchLook,
        Self::PlayFull,
        Self::PressAgain,
        Self::MasterWhileDark,
        Self::LatchedHoldLetGo,
    ];

    /// Its row in the table.
    pub const fn says(self) -> &'static str {
        match self {
            Self::NoSuchLook => "a press refused with `NoSuchLook`",
            Self::PlayFull => "a press refused with `PlayFull`",
            Self::PressAgain => "a press of a look that plays: the same slot, a new generation",
            Self::MasterWhileDark => "Master set while the output is dark",
            Self::LatchedHoldLetGo => {
                "the Blackout hold and the latch on together, then the hold let go"
            }
        }
    }
}

/// The situations a trace reached. Feed it every event of every run of a set.
#[derive(Debug, Default)]
pub struct Sometimes {
    seen: Vec<Situation>,
    /// The command each hand sent with each number.
    sent: BTreeMap<(u8, usize), Option<Command>>,
    /// The last picture of the run.
    last: Option<Observation>,
}

impl Sometimes {
    pub fn see(&mut self, event: &Event) {
        match event {
            Event::Send { hand, n, command } => {
                self.sent.insert((*hand, *n), Command::read(command));
            }
            Event::TakeHead { hand, n, reply } => {
                let command = self.sent.get(&(*hand, *n)).copied().flatten();
                if let Some(situation) = taken(command, *reply, self.last.as_ref()) {
                    self.reach(situation);
                }
            }
            Event::Drop { .. } => {}
            Event::Tick(picture) => {
                let let_go = self.last.as_ref().is_some_and(|last| {
                    last.latched && last.holders > 0 && picture.latched && picture.holders == 0
                });
                if let_go {
                    self.reach(Situation::LatchedHoldLetGo);
                }
                self.last = Some(picture.clone());
            }
        }
    }

    /// The rows the trace never reached, in the order of the table.
    pub fn missing(&self) -> Vec<Situation> {
        Situation::ALL
            .into_iter()
            .filter(|situation| !self.seen.contains(situation))
            .collect()
    }

    fn reach(&mut self, situation: Situation) {
        if !self.seen.contains(&situation) {
            self.seen.push(situation);
        }
    }
}

/// The situation a reply to `command` reaches, after the picture `last`.
fn taken(command: Option<Command>, reply: Reply, last: Option<&Observation>) -> Option<Situation> {
    use crate::trace::Refusal;
    match (command?, reply) {
        (
            _,
            Reply::Refused {
                reason: Refusal::NoSuchLook,
            },
        ) => Some(Situation::NoSuchLook),
        (
            _,
            Reply::Refused {
                reason: Refusal::PlayFull,
            },
        ) => Some(Situation::PlayFull),
        (Command::Start(look), Reply::Started { slot, generation }) => last?
            .plays
            .iter()
            .any(|play| play.slot == slot && play.look == look && play.generation < generation)
            .then_some(Situation::PressAgain),
        (Command::Master(_), Reply::Accepted) => last?.dark.then_some(Situation::MasterWhileDark),
        _ => None,
    }
}
