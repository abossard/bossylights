//! The machine: one wake, the order of its entries, an instant, a swap and the Mixer
//! (`semantics.md`, parts F and S). The machine checks three laws in each instant: the count
//! is at most its bound, each cell has a value of its type, and the named values are at
//! most the work memory.

use crate::input_detail::{COPY_UNITS, Detail, PACKET_UNITS};
use crate::kernel::{
    Cells, Counted, Env, Numbers, Scope, Type, Value, add, check, eval, exec, fits, fits_as,
    padded, size, trimmed, value_size, within, zero,
};
use crate::mix::{self, Rank, Source, Tag};
use crate::output_reports::Queue;
use crate::output_trace::{OutputTrace, OutputTraceBuffer, TraceLimits, WrittenOutputTrace};
use crate::program::{MOST, Program, numbers};
use crate::sexp::{Res, Sexp};
use crate::today::{Claim, DeskPlace, PressGrowth, choose_slot, only_grows, slots};
use std::collections::BTreeMap;

/// A cell by the name of its block and its own name.
pub type Key = (String, String);

/// The queues with a fixed number. Each queue from 3 up is the queue of one command input.
pub const BEATS: u32 = 0;
pub const READINGS: u32 = 1;
pub const PROGRAMS: u32 = 2;
/// The report queue of the outputs: what an adapter knows of its output (K7). Its entries
/// take no place of a command, so a full command queue refuses no report (round 6, B09).
pub const REPORTS: u32 = u32::MAX;

/// The most that one wake takes (`contract.md`, K4): places of commands, beats, readings.
/// A bundle takes one place for each of its items, and one place when it has none.
pub const MOST_COMMANDS: usize = 256;
pub const MOST_BEATS: usize = 8;
pub const MOST_READINGS: usize = 2;
pub const MOST_SWAPS: usize = 2;
/// The number of places in the output report queue and the most reports one cutoff takes.
pub const MOST_REPORTS: usize = 64;
/// The most releases that the engine can owe: each has a kept place of a command (K4).
pub const MOST_OWED: usize = 256;
/// The most packets that the adapters refused and that one wake takes as entries (K4): the
/// places of the refusal queue. A packet above that is dropped and only counted.
pub const MOST_REFUSED: usize = 256;
/// Maximum address bytes retained in one input trace record.
pub const MOST_INPUT_ADDRESS_BYTES: usize = 65_535;

/// A release that the engine owes (K4).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Owed {
    due: Option<(i128, From, usize)>,
    pub queue: u32,
    /// The name or the pattern, and the value, as the hold stated them: they name the
    /// release when it comes.
    pub port: String,
    pub stated: Value,
    /// Each port that the release calls, with the value as the patch in force has it.
    pub calls: Vec<(String, Value)>,
}

#[derive(Clone)]
pub enum How {
    Keep,
    Start,
    Convert(Sexp),
}

/// A program swap that `prepare` accepted.
#[derive(Clone)]
pub struct Swap {
    /// The name that its sender gave to this swap: each report has it.
    pub token: u64,
    /// The whole text of the program that it replaces.
    pub from: String,
    pub to: Program,
    pub map: Vec<(Key, How)>,
    /// The bound of the count of the swap, and of its work memory. Both are known off the tick.
    pub bound: u128,
    pub work: u128,
}

/// When the final result was available to its producer and when it entered the queue.
/// A replay can have the result without a record of its publication time.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct OutputTimes {
    pub produced: i128,
    pub published: Option<i128>,
}

/// A report taken by the last cutoff. `None` means `NotKnown`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct OutputDelay {
    pub serial: u64,
    pub event: i128,
    pub times: OutputTimes,
    pub cutoff: i128,
    pub producer_wait: Option<i128>,
    pub queue_wait: Option<i128>,
}

#[derive(Clone)]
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
        /// For a message that states a hold: the place of the message in `items`, and the
        /// release that the adapter sends when the hold ends (K4; round 3, B08).
        owes: BTreeMap<usize, (String, Value)>,
    },
    Swap {
        stamp: i128,
        swap: Box<Swap>,
    },
    /// A packet that the adapter refused whole: it takes a serial and no place, and the
    /// trace has it (round 3, B17).
    Refused {
        stamp: i128,
        tag: Option<i128>,
    },
    /// An entry with what its adapter knows of it: `t1`, the time when the adapter got the
    /// message, and the time tag of its bundle as it was written, in units of 2^-32 s.
    /// The machine copies both to each record of the entry and reads neither (N3, P4;
    /// round 3, B16).
    Told {
        t1: Option<i128>,
        written: Option<u128>,
        output_times: Option<OutputTimes>,
        entry: Box<Entry>,
    },
}

/// A result cannot exist before `take` returns or before the device write completes.
/// Silence can include evidence from after the original event stamp.
fn report_produced(stamp: i128, value: &Value) -> i128 {
    let Value::Variant(tag, data) = value else {
        return stamp;
    };
    let Value::Rec(fields) = data.as_ref() else {
        return stamp;
    };
    let field = |name| {
        fields
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value)
    };
    if tag == "silent" {
        return match field("through") {
            Some(Value::Int(through)) if (0..=MOST).contains(through) => stamp.max(*through),
            _ => stamp,
        };
    }
    if tag != "outcome" {
        return stamp;
    }
    let mut produced = stamp;
    if let Some(Value::Int(t4)) = field("t4")
        && (0..=MOST).contains(t4)
    {
        produced = produced.max(*t4);
    }
    if let Some(Value::Variant(result, time)) = field("result")
        && result == "accepted"
        && let Value::Int(write) = time.as_ref()
        && (0..=MOST).contains(write)
    {
        produced = produced.max(*write);
    }
    produced
}

fn silence_evidence(value: &Value) -> Option<(i128, i128)> {
    let Value::Variant(tag, data) = value else {
        return None;
    };
    let ("silent", Value::Rec(fields)) = (tag.as_str(), data.as_ref()) else {
        return None;
    };
    let time = |key| {
        fields.iter().find_map(|(name, value)| match value {
            Value::Int(time) if name == key && (0..=MOST).contains(time) => Some(*time),
            _ => None,
        })
    };
    Some((time("eligible")?, time("through")?))
}

impl Entry {
    /// First time a cutoff can take this entry. Timing metadata does not change its turn.
    fn report_ready_at(&self) -> Res<i128> {
        let (entry, times) = match self {
            Self::Told {
                entry,
                output_times,
                ..
            } => (entry.as_ref(), *output_times),
            entry => (entry, None),
        };
        let (earliest, is_output) = match entry {
            Self::Item {
                stamp,
                port,
                value,
                owes: None,
            } if port == "output" => (report_produced(*stamp, value), true),
            Self::Item { stamp, .. }
            | Self::Bundle { stamp, .. }
            | Self::Swap { stamp, .. }
            | Self::Refused { stamp, .. } => (*stamp, false),
            Self::Told { .. } => return Err("INPUT: an entry is told two times".into()),
        };
        let Some(times) = times else {
            return Ok(earliest);
        };
        let ready = times.published.unwrap_or(times.produced);
        if !is_output
            || times.produced < earliest
            || !(0..=MOST).contains(&times.produced)
            || !(times.produced..=MOST).contains(&ready)
        {
            return Err("INPUT: invalid times of an output report".into());
        }
        Ok(ready)
    }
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
    /// What the adapter told with the entry. The machine reads neither.
    pub t1: Option<i128>,
    pub written: Option<u128>,
    pub output_times: Option<OutputTimes>,
}

/// A scheduled bundle that the machine accepted: each item is the name of a port and a
/// value that the program takes.
#[derive(Clone)]
struct Held {
    tag: i128,
    place: u64,
    from: From,
    items: Vec<(String, Value)>,
    /// Index of the original message for each resolved call. A pattern can match several ports.
    origins: Vec<usize>,
    /// One place for each message, and one when it has none (K4): not for each matched port.
    places: usize,
    /// The queue, and each message as it came with the release that it states.
    queue: u32,
    said: Vec<Message>,
    claims: Vec<Claim>,
}

#[derive(Clone)]
struct PublishedPresses {
    assignments: Vec<(Claim, usize)>,
    queue: u32,
    stamp: i128,
    places: usize,
    entry: Entry,
    claims: Vec<Claim>,
}

#[derive(Clone)]
struct PublishedGrowth {
    receipt: u64,
    stamp: i128,
    request: PressGrowth,
}

/// One message of a bundle as it came: its name and its value. `holds`: the release that
/// the engine owes from the turn in which the message runs. The place of that release is
/// kept from the turn in which the bundle is accepted.
#[derive(Clone)]
struct Message {
    port: String,
    value: Value,
    holds: Option<Owed>,
}

fn into_messages(items: Vec<(String, Value)>, holds: Vec<Option<Owed>>) -> Vec<Message> {
    items
        .into_iter()
        .zip(holds)
        .map(|((port, value), holds)| Message { port, value, holds })
        .collect()
}

impl Held {
    /// The holds of the bundle: each one keeps the place of its release.
    fn holds(&self) -> usize {
        self.said.iter().filter(|m| m.holds.is_some()).count()
    }
}

/// One record in the trace of a wake.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Ran {
    pub at: i128,
    pub sent: i128,
    /// The port, or a word of `program::TRACE_WORDS`.
    pub what: String,
    /// Why an entry was refused: one word. Empty for each other record.
    pub why: &'static str,
    pub count: u128,
    pub from: From,
    /// The value of one message, as it came.
    pub value: Option<Value>,
    pub input: Option<InputTrace>,
    /// For a swap that is refused with `room`: the cell and the path of the part that has
    /// no place, as words with a space between them. Empty for each other record.
    pub part: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum InputTrace {
    /// The original did not fit. The enclosing record still identifies the entry.
    Missing { index: Option<usize> },
    /// Each resolved call retains the address and, in a bundle, the original message index.
    Message {
        address: String,
        index: Option<usize>,
    },
    /// A refused bundle retains its messages in packet order, without resolving them again.
    Bundle(Vec<(String, Value)>),
}

