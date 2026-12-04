//! A scenario as text: programs, wakes and what the page states about them. `run` gives
//! one line for each frame, or the first statement of the scenario that is false.

use crate::kernel::Value;
use crate::machine::{Entry, InputTrace, Machine, OutputTimes, REPORTS, prepare};
use crate::mix::Tag;
use crate::program::{Program, load};
use crate::sexp::{Res, Sexp, parse};
use std::collections::BTreeMap;

/// A number. With `ms` after it: that number of milliseconds, as nanoseconds.
fn int(e: &Sexp) -> Res<i128> {
    let word = e.atom()?;
    let (digits, unit) = match word.strip_suffix("ms") {
        Some(digits) => (digits, 1_000_000),
        None => (word, 1),
    };
    let number = digits.parse::<i128>();
    let number = number.map_err(|_| format!("{e} is not a number"))?;
    number
        .checked_mul(unit)
        .ok_or_else(|| format!("{e} does not fit 128 bits"))
}

/// The numbers of `(word (name n) ...)`, in the order of `names`.
fn sizes<const N: usize>(e: &Sexp, word: &str, names: [&str; N]) -> Res<[usize; N]> {
    let (head, parts) = e.form()?;
    if head != word || parts.len() != N {
        return Err(format!("{e} is not ({word} ({}) ...)", names.join(" n) (")));
    }
    let mut out = [0; N];
    for ((part, name), out) in parts.iter().zip(names).zip(&mut out) {
        let (head, [n]) = part.form()? else {
            return Err(format!("{part} is not ({name} n)"));
        };
        if head != name {
            return Err(format!("{part} is not ({name} n)"));
        }
        *out = int(n)? as usize;
    }
    Ok(out)
}

/// The engine program of today (`today::text`) as a program of a scenario:
/// `(engine name (sizes (plays n) (grabs n) (grab n) (connections n) (ids n) (outputs n))
/// (tree (nodes n) (items n) (words n) (targets n) (size n)) (space n) patch ...)`.
/// The files are in `../engine`, or in the directory that `ENGINE` names.
fn engine(parts: &[Sexp]) -> Res<Sexp> {
    use crate::today::{Sizes, Tree, text};
    let [name, all, tree, space, patch @ ..] = parts else {
        return Err("an engine is (engine name (sizes ...) (tree ...) (space n) patch ...)".into());
    };
    let [plays, grabs, grab, connections, ids, outputs] = sizes(
        all,
        "sizes",
        ["plays", "grabs", "grab", "connections", "ids", "outputs"],
    )?;
    let [nodes, items, words, targets, size] =
        sizes(tree, "tree", ["nodes", "items", "words", "targets", "size"])?;
    let ("space", [space]) = space.form()? else {
        return Err(format!("{space} is not (space n)"));
    };
    let space = int(space)? as usize;
    let tree = Tree {
        nodes,
        items,
        words,
        targets,
        size,
    };
    let sizes = Sizes {
        plays,
        grabs,
        grab,
        connections,
        ids,
        outputs,
        tree,
    };
    let patch: Vec<String> = patch.iter().map(Sexp::to_string).collect();
    let files = std::env::var("ENGINE").unwrap_or("../engine".into());
    let text = text(name.atom()?, sizes, space as u32, &patch.join(" "), &files);
    Ok(parse(&text)?.remove(0))
}

/// The value of an item, written whole: a number, `true`, `false`, `(rec (name value) ...)`,
/// `(arr value ...)`, `(tag name)` or `(tag name value)`. No name of a program can be in it.
pub fn literal(e: &Sexp) -> Res<Value> {
    if let Sexp::Atom(word) = e {
        return match word.as_str() {
            "true" => Ok(Value::Bool(true)),
            "false" => Ok(Value::Bool(false)),
            _ => int(e).map(Value::Int),
        };
    }
    match e.form()? {
        ("rec", fields) => {
            let mut out = Vec::new();
            for field in fields {
                let [name, value] = field.list()? else {
                    return Err(format!("{field} is not (name value)"));
                };
                out.push((name.atom()?.to_string(), literal(value)?));
            }
            Ok(Value::Rec(out))
        }
        ("arr", items) => Ok(Value::Arr(items.iter().map(literal).collect::<Res<_>>()?)),
        ("tag", [name]) => Ok(Value::Variant(
            name.atom()?.to_string(),
            Box::new(Value::Rec(Vec::new())),
        )),
        ("tag", [name, value]) => Ok(Value::Variant(
            name.atom()?.to_string(),
            Box::new(literal(value)?),
        )),
        _ => Err(format!("{e} is not a written value")),
    }
}

