//! The trace: one event for each action of `model/Slice.tla`. A runner writes each event as one
//! JSON line to `trace.ndjson`.

use alloc::vec::Vec;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// One action of the model. The marker of a hand is a `Send` of its `SetChannel` command.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "event")]
pub enum Event {
    /// A hand sends its command number `n`. The first command of a hand has number 1.
    Send { hand: u8, n: usize, command: Value },
    /// The engine takes command `n` of a hand from the queue and gives the reply.
    TakeHead { hand: u8, n: usize, reply: Reply },
    /// A tick paints a picture.
    Tick(Observation),
    /// The connection of a hand closes: its Blackout hold ends. Master and the latch stay.
    Drop { hand: u8 },
}

/// The reply to one command.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind")]
pub enum Reply {
    Accepted,
    /// The look plays: its slot, from 0, and its generation.
    Started {
        slot: u8,
        generation: u32,
    },
    Refused {
        reason: Refusal,
    },
}

/// Why the engine did not take a command.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Refusal {
    NoSuchLook,
    PlayFull,
    QueueFull,
}

/// What the checks read from one picture.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Observation {
    pub master: u8,
    /// The Blackout latch is on.
    pub latched: bool,
    /// The number of hands that hold Blackout.
    pub holders: u32,
    /// The output is dark: `state.blackout` of the picture.
    pub dark: bool,
    pub plays: Vec<Play>,
    /// Bytes 1 to 6 of universe 1: the two pixels of the strip.
    pub light: [u8; 6],
    /// The marker channel of each hand.
    pub marks: Vec<Mark>,
    /// Bytes 1 to 6 that the output took in the wake of the picture. `None` when it took no
    /// frame then, and in a runner without outputs.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub taken: Option<[u8; 6]>,
}

/// One play of a picture.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Play {
    pub slot: u8,
    pub generation: u32,
    pub look: u16,
}

/// The marker channel of one hand: the held value and the byte of the frame.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Mark {
    pub hand: u8,
    pub held: u8,
    pub byte: u8,
}
