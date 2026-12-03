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
        self.insert(self.len, value)
    }

    fn insert(&mut self, offset: usize, value: T) -> Result<(), T> {
        if self.len == N {
            return Err(value);
        }
        for i in (offset..self.len).rev() {
            let from = (self.head + i) % N;
            let to = (from + 1) % N;
            self.entries[to] = self.entries[from].take();
        }
        self.entries[(self.head + offset) % N] = Some(value);
        self.len += 1;
        Ok(())
    }

    fn iter(&self) -> impl Iterator<Item = &T> {
        (0..self.len).filter_map(|offset| self.entries[(self.head + offset) % N].as_ref())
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
            Self::Silent { through, .. } => through,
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

struct Silence {
    since: u64,
    published: Option<u64>,
}

struct Run {
    number: u64,
    threshold: u64,
    last_accepted: u64,
    last: u64,
    silence: Option<Silence>,
}

/// Four frame boxes, one start, one end, and five places for silence.
/// The lane has a single owner. Only publication frees a pending record.
pub struct OutputLane<F> {
    pending: Queue<OutputReport<F>, LANE_PLACES>,
    run: Option<Run>,
    frames: usize,
    silences: usize,
    delay: DelayReport,
}

impl<F> Default for OutputLane<F> {
    fn default() -> Self {
        Self {
            pending: Queue::default(),
            run: None,
            frames: 0,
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
            last: stamp,
            silence: None,
        });
        self.keep(OutputReport::Attached {
            stamp,
            run: number,
            stay,
        });
        true
    }

    fn keep(&mut self, report: OutputReport<F>) {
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
        if self.frames == FRAME_BOXES || self.silences == SILENCE_PLACES {
            self.delay.skipped_frames = self.delay.skipped_frames.saturating_add(1);
            return false;
        }
        let Taken {
            stamp,
            produced,
            accepted,
            result,
        } = take();
        assert!(run.last <= stamp);
        assert!(stamp <= produced);
        assert!(accepted.is_none_or(|write| (stamp..=produced).contains(&write)));
        run.last = stamp;
        let number = run.number;
        self.frames += 1;
        self.keep(OutputReport::Frame {
            stamp,
            produced,
            accepted,
            run: number,
            result,
        });
        true
    }

    /// Observe silence up to the time at which the adapter can rule out recovery.
    /// Keep the first stamp and update the same record while it waits. A tap born
    /// after that first stamp needs its own eleven periods.
    pub fn observe_silence(&mut self, stamp: u64) {
        self.advance_recovery(stamp);
        let Some(run) = &mut self.run else { return };
        assert!(run.last <= stamp);
        run.last = stamp;
        if stamp.saturating_sub(run.last_accepted) < run.threshold {
            return;
        }
        let silence = run.silence.get_or_insert(Silence {
            since: stamp,
            published: None,
        });
        let since = silence.since;
        let number = run.number;
        let eligible = since.max(stamp.saturating_sub(run.threshold));
        let report = OutputReport::Silent {
            run: number,
            since,
            through: stamp,
            eligible,
        };
        if let Some(pending) = self.pending.entries.iter_mut().flatten().find(
            |event| matches!(event, OutputReport::Silent { since: start, .. } if *start == since),
        ) {
            *pending = report;
        } else if silence.published.is_none_or(|last| eligible > last) {
            // If a write is still in progress, this evidence precedes its recovery.
            let offset = self
                .pending
                .iter()
                .position(|event| {
                    matches!(event, OutputReport::Frame { accepted: Some(write), .. } if *write > stamp)
                })
                .unwrap_or(self.pending.len());
            self.silences += 1;
            assert!(
                self.pending.insert(offset, report).is_ok(),
                "a reserved report must fit"
            );
        }
    }

    fn advance_recovery(&mut self, now: u64) {
        let Some(run) = &mut self.run else { return };
        let completed = self.pending.iter().filter_map(|event| match event {
            OutputReport::Frame { accepted, .. } => accepted.filter(|write| *write <= now),
            _ => None,
        });
        if let Some(write) = completed.max()
            && write > run.last_accepted
        {
            run.last_accepted = write;
            run.silence = None;
        }
    }

    /// Use the end place reserved at open. The next run waits for this end to publish.
    pub fn finish(&mut self, stamp: u64) {
        if let Some(run) = self.run.take() {
            assert!(run.last <= stamp);
            self.keep(OutputReport::Removed {
                stamp,
                run: run.number,
            });
        }
    }

    /// Retain the first record and each record after it if the queue is full.
    pub fn publish(&mut self, now: u64, mut put: impl FnMut(&OutputReport<F>) -> bool) {
        self.advance_recovery(now);
        while let Some(report) = self.pending.front() {
            if report.produced() > now || !put(report) {
                break;
            }
            match self.pending.pop() {
                Some(OutputReport::Frame { .. }) => self.frames -= 1,
                Some(OutputReport::Silent {
                    since, eligible, ..
                }) => {
                    self.silences -= 1;
                    if let Some(silence) = self.run.as_mut().and_then(|run| run.silence.as_mut())
                        && silence.since == since
                    {
                        silence.published = Some(eligible);
                    }
                }
                _ => {}
            }
        }
    }
}
