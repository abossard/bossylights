//! From the unit tests of the front, #572: an output that opens does not refuse the
//! output beside it. The rows of plan #572 that the front decides, through the engine.
//! Expected values from those rows and output-cutover.md (T4, T8, T13, T14).

#![expect(
    clippy::disallowed_types,
    reason = "the device calls rendezvous with the test"
)]

use engine::*;
use engine_core::health::HealthSample;
use engine_core::{Pixels, TEST_KIND, TEST_STREAM_KIND};
use std::io;
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{Receiver, SyncSender, sync_channel};
use std::thread;
use std::time::{Duration, Instant};

struct Healthy;

impl Device for Healthy {
    fn take(&mut self, _: &[u8]) -> Outcome {
        Outcome::Accepted
    }
}

/// Fails every frame: its lane is lost.
struct Failing;

impl Device for Failing {
    fn take(&mut self, _: &[u8]) -> Outcome {
        Outcome::Failed
    }
}

/// What the test answers a device call.
#[derive(Clone, Copy, Debug)]
enum Answer {
    Healthy,
    Failing,
    None,
}

/// The device calls of one engine: each says it is reached, then waits for the answer
/// of the test.
struct Calls {
    made: Arc<AtomicU32>,
    reached: Receiver<()>,
    answers: SyncSender<Answer>,
}

impl Calls {
    fn hook() -> (Open, Self) {
        let made = Arc::new(AtomicU32::new(0));
        let (reach, reached) = sync_channel(64);
        let (answers, answered) = sync_channel(64);
        let open: Open = Box::new({
            let made = Arc::clone(&made);
            move |_| {
                made.fetch_add(1, Ordering::Relaxed);
                let _ = reach.send(());
                match answered.recv().unwrap_or(Answer::None) {
                    Answer::Healthy => Ok(Box::new(Healthy) as Box<dyn Device>),
                    Answer::Failing => Ok(Box::new(Failing)),
                    Answer::None => Err(io::Error::other("no device")),
                }
            }
        });
        (
            open,
            Self {
                made,
                reached,
                answers,
            },
        )
    }

    fn answer(&self, device: bool) {
        let answer = if device {
            Answer::Healthy
        } else {
            Answer::None
        };
        self.answers.send(answer).unwrap();
    }

    fn made(&self) -> u32 {
        self.made.load(Ordering::Relaxed)
    }
}

fn number(output: u8) -> OutputNumber {
    OutputNumber::try_from(output).unwrap()
}

fn set(output: u8, kind: OutputKind, first: u16) -> Command {
    Command::SetOutput {
        output: number(output),
        kind,
        universes: RunNumbers { first, count: 1 },
        rate: None,
    }
}

/// What each output runs before the test. A replacement is another kind.
const RUNS: OutputKind = TEST_STREAM_KIND;

fn replaced(output: u8) -> Command {
    set(output, TEST_KIND, 1)
}

/// An engine whose outputs run, its tick held after it took them. `sent` is what the
/// sender queued when the wake took the queue.
struct Desk {
    engine: Engine,
    sender: Sender,
    wakes: Wakes,
    calls: Calls,
    sent: u64,
}

impl Desk {
    fn running(outputs: &[(u8, OutputKind, Answer)]) -> Self {
        let (open, calls) = Calls::hook();
        let (engine, mut sender, wakes) =
            Engine::start_stepped(Universes::new(2).unwrap(), open).unwrap();
        wakes.hold().unwrap();
        for &(output, kind, answer) in outputs {
            calls.answers.send(answer).unwrap();
            sender.send(set(output, kind, 1)).unwrap();
            calls.reached.recv().unwrap();
        }
        let mut desk = Self {
            engine,
            sender,
            wakes,
            calls,
            sent: 0,
        };
        desk.wake();
        desk
    }

