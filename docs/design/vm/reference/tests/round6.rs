//! Round 6 of the breaker (`../../rounds/phase-1-round-6.md`): each test is one break.

use engine_core as old;
use vm_reference::kernel::Value;
use vm_reference::machine::{Entry, MOST_REPORTS, Machine, PROGRAMS, REPORTS, prepare};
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

fn engine(name: &str, sizes: Sizes, patch: &str) -> Program {
    // `ENGINE`: the folder of a wrong version of the engine text, which must fail.
    let folder = std::env::var("ENGINE").unwrap_or("../engine".into());
    let text = text(name, sizes, 2, patch, &folder);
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
    let (mut nodes, items) = (look.nodes.clone(), look.items.clone());
    let (mut words, mut bindings) = (look.words.clone(), look.bindings.clone());
    let mut fields = look.fields.clone();
    let size = fields.len();
    nodes.resize(tree.nodes, old::Node::Step);
    // No place for an item that the look does not have: the machine gives the zero of
    // the type to each missing place (round 5, B05; round 6, B16).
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
    let entry = |(block, cell): &(String, String)| match converts
        .iter()
        .find(|c| (c.0, c.1) == (block, cell))
    {
        Some(c) => format!("({block} {cell} (convert {}))", c.2),
        None => format!("({block} {cell} keep)"),
    };
    let map: String = to.cell_types().keys().map(entry).collect();
    let swap = prepare(&m.program, to, &sexp::parse(&map).unwrap(), 1, m.places).unwrap();
    let entry = Entry::Swap {
        stamp: now,
        swap: Box::new(swap),
    };
    m.wake(now, vec![(PROGRAMS, vec![entry])]).unwrap()
}

/// The part of the swap that the last wake refused for room.
fn part(m: &Machine) -> &str {
    let record = m.trace.iter().find(|r| r.why == "room");
    record.map_or("", |r| r.part.as_str())
}

const DROPS: (&str, &str, &str) = ("sources", "slots", "(build i plays (tag slot none))");

/// B13: the target of a play has the size 2: field 0 and a place with no field. The new
/// program has targets of one place, and the map gives each slot as empty. The place that
/// goes is empty, but the size 2 is no value of the new type. So the swap is refused with
/// `room` (R7), and the play stays: 255.
#[test]
fn b13_a_number_that_does_not_fit_refuses_the_swap() {
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let look = Look {
        fields: vec![Some(0), None],
        ..step(65_535)
    };
    assert_eq!(
        run(&mut m, 10, vec![start(0, 0, value(&look, TREE))])[0].0,
        255
    );
    let tree = Tree { size: 1, ..TREE };
    let small = |name: &str| engine(name, Sizes { tree, ..SIZES }, &two(FADES));
    let frame = swap(&mut m, 20, small("b"), &[DROPS]);
    assert_eq!((refused(&m, "refused-swap"), reason(&m)), (1, "room"));
    assert_eq!(part(&m), "sources slots 0 some look targets 0 size");
    assert_eq!(frame[0], (255, Tag::Source(0)));
    // A look with a target of one place has its place: the same swap runs, and it stays.
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    run(&mut m, 10, vec![start(0, 0, value(&step(65_535), TREE))]);
    let frame = swap(&mut m, 20, small("b"), &[DROPS]);
    assert_eq!((refused(&m, "refused-swap"), part(&m)), (0, ""));
    assert_eq!(frame[0], (255, Tag::Source(0)));
}

/// B14: a wave of two swatches of two places: (0, nothing) and (65,535, nothing). Field 0
/// jumps. At 375 ms and 124 beats a minute the wave is at 0.775 of its beat: the second
/// swatch, 255. A swap to room for 3 words removes the last place, which is empty. The
/// tree has the count of its words, 4, so the second swatch is whole as before: 255.
#[test]
fn b14_a_swatch_stays_whole_when_an_empty_word_goes() {
    let mut m = Machine::start(engine("a", SIZES, &two("jumps latest (follows)")), 8);
    let look = Look {
        nodes: vec![old::Node::Wave {
            period: 1,
            swatches: 2,
        }],
        words: vec![Some(0), None, Some(65_535), None],
        fields: vec![Some(0), None],
        ..step(0)
    };
    run(&mut m, 0, vec![start(0, 0, value(&look, TREE))]);
    assert_eq!(run(&mut m, 100 * MS, Vec::new())[0].0, 0);
    assert_eq!(run(&mut m, 370 * MS, Vec::new())[0].0, 255);
    let tree = Tree { words: 3, ..TREE };
    let small = engine("b", Sizes { tree, ..SIZES }, &two("jumps latest (follows)"));
    let frame = swap(&mut m, 375 * MS, small, &[DROPS]);
    assert_eq!((refused(&m, "refused-swap"), part(&m)), (0, ""));
    assert_eq!(m.reports.last().map(|r| r.2), Some("runs"));
    assert_eq!(frame[0], (255, Tag::Source(0)));
    assert_eq!(run(&mut m, 500 * MS, Vec::new())[0].0, 0);
    assert_eq!(run(&mut m, 860 * MS, Vec::new())[0].0, 255);
}

/// B04: a connection holds Blackout at 100 ms, and the output owes its frame: the hold
/// lingers after its release. A bundle at 125 ms releases the hold, then asks for Identify.
/// The hold is released, so the bundle is taken. The Mixer is dark until the output has
/// the frame of the press for 50 ms: 151 ms. Then Identify shows.
#[test]
fn b04_a_blackout_hold_that_lingers_refuses_no_command() {
    let patch =
        "(channel 0 0 0) (channel 1 0 0) (field 0 byte 0 fades latest (follows 0 1) identify)";
    let mut m = Machine::start(engine("a", SIZES, patch), 8);
    let attached = rec(&[
        ("output", int(0u64)),
        ("stay", int(50 * MS as u64)),
        ("run", int(1u64)),
    ]);
    run(
        &mut m,
        10,
        vec![("output".into(), tagged("attached", attached))],
    );
    let frame = run(
        &mut m,
        50 * MS,
        vec![start(0, 0, value(&step(65_535), TREE))],
    );
    assert_eq!(frame[0], (255, Tag::Source(0)));
    let hold = |on: bool| rec(&[("connection", int(0u64)), ("on", Value::Bool(on))]);
    let frame = run(&mut m, 100 * MS, vec![("blackout".into(), hold(true))]);
    assert_eq!(frame[0].0, 0);
    let word = tagged(
        "word",
        rec(&[("field", int(0u64)), ("value", int(65_535u64))]),
    );
    let identify = rec(&[
        ("on", Value::Arr(vec![word.clone()])),
        ("off", Value::Arr(vec![word])),
        ("half", int(1_000 * MS as u64)),
        ("lasts", tagged("stays", rec(&[]))),
    ]);
    let bundle = Entry::Bundle {
        owes: Default::default(),
        stamp: 125 * MS,
        tag: None,
        items: vec![
            ("blackout".into(), hold(false)),
            ("identify".into(), identify),
        ],
    };
    let frame = m.wake(125 * MS, vec![(5, vec![bundle])]).unwrap();
    assert_eq!(refused(&m, "refused-bundle"), 0);
    assert_eq!(frame[0].0, 0);
    let frame = run(&mut m, 150 * MS, outcome(3, 100, 101));
    assert_eq!(frame[0].0, 0);
    assert_eq!(run(&mut m, 175 * MS, Vec::new())[0], (255, Tag::Identify));
}

/// B12: the desk of today frees the grabs of one target and starts the grab of their
/// group in one command. With room for one grab that is 2 changes, and the port takes them.
/// B11: the output owes the frame of the first grab, so the free starts a linger, and the
/// start ends it. The count has it, as it has it for the same two changes as two items.
#[test]
fn b11_b12_a_group_of_grab_changes_has_one_more_place_and_counts_each_linger() {
    let word = tagged(
        "word",
        rec(&[("field", int(0u64)), ("value", int(65_535u64))]),
    );
    let change =
        |tag: &str, inside: Value| rec(&[("entry", int(0u64)), ("change", tagged(tag, inside))]);
    let starts = || change("start", Value::Arr(vec![word.clone()]));
    let lingers = |m: &Machine| int(m.counted("lingers", None));
    let attached = rec(&[
        ("output", int(0u64)),
        ("stay", int(50 * MS as u64)),
        ("run", int(1u64)),
    ]);
    for group in [true, false] {
        let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
        run(
            &mut m,
            10,
            vec![("output".into(), tagged("attached", attached.clone()))],
        );
        let frame = run(&mut m, 20, vec![("grab".into(), starts())]);
        assert_eq!(frame[0], (255, Tag::Source(2)));
        assert_eq!(lingers(&m), int(0u64));
        let free = change("free", rec(&[]));
        let items = if group {
            let list = vec![tagged("some", free), tagged("some", starts())];
            vec![("grabs".to_string(), Value::Arr(list))]
        } else {
            vec![("grab".to_string(), free), ("grab".to_string(), starts())]
        };
        let frame = run(&mut m, 30, items);
        assert_eq!(refused(&m, "refused-item"), 0);
        assert_eq!(frame[0], (255, Tag::Source(2)));
        assert_eq!(lingers(&m), int(1u64));
    }
}

