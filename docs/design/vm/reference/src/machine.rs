//! The machine: one wake, the order of its entries, an instant, a swap and the Mixer
//! (`semantics.md`, parts F and S). The machine checks two laws in each instant: the count
//! is at most its bound, and each cell has a value of its type.

use crate::kernel::{Cells, Env, Scope, Value, check, eval, exec, fits, size, value_size, within};
use crate::mix::{self, Rank, Source, Tag};
use crate::program::{MOST, Program};
use crate::sexp::{Res, Sexp};
use std::collections::BTreeMap;

/// A cell by the name of its block and its own name.
pub type Key = (String, String);

/// The queues with a fixed number. Each queue from 3 up is the queue of one command input.
pub const BEATS: u32 = 0;
pub const READINGS: u32 = 1;
pub const PROGRAMS: u32 = 2;

/// The most that one wake takes (`contract.md`, K4): places of commands, beats, readings.
/// A bundle takes one place for each of its items. The number of swaps is new on this page.
pub const MOST_COMMANDS: usize = 256;
pub const MOST_BEATS: usize = 8;
pub const MOST_READINGS: usize = 2;
pub const MOST_SWAPS: usize = 2;

pub enum How {
    Keep,
    Start,
    Convert(Sexp),
}

/// A program swap that `prepare` accepted.
pub struct Swap {
    /// The name that its sender gave to this swap: each report has it.
    pub token: u64,
    /// The whole text of the program that it replaces.
    pub from: String,
    pub to: Program,
    pub map: Vec<(Key, How)>,
    /// Without the part for the store, which the machine adds.
    pub bound: u128,
}

pub enum Entry {
    Item {
        stamp: i128,
        port: String,
        value: Value,
    },
    /// `tag`: the time of the tag, or None for "immediately".
    Bundle {
        stamp: i128,
        tag: Option<i128>,
        items: Vec<(String, Value)>,
    },
    Swap {
        stamp: i128,
        swap: Box<Swap>,
    },
}

struct Held {
    tag: i128,
    place: u64,
    serial: u64,
    items: Vec<(String, Value)>,
}

/// One instant in the trace of a wake.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Ran {
    pub at: i128,
    pub sent: i128,
    /// The port, or `swap`, or `frame`.
    pub what: String,
    pub count: u128,
}

