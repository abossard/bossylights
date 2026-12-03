//! The tree of a look (`../engine/2-curves.vm`, `tree-row`, `tree-finished`) against the
//! sampler of the engine of today (`crates/engine-core/src/evaluate.rs`, `Program::sample`,
//! `Program::finished`): generated trees with sequences, waves, steps, loops in the tree,
//! spreads, speeds, transitions and words past the end, at times on and beside each edge.
//! Evidence for #519, Phase 1, part 2B.

use engine_core as old;
use std::time::Duration;
use vm_reference::kernel::{Defs, Env, Value, eval, fits};
use vm_reference::today::{Sizes, Tree, text};
use vm_reference::{program, sexp};

const NODES: usize = 6;
const ITEMS: usize = 10;
const WORDS: usize = 40;
const SIZE: usize = 3;
const FIELDS: usize = 5;

fn defs() -> Defs {
    let sizes = Sizes {
        plays: 1,
        grabs: 1,
        connections: 1,
        ids: 1,
        outputs: 1,
        tree: Tree {
            nodes: NODES,
            items: ITEMS,
            words: WORDS,
            targets: 1,
            size: SIZE,
        },
    };
    let mut patch = String::new();
    for k in 0..FIELDS {
        patch += &format!("(channel {k} 0 0) (field {k} byte {k} fades latest (follows)) ");
    }
    let engine = std::env::var("ENGINE").unwrap_or("../engine".into());
    let text = text("a", sizes, FIELDS as u32, &patch, 1, &engine);
    program::load(&sexp::parse(&text).unwrap()[0]).unwrap().defs
}

struct Gen(u64);
impl Gen {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
    fn of<T: Copy>(&mut self, choices: &[T]) -> T {
        choices[self.below(choices.len() as u64) as usize]
    }
}

fn int(n: impl Into<i128>) -> Value {
    Value::Int(n.into())
}
fn rec(fields: &[(&str, Value)]) -> Value {
    Value::Rec(
        fields
            .iter()
            .map(|(n, v)| (n.to_string(), v.clone()))
            .collect(),
    )
}
fn tagged(tag: &str, value: Value) -> Value {
    Value::Variant(tag.into(), Box::new(value))
}
fn none(tag: &str) -> Value {
    tagged(tag, rec(&[]))
}

/// One generated tree with one target, as the engine of today has it.
#[derive(Debug)]
struct Case {
    nodes: Vec<old::Node>,
    items: Vec<old::Item>,
    root: usize,
    words: Vec<Option<u16>>,
    /// For each node: nothing, or (index, count, words).
    bindings: Vec<Option<(u16, u16, u32)>>,
    size: usize,
    fades: Vec<bool>,
    usage: old::Use,
}

