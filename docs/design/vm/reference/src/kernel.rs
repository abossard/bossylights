//! The kernel: types, values, expressions and statements (`semantics.md`, parts V, E and B).
//!
//! `check` gives each expression its type and its cost bound, with no input. `eval` gives
//! its value and counts the operations. Both read the same text, and each form has one
//! arm in each of them.

use crate::sexp::{Res, Sexp};
use std::collections::BTreeMap;
use std::rc::Rc;

/// The field numbers of a patch.
pub type Numbers = std::sync::Arc<std::collections::BTreeSet<u64>>;

/// The number is a field number of the set.
fn has(numbers: &Numbers, i: i128) -> bool {
    u64::try_from(i).is_ok_and(|i| numbers.contains(&i))
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Type {
    /// Each integer from the first to the second number, both in it.
    Int(i128, i128),
    Bool,
    Rec(Vec<(String, Type)>),
    /// One of the tags, with the value of that tag.
    Variant(Vec<(String, Type)>),
    Arr(usize, Box<Type>),
    /// A field of a patch: one of its field numbers. Only the type `offer` of the patch has
    /// it: no type text can name it. A number is the same field in each patch of a machine
    /// (`semantics.md`, S6).
    Field(Numbers),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Value {
    Int(i128),
    Bool(bool),
    Rec(Vec<(String, Value)>),
    Variant(String, Box<Value>),
    Arr(Vec<Value>),
}

pub fn unit() -> Type {
    Type::Rec(Vec::new())
}

/// (block, cell) -> its type or its value.
pub type Cells<T> = BTreeMap<(String, String), T>;

#[derive(Clone)]
pub struct Function {
    pub params: Vec<(String, Type)>,
    pub result: Type,
    pub body: Sexp,
    pub bound: u128,
}

#[derive(Clone, Default)]
pub struct Defs {
    pub consts: BTreeMap<String, i128>,
    pub types: BTreeMap<String, Type>,
    pub functions: BTreeMap<String, Function>,
    /// The fields of the patch that fade, by their numbers. The form `fades` reads it.
    pub fades: std::collections::BTreeSet<i128>,
}

/// What a text can name while it is checked.
#[derive(Default)]
pub struct Scope {
    pub vars: Vec<(String, Type)>,
    pub cells: Option<Cells<Type>>,
    pub old: Option<Cells<Type>>,
    /// The block whose statements are checked: only its cells can be set.
    pub block: Option<String>,
    /// The statements are an `on` part: only there a `refuse` can be written.
    pub refuse: bool,
    /// The count places that the checked statements name: the name, whether the place
    /// has an index, and the number of places.
    pub counts: BTreeMap<(String, bool), u128>,
}

/// A named value. A call shares the value of a name with the function, with no copy, and
/// the size is kept: so a new name does not walk each value again. Neither changes a count.
pub struct Named {
    pub name: String,
    pub value: Rc<Value>,
    pub size: u128,
}

/// What a text can read while it runs.
#[derive(Default)]
pub struct Env {
    pub vars: Vec<Named>,
    /// The integers that the named values hold now: the sum of their sizes.
    pub live: u128,
    pub cells: Cells<Value>,
    pub old: Cells<Value>,
    pub block: Option<String>,
    /// The operations so far.
    pub count: u128,
    /// The most integers that the named values held at one time.
    pub peak: u128,
    /// The word of the `refuse` statement that ran: no statement runs after it.
    pub refused: Option<String>,
    /// The count to put back each place that a `set` wrote: 1 + the size of the old value.
    /// A `count` statement adds 1.
    pub undo: u128,
    /// What the `count` statements added, in the order in which they ran: the name, the
    /// index when the place has one, and the number. The machine keeps it or drops it.
    pub counted: Vec<Counted>,
}

/// One `count` statement that ran: the name, the index, the number.
pub type Counted = (String, Option<u64>, u64);

/// The name and the index of the place of a `count` statement.
fn count_place(target: &Sexp) -> Res<(&str, Option<&Sexp>)> {
    match target {
        Sexp::Atom(name) => Ok((name, None)),
        Sexp::List(parts) => match &parts[..] {
            [Sexp::Atom(name), index] => Ok((name, Some(index))),
            _ => Err(format!(
                "{target}: a count place is a name, or (name index)"
            )),
        },
    }
}

impl Env {
    /// Names a value. The names of a text are its work memory: `peak` has the most of it.
    pub fn name(&mut self, name: &str, v: Value) {
        let size = value_size(&v);
        self.share(name, Rc::new(v), size);
    }
    fn share(&mut self, name: &str, value: Rc<Value>, size: u128) {
        self.hold(name, value, size);
        self.peak = self.peak.max(self.live);
    }
    /// Names a value and does not look at the peak: the machine names the four times so.
    pub fn hold(&mut self, name: &str, value: Rc<Value>, size: u128) {
        self.vars.push(Named {
            name: name.to_string(),
            value,
            size,
        });
        self.live += size;
    }
    /// The last name ends.
    pub fn forget(&mut self) {
        if let Some(named) = self.vars.pop() {
            self.live -= named.size;
        }
    }
    /// Each name after the first `depth` names ends.
    pub fn forget_to(&mut self, depth: usize) {
        while self.vars.len() > depth {
            self.forget();
        }
    }
}

fn fit<T>(value: Option<T>) -> Res<T> {
    value.ok_or_else(|| "a range or a bound does not fit 128 bits".to_string())
}

fn floor_div(a: i128, b: i128) -> Option<i128> {
    let q = a.checked_div(b)?;
    Some(if a % b != 0 && ((a < 0) != (b < 0)) {
        q - 1
    } else {
        q
    })
}

/// The number of integers that a value of the type holds: its place in memory.
pub fn size(t: &Type) -> Res<u128> {
    Ok(match t {
        Type::Int(..) | Type::Bool | Type::Field(_) => 1,
        Type::Rec(fields) => {
            let mut sum = 0u128;
            for (_, field) in fields {
                sum = fit(sum.checked_add(size(field)?))?;
            }
            sum
        }
        Type::Variant(tags) => {
            let mut most = 0;
            for (_, tag) in tags {
                most = most.max(size(tag)?);
            }
            fit(most.checked_add(1))?
        }
        Type::Arr(n, item) => fit(size(item)?.checked_mul(*n as u128))?,
    })
}

/// Each value of `a` is a value of `b`.
pub fn within(a: &Type, b: &Type) -> bool {
    match (a, b) {
        (Type::Int(al, ah), Type::Int(bl, bh)) => bl <= al && ah <= bh,
        (Type::Bool, Type::Bool) => true,
        (Type::Field(n), Type::Field(m)) => std::sync::Arc::ptr_eq(n, m) || n.is_subset(m),
        // A number that is known at load is a field. A number of the state is not: no check
        // could say that the patch has it.
        (Type::Int(lo, hi), Type::Field(n)) => lo == hi && has(n, *lo),
        (Type::Rec(x), Type::Rec(y)) | (Type::Variant(x), Type::Variant(y)) => {
            x.len() == y.len()
                && x.iter()
                    .zip(y)
                    .all(|((xn, xt), (yn, yt))| xn == yn && within(xt, yt))
        }
        (Type::Arr(n, x), Type::Arr(m, y)) => n == m && within(x, y),
        _ => false,
    }
}

/// The smallest type that has each value of both.
pub fn join(a: &Type, b: &Type) -> Res<Type> {
    let each = |x: &[(String, Type)], y: &[(String, Type)]| -> Res<Vec<(String, Type)>> {
        if x.len() != y.len() || x.iter().zip(y).any(|(p, q)| p.0 != q.0) {
            return Err("two branches give two different shapes".into());
        }
        x.iter()
            .zip(y)
            .map(|(p, q)| Ok((p.0.clone(), join(&p.1, &q.1)?)))
            .collect()
    };
    match (a, b) {
        (Type::Int(al, ah), Type::Int(bl, bh)) => Ok(Type::Int(*al.min(bl), *ah.max(bh))),
        (Type::Bool, Type::Bool) => Ok(Type::Bool),
        (Type::Field(n), Type::Field(m)) if within(a, b) || within(b, a) => {
            Ok(Type::Field(if n.len() < m.len() {
                m.clone()
            } else {
                n.clone()
            }))
        }
        (Type::Field(n), other) | (other, Type::Field(n))
            if within(other, &Type::Field(n.clone())) =>
        {
            Ok(Type::Field(n.clone()))
        }
        (Type::Rec(x), Type::Rec(y)) => Ok(Type::Rec(each(x, y)?)),
        (Type::Variant(x), Type::Variant(y)) => Ok(Type::Variant(each(x, y)?)),
        (Type::Arr(n, x), Type::Arr(m, y)) if n == m => Ok(Type::Arr(*n, Box::new(join(x, y)?))),
        _ => Err("two branches give two different shapes".into()),
    }
}

/// The value has the shape of the type and each integer is in its range.
pub fn fits(v: &Value, t: &Type) -> bool {
    fits_as(v, t, false)
}

/// As `fits`. With `any`, each number that can be a field number counts as a field of the
/// patch: so a value that fits only with `any` names a field that the patch does not have.
pub fn fits_as(v: &Value, t: &Type, any: bool) -> bool {
    match (v, t) {
        (Value::Int(i), Type::Int(lo, hi)) => lo <= i && i <= hi,
        (Value::Bool(_), Type::Bool) => true,
        (Value::Int(i), Type::Field(n)) => has(n, *i) || (any && 0 <= *i && *i < i64::MAX as i128),
        (Value::Rec(vs), Type::Rec(ts)) => {
            vs.len() == ts.len()
                && vs
                    .iter()
                    .zip(ts)
                    .all(|((vn, v), (tn, t))| vn == tn && fits_as(v, t, any))
        }
        (Value::Variant(name, v), Type::Variant(tags)) => {
            tags.iter().any(|(n, t)| n == name && fits_as(v, t, any))
        }
        (Value::Arr(vs), Type::Arr(n, t)) => {
            vs.len() == *n && vs.iter().all(|v| fits_as(v, t, any))
        }
        _ => false,
    }
}

/// The zero of a type (`semantics.md`, part V): 0, or the bound that is nearest to 0; false;
/// the zero of each part; the first tag with the zero of its payload. None: the type has a
/// part with no value, as the field type.
pub fn zero(t: &Type) -> Option<Value> {
    Some(match t {
        Type::Int(lo, hi) => Value::Int(0.clamp(*lo, *hi)),
        Type::Bool => Value::Bool(false),
        Type::Field(_) => return None,
        Type::Rec(parts) => Value::Rec(
            parts
                .iter()
                .map(|(name, t)| Some((name.clone(), zero(t)?)))
                .collect::<Option<_>>()?,
        ),
        Type::Variant(tags) => {
            let (name, t) = tags.first()?;
            Value::Variant(name.clone(), Box::new(zero(t)?))
        }
        Type::Arr(n, t) => Value::Arr(vec![zero(t)?; *n]),
    })
}

/// The value with the zero in each place that an array of it does not have: a shorter array
/// is the array of the type with nothing in its last places (part V).
pub fn padded(v: &Value, t: &Type) -> Value {
    match (v, t) {
        (Value::Rec(vs), Type::Rec(ts)) if vs.len() == ts.len() => Value::Rec(
            vs.iter()
                .zip(ts)
                .map(|((name, v), (_, t))| (name.clone(), padded(v, t)))
                .collect(),
        ),
        (Value::Variant(name, payload), Type::Variant(tags)) => {
            match tags.iter().find(|(n, _)| n == name) {
                Some((_, t)) => Value::Variant(name.clone(), Box::new(padded(payload, t))),
                None => v.clone(),
            }
        }
        (Value::Arr(vs), Type::Arr(n, t)) => {
            let mut out: Vec<Value> = vs.iter().map(|v| padded(v, t)).collect();
            if let (true, Some(zero)) = (out.len() < *n, zero(t)) {
                out.resize(*n, zero);
            }
            Value::Arr(out)
        }
        _ => v.clone(),
    }
}

/// Decode only the shape accepted by this port. A mismatched subtree is never
/// cloned or walked. Only an output receipt may carry surplus old witness bits.
pub fn input_padded(value: &Value, ty: &Type, old_receipt: bool) -> Option<Value> {
    fn read(v: &Value, t: &Type, receipt: bool, outcome: bool, bits: bool) -> Option<Value> {
        Some(match (v, t) {
            (Value::Int(n), Type::Int(..) | Type::Field(_)) => Value::Int(*n),
            (Value::Bool(b), Type::Bool) => Value::Bool(*b),
            (Value::Variant(k, v), Type::Variant(tags)) => {
                let (_, t) = tags.iter().find(|(key, _)| key == k)?;
                Value::Variant(
                    k.clone(),
                    Box::new(read(v, t, false, receipt && k == "outcome", false)?),
                )
            }
            (Value::Rec(vs), Type::Rec(ts)) if vs.len() == ts.len() => Value::Rec(
                vs.iter()
                    .zip(ts)
                    .map(|((k, v), (name, t))| {
                        if k != name {
                            return None;
                        }
                        Some((
                            k.clone(),
                            read(v, t, false, false, outcome && k == "offered")?,
                        ))
                    })
                    .collect::<Option<_>>()?,
            ),
            (Value::Arr(vs), Type::Arr(n, t)) if bits || vs.len() <= *n => {
                let mut result: Vec<_> = vs
                    .iter()
                    .take(*n)
                    .map(|v| read(v, t, false, false, false))
                    .collect::<Option<_>>()?;
                if result.len() < *n {
                    result.resize(*n, zero(t)?);
                }
                Value::Arr(result)
            }
            _ => return None,
        })
    }
    read(value, ty, old_receipt, false, false)
}

/// The inverse of `padded`, for an item that the machine holds across a swap: a longer array
/// is cut to the array of the type when each of its last places is the zero of the type.
/// A place that goes must be empty, as for a cell (part S, R4). Else the value stays as it
/// is, and the type refuses it.
pub fn trimmed(v: &Value, old: &Type, to: &Type) -> Option<Value> {
    Some(match (v, old, to) {
        (Value::Rec(vs), Type::Rec(os), Type::Rec(ts)) => Value::Rec(
            vs.iter()
                .zip(os)
                .map(|((name, v), (_, o))| {
                    let t = &ts.iter().find(|(n, _)| n == name)?.1;
                    Some((name.clone(), trimmed(v, o, t)?))
                })
                .collect::<Option<_>>()?,
        ),
        (Value::Variant(name, v), Type::Variant(os), Type::Variant(ts)) => {
            let o = &os.iter().find(|(n, _)| n == name)?.1;
            let t = &ts.iter().find(|(n, _)| n == name)?.1;
            Value::Variant(name.clone(), Box::new(trimmed(v, o, t)?))
        }
        (Value::Arr(vs), Type::Arr(_, o), Type::Arr(n, t)) => {
            if vs.iter().skip(*n).any(|v| Some(v) != zero(o).as_ref()) {
                return None;
            }
            Value::Arr(
                vs.iter()
                    .take(*n)
                    .map(|v| trimmed(v, o, t))
                    .collect::<Option<_>>()?,
            )
        }
        _ => v.clone(),
    })
}

/// A whole number that is known when the program is loaded: a number or a constant.
pub fn number(d: &Defs, e: &Sexp) -> Res<i128> {
    let word = e.atom()?;
    match word.parse::<i128>() {
        Ok(n) => Ok(n),
        Err(_) => d
            .consts
            .get(word)
            .copied()
            .ok_or_else(|| format!("{word} is not a number or a constant")),
    }
}

fn count_of(d: &Defs, e: &Sexp) -> Res<usize> {
    let n = number(d, e)?;
    if n < 1 || n > u32::MAX as i128 {
        return Err(format!("a size must be 1 to 4294967295, found {n}"));
    }
    Ok(n as usize)
}

pub fn type_of(d: &Defs, e: &Sexp) -> Res<Type> {
    if let Sexp::Atom(name) = e {
        return match name.as_str() {
            "bool" => Ok(Type::Bool),
            _ => d
                .types
                .get(name)
                .cloned()
                .ok_or_else(|| format!("{name} is not a type")),
        };
    }
    let (head, rest) = e.form()?;
    let named = |rest: &[Sexp], bare: bool| -> Res<Vec<(String, Type)>> {
        let mut out: Vec<(String, Type)> = Vec::new();
        for item in rest {
            let parts = item.list()?;
            let (name, t) = match parts {
                [name] if bare => (name.atom()?, unit()),
                [name, t] => (name.atom()?, type_of(d, t)?),
                _ => return Err(format!("expected (name type), found {item}")),
            };
            if out.iter().any(|(n, _)| n == name) {
                return Err(format!("the name {name} is there twice"));
            }
            out.push((name.to_string(), t));
        }
        Ok(out)
    };
    match (head, rest) {
        ("int", [lo, hi]) => {
            let (lo, hi) = (number(d, lo)?, number(d, hi)?);
            if lo > hi {
                return Err(format!("the range {lo} to {hi} is empty"));
            }
            Ok(Type::Int(lo, hi))
        }
        ("rec", _) => Ok(Type::Rec(named(rest, false)?)),
        ("variant", [_, ..]) => Ok(Type::Variant(named(rest, true)?)),
        ("arr", [n, item]) => Ok(Type::Arr(count_of(d, n)?, Box::new(type_of(d, item)?))),
        _ => Err(format!("{e} is not a type")),
    }
}

fn int(t: &Type, what: &Sexp) -> Res<(i128, i128)> {
    match t {
        Type::Int(lo, hi) => Ok((*lo, *hi)),
        _ => Err(format!("{what} is not an integer")),
    }
}

fn corners(a: (i128, i128), b: (i128, i128), op: impl Fn(i128, i128) -> Option<i128>) -> Res<Type> {
    let all = [
        fit(op(a.0, b.0))?,
        fit(op(a.0, b.1))?,
        fit(op(a.1, b.0))?,
        fit(op(a.1, b.1))?,
    ];
    Ok(Type::Int(
        *all.iter().min().unwrap(),
        *all.iter().max().unwrap(),
    ))
}

fn field<'t>(fields: &'t [(String, Type)], name: &str, of: &Sexp) -> Res<&'t Type> {
    fields
        .iter()
        .find(|(n, _)| n == name)
        .map(|(_, t)| t)
        .ok_or_else(|| format!("{of} has no {name}"))
}

