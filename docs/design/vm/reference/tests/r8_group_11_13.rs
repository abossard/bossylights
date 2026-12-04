//! Directed checks from the decisions in round 8, findings 11 to 13.

use std::io::ErrorKind;
use vm_reference::machine::{Entry, MOST_INPUT_ADDRESS_BYTES, Machine, REPORTS};
use vm_reference::output_trace::{
    Attempt, ChangedByte, FrameKey, NativeOutcome, NotCalled, OutputTrace, Send, SendAddress,
    TraceLimits,
};
use vm_reference::{program, scenario, sexp, today};

const MASK: &str = "
(program dimmer
  (port mask (int 0 255))
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell byte (int 0 255) 0) (on mask x (set byte x)))
  (result (rec
    (sources (arr (tag source sounds (rec (rank 2) (order 1)
      (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk byte)))))))))))
    (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))";

#[test]
fn r8_11_patterns_with_the_same_call_keep_distinct_addresses() {
    for pattern in ["m*", "?ask"] {
        scenario::run(&format!(
            "{MASK}
            (start dimmer)
            (wake 10 (queue 3 (item 10 {pattern} 7)))
            (frame (0 7 0))
            (trace (3 1 mask) (frame))
            (input-trace (3 1 mask none {pattern} 7))"
        ))
        .unwrap();
    }
}

#[test]
fn r8_11_held_calls_refusals_and_unmapped_messages_keep_their_identity() {
    let mask = MASK.replace("(port mask", "(port mass (int 0 255)) (port mask");
    let next = mask.replace("program dimmer", "program next");
    scenario::run(&format!(
        "{mask} {next}
        (start dimmer)
        (wake 10 (queue 3 (bundle 10 100 (unmapped* 5) (m* 7) (?ask 9))))
        (input-trace (3 1 unmapped 0 unmapped* 5))
        (publish 20 1 dimmer next (desk byte keep))
        (wake 20)
        (receipts (1 1 runs))
        (wake 100)
        (frame (0 9 0))
        (input-trace (3 1 mask 1 m* 7) (3 1 mass 1 m* 7) (3 1 mask 2 ?ask 9))
        (wake 110 (queue 3 (item 110 m* 256) (bundle 110 now (m* 10) (?ask 256))))
        (trace (3 2 refused-item value) (3 3 refused-bundle value) (frame))
        (input-trace (3 2 refused-item none m* 256)
                     (3 3 refused-bundle 0 m* 10) (3 3 refused-bundle 1 ?ask 256))
        (frame (0 9 0))"
    ))
    .unwrap();
}

#[test]
fn r8_11_trace_counts_an_oversize_address_without_losing_the_refusal() {
    let mut m = Machine::start(program::load(&sexp::parse(MASK).unwrap()[0]).unwrap(), 8);
    for extra in [0, 1] {
        let address = "x".repeat(MOST_INPUT_ADDRESS_BYTES + extra);
        let stamp = extra as i128 + 1;
        m.wake(stamp, vec![(3, vec![item(stamp, &address, "7")])])
            .unwrap();
        assert_eq!(m.trace[0].what, "refused-item");
        assert_eq!(m.trace[0].why, "port");
        assert_eq!(
            matches!(
                m.trace[0].input,
                Some(vm_reference::machine::InputTrace::Message { .. })
            ),
            extra == 0
        );
        assert_eq!(
            m.counts.get("trace-lost").copied().unwrap_or_default(),
            extra as u64
        );
    }
}

const ENGINE: &str = "
(engine desk
  (sizes (plays 1) (grabs 1) (grab 1) (connections 1) (ids 1) (outputs 1))
  (tree (nodes 2) (items 1) (words 1) (targets 1) (size 1))
  (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))";

