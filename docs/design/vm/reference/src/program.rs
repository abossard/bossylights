//! A program: constants, types, functions, ports, the patch, blocks and the result
//! (`semantics.md`, part P). `load` checks the whole text, or refuses it with a reason.

use crate::kernel::{
    Cells, Defs, Env, Function, Scope, Type, Value, check, check_stmts, eval, type_of, within,
};
use crate::mix::{Config, Field, Patch, SLOTS};
use crate::sexp::{Res, Sexp};
use std::collections::BTreeMap;

/// The greatest time and the greatest wake number: 2^63 - 1.
pub const MOST: i128 = i64::MAX as i128;

/// The statements of a block before they are checked: `each` (None) or `on` (port, name of its value).
type Code = Vec<(Option<(String, String)>, Vec<Sexp>)>;

pub struct Block {
    pub name: String,
    /// name, type, start value
    pub cells: Vec<(String, Type, Value)>,
    pub each: Vec<Sexp>,
    /// port -> (the name of its value, the statements)
    pub on: BTreeMap<String, (String, Vec<Sexp>)>,
}

pub struct Program {
    pub name: String,
    pub defs: Defs,
    /// The ports in the written order. `frame` is a port of each program.
    pub ports: BTreeMap<String, Type>,
    pub space: u32,
    pub patch: Patch,
    pub fields: Vec<Field>,
    pub blocks: Vec<Block>,
    pub result: Sexp,
    /// port -> the bound of the count of one instant of that port. For `frame`: with the result.
    pub bound: BTreeMap<String, u128>,
}

impl Program {
    pub fn cell_types(&self) -> Cells<Type> {
        self.blocks
            .iter()
            .flat_map(|b| {
                b.cells
                    .iter()
                    .map(|(c, t, _)| ((b.name.clone(), c.clone()), t.clone()))
            })
            .collect()
    }

    pub fn start(&self) -> Cells<Value> {
        self.blocks
            .iter()
            .flat_map(|b| {
                b.cells
                    .iter()
                    .map(|(c, _, v)| ((b.name.clone(), c.clone()), v.clone()))
            })
            .collect()
    }
}

fn instant_vars() -> Vec<(String, Type)> {
    vec![
        ("at".into(), Type::Int(0, MOST)),
        ("n".into(), Type::Int(0, MOST)),
    ]
}

/// The shape that the Mixer reads: `(rec (sources ..) (raw ..) (levels ..))`.
fn mixer_reads(t: &Type, fields: usize, space: u32) -> Res<()> {
    let bad = || Err("the result does not have the shape that the Mixer reads".to_string());
    let Type::Rec(parts) = t else { return bad() };
    let [
        (a, Type::Arr(_, source)),
        (b, Type::Arr(_, raw)),
        (c, levels),
    ] = parts.as_slice()
    else {
        return bad();
    };
    if (a.as_str(), b.as_str(), c.as_str()) != ("sources", "raw", "levels") {
        return bad();
    }
    let rec = |fields: &[(&str, Type)]| {
        Type::Rec(
            fields
                .iter()
                .map(|(n, t)| (n.to_string(), t.clone()))
                .collect(),
        )
    };
    let Type::Variant(tags) = &**source else {
        return bad();
    };
    let [(silent, s0), (sounds, Type::Rec(s1))] = tags.as_slice() else {
        return bad();
    };
    let [(rank, rt), (order, ot), (offers, Type::Arr(_, offer))] = s1.as_slice() else {
        return bad();
    };
    let offer_shape = Type::Variant(vec![
        ("gap".into(), rec(&[])),
        (
            "word".into(),
            rec(&[
                ("field", Type::Int(0, fields as i128 - 1)),
                ("value", Type::Int(0, 65535)),
            ]),
        ),
    ]);
    let raw_shape = Type::Variant(vec![
        ("free".into(), rec(&[])),
        (
            "held".into(),
            rec(&[
                ("channel", Type::Int(0, space as i128 - 1)),
                ("byte", Type::Int(0, 255)),
            ]),
        ),
    ]);
    let good = (
        silent.as_str(),
        sounds.as_str(),
        rank.as_str(),
        order.as_str(),
        offers.as_str(),
    ) == ("silent", "sounds", "rank", "order", "offers")
        && *s0 == rec(&[])
        && within(rt, &Type::Int(0, 2))
        && within(ot, &Type::Int(0, MOST))
        && (fields == 0 && **offer == Type::Variant(vec![("gap".into(), rec(&[]))])
            || within(offer, &offer_shape))
        && within(raw, &raw_shape)
        && within(levels, &Type::Arr(SLOTS, Box::new(Type::Int(0, 255))));
    if good { Ok(()) } else { bad() }
}