pub fn add(parts: &[u128]) -> Res<u128> {
    let mut sum = 0u128;
    for part in parts {
        sum = fit(sum.checked_add(*part))?;
    }
    Ok(sum)
}

/// The type of an expression and the bound of its count. An error refuses the program.
pub fn check(d: &Defs, s: &mut Scope, e: &Sexp) -> Res<(Type, u128)> {
    if let Sexp::Atom(word) = e {
        if let Some((_, t)) = s.vars.iter().rev().find(|(n, _)| n == word) {
            return Ok((t.clone(), 0));
        }
        return match word.as_str() {
            "true" | "false" => Ok((Type::Bool, 0)),
            _ => number(d, e).map(|n| (Type::Int(n, n), 0)),
        };
    }
    let (head, rest) = e.form()?;
    let bind = |s: &mut Scope, name: &Sexp, t: Type, body: &Sexp| -> Res<(Type, u128)> {
        s.vars.push((name.atom()?.to_string(), t));
        let out = check(d, s, body);
        s.vars.pop();
        out
    };
    match (head, rest) {
        ("let", [name, value, body]) => {
            let (t, c) = check(d, s, value)?;
            let (out, c2) = bind(s, name, t, body)?;
            Ok((out, add(&[1, c, c2])?))
        }
        ("+" | "-" | "*" | "div" | "mod" | "min" | "max", [a, b]) => {
            let ((ta, ca), (tb, cb)) = (check(d, s, a)?, check(d, s, b)?);
            let (x, y) = (int(&ta, a)?, int(&tb, b)?);
            let t = match head {
                "+" => Type::Int(fit(x.0.checked_add(y.0))?, fit(x.1.checked_add(y.1))?),
                "-" => Type::Int(fit(x.0.checked_sub(y.1))?, fit(x.1.checked_sub(y.0))?),
                "*" => corners(x, y, i128::checked_mul)?,
                "min" => Type::Int(x.0.min(y.0), x.1.min(y.1)),
                "max" => Type::Int(x.0.max(y.0), x.1.max(y.1)),
                _ => {
                    if y.0 <= 0 && 0 <= y.1 {
                        return Err(format!("the divisor {b} can be 0"));
                    }
                    if head == "div" {
                        corners(x, y, floor_div)?
                    } else if y.0 > 0 {
                        Type::Int(0, y.1 - 1)
                    } else {
                        Type::Int(y.0 + 1, 0)
                    }
                }
            };
            Ok((t, add(&[1, ca, cb])?))
        }
        ("neg" | "abs", [a]) => {
            let (ta, ca) = check(d, s, a)?;
            let x = int(&ta, a)?;
            let t = if head == "neg" {
                Type::Int(fit(x.1.checked_neg())?, fit(x.0.checked_neg())?)
            } else {
                let (p, q) = (fit(x.0.checked_abs())?, fit(x.1.checked_abs())?);
                Type::Int(if x.0 <= 0 && 0 <= x.1 { 0 } else { p.min(q) }, p.max(q))
            };
            Ok((t, add(&[1, ca])?))
        }
        ("clamp", [lo, hi, a]) => {
            let (lo, hi) = (number(d, lo)?, number(d, hi)?);
            let (ta, ca) = check(d, s, a)?;
            int(&ta, a)?;
            if lo > hi {
                return Err(format!("the range {lo} to {hi} is empty"));
            }
            Ok((Type::Int(lo, hi), add(&[1, ca])?))
        }
        ("in", [name, a, lo, hi, then, other]) => {
            let (lo, hi) = (number(d, lo)?, number(d, hi)?);
            let (ta, ca) = check(d, s, a)?;
            int(&ta, a)?;
            if lo > hi {
                return Err(format!("the range {lo} to {hi} is empty"));
            }
            let (t1, c1) = bind(s, name, Type::Int(lo, hi), then)?;
            let (t2, c2) = check(d, s, other)?;
            Ok((join(&t1, &t2)?, add(&[1, ca, c1.max(c2)])?))
        }
        ("=" | "<" | "<=", [a, b]) => {
            let ((ta, ca), (tb, cb)) = (check(d, s, a)?, check(d, s, b)?);
            int(&ta, a)?;
            int(&tb, b)?;
            Ok((Type::Bool, add(&[1, ca, cb])?))
        }
        ("and" | "or", [a, b]) => {
            let ((ta, ca), (tb, cb)) = (check(d, s, a)?, check(d, s, b)?);
            if ta != Type::Bool || tb != Type::Bool {
                return Err(format!("{e} needs two truth values"));
            }
            Ok((Type::Bool, add(&[1, ca, cb])?))
        }
        ("not", [a]) => {
            let (ta, ca) = check(d, s, a)?;
            if ta != Type::Bool {
                return Err(format!("{e} needs a truth value"));
            }
            Ok((Type::Bool, add(&[1, ca])?))
        }
        // The policy of the field of an offer, from the patch of this program.
        ("fades", [a]) => {
            let (ta, ca) = check(d, s, a)?;
            if !d.types.get("offer").is_some_and(|offer| within(&ta, offer)) {
                return Err(format!("{e} needs an offer"));
            }
            Ok((Type::Bool, add(&[1, ca])?))
        }
        ("if", [c, then, other]) => {
            let (tc, cc) = check(d, s, c)?;
            if tc != Type::Bool {
                return Err(format!("{c} is not a truth value"));
            }
            let ((t1, c1), (t2, c2)) = (check(d, s, then)?, check(d, s, other)?);
            Ok((join(&t1, &t2)?, add(&[1, cc, c1.max(c2)])?))
        }
        ("rec", _) => {
            let (mut fields, mut cost): (Vec<(String, Type)>, u128) = (Vec::new(), 1);
            for item in rest {
                let [name, value] = item.list()? else {
                    return Err(format!("expected (name value), found {item}"));
                };
                let (t, c) = check(d, s, value)?;
                if fields.iter().any(|(n, _)| n == name.atom().unwrap_or("")) {
                    return Err(format!("the name {name} is there twice"));
                }
                fields.push((name.atom()?.to_string(), t));
                cost = add(&[cost, c])?;
            }
            let t = Type::Rec(fields);
            Ok((t.clone(), add(&[cost, size(&t)?])?))
        }
        ("get", [of, name]) => {
            let (t, c) = check(d, s, of)?;
            let Type::Rec(fields) = &t else {
                return Err(format!("{of} is not a record"));
            };
            Ok((field(fields, name.atom()?, of)?.clone(), add(&[1, c])?))
        }
        ("with", [of, name, value]) => {
            let ((t, c), (tv, cv)) = (check(d, s, of)?, check(d, s, value)?);
            let Type::Rec(mut fields) = t else {
                return Err(format!("{of} is not a record"));
            };
            field(&fields, name.atom()?, of)?;
            for f in fields
                .iter_mut()
                .filter(|(n, _)| n == name.atom().unwrap_or(""))
            {
                f.1 = tv.clone();
            }
            let t = Type::Rec(fields);
            Ok((t.clone(), add(&[1, c, cv, size(&t)?])?))
        }
        ("tag", [of, name, ..]) if rest.len() <= 3 => {
            let t = type_of(d, of)?;
            let Type::Variant(tags) = &t else {
                return Err(format!("{of} is not a variant"));
            };
            let want = field(tags, name.atom()?, of)?;
            let (tv, cv) = match rest.get(2) {
                Some(value) => check(d, s, value)?,
                None => (unit(), 0),
            };
            if !within(&tv, want) {
                return Err(format!(
                    "the value of {e} can be outside the type of {name}"
                ));
            }
            Ok((t.clone(), add(&[1, cv, size(&t)?])?))
        }
        ("match", [of, arms @ ..]) => {
            let (t, c) = check(d, s, of)?;
            let Type::Variant(tags) = &t else {
                return Err(format!("{of} is not a variant"));
            };
            let (mut out, mut most, mut seen): (Option<Type>, u128, Vec<&str>) =
                (None, 0, Vec::new());
            for arm in arms {
                let [name, var, body] = arm.list()? else {
                    return Err(format!("expected (tag name value), found {arm}"));
                };
                let tag = field(tags, name.atom()?, of)?;
                if seen.contains(&name.atom()?) {
                    return Err(format!("the tag {name} is there twice"));
                }
                seen.push(name.atom()?);
                let (tb, cb) = bind(s, var, tag.clone(), body)?;
                most = most.max(cb);
                out = Some(match out {
                    Some(so_far) => join(&so_far, &tb)?,
                    None => tb,
                });
            }
            if seen.len() != tags.len() {
                return Err(format!("{e} does not name each tag"));
            }
            Ok((out.unwrap(), add(&[1, c, most])?))
        }
        ("arr", [first, more @ ..]) => {
            let (mut t, mut cost) = check(d, s, first)?;
            for item in more {
                let (ti, ci) = check(d, s, item)?;
                t = join(&t, &ti)?;
                cost = add(&[cost, ci])?;
            }
            let t = Type::Arr(rest.len(), Box::new(t));
            Ok((t.clone(), add(&[1, cost, size(&t)?])?))
        }
        ("build", [index, n, body]) => {
            let n = count_of(d, n)?;
            let (t, c) = bind(s, index, Type::Int(0, n as i128 - 1), body)?;
            let each = add(&[1, c, size(&t)?])?;
            Ok((Type::Arr(n, Box::new(t)), fit(each.checked_mul(n as u128))?))
        }
        ("at", [of, index]) => {
            let ((t, c), (ti, ci)) = (check(d, s, of)?, check(d, s, index)?);
            let Type::Arr(n, item) = &t else {
                return Err(format!("{of} is not an array"));
            };
            if !within(&ti, &Type::Int(0, *n as i128 - 1)) {
                return Err(format!("the index {index} can be outside 0 to {}", n - 1));
            }
            Ok(((**item).clone(), add(&[1, c, ci])?))
        }
        ("put", [of, index, value]) => {
            let ((t, c), (ti, ci), (tv, cv)) =
                (check(d, s, of)?, check(d, s, index)?, check(d, s, value)?);
            let Type::Arr(n, item) = &t else {
                return Err(format!("{of} is not an array"));
            };
            if !within(&ti, &Type::Int(0, *n as i128 - 1)) {
                return Err(format!("the index {index} can be outside 0 to {}", n - 1));
            }
            let t = Type::Arr(*n, Box::new(join(item, &tv)?));
            Ok((t.clone(), add(&[1, c, ci, cv, size(&t)?])?))
        }
        ("for", [index, n, acc, body]) => {
            let n = count_of(d, n)?;
            let [name, t, start] = acc.list()? else {
                return Err(format!("expected (name type start), found {acc}"));
            };
            let t = type_of(d, t)?;
            let (ts, cs) = check(d, s, start)?;
            s.vars
                .push((index.atom()?.to_string(), Type::Int(0, n as i128 - 1)));
            let body = bind(s, name, t.clone(), body);
            s.vars.pop();
            let (tb, cb) = body?;
            if !within(&ts, &t) || !within(&tb, &t) {
                return Err(format!(
                    "the value of {name} in {e} can be outside its type"
                ));
            }
            Ok((t, add(&[cs, fit(add(&[1, cb])?.checked_mul(n as u128))?])?))
        }
        ("call", [name, args @ ..]) => {
            let f = d
                .functions
                .get(name.atom()?)
                .ok_or_else(|| format!("no function {name} is defined before this one"))?;
            if f.params.len() != args.len() {
                return Err(format!("{e} has the wrong number of values"));
            }
            let mut cost = add(&[1, f.params.len() as u128, f.bound])?;
            for (arg, (param, want)) in args.iter().zip(&f.params) {
                let (t, c) = check(d, s, arg)?;
                if !within(&t, want) {
                    return Err(format!(
                        "the value for {param} in {e} can be outside its type"
                    ));
                }
                cost = add(&[cost, c])?;
            }
            Ok((f.result.clone(), cost))
        }
        ("cell" | "old", [..]) => {
            let (table, key) = cell_key(
                head,
                rest,
                s.block.as_deref(),
                s.cells.is_some(),
                s.old.is_some(),
            )?;
            let cells = if table {
                s.old.as_ref()
            } else {
                s.cells.as_ref()
            };
            let t = cells
                .and_then(|c| c.get(&key))
                .ok_or_else(|| format!("there is no cell {e} that this text can read"))?;
            Ok((t.clone(), 1))
        }
        _ => Err(format!("{e} is not an expression")),
    }
}