fn play(generation: u32) -> String {
    format!(
        "(rec (slot 0) (generation {generation}) (number 7) (rank 1) (when 0)
          (look (rec (tree (rec (nodes (arr (tag step) (tag step))) (items (arr))
                                 (root 0) (words (arr (tag some 65535))) (count 1)))
                     (use (rec (speed 1) (once false) (spread 0)))
                     (targets (arr (rec
                       (bindings (arr (tag some (rec (index 0) (count 1) (words 0)))
                                      (tag some (rec (index 0) (count 1) (words 0)))))
                       (size 1) (fields (arr (tag word (rec (field 0) (value 0)))))))))))"
    )
}

#[test]
fn r8_11_slot_refusals_keep_the_original_messages() {
    let first = play(1);
    let second = play(2).replace("(number 7)", "(number 8)");
    scenario::run(&format!(
        "{ENGINE}
        (start desk)
        (wake 5 (queue 3 (bundle 5 100 (star? {first}) (?tart {second}))))
        (trace (3 1 refused-bundle slot) (frame))
        (input-trace (3 1 refused-bundle 0 star? {first})
                     (3 1 refused-bundle 1 ?tart {second}))
        (wake 10 (queue 3 (bundle 10 100 (star? {first}))))
        (trace (3 2 held) (frame))
        (wake 20 (queue 3 (item 20 ?tart {second})
                          (bundle 20 now (unmapped* 7) (star? {second}))))
        (trace (3 3 refused-item slot) (3 4 refused-bundle slot) (frame))
        (input-trace (3 3 refused-item none ?tart {second})
                     (3 4 refused-bundle 0 unmapped* 7)
                     (3 4 refused-bundle 1 star? {second}))
        (frame (0 0 rest))
        (wake 100)
        (frame (0 255 0))
        (input-trace (3 2 start 0 star? {first}))"
    ))
    .unwrap();
}

fn tap(time: &str, generation: u32) -> String {
    format!(
        "(queue 3 (item {time} start {}) (item {time} release (rec (slot 0) (generation {generation}))))",
        play(generation)
    )
}

#[test]
fn r8_13_captured_play_frame_settles_the_tap_and_false_bits_do_not() {
    for (evidence, expected) in [
        ("(capture tap-frame)", "0 rest"),
        ("(offered true)", "0 rest"),
        ("(offered false)", "255 0"),
    ] {
        scenario::run(&format!(
            "{ENGINE}
            (start desk)
            (wake 50ms (queue reports (attached 50ms 0 0 1)))
            (wake 100ms {})
            (frame (0 255 0))
            (capture tap-frame)
            (wake 125ms (queue reports (outcome 101ms 0 1 2 100ms 101ms accepted 101ms {evidence})))
            (frame (0 {expected}))",
            tap("100ms", 0)
        ))
        .unwrap();
    }
}

#[test]
fn r8_13_an_older_generations_capture_does_not_settle_a_new_tap() {
    scenario::run(&format!(
        "{ENGINE}
        (start desk)
        (wake 50ms (queue reports (attached 50ms 0 0 1)))
        (wake 75ms {}) (frame (0 255 0)) (capture old)
        (wake 100ms {}) (frame (0 255 0)) (capture new)
        (wake 125ms (queue reports (outcome 101ms 0 1 2 75ms 101ms accepted 101ms (capture old))))
        (frame (0 255 0))
        (wake 150ms (queue reports (from 126ms (reported 126ms 127ms
            (outcome 126ms 0 1 3 100ms 126ms accepted 126ms (capture new))))))
        (frame (0 0 rest))",
        tap("75ms", 0),
        tap("100ms", 1)
    ))
    .unwrap();
}

#[test]
fn r8_13_outcomes_require_evidence_and_captures_must_name_the_reported_frame() {
    let prefix = format!(
        "{ENGINE}
        (start desk)
        (wake 50ms (queue reports (attached 50ms 0 0 1)))
        (wake 100ms {})
        (frame (0 255 0))",
        tap("100ms", 0)
    );
    for (capture, report, reason) in [
        ("", "2 100ms 101ms accepted 101ms", "requires"),
        (
            "(capture tap-frame)",
            "3 100ms 101ms accepted 101ms (capture tap-frame)",
            "frame number",
        ),
        (
            "(capture tap-frame)",
            "2 99ms 101ms accepted 101ms (capture tap-frame)",
            "frame time",
        ),
    ] {
        let err = scenario::run(&format!(
            "{prefix} {capture} (wake 125ms (queue reports (outcome 101ms 0 1 {report})))"
        ))
        .unwrap_err();
        assert!(err.contains(reason), "{err}");
    }
}

