//! Round 5 of Phase 1 (`../rounds/phase-1-round-5.md`): one test for each break of part 2B
//! that the engine program corrects. Each expected byte is worked by hand on that page.

use engine_core as old;
use vm_reference::kernel::{Defs, Env, Value, eval};
use vm_reference::machine::{Entry, Machine, PROGRAMS, prepare};
use vm_reference::mix::Tag;
use vm_reference::program::Program;
use vm_reference::today::{Sizes, Tree, text};
use vm_reference::{program, sexp};

mod trees;
use trees::{int, rec, tagged};

/// The sizes of a tree in this file: 3 nodes, 2 items, 4 words, 2 targets of 2 fields.
const TREE: Tree = Tree {
    nodes: 3,
    items: 2,
    words: 4,
    targets: 2,
    size: 2,
};
const SIZES: Sizes = Sizes {
    plays: 2,
    grabs: 1,
    grab: 1,
    connections: 1,
    ids: 1,
    outputs: 1,
    tree: TREE,
};
const TWO: &str = "(channel 0 0 0) (channel 1 0 0)";
const FADES: &str = "fades latest (follows)";
const MS: i128 = 1_000_000;
const BEAT: u64 = 1 << 32;

fn engine(name: &str, sizes: Sizes, patch: &str) -> Program {
    let text = text(name, sizes, 2, patch, "../engine");
    program::load(&sexp::parse(&text).unwrap()[0]).unwrap()
}
fn two(policy: &str) -> String {
    format!("{TWO} (field 0 byte 0 {policy}) (field 1 byte 1 {FADES})")
}

/// A look as the engine of today has it, with one target: for each node nothing or
/// (index, count, words), and the field of each place.
struct Look {
    nodes: Vec<old::Node>,
    items: Vec<old::Item>,
    root: usize,
    words: Vec<Option<u16>>,
    bindings: Vec<Option<(u16, u16, u32)>>,
    fields: Vec<Option<u64>>,
    usage: old::Use,
}

fn item(child: usize, end: u64, transition: u8) -> old::Item {
    old::Item {
        child,
        end,
        settings: old::Use::default(),
        transition,
    }
}

/// One step with one word for field 0.
fn step(word: u16) -> Look {
    Look {
        nodes: vec![old::Node::Step],
        items: Vec::new(),
        root: 0,
        words: vec![Some(word)],
        bindings: vec![Some((0, 1, 0))],
        fields: vec![Some(0)],
        usage: old::Use::default(),
    }
}

/// The look as a value of a program with the sizes `tree`: each list gets its last places.
fn value(look: &Look, tree: Tree) -> Value {
    let (mut nodes, mut items) = (look.nodes.clone(), look.items.clone());
    let (mut words, mut bindings) = (look.words.clone(), look.bindings.clone());
    let mut fields = look.fields.clone();
    let size = fields.len();
    nodes.resize(tree.nodes, old::Node::Step);
    items.resize(tree.items, item(0, 0, 0));
    words.resize(tree.words, None);
    bindings.resize(tree.nodes, None);
    fields.resize(tree.size, None);
    let mut targets = vec![trees::target_value(&bindings, size, &fields)];
    let nothing = trees::target_value(&vec![None; tree.nodes], 0, &vec![None; tree.size]);
    targets.resize(tree.targets, nothing);
    rec(&[
        ("tree", trees::tree_value(&nodes, &items, look.root, &words)),
        ("use", trees::use_value(look.usage)),
        ("targets", Value::Arr(targets)),
    ])
}

fn start(slot: u64, generation: u64, look: Value) -> (String, Value) {
    let value = rec(&[
        ("slot", int(slot)),
        ("generation", int(generation)),
        ("number", int(7u64)),
        ("rank", int(1u64)),
        ("when", int(0u64)),
        ("look", look),
    ]);
    ("start".into(), value)
}