/// `(cell c)`, `(cell b c)` or `(old b c)` as (is it old, key).
fn cell_key(
    head: &str,
    rest: &[Sexp],
    block: Option<&str>,
    cells: bool,
    old: bool,
) -> Res<(bool, (String, String))> {
    let key = match (head, rest, block) {
        ("cell", [c], Some(b)) => (b.to_string(), c.atom()?.to_string()),
        (_, [b, c], _) => (b.atom()?.to_string(), c.atom()?.to_string()),
        _ => return Err(format!("({head} ...) does not name a cell")),
    };
    if (head == "old" && !old) || (head == "cell" && !cells) {
        return Err(format!("({head} ...) cannot be read here"));
    }
    Ok((head == "old", key))
}

fn whole(v: &Value) -> Res<i128> {
    match v {
        Value::Int(i) => Ok(*i),
        _ => Err("not an integer".into()),
    }
}

fn truth(v: &Value) -> Res<bool> {
    match v {
        Value::Bool(b) => Ok(*b),
        _ => Err("not a truth value".into()),
    }
}

fn index_of(v: &Value, len: usize) -> Res<usize> {
    let i = whole(v)?;
    if i < 0 || i >= len as i128 {
        return Err(format!("the index {i} is outside 0 to {}", len - 1));
    }
    Ok(i as usize)
}

