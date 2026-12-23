//! Goes through every order of the steps, the shortest first.

use crate::path::{Act, Limits, May, Next, Rule, Who, World};
use std::collections::{HashMap, HashSet};
use std::fmt;
use std::hash::{BuildHasher, BuildHasherDefault, Hash, Hasher};

/// A run that breaks a rule: each step with the thread that takes it.
#[derive(Clone, Debug)]
pub struct Fault {
    pub rule: Rule,
    pub steps: Vec<(Who, Act)>,
    /// The steps after which the run is back in the same world: it can go round without end.
    /// Zero in a run that breaks its rule with its last step.
    pub round: usize,
}

impl fmt::Display for Fault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        writeln!(f, "This order of events breaks the rule \"{}\":", self.rule)?;
        for (at, (who, act)) in self.steps.iter().enumerate() {
            writeln!(f, "{:>4}. {who:?}: {act:?}", at + 1)?;
        }
        if self.round > 0 {
            writeln!(
                f,
                "      From here on nothing changes this, however long the engine runs."
            )?;
        }
        Ok(())
    }
}

/// What a search went through.
#[derive(Debug)]
pub struct Report {
    pub worlds: usize,
    pub steps: usize,
    pub depth: usize,
    /// The views of the lights that some order reaches: how many, and the sum of their prints.
    pub views: (usize, u64),
    pub faults: Vec<Fault>,
}

impl Report {
    pub fn fault(&self, rule: Rule) -> Option<&Fault> {
        self.faults.iter().find(|fault| fault.rule == rule)
    }
}

/// A fast hash of 64 bits: each number goes in with one wide product. Two worlds with the
/// same 64 bits count as one. With 10 million worlds the chance that this hides a world is
/// less than one in 100,000.
#[derive(Default)]
struct Print(u64);

impl Hasher for Print {
    fn finish(&self) -> u64 {
        self.0
    }
    fn write(&mut self, bytes: &[u8]) {
        for part in bytes.chunks(8) {
            let mut eight = [0; 8];
            eight[..part.len()].copy_from_slice(part);
            self.write_u64(u64::from_le_bytes(eight));
        }
    }
    fn write_u8(&mut self, number: u8) {
        self.write_u64(u64::from(number));
    }
    fn write_u64(&mut self, number: u64) {
        let wide = u128::from(self.0 ^ number ^ 0x9E37_79B9_7F4A_7C15) * 0xD6E8_FEB8_6659_FD93;
        self.0 = (wide as u64) ^ (wide >> 64) as u64;
    }
    fn write_isize(&mut self, number: isize) {
        self.write_u64(number as u64);
    }
    fn write_usize(&mut self, number: usize) {
        self.write_u64(number as u64);
    }
}

/// The map key is a print already.
#[derive(Default)]
pub(crate) struct AsItIs(u64);

impl Hasher for AsItIs {
    fn finish(&self) -> u64 {
        self.0
    }
    fn write(&mut self, _: &[u8]) {}
    fn write_u64(&mut self, print: u64) {
        self.0 = print;
    }
}

pub(crate) fn print(value: &impl Hash) -> u64 {
    BuildHasherDefault::<Print>::default().hash_one(value)
}

/// Rules on what must come at some time, and the threads that they may count on. `None`: all.
#[derive(Clone, Copy)]
pub struct Promise {
    pub rule: Rule,
    pub only: Option<&'static [Who]>,
}

/// Goes through each order of the steps within `limits`. `promises` are the rules on what must
/// come at some time.
/// These need every step of every thread, so a search with promises takes no shortcut.
pub fn search(limits: &Limits, promises: &[Promise]) -> Report {
    let limits = &if promises.is_empty() {
        *limits
    } else {
        limits.with(May::NoShortcut)
    };
    let first = World::first(limits);
    let mut ids: HashMap<u64, u32, BuildHasherDefault<AsItIs>> = HashMap::default();
    ids.insert(print(&first), 0);
    // How each world was reached first, and the steps out of it.
    let mut from = vec![(0, Who::Tick, Act::Wakes)];
    let mut steps: Vec<(u32, Who)> = Vec::new();
    let mut starts = vec![0];
    let mut owes: Vec<Vec<bool>> = promises
        .iter()
        .map(|promise| vec![first.owes(promise.rule)])
        .collect();
    let (mut layer, mut depth, mut count) = (vec![first], 0, 0);
    let mut faults: Vec<Fault> = Vec::new();
    let (mut views, mut sum) = (HashSet::<u64, BuildHasherDefault<AsItIs>>::default(), 0_u64);
    let (mut at, mut out) = (0_u32, Vec::new());
    while !layer.is_empty() {
        let mut next_layer = Vec::new();
        for world in &layer {
            world.next(limits, &mut out);
            count += out.len();
            for Next {
                who,
                act,
                world,
                broken,
            } in out.drain(..)
            {
                let new = from.len() as u32;
                let id = *ids.entry(print(&world)).or_insert(new);
                if id == new {
                    let view = print(&world.view());
                    if views.insert(view) {
                        sum = sum.wrapping_add(view);
                    }
                    from.push((at, who, act));
                    for (owes, promise) in owes.iter_mut().zip(promises) {
                        owes.push(world.owes(promise.rule));
                    }
                    next_layer.push(world);
                }
                if !promises.is_empty() {
                    steps.push((id, who));
                }
                if let Some(rule) = broken
                    && !faults.iter().any(|fault| fault.rule == rule)
                {
                    let mut way = way_to(&from, at);
                    way.push((who, act));
                    faults.push(Fault {
                        rule,
                        steps: way,
                        round: 0,
                    });
                }
            }
            starts.push(steps.len());
            at += 1;
        }
        layer = next_layer;
        depth += 1;
    }
    for (promise, owes) in promises.iter().zip(&owes) {
        let graph = Graph {
            steps: &steps,
            starts: &starts,
            owes,
            only: promise.only,
        };
        if let Some((world, round)) = graph.never_paid() {
            faults.push(Fault {
                rule: promise.rule,
                steps: way_to(&from, world),
                round,
            });
        }
    }
    Report {
        worlds: from.len(),
        steps: count,
        depth,
        views: (views.len(), sum),
        faults,
    }
}

