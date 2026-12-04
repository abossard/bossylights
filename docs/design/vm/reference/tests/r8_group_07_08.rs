//! Directed checks of the output report bounds in round 8, findings 07 and 08.

use vm_reference::kernel::Value;
use vm_reference::machine::{Entry, MOST_COMMANDS, MOST_REPORTS, Machine, OutputTimes, REPORTS};
use vm_reference::mix::Tag;
use vm_reference::output_reports::{FRAME_BOXES, OutputLane, OutputReport, Taken};
use vm_reference::{program, sexp, today};

mod trees;
use trees::{int, rec, tagged};

const MS: u64 = 1_000_000;

fn item(stamp: u64, port: &str, value: Value) -> Entry {
    Entry::Item {
        stamp: i128::from(stamp),
        port: port.into(),
        value,
        owes: None,
    }
}

fn report_machine() -> Machine {
    let text = "(program reports (patch (space 1))
        (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
        (block reader (on output x)) (port output (int 0 10000))
        (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free)))
                     (master 255) (blackout false) (identify (arr (tag offer gap))))))";
    Machine::start(program::load(&sexp::parse(text).unwrap()[0]).unwrap(), 8)
}

fn report(stamp: i128, id: usize) -> Entry {
    Entry::Item {
        stamp,
        port: "output".into(),
        value: Value::Int(id as i128),
        owes: None,
    }
}

fn engine_machine(name: &str, patch: &str) -> Machine {
    let shapes = today::Sizes {
        plays: 1,
        grabs: 1,
        grab: 1,
        connections: 1,
        ids: 1,
        outputs: 2,
        tree: today::Tree::one(1),
    };
    let text = today::text(name, shapes, 1, patch, "../engine");
    Machine::start(program::load(&sexp::parse(&text).unwrap()[0]).unwrap(), 8)
}

fn tap_machine() -> Machine {
    engine_machine("tap", "(channel 0 0 0)")
}

fn tap(stamp: u64) -> Vec<Entry> {
    vec![
        item(
            stamp,
            "set-channel",
            rec(&[("channel", int(0u64)), ("byte", int(200u64))]),
        ),
        item(stamp, "release-channel", int(0u64)),
    ]
}

struct Served {
    offered: Vec<bool>,
    number: u64,
    frame: u64,
    result: Value,
}

fn publish_output(m: &mut Machine, lane: &mut OutputLane<Served>, now: u64) {
    lane.publish(now, |report| {
        m.publish_report(|| {
            let value = match report {
                OutputReport::Attached { run, stay, .. } => tagged(
                    "attached",
                    rec(&[
                        ("output", int(0u64)),
                        ("stay", int(*stay)),
                        ("run", int(*run)),
                    ]),
                ),
                OutputReport::Frame {
                    stamp, run, result, ..
                } => tagged(
                    "outcome",
                    rec(&[
                        ("output", int(0u64)),
                        ("run", int(*run)),
                        ("number", int(result.number)),
                        ("frame", int(result.frame)),
                        ("t4", int(*stamp)),
                        ("result", result.result.clone()),
                        (
                            "offered",
                            Value::Arr(result.offered.iter().copied().map(Value::Bool).collect()),
                        ),
                    ]),
                ),
                OutputReport::Silent {
                    run,
                    eligible,
                    through,
                    ..
                } => tagged(
                    "silent",
                    rec(&[
                        ("output", int(0u64)),
                        ("run", int(*run)),
                        ("eligible", int(*eligible)),
                        ("through", int(*through)),
                    ]),
                ),
                OutputReport::Removed { .. } => panic!("the output must stay attached"),
            };
            Entry::Told {
                t1: None,
                written: None,
                output_times: Some(OutputTimes {
                    produced: i128::from(report.produced()),
                    published: Some(i128::from(now)),
                }),
                entry: Box::new(item(report.stamp(), "output", value)),
            }
        })
    });
}

