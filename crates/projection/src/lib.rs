//! The projection of the view Engine (ENGINE-PROJECTION): records, rules and the graph of the
//! show give findings, and findings give incidents, each with its cause and what it reaches.
//!
//! ```text
//! records --> readings of 0.1 s --> rules --> findings --> incidents, by the graph --> Answer
//! ```
//!
//! The same records and rules give the same incidents, however often somebody asks. The work
//! follows the number of records: only a part that worked in a reading, or that has a finding, is
//! compared with the rules. The size of the show does not count.
//!
//! `check` has the checks of Doctor, with the same rules (DOCTOR).
//!
//! The answer also has the picture of the parts, the way of the last presses and, for a picked
//! part, its values.

#![cfg_attr(not(any(test, feature = "ts")), no_std)] // tests and the TypeScript types may use std
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

extern crate alloc;

pub mod check;
mod control;
mod graph;
mod incident;
mod part;
mod press;
mod rules;
mod second;
mod shown;
mod trace;

pub use graph::{CueStack, Fixture, Graph, Output, Show};
pub use press::{Press, Sent};
pub use rules::{DEFAULT_RULES, RuleError, Rules, View};
pub use shown::{Holders, Line, PartNow, Readings};
pub use trace::{Frame, Took, Trace, Traces, Way, is_only_traced};

use alloc::collections::{BTreeMap, BTreeSet};
use alloc::sync::Arc;
use alloc::{vec, vec::Vec};
use control::Control;
use core::time::Duration;
use engine_core::Outcome;
use engine_core::record::{Condition, Group, Measure, Need, Part, PartKind, Record, What};
use incident::{Incidents, Named};
use part::{PartState, milliseconds as in_ms};
use press::{Presses, Taken, Waiting};
use second::InSecond;
use serde::{Deserialize, Serialize};
use shown::Watched;

/// One reading, in ns.
const READING: u64 = 100_000_000;

/// The desk reads the sound in blocks of 1/60 s and gives a beat at the end of its block, so it
/// knows the time of a beat to half a block, in ms.
const HALF_BLOCK: f64 = 1000.0 / 60.0 / 2.0;

const FRAME: Part = Part::only(PartKind::Frame);
const TEMPO: Part = Part::only(PartKind::Tempo);
const PROGRAMMER: Part = Part::only(PartKind::Programmer);

/// `reading` as a time: in ms since the engine started.
const fn milliseconds(reading: u64) -> u64 {
    reading * (READING / 1_000_000)
}

/// What somebody asks. The default asks for all.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Question {
    /// The `as_of` of the answer before: the incidents that did not change after it stay out.
    #[cfg_attr(feature = "ts", ts(optional, type = "number"))]
    pub since: Option<u64>,
    /// The `as_of` of an answer from before: the engine gives the answer of that time.
    #[cfg_attr(feature = "ts", ts(optional, type = "number"))]
    pub at: Option<u64>,
    /// A picked part: the answer has its values of the last 2 minutes.
    #[cfg_attr(feature = "ts", ts(optional, inline))]
    pub part: Option<Part>,
    /// Whether the answer has the text of the rules.
    pub text: bool,
}

/// The projection of one time. Each time is in ms since the engine started.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Answer {
    /// All that happened before this time is in the answer.
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub as_of: u64,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub read: Read,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub errors: Vec<RuleError>,
    /// The name of each rule that counts.
    #[cfg_attr(feature = "ts", ts(type = "Array<string>"))]
    pub rules: Vec<Arc<str>>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub views: Vec<View>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub needs: Vec<NeedOfShow>,
    /// The number of each incident of the last 10 minutes, in the order of their starts.
    pub ids: Vec<u32>,
    /// The incidents that changed since the time of the question, in the same order.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub incidents: Vec<Incident>,
    /// The parts that the picture shows.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub parts: Vec<PartNow>,
    /// The lines between them. `None` while they are as at the time of the question before.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub lines: Option<Vec<Line>>,
    /// The cue stacks that do not show.
    pub hidden: usize,
    /// The frames that the device of each output took in the last second before `as_of`.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub sent: Vec<FramesSent>,
    /// The commands of the operator in the last second before `as_of`: the presses, the moves of a
    /// fader and the edits that the engine plays.
    pub commands: u32,
    /// The last presses, the newest first.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub presses: Vec<Press>,
    /// The values of the picked part.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub readings: Vec<Readings>,
}

