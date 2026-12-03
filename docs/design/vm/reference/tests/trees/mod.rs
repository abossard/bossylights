//! Generated trees of a look for `tests/tree.rs` and `tests/old_engine_wake.rs`: the
//! generator, and the parts of a tree as values of the engine program.
#![allow(dead_code, reason = "each of the two tests uses a part of this")]

use engine_core as old;
use vm_reference::kernel::Value;

pub struct Gen(pub u64);
impl Gen {
    #[allow(
        clippy::should_implement_trait,
        reason = "a draw of the generator, as in each test of the reference"
    )]
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    pub fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
    pub fn coin(&mut self) -> bool {
        self.below(2) == 0
    }
    pub fn byte(&mut self) -> u8 {
        match self.below(6) {
            0 => 0,
            1 => 255,
            2 => 1,
            _ => self.below(256) as u8,
        }
    }
    pub fn of<T: Copy>(&mut self, choices: &[T]) -> T {
        choices[self.below(choices.len() as u64) as usize]
    }
}

pub fn int(n: impl Into<i128>) -> Value {
    Value::Int(n.into())
}
pub fn rec(fields: &[(&str, Value)]) -> Value {
    Value::Rec(
        fields
            .iter()
            .map(|(n, v)| (n.to_string(), v.clone()))
            .collect(),
    )
}
pub fn tagged(tag: &str, value: Value) -> Value {
    Value::Variant(tag.into(), Box::new(value))
}
pub fn none(tag: &str) -> Value {
    tagged(tag, rec(&[]))
}

pub fn usage(g: &mut Gen) -> old::Use {
    old::Use {
        speed: g.of(&[
            old::Speed::Half,
            old::Speed::Normal,
            old::Speed::Normal,
            old::Speed::Double,
        ]),
        repeat: g.of(&[old::Repeat::Once, old::Repeat::Loop, old::Repeat::Loop]),
        spread: old::Percent::new(g.of(&[0, 0, 0, 1, 33, 50, 100])).unwrap(),
    }
}

/// The width of an item in Q32 beats: a musical one, an odd one, none, 1, or the longest.
pub fn width(g: &mut Gen) -> u64 {
    match g.below(20) {
        0 => 0,
        1 => 1,
        2 => 1 << 44,
        3..=7 => g.below(1 << 33),
        _ => g.of(&[1 << 28, 1 << 30, 1 << 31, 1 << 32, 3 << 30, 1 << 34]),
    }
}

/// The nodes of a tree and the items of its sequences. A child is each node, so the tree
/// can have a loop: it ends at 8 nodes deep on both sides. The ends of a sequence go up.
pub fn nodes(
    g: &mut Gen,
    count_nodes: usize,
    count_items: usize,
) -> (Vec<old::Node>, Vec<old::Item>) {
    let plain = old::Item {
        child: 0,
        end: 0,
        settings: old::Use::default(),
        transition: 0,
    };
    let (mut nodes, mut items) = (Vec::new(), Vec::new());
    for _ in 0..count_nodes {
        nodes.push(match g.below(10) {
            0..=3 => old::Node::Step,
            4..=5 => old::Node::Wave {
                period: g.of(&[0, 1, 1, 1, 2, 4, 255]),
                swatches: g.of(&[0, 1, 2, 2, 3, 4, 255]),
            },
            _ => {
                let first = items.len();
                let count = (g.of(&[0, 1, 2, 2, 3, 3, 3, 4]) as usize).min(count_items - first);
                let mut end = 0;
                for _ in 0..count {
                    let child = g.below(count_nodes as u64) as usize;
                    // Each second item of a child that is made already has a whole
                    // number of passes of that child: its end is on an end of the child.
                    let pass = match nodes.get(child) {
                        Some(old::Node::Sequence { measure, .. })
                            if (1..=1 << 40).contains(measure) =>
                        {
                            Some(*measure)
                        }
                        Some(old::Node::Wave { period, .. }) if *period > 0 => {
                            Some(u64::from(*period) << 32)
                        }
                        _ => None,
                    };
                    end += match pass {
                        Some(pass) if g.below(2) == 0 => pass * g.of(&[1, 1, 2, 3]),
                        _ => width(g),
                    };
                    items.push(old::Item {
                        child,
                        end,
                        settings: usage(g),
                        transition: g.of(&[0, 0, 1, 25, 50, 100, 100]),
                    });
                }
                let measure = match g.below(12) {
                    0 => 0,
                    1 => end + width(g), // a pass with nothing at its end
                    2 => end / 2,        // a pass that ends before its last item
                    _ => end,
                };
                // Each fortieth sequence names items that the tree does not have.
                let (first, count) = if g.below(40) == 0 {
                    (count_items - 1, 3)
                } else {
                    (first, count)
                };
                old::Node::Sequence {
                    first,
                    count,
                    measure,
                }
            }
        });
    }
    items.resize(count_items, plain);
    (nodes, items)
}

