//! From the unit tests of the tick: output health through the stepped engine.

#![deny(warnings)]

#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

use engine::*;
use engine_core::health::HealthSample;
use engine_core::{
    ChannelNumbers, Command, Outcome, OutputNumber, Rate, Status, UniverseSet, Universes,
};
use outputs::Device;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::thread;
use std::time::Duration;

// The outcome is selected by the DMX byte that actually reaches the device.
struct ByLevel;

impl Device for ByLevel {
    fn take(&mut self, frame: &[u8]) -> Outcome {
        match frame.first() {
            Some(253) => Outcome::Dropped,
            Some(254) => Outcome::Failed,
            _ => Outcome::Accepted,
        }
    }
}

/// Lets the held device of a test go when it drops.
struct Release(Arc<AtomicBool>);

impl Drop for Release {
    fn drop(&mut self) {
        self.0.store(true, Ordering::Release);
    }
}

/// Gives every call of the gated device its permit when it drops.
struct Permits(Arc<AtomicU64>);

impl Drop for Permits {
    fn drop(&mut self) {
        self.0.store(u64::MAX, Ordering::Release);
    }
}

struct Desk {
    wakes: Wakes,
    engine: Engine,
    sender: Sender,
    start: Duration,
}

impl Desk {
    fn with_open(universes: Universes, open: Open) -> Self {
        let (engine, sender, wakes) = Engine::start_stepped(universes, open).unwrap();
        wakes.hold().unwrap();
        let start = wakes.wake().unwrap();
        Self {
            wakes,
            engine,
            sender,
            start,
        }
    }

    fn press(&mut self, level: u8) {
        self.sender
            .send(Command::SetChannel {
                channel: ChannelNumbers {
                    universe: 1,
                    address: 1,
                },
                value: level,
            })
            .unwrap();
    }

    // Keep the simulated time still until the tick has received every result.
    fn frames(&mut self, at: Duration, count: usize) {
        let mut came = 0;
        while came < count {
            self.wakes.wake_at(at).unwrap();
            came += self
                .wakes
                .events()
                .iter()
                .filter(|e| matches!(e, Event::Came { .. }))
                .count();
        }
        assert_eq!(came, count);
    }

    fn sample(&mut self, at: Duration, number: u16) -> HealthSample {
        self.engine.latest(); // ask for the next wake
        self.wakes.wake_at(at).unwrap();
        let mut sample = HealthSample::new(Duration::MAX, u64::MAX, Status::NotFound);
        assert!(
            self.engine
                .latest()
                .health_sample(number.try_into().unwrap(), &mut sample)
        );
        sample
    }
}

#[test]
fn a_returned_failure_counts_an_outage_only_in_its_own_generation() {
    #[derive(Clone, Default)]
    struct HoldFailure {
        entered: Arc<AtomicBool>,
        release: Arc<AtomicBool>,
    }

    impl Device for HoldFailure {
        fn take(&mut self, frame: &[u8]) -> Outcome {
            if frame.first() == Some(&254) {
                self.entered.store(true, Ordering::Release);
                while !self.release.load(Ordering::Acquire) {
                    thread::yield_now();
                }
            }
            ByLevel.take(frame)
        }
    }

    let rate = engine_core::TEST_KIND.default_rate();
    let set_output = |rate| Command::SetOutput {
        output: 1.try_into().unwrap(),
        kind: engine_core::TEST_KIND,
        universes: UniverseSet::run(1, 1),
        rate,
    };
    // (another rate, generation, status before the failure, frames, status after it, outages)
    let failed = Status::Reconnecting { failures: 1 };
    for (reconfigure, generation, before, frames, after, outages) in [
        (true, 2, Status::NotFound, 2, Status::Connecting, 0),
        (false, 1, Status::Connecting, 1, failed, 1),
    ] {
        let gate = HoldFailure::default();
        let device = gate.clone();
        let mut desk = Desk::with_open(
            Universes::new(2).unwrap(),
            Box::new(move |_| Ok(Box::new(device.clone()))),
        );
        // Made after the desk, so it drops first: a failed assert lets the device go.
        let _release = Release(Arc::clone(&gate.release));
        desk.sender.send(set_output(None)).unwrap();
        desk.press(91);
        desk.frames(desk.start, 1);

        // The device holds the frame that fails. It returns after the optional reconfigure.
        let due = desk.start + rate.period();
        desk.press(254);
        desk.wakes.wake_at(due).unwrap();
        while !gate.entered.load(Ordering::Acquire) {
            thread::yield_now();
        }
        if reconfigure {
            // the same output again changes nothing, and a new rate sends a frame at once
            desk.press(1);
            let slower = set_output(Some(Rate::Thirty));
            desk.sender.send(slower).unwrap();
        }
        let sample = desk.sample(due, 1);
        assert_eq!((sample.generation, sample.status), (generation, before));
        gate.release.store(true, Ordering::Release);
        desk.frames(due, frames);
        let sample = desk.sample(due, 1);
        assert_eq!(
            (sample.status, sample.failed, sample.outages),
            (after, 1, outages),
            "generation {generation}"
        );
    }
}

