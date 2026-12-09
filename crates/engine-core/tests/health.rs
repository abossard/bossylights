//! From the unit tests of `health`, through the public API.

use engine_core::health::*;
use std::time::Duration;
use engine_core::*;


fn start() -> HealthSample {
    HealthSample::new(Duration::ZERO, 1, Status::Running)
}

fn record<const N: usize>(histogram: &mut Histogram<N>, time: Duration, count: u64) {
    if let Some(slot) = histogram.get_mut(bucket::<N>(time)) {
        *slot = slot.wrapping_add(count);
    }
}

#[test]
fn window_votes_from_exact_ranks() {
    use LateReason::{Both, HandoffLateness, PressToLight};
    use Verdict::{Bad, Clean, Insufficient};

    // (lateness under/over, press under/over, missing in window, verdict)
    let many = u64::MAX / 100;
    let table = [
        ((0, 0), (0, 0), 0, Insufficient),
        ((0, 19), (0, 0), 0, Insufficient),
        ((19, 0), (0, 20), 0, Insufficient),
        ((0, 20), (0, 0), 0, Bad(HandoffLateness)),
        ((20, 0), (0, 19), 0, Clean),
        ((20, 0), (0, 20), 0, Bad(PressToLight)),
        ((0, 20), (0, 20), 0, Bad(Both)),
        ((20, 0), (0, 20), 1, Clean),
        ((20, 0), (0, 20), 2, Clean),
        ((0, 20), (0, 20), 1, Bad(HandoffLateness)),
        ((99, 1), (19, 1), 0, Clean),
        ((98, 2), (19, 1), 0, Bad(HandoffLateness)),
        ((99, 1), (18, 2), 0, Bad(PressToLight)),
        ((99, 2), (19, 2), 0, Bad(Both)), // round 99.99 and 19.95 up
        ((100, 1), (20, 1), 0, Clean),
        (
            (99 * many - 1, many + 1),
            (95 * many - 1, 5 * many + 1),
            0,
            Bad(Both),
        ),
    ];
    let press_target = press_target(Rate::FortyFour);
    for ((late_ok, late_miss), (press_ok, press_miss), missing, verdict) in table {
        let mut earlier = start();
        // Both sides of this strict press target are in the same 100 us bucket.
        earlier.press_under_target = u64::MAX - 1;
        earlier.press_missing = 7;
        earlier.press_worst = press_target;
        record(&mut earlier.press, press_target, u64::MAX);
        let mut later = HealthSample {
            at: Duration::from_secs(4),
            lateness_worst: Duration::from_millis(1),
            press_missing: earlier.press_missing + missing,
            press_under_target: earlier.press_under_target.wrapping_add(press_ok),
            ..earlier
        };
        record(&mut later.lateness, Duration::from_nanos(999_999), late_ok);
        record(&mut later.lateness, Duration::from_millis(1), late_miss);
        record(
            &mut later.press,
            press_target - Duration::from_nanos(1),
            press_ok,
        );
        record(&mut later.press, press_target, press_miss);
        assert_eq!(
            window(&earlier, &later).verdict,
            verdict,
            "late {late_ok}/{late_miss}, press {press_ok}/{press_miss}, missing {missing}"
        );
    }
}

