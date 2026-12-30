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
use engine_core::Serial;
use std::sync::Arc;
use std::time::Instant;
use tokio::sync::watch;

/// Brings the devices to the outputs of the show `show_id`, after a change that began it with
/// [`engine::Sender::begin_openings`]. `false` when the engine stops first.
pub(crate) async fn outputs(api: &Arc<Api>, show_id: u32) -> bool {
    let (openings, goes_on) = begun(api).await;
    if openings.is_empty() && !goes_on {
        return true;
    }
    let mut stopped = api.life.subscribe();
    // its own task: it goes on when the client of the request goes
    let work = tokio::spawn(steps(Arc::clone(api), show_id, openings));
    // T13 answers the writer while the opener still owns and drains the old device.
    tokio::select! {
        biased;
        _ = stopped.wait_for(|life| ServerLife::ending(*life)) => false,
        done = work => done.unwrap_or(true),
    }
}

/// The devices to open now, and whether an output waits for the end of its last switch.
async fn begun(api: &Api) -> (Vec<Opening>, bool) {
    let mut turn = api.turn(Turn::Edit).await;
    let sender = &mut turn.publisher.sender;
    (sender.take_openings(), sender.has_output_steps())
}

async fn steps(api: Arc<Api>, show_id: u32, mut openings: Vec<Opening>) -> bool {
    let since = Instant::now();
    loop {
        if openings.is_empty() {
            // the last switch of an output is not at its device yet
            if let Some(clock) = &api.clock {
                clock.frame().await;
            }
            tokio::time::sleep(engine_core::BEAT).await;
            let begin = api.changing(Turn::Edit, Some(show_id), |sender| {
                sender.begin_openings();
                Ok(())
            });
            match begin.await {
                None => return false,
                Some(Ok(())) => {}
                Some(Err(_)) => return true,
            }
        } else {
            let opened: Vec<_> = (openings.into_iter())
                .map(|opening| open(&api, show_id, opening))
                .collect();
            for opened in opened {
                if !opened.await.unwrap_or(true) {
                    return false;
                }
            }
        }
        let goes_on;
        (openings, goes_on) = begun(&api).await;
        // One that does not end is left, and the next edit tries it again.
        if (openings.is_empty() && !goes_on) || since.elapsed() >= CUTOVER_WAIT {
            return true;
        }
    }
}

/// Opens 1 device and gives it to its output. One that does not open is a state of the device, and no
/// refusal: the show keeps its output.
fn open(api: &Arc<Api>, show_id: u32, opening: Opening) -> tokio::task::JoinHandle<bool> {
    let api = Arc::clone(api);
    // Keep the opener through the handoff. A busy blocking pool cannot put another job between
    // publication and delivery of the device.
    tokio::task::spawn_blocking(move || {
        let opened = opening.open();
        let publish = api.changing(Turn::Edit, Some(show_id), |sender| {
            let handoff = sender.publish_output(opened);
            sender.begin_openings();
            handoff
        });
        match tokio::runtime::Handle::current().block_on(publish) {
            None => false,
            Some(Ok(Some(handoff))) => handoff.wait(),
            Some(Ok(None) | Err(_)) => true,
        }
    })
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
            turn.publisher.sender.begin_openings();
            turn.publisher.show_id
        };
        outputs(&api, show_id).await;
    }
}
