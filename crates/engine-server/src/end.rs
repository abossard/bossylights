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

#[cfg(test)]
mod tests {
    use super::*;
    use std::pin::pin;
    use std::task::{Context, Poll, Waker};
    use tokio::sync::oneshot;

    /// What a step of a row does.
    #[derive(Clone, Copy, Debug)]
    enum Step {
        Stop,
        TickFails,
        AxumEnds,
        /// the time moves on, on the paused clock
        Wait(Duration),
    }

    /// The wait after a step: it goes on, it was cut (`Ok`), or it gave axum's result.
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum After {
        Waits,
        Cut,
        Axum,
    }

    /// Plan #591, part 2: each cell of the table of the wait. No socket, so tokio's paused
    /// clock gives each cell a sure answer.
    #[tokio::test(start_paused = true)]
    async fn the_wait_for_axum_ends_by_the_life_and_the_limit() {
        use After::{Axum, Cut, Waits};
        use Step::{AxumEnds, Stop, TickFails, Wait};
        let limit = Duration::from_secs(1);
        let half = limit / 2;
        // (cell, steps, each with the wait after it)
        let cases: [(&str, &[(Step, After)]); 7] = [
            ("Serving × limit", &[(Wait(limit * 10), Waits)]),
            (
                "Serving × Stop",
                &[(Stop, Waits), (Wait(half), Waits), (Wait(half), Cut)],
            ),
            ("Serving × TickFailed", &[(TickFails, Cut)]),
            (
                "Counting × TickFailed",
                &[(Stop, Waits), (Wait(half), Waits), (TickFails, Cut)],
            ),
            ("Counting × axum ended", &[(Stop, Waits), (AxumEnds, Axum)]),
            ("Counting × limit", &[(Stop, Waits), (Wait(limit), Cut)]),
            (
                "the clock starts at the Stop",
                &[
                    (Wait(limit * 10), Waits),
                    (Stop, Waits),
                    (Wait(half), Waits),
                    (Wait(half), Cut),
                ],
            ),
        ];
        let mut context = Context::from_waker(Waker::noop());
        for (cell, steps) in cases {
            let (life, watched) = watch::channel(ServerLife::Running);
            let (end, ended) = oneshot::channel::<()>();
            let axum = async move {
                let _ = ended.await;
                Err(io::Error::other("axum"))
            };
            let mut served = pin!(served(axum, watched, limit));
            let started = served.as_mut().poll(&mut context);
            assert!(started.is_pending(), "{cell}: the wait starts in Serving");
            let mut end = Some(end);
            for &(step, expected) in steps {
                match step {
                    Stop => {
                        life.send_replace(ServerLife::Stopping);
                    }
                    TickFails => {
                        life.send_replace(ServerLife::TickFailed);
                    }
                    AxumEnds => drop(end.take()),
                    Wait(time) => tokio::time::advance(time).await,
                }
                tokio::task::yield_now().await; // a fresh budget for the polls
                let after = match served.as_mut().poll(&mut context) {
                    Poll::Pending => Waits,
                    Poll::Ready(Ok(())) => Cut,
                    Poll::Ready(Err(_)) => Axum,
                };
                assert_eq!(after, expected, "{cell}: after {step:?}");
            }
        }
    }
}