fn run(m: &mut Machine, now: i128, items: Vec<(String, Value)>) -> Vec<(u8, Tag)> {
    let entries = items
        .into_iter()
        .map(|(port, value)| Entry::Item {
            stamp: now,
            port,
            value,
            owes: None,
        })
        .collect();
    m.wake(now, vec![(5, entries)]).unwrap()
}
fn refused(m: &Machine, word: &str) -> u64 {
    m.counts.get(word).copied().unwrap_or(0)
}
/// The reason of the last refusal of the last wake.
fn reason(m: &Machine) -> &'static str {
    let last = m.trace.iter().rev().find(|r| !r.why.is_empty());
    last.map_or("", |r| r.why)
}

/// A swap that keeps each cell, but for the cells of `converts`: (block, cell, expression).
fn swap(
    m: &mut Machine,
    now: i128,
    to: Program,
    converts: &[(&str, &str, &str)],
) -> Vec<(u8, Tag)> {
    // The list of the late plays has the type of the slots: it is kept when its values
    // fit the new type, and else it starts empty.
    let map = |late: &str| -> String {
        let entry = |(block, cell): &(String, String)| {
            let found = converts.iter().find(|c| (c.0, c.1) == (block, cell));
            match found {
                Some(c) => format!("({block} {cell} (convert {}))", c.2),
                None if (block.as_str(), cell.as_str()) == ("sources", "late") => {
                    format!("({block} {cell} {late})")
                }
                None => format!("({block} {cell} keep)"),
            }
        };
        to.cell_types().keys().map(entry).collect()
    };
    let empty = "(convert (build i plays (tag slot none)))";
    let ready = |late: &str| {
        let map = sexp::parse(&map(late)).unwrap();
        prepare(&m.program, to.clone(), &map, 1, m.places)
    };
    let swap = ready("keep").or_else(|_| ready(empty)).unwrap();
    let entry = Entry::Swap {
        stamp: now,
        swap: Box::new(swap),
    };
    m.wake(now, vec![(PROGRAMS, vec![entry])]).unwrap()
}

/// B01: the count of a binding has 16 bits. A wave on a layout of 32,768 columns starts.
#[test]
fn b01_a_wave_takes_a_layout_of_32768_columns() {
    for spread in [0, 50] {
        let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
        let look = Look {
            nodes: vec![old::Node::Wave {
                period: 1,
                swatches: 2,
            }],
            words: vec![Some(65_535), Some(0)],
            bindings: vec![Some((1, 32_768, 0))],
            usage: old::Use {
                spread: old::Percent::new(spread).unwrap(),
                ..old::Use::default()
            },
            ..step(0)
        };
        let frame = run(&mut m, 10, vec![start(0, 0, value(&look, TREE))]);
        assert_eq!(refused(&m, "refused-item"), 0, "spread {spread}");
        // With the spread: 1 / 65,536 of the pass later, 2 of 65,535 less. The byte is 255.
        assert_eq!(frame[0], (255, Tag::Source(0)), "spread {spread}");
    }
}

/// Two steps of one beat, 0 and then 65,535, and the second one fades in over its whole item.
fn two_steps() -> Look {
    Look {
        nodes: vec![
            old::Node::Step,
            old::Node::Step,
            old::Node::Sequence {
                first: 0,
                count: 2,
                measure: 2 * BEAT,
            },
        ],
        items: vec![item(0, BEAT, 0), item(1, 2 * BEAT, 100)],
        root: 2,
        words: vec![Some(0), Some(65_535)],
        bindings: vec![Some((0, 1, 0)), Some((0, 1, 1)), Some((0, 1, 2))],
        ..step(0)
    }
}

