//! The projection: records, rules and the graph of the show give incidents. The same records and
//! rules give the same incidents, however often somebody asks. The traces give the way of a beat of
//! the sound.

#![deny(warnings)]

use engine_core::record::{Part, PartKind, Record, What};
use engine_core::{Outcome, OutputNumber, Rate, RunNumbers};
use projection::check::Checks;
use projection::{
    Answer, Fixture, Frame, Graph, Output, Projection, Question, Rules, Show, Took, Trace, Traces,
    Way, is_only_traced,
};
use std::sync::Arc;

/// The wakes of one reading, which is 0.1 s.
const READING: usize = 5;
const WAKE_NS: u64 = 100_000_000 / READING as u64;
/// Longer than 1 frame period of each output.
const LATE_NS: u32 = 40_000_000;
const USUAL_NS: u32 = 1_000;

const BUSY: &str =
    r#"rule Busy at engine when late > 20 x usual for 2 says "the computer is busy""#;
const VIEW: &str = "view Signal parts all lines data shows measure";

/// Output 1 sends fixture 1, and output 2 sends fixture 2.
fn projection(rules: Rules) -> Projection {
    let output = |number, first, count, rate| Output {
        number: OutputNumber::try_from(number).unwrap(),
        universes: RunNumbers { first, count },
        rate,
    };
    let show = Show {
        outputs: vec![
            output(1, 1, 1, Rate::FortyFour),
            output(2, 2, 2, Rate::Sixty),
        ],
        // The channels count from 0 at 1/1.
        fixtures: vec![
            Fixture {
                number: 1,
                channels: 0..23,
            },
            Fixture {
                number: 2,
                channels: 512..832,
            },
        ],
        ..Show::default()
    };
    Projection::new(rules, Arc::new(Graph::new(&show)))
}

/// The records of an engine whose wake `n` is late by the time `n` of `late`: 3 for each wake,
/// because both outputs send in each one.
fn wakes(late: impl IntoIterator<Item = u32>) -> Vec<Record> {
    let record = |wake: usize, what| Record {
        at: wake as u64 * WAKE_NS,
        cause: 0,
        what,
    };
    late.into_iter()
        .enumerate()
        .flat_map(|(wake, late)| {
            let sent = |number| What::Sent {
                output: OutputNumber::try_from(number).unwrap(),
                outcome: Outcome::Accepted,
                late,
            };
            [sent(1), sent(2), What::Frame { late, work: 0 }].map(|what| record(wake, what))
        })
        .collect()
}

/// For each count of readings, wakes that are all late by its time.
fn spans(spans: &[(usize, u32)]) -> Vec<u32> {
    spans
        .iter()
        .flat_map(|&(readings, late)| vec![late; readings * READING])
        .collect()
}

fn ask(projection: &mut Projection) -> Answer {
    projection.answer(&Question::default())
}

fn name(part: Part) -> String {
    if part.kind == PartKind::Engine {
        "engine".into()
    } else {
        format!("{:?} {}", part.kind, part.number).to_lowercase()
    }
}

/// Each incident: its causes, if it is open, and each part with a finding.
fn told(answer: &Answer) -> Vec<(Vec<String>, bool, Vec<String>)> {
    let told = answer.incidents.iter().map(|incident| {
        let mut parts: Vec<_> = incident
            .findings
            .iter()
            .map(|finding| name(finding.part))
            .collect();
        parts.sort();
        parts.dedup();
        let cause = incident.cause.iter().copied().map(name).collect();
        (cause, incident.open, parts)
    });
    told.collect()
}

