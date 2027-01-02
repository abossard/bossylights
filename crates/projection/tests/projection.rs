//! The projection: records, rules and the graph of the show give incidents. The same records and
//! rules give the same incidents, however often somebody asks. The traces give the way of a beat of
//! the sound.

#![deny(warnings)]

use engine_core::record::{Act, Condition, Part, PartKind, Record, Sound, What};
use engine_core::{Light, Outcome, OutputNumber, Rate, Rgb, SourceTag, UniverseSet};
use projection::check::{
    Checks, Entry, Event, Expects, Fact, Judged, Now, Outcome as Ended, Results, Run, Seen,
    Standing, Turn, Verdict, judge,
};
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
        universes: UniverseSet::run(first, count),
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
            [
                sent(1),
                sent(2),
                What::Frame {
                    late,
                    work: 0,
                    rest: 0,
                },
            ]
            .map(|what| record(wake, what))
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
fn a_restart_ends_and_a_fault_that_stays_after_it_is_its_own_incident() {
    let output = Part {
        kind: PartKind::Output,
        number: 1,
    };
    let state = |part, state| Record {
        at: 0,
        cause: 0,
        what: What::State { part, state },
    };
    let mut projection = projection(Rules::default());
    projection.add(&[
        state(Part::ENGINE, Condition::Again),
        state(output, Condition::Lost),
    ]);
    projection.add(&wakes(spans(&[(100, USUAL_NS)])));
    let restart = (vec!["engine".to_owned()], false, vec!["engine".to_owned()]);
    let cause = vec!["output 1".to_owned()];
    let parts = vec!["light 1".to_owned(), "output 1".to_owned()];
    assert_eq!(told(&ask(&mut projection)), [restart, (cause, true, parts)]);
}

