//! The parts of an OS2L beat (`contract.md`, N7; `semantics.md`, part T): `change`, `pos`,
//! `bpm` and `strength`. `bpm` is the tempo of the item. `pos` gives the first beat of a
//! bar. `change` and `strength` are in the item and in the trace, and no rule reads them.
//! Each frame time here is worked by hand from 120 beats a minute: 500 ms for a beat.

use vm_reference::kernel::Value;
use vm_reference::machine::{Entry, Machine};
use vm_reference::mix::Tag;
use vm_reference::today::{Sizes, Tree, plain_look, text};
use vm_reference::{program, sexp};

const MS: i128 = 1_000_000;

fn int(n: i128) -> Value {
    Value::Int(n)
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

/// A beat of 120 beats a minute from a feed, with the number of the sender if it has one.
fn beat(feed: i128, pos: Option<i128>) -> Value {
    rec(&[
        ("f", int(feed)),
        ("published", int(0)),
        ("t", rec(&[("span", int(500_000_000)), ("beats", int(1))])),
        ("change", Value::Bool(pos.is_some())),
        ("pos", pos.map_or(none(), |p| tagged("some", int(p)))),
        ("strength", tagged("some", int(62_500))),
    ])
}

/// A look of a quarter of a beat that plays once, with 255 for field 0. `when`: 1 the next
/// beat, 2 the next bar.
fn start(when: i128) -> Value {
    let word = tagged("word", rec(&[("field", int(0)), ("value", int(0xFFFF))]));
    let look = plain_look(Tree::one(1), 1_073_741_824, 1, true, vec![word]);
    rec(&[
        ("slot", int(0)),
        ("generation", int(1)),
        ("number", int(7)),
        ("rank", int(1)),
        ("when", int(when)),
        ("look", look),
    ])
}

/// 120 beats a minute, the feeds VirtualDJ (3) and Tap. The grid has beat 1 at 500 ms and
/// beat 2 at 1,000 ms.
fn desk() -> Machine {
    let sizes = Sizes {
        plays: 2,
        grabs: 1,
        grab: 1,
        connections: 2,
        ids: 2,
        outputs: 1,
        tree: Tree::one(1),
    };
    let patch = "(channel 0 0 0) (channel 1 0 0) (field 0 byte 0 fades latest (follows))";
    let text = text("a", sizes, 2, patch, "../engine");
    let mut m = Machine::start(program::load(&sexp::parse(&text).unwrap()[0]).unwrap(), 8);
    let slots = Value::Arr([3, 0, 0, 0, 0].iter().map(|n| int(*n)).collect());
    enter(&mut m, 10, 5, 10, "feed", int(120));
    let feeds = rec(&[("slots", slots), ("len", int(2))]);
    enter(&mut m, 20, 5, 20, "feeds", feeds);
    m
}

fn bar(m: &Machine) -> Value {
    m.cells[&("clock".to_string(), "bar".to_string())].clone()
}

/// The frame times at which field 0 has 255, of the times that are asked.
fn lit(m: &mut Machine, times: &[i128]) -> Vec<i128> {
    times
        .iter()
        .copied()
        .filter(|t| m.wake(t * MS, vec![]).unwrap()[0] == (255, Tag::Source(0)))
        .collect()
}

/// A beat of feed 3 that was heard at `at` ms comes in the wake 10 ms later. The frame of
/// that wake: does field 0 have 255 from the look?
fn hear(m: &mut Machine, at: i128, pos: Option<i128>) -> bool {
    enter(m, (at + 10) * MS, 0, at * MS, "beat", beat(3, pos))[0] == (255, Tag::Source(0))
}

// After a heard beat the grid goes one beat at the tempo, then it waits for the next beat
// (`tempo-feeds.md`, 5b). So each test sends a beat for each beat of the grid: 850 ms is
// beat 2, 1,350 ms beat 3, 1,850 ms beat 4.

/// The sender says that the beat at 850 ms is its beat 7. So its beat 8, beat 3 of the
/// grid, is the first of a bar. A look for the next bar, asked at 900 ms, starts with the
/// beat that was heard at 1,350 ms and plays 125 ms.
#[test]
fn pos_gives_the_first_beat_of_a_bar() {
    let mut m = desk();
    assert_eq!(bar(&m), int(0));
    assert!(!hear(&mut m, 850, Some(7)));
    assert_eq!(m.counts.get("refused-item"), None);
    assert_eq!(bar(&m), int(1));
    let frame = enter(&mut m, 900 * MS, 5, 900 * MS, "start", start(2));
    assert_eq!(frame[0], (0, Tag::Rest));
    assert_eq!(lit(&mut m, &[1_349]), []);
    assert!(hear(&mut m, 1_350, Some(8)));
    assert_eq!(bar(&m), int(1));
    assert_eq!(lit(&mut m, &[1_474, 1_475]), [1_474]);
    assert!(!hear(&mut m, 1_850, Some(9)));
}

/// The same beats with no number: the bar stays. Beat 4 of the grid is the first of a bar,
/// as today.
#[test]
fn a_beat_with_no_pos_keeps_the_bar() {
    let mut m = desk();
    assert!(!hear(&mut m, 850, None));
    assert_eq!(bar(&m), int(0));
    enter(&mut m, 900 * MS, 5, 900 * MS, "start", start(2));
    assert!(!hear(&mut m, 1_350, None));
    assert_eq!(lit(&mut m, &[1_474, 1_849]), []);
    assert!(hear(&mut m, 1_850, None));
    assert_eq!(lit(&mut m, &[1_974, 1_975]), [1_974]);
    // A bar that a number gave stays when a later beat has no number. The beat at 2,350 ms
    // is beat 5 of the grid, and the sender says that it is its beat -1: beat 6 is first.
    hear(&mut m, 2_350, Some(-1));
    assert_eq!(bar(&m), int(2));
    hear(&mut m, 2_850, None);
    assert_eq!(bar(&m), int(2));
}

/// "Pressed is pressed": a look that waits keeps its beat. It was asked at 700 ms for the
/// next bar, which was beat 4 then. The number of the sender comes after it and moves the
/// bar for a later look, not for this one.
#[test]
fn a_look_that_waits_keeps_its_beat() {
    let mut m = desk();
    enter(&mut m, 700 * MS, 5, 700 * MS, "start", start(2));
    assert!(!hear(&mut m, 850, Some(7)));
    assert_eq!(bar(&m), int(1));
    assert!(!hear(&mut m, 1_350, Some(8)));
    assert_eq!(lit(&mut m, &[1_474, 1_849]), []);
    assert!(hear(&mut m, 1_850, Some(9)));
    assert_eq!(lit(&mut m, &[1_974, 1_975]), [1_974]);
}

/// A beat that does not move the grid has no beat of the grid, so its number sets no bar:
/// a beat of a feed that the desk did not choose, and a beat behind a beat that the grid
/// reached.
#[test]
fn a_beat_that_does_not_move_the_grid_sets_no_bar() {
    let mut m = desk();
    enter(&mut m, 870 * MS, 0, 850 * MS, "beat", beat(2, Some(7)));
    assert_eq!(bar(&m), int(0));
    enter(&mut m, 900 * MS, 5, 900 * MS, "start", start(1));
    // The grid did not move: beat 2 is at 1,000 ms.
    assert_eq!(lit(&mut m, &[999, 1_000, 1_124, 1_125]), [1_000, 1_124]);
    // The frame of 1,590 ms had the grid after beat 3. A beat that was heard at 600 ms is
    // beat 1, and it comes after that frame.
    m.wake(1_590 * MS, vec![]).unwrap();
    enter(&mut m, 1_600 * MS, 0, 600 * MS, "beat", beat(3, Some(7)));
    assert_eq!(m.counts.get("refused-item"), None);
    assert_eq!(bar(&m), int(0));
}

/// A beat that sets no bar keeps the bar that an earlier number gave. Beat 2 of the grid
/// is beat 7 of the sender. Then a feed that the desk did not choose says 4.
#[test]
fn a_beat_that_sets_no_bar_keeps_the_bar() {
    let mut m = desk();
    hear(&mut m, 850, Some(7));
    assert_eq!(bar(&m), int(1));
    enter(&mut m, 910 * MS, 0, 900 * MS, "beat", beat(2, Some(4)));
    assert_eq!(m.counts.get("refused-item"), None);
    assert_eq!(bar(&m), int(1));
}

/// The trace has each part of the beat as it came: the tempo, `change`, `pos`, `strength`.
#[test]
fn the_trace_has_each_part_of_the_beat() {
    let mut m = desk();
    let value = beat(3, Some(42));
    enter(&mut m, 870 * MS, 0, 850 * MS, "beat", value.clone());
    let ran = m.trace.iter().find(|r| r.what == "beat").unwrap();
    assert_eq!(ran.value, Some(value));
    assert_eq!(ran.sent, 850 * MS);
}

/// A number of the sender has 64 bits with a sign. A number outside is refused.
#[test]
fn the_ends_of_pos() {
    let most = 9_223_372_036_854_775_807;
    let mut m = desk();
    hear(&mut m, 850, Some(most));
    // most - 2 = 9,223,372,036,854,775,805 = 4 x 2,305,843,009,213,693,951 + 1.
    assert_eq!(bar(&m), int(1));
    enter(
        &mut m,
        1_360 * MS,
        0,
        1_350 * MS,
        "beat",
        beat(3, Some(-most)),
    );
    // -most - 3 = -(4 x 2,305,843,009,213,693,952 + 2): 2 below a multiple of 4.
    assert_eq!(bar(&m), int(2));
    assert_eq!(m.counts.get("refused-item"), None);
    enter(
        &mut m,
        1_860 * MS,
        0,
        1_850 * MS,
        "beat",
        beat(3, Some(most + 1)),
    );
    assert_eq!(m.counts.get("refused-item"), Some(&1));
    assert_eq!(bar(&m), int(2));
}

/// A look for the next beat waits from wake 4. Wake 5 makes a dark frame at 450 ms. A beat
/// that is heard at 450 ms comes in wake 6, which has the frame time 450 ms too: the look
/// starts there. So the frame of wake 5 did not carry the press, and its outcome ends no
/// linger (K7; round 6, B06). The outcome of the frame of wake 6 ends it.
#[test]
fn a_look_that_a_beat_starts_is_new_in_the_wake_of_the_beat() {
    let mut m = desk();
    let attached = rec(&[("output", int(0)), ("stay", int(0)), ("run", int(1))]);
    enter(&mut m, 30, 5, 30, "output", tagged("attached", attached));
    let dark = (0, Tag::Rest);
    assert_eq!(
        enter(&mut m, 100 * MS, 5, 100 * MS, "start", start(1))[0],
        dark
    );
    assert_eq!(m.wake(450 * MS, vec![]).unwrap()[0], dark);
    let lit = (255, Tag::Source(0));
    let heard = enter(&mut m, 450 * MS, 0, 450 * MS, "beat", beat(3, None));
    assert_eq!(heard[0], lit);
    let item = |port: &str, value: Value| Entry::Item {
        stamp: 0,
        port: port.into(),
        value,
        owes: None,
    };
    let outcome = |number: i128| {
        let parts = [
            ("output", int(0)),
            ("run", int(1)),
            ("number", int(number)),
            ("frame", int(450 * MS)),
            ("t4", int(451 * MS)),
            ("result", tagged("accepted", int(451 * MS))),
            ("offered", Value::Arr(vec![Value::Bool(number == 6)])),
        ];
        item("output", tagged("outcome", rec(&parts)))
    };
    let id = rec(&[("slot", int(0)), ("generation", int(1))]);
    let entries = vec![item("release", id), outcome(5)];
    assert_eq!(m.wake(460 * MS, vec![(5, entries)]).unwrap()[0], lit);
    assert_eq!(
        m.wake(475 * MS, vec![(5, vec![outcome(6)])]).unwrap()[0],
        dark
    );
}
