//! A program: constants, types, functions, ports, the patch, blocks and the result
//! (`semantics.md`, part P). `load` checks the whole text, or refuses it with a reason.

use crate::kernel::{
    Cells, Defs, Env, Function, Numbers, Scope, Type, Value, add, check, check_stmts, eval, size,
    type_of, within,
};
use crate::mix::{Config, Field, Patch, SLOTS, Target};
use crate::sexp::{Res, Sexp};
use std::collections::BTreeMap;

/// The greatest time and the greatest wake number: 2^63 - 1.
pub const MOST: i128 = i64::MAX as i128;

/// What the trace says of an entry that is not an instant of a port. No port has such a name.
pub const TRACE_WORDS: [&str; 8] = [
    "frame",
    "swap",
    "held",
    "late",
    "unmapped",
    "refused-item",
    "refused-bundle",
    "refused-swap",
];

/// The reasons that the machine gives for a refusal. No `refuse` statement has such a word.
pub const REASONS: [&str; 16] = [
    "queue", "full", "port", "field", "value", "guard", "release", "owed", "size", "store",
    "packet", "from", "held", "slot", "claimed", "room",
];

/// The counts of the machine. No `count` statement has such a name.
pub const COUNTS: [&str; 10] = [
    "refused-item",
    "refused-bundle",
    "refused-swap",
    "held",
    "replaced",
    "late",
    "unmapped",
    "dropped-packet",
    "trace-lost",
    "refused-publish",
];

/// Each word of a `refuse` statement in these statements.
fn refuse_words(stmts: &[Sexp], out: &mut Vec<String>) {
    for stmt in stmts {
        if let Sexp::List(parts) = stmt {
            if let [Sexp::Atom(head), Sexp::Atom(word)] = &parts[..]
                && head == "refuse"
            {
                out.push(word.clone());
            }
            refuse_words(parts, out);
        }
    }
}

/// The statements of a block before they are checked: `each` (None) or `on` (port, name of its value).
type Code = Vec<(Option<(String, String)>, Vec<Sexp>)>;

#[derive(Clone)]
pub struct Block {
    pub name: String,
    /// name, type, start value, can another block read it
    pub cells: Vec<(String, Type, Value, bool)>,
    pub each: Vec<Sexp>,
    /// port -> (the name of its value, the statements)
    pub on: BTreeMap<String, (String, Vec<Sexp>)>,
}

#[derive(Clone)]
pub struct Program {
    pub name: String,
    /// The whole text. Two programs are one program only when their texts are equal.
    pub id: String,
    pub defs: Defs,
    pub ports: BTreeMap<String, Type>,
    /// port -> its guard: the name of the value, the expression, the bound of its count.
    pub guards: BTreeMap<String, (String, Sexp, u128)>,
    pub space: u32,
    pub patch: Patch,
    pub blocks: Vec<Block>,
    pub result: Sexp,
    /// First nonempty pre-Mixer row per observed source since the last entry.
    pub observation: Option<Type>,
    /// port -> the bound of the count of one instant of that port.
    pub bound: BTreeMap<String, u128>,
    /// The bound of the `each` statements of all blocks.
    pub each_bound: u128,
    /// The bound of the frame instant: 1, `each` and the result.
    pub frame_bound: u128,
    /// The ports with an `on` part that has a `refuse` statement: such a port can refuse
    /// an entry, so no hold can state it as the release that the engine owes.
    pub refusers: Vec<String>,
    /// The largest size of a port type.
    pub largest_port: u128,
    /// The bound of one place of a queue in a wake, and of one place of the store whose
    /// bundle is due (`semantics.md`, part C; round 3, B18).
    pub place_bound: u128,
    pub due_bound: u128,
    /// The sum of the sizes of the cell types, and the bound of the work memory of an instant.
    pub memory: (u128, u128),
    /// The count places of the `count` statements: the name, whether the place has an
    /// index, and the number of places. The machine keeps one number of 64 bits for each.
    pub counts: BTreeMap<(String, bool), u128>,
}

impl Program {
    pub fn cell_types(&self) -> Cells<Type> {
        self.blocks
            .iter()
            .flat_map(|b| {
                b.cells
                    .iter()
                    .map(|(c, t, ..)| ((b.name.clone(), c.clone()), t.clone()))
            })
            .collect()
    }

