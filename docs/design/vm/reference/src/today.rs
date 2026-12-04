//! The text of the engine program of today for one patch: the sizes, `engine/1-time.vm`,
//! the patch, `engine/2-curves.vm`, `engine/3-plays.vm`, the ports, `engine/4-engine.vm`
//! and the result. The desk makes this text from the show. `semantics.md`, part T.

use crate::kernel::{Value, add};
use crate::machine::{Entry, How, Machine, Swap};
use crate::program::Program;
use crate::sexp::{self, Res, Sexp};

/// How many of each thing the program has room for. Today: 32 plays, 992 grabs.
#[derive(Clone, Copy, Debug)]
pub struct Sizes {
    pub plays: usize,
    pub grabs: usize,
    /// The words of one grab: the most fields that one grab of the rig holds.
    pub grab: usize,
    pub connections: usize,
    pub ids: usize,
    pub outputs: usize,
    pub tree: Tree,
}

/// The sizes of the tree of a look (`engine/2-curves.vm`): how many nodes, items, words
/// and targets one look can have, and `size`, the most fields of one target.
#[derive(Clone, Copy, Debug)]
pub struct Tree {
    pub nodes: usize,
    pub items: usize,
    pub words: usize,
    pub targets: usize,
    pub size: usize,
}

impl Tree {
    /// A step, or a sequence of one step, for one target of `size` fields.
    pub const fn one(size: usize) -> Tree {
        Tree {
            nodes: 2,
            items: 1,
            words: size,
            targets: 1,
            size,
        }
    }
}

/// `patch`: the parts of the patch after `(space n)`. One look has `targets` x `size`
/// words of the tree sizes, and one grab has `grab` words: each 1 or more. A word carries
/// the number of its field, so the program text does not depend on the fields of the patch
/// (round 4, B01, B07).
pub fn text(name: &str, sizes: Sizes, space: u32, patch: &str, engine: &str) -> String {
    text_ruled(name, sizes, space, patch, engine, false, 0)
}

/// A look of one target with these words: a step when `measure` is 0, else a sequence of
/// one step with that length in Q32 beats. `speed`: 0 Half, 1 Normal, 2 Double.
pub fn plain_look(tree: Tree, measure: u64, speed: u8, once: bool, mut words: Vec<Value>) -> Value {
    let rec = |parts: &[(&str, Value)]| {
        Value::Rec(
            parts
                .iter()
                .map(|(n, v)| (n.to_string(), v.clone()))
                .collect(),
        )
    };
    let tag = |name: &str, v: Value| Value::Variant(name.into(), Box::new(v));
    let int = |n: u64| Value::Int(n.into());
    let plain = |speed: u8, once: bool| {
        rec(&[
            ("speed", int(speed.into())),
            ("once", Value::Bool(once)),
            ("spread", int(0)),
        ])
    };
    let size = words.len();
    assert!(tree.nodes >= 2 && size <= tree.size && size <= tree.words);
    // An offer gives the field of its place to the target, and its value to the tree.
    let gap = tag("gap", rec(&[]));
    let mut fields = Vec::new();
    for word in &mut words {
        let (field, value) = match word {
            Value::Variant(name, parts) if name == "word" => match &**parts {
                Value::Rec(parts) => (
                    tag(
                        "word",
                        rec(&[("field", parts[0].1.clone()), ("value", int(0))]),
                    ),
                    tag("some", parts[1].1.clone()),
                ),
                _ => panic!("{parts:?} is no word"),
            },
            _ => (gap.clone(), tag("none", rec(&[]))),
        };
        fields.push(field);
        *word = value;
    }
    fields.resize(tree.size, gap.clone());
    let step = tag("step", rec(&[]));
    let mut nodes = vec![step.clone(); tree.nodes];
    if measure > 0 {
        let seq = [
            ("first", int(0)),
            ("count", int(1)),
            ("measure", int(measure)),
        ];
        // A child is a node before its sequence (`tree-valid`).
        nodes[1] = tag("seq", rec(&seq));
    }
    let item = rec(&[
        ("child", int(0)),
        ("end", int(measure)),
        ("use", plain(1, false)),
        ("transition", int(0)),
    ]);
    words.resize(tree.words, tag("none", rec(&[])));
    let first = tag(
        "some",
        rec(&[("index", int(0)), ("count", int(1)), ("words", int(0))]),
    );
    let target = |size: usize, bound: usize, fields: Vec<Value>| {
        let bindings = (0..tree.nodes)
            .map(|node| {
                if node < bound {
                    first.clone()
                } else {
                    tag("none", rec(&[]))
                }
            })
            .collect();
        rec(&[
            ("bindings", Value::Arr(bindings)),
            ("size", int(size as u64)),
            ("fields", Value::Arr(fields)),
        ])
    };
    let mut targets = vec![target(size, 2, fields)];
    targets.resize(tree.targets, target(0, 0, vec![gap; tree.size]));
    rec(&[
        (
            "tree",
            rec(&[
                ("nodes", Value::Arr(nodes)),
                (
                    "items",
                    Value::Arr(if measure == 0 { vec![] } else { vec![item] }),
                ),
                ("root", int(u64::from(measure > 0))),
                ("words", Value::Arr(words)),
                ("count", int(size as u64)),
            ]),
        ),
        ("use", plain(speed, once)),
        ("targets", Value::Arr(targets)),
    ])
}