/// B02: a play follows the policy of its field in the patch in force. At 750 ms and 124
/// beats a minute the second step is 0.55 of its fade: 36,045, the byte 140. A swap to
/// `jumps` at that time shows the step itself: 255.
#[test]
fn b02_a_play_follows_a_swap_from_fades_to_jumps() {
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    run(&mut m, 0, vec![start(0, 0, value(&two_steps(), TREE))]);
    assert_eq!(refused(&m, "refused-item"), 0);
    let frame = run(&mut m, 750 * MS, Vec::new());
    assert_eq!(frame[0].0, 140);
    let jumps = engine("b", SIZES, &two("jumps latest (follows)"));
    let frame = swap(&mut m, 750 * MS, jumps, &[]);
    assert_eq!(refused(&m, "refused-swap"), 0);
    assert_eq!(frame[0].0, 255);
    // A start that waits in the store follows the policy too: no item has a fade bit.
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let held = Entry::Bundle {
        owes: Default::default(),
        stamp: 0,
        tag: Some(10 * MS),
        items: vec![start(0, 0, value(&two_steps(), TREE))],
    };
    m.wake(0, vec![(5, vec![held])]).unwrap();
    swap(
        &mut m,
        MS,
        engine("b", SIZES, &two("jumps latest (follows)")),
        &[],
    );
    // The start runs in the wake at its tag, and 750 ms later the second step shows.
    run(&mut m, 10 * MS, Vec::new());
    let frame = run(&mut m, 760 * MS, Vec::new());
    assert_eq!((refused(&m, "refused-swap"), frame[0].0), (0, 255));
}

const DROPS: (&str, &str, &str) = ("sources", "slots", "(build i plays (tag slot none))");
fn wider() -> Sizes {
    let tree = Tree {
        words: TREE.words + 1,
        ..TREE
    };
    Sizes { tree, ..SIZES }
}

/// B03: room for one more word, and a map that gives each slot as empty. The play that
/// sends 255 stays: its tag is in the new type, and each part of it fits or gets nothing.
#[test]
fn b03_room_for_one_more_word_keeps_a_play() {
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let frame = run(&mut m, 10, vec![start(0, 0, value(&step(65_535), TREE))]);
    assert_eq!(frame[0].0, 255);
    let frame = swap(&mut m, 20, engine("b", wider(), &two(FADES)), &[DROPS]);
    assert_eq!(refused(&m, "refused-swap"), 0);
    assert_eq!(frame[0], (255, Tag::Source(0)));
    // Less room: the play has a word in a place that the new type does not have... the
    // word of place 0 fits, so the play stays also with one word less.
    let narrow = Tree { words: 1, ..TREE };
    let to = engine(
        "c",
        Sizes {
            tree: narrow,
            ..SIZES
        },
        &two(FADES),
    );
    let frame = swap(&mut m, 30, to, &[DROPS]);
    assert_eq!(frame[0], (255, Tag::Source(0)));
    assert_eq!(refused(&m, "refused-swap"), 0);
}

fn narrow(name: &str) -> Program {
    let tree = Tree { words: 1, ..TREE };
    engine(name, Sizes { tree, ..SIZES }, &two(FADES))
}
/// The part of the swap that the last wake refused for room.
fn part(m: &Machine) -> &str {
    let record = m.trace.iter().find(|r| r.why == "room");
    record.map_or("", |r| r.part.as_str())
}

/// Less room (the lead, after round 5): a swap is refused when a part that plays has no
/// place in the new type. The play of slot 1 has a word in place 1, and the new type has
/// one word. Nothing changes: at 750 ms the second step is 0.55 of its fade, the byte 140.
#[test]
fn less_room_refuses_a_swap_that_removes_a_word_that_plays() {
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    run(&mut m, 0, vec![start(1, 0, value(&two_steps(), TREE))]);
    let frame = swap(&mut m, 750 * MS, narrow("b"), &[DROPS]);
    assert_eq!((refused(&m, "refused-swap"), reason(&m)), (1, "room"));
    assert_eq!(part(&m), "sources slots 1 some look tree words 1");
    assert_eq!(m.reports.last().map(|r| r.2), Some("refused"));
    assert_eq!(frame[0].0, 140);
    // The old program stays in force: it takes a start with the old sizes.
    let frame = run(&mut m, 750 * MS, Vec::new());
    assert_eq!(frame[0].0, 140);
    // The play is released: no part plays, and the same swap runs.
    let id = rec(&[("slot", int(1u64)), ("generation", int(0u64))]);
    run(&mut m, 760 * MS, vec![("release".into(), id)]);
    swap(&mut m, 770 * MS, narrow("c"), &[DROPS]);
    assert_eq!((refused(&m, "refused-swap"), part(&m)), (1, ""));
    assert_eq!(m.reports.last().map(|r| r.2), Some("runs"));
}