/// Where a read of a part starts: a name, or a cell.
enum Root {
    Name(usize),
    Cell(bool, (String, String)),
}

/// The way from a name or a cell to one of its parts: `(get ...)` and `(at ...)` forms
/// only. Nothing when `e` is not such a read: then no count and no index ran. The counts
/// are the counts of `eval` for the same forms.
fn route<'e>(
    d: &Defs,
    env: &mut Env,
    e: &'e Sexp,
    steps: &mut Vec<Result<&'e str, i128>>,
) -> Res<Option<Root>> {
    let (head, rest) = match e {
        Sexp::Atom(word) => {
            return Ok(env
                .vars
                .iter()
                .rposition(|n| n.name == *word)
                .map(Root::Name));
        }
        Sexp::List(_) => e.form()?,
    };
    match (head, rest) {
        ("get", [of, name]) => {
            let Some(root) = route(d, env, of, steps)? else {
                return Ok(None);
            };
            env.count += 1;
            steps.push(Ok(name.atom()?));
            Ok(Some(root))
        }
        ("at", [of, index]) => {
            let Some(root) = route(d, env, of, steps)? else {
                return Ok(None);
            };
            let i = whole(&eval(d, env, index)?)?;
            env.count += 1;
            steps.push(Err(i));
            Ok(Some(root))
        }
        ("cell" | "old", [..]) => {
            let (old, key) = cell_key(head, rest, env.block.as_deref(), true, true)?;
            env.count += 1;
            Ok(Some(Root::Cell(old, key)))
        }
        _ => Ok(None),
    }
}