#[test]
fn r8_08_an_unreserved_batch_cannot_overfill_the_report_queue() {
    let mut m = report_machine();
    let reports = (0..MOST_REPORTS).map(|id| report(100, id)).collect();
    m.wake(0, vec![(REPORTS, reports)]).unwrap();
    assert!(!m.publish_report(|| panic!("a full queue must leave the report with its producer")));
    for _ in 0..20 {
        let extra = (0..=MOST_REPORTS).map(|id| report(100, id + 100)).collect();
        assert!(m.wake(0, vec![(REPORTS, extra)]).is_err());
        assert_eq!(m.n, 1);
        assert_eq!(m.pending_report_count(), MOST_REPORTS);
    }
    let too_many_commands = (0..=MOST_COMMANDS).map(|id| report(100, id)).collect();
    assert!(m.wake(100, vec![(3, too_many_commands)]).is_err());
    assert_eq!(m.pending_report_count(), MOST_REPORTS);
    m.wake(100, Vec::new()).unwrap();
    let got: Vec<_> = m.log.iter().filter_map(|r| r.value.clone()).collect();
    assert_eq!(
        got,
        (0..MOST_REPORTS)
            .map(|id| Value::Int(id as i128))
            .collect::<Vec<_>>()
    );
    m.wake(100, Vec::new()).unwrap();
    assert!(m.log.iter().all(|r| r.from.queue != REPORTS));
}

#[test]
fn r8_08_producers_retry_in_order_and_count_skips_before_take() {
    const OUTPUTS: usize = 16;
    let mut lanes: [OutputLane<usize>; OUTPUTS] = std::array::from_fn(|_| OutputLane::default());
    let mut m = report_machine();
    for (output, lane) in lanes.iter_mut().enumerate() {
        assert!(lane.open(0, output as u64, 0, 1));
        lane.publish(0, |event| matches!(event, OutputReport::Attached { .. }));
    }
    let mut admitted = Vec::new();
    let mut published = Vec::new();
    let mut read = Vec::new();
    let mut offered_to = Vec::new();
    let mut publish = |m: &mut Machine, lane: &mut OutputLane<usize>, now| {
        lane.publish(now, |event| {
            let OutputReport::Frame { stamp, result, .. } = *event else {
                panic!()
            };
            if !m.publish_report(|| report(i128::from(stamp), result)) {
                return false;
            }
            published.push(result);
            true
        });
    };
    let read_cutoff = |m: &mut Machine, time: u64, read: &mut Vec<usize>| {
        m.wake(i128::from(time), Vec::new()).unwrap();
        read.extend(m.log.iter().filter_map(|r| match r.value {
            Some(Value::Int(id)) => Some(id as usize),
            _ => None,
        }));
    };
    for at in 1..=100 {
        for lane in &mut lanes {
            publish(&mut m, lane, at);
        }
        for i in 0..=MOST_REPORTS {
            let output = (i + at as usize) % OUTPUTS;
            let lane = &mut lanes[output];
            let id = offered_to.len();
            offered_to.push(output);
            lane.offer_frame(|| {
                admitted.push((output, id));
                Taken {
                    stamp: at,
                    produced: at,
                    accepted: None,
                    result: id,
                }
            });
            publish(&mut m, lane, at);
            assert!(lane.pending_count() <= FRAME_BOXES);
        }
        assert_eq!(m.pending_report_count(), MOST_REPORTS);
        read_cutoff(&mut m, at, &mut read);
        assert_eq!(read.len(), at as usize * MOST_REPORTS);
    }
    while lanes.iter().any(|lane| lane.pending_count() > 0) {
        for lane in &mut lanes {
            publish(&mut m, lane, 101);
        }
        read_cutoff(&mut m, 101, &mut read);
    }
    assert_eq!(read, published);
    for output in 0..OUTPUTS {
        let expected: Vec<_> = admitted
            .iter()
            .filter_map(|&(o, id)| (o == output).then_some(id))
            .collect();
        let delivered: Vec<_> = read
            .iter()
            .copied()
            .filter(|&id| offered_to[id] == output)
            .collect();
        assert_eq!(delivered, expected);
    }
    let skipped: u64 = lanes
        .iter()
        .map(|lane| lane.delay_report().skipped_frames)
        .sum();
    assert!(skipped > 0);
    assert_eq!(skipped as usize, offered_to.len() - admitted.len());
}