    fn healthy(outputs: &[(u8, OutputKind)]) -> Self {
        let outputs: Vec<_> = outputs
            .iter()
            .map(|&(output, kind)| (output, kind, Answer::Healthy))
            .collect();
        Self::running(&outputs)
    }

    /// One wake: it takes the queue.
    fn wake(&mut self) {
        self.engine.latest();
        self.wakes.wake().unwrap();
        assert_eq!(self.engine.latest().applied(), self.sender.sent());
        self.sent = self.sender.sent();
    }

    /// Fills the queue. The places the queue keeps for the openings: of [`QUEUE`], those
    /// neither queued since the last wake nor free.
    fn kept(&mut self) -> usize {
        let queued = usize::try_from(self.sender.sent() - self.sent).unwrap();
        QUEUE - queued - fill(&mut self.sender)
    }
}

/// Sends `SetMaster` until the queue refuses it: the free places of the queue.
fn fill(sender: &mut Sender) -> usize {
    let started = sender.sent();
    let master = Command::SetMaster { level: 255 };
    let refused = loop {
        assert!(
            sender.sent() - started <= QUEUE as u64,
            "the queue never fills"
        ); // guard
        if let Err(refused) = sender.send(master) {
            break refused;
        }
    };
    assert_eq!(refused, Unsent::Refused(Refusal::QueueFull));
    usize::try_from(sender.sent() - started).unwrap()
}

fn admit(sender: &mut Sender, command: Command) -> Opening {
    let Ok(Begun::Opening(opening)) = sender.begin(command, &[]) else {
        panic!("{command:?} is not admitted");
    };
    opening
}

/// Publishes. The handoff that comes back completes when the test drops it.
fn commit(sender: &mut Sender, opened: Opened) -> Result<Option<Handoff>, Unsent> {
    sender.publish_output(opened).map_err(Unsent::Refused)
}

/// An edit that changes nothing: the front takes back the dropped openings first.
fn edit(sender: &mut Sender) {
    assert!(sender.begin(set(9, RUNS, 3), &[]).is_err());
}

/// Rows S5a to S5d: the same output is refused, as before #572.
#[test]
fn the_same_output_is_refused_at_once_while_it_opens() {
    // (case, A replaces an output, the next command for A)
    let cases = [
        ("S5a", false, set(1, RUNS, 1)),
        ("S5b", false, Command::RemoveOutput { output: number(1) }),
        ("S5c", true, set(1, RUNS, 1)),
        ("S5d", true, Command::RemoveOutput { output: number(1) }),
    ];
    for (case, replaces, next) in cases {
        let before: &[(u8, OutputKind)] = if replaces { &[(1, RUNS)] } else { &[] };
        let mut desk = Desk::healthy(before);
        let opening = admit(&mut desk.sender, replaced(1));
        assert_eq!(
            desk.sender.begin(next, &[]).err(),
            Some(Refusal::Opening),
            "{case}"
        );
        drop(opening);
    }
}

/// Rows S7 to S11, S15 and S19 to S23: two openings, each with its own place.
#[derive(Clone, Copy, Debug)]
enum Beside {
    /// S7
    HandoffWaits,
    /// S8
    ACommitsFirst,
    /// S9
    BReusesAndCommitsFirst,
    /// S10, A or B dropped first
    Abandoned(u8),
    /// S11, the device of A or of B does not open
    CannotOpen(u8),
    /// S15: the recovery worker of A is in its device call
    AReopenHoldsTheOpener,
    /// S19
    ACommitsAfterStop,
    /// S20
    ThreeOpenings,
    /// S21
    NewACommitsFirst,
    /// S22
    BCommitsBeforeANew,
    /// S23
    NewADropped,
}