/// A part of a named value or of a cell, with a copy of that part only. `eval` of the same
/// form copies the whole value first: the result and each count are the same.
fn part(d: &Defs, env: &mut Env, e: &Sexp) -> Res<Option<Value>> {
    let mut steps = Vec::new();
    let Some(root) = route(d, env, e, &mut steps)? else {
        return Ok(None);
    };
    let mut v: &Value = match &root {
        Root::Name(i) => &env.vars[*i].value,
        Root::Cell(old, key) => (if *old { &env.old } else { &env.cells })
            .get(key)
            .ok_or_else(|| format!("there is no cell {e}"))?,
    };
    for step in steps {
        v = match (step, v) {
            (Ok(name), Value::Rec(fields)) => fields
                .iter()
                .find(|(n, _)| n == name)
                .map(|(_, v)| v)
                .ok_or("no such field")?,
            (Err(i), Value::Arr(items)) => &items[index_of(&Value::Int(i), items.len())?],
            (Ok(_), _) => return Err("not a record".into()),
            (Err(_), _) => return Err("not an array".into()),
        };
    }
    Ok(Some(v.clone()))
}

/// The value of an expression that `check` accepted. An error here is a defect of the checker.
pub fn eval(d: &Defs, env: &mut Env, e: &Sexp) -> Res<Value> {
    if let Sexp::Atom(word) = e {
        if let Some(named) = env.vars.iter().rev().find(|n| n.name == *word) {
            return Ok((*named.value).clone());
        }
        return match word.as_str() {
            "true" => Ok(Value::Bool(true)),
            "false" => Ok(Value::Bool(false)),
            _ => number(d, e).map(Value::Int),
        };
    }
    let (head, rest) = e.form()?;
    let made = |env: &mut Env, v: &Value| env.count += 1 + value_size(v);
    if matches!(head, "get" | "at")
        && rest.len() == 2
        && let Some(v) = part(d, env, e)?
    {
        return Ok(v);
    }
    match (head, rest) {
        ("let", [name, value, body]) => {
            let v = eval(d, env, value)?;
            env.count += 1;
            env.name(name.atom()?, v);
            let out = eval(d, env, body);
            env.forget();
            out
        }
        ("+" | "-" | "*" | "div" | "mod" | "min" | "max", [a, b]) => {
            let (x, y) = (whole(&eval(d, env, a)?)?, whole(&eval(d, env, b)?)?);
            env.count += 1;
            let out = match head {
                "+" => x.checked_add(y),
                "-" => x.checked_sub(y),
                "*" => x.checked_mul(y),
                "min" => Some(x.min(y)),
                "max" => Some(x.max(y)),
                _ if y == 0 => return Err("division by 0".into()),
                "div" => floor_div(x, y),
                // The floor remainder with no product: the remainder of Rust has the sign
                // of `x`, and the sum of a remainder and a divisor of two signs fits.
                _ if y == -1 => Some(0),
                _ => Some(if x % y != 0 && ((x % y < 0) != (y < 0)) {
                    x % y + y
                } else {
                    x % y
                }),
            };
            out.map(Value::Int).ok_or_else(|| "overflow".into())
        }
        ("neg" | "abs", [a]) => {
            let x = whole(&eval(d, env, a)?)?;
            env.count += 1;
            let out = if head == "neg" {
                x.checked_neg()
            } else {
                x.checked_abs()
            };
            out.map(Value::Int).ok_or_else(|| "overflow".into())
        }
        ("clamp", [lo, hi, a]) => {
            let x = whole(&eval(d, env, a)?)?;
            env.count += 1;
            Ok(Value::Int(x.max(number(d, lo)?).min(number(d, hi)?)))
        }
        ("in", [name, a, lo, hi, then, other]) => {
            let x = whole(&eval(d, env, a)?)?;
            env.count += 1;
            if number(d, lo)? <= x && x <= number(d, hi)? {
                env.name(name.atom()?, Value::Int(x));
                let out = eval(d, env, then);
                env.forget();
                out
            } else {
                eval(d, env, other)
            }
        }
        ("=" | "<" | "<=", [a, b]) => {
            let (x, y) = (whole(&eval(d, env, a)?)?, whole(&eval(d, env, b)?)?);
            env.count += 1;
            Ok(Value::Bool(match head {
                "=" => x == y,
                "<" => x < y,
                _ => x <= y,
            }))
        }
        ("and" | "or", [a, b]) => {
            let (x, y) = (truth(&eval(d, env, a)?)?, truth(&eval(d, env, b)?)?);
            env.count += 1;
            Ok(Value::Bool(if head == "and" { x && y } else { x || y }))
        }
        ("not", [a]) => {
            let x = truth(&eval(d, env, a)?)?;
            env.count += 1;
            Ok(Value::Bool(!x))
        }
        ("fades", [a]) => {
            let offer = eval(d, env, a)?;
            env.count += 1;
            let field = match &offer {
                Value::Variant(tag, word) if tag == "word" => match &**word {
                    Value::Rec(parts) => parts.iter().find(|(name, _)| name == "field"),
                    _ => None,
                },
                _ => None,
            };
            Ok(Value::Bool(
                matches!(field, Some((_, Value::Int(k))) if d.fades.contains(k)),
            ))
        }
        ("if", [c, then, other]) => {
            let c = truth(&eval(d, env, c)?)?;
            env.count += 1;
            eval(d, env, if c { then } else { other })
        }
        ("rec", _) => {
            let mut fields = Vec::new();
            for item in rest {
                let [name, value] = item.list()? else {
                    return Err("not a field".into());
                };
                fields.push((name.atom()?.to_string(), eval(d, env, value)?));
            }
            let v = Value::Rec(fields);
            made(env, &v);
            Ok(v)
        }
        ("get", [of, name]) => {
            let Value::Rec(fields) = eval(d, env, of)? else {
                return Err("not a record".into());
            };
            env.count += 1;
            fields
                .into_iter()
                .find(|(n, _)| n == name.atom().unwrap_or(""))
                .map(|(_, v)| v)
                .ok_or_else(|| "no such field".into())
        }
        ("with", [of, name, value]) => {
            let Value::Rec(mut fields) = eval(d, env, of)? else {
                return Err("not a record".into());
            };
            let new = eval(d, env, value)?;
            for f in fields
                .iter_mut()
                .filter(|(n, _)| n == name.atom().unwrap_or(""))
            {
                f.1 = new.clone();
            }
            let v = Value::Rec(fields);
            made(env, &v);
            Ok(v)
        }
        ("tag", [_, name, ..]) => {
            let payload = match rest.get(2) {
                Some(value) => eval(d, env, value)?,
                None => Value::Rec(Vec::new()),
            };
            let v = Value::Variant(name.atom()?.to_string(), Box::new(payload));
            made(env, &v);
            Ok(v)
        }
        ("match", [of, arms @ ..]) => {
            let Value::Variant(tag, payload) = eval(d, env, of)? else {
                return Err("not a variant".into());
            };
            env.count += 1;
            for arm in arms {
                let [name, var, body] = arm.list()? else {
                    return Err("not an arm".into());
                };
                if name.atom()? == tag {
                    env.name(var.atom()?, *payload);
                    let out = eval(d, env, body);
                    env.forget();
                    return out;
                }
            }
            Err(format!("no arm for {tag}"))
        }
        ("arr", [_, ..]) => {
            let mut items = Vec::new();
            for item in rest {
                items.push(eval(d, env, item)?);
            }
            let v = Value::Arr(items);
            made(env, &v);
            Ok(v)
        }
        ("build", [index, n, body]) => {
            let mut items = Vec::new();
            for i in 0..count_of(d, n)? {
                env.name(index.atom()?, Value::Int(i as i128));
                let item = eval(d, env, body);
                env.forget();
                let item = item?;
                made(env, &item);
                items.push(item);
            }
            Ok(Value::Arr(items))
        }
        ("at", [of, index]) => {
            let Value::Arr(mut items) = eval(d, env, of)? else {
                return Err("not an array".into());
            };
            let i = index_of(&eval(d, env, index)?, items.len())?;
            env.count += 1;
            Ok(items.swap_remove(i))
        }
        ("put", [of, index, value]) => {
            let Value::Arr(mut items) = eval(d, env, of)? else {
                return Err("not an array".into());
            };
            let i = index_of(&eval(d, env, index)?, items.len())?;
            items[i] = eval(d, env, value)?;
            let v = Value::Arr(items);
            made(env, &v);
            Ok(v)
        }
        ("for", [index, n, acc, body]) => {
            let [name, _, start] = acc.list()? else {
                return Err("not an accumulator".into());
            };
            let mut so_far = eval(d, env, start)?;
            for i in 0..count_of(d, n)? {
                env.count += 1;
                env.name(index.atom()?, Value::Int(i as i128));
                env.name(name.atom()?, so_far);
                let next = eval(d, env, body);
                env.forget();
                env.forget();
                so_far = next?;
            }
            Ok(so_far)
        }
        ("call", [name, args @ ..]) => {
            let f = d.functions.get(name.atom()?).ok_or("no such function")?;
            let mut vars = Vec::new();
            for (arg, (param, _)) in args.iter().zip(&f.params) {
                // A name as an argument: the function reads the same value, with no copy.
                let named = match arg {
                    Sexp::Atom(word) => env.vars.iter().rev().find(|n| n.name == *word),
                    Sexp::List(_) => None,
                };
                vars.push(match named {
                    Some(named) => (param, named.value.clone(), named.size),
                    None => {
                        let v = eval(d, env, arg)?;
                        let size = value_size(&v);
                        (param, Rc::new(v), size)
                    }
                });
            }
            env.count += 1 + f.params.len() as u128;
            // A function sees its own values only: no cell, no value of its caller.
            let mut inner = Env {
                count: env.count,
                ..Env::default()
            };
            for (name, value, size) in vars {
                inner.share(name, value, size);
            }
            let out = eval(d, &mut inner, &f.body);
            env.count = inner.count;
            env.peak = env.peak.max(env.live + inner.peak);
            out
        }
        ("cell" | "old", [..]) => {
            let (old, key) = cell_key(head, rest, env.block.as_deref(), true, true)?;
            env.count += 1;
            let cells = if old { &env.old } else { &env.cells };
            cells
                .get(&key)
                .cloned()
                .ok_or_else(|| format!("there is no cell {e}"))
        }
        _ => Err(format!("{e} is not an expression")),
    }
}

