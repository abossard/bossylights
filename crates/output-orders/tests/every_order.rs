//! Every order of presses, Blackout, loss and return of a device, change of route, opening of a
//! device and stop of the engine, within the limits of each row (@OUTPUT-MODEL). The rows with
//! a loss cover @REPLUG-FRESH and @REPLUG-ALWAYS. The rules are in [`Rule`].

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
    // The two known faults. The owner decides on both.
    // - A stop ends the lanes, and nothing hands a dark frame before that (`front.rs`,
    //   `stop_outputs`).
    // - The output thread lets a frame in, and stands still until the adapter is lost, found
    //   again and its queue is empty. It queues the old frame before `try_ask` stores the
    //   settings, and the next frame is dropped in the same moment. The light shows the old
    //   frame once.
    let known = [
        (limits.may(May::Stop), Rule::DarkAtStop),
        (limits.losses > 0, Rule::NewestAfterReturn),
    ];
    for fault in &report.faults {
        assert!(known.contains(&(true, fault.rule)), "{name}\n{fault}");
    }
    for (_, rule) in known.iter().filter(|(shows, _)| *shows) {
        let fault = report.fault(*rule);
        assert!(
            fault.is_some(),
            "{name}: this fault is gone, take it out: {rule}"
        );
    }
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
    let rows: [(&str, Limits, &[Promise]); 8] = [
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
    ] {
        let every = limits.with(May::NoShortcut);
        assert_eq!(found(&limits), found(&every), "{limits:?}");
    }
}
