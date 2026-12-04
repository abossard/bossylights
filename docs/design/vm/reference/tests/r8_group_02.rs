//! R8-02 of `../../rounds/phase-1-round-8.md`.

use vm_reference::kernel::Value;
use vm_reference::machine::{Entry, Machine, REPORTS};
use vm_reference::today::{Sizes, Tree, plain_look, text};
use vm_reference::{program, sexp};

mod trees;
use trees::{int, none, rec, tagged};

const MS: i128 = 1_000_000;
const TREE: Tree = Tree::one(1);

fn machine() -> Machine {
    let sizes = Sizes {
        plays: 1,
        grabs: 1,
        grab: 1,
        connections: 1,
        ids: 1,
        outputs: 2,
        tree: TREE,
    };
    let folder = std::env::var("ENGINE").unwrap_or_else(|_| "../engine".into());
    let patch = "(channel 0 0 0) (field 0 byte 0 fades latest (follows))";
    let source = text("empty-edit", sizes, 1, patch, &folder);
    Machine::start(program::load(&sexp::parse(&source).unwrap()[0]).unwrap(), 8)
}

fn item(at: i128, port: &str, value: Value) -> Entry {
    Entry::Item {
        stamp: at * MS,
        port: port.into(),
        value,
        owes: None,
    }
}

fn look(byte: Option<u8>) -> Value {
    let word = byte.map_or_else(
        || none("gap"),
        |byte| {
            tagged(
                "word",
                rec(&[("field", int(0)), ("value", int(u16::from(byte) * 257))]),
            )
        },
    );
    plain_look(TREE, 0, 1, false, vec![word])
}

fn start(at: i128, generation: u32, byte: Option<u8>) -> Entry {
    item(
        at,
        "start",
        rec(&[
            ("slot", int(0)),
            ("generation", int(generation)),
            ("number", int(7)),
            ("rank", int(2)),
            ("when", int(0)),
            ("look", look(byte)),
        ]),
    )
}

fn edit(at: i128, generation: u32, byte: Option<u8>) -> Entry {
    item(
        at,
        "plan",
        rec(&[
            ("slot", int(0)),
            ("generation", int(generation)),
            ("look", look(byte)),
        ]),
    )
}

fn release(at: i128, generation: u32) -> Entry {
    item(
        at,
        "release",
        rec(&[("slot", int(0)), ("generation", int(generation))]),
    )
}

fn attach(at: i128, output: u8) -> Entry {
    item(
        at,
        "output",
        tagged(
            "attached",
            rec(&[("output", int(output)), ("stay", int(0)), ("run", int(1))]),
        ),
    )
}

fn remove(at: i128, output: u8) -> Entry {
    item(at, "output", tagged("removed", int(output)))
}

fn accepted(m: &Machine, frame: i128, write: i128, output: u8) -> Entry {
    item(
        write,
        "output",
        tagged(
            "outcome",
            rec(&[
                ("output", int(output)),
                ("run", int(1)),
                ("number", int(m.n)),
                ("frame", int(frame * MS)),
                ("t4", int(write * MS)),
                ("result", tagged("accepted", int(write * MS))),
                (
                    "offered",
                    Value::Arr(m.offered.iter().copied().map(Value::Bool).collect()),
                ),
            ]),
        ),
    )
}

fn frame(m: &mut Machine, at: i128, commands: Vec<Entry>, reports: Vec<Entry>) -> u8 {
    m.wake(at * MS, vec![(5, commands), (REPORTS, reports)])
        .unwrap()[0]
        .0
}

fn cell_field<'a>(value: &'a Value, name: &str) -> &'a Value {
    let Value::Rec(fields) = value else {
        panic!("expected a record")
    };
    &fields.iter().find(|(field, _)| field == name).unwrap().1
}

fn play(m: &Machine) -> &Value {
    let Value::Arr(slots) = &m.cells[&("sources".into(), "slots".into())] else {
        panic!("expected slots")
    };
    let Value::Variant(tag, play) = &slots[0] else {
        panic!("expected a play slot")
    };
    assert_eq!(tag, "some");
    play
}

#[test]
fn r8_02_an_empty_play_owes_its_first_offered_row_to_the_outputs_at_the_edit() {
    for excuse in [false, true] {
        let mut m = machine();
        frame(&mut m, 90, vec![], vec![attach(90, 0)]);
        assert_eq!(frame(&mut m, 100, vec![start(100, 1, None)], vec![]), 0);
        let original = play(&m).clone();
        frame(&mut m, 105, vec![], vec![remove(105, 0), attach(105, 1)]);
        assert_eq!(
            frame(&mut m, 110, vec![edit(110, 1, Some(255))], vec![]),
            255
        );
        let receipt = accepted(&m, 110, 111, 1);
        assert_eq!(frame(&mut m, 115, vec![edit(115, 1, Some(42))], vec![]), 42);

        assert_eq!(frame(&mut m, 120, vec![release(120, 1)], vec![]), 255);
        for field in ["generation", "start", "order"] {
            assert_eq!(cell_field(play(&m), field), cell_field(&original, field));
        }
        assert_eq!(m.counted("lingers", None), 1);
        let result = if excuse { remove(125, 1) } else { receipt };
        assert_eq!(frame(&mut m, 125, vec![], vec![result]), 0);
        assert_eq!(m.counted("excused", Some(0)), 0);
        assert_eq!(m.counted("excused", Some(1)), u64::from(excuse));
    }
}