/// Less room for plays: one slot in place of two. The play of slot 1 has no place, so the
/// swap is refused. The play of slot 0 has its place, so the swap runs and the play stays.
#[test]
fn less_room_refuses_a_swap_that_removes_a_slot_that_plays() {
    let one = |name: &str| engine(name, Sizes { plays: 1, ..SIZES }, &two(FADES));
    const ONE: (&str, &str, &str) = ("sources", "slots", "(build i plays (tag slot none))");
    for (slot, refusals, place, byte) in [(1, 1, "sources slots 1", 255), (0, 0, "", 255)] {
        let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
        run(&mut m, 10, vec![start(slot, 0, value(&step(65_535), TREE))]);
        let frame = swap(&mut m, 20, one("b"), &[ONE]);
        assert_eq!((refused(&m, "refused-swap"), part(&m)), (refusals, place));
        assert_eq!(frame[0].0, byte);
    }
}

/// A part of a record that the new type does not have. With 7 in it the swap is refused,
/// and the record names the part. With the zero of its type in it the swap runs.
/// A refused swap changes no cell: `n` counts the instants, and it has no step for the swap.
#[test]
fn less_room_refuses_a_swap_that_removes_a_part_of_a_record() {
    let program = |name: &str, extra: &str, set: &str| {
        format!(
            "(program {name} (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port level (int 0 255))
  (block k (cell pair (rec (level (int 0 255)) {extra}) (rec (level 0) {set})) (cell n (int 0 99) 0)
    (each (set n (min 99 (+ (cell k n) 1)))) (on level x (set pair (with (cell k pair) level x))))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (get (cell k pair) level))))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))\n"
        )
    };
    let text = program("v1", "(extra (int 1 9))", "(extra 7)")
        + &program("v2", "(extra (int 1 9))", "(extra 1)")
        + &program("v3", "", "")
        + "(start v1)
        (wake 10 (queue 3 (item 5 level 70)))
        (wake 20 (queue 2 (swap 15 1 v1 v3 (k pair (convert (rec (level 0)))) (k n keep))))
        (reports (1 refused)) (count refused-swap 1)
        (trace (2 1 refused-swap room k pair extra) (frame))
        (frame (0 70)) (cell k n 1)
        (start v2)
        (wake 10 (queue 3 (item 5 level 70)))
        (wake 20 (queue 2 (swap 15 2 v2 v3 (k pair (convert (rec (level 0)))) (k n keep))))
        (reports (2 runs)) (count refused-swap 0)
        (frame (0 70))";
    if let Err(false_line) = vm_reference::scenario::run(&text) {
        panic!("{false_line}");
    }
}

