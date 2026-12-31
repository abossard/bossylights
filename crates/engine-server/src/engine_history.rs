//! What the thread "records" of the view Engine owns (ENGINE-VIEW): the records and the shows of
//! the last minutes, and the projection with its copies. A calculation: it reads no clock and
//! waits for nothing.

use cue_stacks::Show;
use engine_core::record::{Part, Record, What};
use engine_core::{ControlSet, Member, Project, StackTimeUnit, TimeUnit};
use projection::{
    Answer, CueStack, Fixture, Graph, Output, Projection, Question, RuleError, Rules, Worked,
};
use rig::{ControlFault, Patch};
use show::{Draws, Follows, Fx, Which};
use std::cell::OnceCell;
use std::collections::{BTreeSet, VecDeque};
use std::sync::{Arc, Weak};

/// The records of the history: 12.6 MB, about 14 minutes of the garage rig with 4 cue stacks.
const HISTORY: usize = 524_288;
/// The time between 2 copies of the projection, in ms.
const COPIES: u64 = 10_000;
/// The time of which the values of a picked part are kept, in ms.
const VALUES: u64 = 120_000;

/// Whether the cue stack `stack` follows the beat: its times are in beats, or a cue of it has an FX
/// that counts them.
fn in_beats(units: &[StackTimeUnit], show: Option<&show::Show>, stack: u16) -> bool {
    let mut units = units.iter().filter(|unit| unit.stack == stack);
    units.any(|unit| unit.unit == TimeUnit::Beats)
        || show.is_some_and(|show| {
            let mut rows = show.cues(stack).flat_map(|(_, cue)| &cue.values.fx);
            rows.any(|row| match &row.fx {
                Which::Own(fx) => counts_beats(fx),
                Which::Stored(id) => show.fx(*id).is_some_and(|of| counts_beats(&of.fx)),
                Which::Off => false,
            })
        })
}

/// Whether a layer of `fx` counts the beats: a movement, or a script that does not follow the
/// seconds.
fn counts_beats(fx: &Fx) -> bool {
    fx.layers.iter().any(|layer| {
        layer.on
            && match layer.draws {
                Draws::Colour => false,
                Draws::Move(_) => true,
                Draws::Script(_) => layer.follows != Follows::Seconds,
            }
    })
}

/// What of a show has parts.
#[derive(Clone)]
pub(crate) struct ShowParts {
    pub patch: Arc<Patch>,
    pub project: Project,
    /// The cue stacks of `source`, each with its cues, and their Time units.
    pub source: Weak<Show>,
    pub time_units: Arc<[StackTimeUnit]>,
    /// The lines from the inputs that it or a mapping uses.
    pub inputs: Vec<(Part, Part)>,
}

impl ShowParts {
    pub(crate) fn same(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.patch, &other.patch)
            && self.project == other.project
            && Weak::ptr_eq(&self.source, &other.source)
            && self.inputs == other.inputs
    }
}

/// The show from a revision on. Its graph is made when the projection needs it.
pub(crate) struct Shown {
    revision: u32,
    show: ShowParts,
    graph: OnceCell<Arc<Graph>>,
    /// What is wrong with the lines of its controls.
    controls: OnceCell<Vec<RuleError>>,
    /// The number of the first record that the projection read with it.
    from: Option<u64>,
}

impl Shown {
    pub(crate) fn new(revision: u32, show: ShowParts) -> Self {
        Self {
            revision,
            show,
            graph: OnceCell::new(),
            controls: OnceCell::new(),
            from: None,
        }
    }

    /// Each wrong line of the controls, and each number that no line has and the show has a value of:
    /// the value stays in the show, and the output leaves it out.
    fn controls(&self) -> &[RuleError] {
        self.controls.get_or_init(|| {
            let patch = &self.show.patch;
            let lines = patch.controls();
            let wrong = |ControlFault { line, why }: &ControlFault| {
                format!("Fixture controls, line {line}: {why}")
            };
            let show = self.show.source.upgrade();
            let held = show.map_or(ControlSet::NONE, |show| show.controls_held());
            let palettes = patch.colour_parts_of_palettes();
            let held = palettes.fold(held, |held, parts| held.or(parts.held()));
            let missing = lines.missing(held);
            let missing = missing.iter().map(|control| {
                let number = control.number();
                format!(
                    "Fixture controls: the show has values for control {number}, and no line has this number"
                )
            });
            let whole = |why| RuleError { line: 0, why };
            (lines.faults().iter().map(wrong).chain(missing))
                .map(whole)
                .collect()
        })
    }