pub struct Machine {
    pub program: Program,
    pub cells: Cells<Value>,
    /// The time of the last instant of an entry. A frame does not change it.
    pub now: i128,
    /// The number of wakes so far. No program can read it.
    pub n: u64,
    store: Vec<Held>,
    places: usize,
    serial: BTreeMap<u32, u64>,
    /// The program made a frame.
    used: bool,
    /// The token of the swap that brought the program. None for the first program.
    token: Option<u64>,
    /// refused-item, refused-bundle, refused-swap, held, replaced
    pub counts: BTreeMap<&'static str, u64>,
    /// The last wake: each instant, in order.
    pub log: Vec<Ran>,
    /// The last wake: (token of a swap, `refused`, `replaced` or `runs`).
    pub reports: Vec<(u64, &'static str)>,
}

/// The place of a queue in the order of a wake at equal times: the program queue, the
/// command queues by their number, then the beat queue, then the reading queue.
/// So a command goes before a beat (`contract.md`, N5; O1).
fn place(queue: u32) -> u64 {
    if queue >= 2 {
        u64::from(queue)
    } else {
        u64::from(u32::MAX) + 1 + u64::from(queue)
    }
}

/// Checks a swap against the program that it replaces. Off the tick: an error changes nothing.
pub fn prepare(old: &Program, to: Program, map: &[Sexp], token: u64) -> Res<Swap> {
    let (old_cells, new_cells) = (old.cell_types(), to.cell_types());
    let mut out: Vec<(Key, How)> = Vec::new();
    let mut bound = crate::kernel::add(&[1, old.each_bound])?;
    for entry in map {
        let [block, cell, how] = entry.list()? else {
            return Err(format!("expected (block cell how), found {entry}"));
        };
        let key = (block.atom()?.to_string(), cell.atom()?.to_string());
        let want = new_cells
            .get(&key)
            .ok_or_else(|| format!("the new program has no cell {block} {cell}"))?;
        if out.iter().any(|(k, _)| *k == key) {
            return Err(format!("the cell {block} {cell} is in the map twice"));
        }
        bound = crate::kernel::add(&[bound, 1, size(want)?])?;
        // A cell with one identity in both programs is kept (K5). When its old values do
        // not all fit the new type, a `convert` that reads the old cell gives the new value.
        let fitting = old_cells.get(&key).map(|have| within(have, want));
        let how = match how {
            Sexp::Atom(word) if word == "start" => {
                if fitting.is_some() {
                    return Err(format!(
                        "start: the cell {block} {cell} is in both programs, so the swap must keep it"
                    ));
                }
                How::Start
            }
            Sexp::Atom(word) if word == "keep" => {
                if fitting != Some(true) {
                    return Err(format!(
                        "keep: the old program has no cell {block} {cell} whose values all fit the new type"
                    ));
                }
                How::Keep
            }
            _ => {
                let ("convert", [e]) = how.form()? else {
                    return Err(format!("{how} is not keep, start or (convert e)"));
                };
                if fitting == Some(true) {
                    return Err(format!(
                        "convert: each value of the cell {block} {cell} fits the new type, so the swap must keep it"
                    ));
                }
                if fitting == Some(false)
                    && !e.to_string().contains(&format!("(old {block} {cell})"))
                {
                    return Err(format!(
                        "convert: the value for {block} {cell} does not read (old {block} {cell})"
                    ));
                }
                let mut scope = Scope {
                    old: Some(old_cells.clone()),
                    ..Scope::default()
                };
                let (t, c) = check(&to.defs, &mut scope, e)?;
                if !within(&t, want) {
                    return Err(format!(
                        "convert: the value for {block} {cell} can be outside its type"
                    ));
                }
                bound = crate::kernel::add(&[bound, c])?;
                How::Convert(e.clone())
            }
        };
        out.push((key, how));
    }
    if out.len() != new_cells.len() {
        return Err("the map does not name each cell of the new program".into());
    }
    Ok(Swap {
        token,
        from: old.id.clone(),
        to,
        map: out,
        bound,
    })
}

/// The three times of an instant.
#[derive(Clone, Copy)]
struct Times {
    at: i128,
    sent: i128,
    wake: i128,
}

/// The blocks of one instant, on the cells that are given: for each block in the written
/// order its `each` statements, then its statements for the port of the item. Then the result.
fn blocks(
    program: &Program,
    cells: Cells<Value>,
    times: Times,
    item: Option<(&str, &Value)>,
    result: bool,
) -> Res<(Cells<Value>, u128, Option<Value>)> {
    let base: Vec<(String, Value)> = [("at", times.at), ("sent", times.sent), ("wake", times.wake)]
        .iter()
        .map(|(name, time)| (name.to_string(), Value::Int(*time)))
        .collect();
    let mut env = Env {
        vars: base.clone(),
        cells,
        ..Env::default()
    };
    let d = &program.defs;
    for block in &program.blocks {
        env.block = Some(block.name.clone());
        exec(d, &mut env, &block.each)?;
        if let Some((port, value)) = item
            && let Some((var, stmts)) = block.on.get(port)
        {
            env.vars.push((var.clone(), value.clone()));
            exec(d, &mut env, stmts)?;
            env.vars.truncate(base.len());
        }
    }
    env.block = None;
    let out = if result {
        Some(eval(d, &mut env, &program.result)?)
    } else {
        None
    };
    for (key, t) in program.cell_types() {
        if !fits(&env.cells[&key], &t) {
            return Err(format!(
                "LAW: the cell {} {} has a value outside its type",
                key.0, key.1
            ));
        }
    }
    Ok((env.cells, env.count, out))
}

impl Machine {
    pub fn start(program: Program, places: usize) -> Machine {
        let cells = program.start();
        Machine {
            program,
            cells,
            now: 0,
            n: 0,
            store: Vec::new(),
            places,
            serial: BTreeMap::new(),
            used: false,
            token: None,
            counts: BTreeMap::new(),
            log: Vec::new(),
            reports: Vec::new(),
        }
    }

    pub fn add(&mut self, name: &'static str) {
        *self.counts.entry(name).or_default() += 1;
    }

    fn accepts(&self, port: &str, value: &Value) -> bool {
        self.program.ports.get(port).is_some_and(|t| fits(value, t))
    }

    /// The instant of one item.
    fn item(&mut self, times: Times, port: &str, value: &Value) -> Res<()> {
        self.now = times.at;
        let cells = std::mem::take(&mut self.cells);
        let (cells, count, _) = blocks(&self.program, cells, times, Some((port, value)), false)?;
        self.cells = cells;
        let count = count + 1 + value_size(value);
        if count > self.program.bound[port] {
            return Err(format!(
                "LAW: the count {count} of an instant of {port} is more than its bound {}",
                self.program.bound[port]
            ));
        }
        self.log.push(Ran {
            at: times.at,
            sent: times.sent,
            what: port.to_string(),
            count,
        });
        Ok(())
    }

