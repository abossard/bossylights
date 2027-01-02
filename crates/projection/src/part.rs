//! What the projection knows of one part: its values in the open reading, what is usual there,
//! and each rule that finds something.

use crate::rules::{Rule, code};
use alloc::boxed::Box;
use alloc::vec::Vec;
use core::time::Duration;
use engine_core::Property;
use engine_core::record::{Condition, Measure, Part};
use measure::Usual;

/// A finding ends when its readings without the fault count more than this.
const QUIET: u32 = 24;
/// What a reading without the fault counts: 6 of them end a finding.
const NORMAL: u32 = 4;
/// What a reading counts in which the part did not work.
const EMPTY: u32 = 1;

#[derive(Clone, Default)]
pub(crate) struct PartState {
    state: Condition,
    /// The worst state in this reading.
    worst: Condition,
    /// The state at the end of the last reading.
    settled: Condition,
    /// When its last data came, in ns, and the longest gap that ended in this reading, in ms.
    came: Option<u64>,
    gap: Option<f64>,
    /// The cue stacks that took a property of this light from each other since the first of these
    /// readings. A channel that shows no property has `None`.
    hands: Vec<(Option<Property>, Part)>,
    /// The other values of this reading.
    values: Vec<(Measure, f64)>,
    /// What is usual for each time that the engine measures here.
    usual: Vec<(Measure, Box<Usual>)>,
    runs: Vec<Run>,
    /// The newest value of each measure, and the newest reading with one.
    newest: Vec<(Measure, f64)>,
    worked: Option<u64>,
}

/// The readings in a row in which a rule finds something.
#[derive(Clone)]
struct Run {
    /// The place of the rule, and what it measures.
    rule: usize,
    measure: Measure,
    start: u64,
    /// The last reading with the fault.
    last: u64,
    count: u32,
    quiet: u32,
    worst: f64,
    usual: Option<f64>,
}

/// What a comparison with a rule changes.
pub(crate) enum Step {
    Same,
    Begins(Begins),
    Ends(End),
}

/// The rule at place `rule` has a finding since the reading `start`.
pub(crate) struct Begins {
    pub rule: usize,
    pub start: u64,
}

/// The finding of a rule ended. An open finding has the end that it would have now.
#[derive(Clone, Copy)]
pub(crate) struct End {
    pub rule: usize,
    pub last: u64,
    pub worst: Option<f64>,
    pub usual: Option<f64>,
}

impl Run {
    /// A finding begins with the reading that is number `rule.count` of the run.
    fn step(&self, rule: &Rule) -> Step {
        if self.count != rule.count {
            return Step::Same;
        }
        Step::Begins(Begins {
            rule: self.rule,
            start: self.start,
        })
    }

    fn end(&self) -> End {
        End {
            rule: self.rule,
            last: self.last,
            worst: self.usual.map(|_| self.worst),
            usual: self.usual,
        }
    }
}

impl PartState {
    pub(crate) fn turn(&mut self, state: Condition) {
        self.state = state;
        self.turn_for_now(state);
    }

    /// The state counts for this reading only.
    pub(crate) fn turn_for_now(&mut self, state: Condition) {
        self.worst = self.worst.max(state);
    }

    /// The state is not known.
    pub(crate) fn forget(&mut self) {
        self.state = Condition::Absent;
    }

    /// Whether it is there now, also while it is lost.
    pub(crate) fn is_there(&self) -> bool {
        self.state != Condition::Absent
    }

    /// Whether it was connected at the end of the last reading.
    pub(crate) fn connected(&self) -> bool {
        self.settled == Condition::Ok
    }

    /// Its state at the end of the last reading.
    pub(crate) fn condition(&self) -> Condition {
        self.settled
    }

    /// The newest value of `measure`.
    pub(crate) fn newest(&self, measure: Measure) -> Option<f64> {
        let mut newest = self.newest.iter();
        newest.find_map(|&(each, value)| (each == measure).then_some(value))
    }

    /// The values of the open reading.
    pub(crate) fn values(&self) -> &[(Measure, f64)] {
        &self.values
    }

    /// Whether it had a value in one of the last `readings` before `reading`.
    pub(crate) fn worked(&self, reading: u64, readings: u64) -> bool {
        self.worked.is_some_and(|last| last + readings >= reading)
    }

    /// Drops each finding, for new rules.
    pub(crate) fn forget_runs(&mut self) {
        self.runs.clear();
    }

    /// New data came at `at`, in ns.
    pub(crate) fn came(&mut self, at: u64) {
        if let Some(before) = self.came.replace(at) {
            let gap = milliseconds(at.saturating_sub(before));
            self.gap = Some(self.gap.map_or(gap, |longest| longest.max(gap)));
        }
    }

    /// Whether more data is to come, so that a reading with none counts.
    pub(crate) fn expects(&self) -> bool {
        self.came.is_some()
    }

    /// `properties` of a light go from the cue stack `from` to the cue stack `to`.
    pub(crate) fn changes_hands(&mut self, properties: &[Option<Property>], from: Part, to: Part) {
        self.put(Measure::Flips, 1.0);
        for each in (properties.iter()).flat_map(|&property| [(property, from), (property, to)]) {
            if !self.hands.contains(&each) {
                self.hands.push(each);
            }
        }
    }

    pub(crate) fn hands(&self) -> &[(Option<Property>, Part)] {
        &self.hands
    }

    /// The part has `value` in this reading: frames that did not go out and the load add up, and of the other
    /// measures the highest value counts.
    pub(crate) fn put(&mut self, measure: Measure, value: f64) {
        match self.values.iter_mut().find(|(each, _)| *each == measure) {
            None => self.values.push((measure, value)),
            Some((Measure::Missed | Measure::Flips | Measure::Load, sum)) => *sum += value,
            Some((_, most)) => *most = most.max(value),
        }
    }