fn way_to(from: &[(u32, Who, Act)], mut at: u32) -> Vec<(Who, Act)> {
    let mut way = Vec::new();
    while at != 0 {
        let (before, who, act) = from[at as usize];
        way.push((who, act));
        at = before;
    }
    way.reverse();
    way
}

/// The worlds and the steps between them.
struct Graph<'a> {
    steps: &'a [(u32, Who)],
    starts: &'a [usize],
    owes: &'a [bool],
    only: Option<&'static [Who]>,
}

impl Graph<'_> {
    fn out(&self, world: u32) -> &[(u32, Who)] {
        &self.steps[self.starts[world as usize]..self.starts[world as usize + 1]]
    }

    /// The operator and the cable owe nothing. Each other thread that can go on does so.
    fn counts(&self, who: Who) -> bool {
        self.only
            .map_or(!matches!(who, Who::Operator | Who::Outside), |only| {
                only.contains(&who)
            })
    }

    /// The first world of a run that never pays: it goes round in worlds that owe, and each
    /// thread that it counts on takes steps there, or has none to take.
    fn never_paid(&self) -> Option<(u32, usize)> {
        let rounds = self.rounds();
        rounds
            .into_iter()
            .filter(|round| self.is_fair(round))
            .map(|round| {
                let first = round.iter().copied().min().unwrap_or(0);
                (first, round.len())
            })
            .min()
    }

    fn is_fair(&self, round: &[u32]) -> bool {
        let mut inside = round.to_vec();
        inside.sort_unstable();
        // Threads that take a step inside, and threads that can go on in each world.
        let mut moves: Vec<Who> = Vec::new();
        let mut always: Option<Vec<Who>> = None;
        for &world in round {
            let can: Vec<Who> = self
                .out(world)
                .iter()
                .map(|(_, who)| *who)
                .filter(|who| self.counts(*who))
                .collect();
            for (to, who) in self.out(world) {
                if inside.binary_search(to).is_ok() && !moves.contains(who) {
                    moves.push(*who);
                }
            }
            always = Some(match always {
                None => can,
                Some(before) => before.into_iter().filter(|who| can.contains(who)).collect(),
            });
        }
        always
            .unwrap_or_default()
            .iter()
            .all(|who| moves.contains(who))
    }

    /// The strongly connected parts of the worlds that owe (Tarjan, with a stack of its own).
    /// A world with no step counts as a round: the run stays there.
    fn rounds(&self) -> Vec<Vec<u32>> {
        const NEW: u32 = u32::MAX;
        let count = self.owes.len();
        let (mut index, mut low) = (vec![NEW; count], vec![0_u32; count]);
        let mut on_stack = vec![false; count];
        let (mut stack, mut found, mut next_index) = (Vec::new(), Vec::new(), 0);
        for root in 0..count as u32 {
            if !self.owes[root as usize] || index[root as usize] != NEW {
                continue;
            }
            let mut calls = vec![(root, 0_usize)];
            while let Some((world, edge)) = calls.pop() {
                let at = world as usize;
                if edge == 0 {
                    (index[at], low[at]) = (next_index, next_index);
                    next_index += 1;
                    stack.push(world);
                    on_stack[at] = true;
                }
                if let Some(&(to, _)) = self.out(world).get(edge) {
                    calls.push((world, edge + 1));
                    let to_at = to as usize;
                    if !self.owes[to_at] {
                        continue;
                    }
                    if index[to_at] == NEW {
                        calls.push((to, 0));
                    } else if on_stack[to_at] {
                        low[at] = low[at].min(index[to_at]);
                    }
                    continue;
                }
                if let Some(&(parent, _)) = calls.last() {
                    let parent = parent as usize;
                    low[parent] = low[parent].min(low[at]);
                }
                if low[at] == index[at] {
                    let begin = stack
                        .iter()
                        .rposition(|member| *member == world)
                        .unwrap_or(0);
                    let part = stack.split_off(begin);
                    for &member in &part {
                        on_stack[member as usize] = false;
                    }
                    let goes_round = part.len() > 1
                        || self.out(world).is_empty()
                        || self.out(world).iter().any(|(to, _)| *to == world)
                        || self.only.is_some();
                    if goes_round {
                        found.push(part);
                    }
                }
            }
        }
        found
    }
}