    fn swap(&mut self, times: Times, swap: Swap) -> Res<()> {
        // A refused swap changes nothing: not the cells, and not `now`.
        let fits_new = |(port, value): &(String, Value)| {
            swap.to.ports.get(port).is_some_and(|t| fits(value, t))
        };
        if swap.from != self.program.id || !self.store.iter().all(|h| h.items.iter().all(fits_new))
        {
            self.add("refused-swap");
            self.reports.push((swap.token, "refused"));
            return Ok(());
        }
        self.now = times.at;
        // The old program goes to the time of the swap. Then the map reads its cells.
        let cells = std::mem::take(&mut self.cells);
        let (old, each, _) = blocks(&self.program, cells, times, None, false)?;
        let mut env = Env {
            old,
            ..Env::default()
        };
        env.count = 1 + each;
        for held in &self.store {
            for (_, value) in &held.items {
                env.count += 1 + value_size(value);
            }
        }
        let mut cells = swap.to.start();
        for (key, how) in &swap.map {
            let v = match how {
                How::Start => cells[key].clone(),
                How::Keep => env.old[key].clone(),
                How::Convert(e) => eval(&swap.to.defs, &mut env, e)?,
            };
            env.count += 1 + value_size(&v);
            cells.insert(key.clone(), v);
        }
        let bound = swap.bound + self.places as u128 * (1 + self.program.largest_port);
        if env.count > bound {
            return Err(format!(
                "LAW: the count {} of a swap is more than its bound {bound}",
                env.count
            ));
        }
        if !self.used {
            self.add("replaced");
            if let Some(token) = self.token {
                self.reports.push((token, "replaced"));
            }
        }
        self.log.push(Ran {
            at: times.at,
            sent: times.sent,
            what: "swap".into(),
            count: env.count,
        });
        (self.program, self.cells, self.used) = (swap.to, cells, false);
        self.token = Some(swap.token);
        Ok(())
    }

    /// Wake N: the entries that the cutoff took, by queue, then the frame for `time`.
    /// `INPUT`: the entries are more than one wake takes. The machine did not change.
    pub fn wake(&mut self, time: i128, mut taken: Vec<(u32, Vec<Entry>)>) -> Res<Vec<(u8, Tag)>> {
        let places = |entry: &Entry| match entry {
            Entry::Bundle { items, .. } => items.len().min(MOST_COMMANDS),
            _ => 1,
        };
        let sum = |pick: &dyn Fn(u32) -> bool| -> usize {
            taken
                .iter()
                .filter(|(queue, _)| pick(*queue))
                .flat_map(|(_, entries)| entries.iter().map(places))
                .sum()
        };
        if sum(&|q| q > PROGRAMS) > MOST_COMMANDS
            || sum(&|q| q == BEATS) > MOST_BEATS
            || sum(&|q| q == READINGS) > MOST_READINGS
            || sum(&|q| q == PROGRAMS) > MOST_SWAPS
        {
            return Err("INPUT: the entries are more than one wake takes (K4)".into());
        }
        self.n += 1;
        self.log.clear();
        self.reports.clear();
        // The order in which the queues are listed has no effect.
        taken.sort_by_key(|(queue, _)| place(*queue));
        // (stamp, place of the queue, serial): the order in which the entries are admitted.
        let mut arrivals: BTreeMap<(i128, u64, u64), (u32, Entry)> = BTreeMap::new();
        for (queue, entries) in taken {
            let mut floor = i128::MIN;
            for entry in entries {
                let serial = self.serial.entry(queue).or_default();
                *serial += 1;
                let stamp = match &entry {
                    Entry::Bundle { stamp, .. }
                    | Entry::Item { stamp, .. }
                    | Entry::Swap { stamp, .. } => *stamp,
                };
                floor = floor.max(stamp);
                arrivals.insert((floor, place(queue), *serial), (queue, entry));
            }
        }
        // (effective time, place of the queue, serial): the order in which the entries run.
        let mut due: BTreeMap<(i128, u64, u64), Entry> = BTreeMap::new();
        for ((stamp, place, serial), (queue, entry)) in arrivals {
            match entry {
                Entry::Swap { swap, .. } if queue != PROGRAMS => {
                    self.add("refused-swap");
                    self.reports.push((swap.token, "refused"));
                }
                Entry::Item { .. } if queue == PROGRAMS => self.add("refused-item"),
                Entry::Bundle { ref items, .. }
                    if queue == PROGRAMS || items.len() > MOST_COMMANDS =>
                {
                    self.add("refused-bundle")
                }
                Entry::Bundle {
                    tag: Some(tag),
                    items,
                    ..
                } if tag > stamp => {
                    // A scheduled bundle has its places from its stamp to its tag.
                    let used: usize = self
                        .store
                        .iter()
                        .filter(|held| held.tag > stamp)
                        .map(|held| held.items.len())
                        .sum();
                    if used + items.len() > self.places {
                        self.add("refused-bundle");
                    } else {
                        self.add("held");
                        self.store.push(Held {
                            tag,
                            place,
                            serial,
                            items,
                        });
                    }
                }
                entry => {
                    due.insert((stamp, place, serial), entry);
                }
            }
        }
        let (ready, wait): (Vec<Held>, Vec<Held>) = std::mem::take(&mut self.store)
            .into_iter()
            .partition(|held| held.tag <= time);
        self.store = wait;
        for held in ready {
            due.insert(
                (held.tag, held.place, held.serial),
                Entry::Bundle {
                    stamp: held.tag,
                    tag: None,
                    items: held.items,
                },
            );
        }
        let wake = time.clamp(0, MOST);
        for ((effective, _, _), entry) in due {
            let sent = effective.clamp(0, MOST);
            let times = Times {
                at: sent.max(self.now),
                sent,
                wake,
            };
            match entry {
                Entry::Item { port, value, .. } => {
                    if self.accepts(&port, &value) {
                        self.item(times, &port, &value)?;
                    } else {
                        self.add("refused-item");
                    }
                }
                Entry::Bundle { items, .. } => {
                    // A bundle is whole: one item that the program refuses refuses each item.
                    if items.iter().all(|(port, value)| self.accepts(port, value)) {
                        for (port, value) in &items {
                            self.item(times, port, value)?;
                        }
                    } else {
                        self.add("refused-bundle");
                    }
                }
                Entry::Swap { swap, .. } => self.swap(times, *swap)?,
            }
        }
        // The frame instant runs on a copy of the cells. No frame changes a cell or `now`.
        let at = wake.max(self.now);
        let times = Times { at, sent: at, wake };
        let (_, count, result) = blocks(&self.program, self.cells.clone(), times, None, true)?;
        let count = count + 1;
        if count > self.program.frame_bound {
            return Err(format!(
                "LAW: the count {count} of a frame instant is more than its bound {}",
                self.program.frame_bound
            ));
        }
        self.log.push(Ran {
            at,
            sent: at,
            what: "frame".into(),
            count,
        });
        if !self.used {
            self.used = true;
            if let Some(token) = self.token {
                self.reports.push((token, "runs"));
            }
        }
        self.mix(&result.ok_or("no result")?)
    }

