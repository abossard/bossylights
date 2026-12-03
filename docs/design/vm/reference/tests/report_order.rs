//! Each output supplies an ordered stream, even though all streams use one queue.
use vm_reference::kernel::Value;
use vm_reference::machine::{Entry, Machine, REPORTS};
use vm_reference::{program, sexp, today};
mod trees;
use trees::{int, rec, tagged};

fn engine() -> Machine {
    let sizes = today::Sizes {
        plays: 1,
        grabs: 1,
        grab: 1,
        connections: 1,
        ids: 1,
        outputs: 2,
        tree: today::Tree::one(1),
    };
    let text = today::text("two", sizes, 1, "(channel 0 0 0)", "../engine");
    Machine::start(program::load(&sexp::parse(&text).unwrap()[0]).unwrap(), 8)
}
fn item(stamp: i128, port: &str, value: Value) -> Entry {
    Entry::Item {
        stamp,
        port: port.into(),
        value,
        owes: None,
    }
}
fn write(output: u64, stamp: u64, done: u64) -> Entry {
    item(
        stamp.into(),
        "output",
        tagged(
            "outcome",
            rec(&[
                ("output", int(output)),
                ("run", int(1)),
                ("number", int(2)),
                ("frame", int(100)),
                ("t4", int(stamp)),
                ("result", tagged("accepted", int(done))),
                ("offered", Value::Arr(vec![Value::Bool(false)])),
            ]),
        ),
    )
}
fn stamps(m: &Machine) -> Vec<i128> {
    m.log
        .iter()
        .filter(|r| r.what == "output" || r.what == "release-channel")
        .map(|r| r.from.stamp)
        .collect()
}
#[test]
fn a_pending_write_blocks_only_its_own_output() {
    let mut m = engine();
    m.wake(
        105,
        vec![(
            REPORTS,
            vec![write(0, 101, 120), write(0, 102, 102), write(1, 103, 103)],
        )],
    )
    .unwrap();
    assert_eq!(stamps(&m), [103]);
    m.wake(120, vec![]).unwrap();
    assert_eq!(stamps(&m), [101, 102]);
}
#[test]
fn another_output_cannot_raise_a_delayed_writes_turn() {
    let mut m = engine();
    m.wake(110, vec![(REPORTS, vec![write(1, 105, 105)])])
        .unwrap();
    m.wake(
        120,
        vec![
            (REPORTS, vec![write(0, 101, 120)]),
            (3, vec![item(103, "release-channel", int(0))]),
        ],
    )
    .unwrap();
    assert_eq!(stamps(&m), [101, 103]);
}
