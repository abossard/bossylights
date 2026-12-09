//! At most one engine runs on the machine at a time (#319): every start, wall or stepped
//! clock, first waits for the machine's one engine slot (`engine-slot`), and the engine
//! holds it until its drop has ended.

use engine::{Engine, Sender, Universes};
use std::fs::TryLockError;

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
