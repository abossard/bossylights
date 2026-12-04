//! Round 4 of Phase 1 (`../rounds/phase-1-round-4.md`): one test for each break of part 2A
//! that the engine program corrects. Each expected byte is worked by hand on that page.

use vm_reference::kernel::Value;
use vm_reference::machine::{Entry, Machine, PROGRAMS, prepare};
use vm_reference::mix::Tag;
use vm_reference::program::Program;
use vm_reference::today::{Sizes, Tree, plain_look, text};
use vm_reference::{program, sexp};

fn int(n: u64) -> Value {
    Value::Int(n.into())
}
fn rec(parts: &[(&str, Value)]) -> Value {
    Value::Rec(
        parts
            .iter()
            .map(|(n, v)| (n.to_string(), v.clone()))
            .collect(),
    )
}
fn tagged(tag: &str, value: Value) -> Value {
    Value::Variant(tag.into(), Box::new(value))
}
fn none() -> Value {
    tagged("none", rec(&[]))
}
fn word(field: u64, value: u64) -> Value {
    tagged("word", rec(&[("field", int(field)), ("value", int(value))]))
}

const SIZES: Sizes = Sizes {
    plays: 2,
    grabs: 1,
    grab: 1,
    connections: 1,
    ids: 1,
    outputs: 1,
    tree: Tree::one(1),
};

fn engine(name: &str, space: u32, patch: &str, words: usize) -> Program {
    sized(name, SIZES, space, patch, words)
}

fn sized(name: &str, sizes: Sizes, space: u32, patch: &str, words: usize) -> Program {
    let sizes = Sizes {
        tree: Tree::one(words),
        grab: words,
        ..sizes
    };
    let text = text(name, sizes, space, patch, "../engine");
    program::load(&sexp::parse(&text).unwrap()[0]).unwrap()
}

/// A look of one step with these words, as a `start` item for a slot.
fn start(slot: u64, generation: u64, words: Vec<Value>) -> (String, Value) {
    let look = plain_look(Tree::one(words.len()), 0, 1, false, words);
    let value = rec(&[
        ("slot", int(slot)),
        ("generation", int(generation)),
        ("number", int(7 + slot)),
        ("rank", int(1)),
        ("when", int(0)),
        ("look", look),
    ]);
    ("start".into(), value)
}

fn give(m: &mut Machine, now: i128, items: Vec<(String, Value)>) -> Vec<(u8, Tag)> {
    let frame = run(m, now, items);
    assert_eq!(m.counts.get("refused-item").copied().unwrap_or(0), 0);
    frame
}

/// As `give`, for a machine that refused an item before.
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

/// A swap that keeps each cell.
fn swap(m: &mut Machine, now: i128, to: Program) -> Vec<(u8, Tag)> {
    let map: String = to
        .cell_types()
        .keys()
        .map(|(block, cell)| format!("({block} {cell} keep)"))
        .collect();
    let swap = prepare(&m.program, to, &sexp::parse(&map).unwrap(), 1, m.places).unwrap();
    let entry = Entry::Swap {
        stamp: now,
        swap: Box::new(swap),
    };
    let frame = m.wake(now, vec![(PROGRAMS, vec![entry])]).unwrap();
    assert_eq!(m.counts.get("refused-swap").copied().unwrap_or(0), 0);
    frame
}

/// An Identify that does not blink: both sides of the blink are these offers. `off`: the
/// other side. It stays until an item ends it.
fn identify(on: Vec<Value>, off: Option<Vec<Value>>) -> (String, Value) {
    blink(on, off, 250 * MS, None)
}
fn blink(
    on: Vec<Value>,
    off: Option<Vec<Value>>,
    half: i128,
    ends: Option<i128>,
) -> (String, Value) {
    let off = off.unwrap_or_else(|| on.clone());
    let lasts = match ends {
        None => tagged("stays", rec(&[])),
        Some(after) => tagged("ends", Value::Int(after)),
    };
    let value = rec(&[
        ("on", Value::Arr(on)),
        ("off", Value::Arr(off)),
        ("half", Value::Int(half)),
        ("lasts", lasts),
    ]);
    ("identify".into(), value)
}
fn gap() -> Value {
    tagged("gap", rec(&[]))
}

const TWO: &str = "(channel 0 0 0) (channel 1 0 0)";
const POLICY: &str = "fades latest (follows)";

