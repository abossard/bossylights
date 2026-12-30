//! The devices follow the outputs of the show. An edit is done when the show has it. Then each output
//! opens, changes or leaves its device, until all are as the show has them ([`engine::Sender::next_opening`]).
//!
//! | After | Who runs it |
//! |---|---|
//! | an edit of the show, also Undo and Redo | the request, before its answer |
//! | a device that comes on the network or is plugged in | [`again`]: a device that did not open is tried again |
//!
//! 2 of them can run at the same time. An output that opens its device is left to the one that began it,
//! which then also sees each later edit of this output.

use crate::found::Network;
use crate::{Api, CUTOVER_WAIT, ServerLife, Turn};
use engine::Opening;
use engine_core::{Refusal, Serial};
use std::sync::Arc;
use std::time::Instant;
use tokio::sync::watch;

/// Brings the devices to the outputs of the show `show_id`. `false` when the engine stops first.
pub(crate) async fn outputs(api: &Arc<Api>, show_id: u32) -> bool {
    if !(api.turn(Turn::Edit).await)
        .publisher
        .sender
        .has_output_steps()
    {
        return true;
    }
    let mut stopped = api.life.subscribe();
    // its own task: it goes on when the client of the request goes
    let work = tokio::spawn(steps(Arc::clone(api), show_id));
    // T13 answers the writer while the opener still owns and drains the old device.
    tokio::select! {
        biased;
        _ = stopped.wait_for(|life| ServerLife::ending(*life)) => false,
        done = work => done.unwrap_or(true),
    }
}

async fn steps(api: Arc<Api>, show_id: u32) -> bool {
    let mut waiting_since = Instant::now();
    loop {
        let next = api.changing(Turn::Edit, Some(show_id), |sender| sender.next_opening());
        match next.await {
            None => return false,
            Some(Ok(None)) => return true,
            Some(Ok(Some(opening))) => {
                if !open(&api, show_id, opening).await {
                    return false;
                }
                waiting_since = Instant::now();
            }
            // the last switch of an output is not at its device yet
            Some(Err(Refusal::Opening)) if waiting_since.elapsed() < CUTOVER_WAIT => {
                if let Some(clock) = &api.clock {
                    clock.frame().await;
                }
                tokio::time::sleep(engine_core::BEAT).await;
            }
            Some(Err(_)) => return true,
        }
    }
}

/// Opens 1 device and gives it to its output. One that does not open is a state of the device, and no
/// refusal: the show keeps its output.
async fn open(api: &Arc<Api>, show_id: u32, opening: Opening) -> bool {
    let api = Arc::clone(api);
    // Keep the opener through the handoff. A busy blocking pool cannot put another job between
    // publication and delivery of the device.
    let worker = tokio::task::spawn_blocking(move || {
        let opened = opening.open();
        let publish = api.changing(Turn::Edit, Some(show_id), |sender| {
            sender.publish_output(opened)
        });
        match tokio::runtime::Handle::current().block_on(publish) {
            None => false,
            Some(Ok(Some(handoff))) => handoff.wait(),
            Some(Ok(None) | Err(_)) => true,
        }
    });
    worker.await.unwrap_or(true)
}

/// Tries the devices that did not open again, after each change of the adapters and of the devices on
/// the network, until the engine ends.
pub(crate) async fn again(
    api: Arc<Api>,
    mut adapters: watch::Receiver<Arc<[Serial]>>,
    mut network: watch::Receiver<Network>,
) {
    let mut life = api.life.subscribe();
    loop {
        tokio::select! {
            _ = life.wait_for(|life| ServerLife::ending(*life)) => return,
            Ok(()) = adapters.changed() => {}
            Ok(()) = network.changed() => {}
            else => return,
        }
        let show_id = {
            let mut turn = api.turn(Turn::Edit).await;
            turn.publisher.sender.try_again();
            turn.publisher.show_id
        };
        outputs(&api, show_id).await;
    }
}