/// The size of a value: the integers that it holds. Never more than the size of its type.
pub fn value_size(v: &Value) -> u128 {
    match v {
        Value::Int(_) | Value::Bool(_) => 1,
        Value::Rec(fields) => fields.iter().map(|(_, v)| value_size(v)).sum(),
        Value::Variant(_, payload) => 1 + value_size(payload),
        Value::Arr(items) => items.iter().map(value_size).sum(),
    }
}

/// The type at a place in a cell: `c` or `(c selector ...)`. A selector is a field name or `(at index)`.
fn place(d: &Defs, s: &mut Scope, target: &Sexp) -> Res<(Type, u128)> {
    let block = s.block.clone().ok_or("a cell can be set only in a block")?;
    let (name, selectors) = match target {
        Sexp::Atom(name) => (name.as_str(), &[][..]),
        Sexp::List(_) => target.form()?,
    };
    let mut t = s
        .cells
        .as_ref()
        .and_then(|c| c.get(&(block.clone(), name.to_string())))
        .cloned()
        .ok_or_else(|| format!("{name} is not a cell of the block {block}"))?;
    let mut cost = 0;
    for selector in selectors {
        t = match (selector, t) {
            (Sexp::Atom(name), Type::Rec(fields)) => field(&fields, name, target)?.clone(),
            (Sexp::List(_), Type::Arr(n, item)) => {
                let ("at", [index]) = selector.form()? else {
                    return Err(format!("{selector} is not a selector"));
                };
                let (ti, ci) = check(d, s, index)?;
                if !within(&ti, &Type::Int(0, n as i128 - 1)) {
                    return Err(format!("the index {index} can be outside 0 to {}", n - 1));
                }
                cost = add(&[cost, ci])?;
                *item
            }
            _ => return Err(format!("{selector} does not select a part of {target}")),
        };
    }
    Ok((t, cost))
}

