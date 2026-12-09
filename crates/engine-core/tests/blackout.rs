//! The statechart of Blackout (`docs/design/slice.md`), through `BlackoutHold::step`: the
//! change that one hand's event causes, or `Same` when nothing changes.

use engine_core::{BlackoutAsk, BlackoutEvent, BlackoutHold, BlackoutStep};

const fn hold(latched: bool, holders: u32) -> BlackoutHold {
    BlackoutHold { latched, holders }
}

#[test]
fn an_event_changes_only_what_the_tables_say() {
    let latch = |on| BlackoutEvent::Ask(BlackoutAsk::Latch { on });
    let ask = |on| BlackoutEvent::Ask(BlackoutAsk::Hold { on });
    // (before, the hand holds, event, step). Another hand holds when `holders` counts more.
    let cases = [
        (
            hold(false, 0),
            false,
            latch(true),
            BlackoutStep::Latch(hold(true, 0)),
        ),
        (hold(true, 0), false, latch(true), BlackoutStep::Same),
        (
            hold(true, 1),
            true,
            latch(false),
            BlackoutStep::Latch(hold(false, 1)),
        ),
        (hold(false, 1), true, latch(false), BlackoutStep::Same),
        (
            hold(false, 0),
            false,
            ask(true),
            BlackoutStep::Holds(hold(false, 1)),
        ),
        (hold(false, 1), true, ask(true), BlackoutStep::Same),
        (
            hold(true, 2),
            true,
            ask(false),
            BlackoutStep::LetsGo(hold(true, 1)),
        ),
        (hold(false, 1), false, ask(false), BlackoutStep::Same),
        (
            hold(false, 1),
            true,
            BlackoutEvent::Drops,
            BlackoutStep::LetsGo(hold(false, 0)),
        ),
        (
            hold(false, 1),
            false,
            BlackoutEvent::Drops,
            BlackoutStep::Same,
        ),
    ];
    for (before, held, event, step) in cases {
        assert_eq!(
            before.step(held, event),
            step,
            "{before:?}, held {held}, {event:?}"
        );
    }
}