#[test]
fn r8_02_a_release_before_an_offered_row_leaves_no_tap() {
    for removed in [false, true] {
        let mut m = machine();
        frame(&mut m, 90, vec![], vec![attach(90, 0)]);
        assert_eq!(frame(&mut m, 100, vec![start(100, 1, None)], vec![]), 0);
        let reports = if removed {
            vec![remove(115, 0)]
        } else {
            vec![]
        };
        assert_eq!(
            frame(
                &mut m,
                120,
                vec![edit(110, 1, Some(255)), release(120, 1)],
                reports
            ),
            0
        );
        assert_eq!(m.counted("lingers", None), 0);
        assert_eq!(m.counted("excused", Some(0)), 0);
    }
}

#[test]
fn r8_02_a_later_edit_cannot_rearm_a_served_duty() {
    for initial in [None, Some(255)] {
        let mut m = machine();
        frame(&mut m, 90, vec![], vec![attach(90, 0)]);
        frame(&mut m, 100, vec![start(100, 1, initial)], vec![]);
        assert_eq!(
            frame(&mut m, 110, vec![edit(110, 1, Some(255))], vec![]),
            255
        );
        let receipt = accepted(&m, 110, 111, 0);
        frame(&mut m, 115, vec![], vec![receipt]);
        let proof = accepted(&m, 115, 116, 0);
        frame(&mut m, 116, vec![], vec![proof]);
        assert_eq!(frame(&mut m, 117, vec![edit(117, 1, None)], vec![]), 0);
        assert_eq!(frame(&mut m, 118, vec![edit(118, 1, Some(42))], vec![]), 42);
        assert_eq!(frame(&mut m, 120, vec![release(120, 1)], vec![]), 0);
        assert_eq!(m.counted("lingers", None), 0);
    }
}

#[test]
fn r8_02_an_older_frame_at_the_edit_time_cannot_serve_the_edited_play() {
    let mut m = machine();
    frame(&mut m, 90, vec![start(90, 1, Some(42))], vec![]);
    frame(&mut m, 95, vec![], vec![attach(95, 0)]);
    assert_eq!(frame(&mut m, 110, vec![], vec![]), 42);
    let old = accepted(&m, 110, 111, 0);
    assert_eq!(
        frame(
            &mut m,
            110,
            vec![release(110, 1), start(110, 2, None)],
            vec![]
        ),
        0
    );
    assert_eq!(
        frame(&mut m, 110, vec![edit(110, 2, Some(255))], vec![]),
        255
    );
    let edited = accepted(&m, 110, 112, 0);
    assert_eq!(frame(&mut m, 120, vec![release(120, 2)], vec![old]), 255);
    assert_eq!(frame(&mut m, 125, vec![], vec![edited]), 0);
}

#[test]
fn r9_08_stored_words_with_no_target_field_owe_no_output() {
    let mut m = machine();
    frame(&mut m, 90, vec![], vec![attach(90, 0)]);
    let mut press = start(100, 1, Some(255));
    let Entry::Item { value, .. } = &mut press else {
        unreachable!()
    };
    fn field<'a>(v: &'a mut Value, name: &str) -> &'a mut Value {
        let Value::Rec(fields) = v else {
            panic!("expected record")
        };
        &mut fields.iter_mut().find(|(key, _)| key == name).unwrap().1
    }
    let Value::Arr(targets) = field(field(value, "look"), "targets") else {
        unreachable!()
    };
    let Value::Arr(fields) = field(&mut targets[0], "fields") else {
        unreachable!()
    };
    fields[0] = none("gap");
    assert_eq!(frame(&mut m, 100, vec![press], vec![]), 0);
    assert_eq!(m.offered, [false]);
    assert_eq!(m.counts.get("refused-item"), None);
    frame(&mut m, 110, vec![], vec![remove(110, 0)]);
    assert_eq!(m.counted("excused", Some(0)), 0);
    frame(&mut m, 111, vec![], vec![attach(111, 1)]);
    assert_eq!(frame(&mut m, 112, vec![edit(112, 1, Some(0))], vec![]), 0);
    assert_eq!(m.offered, [true]);
    frame(&mut m, 113, vec![], vec![remove(113, 1)]);
    assert_eq!(m.counted("excused", Some(1)), 1);
}