    fn graph(&self) -> Arc<Graph> {
        Arc::clone(self.graph.get_or_init(|| {
            let outputs = self.show.project.kept_outputs();
            let fixtures = self.show.patch.fixtures();
            let source = self.show.source.upgrade();
            let show = source.as_deref().map(|source| &**source.things());
            Arc::new(Graph::new(&projection::Show {
                outputs: outputs
                    .map(|(number, _, universes, rate)| Output {
                        number,
                        universes,
                        rate,
                    })
                    .collect(),
                fixtures: fixtures
                    .iter()
                    .flat_map(|fixture| {
                        fixture.runs.iter().map(|run| Fixture {
                            number: fixture.fixture,
                            channels: run.start..run.start + run.count,
                        })
                    })
                    .collect(),
                properties: self.show.patch.properties(),
                inputs: self.show.inputs.clone(),
                groups: (self.show.patch.groups().iter())
                    .map(|group| {
                        let members = group.members.iter().filter_map(|&member| match member {
                            Member::Fixture { fixture } => Some(fixture),
                            Member::Light { light } => (fixtures.iter())
                                .find(|fixture| {
                                    (fixture.first..fixture.first + fixture.lights).contains(&light)
                                })
                                .map(|fixture| fixture.fixture),
                        });
                        members.collect()
                    })
                    .collect(),
                cue_stacks: (self.show.time_units.iter())
                    .map(|unit| CueStack {
                        stack: unit.stack,
                        in_beats: in_beats(&self.show.time_units, show, unit.stack),
                    })
                    .collect(),
            }))
        }))
    }
}

/// What the thread "records" owns. Each record has a number, counted from the start of the engine.
pub(crate) struct Kept {
    history: VecDeque<Record>,
    /// The number of the first record of the history.
    first: u64,
    /// The number of the next record that the projection reads.
    next: u64,
    /// The shows of the records from the oldest state on, in the order of their revisions.
    shows: VecDeque<Box<Shown>>,
    projection: Projection,
    /// Of the records that a question read. There is none while nobody asks for the time of the
    /// history.
    copies: VecDeque<Copied>,
}

/// The projection before it read the record `next`.
struct Copied {
    next: u64,
    projection: Projection,
}

impl Kept {
    pub(crate) fn new() -> Self {
        Self {
            history: VecDeque::new(),
            first: 0,
            next: 0,
            shows: VecDeque::new(),
            projection: Projection::new(Rules::default(), Arc::default()),
            copies: VecDeque::new(),
        }
    }

    /// The newest record. The oldest one leaves a full history: the projection has it then.
    pub(crate) fn add(&mut self, record: Record) {
        if self.history.len() == HISTORY {
            if self.next == self.first {
                self.read();
            }
            self.history.pop_front();
            self.first += 1;
            let first = self.first;
            while self.copies.pop_front_if(|copy| copy.next < first).is_some() {}
            let (oldest, _) = self.oldest();
            // The engine still plays the last one.
            let next = |shows: &VecDeque<Box<Shown>>| shows.get(1).and_then(|shown| shown.from);
            while next(&self.shows).is_some_and(|from| from < oldest) {
                self.shows.pop_front();
            }
        }
        self.history.push_back(record);
    }

    /// The engine plays another show, from its revision on.
    pub(crate) fn shows(&mut self, shown: Box<Shown>) {
        self.shows.push_back(shown);
    }

    /// What Doctor reads of the normal work.
    pub(crate) fn worked(&mut self) -> Worked {
        self.read_all();
        self.projection.worked()
    }

    /// The outputs that were connected, and that the operator did not remove.
    pub(crate) fn outputs(&mut self) -> BTreeSet<Part> {
        self.read_all();
        self.projection.outputs()
    }

    pub(crate) fn answer(&mut self, question: &Question) -> Answer {
        self.read_all();
        let mut answer = self.projected(question);
        if let Some(shown) = self.shows.back() {
            answer.errors.extend_from_slice(shown.controls());
        }
        answer
    }