fn two_lists(rest: &[Sexp]) -> Res<(&[Sexp], &[Sexp])> {
    match rest {
        [a, b] => Ok((a.list()?, b.list()?)),
        _ => Err("expected two lists of statements".into()),
    }
}

/// The bound of the count of a list of statements. An error refuses the program.
pub fn check_stmts(d: &Defs, s: &mut Scope, stmts: &[Sexp]) -> Res<u128> {
    let depth = s.vars.len();
    let mut cost = 0u128;
    for stmt in stmts {
        let (head, rest) = stmt.form()?;
        let c = match (head, rest) {
            ("let", [name, value]) => {
                let (t, c) = check(d, s, value)?;
                s.vars.push((name.atom()?.to_string(), t));
                add(&[1, c])?
            }
            ("set", [target, value]) => {
                let (want, ci) = place(d, s, target)?;
                let (t, c) = check(d, s, value)?;
                if !within(&t, &want) {
                    return Err(format!(
                        "the value of {stmt} can be outside the type of its cell"
                    ));
                }
                add(&[1, ci, c, size(&want)?])?
            }
            ("if", [c, branches @ ..]) => {
                let (tc, cc) = check(d, s, c)?;
                if tc != Type::Bool {
                    return Err(format!("{c} is not a truth value"));
                }
                let (then, other) = two_lists(branches)?;
                add(&[
                    1,
                    cc,
                    check_stmts(d, s, then)?.max(check_stmts(d, s, other)?),
                ])?
            }
            ("in", [name, a, lo, hi, branches @ ..]) => {
                let (lo, hi) = (number(d, lo)?, number(d, hi)?);
                let (ta, ca) = check(d, s, a)?;
                int(&ta, a)?;
                if lo > hi {
                    return Err(format!("the range {lo} to {hi} is empty"));
                }
                let (then, other) = two_lists(branches)?;
                s.vars.push((name.atom()?.to_string(), Type::Int(lo, hi)));
                let c1 = check_stmts(d, s, then);
                s.vars.pop();
                add(&[1, ca, c1?.max(check_stmts(d, s, other)?)])?
            }
            ("match", [of, arms @ ..]) => {
                let (t, c) = check(d, s, of)?;
                let Type::Variant(tags) = &t else {
                    return Err(format!("{of} is not a variant"));
                };
                let (mut most, mut seen): (u128, Vec<&str>) = (0, Vec::new());
                for arm in arms {
                    let [name, var, body @ ..] = arm.list()? else {
                        return Err(format!("expected (tag name statements), found {arm}"));
                    };
                    let tag = field(tags, name.atom()?, of)?;
                    if seen.contains(&name.atom()?) {
                        return Err(format!("the tag {name} is there twice"));
                    }
                    seen.push(name.atom()?);
                    s.vars.push((var.atom()?.to_string(), tag.clone()));
                    let cb = check_stmts(d, s, body);
                    s.vars.pop();
                    most = most.max(cb?);
                }
                if seen.len() != tags.len() {
                    return Err(format!("{stmt} does not name each tag"));
                }
                add(&[1, c, most])?
            }
            ("for", [index, n, body @ ..]) => {
                let n = count_of(d, n)?;
                s.vars
                    .push((index.atom()?.to_string(), Type::Int(0, n as i128 - 1)));
                let cb = check_stmts(d, s, body);
                s.vars.pop();
                fit(add(&[1, cb?])?.checked_mul(n as u128))?
            }
            ("count", [target, value]) => {
                let (name, index) = count_place(target)?;
                let (places, ci) = match index {
                    None => (1, 0),
                    Some(index) => match check(d, s, index)? {
                        (Type::Int(lo, hi), c) if lo >= 0 && hi <= i128::from(u64::MAX) => {
                            (hi as u128 + 1, c)
                        }
                        _ => {
                            return Err(format!(
                                "the index of {stmt} is not a whole number from 0"
                            ));
                        }
                    },
                };
                let c = match check(d, s, value)? {
                    (Type::Int(lo, hi), c) if lo >= 0 && hi <= u64::MAX as i128 => c,
                    _ => {
                        return Err(format!(
                            "the number of {stmt} is not a whole number from 0 to 2^64 - 1"
                        ));
                    }
                };
                let most = s
                    .counts
                    .entry((name.to_string(), index.is_some()))
                    .or_default();
                *most = (*most).max(places);
                add(&[1, ci, c])?
            }
            ("refuse", [word]) if s.refuse => {
                word.atom()?;
                1
            }
            ("refuse", _) => {
                return Err(format!(
                    "{stmt}: `refuse` has one word, and it is only in an `on` part"
                ));
            }
            _ => return Err(format!("{stmt} is not a statement")),
        };
        cost = add(&[cost, c])?;
    }
    s.vars.truncate(depth);
    Ok(cost)
}

