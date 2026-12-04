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

fn ports(name: &str, count: usize) -> vm_reference::program::Program {
    let last = count - 1;
    let source=format!("(program {name} (const outputs {count}) (patch (space 1))
      (type out (variant (outcome (rec (output (int 0 {last})) (t4 (int 0 999)))) (removed (int 0 {last}))))
      (port output out) (block sink (on output e))
      (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
      (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))");
    program::load(&sexp::parse(&source).unwrap()[0]).unwrap()
}
fn outcome(o: i128, at: i128, done: i128) -> Entry {
    item(
        at,
        "output",
        tagged("outcome", rec(&[("output", int(o)), ("t4", int(done))])),
    )
}
#[test]
fn r9_12_each_prepared_output_has_its_own_turn_before_and_after_installation() {
    for refuses in [false, true] {
        let base = ports("one", 1);
        let old = if refuses {
            ports("stale", 1)
        } else {
            base.clone()
        };
        let mut m = Machine::start(base, 2);
        m.publish(
            50,
            vm_reference::machine::prepare(&old, ports("three", 3), &[], 7, 2).unwrap(),
        )
        .unwrap();
        for report in [outcome(1, 60, 120), outcome(2, 65, 65)] {
            assert!(m.publish_report(|| report));
        }
        m.wake(100, vec![]).unwrap();
        assert_eq!(m.pending_report_count(), 1);
        assert_eq!(stamps(&m), if refuses { vec![] } else { vec![65] });
        // An older stamp on producer 2 cannot pass its prior event; it must not raise 1.
        m.wake(120, vec![(REPORTS, vec![outcome(2, 55, 55)])])
            .unwrap();
        if !refuses {
            assert_eq!(stamps(&m), [60, 55]);
        }
        assert_eq!(m.pending_report_count(), 0);
    }
}

#[test]
fn a_generic_producer_keeps_its_key_without_an_output_field_or_size_constant() {
    let p = ports("generic", 2).id.replace("(const outputs 2)", "");
    let mut m = Machine::start(program::load(&sexp::parse(&p).unwrap()[0]).unwrap(), 2);
    m.prepare_outputs(2);
    assert!(m.publish_from(0, || outcome(0, 60, 120)));
    assert!(m.publish_from(1, || outcome(0, 65, 65)));
    assert!(!m.publish_from(99, || panic!("no prepared producer")));
    m.wake(100, vec![]).unwrap();
    assert_eq!(stamps(&m), [65]);
    m.prepare_outputs(1);
    m.wake(120, vec![]).unwrap();
    assert_eq!(stamps(&m), [60]);
}

#[test]
fn after_the_end_drains_a_reused_lane_has_no_old_floor() {
    let mut m = Machine::start(ports("two", 2), 2);
    for entry in [
        outcome(1, 90, 120),
        item(100, "output", tagged("removed", int(1))),
    ] {
        assert!(m.publish_report(|| entry));
    }
    m.wake(100, vec![]).unwrap();
    assert_eq!(m.pending_report_count(), 2);
    m.wake(120, vec![]).unwrap();
    assert_eq!(stamps(&m), [90, 100]);
    m.wake(
        121,
        vec![(REPORTS, vec![outcome(0, 75, 75), outcome(1, 50, 50)])],
    )
    .unwrap();
    assert_eq!(stamps(&m), [50, 75]);
    for i in 500..600 {
        m.wake(122, vec![(REPORTS, vec![outcome(i, 50, 50)])])
            .unwrap();
    }
    assert_eq!(m.counts.get("refused-item"), Some(&100));
}