#[test]
fn r8_07_silence_survives_a_full_queue_and_closes_the_tap_without_removal() {
    let mut m = tap_machine();
    let mut lane = OutputLane::default();
    assert!(lane.open(MS, 1, 0, 10 * MS));
    publish_output(&mut m, &mut lane, MS);
    m.wake(i128::from(MS), Vec::new()).unwrap();
    assert_eq!(
        m.wake(i128::from(100 * MS), vec![(3, tap(100 * MS))])
            .unwrap()[0],
        (200, Tag::Raw)
    );
    for _ in 0..MOST_REPORTS {
        assert!(m.publish_report(|| item(101 * MS, "output", tagged("removed", int(1u64)))));
    }
    for number in 2..=5 {
        assert!(lane.offer_frame(|| Taken {
            stamp: (100 + number) * MS,
            produced: (100 + number) * MS,
            accepted: None,
            result: Served {
                offered: m.offered.clone(),
                number,
                frame: 100 * MS,
                result: tagged("dropped", rec(&[])),
            },
        }));
    }
    lane.observe_silence(111 * MS);
    publish_output(&mut m, &mut lane, 111 * MS);
    assert_eq!(
        (lane.pending_count(), lane.delay_report().skipped_frames),
        (5, 0)
    );
    assert!(!lane.offer_frame(|| panic!("a full lane must skip before take")));
    assert_eq!(
        m.wake(i128::from(111 * MS), Vec::new()).unwrap()[0],
        (200, Tag::Raw)
    );
    publish_output(&mut m, &mut lane, 112 * MS);
    assert_eq!(
        m.wake(i128::from(112 * MS), Vec::new()).unwrap()[0],
        (0, Tag::Rest)
    );
    let tags: Vec<_> = m
        .log
        .iter()
        .filter_map(|r| match &r.value {
            Some(Value::Variant(tag, _)) => Some(tag.as_str()),
            _ => None,
        })
        .collect();
    assert_eq!(tags, ["outcome", "outcome", "outcome", "outcome", "silent"]);
    assert_eq!(m.counted("excused", Some(0)), 1);
    assert_eq!(lane.delay_report().skipped_frames, 1);
    assert_eq!(lane.pending_count(), 0);
}

#[test]
fn r8_07_recovery_seals_silence_and_the_next_run_waits_for_end() {
    let mut lane = OutputLane::default();
    assert!(lane.open(0, 1, 0, 1));
    lane.observe_silence(10);
    assert_eq!(lane.pending_count(), 1);
    lane.observe_silence(11);
    lane.observe_silence(25);
    assert!(lane.offer_frame(|| Taken {
        stamp: 25,
        produced: 25,
        accepted: Some(25),
        result: 1
    }));
    // The result and each control keep their places while publication is blocked.
    lane.publish(25, |_| false);
    lane.observe_silence(35);
    assert_eq!(lane.pending_count(), 3);
    lane.observe_silence(36);
    lane.finish(36);
    assert!(!lane.open(36, 2, 0, 1));
    let mut records = Vec::new();
    lane.publish(36, |event| {
        records.push(match *event {
            OutputReport::Attached { stamp, run, .. } => ("start", stamp, run, stamp),
            OutputReport::Frame { stamp, run, .. } => ("frame", stamp, run, stamp),
            OutputReport::Silent {
                since,
                through,
                eligible,
                ..
            } => ("silent", since, through, eligible),
            OutputReport::Removed { stamp, run } => ("end", stamp, run, stamp),
        });
        true
    });
    assert_eq!(
        records,
        [
            ("start", 0, 1, 0),
            ("silent", 11, 25, 14),
            ("frame", 25, 1, 25),
            ("silent", 36, 36, 36),
            ("end", 36, 1, 36),
        ]
    );
    assert!(lane.open(36, 2, 0, 1));
    lane.publish(36, |event| {
        matches!(event, OutputReport::Attached { run: 2, .. })
    });
    assert_eq!(lane.pending_count(), 0);
    assert_eq!(lane.delay_report().skipped_frames, 0);
}

#[test]
fn r8_07_each_pending_interval_and_both_run_controls_have_a_place() {
    let mut lane = OutputLane::default();
    assert!(lane.open(0, 1, 0, 1));
    for number in 1..=FRAME_BOXES as u64 {
        let stamp = number * 11;
        lane.observe_silence(stamp);
        assert!(lane.offer_frame(|| Taken {
            stamp,
            produced: stamp,
            accepted: Some(stamp),
            result: number
        }));
    }
    lane.observe_silence(55);
    lane.finish(55);
    assert_eq!(lane.pending_count(), 11);
    let mut records = Vec::new();
    lane.publish(55, |event| {
        records.push(match *event {
            OutputReport::Attached { .. } => ("start", 0),
            OutputReport::Frame { result, .. } => ("frame", result * 11),
            OutputReport::Silent { since, .. } => ("silent", since),
            OutputReport::Removed { .. } => ("end", 55),
        });
        true
    });
    assert_eq!(
        records,
        [
            ("start", 0),
            ("silent", 11),
            ("frame", 11),
            ("silent", 22),
            ("frame", 22),
            ("silent", 33),
            ("frame", 33),
            ("silent", 44),
            ("frame", 44),
            ("silent", 55),
            ("end", 55),
        ]
    );
    assert!(lane.is_idle());
    assert_eq!(lane.delay_report().skipped_frames, 0);
}