/// The nodes and the items of a tree that the ports take (`tree-valid`), as the compiler of
/// today makes them: a child is a node before its sequence, a sequence has 1 or more items,
/// each item is longer than 0, and the measure is the last end. The last node is a
/// sequence when the tree has room for one.
pub fn valid_nodes(
    g: &mut Gen,
    count_nodes: usize,
    count_items: usize,
) -> (Vec<old::Node>, Vec<old::Item>) {
    let plain = old::Item {
        child: 0,
        end: 0,
        settings: old::Use::default(),
        transition: 0,
    };
    let (mut nodes, mut items): (Vec<old::Node>, Vec<old::Item>) = (Vec::new(), Vec::new());
    for at in 0..count_nodes {
        let room = count_items - items.len();
        let kind = match (at, room) {
            (0, _) | (_, 0) => g.below(6),
            _ if at + 1 == count_nodes => 9,
            _ => g.below(10),
        };
        nodes.push(match kind {
            0..=3 => old::Node::Step,
            4..=5 => old::Node::Wave {
                period: g.of(&[1, 1, 1, 2, 4, 255]),
                swatches: g.of(&[1, 2, 2, 3, 4, 255]),
            },
            _ => {
                let first = items.len();
                let count = (g.of(&[1, 2, 2, 3, 3, 3, 4]) as usize).min(room);
                let mut end = 0;
                for _ in 0..count {
                    let child = g.below(at as u64) as usize;
                    let pass = match nodes[child] {
                        old::Node::Sequence { measure, .. } if measure <= 1 << 40 => Some(measure),
                        old::Node::Wave { period, .. } => Some(u64::from(period) << 32),
                        _ => None,
                    };
                    let width = match pass {
                        Some(pass) if g.below(2) == 0 => pass * g.of(&[1, 1, 2, 3]),
                        _ => width(g),
                    };
                    end += width.clamp(1, 1 << 44);
                    items.push(old::Item {
                        child,
                        end,
                        settings: usage(g),
                        transition: g.of(&[0, 0, 1, 25, 50, 100, 100]),
                    });
                }
                old::Node::Sequence {
                    first,
                    count,
                    measure: end,
                }
            }
        });
    }
    items.resize(count_items, plain);
    (nodes, items)
}

/// A place that the ports take (`target-valid`): the index below the count. A step has at
/// most 32,767 places. A wave has the columns of its layout: up to 65,535.
pub fn valid_place(g: &mut Gen, node: &old::Node) -> (u16, u16) {
    let count: u16 = match node {
        old::Node::Step => g.of(&[1, 1, 2, 3, 3, 5, 12, 100, 32_767]),
        _ => g.of(&[1, 1, 2, 3, 3, 5, 12, 100, 32_767, 32_768, 65_535]),
    };
    let index = match g.below(5) {
        0 => 0,
        _ => g.below(u64::from(count)) as u16,
    };
    (index, count)
}

/// For each place of a row of `size` fields: a node that the root reaches can give it a
/// word. The desk names a field only for such a place (round 5, B04).
pub fn used(
    nodes: &[old::Node],
    items: &[old::Item],
    root: usize,
    words: &[Option<u16>],
    bindings: &[Option<(u16, u16, u32)>],
    size: usize,
) -> Vec<bool> {
    let mut reached = vec![false; nodes.len()];
    let mut next = vec![root];
    while let Some(node) = next.pop() {
        if std::mem::replace(&mut reached[node], true) {
            continue;
        }
        if let old::Node::Sequence { first, count, .. } = nodes[node] {
            next.extend(items.iter().skip(first).take(count).map(|item| item.child));
        }
    }
    let has = |at: usize| words.get(at).copied().flatten().is_some();
    (0..size)
        .map(|place| {
            (0..nodes.len()).any(|node| {
                let Some((_, _, start)) = bindings[node].filter(|_| reached[node]) else {
                    return false;
                };
                let start = start as usize;
                match nodes[node] {
                    old::Node::Step => has(start + place),
                    old::Node::Wave { swatches, .. } => (0..usize::from(swatches)).any(|s| {
                        let first = start + s * size;
                        first + size <= words.len() && has(first + place)
                    }),
                    old::Node::Sequence { .. } => false,
                }
            })
        })
        .collect()
}