#[test]
#[expect(clippy::too_many_lines, reason = "one table")]
fn an_opening_beside_another_keeps_its_own_place() {
    use Beside::*;
    for case in [
        HandoffWaits,
        ACommitsFirst,
        BReusesAndCommitsFirst,
        Abandoned(1),
        Abandoned(2),
        CannotOpen(1),
        CannotOpen(2),
        AReopenHoldsTheOpener,
        ACommitsAfterStop,
        ThreeOpenings,
        NewACommitsFirst,
        BCommitsBeforeANew,
        NewADropped,
    ] {
        let mut outputs = vec![(1, RUNS, Answer::Healthy), (2, RUNS, Answer::Healthy)];
        match case {
            BReusesAndCommitsFirst => outputs[1].1 = TEST_KIND,
            AReopenHoldsTheOpener => outputs[0].2 = Answer::Failing,
            ThreeOpenings => outputs.push((3, RUNS, Answer::Healthy)),
            NewACommitsFirst | BCommitsBeforeANew | NewADropped => {
                outputs.remove(0);
            }
            HandoffWaits | ACommitsFirst | Abandoned(_) | CannotOpen(_) | ACommitsAfterStop => {}
        }
        let mut desk = Desk::running(&outputs);
        let made = desk.calls.made();
        let mut handoffs = Vec::new();
        match case {
            HandoffWaits => {
                desk.calls.answer(true);
                let a = admit(&mut desk.sender, replaced(1)).open();
                handoffs.push(commit(&mut desk.sender, a).unwrap());
                let b = admit(&mut desk.sender, replaced(2));
                assert_eq!(desk.kept(), 1, "{case:?}");
                desk.calls.answer(true);
                handoffs.push(commit(&mut desk.sender, b.open()).unwrap());
            }
            ACommitsFirst => {
                let a = admit(&mut desk.sender, replaced(1));
                let b = admit(&mut desk.sender, replaced(2));
                assert_eq!(desk.kept(), 2, "{case:?}");
                desk.calls.answer(true);
                handoffs.push(commit(&mut desk.sender, a.open()).unwrap());
                assert_eq!(desk.kept(), 1, "{case:?}");
                desk.calls.answer(true);
                handoffs.push(commit(&mut desk.sender, b.open()).unwrap());
            }
            BReusesAndCommitsFirst => {
                let a = admit(&mut desk.sender, replaced(1));
                let b = admit(&mut desk.sender, set(2, TEST_KIND, 2));
                assert_eq!(desk.kept(), 2, "{case:?}");
                handoffs.push(commit(&mut desk.sender, b.open()).unwrap());
                assert_eq!(desk.calls.made(), made, "{case:?}: B reuses its device");
                assert_eq!(desk.kept(), 1, "{case:?}");
                desk.calls.answer(true);
                handoffs.push(commit(&mut desk.sender, a.open()).unwrap());
            }
            Abandoned(first) => {
                let mut openings = [
                    Some(admit(&mut desk.sender, replaced(1))),
                    Some(admit(&mut desk.sender, replaced(2))),
                ];
                fill(&mut desk.sender);
                let other = 3 - first;
                drop(openings[usize::from(first - 1)].take());
                edit(&mut desk.sender);
                assert_eq!(desk.kept(), 1, "{case:?}");
                assert_eq!(
                    desk.sender.project().output(number(first)),
                    Some(ProjectOutput::Kind {
                        kind: RUNS,
                        universes: RunNumbers { first: 1, count: 1 }
                            .check(desk.engine.universes())
                            .unwrap(),
                    }),
                    "{case:?}: undone"
                );
                desk.calls.answer(true);
                let kept = openings[usize::from(other - 1)].take().unwrap();
                handoffs.push(commit(&mut desk.sender, kept.open()).unwrap());
            }
            CannotOpen(first) => {
                let mut openings = [
                    Some(admit(&mut desk.sender, replaced(1))),
                    Some(admit(&mut desk.sender, replaced(2))),
                ];
                fill(&mut desk.sender);
                let other = 3 - first;
                desk.calls.answer(false);
                let failed = openings[usize::from(first - 1)].take().unwrap();
                assert_eq!(
                    commit(&mut desk.sender, failed.open()).err(),
                    Some(Unsent::Refused(Refusal::CannotOpen {
                        why: OpenFailure::Device { with: None },
                    })),
                    "{case:?}"
                );
                assert_eq!(desk.kept(), 1, "{case:?}");
                desk.calls.answer(true);
                let kept = openings[usize::from(other - 1)].take().unwrap();
                handoffs.push(commit(&mut desk.sender, kept.open()).unwrap());
            }
            AReopenHoldsTheOpener => {
                // A refused restart on a longer run keeps A's lost lane and watches it:
                // the recovery worker opens a device for it.
                let mut sample = HealthSample::new(Duration::ZERO, 0, Status::NotFound);
                let started = Instant::now();
                loop {
                    desk.wake();
                    let health = desk.engine.latest().health_sample(number(1), &mut sample);
                    if health && sample.failed > 0 {
                        break;
                    }
                    assert!(
                        started.elapsed() < Duration::from_secs(10),
                        "{case:?}: A never failed"
                    ); // guard
                }
                let longer = Command::SetOutput {
                    output: number(1),
                    kind: RUNS,
                    universes: RunNumbers { first: 1, count: 2 },
                    rate: None,
                };
                let restart = admit(&mut desk.sender, longer);
                desk.calls.answer(false);
                assert_eq!(
                    commit(&mut desk.sender, restart.open()).err(),
                    Some(Unsent::Refused(Refusal::CannotOpen {
                        why: OpenFailure::Device { with: None },
                    })),
                    "{case:?}: the restart is refused"
                );
                desk.calls.reached.recv().unwrap(); // the restart's device call
                while desk.calls.reached.try_recv().is_err() {
                    assert!(
                        started.elapsed() < Duration::from_secs(10),
                        "{case:?}: the recovery worker never opened"
                    ); // guard
                    desk.wake();
                }
                let b = admit(&mut desk.sender, replaced(2));
                let b = thread::spawn(move || b.open());
                desk.calls.answer(true); // the recovery worker's device
                desk.calls.answer(true); // B's
                handoffs.push(commit(&mut desk.sender, b.join().unwrap()).unwrap());
            }
            ACommitsAfterStop => {
                let a = admit(&mut desk.sender, replaced(1));
                let b = admit(&mut desk.sender, replaced(2));
                desk.sender.stop_outputs();
                assert_eq!(
                    desk.sender.finish(a.open()),
                    Err(Unsent::Stopping),
                    "{case:?}"
                );
                assert_eq!(desk.kept(), 1, "{case:?}: B keeps its place");
                assert_eq!(
                    desk.sender.finish(b.open()),
                    Err(Unsent::Stopping),
                    "{case:?}"
                );
            }
            ThreeOpenings => {
                let a = admit(&mut desk.sender, replaced(1));
                let a = thread::spawn(move || a.open());
                desk.calls.reached.recv().unwrap(); // A is in its device call
                let b = admit(&mut desk.sender, replaced(2));
                let c = admit(&mut desk.sender, replaced(3));
                assert_eq!(desk.kept(), 3, "{case:?}");
                let b = thread::spawn(move || b.open());
                let c = thread::spawn(move || c.open());
                for _ in 0..3 {
                    desk.calls.answer(true);
                }
                for opened in [a, b, c] {
                    let opened = opened.join().unwrap();
                    handoffs.push(commit(&mut desk.sender, opened).unwrap());
                }
            }
            NewACommitsFirst => {
                let a = admit(&mut desk.sender, set(1, RUNS, 1));
                let b = admit(&mut desk.sender, replaced(2));
                assert_eq!(desk.kept(), 1, "{case:?}: a new output has no place");
                desk.calls.answer(true);
                assert_eq!(
                    commit(&mut desk.sender, a.open()).err(),
                    Some(Unsent::Refused(Refusal::QueueFull)),
                    "{case:?}"
                );
                assert_eq!(desk.kept(), 1, "{case:?}");
                desk.calls.answer(true);
                handoffs.push(commit(&mut desk.sender, b.open()).unwrap());
            }
            BCommitsBeforeANew => {
                let a = admit(&mut desk.sender, set(1, RUNS, 1));
                let b = admit(&mut desk.sender, replaced(2));
                fill(&mut desk.sender);
                desk.calls.answer(true);
                handoffs.push(commit(&mut desk.sender, b.open()).unwrap());
                assert_eq!(desk.kept(), 0, "{case:?}");
                desk.calls.answer(true);
                assert_eq!(
                    commit(&mut desk.sender, a.open()).err(),
                    Some(Unsent::Refused(Refusal::QueueFull)),
                    "{case:?}"
                );
            }
            NewADropped => {
                let a = admit(&mut desk.sender, set(1, RUNS, 1));
                let b = admit(&mut desk.sender, replaced(2));
                fill(&mut desk.sender);
                drop(a);
                edit(&mut desk.sender);
                assert_eq!(desk.kept(), 1, "{case:?}");
                desk.calls.answer(true);
                handoffs.push(commit(&mut desk.sender, b.open()).unwrap());
            }
        }
        assert_eq!(desk.kept(), 0, "{case:?}: each place is back");
        desk.wakes.run();
        drop(handoffs);
    }
}