/// B05: an item for the sizes before a swap is the same item after it. A start that waits
/// in the store does not refuse the swap, and a start that arrives after the swap is taken.
#[test]
fn b05_a_start_for_the_old_sizes_is_taken() {
    let old_start = || start(0, 0, value(&step(65_535), TREE));
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let held = Entry::Bundle {
        owes: Default::default(),
        stamp: 0,
        tag: Some(40),
        items: vec![old_start()],
    };
    m.wake(10, vec![(5, vec![held])]).unwrap();
    let frame = swap(&mut m, 20, engine("b", wider(), &two(FADES)), &[DROPS]);
    assert_eq!((refused(&m, "refused-swap"), frame[0].0), (0, 0));
    let frame = run(&mut m, 50, Vec::new());
    assert_eq!(frame[0], (255, Tag::Source(0)));
    // The other order: the swap, then the start with one word less.
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    swap(&mut m, 20, engine("b", wider(), &two(FADES)), &[DROPS]);
    let frame = run(&mut m, 30, vec![old_start()]);
    assert_eq!(refused(&m, "refused-item"), 0);
    assert_eq!(frame[0], (255, Tag::Source(0)));
}

/// B04: the desk names a field only for a place that a row can give a word. So a look that
/// never sets field 1 starts after a swap that removes field 1. A look that names it does not.
#[test]
fn b04_a_look_does_not_depend_on_a_field_that_it_never_sets() {
    let both = Look {
        words: vec![Some(65_535), None],
        fields: vec![Some(0), Some(1)],
        ..step(0)
    };
    let used = trees::used(&both.nodes, &both.items, 0, &both.words, &both.bindings, 2);
    assert_eq!(used, [true, false]);
    let named = Look {
        fields: vec![Some(0), None],
        ..step(65_535)
    };
    let one = format!("{TWO} (field 0 byte 0 {FADES}) (next 2)");
    for (look, byte, refusals, why) in [(&named, 255, 0, ""), (&both, 0, 1, "field")] {
        let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
        swap(&mut m, 10, engine("b", SIZES, &one), &[]);
        let frame = run(&mut m, 20, vec![start(0, 0, value(look, TREE))]);
        assert_eq!((frame[0].0, refused(&m, "refused-item")), (byte, refusals));
        assert_eq!(reason(&m), why);
    }
}

/// B07: the binding of a sequence can start at the end of the words: it reads none.
#[test]
fn b07_a_binding_of_a_sequence_starts_at_the_end_of_the_words() {
    let tree = Tree { words: 1, ..TREE };
    let sizes = Sizes { tree, ..SIZES };
    let look = Look {
        nodes: vec![
            old::Node::Step,
            old::Node::Sequence {
                first: 0,
                count: 1,
                measure: BEAT,
            },
        ],
        items: vec![item(0, BEAT, 0)],
        root: 1,
        bindings: vec![Some((0, 1, 0)), Some((0, 1, 1))],
        ..step(65_535)
    };
    let mut m = Machine::start(engine("a", sizes, &two(FADES)), 8);
    let frame = run(&mut m, 10, vec![start(0, 0, value(&look, tree))]);
    assert_eq!(refused(&m, "refused-item"), 0);
    assert_eq!(frame[0], (255, Tag::Source(0)));
}

/// B08: a grab has its own size. The saved looks need one target of one field, and one grab
/// holds both dimmers.
#[test]
fn b08_a_grab_is_not_sized_by_the_saved_looks() {
    let sizes = Sizes {
        tree: Tree::one(1),
        grab: 2,
        ..SIZES
    };
    let mut m = Machine::start(engine("a", sizes, &two(FADES)), 8);
    let word = |field: u64| {
        let parts = [("field", int(field)), ("value", int(65_535u64))];
        tagged("word", rec(&parts))
    };
    let words = Value::Arr(vec![word(0), word(1)]);
    let grab = rec(&[("entry", int(0u64)), ("change", tagged("start", words))]);
    let frame = run(&mut m, 10, vec![("grab".into(), grab)]);
    assert_eq!(refused(&m, "refused-item"), 0);
    assert_eq!((frame[0].0, frame[1].0), (255, 255));
}

