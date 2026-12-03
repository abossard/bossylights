//! A scenario as text: programs, wakes and what the page states about them. `run` gives
//! one line for each frame, or the first statement of the scenario that is false.

use crate::machine::{Entry, Machine, prepare};
use crate::mix::Tag;
use crate::program::{Program, constant, load};
use crate::sexp::{Res, Sexp, parse};
use std::collections::BTreeMap;

fn int(e: &Sexp) -> Res<i128> {
    e.atom()?
        .parse::<i128>()
        .map_err(|_| format!("{e} is not a number"))
}

pub fn run(text: &str) -> Res<Vec<String>> {
    let mut texts: BTreeMap<String, Sexp> = BTreeMap::new();
    let mut machine: Option<Machine> = None;
    let mut frame: Vec<(u8, Tag)> = Vec::new();
    let mut lines = Vec::new();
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
        let (head, rest) = form.form()?;
        match (head, rest) {
            ("program", [name, ..]) => {
                load(&form).map_err(|reason| format!("the program {name} is refused: {reason}"))?;
                texts.insert(name.atom()?.to_string(), form.clone());
            }
            ("refused", [word, program]) => {
                lines.push(must_fail(program, word, load(program).map(|_| ()))?)
            }
            ("refused-part", [word, parts @ ..]) => {
                // The parts go into the smallest program. That program alone is accepted.
                let wrap = |parts: &[Sexp]| -> Res<Sexp> {
                    let text = format!("(program smallest (patch (space 1)) (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
                        {} (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free))) (levels (build i 8 255)))))",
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
            }
            ("prepare-refused", [word, to, map @ ..]) => {
                let m = machine.as_ref().ok_or("no machine")?;
                lines.push(must_fail(
                    &form,
                    word,
                    prepare(&m.program, named(&texts, to)?, map).map(|_| ()),
                )?);
            }
            ("wake", [time, queues @ ..]) => {
                let m = machine.as_mut().ok_or("no machine")?;
                let mut taken = Vec::new();
                // A swap in this wake is prepared against the program that the swaps before it give.
                let mut current: Option<Program> = None;
                for queue in queues {
                    let ("queue", [number, entries @ ..]) = queue.form()? else {
                        return Err(format!("{queue} is not a queue"));
                    };
                    let mut out = Vec::new();
                    for entry in entries {
                        let defs = &current.as_ref().unwrap_or(&m.program).defs;
                        let value = |e: &Sexp| constant(defs, e).map(|(_, v)| v);
                        out.push(match entry.form()? {
                            ("item", [stamp, port, e]) => Entry::Item {
                                stamp: int(stamp)?,
                                port: port.atom()?.to_string(),
                                value: value(e)?,
                            },
                            ("bundle", [stamp, tag, items @ ..]) => {
                                let mut list = Vec::new();
                                for item in items {
                                    let [port, e] = item.list()? else {
                                        return Err(format!("{item} is not (port value)"));
                                    };
                                    list.push((port.atom()?.to_string(), value(e)?));
                                }
                                Entry::Bundle {
                                    stamp: int(stamp)?,
                                    tag: if tag.atom()? == "now" {
                                        None
                                    } else {
                                        Some(int(tag)?)
                                    },
                                    items: list,
                                }
                            }
                            ("swap", [stamp, from, to, map @ ..]) => {
                                let swap = prepare(&named(&texts, from)?, named(&texts, to)?, map)?;
                                current = Some(named(&texts, to)?);
                                Entry::Swap {
                                    stamp: int(stamp)?,
                                    swap: Box::new(swap),
                                }
                            }
                            _ => return Err(format!("{entry} is not an entry of a queue")),
                        });
                    }
                    taken.push((int(number)? as u32, out));
                }
                frame = m.wake(int(time)?, taken)?;
                let bytes: Vec<String> = frame.iter().map(|(byte, _)| byte.to_string()).collect();
                lines.push(format!(
                    "frame {} at {} of {}: {}",
                    m.n,
                    m.now,
                    m.program.name,
                    bytes.join(" ")
                ));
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
                        Some(entry) => Tag::Source(
                            entry
                                .parse()
                                .map_err(|_| format!("{entry} is not rest, raw or a source"))?,
                        ),
                    };
                    if got != (int(byte)? as u8, tag) {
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
                if *got != constant(&m.program.defs, e)?.1 {
                    return Err(format!("FALSE: {form}: the cell has {got:?}"));
                }
            }
            ("order", instants) => {
                let m = machine.as_ref().ok_or("no machine")?;
                let got: Vec<String> = m
                    .log
                    .iter()
                    .map(|(at, port, _)| format!("({at} {port})"))
                    .collect();
                let want: Vec<String> = instants.iter().map(Sexp::to_string).collect();
                if got != want {
                    return Err(format!("FALSE: {form}: the wake ran {}", got.join(" ")));
                }
            }
            ("count", [name, n]) => {
                let m = machine.as_ref().ok_or("no machine")?;
                let got = m
                    .counts
                    .iter()
                    .find(|(k, _)| **k == name.atom().unwrap_or(""))
                    .map_or(0, |(_, v)| *v);
                if got as i128 != int(n)? {
                    return Err(format!("FALSE: {form}: the count is {got}"));
                }
            }
            ("bound", [port, n]) => {
                let m = machine.as_ref().ok_or("no machine")?;
                let got = m
                    .program
                    .bound
                    .get(port.atom()?)
                    .copied()
                    .ok_or_else(|| format!("no port {port}"))?;
                if got as i128 != int(n)? {
                    return Err(format!("FALSE: {form}: the bound is {got}"));
                }
            }
            ("counted", [port, n]) => {
                let m = machine.as_ref().ok_or("no machine")?;
                let got = m
                    .log
                    .iter()
                    .rev()
                    .find(|(_, p, _)| p == port.atom().unwrap_or(""))
                    .map(|(_, _, c)| *c)
                    .ok_or_else(|| format!("no instant of {port}"))?;
                if got as i128 != int(n)? {
                    return Err(format!("FALSE: {form}: the count is {got}"));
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