/// B07: a tap of a raw channel at 100 ms. The output takes its frame at 101 ms, with a stay
/// of 50 ms: the hold lingers until 151 ms. The frame of 125 ms has the press, and it fails.
/// K7: the obligation is excused and counted, and the linger ends.
#[test]
fn b07_a_failed_frame_excuses_an_obligation_that_is_carried() {
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let attached = rec(&[
        ("output", int(0u64)),
        ("stay", int(50 * MS as u64)),
        ("run", int(1u64)),
    ]);
    run(
        &mut m,
        10,
        vec![("output".into(), tagged("attached", attached))],
    );
    let set = rec(&[("channel", int(0u64)), ("byte", int(200u64))]);
    let tap = vec![
        ("set-channel".to_string(), set),
        ("release-channel".to_string(), int(0u64)),
    ];
    assert_eq!(run(&mut m, 100 * MS, tap)[0], (200, Tag::Raw));
    let outcome = |number: u64, frame: i128, result: Value| {
        vec![("output".to_string(), report(0, number, frame, result))]
    };
    let excused = |m: &Machine| Value::Arr(vec![int(m.counted("excused", Some(0)))]);
    let taken = outcome(2, 100, tagged("accepted", int(101 * MS as u64)));
    assert_eq!(run(&mut m, 110 * MS, taken)[0], (200, Tag::Raw));
    assert_eq!(run(&mut m, 125 * MS, Vec::new())[0], (200, Tag::Raw));
    assert_eq!(excused(&m), Value::Arr(vec![int(0u64)]));
    let frame = run(
        &mut m,
        130 * MS,
        outcome(4, 125, tagged("failed", rec(&[]))),
    );
    assert_eq!(frame[0], (0, Tag::Rest));
    assert_eq!(excused(&m), Value::Arr(vec![int(1u64)]));
    // A frame that fails after the obligation is met changes nothing.
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let attached = rec(&[
        ("output", int(0u64)),
        ("stay", int(50 * MS as u64)),
        ("run", int(1u64)),
    ]);
    run(
        &mut m,
        10,
        vec![("output".into(), tagged("attached", attached))],
    );
    let set = rec(&[("channel", int(0u64)), ("byte", int(200u64))]);
    run(&mut m, 100 * MS, vec![("set-channel".to_string(), set)]);
    run(
        &mut m,
        110 * MS,
        outcome(2, 100, tagged("accepted", int(101 * MS as u64))),
    );
    run(&mut m, 151 * MS, Vec::new());
    let frame = run(
        &mut m,
        160 * MS,
        outcome(4, 151, tagged("failed", rec(&[]))),
    );
    assert_eq!(frame[0], (200, Tag::Raw));
    assert_eq!(excused(&m), Value::Arr(vec![int(0u64)]));
}

/// The cells whose type has the number of outputs, each with its start value. A part whose
/// old value fits stays (part S), so the map keeps each play and each hold.
const FEWER: [(&str, &str, &str); 6] = [
    (
        "outputs",
        "attached",
        "(build i outputs (tag opt-link none))",
    ),
    DROPS,
    ("sources", "grabs", "(build i grabs (tag grab none))"),
    ("raw", "held", "(build i channels (tag hold none))"),
    ("raw", "dimmed", "(build i dimmers (tag hold none))"),
    ("desk", "holders", "(build i connections (tag holder off))"),
];

/// B18: a raw hold of 200 at 100 ms, with two outputs. Output 1 takes its frame at 101 ms,
/// with a stay of 0, and then it is removed. No obligation was open, so no count moves.
/// The obligation of output 1 is closed: its place is empty, and a swap to one output has
/// room. The hold stays: 200. An output that is attached refuses the same swap.
#[test]
fn b18_a_closed_obligation_of_a_removed_output_refuses_no_swap() {
    let wide = Sizes {
        outputs: 2,
        ..SIZES
    };
    let output = |part: Value| vec![("output".to_string(), part)];
    let begin = || {
        let mut m = Machine::start(engine("a", wide, &two(FADES)), 8);
        let attached = rec(&[
            ("output", int(1u64)),
            ("stay", int(0u64)),
            ("run", int(1u64)),
        ]);
        run(&mut m, 10, output(tagged("attached", attached)));
        let set = rec(&[("channel", int(0u64)), ("byte", int(200u64))]);
        let frame = run(&mut m, 100 * MS, vec![("set-channel".to_string(), set)]);
        assert_eq!(frame[0], (200, Tag::Raw));
        let taken = report(1, 2, 100, tagged("accepted", int(101 * MS as u64)));
        run(&mut m, 110 * MS, output(taken));
        m
    };
    let mut m = begin();
    run(&mut m, 120 * MS, output(tagged("removed", int(1u64))));
    let excused = [0, 1].map(|o| m.counted("excused", Some(o)));
    assert_eq!(excused, [0, 0]);
    let frame = swap(&mut m, 130 * MS, engine("b", SIZES, &two(FADES)), &FEWER);
    assert_eq!((refused(&m, "refused-swap"), part(&m)), (0, ""));
    assert_eq!(frame[0], (200, Tag::Raw));
    // The hold is live in the new program: a release ends it.
    let release = vec![("release-channel".to_string(), int(0u64))];
    assert_eq!(run(&mut m, 140 * MS, release)[0], (0, Tag::Rest));
    // Output 1 is attached: the new program has no place for it.
    let mut m = begin();
    let frame = swap(&mut m, 130 * MS, engine("b", SIZES, &two(FADES)), &FEWER);
    assert_eq!((refused(&m, "refused-swap"), reason(&m)), (1, "room"));
    assert_eq!(part(&m), "outputs attached 1");
    assert_eq!(frame[0], (200, Tag::Raw));
}

/// B05: a look for the next beat, asked at 100 ms. At 124 beats a minute the grid has
/// beat 1 at 483.87 ms. The frame of 500 ms has no entry and shows the look. The output
/// takes that frame at 501 ms, with a stay of 0. So a release at 525 ms ends the look.
#[test]
fn b05_a_look_that_starts_on_a_beat_counts_its_first_frame() {
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let attached = rec(&[
        ("output", int(0u64)),
        ("stay", int(0u64)),
        ("run", int(1u64)),
    ]);
    run(
        &mut m,
        10,
        vec![("output".into(), tagged("attached", attached))],
    );
    let on_the_beat = rec(&[
        ("slot", int(0u64)),
        ("generation", int(0u64)),
        ("number", int(7u64)),
        ("rank", int(2u64)),
        ("when", int(1u64)),
        ("look", value(&step(65_535), TREE)),
    ]);
    let frame = run(&mut m, 100 * MS, vec![("start".into(), on_the_beat)]);
    assert_eq!(frame[0], (0, Tag::Rest));
    assert_eq!(run(&mut m, 483 * MS, Vec::new())[0], (0, Tag::Rest));
    assert_eq!(run(&mut m, 500 * MS, Vec::new())[0], (255, Tag::Source(0)));
    // The start came in wake 2. The frame of 500 ms is the frame of wake 4.
    let id = rec(&[("slot", int(0u64)), ("generation", int(0u64))]);
    let mut items = outcome(4, 500, 501);
    items.push(("release".to_string(), id));
    assert_eq!(run(&mut m, 525 * MS, items)[0], (0, Tag::Rest));
    assert_eq!(m.counted("lingers", None), 0);
}

/// B16: a look of one step has no item. The sender gives no place that the look does not
/// have, and the machine gives the zero of the type to each missing place. So a swap to
/// room for one item removes a place that is zero: it runs, and the play stays.
#[test]
fn b16_a_place_that_the_look_does_not_use_is_zero() {
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let word = tagged(
        "word",
        rec(&[("field", int(0u64)), ("value", int(65535u64))]),
    );
    let look = vm_reference::today::plain_look(TREE, 0, 1, false, vec![word]);
    run(&mut m, 10, vec![start(0, 0, look)]);
    let tree = Tree { items: 1, ..TREE };
    let small = engine("b", Sizes { tree, ..SIZES }, &two(FADES));
    let frame = swap(&mut m, 20, small, &[DROPS]);
    assert_eq!((refused(&m, "refused-swap"), part(&m)), (0, ""));
    assert_eq!(frame[0], (255, Tag::Source(0)));
}

/// A program with one byte field on channel 0, and one port of `places` switches. The
/// field is 255 when the first switch is on.
fn lamp(name: &str, places: u8) -> String {
    format!(
        "(program {name} (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port mask (arr {places} bool))
  (block k (cell lit (arr {places} bool) (build i {places} false)) (on mask x (set lit x)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (if (at (cell k lit) 0) 65280 0)))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))\n"
    )
}

