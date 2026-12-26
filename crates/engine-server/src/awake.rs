//! Keeps the Mac awake while the show has an output (KEEP-AWAKE). Actions.
//!
//! `caffeinate -i` stops only the sleep of an idle Mac, so the display can still go dark. Its
//! `-w` ends it also when the engine is killed.

use crate::Api;
use std::future::pending;
use std::io;
use std::process::{ExitStatus, Stdio};
use std::sync::Arc;
use tokio::process::{Child, Command};

const CAFFEINATE: &str = "/usr/bin/caffeinate";

/// With `on`, runs one caffeinate while the show has an output, until the server ends. An output
/// counts while the show has it, also when its device is lost: the device must find a Mac that
/// is awake.
pub(crate) async fn run(api: Arc<Api>, on: bool) {
    if on && let Err(error) = keep(&api).await {
        eprintln!("bossylights-engine: the Mac can go to sleep: {CAFFEINATE}: {error}");
    }
}

/// A caffeinate that a signal ended starts again. One that ends with a code, or does not start,
/// is the last try.
async fn keep(api: &Api) -> io::Result<()> {
    let mut pictures = api.pictures.clone();
    let mut life = api.life.subscribe();
    let mut caffeinate: Option<Child> = None;
    loop {
        let output = (pictures.borrow_and_update().project.outputs().iter()).any(Option::is_some);
        match &mut caffeinate {
            None if output => caffeinate = Some(start()?),
            Some(child) if !output => {
                child.kill().await?;
                caffeinate = None;
            }
            _ => {}
        }
        tokio::select! {
            biased;
            () = async { let _ = life.wait_for(|life| life.ending()).await; } => break,
            status = ended(&mut caffeinate) => {
                let status = status?;
                if status.code().is_some() {
                    return Err(io::Error::other(format!("it ended with {status}")));
                }
                // No code: a signal ended it. The next turn starts it again.
                caffeinate = None;
            }
            Ok(()) = pictures.changed() => {}
        }
    }
    match caffeinate {
        Some(mut child) => child.kill().await,
        None => Ok(()),
    }
}

fn start() -> io::Result<Child> {
    Command::new(CAFFEINATE)
        .args(["-i", "-w", &std::process::id().to_string()])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .kill_on_drop(true)
        .spawn()
}

/// Waits until `child` ends. With no child, it waits for ever.
async fn ended(child: &mut Option<Child>) -> io::Result<ExitStatus> {
    match child {
        Some(child) => child.wait().await,
        None => pending().await,
    }
}
