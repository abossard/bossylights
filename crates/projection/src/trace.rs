//! The traces of the session log (SESSION-LOG): each press, each report of a deck and each beat of
//! the sound, with the first engine frame that has it and the first frame of each output with it. A
//! calculation: it reads each record one time, in the order of the engine, and knows no clock.

use crate::press::Taken;
use alloc::collections::BTreeSet;
use alloc::vec::Vec;
use core::mem;
use engine_core::Outcome;
use engine_core::record::{Condition, Part, PartKind, Record, What};
use serde::Serialize;

/// The traces that wait for an output at one time. With one more, the oldest is told as it is.
const WAITING: usize = 1024;

/// Whether only a trace has `what`. The picture of the engine is the same without it.
pub const fn is_only_traced(what: What) -> bool {
    matches!(
        what,
        What::Detected { .. } | What::Heard { .. } | What::Pressed { .. } | What::Report { .. }
    )
}

/// A press, a report of a deck, a beat of the sound or a preview. Each time is in ns, and each `at` is a time of the engine clock.
/// It has numbers and no names: a name can be the title of a song or a path.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Trace {
    Press {
        /// What it does: a term of the glossary.
        act: &'static str,
        /// The input that gave it. `None` for a press that the engine gives itself.
        from: Option<PartKind>,
        play: Option<Part>,
        /// How long the window had it before it arrived. `None` when the window did not tell it.
        ago: Option<u32>,
        #[serde(flatten)]
        way: Way,
    },
    Report {
        /// How far the course of the deck was from it.
        off: u64,
        #[serde(flatten)]
        way: Way,
    },
    /// An FX steps on the grid, so the frames of the way are the first ones with the next step.
    Beat {
        /// Until its block of sound came from the device.
        came: u32,
        /// Until the analysis found it in the block.
        found: u32,
        /// When the grid came to its next beat.
        step: u64,
        #[serde(flatten)]
        way: Way,
    },
    /// The first light of a topic that a client watches. The server makes it, and no record of the engine is in it.
    Preview {
        /// The client gave the topic.
        at: u64,
        /// The calculation of the light started.
        begun: u64,
        /// The light was ready.
        made: u64,
        /// The connection took it to send it.
        taken: u64,
    },
}