/// B19: a held item of one place, for the time 40. A swap to a port of two places gives it
/// the zero in its last place (part V). The swap back to the first program cuts that place:
/// a place that goes must be the zero of its type, as for a cell (R4). The item runs at its
/// time. A last place that is not the zero refuses the swap with `held`, as before.
#[test]
fn b19_a_swap_back_to_a_narrow_port_cuts_the_zero_of_a_held_item() {
    let text = lamp("v1", 1)
        + &lamp("v2", 2)
        + "(start v1)
        (wake 10 (queue 3 (bundle 5 40 (mask (arr true)))))
        (wake 20 (queue 2 (swap 15 1 v1 v2 (k lit (convert (build i 2 false))))))
        (reports (1 runs))
        (wake 30 (queue 2 (swap 25 2 v2 v1 (k lit (convert (build i 1 false))))))
        (reports (2 runs)) (count refused-swap 0)
        (wake 35) (frame (0 0))
        (wake 50) (frame (0 255))";
    if let Err(false_line) = vm_reference::scenario::run(&text) {
        panic!("{false_line}");
    }
    let text = lamp("v1", 1)
        + &lamp("v2", 2)
        + "(start v2)
        (wake 10 (queue 3 (bundle 5 40 (mask (arr true true)))))
        (wake 20 (queue 2 (swap 15 1 v2 v1 (k lit (convert (build i 1 false))))))
        (reports (1 refused)) (count refused-swap 1)
        (trace (2 1 refused-swap held) (frame))
        (wake 50) (frame (0 255))";
    if let Err(false_line) = vm_reference::scenario::run(&text) {
        panic!("{false_line}");
    }
}

/// B09: two outputs owe a tap of channel 0. A hold of channel 1 keeps one place for its
/// release, and 255 commands take each other place of the 256. Output 1 is removed in that
/// wake. The report queue has its own places: the report is taken, and the linger ends
/// when output 0 takes its frame. In a command queue the same report is refused with
/// `full`, and the tap never ends: that was the defect.
#[test]
fn b09_a_full_command_queue_refuses_no_report_of_an_output() {
    let wide = Sizes {
        outputs: 2,
        ..SIZES
    };
    let item = |port: &str, value: Value, owes: Option<(String, Value)>| Entry::Item {
        stamp: 0,
        port: port.to_string(),
        value,
        owes,
    };
    let set = |channel: u64, byte: u64| rec(&[("channel", int(channel)), ("byte", int(byte))]);
    let attached = |o: u64| {
        tagged(
            "attached",
            rec(&[("output", int(o)), ("stay", int(0u64)), ("run", int(1u64))]),
        )
    };
    let taken = || {
        let result = tagged("accepted", int(101 * MS as u64));
        item("output", report(0, 2, 100, result), None)
    };
    let removed = || item("output", tagged("removed", int(1u64)), None);
    let full = || -> Vec<Entry> {
        (0..255)
            .map(|_| item("set-channel", set(1, 9), None))
            .collect()
    };
    let begin = || {
        let mut m = Machine::start(engine("a", wide, &two(FADES)), 8);
        let reports = vec![
            item("output", attached(0), None),
            item("output", attached(1), None),
        ];
        m.wake(10, vec![(REPORTS, reports)]).unwrap();
        let hold = item(
            "set-channel",
            set(1, 9),
            Some(("release-channel".into(), int(1u64))),
        );
        let tap = vec![
            hold,
            item("set-channel", set(0, 200), None),
            item("release-channel", int(0u64), None),
        ];
        assert_eq!(
            m.wake(100 * MS, vec![(5, tap)]).unwrap()[0],
            (200, Tag::Raw)
        );
        m
    };
    let mut m = begin();
    m.wake(110 * MS, vec![(5, full()), (REPORTS, vec![removed()])])
        .unwrap();
    assert_eq!(refused(&m, "refused-item"), 0);
    let frame = m.wake(120 * MS, vec![(REPORTS, vec![taken()])]).unwrap();
    assert_eq!(frame[0], (0, Tag::Rest));
    // The same report in a command queue finds no place.
    let mut m = begin();
    m.wake(110 * MS, vec![(5, full()), (6, vec![removed()])])
        .unwrap();
    assert_eq!((refused(&m, "refused-item"), reason(&m)), (1, "full"));
    m.wake(120 * MS, vec![(6, vec![taken()])]).unwrap();
    assert_eq!(m.wake(1000 * MS, Vec::new()).unwrap()[0], (200, Tag::Raw));
    // A cutoff takes 64 reports, even with a full command queue. An adapter keeps any
    // reports that it could not yet publish and gives them to the queue in order.
    let mut m = begin();
    let many = |n: usize| -> Vec<Entry> { (0..n).map(|_| removed()).collect() };
    let mut reports = many(MOST_REPORTS + 3);
    let later = reports.split_off(MOST_REPORTS);
    m.wake(110 * MS, vec![(5, full()), (REPORTS, reports)])
        .unwrap();
    assert_eq!(refused(&m, "refused-item"), 0);
    assert_eq!(refused(&m, "dropped-report"), 0);
    let records = m.trace.iter().filter(|r| r.from.queue == REPORTS).count();
    assert_eq!(records, MOST_REPORTS);
    m.wake(115 * MS, vec![(REPORTS, later)]).unwrap();
    let serials: Vec<_> = m
        .trace
        .iter()
        .filter(|r| r.from.queue == REPORTS)
        .map(|r| r.from.serial)
        .collect();
    assert_eq!(serials, [67, 68, 69]);
    // A bundle and a hold are not reports.
    let bundle = Entry::Bundle {
        owes: Default::default(),
        stamp: 0,
        tag: None,
        items: Vec::new(),
    };
    let hold = item(
        "set-channel",
        set(1, 9),
        Some(("release-channel".into(), int(1u64))),
    );
    m.wake(130 * MS, vec![(REPORTS, vec![bundle, hold])])
        .unwrap();
    assert_eq!(
        (refused(&m, "refused-bundle"), refused(&m, "refused-item")),
        (1, 1)
    );
    assert_eq!(reason(&m), "queue");
}

/// The start of `start`, for the pad with this number.
fn pad((port, value): (String, Value), number: u64) -> (String, Value) {
    let Value::Rec(mut parts) = value else {
        panic!("a start is a record");
    };
    for part in &mut parts {
        if part.0 == "number" {
            part.1 = int(number);
        }
    }
    (port, Value::Rec(parts))
}

/// A released play keeps its slot. Only a new press of its pad may end it.
#[test]
fn r7_15_a_new_press_ends_only_the_linger_of_its_own_pad() {
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let link = rec(&[
        ("output", int(0u64)),
        ("stay", int(0u64)),
        ("run", int(1u64)),
    ]);
    run(&mut m, 0, vec![("output".into(), tagged("attached", link))]);
    let id = rec(&[("slot", int(0u64)), ("generation", int(0u64))]);
    let other = Look {
        fields: vec![Some(1)],
        ..step(65535)
    };
    let items = vec![
        start(0, 0, value(&step(65535), TREE)),
        ("release".into(), id),
        pad(start(0, 1, value(&other, TREE)), 8),
    ];
    let frame = run(&mut m, 1, items);
    assert_eq!(
        (frame[0], frame[1], reason(&m)),
        ((255, Tag::Source(0)), (0, Tag::Rest), "slot")
    );
    let frame = run(&mut m, 2, vec![start(1, 1, value(&other, TREE))]);
    assert_eq!(frame, [(0, Tag::Rest), (255, Tag::Source(1))]);
    assert_eq!(m.counted("excused", Some(0)), 0);
}

/// Both slots owe a zero-stay output its first frame. Waiting for the stay time
/// cannot help: no frame has been accepted. Growth and start have one cutoff.
#[test]
fn r7_16_all_slots_owed_start_in_the_growth_frame_or_name_the_show_limit() {
    use vm_reference::today::{DeskPlace, place_press};
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let link = rec(&[
        ("output", int(0u64)),
        ("stay", int(0u64)),
        ("run", int(1u64)),
    ]);
    run(&mut m, 0, vec![("output".into(), tagged("attached", link))]);
    let mut taps = vec![];
    for i in 0..2u64 {
        taps.push(pad(start(i, 0, value(&step(65535), TREE)), 7 + i));
        taps.push((
            "release".into(),
            rec(&[("slot", int(i)), ("generation", int(0u64))]),
        ));
    }
    run(&mut m, 1, taps);
    let held = &m.cells[&("sources".into(), "slots".into())];
    assert_eq!(place_press(held, 8, 2), DeskPlace::Use(1));
    assert_eq!(
        place_press(held, 9, 2),
        DeskPlace::Refused("show-play-limit")
    );
    let DeskPlace::Grow(slot) = place_press(held, 9, 3) else {
        panic!("the desk must grow")
    };
    let to = engine(
        "b",
        Sizes {
            plays: slot + 1,
            ..SIZES
        },
        &two(FADES),
    );
    let map: String = to
        .cell_types()
        .keys()
        .map(|(b, c)| {
            if c == "slots" {
                format!("({b} {c} (convert (build i plays (tag slot none))))")
            } else {
                format!("({b} {c} keep)")
            }
        })
        .collect();
    let prepared = prepare(&m.program, to, &sexp::parse(&map).unwrap(), 1, m.places).unwrap();
    assert!(m.publish(2, prepared).is_some());
    let other = Look {
        fields: vec![Some(1)],
        ..step(65535)
    };
    let frame = run(
        &mut m,
        2,
        vec![pad(start(slot as u64, 1, value(&other, TREE)), 9)],
    );
    assert_eq!(frame, [(255, Tag::Source(1)), (255, Tag::Source(2))]);
    assert_eq!(
        m.log.iter().map(|r| r.what.as_str()).collect::<Vec<_>>(),
        ["swap", "start", "frame"]
    );
    assert_eq!(m.counted("excused", Some(0)), 0);
}