    pub fn start(&self) -> Cells<Value> {
        self.blocks
            .iter()
            .flat_map(|b| {
                b.cells
                    .iter()
                    .map(|(c, _, v, _)| ((b.name.clone(), c.clone()), v.clone()))
            })
            .collect()
    }
}

/// What a block and the result can read of the instant: four times, and the number of the
/// wake.
pub const INSTANT: [&str; 5] = ["at", "sent", "wake", "shown", "wake-number"];
pub fn instant_vars() -> Vec<(String, Type)> {
    INSTANT
        .iter()
        .map(|name| (name.to_string(), Type::Int(0, MOST)))
        .collect()
}

fn rec(fields: &[(&str, Type)]) -> Type {
    Type::Rec(
        fields
            .iter()
            .map(|(n, t)| (n.to_string(), t.clone()))
            .collect(),
    )
}

/// The field numbers of a patch, as the field type has them.
pub fn numbers(patch: &Patch) -> Numbers {
    Numbers::new(patch.numbers.iter().copied().collect())
}

/// The types `offer` and `raw` of a patch with these field numbers and `space` channels.
fn patch_types(fields: &Numbers, space: u32) -> (Type, Type) {
    // A patch with no field has the same shape: its field type has no value.
    let offer = vec![
        ("gap".to_string(), crate::kernel::unit()),
        (
            "word".into(),
            rec(&[
                ("field", Type::Field(fields.clone())),
                ("value", Type::Int(0, 65535)),
            ]),
        ),
    ];
    let raw = vec![
        ("free".to_string(), crate::kernel::unit()),
        (
            "held".into(),
            rec(&[
                ("channel", Type::Int(0, space as i128 - 1)),
                ("byte", Type::Int(0, 255)),
            ]),
        ),
        // A hold of the virtual dimmer of a slot. The slot is not a place in the space: a
        // patch with another space has the same slot.
        (
            "dimmed".into(),
            rec(&[
                ("slot", Type::Int(2, SLOTS as i128 - 1)),
                ("byte", Type::Int(0, 255)),
            ]),
        ),
    ];
    (Type::Variant(offer), Type::Variant(raw))
}

/// The shape that the Mixer reads:
/// `(rec (sources ..) (raw ..) (master ..) (blackout bool) (identify ..))`.
fn mixer_reads(t: &Type, fields: &Numbers, space: u32) -> Res<(usize, usize)> {
    let bad = || Err("the result does not have the shape that the Mixer reads".to_string());
    let Type::Rec(parts) = t else { return bad() };
    let [
        (a, Type::Arr(places, source)),
        (b, Type::Arr(_, raw)),
        (c, master),
        (d, Type::Bool),
        (e, Type::Arr(_, identify)),
    ] = parts.as_slice()
    else {
        return bad();
    };
    if [a, b, c, d, e] != ["sources", "raw", "master", "blackout", "identify"] {
        return bad();
    }
    let Type::Variant(tags) = &**source else {
        return bad();
    };
    let [(silent, s0), (sounds, Type::Rec(s1))] = tags.as_slice() else {
        return bad();
    };
    let [(rank, rt), (order, ot), (offers, Type::Arr(width, offer))] = s1.as_slice() else {
        return bad();
    };
    // The tag of a channel has two bytes: rest, raw, identify and 65,533 places (B24).
    if *places > 65_533 {
        return Err("sources: more than 65533 places do not fit the tag of a channel".into());
    }
    let (offer_shape, raw_shape) = patch_types(fields, space);
    let good = [silent, sounds, rank, order, offers]
        == ["silent", "sounds", "rank", "order", "offers"]
        && *s0 == rec(&[])
        && within(rt, &Type::Int(0, 2))
        && within(ot, &Type::Int(0, MOST))
        && within(offer, &offer_shape)
        && within(identify, &offer_shape)
        && within(raw, &raw_shape)
        && within(master, &Type::Int(0, 255));
    if good { Ok((*places, *width)) } else { bad() }
}