/// Rows S14a and S14b: each replacement of the 16 outputs has a place.
#[test]
fn sixteen_replacements_each_keep_a_place() {
    let outputs: Vec<_> = (1..=16).map(|output| (output, RUNS)).collect();
    // (case, replacements admitted before the queue fills)
    for (case, admitted) in [("S14a", 15), ("S14b", 16)] {
        let mut desk = Desk::healthy(&outputs);
        let openings: Vec<_> = (1..=admitted)
            .map(|output| admit(&mut desk.sender, replaced(output)))
            .collect();
        assert_eq!(desk.kept(), usize::from(admitted), "{case}");
        let mut handoffs = Vec::new();
        if admitted < 16 {
            let project = desk.sender.project();
            assert_eq!(
                desk.sender.begin(replaced(16), &[]).err(),
                Some(Refusal::QueueFull),
                "{case}"
            );
            assert_eq!(desk.sender.project(), project, "{case}");
            assert_eq!(desk.kept(), usize::from(admitted), "{case}");
            drop(openings);
        } else {
            for opening in openings {
                desk.calls.answer(true);
                handoffs.push(commit(&mut desk.sender, opening.open()).unwrap());
            }
            assert_eq!(desk.kept(), 0, "{case}");
        }
        desk.wakes.run();
        drop(handoffs);
    }
}