const BEAT: u64 = 1 << 32;

/// A sequence of two steps for field 0, each of `part` of a beat: `first`, then `second`.
fn pair(first: Option<u16>, second: Option<u16>, part: u64, usage: old::Use) -> Look {
    let item = |child: usize, end: u64| old::Item {
        child,
        end,
        settings: old::Use::default(),
        transition: 0,
    };
    Look {
        nodes: vec![
            old::Node::Step,
            old::Node::Step,
            old::Node::Sequence {
                first: 0,
                count: 2,
                measure: 2 * part,
            },
        ],
        items: vec![item(0, part), item(1, 2 * part)],
        root: 2,
        words: vec![first, second],
        // One binding for each node: the place of its first word.
        bindings: vec![Some((0, 1, 0)), Some((0, 1, 1)), Some((0, 1, 2))],
        fields: vec![Some(0)],
        usage,
    }
}

/// One part of a start with another value.
fn with_part((port, value): (String, Value), name: &str, to: Value) -> (String, Value) {
    let Value::Rec(mut parts) = value else {
        panic!("a start is a record");
    };
    for part in &mut parts {
        if part.0 == name {
            part.1 = to.clone();
        }
    }
    (port, Value::Rec(parts))
}

/// What an adapter says of the frame of the wake `number`, in run 1 of the output. Times in
/// ms. `t4` is the frame time: no rule of K7 reads it.
fn report(output: u64, number: u64, frame: i128, result: Value) -> Value {
    report_of(output, 1, number, frame * MS, frame * MS, result)
}
/// The same for each run, with the times in ns.
fn report_of(output: u64, run: u64, number: u64, frame: i128, t4: i128, result: Value) -> Value {
    let parts = [
        ("output", int(output)),
        ("run", int(run)),
        ("number", int(number)),
        ("frame", int(frame as u64)),
        ("t4", int(t4 as u64)),
        ("result", result),
        ("offered", Value::Arr(vec![Value::Bool(true)])),
    ];
    tagged("outcome", rec(&parts))
}
/// Output 0 took the frame of the wake `number`: the device write returned at `written`.
fn outcome(number: u64, frame: i128, written: i128) -> Vec<(String, Value)> {
    let result = tagged("accepted", int((written * MS) as u64));
    vec![("output".to_string(), report(0, number, frame, result))]
}

#[test]
fn removing_the_output_before_the_first_offered_step_counts_no_lost_tap() {
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let attached = rec(&[("output", int(0)), ("stay", int(0)), ("run", int(1))]);
    run(
        &mut m,
        10,
        vec![("output".into(), tagged("attached", attached))],
    );
    let look = pair(None, Some(65535), BEAT / 16, old::Use::default());
    run(&mut m, 100 * MS, vec![start(0, 0, value(&look, TREE))]);
    run(
        &mut m,
        101 * MS,
        vec![("output".into(), tagged("removed", int(0)))],
    );
    let id = rec(&[("slot", int(0)), ("generation", int(0))]);
    assert_eq!(
        run(&mut m, 102 * MS, vec![("release".into(), id)])[0],
        (0, Tag::Rest)
    );
    assert_eq!(
        (m.counted("excused", Some(0)), m.counted("lingers", None)),
        (0, 0)
    );
}

/// The first row is empty and Keep releases the play before any frame with a word.
/// It owes nothing. A later part of its loop cannot make it reappear (R7-13).
#[test]
fn b01_a_frame_with_no_word_of_the_play_carries_no_press() {
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let attached = rec(&[
        ("output", int(0u64)),
        ("stay", int(0u64)),
        ("run", int(1u64)),
    ]);
    run(
        &mut m,
        10,
        vec![("output".into(), tagged("attached", attached))],
    );
    let look = pair(None, Some(65_535), BEAT / 16, old::Use::default());
    let id = rec(&[("slot", int(0u64)), ("generation", int(0u64))]);
    let items = vec![start(0, 0, value(&look, TREE)), ("keep".to_string(), id)];
    assert_eq!(run(&mut m, 100 * MS, items)[0], (0, Tag::Rest));
    assert_eq!(
        run(&mut m, 125 * MS, outcome(2, 100, 101))[0],
        (0, Tag::Rest)
    );
    assert_eq!(
        run(&mut m, 150 * MS, outcome(3, 125, 126))[0],
        (0, Tag::Rest)
    );
    assert_eq!(
        run(&mut m, 175 * MS, outcome(4, 150, 151))[0],
        (0, Tag::Rest)
    );
    assert_eq!(
        (m.counted("lingers", None), m.counted("excused", Some(0))),
        (0, 0)
    );
    // A look with no word at all owes nothing: Keep lets it go, and it does not linger.
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let attached = rec(&[
        ("output", int(0u64)),
        ("stay", int(0u64)),
        ("run", int(1u64)),
    ]);
    run(
        &mut m,
        10,
        vec![("output".into(), tagged("attached", attached))],
    );
    let dark = pair(None, None, BEAT / 16, old::Use::default());
    let id = rec(&[("slot", int(0u64)), ("generation", int(0u64))]);
    let items = vec![start(0, 0, value(&dark, TREE)), ("keep".to_string(), id)];
    run(&mut m, 100 * MS, items);
    let none = tagged("none", rec(&[]));
    let cell = |name: &str| m.cells[&("sources".to_string(), name.to_string())].clone();
    assert_eq!(cell("slots"), Value::Arr(vec![none.clone(), none]));
    assert_eq!(m.counted("lingers", None), 0);
}

/// B02: a look that plays once: 255 and then 0, each for one part in 64 of a beat (7.56 ms).
/// It starts at 100 ms and ends at 115.12 ms. The pad is Manual, so the play goes at its
/// end. The output has a stay of 50 ms, and it took the frame of 100 ms at 101 ms. The play
/// lingers with the row of its press time, 255, until 151 ms. Before the change it showed
/// its end.
#[test]
fn b02_a_play_that_lingers_after_its_end_shows_the_row_of_its_press_time() {
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let attached = rec(&[
        ("output", int(0u64)),
        ("stay", int(50 * MS as u64)),
        ("run", int(1u64)),
    ]);
    run(
        &mut m,
        10,
        vec![("output".into(), tagged("attached", attached))],
    );
    let once = old::Use {
        repeat: old::Repeat::Once,
        ..old::Use::default()
    };
    let look = pair(Some(65_535), Some(0), BEAT / 64, once);
    let manual = with_part(start(0, 0, value(&look, TREE)), "rank", int(2u64));
    assert_eq!(
        run(&mut m, 100 * MS, vec![manual])[0],
        (255, Tag::Source(0))
    );
    assert_eq!(
        run(&mut m, 125 * MS, outcome(2, 100, 101))[0],
        (255, Tag::Source(0))
    );
    assert_eq!(run(&mut m, 150 * MS, Vec::new())[0], (255, Tag::Source(0)));
    assert_eq!(run(&mut m, 151 * MS, Vec::new())[0], (0, Tag::Rest));
    let lingers = int(m.counted("lingers", None));
    assert_eq!(lingers, int(1u64));
}

/// B06: two wakes have the frame time 100 ms. The output serves the first one, which is
/// dark. The tap comes in the second one. The outcome of the first frame is not the
/// outcome of a frame with the press: the play lingers until the outcome of the frame of
/// 125 ms. Before the change the outcome named its frame by the frame time only, and the
/// outcome of the dark frame ended the linger: no light.
#[test]
fn b06_an_outcome_names_its_frame_by_the_number_of_the_wake() {
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let attached = rec(&[
        ("output", int(0u64)),
        ("stay", int(0u64)),
        ("run", int(1u64)),
    ]);
    run(
        &mut m,
        10,
        vec![("output".into(), tagged("attached", attached))],
    );
    assert_eq!(run(&mut m, 100 * MS, Vec::new())[0], (0, Tag::Rest));
    let id = rec(&[("slot", int(0u64)), ("generation", int(0u64))]);
    let tap = vec![
        start(0, 0, value(&step(65_535), TREE)),
        ("release".to_string(), id),
    ];
    assert_eq!(run(&mut m, 100 * MS, tap)[0], (255, Tag::Source(0)));
    // Wake 2 made the dark frame, and wake 3 took the tap. Wake 4 makes the frame of 125 ms.
    assert_eq!(
        run(&mut m, 125 * MS, outcome(2, 100, 101))[0],
        (255, Tag::Source(0))
    );
    assert_eq!(
        run(&mut m, 150 * MS, outcome(4, 125, 126))[0],
        (0, Tag::Rest)
    );
    let lingers = int(m.counted("lingers", None));
    assert_eq!(lingers, int(1u64));
}

