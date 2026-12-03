//! The machine: one wake, the order of its entries, an instant, a swap and the Mixer
//! (`semantics.md`, parts F and S). The machine checks three laws in each instant: the count
//! is at most its bound, each cell has a value of its type, and the named values are at
//! most the work memory.

use crate::kernel::{
    Cells, Env, Scope, Type, Value, check, eval, exec, fits, size, value_size, within,
};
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
/// A bundle takes one place for each of its items, and one place when it has none.
pub const MOST_COMMANDS: usize = 256;
pub const MOST_BEATS: usize = 8;
pub const MOST_READINGS: usize = 2;
pub const MOST_SWAPS: usize = 2;
/// The most releases that the engine can owe: each has a kept place of a command (K4).
pub const MOST_OWED: usize = 256;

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
    /// For each field number of the old patch: its number in the new patch, or None: gone.
    pub fields: Vec<Option<usize>>,
    /// The bound of the count of the swap, and of its work memory. Both are known off the tick.
    pub bound: u128,
    pub work: u128,
}

pub enum Entry {
    Item {
        stamp: i128,
        /// The name of a port, or an OSC address pattern for the names of the ports.
        port: String,
        value: Value,
        /// The release that the adapter sends when this hold ends (K4): a port and a value.
        owes: Option<(String, Value)>,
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

/// Where an entry came from: the trace has it for each record of the entry.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct From {
    pub queue: u32,
    /// The count of the entries of its queue, from 1: the receipt of a swap.
    pub serial: u64,
    /// The stamp as it came, before the arrival of the entry before it raised it.
    pub stamp: i128,
    pub tag: Option<i128>,
}

/// A scheduled bundle that the machine accepted: each item is the name of a port and a
/// value that the program takes.
struct Held {
    tag: i128,
    place: u64,
    from: From,
    items: Vec<(String, Value)>,
}

/// One record in the trace of a wake.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Ran {
    pub at: i128,
    pub sent: i128,
    /// The port, or a word of `program::TRACE_WORDS`.
    pub what: String,
    pub count: u128,
    pub from: From,
}