/// What an output sent in 1 second, and not the rate that is set.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct FramesSent {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub part: Part,
    pub frames: u32,
}

/// What the projection did since the last question.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Read {
    pub records: usize,
    /// How often it compared a part with a rule.
    pub steps: usize,
}

/// A part that the show plays with.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct NeedOfShow {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub part: Part,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub need: Need,
    pub connected: bool,
}

/// How far an incident goes.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Reaches {
    Desk,
    Show,
    Light,
}

/// One cause and all that came from it.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Incident {
    pub id: u32,
    /// 2 cue stacks or more take the same light from each other.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub cause: Vec<Part>,
    /// The lights that the programmer holds, when it is the cause.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub held: Vec<Part>,
    /// What the rule says of the cause.
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub says: Arc<str>,
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub start: u64,
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub end: u64,
    /// It has a finding now.
    pub open: bool,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub reaches: Reaches,
    /// In the order of their starts.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub findings: Vec<Finding>,
}

/// A part that is not as usual.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Finding {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub part: Part,
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub rule: Arc<str>,
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub says: Arc<str>,
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub start: u64,
    /// The end of the last reading with the fault.
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub end: u64,
    /// The worst value, and the usual value from before the finding, in ms. `None` for a rule
    /// that compares with no usual value.
    pub worst: Option<f64>,
    pub usual: Option<f64>,
}

/// What the normal work gave.
pub struct Worked {
    /// Of each of the last presses, each output that took it, and the time from the press to this
    /// in ms.
    pub presses: Vec<Vec<(Part, f64)>>,
    /// The findings since the start of the engine.
    findings: incident::Counts,
    /// The name of each rule that finds them.
    rules: BTreeSet<Arc<str>>,
}

impl Worked {
    /// How many times `rule` found a fault of `part`. `None` when the operator's own rules do not
    /// have it: then nobody looked.
    pub fn found(&self, rule: &str, part: Part) -> Option<u32> {
        let rule = self.rules.get(rule)?;
        let count = self.findings.get(&(Arc::clone(rule), part));
        Some(count.copied().unwrap_or(0))
    }
}

/// Reads the records in the order that the engine wrote them, and answers questions.
#[derive(Clone)]
pub struct Projection {
    rules: Arc<Rules>,
    graph: Arc<Graph>,
    /// The graph that counts from the end of the open reading on.
    coming: Option<Arc<Graph>>,
    /// The records that wait for an engine frame of their reading or of a later one.
    waiting: Vec<Record>,
    /// The reading that is open: an engine frame of a later one ends it.
    reading: Option<u64>,
    /// Each part that worked.
    parts: BTreeMap<Part, Arc<PartState>>,
    /// The parts that the rules look at when the reading ends.
    busy: BTreeSet<Part>,
    control: Control,
    incidents: Incidents,
    read: Read,
    presses: Presses,
    /// The frames that the device of each output took.
    sent: BTreeMap<Part, InSecond>,
    /// The presses.
    pressed: InSecond,
    watched: Option<Watched>,
    /// The lines of the picture, and the `as_of` of the answer that first had them.
    lines: (Arc<Vec<Line>>, u64),
    /// The `as_of` at the last change of the rules: a question since before it gets all.
    revised: u64,
}