/// A time tag: a number of the time unit, `now` for "immediately", or `(osc u)` for `u`
/// units of 2^-32 s after the start: the least time that is not before it.
/// With the time as it is written, in units of 2^-32 ns: two tags are compared before
/// the rounding.
fn tag_of(e: &Sexp) -> Res<Option<(i128, i128)>> {
    match e {
        Sexp::Atom(word) if word == "now" => Ok(None),
        Sexp::Atom(_) => int(e).map(|ns| Some((ns << 32, ns))),
        Sexp::List(_) => {
            let ("osc", [units]) = e.form()? else {
                return Err(format!("{e} is not a time tag"));
            };
            let scaled = int(units)? * 1_000_000_000;
            Ok(Some((
                scaled,
                (scaled + (1i128 << 32) - 1).div_euclid(1i128 << 32),
            )))
        }
    }
}

struct CapturedFrame {
    number: i128,
    time: i128,
    offered: Vec<Value>,
}

fn frame_evidence(
    evidence: &Sexp,
    number: i128,
    time: i128,
    captures: &BTreeMap<String, CapturedFrame>,
) -> Res<Value> {
    let bits = match evidence.form()? {
        ("capture", [name]) => {
            let captured = captures
                .get(name.atom()?)
                .ok_or_else(|| format!("no captured frame {name}"))?;
            if captured.number != number {
                return Err(format!(
                    "{name} has frame number {}, expected {number}",
                    captured.number
                ));
            }
            if captured.time != time {
                return Err(format!(
                    "{name} has frame time {}, expected {time}",
                    captured.time
                ));
            }
            captured.offered.clone()
        }
        ("offered", bits) => bits
            .iter()
            .map(|bit| match bit.atom()? {
                "true" => Ok(Value::Bool(true)),
                "false" => Ok(Value::Bool(false)),
                _ => Err(format!("{bit} is not an offered bit")),
            })
            .collect::<Res<_>>()?,
        _ => {
            return Err(format!(
                "{evidence} is not (capture name) or (offered bits ...)"
            ));
        }
    };
    Ok(Value::Arr(bits))
}

/// An outcome ends with `(capture name)` or `(offered bits ...)`.
fn output(
    entry: &Sexp,
    stamp: i128,
    parts: &[Sexp],
    captures: &BTreeMap<String, CapturedFrame>,
) -> Res<Value> {
    let number = |e: &Sexp| int(e).map(Value::Int);
    let rec = |parts: Vec<(&str, Value)>| {
        Value::Rec(parts.into_iter().map(|(n, v)| (n.to_string(), v)).collect())
    };
    let tag = |name: &str, v: Value| Value::Variant(name.to_string(), Box::new(v));
    let (head, _) = entry.form()?;
    Ok(match (head, parts) {
        ("attached", [o, stay, run]) => tag(
            head,
            rec(vec![
                ("output", number(o)?),
                ("stay", number(stay)?),
                ("run", number(run)?),
            ]),
        ),
        ("silent", [o, run, evidence @ ..]) => {
            let (eligible, through) = match evidence {
                [] => (stamp, stamp),
                [eligible, through] => (int(eligible)?, int(through)?),
                _ => return Err(format!("{entry} is not an item of an output")),
            };
            tag(
                head,
                rec(vec![
                    ("output", number(o)?),
                    ("run", number(run)?),
                    ("eligible", Value::Int(eligible)),
                    ("through", Value::Int(through)),
                ]),
            )
        }
        ("removed", [o]) => tag(head, number(o)?),
        ("outcome", [o, run, n, frame, t4, rest @ ..]) => {
            let Some((evidence @ Sexp::List(_), result)) = rest.split_last() else {
                return Err(format!(
                    "{entry} requires (capture name) or (offered bits ...)"
                ));
            };
            let result = match result {
                [word, w] if word.atom()? == "accepted" => tag("accepted", number(w)?),
                [word]
                    if matches!(
                        word.atom()?,
                        "dropped" | "failed" | "nobody-listens" | "not-called"
                    ) =>
                {
                    tag(word.atom()?, rec(Vec::new()))
                }
                _ => return Err(format!("{entry} is not an item of an output")),
            };
            let frame_number = int(n)?;
            let time = int(frame)?;
            let parts = vec![
                ("output", number(o)?),
                ("run", number(run)?),
                ("number", Value::Int(frame_number)),
                ("frame", Value::Int(time)),
                ("t4", number(t4)?),
                ("result", result),
                (
                    "offered",
                    frame_evidence(evidence, frame_number, time, captures)?,
                ),
            ];
            tag(head, rec(parts))
        }
        _ => return Err(format!("{entry} is not an item of an output")),
    })
}

