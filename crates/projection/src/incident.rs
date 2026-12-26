//! Findings become incidents. A finding joins the incident with the cause that it names, or that it
//! can come from. Else it begins a new one.

use crate::part::{Begins, End, PartState};
use crate::rules::Rules;
use crate::{Finding, Graph, Incident, Reaches, milliseconds};
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::sync::Arc;
use alloc::{vec, vec::Vec};
use engine_core::record::{Group, Part};

/// The readings after the end of an incident in which a finding still joins it.
const JOINS: u64 = 12;
/// The readings that a fault needs at most to show at its cause: an incident that began at most
/// so long before a finding can come from it.
const BEFORE: u64 = 4;
/// The readings for which an incident stays after its end: 10 minutes.
const KEEP: u64 = 6_000;

/// The copies of the projection share each incident until it changes.
#[derive(Clone, Default)]
pub(crate) struct Incidents {
    all: Vec<Arc<Joined>>,
    last: u32,
    /// How many findings each rule had at each part since the start of the engine.
    counts: Counts,
}

/// The number of findings for the name of a rule and a part.
pub type Counts = BTreeMap<(Arc<str>, Part), u32>;

#[derive(Clone)]
struct Joined {
    id: u32,
    cause: Vec<Part>,
    /// The lights that the programmer holds, when it is the cause.
    held: Vec<Part>,
    /// The place of the rule that found the first part.
    rule: usize,
    /// The parts that can have a finding because of the cause. `None` when each finding names the
    /// cause itself.
    results: Option<BTreeSet<Part>>,
    found: Vec<Found>,
    /// The last reading in which a finding began or ended.
    changed: u64,
}

/// The cause that a finding names: 2 cue stacks take a light from each other, or the programmer
/// holds each light of a cue stack.
pub(crate) struct Named {
    pub cause: Vec<Part>,
    pub held: Vec<Part>,
}

#[derive(Clone)]
struct Found {
    part: Part,
    rule: usize,
    start: u64,
    /// `None` while the finding is open.
    end: Option<End>,
}

impl Joined {
    fn start(&self) -> u64 {
        self.found
            .iter()
            .map(|found| found.start)
            .min()
            .unwrap_or(0)
    }

    /// The last reading with a finding. `None` while one is open.
    fn end(&self) -> Option<u64> {
        let ends = self.found.iter().map(|found| Some(found.end?.last));
        ends.collect::<Option<Vec<_>>>()?.into_iter().max()
    }

    /// Whether it is open, or ended at most `readings` before `reading`.
    fn near(&self, reading: u64, readings: u64) -> bool {
        self.end().is_none_or(|end| end + readings >= reading)
    }
}

impl Incidents {
    /// A finding begins at `part`. It shows in the reading `now`. Without a `named` cause it joins
    /// the incident that it can come from, or it is the cause of what comes.
    pub(crate) fn join(
        &mut self,
        part: Part,
        begins: Begins,
        named: Option<Named>,
        now: u64,
        graph: &Graph,
    ) {
        let Begins { rule, start } = begins;
        let found = Found {
            part,
            rule,
            start,
            end: None,
        };
        let joins = |joined: &&mut Arc<Joined>| {
            joined.near(start, JOINS)
                && match (&joined.results, &named) {
                    (Some(results), None) => results.contains(&part),
                    (None, Some(named)) => joined.cause == named.cause,
                    _ => false,
                }
        };
        let near = self.all.iter_mut().filter(joins);
        if let Some(joined) = near.min_by_key(|joined| joined.start().abs_diff(start)) {
            let joined = Arc::make_mut(joined);
            joined.found.push(found);
            joined.changed = now;
            let held = named.map(|named| named.held).unwrap_or_default();
            joined.held.extend(held);
            joined.held.sort_unstable();
            joined.held.dedup();
            return;
        }
        self.all.retain(|joined| joined.near(start, KEEP));
        self.last += 1;
        let mut joined = Joined {
            id: self.last,
            cause: vec![part],
            held: Vec::new(),
            rule,
            results: None,
            found: vec![found],
            changed: now,
        };
        if let Some(named) = named {
            joined.cause = named.cause;
            joined.held = named.held;
        } else {
            let results = graph.results(part);
            let comes = |other: &Arc<Joined>| {
                let result = |cause| results.contains(cause);
                let named = other.results.is_none();
                !named && other.start() + BEFORE >= start && other.cause.iter().all(result)
            };
            let (taken, stay): (Vec<_>, _) =
                core::mem::take(&mut self.all).into_iter().partition(comes);
            self.all = stay;
            let taken = taken.iter().flat_map(|taken| taken.found.iter().cloned());
            joined.found.extend(taken);
            joined.results = Some(results);
        }
        self.all.push(Arc::new(joined));
    }