/// B09: a step is no look that plays once. The same step in a sequence that plays once is.
#[test]
fn b09_a_step_that_plays_once_is_refused() {
    let once = old::Use {
        repeat: old::Repeat::Once,
        ..old::Use::default()
    };
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let look = Look {
        usage: once,
        ..step(65_535)
    };
    let frame = run(&mut m, 10, vec![start(0, 0, value(&look, TREE))]);
    assert_eq!((frame[0].0, refused(&m, "refused-item")), (0, 1));
    assert_eq!(reason(&m), "guard");
    let frame = run(&mut m, 2_000 * MS, Vec::new());
    assert_eq!(frame[0].0, 0);
    let look = Look {
        usage: once,
        ..two_steps()
    };
    run(&mut m, 2_000 * MS, vec![start(0, 0, value(&look, TREE))]);
    assert_eq!(refused(&m, "refused-item"), 1);
}

/// A sequence with one item of `end`, whose child is `child`.
fn sequence(child: usize, end: u64, measure: u64, place: (u16, u16), spread: u8) -> Look {
    let mut one = item(child, end, 0);
    one.settings.spread = old::Percent::new(spread).unwrap();
    Look {
        nodes: vec![
            old::Node::Step,
            old::Node::Sequence {
                first: 0,
                count: 1,
                measure,
            },
        ],
        items: vec![one],
        root: 1,
        bindings: vec![Some((place.0, place.1, 0)), Some((0, 1, 1))],
        ..step(65_535)
    }
}

/// B10, B14, B15: the ports take a tree as the compiler of today makes it, and no other.
/// A `plan` that is refused leaves the play as it was.
#[test]
fn b10_b14_b15_a_tree_that_the_compiler_does_not_make_is_refused() {
    let own_child = Look {
        nodes: vec![
            old::Node::Sequence {
                first: 0,
                count: 1,
                measure: BEAT,
            },
            old::Node::Step,
        ],
        items: vec![item(0, BEAT, 0)],
        root: 0,
        bindings: vec![Some((0, 1, 0)), Some((0, 1, 0))],
        ..step(65_535)
    };
    let two_ends = |first: u64, second: u64| Look {
        items: vec![item(0, first, 0), item(1, second, 0)],
        ..two_steps()
    };
    // (the look, the byte when the ports take it)
    let table = [
        (
            "a sequence of one step",
            sequence(0, BEAT, BEAT, (0, 1), 0),
            Some(255),
        ),
        ("its own child (B10)", own_child, None),
        (
            "a child after its sequence",
            sequence(2, BEAT, BEAT, (0, 1), 0),
            None,
        ),
        (
            "an index at its count (B14)",
            sequence(0, BEAT, BEAT, (3, 3), 50),
            None,
        ),
        (
            "an index below its count",
            sequence(0, BEAT, BEAT, (2, 3), 50),
            // The step is before its delay, a third of the item: nothing shows.
            Some(0),
        ),
        (
            "a step of 32,768 places",
            sequence(0, BEAT, BEAT, (1, 32_768), 50),
            None,
        ),
        (
            "the longest item",
            sequence(0, 1 << 44, 1 << 44, (0, 1), 0),
            Some(255),
        ),
        (
            "a longer item (B15)",
            sequence(0, (1 << 44) + 1, (1 << 44) + 1, (0, 1), 0),
            None,
        ),
        (
            "a pass that ends after its last item",
            sequence(0, BEAT, 2 * BEAT, (0, 1), 0),
            None,
        ),
        (
            "ends that go up: the first step shows its 0",
            two_ends(BEAT, 2 * BEAT),
            Some(0),
        ),
        ("ends that go down (T8)", two_ends(2 * BEAT, BEAT), None),
        ("an item of no length", two_ends(2 * BEAT, 2 * BEAT), None),
    ];
    for (name, look, takes) in table {
        let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
        let frame = run(&mut m, 10, vec![start(0, 0, value(&step(0x5000), TREE))]);
        assert_eq!(frame[0].0, 0x50);
        let plan = rec(&[
            ("slot", int(0u64)),
            ("generation", int(0u64)),
            ("look", value(&look, TREE)),
        ]);
        let frame = run(&mut m, 20, vec![("plan".into(), plan)]);
        let want = match takes {
            Some(byte) => (byte, 0, ""),
            None => (0x50, 1, "guard"),
        };
        let got = (frame[0].0, refused(&m, "refused-item"), reason(&m));
        assert_eq!(got, want, "{name}");
    }
}