#[test]
fn one_question_and_many_give_the_same_incidents_and_read_each_record_once() {
    let records = wakes(spans(&[
        (100, USUAL_NS),
        (20, LATE_NS),
        (50, USUAL_NS),
        (10, LATE_NS),
        (50, USUAL_NS),
    ]));
    let mut once = projection(Rules::default());
    once.add(&records);
    let once = ask(&mut once);
    let parts = ["engine", "light 1", "light 2", "output 1", "output 2"].map(String::from);
    let late = (vec!["engine".to_owned()], false, parts.to_vec());
    assert_eq!(told(&once), [late.clone(), late]);

    // The parts end in the middle of a reading and in the middle of a wake.
    let mut often = projection(Rules::default());
    let mut read = 0;
    let mut last = None;
    for part in records.chunks(records.len().div_ceil(100)) {
        often.add(part);
        let answer = ask(&mut often);
        read += answer.read.records;
        last = Some(answer);
    }
    assert_eq!(last.unwrap().incidents, once.incidents);
    assert_eq!(read, once.read.records);
}

#[test]
fn usual_is_the_middle_reading_from_before_and_stays_while_the_finding_is_open() {
    const READINGS: usize = 1_001;
    let usual: Vec<u32> = (0..READINGS * READING)
        .map(|wake| 1_000 + (wake as u32 * 7_919 % 997) * 100)
        .collect();
    // The value of a reading is its latest wake.
    let mut sorted: Vec<u32> = usual
        .chunks(READING)
        .map(|reading| *reading.iter().max().unwrap())
        .collect();
    sorted.sort_unstable();
    let middle = f64::from(sorted[READINGS / 2]) / 1e6;

    let busy = Rules::parse(&format!("{BUSY}\n{VIEW}"));
    let mut projection = projection(busy);
    // The finding is open for more readings than there were before it.
    let late = spans(&[(2 * READINGS, LATE_NS)]);
    let records = wakes(usual.into_iter().chain(late));
    let (before, late) = records.split_at(READINGS * READING * 3);
    let (first, rest) = late.split_at(READING * 3 * 3);
    projection.add(before);
    for late in [first, rest] {
        projection.add(late);
        let answer = ask(&mut projection);
        let engine = vec!["engine".to_owned()];
        assert_eq!(told(&answer), [(engine.clone(), true, engine)]);
        let finding = &answer.incidents[0].findings[0];
        assert_eq!(finding.worst, Some(f64::from(LATE_NS) / 1e6));
        let usual = finding.usual.unwrap();
        assert!(
            (middle..=middle * 1.125).contains(&usual),
            "the middle is {middle} ms, and usual is {usual} ms"
        );
    }
}