#[test]
fn window_reports_percentile_and_worst_bounds() {
    // Each metric gains its row's counts: low, middle, high. All times below are microseconds.
    // History may supply a larger worst. Only buckets gained in this window count.
    let typical = ([95, 4, 1], [95, 4, 1]);
    // p99 and p95 rank into the middle bucket here, p98 and p94 would not.
    let edge_ranks = ([98, 1, 1], [94, 1, 5]);
    // The median ranks into the low bucket of the first, the middle one of the second:
    // p51 and p49 would not.
    let median_ranks = ([50, 1, 49], [49, 2, 49]);
    // 101 samples: the median's nearest rank is 51 (50.5 rounded up), the middle bucket.
    // A rank rounded down would stay in the low one.
    let odd_total = ([50, 1, 50], [50, 1, 50]);
    // Bounds are (median, percentile, worst).
    for (history, late, press, counts, late_bounds, press_bounds) in [
        (
            90_000,
            [10, 201, 714],
            [499, 819, 929],
            typical,
            (100, 300, 800),
            (500, 500, 1_000),
        ),
        (
            0,
            [10, 201, 214],
            [430, 460, 470],
            typical,
            (100, 214, 214),
            (470, 470, 470),
        ),
        (
            0,
            [25_005, 29_000, 64_001],
            [50_100, 55_000, 81_002],
            typical,
            (64_001, 64_001, 64_001),
            (81_002, 81_002, 81_002),
        ),
        (
            0,
            [10, 201, 714],
            [10, 201, 714],
            edge_ranks,
            (100, 300, 714),
            (100, 300, 714),
        ),
        (
            0,
            [10, 201, 714],
            [10, 201, 714],
            median_ranks,
            (100, 714, 714),
            (300, 714, 714),
        ),
        (
            0,
            [10, 201, 714],
            [10, 201, 714],
            odd_total,
            (300, 714, 714),
            (300, 714, 714),
        ),
    ] {
        let mut earlier = start();
        earlier.lateness_worst = Duration::from_micros(history);
        earlier.press_worst = Duration::from_micros(history);
        record(&mut earlier.lateness, earlier.lateness_worst, 500);
        record(&mut earlier.press, earlier.press_worst, 500);
        let mut later = HealthSample {
            at: Duration::from_secs(4),
            ..earlier
        };
        for (((late_us, press_us), late_count), press_count) in
            late.into_iter().zip(press).zip(counts.0).zip(counts.1)
        {
            let latency = Duration::from_micros(press_us);
            let lateness = Duration::from_micros(late_us);
            record(&mut later.lateness, lateness, late_count);
            record(&mut later.press, latency, press_count);
            later.lateness_worst = later.lateness_worst.max(lateness);
            later.press_worst = later.press_worst.max(latency);
        }
        let measured = window(&earlier, &later);
        for (metric, gained, (median, percentile, worst)) in [
            (measured.lateness, counts.0, late_bounds),
            (measured.press_to_light, counts.1, press_bounds),
        ] {
            assert_eq!(
                metric,
                Some(MetricWindow {
                    median: Duration::from_micros(median),
                    percentile: Duration::from_micros(percentile),
                    worst: Duration::from_micros(worst),
                    samples: u32::try_from(gained.iter().sum::<u64>()).unwrap_or(u32::MAX),
                })
            );
        }
    }
}

#[test]
fn window_ranks_a_total_past_u64() {
    let lateness_worst = Duration::from_millis(1);
    let press_worst = Duration::from_millis(30);
    let mut later = HealthSample {
        at: Duration::from_secs(4),
        lateness_worst,
        press_worst,
        press_under_target: u64::MAX,
        ..start()
    };
    // Half the samples are in the upper bucket.
    for (lateness, press) in [
        (Duration::ZERO, Duration::ZERO),
        (lateness_worst, press_worst),
    ] {
        record(&mut later.lateness, lateness, u64::MAX);
        record(&mut later.press, press, u64::MAX);
    }
    let measured = window(&start(), &later);
    assert_eq!(measured.verdict, Verdict::Bad(LateReason::Both));
    assert_eq!(
        [measured.lateness, measured.press_to_light],
        // Half the samples rank the median into the first bucket: its upper edge.
        [lateness_worst, press_worst].map(|time| Some(MetricWindow {
            median: Duration::from_micros(100),
            percentile: time,
            worst: time,
            samples: u32::MAX,
        }))
    );
}

#[test]
fn window_counts_differences_across_wrap_and_saturates_for_display() {
    let many = u64::from(u32::MAX) + 1;
    // (old counters, increments, reported counts), in the order exercised below.
    for (base, deltas, expected) in [
        (17, [0; 7], [0; 7]),
        (u64::MAX - 3, [4, 5, 6, 7, 8, 9, 10], [4, 5, 6, 7, 8, 9, 10]),
        (u64::MAX - 3, [many; 7], [u32::MAX; 7]),
    ] {
        let mut earlier = HealthSample {
            press_missing: base,
            frames_handed: base,
            dropped: base,
            failed: base,
            off_beat: base,
            ..start()
        };
        record(&mut earlier.lateness, Duration::ZERO, base);
        record(&mut earlier.press, Duration::ZERO, base);
        let [lateness, press, missing, frames, drops, fails, off_beat] = deltas;
        let mut later = HealthSample {
            at: Duration::from_secs(4),
            press_missing: base.wrapping_add(missing),
            frames_handed: base.wrapping_add(frames),
            dropped: base.wrapping_add(drops),
            failed: base.wrapping_add(fails),
            off_beat: base.wrapping_add(off_beat),
            ..earlier
        };
        record(&mut later.lateness, Duration::ZERO, lateness);
        record(&mut later.press, Duration::ZERO, press);
        let measured = window(&earlier, &later);
        assert_eq!(measured.lateness.is_some(), lateness != 0);
        assert_eq!(measured.press_to_light.is_some(), press != 0);
        assert_eq!(
            [
                measured.lateness.map_or(0, |m| m.samples),
                measured.press_to_light.map_or(0, |m| m.samples),
                measured.press_missing,
                measured.frames_handed,
                measured.dropped,
                measured.failed,
                measured.off_beat
            ],
            expected
        );
    }
}

