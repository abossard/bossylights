mod common;

use common::dmx_attribution::{Attribution, DmxPosition, Phase, TakeEvidence, TakeState};
use common::{DmxTakes, TracedDmx};
use engine::{Device, Outcome};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

#[test]
fn dmx_attribution_requires_opening_and_ordinal_evidence() {
    use Attribution::{ActiveOrdinal, RemovedOpening, Unknown};
    let replay = DmxPosition {
        phase: Phase::Replay,
        removed: Some(1),
        reset_index: 4,
        active: Some(2),
        active_port: Some(2),
        index: 7,
        ordinal: 4,
        prefix_agrees: true,
    };
    for (case, position, selected, expected) in [
        ("removed", replay, Some((1, 1, 5)), RemovedOpening),
        ("active", replay, Some((2, 2, 4)), ActiveOrdinal),
        ("ordinal", replay, Some((2, 2, 3)), Unknown),
        ("port", replay, Some((2, 3, 4)), Unknown),
        ("missing", replay, None, Unknown),
        (
            "unknown opening",
            DmxPosition {
                active: None,
                ..replay
            },
            Some((1, 1, 5)),
            Unknown,
        ),
        (
            "unknown port",
            DmxPosition {
                active_port: None,
                ..replay
            },
            Some((2, 2, 4)),
            Unknown,
        ),
        (
            "unmatched prefix",
            DmxPosition {
                prefix_agrees: false,
                ..replay
            },
            Some((2, 2, 4)),
            Unknown,
        ),
        (
            "before reset",
            DmxPosition { index: 3, ..replay },
            Some((1, 1, 4)),
            Unknown,
        ),
        (
            "ambiguous removal",
            DmxPosition {
                removed: None,
                ..replay
            },
            Some((2, 2, 4)),
            Unknown,
        ),
        (
            "reversed openings",
            DmxPosition {
                removed: Some(3),
                ..replay
            },
            Some((2, 2, 4)),
            Unknown,
        ),
        (
            "night",
            DmxPosition {
                phase: Phase::Night,
                removed: None,
                reset_index: 0,
                active: Some(1),
                active_port: Some(1),
                index: 3,
                ..replay
            },
            Some((1, 1, 4)),
            ActiveOrdinal,
        ),
    ] {
        assert_eq!(position.identify(selected), expected, "{case}");
    }
}

#[test]
fn missing_capture_reports_only_a_matching_return_from_take() {
    let position = DmxPosition {
        phase: Phase::Replay,
        removed: Some(1),
        reset_index: 1,
        active: Some(2),
        active_port: Some(2),
        index: 2,
        ordinal: 2,
        prefix_agrees: true,
    };
    let green = [0, 255, 0, 0, 255, 0];
    let accepted = TakeState::Returned {
        outcome: Outcome::Accepted,
        slots_1_to_6: Some(green),
    };
    let dropped = TakeState::Returned {
        outcome: Outcome::Dropped,
        slots_1_to_6: Some(green),
    };
    let failed = TakeState::Returned {
        outcome: Outcome::Failed,
        slots_1_to_6: Some(green),
    };
    for (case, pos, absent, prior, take, expected) in [
        (
            "queued green",
            position,
            true,
            true,
            accepted,
            TakeEvidence::Queued(green),
        ),
        (
            "dropped",
            position,
            true,
            true,
            dropped,
            TakeEvidence::Declined(Outcome::Dropped),
        ),
        (
            "refused",
            position,
            true,
            true,
            failed,
            TakeEvidence::Declined(Outcome::Failed),
        ),
        (
            "not seen",
            position,
            true,
            true,
            TakeState::NotSeen,
            TakeEvidence::Unknown,
        ),
        (
            "in flight",
            position,
            true,
            true,
            TakeState::InFlight,
            TakeEvidence::Unknown,
        ),
        (
            "capture arrived",
            position,
            false,
            true,
            accepted,
            TakeEvidence::Unknown,
        ),
        (
            "unmatched prior take",
            position,
            true,
            false,
            accepted,
            TakeEvidence::Unknown,
        ),
        (
            "reopened port",
            DmxPosition {
                active_port: None,
                ..position
            },
            true,
            true,
            accepted,
            TakeEvidence::Unknown,
        ),
        (
            "unmatched prior read",
            DmxPosition {
                prefix_agrees: false,
                ..position
            },
            true,
            true,
            accepted,
            TakeEvidence::Unknown,
        ),
    ] {
        assert_eq!(pos.missing_capture(absent, prior, take), expected, "{case}");
    }
}

#[test]
fn take_trace_preserves_calls_and_returns_even_when_full() {
    struct Adapter {
        count: Arc<AtomicUsize>,
        log: Arc<DmxTakes>,
    }

    impl Device for Adapter {
        fn take(&mut self, bytes: &[u8]) -> Outcome {
            let n = self.count.fetch_add(1, Ordering::Relaxed) + 1;
            if n <= 3 {
                assert_eq!(self.log.at(n), TakeState::InFlight);
                assert_eq!(bytes, [0, 255, 0, 0, 255, 0]);
            }
            match n {
                1 => Outcome::Accepted,
                2 => Outcome::Dropped,
                _ => Outcome::Failed,
            }
        }
    }

    let log = Arc::new(DmxTakes::default());
    let count = Arc::new(AtomicUsize::new(0));
    let adapter = Adapter {
        count: count.clone(),
        log: log.clone(),
    };
    let mut trace = TracedDmx::new(Box::new(adapter), log.clone());
    let green = [0, 255, 0, 0, 255, 0];
    for (i, outcome) in [Outcome::Accepted, Outcome::Dropped, Outcome::Failed]
        .into_iter()
        .enumerate()
    {
        let ordinal = i + 1;
        assert_eq!(log.at(ordinal), TakeState::NotSeen);
        assert_eq!(trace.take(&green), outcome);
        assert_eq!(count.load(Ordering::Relaxed), ordinal);
        assert_eq!(
            log.at(ordinal),
            TakeState::Returned {
                outcome,
                slots_1_to_6: Some(green)
            }
        );
    }
    assert!(!log.overflowed());
    assert_eq!(trace.take(&[]), Outcome::Failed);
    assert_eq!(
        log.at(4),
        TakeState::Returned {
            outcome: Outcome::Failed,
            slots_1_to_6: None
        }
    );
    for ordinal in 5..=512 {
        assert_eq!(trace.take(&[]), Outcome::Failed);
        assert_eq!(count.load(Ordering::Relaxed), ordinal);
    }
    assert!(log.overflowed());
}