/// What a step of [`the_return_budget_counts_each_reserved_place`] sends, after a wake
/// took the queue.
#[derive(Clone, Copy, Debug)]
enum Budget {
    /// Starts the playing look again: its old plan goes back, and is never freed.
    Restart,
    /// Removes output 3: its device goes back.
    Remove,
    /// Drops the opening of this output, and an edit takes its place back.
    Abandon(u8),
}

/// The return budget counts each reserved place: with replacements admitted, a remove
/// that sends a device back fits only while the boxes on their way, the one it adds and
/// the reserved places stay within the budget. Reclamation stalled, restarts fill the
/// budget first: each place given back is room for one more box.
#[test]
fn the_return_budget_counts_each_reserved_place() {
    use Budget::{Abandon, Remove, Restart};
    let mut desk = Desk::healthy(&[(1, RUNS), (2, RUNS), (3, RUNS)]);
    let name = Text::new("s").unwrap();
    for command in [
        Command::PatchStrip {
            name,
            pixels: Pixels::try_from(1).unwrap(),
            color: Color::Rgb,
            at: ChannelNumbers {
                universe: 1,
                address: 1,
            },
        },
        Command::PutStep {
            look: 1,
            name,
            step: engine_core::Step {
                target: Target::Light { light: 1 },
                values: Light {
                    colour: Some(Rgb {
                        red: u16::MAX,
                        ..Rgb::BLACK
                    }),
                    ..Light::DARK
                },
            }
            .into(),
        },
    ] {
        desk.sender.send(command).unwrap();
    }
    let restart = Command::StartLook {
        look: 1,
        rank: Rank::Manual,
        when: When::Now,
        usage: Use::default(),
    };
    desk.sender.send(restart).unwrap();
    desk.wake();
    let mut openings = [1, 2].map(|output| Some(admit(&mut desk.sender, replaced(output))));
    desk.engine.stall_reclamation(true);
    let mut restarts = 0;
    loop {
        assert!(restarts < 10_000, "the budget never filled"); // guard
        desk.wake();
        if desk.sender.send(restart).is_err() {
            break;
        }
        restarts += 1;
    }
    assert!(restarts > 0, "no restart fitted");
    // (step, sent, refused)
    let steps = [
        ("2 places kept, at the budget", Remove, true),
        ("", Abandon(2), false),
        ("one place back: one more box", Restart, false),
        ("1 place kept, at the budget", Restart, true),
        ("1 place kept, at the budget", Remove, true),
        ("", Abandon(1), false),
        ("no place kept, one box less than the budget", Remove, false),
    ];
    for (step, sent, refused) in steps {
        desk.wake();
        let answer = match sent {
            Restart => desk.sender.send(restart),
            Remove => desk
                .sender
                .send(Command::RemoveOutput { output: number(3) }),
            Abandon(output) => {
                openings[usize::from(output - 1)] = None;
                edit(&mut desk.sender);
                Ok(())
            }
        };
        let want = if refused {
            Err(Unsent::Refused(Refusal::QueueFull))
        } else {
            Ok(())
        };
        assert_eq!(answer, want, "{step} {sent:?}");
    }
    desk.engine.stall_reclamation(false);
}