    /// A finding ends at `part`, in the reading `now`.
    pub(crate) fn end(&mut self, part: Part, end: End, now: u64) {
        let ends =
            |found: &Found| (found.part, found.rule) == (part, end.rule) && found.end.is_none();
        for joined in &mut self.all {
            let Some(place) = joined.found.iter().position(ends) else {
                continue;
            };
            let joined = Arc::make_mut(joined);
            if let Some(found) = joined.found.get_mut(place) {
                found.end = Some(end);
            }
            joined.changed = now;
            return;
        }
    }

    /// The parts with an open finding.
    pub(crate) fn open(&self) -> BTreeSet<Part> {
        let found = self.all.iter().flat_map(|joined| &joined.found);
        let open = found.filter(|found| found.end.is_none());
        open.map(|found| found.part).collect()
    }

    /// The rule `name` has one more finding at `part`.
    pub(crate) fn count(&mut self, name: &Arc<str>, part: Part) {
        *self.counts.entry((Arc::clone(name), part)).or_default() += 1;
    }

    pub(crate) fn counts(&self) -> &Counts {
        &self.counts
    }

    /// Drops each incident, and keeps the counts. The next one has a new number.
    pub(crate) fn clear(&mut self) {
        self.all.clear();
    }

    /// The number of each incident, and each incident that changed after `since`, in ms. `now` is
    /// the open reading, and `parts` has the runs of the open findings.
    pub(crate) fn told(
        &self,
        now: u64,
        since: u64,
        rules: &Rules,
        parts: &BTreeMap<Part, Arc<PartState>>,
    ) -> (Vec<u32>, Vec<Incident>) {
        let all = self.all.iter().map(Arc::as_ref);
        let mut told: Vec<&Joined> = all.filter(|joined| joined.near(now, KEEP)).collect();
        told.sort_by_key(|joined| (joined.start(), joined.id));
        let changed = told
            .iter()
            .filter(|joined| joined.end().is_none() || milliseconds(joined.changed) >= since);
        let incidents = changed.map(|joined| tell(joined, rules, parts)).collect();
        (told.iter().map(|joined| joined.id).collect(), incidents)
    }
}

fn tell(joined: &Joined, rules: &Rules, parts: &BTreeMap<Part, Arc<PartState>>) -> Incident {
    let words = |rule: usize| match rules.rules.get(rule) {
        Some(rule) => (Arc::clone(&rule.name), Arc::clone(&rule.says)),
        None => Default::default(),
    };
    let ended = |found: &Found| {
        found.end.or_else(|| {
            let mut ends = parts.get(&found.part)?.ends();
            ends.find(|end| end.rule == found.rule)
        })
    };
    let mut found: Vec<&Found> = joined.found.iter().collect();
    found.sort_by_key(|found| (found.start, found.part, found.rule));
    let last = found
        .iter()
        .filter_map(|found| Some(ended(found)?.last))
        .max();
    let groups = found.iter().map(|found| match found.part.kind.row().group {
        Group::Light => Reaches::Light,
        Group::Play | Group::Frame => Reaches::Show,
        Group::Engine | Group::Input | Group::Read | Group::Output => Reaches::Desk,
    });
    Incident {
        id: joined.id,
        cause: joined.cause.clone(),
        held: joined.held.clone(),
        says: words(joined.rule).1,
        start: milliseconds(joined.start()),
        end: milliseconds(last.unwrap_or(0) + 1),
        open: joined.end().is_none(),
        reaches: groups.max().unwrap_or(Reaches::Desk),
        findings: found
            .iter()
            .map(|found| {
                let (rule, says) = words(found.rule);
                let end = ended(found);
                Finding {
                    part: found.part,
                    rule,
                    says,
                    start: milliseconds(found.start),
                    end: milliseconds(end.map_or(found.start, |end| end.last) + 1),
                    worst: end.and_then(|end| end.worst),
                    usual: end.and_then(|end| end.usual),
                }
            })
            .collect(),
    }
}
