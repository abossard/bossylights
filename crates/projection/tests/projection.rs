//! The projection: records, rules and the graph of the show give incidents. The same records and
//! rules give the same incidents, however often somebody asks.

#![deny(warnings)]

use engine_core::record::{Part, PartKind, Record, What};
use engine_core::{Outcome, OutputNumber, Rate, RunNumbers};
use projection::{Answer, Fixture, Graph, Output, Projection, Question, Rules, Show};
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