/// B01: a look that plays stays with its field through a patch swap.
#[test]
fn b01_a_patch_swap_sends_no_word_to_another_field() {
    let a = engine("a", 2, &format!("{TWO} (field 0 byte 0 {POLICY})"), 1);
    let b = engine("b", 2, &format!("{TWO} (field 1 byte 1 {POLICY})"), 1);
    let both = format!("{TWO} (field 0 byte 0 {POLICY}) (field 1 byte 1 {POLICY})");
    let mut m = Machine::start(a.clone(), 8);
    let frame = give(&mut m, 10, vec![start(0, 1, vec![word(0, 0xffff)])]);
    assert_eq!((frame[0].0, frame[1].0), (255, 0));
    // Field 0 is gone: its word is a gap. Field 1 gets nothing.
    let frame = swap(&mut m, 20, b);
    assert_eq!((frame[0], frame[1]), ((0, Tag::Rest), (0, Tag::Rest)));

    // A start that waits in the store for its tag time, and a swap that adds a field.
    let mut m = Machine::start(a, 8);
    let bundle = Entry::Bundle {
        owes: Default::default(),
        stamp: 10,
        tag: Some(30),
        items: vec![start(0, 1, vec![word(0, 0xffff)])],
    };
    m.wake(10, vec![(5, vec![bundle])]).unwrap();
    let frame = swap(&mut m, 20, engine("c", 2, &both, 1));
    assert_eq!((frame[0].0, frame[1].0), (0, 0));
    let frame = m.wake(30, vec![]).unwrap();
    assert_eq!((frame[0].0, frame[1].0), (255, 0));
    assert_eq!(m.counts.get("refused-bundle").copied().unwrap_or(0), 0);
}

/// B07: a desk with no field loads, and a raw hold moves a channel that nobody patched.
#[test]
fn b07_the_engine_program_starts_with_no_field() {
    let mut m = Machine::start(engine("empty", 512, "", 1), 8);
    let set = rec(&[("channel", int(300)), ("byte", int(73))]);
    let frame = give(&mut m, 10, vec![("set-channel".into(), set)]);
    assert_eq!(frame[300], (73, Tag::Raw));
    // A word for a field that the patch does not have is refused: no look gives light.
    let (port, value) = start(0, 1, vec![word(0, 0xffff)]);
    let item = Entry::Item {
        stamp: 20,
        port,
        value,
        owes: None,
    };
    m.wake(20, vec![(5, vec![item])]).unwrap();
    assert_eq!(m.counts["refused-item"], 1);
}

/// B02: a new look for a play that plays. Its start and its start order stay.
#[test]
fn b02_a_play_takes_a_new_look_and_keeps_its_place() {
    let patch = format!("{TWO} (field 0 byte 0 {POLICY})");
    let mut m = Machine::start(engine("a", 2, &patch, 1), 8);
    let plan = |slot: u64, generation: u64, value: u64| {
        let (_, start) = start(slot, generation, vec![word(0, value << 8)]);
        let Value::Rec(parts) = start else { panic!() };
        let look = parts.iter().find(|(n, _)| n == "look").unwrap().1.clone();
        let value = rec(&[
            ("slot", int(slot)),
            ("generation", int(generation)),
            ("look", look),
        ]);
        ("plan".to_string(), value)
    };
    let id =
        |slot: u64, generation: u64| rec(&[("slot", int(slot)), ("generation", int(generation))]);
    // A at 50, then B at 90 with the same rank: the later start wins.
    give(&mut m, 10, vec![start(0, 1, vec![word(0, 50 << 8)])]);
    let frame = give(&mut m, 20, vec![start(1, 1, vec![word(0, 90 << 8)])]);
    assert_eq!(frame[0], (90, Tag::Source(1)));
    // The new look of A does not make A the later start.
    let frame = give(&mut m, 30, vec![plan(0, 1, 200)]);
    assert_eq!(frame[0], (90, Tag::Source(1)));
    // A plan for another generation changes nothing.
    give(&mut m, 35, vec![plan(0, 2, 7)]);
    let frame = give(&mut m, 40, vec![("release".into(), id(1, 1))]);
    assert_eq!(frame[0], (200, Tag::Source(0)));
    // A kept play takes no plan (`Plays::takes_plan`).
    give(&mut m, 50, vec![("keep".into(), id(0, 1))]);
    let frame = give(&mut m, 60, vec![plan(0, 1, 9)]);
    assert_eq!(frame[0], (200, Tag::Source(0)));
}

/// B15: two Identify offers that share a channel. The first one has it. The second one is
/// a word, and it is written whole or not at all.
#[test]
fn b15_a_second_identify_offer_does_not_take_half_a_word() {
    let mark = "fades latest (follows) identify";
    let patch = format!("{TWO} (field 0 byte 1 {mark}) (field 1 word 0 1 {mark})");
    let sizes = Sizes { ids: 2, ..SIZES };
    let mut m = Machine::start(sized("a", sizes, 2, &patch, 1), 8);
    let offers = vec![word(0, 0x5600), word(1, 0xabcd)];
    let frame = give(&mut m, 10, vec![identify(offers, None)]);
    assert_eq!(
        (frame[0], frame[1]),
        ((0, Tag::Rest), (0x56, Tag::Identify))
    );
    // In the other order the word has both channels, and the byte field gets nothing.
    let offers = vec![word(1, 0xabcd), word(0, 0x5600)];
    let frame = give(&mut m, 20, vec![identify(offers, None)]);
    assert_eq!((frame[0].0, frame[1].0), (0xab, 0xcd));
}