fn patch_of(d: &Defs, rest: &[Sexp]) -> Res<(u32, Patch, Vec<Field>)> {
    let (mut space, mut patch, mut fields, mut used) =
        (0u32, Patch::default(), Vec::new(), Vec::new());
    let num = |e: &Sexp, most: i128| -> Res<u32> {
        let n = crate::kernel::number(d, e)?;
        if n < 0 || n > most {
            Err(format!("{n} is outside 0 to {most}"))
        } else {
            Ok(n as u32)
        }
    };
    for item in rest {
        let (head, args) = item.form()?;
        let last = space as i128 - 1;
        match (head, args) {
            ("space", [n]) if space == 0 => space = num(n, 524_288)?,
            ("channel", [at, rest_byte, dark, fades, highest, follows]) => {
                let at = num(at, last)?;
                let mut slots = [false; SLOTS];
                for slot in &follows.form()?.1.to_vec() {
                    slots[num(slot, SLOTS as i128 - 1)? as usize] = true;
                }
                if follows.form()?.0 != "follows" {
                    return Err(format!("{follows} is not (follows ...)"));
                }
                let config = Config {
                    rest: num(rest_byte, 255)? as u8,
                    dark: num(dark, 255)? as u8,
                    fades: match fades.atom()? {
                        "fades" => true,
                        "jumps" => false,
                        w => return Err(format!("{w} is not fades or jumps")),
                    },
                    highest: match highest.atom()? {
                        "highest" => true,
                        "latest" => false,
                        w => return Err(format!("{w} is not highest or latest")),
                    },
                    follows: slots,
                };
                if patch.channels.insert(at, config).is_some() {
                    return Err(format!("the channel {at} is patched twice"));
                }
            }
            ("field", [kind, channels @ ..]) => {
                let field = match (kind.atom()?, channels) {
                    ("byte", [at]) => Field::Byte(num(at, last)?),
                    ("word", [coarse, fine]) => Field::Word {
                        coarse: num(coarse, last)?,
                        fine: num(fine, last)?,
                    },
                    _ => return Err(format!("{item} is not a field")),
                };
                let members = match field {
                    Field::Byte(at) => vec![at],
                    Field::Word { coarse, fine } => vec![coarse, fine],
                };
                for at in members {
                    if used.contains(&at) || !patch.channels.contains_key(&at) {
                        return Err(format!(
                            "the channel {at} of {item} is in two fields, or is not patched before it"
                        ));
                    }
                    used.push(at);
                }
                if let Field::Word { coarse, fine } = field {
                    patch.pairs.insert(coarse, fine);
                }
                fields.push(field);
            }
            _ => return Err(format!("{item} is not a part of a patch")),
        }
    }
    if space == 0 {
        return Err("the patch has no (space n), or it is not first".into());
    }
    Ok((space, patch, fields))
}

/// A value that is known when the program is loaded, with its type: no variable, no cell.
pub fn constant(d: &Defs, e: &Sexp) -> Res<(Type, Value)> {
    let (t, _) = check(d, &mut Scope::default(), e)?;
    Ok((t, eval(d, &mut Env::default(), e)?))
}