#[test]
fn an_input_keeps_a_state_that_came_before_the_show_that_uses_it() {
    let input = Part::only(PartKind::VirtualDj);
    for state in [Condition::Ok, Condition::Lost] {
        let mut projection = projection(Rules::default());
        projection.add(&[Record {
            at: 0,
            cause: 0,
            what: What::State { part: input, state },
        }]);
        let mut records = wakes(vec![0; 9 * READING]);
        let later = records.split_off(records.len() / 2);
        projection.add(&records);
        let show = Show {
            inputs: vec![(input, Part::only(PartKind::Playhead))],
            ..Show::default()
        };
        projection.show(Arc::new(Graph::new(&show)));
        projection.add(&later);
        let answer = ask(&mut projection);
        let need = answer.needs.iter().find(|need| need.part == input);
        let connected = need.map(|need| need.connected);
        assert_eq!(connected, Some(state == Condition::Ok), "{state:?}");
    }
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

/// A channel of light 1 goes from one cue stack to the other and back, and then the second one
/// leaves it alone.
#[test]
fn two_cue_stacks_that_take_a_light_from_each_other_keep_the_finding_while_both_play() {
    let record = |reading: usize, what| Record {
        at: (reading * READING) as u64 * WAKE_NS,
        cause: 0,
        what,
    };
    let play = |reading, entry: u16, on| {
        let (entry, stack) = (u32::from(entry), entry + 1);
        let sound = Sound { entry, stack };
        record(reading, What::Play { sound, on })
    };
    let moved = |reading: usize| {
        let tag = |reading: usize| SourceTag::of(reading % 2).unwrap();
        let (from, to) = (tag(reading + 1), tag(reading));
        let (first, count) = (0, 1);
        record(
            reading,
            What::Control {
                first,
                count,
                from,
                to,
            },
        )
    };
    let mut records = wakes(vec![0; 90 * READING]);
    records.extend([play(0, 0, true), play(0, 1, true), play(60, 1, false)]);
    records.extend((0..10).map(moved));
    records.sort_by_key(|record| record.at);
    let (both_play, one_stopped) = records
        .split_at(records.partition_point(|record| record.at < (50 * READING) as u64 * WAKE_NS));
    let mut projection = projection(Rules::default());
    let cause = ["cuestack 1", "cuestack 2"].map(String::from).to_vec();
    let parts = vec!["light 1".to_owned()];
    projection.add(both_play);
    assert_eq!(
        told(&ask(&mut projection)),
        [(cause.clone(), true, parts.clone())]
    );
    projection.add(one_stopped);
    assert_eq!(told(&ask(&mut projection)), [(cause, false, parts)]);
}

/// The incidents of an engine that is late by [`LATE_NS`], 40 ms, with `end` after the usual value
/// in its rule.
fn told_with(end: &str) -> Vec<(Vec<String>, bool, Vec<String>)> {
    let rule = BUSY.replace("usual", &format!("usual {end}"));
    let mut projection = projection(Rules::parse(&format!("{rule}\n{VIEW}")));
    projection.add(&wakes(spans(&[(20, USUAL_NS), (5, LATE_NS)])));
    told(&ask(&mut projection))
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
    assert_eq!(told_with("and > 39").len(), 1);
    assert_eq!(
        told_with("and > 41"),
        [],
        "a time below this one is no fault"
    );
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
            r#"rule F at engine when late > 2 x usual and 5 says "x""#,
            RULE,
        ),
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

/// Each FX that worked in the last second is a part with a line to the engine frame, also at a place far
/// behind the first ones.
#[test]
fn an_answer_has_each_fx_that_runs() {
    let late = 25 * READING as u64 * WAKE_NS;
    let took = |place, at| Record {
        at,
        cause: 0,
        what: What::Took {
            part: Part::fx(place),
            ns: USUAL_NS,
        },
    };
    // the records of a wake come before the one of its engine frame
    let mut records = vec![took(3, 0), took(0, late), took(8, late), took(4_000, late)];
    records.extend(wakes(vec![0; 30 * READING]));
    records.sort_by_key(|record| record.at);
    let mut projection = projection(Rules::default());
    projection.add(&records);
    let answer = ask(&mut projection);

    let runs = [1, 9, 4_001].map(|number| Part::fx(number - 1));
    let parts = answer.parts.iter().map(|now| now.part);
    let fx = |part: &Part| part.kind == PartKind::Fx;
    assert_eq!(parts.filter(fx).collect::<Vec<_>>(), runs);
    let lines = answer
        .lines
        .iter()
        .flatten()
        .map(|line| (line.from, line.to));
    let lines: Vec<_> = lines.filter(|(from, _)| fx(from)).collect();
    assert_eq!(lines, runs.map(|part| (part, Part::only(PartKind::Frame))));
}

/// A press names what it does. The held press that comes with a start is no command of its own. It
/// does not wait for an output that is gone.
#[test]
fn an_answer_names_each_press_and_counts_the_commands_of_the_last_second() {
    let two = Part::output(OutputNumber::try_from(2).unwrap());
    for (state, waits) in [(Condition::Ok, vec![two]), (Condition::Lost, vec![])] {
        names_each_press(two, state, &waits);
    }
}

fn names_each_press(output: Part, state: Condition, waits: &[Part]) {
    let mut records = wakes(vec![0; 15 * READING]);
    // Output 2 takes no frame, and output 1 takes each one.
    records.retain(|record| !matches!(record.what, What::Sent { output, .. } if output == OutputNumber::try_from(2).unwrap()));
    records.push(Record {
        at: 1,
        cause: 0,
        what: What::State {
            part: output,
            state,
        },
    });
    let press = |act, at| Record {
        at,
        cause: 1,
        what: What::Press {
            act,
            read: 0,
            from: Some(PartKind::Window),
            play: None,
        },
    };
    let presses = [
        press(Act::GrandMaster, 100_000_001),
        press(Act::Start, 900_000_001),
        press(Act::HeldPress, 900_000_001),
        press(Act::BlackoutOn, 1_000_000_001),
    ];
    records.extend(presses);
    records.sort_by_key(|record| record.at);
    let mut one = projection(Rules::parse(VIEW));
    one.add(&records);
    let answer = ask(&mut one);
    let acts: Vec<_> = answer.presses.iter().map(|press| press.act).collect();
    assert_eq!(acts, ["Blackout on", "Start", "Grand Master"]);
    assert_eq!(answer.commands, 2);
    assert!(answer.presses.iter().all(|press| press.waits == waits));
}

/// An output that fails sends nothing, whatever its rate is, and a frame counts for 1 second.
#[test]
fn an_answer_has_the_frames_that_each_output_sent_in_the_last_second() {
    let mut records = wakes(vec![0; 25 * READING]);
    for record in &mut records {
        if let What::Sent {
            output, outcome, ..
        } = &mut record.what
            && *output == OutputNumber::try_from(2).unwrap()
            && record.at >= 2_000_000_000
        {
            *outcome = Outcome::Failed;
        }
    }
    let mut one = projection(Rules::parse(VIEW));
    let (before, after) = records.split_at(3 * 15 * READING + 3);
    let mut frames = |records: &[Record]| {
        one.add(records);
        let sent = ask(&mut one).sent;
        sent.iter().map(|sent| sent.frames).collect::<Vec<_>>()
    };
    assert_eq!(frames(before), [50, 50]);
    assert_eq!(frames(after), [50, 30]);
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
            rest: 0,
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

/// Where `run` is, and the lights that Doctor lights there.
fn at(run: &Run) -> (String, Vec<String>) {
    let now = match run.now() {
        Some(Now::Permit) => "Permit".to_owned(),
        Some(Now::Do { .. }) => "Do".to_owned(),
        Some(Now::Ask { ask, .. }) => format!("Ask {}", ask.name),
        None => "Ended".to_owned(),
    };
    (
        now,
        run.lights().into_iter().map(|(name, _)| name).collect(),
    )
}

/// The colour of each of `lights`, as a picture of Doctor names it.
fn colours(lights: &[(String, Light)]) -> Vec<&'static str> {
    let word = |light: &Light| {
        let Rgb { red, green, blue } = light.colour.unwrap();
        match (red > 0, green > 0, blue > 0) {
            (true, true, true) => "White",
            (true, false, false) => "Red",
            (false, true, false) => "Green",
            (false, false, true) => "Blue",
            _ => "another colour",
        }
    };
    lights.iter().map(|(_, light)| word(light)).collect()
}

/// The parts with a fault of each rule.
fn faults_in(judged: &Judged) -> Vec<(String, Vec<String>)> {
    let rules = judged.rules.iter().map(|rule| {
        let parts = rule.parts.iter();
        let parts = parts.filter(|part| part.standing == Standing::Fault);
        (
            rule.name.clone(),
            parts.map(|part| part.part.clone()).collect(),
        )
    });
    rules.collect()
}

/// An event that no step of the check of the strips waits for.
fn light_comes() -> Event {
    Event {
        seen: Seen::Light,
        facts: Vec::new(),
        silent: Default::default(),
    }
}

// RIG-VARIETY: 4 strips at a time are more steps, and each answer is a fact of the strips of its step.
#[test]
fn doctor_lights_4_strips_at_a_time_and_judges_each_strip_from_the_answers_of_its_turn() {
    let file = |name: &str, text: &str| (name.to_owned(), text.to_owned());
    let checks = Checks::parse(&[
        file("limits.rules", include_str!("../../../doctor/limits.rules")),
        file(
            "strips-order.check",
            include_str!("../../../doctor/strips-order.check"),
        ),
    ]);
    assert_eq!(checks.errors, [] as [String; 0]);
    let check = checks.get("strips-order").unwrap();
    let strips: Vec<String> = (1..=6).map(|strip| format!("Strip {strip}")).collect();
    let (first, second) = (strips[..4].to_vec(), strips[4..].to_vec());
    let expects = Expects {
        lights: strips.clone(),
        ..Expects::default()
    };
    // With the chance 0, Picture 1 is the right one.
    let mut run = Run::start(check, &[], expects, 0);
    let is = |run: &Run, now: &str, lights: &[String]| {
        assert_eq!(at(run), (now.to_owned(), lights.to_vec()));
    };

    // Permit: no light. No answer, no event and no end of the light changes it.
    run.choose("Picture 1");
    run.slide(30);
    run.hear(light_comes());
    run.dark();
    is(&run, "Permit", &[]);

    run.permit();
    is(&run, "Ask order", &first);
    let pictures = [
        vec!["Red", "Green", "Blue", "White"],
        vec!["Green", "Blue", "White", "Red"],
    ];
    assert_eq!(run.pictures(), pictures);
    assert_eq!(colours(&run.lights()), pictures[0]);
    // Ask: a second permit, the answer of another question and an event change nothing.
    run.permit();
    run.slide(30);
    run.hear(light_comes());
    run.nothing(false);
    run.never();
    is(&run, "Ask order", &first);
    // The light ends: the same step waits for the permit.
    run.dark();
    is(&run, "Permit", &[]);
    run.permit();
    is(&run, "Ask order", &first);

    // The first turn gets a wrong order, and the second turn gets light that is too bright.
    run.choose("None of them");
    is(&run, "Ask bright", &first);
    run.slide(30);
    is(&run, "Ask order", &second);
    let right = colours(&run.lights());
    assert_eq!(
        run.pictures()[0],
        right,
        "the picture of the strips of this turn"
    );
    assert_eq!(run.pictures()[1].len(), 2);
    run.choose("Picture 1");
    is(&run, "Ask bright", &second);
    run.slide(45);
    is(&run, "Ended", &[]);
    // Ended: nothing changes it.
    run.permit();
    run.dark();
    run.choose("Picture 1");
    run.slide(30);
    is(&run, "Ended", &[]);

    let mut results = Results::default();
    let entry = Entry::Ended {
        check: "strips-order".to_owned(),
        at: 0,
        outcome: run.ended().unwrap().clone(),
        build: None,
    };
    results.add(&checks, entry);
    let judged = judge(check, results.get("strips-order").unwrap(), &checks.limits);
    let faults_of = [
        ("Wrong order".to_owned(), first),
        ("Not as bright".to_owned(), second),
    ];
    assert_eq!(faults_in(&judged), faults_of);
    assert_eq!(judged.missing, [] as [String; 0]);
    assert_eq!(judged.verdict, Verdict::NotRight);
}

// RIG-VARIETY: the memory of the operator is of 1 adapter. A run with the operator asks for each one.
#[test]
fn an_answer_from_memory_about_1_adapter_keeps_the_facts_of_the_other_one() {
    let file = |name: &str, text: &str| (name.to_owned(), text.to_owned());
    let checks = Checks::parse(&[
        file("limits.rules", include_str!("../../../doctor/limits.rules")),
        file(
            "adapter-cable.check",
            include_str!("../../../doctor/adapter-cable.check"),
        ),
    ]);
    assert_eq!(checks.errors, [] as [String; 0]);
    let check = checks.get("adapter-cable").unwrap();
    let mut results = Results::default();
    // Each run: the time of its memory, how long each adapter was away, and the adapters that are late then.
    type OfRun<'a> = (Option<u64>, &'a [(&'a str, f64)], &'a [&'a str]);
    let runs: [OfRun; 5] = [
        (
            None,
            &[("Adapter 1", 1.0), ("Adapter 2", 9.0)],
            &["Adapter 2"],
        ),
        (Some(1), &[("Adapter 1", 1.5)], &["Adapter 2"]),
        (Some(2), &[("Adapter 1", 9.0)], &["Adapter 1", "Adapter 2"]),
        (Some(3), &[("Adapter 2", 1.0)], &["Adapter 1"]),
        // The show has only Adapter 2 now.
        (None, &[("Adapter 2", 1.0)], &[]),
    ];
    for (at, (memory, away, late)) in (0..).zip(runs) {
        let turn = |&(adapter, _): &(&str, f64)| Turn {
            it: Some(adapter.to_owned()),
            lights: Vec::new(),
        };
        let facts = away.iter();
        let facts = facts.map(|&(adapter, time)| Fact::measured("back", adapter, time));
        let outcome = Ended {
            facts: facts.collect(),
            expects: Expects {
                outputs: away.iter().map(turn).collect(),
                ..Expects::default()
            },
            memory,
            ..Ended::default()
        };
        let entry = Entry::Ended {
            check: "adapter-cable".to_owned(),
            at,
            outcome,
            build: None,
        };
        results.add(&checks, entry);
        let judged = judge(check, results.get("adapter-cable").unwrap(), &checks.limits);
        let faults = faults_in(&judged).into_iter();
        let mut faults: Vec<String> = faults.flat_map(|(_, parts)| parts).collect();
        faults.sort();
        assert_eq!(faults, late, "after run {at}");
    }
}
