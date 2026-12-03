use super::HANG_GUARD;
use std::io::Read;
use std::process::{Child, ExitStatus};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

/// An engine process, killed when the test ends however it ends. A thread reads its
/// stderr all the time: an engine that waits for the machine's engine slot writes a line
/// each minute, and a full pipe would stop it there (#584).
pub(super) struct Running(pub(super) Child, Option<JoinHandle<String>>);

impl Running {
    pub(super) fn new(mut child: Child) -> Self {
        let read = child.stderr.take().map(|mut stderr| {
            thread::spawn(move || {
                let mut text = String::new();
                let _ = stderr.read_to_string(&mut text);
                text
            })
        });
        Self(child, read)
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// The exit status, once the engine ended.
pub(super) fn exited(Running(engine, _): &mut Running) -> ExitStatus {
    let until = Instant::now() + HANG_GUARD;
    loop {
        if let Some(status) = engine.try_wait().unwrap() {
            return status;
        }
        assert!(Instant::now() < until, "hang: the engine did not end");
        thread::sleep(Duration::from_millis(50)); // poll
    }
}

/// All the engine wrote to stderr, once it ended.
pub(super) fn stderr(Running(_, read): &mut Running) -> String {
    read.take()
        .map(|read| read.join().unwrap())
        .unwrap_or_default()
}