impl Projection {
    pub fn new(rules: Rules, graph: Arc<Graph>) -> Self {
        Self {
            rules: Arc::new(rules),
            graph,
            coming: None,
            waiting: Vec::new(),
            reading: None,
            parts: BTreeMap::new(),
            busy: BTreeSet::new(),
            control: Control::default(),
            incidents: Incidents::default(),
            read: Read::default(),
            presses: Presses::default(),
            sent: BTreeMap::new(),
            pressed: InSecond::default(),
            watched: None,
            lines: (Arc::default(), 0),
            revised: 0,
        }
    }

    /// The same state, with nothing read. It costs little: the two share each part and each incident
    /// until one of them changes it.
    pub fn copy(&self) -> Self {
        Self {
            read: Read::default(),
            watched: None,
            ..self.clone()
        }
    }

    /// The same state with `rules` and with no finding, to read the records after it again, up to
    /// the time `until`: a question since before this time gets all.
    pub fn refold(&self, rules: Rules, until: u64) -> Self {
        let mut projection = self.copy();
        projection.revised = until;
        projection.rules = Arc::new(rules);
        for state in projection.parts.values_mut() {
            Arc::make_mut(state).forget_runs();
        }
        projection.incidents.clear();
        projection.busy = projection.parts.keys().copied().collect();
        projection
    }

    /// The part whose values the answers have.
    pub fn watched(&self) -> Option<Part> {
        self.watched.as_ref().map(|watched| watched.part)
    }

    /// Keeps the values of `part` from the next reading on, instead of those of the part before.
    pub fn watch(&mut self, part: Option<Part>) {
        self.watched = part.map(Watched::new);
    }

    /// Takes the values that `from` kept of its part. What `from` read counts here too.
    pub fn watch_as(&mut self, from: Self) {
        self.watched = from.watched;
        self.read.records += from.read.records;
        self.read.steps += from.read.steps;
    }

    /// The records from now on are of the show of `graph`. It counts from the end of the open
    /// reading on, so an answer does not depend on when in a reading somebody asks.
    pub fn show(&mut self, graph: Arc<Graph>) {
        if self.reading.is_none() {
            self.graph = graph;
        } else {
            self.coming = Some(graph);
        }
    }

    /// Reads `records`. The engine wrote them in this order, so the end of `records` can be at
    /// each place: a record waits for the engine frame that ends its wake, or for the first one
    /// after it.
    pub fn add(&mut self, records: &[Record]) {
        self.read.records += records.len();
        for record in records {
            let What::Frame { late, work, rest } = record.what else {
                self.waiting.push(*record);
                continue;
            };
            self.turn_to((record.at, work));
            // The time of each play, of all FX and of the Playhead has its own record.
            let all = work.saturating_add(rest);
            let own = (self.waiting.iter()).fold(all, |own, record| match record.what {
                What::AllFx { ns } => own.saturating_sub(ns),
                What::Took { part, ns }
                    if part.kind != PartKind::Fx && part.kind.row().group != Group::Input =>
                {
                    own.saturating_sub(ns)
                }
                What::Frame { .. }
                | What::Sent { .. }
                | What::Took { .. }
                | What::Came { .. }
                | What::Beat { .. }
                | What::Detected { .. }
                | What::Heard { .. }
                | What::Press { .. }
                | What::Pressed { .. }
                | What::Report { .. }
                | What::State { .. }
                | What::Play { .. }
                | What::Control { .. }
                | What::Hold { .. }
                | What::Show { .. }
                | What::Lost { .. } => own,
            });
            self.fold(record.at / READING, (record.at, work));
            self.part(Part::ENGINE).put(Measure::Late, time(late));
            let load = 100.0 * time(all) / in_ms(READING);
            self.part(FRAME).put(Measure::Load, load);
            self.part(FRAME).put(Measure::Time, time(own));
        }
    }

    /// Everything before this time is in the answer, in ms since the engine started.
    pub fn as_of(&self) -> u64 {
        milliseconds(self.reading.unwrap_or(0))
    }

