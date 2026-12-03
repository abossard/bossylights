//! K7, a tap gives light (`contract.md`, K7; Q9 = A): the rows of `Lingering` in the engine
//! program (`../engine/3-plays.vm`, `duty`; `4-engine.vm`), as one table of wakes. Part 2C
//! of Phase 1. `linger_law.rs` has L3 on generated inputs.

use vm_reference::kernel::Value;
use vm_reference::machine::{Entry, Machine};
use vm_reference::mix::Tag;
use vm_reference::today::{Sizes, Tree, plain_look, text};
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
/// The output has a device: run `run` of the output starts.
fn attach(stay: u64, run: u64) -> (&'static str, Value) {
    let parts = [
        ("output", int(0)),
        ("stay", int(stay * MS)),
        ("run", int(run)),
    ];
    ("output", tagged("attached", rec(&parts)))
}
/// The outcome of the frame with the frame time `frame`, in the run `run` of the output.
/// Each row of the table is one wake. So the loop that runs the table gives the number of
/// the frame: the number of the wake with that frame time.
fn outcome(run: u64, frame: u64, result: Value) -> (&'static str, Value) {
    let parts = [
        ("output", int(0)),
        ("run", int(run)),
        ("number", int(0)),
        ("frame", int(frame * MS)),
        ("t4", int(frame * MS)),
        ("result", result),
        ("offered", Value::Arr(vec![Value::Bool(frame == 900)])),
    ];
    ("output", tagged("outcome", rec(&parts)))
}
/// The item with the number of its frame: the row of the table with its frame time.
fn numbered(value: Value, times: &[u64]) -> Value {
    let Value::Variant(tag, inner) = &value else {
        return value;
    };
    let (true, Value::Rec(parts)) = (tag == "outcome", &**inner) else {
        return value;
    };
    let frame = &parts.iter().find(|p| p.0 == "frame").unwrap().1;
    let row = times.iter().position(|t| int(t * MS) == *frame).unwrap();
    let parts = parts.iter().cloned().map(|(name, v)| {
        let v = if name == "number" {
            int(row as u64 + 1)
        } else {
            v
        };
        (name, v)
    });
    tagged("outcome", Value::Rec(parts.collect()))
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
    let free = (
        "grab",
        rec(&[("entry", int(0)), ("change", tagged("free", unit()))]),
    );
    // One step of 1/16 beat that plays once: 60 s / 124 / 16 = 30.24 ms.
    let word = tagged("word", rec(&[("field", int(0)), ("value", int(65535))]));
    let start = (
        "start",
        rec(&[
            ("slot", int(0)),
            ("generation", int(0)),
            ("number", int(1)),
            ("rank", int(2)),
            ("when", int(0)),
            (
                "look",
                plain_look(Tree::one(1), 1 << 28, 1, true, vec![word]),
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
            vec![attach(50, 1)],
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
            vec![outcome(1, 200, tagged("dropped", unit()))],
            rest,
            raw(200),
            "a dropped frame leaves it Owed",
        ),
        (
            250,
            vec![outcome(1, 225, accepted(226))],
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
            vec![outcome(1, 400, tagged("failed", unit()))],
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
        (550, vec![attach(50, 2)], rest, rest, "attached again"),
        (600, vec![set(6), release()], rest, raw(6), "a tap"),
        (
            625,
            vec![outcome(2, 550, accepted(551))],
            rest,
            raw(6),
            "a frame from before the press does not carry it",
        ),
        (
            650,
            vec![(
                "output",
                tagged(
                    "silent",
                    rec(&[
                        ("output", int(0)),
                        ("run", int(2)),
                        ("eligible", int(650 * MS)),
                        ("through", int(650 * MS)),
                    ]),
                ),
            )],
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
            vec![release(), outcome(2, 700, accepted(701))],
            rest,
            raw(20),
            "released, Carried until 751",
        ),
        (
            760,
            vec![attach(0, 3), grab.clone()],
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
            vec![outcome(3, 825, accepted(826))],
            lit,
            rest,
            "stay 0: Met in the wake that takes the outcome",
        ),
        (
            900,
            vec![attach(50, 4), free, start],
            (255, Tag::Source(0)),
            rest,
            "another device. The grab goes at once. A play that plays once, for 30.24 ms",
        ),
        (
            940,
            vec![outcome(4, 900, accepted(905))],
            (255, Tag::Source(0)),
            rest,
            "the play ended at 930.24 ms: it lingers, Carried until 955",
        ),
        (
            954,
            vec![],
            (255, Tag::Source(0)),
            rest,
            "954 is before 955",
        ),
        (955, vec![], rest, rest, "Met: the play goes"),
    ];
    let times: Vec<u64> = table.iter().map(|row| row.0).collect();
    for (time, items, zero, one, row) in table {
        let entries = items
            .into_iter()
            .map(|(port, value)| Entry::Item {
                stamp: i128::from(time * MS),
                port: port.into(),
                value: numbered(value, &times),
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
    // The counts of K7, by hand. Lingers: the taps at 200, 400, 500, 600, 700 and the
    // release at 725 (raw holds); Blackout off at 800 and at 825; the play that ended, in
    // the instant at 940. Excused, output 0: the failed frame at 425, `removed` at 525 and
    // `silent` at 650. Not counted: a new press that takes the place (700, 800), and the
    // grab at 900, whose obligation was met before the other device came.
    // They are counts of the machine: one count of lingers, and one for each output.
    assert_eq!(machine.counted("lingers", None), 6 + 2 + 1);
    let excused = [0, 1].map(|o| machine.counted("excused", Some(o)));
    assert_eq!(excused, [3, 0]);
}
