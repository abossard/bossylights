//! The bounded producer for one output and the queue that the cutoff reads (K4).

pub const FRAME_BOXES: usize = 4;
const SILENCE_PLACES: usize = 1 + FRAME_BOXES;
const LANE_PLACES: usize = FRAME_BOXES + SILENCE_PLACES + 2;

#[derive(Clone)]
pub(crate) struct Queue<T, const N: usize> {
    entries: [Option<T>; N],
    head: usize,
    len: usize,
}

impl<T, const N: usize> Default for Queue<T, N> {
    fn default() -> Self {
        Self {
            entries: std::array::from_fn(|_| None),
            head: 0,
            len: 0,
        }
    }
}

impl<T, const N: usize> Queue<T, N> {
    pub(crate) fn len(&self) -> usize {
        self.len
    }

    pub(crate) fn front(&self) -> Option<&T> {
        self.entries[self.head].as_ref()
    }

    pub(crate) fn push(&mut self, value: T) -> Result<(), T> {
        if self.len == N {
            return Err(value);
        }
        self.entries[(self.head + self.len) % N] = Some(value);
        self.len += 1;
        Ok(())
    }

    pub(crate) fn iter(&self) -> impl Iterator<Item = &T> {
        (0..self.len).filter_map(|i| self.entries[(self.head + i) % N].as_ref())
    }

    fn at(&mut self, offset: usize) -> &mut Option<T> {
        &mut self.entries[(self.head + offset) % N]
    }

    fn close_gap(&mut self, offset: usize) {
        for i in offset + 1..self.len {
            *self.at(i - 1) = self.at(i).take();
        }
        self.len -= 1;
    }

    pub(crate) fn pop(&mut self) -> Option<T> {
        let entry = self.entries[self.head].take()?;
        self.head = (self.head + 1) % N;
        self.len -= 1;
        Some(entry)
    }
}

/// A report from one lane. `F` is the result of a frame that `take` got.
#[derive(Debug, PartialEq, Eq)]
pub enum OutputReport<F> {
    Attached {
        stamp: u64,
        run: u64,
        stay: u64,
    },
    Frame {
        stamp: u64,
        produced: u64,
        accepted: Option<u64>,
        run: u64,
        result: F,
    },
    Silent {
        run: u64,
        since: u64,
        through: u64,
        eligible: u64,
        produced: u64,
    },
    Removed {
        stamp: u64,
        run: u64,
    },
}

impl<F> OutputReport<F> {
    /// The original event stamp, including the first observation of silence.
    pub fn stamp(&self) -> u64 {
        match *self {
            Self::Silent { since, .. } => since,
            Self::Attached { stamp, .. }
            | Self::Frame { stamp, .. }
            | Self::Removed { stamp, .. } => stamp,
        }
    }

    /// The first time the producer has this result or control evidence.
    pub fn produced(&self) -> u64 {
        match *self {
            Self::Frame { produced, .. } => produced,
            Self::Silent { produced, .. } => produced,
            _ => self.stamp(),
        }
    }
}

/// The final result of a frame admitted to `take`.
pub struct Taken<F> {
    /// The original event stamp at handoff.
    pub stamp: u64,
    /// When the adapter knows the result, including a failed write.
    pub produced: u64,
    /// The device write time if the frame was accepted.
    pub accepted: Option<u64>,
    pub result: F,
}

/// Cumulative counts for one output.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct DelayReport {
    pub skipped_frames: u64,
}

/// Read cumulative counts directly from the prepared producers, in output order.
/// The report reader, not the output thread, owns this snapshot.
pub fn delay_reports<F>(outputs: &[OutputLane<F>]) -> Vec<DelayReport> {
    outputs.iter().map(OutputLane::delay_report).collect()
}

enum Pending<F> {
    Ready(OutputReport<F>),
    Write(u64, Taken<F>),
    // Consecutive observations after the same unresolved write use one place.
    Observation { first: u64, through: u64 },
}

struct Silence {
    since: u64,
    eligible: u64,
}

struct Run {
    number: u64,
    threshold: u64,
    last_accepted: u64,
    confirmed_at: u64,
    last: u64,
    silence: Option<Silence>,
}

/// Four frame boxes, one start, one end, and five places for silence.
/// The lane has a single owner. Only publication frees a pending record.
pub struct OutputLane<F> {
    pending: Queue<Pending<F>, LANE_PLACES>,
    run: Option<Run>,
    frames: usize,
    closing: bool,
    silences: usize,
    delay: DelayReport,
}

impl<F> Default for OutputLane<F> {
    fn default() -> Self {
        Self {
            pending: Queue::default(),
            run: None,
            frames: 0,
            closing: false,
            silences: 0,
            delay: DelayReport::default(),
        }
    }
}

impl<F> OutputLane<F> {
    pub fn is_idle(&self) -> bool {
        self.run.is_none() && self.pending_count() == 0
    }

    pub fn pending_count(&self) -> usize {
        self.pending.len()
    }

    pub fn delay_report(&self) -> DelayReport {
        self.delay
    }

    /// Admit a run only when its start, first silence, and end have places.
    pub fn open(&mut self, stamp: u64, number: u64, stay: u64, period: u64) -> bool {
        let Some(threshold) = period.checked_mul(11) else {
            return false;
        };
        if !self.is_idle() || threshold == 0 {
            return false;
        }
        self.run = Some(Run {
            number,
            threshold,
            last_accepted: stamp,
            confirmed_at: stamp,
            last: stamp,
            silence: None,
        });
        self.keep(Pending::Ready(OutputReport::Attached {
            stamp,
            run: number,
            stay,
        }));
        true
    }

