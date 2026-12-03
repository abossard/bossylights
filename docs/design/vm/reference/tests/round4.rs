//! Round 4 of Phase 1 (`../rounds/phase-1-round-4.md`): one test for each break of part 2A
//! that the engine program corrects. Each expected byte is worked by hand on that page.

use vm_reference::kernel::Value;
use vm_reference::machine::{Entry, Machine, PROGRAMS, prepare};
use vm_reference::mix::Tag;
use vm_reference::program::Program;
use vm_reference::today::{Sizes, text};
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
fn word(field: u64, value: u64) -> Value {
    tagged("word", rec(&[("field", int(field)), ("value", int(value))]))
}

const SIZES: Sizes = Sizes {
    plays: 2,
    grabs: 1,
    connections: 1,
    ids: 1,
    outputs: 1,
};

fn engine(name: &str, space: u32, patch: &str, words: usize) -> Program {
    sized(name, SIZES, space, patch, words)
}

fn sized(name: &str, sizes: Sizes, space: u32, patch: &str, words: usize) -> Program {
    let text = text(name, sizes, space, patch, words, "../engine");
    program::load(&sexp::parse(&text).unwrap()[0]).unwrap()
}

/// A look of one step with these words, as a `start` item for a slot.
fn start(slot: u64, generation: u64, words: Vec<Value>) -> (String, Value) {
    let look = rec(&[
        ("measure", int(0)),
        ("speed", int(1)),
        ("once", Value::Bool(false)),
        ("words", Value::Arr(words)),
    ]);
    let value = rec(&[
        ("slot", int(slot)),
        ("generation", int(generation)),
        ("number", int(7)),
        ("rank", int(1)),
        ("when", int(0)),
        ("look", look),
    ]);
    ("start".into(), value)
}

fn give(m: &mut Machine, now: i128, items: Vec<(String, Value)>) -> Vec<(u8, Tag)> {
    let entries = items
        .into_iter()
        .map(|(port, value)| Entry::Item {
            stamp: now,
            port,
            value,
            owes: None,
        })
        .collect();
    let frame = m.wake(now, vec![(5, entries)]).unwrap();
    assert_eq!(m.counts.get("refused-item").copied().unwrap_or(0), 0);
    frame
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
    let offers = Value::Arr(vec![word(0, 0x5600), word(1, 0xabcd)]);
    let frame = give(&mut m, 10, vec![("identify".into(), offers)]);
    assert_eq!(
        (frame[0], frame[1]),
        ((0, Tag::Rest), (0x56, Tag::Identify))
    );
    // In the other order the word has both channels, and the byte field gets nothing.
    let offers = Value::Arr(vec![word(1, 0xabcd), word(0, 0x5600)]);
    let frame = give(&mut m, 20, vec![("identify".into(), offers)]);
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
    let ports: String = (0..258).map(|i| format!("(port /p/{i} (int 0 9))")).collect();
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
        + &desk("b", "(block k (cell on bool true) (each (if (<= 10 at) ((set on false)) ())))", on)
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
    let parts = format!("(port level (int 0 255) (when x (< x 100))) (port other (int 0 255)) {LEVEL}");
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
    let writes: String = (0..255).map(|i| format!("(item {} level 11)", 20 + i)).collect();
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
    let mut m = Machine::start(program::load(&sexp::parse(&program).unwrap()[0]).unwrap(), 4);
    let item = |stamp: i128, n: u64| Entry::Item {
        stamp,
        port: "level".into(),
        value: int(n),
        owes: None,
    };
    m.wake(10, vec![(3, vec![item(1, 3), item(2, 77)])]).unwrap();
    let values: Vec<_> = m.trace.iter().map(|ran| ran.value.clone()).collect();
    assert_eq!(values, [Some(int(3)), Some(int(77)), None]);
    assert_eq!(m.trace[1].why, "value");
}