/// B20: the outcome of a frame has the result as the adapter has it, the run of the output,
/// the number of the frame, the frame time and `t4`.
#[test]
fn b20_an_outcome_keeps_what_the_adapter_knows_of_the_frame() {
    let output = |part: Value| vec![("output".to_string(), part)];
    let attached = |run: u64| {
        let parts = [
            ("output", int(0u64)),
            ("stay", int(50 * MS as u64)),
            ("run", int(run)),
        ];
        output(tagged("attached", rec(&parts)))
    };
    let tap = || {
        let set = rec(&[("channel", int(0u64)), ("byte", int(200u64))]);
        vec![
            ("set-channel".to_string(), set),
            ("release-channel".to_string(), int(0u64)),
        ]
    };
    let excused = |m: &Machine| Value::Arr(vec![int(m.counted("excused", Some(0)))]);
    // Nobody listens: no node lists the universe (Art-Net), and nothing was sent. No device
    // got the frame with the press: the obligation is excused at once, and it is counted.
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    run(&mut m, 10, attached(1));
    assert_eq!(run(&mut m, 100 * MS, tap())[0], (200, Tag::Raw));
    let nobody = report(0, 2, 100, tagged("nobody-listens", rec(&[])));
    assert_eq!(run(&mut m, 110 * MS, output(nobody))[0], (0, Tag::Rest));
    assert_eq!(excused(&m), Value::Arr(vec![int(1u64)]));
    // The output has run 2. An outcome of run 1 is of another device: it carries no press,
    // and the hold lingers. The outcome of run 2 carries it: the linger ends 50 ms after
    // the write.
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    run(&mut m, 10, attached(1));
    run(&mut m, 50 * MS, attached(2));
    assert_eq!(run(&mut m, 100 * MS, tap())[0], (200, Tag::Raw));
    let taken = |run: u64| {
        let result = tagged("accepted", int(101 * MS as u64));
        output(report_of(0, run, 3, 100 * MS, 100 * MS, result))
    };
    run(&mut m, 110 * MS, taken(1));
    assert_eq!(run(&mut m, 200 * MS, Vec::new())[0], (200, Tag::Raw));
    assert_eq!(run(&mut m, 210 * MS, taken(2))[0], (0, Tag::Rest));
    assert_eq!(excused(&m), Value::Arr(vec![int(0u64)]));
    // Two frames that the port thread of a DMX USB Pro wrote at one time, 101 ms: two
    // different items, and the port takes both.
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    run(&mut m, 10, attached(1));
    run(&mut m, 100 * MS, Vec::new());
    run(&mut m, 100 * MS, Vec::new());
    let written = || tagged("accepted", int(101 * MS as u64));
    let first = report_of(0, 1, 2, 100 * MS, 100_100_000, written());
    let second = report_of(0, 1, 3, 100 * MS, 100_800_000, written());
    assert_ne!(first, second);
    let both = vec![
        ("output".to_string(), first),
        ("output".to_string(), second),
    ];
    run(&mut m, 125 * MS, both);
    let taken = m.trace.iter().filter(|r| r.what == "output").count();
    assert_eq!((taken, refused(&m, "refused-item")), (2, 0));
}

/// B17: a tap of a raw channel at 100 ms, with two outputs. Output 1 is attached, and it
/// is removed at 120 ms: its obligation was open, so the count `excused` of output 1 is 1.
/// The counts are counts of the machine and no cell has them. So a swap to one output has
/// room, and each count stays, also the count of the output that the new program does not
/// have. With the counts in cells, this swap was refused: `room`, `raw excused 1`.
#[test]
fn b17_a_count_of_an_output_that_is_gone_refuses_no_swap() {
    let wide = Sizes {
        outputs: 2,
        ..SIZES
    };
    let output = |part: Value| vec![("output".to_string(), part)];
    let mut m = Machine::start(engine("a", wide, &two(FADES)), 8);
    let attached = rec(&[
        ("output", int(1u64)),
        ("stay", int(50 * MS as u64)),
        ("run", int(1u64)),
    ]);
    run(&mut m, 10, output(tagged("attached", attached)));
    let set = rec(&[("channel", int(0u64)), ("byte", int(200u64))]);
    let tap = vec![
        ("set-channel".to_string(), set),
        ("release-channel".to_string(), int(0u64)),
    ];
    assert_eq!(run(&mut m, 100 * MS, tap)[0], (200, Tag::Raw));
    let frame = run(&mut m, 120 * MS, output(tagged("removed", int(1u64))));
    assert_eq!(frame[0], (0, Tag::Rest));
    let counts = |m: &Machine| {
        (
            m.counted("lingers", None),
            [0, 1].map(|o| m.counted("excused", Some(o))),
        )
    };
    assert_eq!(counts(&m), (1, [0, 1]));
    swap(&mut m, 130 * MS, engine("b", SIZES, &two(FADES)), &FEWER);
    assert_eq!((refused(&m, "refused-swap"), part(&m)), (0, ""));
    assert_eq!(counts(&m), (1, [0, 1]));
    // The new program adds to the same counts.
    let attached = rec(&[
        ("output", int(0u64)),
        ("stay", int(50 * MS as u64)),
        ("run", int(1u64)),
    ]);
    run(&mut m, 140 * MS, output(tagged("attached", attached)));
    let set = rec(&[("channel", int(0u64)), ("byte", int(200u64))]);
    let tap = vec![
        ("set-channel".to_string(), set),
        ("release-channel".to_string(), int(0u64)),
    ];
    assert_eq!(run(&mut m, 150 * MS, tap)[0], (200, Tag::Raw));
    run(&mut m, 160 * MS, output(tagged("removed", int(0u64))));
    assert_eq!(counts(&m), (2, [1, 1]));
    // No cell of the engine program has a count.
    assert!(
        m.cells
            .keys()
            .all(|(_, cell)| cell != "lingers" && cell != "excused")
    );
}

/// B17, the statement `count` in the machine. A count is kept exactly when the cells of
/// its instant are kept: not in a frame instant, not in an entry that the program
/// refuses, not in the step of a swap that is refused. A swap keeps each count.
#[test]
fn b17_a_count_is_kept_when_the_cells_of_its_instant_are_kept() {
    let program = |name: &str, pair: u8, more: &str| {
        format!(
            "(program {name} (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port level (int 0 255)) (port lock bool) (port mark (int 0 9))
  (block k (cell level (int 0 255) 0) (cell locked bool false) (cell pair (arr {pair} (int 0 9)) (build i {pair} 0))
    (each (count seen 1))
    (on lock x (set locked x))
    (on level x {more} (count (by-lock (if (cell locked) 1 0)) x) (set level x)
      (if (cell locked) ((refuse locked)) ()))
    (on mark x (set (pair (at (- {pair} 1))) x)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell k level))))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))\n"
        )
    };
    let text = program("p", 2, "(count levels 1)")
        + &program("q", 1, "")
        + "(start p)
        (wake 10 (queue 3 (item 5 level 50))) (frame (0 50))
        (count seen 1) (count levels 1) (count by-lock 0 50) (count by-lock 1 0)
        (wake 20) (count seen 1)
        (wake 30 (queue 3 (item 25 lock true) (item 26 level 60))) (frame (0 50))
        (trace (3 2 lock) (3 3 refused-item locked) (frame))
        (count seen 2) (count levels 1) (count by-lock 1 0)
        (wake 40 (queue 3 (bundle 35 now (lock false) (level 70) (lock true) (level 80))))
        (trace (3 4 refused-bundle locked) (frame)) (frame (0 50))
        (count seen 2) (count levels 1) (count by-lock 0 50)
        (wake 50 (queue 3 (bundle 45 now (lock false) (level 70)))) (frame (0 70))
        (count seen 4) (count levels 2) (count by-lock 0 120)
        (wake 60 (queue 3 (item 55 mark 5)))
        (count seen 5)
        (wake 70 (queue 2 (swap 65 1 p q (k level keep) (k locked keep) (k pair (convert (arr 0))))))
        (trace (2 1 refused-swap room k pair 1) (frame)) (count seen 5)
        (wake 75 (queue 3 (item 72 mark 0))) (count seen 6)
        (wake 80 (queue 2 (swap 76 2 p q (k level keep) (k locked keep) (k pair (convert (arr 0))))))
        (trace (2 2 swap) (frame)) (frame (0 70))
        (count seen 7) (count levels 2) (count by-lock 0 120)
        (wake 90 (queue 3 (item 85 level 5))) (frame (0 5))
        (count seen 8) (count levels 2) (count by-lock 0 125)
        (refused-part machine (block b (cell c bool true) (each (count late 1))))
        (refused-part number (block b (cell c bool true) (each (count n (- 0 1)))))
        (refused-part number (block b (cell c bool true) (each (count n (cell c)))))
        (refused-part index (block b (cell c bool true) (each (count (n (- 0 1)) 1))))
        (refused-part place (block b (cell c bool true) (each (count (n 0 0) 1))))
        (refused-part statement (block b (cell c bool true) (each (count n))))";
    if let Err(false_line) = vm_reference::scenario::run(&text) {
        panic!("{false_line}");
    }
    // The count of the refusal of `level 60`, by hand. The instant 1, the value 1. `each`:
    // `count` 1. The `on` part: `count` 1, with its index: `if` 1 and the read of the
    // cell 1; `set` 1 + 1; `if` 1 with its test 1; `refuse` 1. That is 11. To put the
    // entry back: 1 for each `count` that ran, 2, and 1 + 1 for `level`. So 15.
    let p = program::load(&sexp::parse(&program("p", 2, "")).unwrap()[0]).unwrap();
    assert_eq!(p.counts.values().sum::<u128>(), 1 + 2);
    let mut m = Machine::start(p, 8);
    run(
        &mut m,
        10,
        vec![
            ("lock".into(), Value::Bool(true)),
            ("level".into(), int(60u64)),
        ],
    );
    assert_eq!(
        (m.trace[1].why, m.trace[1].count, m.now),
        ("locked", 15, 10)
    );
}

