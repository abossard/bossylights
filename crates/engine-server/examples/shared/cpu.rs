//! Which part of the engine used the CPU that the system counted for each thread.

use std::time::Duration;

/// Whether a thread is the engine's: the engine names each thread it starts. An
/// example's own are its `main` and threads with no name.
pub fn engine_thread(name: &str) -> bool {
    !name.is_empty() && name != "main"
}

/// The CPU of the tick, of all output threads, and of the engine.
pub fn cpu_groups(threads: &[(String, Duration)]) -> [Duration; 3] {
    let sum = |keep: fn(&str) -> bool| -> Duration {
        threads
            .iter()
            .filter(|(name, _)| keep(name))
            .map(|(_, cpu)| *cpu)
            .sum()
    };
    [
        sum(|name| name == "tick"),
        sum(|name| name == "output"),
        sum(engine_thread),
    ]
}
