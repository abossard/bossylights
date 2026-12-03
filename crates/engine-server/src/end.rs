//! How `serve` ends: the floor `research/planning/engine-end-design.md`. Rule E3 (#591): at a
//! `Stop`, `serve` waits at most [`HTTP_WAIT`] for the HTTP connections that did not upgrade.
//! After a failed tick it does not wait for them.

use super::ServerLife;
use std::io;
use std::time::Duration;
use tokio::sync::watch;

/// How long a `Stop` waits for the HTTP connections that did not upgrade (E3, D7). A client
/// that sent part of a request holds the end no longer. `/health` and `/version` answer in
/// less than 1 ms.
pub const HTTP_WAIT: Duration = Duration::from_secs(1);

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

/// Ends when the tick failed, or `limit` after the life left `Running`. The clock starts
/// only after the life left `Running`.
async fn given_up(life: &mut watch::Receiver<ServerLife>, limit: Duration) {
    let _ = life.wait_for(|life| life.ending()).await;
    tokio::select! {
        _ = life.wait_for(|life| life.failed()) => {}
        () = tokio::time::sleep(limit) => {}
    }
}