    /// The outputs that were connected, and that the operator did not remove, at the last record.
    pub fn outputs(&self) -> BTreeSet<Part> {
        let there = |(&part, state): (&Part, &Arc<PartState>)| state.is_there().then_some(part);
        let mut outputs: BTreeSet<Part> = (self.parts.iter().filter_map(there))
            .filter(|part| part.kind == PartKind::Output)
            .collect();
        for record in &self.waiting {
            trace::turn(&mut outputs, record.what);
        }
        outputs
    }

    /// Whether the reading with the time `at`, in ms, is still to come.
    pub fn is_before(&self, at: u64) -> bool {
        self.as_of() + milliseconds(1) <= at
    }

    /// What Doctor reads of the normal work (`check.rs`).
    pub fn worked(&self) -> Worked {
        Worked {
            presses: self.presses.ways(),
            findings: self.incidents.counts().clone(),
            rules: (self.rules.rules.iter())
                .map(|rule| Arc::clone(&rule.name))
                .collect(),
        }
    }

    /// The incidents up to the last full reading. `read` counts from the last answer on.
    pub fn answer(&mut self, question: &Question) -> Answer {
        let now = self.reading.unwrap_or(0);
        let since = question.since.filter(|&since| since > self.revised);
        let since = since.unwrap_or(0);
        let (ids, incidents) = self.incidents.told(now, since, &self.rules, &self.parts);
        let open = self.incidents.open();
        let pressed = self.presses.last_play();
        let picture = shown::shown(
            &self.graph,
            &self.parts,
            &self.control,
            (&open, pressed),
            now,
        );
        if *self.lines.0 != picture.lines {
            self.lines = (Arc::new(picture.lines), self.as_of());
        }
        let watched = self.watched.as_ref();
        let watched = watched.filter(|watched| question.part == Some(watched.part));
        let readings = watched.map(|watched| {
            let state = self.parts.get(&watched.part).map(Arc::as_ref);
            watched.told(state, now)
        });
        let needs = self.graph.needs().into_iter();
        let connected = |part| self.parts.get(&part).is_some_and(|state| state.connected());
        Answer {
            as_of: self.as_of(),
            read: core::mem::take(&mut self.read),
            errors: self.rules.errors.clone(),
            rules: (self.rules.rules.iter())
                .map(|rule| Arc::clone(&rule.name))
                .collect(),
            views: self.rules.views.clone(),
            needs: needs
                .map(|(part, need)| NeedOfShow {
                    part,
                    need,
                    connected: connected(part),
                })
                .collect(),
            ids,
            incidents,
            parts: picture.parts,
            lines: (since <= self.lines.1).then(|| self.lines.0.to_vec()),
            hidden: picture.hidden,
            sent: (self.sent.iter())
                .map(|(&part, frames)| FramesSent {
                    part,
                    frames: frames.before(now),
                })
                .collect(),
            commands: self.pressed.before(now),
            presses: self.presses.told(|output| {
                let state = self.parts.get(&output);
                state.is_none_or(|state| {
                    matches!(state.condition(), Condition::Absent | Condition::Lost)
                })
            }),
            readings: readings.unwrap_or_default(),
        }
    }

    /// Folds each record that waits and that is not of a later reading than `reading`. `frame` is
    /// the time and the work of the engine frame that comes after them.
    fn fold(&mut self, reading: u64, frame: (u64, u32)) {
        let mut waiting = core::mem::take(&mut self.waiting);
        waiting.retain(|record| {
            let later = record.at / READING > reading;
            if !later {
                self.fold_one(record, frame);
            }
            later
        });
        self.waiting = waiting;
    }