/// A send is timed from its stamp to the wake that hands the frame with it to its output.
#[test]
fn the_send_to_frame_time_runs_from_a_send_to_the_wake_that_hands_its_frame() {
    let mut desk = Desk::with_open(Universes::ONE, Box::new(|_| Ok(Box::new(ByLevel))));
    desk.sender
        .send(Command::SetOutput {
            output: 1.try_into().unwrap(),
            kind: engine_core::TEST_KIND,
            universes: UniverseSet::run(1, 1),
            rate: None,
        })
        .unwrap();
    desk.wakes.wake_at(desk.start).unwrap();
    let sent = desk.start + Duration::from_millis(10);
    let handed = desk.start + Duration::from_millis(30);
    desk.wakes.set_time(sent);
    desk.press(91);
    desk.engine.latest(); // ask for the next wake
    desk.wakes.wake_at(handed).unwrap();
    assert_eq!(
        desk.engine.latest().send_to_frame_p95(),
        Some(handed - sent)
    );
}

/// T9 shows the new run of an output as a new generation of its health, and counts the run
/// before it as a prior run of the same adapter.
#[test]
fn a_new_route_starts_a_new_generation_of_the_health_of_its_output() {
    let mut desk = Desk::with_open(
        Universes::new(2).unwrap(),
        Box::new(|_| Ok(Box::new(ByLevel))),
    );
    let set = |first| Command::SetOutput {
        output: 1.try_into().unwrap(),
        kind: engine_core::TEST_KIND,
        universes: UniverseSet::run(first, 1),
        rate: None,
    };
    desk.sender.send(set(1)).unwrap();
    let at = desk.wakes.wake().unwrap();
    desk.wakes.written().unwrap();
    let Begun::Opening(opening) = desk.sender.begin(set(2), &[]).unwrap() else {
        panic!("the shifted run needs a new lane");
    };
    desk.wakes.wake_at(at).unwrap();
    let opened = opening.open();
    let before = desk.sample(at, 1);
    assert!(desk.sender.publish_output(opened).unwrap().unwrap().wait());
    let after = desk.sample(at, 1);
    assert_eq!(
        (after.generation, after.prior_runs),
        (before.generation + 1, before.prior_runs + 1)
    );
}