fn output_item(entry: &Sexp, captures: &BTreeMap<String, CapturedFrame>) -> Res<Entry> {
    let (_, [stamp, rest @ ..]) = entry.form()? else {
        return Err(format!("{entry} is not an item of an output"));
    };
    let stamp = int(stamp)?;
    Ok(Entry::Item {
        stamp,
        port: "output".into(),
        value: output(entry, stamp, rest, captures)?,
        owes: None,
    })
}

/// One packet as its bundles (`semantics.md`, part F, "A packet"). The messages of a bundle
/// are one entry. Each bundle in it is an entry of its own, after it, with its own tag.
/// `None`: a bundle in it has a tag before the tag of the bundle around it.
/// The tag of a bundle as it was written, in units of 2^-32 s: only `(osc units)` has it.
fn written(tag: &Sexp) -> Option<u128> {
    match tag.form() {
        Ok(("osc", [units])) => int(units).ok().and_then(|units| u128::try_from(units).ok()),
        _ => None,
    }
}
/// The entry with what the adapter tells with it. Nothing told: the entry as it is.
fn told(entry: Entry, t1: Option<i128>, written: Option<u128>) -> Entry {
    match entry {
        Entry::Told {
            t1: first,
            written: second,
            output_times,
            entry,
        } => Entry::Told {
            t1: t1.or(first),
            written: written.or(second),
            output_times,
            entry,
        },
        entry if t1.is_none() && written.is_none() => entry,
        entry => Entry::Told {
            t1,
            written,
            output_times: None,
            entry: Box::new(entry),
        },
    }
}

fn lower(
    stamp: i128,
    tag: Option<(i128, i128)>,
    raw: Option<u128>,
    elements: &[Sexp],
) -> Res<Option<Vec<Entry>>> {
    let (mut items, mut inner, mut owes) = (Vec::new(), Vec::new(), BTreeMap::new());
    for element in elements {
        match element.list()? {
            [head, child, rest @ ..] if head.atom() == Ok("bundle") => {
                let child = tag_of(child)?;
                if tag.is_some_and(|tag| child.is_none_or(|c| c.0 < tag.0)) {
                    return Ok(None);
                }
                match lower(stamp, child, written(&element.list()?[1]), rest)? {
                    Some(entries) => inner.extend(entries),
                    None => return Ok(None),
                }
            }
            [port, value] => items.push((port.atom()?.to_string(), literal(value)?)),
            // A hold: `(port value (owes port value))` (round 3, B08).
            [port, value, release] => match release.form()? {
                ("owes", [name, stated]) => {
                    owes.insert(items.len(), (name.atom()?.to_string(), literal(stated)?));
                    items.push((port.atom()?.to_string(), literal(value)?));
                }
                _ => return Err(format!("{release} is not (owes port value)")),
            },
            _ => {
                return Err(format!(
                    "{element} is not (port value), (port value (owes port value)) or (bundle tag ...)"
                ));
            }
        }
    }
    let tag = tag.map(|(_, ns)| ns);
    let bundle = Entry::Bundle {
        stamp,
        tag,
        items,
        owes,
    };
    let mut out = vec![told(bundle, None, raw)];
    out.extend(inner);
    Ok(Some(out))
}