/// Runs a list of statements that `check_stmts` accepted, in the written order.
pub fn exec(d: &Defs, env: &mut Env, stmts: &[Sexp]) -> Res<()> {
    let depth = env.vars.len();
    for stmt in stmts {
        // After a `refuse` no statement runs: the machine puts the cells back.
        if env.refused.is_some() {
            break;
        }
        let (head, rest) = stmt.form()?;
        match (head, rest) {
            ("refuse", [word]) => {
                env.count += 1;
                env.refused = Some(word.atom()?.to_string());
            }
            ("let", [name, value]) => {
                let v = eval(d, env, value)?;
                env.count += 1;
                env.name(name.atom()?, v);
            }
            ("count", [target, value]) => {
                // First the index, then the number. No cell changes.
                let (name, index) = count_place(target)?;
                let place = match index {
                    None => None,
                    Some(index) => Some(whole(&eval(d, env, index)?)? as u64),
                };
                let n = whole(&eval(d, env, value)?)? as u64;
                env.count += 1;
                env.undo += 1;
                env.counted.push((name.to_string(), place, n));
            }
            ("set", [target, value]) => {
                // First each index from left to right, then the value, then the write.
                let (name, selectors) = match target {
                    Sexp::Atom(name) => (name.as_str(), &[][..]),
                    Sexp::List(_) => target.form()?,
                };
                let mut path = Vec::new();
                for selector in selectors {
                    path.push(match selector {
                        Sexp::Atom(name) => Err(name.clone()),
                        Sexp::List(_) => Ok(whole(&eval(d, env, &selector.list()?[1])?)?),
                    });
                }
                let v = eval(d, env, value)?;
                env.count += 1 + value_size(&v);
                let key = (env.block.clone().ok_or("no block")?, name.to_string());
                let mut slot = env.cells.get_mut(&key).ok_or("no such cell")?;
                for step in path {
                    slot = match (step, slot) {
                        (Err(name), Value::Rec(fields)) => fields
                            .iter_mut()
                            .find(|(n, _)| *n == name)
                            .map(|(_, v)| v)
                            .ok_or("no such field")?,
                        (Ok(i), Value::Arr(items)) => {
                            let i = index_of(&Value::Int(i), items.len())?;
                            &mut items[i]
                        }
                        _ => return Err("not a place".into()),
                    };
                }
                env.undo += 1 + value_size(slot);
                *slot = v;
            }
            ("if", [c, branches @ ..]) => {
                let c = truth(&eval(d, env, c)?)?;
                env.count += 1;
                let (then, other) = two_lists(branches)?;
                exec(d, env, if c { then } else { other })?;
            }
            ("in", [name, a, lo, hi, branches @ ..]) => {
                let x = whole(&eval(d, env, a)?)?;
                env.count += 1;
                let (then, other) = two_lists(branches)?;
                if number(d, lo)? <= x && x <= number(d, hi)? {
                    env.name(name.atom()?, Value::Int(x));
                    let out = exec(d, env, then);
                    env.forget();
                    out?;
                } else {
                    exec(d, env, other)?;
                }
            }
            ("match", [of, arms @ ..]) => {
                let Value::Variant(tag, payload) = eval(d, env, of)? else {
                    return Err("not a variant".into());
                };
                env.count += 1;
                for arm in arms {
                    let [name, var, body @ ..] = arm.list()? else {
                        return Err("not an arm".into());
                    };
                    if name.atom()? == tag {
                        env.name(var.atom()?, (*payload).clone());
                        let out = exec(d, env, body);
                        env.forget();
                        out?;
                    }
                }
            }
            ("for", [index, n, body @ ..]) => {
                for i in 0..count_of(d, n)? {
                    env.count += 1;
                    env.name(index.atom()?, Value::Int(i as i128));
                    let out = exec(d, env, body);
                    env.forget();
                    out?;
                    if env.refused.is_some() {
                        break;
                    }
                }
            }
            _ => return Err(format!("{stmt} is not a statement")),
        }
    }
    env.forget_to(depth);
    Ok(())
}