    fn projected(&mut self, question: &Question) -> Answer {
        match question.at {
            Some(at) if at < self.projection.as_of() => {
                let from = question.part.map_or(at, |_| at.saturating_sub(VALUES));
                let mut past = self.replay(from, at, question.part);
                past.answer(question)
            }
            Some(_) | None => {
                // A question with no part comes from another reader, and the values stay for the
                // one who picked the part.
                if question.part.is_some() && question.part != self.projection.watched() {
                    let from = self.projection.as_of().saturating_sub(VALUES);
                    let seen = self.replay(from, u64::MAX, question.part);
                    self.projection.watch_as(seen);
                }
                self.projection.answer(question)
            }
        }
    }

    /// New rules: reads the records from the oldest state on again.
    pub(crate) fn rules(&mut self, rules: Rules) {
        let (next, oldest) = self.oldest();
        self.projection = oldest.refold(rules, self.projection.as_of());
        self.next = next;
        for shown in self
            .shows
            .iter_mut()
            .filter(|shown| shown.from >= Some(next))
        {
            shown.from = None;
        }
        self.copies.clear();
        self.read_all();
    }

    /// The oldest state from which the records can be read again, and the number of the first
    /// record after it.
    fn oldest(&self) -> (u64, &Projection) {
        let copy = self.copies.front();
        copy.map_or((self.next, &self.projection), |copy| {
            (copy.next, &copy.projection)
        })
    }

    /// Gives the projection each record that it did not read, with a copy each 10 s.
    fn read_all(&mut self) {
        // PERFORM and the inputs change the show with no new revision, so no record tells it.
        let read = self.shows.iter().rfind(|shown| shown.from.is_some());
        if let Some(revision) = read.map(|shown| shown.revision) {
            self.turn_to(revision);
        }
        while self.next < self.first + self.history.len() as u64 {
            let last = self.copies.back().map(|copy| copy.projection.as_of());
            if last.is_none_or(|last| self.projection.as_of() >= last + COPIES) {
                self.copies.push_back(Copied {
                    next: self.next,
                    projection: self.projection.copy(),
                });
            }
            self.read();
        }
        self.turn_to(u32::MAX);
    }

    /// Gives the projection the next record, with the show of its time.
    fn read(&mut self) {
        let Some(&record) = self.unread(self.next).next() else {
            return;
        };
        // The first record has the first show, also when the engine changed the show before it.
        let first = self.shows.front().filter(|_| self.next == 0);
        let first = first.map(|shown| shown.revision);
        let revision = if let What::Show { revision } = record.what {
            Some(revision)
        } else {
            None
        };
        if let Some(revision) = revision.max(first) {
            self.turn_to(revision);
        }
        self.projection.add(&[record]);
        self.next += 1;
    }

    /// The records from the number `from` on.
    fn unread(&self, from: u64) -> impl Iterator<Item = &Record> {
        let read = usize::try_from(from.saturating_sub(self.first)).unwrap_or(usize::MAX);
        self.history.iter().skip(read)
    }

    /// The engine plays the newest show up to `revision` from the next record on.
    fn turn_to(&mut self, revision: u32) {
        let next = self.next;
        let new = self.shows.iter_mut().filter(|shown| shown.from.is_none());
        let new = new.take_while(|shown| shown.revision <= revision);
        let newest = new.map(|shown| {
            shown.from = Some(next);
            &*shown
        });
        if let Some(shown) = newest.last() {
            self.projection.show(shown.graph());
        }
    }

    /// The projection of the time `at`, from the copy before the time `from` and the records after
    /// this copy. It keeps the values of `part` from that copy on.
    fn replay(&self, from: u64, at: u64, part: Option<Part>) -> Projection {
        let before = |copy: &&Copied| copy.projection.as_of() <= from;
        let copy = self.copies.iter().rev().find(before);
        let (next, state) =
            copy.map_or_else(|| self.oldest(), |copy| (copy.next, &copy.projection));
        let mut projection = state.copy();
        projection.watch(part);
        let shows = self.shows.iter();
        let mut shows = shows.filter(|shown| shown.from >= Some(next)).peekable();
        for (number, &record) in (next..self.next).zip(self.unread(next)) {
            if !projection.is_before(at) {
                break;
            }
            while let Some(shown) = shows.next_if(|shown| shown.from <= Some(number)) {
                projection.show(shown.graph());
            }
            projection.add(&[record]);
        }
        projection
    }
}