fn usage(g: &mut Gen) -> old::Use {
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
fn width(g: &mut Gen) -> u64 {
    match g.below(20) {
        0 => 0,
        1 => 1,
        2 => 1 << 44,
        3..=7 => g.below(1 << 33),
        _ => g.of(&[1 << 28, 1 << 30, 1 << 31, 1 << 32, 3 << 30, 1 << 34]),
    }
}

fn case(g: &mut Gen) -> Case {
    let plain = old::Item {
        child: 0,
        end: 0,
        settings: old::Use::default(),
        transition: 0,
    };
    let (mut nodes, mut items) = (Vec::new(), Vec::new());
    for _ in 0..NODES {
        nodes.push(match g.below(10) {
            0..=3 => old::Node::Step,
            4..=5 => old::Node::Wave {
                period: g.of(&[0, 1, 1, 1, 2, 4, 255]),
                swatches: g.of(&[0, 1, 2, 2, 3, 4, 255]),
            },
            _ => {
                let first = items.len();
                let count = (g.of(&[0, 1, 2, 2, 3, 3, 3, 4]) as usize).min(ITEMS - first);
                let mut end = 0;
                for _ in 0..count {
                    let child = g.below(NODES as u64) as usize;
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
                    (ITEMS - 1, 3)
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
    items.resize(ITEMS, plain);
    let bindings = (0..NODES)
        .map(|_| {
            (g.below(16) != 0).then(|| {
                let count: u16 = g.of(&[0, 1, 2, 3, 3, 5, 12, 100, 32_767]);
                let index = match (count, g.below(5)) {
                    (0, _) | (_, 0) => 0,
                    _ => g.below(u64::from(count)) as u16,
                };
                let words = match g.below(6) {
                    0 => (WORDS - g.below(8) as usize) as u32, // near and at the end
                    _ => g.below(WORDS as u64 - 8) as u32,
                };
                (index, count, words)
            })
        })
        .collect();
    // The root: a sequence when one of three draws finds one.
    let mut root = g.below(NODES as u64) as usize;
    for _ in 0..2 {
        if !matches!(nodes[root], old::Node::Sequence { .. }) {
            root = g.below(NODES as u64) as usize;
        }
    }
    Case {
        nodes,
        items,
        root,
        words: (0..WORDS)
            .map(|_| {
                (g.below(8) != 0).then(|| match g.below(4) {
                    0 => 0,
                    1 => 65_535,
                    _ => g.next() as u16,
                })
            })
            .collect(),
        bindings,
        size: g.of(&[0, 1, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3]),
        fades: (0..SIZE).map(|_| g.below(4) != 0).collect(),
        usage: usage(g),
    }
}

/// The edges of the root in Q32 beats, and the length of one pass.
fn edges(case: &Case) -> (Vec<u64>, u64) {
    match case.nodes[case.root] {
        old::Node::Step => (vec![0], 1 << 32),
        old::Node::Wave { period, swatches } => {
            let measure = u64::from(period) << 32;
            let swatches = u64::from(swatches.max(1));
            (
                (0..=swatches).map(|k| measure / swatches * k).collect(),
                measure.max(1),
            )
        }
        old::Node::Sequence {
            first,
            count,
            measure,
        } => {
            let mut edges = vec![0, measure];
            for item in case.items.iter().skip(first).take(count) {
                edges.push(item.end);
            }
            (edges, measure.max(1))
        }
    }
}

fn use_value(u: old::Use) -> Value {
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

fn offer(at: usize, word: Option<u16>) -> Value {
    match word {
        Some(w) => tagged(
            "word",
            rec(&[("field", int((at % FIELDS) as u64)), ("value", int(w))]),
        ),
        None => none("gap"),
    }
}

/// The tree and the target as values of the engine program.
fn values(case: &Case) -> (Value, Value) {
    let nodes = case
        .nodes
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
    let items = case
        .items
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
    let words = case
        .words
        .iter()
        .enumerate()
        .map(|(at, w)| offer(at, *w))
        .collect();
    let tree = rec(&[
        ("nodes", Value::Arr(nodes)),
        ("items", Value::Arr(items)),
        ("root", int(case.root as u64)),
        ("words", Value::Arr(words)),
    ]);
    let bindings = case
        .bindings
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
    let target = rec(&[
        ("bindings", Value::Arr(bindings)),
        ("size", int(case.size as u64)),
        (
            "fades",
            Value::Arr(case.fades.iter().map(|f| Value::Bool(*f)).collect()),
        ),
    ]);
    (tree, target)
}

/// The engine of today on the case: its row, and whether a play of it ended.
fn today(case: &Case, at: old::Elapsed) -> (Vec<Option<u16>>, bool) {
    let bindings: Vec<old::Binding> = case
        .bindings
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
    let program = old::Program {
        nodes: &case.nodes,
        items: &case.items,
        root: case.root,
        words: &case.words,
    };
    let mut out = vec![None; case.size];
    let mut spare = vec![None; case.size * old::MAX_DEPTH];
    program.sample(
        old::Sampled {
            bindings: &bindings,
            fades: &case.fades,
        },
        at,
        case.usage,
        &mut out,
        &mut spare,
    );
    (out, program.finished(at, case.usage))
}

/// A beat time of today as a value: its parts are not public, so its debug text is read.
fn beat_time(t: old::BeatTime) -> Value {
    let text = format!("{t:?}");
    let numbers: Vec<u64> = text
        .split(|c: char| !c.is_ascii_digit())
        .filter(|s| !s.is_empty())
        .map(|s| s.parse().unwrap())
        .collect();
    let [whole, part, span] = numbers[..] else {
        panic!("{text} is no beat time");
    };
    rec(&[
        ("count", rec(&[("whole", int(whole)), ("part", int(part))])),
        ("span", int(span)),
    ])
}

/// A time since the start of a play from the Clock of today: with a part of a count, and
/// in each second case with a change of the tempo between the start and now.
fn clocked(g: &mut Gen, d: &Defs) -> (old::Elapsed, Value) {
    let mut state = old::State::new(old::Priority::RealTime);
    let mut universes = vec![old::Levels([0; old::ADDRESSES]); usize::from(old::MAX_UNIVERSES)];
    let mut holds = vec![old::ChannelSet::NONE; usize::from(old::MAX_UNIVERSES)];
    let mut grabs = Box::new(old::Grabs::NONE);
    let mut apply = |state: old::State, command| {
        old::update(state, &mut universes, &mut holds, &mut grabs, command)
    };
    let tick = |now: u64| old::EngineCommand::Tick {
        now: Duration::from_nanos(now),
    };
    let feed = |g: &mut Gen| old::EngineCommand::Feed {
        bpm: old::Bpm::new(30 + g.below(271) as u16).unwrap(),
    };
    let mut now = g.below(5_000_000_000);
    state = apply(state, tick(now));
    state = apply(state, feed(g));
    let start = state.beat_now();
    match g.below(4) {
        0 => {
            now += g.below(4_000_000_000);
            state = apply(state, tick(now));
            state = apply(state, feed(g));
        }
        1 => {
            now += g.below(4_000_000_000);
            state = apply(state, tick(now));
            state = apply(state, old::EngineCommand::Tap);
            now += 200_000_000 + g.below(1_700_000_000);
            state = apply(state, tick(now));
            state = apply(state, old::EngineCommand::Tap);
        }
        _ => {}
    }
    now += match g.below(4) {
        0 => g.below(50_000_000),
        1 => g.below(60_000_000_000),
        _ => g.below(4_000_000_000),
    };
    state = apply(state, tick(now));
    let mut env = Env::default();
    env.name("now", beat_time(state.beat_now()));
    env.name("start", beat_time(start));
    let e = eval(
        d,
        &mut env,
        &sexp::parse("(call between now start)").unwrap()[0],
    )
    .unwrap();
    (state.elapsed_since(start), e)
}

/// A time at a whole Q32 count: on an edge of the root, beside it, in a later pass, or at
/// any place of the first three passes.
fn counted(g: &mut Gen, case: &Case) -> (old::Elapsed, Value) {
    let (edges, measure) = edges(case);
    let edge = g.of(&edges);
    let mut count = match g.below(10) {
        0 => edge,
        1 => edge + 1,
        2 => edge.saturating_sub(1),
        3 => edge + measure * g.below(4),
        4 => (edge + measure * g.below(4)).saturating_sub(1),
        5 => edge + g.below(1 << 20),
        _ => g.below(measure.saturating_mul(3).max(2)),
    };
    // The same places at the speed of the root.
    match (case.usage.speed, g.below(2)) {
        (old::Speed::Half, 0) => count = count.saturating_mul(2) + g.below(2),
        (old::Speed::Double, 0) => count /= 2,
        _ => {}
    }
    whole(count)
}

/// The time at a whole Q32 count, for both sides.
fn whole(count: u64) -> (old::Elapsed, Value) {
    let e = rec(&[
        ("count", int(u128::from(count) as i128 * 25_600)),
        ("scale", int(25_600)),
        ("part", int(0)),
        ("divisor", int(1)),
        ("left", Value::Bool(false)),
    ]);
    (old::Elapsed::from(count), e)
}

fn row(v: &Value, size: usize) -> Vec<Option<u16>> {
    let Value::Arr(offers) = v else {
        panic!("{v:?} is no row");
    };
    let words: Vec<Option<u16>> = offers
        .iter()
        .map(|o| match o {
            Value::Variant(tag, _) if tag == "gap" => None,
            Value::Variant(_, word) => {
                let Value::Rec(parts) = &**word else { panic!() };
                let Value::Int(value) = parts[1].1 else {
                    panic!()
                };
                Some(value as u16)
            }
            _ => panic!("{o:?} is no offer"),
        })
        .collect();
    assert!(
        words[size..].iter().all(Option::is_none),
        "a word past the size"
    );
    words[..size].to_vec()
}

/// What a compare saw, so that a test can say that its cases reach each part of the tree.
#[derive(Default, Debug)]
struct Seen {
    words: u64,
    gaps: u64,
    blank: u64,
    finished: u64,
    most: u128,
}

/// The program and the engine of today on one tree at one time: the difference, or nothing.
fn compare(d: &Defs, case: &Case, at: old::Elapsed, e: &Value, seen: &mut Seen) -> Option<String> {
    let types = |name: &str| d.types[name].clone();
    let (sample, finished) = (
        sexp::parse("(call tree-row l t u e)").unwrap().remove(0),
        sexp::parse("(call tree-finished l u e)").unwrap().remove(0),
    );
    let bound = d.functions["tree-row"].bound;
    let (tree, target) = values(case);
    assert!(fits(&tree, &types("tree")), "{case:?}");
    assert!(fits(&target, &types("target")), "{case:?}");
    assert!(fits(e, &types("moment")), "{e:?}");
    let (want, want_end) = today(case, at);
    let mut env = Env::default();
    env.name("l", tree);
    env.name("t", target);
    env.name("u", use_value(case.usage));
    env.name("e", e.clone());
    let out = eval(d, &mut env, &sample).unwrap();
    assert!(fits(&out, &types("row")), "{out:?}");
    assert!(
        env.count <= bound,
        "the count {} is above the bound {bound}",
        env.count
    );
    seen.most = seen.most.max(env.count);
    let got = row(&out, case.size);
    let got_end = eval(d, &mut env, &finished).unwrap() == Value::Bool(true);
    seen.words += got.iter().flatten().count() as u64;
    seen.gaps += got.iter().filter(|w| w.is_none()).count() as u64;
    seen.blank += u64::from(got.iter().all(Option::is_none));
    seen.finished += u64::from(got_end);
    ((&got, got_end) != (&want, want_end)).then(|| {
        format!(
            "the program gives {got:?} (ended: {got_end}), today gives {want:?} (ended: {want_end})\nat {e:?}\n{case:#?}"
        )
    })
}

/// The first difference of `count` trees from `seed`, each at four times, or nothing.
fn differs(d: &Defs, seed: u64, count: usize, seen: &mut Seen) -> Option<String> {
    let mut g = Gen(seed);
    for n in 0..count {
        let case = case(&mut g);
        for _ in 0..4 {
            let (at, e) = if g.below(3) == 0 {
                clocked(&mut g, d)
            } else {
                counted(&mut g, &case)
            };
            if let Some(difference) = compare(d, &case, at, &e, seen) {
                return Some(format!("seed {seed}, tree {n}: {difference}"));
            }
        }
    }
    None
}

#[test]
fn a_tree_gives_the_words_of_the_engine_of_today() {
    let d = defs();
    let cases: usize = std::env::var("CASES").map_or(300, |c| c.parse().unwrap());
    let seeds: u64 = std::env::var("SEEDS").map_or(20, |c| c.parse().unwrap());
    let mut seen = Seen::default();
    for seed in 0..seeds {
        if let Some(difference) = differs(&d, 519_000 + seed, cases, &mut seen) {
            panic!("{difference}");
        }
    }
    println!(
        "{seen:?}, the bound of tree-row is {}",
        d.functions["tree-row"].bound
    );
    assert!(seen.words > 1_000 && seen.gaps > 1_000 && seen.finished > 100);
}

const BEAT: u64 = 1 << 32;

/// A tree for a left limit: the root has two items. The first one shows the sequence of
/// node 1 for `first` beats and a half. The second one shows step `c` and fades in over
/// its whole width, so its first instant shows the left limit of the end of the first one.
/// Node 1 has the steps `a` and `b`, with `ends` in half beats, and `b` fades in over
/// `fade` percent of its item. One pass of node 1 is `pass` half beats.
fn limits(first_halves: u64, ends: [u64; 2], pass: u64, fade: u8) -> Case {
    let half = BEAT / 2;
    let item = |child, end, transition| old::Item {
        child,
        end,
        settings: old::Use {
            repeat: old::Repeat::Loop,
            ..old::Use::default()
        },
        transition,
    };
    let mut items = vec![
        item(1, first_halves * half, 0),
        item(4, first_halves * half + BEAT, 100),
        item(2, ends[0] * half, 0),
        item(3, ends[1] * half, fade),
    ];
    items.resize(ITEMS, item(0, 0, 0));
    let mut words = vec![None; WORDS];
    for (at, word) in [0, 0, 7, 65_535, 65_535, 1, 5, 70, 9]
        .into_iter()
        .enumerate()
    {
        words[at] = Some(word);
    }
    Case {
        nodes: vec![
            old::Node::Sequence {
                first: 0,
                count: 2,
                measure: first_halves * half + BEAT,
            },
            old::Node::Sequence {
                first: 2,
                count: 2,
                measure: pass * half,
            },
            old::Node::Step,
            old::Node::Step,
            old::Node::Step,
            old::Node::Step,
        ],
        items,
        root: 0,
        words,
        bindings: (0..NODES as u32)
            .map(|node| Some((0, 1, node.saturating_sub(2) * 3)))
            .collect(),
        size: 3,
        fades: vec![true, true, false],
        usage: old::Use::default(),
    }
}

/// Two left limits that few generated trees reach, on trees that are made for them, at
/// each sixteenth of a beat and one count before and after it, at each speed of the root.
/// 1. A child that loops ends its item after a whole number of passes: it shows the end
///    of its pass, not the start. On a pass that ends at the end of its last item the two
///    are equal: a left limit at the start of an item shows the item before it. So two
///    trees have a pass that ends after its last item, or in it.
/// 2. A child ends its item in the middle of a fade, on a tie of a rising value: the left
///    limit rounds down.
#[test]
fn a_left_limit_is_the_left_limit_of_today() {
    let d = defs();
    let mut seen = Seen::default();
    let trees = [
        limits(4, [1, 2], 2, 0),
        limits(6, [1, 2], 3, 0),   // a pass with nothing at its end
        limits(6, [2, 4], 3, 100), // a pass that ends in its last item
        limits(3, [2, 4], 4, 100),
        limits(7, [2, 4], 4, 100),
    ];
    for tree in trees {
        for speed in [old::Speed::Half, old::Speed::Normal, old::Speed::Double] {
            for repeat in [old::Repeat::Once, old::Repeat::Loop] {
                let case = Case {
                    usage: old::Use {
                        speed,
                        repeat,
                        spread: old::Percent::LEAST,
                    },
                    ..limits_copy(&tree)
                };
                for sixteenth in 0..=16 * 12 {
                    for beside in [-1i64, 0, 1] {
                        let count = (sixteenth * (BEAT / 16)).saturating_add_signed(beside);
                        let (at, e) = whole(count);
                        if let Some(difference) = compare(&d, &case, at, &e, &mut seen) {
                            panic!("{difference}");
                        }
                    }
                }
            }
        }
    }
    assert!(seen.words > 10_000, "{seen:?}");
}

fn limits_copy(case: &Case) -> Case {
    Case {
        nodes: case.nodes.clone(),
        items: case.items.clone(),
        root: case.root,
        words: case.words.clone(),
        bindings: case.bindings.clone(),
        size: case.size,
        fades: case.fades.clone(),
        usage: case.usage,
    }
}

/// A word of a tree carries the number of its field (`semantics.md`, S6), and the engine
/// of today has no such number: a place is a field there. So this is a rule of the
/// program alone. A value between two words takes the field of the incoming word in a
/// sequence, and of the first of the two swatches in a wave. A compiled look has one field
/// for each place of a target, so the two words have the same field there.
#[test]
fn a_blended_word_carries_the_field_of_the_word_that_claims_it() {
    let d = defs();
    let item = |child, end, transition| old::Item {
        child,
        end,
        settings: old::Use::default(),
        transition,
    };
    let mut items = vec![item(2, BEAT, 0), item(3, 2 * BEAT, 100)];
    items.resize(ITEMS, item(0, 0, 0));
    let mut words = vec![None; WORDS];
    // The word at place k of the tree has the field k: `offer`.
    (words[1], words[2], words[3], words[4]) = (Some(0), Some(1_000), Some(100), Some(200));
    let case = |root| Case {
        nodes: vec![
            old::Node::Sequence {
                first: 0,
                count: 2,
                measure: 2 * BEAT,
            },
            old::Node::Wave {
                period: 1,
                swatches: 2,
            },
            old::Node::Step,
            old::Node::Step,
            old::Node::Step,
            old::Node::Step,
        ],
        items: items.clone(),
        root,
        words: words.clone(),
        bindings: vec![
            Some((0, 1, 0)),
            Some((0, 1, 3)),
            Some((0, 1, 1)),
            Some((0, 1, 2)),
            None,
            None,
        ],
        size: 1,
        fades: vec![true, true, true],
        usage: old::Use::default(),
    };
    // (root, the time in quarter beats, the field, the value)
    let table = [
        (0, 2, 1, 0),   // the first step
        (0, 4, 2, 0),   // the second step comes in: its field, the value of the first
        (0, 6, 2, 500), // half of the fade
        (1, 0, 3, 100), // the first swatch
        (1, 1, 3, 150), // between the first and the second: the field of the first
        (1, 2, 4, 200), // the second swatch
        (1, 3, 4, 150), // between the second and the first: the field of the second
    ];
    for (root, quarters, field, value) in table {
        let case = case(root);
        let (tree, target) = values(&case);
        let mut env = Env::default();
        env.name("l", tree);
        env.name("t", target);
        env.name("u", use_value(case.usage));
        env.name("e", whole(quarters * (BEAT / 4)).1);
        let call = sexp::parse("(at (call tree-row l t u e) 0)")
            .unwrap()
            .remove(0);
        let want = tagged("word", rec(&[("field", int(field)), ("value", int(value))]));
        assert_eq!(
            eval(&d, &mut env, &call).unwrap(),
            want,
            "root {root}, {quarters} quarters"
        );
    }
}

/// The two differences to the engine of today, on trees that the compiler of today does
/// not make. The program shows nothing. Today shows a word.
/// 1. An item that is longer than 2^44 counts (4,096 beats).
/// 2. A place with an index that is not below its count, on a node with a spread.
#[test]
fn a_tree_outside_the_limits_shows_nothing() {
    let d = defs();
    let tree = |end: u64, place: (u16, u16), spread: u8| {
        let mut items = vec![old::Item {
            child: 1,
            end,
            settings: old::Use::default(),
            transition: 0,
        }];
        items.resize(ITEMS, items[0]);
        let mut words = vec![None; WORDS];
        words[0] = Some(77);
        Case {
            nodes: vec![
                old::Node::Sequence {
                    first: 0,
                    count: 1,
                    measure: end,
                },
                old::Node::Step,
                old::Node::Step,
                old::Node::Step,
                old::Node::Step,
                old::Node::Step,
            ],
            items,
            root: 0,
            words,
            bindings: vec![
                Some((place.0, place.1, 0)),
                Some((0, 1, 0)),
                None,
                None,
                None,
                None,
            ],
            size: 1,
            fades: vec![true; SIZE],
            usage: old::Use {
                spread: old::Percent::new(spread).unwrap(),
                ..old::Use::default()
            },
        }
    };
    // (the end of the item, the place, the spread, does the program show the word)
    let table = [
        (1 << 44, (0, 1), 0, true),
        ((1 << 44) + 1, (0, 1), 0, false),
        (BEAT, (2, 3), 50, true),
        (BEAT, (3, 3), 50, false),
        (BEAT, (3, 3), 0, true), // with no spread the place is not read
    ];
    for (end, place, spread, shows) in table {
        let case = tree(end, place, spread);
        let (at, e) = whole(5);
        assert_eq!(
            today(&case, at).0,
            [Some(77)],
            "today: {end} {place:?} {spread}"
        );
        let (tree, target) = values(&case);
        let mut env = Env::default();
        env.name("l", tree);
        env.name("t", target);
        env.name("u", use_value(case.usage));
        env.name("e", e);
        let call = sexp::parse("(call tree-row l t u e)").unwrap().remove(0);
        let got = row(&eval(&d, &mut env, &call).unwrap(), 1);
        assert_eq!(got, [shows.then_some(77)], "{end} {place:?} {spread}");
    }
}