pub struct Machine {
    pub program: Program,
    pub cells: Cells<Value>,
    /// The time of the last instant of an entry. A frame does not change it.
    pub now: i128,
    /// The frame time of the last frame, 0 before the first one.
    pub shown: i128,
    /// The number of wakes so far. No program can read it.
    pub n: u64,
    store: Vec<Held>,
    pub places: usize,
    serial: BTreeMap<u32, u64>,
    /// The arrival of the last entry of each queue: it stays from wake to wake.
    floor: BTreeMap<u32, i128>,
    /// The releases that the engine owes: (queue, port, value).
    pub owed: Vec<(u32, String, Value)>,
    /// The program made a frame.
    used: bool,
    /// The program came by a swap, and ran no instant and made no frame since.
    fresh: bool,
    /// The receipt and the token of the swap that brought the program. None for the first one.
    token: Option<(u64, u64)>,
    /// refused-item, refused-bundle, refused-swap, held, replaced, late
    pub counts: BTreeMap<&'static str, u64>,
    /// The last wake: each instant, in order.
    pub log: Vec<Ran>,
    /// The last wake: each instant, each refusal, each held bundle and each late entry.
    pub trace: Vec<Ran>,
    /// The last wake: (receipt, token of a swap, `refused`, `replaced` or `runs`).
    pub reports: Vec<(u64, u64, &'static str)>,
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

/// An OSC 1.0 address pattern against one name: `?`, `*`, `[a-z]`, `[!a]`, `{one,two}`.
/// `?` and `*` do not go over a `/`.
pub fn matches(pattern: &[u8], name: &[u8]) -> bool {
    let Some((&first, rest)) = pattern.split_first() else {
        return name.is_empty();
    };
    match first {
        b'*' => (0..=name.len())
            .take_while(|&i| i == 0 || name[i - 1] != b'/')
            .any(|i| matches(rest, &name[i..])),
        b'?' => name.first().is_some_and(|&c| c != b'/') && matches(rest, &name[1..]),
        b'[' => {
            let (Some(end), Some((&c, after))) =
                (rest.iter().position(|&c| c == b']'), name.split_first())
            else {
                return false;
            };
            let (not, set) = match rest[..end].split_first() {
                Some((b'!', set)) => (true, set),
                _ => (false, &rest[..end]),
            };
            let (mut hit, mut i) = (false, 0);
            while i < set.len() {
                if i + 2 < set.len() && set[i + 1] == b'-' {
                    hit |= set[i] <= c && c <= set[i + 2];
                    i += 3;
                } else {
                    hit |= set[i] == c;
                    i += 1;
                }
            }
            hit != not && matches(&rest[end + 1..], after)
        }
        b'{' => rest.iter().position(|&c| c == b'}').is_some_and(|end| {
            rest[..end]
                .split(|&c| c == b',')
                .any(|one| name.starts_with(one) && matches(&rest[end + 1..], &name[one.len()..]))
        }),
        c => name.first() == Some(&c) && matches(rest, &name[1..]),
    }
}

/// The type with the field numbers of a patch of `fields` fields.
fn renumbered(t: &Type, fields: usize) -> Type {
    let each = |parts: &[(String, Type)]| {
        parts
            .iter()
            .map(|(name, t)| (name.clone(), renumbered(t, fields)))
            .collect()
    };
    match t {
        Type::Field(_) => Type::Field(fields),
        Type::Rec(parts) => Type::Rec(each(parts)),
        Type::Variant(tags) => Type::Variant(each(tags)),
        Type::Arr(n, item) => Type::Arr(*n, Box::new(renumbered(item, fields))),
        other => other.clone(),
    }
}

/// The value with each field number as the new patch has it. None: a field in it is gone.
/// An offer for a field that is gone is a gap, and only an offer has a field.
fn translated(v: &Value, t: &Type, fields: &[Option<usize>]) -> Option<Value> {
    Some(match (v, t) {
        (Value::Int(old), Type::Field(_)) => {
            Value::Int((*fields.get(usize::try_from(*old).ok()?)?)? as i128)
        }
        (Value::Rec(parts), Type::Rec(types)) => Value::Rec(
            parts
                .iter()
                .zip(types)
                .map(|((name, v), (_, t))| Some((name.clone(), translated(v, t, fields)?)))
                .collect::<Option<_>>()?,
        ),
        (Value::Arr(items), Type::Arr(_, t)) => Value::Arr(
            items
                .iter()
                .map(|v| translated(v, t, fields))
                .collect::<Option<_>>()?,
        ),
        (Value::Variant(name, payload), Type::Variant(tags)) => {
            let t = &tags.iter().find(|(n, _)| n == name)?.1;
            match translated(payload, t, fields) {
                Some(payload) => Value::Variant(name.clone(), Box::new(payload)),
                None if tags
                    .iter()
                    .any(|(n, t)| n == "gap" && *t == crate::kernel::unit()) =>
                {
                    Value::Variant("gap".into(), Box::new(Value::Rec(Vec::new())))
                }
                None => return None,
            }
        }
        _ => v.clone(),
    })
}

/// Checks a swap against the program that it replaces, for a store of `places` places.
/// Off the tick: an error changes nothing.
pub fn prepare(old: &Program, to: Program, map: &[Sexp], token: u64, places: usize) -> Res<Swap> {
    let add = crate::kernel::add;
    let (had, have) = (old.patch.fields.len(), to.patch.fields.len());
    // The same number is the same field, but for the numbers that the map states.
    let mut fields: Vec<Option<usize>> = (0..had).map(|k| Some(k).filter(|k| *k < have)).collect();
    let mut stated: Vec<usize> = Vec::new();
    for entry in map
        .iter()
        .filter(|e| e.form().is_ok_and(|f| f.0 == "fields"))
    {
        for pair in &entry.list()?[1..] {
            let [from, new] = pair.list()? else {
                return Err(format!(
                    "fields: expected (old new) or (old gone), found {pair}"
                ));
            };
            let from = from.atom()?.parse::<usize>().ok().filter(|k| *k < had);
            let from = from.ok_or_else(|| format!("fields: the old patch has no field {pair}"))?;
            if stated.contains(&from) {
                return Err(format!("fields: the old field {from} is there twice"));
            }
            stated.push(from);
            fields[from] = match new.atom()? {
                "gone" => None,
                new => Some(
                    new.parse::<usize>()
                        .ok()
                        .filter(|k| *k < have)
                        .ok_or_else(|| format!("fields: the new patch has no field {pair}"))?,
                ),
            };
        }
    }
    if let Some(lost) = (have..had).find(|k| !stated.contains(k)) {
        return Err(format!(
            "fields: the new patch has no field {lost}: the map must give its new number, or gone"
        ));
    }
    // The map reads the old cells with their fields as the new patch numbers them.
    let old_cells: Cells<Type> = old
        .cell_types()
        .into_iter()
        .map(|(key, t)| (key, renumbered(&t, have)))
        .collect();
    let new_cells = to.cell_types();
    let mut out: Vec<(Key, How)> = Vec::new();
    // The swap, `each` of the old program, each held bundle and item, each owed release.
    let mut bound = add(&[
        1,
        old.each_bound,
        (places as u128)
            .checked_mul(add(&[2, old.largest_port])?)
            .ok_or("a bound does not fit 128 bits")?,
        MOST_OWED as u128 * add(&[1, old.largest_port])?,
    ])?;
    for entry in map
        .iter()
        .filter(|e| !e.form().is_ok_and(|f| f.0 == "fields"))
    {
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
        bound = add(&[bound, 1, size(want)?])?;
        // A cell with one identity in both programs is kept (K5). When its old values do
        // not all fit the new type, a value that fits is kept, and `convert` gives the rest.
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
                bound = add(&[bound, c])?;
                How::Convert(e.clone())
            }
        };
        out.push((key, how));
    }
    if out.len() != new_cells.len() {
        return Err("the map does not name each cell of the new program".into());
    }
    // The work memory of the swap: as for an instant (`semantics.md`, part C).
    let mut largest = old.largest_port.max(bound);
    for t in old_cells.values().chain(new_cells.values()) {
        largest = largest.max(size(t)?);
    }
    let work = bound
        .checked_mul(add(&[1, largest])?)
        .ok_or("the bound of the memory does not fit 128 bits")?;
    Ok(Swap {
        token,
        from: old.id.clone(),
        to,
        map: out,
        fields,
        bound,
        work,
    })
}

