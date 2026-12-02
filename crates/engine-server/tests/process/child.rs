use super::HANG_GUARD;
use std::io::Read;
use std::process::{Child, ExitStatus};
use std::thread;
use std::time::{Duration, Instant};

/// An engine process, killed when the test ends however it ends.
pub(super) struct Running(pub(super) Child);

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// The exit status, once the engine ended.
pub(super) fn exited(Running(engine): &mut Running) -> ExitStatus {
    let until = Instant::now() + HANG_GUARD;
    loop {
        if let Some(status) = engine.try_wait().unwrap() {
            return status;
        }
        assert!(Instant::now() < until, "hang: the engine did not end");
        thread::sleep(Duration::from_millis(50)); // poll
    }
}

pub(super) fn stderr(Running(engine): &mut Running) -> String {
    let mut text = String::new();
    engine
        .stderr
        .as_mut()
        .unwrap()
        .read_to_string(&mut text)
        .unwrap();
    text
}
