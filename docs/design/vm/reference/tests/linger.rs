//! K7, a tap gives light (`contract.md`, K7; Q9 = A): the rows of `Lingering` in the engine
//! program (`../engine/3-plays.vm`, `duty`; `4-engine.vm`), as one table of wakes. Part 2C
//! of Phase 1, not complete: L3 on generated inputs is not written.

use vm_reference::kernel::Value;
use vm_reference::machine::{Entry, Machine};
use vm_reference::mix::Tag;
use vm_reference::today::{Sizes, Tree, text};
use vm_reference::{program, sexp};

fn int(n: u64) -> Value {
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
const MS: u64 = 1_000_000;
fn attach(stay: u64) -> (&'static str, Value) {
    (
        "output",
        tagged(
            "attached",
            rec(&[("output", int(0)), ("stay", int(stay * MS))]),
        ),
    )
}
fn outcome(frame: u64, result: Value) -> (&'static str, Value) {
    (
        "output",
        tagged(
            "outcome",
            rec(&[
                ("output", int(0)),
                ("frame", int(frame * MS)),
                ("result", result),
            ]),
        ),
    )
}
fn accepted(w: u64) -> Value {
    tagged("accepted", int(w * MS))
}
fn set(byte: u64) -> (&'static str, Value) {
    (
        "set-channel",
        rec(&[("channel", int(1)), ("byte", int(byte))]),
    )
}
fn release() -> (&'static str, Value) {
    ("release-channel", int(1))
}
fn blackout(on: bool) -> (&'static str, Value) {
    (
        "blackout",
        rec(&[("connection", int(0)), ("on", Value::Bool(on))]),
    )
}

/// The frame time in ms, the items, channel 0, channel 1, the row of K7.
type Row = (
    u64,
    Vec<(&'static str, Value)>,
    (u8, Tag),
    (u8, Tag),
    &'static str,
);

#[test]
fn a_tap_stays_for_the_stay_time_of_each_attached_output() {
    let sizes = Sizes {
        plays: 1,
        grabs: 1,
        grab: 1,
        connections: 1,
        ids: 1,
        outputs: 2,
        tree: Tree::one(1),
    };
    let patch = "(channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1))";
    let engine = std::env::var("ENGINE").unwrap_or("../engine".into());
    let text = text("today", sizes, 2, patch, &engine);
    let mut machine = Machine::start(program::load(&sexp::parse(&text).unwrap()[0]).unwrap(), 8);
    let unit = || rec(&[]);
    let grab = (
        "grab",
        rec(&[
            ("entry", int(0)),
            (
                "change",
                tagged(
                    "start",
                    Value::Arr(vec![tagged(
                        "word",
                        rec(&[("field", int(0)), ("value", int(65535))]),
                    )]),
                ),
            ),
        ]),
    );
    let raw = |byte: u8| (byte, Tag::Raw);
    let rest = (0, Tag::Rest);
    let lit = (255, Tag::Source(1));
    let dark = (0, Tag::Source(1));
    // (frame time in ms, the items, channel 0, channel 1, the row of K7)
    let table: Vec<Row> = vec![
        (
            50,
            vec![set(9), release()],
            rest,
            rest,
            "no output: the release applies at once, as today",
        ),
        (
            100,
            vec![attach(50)],
            rest,
            rest,
            "an output with a stay time of 50 ms",
        ),
        (
            200,
            vec![set(200), release()],
            rest,
            raw(200),
            "a tap in one wake: Owed, the source lingers",
        ),
        (
            225,
            vec![outcome(200, tagged("dropped", unit()))],
            rest,
            raw(200),
            "a dropped frame leaves it Owed",
        ),
        (
            250,
            vec![outcome(225, accepted(226))],
            rest,
            raw(200),
            "Carried until 226 + 50 ms",
        ),
        (275, vec![], rest, raw(200), "275 is before 276"),
        (
            300,
            vec![],
            rest,
            rest,
            "Met: the first wake at or after w + stay",
        ),
        (400, vec![set(7), release()], rest, raw(7), "a tap"),
        (
            425,
            vec![outcome(400, tagged("failed", unit()))],
            rest,
            rest,
            "a failed frame with the press: Excused",
        ),
        (500, vec![set(8), release()], rest, raw(8), "a tap"),
        (
            525,
            vec![("output", tagged("removed", int(0)))],
            rest,
            rest,
            "the output is removed: Excused",
        ),
        (550, vec![attach(50)], rest, rest, "attached again"),
        (600, vec![set(6), release()], rest, raw(6), "a tap"),
        (
            625,
            vec![outcome(575, accepted(560))],
            rest,
            raw(6),
            "a frame from before the press does not carry it",
        ),
        (
            650,
            vec![("output", tagged("silent", int(0)))],
            rest,
            rest,
            "no frame for 11 periods: Excused",
        ),
        (
            700,
            vec![set(10), release(), set(20)],
            rest,
            raw(20),
            "a new press ends the linger at once",
        ),
        (
            725,
            vec![release(), outcome(700, accepted(701))],
            rest,
            raw(20),
            "released, Carried until 751",
        ),
        (
            760,
            vec![attach(0), grab.clone()],
            lit,
            rest,
            "Met. Another device with stay 0, and a grab at full",
        ),
        (
            800,
            vec![blackout(true), blackout(false), blackout(true)],
            dark,
            rest,
            "on, off, on in one wake ends dark",
        ),
        (
            825,
            vec![blackout(false)],
            dark,
            rest,
            "the hold is released and lingers: Owed",
        ),
        (
            850,
            vec![outcome(825, accepted(826))],
            lit,
            rest,
            "stay 0: Met in the wake that takes the outcome",
        ),
    ];
    for (time, items, zero, one, row) in table {
        let entries = items
            .into_iter()
            .map(|(port, value)| Entry::Item {
                stamp: i128::from(time * MS),
                port: port.into(),
                value,
                owes: None,
            })
            .collect();
        let frame = machine
            .wake(i128::from(time * MS), vec![(3, entries)])
            .unwrap();
        assert_eq!(
            machine.counts.get("refused-item").copied().unwrap_or(0),
            0,
            "{row}"
        );
        assert_eq!((frame[0], frame[1]), (zero, one), "at {time} ms: {row}");
    }
}