#[test]
fn r8_07_a_published_interval_keeps_its_start_as_evidence_advances() {
    let mut lane: OutputLane<()> = OutputLane::default();
    assert!(lane.open(0, 1, 0, 1));
    lane.publish(0, |_| true);
    lane.observe_silence(11);
    lane.publish(11, |event| {
        matches!(
            event,
            OutputReport::Silent {
                since: 11,
                through: 11,
                eligible: 11,
                ..
            }
        )
    });
    lane.observe_silence(22);
    assert_eq!(lane.pending_count(), 0);
    lane.observe_silence(23);
    lane.publish(23, |event| {
        matches!(
            event,
            OutputReport::Silent {
                since: 11,
                through: 23,
                eligible: 12,
                ..
            }
        )
    });
    assert_eq!(lane.pending_count(), 0);
}

#[test]
fn silence_keeps_the_first_stamp_when_counting_a_carried_tap() {
    let mut m = tap_machine();
    let mut lane = OutputLane::default();
    assert!(lane.open(0, 1, 15 * MS, MS));
    publish_output(&mut m, &mut lane, 0);
    m.wake(0, Vec::new()).unwrap();
    assert_eq!(
        m.wake(i128::from(2 * MS), vec![(3, tap(2 * MS))]).unwrap()[0],
        (200, Tag::Raw)
    );
    assert!(lane.offer_frame(|| Taken {
        stamp: 3 * MS,
        produced: 3 * MS,
        accepted: Some(3 * MS),
        result: Served {
            offered: m.offered.clone(),
            number: 2,
            frame: 2 * MS,
            result: tagged("accepted", int(3 * MS)),
        },
    }));
    publish_output(&mut m, &mut lane, 3 * MS);
    assert_eq!(
        m.wake(i128::from(3 * MS), Vec::new()).unwrap()[0],
        (200, Tag::Raw)
    );
    assert_eq!(m.counted("excused", Some(0)), 0);

    // Silence started at 14 ms, before the carried tap's 18 ms deadline. At 30 ms
    // the same interval also covers presses through 19 ms.
    lane.observe_silence(14 * MS);
    lane.observe_silence(30 * MS);
    assert_eq!(lane.pending_count(), 1);
    publish_output(&mut m, &mut lane, 29 * MS);
    assert_eq!(m.pending_report_count(), 0);
    publish_output(&mut m, &mut lane, 30 * MS);
    assert_eq!(
        m.wake(i128::from(30 * MS), Vec::new()).unwrap()[0],
        (0, Tag::Rest)
    );
    assert_eq!(m.counted("excused", Some(0)), 1);
    let report = m.log.iter().find(|entry| entry.what == "output").unwrap();
    assert_eq!(
        (report.from.stamp, report.sent),
        (i128::from(14 * MS), i128::from(14 * MS))
    );
    let delay = m.output_delays().next().unwrap();
    assert_eq!(delay.times.produced, i128::from(30 * MS));
}

#[test]
fn a_press_during_silence_waits_for_its_own_eleven_periods() {
    for press_in_same_cutoff in [false, true] {
        let mut m = tap_machine();
        let mut lane = OutputLane::default();
        assert!(lane.open(0, 1, 0, MS));
        publish_output(&mut m, &mut lane, 0);
        m.wake(0, Vec::new()).unwrap();
        lane.observe_silence(11 * MS);
        publish_output(&mut m, &mut lane, 11 * MS);
        m.wake(i128::from(11 * MS), Vec::new()).unwrap();

        if !press_in_same_cutoff {
            assert_eq!(
                m.wake(i128::from(12 * MS), vec![(3, tap(12 * MS))])
                    .unwrap()[0],
                (200, Tag::Raw)
            );
            lane.observe_silence(22 * MS);
            publish_output(&mut m, &mut lane, 22 * MS);
            assert_eq!(m.pending_report_count(), 0);
            assert_eq!(
                m.wake(i128::from(22 * MS), Vec::new()).unwrap()[0],
                (200, Tag::Raw)
            );
            assert_eq!(m.counted("excused", Some(0)), 0);
        }

        lane.observe_silence(23 * MS);
        publish_output(&mut m, &mut lane, 23 * MS);
        let commands = if press_in_same_cutoff {
            vec![(3, tap(12 * MS))]
        } else {
            Vec::new()
        };
        assert_eq!(
            m.wake(i128::from(23 * MS), commands).unwrap()[0],
            (0, Tag::Rest)
        );
        assert_eq!(m.counted("excused", Some(0)), 1);
        let report = m.log.iter().find(|entry| entry.what == "output").unwrap();
        assert_eq!(report.sent, i128::from(11 * MS));
    }
}