/// The scorecard of the benchmark: the timing stream stamps the admission of each command
/// and the device handoff of each frame, and the press health measures the time between.
#[test]
fn scorecard_stamps_the_admission_and_the_device_handoff() {
    struct Gated {
        // Each frame carries a different first byte. Hold its take until
        // the driver permits it to finish, including during a later wake.
        byte: Arc<AtomicU64>,
        permits: Arc<AtomicU64>,
        calls: u64,
    }
    impl Device for Gated {
        fn take(&mut self, frame: &[u8]) -> Outcome {
            self.calls += 1;
            let level = frame.first().copied().unwrap();
            self.byte.store(u64::from(level), Ordering::Release);
            while self.permits.load(Ordering::Acquire) < self.calls {
                thread::yield_now();
            }
            Outcome::Accepted
        }
    }

    let (mut engine, mut sender, wakes, mut timings) =
        Engine::start_stepped_measured(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let byte = Arc::new(AtomicU64::new(u64::MAX));
    let permits = Arc::new(AtomicU64::new(0));
    // Made after the engine, so it drops first: a failed assert lets the device go.
    let _permits = Permits(Arc::clone(&permits));
    let heard = |value| {
        while byte.load(Ordering::Acquire) != value {
            thread::yield_now();
        }
    };
    let device = Gated {
        byte: byte.clone(),
        permits: permits.clone(),
        calls: 0,
    };
    let output = OutputNumber::try_from(1).unwrap();
    let run = UniverseSet::run(1, 1).check(Universes::ONE).unwrap();
    let rate = Rate::Sixty;
    let first = timings.now() + Duration::from_secs(1);
    wakes.set_time(first);
    sender.attach(output, Box::new(device), run, rate).unwrap();
    let attached = sender.sent();
    wakes.wake_at(first).unwrap();
    heard(0);
    let due = first + rate.period();
    let send = |sender: &mut Sender, value| {
        sender
            .send(Command::SetChannel {
                channel: ChannelNumbers {
                    universe: 1,
                    address: 1,
                },
                value,
            })
            .unwrap();
        sender.sent()
    };

    let admitted = first + Duration::from_millis(3);
    wakes.set_time(admitted);
    let pressed = send(&mut sender, 91);
    assert_eq!(wakes.cut().unwrap(), due);
    let after_cut = due + Duration::from_millis(1);
    wakes.set_time(after_cut);
    let late = send(&mut sender, 17);
    wakes.finish().unwrap();

    // Frame two waits behind the first device call. Its own device
    // handoff, completion and the next tick poll each have a distinct stamp.
    let handed = due + Duration::from_millis(5);
    wakes.set_time(handed);
    permits.store(1, Ordering::Release);
    heard(91);
    wakes.set_time(due + Duration::from_millis(8));
    permits.store(u64::MAX, Ordering::Release);
    let poll = due + rate.period();
    wakes.wake_at(poll).unwrap();
    heard(17); // frame two's result has been returned before this take
    engine.latest();
    wakes.wake_at(poll).unwrap();
    let mut health = HealthSample::new(poll, 0, Status::NotFound);
    assert!(engine.latest().health_sample(output, &mut health));
    let latency = handed - admitted;
    let press = health.press.summary().unwrap();
    assert_eq!(press.count, 2);
    assert_eq!(press.worst, latency);

    let (mut commands, mut due_frames, mut finished) = (vec![], vec![], vec![]);
    while let Some(event) = timings.pop().unwrap() {
        match event {
            Timing::Applied { number, at } => commands.push((number, at)),
            Timing::Due {
                output,
                due,
                applied,
            } => due_frames.push((output, due, applied)),
            Timing::Finished {
                output,
                due,
                at,
                outcome,
            } if due < poll => {
                finished.push((output, due, at, outcome));
            }
            Timing::Finished { .. } => {}
        }
    }
    assert_eq!(
        commands,
        [(attached, first), (pressed, admitted), (late, after_cut)]
    );
    assert_eq!(
        due_frames,
        [
            (output, first, attached),
            (output, due, pressed),
            (output, poll, late)
        ]
    );
    assert_eq!(
        finished,
        [
            (output, first, first, Outcome::Accepted),
            (output, due, handed, Outcome::Accepted),
        ]
    );
}

fn is_word(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_'
}

/// The text of one test: its doc comment, its attributes and its body, with the definitions of the constants of its file that it uses.
/// The doc comment starts after the blank line before the test.
/// The body ends at the first closing brace at the indent of the `fn`. The text is empty if the file has no such test.
fn text_of(source: &str, name: &str) -> String {
    let head = format!("fn {name}(");
    let Some(at) = source
        .match_indices(&head)
        .map(|(at, _)| at)
        .find(|at| !source[..*at].bytes().next_back().is_some_and(is_word))
    else {
        return String::new();
    };
    let line = source[..at].rfind('\n').map_or(0, |newline| newline + 1);
    let indent = &source[line..at][..source[line..at].len() - source[line..at].trim_start().len()];
    let start = source[..at].rfind("\n\n").map_or(0, |blank| blank + 2);
    let end = source[at..]
        .find(&format!("\n{indent}}}\n"))
        .map_or(source.len(), |close| at + close + indent.len() + 3);
    let body = &source[start..end];
    let constants = source.match_indices("const ").filter_map(|(at, _)| {
        let name: String = source[at + "const ".len()..]
            .bytes()
            .take_while(|byte| byte.is_ascii_uppercase() || byte.is_ascii_digit() || *byte == b'_')
            .map(char::from)
            .collect();
        let line = source[..at].rfind('\n').map_or(0, |newline| newline + 1);
        let declaration = source[line..at].trim_start();
        let declares = declaration.is_empty() || declaration.starts_with("pub");
        let uses = name.starts_with(|c: char| c.is_ascii_uppercase())
            && body.match_indices(&name).any(|(at, _)| {
                !body[..at].bytes().next_back().is_some_and(is_word)
                    && !body[at + name.len()..].bytes().next().is_some_and(is_word)
            });
        (declares && uses).then(|| {
            source[line..source[at..]
                .find(';')
                .map_or(source.len(), |end| at + end + 1)]
                .to_string()
        })
    });
    std::iter::once(body.to_string())
        .chain(constants)
        .collect::<Vec<_>>()
        .join("\n")
}

/// The arguments of each assert in `text`: the text between `assert!(` and the first `);`.
fn assert_arguments(text: &str) -> Vec<&str> {
    let mut found = Vec::new();
    let mut from = 0;
    while let Some(at) = text[from..].find("assert") {
        let start = from + at + "assert".len();
        let rest = &text[start..];
        let rest = rest
            .strip_prefix("_eq")
            .or_else(|| rest.strip_prefix("_ne"))
            .unwrap_or(rest);
        let Some(arguments) = rest.strip_prefix("!(") else {
            from = start;
            continue;
        };
        let Some(end) = arguments.find(");") else {
            break;
        };
        found.push(&arguments[..end]);
        from = text.len() - arguments.len() + end + 2;
    }
    found
}

/// The items of a tuple of 2 to 4 items that follows an opening parenthesis: names (`first`) and numbers (`1`).
fn tuple_items(text: &str) -> Option<Vec<&str>> {
    let mut items = Vec::new();
    let mut rest = text;
    loop {
        rest = rest.trim_start();
        let end = if rest.starts_with(|c: char| c.is_ascii_lowercase() || c == '_') {
            rest.bytes().position(|byte| !is_word(byte))
        } else if rest.starts_with(|c: char| c.is_ascii_digit()) {
            rest.bytes()
                .position(|byte| !(byte.is_ascii_digit() || byte == b'_'))
        } else {
            return None;
        };
        let (item, after) = rest.split_at(end.unwrap_or(rest.len()));
        items.push(item);
        rest = after.trim_start();
        if let Some(next) = rest.strip_prefix(',') {
            if items.len() == 4 {
                return None;
            }
            rest = next;
        } else if rest.starts_with(')') {
            return (items.len() >= 2).then_some(items);
        } else {
            return None;
        }
    }
}

/// A command number as a number: a tuple in an assert with a number beside a name, for example `(1, first)`.
fn command_number(text: &str) -> Option<String> {
    assert_arguments(text)
        .into_iter()
        .flat_map(|arguments| {
            arguments
                .match_indices('(')
                .filter_map(|(open, _)| tuple_items(&arguments[open + 1..]))
                .collect::<Vec<_>>()
        })
        .find(|items| {
            items
                .iter()
                .any(|item| item.starts_with(|c: char| c.is_ascii_digit()))
                && items
                    .iter()
                    .any(|item| item.starts_with(|c: char| c.is_ascii_lowercase() || c == '_'))
        })
        .map(|items| format!("({})", items.join(", ")))
}

/// The scorecard test is the successor of the unit test of the same name in the tick.
/// It checks the command numbers that the engine sent, not numbers that a person wrote down.
/// So no tuple in its asserts has a number beside a name.
#[test]
fn the_scorecard_test_takes_the_command_numbers_from_the_commands_that_it_sent() {
    const NAME: &str = "scorecard_stamps_the_admission_and_the_device_handoff";
    let text = text_of(include_str!("health.rs"), NAME);
    assert!(!text.is_empty(), "tests/health.rs has the test {NAME}");
    let attributes = &text[..text.find(&format!("fn {NAME}(")).unwrap_or(0)];
    assert!(
        attributes.lines().any(|line| line.trim() == "#[test]"),
        "tests/health.rs has {NAME} as a test, the successor of the unit test {NAME} of the tick"
    );
    assert_eq!(
        command_number(&text),
        None,
        "{NAME} gives a command number as a number, not from the commands that it sent"
    );
}
