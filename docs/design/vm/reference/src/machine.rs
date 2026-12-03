//! The machine: one wake, the order of its items, an instant, a swap and the Mixer
//! (`semantics.md`, parts F and S). The machine checks two laws in each instant: the count
//! is at most its bound, and each cell has a value of its type.

use crate::kernel::{
    Cells, Env, Scope, Type, Value, check, eval, exec, fits, size, value_size, within,
};
use crate::mix::{self, Rank, SLOTS, Source, Tag};
use crate::program::{MOST, Program};
use crate::sexp::{Res, Sexp};
use std::collections::BTreeMap;

/// A cell by the name of its block and its own name.
pub type Key = (String, String);

pub enum How {
    Keep,
    Start,
    Convert(Sexp),
}

/// A program swap that `prepare` accepted.
pub struct Swap {
    pub from: String,
    pub to: Program,
    pub map: Vec<(Key, How)>,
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
    queue: u32,
    serial: u64,
    items: Vec<(String, Value)>,
}

pub struct Machine {
    pub program: Program,
    pub cells: Cells<Value>,
    /// The time of the last instant.
    pub now: i128,
    /// The number of the last wake.
    pub n: i128,
    store: Vec<Held>,
    places: usize,
    serial: BTreeMap<u32, u64>,
    /// The program made a frame.
    used: bool,
    /// refused-item, refused-bundle, refused-swap, held, replaced
    pub counts: BTreeMap<&'static str, u64>,
    /// The last wake: (time, port or "swap", count) of each instant, in order.
    pub log: Vec<(i128, String, u128)>,
}

/// The place of a queue in the order of a wake at equal effective times: the command
/// queues (2 and up) by their number, then the beat queue (0), then the reading queue (1).
/// So a command goes before a beat (`contract.md`, N5; O1).
fn place(queue: u32) -> u64 {
    if queue >= 2 {
        u64::from(queue)
    } else {
        u64::from(u32::MAX) + 1 + u64::from(queue)
    }
}