#[test]
fn a_play_that_ends_during_silence_counts_its_open_linger_once() {
    let mut m = engine_machine(
        "once",
        "(channel 0 0 0) (field 0 byte 0 fades latest (follows))",
    );
    let mut lane = OutputLane::default();
    assert!(lane.open(0, 1, 0, 5 * MS));
    publish_output(&mut m, &mut lane, 0);
    m.wake(0, Vec::new()).unwrap();
    lane.observe_silence(55 * MS);
    publish_output(&mut m, &mut lane, 55 * MS);
    m.wake(i128::from(55 * MS), Vec::new()).unwrap();

    // The look starts at 60 ms, ends 1/16 beat later at 90.24 ms and first qualifies
    // for silence at 115 ms. Its obligation is still open at the end of the look.
    let word = tagged("word", rec(&[("field", int(0)), ("value", int(65535))]));
    let start = item(
        60 * MS,
        "start",
        rec(&[
            ("slot", int(0)),
            ("generation", int(1)),
            ("number", int(7)),
            ("rank", int(2)),
            ("when", int(0)),
            (
                "look",
                today::plain_look(today::Tree::one(1), 1 << 28, 1, true, vec![word]),
            ),
        ]),
    );
    assert_eq!(
        m.wake(i128::from(60 * MS), vec![(3, vec![start])]).unwrap()[0],
        (255, Tag::Source(0))
    );
    assert_eq!(
        m.wake(i128::from(91 * MS), Vec::new()).unwrap()[0],
        (255, Tag::Source(0))
    );
    for now in [115 * MS, 116 * MS] {
        lane.observe_silence(now);
        publish_output(&mut m, &mut lane, now);
        assert_eq!(
            m.wake(i128::from(now), Vec::new()).unwrap()[0],
            (0, Tag::Rest)
        );
        assert_eq!(m.counted("lingers", None), 1);
        assert_eq!(m.counted("excused", Some(0)), 1);
    }
}

#[test]
fn lane_keeps_usb_acceptance_and_failure_until_write_completion() {
    for accepted in [true, false] {
        let mut m = tap_machine();
        let mut lane = OutputLane::default();
        assert!(lane.open(0, 1, 50 * MS, MS * 1000 / 44));
        publish_output(&mut m, &mut lane, 90 * MS);
        m.wake(i128::from(90 * MS), Vec::new()).unwrap();
        assert_eq!(
            m.wake(i128::from(200 * MS), vec![(3, tap(200 * MS))])
                .unwrap()[0],
            (200, Tag::Raw)
        );

        let handoff = 201 * MS;
        let completion = 301 * MS;
        assert!(lane.offer_frame(|| Taken {
            stamp: handoff,
            produced: completion,
            accepted: accepted.then_some(completion),
            result: Served {
                offered: m.offered.clone(),
                number: 2,
                frame: 200 * MS,
                result: if accepted {
                    tagged("accepted", int(completion))
                } else {
                    tagged("failed", rec(&[]))
                },
            },
        }));
        lane.observe_silence(251 * MS);
        for now in [251 * MS, 255 * MS] {
            publish_output(&mut m, &mut lane, now);
            assert_eq!(m.pending_report_count(), 0);
            assert_eq!(
                m.wake(i128::from(now), Vec::new()).unwrap()[0],
                (200, Tag::Raw)
            );
            assert_eq!(m.counted("excused", Some(0)), 0);
            assert_eq!(m.output_delays().count(), 0);
        }

        publish_output(&mut m, &mut lane, completion);
        assert_eq!(lane.pending_count(), 0);
        let expected = if accepted {
            (200, Tag::Raw)
        } else {
            (0, Tag::Rest)
        };
        assert_eq!(
            m.wake(i128::from(completion), Vec::new()).unwrap()[0],
            expected
        );
        assert_eq!(m.counted("excused", Some(0)), u64::from(!accepted));
        let reports: Vec<_> = m.output_delays().collect();
        let delay = &reports[0];
        assert_eq!(reports.len(), if accepted { 1 } else { 2 });
        assert_eq!(delay.event, i128::from(handoff));
        assert_eq!(
            delay.times,
            OutputTimes {
                produced: i128::from(completion),
                published: Some(i128::from(completion)),
            }
        );
        assert_eq!(
            m.wake(i128::from(350 * MS), Vec::new()).unwrap()[0],
            expected
        );
        assert_eq!(
            m.wake(i128::from(351 * MS), Vec::new()).unwrap()[0],
            (0, Tag::Rest)
        );
    }
}