/// The wake at `now` takes each item with its own stamp. The times are in ms.
fn stamped(m: &mut Machine, now: i128, items: Vec<(i128, (String, Value))>) -> Vec<(u8, Tag)> {
    let entries = items
        .into_iter()
        .map(|(stamp, (port, value))| Entry::Item {
            stamp: stamp * MS,
            port,
            value,
            owes: None,
        })
        .collect();
    m.wake(now * MS, vec![(5, entries)]).unwrap()
}

/// B08: a raw hold of 200 at 100 ms. The output has a stay of 50 ms, and it took the frame
/// of 100 ms at 101 ms: the obligation is `Carried` to 151 ms. The device goes at 130 ms: it
/// did not have the tap for its stay time. The wake of 160 ms takes that report. Before the
/// change the hold went at the frame time 160 ms, before the report, and the count was 0.
#[test]
fn b08_an_output_that_goes_is_settled_at_the_time_of_its_report() {
    let tap = || {
        let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
        let attached = rec(&[
            ("output", int(0u64)),
            ("stay", int(50 * MS as u64)),
            ("run", int(1u64)),
        ]);
        run(
            &mut m,
            10,
            vec![("output".into(), tagged("attached", attached))],
        );
        let set = rec(&[("channel", int(0u64)), ("byte", int(200u64))]);
        run(&mut m, 100 * MS, vec![("set-channel".to_string(), set)]);
        run(&mut m, 110 * MS, outcome(2, 100, 101));
        m
    };
    let release = || ("release-channel".to_string(), int(0u64));
    let removed = || ("output".to_string(), tagged("removed", int(0u64)));
    let counts = |m: &Machine| (m.counted("lingers", None), m.counted("excused", Some(0)));
    let held = |m: &Machine| {
        let Value::Arr(holds) = &m.cells[&("raw".to_string(), "held".to_string())] else {
            panic!("the holds are a list");
        };
        holds[0] != tagged("none", rec(&[]))
    };
    let rest = (0, Tag::Rest);
    // The release is in the frame of 125 ms: the hold lingers. The device goes at 130 ms.
    let mut m = tap();
    assert_eq!(run(&mut m, 125 * MS, vec![release()])[0], (200, Tag::Raw));
    assert_eq!(stamped(&mut m, 160, vec![(130, removed())])[0], rest);
    assert_eq!(counts(&m), (1, 1));
    // The release and the report come in the wake of 160 ms. No frame shows the hold after
    // its release: no linger. The tap is counted for the output.
    let mut m = tap();
    let frame = stamped(&mut m, 160, vec![(125, release()), (130, removed())]);
    assert_eq!((frame[0], counts(&m)), (rest, (0, 1)));
    // The report comes one wake after a command with a later stamp. The hold is in its
    // cell until then, and no frame shows it.
    let mut m = tap();
    assert_eq!(stamped(&mut m, 160, vec![(155, release())])[0], rest);
    assert!(held(&m));
    stamped(&mut m, 175, vec![(130, removed())]);
    assert_eq!(counts(&m), (0, 1));
    run(&mut m, 180 * MS, vec![("master".to_string(), int(255u64))]);
    assert!(!held(&m));
    // The device goes at 155 ms, after the time of the obligation: it had the tap.
    let mut m = tap();
    stamped(&mut m, 160, vec![(125, release()), (155, removed())]);
    assert_eq!(counts(&m), (0, 0));
    // What proves the time 151 ms. Not a frame that `take` did not get: the frame of 125 ms
    // can still fail, and then the tap is counted. Not a result of another run.
    let dropped = |number: u64, frame: i128| {
        vec![(
            "output".to_string(),
            report(0, number, frame, tagged("not-called", rec(&[]))),
        )]
    };
    let mut m = tap();
    run(&mut m, 125 * MS, vec![release()]);
    run(&mut m, 160 * MS, Vec::new());
    run(&mut m, 170 * MS, dropped(5, 160));
    let other = report_of(
        0,
        2,
        5,
        160 * MS,
        161 * MS,
        tagged("accepted", int(161 * MS as u64)),
    );
    run(&mut m, 172 * MS, vec![("output".to_string(), other)]);
    run(&mut m, 174 * MS, vec![("master".to_string(), int(255u64))]);
    assert!(held(&m));
    let failed = report(0, 4, 125, tagged("failed", rec(&[])));
    run(&mut m, 180 * MS, vec![("output".to_string(), failed)]);
    assert_eq!(counts(&m), (1, 1));
    // A result of take at the deadline closes the obligation, even on a busy socket.
    // Silence also closes it; only silence before the deadline counts a missed tap.
    for (stamp, event, lost) in [
        (161, report(0, 5, 160, tagged("dropped", rec(&[]))), 0),
        (
            150,
            tagged(
                "silent",
                rec(&[
                    ("output", int(0u64)),
                    ("run", int(1u64)),
                    ("eligible", int((150 * MS) as u64)),
                    ("through", int((150 * MS) as u64)),
                ]),
            ),
            1,
        ),
        (
            151,
            tagged(
                "silent",
                rec(&[
                    ("output", int(0u64)),
                    ("run", int(1u64)),
                    ("eligible", int((151 * MS) as u64)),
                    ("through", int((151 * MS) as u64)),
                ]),
            ),
            0,
        ),
    ] {
        let mut m = tap();
        run(&mut m, 125 * MS, vec![release()]);
        stamped(&mut m, 170, vec![(stamp, ("output".into(), event))]);
        run(&mut m, 174 * MS, vec![("master".to_string(), int(255u64))]);
        assert!(!held(&m));
        assert_eq!(counts(&m), (1, lost));
    }
}

/// B10: a look of two steps that plays once. It starts at 100 ms and ends at 115.12 ms. The
/// output has a stay of 50 ms. The wake of 125 ms takes the result of the frame of 100 ms,
/// with the stamp 110 ms: the play is not at its end in that instant. The frame of 125 ms
/// shows the play after its end, and changes no cell. The next instant is at 175 ms, after
/// the time 151 ms of the obligation. Before the change the play went there and the count
/// was 0. The count does not read the frame times: a play that ends lingers when an
/// obligation is open at the first nanosecond of its end.
#[test]
fn b10_a_play_that_ends_between_two_instants_is_counted() {
    let play = |stay: u64| {
        let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
        let attached = rec(&[
            ("output", int(0u64)),
            ("stay", int(stay)),
            ("run", int(1u64)),
        ]);
        run(
            &mut m,
            10,
            vec![("output".into(), tagged("attached", attached))],
        );
        let once = old::Use {
            repeat: old::Repeat::Once,
            ..old::Use::default()
        };
        let look = pair(Some(65_535), Some(0), BEAT / 64, once);
        let manual = with_part(start(0, 0, value(&look, TREE)), "rank", int(2u64));
        run(&mut m, 100 * MS, vec![manual]);
        let taken = outcome(2, 100, 101).remove(0);
        let frame = stamped(&mut m, 125, vec![(110, taken)]);
        (m, frame[0])
    };
    let lingers = |m: &Machine| m.counted("lingers", None);
    let (mut m, frame) = play(50 * MS as u64);
    assert_eq!((frame, lingers(&m)), ((255, Tag::Source(0)), 0));
    let frame = run(&mut m, 175 * MS, outcome(3, 125, 126));
    assert_eq!((frame[0], lingers(&m)), ((0, Tag::Rest), 1));
    // A stay of 0: the obligation is met at 101 ms, before the end. No linger.
    let (mut m, frame) = play(0);
    assert_eq!(frame, (0, Tag::Rest));
    run(&mut m, 175 * MS, outcome(3, 125, 126));
    assert_eq!(lingers(&m), 0);
    // The end is at 115,120,967.74 ns: the first nanosecond of the end is 115,120,968.
    // An obligation with that time is met at the end. With 1 ns more it is open.
    let (mut m, _) = play(14_120_968);
    run(&mut m, 175 * MS, outcome(3, 125, 126));
    assert_eq!(lingers(&m), 0);
    let (mut m, _) = play(14_120_969);
    run(&mut m, 175 * MS, outcome(3, 125, 126));
    assert_eq!(lingers(&m), 1);
}

