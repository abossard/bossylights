//! How `serve` ends: the floor `docs/history/process/archive/old/2026/12/process/research/planning/engine-end-design.md`. Rule E3 (#591): at a
//! `Stop`, `serve` waits at most [`HTTP_WAIT`] for the HTTP connections that did not upgrade.
//! After a failed tick it does not wait for them. Rule E1 (#589): a WebSocket reply gets
//! its own [`REPLY_WAIT`] after Stop.

use super::ServerLife;
use std::io;
use std::time::Duration;
#[cfg(unix)]
use tokio::signal::unix::{SignalKind, signal};
use tokio::sync::watch;

/// How long a `Stop` waits for the HTTP connections that did not upgrade (E3, D7). A client
/// that sent part of a request holds the end no longer. `/health` and `/version` answer in
/// less than 1 ms.
pub const HTTP_WAIT: Duration = Duration::from_secs(1);

/// How long one pending reply can hold its WebSocket after Stop (E1, D2), and how long a client
/// can take to close its side after the close frame.
pub const REPLY_WAIT: Duration = Duration::from_secs(1);

/// Ends at the first SIGTERM after this call: a log out sends one to each process. The handler
/// stays for the life of the process, so no SIGTERM cuts the start or the end of the engine.
pub(crate) fn terminated() -> impl Future<Output = ()> {
    #[cfg(unix)]
    let asked = signal(SignalKind::terminate())
        .inspect_err(|error| {
            eprintln!("bossylights-engine: a SIGTERM ends the engine with no dark frame: {error}");
        })
        .ok();
    async move {
        #[cfg(unix)]
        if let Some(mut asked) = asked {
            asked.recv().await;
            return;
        }
        std::future::pending().await
    }
}

/// Waits for `axum`, the graceful end of the HTTP connections, as E3 allows: until it ends,
/// at once when the tick failed, or `limit` after the life left `Running`. When the wait
/// ends first, the task of each connection lives on with its socket and one `Arc` of the
/// API state, until its client closes or the runtime drops. A request that ends then gets
/// 503 from `/health` and `/api`.
pub(crate) async fn served(
    axum: impl Future<Output = io::Result<()>>,
    mut life: watch::Receiver<ServerLife>,
    limit: Duration,
) -> io::Result<()> {
    tokio::select! {
        biased;
        served = axum => served,
        () = given_up(&mut life, limit) => Ok(()),
    }
}

/// Ends one write, or the wait for the close of the client, as E1 allows: no timer while
/// running, and `limit` once it observes Stop. A write ready at the cutoff keeps its result.
/// `false` means the write failed or was cut; the caller must drop the socket, not write to it
/// again.
pub(crate) async fn sent(
    send: impl Future<Output = bool>,
    life: &watch::Sender<ServerLife>,
    limit: Duration,
) -> bool {
    tokio::select! {
        biased;
        sent = send => sent,
        () = async { given_up(&mut life.subscribe(), limit).await } => false,
    }
}

/// Ends when the tick failed, or `limit` after the life left `Running`. The clock starts
/// only after the life left `Running`.
async fn given_up(life: &mut watch::Receiver<ServerLife>, limit: Duration) {
    let _ = life.wait_for(|life| life.ending()).await;
    tokio::select! {
        _ = life.wait_for(|life| life.failed()) => {}
        () = tokio::time::sleep(limit) => {}
    }
}