#[test]
fn an_unresolved_usb_write_is_not_evidence_of_silence() {
    let mut lane = OutputLane::default();
    assert!(lane.open(0, 1, 0, 1));
    lane.publish(0, |_| true);
    assert!(lane.offer_frame(|| Taken {
        stamp: 5,
        produced: 15,
        accepted: Some(15),
        result: (),
    }));

    lane.observe_silence(11);
    let mut reports = Vec::new();
    lane.publish(11, |report| {
        reports.push((report.stamp(), report.produced()));
        true
    });
    assert!(reports.is_empty());
    lane.observe_silence(25);
    lane.observe_silence(26);
    lane.publish(26, |report| {
        reports.push((report.stamp(), report.produced()));
        true
    });
    assert_eq!(reports, [(5, 15), (26, 26)]);
}

#[test]
fn each_failure_separates_two_observations_even_when_publication_stops() {
    let mut lane = OutputLane::default();
    assert!(lane.open(0, 1, 0, 10));
    lane.observe_silence(110);
    for i in 0..4 {
        let stamp = 116 + i * 120;
        assert!(lane.offer_frame(|| Taken {
            stamp,
            produced: stamp,
            accepted: None,
            result: ()
        }));
        lane.observe_silence(stamp + 109);
    }
    assert!(!lane.offer_frame(|| panic!("no fifth box")));
    let outputs = [OutputLane::default(), lane];
    let delays = vm_reference::output_reports::delay_reports(&outputs);
    vm_reference::scenario::run_with_delays("(skipped-frames 0 0) (skipped-frames 1 1)", &delays)
        .unwrap();
    let [_, mut lane] = outputs;
    lane.finish(600);
    let mut order = Vec::new();
    lane.publish(600, |event| {
        order.push((event.stamp(), event.produced()));
        true
    });
    assert_eq!(
        order,
        [
            (0, 0),
            (110, 110),
            (116, 116),
            (110, 225),
            (236, 236),
            (110, 345),
            (356, 356),
            (110, 465),
            (476, 476),
            (110, 585),
            (600, 600)
        ]
    );
}

#[test]
fn a_failure_before_a_natural_end_settles_the_duty_before_the_next_silence() {
    let mut m = engine_machine(
        "once",
        "(channel 0 0 0) (field 0 byte 0 fades latest (follows))",
    );
    let mut lane = OutputLane::default();
    assert!(lane.open(0, 1, 0, 10 * MS));
    publish_output(&mut m, &mut lane, 0);
    m.wake(0, vec![]).unwrap();
    lane.observe_silence(110 * MS);
    let word = tagged("word", rec(&[("field", int(0)), ("value", int(65535))]));
    let start = item(
        115 * MS,
        "start",
        rec(&[
            ("slot", int(0)),
            ("generation", int(1)),
            ("number", int(7)),
            ("rank", int(2)),
            ("when", int(0)),
            (
                "look",
                today::plain_look(today::Tree::one(1), 1 << 25, 1, true, vec![word]),
            ),
        ]),
    );
    assert_eq!(
        m.wake(i128::from(115 * MS), vec![(3, vec![start])])
            .unwrap()[0]
            .0,
        255
    );
    assert!(lane.offer_frame(|| Taken {
        stamp: 116 * MS,
        produced: 116 * MS,
        accepted: None,
        result: Served {
            offered: m.offered.clone(),
            number: 2,
            frame: 115 * MS,
            result: tagged("failed", rec(&[]))
        }
    }));
    lane.observe_silence(225 * MS);
    publish_output(&mut m, &mut lane, 225 * MS);
    let cmd = item(150 * MS, "master", int(255));
    assert_eq!(
        m.wake(i128::from(225 * MS), vec![(3, vec![cmd])]).unwrap()[0].0,
        0
    );
    let stamps: Vec<_> = m
        .log
        .iter()
        .filter(|r| r.what == "master" || r.what == "output")
        .map(|r| r.from.stamp / MS as i128)
        .collect();
    assert_eq!(stamps, [110, 116, 150, 110]);
    assert_eq!(m.counted("lingers", None), 0);
}
