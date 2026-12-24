//! The way of the last presses to the light: the engine read a press, the next engine frame had it,
//! and then each output that sends took a frame with it (REAL-DELAY).

use crate::in_ms;
use alloc::vec::Vec;
use engine_core::record::Part;
use serde::Serialize;

/// The presses that the answer has.
const LAST: usize = 9;

/// One press and the time of each step of its way, in ms.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Press {
    /// When it arrived at the engine.
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub at: u64,
    /// The input that gave it. `None` for a press that the engine gives itself.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub from: Option<Part>,
    /// The cue stack, the song or the programmer that it changes. `None` for another press, for
    /// example on the Master.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub play: Option<Part>,
    /// Until the engine took it.
    pub read: f64,
    /// Until the engine frame that has it started.
    pub wait: f64,
    /// The work of this engine frame.
    pub frame: f64,
    /// The last output that sends, and the time until it took a frame with the press. `None`
    /// while an output has not. An output that was never connected does not count.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub output: Option<Sent>,
    /// The outputs that did not take it yet.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub waits: Vec<Part>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Sent {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub part: Part,
    pub after: f64,
}

/// A press as the projection keeps it. Each time is in ns.
#[derive(Clone)]
pub(crate) struct Waiting {
    /// The presses of the engine up to this one.
    pub number: u32,
    pub at: u64,
    pub from: Option<Part>,
    pub play: Option<Part>,
    pub read: u32,
    /// The start and the work of its engine frame.
    pub frame: (u64, u32),
    /// The outputs that did not take a frame with it.
    pub outputs: Vec<Part>,
    /// The last output that did, and when.
    pub sent: Option<(Part, u64)>,
}

/// The last presses, the oldest first.
#[derive(Clone, Default)]
pub(crate) struct Presses(Vec<Waiting>);

impl Presses {
    /// An engine frame has the newest press.
    pub(crate) fn add(&mut self, press: Waiting) {
        if self.0.len() == LAST {
            self.0.remove(0);
        }
        self.0.push(press);
    }

    /// What the last press changes.
    pub(crate) fn last_play(&self) -> Option<Part> {
        self.0.last()?.play
    }

    /// `output` took a frame at `at` that has each press up to `number`.
    pub(crate) fn sent(&mut self, output: Part, number: u32, at: u64) {
        for press in self.0.iter_mut().filter(|press| press.number <= number) {
            let before = press.outputs.len();
            press.outputs.retain(|&each| each != output);
            if press.outputs.len() < before {
                press.sent = Some((output, at));
            }
        }
    }

    pub(crate) fn clear(&mut self) {
        self.0.clear();
    }

    /// The last presses, the newest first. No press waits for an output that `never` sends.
    pub(crate) fn told(&self, never: impl Fn(Part) -> bool) -> Vec<Press> {
        let since = |from: u64, to: u64| in_ms(to.saturating_sub(from));
        (self.0.iter().rev())
            .map(|press| {
                let (start, work) = press.frame;
                let taken = press.at + u64::from(press.read);
                let done = start + u64::from(work);
                let waits = press.outputs.iter().copied();
                let waits: Vec<Part> = waits.filter(|&output| !never(output)).collect();
                let sent = press.sent.filter(|_| waits.is_empty());
                Press {
                    at: press.at / 1_000_000,
                    from: press.from,
                    play: press.play,
                    read: in_ms(press.read.into()),
                    wait: since(taken, start),
                    frame: in_ms(work.into()),
                    output: sent.map(|(part, at)| Sent {
                        part,
                        after: since(done, at),
                    }),
                    waits,
                }
            })
            .collect()
    }
}
