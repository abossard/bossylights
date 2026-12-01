//! `engine-slot <program>` holds the machine's engine slot while the program runs.

use std::fs::{File, TryLockError};
use std::io::{BufRead, BufReader};
use std::process::{Command, Stdio};

/// The slot's file.
const SLOT: &str = "/tmp/bossylights-engine.slot";

#[test]
fn the_slot_is_held_while_the_program_runs_and_free_once_it_ended() {
    let mut holding = Command::new(env!("CARGO_BIN_EXE_engine-slot"))
        .args(["sh", "-c", "echo running; cat"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut line = String::new();
    BufReader::new(holding.stdout.take().unwrap())
        .read_line(&mut line)
        .unwrap();
    assert_eq!(line, "running\n");
    let probe = File::open(SLOT).unwrap();
    assert!(
        matches!(probe.try_lock(), Err(TryLockError::WouldBlock)),
        "free while the program ran"
    );
    assert_eq!(
        std::fs::read_to_string(SLOT).unwrap(),
        holding.id().to_string(),
        "held by another process while the program ran"
    );
    drop(holding.stdin.take()); // `cat` ends
    assert!(holding.wait().unwrap().success());
    let _slot = engine_slot::take().unwrap();
}

#[test]
fn the_program_starts_only_once_the_slot_is_free() {
    let held = engine_slot::take().unwrap();
    // the program prints the process the slot's file names: whoever took the slot last
    let waiting = Command::new(env!("CARGO_BIN_EXE_engine-slot"))
        .args(["cat", SLOT])
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let waiter = waiting.id().to_string();
    drop(held);
    let ran = waiting.wait_with_output().unwrap();
    assert!(ran.status.success());
    assert_eq!(
        String::from_utf8(ran.stdout).unwrap(),
        waiter,
        "the program ran while this test held the slot"
    );
}

#[test]
fn the_exit_code_is_the_programs_or_says_what_went_wrong() {
    // (arguments, exit code)
    let cases: [(&[&str], i32); 4] = [
        (&["sh", "-c", "exit 0"], 0),
        (&["sh", "-c", "exit 3"], 3),
        (&["no-such-program-of-319"], 1),
        (&[], 2),
    ];
    for (args, code) in cases {
        let status = Command::new(env!("CARGO_BIN_EXE_engine-slot"))
            .args(args)
            .stderr(Stdio::null())
            .status()
            .unwrap();
        assert_eq!(status.code(), Some(code), "{args:?}");
    }
}
