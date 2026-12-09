use rt_thread::{BestEffort, Priority, spawn};

/// Expected answers: the table in the crate docs. macOS and Linux grant real-time
/// priority or refuse it with a code; other systems have no policy to ask for.
#[test]
fn the_thread_runs_with_the_priority_spawn_reports() {
    let _slot = engine_slot::take().unwrap();
    let (thread, priority) = spawn("rt-test", |priority| priority).unwrap();
    assert_eq!(thread.join().ok(), Some(priority), "the thread ran with it");
    let asks = cfg!(any(target_os = "macos", target_os = "linux"));
    let expected = match priority {
        Priority::RealTime
        | Priority::BestEffort {
            reason: BestEffort::Refused { .. },
        } => asks,
        Priority::BestEffort {
            reason: BestEffort::NotSupported,
        } => !asks,
    };
    assert!(expected, "{priority:?}");
}