pub fn run(text: &str) -> Res<Vec<String>> {
    run_with_delays(text, &[])
}

/// Check cumulative producer counts independently of the last cutoff's K7 records.
pub fn run_with_delays(
    text: &str,
    outputs: &[crate::output_reports::DelayReport],
) -> Res<Vec<String>> {
    let mut texts: BTreeMap<String, Sexp> = BTreeMap::new();
    let mut machine: Option<Machine> = None;
    let mut frame: Vec<(u8, Tag)> = Vec::new();
    let mut captures = BTreeMap::new();
    let mut lines = Vec::new();
    // token -> the bound and the work memory of the last swap that was prepared with it.
    let mut prepared: BTreeMap<u64, (u128, u128)> = BTreeMap::new();
    let named = |texts: &BTreeMap<String, Sexp>, name: &Sexp| -> Res<Program> {
        load(
            texts
                .get(name.atom()?)
                .ok_or_else(|| format!("no program {name}"))?,
        )
    };
    let must_fail = |what: &Sexp, word: &Sexp, result: Res<()>| match result {
        Ok(()) => Err(format!("NOT REFUSED: {what}")),
        Err(reason) if reason.contains(word.atom()?) => Ok(format!("refused: {reason}")),
        Err(reason) => Err(format!("REFUSED FOR ANOTHER REASON ({reason}): {what}")),
    };
    for form in parse(text)? {
        // The engine of today is a program as each other one, from its files.
        let form = match form.form()? {
            ("engine", parts) => engine(parts)?,
            _ => form,
        };
        let (head, rest) = form.form()?;
        match (head, rest) {
            ("program", [name, ..]) => {
                let p = load(&form)
                    .map_err(|reason| format!("the program {name} is refused: {reason}"))?;
                if texts
                    .insert(name.atom()?.to_string(), form.clone())
                    .is_some()
                {
                    return Err(format!(
                        "the scenario has two programs with the name {name}"
                    ));
                }
                lines.push(format!(
                    "program {name}: memory {} for the cells, at most {} for the work of an instant",
                    p.memory.0, p.memory.1
                ));
            }
            ("refused", [word, program]) => {
                lines.push(must_fail(program, word, load(program).map(|_| ()))?)
            }
            ("refused-part", [word, parts @ ..]) => {
                // The parts go into the smallest program. That program alone is accepted.
                let wrap = |parts: &[Sexp]| -> Res<Sexp> {
                    let text = format!("(program smallest (patch (space 1)) (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
                        {} (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))",
                        parts.iter().map(Sexp::to_string).collect::<Vec<_>>().join(" "));
                    Ok(parse(&text)?.remove(0))
                };
                load(&wrap(&[])?)
                    .map_err(|reason| format!("the smallest program is refused: {reason}"))?;
                lines.push(must_fail(&form, word, load(&wrap(parts)?).map(|_| ()))?);
            }
            ("start", [name, places @ ..]) => {
                let places = places.first().map(int).transpose()?.unwrap_or(4) as usize;
                machine = Some(Machine::start(named(&texts, name)?, places));
                captures.clear();
            }
            ("prepare-refused", [word, to, map @ ..]) => {
                let m = machine.as_ref().ok_or("no machine")?;
                lines.push(must_fail(
                    &form,
                    word,
                    prepare(&m.program, named(&texts, to)?, map, 0, m.places).map(|_| ()),
                )?);
            }
            // The publish call of a sender, before the cutoff of the next wake. `publish`:
            // the call gives a receipt. `publish-refused`: the program queue has no place.
            ("publish" | "publish-refused", [stamp, token, from, to, map @ ..]) => {
                let m = machine.as_mut().ok_or("no machine")?;
                let swap = prepare(
                    &named(&texts, from)?,
                    named(&texts, to)?,
                    map,
                    int(token)? as u64,
                    m.places,
                )?;
                prepared.insert(swap.token, (swap.bound, swap.work));
                match (head, m.publish(int(stamp)?, swap)) {
                    ("publish", Some(receipt)) => {
                        lines.push(format!("published: receipt {receipt}"))
                    }
                    ("publish-refused", None) => lines.push("refused: no place".to_string()),
                    ("publish", None) => return Err(format!("NOT PUBLISHED: {form}")),
                    _ => return Err(format!("NOT REFUSED: {form}")),
                }
            }
            ("wake", [time, queues @ ..]) => {
                let m = machine.as_mut().ok_or("no machine")?;
                let mut taken = Vec::new();
                for queue in queues {
                    let ("queue", [number, entries @ ..]) = queue.form()? else {
                        return Err(format!("{queue} is not a queue"));
                    };
                    let mut out = Vec::new();
                    for entry in entries {
                        // `(from t1 entry)`: the adapter got the message at `t1`.
                        let (t1, entry) = match entry.form()? {
                            ("from", [t1, inner]) => (Some(int(t1)?), inner),
                            _ => (None, entry),
                        };
                        let first = out.len();
                        match entry.form()? {
                            ("item", [stamp, port, e, owes @ ..]) => out.push(Entry::Item {
                                stamp: int(stamp)?,
                                port: port.atom()?.to_string(),
                                value: literal(e)?,
                                owes: match owes {
                                    [] => None,
                                    [owes] => match owes.form()? {
                                        ("owes", [port, e]) => {
                                            Some((port.atom()?.to_string(), literal(e)?))
                                        }
                                        _ => {
                                            return Err(format!("{owes} is not (owes port value)"));
                                        }
                                    },
                                    _ => return Err(format!("{entry} is not an item")),
                                },
                            }),
                            ("bundle", [stamp, tag, elements @ ..]) => {
                                match lower(int(stamp)?, tag_of(tag)?, written(tag), elements)? {
                                    Some(entries) => out.extend(entries),
                                    // The adapter refuses the packet whole.
                                    None => {
                                        let refused = Entry::Refused {
                                            stamp: int(stamp)?,
                                            tag: tag_of(tag)?.map(|t| t.1),
                                        };
                                        out.push(told(refused, None, written(tag)));
                                    }
                                }
                            }
                            ("swap", [stamp, token, from, to, map @ ..]) => {
                                let swap = prepare(
                                    &named(&texts, from)?,
                                    named(&texts, to)?,
                                    map,
                                    int(token)? as u64,
                                    m.places,
                                )?;
                                prepared.insert(swap.token, (swap.bound, swap.work));
                                out.push(Entry::Swap {
                                    stamp: int(stamp)?,
                                    swap: Box::new(swap),
                                });
                            }
                            // The items of an output (K7), as items of the port `output`.
                            ("attached" | "removed" | "silent" | "outcome", _) => {
                                out.push(output_item(entry, &captures)?);
                            }
                            ("reported", [produced, published, output]) => {
                                let published = match published.atom()? {
                                    "NotKnown" => None,
                                    _ => Some(int(published)?),
                                };
                                out.push(Entry::Told {
                                    t1: None,
                                    written: None,
                                    output_times: Some(OutputTimes {
                                        produced: int(produced)?,
                                        published,
                                    }),
                                    entry: Box::new(output_item(output, &captures)?),
                                });
                            }
                            _ => return Err(format!("{entry} is not an entry of a queue")),
                        }
                        // Each entry of the packet has the `t1` of the packet.
                        if t1.is_some() {
                            let packet: Vec<Entry> = out.drain(first..).collect();
                            out.extend(packet.into_iter().map(|entry| told(entry, t1, None)));
                        }
                    }
                    // `(queue reports ...)`: the report queue of the outputs.
                    let number = match number.atom() {
                        Ok("reports") => REPORTS,
                        _ => int(number)? as u32,
                    };
                    taken.push((number, out));
                }
                frame = m.wake(int(time)?, taken)?;
                let bytes: Vec<String> = frame.iter().map(|(byte, _)| byte.to_string()).collect();
                lines.push(format!(
                    "frame {} at {} of {}: {}",
                    m.n,
                    m.log.last().map_or(0, |ran| ran.at),
                    m.program.name,
                    bytes.join(" ")
                ));
            }
            ("capture", [name]) => {
                let m = machine.as_ref().ok_or("no machine")?;
                let time = m.log.last().ok_or("no frame to capture")?.at;
                let name = name.atom()?.to_string();
                if captures.contains_key(&name) {
                    return Err(format!("frame {name} is already captured"));
                }
                captures.insert(
                    name,
                    CapturedFrame {
                        number: i128::from(m.n),
                        time,
                        offered: m.offered.iter().copied().map(Value::Bool).collect(),
                    },
                );
            }
            ("frame", checks) => {
                for check in checks {
                    let [at, byte, who @ ..] = check.list()? else {
                        return Err(format!("{check} is not (channel byte who)"));
                    };
                    let got = *frame
                        .get(int(at)? as usize)
                        .ok_or_else(|| format!("no channel {at}"))?;
                    let tag = match who.first().map(Sexp::atom).transpose()? {
                        None => got.1,
                        Some("rest") => Tag::Rest,
                        Some("raw") => Tag::Raw,
                        Some("identify") => Tag::Identify,
                        Some(entry) => Tag::Source(entry.parse().map_err(|_| {
                            format!("{entry} is not rest, raw, identify or a source")
                        })?),
                    };
                    let byte = u8::try_from(int(byte)?)
                        .map_err(|_| format!("FALSE: {check}: {byte} is not a byte"))?;
                    if got != (byte, tag) {
                        return Err(format!("FALSE: {check}: the frame has {got:?}"));
                    }
                }
            }
            ("cell", [block, cell, e]) => {
                let m = machine.as_ref().ok_or("no machine")?;
                let got = m
                    .cells
                    .get(&(block.atom()?.to_string(), cell.atom()?.to_string()))
                    .ok_or_else(|| format!("no cell {block} {cell}"))?;
                if *got != literal(e)? {
                    return Err(format!("FALSE: {form}: the cell has {got:?}"));
                }
            }
            ("order" | "sent", instants) => {
                let m = machine.as_ref().ok_or("no machine")?;
                let got: Vec<String> = m
                    .log
                    .iter()
                    .map(|ran| {
                        let time = if head == "order" { ran.at } else { ran.sent };
                        format!("({time} {})", Sexp::Atom(ran.what.clone()))
                    })
                    .collect();
                let want: Vec<String> = instants.iter().map(Sexp::to_string).collect();
                if got != want {
                    return Err(format!("FALSE: {form}: the wake ran {}", got.join(" ")));
                }
            }
            ("reports" | "receipts", reports) => {
                let m = machine.as_ref().ok_or("no machine")?;
                let got: Vec<String> = m
                    .reports
                    .iter()
                    .map(|(receipt, token, word)| match head {
                        "reports" => format!("({token} {word})"),
                        _ => format!("({receipt} {token} {word})"),
                    })
                    .collect();
                let want: Vec<String> = reports.iter().map(Sexp::to_string).collect();
                if got != want {
                    return Err(format!("FALSE: {form}: the reports are {}", got.join(" ")));
                }
            }
            ("skipped-frames", [id, count]) => {
                let id = usize::try_from(int(id)?).map_err(|_| "invalid output")?;
                let got = outputs
                    .get(id)
                    .ok_or("no delay report for this output")?
                    .skipped_frames;
                if i128::from(got) != int(count)? {
                    return Err(format!("FALSE: {form}: {got} skipped frames"));
                }
            }
            ("output-delays", rows) => {
                let m = machine.as_ref().ok_or("no machine")?;
                let got: Vec<_> = m
                    .output_delays()
                    .map(|report| {
                        vec![
                            Some(report.event),
                            Some(report.times.produced),
                            report.times.published,
                            Some(report.cutoff),
                            report.producer_wait,
                            report.queue_wait,
                        ]
                    })
                    .collect();
                let want = rows
                    .iter()
                    .map(|row| {
                        row.list()?
                            .iter()
                            .map(|stamp| match stamp.atom()? {
                                "NotKnown" => Ok(None),
                                _ => int(stamp).map(Some),
                            })
                            .collect::<Res<Vec<_>>>()
                    })
                    .collect::<Res<Vec<_>>>()?;
                if got != want {
                    return Err(format!("FALSE: {form}: the output delays are {got:?}"));
                }
            }
            ("trace", records) => {
                let m = machine.as_ref().ok_or("no machine")?;
                // A record of a refusal can be written with its reason: (queue serial word why).
                let show = |ran: &crate::machine::Ran, why: bool| match ran.what.as_str() {
                    "frame" => "(frame)".to_string(),
                    what if what.contains(['(', ')', ';', ' ']) => format!(
                        "({} {} {})",
                        ran.from.queue,
                        ran.from.serial,
                        Sexp::Atom(what.to_string())
                    ),
                    // A swap with no room names the part after the reason.
                    what if why && !ran.part.is_empty() => format!(
                        "({} {} {what} {} {})",
                        ran.from.queue, ran.from.serial, ran.why, ran.part
                    ),
                    what if why && !ran.why.is_empty() => {
                        format!(
                            "({} {} {what} {})",
                            ran.from.queue, ran.from.serial, ran.why
                        )
                    }
                    what => format!("({} {} {what})", ran.from.queue, ran.from.serial),
                };
                let got: Vec<String> = m.trace.iter().map(|ran| show(ran, true)).collect();
                let short: Vec<String> = m.trace.iter().map(|ran| show(ran, false)).collect();
                let want: Vec<String> = records.iter().map(Sexp::to_string).collect();
                let equal = want.len() == got.len()
                    && want
                        .iter()
                        .zip(got.iter().zip(&short))
                        .all(|(want, (long, short))| want == long || want == short);
                if !equal {
                    return Err(format!("FALSE: {form}: the trace is {}", got.join(" ")));
                }
            }
            // The original message of each call, unmapped message or refusal.
            ("input-trace", records) => {
                let m = machine.as_ref().ok_or("no machine")?;
                let mut got = Vec::new();
                for ran in &m.trace {
                    let row = |index, address: &String, value: &Value| {
                        (
                            i128::from(ran.from.queue),
                            i128::from(ran.from.serial),
                            ran.what.clone(),
                            index,
                            address.clone(),
                            value.clone(),
                        )
                    };
                    match &ran.input {
                        Some(InputTrace::Message { address, index }) => {
                            let value = ran.value.as_ref().ok_or("trace message has no value")?;
                            got.push(row(index.map(|i| i as i128), address, value));
                        }
                        Some(InputTrace::Missing { .. }) => {}
                        Some(InputTrace::Bundle(messages)) => {
                            got.extend(
                                messages.iter().enumerate().map(|(i, (address, value))| {
                                    row(Some(i as i128), address, value)
                                }),
                            );
                        }
                        None => {}
                    }
                }
                let want = records
                    .iter()
                    .map(|record| {
                        let [queue, serial, what, index, address, value] = record.list()? else {
                            return Err(format!(
                                "{record} is not (queue serial what index address value)"
                            ));
                        };
                        let index = match index.atom()? {
                            "none" => None,
                            _ => Some(int(index)?),
                        };
                        Ok((
                            int(queue)?,
                            int(serial)?,
                            what.atom()?.to_string(),
                            index,
                            address.atom()?.to_string(),
                            literal(value)?,
                        ))
                    })
                    .collect::<Res<Vec<_>>>()?;
                if got != want {
                    return Err(format!("FALSE: {form}: the trace inputs are {got:?}"));
                }
            }
            // What the adapter told with the entry of each record, but for the frame:
            // `(queue serial t1 tag)`, the tag as it was written. `none`: not told.
            ("origin", records) => {
                let m = machine.as_ref().ok_or("no machine")?;
                let show = |n: Option<String>| n.unwrap_or("none".into());
                let got: Vec<String> = m
                    .trace
                    .iter()
                    .filter(|ran| ran.what != "frame")
                    .map(|ran| {
                        let from = ran.from;
                        format!(
                            "({} {} {} {})",
                            from.queue,
                            from.serial,
                            show(from.t1.map(|t| t.to_string())),
                            show(from.written.map(|t| t.to_string()))
                        )
                    })
                    .collect();
                let want: Vec<String> = records.iter().map(Sexp::to_string).collect();
                if got != want {
                    return Err(format!("FALSE: {form}: the origins are {}", got.join(" ")));
                }
            }
            // The count of the last wake and the bound of a wake of this machine, with no
            // swap (part C).
            ("spent", [n]) => {
                let m = machine.as_ref().ok_or("no machine")?;
                if m.spent as i128 != int(n)? {
                    return Err(format!("FALSE: {form}: the wake counted {}", m.spent));
                }
            }
            ("wake-bound", [n]) => {
                let m = machine.as_ref().ok_or("no machine")?;
                if m.wake_bound() as i128 != int(n)? {
                    return Err(format!("FALSE: {form}: the bound is {}", m.wake_bound()));
                }
            }
            // The count of each record of a refusal of the last wake: `(queue serial count)`.
            ("refusals", records) => {
                let m = machine.as_ref().ok_or("no machine")?;
                let refused = m.trace.iter().filter(|ran| !ran.why.is_empty());
                let got: Vec<String> = refused
                    .map(|ran| format!("({} {} {})", ran.from.queue, ran.from.serial, ran.count))
                    .collect();
                let want: Vec<String> = records.iter().map(Sexp::to_string).collect();
                if got != want {
                    return Err(format!("FALSE: {form}: the refusals are {}", got.join(" ")));
                }
            }
            ("owed", [n]) => {
                let m = machine.as_ref().ok_or("no machine")?;
                if m.owed.len() as i128 != int(n)? {
                    return Err(format!("FALSE: {form}: {} releases are owed", m.owed.len()));
                }
            }
            ("prepared", [token, bound, work]) => {
                let got = prepared.get(&(int(token)? as u64)).ok_or("no such swap")?;
                if (got.0 as i128, got.1 as i128) != (int(bound)?, int(work)?) {
                    return Err(format!("FALSE: {form}: the swap has {got:?}"));
                }
            }
            ("count", [name, index, n]) => {
                let m = machine.as_ref().ok_or("no machine")?;
                let got = m.counted(name.atom()?, Some(int(index)? as u64));
                if got as i128 != int(n)? {
                    return Err(format!("FALSE: {form}: the count is {got}"));
                }
            }
            ("count", [name, n]) => {
                let m = machine.as_ref().ok_or("no machine")?;
                let got = m
                    .counts
                    .iter()
                    .find(|(k, _)| **k == name.atom().unwrap_or(""))
                    .map_or_else(|| m.counted(name.atom().unwrap_or(""), None), |(_, v)| *v);
                if got as i128 != int(n)? {
                    return Err(format!("FALSE: {form}: the count is {got}"));
                }
            }
            ("bound", [port, n]) => {
                let m = machine.as_ref().ok_or("no machine")?;
                let got = match port.atom()? {
                    "frame" => m.program.frame_bound,
                    port => *m
                        .program
                        .bound
                        .get(port)
                        .ok_or_else(|| format!("no port {port}"))?,
                };
                if got as i128 != int(n)? {
                    return Err(format!("FALSE: {form}: the bound is {got}"));
                }
            }
            ("counted", [what, n]) => {
                let m = machine.as_ref().ok_or("no machine")?;
                let got = m
                    .log
                    .iter()
                    .rev()
                    .find(|ran| ran.what == what.atom().unwrap_or(""))
                    .map(|ran| ran.count)
                    .ok_or_else(|| format!("no instant of {what}"))?;
                if got as i128 != int(n)? {
                    return Err(format!("FALSE: {form}: the count is {got}"));
                }
            }
            ("memory", [cells, work]) => {
                let m = machine.as_ref().ok_or("no machine")?;
                if (m.program.memory.0 as i128, m.program.memory.1 as i128)
                    != (int(cells)?, int(work)?)
                {
                    return Err(format!(
                        "FALSE: {form}: the memory is {:?}",
                        m.program.memory
                    ));
                }
            }
            _ => return Err(format!("{form} is not a part of a scenario")),
        }
    }
    Ok(lines)
}

/// Each block of a page that starts with three backticks and the word `scenario`.
pub fn scenarios(page: &str) -> Vec<String> {
    let (mut out, mut inside) = (Vec::new(), false);
    for line in page.lines() {
        match (inside, line.trim_end()) {
            (false, "```scenario") => {
                inside = true;
                out.push(String::new());
            }
            (true, "```") => inside = false,
            (true, _) => {
                let last = out.last_mut().unwrap();
                last.push_str(line);
                last.push('\n');
            }
            _ => {}
        }
    }
    out
}