#[test]
fn reader_samples_cover_grid_windows_across_gaps_and_generations() {
    use CoverageStep::{
        BetweenGridPoints, ClockDiscontinuity, Measuring, SameGridPoint, Window,
    };
    let ms = Duration::from_millis;
    let ns = Duration::from_nanos;
    // (generation, polls, time per poll, expected result of last poll)
    let cases = [
        (1, 1, ms(0), Measuring { end: Some(ms(0)) }),
        (1, 1, ms(499), BetweenGridPoints),
        (1, 1, ms(1), Measuring { end: Some(ms(500)) }),
        (1, 13, ms(250), BetweenGridPoints), // 3.750 s
        (1, 1, ms(249), BetweenGridPoints),
        (1, 1, ms(1), Window { end: ms(4_000) }),
        (1, 1, ms(3), BetweenGridPoints),
        (1, 1, ms(499), Window { end: ms(4_500) }), // crossed at 4.502 s
        (1, 1, ms(500), ClockDiscontinuity { end: None }),
        (
            1,
            1,
            ms(499),
            Measuring {
                end: Some(ms(5_500)),
            },
        ),
        (
            1,
            14,
            ms(250),
            Measuring {
                end: Some(ms(9_000)),
            },
        ),
        (1, 1, ms(499), Window { end: ms(9_500) }),
        (1, 1, ms(0), SameGridPoint { end: ms(9_500) }),
        (
            1,
            1,
            ms(500),
            ClockDiscontinuity {
                end: Some(ms(10_000)),
            },
        ),
        (1, 1, ms(501), ClockDiscontinuity { end: None }),
        (
            2,
            1,
            ms(499),
            Measuring {
                end: Some(ms(11_000)),
            },
        ),
        (2, 16, ms(250), Window { end: ms(15_000) }),
        (3, 1, ns(1), Measuring { end: None }), // first eligible baseline is 15.5 s
        (
            3,
            16,
            ms(250),
            Measuring {
                end: Some(ms(19_000)),
            },
        ),
        (3, 1, ms(499), BetweenGridPoints),
        (3, 1, ms(1), Window { end: ms(19_500) }),
        (4, 1, ms(10_000), Measuring { end: None }), // reattach during a stall
    ];
    let mut at = Duration::ZERO;
    let mut previous = None;
    for (generation, polls, elapsed, expected) in cases {
        let mut step = BetweenGridPoints;
        for _ in 0..polls {
            at += elapsed;
            let (coverage, observed) = Coverage::observe(previous, generation, at);
            previous = Some(coverage);
            step = observed;
        }
        assert_eq!(step, expected, "generation {generation} at {at:?}");

        let mut judged = None;
        let reason = LateReason::PressToLight;
        let bad = Verdict::Bad(reason);
        let verdict = step.verdict(|end| {
            judged = Some(end);
            bad
        });
        let next_state = verdict.map(|now| {
            next(
                HealthState::Healthy,
                now,
                bad,
                HealthInput::Present(Status::Running),
            )
        });
        let timing = match expected {
            BetweenGridPoints | SameGridPoint { .. } => (None, None, None),
            Measuring { .. } | ClockDiscontinuity { .. } => (
                None,
                Some(Verdict::Insufficient),
                Some((HealthState::Measuring, None)),
            ),
            Window { end } => (
                Some(end),
                Some(bad),
                Some((
                    HealthState::Late(reason),
                    Some(HealthEvent::RunningLate(reason)),
                )),
            ),
        };
        assert_eq!((judged, verdict, next_state), timing, "at {at:?}");
    }
}

#[test]
fn repeated_grid_read_keeps_the_newest_sample() {
    use CoverageStep::{Measuring, SameGridPoint, Window};
    let ms = Duration::from_millis;
    let baseline = ms(500);
    let end = ms(4_500);
    let sample = |at, count| {
        let mut sample = HealthSample::new(at, 1, Status::Running);
        record(&mut sample.lateness, Duration::ZERO, count);
        sample
    };
    // Two reads before the baseline is final, with 0 and then 1 handoff.
    for times in [[ms(499), baseline], [baseline, baseline]] {
        let mut coverage = None;
        let mut earlier = None;
        for (at, count) in times.into_iter().zip([0, 1]) {
            let (seen, step) = Coverage::observe(coverage, 1, at);
            coverage = Some(seen);
            if let Measuring { end: Some(end) } | SameGridPoint { end } = step {
                assert_eq!(end, baseline);
                earlier = Some(sample(at, count));
            }
        }
        for millis in (750..4_500).step_by(250) {
            coverage = Some(Coverage::observe(coverage, 1, ms(millis)).0);
        }
        let (_, step) = Coverage::observe(coverage, 1, end);
        assert_eq!(step, Window { end });
        let measured = window(&earlier.expect("grid baseline"), &sample(end, 20));
        assert_eq!(
            (measured.lateness.map(|m| m.samples), measured.verdict),
            (Some(19), Verdict::Insufficient),
            "{times:?}"
        );
    }
}