    /// The value of this reading. `None` when the part did not work.
    fn value(&self, measure: Measure) -> Option<f64> {
        let value = || self.values.iter().find(|(each, _)| *each == measure);
        match measure {
            Measure::State => Some(code(self.worst)),
            Measure::Missed | Measure::Flips => Some(value().map_or(0.0, |(_, value)| *value)),
            Measure::Late
            | Measure::Load
            | Measure::Time
            | Measure::Gap
            | Measure::Jitter
            | Measure::Control => value().map(|(_, value)| *value),
        }
    }

    /// The reading ends at `end`, in ns. The gap that is open then counts, if it is the longest.
    pub(crate) fn close(&mut self, end: u64) {
        if let Some(came) = self.came {
            let open = milliseconds(end.saturating_sub(came));
            self.put(Measure::Gap, self.gap.map_or(open, |gap| gap.max(open)));
        }
    }

    /// Whether the lights of this output did not get a frame in this reading.
    pub(crate) fn holds_lights(&self) -> bool {
        self.worst == Condition::Lost || self.value(Measure::Missed) > Some(0.0)
    }

    pub(crate) fn has_run(&self) -> bool {
        !self.runs.is_empty()
    }

    /// The end of each finding, as it is now.
    pub(crate) fn ends(&self) -> impl Iterator<Item = End> {
        self.runs.iter().map(Run::end)
    }

    /// Compares the value of the reading `reading` with `rule`, at place `at`.
    /// `stays`: a finding that began is still there, also in a reading in which the rule finds nothing.
    pub(crate) fn compare(&mut self, at: usize, rule: &Rule, reading: u64, stays: bool) -> Step {
        let value = self.value(rule.measure);
        let place = self.runs.iter().position(|run| run.rule == at);
        let Some((place, run)) = place.and_then(|at| Some((at, self.runs.get_mut(at)?))) else {
            return self.start(at, rule, reading, value);
        };
        if let Some(value) = value.filter(|&value| rule.finds(value, run.usual)) {
            run.last = reading;
            run.count = run.count.saturating_add(1);
            run.quiet = 0;
            run.worst = rule.worse(run.worst, value);
            return run.step(rule);
        }
        if stays && run.count >= rule.count {
            (run.last, run.quiet) = (reading, 0);
            return Step::Same;
        }
        run.quiet += if value.is_some() { NORMAL } else { EMPTY };
        if run.quiet <= QUIET {
            return Step::Same;
        }
        let run = self.runs.swap_remove(place);
        if run.count < rule.count {
            return Step::Same;
        }
        Step::Ends(run.end())
    }

    /// Starts a run when `rule` finds something in `value` of the reading `reading`.
    fn start(&mut self, at: usize, rule: &Rule, reading: u64, value: Option<f64>) -> Step {
        let usual = rule.relative.then(|| self.middle(rule.measure));
        // A rule that compares with the usual value waits until there is one.
        let Some(value) = value.filter(|_| usual != Some(None)) else {
            return Step::Same;
        };
        let usual = usual.flatten();
        if !rule.finds(value, usual) {
            return Step::Same;
        }
        let run = Run {
            rule: at,
            measure: rule.measure,
            start: reading,
            last: reading,
            count: 1,
            quiet: 0,
            worst: value,
            usual,
        };
        let step = run.step(rule);
        self.runs.push(run);
        step
    }

    /// The reading ends. The next one starts with the state and with no value. What is usual
    /// stays as it was while a rule that compares with it finds something, so a long fault does
    /// not become usual.
    pub(crate) fn next_reading(&mut self, reading: u64) {
        // Only a gap that ended says how long a gap is.
        let ended = self.gap.take();
        if !self.values.is_empty() {
            self.worked = Some(reading);
        }
        for (measure, value) in core::mem::take(&mut self.values) {
            match self.newest.iter_mut().find(|(each, _)| *each == measure) {
                Some((_, newest)) => *newest = value,
                None => self.newest.push((measure, value)),
            }
            let time = match measure {
                Measure::Late | Measure::Load | Measure::Time | Measure::Jitter => Some(value),
                Measure::Gap => ended,
                Measure::Missed | Measure::Flips | Measure::Control | Measure::State => None,
            };
            let found = |run: &Run| run.measure == measure && run.usual.is_some();
            if let Some(time) = time.filter(|_| !self.runs.iter().any(found)) {
                self.count(measure, Duration::from_secs_f64(time / 1e3));
            }
        }
        if !self.runs.iter().any(|run| run.measure == Measure::Flips) {
            self.hands.clear();
        }
        if self.state == Condition::Again {
            self.state = Condition::Ok;
        }
        self.worst = self.state;
        self.settled = self.state;
    }

    /// What is usual for `measure`, in ms.
    pub(crate) fn middle(&self, measure: Measure) -> Option<f64> {
        let (_, usual) = self.usual.iter().find(|(each, _)| *each == measure)?;
        Some(usual.middle()?.as_secs_f64() * 1e3)
    }

    fn count(&mut self, measure: Measure, time: Duration) {
        match self.usual.iter_mut().find(|(each, _)| *each == measure) {
            Some((_, usual)) => usual.count(time),
            None => {
                let mut usual = Box::new(Usual::NONE);
                usual.count(time);
                self.usual.push((measure, usual));
            }
        }
    }
}

/// A time in ns, in ms.
pub(crate) fn milliseconds(nanos: u64) -> f64 {
    nanos as f64 / 1e6
}
