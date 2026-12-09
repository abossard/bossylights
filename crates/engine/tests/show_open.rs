//! From the unit tests of the front: the open and the check of a show file, through the
//! engine. Expected values from docs/engine.md (the show file), output-cutover.md (T4,
//! T13, T14) and the rows of plan #507 each test names.

mod mock;

use engine::*;
use engine_core::TEST_STREAM_KIND;
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};

/// A device that counts its drops.
struct Counted(Arc<AtomicU32>);

impl Device for Counted {
    fn take(&mut self, _frame: &[u8]) -> Outcome {
        Outcome::Accepted
    }
}

impl Drop for Counted {
    fn drop(&mut self) {
        self.0.fetch_add(1, Ordering::Release);
    }
}

fn counted(drops: &Arc<AtomicU32>) -> Open {
    let drops = Arc::clone(drops);
    Box::new(move |_| Ok(Box::new(Counted(Arc::clone(&drops)))))
}

fn set(output: u8, kind: OutputKind) -> Command {
    Command::SetOutput {
        output: OutputNumber::try_from(output).unwrap(),
        kind,
        universes: RunNumbers { first: 1, count: 1 },
        rate: Some(Rate::Thirty),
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

/// The open of a show that ends early attaches no output (plan #507, rows O12 and O14,
/// P3): nothing is queued, the project has no output, each opened device is freed.
#[test]
fn a_show_open_that_ends_early_attaches_no_output() {
    #[derive(Clone, Copy, Debug)]
    enum End {
        /// O12: the tick failed after the devices opened.
        TickFailed,
        /// The outputs stopped after the devices opened.
        Stopped,
        /// P3: the queue is full.
        NoRoom,
        /// O14: the tick failed after output 1 began, so output 2 does not begin.
        AtABegin,
    }
    let refused = |reason| Err(Unsent::Refused(reason));
    // (case, the answer of the open, devices opened)
    let cases = [
        (End::TickFailed, refused(Refusal::TickFailed), 2),
        (End::Stopped, Err(Unsent::Stopping), 2),
        (End::NoRoom, refused(Refusal::QueueFull), 2),
        (End::AtABegin, refused(Refusal::TickFailed), 0),
    ];
    for (end, answer, devices) in cases {
        let drops = Arc::new(AtomicU32::new(0));
        let (engine, mut sender, wakes) =
            Engine::start_stepped(Universes::new(2).unwrap(), counted(&drops)).unwrap();
        wakes.hold().unwrap();
        let status = engine.tick_status();
        let fail = || {
            wakes.fail_tick();
            mock::wait_until("the tick never failed", || status.failed());
        };
        if let End::NoRoom = end {
            fill(&mut sender);
        }
        let before = sender.project();
        let mut openings = Vec::new();
        for output in 1..=2 {
            if let (End::AtABegin, 2) = (end, output) {
                fail();
            }
            match sender.begin(set(output, TEST_STREAM_KIND), &[]) {
                Ok(Begun::Opening(opening)) => openings.push(opening),
                Ok(_) => panic!("{end:?}: a new output opens"),
                Err(reason) => assert_eq!(reason, Refusal::TickFailed, "{end:?}"),
            }
        }
        let sent = sender.sent();
        let opened: Vec<Opened> = openings.into_iter().map(Opening::open).collect();
        match end {
            End::TickFailed => fail(),
            End::Stopped => sender.stop_outputs(),
            End::NoRoom | End::AtABegin => {}
        }
        let answered = if let End::AtABegin = end {
            // the show ends at the begin: the opening begun before is dropped (T4), and
            // the front takes it back at its next begin, which the failed tick refuses
            drop(opened);
            assert_eq!(
                sender.begin(set(1, TEST_STREAM_KIND), &[]).map(drop),
                Err(Refusal::TickFailed),
                "{end:?}"
            );
            refused(Refusal::TickFailed)
        } else {
            sender.open(opened, Patch::clone(&sender.patch()), Looks::new())
        };
        assert_eq!(answered, answer, "{end:?}");
        assert_eq!(sender.sent(), sent, "{end:?}: nothing queued");
        assert_eq!(sender.project(), before, "{end:?}: no output left opening");
        mock::wait_until(&format!("{end:?}: a device was never freed"), || {
            drops.load(Ordering::Acquire) >= devices
        });
    }
}

/// Row B3 of plan #507: a show whose patch and looks leave the outputs no room refuses
/// `SetOutput`, as it refuses a look.
#[test]
fn an_output_that_the_show_file_has_no_room_for_is_refused() {
    let (_engine, mut sender) = Engine::start(Universes::ONE).unwrap();
    sender.keep_show_in(rig::Limit {
        most: 0,
        fits: |_, _| false,
        encode: |_, _, _| None,
    });
    assert_eq!(
        sender.send(set(1, TEST_STREAM_KIND)),
        Err(Unsent::Refused(Refusal::ShowFileFull { most: 0 }))
    );
}

/// A show can be checked at startup, but not over work the desk must keep.
#[test]
fn a_show_check_never_accepts_a_desk_with_mixer_edits() {
    let (_engine, mut sender) = Engine::start(Universes::ONE).unwrap();
    let patch = sender.patch();
    assert_eq!(sender.check_show(&[], &patch), Ok(()), "a fresh desk");
    sender
        .send(Command::SetMixRules {
            rules: MixRules {
                other_end: OtherEnd::Stay,
                ..MixRules::default()
            },
        })
        .unwrap();
    assert_eq!(
        sender.check_show(&[], &patch),
        Err(Refusal::Stale),
        "the mix rules changed"
    );
}

/// The saved view has the open output, and has it no more once it is removed.
#[test]
fn the_saved_output_is_gone_after_removal() {
    let drops = Arc::new(AtomicU32::new(0));
    let (_engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, counted(&drops)).unwrap();
    wakes.hold().unwrap();
    let output = OutputNumber::try_from(1).unwrap();
    let run = RunNumbers { first: 1, count: 1 }
        .check(Universes::ONE)
        .unwrap();
    sender.send(set(1, TEST_STREAM_KIND)).unwrap();
    let kept = |sender: &Sender| {
        sender
            .project_for_snapshot()
            .kept_outputs()
            .collect::<Vec<_>>()
    };
    assert_eq!(
        kept(&sender),
        [(output, TEST_STREAM_KIND, run, Rate::Thirty)]
    );
    sender.send(Command::RemoveOutput { output }).unwrap();
    assert_eq!(kept(&sender), [], "removed");
}

/// output-cutover.md, T14: an open that ends with a reserved place gives it back, also
/// when Stop won the race.
#[test]
fn a_show_open_returns_the_slot_of_a_replacement_after_stop() {
    let drops = Arc::new(AtomicU32::new(0));
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, counted(&drops)).unwrap();
    wakes.hold().unwrap();
    sender.send(set(1, TEST_STREAM_KIND)).unwrap();
    wakes.wake().unwrap();
    let Ok(Begun::Opening(opening)) = sender.begin(set(1, engine_core::TEST_KIND), &[]) else {
        panic!("a different output opens");
    };
    assert_eq!(fill(&mut sender), QUEUE - 1, "one place reserved");
    let opened = opening.open();
    sender.stop_outputs();
    assert_eq!(
        sender.open(vec![opened], Patch::clone(&sender.patch()), Looks::new()),
        Err(Unsent::Stopping)
    );
    engine.latest();
    wakes.wake().unwrap();
    assert_eq!(
        engine.latest().applied(),
        sender.sent(),
        "the wake took the queue"
    );
    assert_eq!(fill(&mut sender), QUEUE, "the reserved place is free again");
}