/// The way from the arrival to the outputs.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Way {
    /// When it arrived at the engine. For a beat, its time in the sound.
    pub at: u64,
    /// Until the engine took it.
    pub read: u32,
    /// The first engine frame that has it.
    pub frame: Option<Frame>,
    /// The outputs that took a frame with it, each with the time of the first one.
    pub outputs: Vec<Took>,
    /// The numbers of the outputs that did not.
    pub waits: Vec<u16>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Frame {
    pub at: u64,
    pub work: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Took {
    pub output: u16,
    pub at: u64,
}

/// The presses, the reports and the beats that wait for an output, the oldest first.
pub struct Traces {
    /// The outputs that are there, also while they are lost.
    outputs: BTreeSet<Part>,
    open: Vec<Open>,
    /// Of the press in the next record: the time from the window.
    ago: Option<u32>,
    /// Of the beat in the next record: the times until its block came and until it was found.
    detected: [u32; 2],
    /// The time of the last engine frame.
    frame: Option<u64>,
}

struct Open {
    what: Kind,
    at: u64,
    read: u32,
    /// Its engine frame, and the outputs that were there in this frame.
    frame: Option<(Frame, Taken)>,
}

enum Kind {
    Press {
        /// The presses of the engine up to this one.
        number: u32,
        act: &'static str,
        from: Option<PartKind>,
        play: Option<Part>,
        ago: Option<u32>,
    },
    Report {
        off: u64,
        /// The time of the last engine frame without it.
        after: u64,
    },
    Beat {
        detected: [u32; 2],
        step: u64,
        /// The time of the last engine frame before the step.
        after: u64,
    },
}

impl Traces {
    /// `outputs` are there at the first record.
    pub fn new(outputs: BTreeSet<Part>) -> Self {
        Self {
            outputs,
            open: Vec::new(),
            ago: None,
            detected: [0; 2],
            frame: None,
        }
    }

    /// Reads the next record, and gives the traces that wait for no output after it. After lost
    /// records nobody knows the way of a press, so each trace is told as it is.
    pub fn add(&mut self, record: &Record) -> Vec<Trace> {
        match record.what {
            What::Pressed { ago } => self.ago = Some(ago),
            What::Press {
                act,
                read,
                from,
                play,
            } => {
                let press = Kind::Press {
                    number: record.cause,
                    act: act.word(),
                    from,
                    play,
                    ago: self.ago.take(),
                };
                self.opens(press, record.at, read);
            }
            // Before the first engine frame nobody knows which frames of the outputs have it.
            What::Report { read, off } => {
                if let Some(after) = self.frame {
                    let off = u64::from(off) * 1000;
                    self.opens(Kind::Report { off, after }, record.at, read);
                }
            }
            What::Detected { came, found } => self.detected = [came, found],
            What::Heard { read, next } => {
                let detected = mem::take(&mut self.detected);
                if let Some(after) = self.frame {
                    let step = record.at + u64::from(read) + u64::from(next);
                    let beat = Kind::Beat {
                        detected,
                        step,
                        after,
                    };
                    self.opens(beat, record.at, read);
                }
            }
            What::Frame { work, .. } => {
                let at = record.at;
                for open in self.open.iter_mut().filter(|open| open.frame.is_none()) {
                    if let Kind::Beat { step, after, .. } = &mut open.what
                        && at < *step
                    {
                        *after = at;
                        continue;
                    }
                    let outputs = Taken::new(self.outputs.iter().copied().collect());
                    open.frame = Some((Frame { at, work }, outputs));
                }
                self.frame = Some(at);
            }
            What::Sent {
                output,
                outcome: Outcome::Accepted,
                late,
            } => {
                let due = record.at.saturating_sub(late.into());
                for open in &mut self.open {
                    if let Some((_, outputs)) = &mut open.frame
                        && open.what.is_in(record.cause, due)
                    {
                        outputs.take(Part::output(output), record.at);
                    }
                }
            }
            What::State { .. } => turn(&mut self.outputs, record.what),
            What::Lost { .. } => return self.end(),
            What::Sent { .. }
            | What::Took { .. }
            | What::AllFx { .. }
            | What::Came { .. }
            | What::Beat { .. }
            | What::Play { .. }
            | What::Control { .. }
            | What::Hold { .. }
            | What::Show { .. } => return Vec::new(),
        }
        let outputs = &self.outputs;
        let ready = self.open.extract_if(.., |open| {
            let waits = |(_, taken): &(Frame, Taken)| {
                taken.waits.iter().any(|output| outputs.contains(output))
            };
            open.frame.as_ref().is_some_and(|frame| !waits(frame))
        });
        let mut told: Vec<Trace> = ready.map(Open::told).collect();
        let more = self.open.len().saturating_sub(WAITING);
        told.extend(self.open.drain(..more).map(Open::told));
        told
    }

    /// Each trace that waits, as it is.
    pub fn end(&mut self) -> Vec<Trace> {
        self.ago = None;
        self.detected = [0; 2];
        self.open.drain(..).map(Open::told).collect()
    }

    fn opens(&mut self, what: Kind, at: u64, read: u32) {
        self.open.push(Open {
            what,
            at,
            read,
            frame: None,
        });
    }
}

impl Kind {
    /// Whether a frame of an output has it: the frame was due at `due`, and has the presses up to
    /// `cause`.
    const fn is_in(&self, cause: u32, due: u64) -> bool {
        match self {
            Self::Press { number, .. } => *number <= cause,
            Self::Report { after, .. } | Self::Beat { after, .. } => *after < due,
        }
    }
}

impl Open {
    fn told(self) -> Trace {
        let (frame, taken) = self.frame.unzip();
        let Taken { waits, took } = taken.unwrap_or_default();
        let way = Way {
            at: self.at,
            read: self.read,
            frame,
            outputs: (took.into_iter())
                .map(|(output, at)| Took {
                    output: output.number,
                    at,
                })
                .collect(),
            waits: waits.into_iter().map(|output| output.number).collect(),
        };
        match self.what {
            Kind::Press {
                act,
                from,
                play,
                ago,
                ..
            } => Trace::Press {
                act,
                from,
                play,
                ago,
                way,
            },
            Kind::Report { off, .. } => Trace::Report { off, way },
            Kind::Beat {
                detected: [came, found],
                step,
                ..
            } => Trace::Beat {
                came,
                found,
                step,
                way,
            },
        }
    }
}

/// `outputs` after `what`: an output is there from its first connection until the operator removes
/// it.
pub(crate) fn turn(outputs: &mut BTreeSet<Part>, what: What) {
    if let What::State { part, state } = what
        && part.kind == PartKind::Output
    {
        if state == Condition::Absent {
            outputs.remove(&part);
        } else {
            outputs.insert(part);
        }
    }
}