fn patch_of(d: &Defs, rest: &[Sexp]) -> Res<Patch> {
    let mut patch = Patch::default();
    let mut fields: BTreeMap<u64, Target> = BTreeMap::new();
    let mut next: Option<u64> = None;
    let mut spaced = false;
    let num = |e: &Sexp, most: i128| -> Res<u32> {
        let n = crate::kernel::number(d, e)?;
        if n < 0 || n > most {
            Err(format!("{n} is outside 0 to {most}"))
        } else {
            Ok(n as u32)
        }
    };
    if rest
        .first()
        .and_then(|first| first.form().ok())
        .map(|form| form.0)
        != Some("space")
    {
        return Err("the patch has no (space n), or it is not first".into());
    }
    for item in rest {
        let (head, args) = item.form()?;
        // The channels of the space, and the control channels of the virtual dimmers 2 to 7.
        let place = |e: &Sexp| -> Res<u32> {
            let at = num(e, patch.space as i128 + SLOTS as i128 - 1)?;
            if at == patch.space || at == patch.space + 1 {
                return Err(format!(
                    "{at} is not a channel: Master and Blackout have no control channel"
                ));
            }
            Ok(at)
        };
        match (head, args) {
            ("space", [n]) if !spaced => {
                spaced = true;
                patch.space = num(n, 524_288)?;
                if patch.space == 0 {
                    return Err("space: 0 is outside 1 to 524288".into());
                }
            }
            ("next", [h]) if next.is_none() => {
                let h = crate::kernel::number(d, h)?;
                next = Some(
                    u64::try_from(h)
                        .ok()
                        .filter(|h| i128::from(*h) <= MOST)
                        .ok_or_else(|| format!("next: {h} is outside 0 to {MOST}"))?,
                );
            }
            ("channel", [at, rest_byte, dark]) => {
                let config = Config {
                    rest: num(rest_byte, 255)? as u8,
                    dark: num(dark, 255)? as u8,
                };
                let at = place(at)?;
                if patch.channels.insert(at, config).is_some() {
                    return Err(format!("the channel {at} is patched twice"));
                }
            }
            ("field", [number, kind, parts @ ..]) => {
                let (field, policy) = match (kind.atom()?, parts) {
                    ("byte", [at, policy @ ..]) => (Field::Byte(place(at)?), policy),
                    ("word", [coarse, fine, policy @ ..]) => (
                        Field::Word {
                            coarse: place(coarse)?,
                            fine: place(fine)?,
                        },
                        policy,
                    ),
                    _ => return Err(format!("{item} is not a field")),
                };
                let (policy, identify) = match policy {
                    [policy @ .., last] if last.atom() == Ok("identify") => (policy, true),
                    policy => (policy, false),
                };
                let [fades, highest, follows] = policy else {
                    return Err(format!(
                        "{item} does not have its policy: fades or jumps, latest or highest, (follows ...)"
                    ));
                };
                let ("follows", slots) = follows.form()? else {
                    return Err(format!("{follows} is not (follows ...)"));
                };
                let mut target = Target {
                    field,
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
                    follows: [false; SLOTS],
                    identify,
                };
                for slot in slots {
                    target.follows[num(slot, SLOTS as i128 - 1)? as usize] = true;
                }
                let members = match field {
                    Field::Byte(at) => vec![at],
                    Field::Word { coarse, fine } => vec![coarse, fine],
                };
                if members.len() == 2 && members[0] == members[1] {
                    return Err(format!("{item} has one channel twice"));
                }
                for at in members {
                    if !patch.channels.contains_key(&at) {
                        return Err(format!(
                            "the channel {at} of {item} is not patched before it"
                        ));
                    }
                    if at >= patch.space && !slots.is_empty() {
                        return Err(format!(
                            "{item} has a control channel, and a control channel cannot follow a modifier"
                        ));
                    }
                }
                let k = crate::kernel::number(d, number)?;
                let k = u64::try_from(k)
                    .ok()
                    .filter(|k| i128::from(*k) < MOST)
                    .ok_or_else(|| format!("the field number {k} is outside 0 to {}", MOST - 1))?;
                if fields.insert(k, target).is_some() {
                    return Err(format!("the field number of {item} is there twice"));
                }
            }
            _ => return Err(format!("{item} is not a part of a patch")),
        }
    }
    if patch.space == 0 {
        return Err("the patch has no (space n), or it is not first".into());
    }
    // Not written: `next` is the greatest field number + 1.
    let least = fields.keys().next_back().map_or(0, |k| k + 1);
    patch.next = next.unwrap_or(least);
    if patch.next < least {
        return Err(format!(
            "next: the patch has the field number {}, so next must be more than it",
            least - 1
        ));
    }
    for (number, target) in fields {
        patch.numbers.push(number);
        patch.fields.push(target);
    }
    Ok(patch)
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
        id: text.to_string(),
        defs: Defs::default(),
        ports: BTreeMap::new(),
        guards: BTreeMap::new(),
        space: 0,
        patch: Patch::default(),
        blocks: Vec::new(),
        result: Sexp::List(Vec::new()),
        observation: None,
        bound: BTreeMap::new(),
        each_bound: 0,
        frame_bound: 0,
        refusers: Vec::new(),
        largest_port: 0,
        place_bound: 0,
        due_bound: 0,
        memory: (0, 0),
        counts: BTreeMap::new(),
    };
    let mut result = None;
    // The statements of each block, with the definitions that are written before the block.
    let mut pending: Vec<(usize, Code, Defs)> = Vec::new();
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
            ("port", [name, t] | [name, t, _]) => {
                fresh(p.ports.contains_key(name.atom()?), name)?;
                if INSTANT.contains(&name.atom()?) {
                    return Err(format!("{name} is a name of the instant, not a port"));
                }
                if TRACE_WORDS.contains(&name.atom()?) {
                    return Err(format!("{name} is a word of the trace, not a port"));
                }
                let t = type_of(&p.defs, t)?;
                // A guard: a truth value from the value of the item alone. No cell, no time.
                if let [_, _, guard] = rest {
                    let ("when", [var, e]) = guard.form()? else {
                        return Err(format!("{guard} is not (when x a)"));
                    };
                    let mut scope = Scope::default();
                    scope.vars.push((var.atom()?.to_string(), t.clone()));
                    let (truth, bound) = check(&p.defs, &mut scope, e)?;
                    if truth != Type::Bool {
                        return Err(format!("the guard of the port {name} is not a truth value"));
                    }
                    p.guards.insert(
                        name.atom()?.to_string(),
                        (var.atom()?.to_string(), e.clone(), bound),
                    );
                }
                p.ports.insert(name.atom()?.to_string(), t);
            }
            ("patch", _) if p.space == 0 => {
                p.patch = patch_of(&p.defs, rest)?;
                p.space = p.patch.space;
                // The patch defines the two types that name its fields and its channels.
                let (offer, raw) = patch_types(&numbers(&p.patch), p.space);
                if p.defs.types.contains_key("offer") || p.defs.types.contains_key("raw") {
                    return Err(
                        "offer and raw are the types of the patch: they are defined twice".into(),
                    );
                }
                p.defs.types.insert("offer".into(), offer);
                let fading = p.patch.numbers.iter().zip(&p.patch.fields);
                p.defs.fades = fading
                    .filter(|(_, target)| target.fades)
                    .map(|(number, _)| i128::from(*number))
                    .collect();
                p.defs.types.insert("raw".into(), raw);
            }
            ("observe-rows", [ty]) if p.observation.is_none() => {
                let t = type_of(&p.defs, ty)?;
                if !matches!(&t, Type::Arr(_, row) if matches!(&**row, Type::Arr(_, o) if Some(&**o) == p.defs.types.get("offer")))
                {
                    return Err("observe-rows needs rows of offers".into());
                }
                p.observation = Some(t);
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
                        ("cell" | "shared", [name, t, start]) if code.is_empty() => {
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
                            let shared = part.form()?.0 == "shared";
                            block
                                .cells
                                .push((name.atom()?.to_string(), want, v, shared));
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
                pending.push((p.blocks.len(), code, p.defs.clone()));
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
    if p.space == 0 {
        return Err("the program has no patch".into());
    }
    // The statements are checked when each cell and each port is known. A block reads its
    // own cells and the shared cells of each other block. The cells of a block after it
    // still have the values of the instant before.
    let shared: Vec<(String, String)> = p
        .blocks
        .iter()
        .flat_map(|b| {
            b.cells
                .iter()
                .filter(|c| c.3)
                .map(|c| (b.name.clone(), c.0.clone()))
        })
        .collect();
    let cells = p.cell_types();
    let mut inputs = instant_vars();
    if let Some(t) = &p.observation {
        inputs.push(("first-rows".into(), t.clone()));
    }
    for (port, t) in &p.ports {
        let own = size(t)?;
        p.largest_port = p.largest_port.max(own);
        let guard = p.guards.get(port).map_or(0, |guard| guard.2);
        p.bound.insert(port.clone(), add(&[1, own, guard])?);
    }
    for (at, code, defs) in pending {
        for (on, stmts) in code {
            let name = p.blocks[at].name.clone();
            let mut scope = Scope {
                vars: inputs.clone(),
                cells: Some(
                    cells
                        .iter()
                        .filter(|(key, _)| key.0 == name || shared.contains(key))
                        .map(|(key, t)| (key.clone(), t.clone()))
                        .collect(),
                ),
                old: None,
                block: Some(name.clone()),
                refuse: on.is_some(),
                counts: BTreeMap::new(),
            };
            if let Some((port, var)) = &on {
                let t = p.ports.get(port).ok_or_else(|| {
                    format!(
                        "the block {name} names the port {port}, and the program has no such port"
                    )
                })?;
                scope.vars.push((var.clone(), t.clone()));
            }
            let bound = check_stmts(&defs, &mut scope, &stmts)?;
            for (place, places) in scope.counts {
                if COUNTS.contains(&place.0.as_str()) {
                    return Err(format!(
                        "{} is a count of the machine, not a count of a program",
                        place.0
                    ));
                }
                let most = p.counts.entry(place).or_default();
                *most = (*most).max(places);
            }
            if let Some((port, _)) = &on {
                let mut words = Vec::new();
                refuse_words(&stmts, &mut words);
                if let Some(word) = words.iter().find(|w| REASONS.contains(&w.as_str())) {
                    return Err(format!(
                        "{word} is a reason of the machine, not a reason of a program"
                    ));
                }
                if !words.is_empty() && !p.refusers.contains(port) {
                    p.refusers.push(port.clone());
                }
            }
            match on {
                None => {
                    p.each_bound = add(&[p.each_bound, bound])?;
                    p.blocks[at].each = stmts;
                }
                Some((port, var)) => {
                    let sum = add(&[p.bound[&port], bound])?;
                    p.bound.insert(port.clone(), sum);
                    p.blocks[at].on.insert(port, (var, stmts));
                }
            }
        }
    }
    for bound in p.bound.values_mut() {
        *bound = add(&[*bound, p.each_bound])?;
    }
    // One place of a queue (part C). The check of a message: for each port, 1, the size
    // of its type and the bound of its guard; 1 when no port takes it. A hold has the
    // check of its release too. Then the instants: each port, two times in a program that
    // can refuse. And 2: the record of the entry, and the record of a late entry.
    let mut admit = 0u128;
    for (port, t) in &p.ports {
        let guard = p.guards.get(port).map_or(0, |guard| guard.2);
        admit = add(&[admit, 1, size(t)?, guard])?;
    }
    let mut instants = 0u128;
    for bound in p.bound.values() {
        instants = add(&[instants, *bound])?;
    }
    if !p.refusers.is_empty() {
        instants = add(&[instants, instants])?;
        // D150: an owed pattern can call every non-refusing port after rollback.
        // Count its record, its instant and its saved values. Charge both kinds of
        // place: a newly admitted bundle can also become due within this wake.
        for (port, bound) in &p.bound {
            if !p.refusers.contains(port) {
                instants = add(&[instants, 1, *bound, *bound])?;
            }
        }
    }
    p.place_bound = add(&[2, admit.max(1), admit.max(1), instants])?;
    p.due_bound = add(&[2, instants])?;
    let mut scope = Scope {
        vars: inputs.clone(),
        cells: Some(cells.clone()),
        old: None,
        block: None,
        refuse: false,
        counts: BTreeMap::new(),
    };
    let (t, bound) = check(&p.defs, &mut scope, &result)?;
    let (sources, width) = mixer_reads(&t, &numbers(&p.patch), p.space)?;
    let mut observed = 0;
    if let Some(ty @ Type::Arr(n, row)) = &p.observation {
        let Type::Arr(w, _) = &**row else {
            return Err("not an observation row".into());
        };
        if *w == 0 || *n > sources || *w > width {
            return Err("observe-rows needs a nonempty row within the sources".into());
        }
        observed = size(ty)?;
    }
    p.frame_bound = add(&[1, p.each_bound, bound, observed, observed, observed])?;
    // The memory: the cells, and the work of one instant (`semantics.md`, part C).
    let (mut state, mut largest) = (0u128, p.largest_port);
    for t in cells.values() {
        state = add(&[state, size(t)?])?;
        largest = largest.max(size(t)?);
    }
    // A form makes or reads one value. A value that a form made is not larger than the bound.
    let most = p.bound.values().copied().fold(p.frame_bound, u128::max);
    let work = most
        .checked_mul(add(&[1, largest.max(most)])?)
        .ok_or("the bound of the memory does not fit 128 bits")?;
    p.memory = (add(&[state, observed])?, work);
    p.result = result;
    Ok(p)
}
