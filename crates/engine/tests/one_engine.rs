//! At most one engine runs on the machine at a time (#319): every start, wall or stepped
//! clock, first waits for the machine's one engine slot (`engine-slot`), and the engine
//! holds it until its drop has ended.

use engine::{Device, Engine, Outcome, OutputNumber, Rate, RunNumbers, Sender, Universes};
use std::fs::TryLockError;
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

/// Starts an engine.
type Start = fn() -> (Engine, Sender);

fn wall() -> (Engine, Sender) {
    Engine::start(Universes::ONE).unwrap()
}

fn stepped() -> (Engine, Sender) {
    let (engine, sender, _wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    (engine, sender)
}

fn measured() -> (Engine, Sender) {
    let (engine, sender, _timings) = Engine::start_measured(Universes::ONE).unwrap();
    (engine, sender)
}

/// The machine's engine slot's file (`engine-slot`).
const SLOT: &str = "/tmp/bossylights-engine.slot";

/// Whether this process holds the machine's engine slot: its file is locked and names
/// this process.
#[expect(
    clippy::disallowed_types,
    clippy::disallowed_methods,
    reason = "only the test looks at the slot's file"
)]
fn held_here() -> bool {
    let probe = std::fs::File::open(SLOT).unwrap();
    matches!(probe.try_lock(), Err(TryLockError::WouldBlock))
        && std::fs::read_to_string(SLOT).unwrap() == std::process::id().to_string()
}

/// A device whose drop says it began, then waits until the test lets it go.
#[expect(
    clippy::disallowed_types,
    reason = "only the test device waits to be freed"
)]
struct SlowToFree {
    freeing: mpsc::Sender<()>,
    release: mpsc::Receiver<()>,
}

impl Device for SlowToFree {
    fn take(&mut self, _frame: &[u8]) -> Outcome {
        Outcome::Accepted
    }
}

impl Drop for SlowToFree {
    fn drop(&mut self) {
        let _ = self.freeing.send(());
        let _ = self.release.recv_timeout(Duration::from_secs(10));
    }
}

#[test]
fn a_second_engine_starts_only_once_the_first_is_gone() {
    // (case, first engine, second engine): each holds the one slot while it runs
    let cases: [(&str, Start, Start); 3] = [
        ("wall, then stepped", wall, stepped),
        ("stepped, then measured", stepped, measured),
        ("measured, then wall", measured, wall),
    ];
    for (case, first, second) in cases {
        let first = first();
        assert!(held_here(), "{case}: the first runs without the slot");
        drop(first);
        let _second = second();
        assert!(held_here(), "{case}: the second runs without the slot");
    }
}

#[test]
fn the_slot_is_free_only_once_the_first_engines_drop_has_ended() {
    let (engine, mut sender) = wall();
    let (freeing, began) = mpsc::channel();
    let (release, hold) = mpsc::channel();
    let run = RunNumbers { first: 1, count: 1 }
        .check(Universes::ONE)
        .unwrap();
    let output = OutputNumber::try_from(1).unwrap();
    sender
        .attach(
            output,
            Box::new(SlowToFree {
                freeing,
                release: hold,
            }),
            run,
            Rate::Sixty,
        )
        .unwrap();
    // the engine's drop frees the device: it waits for `release`
    let dropping = thread::spawn(move || drop((sender, engine)));
    began
        .recv_timeout(Duration::from_secs(10))
        .expect("the device was never freed");
    assert!(
        held_here(),
        "the slot was free while the first was still being dropped"
    );
    drop(release);
    dropping.join().unwrap();
    let _second = wall();
}