    fn fold_one(&mut self, record: &Record, frame: (u64, u32)) {
        match record.what {
            What::Frame { .. } | What::Show { .. } | What::AllFx { .. } => {}
            What::Sent {
                output,
                outcome,
                late,
            } => {
                let period = self
                    .graph
                    .rate(output)
                    .map_or(Duration::MAX, |r| r.period());
                let missed = Duration::from_nanos(late.into()).as_nanos() / period.as_nanos();
                let dropped = u128::from(outcome == Outcome::Dropped);
                let part = self.part(Part::output(output));
                part.put(Measure::Time, time(late));
                part.put(Measure::Missed, missed.max(dropped) as f64);
                if outcome == Outcome::Accepted {
                    let part = Part::output(output);
                    self.sent.entry(part).or_default().count(record.at);
                    self.presses.sent(part, record.cause, record.at);
                }
            }
            What::Took { part, ns } => self.part(part).put(Measure::Time, time(ns)),
            // An input that the show does not use can send too.
            What::Came { part } if self.graph.has(part) => self.part(part).came(record.at),
            What::Came { .. } => {}
            What::Beat { off } => {
                let off = time(off.unsigned_abs()).max(HALF_BLOCK);
                self.part(TEMPO).put(Measure::Jitter, off);
            }
            What::Press {
                act,
                read,
                from,
                play,
            } => {
                let waited = in_ms(frame.0.saturating_sub(record.at));
                let press = Part::only(PartKind::Press);
                self.part(press).put(Measure::Time, waited);
                let outputs = (self.graph.parts())
                    .filter(|part| part.kind == PartKind::Output)
                    // One that is gone takes the press when it is back, and that is not its time.
                    .filter(|part| {
                        let state = self.parts.get(part);
                        state.is_none_or(|state| state.condition() != Condition::Lost)
                    })
                    .collect();
                let press = Waiting {
                    number: record.cause,
                    at: record.at,
                    act,
                    from: from.map(Part::only),
                    play,
                    read,
                    frame,
                    outputs: Taken::new(outputs),
                };
                if self.presses.add(press) {
                    self.pressed.count(record.at);
                }
            }
            What::Detected { .. }
            | What::Heard { .. }
            | What::Pressed { .. }
            | What::Report { .. } => {}
            What::State { part, state } => self.part(part).turn(state),
            What::Play { sound, on } => self.control.play(sound, on),
            What::Control {
                first,
                count,
                from,
                to,
            } => {
                let hands = (self.control.cue_stack(from), self.control.cue_stack(to));
                self.control.moved(first, count, to);
                if let (Some(from), Some(to)) = hands
                    && from != to
                {
                    let graph = Arc::clone(&self.graph);
                    for (channels, light) in graph.lights(first, count) {
                        // Under the programmer the light does not change.
                        let free = channels.filter(|&at| !self.control.is_held(at));
                        let properties: Vec<_> = free.map(|at| graph.property(at)).collect();
                        if !properties.is_empty() {
                            self.part(light).changes_hands(&properties, from, to);
                        }
                    }
                }
            }
            What::Hold { first, count, on } => self.control.hold(first, count, on),
            // The tick tells the outputs, the plays and the control again after a lost record.
            What::Lost { .. } => {
                self.control = Control::default();
                self.presses.clear();
                for (part, state) in &mut self.parts {
                    if part.kind.row().group == Group::Output {
                        Arc::make_mut(state).forget();
                    }
                }
            }
        }
    }

    /// `part`, which works in this reading.
    fn part(&mut self, part: Part) -> &mut PartState {
        self.busy.insert(part);
        Arc::make_mut(self.parts.entry(part).or_default())
    }

    /// Ends each reading before the one of the engine frame `frame`, each with its records.
    fn turn_to(&mut self, frame: (u64, u32)) {
        let reading = frame.0 / READING;
        let first = *self.reading.get_or_insert(reading);
        for each in first..reading {
            self.fold(each, frame);
            self.end(each);
            if self.busy.is_empty() {
                break;
            }
        }
        self.reading = Some(first.max(reading));
    }

    /// The graph changes at the end of the reading `now`. A part that the new one does not have is
    /// gone, and its findings end. The work of an engine frame depends on the show, so another
    /// show has another usual time.
    fn change(&mut self, graph: Arc<Graph>, now: u64) {
        let gone = |part: Part| self.graph.has(part) && (!graph.has(part) || part == FRAME);
        self.parts.retain(|&part, state| {
            let gone = gone(part);
            if gone {
                let ends = state.ends();
                ends.for_each(|end| self.incidents.end(part, end, now));
            }
            !gone
        });
        // the state of an input can come before the show that uses it: it counts from now on
        let new = |part: &&Part| !self.graph.has(**part) && graph.has(**part);
        self.busy.extend(self.parts.keys().filter(new));
        self.graph = graph;
    }