fn defs() -> Defs {
    engine("a", SIZES, &two(FADES)).defs
}
fn call(d: &Defs, names: &[(&str, Value)], text: &str) -> Value {
    let mut env = Env::default();
    for (name, value) in names {
        env.name(name, value.clone());
    }
    eval(d, &mut env, &sexp::parse(text).unwrap()[0]).unwrap()
}
fn moment(count: i128, scale: i128, part: i128, divisor: i128, left: bool) -> Value {
    rec(&[
        ("count", int(count)),
        ("scale", int(scale)),
        ("part", int(part)),
        ("divisor", int(divisor)),
        ("left", Value::Bool(left)),
    ])
}

/// B06: the fade of the report, with a measured tempo of 1,000 beats in 3,999,999,999,999 ns.
/// The numerator of today (`evaluate.rs`, `interpolate`) does not fit 128 bits. The
/// program gives the exact word. No command of today gives the Clock a measured tempo.
#[test]
fn b06_a_fade_at_a_measured_tempo_is_exact() {
    let scale: u128 = 3_999_999_999_999 * 25_600;
    let width = 65_535 * (1u128 << 28) * scale;
    // Today: the delay of place 1 of 101 at 1%, then the span of a fade of 100%.
    let offset = width / 100;
    let (delay, rest) = (offset / 101, offset % 101);
    let remaining = (width - delay) * 101 - rest;
    assert!(rest != 0 && !remaining.is_multiple_of(100));
    let span = remaining.checked_mul(100).unwrap();
    assert_eq!(65_535u128.checked_mul(span), None);
    // The program: both steps read the same word, 8 s after the start.
    let d = engine(
        "a",
        Sizes {
            tree: Tree { size: 1, ..TREE },
            ..SIZES
        },
        &two(FADES),
    )
    .defs;
    let mut look = two_steps();
    look.words = vec![Some(65_535)];
    look.bindings = vec![Some((1, 101, 0)), Some((1, 101, 0)), Some((0, 1, 1))];
    look.items = vec![item(0, BEAT, 0), item(1, BEAT + (65_535 << 28), 100)];
    look.items[1].settings.spread = old::Percent::new(1).unwrap();
    look.nodes[2] = old::Node::Sequence {
        first: 0,
        count: 2,
        measure: BEAT + (65_535 << 28),
    };
    let Value::Rec(parts) = value(&look, Tree { size: 1, ..TREE }) else {
        panic!()
    };
    let Value::Arr(targets) = &parts[2].1 else {
        panic!()
    };
    // 8 s x 1,000 beats / the span, in counts of 1 / (2^32 x scale) beats: a whole number.
    let e = moment(
        8_000_000_000_000 * 25_600 * (1i128 << 32),
        scale as i128,
        0,
        1,
        false,
    );
    let names = [
        ("l", parts[0].1.clone()),
        ("t", targets[0].clone()),
        ("u", parts[1].1.clone()),
        ("e", e),
    ];
    let row = call(&d, &names, "(call tree-row l t u e)");
    let Value::Arr(row) = row else { panic!() };
    assert_eq!(row[0], tagged("some", int(65_535u64)));
}

/// B12: half speed rounds down. A count of 1 with no part is 0, as today.
#[test]
fn b12_half_speed_rounds_down() {
    let d = defs();
    for (count, part, divisor, want) in [(1, 0, 1, (0, 0)), (1, 0, 2, (0, 1)), (3, 1, 3, (1, 2))] {
        let m = moment(count, 25_600, part, divisor, false);
        let got = call(&d, &[("m", m)], "(call at-speed m 0)");
        assert_eq!(got, moment(want.0, 25_600, want.1, divisor, false));
    }
}