/// Checks a swap against the program that it replaces. Off the tick: an error changes nothing.
pub fn prepare(old: &Program, to: Program, map: &[Sexp]) -> Res<Swap> {
    let (old_cells, new_cells) = (old.cell_types(), to.cell_types());
    let (mut out, mut bound): (Vec<(Key, How)>, u128) = (Vec::new(), 0);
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
        bound += 1 + size(want)?;
        let how = match how {
            Sexp::Atom(word) if word == "start" => How::Start,
            Sexp::Atom(word) if word == "keep" => {
                if !old_cells.get(&key).is_some_and(|have| within(have, want)) {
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
                bound += c;
                How::Convert(e.clone())
            }
        };
        out.push((key, how));
    }
    if out.len() != new_cells.len() {
        return Err("the map does not name each cell of the new program".into());
    }
    Ok(Swap {
        from: old.name.clone(),
        to,
        map: out,
        bound,
    })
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
            counts: BTreeMap::new(),
            log: Vec::new(),
        }
    }

    fn add(&mut self, name: &'static str) {
        *self.counts.entry(name).or_default() += 1;
    }

    /// One instant: each block in the written order, `each` and then the statements of the port.
    fn instant(&mut self, at: i128, port: &str, value: Value, result: bool) -> Res<Option<Value>> {
        if !self
            .program
            .ports
            .get(port)
            .is_some_and(|t| fits(&value, t))
            || (port == "frame") != result
        {
            self.add("refused-item");
            return Ok(None);
        }
        self.now = at;
        let base = vec![
            ("at".to_string(), Value::Int(at)),
            ("n".to_string(), Value::Int(self.n)),
        ];
        let mut env = Env {
            vars: base.clone(),
            cells: std::mem::take(&mut self.cells),
            ..Env::default()
        };
        let d = &self.program.defs;
        for block in &self.program.blocks {
            env.block = Some(block.name.clone());
            exec(d, &mut env, &block.each)?;
            if let Some((var, stmts)) = block.on.get(port) {
                env.vars.push((var.clone(), value.clone()));
                exec(d, &mut env, stmts)?;
                env.vars.truncate(base.len());
            }
        }
        env.block = None;
        let out = if result {
            Some(eval(d, &mut env, &self.program.result)?)
        } else {
            None
        };
        self.cells = env.cells;
        if env.count > self.program.bound[port] {
            return Err(format!(
                "LAW: the count {} of an instant of {port} is more than its bound {}",
                env.count, self.program.bound[port]
            ));
        }
        for (key, t) in self.program.cell_types() {
            if !fits(&self.cells[&key], &t) {
                return Err(format!(
                    "LAW: the cell {} {} has a value outside its type",
                    key.0, key.1
                ));
            }
        }
        self.log.push((at, port.to_string(), env.count));
        Ok(Some(out.unwrap_or(Value::Bool(true))))
    }

    fn swap(&mut self, swap: Swap) -> Res<()> {
        if swap.from != self.program.name {
            self.add("refused-swap");
            return Ok(());
        }
        let mut env = Env {
            old: std::mem::take(&mut self.cells),
            ..Env::default()
        };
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
        if env.count > swap.bound {
            return Err(format!(
                "LAW: the count {} of a swap is more than its bound {}",
                env.count, swap.bound
            ));
        }
        if !self.used {
            self.add("replaced");
        }
        self.log.push((self.now, "swap".into(), env.count));
        (self.program, self.cells, self.used) = (swap.to, cells, false);
        Ok(())
    }

    /// Wake N: the items that the cutoff took, by queue, then the frame for `time`.
    pub fn wake(&mut self, time: i128, taken: Vec<(u32, Vec<Entry>)>) -> Res<Vec<(u8, Tag)>> {
        self.n += 1;
        self.log.clear();
        // (effective time, place of the queue, serial) -> the entry
        let mut due: BTreeMap<(i128, u64, u64), Entry> = BTreeMap::new();
        for (queue, entries) in taken {
            let mut floor = i128::MIN;
            for entry in entries {
                let serial = self.serial.entry(queue).or_default();
                *serial += 1;
                let serial = *serial;
                let (stamp, tag) = match &entry {
                    Entry::Bundle { stamp, tag, .. } => (*stamp, *tag),
                    Entry::Item { stamp, .. } | Entry::Swap { stamp, .. } => (*stamp, None),
                };
                if let (Some(tag), true) = (tag, tag.is_some_and(|tag| tag > time)) {
                    if let Entry::Bundle { items, .. } = entry {
                        if self.store.len() < self.places {
                            self.store.push(Held {
                                tag,
                                queue,
                                serial,
                                items,
                            });
                            self.add("held");
                        } else {
                            self.add("refused-bundle");
                        }
                    }
                    continue;
                }
                let effective = stamp.max(tag.unwrap_or(stamp));
                floor = floor.max(effective);
                due.insert((floor, place(queue), serial), entry);
            }
        }
        let (ready, wait): (Vec<Held>, Vec<Held>) = std::mem::take(&mut self.store)
            .into_iter()
            .partition(|held| held.tag <= time);
        self.store = wait;
        for held in ready {
            due.insert(
                (held.tag, place(held.queue), held.serial),
                Entry::Bundle {
                    stamp: held.tag,
                    tag: None,
                    items: held.items,
                },
            );
        }
        for ((effective, _, _), entry) in due {
            let at = effective.max(self.now).min(MOST);
            match entry {
                Entry::Item { port, value, .. } => {
                    self.instant(at, &port, value, false)?;
                }
                Entry::Bundle { items, .. } => {
                    for (port, value) in items {
                        self.instant(at, &port, value, false)?;
                    }
                }
                Entry::Swap { swap, .. } => self.swap(*swap)?,
            }
        }
        let at = time.max(self.now).min(MOST);
        let result = self
            .instant(at, "frame", Value::Rec(Vec::new()), true)?
            .ok_or("no frame")?;
        self.used = true;
        self.mix(&result)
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
        let mut sources = Vec::new();
        for (entry, source) in list(part(result, "sources")?)?.into_iter().enumerate() {
            let Value::Variant(tag, sounds) = source else {
                return Err(bad());
            };
            if tag != "sounds" {
                continue;
            }
            let mut offers = BTreeMap::new();
            for offer in list(part(&sounds, "offers")?)? {
                let Value::Variant(tag, word) = offer else {
                    return Err(bad());
                };
                if tag == "word" {
                    // Two offers of one source for one field: the later place in its list stays.
                    offers.insert(
                        self.program.fields[int(part(&word, "field")?)? as usize],
                        int(part(&word, "value")?)? as u16,
                    );
                }
            }
            let rank =
                [Rank::Autopilot, Rank::Show, Rank::Manual][int(part(&sounds, "rank")?)? as usize];
            sources.push(Source {
                entry: entry as u16,
                rank,
                order: int(part(&sounds, "order")?)? as u64,
                offers,
            });
        }
        let mut raw = BTreeMap::new();
        for hold in list(part(result, "raw")?)? {
            let Value::Variant(tag, held) = hold else {
                return Err(bad());
            };
            if tag == "held" {
                // Two holds of one channel: the later place in the list stays.
                raw.insert(
                    int(part(&held, "channel")?)? as u32,
                    int(part(&held, "byte")?)? as u8,
                );
            }
        }
        let mut levels = [255u8; SLOTS];
        for (slot, level) in list(part(result, "levels")?)?.into_iter().enumerate() {
            levels[slot] = int(level)? as u8;
        }
        let mixed = mix::frame(&self.program.patch, &sources, &raw, levels);
        Ok((0..self.program.space)
            .map(|at| mixed.get(&at).copied().unwrap_or((0, Tag::Rest)))
            .collect())
    }
}

/// The type of a port, for the tests.
pub fn port_type<'p>(program: &'p Program, port: &str) -> Option<&'p Type> {
    program.ports.get(port)
}