/// B15: a step gives 255 to field 0 and to field 1, from the words 0 and 1. The user
/// removes field 1. A swap that removes the field and makes the room of the words smaller
/// is refused: word 1 is in a place that goes, and the machine does not know that no field
/// reads it. The refusal changes nothing. The rule of the desk (part S, "Less room"): a swap
/// that changes the patch makes no size smaller. So the edit of the user runs at once. A
/// swap that only makes a size smaller is a swap of its own: it is refused while a play
/// has the word, and it runs after that.
#[test]
fn b15_a_change_of_the_patch_keeps_each_size_and_a_later_swap_makes_it_smaller() {
    let both = Look {
        words: vec![Some(65_535), Some(65_535)],
        bindings: vec![Some((0, 2, 0))],
        fields: vec![Some(0), Some(1)],
        ..step(0)
    };
    let one = format!("{TWO} (field 0 byte 0 {FADES}) (next 2)");
    let tree = Tree { words: 1, ..TREE };
    let small = Sizes { tree, ..SIZES };
    let lit = (255, Tag::Source(0));
    let playing = || {
        let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
        let frame = run(&mut m, 10, vec![start(0, 0, value(&both, TREE))]);
        assert_eq!(frame, vec![lit, lit]);
        m
    };
    // The scenario of the report: the two changes in one swap.
    let mut m = playing();
    let frame = swap(&mut m, 20, engine("b", small, &one), &[DROPS]);
    assert_eq!((refused(&m, "refused-swap"), reason(&m)), (1, "room"));
    assert_eq!(part(&m), "sources slots 0 some look tree words 1");
    assert_eq!(frame, vec![lit, lit]);
    // The change of the patch with each size as it is: it runs, and field 0 stays.
    let mut m = playing();
    let frame = swap(&mut m, 20, engine("b", SIZES, &one), &[]);
    assert_eq!(refused(&m, "refused-swap"), 0);
    assert_eq!(frame, vec![lit, (0, Tag::Rest)]);
    // Less room for the words, in a swap of its own: refused while the play has word 1.
    let frame = swap(&mut m, 30, engine("c", small, &one), &[DROPS]);
    assert_eq!((refused(&m, "refused-swap"), reason(&m)), (1, "room"));
    assert_eq!(part(&m), "sources slots 0 some look tree words 1");
    assert_eq!(frame, vec![lit, (0, Tag::Rest)]);
    // The play is released: the same swap runs.
    let id = rec(&[("slot", int(0u64)), ("generation", int(0u64))]);
    run(&mut m, 40, vec![("release".to_string(), id)]);
    swap(&mut m, 50, engine("c", small, &one), &[DROPS]);
    assert_eq!(refused(&m, "refused-swap"), 1);
    assert_eq!(m.reports.last().map(|r| r.2), Some("runs"));
}

#[test]
fn r7_18_discarded_places_use_the_old_zero() {
    let old = lamp("a", 2)
        .replace("(port mask (arr 2 bool))", "(port mask (arr 2 (int 1 9)))")
        .replace("(set lit x)", "(set lit (arr true true))");
    let new = lamp("b", 1)
        .replace("(port mask (arr 1 bool))", "(port mask (arr 1 (int 2 9)))")
        .replace("(set lit x)", "(set lit (arr true))");
    for (tail, result) in [(1, "runs"), (2, "refused")] {
        let text = format!(
            "{old}{new}(start a) (wake 10 (queue 3 (bundle 5 40 (mask (arr 3 {tail}))))) (wake 20 (queue 2 (swap 15 1 a b (k lit (convert (arr false)))))) (reports (1 {result})) (wake 40) (frame (0 255))"
        );
        vm_reference::scenario::run(&text).unwrap();
    }
}

#[test]
fn r7_19_count_indices_fit_the_report() {
    let text = lamp("p", 1)
        + "(start p) (refused-part index (block b (cell c bool true) (each (count (n 18446744073709551616) 1))))";
    vm_reference::scenario::run(&text).unwrap();
}

#[test]
fn r7_20_reports_call_only_the_literal_output_port() {
    let text = lamp("p", 1)
        + "(start p) (wake 1 (queue reports (item 1 mask (arr true)) (item 1 m* (arr true)))) (frame (0 0)) (trace (4294967295 1 refused-item queue) (4294967295 2 refused-item queue) (frame))";
    vm_reference::scenario::run(&text).unwrap();
}

#[test]
fn r7_21_the_trace_keeps_the_item_before_padding_or_a_swap() {
    let load = |name, n| program::load(&sexp::parse(&lamp(name, n)).unwrap()[0]).unwrap();
    let mut m = Machine::start(load("a", 2), 4);
    let short = Value::Arr(vec![Value::Bool(true)]);
    run(&mut m, 1, vec![("mask".into(), short.clone())]);
    assert_eq!(m.log[0].value.as_ref(), Some(&short));
    let bundle = Entry::Bundle {
        stamp: 2,
        tag: Some(5),
        items: vec![
            ("m*".into(), short.clone()),
            ("mask".into(), Value::Arr(vec![])),
        ],
        owes: Default::default(),
    };
    m.wake(2, vec![(5, vec![bundle])]).unwrap();
    swap(
        &mut m,
        3,
        load("b", 3),
        &[("k", "lit", "(build i 3 false)")],
    );
    m.wake(5, vec![]).unwrap();
    assert_eq!(
        (&m.log[0].value, &m.log[1].value),
        (&Some(short), &Some(Value::Arr(vec![])))
    );
}

#[test]
fn r7_14_a_beat_at_removal_uses_the_attachments_before_the_report() {
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let link = rec(&[
        ("output", int(0u64)),
        ("stay", int(0u64)),
        ("run", int(1u64)),
    ]);
    run(&mut m, 0, vec![("output".into(), tagged("attached", link))]);
    let next = with_part(start(0, 0, value(&step(65535), TREE)), "when", int(1u64));
    run(&mut m, 100 * MS, vec![next]);
    run(
        &mut m,
        500 * MS,
        vec![("output".into(), tagged("removed", int(0u64)))],
    );
    assert_eq!(m.counted("excused", Some(0)), 1);
}

fn tap_machine(stay_ms: u64) -> Machine {
    let mut m = Machine::start(engine("a", SIZES, &two(FADES)), 8);
    let attached = rec(&[
        ("output", int(0u64)),
        ("stay", int(stay_ms * MS as u64)),
        ("run", int(1u64)),
    ]);
    run(
        &mut m,
        10,
        vec![("output".into(), tagged("attached", attached))],
    );
    m
}
fn let_go() -> (String, Value) {
    (
        "release".into(),
        rec(&[("slot", int(0u64)), ("generation", int(0u64))]),
    )
}
fn manual(look: &Look) -> (String, Value) {
    with_part(start(0, 0, value(look, TREE)), "rank", int(2u64))
}
/// A frame box copies the evidence before the next frame. The report stamp is the write time.
fn receipt(m: &Machine, frame: i128, write: i128) -> Entry {
    let Value::Variant(tag, data) = report_of(
        0,
        1,
        m.n,
        frame * MS,
        write * MS,
        tagged("accepted", int((write * MS) as u64)),
    ) else {
        unreachable!()
    };
    let (_, data) = with_part(
        (String::new(), *data),
        "offered",
        Value::Arr(m.offered.iter().copied().map(Value::Bool).collect()),
    );
    Entry::Item {
        stamp: write * MS,
        port: "output".into(),
        value: tagged(&tag, data),
        owes: None,
    }
}
fn deliver(m: &mut Machine, at: i128, item: Entry) -> Vec<(u8, Tag)> {
    m.wake(at * MS, vec![(REPORTS, vec![item])]).unwrap()
}
#[test]
fn r7_11_a_delayed_result_keeps_the_offers_of_its_frame() {
    let mut m = tap_machine(0);
    let gaps = pair(None, Some(65_535), BEAT / 16, old::Use::default());
    assert_eq!(
        run(&mut m, 100 * MS, vec![manual(&gaps)])[0],
        (0, Tag::Rest)
    );
    let gap = receipt(&m, 100, 101);
    let plan = rec(&[
        ("slot", int(0u64)),
        ("generation", int(0u64)),
        ("look", value(&step(65_535), TREE)),
    ]);
    assert_eq!(run(&mut m, 101 * MS, vec![("plan".into(), plan)])[0].0, 255);
    let lit = receipt(&m, 101, 102);
    for t in 102..108 {
        assert_eq!(run(&mut m, t * MS, vec![])[0].0, 255);
    }
    run(&mut m, 120 * MS, vec![let_go()]);
    assert_eq!(deliver(&mut m, 125, gap)[0], (255, Tag::Source(0)));
    assert_eq!(deliver(&mut m, 130, lit)[0], (0, Tag::Rest));
}
#[test]
fn r7_12_a_released_loop_keeps_the_press_row() {
    let mut m = tap_machine(50);
    let pulse = pair(Some(65_535), None, BEAT / 32, old::Use::default());
    assert_eq!(
        run(&mut m, 100 * MS, vec![manual(&pulse), let_go()])[0].0,
        255
    );
    let lit = receipt(&m, 100, 101);
    assert_eq!(deliver(&mut m, 125, lit)[0], (255, Tag::Source(0)));
    assert_eq!(run(&mut m, 151 * MS, vec![])[0], (0, Tag::Rest));
}
#[test]
fn r7_13_the_first_nonempty_frame_can_be_between_empty_wakes() {
    let once = old::Use {
        repeat: old::Repeat::Once,
        ..old::Use::default()
    };
    let mut m = tap_machine(50);
    let look = pair(None, Some(65_535), BEAT / 32, once);
    assert_eq!(run(&mut m, 100 * MS, vec![manual(&look)])[0].0, 0);
    let cells = m.cells.clone();
    for (t, expected) in [(110, 0), (125, 255)] {
        assert_eq!(run(&mut m, t * MS, vec![])[0].0, expected);
        assert_eq!(cells, m.cells);
    }
    let lit = receipt(&m, 125, 126);
    assert_eq!(run(&mut m, 140 * MS, vec![])[0].0, 255);
    assert_eq!(cells, m.cells);
    assert_eq!(deliver(&mut m, 150, lit)[0].0, 255);
    assert_eq!(run(&mut m, 176 * MS, vec![])[0], (0, Tag::Rest));
}
#[test]
fn r7_09_removing_the_last_target_retires_the_tap() {
    let mut m = tap_machine(50);
    run(&mut m, 100 * MS, vec![manual(&step(65_535))]);
    let patch = format!("{TWO} (field 1 byte 1 {FADES}) (next 2)");
    swap(&mut m, 110 * MS, engine("b", SIZES, &patch), &[]);
    assert_eq!(run(&mut m, 125 * MS, vec![let_go()])[0], (0, Tag::Rest));
    let none = tagged("none", rec(&[]));
    assert_eq!(
        m.cells[&("sources".into(), "slots".into())],
        Value::Arr(vec![none; 2])
    );
    assert_eq!(m.counted("lingers", None), 0);
    let small = Sizes {
        tree: Tree { words: 1, ..TREE },
        ..SIZES
    };
    swap(&mut m, 200 * MS, engine("c", small, &patch), &[DROPS]);
    assert_eq!(m.reports.last().map(|r| r.2), Some("runs"));
}
#[test]
fn r7_05_a_late_receipt_decides_the_count_at_the_end() {
    for empty in [false, true] {
        for (stay, expected) in [(0, 0), (50, 1)] {
            let mut m = tap_machine(stay);
            let once = old::Use {
                repeat: old::Repeat::Once,
                ..old::Use::default()
            };
            run(
                &mut m,
                100 * MS,
                vec![manual(&pair(Some(65_535), Some(0), BEAT / 64, once))],
            );
            let lit = receipt(&m, 100, 101);
            if empty {
                run(&mut m, 125 * MS, vec![]);
            }
            deliver(&mut m, 150, lit);
            run(&mut m, 160 * MS, vec![("settle".into(), rec(&[]))]);
            assert_eq!(
                m.counted("lingers", None),
                expected,
                "empty={empty} stay={stay}"
            );
        }
    }
}