    fn keep(&mut self, report: Pending<F>) {
        assert!(
            self.pending.push(report).is_ok(),
            "a reserved report must fit"
        );
    }

    /// Reserve both a frame box and any place needed after recovery before calling `take`.
    pub fn offer_frame(&mut self, take: impl FnOnce() -> Taken<F>) -> bool {
        let Some(run) = &mut self.run else {
            return false;
        };
        if self.closing {
            return false;
        }
        if self.frames == FRAME_BOXES || self.silences == SILENCE_PLACES {
            self.delay.skipped_frames = self.delay.skipped_frames.saturating_add(1);
            return false;
        }
        let frame = take();
        assert!(run.last <= frame.stamp && frame.stamp <= frame.produced);
        assert!(
            frame
                .accepted
                .is_none_or(|t| (frame.stamp..=frame.produced).contains(&t))
        );
        run.last = frame.stamp;
        let number = run.number;
        self.frames += 1;
        self.keep(Pending::Write(number, frame));
        true
    }

    pub fn observe_silence(&mut self, stamp: u64) {
        if self.closing {
            return;
        }
        self.resolve(stamp);
        let Some(run) = &mut self.run else { return };
        assert!(run.last <= stamp);
        run.last = stamp;
        if stamp - run.last_accepted < run.threshold {
            return;
        }
        if let Some(last) = self.pending.len().checked_sub(1) {
            match self.pending.at(last) {
                Some(Pending::Observation { through, .. }) => {
                    *through = stamp;
                    return;
                }
                Some(Pending::Ready(OutputReport::Silent {
                    through,
                    eligible,
                    produced,
                    since,
                    ..
                })) => {
                    *through = stamp;
                    *produced = stamp.max(run.confirmed_at);
                    *eligible = (*since).max(stamp - run.threshold);
                    run.silence = Some(Silence {
                        since: *since,
                        eligible: *eligible,
                    });
                    return;
                }
                _ => (),
            }
        }
        self.silences += 1;
        self.keep(Pending::Observation {
            first: stamp,
            through: stamp,
        });
        self.resolve(stamp);
    }

    // Resolve in event order, also when publication is blocked. Never inspect
    // the result of a frame before the producer knows it. An observation behind
    // a successful write can prove silence only in the new interval.
    fn resolve(&mut self, now: u64) {
        let Some(run) = &mut self.run else { return };
        let mut i = 0;
        while i < self.pending.len() {
            match self.pending.at(i) {
                Some(Pending::Write(_, f)) if f.produced > now => break,
                Some(Pending::Ready(_)) => {
                    i += 1;
                    continue;
                }
                _ => (),
            }
            let report = match self.pending.at(i).take().expect("occupied place") {
                Pending::Write(number, frame) => {
                    run.confirmed_at = run.confirmed_at.max(frame.produced);
                    if let Some(t) = frame.accepted {
                        run.last_accepted = run.last_accepted.max(t);
                        run.silence = None;
                    }
                    Some(OutputReport::Frame {
                        stamp: frame.stamp,
                        produced: frame.produced,
                        accepted: frame.accepted,
                        run: number,
                        result: frame.result,
                    })
                }
                Pending::Observation { first, through } => {
                    let mut report = None;
                    if through.saturating_sub(run.last_accepted) >= run.threshold {
                        let since = run.silence.as_ref().map_or_else(
                            || {
                                if first.saturating_sub(run.last_accepted) >= run.threshold {
                                    first
                                } else {
                                    through
                                }
                            },
                            |s| s.since,
                        );
                        let eligible = since.max(through - run.threshold);
                        if run.silence.as_ref().is_none_or(|s| s.eligible < eligible) {
                            run.silence = Some(Silence { since, eligible });
                            report = Some(OutputReport::Silent {
                                run: run.number,
                                since,
                                through,
                                eligible,
                                produced: through.max(run.confirmed_at),
                            });
                        }
                    }
                    if report.is_none() {
                        self.silences -= 1;
                    }
                    report
                }
                Pending::Ready(_) => unreachable!(),
            };
            if let Some(report) = report {
                *self.pending.at(i) = Some(Pending::Ready(report));
                i += 1;
            } else {
                self.pending.close_gap(i);
            }
        }
    }

    /// Use the end place reserved at open. The next run waits for this end to publish.
    pub fn finish(&mut self, stamp: u64) {
        if self.closing {
            return;
        }
        if let Some(run) = &self.run {
            assert!(run.last <= stamp);
            self.closing = true;
            self.keep(Pending::Ready(OutputReport::Removed {
                stamp,
                run: run.number,
            }));
        }
    }

    pub fn publish(&mut self, now: u64, mut put: impl FnMut(&OutputReport<F>) -> bool) {
        self.resolve(now);
        while let Some(Pending::Ready(report)) = self.pending.front() {
            if report.produced() > now || !put(report) {
                break;
            }
            match self.pending.pop() {
                Some(Pending::Ready(OutputReport::Frame { .. })) => self.frames -= 1,
                Some(Pending::Ready(OutputReport::Silent { .. })) => self.silences -= 1,
                Some(Pending::Ready(OutputReport::Removed { .. })) => {
                    self.closing = false;
                    self.run = None;
                }
                _ => (),
            }
        }
    }
}
