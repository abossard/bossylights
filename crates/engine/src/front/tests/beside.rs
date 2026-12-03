//! #572: an output that opens does not refuse the output beside it. The rows of
//! `plans/572.md` that the front decides.

use super::*;
use std::sync::mpsc::{Receiver, SyncSender, sync_channel};

struct Healthy;

impl Device for Healthy {
    fn take(&mut self, _: &[u8]) -> Outcome {
        Outcome::Accepted
    }
}

/// The device calls of one engine: each says it is reached, then waits for the answer
/// of the test (a device, or none).
struct Calls {
    made: Arc<AtomicU32>,
    reached: Receiver<()>,
    answers: SyncSender<bool>,
}

impl Calls {
    fn hook() -> (Open, Self) {
        let made = Arc::new(AtomicU32::new(0));
        let (reach, reached) = sync_channel(64);
        let (answers, answered) = sync_channel::<bool>(64);
        let open: Open = Box::new({
            let made = Arc::clone(&made);
            move |_| {
                made.fetch_add(1, Ordering::Relaxed);
                let _ = reach.send(());
                if answered.recv().unwrap_or(false) {
                    Ok(Box::new(Healthy) as Box<dyn Device>)
                } else {
                    Err(io::Error::other("no device"))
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
        self.answers.send(device).unwrap();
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
const RUNS: OutputKind = engine_core::TEST_STREAM_KIND;

fn replaced(output: u8) -> Command {
    set(output, engine_core::TEST_KIND, 1)
}

/// An engine whose outputs run, its tick held after it took them.
fn running(outputs: &[(u8, OutputKind)]) -> (Engine, Sender, Wakes, Calls) {
    let (open, calls) = Calls::hook();
    let (engine, mut sender, wakes) =
        Engine::start_stepped(Universes::new(2).unwrap(), open).unwrap();
    wakes.hold().unwrap();
    for (output, kind) in outputs {
        calls.answer(true);
        sender.send(set(*output, *kind, 1)).unwrap();
        calls.reached.recv().unwrap();
    }
    wakes.wake().unwrap();
    (engine, sender, wakes, calls)
}

fn admit(sender: &mut Sender, command: Command) -> Opening {
    let Ok(Begun::Opening(opening)) = sender.begin(command, &[]) else {
        panic!("admitted");
    };
    opening
}

/// Publishes. The handoff that comes back completes when the test drops it.
fn commit(sender: &mut Sender, opened: Opened) -> Result<Option<Handoff>, Unsent> {
    match sender.publish_output(opened)? {
        Some(handoff) if handoff.stopped => Err(Unsent::Stopping),
        handoff => Ok(handoff),
    }
}

/// Fills the command queue: only the reserved places stay free.
fn fill(sender: &mut Sender) {
    while sender.send(Command::SetMaster { level: 255 }).is_ok() {}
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
        let (_engine, mut sender, _wakes, _calls) = running(before);
        let opening = admit(&mut sender, replaced(1));
        assert_eq!(
            sender.begin(next, &[]).err(),
            Some(Refusal::Opening),
            "{case}"
        );
        drop(opening);
    }
}

/// Rows S7 to S12, S15 and S19 to S23: two openings, each with its own place.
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
    /// S12
    AFindsItsLaneStopped,
    /// S15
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
        AFindsItsLaneStopped,
        AReopenHoldsTheOpener,
        ACommitsAfterStop,
        ThreeOpenings,
        NewACommitsFirst,
        BCommitsBeforeANew,
        NewADropped,
    ] {
        let mut outputs = vec![(1, RUNS), (2, RUNS)];
        match case {
            BReusesAndCommitsFirst => outputs[1].1 = engine_core::TEST_KIND,
            ThreeOpenings => outputs.push((3, RUNS)),
            NewACommitsFirst | BCommitsBeforeANew | NewADropped => {
                outputs.remove(0);
            }
            HandoffWaits
            | ACommitsFirst
            | Abandoned(_)
            | CannotOpen(_)
            | AFindsItsLaneStopped
            | AReopenHoldsTheOpener
            | ACommitsAfterStop => {}
        }
        let (_engine, mut sender, wakes, calls) = running(&outputs);
        let made = calls.made();
        let mut handoffs = Vec::new();
        let count = |sender: &Sender| sender.commands.reserved;
        match case {
            HandoffWaits => {
                calls.answer(true);
                let a = admit(&mut sender, replaced(1)).open();
                handoffs.push(commit(&mut sender, a).unwrap());
                let b = admit(&mut sender, replaced(2));
                assert_eq!(count(&sender), 1, "{case:?}");
                calls.answer(true);
                handoffs.push(commit(&mut sender, b.open()).unwrap());
            }
            ACommitsFirst => {
                let a = admit(&mut sender, replaced(1));
                let b = admit(&mut sender, replaced(2));
                assert_eq!(count(&sender), 2, "{case:?}");
                fill(&mut sender);
                calls.answer(true);
                handoffs.push(commit(&mut sender, a.open()).unwrap());
                assert_eq!(count(&sender), 1, "{case:?}");
                calls.answer(true);
                handoffs.push(commit(&mut sender, b.open()).unwrap());
            }
            BReusesAndCommitsFirst => {
                let a = admit(&mut sender, replaced(1));
                let b = admit(&mut sender, set(2, engine_core::TEST_KIND, 2));
                assert_eq!(count(&sender), 2, "{case:?}");
                fill(&mut sender);
                handoffs.push(commit(&mut sender, b.open()).unwrap());
                assert_eq!(calls.made(), made, "{case:?}: B reuses its device");
                assert_eq!(count(&sender), 1, "{case:?}");
                calls.answer(true);
                handoffs.push(commit(&mut sender, a.open()).unwrap());
            }
            Abandoned(first) => {
                let mut openings = [
                    Some(admit(&mut sender, replaced(1))),
                    Some(admit(&mut sender, replaced(2))),
                ];
                fill(&mut sender);
                let other = 3 - first;
                drop(openings[usize::from(first - 1)].take());
                edit(&mut sender);
                assert_eq!(count(&sender), 1, "{case:?}");
                assert_eq!(
                    sender.project().output(number(first)),
                    Some(ProjectOutput::Kind {
                        kind: RUNS,
                        universes: RunNumbers { first: 1, count: 1 }
                            .check(sender.universes)
                            .unwrap(),
                    }),
                    "{case:?}: undone"
                );
                calls.answer(true);
                let kept = openings[usize::from(other - 1)].take().unwrap();
                handoffs.push(commit(&mut sender, kept.open()).unwrap());
            }
            CannotOpen(first) => {
                let mut openings = [
                    Some(admit(&mut sender, replaced(1))),
                    Some(admit(&mut sender, replaced(2))),
                ];
                fill(&mut sender);
                let other = 3 - first;
                calls.answer(false);
                let failed = openings[usize::from(first - 1)].take().unwrap();
                assert_eq!(
                    commit(&mut sender, failed.open()).err(),
                    Some(Unsent::Refused(Refusal::CannotOpen {
                        why: OpenFailure::Device { with: None },
                    })),
                    "{case:?}"
                );
                assert_eq!(count(&sender), 1, "{case:?}");
                calls.answer(true);
                let kept = openings[usize::from(other - 1)].take().unwrap();
                handoffs.push(commit(&mut sender, kept.open()).unwrap());
            }
            AFindsItsLaneStopped => {
                let b = admit(&mut sender, replaced(2));
                let lane_a = sender.lanes.first().cloned().flatten().unwrap();
                lane_a.cutover().stop();
                assert_eq!(
                    sender.begin(replaced(1), &[]).err(),
                    Some(Refusal::Opening),
                    "{case:?}"
                );
                assert_eq!(count(&sender), 1, "{case:?}");
                fill(&mut sender);
                calls.answer(true);
                handoffs.push(commit(&mut sender, b.open()).unwrap());
            }
            AReopenHoldsTheOpener => {
                let opener = sender.open.clone();
                let reopen = opener.0.lock().unwrap(); // as the reopen worker
                let b = admit(&mut sender, replaced(2));
                let b = thread::spawn(move || b.open());
                drop(reopen);
                calls.answer(true);
                handoffs.push(commit(&mut sender, b.join().unwrap()).unwrap());
            }
            ACommitsAfterStop => {
                let a = admit(&mut sender, replaced(1));
                let b = admit(&mut sender, replaced(2));
                sender.stop_outputs();
                assert_eq!(
                    commit(&mut sender, a.open()).err(),
                    Some(Unsent::Stopping),
                    "{case:?}"
                );
                assert_eq!(count(&sender), 1, "{case:?}: B keeps its place");
                assert_eq!(
                    commit(&mut sender, b.open()).err(),
                    Some(Unsent::Stopping),
                    "{case:?}"
                );
            }
            ThreeOpenings => {
                let a = admit(&mut sender, replaced(1));
                let a = thread::spawn(move || a.open());
                calls.reached.recv().unwrap(); // A is in its device call
                let b = admit(&mut sender, replaced(2));
                let c = admit(&mut sender, replaced(3));
                assert_eq!(count(&sender), 3, "{case:?}");
                let b = thread::spawn(move || b.open());
                let c = thread::spawn(move || c.open());
                for _ in 0..3 {
                    calls.answer(true);
                }
                for opened in [a, b, c] {
                    handoffs.push(commit(&mut sender, opened.join().unwrap()).unwrap());
                }
            }
            NewACommitsFirst => {
                let a = admit(&mut sender, set(1, RUNS, 1));
                let b = admit(&mut sender, replaced(2));
                assert_eq!(count(&sender), 1, "{case:?}: a new output has no place");
                fill(&mut sender);
                calls.answer(true);
                assert_eq!(
                    commit(&mut sender, a.open()).err(),
                    Some(Unsent::Refused(Refusal::QueueFull)),
                    "{case:?}"
                );
                assert_eq!(count(&sender), 1, "{case:?}");
                calls.answer(true);
                handoffs.push(commit(&mut sender, b.open()).unwrap());
            }
            BCommitsBeforeANew => {
                let a = admit(&mut sender, set(1, RUNS, 1));
                let b = admit(&mut sender, replaced(2));
                fill(&mut sender);
                calls.answer(true);
                handoffs.push(commit(&mut sender, b.open()).unwrap());
                assert_eq!(count(&sender), 0, "{case:?}");
                calls.answer(true);
                assert_eq!(
                    commit(&mut sender, a.open()).err(),
                    Some(Unsent::Refused(Refusal::QueueFull)),
                    "{case:?}"
                );
            }
            NewADropped => {
                let a = admit(&mut sender, set(1, RUNS, 1));
                let b = admit(&mut sender, replaced(2));
                fill(&mut sender);
                drop(a);
                edit(&mut sender);
                assert_eq!(count(&sender), 1, "{case:?}");
                calls.answer(true);
                handoffs.push(commit(&mut sender, b.open()).unwrap());
            }
        }
        assert_eq!(count(&sender), 0, "{case:?}: each place is back");
        wakes.run();
        drop(handoffs);
    }
}

/// Rows S14a and S14b: each replacement of the 16 outputs has a place.
#[test]
fn sixteen_replacements_each_keep_a_place() {
    let outputs: Vec<_> = (1..=16).map(|output| (output, RUNS)).collect();
    // (case, replacements admitted before the queue fills)
    for (case, admitted) in [("S14a", 15), ("S14b", 16)] {
        let (_engine, mut sender, wakes, calls) = running(&outputs);
        let openings: Vec<_> = (1..=admitted)
            .map(|output| admit(&mut sender, replaced(output)))
            .collect();
        fill(&mut sender);
        assert_eq!(sender.commands.reserved, usize::from(admitted), "{case}");
        let mut handoffs = Vec::new();
        if admitted < 16 {
            let project = sender.project();
            assert_eq!(
                sender.begin(replaced(16), &[]).err(),
                Some(Refusal::QueueFull),
                "{case}"
            );
            assert_eq!(sender.project(), project, "{case}");
            assert_eq!(sender.commands.reserved, usize::from(admitted), "{case}");
            drop(openings);
        } else {
            for opening in openings {
                calls.answer(true);
                handoffs.push(commit(&mut sender, opening.open()).unwrap());
            }
            assert_eq!(sender.commands.reserved, 0, "{case}");
        }
        wakes.run();
        drop(handoffs);
    }
}

/// When the outputs stop for a device call: before it, or while it waits at the lock.
#[derive(Clone, Copy, Debug)]
enum Stop {
    Never,
    Before,
    AtTheLock,
}

/// The return budget counts each reserved place: with `admitted` replacements, a remove
/// that sends a device back fits only while the boxes on their way, the one it adds and
/// the reserved places stay within `RETIRED`.
#[test]
fn the_return_budget_counts_each_reserved_place() {
    // (replacements admitted, boxes on their way, the remove is refused)
    let cases = [
        (0, crate::RETIRED, true),
        (0, crate::RETIRED - 1, false),
        (1, crate::RETIRED - 1, true),
        (1, crate::RETIRED - 2, false),
        (2, crate::RETIRED - 2, true),
        (2, crate::RETIRED - 3, false),
    ];
    for (admitted, on_their_way, refused) in cases {
        let (_engine, mut sender, _wakes, _calls) = running(&[(1, RUNS), (2, RUNS), (3, RUNS)]);
        let _openings: Vec<_> = (1..=admitted)
            .map(|output| admit(&mut sender, replaced(output)))
            .collect();
        let freed = sender.shared.freed.load(Ordering::Acquire);
        sender.retired = freed + on_their_way as u64;
        let remove = sender.begin(Command::RemoveOutput { output: number(3) }, &[]);
        assert_eq!(
            remove.err() == Some(Refusal::QueueFull),
            refused,
            "{admitted} admitted, {on_their_way} on their way"
        );
        sender.retired = freed;
    }
}

/// Row S24: a device call opens nothing after the stop, also one that waited at the
/// lock (D4: the life is read after the lock).
#[test]
fn after_stop_the_opener_makes_no_device_call() {
    // (when the outputs stop, the calls, the answer)
    let cases = [
        (Stop::Never, 1, Ok(())),
        (Stop::Before, 0, Err(OpenFailure::Unavailable)),
        (Stop::AtTheLock, 0, Err(OpenFailure::Unavailable)),
    ];
    for (stop, made, answer) in cases {
        let (_engine, sender, _wakes, calls) = running(&[]);
        calls.answer(true);
        if matches!(stop, Stop::Before) {
            sender.stop_outputs();
        }
        let opener = sender.open.clone();
        let held = opener.0.lock().unwrap();
        let (calling, called) = sync_channel(1);
        let call = thread::spawn({
            let (opener, life) = (sender.open.clone(), Arc::clone(&sender.shared.life));
            move || {
                calling.send(()).unwrap();
                opener.device(RUNS, &life).map(drop)
            }
        });
        called.recv().unwrap();
        if matches!(stop, Stop::AtTheLock) {
            sender.stop_outputs();
        }
        drop(held);
        assert_eq!(call.join().unwrap(), answer, "{stop:?}");
        assert_eq!(calls.made(), made, "{stop:?}");
    }
}