/// B13: `interpolate` against the exact value, as a fraction. It is the nearest word, a
/// half up, or 1 less when the exact value is less than 3 / (2 x span) above a half (5 / (2 x
/// span) at a left limit). The case of the report: 7 / 12 gives 0.
#[test]
fn b13_a_value_between_two_is_within_its_stated_distance_of_the_nearest() {
    let d = defs();
    let run =
        |from: i128, to: i128, count: i128, part: i128, divisor: i128, left: bool, span: i128| {
            let names = [
                ("a", int(from)),
                ("b", int(to)),
                ("c", int(count)),
                ("p", int(part)),
                ("d", int(divisor)),
                ("l", Value::Bool(left)),
                ("s", int(span)),
            ];
            let Value::Int(got) = call(&d, &names, "(call interpolate a b c p d l s)") else {
                panic!()
            };
            got
        };
    assert_eq!(run(0, 1, 1, 3, 4, false, 3), 0);
    let mut g = trees::Gen(5);
    let (mut lower, mut cases) = (0, 0);
    for _ in 0..20_000 {
        let most = g.of(&[3, 7, 16, 1_000, 1 << 40]);
        let span = 1 + g.below(most) as i128;
        let most = g.of(&[1, 2, 5, 1 << 30]);
        let divisor = 1 + g.below(most) as i128;
        let (count, part) = (
            g.below(span as u64) as i128,
            g.below(divisor as u64) as i128,
        );
        let (from, to) = (
            i128::from(g.below(65_536) as u16),
            i128::from(g.below(65_536) as u16),
        );
        let left = g.coin();
        let got = run(from, to, count, part, divisor, left, span);
        // The exact value is `exact` / `whole`. Twice it, plus a half, is `twice` / (2 x whole).
        let whole = span * divisor;
        let exact = from * whole + (to - from) * (count * divisor + part);
        let nearest = (2 * exact + whole).div_euclid(2 * whole);
        let slack = if left { 5 } else { 3 } * divisor;
        let least = (2 * exact + whole - slack).div_euclid(2 * whole);
        assert!(
            least <= got && got <= nearest,
            "{from} {to} {count} {part}/{divisor} of {span}"
        );
        lower += i128::from(got < nearest);
        cases += 1;
    }
    // Some cases are 1 below the nearest: the rule is not "the nearest" with no limit.
    assert!(0 < lower && lower < cases / 10, "{lower} of {cases}");
}

/// A program with one byte field on channel 0, and one port with a guard: a level below `most`.
fn desk(name: &str, most: u8) -> String {
    format!(
        "(program {name} (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port level (int 0 255) (when x (< x {most})))
  (block k (cell level (int 0 255) 0) (on level x (set level x)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell k level))))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))\n"
    )
}

/// The guard of a port is a part of its check (round 4, B16). So a swap is refused when the
/// guard of the new program refuses an item that waits in the store (S2), as for its type.
#[test]
fn b10_a_swap_checks_a_held_item_against_the_guard_of_the_new_program() {
    let text = desk("v1", 100)
        + &desk("v2", 50)
        + &desk("v3", 80)
        + "(start v1)
        (wake 10 (queue 3 (bundle 5 40 (level 70))))
        (wake 20 (queue 2 (swap 15 1 v1 v2 (k level keep))))
        (reports (1 refused)) (count refused-swap 1)
        (trace (2 1 refused-swap held) (frame))
        (wake 30 (queue 2 (swap 25 2 v1 v3 (k level keep))))
        (reports (2 runs)) (count refused-swap 1)
        (wake 50) (frame (0 70))";
    if let Err(false_line) = vm_reference::scenario::run(&text) {
        panic!("{false_line}");
    }
}