#[test]
fn every_health_state_and_input() {
    use HealthEvent::{Recovered, RunningLate};
    use HealthInput::{NewGeneration, Present, Removed};
    use HealthState::{Absent, Healthy, Late, Measuring, Recovering};
    use LateReason::{Both, HandoffLateness, PressToLight};
    use Verdict::{Bad, Clean, Insufficient};

    let running = Present(Status::Running);
    let connecting = Present(Status::Connecting);
    let quiet = |state| (state, None);
    for open in [HandoffLateness, PressToLight, Both] {
        // Each column is the result for the corresponding starting state.
        let states = [Absent, Measuring, Healthy, Late(open), Recovering(open)];
        let confirmed = |shared| {
            let warning = (Late(shared), Some(RunningLate(shared)));
            [
                quiet(Absent),
                warning,
                warning,
                quiet(Late(open)),
                quiet(Late(open)),
            ]
        };
        let unconfirmed = [
            quiet(Absent),
            quiet(Measuring),
            quiet(Healthy),
            quiet(Late(open)),
            quiet(Late(open)),
        ];
        let clean = [
            quiet(Absent),
            quiet(Healthy),
            quiet(Healthy),
            quiet(Recovering(open)),
            (Healthy, Some(Recovered(RecoveredReason::WithinTargets))),
        ];
        let insufficient = [
            quiet(Absent),
            quiet(Measuring),
            quiet(Measuring),
            quiet(Late(open)),
            quiet(Late(open)),
        ];
        let unavailable = [
            quiet(Absent),
            quiet(Measuring),
            quiet(Measuring),
            quiet(Measuring),
            quiet(Measuring),
        ];
        let table = [
            // Input, window ending now, window ending four seconds ago, results.
            (
                running,
                Bad(HandoffLateness),
                Bad(HandoffLateness),
                confirmed(HandoffLateness),
            ),
            (
                running,
                Bad(HandoffLateness),
                Bad(PressToLight),
                unconfirmed,
            ),
            (
                connecting,
                Bad(HandoffLateness),
                Bad(Both),
                confirmed(HandoffLateness),
            ),
            (
                running,
                Bad(PressToLight),
                Bad(HandoffLateness),
                unconfirmed,
            ),
            (
                connecting,
                Bad(PressToLight),
                Bad(PressToLight),
                confirmed(PressToLight),
            ),
            (
                running,
                Bad(PressToLight),
                Bad(Both),
                confirmed(PressToLight),
            ),
            (
                running,
                Bad(Both),
                Bad(HandoffLateness),
                confirmed(HandoffLateness),
            ),
            (
                running,
                Bad(Both),
                Bad(PressToLight),
                confirmed(PressToLight),
            ),
            (running, Bad(Both), Bad(Both), confirmed(Both)),
            (running, Bad(Both), Clean, unconfirmed),
            (running, Bad(Both), Insufficient, unconfirmed),
            (connecting, Clean, Bad(Both), clean),
            (running, Clean, Insufficient, clean),
            (running, Insufficient, Bad(Both), insufficient),
            (Present(Status::NotFound), Clean, Clean, unavailable),
            (
                Present(Status::Reconnecting { failures: 1 }),
                Bad(Both),
                Bad(Both),
                unavailable,
            ),
            (NewGeneration, Bad(Both), Bad(Both), [quiet(Measuring); 5]),
            (Removed, Bad(Both), Bad(Both), [quiet(Absent); 5]),
        ];
        for (input, now, four_seconds_ago, results) in table {
            for (state, expected) in states.into_iter().zip(results) {
                assert_eq!(
                    next(state, now, four_seconds_ago, input),
                    expected,
                    "{state:?}, {input:?}, {now:?}, previous {four_seconds_ago:?}"
                );
            }
        }
    }
}