#[test]
fn a_refused_bundle_does_not_consume_the_first_row() {
    let mut m = tap_machine(50);
    let look = pair(None, Some(65535), BEAT / 32, old::Use::default());
    run(&mut m, 100 * MS, vec![manual(&look)]);
    assert_eq!(run(&mut m, 125 * MS, vec![])[0].0, 255);
    let latch = ("blackout-latch".into(), Value::Bool(true));
    let identify = rec(&[
        (
            "on",
            Value::Arr(vec![tagged(
                "word",
                rec(&[("field", int(0u64)), ("value", int(65535u64))]),
            )]),
        ),
        ("off", Value::Arr(vec![])),
        ("half", int(1u64)),
        ("lasts", tagged("stays", rec(&[]))),
    ]);
    let bundle = Entry::Bundle {
        stamp: 135 * MS,
        tag: None,
        items: vec![latch, ("identify".into(), identify)],
        owes: Default::default(),
    };
    m.wake(135 * MS, vec![(5, vec![bundle])]).unwrap();
    assert_eq!(reason(&m), "blackout");
    assert_eq!(
        run(&mut m, 136 * MS, vec![let_go()])[0],
        (255, Tag::Source(0))
    );
}

#[test]
fn an_old_receipt_still_applies_after_a_swap_to_fewer_slots() {
    let mut m = tap_machine(0);
    run(&mut m, 100 * MS, vec![manual(&step(65_535)), let_go()]);
    let lit = receipt(&m, 100, 101);
    let smaller = Sizes { plays: 1, ..SIZES };
    swap(
        &mut m,
        105 * MS,
        engine("small", smaller, &two(FADES)),
        &[DROPS],
    );
    assert_eq!(m.program.name, "small");
    assert_eq!(deliver(&mut m, 110, lit)[0], (0, Tag::Rest));
    assert_eq!(refused(&m, "refused-item"), 0);
}

/// Prepare against a specific base on the desk, not against whatever runs at delivery.
fn desk_swap(base: &Program, to: Program, token: u64, shrink: bool) -> vm_reference::machine::Swap {
    let mut entries = Vec::new();
    for (b, c) in to.cell_types().keys() {
        if shrink && b == "sources" && c == "slots" {
            entries.push(format!("({b} {c} (convert {}))", DROPS.2));
        } else {
            entries.push(format!("({b} {c} keep)"));
        }
    }
    prepare(
        base,
        to,
        &sexp::parse(&entries.join(" ")).unwrap(),
        token,
        8,
    )
    .unwrap()
}

#[test]
fn r7_08_an_edit_waits_for_the_result_of_less_room_not_for_room_itself() {
    let patch = format!("{TWO} (field 0 byte 0 {FADES})");
    let moved = format!("{TWO} (field 0 byte 1 {FADES})");
    let small = Sizes {
        tree: Tree { words: 1, ..TREE },
        ..SIZES
    };
    for refuses in [true, false] {
        let old = engine("wide", SIZES, &patch);
        let smaller = engine("small", small, &patch);
        let mut m = Machine::start(old.clone(), 8);
        let mut look = step(65_535);
        if refuses {
            look.words = vec![None, Some(65_535)];
            look.bindings[0] = Some((0, 1, 1));
        }
        assert_eq!(run(&mut m, 11, vec![manual(&look)])[0].0, 255);
        let pending = vm_reference::today::LessRoom::publish(
            &mut m,
            12,
            &old,
            desk_swap(&old, smaller.clone(), 7, true),
        )
        .unwrap();
        // No second compaction can enter behind the first.
        assert!(
            vm_reference::today::LessRoom::publish(
                &mut m,
                12,
                &old,
                desk_swap(&old, smaller.clone(), 9, true)
            )
            .is_none()
        );
        // The person asks to move field 0 before the desk knows whether it has less room.
        let edit = &moved;
        assert!(pending.edit_base(&[]).is_none());
        assert!(
            pending
                .edit_base(&[(1, 6, "runs"), (2, 7, "refused")])
                .is_none()
        );
        m.wake(12, vec![]).unwrap();
        assert_eq!(
            m.reports,
            [(1, 7, if refuses { "refused" } else { "runs" })]
        );
        if refuses {
            assert_eq!(reason(&m), "room");
        }
        let base = pending.edit_base(&m.reports).unwrap();
        let sizes = if base.id == old.id { SIZES } else { small };
        m.publish(13, desk_swap(base, engine("edit", sizes, edit), 8, false))
            .unwrap();
        assert_eq!(
            m.wake(13, vec![]).unwrap(),
            [(0, Tag::Rest), (255, Tag::Source(0))]
        );
        assert_eq!(m.reports[0].2, "runs");
    }
}

#[test]
fn r7_10_reserved_words_change_the_work_of_one_receipt() {
    let measure = |words| {
        let sizes = Sizes {
            plays: 1,
            tree: Tree {
                words,
                ..Tree::one(1)
            },
            ..SIZES
        };
        let patch = format!("{TWO} (field 0 byte 0 {FADES})");
        let mut m = Machine::start(engine("room", sizes, &patch), 8);
        let attached = rec(&[
            ("output", int(0u64)),
            ("stay", int(0u64)),
            ("run", int(1u64)),
        ]);
        run(
            &mut m,
            10,
            vec![("output".into(), tagged("attached", attached))],
        );
        run(
            &mut m,
            100 * MS,
            vec![start(0, 0, value(&step(65_535), sizes.tree))],
        );
        let result = receipt(&m, 100, 101);
        assert_eq!(deliver(&mut m, 125, result)[0], (255, Tag::Source(0)));
        let cost = m.log.iter().find(|r| r.what == "output").unwrap().count;
        (
            m.program.memory.0,
            m.program.memory.1,
            cost,
            m.program.bound["output"],
        )
    };
    let (one, wide) = (measure(1), measure(16));
    assert!(wide.0 > one.0 && wide.1 > one.1);
    // Eligibility and silence evidence contribute to the bound. The receipt
    // checks the offered row at each width.
    assert_eq!((one.2, one.3), (1715, 979548));
    assert_eq!((wide.2, wide.3), (1880, 981618));
}