/// `stay`: the rule for a Show or Autopilot play that ends, Stay or Reveal. `rules`: the
/// count of the rule changes of the desk. Both are constants of the text, as the policy of
/// each field is in the patch: a change of the rules is one swap (round 4, B09).
#[allow(clippy::too_many_arguments)]
pub fn text_ruled(
    name: &str,
    sizes: Sizes,
    space: u32,
    patch: &str,
    engine: &str,
    stay: bool,
    rules: u64,
) -> String {
    let read = |file: &str| std::fs::read_to_string(format!("{engine}/{file}")).unwrap();
    let Sizes {
        plays,
        grabs,
        grab,
        connections,
        ids,
        outputs,
        tree,
    } = sizes;
    let Tree {
        nodes,
        items,
        words: tree_words,
        targets,
        size,
    } = tree;
    let sources = source_rows(plays, grabs);
    format!(
        "(program {name}
  (const plays {plays}) (const grabs {grabs}) (const connections {connections})
  (const tree-nodes {nodes}) (const tree-items {items}) (const tree-words {tree_words}) (const tree-targets {targets}) (const tree-size {size})
  (const grab-fields {grab})
  (const stay {stay}) (const rules {rules}) (const ids {ids}) (const outputs {outputs}) (const channels {space}) (const channel-last (- channels 1)) (const connection-last (- connections 1))
  {time}
  (patch (space {space}) {patch})
  {curves}
  {plays_text}
  (type id (rec (slot (int 0 play-last)) (generation (int 0 4294967295))))
  (port settle (rec)) (port output out-event) (port tap (rec)) (port release-tempo (rec)) (port feed (int 30 300)) (port feeds feeds (when x (call feeds-valid x)))
  (port lock (rec (f (int 0 4)) (t lock)) (when x (match (get x t) (none u true) (some t (call tempo-valid t)))))
  (port beat (rec (f (int 0 4)) (published time) (t tempo) (change bool) (pos opt-pos) (strength opt-strength)) (when x (call tempo-valid (get x t))))
  (port start (rec (slot (int 0 play-last)) (generation (int 0 4294967295)) (number (int 0 65535)) (rank (int 0 2)) (when (int 0 2)) (look look)) (when x (call look-valid (get x look))))
  (port plan (rec (slot (int 0 play-last)) (generation (int 0 4294967295)) (look look)) (when x (call look-valid (get x look))))
  (port keep id) (port release id) (port release-all (rec))
  (port grab grab-one) (port grabs (arr batch grab-item))
  (port set-channel (rec (channel (int 0 channel-last)) (byte (int 0 255))))
  (port release-channel (int 0 channel-last)) (port release-channels (rec))
  (port set-dimmer (rec (slot (int 2 7)) (byte (int 0 255)))) (port release-dimmer (int 2 7))
  (port master (int 0 255)) (port blackout-latch bool)
  (port blackout (rec (connection (int 0 connection-last)) (on bool)))
  (port identify identify-item)
  (observe-rows (arr plays words))
  {engine_text}
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order order) (offers offers)))))
  (fn sounding ((p play) (e moment)) source
    (tag source sounds (rec (rank (get p rank)) (order (get p order))
      (offers (call look-offers (if (get p gone) (get p tap-row) (call look-words (get p look) e)))))))
  (result (rec
    (sources (arr {sources}))
    (raw (build i raw-places
      (in c i 0 channel-last
        (match (call hold-shown (at (cell raw held) c) wake) (none u (tag raw free)) (some h (tag raw held (rec (channel c) (byte (get h byte))))))
        (in d (- i channels) 0 dimmer-last
          (match (call hold-shown (at (cell raw dimmed) d) wake) (none u (tag raw free)) (some h (tag raw dimmed (rec (slot (+ d 2)) (byte (get h byte))))))
          (tag raw free)))))
    (master (cell desk master))
    (blackout (call dark (cell desk latch) (cell desk holders) wake))
    (identify (call identify-shown (cell desk identify) at)))))",
        stay = u8::from(stay),
        time = read("1-time.vm"),
        curves = read("2-curves.vm"),
        plays_text = read("3-plays.vm"),
        engine_text = read("4-engine.vm"),
    )
}