/// A place of an ordered target: (index, count), the index below the count.
pub fn place(g: &mut Gen) -> (u16, u16) {
    let count: u16 = g.of(&[0, 1, 2, 3, 3, 5, 12, 100, 32_767, 32_768, 65_535]);
    let index = match (count, g.below(5)) {
        (0, _) | (_, 0) => 0,
        _ => g.below(u64::from(count)) as u16,
    };
    (index, count)
}

/// The root: a sequence when one of three draws finds one.
pub fn root(g: &mut Gen, nodes: &[old::Node]) -> usize {
    let mut root = g.below(nodes.len() as u64) as usize;
    for _ in 0..2 {
        if !matches!(nodes[root], old::Node::Sequence { .. }) {
            root = g.below(nodes.len() as u64) as usize;
        }
    }
    root
}

/// A word of a tree, or nothing in each eighth place.
pub fn word(g: &mut Gen) -> Option<u16> {
    (g.below(8) != 0).then(|| match g.below(4) {
        0 => 0,
        1 => 65_535,
        _ => g.next() as u16,
    })
}

pub fn use_value(u: old::Use) -> Value {
    rec(&[
        (
            "speed",
            int(match u.speed {
                old::Speed::Half => 0,
                old::Speed::Normal => 1,
                old::Speed::Double => 2,
            }),
        ),
        ("once", Value::Bool(u.repeat == old::Repeat::Once)),
        ("spread", int(u.spread.get())),
    ])
}

/// The tree as a value of the engine program.
pub fn tree_value(
    nodes: &[old::Node],
    items: &[old::Item],
    root: usize,
    words: &[Option<u16>],
) -> Value {
    let nodes = nodes
        .iter()
        .map(|node| match *node {
            old::Node::Step => none("step"),
            old::Node::Wave { period, swatches } => tagged(
                "wave",
                rec(&[("period", int(period)), ("swatches", int(swatches))]),
            ),
            old::Node::Sequence {
                first,
                count,
                measure,
            } => tagged(
                "seq",
                rec(&[
                    ("first", int(first as u64)),
                    ("count", int(count as u64)),
                    ("measure", int(measure)),
                ]),
            ),
        })
        .collect();
    let items = items
        .iter()
        .map(|item| {
            rec(&[
                ("child", int(item.child as u64)),
                ("end", int(item.end)),
                ("use", use_value(item.settings)),
                ("transition", int(item.transition)),
            ])
        })
        .collect();
    let words: Vec<Value> = words
        .iter()
        .map(|word| match word {
            Some(w) => tagged("some", int(*w)),
            None => none("none"),
        })
        .collect();
    // The number of the words of this tree, before the machine adds places with no word.
    let count = words.len();
    rec(&[
        ("nodes", Value::Arr(nodes)),
        ("items", Value::Arr(items)),
        ("root", int(root as u64)),
        ("words", Value::Arr(words)),
        ("count", int(count as u64)),
    ])
}

/// One target as a value: for each node nothing, or (index, count, words). `fields`: the
/// field number of each place of a row, or nothing for a place with no field. The patch
/// says if a field fades.
pub fn target_value(
    bindings: &[Option<(u16, u16, u32)>],
    size: usize,
    fields: &[Option<u64>],
) -> Value {
    let fields = fields
        .iter()
        .map(|field| match field {
            Some(k) => tagged("word", rec(&[("field", int(*k)), ("value", int(0))])),
            None => none("gap"),
        })
        .collect();
    let bindings = bindings
        .iter()
        .map(|b| match b {
            None => none("none"),
            Some((index, count, words)) => tagged(
                "some",
                rec(&[
                    ("index", int(*index)),
                    ("count", int(*count)),
                    ("words", int(*words)),
                ]),
            ),
        })
        .collect();
    rec(&[
        ("bindings", Value::Arr(bindings)),
        ("size", int(size as u64)),
        ("fields", Value::Arr(fields)),
    ])
}

/// The row of one target from the sampler of the engine of today.
pub fn today_row(
    program: &old::Program<'_>,
    bindings: &[Option<(u16, u16, u32)>],
    fades: &[bool],
    size: usize,
    usage: old::Use,
    at: old::Elapsed,
) -> Vec<Option<u16>> {
    let bindings: Vec<old::Binding> = bindings
        .iter()
        .enumerate()
        .filter_map(|(node, b)| {
            b.map(|(index, count, words)| old::Binding {
                node: node as u32,
                index,
                count,
                words,
            })
        })
        .collect();
    let mut out = vec![None; size];
    let mut spare = vec![None; size * old::MAX_DEPTH];
    program.sample(
        old::Sampled {
            bindings: &bindings,
            fades,
        },
        at,
        usage,
        &mut out,
        &mut spare,
    );
    out
}
