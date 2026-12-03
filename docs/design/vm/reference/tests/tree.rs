//! The tree of a look (`../engine/2-curves.vm`, `tree-row`, `tree-finished`) against the
//! sampler of the engine of today (`crates/engine-core/src/evaluate.rs`, `Program::sample`,
//! `Program::finished`): generated trees with sequences, waves, steps, loops in the tree,
//! spreads, speeds, transitions and words past the end, at times on and beside each edge.
//! Evidence for #519, Phase 1, part 2B.

use engine_core as old;
use std::time::Duration;
use vm_reference::kernel::{Defs, Env, Value, eval, fits, padded};
use vm_reference::today::{Sizes, Tree, text};
use vm_reference::{program, sexp};

mod trees;
use trees::{Gen, int, rec, tagged, usage, use_value};

const NODES: usize = 6;
const ITEMS: usize = 10;
const WORDS: usize = 40;
const SIZE: usize = 3;
const FIELDS: usize = 8;
/// The fields 0 to 4 fade. The fields from this number jump: one for each place of a row.
const JUMPS: usize = 5;

fn defs() -> Defs {
    let sizes = Sizes {
        plays: 1,
        grabs: 1,
        grab: 1,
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
        let policy = if k < JUMPS { "fades" } else { "jumps" };
        patch += &format!("(channel {k} 0 0) (field {k} byte {k} {policy} latest (follows)) ");
    }
    let engine = std::env::var("ENGINE").unwrap_or("../engine".into());
    let text = text("a", sizes, FIELDS as u32, &patch, &engine);
    program::load(&sexp::parse(&text).unwrap()[0]).unwrap().defs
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

fn case(g: &mut Gen) -> Case {
    let (nodes, items) = trees::nodes(g, NODES, ITEMS);
    let bindings = (0..NODES)
        .map(|node| {
            (g.below(16) != 0).then(|| {
                let (mut index, mut count) = trees::place(g);
                // A step has at most 32,767 places (`target-valid`). A wave and a
                // sequence have each count of 16 bits (round 5, B01).
                if matches!(nodes[node], old::Node::Step) && count > 32_767 {
                    (index, count) = (index % 32_767, 32_767);
                }
                let words = match g.below(6) {
                    0 => (WORDS - g.below(8) as usize) as u32, // near and at the end
                    _ => g.below(WORDS as u64 - 8) as u32,
                };
                (index, count, words)
            })
        })
        .collect();
    let root = trees::root(g, &nodes);
    Case {
        nodes,
        items,
        root,
        // A look has its own number of words: in one of two cases less than the room.
        words: (0..WORDS - g.of(&[0, 0, 7, 19]))
            .map(|_| trees::word(g))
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

/// The tree and the target as values of the engine program. Place k of a row is field k
/// when the place fades, and the field JUMPS + k when it does not: the patch has the policy.
fn values(case: &Case) -> (Value, Value) {
    let fields: Vec<Option<u64>> = (0..SIZE)
        .map(|k| Some((if case.fades[k] { k } else { JUMPS + k }) as u64))
        .collect();
    (
        trees::tree_value(&case.nodes, &case.items, case.root, &case.words),
        trees::target_value(&case.bindings, case.size, &fields),
    )
}

/// The engine of today on the case: its row, and whether a play of it ended.
fn today(case: &Case, at: old::Elapsed) -> (Vec<Option<u16>>, bool) {
    let program = old::Program {
        nodes: &case.nodes,
        items: &case.items,
        root: case.root,
        words: &case.words,
    };
    (
        trees::today_row(
            &program,
            &case.bindings,
            &case.fades,
            case.size,
            case.usage,
            at,
        ),
        program.finished(at, case.usage),
    )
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
            Value::Variant(tag, _) if tag == "none" => None,
            Value::Variant(_, word) => {
                let Value::Int(value) = **word else { panic!() };
                Some(value as u16)
            }
            _ => panic!("{o:?} is no word"),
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
    /// The most operations of one case, the sum of all, and the most work memory.
    most: u128,
    counts: u128,
    peak: u128,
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
    // A tree with fewer words than the room: the machine gives each last place no word
    // (part V), and `count` has the number of the tree.
    let tree = padded(&tree, &types("tree"));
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
    seen.counts += env.count;
    seen.peak = seen.peak.max(env.peak);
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
    let bound = |name: &str| d.functions[name].bound;
    println!(
        "{seen:?}, the bounds: look-valid {}, enter {}, visit-1 {}, visit-2 {}, tree-row {}",
        bound("look-valid"),
        bound("enter"),
        bound("visit-1"),
        bound("visit-2"),
        bound("tree-row")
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

/// A place of a row of a target is a field, as today. The target names the field of each
/// place (`semantics.md`, S6), and the words of the tree name no field: two targets can
/// read the same words, each for its own fields. A place with no field gives no offer.
#[test]
fn a_place_of_a_target_is_a_field() {
    let d = defs();
    let item = |child, end, transition| old::Item {
        child,
        end,
        settings: old::Use::default(),
        transition,
    };
    let mut items = vec![item(1, BEAT, 0), item(2, 2 * BEAT, 100)];
    items.resize(ITEMS, item(0, 0, 0));
    let mut words = vec![None; WORDS];
    (words[0], words[1], words[2]) = (Some(0), Some(10), Some(20));
    (words[3], words[4], words[5]) = (Some(1_000), None, Some(520));
    let mut nodes = vec![old::Node::Step; NODES];
    nodes[0] = old::Node::Sequence {
        first: 0,
        count: 2,
        measure: 2 * BEAT,
    };
    let mut bindings = vec![None; NODES];
    (bindings[0], bindings[1], bindings[2]) = (Some((0, 1, 0)), Some((0, 1, 0)), Some((0, 1, 3)));
    let tree = trees::tree_value(&nodes, &items, 0, &words);
    let word = |field: u64, value: u64| {
        tagged("word", rec(&[("field", int(field)), ("value", int(value))]))
    };
    let gap = || tagged("gap", rec(&[]));
    // (the fields of the places, the time in quarter beats, the offers)
    let table = [
        (
            [Some(0), Some(1), Some(2)],
            2,
            [word(0, 0), word(1, 10), word(2, 20)],
        ),
        // The same words for another target: the fields 4, 3 and nothing.
        (
            [Some(4), Some(3), None],
            2,
            [word(4, 0), word(3, 10), gap()],
        ),
        // Half of the fade to the second step, which has no word at place 1.
        (
            [Some(4), Some(3), Some(2)],
            6,
            [word(4, 500), gap(), word(2, 270)],
        ),
    ];
    for (fields, quarters, want) in table {
        let mut env = Env::default();
        env.name("l", tree.clone());
        env.name("t", trees::target_value(&bindings, 3, &fields));
        env.name("u", use_value(old::Use::default()));
        env.name("e", whole(quarters * (BEAT / 4)).1);
        let call = sexp::parse("(call row-offers t (call tree-row l t u e))")
            .unwrap()
            .remove(0);
        assert_eq!(
            eval(&d, &mut env, &call).unwrap(),
            Value::Arr(want.to_vec()),
            "{fields:?} at {quarters} quarters"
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

/// Round 5, B11: a wave of one beat that plays once, in an item of two beats. At its end it
/// holds its first swatch, on a field that jumps and on a field that fades, as today: the
/// left limit of the end selects the same two swatches as the end itself.
#[test]
fn a_wave_that_played_once_holds_its_first_swatch() {
    let d = defs();
    let once = old::Use {
        repeat: old::Repeat::Once,
        ..old::Use::default()
    };
    let mut items = vec![
        old::Item {
            child: 1,
            end: 2 * BEAT,
            settings: once,
            transition: 0,
        };
        ITEMS
    ];
    items.truncate(ITEMS);
    let mut nodes = vec![old::Node::Step; NODES];
    nodes[0] = old::Node::Sequence {
        first: 0,
        count: 1,
        measure: 2 * BEAT,
    };
    nodes[1] = old::Node::Wave {
        period: 1,
        swatches: 2,
    };
    let mut words = vec![None; WORDS];
    (words[0], words[1]) = (Some(0), Some(65_535));
    let mut bindings = vec![None; NODES];
    (bindings[0], bindings[1]) = (Some((0, 1, 2)), Some((0, 1, 0)));
    // (does the field fade, the count of the time, the word)
    let table = [
        (false, BEAT / 2 - 1, 0),
        (false, BEAT / 2, 65_535),
        (false, BEAT - 1, 65_535),
        (false, BEAT, 0),
        (false, BEAT + BEAT / 2, 0),
        (true, BEAT / 2, 65_535),
        (true, BEAT - 1, 0),
        (true, BEAT, 0),
    ];
    for (fades, count, want) in table {
        let case = Case {
            nodes: nodes.clone(),
            items: items.clone(),
            root: 0,
            words: words.clone(),
            bindings: bindings.clone(),
            size: 1,
            fades: vec![fades; SIZE],
            usage: old::Use::default(),
        };
        let (at, e) = whole(count);
        assert_eq!(today(&case, at).0, [Some(want)], "today: {fades} {count}");
        let (tree, target) = values(&case);
        let mut env = Env::default();
        env.name("l", tree);
        env.name("t", target);
        env.name("u", use_value(case.usage));
        env.name("e", e);
        let call = sexp::parse("(call tree-row l t u e)").unwrap().remove(0);
        let got = row(&eval(&d, &mut env, &call).unwrap(), 1);
        assert_eq!(got, [Some(want)], "{fades} {count}");
    }
}