/// Checks a whole program. Each definition can name only what is written before it.
pub fn load(text: &Sexp) -> Res<Program> {
    let ("program", [name, items @ ..]) = text.form()? else {
        return Err("expected (program name ...)".into());
    };
    let mut p = Program {
        name: name.atom()?.to_string(),
        defs: Defs::default(),
        ports: BTreeMap::from([("frame".to_string(), crate::kernel::unit())]),
        space: 0,
        patch: Patch::default(),
        fields: Vec::new(),
        blocks: Vec::new(),
        result: Sexp::List(Vec::new()),
        bound: BTreeMap::new(),
    };
    let mut result = None;
    let mut pending: Vec<(usize, Code)> = Vec::new();
    for item in items {
        let (head, rest) = item.form()?;
        if result.is_some() {
            return Err("the result must be the last part".into());
        }
        let fresh = |known: bool, name: &Sexp| {
            if known {
                Err(format!("{name} is defined twice"))
            } else {
                Ok(())
            }
        };
        match (head, rest) {
            ("const", [name, value]) => {
                fresh(p.defs.consts.contains_key(name.atom()?), name)?;
                let (_, Value::Int(n)) = constant(&p.defs, value)? else {
                    return Err(format!("{item} is not an integer"));
                };
                p.defs.consts.insert(name.atom()?.to_string(), n);
            }
            ("type", [name, t]) => {
                fresh(p.defs.types.contains_key(name.atom()?), name)?;
                let t = type_of(&p.defs, t)?;
                p.defs.types.insert(name.atom()?.to_string(), t);
            }
            ("fn", [name, params, result, body]) => {
                fresh(p.defs.functions.contains_key(name.atom()?), name)?;
                let mut scope = Scope::default();
                for param in params.list()? {
                    let [name, t] = param.list()? else {
                        return Err(format!("expected (name type), found {param}"));
                    };
                    scope
                        .vars
                        .push((name.atom()?.to_string(), type_of(&p.defs, t)?));
                }
                let want = type_of(&p.defs, result)?;
                let params = scope.vars.clone();
                let (t, bound) = check(&p.defs, &mut scope, body)?;
                if !within(&t, &want) {
                    return Err(format!(
                        "the value of the function {name} can be outside its type"
                    ));
                }
                p.defs.functions.insert(
                    name.atom()?.to_string(),
                    Function {
                        params,
                        result: want,
                        body: body.clone(),
                        bound,
                    },
                );
            }
            ("port", [name, t]) => {
                fresh(p.ports.contains_key(name.atom()?), name)?;
                let t = type_of(&p.defs, t)?;
                p.ports.insert(name.atom()?.to_string(), t);
            }
            ("patch", _) if p.space == 0 => {
                (p.space, p.patch, p.fields) = patch_of(&p.defs, rest)?;
                // The patch defines the two types that name its fields and its channels.
                let rec = |fields: &[(&str, i128)]| {
                    Type::Rec(
                        fields
                            .iter()
                            .map(|(n, most)| (n.to_string(), Type::Int(0, *most)))
                            .collect(),
                    )
                };
                let mut offer = vec![("gap".to_string(), crate::kernel::unit())];
                if !p.fields.is_empty() {
                    offer.push((
                        "word".into(),
                        rec(&[("field", p.fields.len() as i128 - 1), ("value", 65535)]),
                    ));
                }
                let raw = vec![
                    ("free".to_string(), crate::kernel::unit()),
                    (
                        "held".into(),
                        rec(&[("channel", p.space as i128 - 1), ("byte", 255)]),
                    ),
                ];
                if p.defs.types.contains_key("offer") || p.defs.types.contains_key("raw") {
                    return Err(
                        "offer and raw are the types of the patch: they are defined twice".into(),
                    );
                }
                p.defs.types.insert("offer".into(), Type::Variant(offer));
                p.defs.types.insert("raw".into(), Type::Variant(raw));
            }
            ("block", [name, parts @ ..]) => {
                fresh(
                    p.blocks.iter().any(|b| b.name == name.atom().unwrap_or("")),
                    name,
                )?;
                let mut block = Block {
                    name: name.atom()?.to_string(),
                    cells: Vec::new(),
                    each: Vec::new(),
                    on: BTreeMap::new(),
                };
                let mut code: Code = Vec::new();
                for part in parts {
                    match part.form()? {
                        ("cell", [name, t, start]) if code.is_empty() => {
                            fresh(
                                block
                                    .cells
                                    .iter()
                                    .any(|(n, ..)| n == name.atom().unwrap_or("")),
                                name,
                            )?;
                            let want = type_of(&p.defs, t)?;
                            let (t, v) = constant(&p.defs, start)?;
                            if !within(&t, &want) {
                                return Err(format!(
                                    "the start value of the cell {name} is outside its type"
                                ));
                            }
                            block.cells.push((name.atom()?.to_string(), want, v));
                        }
                        ("each", stmts) if code.is_empty() => code.push((None, stmts.to_vec())),
                        ("on", [port, var, stmts @ ..])
                            if !code.iter().any(|(on, _)| {
                                on.as_ref()
                                    .is_some_and(|(p, _)| p == port.atom().unwrap_or(""))
                            }) =>
                        {
                            code.push((
                                Some((port.atom()?.to_string(), var.atom()?.to_string())),
                                stmts.to_vec(),
                            ));
                        }
                        _ => {
                            return Err(format!(
                                "{part} is not a part of a block, or it is in the wrong place"
                            ));
                        }
                    }
                }
                pending.push((p.blocks.len(), code));
                p.blocks.push(block);
            }
            ("result", [e]) => result = Some(e.clone()),
            _ => {
                return Err(format!(
                    "{item} is not a part of a program, or it is there twice"
                ));
            }
        }
    }
    let result = result.ok_or("the program has no result")?;
    // The statements are checked when each cell and each port is known: a block can read the
    // cells of each block. The cells of a block after it still have the values of the instant before.
    let cells = p.cell_types();
    for (at, code) in pending {
        for (on, stmts) in code {
            let name = p.blocks[at].name.clone();
            let mut scope = Scope {
                vars: instant_vars(),
                cells: Some(cells.clone()),
                old: None,
                block: Some(name.clone()),
            };
            if let Some((port, var)) = &on {
                let t = p.ports.get(port).ok_or_else(|| {
                    format!(
                        "the block {name} names the port {port}, and the program has no such port"
                    )
                })?;
                scope.vars.push((var.clone(), t.clone()));
            }
            let bound = check_stmts(&p.defs, &mut scope, &stmts)?;
            match on {
                None => {
                    for port in p.ports.keys() {
                        *p.bound.entry(port.clone()).or_default() += bound;
                    }
                    p.blocks[at].each = stmts;
                }
                Some((port, var)) => {
                    *p.bound.entry(port.clone()).or_default() += bound;
                    p.blocks[at].on.insert(port, (var, stmts));
                }
            }
        }
    }
    if p.space == 0 {
        return Err("the program has no patch".into());
    }
    let mut scope = Scope {
        vars: instant_vars(),
        cells: Some(p.cell_types()),
        old: None,
        block: None,
    };
    let (t, bound) = check(&p.defs, &mut scope, &result)?;
    mixer_reads(&t, p.fields.len(), p.space)?;
    for port in p.ports.keys() {
        p.bound.entry(port.clone()).or_default();
    }
    *p.bound.get_mut("frame").unwrap() += bound;
    p.result = result;
    Ok(p)
}
