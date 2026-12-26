//! Every order of presses, Blackout, loss and return of a device, change of route, opening of a
//! device and stop of the engine, within the limits of each row (@SMALL-REST @OUTPUT-MODEL). The
//! rows with a loss cover @REPLUG-FRESH and @REPLUG-ALWAYS. In the rows with a device that ends,
//! the recovery worker opens the next one. The rules are in [`Rule`].

use output_orders::path::{Limits, May, Rule, Who};
use output_orders::search::{Promise, Report, search};

const fn up_to(presses: u8, losses: u8, reroutes: u8) -> Limits {
    Limits::new(presses, losses, reroutes)
}

fn check(name: &str, limits: &Limits, promises: &[Promise]) {
    let report = search(limits, promises);
    println!(
        "{name}: {} worlds, {} steps, depth {}",
        report.worlds, report.steps, report.depth
    );
    let faults: String = report.faults.iter().map(ToString::to_string).collect();
    assert!(faults.is_empty(), "{name}\n{faults}");
}

#[test]
fn no_order_of_events_breaks_a_rule() {
    for (name, limits) in [
        ("2 presses, a loss", up_to(2, 1, 0).with(May::MissQuestion)),
        ("2 losses", up_to(2, 2, 0)),
        ("2 presses, a loss, a stop", up_to(2, 1, 0).with(May::Stop)),
        (
            "2 presses, a change of route or of kind",
            up_to(2, 0, 1).with(May::OtherKind),
        ),
        (
            "a change of route or of kind, a stop",
            up_to(1, 0, 1).with(May::OtherKind).with(May::Stop),
        ),
        ("a loss in a change of route", up_to(1, 1, 1)),
        (
            "2 changes of route or of kind",
            up_to(0, 0, 2).with(May::OtherKind),
        ),
        (
            "a first device, then a loss",
            up_to(2, 1, 1).with(May::StartEmpty),
        ),
        (
            "a first device, a change of kind, a stop",
            up_to(0, 0, 2)
                .with(May::StartEmpty)
                .with(May::OtherKind)
                .with(May::Stop),
        ),
        (
            "a loss, and wakes with nothing due",
            up_to(1, 1, 0).with(May::NotDue),
        ),
        (
            "2 presses, a device that ends, a change of route",
            up_to(2, 0, 1).with(May::DeviceEnds),
        ),
        (
            "a device that ends, a change of route or of kind",
            up_to(1, 0, 1).with(May::DeviceEnds).with(May::OtherKind),
        ),
        (
            "a device that ends, a change of route, a stop",
            up_to(0, 0, 1).with(May::DeviceEnds).with(May::Stop),
        ),
        (
            "a device that ends, a change of route, a loss",
            up_to(0, 1, 1).with(May::DeviceEnds),
        ),
    ] {
        check(name, &limits, &[]);
    }
}

#[test]
fn what_must_come_comes() {
    const ALL: [Promise; 2] = [
        Promise {
            rule: Rule::EachPressArrives,
            only: None,
        },
        Promise {
            rule: Rule::NoWaitWithoutEnd,
            only: None,
        },
    ];
    /// Every other thread can hang for good, at any step.
    const ALONE: [Promise; 1] = [Promise {
        rule: Rule::SecondOutputGoesOn,
        only: Some(&[Who::Tick, Who::Second]),
    }];
    let rows: [(&str, Limits, &[Promise]); 9] = [
        (
            "2 presses, a loss",
            up_to(2, 1, 0).with(May::MissQuestion),
            &ALL,
        ),
        ("2 losses", up_to(1, 2, 0), &ALL),
        ("a press, a stop", up_to(1, 0, 0).with(May::Stop), &ALL),
        (
            "a change of route or of kind",
            up_to(1, 0, 1).with(May::OtherKind),
            &ALL,
        ),
        (
            "a change of route, a stop",
            up_to(0, 0, 1).with(May::Stop),
            &ALL,
        ),
        ("a first device", up_to(2, 0, 1).with(May::StartEmpty), &ALL),
        (
            "a device that ends, then a change of route",
            up_to(1, 0, 1).with(May::DeviceEnds),
            &ALL,
        ),
        (
            "a second output beside a loss",
            up_to(1, 1, 0).with(May::SecondOutput),
            &ALONE,
        ),
        (
            "a second output beside a change of route",
            up_to(1, 0, 1).with(May::StartEmpty).with(May::SecondOutput),
            &ALONE,
        ),
    ];
    for (name, limits, promises) in rows {
        check(name, &limits, promises);
    }
}

#[test]
fn a_shortcut_of_the_search_hides_no_order() {
    let found = |limits: &Limits| -> (_, Vec<Rule>) {
        let Report { views, faults, .. } = search(limits, &[]);
        (views, faults.iter().map(|fault| fault.rule).collect())
    };
    for limits in [
        up_to(2, 1, 0).with(May::MissQuestion),
        up_to(1, 1, 0).with(May::Stop),
        up_to(1, 0, 1).with(May::OtherKind),
        up_to(1, 0, 1).with(May::StartEmpty).with(May::Stop),
        up_to(1, 0, 1).with(May::DeviceEnds),
    ] {
        let every = limits.with(May::NoShortcut);
        assert_eq!(found(&limits), found(&every), "{limits:?}");
    }
}
