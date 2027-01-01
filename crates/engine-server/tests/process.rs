//! The engine process: an orderly stop over the API, and the end after a failed tick.

#[path = "process/child.rs"]
mod child;
mod common;
#[cfg(unix)]
#[path = "process/lock_file.rs"]
mod lock_file;
#[cfg(unix)]
#[path = "process/quit_take.rs"]
mod quit_take;
#[path = "process/stop_send.rs"]
mod stop_send;
mod test_text;
mod test_waits;
#[path = "process/tick_failure.rs"]
mod tick_failure;
#[path = "../../outputs/tests/common/mod.rs"]
mod usb;

use child::{Running, exited, stderr};
use std::io::{BufRead, BufReader};
use std::process::{Command, Stdio};
use usb::pseudo_terminal::start;

fn engine(listen: &str) -> Running {
    engine_with(listen, None)
}

/// An engine on `listen`, given the end-to-end tests' page port when `test_page` is set.
fn engine_with(listen: &str, test_page: Option<&str>) -> Running {
    spawn(engine_command(listen, test_page))
}

fn engine_command(listen: &str, test_page: Option<&str>) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_bossylights-engine"));
    command.env_remove("BOSSYLIGHTS_TEST_PAGE_PORT");
    if let Some(port) = test_page {
        command.env("BOSSYLIGHTS_TEST_PAGE_PORT", port);
    }
    command.args([
        "--listen",
        listen,
        "--os2l",
        "127.0.0.1:0",
        "--network",
        "127.0.0.1",
        "--os2l-name",
        &format!(
            "Bossylights test {} {:?}",
            std::process::id(),
            std::thread::current().id()
        ),
    ]);
    command
}

fn spawn(mut command: Command) -> Running {
    Running::new(start(command.stdout(Stdio::piped()).stderr(Stdio::piped())).unwrap())
}

/// Waits for the "listening on http://<address>, ..." line, so the engine holds its port.
/// The address it listens on.
fn listening(running: &mut Running) -> String {
    let stdout = running.0.stdout.take().unwrap();
    let mut line = String::new();
    BufReader::new(stdout).read_line(&mut line).unwrap();
    line.split_once("listening on http://")
        .and_then(|(_, rest)| rest.split_once(','))
        .map(|(address, _)| address.to_string())
        .unwrap_or_else(|| {
            let _ = running.0.kill();
            panic!("not listening: {line}{}", stderr(running))
        })
}