/// When the outputs stop for a device call: before it, or while it waits at the lock.
#[derive(Clone, Copy, Debug)]
enum Stop {
    Never,
    Before,
    AtTheLock,
}

/// Row S24: a device call opens nothing after the stop, also one that waited at the
/// lock behind the device call of another output (output-cutover.md, T13: it answers
/// `Stopping`).
#[test]
fn after_stop_the_opener_makes_no_device_call() {
    // (when the outputs stop, the calls, the answer of output 1)
    let cases = [
        (Stop::Never, 1, Ok(())),
        (Stop::Before, 0, Err(Unsent::Stopping)),
        (Stop::AtTheLock, 1, Err(Unsent::Stopping)),
    ];
    for (stop, made, answer) in cases {
        let mut desk = Desk::healthy(&[]);
        if matches!(stop, Stop::Before) {
            desk.sender.stop_outputs();
        }
        // Output 2 is in its device call: it holds the lock.
        let other = matches!(stop, Stop::AtTheLock).then(|| {
            let other = admit(&mut desk.sender, set(2, RUNS, 1));
            let other = thread::spawn(move || other.open());
            desk.calls.reached.recv().unwrap();
            other
        });
        let opening = admit(&mut desk.sender, set(1, RUNS, 1));
        let (calling, called) = sync_channel(1);
        let call = thread::spawn(move || {
            calling.send(()).unwrap();
            opening.open()
        });
        called.recv().unwrap();
        if let Some(other) = other {
            desk.sender.stop_outputs();
            desk.calls.answer(true);
            drop(other.join().unwrap());
        } else {
            desk.calls.answer(true);
        }
        let opened = call.join().unwrap();
        assert_eq!(desk.sender.finish(opened), answer, "{stop:?}");
        assert_eq!(desk.calls.made(), made, "{stop:?}");
    }
}