fn machine() -> Machine {
    let text = today::text(
        "desk",
        today::Sizes {
            plays: 1,
            grabs: 1,
            grab: 1,
            connections: 1,
            ids: 1,
            outputs: 1,
            tree: today::Tree::one(1),
        },
        1,
        "(channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1))",
        "../engine",
    );
    Machine::start(program::load(&sexp::parse(&text).unwrap()[0]).unwrap(), 8)
}

fn item(stamp: i128, port: &str, value: &str) -> Entry {
    Entry::Item {
        stamp,
        port: port.into(),
        value: scenario::literal(&sexp::parse(value).unwrap()[0]).unwrap(),
        owes: None,
    }
}

fn detail(number: u64, attempt: Attempt) -> OutputTrace {
    OutputTrace {
        key: FrameKey {
            output: 0,
            run: 1,
            frame: number,
        },
        frame_at: 100,
        due_at: 102,
        changed: Box::new([ChangedByte {
            offset: 1,
            byte: 255,
        }]),
        attempt,
    }
}

fn taken(outcome: NativeOutcome, packets: u32, sends: Box<[Send]>) -> Attempt {
    Attempt::Taken {
        started_at: 103,
        returned_at: 104,
        packets,
        outcome,
        sends,
    }
}

#[test]
fn r8_12_the_tick_keeps_route_bytes_each_send_and_the_native_outcome() {
    let mut m = machine();
    let mut plain = m.clone();
    plain.wake(110, vec![]).unwrap();
    m.enable_output_trace(TraceLimits {
        staged_frames: 5,
        stored_frames: 5,
        route_bytes: 4,
        sends_per_frame: 2,
    })
    .unwrap();
    assert_eq!(m.wake_bound() - plain.wake_bound(), 2 * 5 * (1 + 4 + 2));
    let send = |destination: &str, address, result| Send {
        destination: destination.parse().unwrap(),
        address,
        result,
    };
    let first = send("192.0.2.1:6454", SendAddress::Universe(3), Ok(()));
    let second = send("192.0.2.2:6454", SendAddress::Offset(1), Ok(()));
    let written = NativeOutcome::Accepted { written_at: 104 };
    let first_route = detail(1, taken(written, 1, Box::new([first])));
    let second_route = detail(1, taken(written, 1, Box::new([second])));
    assert_eq!(
        first_route.k7_report(&[true]),
        second_route.k7_report(&[true])
    );
    assert_ne!(first_route, second_route);
    let records = [
        first_route,
        OutputTrace {
            key: FrameKey {
                output: 1,
                ..second_route.key
            },
            ..second_route
        },
        detail(
            3,
            taken(
                NativeOutcome::Failed {
                    write_failed_at: Some(104),
                },
                1,
                Box::new([
                    first,
                    Send {
                        result: Err(ErrorKind::BrokenPipe),
                        ..second
                    },
                ]),
            ),
        ),
        detail(4, taken(NativeOutcome::NobodyListens, 0, Box::new([]))),
        detail(
            5,
            Attempt::NotCalled {
                at: 105,
                reason: NotCalled::NoSpareBox,
            },
        ),
    ];
    for record in &records {
        assert!(m.stage_output_trace(record.clone()));
    }
    assert!(
        m.pop_output_trace().is_none(),
        "the adapter does not write the ring"
    );
    m.wake(110, vec![]).unwrap();
    // Five record headers and changed bytes, plus four send attempts, copied twice.
    assert_eq!(m.spent - plain.spent, 2 * (5 + 5 + 4));
    for record in records {
        let got = m.pop_output_trace().unwrap();
        assert_eq!(got.wake, 1);
        assert_eq!(got.detail, record);
    }
    assert!(m.pop_output_trace().is_none());
    assert_eq!(m.counts.get("trace-lost"), None);
}