    /// Ends the reading `reading`: compares each part that worked or that has a finding with the
    /// rules, and joins the new findings to incidents.
    fn end(&mut self, reading: u64) {
        if let Some(graph) = self.coming.take() {
            self.change(graph, reading);
        }
        let keep: Vec<Part> = (self.busy.iter())
            .filter(|part| part.kind.row().group == Group::Output)
            .filter(|part| self.parts.get(part).is_some_and(|part| part.holds_lights()))
            .flat_map(|&output| self.graph.next(output))
            .collect();
        for light in keep {
            self.part(light).turn_for_now(Condition::Held);
        }
        let shares: Vec<(Part, f64)> = self.control.shares().collect();
        for (part, share) in shares {
            self.part(part).put(Measure::Control, share);
        }
        let rules = Arc::clone(&self.rules);
        let mut begun = Vec::new();
        for part in core::mem::take(&mut self.busy) {
            // A part that the show does not have, for example a cue stack that is deleted and
            // still plays, has no finding.
            let state = self.parts.get_mut(&part).filter(|_| self.graph.has(part));
            let Some(state) = state.map(Arc::make_mut) else {
                continue;
            };
            state.close((reading + 1) * READING);
            if let Some(watched) = &mut self.watched
                && watched.part == part
            {
                watched.add(reading, state.values());
            }
            for (at, rule) in rules.rules.iter().enumerate() {
                if !rule.kinds.contains(&part.kind) {
                    continue;
                }
                self.read.steps += 1;
                // 2 cue stacks that take a light from each other do so as long as both play, also
                // in a cue that leaves the light alone.
                let stays = rule.measure == Measure::Flips && {
                    let hands = state.hands();
                    let play = self.control.running();
                    let play = play.filter(|stack| hands.iter().any(|(_, hand)| hand == stack));
                    play.collect::<BTreeSet<_>>().len() > 1
                };
                match state.compare(at, rule, reading, stays) {
                    part::Step::Same => {}
                    part::Step::Begins(begins) => {
                        self.incidents.count(&rule.name, part);
                        let named = match rule.measure {
                            Measure::Flips => {
                                let hands = state.hands().iter().map(|&(_, part)| part);
                                Some(named(hands.collect(), Vec::new()))
                            }
                            Measure::Control => {
                                let held = self.control.held_of(part);
                                let held = held.flat_map(|at| self.graph.lights(at, 1));
                                let held = held.map(|(_, light)| light);
                                Some(named(vec![PROGRAMMER], held.collect()))
                            }
                            // Only a restart is a state of the engine. It names itself, so a fault
                            // that stays after it does not keep its incident open.
                            Measure::State if part == Part::ENGINE => {
                                Some(named(vec![part], Vec::new()))
                            }
                            Measure::Late
                            | Measure::Load
                            | Measure::Time
                            | Measure::Missed
                            | Measure::Gap
                            | Measure::Jitter
                            | Measure::State => None,
                        };
                        begun.push((part, begins, named));
                    }
                    part::Step::Ends(end) => self.incidents.end(part, end, reading),
                }
            }
            state.next_reading(reading);
            if state.has_run() || state.expects() {
                self.busy.insert(part);
            }
        }
        for (part, begins, named) in begun {
            self.incidents
                .join(part, begins, named, reading, &self.graph);
        }
    }
}

fn named(mut cause: Vec<Part>, mut held: Vec<Part>) -> Named {
    for parts in [&mut cause, &mut held] {
        parts.sort_unstable();
        parts.dedup();
    }
    Named { cause, held }
}

/// A time of a record, in ms.
fn time(nanos: u32) -> f64 {
    in_ms(nanos.into())
}