    /// The one Mixer: the result of the program and the patch give each byte of the space.
    fn mix(&self, result: &Value) -> Res<Vec<(u8, Tag)>> {
        let bad = || "the result is not what the Mixer reads".to_string();
        let part = |v: &Value, name: &str| -> Res<Value> {
            let Value::Rec(fields) = v else {
                return Err(bad());
            };
            fields
                .iter()
                .find(|(n, _)| n == name)
                .map(|(_, v)| v.clone())
                .ok_or_else(bad)
        };
        let int = |v: Value| {
            if let Value::Int(i) = v {
                Ok(i)
            } else {
                Err(bad())
            }
        };
        let list = |v: Value| {
            if let Value::Arr(items) = v {
                Ok(items)
            } else {
                Err(bad())
            }
        };
        // The words of a list of offers, in the order of the list.
        let words = |offers: Value| -> Res<Vec<(usize, u16)>> {
            let mut out = Vec::new();
            for offer in list(offers)? {
                let Value::Variant(tag, word) = offer else {
                    return Err(bad());
                };
                if tag == "word" {
                    out.push((
                        int(part(&word, "field")?)? as usize,
                        int(part(&word, "value")?)? as u16,
                    ));
                }
            }
            Ok(out)
        };
        let mut sources = Vec::new();
        for (entry, source) in list(part(result, "sources")?)?.into_iter().enumerate() {
            let Value::Variant(tag, sounds) = source else {
                return Err(bad());
            };
            if tag != "sounds" {
                continue;
            }
            let rank =
                [Rank::Autopilot, Rank::Show, Rank::Manual][int(part(&sounds, "rank")?)? as usize];
            sources.push(Source {
                entry: u32::try_from(entry).map_err(|_| bad())?,
                rank,
                order: int(part(&sounds, "order")?)? as u64,
                offers: words(part(&sounds, "offers")?)?,
            });
        }
        let mut raw = BTreeMap::new();
        for hold in list(part(result, "raw")?)? {
            let Value::Variant(tag, held) = hold else {
                return Err(bad());
            };
            if tag == "held" {
                // Two holds of one channel: the lower place in the list stays.
                raw.entry(int(part(&held, "channel")?)? as u32)
                    .or_insert(int(part(&held, "byte")?)? as u8);
            }
        }
        let Value::Bool(blackout) = part(result, "blackout")? else {
            return Err(bad());
        };
        let mixed = mix::frame(
            &self.program.patch,
            &sources,
            &raw,
            int(part(result, "master")?)? as u8,
            blackout,
            &words(part(result, "identify")?)?,
        );
        Ok((0..self.program.space)
            .map(|at| mixed.get(&at).copied().unwrap_or((0, Tag::Rest)))
            .collect())
    }
}