#[derive(Clone)]
pub struct Machine {
    pub program: Program,
    pub cells: Cells<Value>,
    /// The time of the last instant of an entry. A frame does not change it.
    pub now: i128,
    /// The frame time of the last frame, 0 before the first one.
    pub shown: i128,
    // A machine input, not a cell. Commit consumes it; refusal keeps it.
    first_rows: Option<Value>,
    /// One bit per observed source in the last frame, before the Mixer. The adapter
    /// copies these bits with the frame and returns that copy with its result.
    pub offered: Vec<bool>,
    /// The number of wakes so far. No program can read it.
    pub n: u64,
    store: Vec<Held>,
    pub places: usize,
    serial: BTreeMap<u32, u64>,
    /// The arrival of the last entry of each queue: it stays from wake to wake.
    floor: BTreeMap<(u32, Option<i128>), i128>,
    /// The time and the queue place of the last turn. An entry with a turn before it is late.
    turn: (i128, u64),
    /// The count of the check of the entry of this turn, for a record of a refusal.
    weight: u128,
    /// The releases that the engine owes. Each one holds a place of the command queues.
    pub owed: Vec<Owed>,
    /// The program made a frame.
    used: bool,
    /// The program came by a swap, and ran no instant and made no frame since (round 4, B05).
    fresh: bool,
    /// The receipt and the token of the swap that brought the program. None for the first one.
    token: Option<(u64, u64)>,
    /// refused-item, refused-bundle, refused-swap, held, replaced, late
    pub counts: BTreeMap<&'static str, u64>,
    /// The counts of the programs: what the `count` statements added, for each name and
    /// index. No swap changes them, and no program reads them.
    pub tally: BTreeMap<(String, Option<u64>), u64>,
    /// The program queue (K5): the swaps that were published and that no wake took yet,
    /// each with its stamp. It has 2 places (round 3, B21).
    waiting: Vec<(i128, Swap)>,
    presses: Vec<PublishedPresses>,
    growth: Option<PublishedGrowth>,
    // Reports from the adapters that no cutoff took yet (outside the real-time core).
    pending_reports: Queue<(Option<i128>, Entry), MOST_REPORTS>,
    adapter_outputs: usize,
    open_producers: std::collections::BTreeSet<i128>,
    /// The count of the last wake: 1 and its count for each record of the trace, and the
    /// work that has no record of its own (part C; round 3, B18).
    pub spent: u128,
    /// The check of each entry that was taken, and the old values that an instant kept.
    checked: u128,
    /// The last wake: each instant, in order.
    pub log: Vec<Ran>,
    /// The last wake: each instant, each refusal, each held bundle and each late entry.
    pub trace: Vec<Ran>,
    output_trace: Option<OutputTraceBuffer>,
    details: BTreeMap<(u32, u64), Detail>,
    copy_limit: usize,
    copy_work: usize,
    /// The last wake: (receipt, token of a swap, `refused`, `replaced` or `runs`).
    pub reports: Vec<(u64, u64, &'static str)>,
}

// A wake may use the input handlers of one program, the held calls of a second,
// and the frame of a third. No whole-program total bounds all three terms.
#[derive(Default)]
struct WakeCosts {
    place: u128,
    due: u128,
    frame: u128,
    swaps: u128,
    release: u128,
}

impl WakeCosts {
    fn include(&mut self, program: &Program) {
        self.release = self.release.max(program.due_bound);
        self.place = self.place.max(program.place_bound);
        self.due = self.due.max(program.due_bound);
        self.frame = self.frame.max(program.frame_bound);
    }

    fn swap(&mut self, swap: &Swap, alternative: Option<&Swap>) -> Res<()> {
        self.include(&swap.to);
        let mut bound = swap.bound;
        if let Some(other) = alternative {
            self.include(&other.to);
            bound = bound.max(other.bound);
        }
        self.swaps = add(&[self.swaps, bound, 2])?;
        Ok(())
    }

    fn total(&self, store: usize, trace: u128, scheduled: usize) -> Res<u128> {
        let places = (MOST_COMMANDS + MOST_REPORTS + MOST_BEATS + MOST_READINGS) as u128;
        add(&[
            self.place
                .checked_mul(places)
                .ok_or("wake input bound overflows")?,
            self.due
                .checked_mul(store as u128)
                .ok_or("wake store bound overflows")?,
            self.release
                .checked_mul(scheduled as u128)
                .ok_or("release bound overflows")?,
            self.frame,
            3 * MOST_REFUSED as u128,
            1,
            trace,
            self.swaps,
        ])
    }
}

/// A command queue: the queue of one input. Its entries take the 256 places of commands.
fn commands(queue: u32) -> bool {
    queue > PROGRAMS && queue != REPORTS
}

fn entry_places(entry: &Entry) -> usize {
    match entry {
        Entry::Bundle { items, .. } => items.len().clamp(1, MOST_COMMANDS),
        Entry::Refused { .. } => 0,
        Entry::Told { entry, .. } => entry_places(entry),
        Entry::Item { .. } | Entry::Swap { .. } => 1,
    }
}

fn play_places(program: &Program) -> usize {
    program
        .defs
        .consts
        .get("plays")
        .and_then(|n| usize::try_from(*n).ok())
        .unwrap_or(0)
}

fn start_claims<'a>(
    cells: &Cells<Value>,
    calls: &'a [(String, Value)],
) -> impl Iterator<Item = Claim> + 'a {
    let engine = slots(cells).is_some();
    calls
        .iter()
        .filter(move |(port, _)| engine && port == "start")
        .filter_map(|(_, value)| Claim::of(value))
}

/// The place of a queue in the order of a wake at equal times: the program queue, the
/// command queues by their number, the report queue, then the beat queue, then the reading
/// queue. So a command goes before a report and before a beat (`contract.md`, N5; O1).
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
    // OSC 1.1: `//` is each number of whole parts, also none (round 3, B12).
    if pattern.starts_with(b"//") {
        return (0..name.len())
            .filter(|&i| name[i] == b'/')
            .any(|i| matches(&pattern[1..], &name[i..]));
    }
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
            // No part of a pattern goes over a `/` (OSC 1.0; round 3, B11).
            if c == b'/' {
                return false;
            }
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

/// The type with the field type of the new patch: a number is the same field in both.
fn repatched(t: &Type, fields: &Numbers) -> Type {
    let each = |parts: &[(String, Type)]| {
        parts
            .iter()
            .map(|(name, t)| (name.clone(), repatched(t, fields)))
            .collect()
    };
    match t {
        Type::Field(_) => Type::Field(fields.clone()),
        Type::Rec(parts) => Type::Rec(each(parts)),
        Type::Variant(tags) => Type::Variant(each(tags)),
        Type::Arr(n, item) => Type::Arr(*n, Box::new(repatched(item, fields))),
        other => other.clone(),
    }
}