/// The four times of an instant.
#[derive(Clone, Copy)]
struct Times {
    at: i128,
    sent: i128,
    wake: i128,
    shown: i128,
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
    let mut env = Env {
        cells,
        ..Env::default()
    };
    for (name, time) in [
        ("at", times.at),
        ("sent", times.sent),
        ("wake", times.wake),
        ("shown", times.shown),
    ] {
        env.vars.push((name.to_string(), Value::Int(time)));
    }
    let base = env.vars.len();
    let d = &program.defs;
    for block in &program.blocks {
        env.block = Some(block.name.clone());
        exec(d, &mut env, &block.each)?;
        if let Some((port, value)) = item
            && let Some((var, stmts)) = block.on.get(port)
        {
            env.name(var, value.clone());
            exec(d, &mut env, stmts)?;
            env.vars.truncate(base);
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
    if env.peak > program.memory.1 {
        return Err(format!(
            "LAW: the named values of an instant hold {} integers, more than the work memory {}",
            env.peak, program.memory.1
        ));
    }
    Ok((env.cells, env.count, out))
}

enum Event {
    Arrives(u32, Entry),
    /// A held bundle is due: its place and its serial name it in the store.
    Due,
}

impl Machine {
    pub fn start(program: Program, places: usize) -> Machine {
        let cells = program.start();
        Machine {
            program,
            cells,
            now: 0,
            shown: 0,
            n: 0,
            store: Vec::new(),
            places,
            serial: BTreeMap::new(),
            floor: BTreeMap::new(),
            owed: Vec::new(),
            used: false,
            fresh: false,
            token: None,
            counts: BTreeMap::new(),
            log: Vec::new(),
            trace: Vec::new(),
            reports: Vec::new(),
        }
    }

    pub fn add(&mut self, name: &'static str) {
        *self.counts.entry(name).or_default() += 1;
    }

    /// A count and a record in the trace, for an entry that is not an instant.
    fn note(&mut self, name: &'static str, times: Times, from: From) {
        self.add(name);
        self.trace.push(Ran {
            at: times.at,
            sent: times.sent,
            what: name.to_string(),
            count: 0,
            from,
        });
    }

    fn accepts(&self, port: &str, value: &Value) -> bool {
        self.program.ports.get(port).is_some_and(|t| fits(value, t))
    }

    /// The items as the ports that take them. A name with `*`, `?`, `[` or `{` is an OSC
    /// address pattern: each port that it matches gets the value, in the byte order of the
    /// names. None: a name matches no port, or one port does not take its value. So a
    /// message and a bundle are whole.
    fn resolved(&self, items: &[(String, Value)]) -> Option<Vec<(String, Value)>> {
        let mut out = Vec::new();
        for (name, value) in items {
            let ports: Vec<&String> = if name.contains(['*', '?', '[', '{']) {
                let hit = |port: &&String| matches(name.as_bytes(), port.as_bytes());
                self.program.ports.keys().filter(hit).collect()
            } else {
                self.program
                    .ports
                    .keys()
                    .filter(|port| *port == name)
                    .collect()
            };
            if ports.is_empty() || !ports.iter().all(|port| self.accepts(port, value)) {
                return None;
            }
            out.extend(ports.into_iter().map(|port| (port.clone(), value.clone())));
        }
        Some(out)
    }

    /// The instant of one item.
    fn item(&mut self, times: Times, from: From, port: &str, value: &Value) -> Res<()> {
        (self.now, self.fresh) = (times.at, false);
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
        let ran = Ran {
            at: times.at,
            sent: times.sent,
            what: port.to_string(),
            count,
            from,
        };
        self.log.push(ran.clone());
        self.trace.push(ran);
        Ok(())
    }

    /// The instants of one entry: each item, in packet order, with the same times.
    fn items(&mut self, times: Times, from: From, items: &[(String, Value)]) -> Res<()> {
        if times.at > times.sent {
            // A cutoff took it after an instant of a later time ran (N7). It is not held back.
            self.note("late", times, from);
        }
        for (port, value) in items {
            self.item(times, from, port, value)?;
        }
        Ok(())
    }

    fn swap(&mut self, times: Times, from: From, swap: Swap) -> Res<()> {
        // What the machine accepted stays whole in the new program: each item of a held
        // bundle and each owed release, with its fields as the new patch numbers them.
        let moved = |port: &String, value: &Value| -> Option<Value> {
            let value = translated(value, self.program.ports.get(port)?, &swap.fields)?;
            swap.to
                .ports
                .get(port)
                .is_some_and(|t| fits(&value, t))
                .then_some(value)
        };
        let store: Option<Vec<Vec<Value>>> = self
            .store
            .iter()
            .map(|held| held.items.iter().map(|(p, v)| moved(p, v)).collect())
            .collect();
        let owed: Option<Vec<Value>> = self.owed.iter().map(|(_, p, v)| moved(p, v)).collect();
        // A refused swap changes nothing: not the cells, and not `now`.
        let (Some(store), Some(owed), true) = (store, owed, swap.from == self.program.id) else {
            self.note("refused-swap", times, from);
            self.reports.push((from.serial, swap.token, "refused"));
            return Ok(());
        };
        if times.at > times.sent {
            self.note("late", times, from);
        }
        self.now = times.at;
        // The old program goes to the time of the swap. Then the map reads its cells. A
        // program that a swap brought, and that ran no instant and made no frame, takes no
        // step: two swaps with nothing between them are the two maps in turn.
        let cells = std::mem::take(&mut self.cells);
        let (old, each, _) = if self.fresh {
            (cells, 0, None)
        } else {
            blocks(&self.program, cells, times, None, false)?
        };
        let types = self.program.cell_types();
        let mut env = Env::default();
        for (key, v) in old {
            let v = translated(&v, &types[&key], &swap.fields).ok_or("a field outside an offer")?;
            env.old.insert(key, v);
        }
        env.count = 1 + each;
        for (held, new) in self.store.iter_mut().zip(store) {
            env.count += 1;
            for (item, new) in held.items.iter_mut().zip(new) {
                env.count += 1 + value_size(&new);
                item.1 = new;
            }
        }
        for (one, new) in self.owed.iter_mut().zip(owed) {
            env.count += 1 + value_size(&new);
            one.2 = new;
        }
        let wanted = swap.to.cell_types();
        let mut cells = swap.to.start();
        for (key, how) in &swap.map {
            let v = match (how, env.old.get(key)) {
                (How::Start, _) => cells[key].clone(),
                (How::Keep, _) => env.old[key].clone(),
                // The same cell with a value that fits the new type: that value stays.
                (How::Convert(_), Some(old)) if fits(old, &wanted[key]) => old.clone(),
                (How::Convert(e), _) => eval(&swap.to.defs, &mut env, e)?,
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
        if env.peak > swap.work {
            return Err("LAW: the named values of a swap are more than its work memory".into());
        }
        if !self.used {
            self.add("replaced");
            if let Some((receipt, token)) = self.token {
                self.reports.push((receipt, token, "replaced"));
            }
        }
        let ran = Ran {
            at: times.at,
            sent: times.sent,
            what: "swap".into(),
            count: env.count,
            from,
        };
        self.log.push(ran.clone());
        self.trace.push(ran);
        (self.program, self.cells, self.used) = (swap.to, cells, false);
        (self.token, self.fresh) = (Some((from.serial, swap.token)), true);
        Ok(())
    }

    /// Wake N: the entries that the cutoff took, by queue, then the frame for `time`.
    /// `INPUT`: the entries are more than one wake takes. The machine did not change.
    pub fn wake(&mut self, time: i128, mut taken: Vec<(u32, Vec<Entry>)>) -> Res<Vec<(u8, Tag)>> {
        let places = |entry: &Entry| match entry {
            Entry::Bundle { items, .. } => items.len().clamp(1, MOST_COMMANDS),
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
        self.trace.clear();
        self.reports.clear();
        let wake = time.clamp(0, MOST);
        // The order in which the queues are listed has no effect.
        taken.sort_by_key(|(queue, _)| place(*queue));
        // One order for each thing that happens: (time, place of the queue, serial). An entry
        // arrives at its arrival. A held bundle is due at its tag.
        let mut events: BTreeMap<(i128, u64, u64), (From, Event)> = BTreeMap::new();
        for (queue, entries) in taken {
            for entry in entries {
                let serial = self.serial.entry(queue).or_default();
                *serial += 1;
                let (stamp, tag) = match &entry {
                    Entry::Bundle { stamp, tag, .. } => (*stamp, *tag),
                    Entry::Item { stamp, .. } | Entry::Swap { stamp, .. } => (*stamp, None),
                };
                // The arrival: not less than the arrival before it in its queue, in each wake.
                let floor = self.floor.entry(queue).or_insert(stamp);
                *floor = (*floor).max(stamp);
                let from = From {
                    queue,
                    serial: *serial,
                    stamp,
                    tag,
                };
                events.insert(
                    (*floor, place(queue), *serial),
                    (from, Event::Arrives(queue, entry)),
                );
            }
        }
        for held in self.store.iter().filter(|held| held.tag <= time) {
            events.insert(
                (held.tag, held.place, held.from.serial),
                (held.from, Event::Due),
            );
        }
        while let Some(((effective, place, serial), (from, event))) = events.pop_first() {
            let sent = effective.clamp(0, MOST);
            let times = Times {
                at: sent.max(self.now),
                sent,
                wake,
                shown: self.shown,
            };
            match event {
                Event::Due => {
                    let at = self
                        .store
                        .iter()
                        .position(|held| (held.place, held.from.serial) == (place, serial))
                        .ok_or("a due bundle is not in the store")?;
                    let held = self.store.remove(at);
                    self.items(times, from, &held.items)?;
                }
                Event::Arrives(queue, Entry::Swap { swap, .. }) if queue != PROGRAMS => {
                    self.note("refused-swap", times, from);
                    self.reports.push((from.serial, swap.token, "refused"));
                }
                Event::Arrives(_, Entry::Swap { swap, .. }) => self.swap(times, from, *swap)?,
                Event::Arrives(queue, Entry::Item { .. }) if queue == PROGRAMS => {
                    self.note("refused-item", times, from)
                }
                Event::Arrives(queue, Entry::Bundle { ref items, .. })
                    if queue == PROGRAMS || items.len() > MOST_COMMANDS =>
                {
                    self.note("refused-bundle", times, from)
                }
                Event::Arrives(
                    queue,
                    Entry::Item {
                        port, value, owes, ..
                    },
                ) => {
                    let items = self.resolved(&[(port, value)]);
                    // A hold is taken with its release, or not at all.
                    let release = owes.as_ref().is_none_or(|(port, value)| {
                        self.accepts(port, value) && self.owed.len() < MOST_OWED
                    });
                    let (Some(items), true) = (items, release) else {
                        self.note("refused-item", times, from);
                        continue;
                    };
                    // The release that the engine owed came: its kept place is free again.
                    if let [(port, value)] = items.as_slice()
                        && let Some(at) = self
                            .owed
                            .iter()
                            .position(|(q, p, v)| (*q, p, v) == (queue, port, value))
                    {
                        self.owed.remove(at);
                    }
                    if let Some((port, value)) = owes {
                        self.owed.push((queue, port, value));
                    }
                    self.items(times, from, &items)?;
                }
                Event::Arrives(_, Entry::Bundle { tag, items, .. }) => {
                    // The program in force takes each item, or the bundle is refused whole
                    // now: a bundle that is not accepted takes no place of the store.
                    let Some(items) = self.resolved(&items) else {
                        self.note("refused-bundle", times, from);
                        continue;
                    };
                    let Some(tag) = tag.filter(|tag| *tag > effective) else {
                        self.items(times, from, &items)?;
                        continue;
                    };
                    // A scheduled bundle has its places from its arrival to its tag: one for
                    // each item, and one when it has no item.
                    let used: usize = self
                        .store
                        .iter()
                        .filter(|held| held.tag > effective)
                        .map(|held| held.items.len().max(1))
                        .sum();
                    if used + items.len().max(1) > self.places {
                        self.note("refused-bundle", times, from);
                        continue;
                    }
                    self.note("held", times, from);
                    if tag <= time {
                        events.insert((tag, place, serial), (from, Event::Due));
                    }
                    self.store.push(Held {
                        tag,
                        place,
                        from,
                        items,
                    });
                }
            }
        }
        // The frame instant runs on a copy of the cells. No frame changes a cell or `now`.
        let at = wake.max(self.now);
        let times = Times {
            at,
            sent: at,
            wake,
            shown: self.shown,
        };
        let (_, count, result) = blocks(&self.program, self.cells.clone(), times, None, true)?;
        let count = count + 1;
        if count > self.program.frame_bound {
            return Err(format!(
                "LAW: the count {count} of a frame instant is more than its bound {}",
                self.program.frame_bound
            ));
        }
        let ran = Ran {
            at,
            sent: at,
            what: "frame".into(),
            count,
            from: From::default(),
        };
        self.log.push(ran.clone());
        self.trace.push(ran);
        self.fresh = false;
        if !self.used {
            self.used = true;
            if let Some((receipt, token)) = self.token {
                self.reports.push((receipt, token, "runs"));
            }
        }
        // The next wake reads the time of this frame as `shown`. No cell holds it.
        self.shown = wake;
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
            // Two holds of one channel: the lower place in the list stays.
            if tag == "held" {
                raw.entry(int(part(&held, "channel")?)? as u32)
                    .or_insert(int(part(&held, "byte")?)? as u8);
            } else if tag == "dimmed" {
                // The slot of a virtual dimmer is a place only in this patch. A dimmer that
                // the patch does not have is not there: its level stays 255.
                let at = self.program.space + int(part(&held, "slot")?)? as u32;
                if self.program.patch.channels.contains_key(&at) {
                    raw.entry(at).or_insert(int(part(&held, "byte")?)? as u8);
                }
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
