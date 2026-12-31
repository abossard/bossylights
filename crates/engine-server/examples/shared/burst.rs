//! The bursts of the benchmark: each burst fills the room of one wake with presses and
//! the swaps of one palette edit, as `send_to_frame` sends them.

use crate::rig::{Workload, pulse};
use engine::{Prepared, Sender, Unsent};
use engine_core::{ChannelNumbers, Command, Refusal};
use std::time::Duration;

pub(crate) fn next_seed(mut seed: u64) -> u64 {
    seed ^= seed << 13;
    seed ^= seed >> 7;
    seed ^ (seed << 17)
}

pub(crate) struct Performed {
    pub(crate) events: usize,
    /// The one FIFO command for each press and release, in send order.
    pub(crate) manual: Vec<u64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Burst {
    pub(crate) at: Duration,
    seed: u64,
    blue: bool,
    /// The places of the queue that one wake takes: the burst fills them. The swaps of the palette edit
    /// are 1 chunk, so they take 1 place.
    room: usize,
}

/// Sends a filler that changes nothing until the queue is full: the places that were
/// free.
pub(crate) fn fill(sender: &mut Sender) -> Result<usize, String> {
    let mut places = 0;
    loop {
        match sender.send(Command::SetMaster { level: u8::MAX }) {
            Ok(()) => places += 1,
            Err(Unsent::Refused(Refusal::QueueFull)) => return Ok(places),
            Err(other) => return Err(format!("fill: {other:?}")),
        }
    }
}

/// Leave a common 44/60 Hz deadline for every burst, including the last.
pub(crate) fn burst_schedule(duration: Duration, room: usize) -> Vec<Burst> {
    let mut bursts = Vec::new();
    let mut seed = 0x2545_f491_4f6c_dd1d;
    let mut at = Duration::ZERO;
    loop {
        seed = next_seed(seed);
        at += Duration::from_millis(450 + seed % 101);
        if at + Duration::from_millis(350) >= duration {
            return bursts;
        }
        bursts.push(Burst {
            at,
            seed,
            blue: bursts.len().is_multiple_of(2),
            room,
        });
    }
}

impl Burst {
    /// The channel writes of the burst in send order: a press for each place of the
    /// room that the palette edit leaves.
    pub(crate) fn presses(&self) -> Vec<(ChannelNumbers, u8)> {
        let mut seed = self.seed ^ 0x9e37_79b9_7f4a_7c15;
        (0..self.room.saturating_sub(1))
            .map(|_| {
                seed = next_seed(seed);
                let channel = ChannelNumbers {
                    universe: 1,
                    address: 1 + (seed % 512) as u16,
                };
                (channel, (seed >> 32) as u8)
            })
            .collect()
    }

    /// Prepare every press and the palette edit against the same revision.
    /// Admitting the edit last keeps that revision valid for all presses.
    pub(crate) fn prepare(&self, sender: &Sender) -> Result<PreparedBurst, String> {
        let base = sender.base();
        let prepare = |command| {
            base.prepare(command, &[])
                .map_err(|r| format!("burst prepare: {r:?}"))
        };
        let presses = self
            .presses()
            .into_iter()
            .map(|(channel, value)| prepare(Command::SetChannel { channel, value }))
            .collect::<Result<_, _>>()?;
        Ok(PreparedBurst {
            room: self.room,
            presses,
            edit: prepare(pulse(self.blue))?,
        })
    }
}

pub(crate) struct PreparedBurst {
    room: usize,
    presses: Vec<Prepared>,
    edit: Prepared,
}

impl PreparedBurst {
    pub(crate) fn admit(self, sender: &mut Sender) -> Result<Performed, String> {
        let before = sender.sent();
        for press in self.presses {
            sender
                .admit(press)
                .map_err(|r| format!("burst press: {r:?}"))?;
        }
        let last_press = sender.sent();
        sender
            .admit(self.edit)
            .map_err(|r| format!("burst edit: {r:?}"))?;
        let swaps = sender.sent() - last_press;
        let chunks = last_press - before + 1;
        if swaps != Workload::Burst.beats() as u64 || chunks != self.room as u64 {
            return Err(format!(
                "burst admitted {chunks} chunks, the last one with {swaps} swaps"
            ));
        }
        Ok(Performed {
            events: (last_press - before) as usize + 1,
            manual: (before + 1..=last_press).collect(),
        })
    }
}