/// The value as the new patch has it. No number changes. None: a field in it is gone.
/// An offer for a field that is gone is a gap, and only an offer has a field.
fn translated(v: &Value, t: &Type, fields: &Numbers) -> Option<Value> {
    Some(match (v, t) {
        (Value::Int(number), Type::Field(_)) => {
            let has = u64::try_from(*number).is_ok_and(|k| fields.contains(&k));
            has.then_some(Value::Int(*number))?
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

/// The old value in the new type with no value of a `convert` for it: each part stays by
/// its name or its index, a variant keeps its tag, and a place that the old value does not
/// have gets the zero of its type. None: a part does not fit, or a type has no zero.
fn carried(old: &Value, t: &Type) -> Option<Value> {
    if fits(old, t) {
        return Some(old.clone());
    }
    Some(match (old, t) {
        (Value::Rec(o), Type::Rec(ts)) => Value::Rec(
            ts.iter()
                .map(|(name, t)| {
                    let v = match o.iter().find(|(old, _)| old == name) {
                        Some((_, o)) => carried(o, t)?,
                        None => zero(t)?,
                    };
                    Some((name.clone(), v))
                })
                .collect::<Option<_>>()?,
        ),
        (Value::Arr(o), Type::Arr(n, t)) => Value::Arr(
            (0..*n)
                .map(|i| match o.get(i) {
                    Some(o) => carried(o, t),
                    None => zero(t),
                })
                .collect::<Option<_>>()?,
        ),
        (Value::Variant(name, o), Type::Variant(tags)) => {
            let t = &tags.iter().find(|(n, _)| n == name)?.1;
            Value::Variant(name.clone(), Box::new(carried(o, t)?))
        }
        _ => return None,
    })
}

/// A part of the old value of a cell that has no place in the new type and is not the zero
/// of its own type: a part of a record with a name that the new record does not have, or a
/// part of an array at an index that the new array does not have. The walk follows each
/// name, each index and the tag that the two types have. True: `path` is the way to it.
fn lost(old: &Value, was: &Type, t: &Type, path: &mut Vec<String>, live: bool) -> bool {
    let mut part = |word: String, o: &Value, w: &Type, t: Option<&Type>, live: bool| {
        path.push(word);
        let gone = match t {
            Some(t) => lost(o, w, t, path, live),
            None => zero(w).as_ref() != Some(o),
        };
        if !gone {
            path.pop();
        }
        gone
    };
    let named = |parts: &'_ [(String, Type)], name: &str| -> Option<Type> {
        parts
            .iter()
            .find(|(n, _)| n == name)
            .map(|(_, t)| t.clone())
    };
    match (old, was, t) {
        (Value::Rec(o), Type::Rec(ws), Type::Rec(ts)) => o.iter().any(|(name, o)| {
            named(ws, name)
                .is_some_and(|w| part(name.clone(), o, &w, named(ts, name).as_ref(), live))
        }),
        (Value::Arr(o), Type::Arr(_, w), Type::Arr(n, t)) => o
            .iter()
            .enumerate()
            .any(|(i, o)| part(i.to_string(), o, w, (i < *n).then_some(&**t), live)),
        (Value::Variant(name, o), Type::Variant(ws), Type::Variant(ts)) => {
            match (named(ws, name), named(ts, name)) {
                (Some(w), Some(t)) => part(name.clone(), o, &w, Some(&t), true),
                _ => false,
            }
        }
        // R7: a number inside a variant that is not in its new range has no place. The
        // convert would take the whole value of the variant from the map (round 6, B13).
        (Value::Int(_), _, t) => live && !fits(old, t),
        _ => false,
    }
}

/// The value of a converted cell: each part of a record or of an array whose old value fits
/// its new type stays (round 3, B09). `new` is the value of the `convert`.
fn kept(old: &Value, new: Value, t: &Type) -> Value {
    if fits(old, t) {
        return old.clone();
    }
    match (old, new, t) {
        // A part is the same part by its name, or by its index, also when the record or the
        // array has more parts or fewer than before (round 4, B11).
        // A part that goes is the zero of its type: `lost` refused the swap else.
        (Value::Rec(o), Value::Rec(n), Type::Rec(ts)) => Value::Rec(
            n.into_iter()
                .zip(ts)
                .map(
                    |((name, n), (_, t))| match o.iter().find(|(old, _)| *old == name) {
                        Some((_, o)) => (name, kept(o, n, t)),
                        None => (name, n),
                    },
                )
                .collect(),
        ),
        (Value::Arr(o), Value::Arr(n), Type::Arr(_, t)) => Value::Arr(
            n.into_iter()
                .enumerate()
                .map(|(i, n)| match o.get(i) {
                    Some(o) => kept(o, n, t),
                    None => n,
                })
                .collect(),
        ),
        // A variant keeps its tag when the new type has it (round 5, B03). With the same tag
        // in the `convert`, the rule goes on inside. With another tag there, the old value
        // stays when it can be carried with no value of the `convert`.
        (Value::Variant(name, o), new, Type::Variant(tags)) => {
            let Some((_, t)) = tags.iter().find(|(n, _)| n == name) else {
                return new;
            };
            match new {
                Value::Variant(tag, n) if tag == *name => {
                    Value::Variant(tag, Box::new(kept(o, *n, t)))
                }
                new => match carried(o, t) {
                    Some(o) => Value::Variant(name.clone(), Box::new(o)),
                    None => new,
                },
            }
        }
        (_, new, _) => new,
    }
}

/// The guard of a port of `program` for this value, and its count.
fn guard_in(program: &Program, port: &str, value: &Value) -> (bool, u128) {
    let Some((var, e, _)) = program.guards.get(port) else {
        return (true, 0);
    };
    let mut env = Env::default();
    env.name(var, value.clone());
    let truth = eval(&program.defs, &mut env, e);
    (truth == Ok(Value::Bool(true)), env.count)
}

/// Checks a swap against the program that it replaces, for a store of `places` places.
/// Off the tick: an error changes nothing.
pub fn prepare(old: &Program, to: Program, map: &[Sexp], token: u64, places: usize) -> Res<Swap> {
    let add = crate::kernel::add;
    // A number is the same field in both patches, and no number names two fields in the
    // life of a machine: a number that the new patch brings is `next` of the old patch or more.
    if to.patch.next < old.patch.next {
        return Err(format!(
            "next: the new patch has next {}, less than next {} of the patch that it replaces",
            to.patch.next, old.patch.next
        ));
    }
    if let Some(used) = to
        .patch
        .numbers
        .iter()
        .find(|k| **k < old.patch.next && old.patch.numbers.binary_search(k).is_err())
    {
        return Err(format!(
            "next: the field number {used} of the new patch is less than next {} of the old patch, and the old patch does not have it: a number is never used again",
            old.patch.next
        ));
    }
    let fields = numbers(&to.patch);
    // The map reads the old cells as the new patch has them: an offer for a field that is
    // gone is a gap.
    let old_cells: Cells<Type> = old
        .cell_types()
        .into_iter()
        .map(|(key, t)| (key, repatched(&t, &fields)))
        .collect();
    let new_cells = to.cell_types();
    let mut out: Vec<(Key, How)> = Vec::new();
    // The swap, `each` of the old program, each held bundle and item, each owed release.
    // A held message and an owed release can call each port that the program has: a pattern
    // can match them all (round 4, B03, B19).
    // The value of a held item is checked against the new port: its size there, and the
    // guard of that port (round 5, B05, B10).
    let guard = to.guards.values().map(|(_, _, bound)| *bound).max();
    let calls = (old.ports.len().max(1) as u128)
        .checked_mul(add(&[
            1,
            old.largest_port.max(to.largest_port),
            guard.unwrap_or(0),
        ])?)
        .ok_or("a bound does not fit 128 bits")?;
    let mut bound = add(&[
        1,
        old.each_bound,
        (places as u128)
            .checked_mul(add(&[1, calls])?)
            .ok_or("a bound does not fit 128 bits")?,
        (MOST_OWED as u128)
            .checked_mul(calls)
            .ok_or("a bound does not fit 128 bits")?,
    ])?;
    // A compaction also checks the at most 256 published start payloads.
    if crate::today::shrinks(old, &to) {
        bound = add(&[
            bound,
            (MOST_COMMANDS as u128)
                .checked_mul(calls)
                .ok_or("claim bound overflows")?,
        ])?;
    }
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
        bound = add(&[bound, 1, size(want)?])?;
        // A cell with one identity in both programs is kept (K5). When its old values do
        // not all fit the new type, a value that fits is kept, and `convert` gives the rest.
        let fitting = old_cells.get(&key).map(|have| within(have, want));
        // The check for room reads the old value of a cell that the map converts.
        if let (Some(false), Some(have)) = (fitting, old_cells.get(&key)) {
            bound = add(&[bound, size(have)?])?;
        }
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
    /// The number N of the wake: an output names a frame by it (K7; round 6, B06).
    number: i128,
}

/// What one instant gives: the cells, the count, the result of a frame instant, and for an
/// instant that refused its entry: the word of the `refuse` statement.
struct Ran1 {
    cells: Cells<Value>,
    count: u128,
    result: Option<Value>,
    refused: Option<String>,
    /// The count to put back each place that a `set` wrote.
    undo: u128,
    /// What the `count` statements added. It is kept when the cells are kept.
    counted: Vec<Counted>,
}

/// The blocks of one instant, on the cells that are given: for each block in the written
/// order its `each` statements, then its statements for the port of the item. Then the result.
fn blocks(
    program: &Program,
    cells: Cells<Value>,
    times: Times,
    item: Option<(&str, &Value)>,
    result: bool,
    first_rows: Option<&Value>,
) -> Res<Ran1> {
    let mut env = Env {
        cells,
        ..Env::default()
    };
    for (name, time) in [
        ("at", times.at),
        ("sent", times.sent),
        ("wake", times.wake),
        ("shown", times.shown),
        ("wake-number", times.number),
    ] {
        env.hold(name, std::rc::Rc::new(Value::Int(time)), 1);
    }
    if let Some(rows) = first_rows {
        env.name("first-rows", rows.clone());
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
            env.forget_to(base);
            // A `refuse`: no later block runs. The machine puts the cells back.
            if env.refused.is_some() {
                break;
            }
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
    Ok(Ran1 {
        cells: env.cells,
        count: env.count,
        result: out,
        refused: env.refused,
        undo: env.undo,
        counted: env.counted,
    })
}

type Events = BTreeMap<(i128, u64, u64), (From, Event)>;

enum Event {
    Releases,
    Arrives(u32, Entry),
    /// A held bundle is due: its place and its serial name it in the store.
    Due,
}

impl Machine {
    pub fn start(program: Program, places: usize) -> Machine {
        let cells = program.start();
        Machine {
            first_rows: program.observation.as_ref().and_then(zero),
            offered: Vec::new(),
            program,
            cells,
            now: 0,
            shown: 0,
            n: 0,
            store: Vec::new(),
            places,
            serial: BTreeMap::new(),
            floor: BTreeMap::new(),
            turn: (0, 0),
            weight: 0,
            owed: Vec::new(),
            used: false,
            fresh: false,
            token: None,
            counts: BTreeMap::new(),
            tally: BTreeMap::new(),
            waiting: Vec::new(),
            presses: Vec::new(),
            growth: None,
            pending_reports: Queue::default(),
            adapter_outputs: 0,
            open_producers: Default::default(),
            spent: 0,
            checked: 0,
            log: Vec::new(),
            trace: Vec::new(),
            output_trace: None,
            details: Default::default(),
            copy_limit: COPY_UNITS,
            copy_work: 0,
            reports: Vec::new(),
        }
    }

    /// A count of the programs: 0 when no statement added to it.
    pub fn counted(&self, name: &str, index: Option<u64>) -> u64 {
        self.tally
            .get(&(name.to_string(), index))
            .copied()
            .unwrap_or(0)
    }

    /// Time spent making each report available and waiting for the cutoff to take it.
    pub fn output_delays(&self) -> impl Iterator<Item = OutputDelay> + '_ {
        self.log.iter().filter_map(|ran| {
            if ran.from.queue != REPORTS || ran.what != "output" {
                return None;
            }
            let event = ran.from.stamp;
            let times = ran.from.output_times?;
            Some(OutputDelay {
                serial: ran.from.serial,
                event,
                times,
                cutoff: self.shown,
                producer_wait: times.published.map(|published| published - times.produced),
                queue_wait: times.published.map(|published| self.shown - published),
            })
        })
    }

    /// Keeps what the `count` statements of an entry, or of the step of a swap, added.
    /// A count stops at 2^64 - 1.
    fn keep(&mut self, counted: Vec<Counted>) {
        for (name, index, n) in counted {
            let sum = self.tally.entry((name, index)).or_default();
            *sum = sum.saturating_add(n);
        }
    }

    pub fn add(&mut self, name: &'static str) {
        *self.counts.entry(name).or_default() += 1;
    }

    /// Prepare the staging lane and ring before producing adapter detail records.
    pub fn enable_output_trace(&mut self, limits: TraceLimits) -> Res<()> {
        if self.output_trace.is_some() {
            return Err("output trace is already enabled".into());
        }
        self.output_trace = Some(OutputTraceBuffer::prepare(limits)?);
        Ok(())
    }

    /// Stage P4 facts from an adapter. The adapter publishes its K7 result independently.
    pub fn stage_output_trace(&mut self, detail: OutputTrace) -> bool {
        self.output_trace
            .as_mut()
            .is_some_and(|trace| trace.stage(detail))
    }

    pub fn pop_output_trace(&mut self) -> Option<WrittenOutputTrace> {
        self.output_trace.as_mut()?.read()
    }

    fn lose_trace(&mut self, n: u64) {
        if n > 0 {
            let total = self.counts.entry("trace-lost").or_default();
            *total = total.saturating_add(n);
        }
    }

    /// A count and a record in the trace, for an entry that is not an instant.
    fn note(&mut self, name: &'static str, why: &'static str, times: Times, from: From) {
        self.note_input(name, why, times, from, None, None);
    }

    /// Set the number of copy units reserved for a cutoff. No command uses these places.
    pub fn prepare_input_detail(&mut self, units: usize) {
        self.copy_limit = units.min(COPY_UNITS);
    }

    /// Live input detail in units (one name byte, value node or header). Includes
    /// the admitted inputs, store, future release markers and both visible trace views.
    pub fn input_detail_bound(&self) -> u128 {
        (self.places as u128
            + (MOST_COMMANDS + MOST_REPORTS + MOST_BEATS + MOST_READINGS + MOST_OWED) as u128)
            * PACKET_UNITS as u128
            + self.copy_limit as u128
    }

    fn reserve_detail(
        &mut self,
        from: From,
        index: Option<usize>,
        whole: bool,
        copies: usize,
    ) -> bool {
        let units = self
            .details
            .get(&(from.queue, from.serial))
            .and_then(|d| d.units(index, whole));
        if let Some(n) = units.and_then(|n| n.checked_mul(copies))
            && n <= self.copy_limit - self.copy_work
        {
            self.copy_work += n;
            true
        } else {
            false
        }
    }
    fn message_detail(
        &mut self,
        from: From,
        o: Option<usize>,
        copies: usize,
    ) -> (Option<Value>, Option<InputTrace>) {
        if self.reserve_detail(from, o, false, copies) {
            let (address, value) = &self.details[&(from.queue, from.serial)].packet[o.unwrap_or(0)];
            (
                Some(value.clone()),
                Some(InputTrace::Message {
                    address: address.clone(),
                    index: o,
                }),
            )
        } else {
            (None, Some(InputTrace::Missing { index: o }))
        }
    }

    fn note_message(
        &mut self,
        name: &'static str,
        why: &'static str,
        times: Times,
        from: From,
        original: Option<usize>,
    ) {
        let (value, input) = self.message_detail(from, original, 1);
        self.note_input(name, why, times, from, value, input);
    }

    /// Commit the unmatched messages only once the whole bundle is accepted.
    /// Part F lists these records before the successful calls from this packet.
    fn commit_unmapped(&mut self, indices: &[usize], times: Times, from: From, first: usize) {
        for &i in indices {
            self.note_message("unmapped", "", times, from, Some(i));
        }
        self.trace[first..].rotate_right(indices.len());
    }

    fn note_bundle(&mut self, why: &'static str, times: Times, from: From) {
        let input = if self.reserve_detail(from, None, true, 1) {
            Some(InputTrace::Bundle(
                self.details[&(from.queue, from.serial)].packet.clone(),
            ))
        } else {
            Some(InputTrace::Missing { index: None })
        };
        self.note_input("refused-bundle", why, times, from, None, input);
    }

    fn note_input(
        &mut self,
        name: &'static str,
        why: &'static str,
        times: Times,
        from: From,
        value: Option<Value>,
        input: Option<InputTrace>,
    ) {
        self.add(name);
        self.trace.push(Ran {
            at: times.at,
            sent: times.sent,
            what: name.to_string(),
            why,
            count: if name.starts_with("refused") {
                self.weight
            } else {
                0
            },
            from,
            value,
            input,
            part: String::new(),
        });
    }

    /// Match the message as the hold stated it, not as a later patch translates it.
    fn take_owed(&mut self, queue: u32, message: &Message) -> Option<Owed> {
        let at = self.owed.iter().position(|owed| {
            (owed.queue, &owed.port, &owed.stated) == (queue, &message.port, &message.value)
        })?;
        Some(self.owed.remove(at))
    }

    /// A bundle ran. In the order of its messages: a hold has its owed release from now,
    /// and a message that is equal to an owed release of its queue is that release: its
    /// kept place is free again.
    fn settle(&mut self, queue: u32, said: Vec<Message>) {
        for message in said {
            self.take_owed(queue, &message);
            self.owed.extend(message.holds);
        }
    }

    fn run_owed(&mut self, owed: Owed, times: Times, from: From, index: usize) -> Res<()> {
        let original = Some(index);
        if self
            .items(times, from, owed.calls.iter().map(|c| (c, original)))?
            .is_some()
        {
            return Err("LAW: an owed release refused".into());
        }
        Ok(())
    }

    // Only a decoded command packet identifies an owed release. A future refusal
    // needs no store place: the existing obligation holds the earliest matching tag.
    fn refused_releases<'a>(
        &mut self,
        messages: impl Iterator<Item = (&'a String, &'a Value)>,
        times: Times,
        from: From,
        effective: i128,
        events: &mut Events,
    ) -> Res<()> {
        if !commands(from.queue) {
            return Ok(());
        }
        let mut matched = Vec::new();
        for (i, (p, v)) in messages.enumerate() {
            let at = self.owed.iter().enumerate().position(|(at, o)| {
                o.queue == from.queue && &o.port == p && &o.stated == v && !matched.contains(&at)
            });
            let Some(at) = at else { continue };
            if let Some(t) = from.tag.filter(|t| *t > effective) {
                matched.push(at);
                if self.owed[at]
                    .due
                    .is_none_or(|(old, old_from, _)| (t, from.serial) < (old, old_from.serial))
                {
                    self.owed[at].due = Some((t, from, i));
                    if t <= times.wake {
                        events.insert((t, place(from.queue), from.serial), (from, Event::Releases));
                    }
                }
            } else {
                let owed = self.owed.remove(at);
                self.run_owed(owed, times, from, i)?;
            }
        }
        Ok(())
    }

    /// The desk publishes optional compaction only from a confirmed base with no
    /// prepared swap ahead of it. Declining compaction is not a machine refusal.
    pub(crate) fn publish_alone(&mut self, stamp: i128, swap: Swap) -> Option<u64> {
        if !self.waiting.is_empty() || self.growth.is_some() || swap.from != self.program.id {
            return None;
        }
        self.publish(stamp, swap)
    }

    /// The publish call of a sender, off the tick: the swap goes into the program queue,
    /// and the call gives its receipt, which is its serial in that queue. The queue has 2
    /// places. When both are taken the call is refused: no receipt, no serial, and the
    /// machine does not change, but for the count `refused-publish` (K5; round 3, B21).
    pub fn publish(&mut self, stamp: i128, swap: Swap) -> Option<u64> {
        let occupied = self.waiting.len() + usize::from(self.growth.is_some());
        if occupied == MOST_SWAPS {
            self.add("refused-publish");
            return None;
        }
        self.waiting.push((stamp, swap));
        let taken = self.serial.get(&PROGRAMS).copied().unwrap_or(0);
        Some(taken + occupied as u64 + 1)
    }

    /// Give every start in this command or bundle a place before publishing it.
    /// A bundle keeps its tag. The callback prepares enough room for all its starts
    /// and any earlier publications at this cutoff. Failure publishes neither part.
    pub fn publish_presses(
        &mut self,
        queue: u32,
        mut entry: Entry,
        limit: usize,
        grow: impl FnOnce(usize) -> Res<PressGrowth>,
    ) -> Res<Vec<usize>> {
        let mut used = self.presses.iter().map(|press| press.places).sum::<usize>();
        used += self.owed.len() + self.store.iter().map(Held::holds).sum::<usize>();
        let original = entry.clone();
        let command = match &mut entry {
            Entry::Told { entry, .. } => entry.as_mut(),
            other => other,
        };
        let places = match command {
            Entry::Item { owes, .. } => 1 + usize::from(owes.is_some()),
            Entry::Bundle { items, owes, .. } => items.len().max(1) + owes.len(),
            _ => return Err("press".into()),
        };
        if !commands(queue) || used + places > MOST_COMMANDS {
            return Err("full".into());
        }
        let slots = slots(&self.cells).ok_or("slots")?;
        let mut taken: Vec<Claim> = self
            .store
            .iter()
            .flat_map(|held| &held.claims)
            .chain(self.presses.iter().flat_map(|press| &press.claims))
            .copied()
            .collect();
        let mut assigned = Vec::new();
        let mut assign = |value: &mut Value| -> Res<()> {
            let original = Claim::of(value).ok_or("start")?;
            let slot = match choose_slot(slots, original.source, limit, &taken) {
                DeskPlace::Use(slot) | DeskPlace::Grow(slot) => slot,
                DeskPlace::Refused(why) => return Err(why.into()),
            };
            Claim::retarget(value, slot);
            taken.push(Claim { slot, ..original });
            assigned.push((original, slot));
            Ok(())
        };
        let is_start = |port: &str| matches(port.as_bytes(), b"start");
        let stamp = match command {
            Entry::Item {
                stamp, port, value, ..
            } if is_start(port) => {
                assign(value)?;
                *stamp
            }
            Entry::Bundle { stamp, items, .. } => {
                for (_, value) in items.iter_mut().filter(|(port, _)| is_start(port)) {
                    assign(value)?;
                }
                *stamp
            }
            _ => return Err("press".into()),
        };
        let need = assigned
            .iter()
            .map(|(_, slot)| slot + 1)
            .max()
            .ok_or("press")?;
        let growth = self.prepare_press_growth(stamp, need, limit, grow)?;
        if let Some(growth) = growth.as_ref().or(self.growth.as_ref()) {
            let accepts = |program: &Program, value: &Value| {
                program.ports.get("start").is_some_and(|ty| {
                    let value = padded(value, ty);
                    fits(&value, ty) && guard_in(program, "start", &value).0
                })
            };
            let fits = |value: &Value| {
                accepts(&growth.request.unchanged.to, value)
                    && growth
                        .request
                        .after_shrink
                        .as_ref()
                        .is_none_or(|(_, _, swap)| accepts(&swap.to, value))
            };
            let fits = match command {
                Entry::Item { value, .. } => fits(value),
                Entry::Bundle { items, .. } => items
                    .iter()
                    .all(|(port, value)| !is_start(port) || fits(value)),
                _ => false,
            };
            if !fits {
                return Err("start".into());
            }
        }
        let slots = assigned.iter().map(|(_, slot)| *slot).collect();
        let claims = taken.split_off(taken.len() - assigned.len());
        if let Some(growth) = growth {
            self.growth = Some(growth);
        }
        self.presses.push(PublishedPresses {
            queue,
            stamp,
            places,
            entry: original,
            assignments: assigned,
            claims,
        });
        Ok(slots)
    }

    fn prepare_press_growth(
        &self,
        stamp: i128,
        need: usize,
        limit: usize,
        grow: impl FnOnce(usize) -> Res<PressGrowth>,
    ) -> Res<Option<PublishedGrowth>> {
        let installed = play_places(&self.program);
        if need <= installed {
            return Ok(None);
        }
        let order = self
            .growth
            .as_ref()
            .map_or(stamp, |growth| growth.stamp.min(stamp));
        let mut request = match &self.growth {
            Some(growth) if play_places(&growth.request.unchanged.to) >= need => {
                if order == growth.stamp {
                    return Ok(None);
                }
                growth.request.clone()
            }
            _ => grow(need)?,
        };
        let room = play_places(&request.unchanged.to);
        let first_receipt = self.serial.get(&PROGRAMS).copied().unwrap_or(0) + 1;
        let growth_receipt = self
            .growth
            .as_ref()
            .map_or(first_receipt + self.waiting.len() as u64, |g| g.receipt);
        let ready = match (&self.waiting[..], &request.after_shrink) {
            ([(edit_stamp, _)], None) if growth_receipt == first_receipt || order < *edit_stamp => {
                true
            }
            ([], None) => true,
            ([(stamp, shrink)], Some((receipt, token, alternative))) => {
                *stamp <= order
                    && *receipt == self.serial.get(&PROGRAMS).copied().unwrap_or(0) + 1
                    && *token == shrink.token
                    && only_grows(&shrink.to, alternative)
                    && play_places(&alternative.to) == room
            }
            _ => false,
        };
        if !ready || !only_grows(&self.program, &request.unchanged) || room != need || room > limit
        {
            return Err("growth".into());
        }
        if let Some(growth) = &self.growth {
            let token = growth.request.unchanged.token;
            request.unchanged.token = token;
            if let Some((_, _, alternative)) = &mut request.after_shrink {
                alternative.token = token;
            }
        }
        Ok(Some(PublishedGrowth {
            stamp: order,
            receipt: growth_receipt,
            request,
        }))
    }

    /// The single-program bound with no swaps (part C).
    pub fn wake_bound(&self) -> u128 {
        let mut costs = WakeCosts::default();
        costs.include(&self.program);
        costs
            .total(
                self.places,
                self.trace_bound(),
                self.owed.iter().filter(|o| o.due.is_some()).count(),
            )
            .unwrap_or(u128::MAX)
    }

    fn trace_bound(&self) -> u128 {
        self.output_trace
            .as_ref()
            .map_or(0, OutputTraceBuffer::bound)
            + self.copy_limit as u128
            + PACKET_UNITS as u128
    }

    /// Bound this cutoff before taking its first entry. Include each program the
    /// cutoff could install, whether its swap ultimately runs or is refused.
    pub fn cutoff_bound(&self, taken: &[(u32, Vec<Entry>)]) -> Res<u128> {
        let mut costs = WakeCosts::default();
        costs.include(&self.program);
        for (_, swap) in &self.waiting {
            costs.swap(swap, None)?;
        }
        if let Some(growth) = &self.growth {
            let request = &growth.request;
            costs.swap(
                &request.unchanged,
                request.after_shrink.as_ref().map(|(_, _, swap)| swap),
            )?;
        }
        for (_, entries) in taken.iter().filter(|(queue, _)| *queue == PROGRAMS) {
            for entry in entries {
                let entry = match entry {
                    Entry::Told { entry, .. } => entry.as_ref(),
                    other => other,
                };
                if let Entry::Swap { swap, .. } = entry {
                    costs.swap(swap, None)?;
                }
            }
        }
        costs.total(
            self.places,
            self.trace_bound(),
            self.owed.iter().filter(|o| o.due.is_some()).count(),
        )
    }

    /// The count of the check of these calls: for each port, 1, the size of the value and
    /// the count of the guard.
    fn check(&self, calls: &[(String, Value)]) -> u128 {
        let one =
            |(port, value): &(String, Value)| 1 + value_size(value) + self.guard(port, value).1;
        calls.iter().map(one).sum()
    }

    /// Why the program in force does not take this value at this port. `field`: the value
    /// names a field that the patch in force does not have, and no other part of it is wrong.
    fn refuses(&self, port: &str, value: &Value) -> Option<&'static str> {
        match self.program.ports.get(port) {
            None => Some("port"),
            Some(t) if fits(value, t) => match self.guard(port, value) {
                (false, _) => Some("guard"),
                (true, _) => None,
            },
            Some(t) if fits_as(value, t, true) => Some("field"),
            Some(_) => Some("value"),
        }
    }

    /// The guard of a port for this value, and its count. A port with no guard takes each
    /// value of its type.
    fn guard(&self, port: &str, value: &Value) -> (bool, u128) {
        guard_in(&self.program, port, value)
    }

    /// The items as the ports that take them. A name with `*`, `?`, `[` or `{` is an OSC
    /// address pattern: each port that it matches gets the value, in the byte order of the
    /// names. An error is the reason: a name matches no port, or one port does not take its
    /// value. So a message and a bundle are whole.
    // A published start keeps its old shape. Remove only empty trailing places
    // when a compaction ran; field numbers are still checked at the actual turn.
    fn resolve_published(
        &self,
        name: &str,
        value: &Value,
        allow_old_report: bool,
        bundle: bool,
        start_type: Option<&Type>,
        assignments: &[(Claim, usize)],
    ) -> Result<Vec<(String, Value)>, &'static str> {
        let mut out = Vec::new();
        {
            let ports: Vec<&String> = if name.contains(['*', '?', '[', '{']) || name.contains("//")
            {
                let hit = |port: &&String| matches(name.as_bytes(), port.as_bytes());
                self.program.ports.keys().filter(hit).collect()
            } else {
                self.program
                    .ports
                    .keys()
                    .filter(|port| port.as_str() == name)
                    .collect()
            };
            // In a bundle, a message that no port matches calls nothing: OSC 1.0 runs the
            // other messages (round 3, B14). The trace has it as `unmapped`.
            if ports.is_empty() && bundle {
                return Ok(out);
            }
            if ports.is_empty() {
                return Err("port");
            }
            // A shorter array is the array of the port with nothing in its last places.
            for port in ports {
                let retargeted = assignments
                    .iter()
                    .find(|(id, _)| {
                        (port == "start" && Claim::of(value) == Some(*id)) || id.is_for(port, value)
                    })
                    .map(|(_, i)| {
                        let mut v = value.clone();
                        Claim::retarget(&mut v, *i);
                        v
                    });
                let value = retargeted.as_ref().unwrap_or(value);
                let ty = &self.program.ports[port];
                let resized = if port == "start" {
                    start_type
                        .map(|old| trimmed(value, old, ty).ok_or("value"))
                        .transpose()?
                } else {
                    None
                };
                let value = crate::kernel::input_padded(
                    resized.as_ref().unwrap_or(value),
                    ty,
                    allow_old_report && port == "output",
                )
                .ok_or("value")?;
                if let Some(why) = self.refuses(port, &value) {
                    return Err(why);
                }
                out.push((port.clone(), value));
            }
        }
        Ok(out)
    }

    /// The instant of one item. It gives its count with the count to put its cells back,
    /// and the word of the `refuse` statement that ran: then the trace has no instant.
    fn item(
        &mut self,
        times: Times,
        from: From,
        port: &str,
        value: &Value,
        original: Option<usize>,
    ) -> Res<(u128, Option<String>, Vec<Counted>)> {
        (self.now, self.fresh) = (times.at, false);
        let cells = std::mem::take(&mut self.cells);
        let ran = blocks(
            &self.program,
            cells,
            times,
            Some((port, value)),
            false,
            self.first_rows.as_ref(),
        )?;
        self.cells = ran.cells;
        self.first_rows = self.program.observation.as_ref().and_then(zero);
        let count = ran.count + 1 + value_size(value) + self.guard(port, value).1;
        if count > self.program.bound[port] {
            return Err(format!(
                "LAW: the count {count} of an instant of {port} is more than its bound {}",
                self.program.bound[port]
            ));
        }
        if ran.refused.is_some() {
            return Ok((count + ran.undo, ran.refused, Vec::new()));
        }
        let (value, input) = self.message_detail(from, original, 2);
        let record = Ran {
            at: times.at,
            sent: times.sent,
            what: port.to_string(),
            why: "",
            count,
            from,
            value,
            input,
            part: String::new(),
        };
        self.log.push(record.clone());
        self.trace.push(record);
        self.checked += ran.undo;
        Ok((count + ran.undo, None, ran.counted))
    }

    /// The instants of one entry: each item, in packet order, with the same times.
    /// An entry is whole. When a `refuse` statement runs in one of its instants, the
    /// machine is as it was before the entry: the cells, `now`, and no instant in the
    /// trace. Then this gives the word of the statement, and `weight` is the count of the
    /// refusal: the instants that ran, and the work to put each place back.
    fn items<'a>(
        &mut self,
        times: Times,
        from: From,
        items: impl Iterator<Item = (&'a (String, Value), Option<usize>)>,
    ) -> Res<Option<&'static str>> {
        let before = (!self.program.refusers.is_empty()).then(|| {
            let marks = (self.now, self.fresh, self.log.len(), self.trace.len());
            (self.cells.clone(), self.first_rows.clone(), marks)
        });
        // The counts of an entry are kept when the entry is whole: a refusal drops them.
        let (mut total, mut counted) = (0, Vec::new());
        let checked = self.checked;
        for ((port, value), original) in items {
            let (count, refused, added) = self.item(times, from, port, value, original)?;
            total += count;
            counted.extend(added);
            if let Some(word) = refused {
                let (cells, rows, marks) =
                    before.ok_or("LAW: a port that cannot refuse refused")?;
                self.cells = cells;
                self.first_rows = rows;
                (self.now, self.fresh) = (marks.0, marks.1);
                self.log.truncate(marks.2);
                self.trace.truncate(marks.3);
                // The record of the refusal has the work of each instant that ran.
                self.checked = checked;
                self.weight = total;
                // The reference keeps each reason for the life of the process.
                let reason = if word == "occupied-play-slot"
                    && port == "start"
                    && slots(&self.cells).is_some()
                {
                    "slot"
                } else {
                    Box::leak(word.into_boxed_str())
                };
                return Ok(Some(reason));
            }
        }
        self.keep(counted);
        Ok(None)
    }

    fn swap(
        &mut self,
        times: Times,
        from: From,
        swap: Swap,
        presses: &BTreeMap<(u32, u64), Vec<Claim>>,
        payloads: &BTreeMap<(u32, u64), Vec<Value>>,
    ) -> Res<()> {
        // What the machine accepted stays whole in the new program: each item of a held
        // bundle and each owed release, with a gap for each field that is gone.
        let fields = numbers(&swap.to.patch);
        let moved = |port: &String, value: &Value| -> Option<Value> {
            let value = translated(value, self.program.ports.get(port)?, &fields)?;
            // A place that the new port does not have goes when it is empty (round 6, B19).
            let to = swap.to.ports.get(port)?;
            let value = padded(&trimmed(&value, &self.program.ports[port], to)?, to);
            let takes = fits(&value, &swap.to.ports[port]);
            // The guard of the new port is a part of its check.
            (takes && guard_in(&swap.to, port, &value).0).then_some(value)
        };
        let store: Option<Vec<Vec<Value>>> = self
            .store
            .iter()
            .map(|held| held.items.iter().map(|(p, v)| moved(p, v)).collect())
            .collect();
        // The release of a hold in a held bundle is an owed release too (round 3, B08).
        let waiting = self.store.iter().flat_map(|held| &held.said);
        let waiting = waiting.filter_map(|message| message.holds.as_ref());
        let owed: Option<Vec<Vec<Value>>> = self
            .owed
            .iter()
            .chain(waiting)
            .map(|owed| {
                let kept = |(p, v): &(String, Value)| {
                    // A release that the engine owes is never refused (K4): the new
                    // program has no `refuse` for its port.
                    moved(p, v).filter(|_| !swap.to.refusers.contains(p))
                };
                owed.calls.iter().map(kept).collect()
            })
            .collect();
        let mut invalid_start = false;
        if crate::today::shrinks(&self.program, &swap.to) {
            for value in payloads.values().flatten() {
                // The two prepared growth maps have already checked new slots.
                if Claim::of(value).is_some_and(|c| c.slot >= play_places(&self.program)) {
                    continue;
                }
                let resized = moved(&"start".into(), value);
                self.checked += 1
                    + value_size(value)
                    + resized
                        .as_ref()
                        .map_or(0, |v| guard_in(&swap.to, "start", v).1);
                invalid_start |= resized.is_none();
            }
        }
        // A refused swap changes nothing: not the cells, and not `now`.
        let why = match (&store, &owed) {
            _ if swap.from != self.program.id => "from",
            (None, _) => "held",
            (_, None) => "release",
            _ if invalid_start => "claimed",
            _ if presses.values().flatten().any(|claim| {
                let old = play_places(&self.program);
                let new = play_places(&swap.to);
                (new..old).contains(&claim.slot)
            }) =>
            {
                "claimed"
            }
            _ => "",
        };
        let (Some(store), Some(owed), "") = (store, owed, why) else {
            self.note("refused-swap", why, times, from);
            self.reports.push((from.serial, swap.token, "refused"));
            return Ok(());
        };
        // The old program goes to the time of the swap. Then the map reads its cells. A
        // program that a swap brought, and that ran no instant and made no frame, takes no
        // step: two swaps with nothing between them are the two maps in turn.
        // The step is on a copy: a swap that has no room changes nothing.
        // The counts of the step are kept when the swap runs.
        let (old, each, counted) = if self.fresh {
            (self.cells.clone(), 0, Vec::new())
        } else {
            let ran = blocks(
                &self.program,
                self.cells.clone(),
                times,
                None,
                false,
                self.first_rows.as_ref(),
            )?;
            (ran.cells, ran.count, ran.counted)
        };
        let types = self.program.cell_types();
        let mut env = Env::default();
        for (key, v) in old {
            let v = translated(&v, &types[&key], &fields).ok_or("a field outside an offer")?;
            env.old.insert(key, v);
        }
        env.count = 1 + each;
        let wanted = swap.to.cell_types();
        // Room: a cell that the map converts keeps each part by its name or its index. A
        // part with no place in the new type must be the zero of its type. Else the swap
        // would remove something that plays: it is refused, and the record names the part.
        for (key, how) in &swap.map {
            let (How::Convert(_), Some(old)) = (how, env.old.get(key)) else {
                continue;
            };
            env.count += value_size(old);
            let mut path = vec![key.0.clone(), key.1.clone()];
            if lost(old, &types[key], &wanted[key], &mut path, false) {
                self.weight = env.count;
                self.note("refused-swap", "room", times, from);
                if let Some(record) = self.trace.last_mut() {
                    record.part = path.join(" ");
                }
                self.reports.push((from.serial, swap.token, "refused"));
                return Ok(());
            }
        }
        self.now = times.at;
        for (held, new) in self.store.iter_mut().zip(store) {
            env.count += 1;
            for (item, new) in held.items.iter_mut().zip(new) {
                env.count += 1 + value_size(&new) + guard_in(&swap.to, &item.0, &new).1;
                item.1 = new;
            }
        }
        let waiting = self.store.iter_mut().flat_map(|held| &mut held.said);
        let waiting = waiting.filter_map(|message| message.holds.as_mut());
        for (one, new) in self.owed.iter_mut().chain(waiting).zip(owed) {
            for (call, new) in one.calls.iter_mut().zip(new) {
                env.count += 1 + value_size(&new) + guard_in(&swap.to, &call.0, &new).1;
                call.1 = new;
            }
        }
        let mut cells = swap.to.start();
        for (key, how) in &swap.map {
            let before = env.old.get(key).cloned();
            let v = match (how, before.as_ref()) {
                (How::Start, _) => cells[key].clone(),
                (How::Keep, _) => env.old[key].clone(),
                // The same cell with a value that fits the new type: that value stays.
                (How::Convert(_), Some(old)) if fits(old, &wanted[key]) => old.clone(),
                // A part of a record or of an array that fits its new type stays too (B09).
                (How::Convert(e), old) => {
                    let new = eval(&swap.to.defs, &mut env, e)?;
                    match old {
                        Some(old) => kept(old, new, &wanted[key]),
                        None => new,
                    }
                }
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
            why: "",
            count: env.count,
            from,
            value: None,
            input: None,
            part: String::new(),
        };
        self.log.push(ran.clone());
        self.trace.push(ran);
        self.first_rows = swap.to.observation.as_ref().and_then(zero);
        (self.program, self.cells, self.used) = (swap.to, cells, false);
        self.keep(counted);
        (self.token, self.fresh) = (Some((from.serial, swap.token)), true);
        Ok(())
    }

    // The adapter binds a producer before publication. A replay can also describe
    // swaps and reports together; reserve the possible routes before binding them.
    fn output_places(&self) -> i128 {
        let places = crate::today::output_places;
        let mut n = places(&self.program).max(self.adapter_outputs as i128);
        for (_, swap) in &self.waiting {
            n = n.max(places(&swap.to));
        }
        if let Some(g) = &self.growth {
            n = n.max(places(&g.request.unchanged.to));
            if let Some((_, _, alt)) = &g.request.after_shrink {
                n = n.max(places(&alt.to));
            }
        }
        n
    }

    /// Prepare independent producer lanes for a program that has no engine shape.
    pub fn prepare_outputs(&mut self, count: usize) {
        self.adapter_outputs = count;
    }

    pub fn publish_from(&mut self, producer: usize, report: impl FnOnce() -> Entry) -> bool {
        if producer as i128 >= self.output_places()
            && !self.open_producers.contains(&(producer as i128))
        {
            return false;
        }
        self.enqueue_report(Some(producer as i128), report)
    }

    fn enqueue_report(&mut self, lane: Option<i128>, report: impl FnOnce() -> Entry) -> bool {
        if self.pending_report_count() == MOST_REPORTS {
            return false;
        }
        let report = report();
        report.report_ready_at().is_ok() && self.pending_reports.push((lane, report)).is_ok()
    }

    pub fn publish_report(&mut self, report: impl FnOnce() -> Entry) -> bool {
        if self.pending_report_count() == MOST_REPORTS {
            return false;
        }
        let report = report();
        let lane = crate::today::producer(&report, self.output_places());
        self.enqueue_report(lane, || report)
    }

    pub fn pending_report_count(&self) -> usize {
        self.pending_reports.len()
    }

    /// Wake N: the entries that the cutoff took, by queue, then the frame for `time`.
    /// `INPUT`: the entries are more than one wake takes. The machine did not change.
    pub fn wake(&mut self, time: i128, mut taken: Vec<(u32, Vec<Entry>)>) -> Res<Vec<(u8, Tag)>> {
        let mut incoming_reports = 0;
        let mut beats = 0;
        let mut readings = 0;
        let mut other_swaps = 0;
        let mut other_commands = 0;
        for (queue, entries) in &taken {
            for entry in entries {
                if *queue == REPORTS {
                    entry.report_ready_at()?;
                    incoming_reports += 1;
                } else {
                    if let Entry::Told {
                        entry,
                        output_times,
                        ..
                    } = entry
                    {
                        if matches!(entry.as_ref(), Entry::Told { .. }) {
                            return Err("INPUT: an entry is told two times".into());
                        }
                        if output_times.is_some() {
                            return Err("INPUT: output times outside the report queue".into());
                        }
                    }
                    let places = entry_places(entry);
                    match *queue {
                        BEATS => beats += places,
                        READINGS => readings += places,
                        PROGRAMS => other_swaps += places,
                        _ => other_commands += places,
                    }
                }
            }
        }
        if incoming_reports > MOST_REPORTS - self.pending_report_count() {
            return Err("INPUT: the output reports do not fit in their queue (K4)".into());
        }
        let presses = self
            .presses
            .iter()
            .map(|press| entry_places(&press.entry))
            .sum::<usize>();
        if presses + other_commands > MOST_COMMANDS
            || beats > MOST_BEATS
            || readings > MOST_READINGS
            || self.waiting.len() + usize::from(self.growth.is_some()) + other_swaps > MOST_SWAPS
        {
            return Err("INPUT: the entries are more than one wake takes (K4)".into());
        }
        if self.presses.iter().any(|press| press.stamp > time)
            || (self.growth.is_some() && other_swaps > 0)
        {
            return Err("INPUT: the press publications do not belong to this cutoff".into());
        }
        let cutoff_bound = self.cutoff_bound(&taken)?;
        let outputs = taken
            .iter()
            .filter(|(q, _)| *q == PROGRAMS)
            .flat_map(|(_, v)| v)
            .fold(self.output_places(), |n, e| {
                let e = if let Entry::Told { entry, .. } = e {
                    entry
                } else {
                    e
                };
                if let Entry::Swap { swap, .. } = e {
                    n.max(crate::today::output_places(&swap.to))
                } else {
                    n
                }
            });
        // Replay batches use the same places as published adapter reports.
        for (_, entries) in taken.iter_mut().filter(|(queue, _)| *queue == REPORTS) {
            for entry in entries.drain(..) {
                let lane = crate::today::producer(&entry, outputs);
                if self.pending_reports.push((lane, entry)).is_err() {
                    return Err("LAW: a checked report has no place in its queue".into());
                }
            }
        }
        let start_shape = self.program.ports.get("start").cloned();
        let mut payloads = BTreeMap::new();
        let mut retargets = BTreeMap::new();
        let mut press_claims = BTreeMap::new();
        let mut serials = BTreeMap::new();
        // The published commands precede other arrivals in the same input queue.
        let published: Vec<_> = std::mem::take(&mut self.presses)
            .into_iter()
            .map(|press| {
                let serial = serials
                    .entry(press.queue)
                    .or_insert_with(|| self.serial.get(&press.queue).copied().unwrap_or(0));
                *serial += 1;
                let e = if let Entry::Told { entry, .. } = &press.entry {
                    entry
                } else {
                    &press.entry
                };
                let values = match e {
                    Entry::Item { value, .. } => vec![value.clone()],
                    Entry::Bundle { items, .. } => items
                        .iter()
                        .filter(|(p, _)| matches(p.as_bytes(), b"start"))
                        .map(|(_, v)| v.clone())
                        .collect(),
                    _ => unreachable!(),
                };
                let mut values: Vec<Value> = values;
                for (v, (_, i)) in values.iter_mut().zip(&press.assignments) {
                    Claim::retarget(v, *i);
                }
                payloads.insert((press.queue, *serial), values);
                retargets.insert((press.queue, *serial), press.assignments);
                press_claims.insert((press.queue, *serial), press.claims);
                (press.queue, vec![press.entry])
            })
            .collect();
        taken.splice(..0, published);
        let first_receipt = self.serial.get(&PROGRAMS).copied().unwrap_or(0) + 1;
        let earlier_growth = self
            .growth
            .as_ref()
            .filter(|g| {
                g.receipt > first_receipt && self.waiting.first().is_some_and(|(t, _)| g.stamp < *t)
            })
            .map(|g| g.receipt);
        let program_floor = self.floor.get(&(PROGRAMS, None)).copied();
        let growth = self.growth.take().and_then(|growth| {
            let receipt = growth.receipt;
            self.waiting.insert(
                (receipt - first_receipt) as usize,
                (growth.stamp, growth.request.unchanged),
            );
            growth
                .request
                .after_shrink
                .map(|alternative| (receipt, alternative))
        });
        // The wake takes each swap of the program queue: the 2 places are free again.
        let waiting: Vec<Entry> = std::mem::take(&mut self.waiting)
            .into_iter()
            .map(|(stamp, swap)| Entry::Swap {
                stamp,
                swap: Box::new(swap),
            })
            .collect();
        if !waiting.is_empty() {
            taken.insert(0, (PROGRAMS, waiting));
        }
        let mut reports = Vec::new();
        let mut ended = std::collections::BTreeSet::new();
        let mut lanes = Vec::new();
        let mut blocked = std::collections::BTreeSet::new();
        // Examine each occupied place once. Keep a producer's later reports behind
        // its first unfinished one, but take ready reports from other producers.
        for _ in 0..self.pending_reports.len() {
            let (lane, next) = self.pending_reports.pop().expect("occupied report place");
            if blocked.contains(&lane) || next.report_ready_at()? > time {
                blocked.insert(lane);
                assert!(self.pending_reports.push((lane, next)).is_ok());
            } else {
                lanes.push(lane);
                reports.push(next);
            }
        }
        taken.retain(|(queue, _)| *queue != REPORTS);
        taken.push((REPORTS, reports));
        // The order in which the queues are listed has no effect.
        taken.sort_by_key(|(queue, _)| place(*queue));
        // What an adapter told with an entry goes to the records of that entry.
        let mut told = BTreeMap::new();
        for (listed, (_, entries)) in taken.iter_mut().enumerate() {
            for (i, entry) in entries.iter_mut().enumerate() {
                let whole = std::mem::replace(
                    entry,
                    Entry::Refused {
                        stamp: 0,
                        tag: None,
                    },
                );
                *entry = match whole {
                    Entry::Told {
                        t1,
                        written,
                        output_times,
                        entry,
                    } => {
                        told.insert((listed, i), (t1, written, output_times));
                        *entry
                    }
                    other => other,
                };
                if matches!(entry, Entry::Told { .. }) {
                    return Err("INPUT: an entry is told two times".into());
                }
            }
        }
        self.n += 1;
        self.checked = 0;
        self.copy_work = 0;
        let mut staged = 0usize;
        self.log.clear();
        self.trace.clear();
        self.reports.clear();
        let wake = time.clamp(0, MOST);
        // The refusal queue has 256 places for each wake: a packet that an adapter refused
        // after that is dropped and only counted (K4; round 4, B06).
        let mut packets: Vec<(i128, usize, usize)> = Vec::new();
        for (listed, (_, entries)) in taken.iter().enumerate() {
            for (i, entry) in entries.iter().enumerate() {
                if let Entry::Refused { stamp, .. } = entry {
                    packets.push((*stamp, listed, i));
                }
            }
        }
        packets.sort();
        let dropped: Vec<(usize, usize)> = packets
            .iter()
            .skip(MOST_REFUSED)
            .map(|(_, listed, i)| (*listed, *i))
            .collect();
        // The places of the command queues that the entries of this wake took so far.
        let mut used = 0usize;
        // One order for each thing that happens: (time, place of the queue, serial). An entry
        // arrives at its arrival. A held bundle is due at its tag.
        let mut events: BTreeMap<(i128, u64, u64), (From, Event)> = BTreeMap::new();
        for (listed, (queue, entries)) in taken.into_iter().enumerate() {
            for (i, entry) in entries.into_iter().enumerate() {
                if dropped.contains(&(listed, i)) {
                    self.add("dropped-packet");
                    continue;
                }
                let serial = self.serial.entry(queue).or_default();
                *serial += 1;
                let (stamp, tag) = match &entry {
                    Entry::Bundle { stamp, tag, .. } | Entry::Refused { stamp, tag } => {
                        (*stamp, *tag)
                    }
                    Entry::Item { stamp, .. } | Entry::Swap { stamp, .. } => (*stamp, None),
                    Entry::Told { .. } => return Err("INPUT: an entry is told two times".into()),
                };
                let (t1, written, output_times) =
                    told.get(&(listed, i)).copied().unwrap_or_default();
                // Extended silence can cover a later press and prove its end. Run that
                // evidence at its observation time, keeping the original event stamp.
                let mut turn = stamp;
                if queue == REPORTS
                    && let Entry::Item { port, value, .. } = &entry
                    && port == "output"
                    && let Some((eligible, through)) = silence_evidence(value)
                    && stamp < eligible
                    && eligible <= through
                {
                    turn = through;
                }
                // An arrival cannot pass an earlier entry in its queue.
                let lane = if queue == REPORTS { lanes[i] } else { None };
                if let Some(o) = lane {
                    match crate::today::link_change(&entry) {
                        Some(true) => {
                            self.open_producers.insert(o);
                            ended.remove(&o);
                        }
                        Some(false) => {
                            self.open_producers.remove(&o);
                            ended.insert(o);
                        }
                        None => {
                            ended.remove(&o);
                        }
                    }
                }
                let floor = self.floor.entry((queue, lane)).or_insert(turn);
                *floor = (*floor).max(turn);
                let effective = if queue == PROGRAMS && earlier_growth == Some(*serial) {
                    program_floor.map_or(turn, |previous| previous.max(turn))
                } else {
                    *floor
                };
                let output_times = output_times.or_else(|| match &entry {
                    Entry::Item { port, value, .. } if queue == REPORTS && port == "output" => {
                        Some(OutputTimes {
                            produced: report_produced(stamp, value),
                            published: None,
                        })
                    }
                    _ => None,
                });
                let from = From {
                    queue,
                    serial: *serial,
                    stamp,
                    tag,
                    t1,
                    written,
                    output_times,
                };
                // Admission measures the original once, before any call or swap runs.
                let detail = match &entry {
                    Entry::Item { port, value, .. } => Some(Detail::prepare(
                        std::iter::once((port.as_str(), value)),
                        PACKET_UNITS - staged,
                    )),
                    Entry::Bundle { items, .. } => Some(Detail::prepare(
                        items.iter().map(|(p, v)| (p.as_str(), v)),
                        PACKET_UNITS - staged,
                    )),
                    _ => None,
                };
                if let Some((d, units)) = detail {
                    staged += units;
                    self.details.insert((queue, *serial), d);
                }
                events.insert(
                    (effective, place(queue), *serial),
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
        for (t, from, _) in self
            .owed
            .iter()
            .filter_map(|o| o.due)
            .filter(|(t, _, _)| *t <= time)
        {
            events.insert((t, place(from.queue), from.serial), (from, Event::Releases));
        }
        let mut growth = growth;
        while let Some(((effective, place, serial), (from, event))) = events.pop_first() {
            let assignments = retargets
                .remove(&(from.queue, from.serial))
                .unwrap_or_default();
            let claimed_shape = if matches!(event, Event::Arrives(..))
                && press_claims.remove(&(from.queue, from.serial)).is_some()
            {
                payloads.remove(&(from.queue, from.serial));
                start_shape.as_ref()
            } else {
                None
            };
            if matches!(event, Event::Releases)
                && !self
                    .owed
                    .iter()
                    .any(|o| o.due.is_some_and(|(t, f, _)| t == effective && f == from))
            {
                continue;
            }
            // `sent` is the stamp as it came, or the tag of a held bundle. The turn of an
            // entry can be later: the arrival of the entry before it in its queue raises the
            // turn, not the stamp (round 4, B08).
            let sent = match event {
                Event::Due | Event::Releases => effective,
                Event::Arrives(..) => from.stamp,
            }
            .clamp(0, MOST);
            let times = Times {
                at: effective.clamp(0, MOST).max(self.now),
                sent,
                wake,
                shown: self.shown,
                number: i128::from(self.n),
            };
            // An entry with a turn before the last turn is late: a cutoff took it after a
            // later turn ran (N7; round 3, B05, B06). It is not held back.
            if (effective, place) < self.turn {
                self.note("late", "", times, from);
            } else {
                self.turn = (effective, place);
            }
            let measured = self
                .details
                .get(&(from.queue, from.serial))
                .is_some_and(|d| d.units(None, true).is_some());
            let sized = |v: &Value| {
                1 + if measured {
                    value_size(v).min(self.program.largest_port)
                } else {
                    self.program.largest_port
                }
            };
            self.weight = match &event {
                Event::Arrives(_, Entry::Item { value, .. }) => sized(value),
                Event::Arrives(_, Entry::Bundle { items, .. }) => {
                    1 + items
                        .iter()
                        .take(MOST_COMMANDS)
                        .map(|(_, v)| sized(v))
                        .sum::<u128>()
                }
                _ => 1,
            };
            // The places of the command queues: 256, and each owed release holds one of
            // them until it comes (K4; round 4, B20).
            // A hold in a held bundle keeps the place of its release from the turn in
            // which the bundle was accepted (round 3, B08).
            let kept: usize = self.store.iter().map(Held::holds).sum();
            let free = MOST_COMMANDS.saturating_sub(used + self.owed.len() + kept);
            match event {
                Event::Arrives(_, Entry::Refused { .. }) => {
                    self.note("refused-bundle", "packet", times, from)
                }
                Event::Arrives(_, Entry::Told { .. }) => {
                    return Err("INPUT: an entry is told two times".into());
                }
                Event::Releases => {
                    while let Some((at, index)) = self
                        .owed
                        .iter()
                        .enumerate()
                        .filter_map(|(at, o)| {
                            let (t, f, i) = o.due?;
                            (t == effective && f == from).then_some((at, i))
                        })
                        .min_by_key(|(_, i)| *i)
                    {
                        let owed = self.owed.remove(at);
                        self.run_owed(owed, times, from, index)?;
                    }
                }
                Event::Due => {
                    let at = self
                        .store
                        .iter()
                        .position(|held| (held.place, held.from.serial) == (place, serial))
                        .ok_or("a due bundle is not in the store")?;
                    let held = self.store.remove(at);
                    let calls = held.items.iter().zip(held.origins.iter().map(|&i| Some(i)));
                    match self.items(times, from, calls)? {
                        Some(why) => {
                            self.note_bundle(why, times, from);
                            self.refused_releases(
                                held.said.iter().map(|m| (&m.port, &m.value)),
                                times,
                                from,
                                effective,
                                &mut events,
                            )?;
                        }
                        None => self.settle(held.queue, held.said),
                    }
                }
                Event::Arrives(queue, Entry::Swap { swap, .. }) if queue != PROGRAMS => {
                    // Not in the program queue: it has no receipt (round 3, B22).
                    self.note("refused-swap", "queue", times, from);
                    self.reports.push((0, swap.token, "refused"));
                }
                Event::Arrives(_, Entry::Swap { mut swap, .. }) => {
                    if growth
                        .as_ref()
                        .is_some_and(|(receipt, _)| *receipt == from.serial)
                    {
                        let (_, (receipt, token, smaller)) = growth.take().ok_or("growth")?;
                        if self.token == Some((receipt, token)) && self.program.id == smaller.from {
                            *swap = smaller;
                        } else if self.program.id != swap.from
                            || !self.reports.contains(&(receipt, token, "refused"))
                        {
                            self.note("refused-swap", "from", times, from);
                            self.reports.push((from.serial, swap.token, "refused"));
                            continue;
                        }
                    }
                    self.swap(times, from, *swap, &press_claims, &payloads)?;
                }
                Event::Arrives(queue, Entry::Item { .. }) if queue == PROGRAMS => {
                    let original = None;
                    self.note_message("refused-item", "queue", times, from, original)
                }
                Event::Arrives(queue, Entry::Bundle { .. })
                    if queue == PROGRAMS || queue == REPORTS =>
                {
                    self.note_bundle("queue", times, from)
                }
                // A report states no hold: the report queue keeps no place for a release.
                Event::Arrives(
                    queue,
                    Entry::Item {
                        ref port, ref owes, ..
                    },
                ) if queue == REPORTS && (port != "output" || owes.is_some()) => {
                    let original = None;
                    self.note_message("refused-item", "queue", times, from, original)
                }
                Event::Arrives(_, Entry::Bundle { ref items, .. })
                    if items.len() > MOST_COMMANDS =>
                {
                    self.note_bundle("size", times, from);
                    self.refused_releases(
                        items.iter().map(|(p, v)| (p, v)),
                        times,
                        from,
                        effective,
                        &mut events,
                    )?;
                }
                Event::Arrives(
                    queue,
                    Entry::Item {
                        port, value, owes, ..
                    },
                ) => {
                    let original = None;
                    // The release that the engine owed is named by the value that its hold
                    // stated. It is never refused (K4): it runs as the patch in force has
                    // it, with a gap for each field that is gone.
                    let came = self.owed.iter().position(|owed| {
                        (owed.queue, &owed.port, &owed.stated) == (queue, &port, &value)
                    });
                    // The release that came has its kept place. Each other item needs a
                    // free place, and a hold needs one more for its release.
                    let commands = commands(queue);
                    let items = match came {
                        Some(at) => Ok(self.owed[at].calls.clone()),
                        None if commands && free == 0 => Err("full"),
                        None => self.resolve_published(
                            &port,
                            &value,
                            queue == REPORTS,
                            false,
                            claimed_shape,
                            &assignments,
                        ),
                    };
                    // A hold is taken with its release, or not at all. The release is
                    // matched as an item is: each port that its name matches must take the
                    // value, and all of them are one obligation (round 4, B19).
                    let mut calls = Vec::new();
                    let items = items.and_then(|items| match &owes {
                        Some((port, value)) => {
                            calls = self
                                .resolve_published(port, value, false, false, None, &assignments)
                                .map_err(|_| "release")?;
                            let places = usize::from(came.is_none()) + 1;
                            let refuser =
                                |(port, _): &(String, Value)| self.program.refusers.contains(port);
                            if calls.iter().any(refuser) {
                                // A port that can refuse is no release that is owed.
                                Err("release")
                            } else if places > free + usize::from(came.is_some()) {
                                Err("owed")
                            } else {
                                Ok(items)
                            }
                        }
                        None => Ok(items),
                    });
                    let items = match items {
                        Ok(items) => items,
                        Err(why) => {
                            self.note_message("refused-item", why, times, from, original);
                            continue;
                        }
                    };
                    if start_claims(&self.cells, &items).any(|claim| {
                        self.store
                            .iter()
                            .flat_map(|held| &held.claims)
                            .chain(press_claims.values().flatten())
                            .any(|other| claim.conflicts(*other))
                    }) {
                        self.note_message("refused-item", "slot", times, from, original);
                        continue;
                    }
                    // The check of the item and of its release. A release that came was
                    // checked when its hold was taken.
                    if came.is_none() {
                        self.checked += self.check(&items);
                    }
                    self.checked += self.check(&calls);
                    // A `refuse` statement ran: the item is refused, and it took no place.
                    if let Some(why) =
                        self.items(times, from, items.iter().map(|call| (call, original)))?
                    {
                        self.note_message("refused-item", why, times, from, original);
                        continue;
                    }
                    // Its kept place is free again.
                    match came {
                        Some(at) => drop(self.owed.remove(at)),
                        None if commands => used += 1,
                        None => {}
                    }
                    if let Some((port, stated)) = owes {
                        self.owed.push(Owed {
                            due: None,
                            queue,
                            port,
                            stated,
                            calls,
                        });
                    }
                }
                Event::Arrives(
                    queue,
                    Entry::Bundle {
                        tag, items, owes, ..
                    },
                ) => {
                    if owes.keys().any(|at| *at >= items.len()) {
                        return Err("INPUT: a release of a bundle names no message".into());
                    }
                    // A message that is equal to a release that the engine owes to this
                    // queue is that release: it has its kept place, and it runs as the
                    // patch in force has it. Each owed release is one message at most.
                    let mut came: Vec<Option<usize>> = Vec::new();
                    for (name, value) in &items {
                        let equal = |(at, owed): (usize, &Owed)| {
                            let same =
                                (owed.queue, &owed.port, &owed.stated) == (queue, name, value);
                            (same && !came.contains(&Some(at))).then_some(at)
                        };
                        let at = self.owed.iter().enumerate().find_map(equal);
                        came.push(at);
                    }
                    // One place for each other message, and one when the bundle has none.
                    let new = came.iter().filter(|at| at.is_none()).count();
                    let messages = if items.is_empty() { 1 } else { new };
                    let originals = || items.iter().map(|(p, v)| (p, v));
                    if commands(queue) && messages > free {
                        self.note_bundle("full", times, from);
                        self.refused_releases(originals(), times, from, effective, &mut events)?;
                        continue;
                    }
                    if commands(queue) {
                        used += messages;
                    }
                    // The program in force takes each item, or the bundle is refused whole
                    // now: a bundle that is not accepted takes no place of the store.
                    let mut calls = Vec::new();
                    let mut why = None;
                    let mut origins = Vec::new();
                    let mut unmapped = Vec::new();
                    for (i, (item, at)) in items.iter().zip(&came).enumerate() {
                        match at {
                            Some(at) => calls.extend(self.owed[*at].calls.clone()),
                            None => match self.resolve_published(
                                &item.0,
                                &item.1,
                                false,
                                true,
                                claimed_shape,
                                &assignments,
                            ) {
                                Ok(some) if some.is_empty() => unmapped.push(i),
                                Ok(some) => calls.extend(some),
                                Err(word) => why = why.or(Some(word)),
                            },
                        }
                        origins.resize(calls.len(), i);
                    }
                    // A hold is taken with its release, or not at all, and so is its
                    // bundle: the release is checked as the release of an item is, and
                    // each hold needs one more free place (round 3, B08).
                    let mut said = Vec::new();
                    for at in 0..items.len() {
                        let holds = match owes.get(&at) {
                            None => None,
                            Some((name, stated)) => {
                                let calls = self
                                    .resolve_published(
                                        name,
                                        stated,
                                        false,
                                        false,
                                        None,
                                        &assignments,
                                    )
                                    .unwrap_or_default();
                                let refuser = |(port, _): &(String, Value)| {
                                    self.program.refusers.contains(port)
                                };
                                if calls.is_empty() || calls.iter().any(refuser) {
                                    why = why.or(Some("release"));
                                    None
                                } else {
                                    Some(Owed {
                                        due: None,
                                        queue,
                                        port: name.clone(),
                                        stated: stated.clone(),
                                        calls,
                                    })
                                }
                            }
                        };
                        said.push(holds);
                    }
                    if why.is_none() && commands(queue) && messages + owes.len() > free {
                        why = Some("owed");
                    }
                    if let Some(why) = why {
                        self.note_bundle(why, times, from);
                        self.refused_releases(originals(), times, from, effective, &mut events)?;
                        continue;
                    }
                    let claims: Vec<_> = start_claims(&self.cells, &calls).collect();
                    if claims.iter().any(|claim| {
                        self.store
                            .iter()
                            .flat_map(|held| &held.claims)
                            .chain(press_claims.values().flatten())
                            .any(|other| claim.conflicts(*other))
                    }) {
                        self.note_bundle("slot", times, from);
                        self.refused_releases(originals(), times, from, effective, &mut events)?;
                        continue;
                    }
                    // The check of each message that is no owed release, and of the
                    // release of each hold.
                    for (item, at) in items.iter().zip(&came) {
                        if at.is_none() {
                            let calls = self.resolve_published(
                                &item.0,
                                &item.1,
                                false,
                                true,
                                claimed_shape,
                                &assignments,
                            );
                            self.checked += self.check(&calls.unwrap_or_default());
                        }
                    }
                    let releases = said.iter().flatten();
                    let releases: u128 = releases.map(|owed| self.check(&owed.calls)).sum();
                    self.checked += releases;
                    let Some(tag) = tag.filter(|tag| *tag > effective) else {
                        let first = self.trace.len();
                        match self.items(
                            times,
                            from,
                            calls.iter().zip(origins.iter().map(|&i| Some(i))),
                        )? {
                            Some(why) => {
                                self.note_bundle(why, times, from);
                                self.refused_releases(
                                    originals(),
                                    times,
                                    from,
                                    effective,
                                    &mut events,
                                )?;
                            }
                            None => {
                                self.commit_unmapped(&unmapped, times, from, first);
                                self.settle(queue, into_messages(items, said));
                            }
                        }
                        continue;
                    };
                    // A scheduled bundle has its places from its arrival to its tag: one for
                    // each item, and one when it has no item.
                    // The store as it is at this turn: a bundle leaves it at its own turn, so
                    // no moment has more bundles than places (round 3, B13, B15).
                    let places = items.len().max(1);
                    let used: usize = self.store.iter().map(|held| held.places).sum();
                    if used + places > self.places {
                        self.note_bundle("store", times, from);
                        self.refused_releases(originals(), times, from, effective, &mut events)?;
                        continue;
                    }
                    if let Some(slots) = slots(&self.cells)
                        && claims.iter().enumerate().any(|(i, claim)| {
                            !claim.fits(slots)
                                || claims[..i].iter().any(|other| claim.conflicts(*other))
                        })
                    {
                        self.note_bundle("slot", times, from);
                        self.refused_releases(originals(), times, from, effective, &mut events)?;
                        continue;
                    }
                    self.commit_unmapped(&unmapped, times, from, self.trace.len());
                    self.note("held", "", times, from);
                    if tag <= time {
                        events.insert((tag, place, serial), (from, Event::Due));
                    }
                    self.store.push(Held {
                        tag,
                        place,
                        from,
                        items: calls,
                        origins,
                        places,
                        queue,
                        said: into_messages(items, said),
                        claims,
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
            number: i128::from(self.n),
        };
        let ran = blocks(
            &self.program,
            self.cells.clone(),
            times,
            None,
            true,
            self.first_rows.as_ref(),
        )?;
        let result = ran.result.ok_or("no result")?;
        let count = ran.count + 1 + self.observe(&result)?;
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
            why: "",
            count,
            from: From::default(),
            value: None,
            input: None,
            part: String::new(),
        };
        self.log.push(ran.clone());
        self.trace.push(ran);
        // A program that made a frame is in use: the next swap takes its `each` step
        // (S3; round 4, B05).
        self.fresh = false;
        if !self.used {
            self.used = true;
            if let Some((receipt, token)) = self.token {
                self.reports.push((receipt, token, "runs"));
            }
        }
        // The count of the wake is within its bound (L9; part C; round 3, B18).
        let (trace_work, lost) = self
            .output_trace
            .as_mut()
            .map_or((0, 0), |trace| trace.write(self.n));
        self.lose_trace(lost);
        let records: u128 = self.trace.iter().map(|ran| 1 + ran.count).sum();
        let mut lost = 0;
        for r in &self.trace {
            if matches!(r.input, Some(InputTrace::Missing { .. }))
                && let Some(d) = self.details.get_mut(&(r.from.queue, r.from.serial))
                && !d.reported_loss
            {
                d.reported_loss = true;
                lost += 1;
            }
        }
        self.lose_trace(lost);
        self.details.retain(|key, _| {
            self.store
                .iter()
                .any(|h| *key == (h.from.queue, h.from.serial))
                || self
                    .owed
                    .iter()
                    .any(|o| o.due.is_some_and(|(_, f, _)| *key == (f.queue, f.serial)))
        });
        self.spent = records + self.checked + trace_work + (staged + self.copy_work) as u128;
        if self.spent > cutoff_bound {
            return Err(format!(
                "LAW: the count {} of a wake is more than its bound {}",
                self.spent, cutoff_bound
            ));
        }
        // A prepared but refused route leaves no permanent floor. Retain an old
        // route until every record already bound to it (including its end) drains.
        let places = self.output_places();
        self.floor.retain(|(q, lane), _| {
            *q != REPORTS
                || lane.is_none_or(|o| {
                    (o < places && !ended.contains(&o))
                        || self.open_producers.contains(&o)
                        || self.pending_reports.iter().any(|(l, _)| *l == Some(o))
                })
        });
        // The next wake reads the time of this frame as `shown`. No cell holds it.
        self.shown = wake;
        self.mix(&result)
    }

    /// Keep the first row with a word, including zero-valued words and words that
    /// lose in the Mixer. Empty wakes can supply that row but never change a cell.
    fn observe(&mut self, result: &Value) -> Res<u128> {
        self.offered.clear();
        let Some(Value::Arr(rows)) = &mut self.first_rows else {
            return Ok(0);
        };
        let Value::Rec(parts) = result else {
            return Err("no result fields".into());
        };
        let Value::Arr(sources) = &parts[0].1 else {
            return Err("no sources".into());
        };
        let has_word = |row: &[Value]| {
            row.iter()
                .any(|v| matches!(v, Value::Variant(t, _) if t == "word"))
        };
        let mut cost = 0;
        for (row, source) in rows.iter_mut().zip(sources) {
            let Value::Arr(first) = row else {
                return Err("no observation row".into());
            };
            let Value::Variant(tag, sounds) = source else {
                return Err("no source tag".into());
            };
            let mut lit = false;
            if tag == "sounds" {
                let Value::Rec(parts) = &**sounds else {
                    return Err("no source fields".into());
                };
                let Value::Arr(all) = &parts[2].1 else {
                    return Err("no offers".into());
                };
                let offers = &all[..first.len()];
                lit = has_word(offers);
                cost += first.len() as u128 * 2;
                if lit && !has_word(first) {
                    first.clone_from_slice(offers);
                    cost += offers.iter().map(value_size).sum::<u128>();
                }
            }
            self.offered.push(lit);
            cost += 1;
        }
        Ok(cost)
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
        // The words of a list of offers, in the order of the list. The Mixer names a field
        // by its place in the order of the numbers.
        let numbers = &self.program.patch.numbers;
        let words = |offers: Value| -> Res<Vec<(usize, u16)>> {
            let mut out = Vec::new();
            for offer in list(offers)? {
                let Value::Variant(tag, word) = offer else {
                    return Err(bad());
                };
                if tag == "word" {
                    let number = u64::try_from(int(part(&word, "field")?)?).map_err(|_| bad())?;
                    out.push((
                        numbers.binary_search(&number).map_err(|_| bad())?,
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