#[test]
fn r8_12_trace_pressure_cannot_lose_the_k7_result() {
    for (stage_at, detail_stages) in [(100, true), (125, false)] {
        let mut m = machine();
        m.enable_output_trace(TraceLimits {
            staged_frames: 1,
            stored_frames: 1,
            route_bytes: 4,
            sends_per_frame: 2,
        })
        .unwrap();
        let attached = item(
            50,
            "output",
            "(tag attached (rec (output 0) (stay 0) (run 1)))",
        );
        m.wake(50, vec![(REPORTS, vec![attached])]).unwrap();
        let initial = OutputTrace {
            frame_at: 50,
            due_at: 50,
            changed: Box::new([]),
            ..detail(
                1,
                Attempt::NotCalled {
                    at: 55,
                    reason: NotCalled::PassedByNewer,
                },
            )
        };
        if stage_at == 100 {
            assert!(m.stage_output_trace(initial.clone()));
        }

        let press = item(100, "set-channel", "(rec (channel 0) (byte 255))");
        let release = item(100, "release-channel", "0");
        assert_eq!(
            m.wake(100, vec![(3, vec![press, release])]).unwrap()[0].0,
            255
        );
        if stage_at == 125 {
            assert!(m.stage_output_trace(initial.clone()));
        }

        let report_detail = detail(
            2,
            taken(NativeOutcome::Accepted { written_at: 104 }, 1, Box::new([])),
        );
        let report = report_detail.k7_entry(104, None, &[false]).unwrap();
        assert_eq!(m.stage_output_trace(report_detail), detail_stages);
        assert_eq!(m.counts.get("trace-lost"), None);

        let frame = m.wake(125, vec![(REPORTS, vec![report])]).unwrap();
        assert_eq!(frame[0].0, 0);
        assert_eq!(m.counted("excused", Some(0)), 0);
        assert_eq!(m.counts.get("trace-lost"), Some(&1));
        assert_eq!(m.pop_output_trace().unwrap().detail, initial);
        assert!(m.pop_output_trace().is_none());
    }
}

#[test]
fn r8_12_reports_keep_device_completion_times_when_the_trace_is_full() {
    for (outcome, excused) in [
        (NativeOutcome::Accepted { written_at: 120 }, 0),
        (
            NativeOutcome::Failed {
                write_failed_at: Some(120),
            },
            1,
        ),
    ] {
        let mut m = machine();
        m.enable_output_trace(TraceLimits {
            staged_frames: 1,
            stored_frames: 0,
            route_bytes: 4,
            sends_per_frame: 0,
        })
        .unwrap();
        let attached = item(
            50,
            "output",
            "(tag attached (rec (output 0) (stay 0) (run 1)))",
        );
        m.wake(50, vec![(REPORTS, vec![attached])]).unwrap();
        let press = item(100, "set-channel", "(rec (channel 0) (byte 255))");
        let release = item(100, "release-channel", "0");
        assert_eq!(
            m.wake(100, vec![(3, vec![press, release])]).unwrap()[0].0,
            255
        );
        let detail = detail(2, taken(outcome, 0, Box::new([])));
        let report = detail.k7_entry(104, Some(125), &[false]).unwrap();
        assert_eq!(
            m.wake(105, vec![(REPORTS, vec![report])]).unwrap()[0].0,
            255
        );
        assert!(m.output_delays().next().is_none());
        assert!(m.stage_output_trace(detail));
        assert_eq!(m.wake(120, vec![]).unwrap()[0].0, 255);
        assert!(m.output_delays().next().is_none());
        assert_eq!(m.counts.get("trace-lost"), Some(&1));

        assert_eq!(m.wake(126, vec![]).unwrap()[0].0, 0);
        assert_eq!(m.counted("excused", Some(0)), excused);
        let delay = m.output_delays().next().unwrap();
        assert_eq!(delay.event, 104);
        assert_eq!(delay.times.produced, 120);
        assert_eq!(delay.times.published, Some(125));
        assert_eq!(delay.producer_wait, Some(5));
        assert_eq!(delay.queue_wait, Some(1));
        assert!(m.pop_output_trace().is_none());
    }
}