#[test]
fn status_edges_in_reader_order() {
    use HealthEvent::{OutputLost, Recovered};
    use Status::{Connecting, NotFound, Running};

    let reconnecting = Status::Reconnecting { failures: 1 };
    let available = Some(Recovered(RecoveredReason::OutputAvailable));
    let silence = [None, None];
    let lost = [Some(OutputLost), None];
    let returned = [available, None];
    let lost_then_back = [Some(OutputLost), available];
    let table = [
        // Before and after (status, outages), later generation, events.
        (Some((reconnecting, 3)), Some((Running, 3)), 1, returned),
        (Some((Running, 3)), Some((reconnecting, 4)), 1, lost),
        (Some((Connecting, 3)), Some((reconnecting, 4)), 1, lost),
        (Some((Running, 3)), Some((Connecting, 4)), 1, lost_then_back),
        (Some((Running, 3)), Some((Running, 6)), 1, lost_then_back),
        (
            Some((reconnecting, 3)),
            Some((Running, 6)),
            1,
            lost_then_back,
        ),
        (
            Some((Running, u64::MAX)),
            Some((Running, 0)),
            1,
            lost_then_back,
        ),
        (Some((NotFound, 0)), Some((NotFound, 0)), 1, silence),
        (Some((NotFound, 0)), Some((Connecting, 0)), 1, silence),
        (Some((Connecting, 3)), Some((Running, 3)), 1, silence),
        (Some((Running, 3)), Some((Running, 3)), 1, silence),
        (Some((reconnecting, 3)), Some((reconnecting, 4)), 1, lost),
        (Some((reconnecting, 3)), Some((reconnecting, 3)), 1, silence),
        (Some((reconnecting, 3)), Some((Connecting, 3)), 1, silence),
        (Some((reconnecting, 3)), None, 1, silence),
        (None, Some((Running, 1)), 1, silence),
        (Some((reconnecting, 3)), Some((Running, 0)), 2, silence),
    ];
    let sample = |(status, outages), generation| HealthSample {
        outages,
        ..HealthSample::new(core::time::Duration::ZERO, generation, status)
    };
    for (before, after, generation, expected) in table {
        let earlier = before.map(|s| sample(s, 1));
        let later = after.map(|s| sample(s, generation));
        assert_eq!(
            status_events(earlier.as_ref(), later.as_ref()),
            expected,
            "{before:?} to {after:?}, generation {generation}"
        );
    }
}

/// Expected rows: docs/engine.md (an output with no device attached has no row, a
/// new generation measures, status before timing) and output-cutover.md R4 (a loss
/// and return between reads is one `OutputLost` and one `OutputAvailable`).
#[test]
fn a_tracker_shows_presence_and_device_edges() {
    use HealthEvent::{OutputLost, Recovered};
    let reconnecting = Status::Reconnecting { failures: 1 };
    let read = |ms: u64, status: Status, outages: u64| HealthSample {
        outages,
        ..HealthSample::new(Duration::from_millis(ms), 1, status)
    };
    // name, reads, the last row's state, its events at the read
    type Case<'a> = (
        &'a str,
        &'a [Option<HealthSample>],
        Option<HealthState>,
        &'a [HealthEvent],
    );
    let cases: [Case; 6] = [
        ("never attached", &[None], None, &[]),
        (
            "first read",
            &[Some(read(0, Status::Running, 0))],
            Some(HealthState::Measuring),
            &[],
        ),
        (
            "removed",
            &[Some(read(0, Status::Running, 0)), None],
            None,
            &[],
        ),
        (
            "lost and back between reads",
            &[
                Some(read(0, Status::Running, 0)),
                Some(read(100, Status::Running, 1)),
            ],
            Some(HealthState::Measuring),
            &[OutputLost, Recovered(RecoveredReason::OutputAvailable)],
        ),
        (
            "lost, not back",
            &[
                Some(read(0, Status::Running, 0)),
                Some(read(100, reconnecting, 1)),
            ],
            Some(HealthState::Measuring),
            &[OutputLost],
        ),
        (
            "back after reconnecting",
            &[
                Some(read(0, reconnecting, 1)),
                Some(read(100, Status::Running, 1)),
            ],
            Some(HealthState::Measuring),
            &[Recovered(RecoveredReason::OutputAvailable)],
        ),
    ];
    for (name, reads, state, events) in cases {
        let mut tracker = Tracker::new();
        let mut last = None;
        for sample in reads {
            last = Some(tracker.observe(sample.as_ref()));
        }
        let last = last.unwrap();
        let at_read: Vec<HealthEvent> =
            last.at_read.iter().flatten().map(|t| t.event).collect();
        assert_eq!(last.row.map(|row| row.state), state, "{name}");
        assert_eq!(at_read, events, "{name}");
        assert_eq!(last.crossed, None, "{name}");
    }
}