/// The desk's decision before it publishes a press. Grow names the new slot;
/// the prepared swap and the start have the same cutoff. Refused supplies the
/// reason for the desk's delay report. No frame or result of a device is needed.
#[derive(Debug, PartialEq, Eq)]
pub enum DeskPlace {
    Use(usize),
    Grow(usize),
    Refused(&'static str),
}

/// Read the VM's slots for a Show press. To claim a place and publish a press,
/// use `Machine::publish_presses`.
pub fn place_press(slots: &Value, pad: u16, limit: usize) -> DeskPlace {
    choose_slot(slots, (pad, 1), limit, &[])
}

pub(crate) fn slots(cells: &crate::kernel::Cells<Value>) -> Option<&Value> {
    cells.get(&("sources".into(), "slots".into()))
}

fn number(value: &Value, name: &str) -> Option<i128> {
    let Value::Rec(parts) = value else {
        return None;
    };
    match &parts.iter().find(|(key, _)| key == name)?.1 {
        Value::Int(n) => Some(*n),
        _ => None,
    }
}

fn source(value: &Value) -> Option<(u16, u8)> {
    let number_of_look = u16::try_from(number(value, "number")?).ok()?;
    let rank = u8::try_from(number(value, "rank")?)
        .ok()
        .filter(|rank| *rank <= 2)?;
    Some((number_of_look, rank))
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct Claim {
    pub slot: usize,
    pub source: (u16, u8),
    pub generation: u32,
}

impl Claim {
    pub fn of(value: &Value) -> Option<Self> {
        Some(Self {
            slot: usize::try_from(number(value, "slot")?).ok()?,
            source: source(value)?,
            generation: u32::try_from(number(value, "generation")?).ok()?,
        })
    }

    pub fn retarget(value: &mut Value, slot: usize) {
        if let Value::Rec(parts) = value
            && let Some((_, value)) = parts.iter_mut().find(|(key, _)| key == "slot")
        {
            *value = Value::Int(slot as i128);
        }
    }

    pub fn is_for(self, port: &str, value: &Value) -> bool {
        ["release", "keep", "plan"]
            .iter()
            .any(|name| crate::machine::matches(port.as_bytes(), name.as_bytes()))
            && number(value, "slot") == Some(self.slot as i128)
            && number(value, "generation") == Some(self.generation.into())
    }

    pub fn conflicts(self, other: Self) -> bool {
        (self.slot == other.slot) != (self.source == other.source)
    }

    pub fn fits(self, slots: &Value) -> bool {
        let Value::Arr(all) = slots else { return false };
        match all.get(self.slot) {
            Some(Value::Variant(tag, value)) => tag == "none" || source(value) == Some(self.source),
            _ => false,
        }
    }
}

/// A published claim excludes its slot even when the VM has no play there.
pub(crate) fn choose_slot(
    slots: &Value,
    pad: (u16, u8),
    limit: usize,
    claimed: &[Claim],
) -> DeskPlace {
    let Value::Arr(all) = slots else {
        return DeskPlace::Refused("slots");
    };
    if let Some(ticket) = claimed.iter().find(|c| c.source == pad) {
        return if ticket.slot >= limit {
            DeskPlace::Refused("show-play-limit")
        } else if ticket.slot < all.len() {
            DeskPlace::Use(ticket.slot)
        } else {
            DeskPlace::Grow(ticket.slot)
        };
    }
    let mut free = None;
    for (i, s) in all.iter().enumerate().take(limit) {
        if claimed.iter().any(|claim| claim.slot == i) {
            continue;
        }
        let Value::Variant(tag, value) = s else {
            return DeskPlace::Refused("slots");
        };
        if tag == "none" {
            free.get_or_insert(i);
            continue;
        }
        if source(value) == Some(pad) {
            return DeskPlace::Use(i);
        }
    }
    if let Some(i) = free {
        return DeskPlace::Use(i);
    }
    (all.len()..limit)
        .find(|i| !claimed.iter().any(|claim| claim.slot == *i))
        .map_or(DeskPlace::Refused("show-play-limit"), DeskPlace::Grow)
}

/// A press can have one map, or a map for each decision of one pending shrink.
/// Both maps stay prepared until the program queue takes this request.
#[derive(Clone)]
pub struct PressGrowth {
    pub(crate) unchanged: Swap,
    pub(crate) after_shrink: Option<(u64, u64, Swap)>,
    work: u128,
}

impl PressGrowth {
    /// The two bases of one preceding ordinary edit. Publication checks its receipt,
    /// token and both maps. A caller cannot use a third place or rebase the edit.
    pub fn after(receipt: u64, token: u64, unchanged: Swap, installed: Swap) -> Res<Self> {
        if unchanged.token != installed.token {
            return Err("growth".into());
        }
        Ok(Self {
            work: add(&[unchanged.work, installed.work])?,
            unchanged,
            after_shrink: Some((receipt, token, installed)),
        })
    }
    /// The sum of the work memory reserved for the prepared alternatives.
    pub fn work(&self) -> u128 {
        self.work
    }
}

// The compiler spells out one Mixer source per play and per grab. Use the
// same generator for the program and for the desk's capacity-only check.
fn source_rows(plays: usize, grabs: usize) -> String {
    let mut sources = String::new();
    for i in 0..plays {
        sources += &format!(
            "(match (call slot-shown (at (cell sources slots) {i}) wake) (none u (tag source silent)) (some p (match (get p state) (waiting b (tag source silent)) (playing u (call sounding p (call elapsed (cell clock c) (get p start)))) (kept m (call sounding p m)))))\n"
        );
    }
    for i in 0..grabs {
        sources += &format!(
            "(match (call grab-shown (at (cell sources grabs) {i}) wake) (none u (tag source silent)) (some g (tag source sounds (rec (rank 2) (order (get g order)) (offers (call grab-offers (get g words)))))))\n"
        );
    }
    sources
}

const CAPACITIES: [&str; 11] = [
    "plays",
    "grabs",
    "grab-fields",
    "connections",
    "ids",
    "outputs",
    "tree-nodes",
    "tree-items",
    "tree-words",
    "tree-targets",
    "tree-size",
];

// Compare loaded text on the desk, not on the output thread. Erase only the
// program name, literal capacities and the exact source rows they generate.
fn capacity_independent_text(program: &Program) -> Option<Sexp> {
    let Sexp::List(mut text) = sexp::parse(&program.id).ok()?.pop()? else {
        return None;
    };
    *text.get_mut(1)? = Sexp::Atom(String::new());
    for part in &mut text[2..] {
        let Sexp::List(form) = part else { continue };
        if let [head, key, n] = form.as_mut_slice()
            && head.atom().ok() == Some("const")
            && CAPACITIES.contains(&key.atom().ok()?)
        {
            n.atom().ok()?.parse::<usize>().ok()?;
            *n = Sexp::Atom(String::new());
        }
        if let [head, Sexp::List(record)] = form.as_mut_slice()
            && head.atom().ok() == Some("result")
        {
            let fields = record.get_mut(1..)?;
            let field = fields
                .iter_mut()
                .find(|field| field.form().is_ok_and(|(name, _)| name == "sources"))?;
            let Sexp::List(pair) = field else { return None };
            let [_, Sexp::List(array)] = pair.as_mut_slice() else {
                return None;
            };
            let plays = usize::try_from(*program.defs.consts.get("plays")?).ok()?;
            let grabs = usize::try_from(*program.defs.consts.get("grabs")?).ok()?;
            if array.first()?.atom().ok()? != "arr"
                || array.len() - 1 != plays.checked_add(grabs)?
                || !array[1..]
                    .iter()
                    .map(ToString::to_string)
                    .eq(source_rows(plays, grabs).lines())
            {
                return None;
            }
            array.truncate(1);
        }
    }
    Some(Sexp::List(text))
}

pub(crate) fn only_grows(base: &Program, swap: &Swap) -> bool {
    let next = &swap.to;
    let old = &base.patch;
    let new = &next.patch;
    swap.from == base.id
        && old.space == new.space
        && old.channels == new.channels
        && old.fields == new.fields
        && old.numbers == new.numbers
        && old.next == new.next
        && CAPACITIES.iter().all(|name| matches!((base.defs.consts.get(*name), next.defs.consts.get(*name)), (Some(a), Some(b)) if if *name == "plays" { a < b } else { a == b }))
        && neutral_extension(base, swap)
        && capacity_independent_text(base).is_some_and(|text| Some(text) == capacity_independent_text(next))
}

/// Prepare the preserving map on the desk. The only new places are empty play slots.
/// Admission checks the requested number against the actual tickets at publication.
pub fn prepare_growth(
    base: &Program,
    target: Program,
    token: u64,
    store_places: usize,
) -> Res<Swap> {
    let map = target
        .cell_types()
        .keys()
        .map(|(block, cell)| {
            let how = if block == "sources" && cell == "slots" {
                "(convert (build i plays (tag slot none)))"
            } else {
                "keep"
            };
            format!("({block} {cell} {how})")
        })
        .collect::<Vec<_>>()
        .join(" ");
    let swap = crate::machine::prepare(base, target, &sexp::parse(&map)?, token, store_places)?;
    if only_grows(base, &swap) {
        Ok(swap)
    } else {
        Err("growth".into())
    }
}

// `kept` supplies every old part by index. Only the added slots may read
// a conversion result. Require the desk's neutral initializer, not user code.
fn neutral_extension(base: &Program, swap: &Swap) -> bool {
    let old = base.cell_types();
    let wanted = swap.to.cell_types();
    swap.map.len() == wanted.len() && swap.map.iter().all(|(key, how)| {
        if key.0 == "sources" && key.1 == "slots" {
            matches!(how, How::Convert(expr) if expr.to_string() == "(build i plays (tag slot none))")
        } else {
            matches!(how, How::Keep) && old.get(key).zip(wanted.get(key)).is_some_and(|(a,b)| crate::kernel::within(a,b))
        }
    })
}

impl From<Swap> for PressGrowth {
    fn from(swap: Swap) -> Self {
        Self {
            work: swap.work,
            unchanged: swap,
            after_shrink: None,
        }
    }
}

/// Desk rule R8. Publish a swap for less room by itself. Keep subsequent edits
/// as user requests until the matching receipt identifies their base program.
/// The desk owns both texts. The output thread never consults this object.
pub struct LessRoom<'a> {
    receipt: u64,
    token: u64,
    before: &'a Program,
    smaller: Program,
}

impl<'a> LessRoom<'a> {
    pub fn publish(
        machine: &mut Machine,
        stamp: i128,
        confirmed: &'a Program,
        swap: Swap,
    ) -> Option<Self> {
        if swap.from != confirmed.id {
            return None;
        }
        let token = swap.token;
        let smaller = swap.to.clone();
        let receipt = machine.publish_alone(stamp, swap)?;
        Some(Self {
            receipt,
            token,
            before: confirmed,
            smaller,
        })
    }

