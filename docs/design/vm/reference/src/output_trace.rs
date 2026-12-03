//! Adapter facts for P4. The tick drains this bounded staging lane into its trace ring.

use crate::{
    kernel::Value,
    machine::{Entry, OutputTimes},
    sexp::Res,
};
use std::{collections::VecDeque, io::ErrorKind, net::SocketAddr};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FrameKey {
    pub output: u32,
    pub run: u64,
    pub frame: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ChangedByte {
    pub offset: u32,
    pub byte: u8,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SendAddress {
    Universe(u32),
    Offset(u32),
}

/// A UDP send of the frame and run of its enclosing record.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Send {
    pub address: SendAddress,
    pub destination: SocketAddr,
    pub result: Result<(), ErrorKind>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NativeOutcome {
    Accepted { written_at: i128 },
    Dropped,
    Failed { write_failed_at: Option<i128> },
    NobodyListens,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NotCalled {
    NoSpareBox,
    NoSilencePlace,
    PassedByNewer,
    HeldFrameReplaced,
    NoDevice,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Attempt {
    Taken {
        started_at: i128,
        returned_at: i128,
        /// The number of packets that were sent.
        packets: u32,
        outcome: NativeOutcome,
        sends: Box<[Send]>,
    },
    NotCalled {
        at: i128,
        reason: NotCalled,
    },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OutputTrace {
    pub key: FrameKey,
    pub frame_at: i128,
    pub due_at: i128,
    pub changed: Box<[ChangedByte]>,
    pub attempt: Attempt,
}

impl OutputTrace {
    /// The K7 value from these facts, without the report queue's timing metadata.
    pub fn k7_report(&self, offered: &[bool]) -> Option<Value> {
        self.k7_result(offered).map(|(value, _)| value)
    }

    /// The adapter publishes this entry independently of the trace lane. A skipped frame
    /// has only a trace record. Publication can be unknown when replaying an outcome.
    pub fn k7_entry(
        &self,
        stamp: i128,
        published: Option<i128>,
        offered: &[bool],
    ) -> Option<Entry> {
        let (value, completed) = self.k7_result(offered)?;
        Some(Entry::Told {
            t1: None,
            written: None,
            output_times: Some(OutputTimes {
                produced: stamp.max(completed),
                published,
            }),
            entry: Box::new(Entry::Item {
                stamp,
                port: "output".into(),
                value,
                owes: None,
            }),
        })
    }

    fn k7_result(&self, offered: &[bool]) -> Option<(Value, i128)> {
        let Attempt::Taken {
            returned_at,
            outcome,
            ..
        } = self.attempt
        else {
            return None;
        };
        let tag = |name: &str, data| Value::Variant(name.into(), Box::new(data));
        let empty = || Value::Rec(Vec::new());
        let (result, completed) = match outcome {
            NativeOutcome::Accepted { written_at } => {
                (tag("accepted", Value::Int(written_at)), written_at)
            }
            NativeOutcome::Failed { write_failed_at } => (
                tag("failed", empty()),
                write_failed_at.unwrap_or(returned_at),
            ),
            NativeOutcome::Dropped => (tag("dropped", empty()), returned_at),
            NativeOutcome::NobodyListens => (tag("nobody-listens", empty()), returned_at),
        };
        let bits = Value::Arr(offered.iter().copied().map(Value::Bool).collect());
        let fields = [
            ("output", Value::Int(self.key.output.into())),
            ("run", Value::Int(self.key.run.into())),
            ("number", Value::Int(self.key.frame.into())),
            ("frame", Value::Int(self.frame_at)),
            ("t4", Value::Int(returned_at)),
            ("result", result),
            ("offered", bits),
        ];
        let value = tag(
            "outcome",
            Value::Rec(
                fields
                    .into_iter()
                    .map(|(name, value)| (name.into(), value))
                    .collect(),
            ),
        );
        Some((value, returned_at.max(completed)))
    }

    fn send_count(&self) -> usize {
        match &self.attempt {
            Attempt::Taken { sends, .. } => sends.len(),
            Attempt::NotCalled { .. } => 0,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WrittenOutputTrace {
    pub wake: u64,
    pub detail: OutputTrace,
}

#[derive(Clone, Copy, Debug)]
pub struct TraceLimits {
    pub staged_frames: usize,
    pub stored_frames: usize,
    /// Maximum route size among the prepared outputs using this lane.
    pub route_bytes: usize,
    /// Maximum send attempts per frame among those outputs.
    pub sends_per_frame: usize,
}

pub(crate) struct OutputTraceBuffer {
    limits: TraceLimits,
    staged: VecDeque<OutputTrace>,
    ring: VecDeque<WrittenOutputTrace>,
    staging_lost: u64,
}

impl Clone for OutputTraceBuffer {
    fn clone(&self) -> Self {
        // A clone can stage and write records up to the same prepared limits.
        let mut staged = VecDeque::with_capacity(self.limits.staged_frames);
        staged.extend(self.staged.iter().cloned());
        let mut ring = VecDeque::with_capacity(self.limits.stored_frames);
        ring.extend(self.ring.iter().cloned());
        Self {
            limits: self.limits,
            staged,
            ring,
            staging_lost: self.staging_lost,
        }
    }
}

impl OutputTraceBuffer {
    pub(crate) fn prepare(limits: TraceLimits) -> Res<Self> {
        let mut staged = VecDeque::new();
        let mut ring = VecDeque::new();
        staged
            .try_reserve_exact(limits.staged_frames)
            .map_err(|err| err.to_string())?;
        ring.try_reserve_exact(limits.stored_frames)
            .map_err(|err| err.to_string())?;
        Ok(Self {
            limits,
            staged,
            ring,
            staging_lost: 0,
        })
    }

    pub(crate) fn stage(&mut self, detail: OutputTrace) -> bool {
        if self.staged.len() == self.limits.staged_frames
            || detail.changed.len() > self.limits.route_bytes
            || detail.send_count() > self.limits.sends_per_frame
            || detail
                .changed
                .iter()
                .any(|byte| byte.offset as usize >= self.limits.route_bytes)
        {
            self.staging_lost = self.staging_lost.saturating_add(1);
            return false;
        }
        self.staged.push_back(detail);
        true
    }

    /// Budget one unit for the record and one per changed byte and per send for both copies.
    pub(crate) fn bound(&self) -> u128 {
        let units = 1 + self.limits.route_bytes as u128 + self.limits.sends_per_frame as u128;
        (self.limits.staged_frames as u128).saturating_mul(2 * units)
    }

    pub(crate) fn write(&mut self, wake: u64) -> (u128, u64) {
        let mut work = 0;
        let mut lost = std::mem::take(&mut self.staging_lost);
        for detail in self.staged.drain(..) {
            let units = 1 + detail.changed.len() as u128 + detail.send_count() as u128;
            work += units * 2;
            if self.ring.len() == self.limits.stored_frames {
                lost = lost.saturating_add(1);
            } else {
                self.ring.push_back(WrittenOutputTrace { wake, detail });
            }
        }
        (work, lost)
    }

    pub(crate) fn read(&mut self) -> Option<WrittenOutputTrace> {
        self.ring.pop_front()
    }
}
