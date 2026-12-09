//! The reader turns cumulative engine snapshots into health rows and a bounded event log.
//! Only the view travels with a picture. The sampling history stays with this reader.

use engine::Readings;
use engine_core::health::{HealthSample, Timed, Tracker, WINDOW_DURATION};
use engine_core::{MAX_OUTPUTS, OutputKind, OutputNumber, Status};
use std::ops::RangeInclusive;
use std::time::Duration;
use wire::{Health, OutputHealth, OutputHealthEvent, OutputHealthState, OutputRow};

const EVENTS: usize = 64;

pub(super) struct Reader {
    outputs: Box<[(OutputNumber, Tracker)]>,
    sample: Box<HealthSample>,
    events_at_read: Vec<OutputHealthEvent>,
    view: View,
}

impl Reader {
    /// Its views count what each open device read about itself (`readings`).
    pub(super) fn new(readings: Readings) -> Self {
        let outputs = (1..)
            .take(MAX_OUTPUTS)
            .filter_map(|n| OutputNumber::try_from(n).ok())
            .map(|number| (number, Tracker::new()))
            .collect();
        Self {
            outputs,
            sample: Box::new(HealthSample::new(Duration::ZERO, 0, Status::NotFound)),
            events_at_read: Vec::with_capacity(3 * MAX_OUTPUTS),
            view: View {
                readings,
                ..View::default()
            },
        }
    }

    pub(super) fn publish(&self) -> View {
        self.view.clone()
    }

    /// Read the cumulative samples for all attached outputs from one snapshot.
    pub(super) fn observe(
        &mut self,
        mut read: impl FnMut(OutputNumber, &mut HealthSample) -> bool,
    ) {
        let view = &mut self.view;
        let previous_end = view.end();
        let mut count = 0;
        let mut changed = false;
        for (output, tracker) in &mut self.outputs {
            let present = read(*output, &mut self.sample);
            let observed = tracker.observe(present.then_some(&self.sample));
            let entry = |timed: Timed| OutputHealthEvent {
                output: *output,
                generation: timed.generation,
                at_ms: u64::try_from(timed.at.as_millis()).unwrap_or(u64::MAX),
                event: timed.event.into(),
            };
            if let Some(crossed) = observed.crossed {
                view.log.record(entry(crossed));
            }
            self.events_at_read
                .extend(observed.at_read.into_iter().flatten().map(entry));
            let row = observed.row.and_then(|row| {
                Some(OutputHealth {
                    output: *output,
                    generation: row.generation,
                    status: row.status,
                    state: OutputHealthState::of(row.state)?,
                    measurement: row.measurement.into(),
                })
            });
            if let Some(row) = row {
                let rows = view.rows.get_or_insert([row; MAX_OUTPUTS]);
                changed |= count >= view.count || rows[count] != row;
                rows[count] = row;
                count += 1;
            }
        }
        // Every output in a snapshot shares its read time. The crossed grid
        // endpoint comes first. Events at the read keep their original order.
        for event in self.events_at_read.drain(..) {
            view.log.record(event);
        }
        if changed || count != view.count || view.end() != previous_end {
            view.revision += 1;
        }
        view.count = count;
    }
}

/// Health as the API sends it.
pub(super) fn health(rows: &[OutputRow]) -> Health<'_> {
    Health {
        window_ms: WINDOW_DURATION.as_millis() as u16,
        outputs: rows,
    }
}

/// The compact rows and event log fit inline, so publishing them with a frame only copies.
#[derive(Clone, Default)]
pub(super) struct View {
    rows: Option<[OutputHealth; MAX_OUTPUTS]>,
    count: usize,
    revision: u64,
    log: Log,
    /// What each open device read about itself: read when the rows are sent.
    readings: Readings,
}

impl View {
    /// What the engine measured, a row for each attached output.
    pub(super) fn measured(&self) -> &[OutputHealth] {
        self.rows.as_ref().map_or(&[], |rows| &rows[..self.count])
    }

    /// The rows as the API sends them: each with what follows its output's handoff, for
    /// the output's kind over its patched channels (`output`), with what its device read.
    pub(super) fn rows(
        &self,
        output: impl Fn(OutputNumber) -> (Option<OutputKind>, Option<RangeInclusive<u32>>),
    ) -> Vec<OutputRow> {
        self.measured()
            .iter()
            .map(|&health| {
                let (kind, patched) = output(health.output);
                OutputRow {
                    health,
                    after_handoff: self.readings.after_handoff(kind, patched),
                }
            })
            .collect()
    }

    pub(super) fn revision(&self) -> u64 {
        self.revision
    }

    pub(super) fn end(&self) -> u64 {
        self.log.next
    }

    /// Return the events after the socket's last delivery and how many have expired.
    pub(super) fn events_since(&self, cursor: u64) -> (Vec<OutputHealthEvent>, u32) {
        let first = self.log.next.saturating_sub(EVENTS as u64);
        let missed = u32::try_from(first.saturating_sub(cursor)).unwrap_or(u32::MAX);
        let events = self.log.ring.as_ref().map_or_else(Vec::new, |ring| {
            (first.max(cursor)..self.log.next)
                .map(|sequence| ring[sequence as usize % EVENTS])
                .collect()
        });
        (events, missed)
    }
}

#[derive(Clone, Default)]
struct Log {
    /// Sequence n lives at n % EVENTS until n + EVENTS overwrites it.
    ring: Option<[OutputHealthEvent; EVENTS]>,
    next: u64,
}

impl Log {
    fn record(&mut self, entry: OutputHealthEvent) {
        let ring = self.ring.get_or_insert([entry; EVENTS]);
        ring[self.next as usize % EVENTS] = entry;
        self.next += 1;
    }
}
