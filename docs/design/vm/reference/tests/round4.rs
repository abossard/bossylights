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