// The changes of round 4 in the machine. Each scenario is in the text form of the page.

/// A program with one byte field on channel 0. `value`: the word that its one source offers.
fn desk(name: &str, parts: &str, value: &str) -> String {
    format!(
        "(program {name} (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  {parts}
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value {value}))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))\n"
    )
}
const LEVEL: &str = "(block k (cell level (int 0 255) 0) (on level x (set level x)))";
const SHOWN: &str = "(* 256 (cell k level))";

fn runs(text: &str) {
    if let Err(false_line) = vm_reference::scenario::run(text) {
        panic!("{false_line}");
    }
}

/// B03: one stored message that matches 258 ports is within the bound of a swap.
#[test]
fn b03_a_swap_has_a_bound_for_each_port_that_a_held_message_calls() {
    let ports: String = (0..258)
        .map(|i| format!("(port /p/{i} (int 0 9))"))
        .collect();
    let text = desk("p", &ports, "0")
        + "(start p 1)
        (wake 1 (queue 3 (bundle 1 3 (/p/* 1)))) (count held 1)
        (wake 2 (queue 2 (swap 2 1 p p))) (reports (1 runs)) (counted swap 518)
        (wake 3) (count refused-bundle 0)";
    runs(&text);
    let ran = vm_reference::scenario::run(&text).unwrap();
    assert!(ran.last().unwrap().starts_with("frame 3"));
}

/// B05: a play that a frame showed as ended stays ended through the next swap.
#[test]
fn b05_a_swap_does_not_bring_back_what_a_frame_showed_as_ended() {
    let on = "(if (cell k on) 65535 0)";
    let text = desk("a", "(block k (cell on bool true))", on)
        + &desk(
            "b",
            "(block k (cell on bool true) (each (if (<= 10 at) ((set on false)) ())))",
            on,
        )
        + &desk("c", "(block k (cell on bool true))", on)
        + "(start a)
        (wake 5 (queue 2 (swap 5 1 a b (k on keep)))) (frame (0 255))
        (wake 10) (frame (0 0)) (cell k on true)
        (wake 15 (queue 2 (swap 15 2 b c (k on keep)))) (cell k on false) (frame (0 0))
        (start a)
        (wake 15 (queue 2 (swap 5 1 a b (k on keep)) (swap 15 2 b c (k on keep))))
        (cell k on true) (frame (0 255)) (reports (1 replaced) (2 runs))";
    runs(&text);
}

/// B06: the refusal queue has 256 places for each wake. A packet above that is only counted.
#[test]
fn b06_a_wake_takes_at_most_256_refused_packets() {
    let packets: String = (0..300)
        .map(|i| format!("(bundle {} 9 (bundle 8 (level 1)))", 100 + i))
        .collect();
    let text = desk("p", &format!("(port level (int 0 255)) {LEVEL}"), SHOWN)
        + &format!("(start p) (wake 1000 (queue 3 {packets}))")
        + "(count refused-bundle 256) (count dropped-packet 44) (cell k level 0)";
    runs(&text);
}

/// B08: the arrival of the entry before it raises the turn of a beat, not its `sent`.
#[test]
fn b08_a_beat_keeps_the_time_at_which_it_was_heard() {
    let parts = "(port beat (int 0 9)) (block k (cell heard (int 0 9223372036854775807) 0) (on beat x (set heard sent)))";
    let text = desk("p", parts, "0")
        + "(start p)
        (wake 600 (queue 0 (item 500 beat 0))) (cell k heard 500)
        (wake 700 (queue 0 (item 100 beat 0)))
        (order (500 beat) (700 frame)) (sent (100 beat) (700 frame))
        (cell k heard 100) (count late 0)";
    runs(&text);
}

/// B11: a record that gets one more part keeps each part that fits.
#[test]
fn b11_a_record_that_grows_keeps_its_parts() {
    let v1 = "(port master (int 0 255)) (block k (cell s (rec (master (int 0 255))) (rec (master 0))) (cell a (arr 2 (int 0 9)) (arr 4 5)) (on master x (set (s master) x)))";
    let v2 = "(port master (int 0 255)) (block k (cell s (rec (master (int 0 255)) (extra bool)) (rec (master 0) (extra false))) (cell a (arr 3 (int 0 9)) (arr 0 0 0)) (on master x (set (s master) x)))";
    let text = desk("v1", v1, "0")
        + &desk("v2", v2, "0")
        + "(start v1)
        (wake 10 (queue 3 (item 5 master 73)))
        (wake 20 (queue 2 (swap 15 1 v1 v2 (k s (convert (rec (master 0) (extra true)))) (k a (convert (arr 1 1 1))))))
        (cell k s (rec (master 73) (extra true))) (cell k a (arr 4 5 1))";
    runs(&text);
}

/// B16: a port with a guard refuses a value at admission, and its bundle with it.
#[test]
fn b16_a_guard_refuses_a_value_before_a_block_runs() {
    let parts =
        format!("(port level (int 0 255) (when x (< x 100))) (port other (int 0 255)) {LEVEL}");
    let text = desk("p", &parts, SHOWN)
        + "(start p)
        (wake 10 (queue 3 (item 5 level 99))) (frame (0 99)) (counted level 5)
        (wake 20 (queue 3 (item 15 level 100))) (frame (0 99))
        (trace (3 2 refused-item guard) (frame))
        (wake 30 (queue 3 (bundle 25 now (level 7) (level 200) (other 1))))
        (trace (3 3 refused-bundle guard) (frame)) (frame (0 99))
        (refused-part truth (port q (int 0 9) (when x (+ x 1))))
        (refused-part here (block b (cell c bool true)) (port q (int 0 9) (when x (cell b c))))";
    runs(&text);
}

/// B18: a port name can have `(`, `)` and `;` when it is written in quotes.
#[test]
fn b18_a_quoted_name_has_each_character_of_an_osc_method() {
    let parts = r#"(port "/desk/(solo);x" (int 0 255)) (block k (cell level (int 0 255) 0) (on "/desk/(solo);x" x (set level x)))"#;
    let text = desk("p", parts, SHOWN)
        + r#"(start p)
        (wake 10 (queue 3 (item 5 "/desk/(solo);x" 7))) (frame (0 7))
        (trace (3 1 "/desk/(solo);x") (frame))
        (wake 20 (queue 3 (item 15 /desk/* 9))) (frame (0 9))
        (wake 30 (queue 2 (swap 25 1 p p (k level keep)))) (reports (1 runs)) (frame (0 9))"#;
    runs(&text);
    let atom = sexp::parse(r#""a \"b\" \\ c" "" plain"#).unwrap();
    assert_eq!(atom[0].atom().unwrap(), r#"a "b" \ c"#);
    assert_eq!(atom[1].atom().unwrap(), "");
    assert_eq!(sexp::parse(&atom[0].to_string()).unwrap()[0], atom[0]);
    assert_eq!(atom[2].to_string(), "plain");
}

/// B19: the release that a hold owes can be a pattern. B20: it holds a place of the queue.
#[test]
fn b19_b20_an_owed_release_is_matched_as_an_item_and_holds_a_place() {
    let parts = "(port level (int 0 255)) (port hold (rec)) (port off (rec)) (port /release/a (rec)) (port /release/b (rec))
      (block k (cell level (int 0 255) 0) (on level x (set level x)) (on /release/a x (set level 1)) (on /release/b x (set level 2)))";
    let writes: String = (0..255)
        .map(|i| format!("(item {} level 11)", 20 + i))
        .collect();
    let text = desk("p", parts, SHOWN)
        + "(start p)
        (wake 10 (queue 3 (item 5 hold (rec) (owes /release/* (rec))))) (owed 1) (count refused-item 0)
        (wake 15 (queue 3 (item 12 hold (rec) (owes /nothing/* (rec)))))
        (trace (3 2 refused-item release) (frame))"
        + &format!("(wake 400 (queue 3 {writes} (item 300 level 22)))")
        + "(frame (0 11)) (count refused-item 2) (owed 1)
        (wake 500 (queue 4 (item 450 /release/* (rec)))) (owed 1)
        (order (450 /release/a) (450 /release/b) (500 frame))
        (wake 600 (queue 3 (item 550 /release/* (rec)))) (owed 0)
        (order (550 /release/a) (550 /release/b) (600 frame)) (frame (0 2))";
    runs(&text);
}

/// B21: the trace has the value of each command, also of a refused one.
#[test]
fn b21_the_trace_has_the_value_of_a_command() {
    let program = desk("p", &format!("(port level (int 0 9)) {LEVEL}"), SHOWN);
    let mut m = Machine::start(
        program::load(&sexp::parse(&program).unwrap()[0]).unwrap(),
        4,
    );
    let item = |stamp: i128, n: u64| Entry::Item {
        stamp,
        port: "level".into(),
        value: int(n),
        owes: None,
    };
    m.wake(10, vec![(3, vec![item(1, 3), item(2, 77)])])
        .unwrap();
    let values: Vec<_> = m.trace.iter().map(|ran| ran.value.clone()).collect();
    assert_eq!(values, [Some(int(3)), Some(int(77)), None]);
    assert_eq!(m.trace[1].why, "value");
}

// The changes of round 4 in the engine program.

fn enter(
    m: &mut Machine,
    now: i128,
    queue: u32,
    stamp: i128,
    port: &str,
    value: Value,
) -> Vec<(u8, Tag)> {
    let item = Entry::Item {
        stamp,
        port: port.into(),
        value,
        owes: None,
    };
    m.wake(now, vec![(queue, vec![item])]).unwrap()
}
fn feeds(slots: [u64; 5], len: u64) -> Value {
    let slots = Value::Arr(slots.iter().map(|n| int(*n)).collect());
    rec(&[("slots", slots), ("len", int(len))])
}
fn beat(feed: u64, published: u64) -> Value {
    let tempo = rec(&[("span", int(500_000_000)), ("beats", int(1))]);
    rec(&[
        ("f", int(feed)),
        ("published", int(published)),
        ("t", tempo),
        ("change", Value::Bool(false)),
        ("pos", none()),
        ("strength", none()),
    ])
}
const MS: i128 = 1_000_000;

/// B16: a feed list that has one feed two times is refused, and its bundle with it.
/// B17: a beat has the time at which it was published, and the trace has it.
#[test]
fn b16_b17_the_clock_ports_have_guards_and_a_beat_has_its_publication_time() {
    let mut m = Machine::start(engine("a", 2, TWO, 1), 8);
    let set = rec(&[("channel", int(0)), ("byte", int(200))]);
    give(&mut m, 10, vec![("set-channel".into(), set)]);
    let bundle = Entry::Bundle {
        owes: Default::default(),
        stamp: 20,
        tag: None,
        items: vec![
            ("feeds".into(), feeds([1, 1, 0, 0, 0], 2)),
            ("master".into(), int(0)),
        ],
    };
    let frame = m.wake(20, vec![(5, vec![bundle])]).unwrap();
    assert_eq!(frame[0], (200, Tag::Raw));
    assert_eq!((m.counts["refused-bundle"], m.trace[0].why), (1, "guard"));
    enter(&mut m, 30, 5, 30, "feeds", feeds([1, 0, 0, 0, 0], 2));
    assert_eq!(m.counts.get("refused-item"), None);
    enter(
        &mut m,
        2_772 * MS,
        0,
        2_760 * MS,
        "beat",
        beat(1, 2_772_000_000),
    );
    assert_eq!(m.counts.get("refused-item"), None);
    assert_eq!(
        (m.trace[0].sent, &m.trace[0].value),
        (2_760 * MS, &Some(beat(1, 2_772_000_000)))
    );
    // A tempo of 4 beats in 0.1 s is outside 15 to 600 beats a minute.
    let fast = rec(&[("span", int(100_000_000)), ("beats", int(4))]);
    let value = rec(&[
        ("f", int(1)),
        ("published", int(0)),
        ("t", fast),
        ("change", Value::Bool(false)),
        ("pos", none()),
        ("strength", none()),
    ]);
    enter(&mut m, 3_000 * MS, 0, 2_900 * MS, "beat", value);
    assert_eq!((m.counts["refused-item"], m.trace[0].why), (1, "guard"));
}

/// B10: one command changes some grabs, in order. A raw hold that it does not name stays.
#[test]
fn b10_one_command_changes_some_grabs() {
    let patch = format!("{TWO} (field 0 byte 0 {POLICY})");
    let sizes = Sizes { grabs: 3, ..SIZES };
    let mut m = Machine::start(sized("a", sizes, 2, &patch, 1), 8);
    let one = |entry: u64, change: Value| {
        tagged("some", rec(&[("entry", int(entry)), ("change", change)]))
    };
    let none = || tagged("none", rec(&[]));
    let words = |value: u64| Value::Arr(vec![word(0, value << 8)]);
    let set = rec(&[("channel", int(1)), ("byte", int(9))]);
    give(&mut m, 10, vec![("set-channel".into(), set)]);
    // Two starts in one command: the later place has the later start order, so it wins.
    let batch = Value::Arr(vec![
        one(0, tagged("start", words(50))),
        one(2, tagged("start", words(90))),
        none(),
    ]);
    let frame = give(&mut m, 20, vec![("grabs".into(), batch)]);
    assert_eq!((frame[0], frame[1]), ((90, Tag::Source(4)), (9, Tag::Raw)));
    // One command frees a grab, and starts it again with a new look: in order.
    let free = || tagged("free", rec(&[]));
    let batch = Value::Arr(vec![
        one(2, free()),
        one(0, free()),
        one(0, tagged("start", words(7))),
    ]);
    let frame = give(&mut m, 30, vec![("grabs".into(), batch)]);
    assert_eq!((frame[0], frame[1]), ((7, Tag::Source(2)), (9, Tag::Raw)));
}

/// B13: a request for Identify under Blackout is refused with the reason `blackout`, and
/// it shows nothing later. The entry is whole: a bundle that has the request is refused
/// with it, and a bundle that first ends Blackout is taken.
#[test]
fn b13_identify_under_blackout_is_refused_with_its_reason() {
    let patch = format!("{TWO} (field 0 byte 0 fades latest (follows 0 1) identify)");
    let mut m = Machine::start(engine("a", 2, &patch, 1), 8);
    let ask = || identify(vec![word(0, 0xff00)], None);
    let latch = |on: bool| ("blackout-latch".to_string(), Value::Bool(on));
    let master = |level: u64| ("master".to_string(), int(level));
    let entry = |stamp: i128, (port, value): (String, Value)| Entry::Item {
        stamp,
        port,
        value,
        owes: None,
    };
    let bundle = |stamp: i128, items: Vec<(String, Value)>| Entry::Bundle {
        owes: Default::default(),
        stamp,
        tag: None,
        items,
    };
    // The scenario of the breaker: Blackout on, the request, Blackout off. Three items.
    let items = vec![
        entry(10, latch(true)),
        entry(10, ask()),
        entry(10, latch(false)),
    ];
    let frame = m.wake(10, vec![(5, items)]).unwrap();
    assert_eq!(frame[0], (0, Tag::Rest));
    assert_eq!(m.counts["refused-item"], 1);
    let refusal = m.trace.iter().find(|r| r.what == "refused-item").unwrap();
    assert_eq!((refusal.why, &refusal.value), ("blackout", &Some(ask().1)));
    assert_eq!(m.wake(15, vec![]).unwrap()[0], (0, Tag::Rest));
    // A bundle with Blackout on, Master 7 and the request: refused whole. Blackout is not
    // on and Master is not 7: the next request is taken, at full.
    let whole = bundle(20, vec![latch(true), master(7), ask()]);
    m.wake(20, vec![(5, vec![whole])]).unwrap();
    assert_eq!(
        (m.counts["refused-bundle"], m.trace[0].why),
        (1, "blackout")
    );
    assert_eq!(run(&mut m, 30, vec![ask()])[0], (255, Tag::Identify));
    // Blackout hides an Identify that is active, and it comes back.
    assert_eq!(run(&mut m, 40, vec![latch(true)])[0].0, 0);
    assert_eq!(run(&mut m, 50, vec![latch(false)])[0], (255, Tag::Identify));
    // An item with no word ends Identify also under Blackout.
    let end = identify(vec![gap()], None);
    assert_eq!(
        run(&mut m, 60, vec![latch(true), end, latch(false)])[0],
        (0, Tag::Rest)
    );
    // A bundle that ends Blackout and then asks is taken: the items run in packet order.
    run(&mut m, 70, vec![latch(true)]);
    let frame = m
        .wake(80, vec![(5, vec![bundle(80, vec![latch(false), ask()])])])
        .unwrap();
    assert_eq!(frame[0], (255, Tag::Identify));
    assert_eq!(
        (m.counts["refused-item"], m.counts["refused-bundle"]),
        (1, 1)
    );
}

/// B12: Identify blinks from the frame time, and a probe ends by itself. The desk gives
/// the numbers: a half period of 250 ms and an end after 30 s
/// (`docs/history/screens-slice-1.md`, "about twice a second", "after 30 seconds").
#[test]
fn b12_identify_blinks_and_a_probe_ends_by_itself() {
    let patch = format!("{TWO} (field 0 byte 0 fades latest (follows 0 1) identify)");
    let mut m = Machine::start(engine("a", 2, &patch, 1), 8);
    // A look under it: 100.
    give(&mut m, 0, vec![start(0, 1, vec![word(0, 100 << 8)])]);
    let on = vec![word(0, 0xff00)];
    // The scenario of the breaker: one request and no more commands. `off` is a gap.
    give(
        &mut m,
        1,
        vec![blink(
            on.clone(),
            Some(vec![gap()]),
            250 * MS,
            Some(30_000 * MS),
        )],
    );
    let mut at = |ms: i128| m.wake(ms * MS + 1, vec![]).unwrap()[0];
    assert_eq!(at(0), (255, Tag::Identify));
    assert_eq!(at(249), (255, Tag::Identify));
    assert_eq!(at(250), (100, Tag::Source(0)));
    assert_eq!(at(499), (100, Tag::Source(0)));
    assert_eq!(at(500), (255, Tag::Identify));
    assert_eq!(at(29_750), (100, Tag::Source(0)));
    // The last half period would be `on` from 30,000 ms: the end is first.
    assert_eq!(at(29_999), (100, Tag::Source(0)));
    assert_eq!(at(30_000), (100, Tag::Source(0)));
    assert_eq!(at(30_500), (100, Tag::Source(0)));
    // The same with an `off` side of 0, which shows over the look, and with no end.
    let dark = Some(vec![word(0, 0)]);
    give(&mut m, 40_000 * MS, vec![blink(on, dark, 250 * MS, None)]);
    let mut at = |ms: i128| m.wake((40_000 + ms) * MS, vec![]).unwrap()[0];
    assert_eq!(at(100), (255, Tag::Identify));
    assert_eq!(at(250), (0, Tag::Identify));
    assert_eq!(at(31_000), (255, Tag::Identify));
    assert_eq!(at(31_250), (0, Tag::Identify));
}

/// B14: a probe of an address that has no fixture is a field that one swap adds and a
/// second swap removes. The patch of the user does not change, and the Mixer has no new rule.
#[test]
fn b14_a_probe_is_a_field_that_one_swap_adds_and_one_removes() {
    let mark = "fades latest (follows 0 1) identify";
    let own = format!("{TWO} (field 0 byte 0 {mark})");
    let mut m = Machine::start(engine("a", 2, &own, 1), 8);
    let ask = |field: u64| identify(vec![word(field, 0xff00)], None);
    // The desk adds the probe field on the free channel 1, with the next number: 1.
    let probe = format!("{own} (field 1 byte 1 {mark})");
    swap(&mut m, 10, engine("b", 2, &probe, 1));
    let frame = give(&mut m, 20, vec![ask(1)]);
    assert_eq!((frame[0], frame[1]), ((0, Tag::Rest), (255, Tag::Identify)));
    // The second swap removes it: its offer is a gap, and no later patch has the number 1.
    let frame = swap(&mut m, 30, engine("c", 2, &format!("(next 2) {own}"), 1));
    assert_eq!((frame[0], frame[1]), ((0, Tag::Rest), (0, Tag::Rest)));
    let (port, value) = ask(1);
    let item = Entry::Item {
        stamp: 40,
        port,
        value,
        owes: None,
    };
    m.wake(40, vec![(5, vec![item])]).unwrap();
    assert_eq!(m.trace[0].why, "field");
}

/// B09: a change of the rules is one swap. Latest and Stay become Highest and Reveal in one
/// frame: no frame has one half of the change.
#[test]
fn b09_a_change_of_the_rules_shows_in_one_frame() {
    let sizes = Sizes { grabs: 2, ..SIZES };
    let ruled = |name: &str, policy: &str, stay: bool, rules: u64| {
        let patch =
            format!("{TWO} (field 0 byte 0 fades {policy} (follows)) (field 1 byte 1 {POLICY})");
        let text =
            vm_reference::today::text_ruled(name, sizes, 2, &patch, "../engine", stay, rules);
        program::load(&sexp::parse(&text).unwrap()[0]).unwrap()
    };
    let mut m = Machine::start(ruled("a", "latest", true, 0), 8);
    let grab = |entry: u64, value: u64| {
        let change = tagged("start", Value::Arr(vec![word(0, value << 8)]));
        (
            "grab".to_string(),
            rec(&[("entry", int(entry)), ("change", change)]),
        )
    };
    give(&mut m, 10 * MS, vec![grab(0, 200)]);
    give(&mut m, 20 * MS, vec![grab(1, 20)]);
    // A Show look of a quarter of a beat that plays once: it ends, and Stay keeps its 77.
    let look = plain_look(Tree::one(1), 1 << 30, 1, true, vec![word(1, 77 << 8)]);
    let (port, Value::Rec(mut parts)) = start(0, 1, vec![]) else {
        panic!()
    };
    parts.retain(|(name, _)| name != "look");
    parts.push(("look".into(), look));
    give(&mut m, 30 * MS, vec![(port, Value::Rec(parts))]);
    let frame = m.wake(2_000 * MS, vec![]).unwrap();
    assert_eq!((frame[0].0, frame[1].0), (20, 77));
    // One swap: the field is `highest`, the rule is Reveal, and the count of the rules is 1.
    let frame = swap(&mut m, 3_000 * MS, ruled("b", "highest", false, 1));
    assert_eq!((frame[0].0, frame[1]), (200, (0, Tag::Rest)));
    // The same rules again, as a new change: nothing more goes.
    let frame = swap(&mut m, 4_000 * MS, ruled("c", "highest", false, 2));
    assert_eq!((frame[0].0, frame[1].0), (200, 0));
}

/// A look of a quarter of a beat that plays once, on the next beat, with 255 for field 0.
fn on_the_beat() -> Value {
    let look = plain_look(Tree::one(1), 1_073_741_824, 1, true, vec![word(0, 0xFFFF)]);
    rec(&[
        ("slot", int(0)),
        ("generation", int(1)),
        ("number", int(7)),
        ("rank", int(1)),
        ("when", int(1)),
        ("look", look),
    ])
}
/// 120 beats a minute, the feeds VirtualDJ and Tap, and the look asked for at 700 ms: it
/// waits for beat 2, which the grid has at 1,000 ms.
fn waits_for_beat_2() -> Machine {
    let patch = format!("{TWO} (field 0 byte 0 {POLICY})");
    let mut m = Machine::start(engine("a", 2, &patch, 1), 8);
    enter(&mut m, 10, 5, 10, "feed", int(120));
    enter(&mut m, 20, 5, 20, "feeds", feeds([3, 0, 0, 0, 0], 2));
    let frame = enter(&mut m, 700 * MS, 5, 700 * MS, "start", on_the_beat());
    assert_eq!(frame[0], (0, Tag::Rest));
    assert_eq!(m.counts.get("refused-item"), None);
    m
}

/// B04, the scenario of the breaker as it is written: a beat that was heard at 850 ms,
/// before the frame of 900 ms, comes in the wake of 1,100 ms. The look starts at 1,100 ms,
/// and that frame shows it. It plays its 125 ms from there.
#[test]
fn b04_a_late_beat_starts_its_look_in_the_frame_that_takes_it() {
    let mut m = waits_for_beat_2();
    assert_eq!(m.wake(900 * MS, vec![]).unwrap()[0], (0, Tag::Rest));
    let frame = enter(
        &mut m,
        1_100 * MS,
        0,
        850 * MS,
        "beat",
        beat(3, 1_090_000_000),
    );
    assert_eq!(m.counts.get("refused-item"), None);
    assert_eq!(frame[0], (255, Tag::Source(0)));
    assert_eq!(
        m.wake(1_224 * MS, vec![]).unwrap()[0],
        (255, Tag::Source(0))
    );
    assert_eq!(m.wake(1_225 * MS, vec![]).unwrap()[0], (0, Tag::Rest));
}

/// B04, the other side: a beat that was heard after the last frame keeps its time. The
/// look starts at 850 ms, and it ends at 975 ms.
#[test]
fn b04_a_beat_in_time_starts_its_look_at_the_heard_time() {
    let mut m = waits_for_beat_2();
    assert_eq!(m.wake(800 * MS, vec![]).unwrap()[0], (0, Tag::Rest));
    let frame = enter(&mut m, 870 * MS, 0, 850 * MS, "beat", beat(3, 860_000_000));
    assert_eq!(frame[0], (255, Tag::Source(0)));
    assert_eq!(m.wake(974 * MS, vec![]).unwrap()[0], (255, Tag::Source(0)));
    assert_eq!(m.wake(975 * MS, vec![]).unwrap()[0], (0, Tag::Rest));
}

/// B13, in the machine: a `refuse` statement refuses its entry with its word, and the
/// entry is whole. Each `set` of the entry is put back, also a `set` of an item before it
/// in a bundle, and a bundle that was held is refused at its time. A port that can refuse
/// is no release that the engine owes.
#[test]
fn b13_a_refuse_statement_puts_the_entry_back() {
    let ports = "(port level (int 0 255)) (port lock bool) (port hold (rec)) (port open (rec))";
    let block = |open: &str| {
        format!(
            "{ports} (block k (cell level (int 0 255) 0) (cell locked bool false)
               (on lock x (set locked x))
               (on level x (set level x) (if (cell locked) ((refuse locked)) ()))
               (on open x {open}))"
        )
    };
    let text = desk("p", &block("(set level 1)"), SHOWN)
        + &desk("q", &block("(refuse never)"), SHOWN)
        + "(start p)
        (wake 10 (queue 3 (item 5 level 50))) (frame (0 50))
        (wake 20 (queue 3 (item 12 lock true) (item 15 level 60))) (frame (0 50))
        (trace (3 2 lock) (3 3 refused-item locked) (frame)) (order (12 lock) (20 frame))
        (wake 30 (queue 3 (bundle 25 now (lock false) (level 70) (lock true) (level 80))))
        (trace (3 4 refused-bundle locked) (frame)) (frame (0 50)) (cell k locked true)
        (wake 40 (queue 3 (bundle 35 now (lock false) (level 70)))) (frame (0 70))
        (wake 50 (queue 3 (item 45 lock true) (bundle 46 60 (level 90))))
        (trace (3 6 lock) (3 7 held) (frame))
        (wake 70) (trace (3 7 refused-bundle locked) (frame)) (frame (0 70))
        (count refused-item 1) (count refused-bundle 2)
        (wake 80 (queue 3 (item 75 hold (rec) (owes level 0))))
        (trace (3 8 refused-item release) (frame)) (owed 0)
        (wake 90 (queue 3 (item 85 hold (rec) (owes open (rec))))) (owed 1)
        (wake 100 (queue 2 (swap 95 1 p q (k level keep) (k locked keep))))
        (trace (2 1 refused-swap release) (frame)) (reports (1 refused))
        (refused-part only (block b (cell c bool true) (each (refuse no))))
        (refused-part machine (port q (rec)) (block b (cell c bool true) (on q x (refuse guard))))";
    runs(&text);
    // The count of the refusal of `level 60`. The instant: 1, the value 1, `set` 1 + 1,
    // `if` 1 with its test 1, `refuse` 1: 7. To put `level` back: 1 + 1. So 9.
    let program = desk("p", &block("(set level 1)"), SHOWN);
    let program = program::load(&sexp::parse(&program).unwrap()[0]).unwrap();
    let mut m = Machine::start(program, 8);
    run(
        &mut m,
        10,
        vec![
            ("lock".into(), Value::Bool(true)),
            ("level".into(), int(60)),
        ],
    );
    assert_eq!((m.trace[1].why, m.trace[1].count, m.now), ("locked", 9, 10));
}