#[test]
fn a_wrong_line_names_its_number_and_its_reason_and_the_other_lines_count() {
    const RULE: &str = r#"A rule is: rule NAME at PARTS when MEASURE > NUMBER says "TEXT""#;
    let wrong = [
        (
            r#"rule A at nowhere when late > 1 says "x""#,
            r#"There is no part or kind "nowhere"."#,
        ),
        (
            r#"rule B at engine when weight > 1 says "x""#,
            r#"The engine does not measure "weight"."#,
        ),
        (
            r#"rule C at engine when state is wet says "x""#,
            r#""wet" is no value of state."#,
        ),
        (
            r#"rule D at light when late > 1 says "x""#,
            r#"No part at "light" has late."#,
        ),
        (r#"rule E says "x""#, RULE),
        (
            "view V",
            "A view is: view NAME parts PARTS lines data shows measure",
        ),
        ("words", "A line starts with rule, view or #."),
    ];
    let lines: Vec<&str> = ["# A comment, then an empty line", ""]
        .into_iter()
        .chain(wrong.iter().map(|(line, _)| *line))
        .chain([BUSY, VIEW])
        .collect();
    let mut projection = projection(Rules::parse(&lines.join("\n")));
    projection.add(&wakes(spans(&[(20, USUAL_NS), (5, LATE_NS)])));
    let answer = ask(&mut projection);
    let errors: Vec<_> = answer
        .errors
        .iter()
        .map(|error| (error.line, error.why.as_str()))
        .collect();
    let expected: Vec<_> = (3..).zip(wrong.iter().map(|(_, why)| *why)).collect();
    assert_eq!(errors, expected);
    assert_eq!(told(&answer).len(), 1, "the right rule counts");
}

/// BEAT-SOUND-DELAY: the engine hears a beat at 40 ms in the wake at 100 ms, and an FX steps on the
/// next beat of the grid, at 540 ms. The trace leads to the first engine frame that has this step,
/// and to the first frame of each output that its device took after it.
#[test]
fn a_beat_of_the_sound_leads_to_the_first_frame_of_each_output_with_the_next_step() {
    const MS: u64 = 1_000_000;
    const WORK: u32 = 7;
    let ns = |ms: u64| u32::try_from(ms * MS).unwrap();
    let record = |ms: u64, what| Record {
        at: ms * MS,
        cause: 0,
        what,
    };
    let frame = |ms| {
        let what = What::Frame {
            late: 0,
            work: WORK,
        };
        record(ms, what)
    };
    let sent = |number, outcome, due: u64, ms: u64| {
        let what = What::Sent {
            output: OutputNumber::try_from(number).unwrap(),
            outcome,
            late: ns(ms - due),
        };
        record(ms, what)
    };
    // The time in the sound, and from there until the block of the sound came and until the
    // analysis found the beat in it.
    let detected = |ms, came, found| {
        let what = What::Detected {
            came: ns(came),
            found: ns(found),
        };
        assert!(is_only_traced(what), "no picture of the engine needs it");
        record(ms, what)
    };
    let heard = |ms, read, next| {
        let what = What::Heard {
            read: ns(read),
            next: ns(next),
        };
        assert!(is_only_traced(what), "no picture of the engine needs it");
        record(ms, what)
    };
    let beat = |step: u64,
                at: u64,
                [came, found, read]: [u64; 3],
                frame: Option<u64>,
                outputs: &[(u16, u64)]| Trace::Beat {
        came: ns(came),
        found: ns(found),
        step: step * MS,
        way: Way {
            at: at * MS,
            read: ns(read),
            frame: frame.map(|ms| Frame {
                at: ms * MS,
                work: WORK,
            }),
            outputs: (outputs.iter())
                .map(|&(output, ms)| Took {
                    output,
                    at: ms * MS,
                })
                .collect(),
            waits: Vec::new(),
        },
    };
    let mut traces = Traces::new([1, 2].map(|n| Part::output(n.try_into().unwrap())).into());
    let waits = [
        frame(80),
        detected(40, 50, 53),
        heard(40, 60, 440),
        // The grid did not come to the step.
        frame(100),
        sent(1, Outcome::Accepted, 100, 101),
        sent(2, Outcome::Accepted, 100, 101),
        frame(530),
        // This engine frame came late, so it has the step although its outputs were due before it.
        frame(542),
        sent(2, Outcome::Accepted, 530, 543),
        sent(1, Outcome::Accepted, 539, 544),
        sent(2, Outcome::Dropped, 539, 545),
        frame(560),
        sent(1, Outcome::Accepted, 560, 561),
    ];
    for waiting in waits {
        assert_eq!(traces.add(&waiting), [], "output 2 did not take the step");
    }
    let told = traces.add(&sent(2, Outcome::Accepted, 560, 562));
    let way = [(1, 544), (2, 562)];
    assert_eq!(told, [beat(540, 40, [50, 53, 60], Some(542), &way)]);

    assert_eq!(traces.add(&detected(545, 48, 54)), []);
    assert_eq!(traces.add(&heard(545, 55, 440)), []);
    assert_eq!(traces.add(&frame(600)), []);
    let end = [beat(1040, 545, [48, 54, 55], None, &[])];
    assert_eq!(traces.end(), end, "the session ends before the step");
}

#[test]
fn a_check_with_two_lines_that_a_merge_joined_is_not_there_and_its_second_line_has_the_error() {
    for line in ["on output dmx-usb-pro", "when show memory", "tests 3fa9c1"] {
        let text = format!("check cable \"Cable\"\n{line}\n{line}\n");
        let checks = Checks::parse(&[("cable.check".to_owned(), text)]);
        assert_eq!(checks.iter().count(), 0, "{line}");
        let [error] = checks.errors.as_slice() else {
            panic!("{line}: {:?}", checks.errors);
        };
        assert!(error.starts_with("cable.check, line 3: "), "{error}");
    }
}