#[test]
fn r8_12_staging_obeys_the_prepared_route_and_send_limits() {
    let mut m = machine();
    m.enable_output_trace(TraceLimits {
        staged_frames: 2,
        stored_frames: 2,
        route_bytes: 1,
        sends_per_frame: 0,
    })
    .unwrap();
    let too_wide = detail(1, taken(NativeOutcome::NobodyListens, 0, Box::new([])));
    let too_many = OutputTrace {
        changed: Box::new([]),
        attempt: taken(
            NativeOutcome::Dropped,
            0,
            Box::new([Send {
                destination: "192.0.2.1:6454".parse().unwrap(),
                address: SendAddress::Universe(3),
                result: Err(ErrorKind::WouldBlock),
            }]),
        ),
        ..too_wide.clone()
    };
    for record in [too_wide, too_many] {
        assert!(!m.stage_output_trace(record));
    }
    m.wake(110, vec![]).unwrap();
    assert!(m.pop_output_trace().is_none());
    assert_eq!(m.counts.get("trace-lost"), Some(&2));
}

#[test]
fn r9_09_a_refused_bundle_reports_an_unmatched_message_only_in_its_refusal() {
    let desk = MASK
        .replace("(port mask", "(port never (rec)) (port mask")
        .replace("(on mask", "(on never u (refuse no)) (on mask");
    scenario::run(&format!("{desk} (start dimmer 1)
        (wake 5 (queue 3 (bundle 5 now (unknown* 5) (mask 8) (never (rec)))))
        (trace (3 1 refused-bundle no) (frame)) (count unmapped 0) (frame (0 0 0))
        (input-trace (3 1 refused-bundle 0 unknown* 5) (3 1 refused-bundle 1 mask 8) (3 1 refused-bundle 2 never (rec)))
        (wake 6 (queue 3 (bundle 6 50 (mask 9))))
        (wake 7 (queue 3 (bundle 7 50 (unknown* 7) (mask 1))))
        (trace (3 3 refused-bundle store) (frame)) (count unmapped 0)
        (wake 50)
        (wake 60 (queue 3 (bundle 60 now (unknown* 5) (mask 11))))
        (trace (3 4 unmapped) (3 4 mask) (frame)) (count unmapped 1)")).unwrap();
    // Give the held entry two store places. A refusal at the tag does not undo
    // the earlier admission or emit its unmatched input a second time.
    scenario::run(&format!(
        "{desk} (start dimmer 2)
        (wake 5 (queue 3 (bundle 5 80 (unknown* 6) (never (rec)))))
        (trace (3 1 unmapped) (3 1 held) (frame)) (count unmapped 1)
        (wake 80) (trace (3 1 refused-bundle no) (frame)) (count unmapped 1)"
    ))
    .unwrap();
    let start = play(1);
    let other = play(2).replace("(number 7)", "(number 8)");
    scenario::run(&format!(
        "{ENGINE} (start desk 4)
        (wake 5 (queue 3 (bundle 5 100 (unknown* 7) (start {start}) (start {other}))))
        (trace (3 1 refused-bundle slot) (frame)) (count unmapped 0)"
    ))
    .unwrap();
}

#[test]
fn r9_10_charge_original_detail_and_bound_copy_work_across_one_cutoff() {
    let run = |n: usize| {
        let mut m = Machine::start(program::load(&sexp::parse(MASK).unwrap()[0]).unwrap(), 1);
        let p = "x".repeat(n);
        m.wake(1, vec![(3, (0..256).map(|_| item(1, &p, "7")).collect())])
            .unwrap();
        let refused = m.trace.iter().filter(|r| r.what == "refused-item").count();
        assert_eq!(refused, 256);
        (m.spent, m.counts.get("trace-lost").copied().unwrap_or(0))
    };
    let small = run(1);
    let big = run(MOST_INPUT_ADDRESS_BYTES);
    assert!(big.0 > small.0);
    assert_eq!(small.1, 0);
    assert!(big.1 > 0);
}

#[test]
fn r9_10_missing_detail_never_replaces_the_command_or_its_owed_release() {
    use vm_reference::kernel::Value;
    use vm_reference::machine::InputTrace;
    let mut m = Machine::start(program::load(&sexp::parse(MASK).unwrap()[0]).unwrap(), 1);
    let mut hold = item(1, "mask", "200");
    let Entry::Item { owes, .. } = &mut hold else {
        unreachable!()
    };
    *owes = Some(("mask".into(), Value::Int(0)));
    m.wake(1, vec![(3, vec![hold])]).unwrap();
    let mut invalid = Value::Int(2);
    for _ in 0..100 {
        invalid = Value::Arr(vec![invalid]);
    }
    let packet = Entry::Bundle {
        stamp: 2,
        tag: Some(3),
        owes: Default::default(),
        items: vec![("mask".into(), invalid), ("mask".into(), Value::Int(0))],
    };
    assert_eq!(m.wake(2, vec![(3, vec![packet])]).unwrap()[0].0, 200);
    assert!(matches!(m.trace[0].input, Some(InputTrace::Missing { .. })));
    assert!(m.trace[0].value.is_none());
    assert_eq!(m.wake(3, vec![]).unwrap()[0].0, 0);
    assert!(m.owed.is_empty());
    assert_eq!(m.counts.get("trace-lost"), Some(&1));
    m.prepare_input_detail(0);
    let bound = m.input_detail_bound();
    m.wake(
        4,
        vec![(
            3,
            vec![Entry::Bundle {
                stamp: 4,
                tag: Some(5),
                owes: Default::default(),
                items: vec![("mask".into(), Value::Int(7))],
            }],
        )],
    )
    .unwrap();
    assert_eq!(m.wake(5, vec![]).unwrap()[0].0, 7);
    assert!(matches!(
        m.trace[0].input,
        Some(InputTrace::Missing { index: Some(0) })
    ));
    assert_eq!(m.counts.get("trace-lost"), Some(&2));
    assert_eq!(m.input_detail_bound(), bound);
}

#[test]
fn losing_input_detail_does_not_hide_the_output_delay() {
    let mut m = Machine::start(
        program::load(&sexp::parse(&MASK.replace("mask", "output")).unwrap()[0]).unwrap(),
        1,
    );
    m.prepare_input_detail(0);
    m.wake(10, vec![(REPORTS, vec![item(7, "output", "42")])])
        .unwrap();
    let delay = m.output_delays().next().unwrap();
    assert_eq!(
        (delay.event, delay.times.produced, delay.cutoff),
        (7, 7, 10)
    );
}

#[test]
fn a_held_call_keeps_its_prepared_detail_after_other_cutoffs_fill_the_trace() {
    use vm_reference::kernel::Value;
    use vm_reference::machine::InputTrace;
    let mut m = Machine::start(program::load(&sexp::parse(MASK).unwrap()[0]).unwrap(), 2);
    let packet = Entry::Bundle {
        stamp: 1,
        tag: Some(50),
        owes: Default::default(),
        items: vec![("m*".into(), Value::Int(77))],
    };
    m.wake(1, vec![(3, vec![packet])]).unwrap();
    for stamp in 2..5 {
        let long = "x".repeat(MOST_INPUT_ADDRESS_BYTES);
        m.wake(
            stamp,
            vec![(3, vec![item(stamp, &long, "7"), item(stamp, &long, "7")])],
        )
        .unwrap();
    }
    assert_eq!(m.wake(50, vec![]).unwrap()[0].0, 77);
    assert_eq!(
        m.trace[0].input,
        Some(InputTrace::Message {
            address: "m*".into(),
            index: Some(0)
        })
    );
    assert_eq!(m.trace[0].value, Some(Value::Int(77)));
    assert_eq!(m.counts.get("trace-lost"), Some(&3));
}