    /// An edit needs a confirmed program. If growth already made the frame,
    /// the desk uses that program and receipt instead of either pre-growth base.
    pub fn edit_base(&self, reports: &[(u64, u64, &str)]) -> Option<&Program> {
        if reports
            .iter()
            .any(|(receipt, _, result)| *receipt > self.receipt && *result == "runs")
        {
            return None;
        }
        let report = reports
            .iter()
            .find(|(r, t, _)| (*r, *t) == (self.receipt, self.token))?;
        match report.2 {
            "runs" => Some(&self.smaller),
            "refused" => Some(self.before),
            _ => None,
        }
    }

    /// Prepare the press against each possible base of this exact shrink.
    pub fn growth(&self, unchanged: Swap, smaller: Swap) -> Res<PressGrowth> {
        if !only_grows(self.before, &unchanged)
            || !only_grows(&self.smaller, &smaller)
            || unchanged.token != smaller.token
        {
            return Err("from".into());
        }
        PressGrowth::after(self.receipt, self.token, unchanged, smaller)
    }
}

// All real outputs share 64 places but each producer orders its own records.
// A malformed or generic report cannot create a new output ordering lane.
pub(crate) fn producer(entry: &Entry, outputs: i128) -> Option<i128> {
    let entry = if let Entry::Told { entry, .. } = entry {
        entry.as_ref()
    } else {
        entry
    };
    let Entry::Item {
        port,
        value: Value::Variant(tag, data),
        owes: None,
        ..
    } = entry
    else {
        return None;
    };
    if port != "output" {
        return None;
    }
    let output = match (tag.as_str(), data.as_ref()) {
        ("removed", Value::Int(output)) => *output,
        ("attached" | "outcome" | "silent", Value::Rec(fields)) => {
            fields.iter().find_map(|(name, value)| match value {
                Value::Int(output) if name == "output" => Some(*output),
                _ => None,
            })?
        }
        _ => return None,
    };
    (0..outputs).contains(&output).then_some(output)
}

pub(crate) fn output_places(p: &Program) -> i128 {
    p.defs.consts.get("outputs").copied().unwrap_or(0)
}

pub(crate) fn link_change(report: &Entry) -> Option<bool> {
    let Entry::Item {
        port,
        value: Value::Variant(tag, _),
        ..
    } = report
    else {
        return None;
    };
    if port != "output" {
        return None;
    }
    match tag.as_str() {
        "attached" => Some(true),
        "removed" => Some(false),
        _ => None,
    }
}

pub(crate) fn shrinks(base: &Program, to: &Program) -> bool {
    CAPACITIES.iter().any(
        |k| matches!((base.defs.consts.get(*k),to.defs.consts.get(*k)),(Some(a),Some(b)) if b<a),
    )
}
