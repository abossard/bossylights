//! The show keeps the tempo of Tap, so the desk has it again after Open. Actions.

use crate::{Api, Turn};
use engine_core::Source;
use std::sync::Arc;

/// Puts each tempo that the operator taps into the show, until the server ends. A tap is no step of
/// Undo, so this is none.
pub(crate) async fn keep(api: Arc<Api>) {
    let mut pictures = api.pictures.clone();
    let mut life = api.life.subscribe();
    loop {
        tokio::select! {
            biased;
            _ = life.wait_for(|life| life.ending()) => return,
            changed = pictures.changed() => if changed.is_err() { return },
        }
        let picture = Arc::clone(&pictures.borrow_and_update());
        let tempo = picture.snapshot.performance().tempo();
        let is_tapped = matches!(tempo.source, Source::Tapped { .. });
        if !is_tapped || api.patch.borrow().show().tempo() == tempo.feed {
            continue;
        }
        let kept = api.changing(Turn::Edit, Some(picture.show_id), |sender| {
            // a typed tempo that is not in the picture yet wins
            if sender.sent() != picture.snapshot.applied() {
                return Ok(());
            }
            let prepared = sender.base().prepare_tapped(tempo.feed);
            sender.admit(prepared).map(drop)
        });
        if let Some(Err(reason)) = kept.await {
            eprintln!(
                "bossylights-engine: the desk did not store the tempo of Tap in the show: {reason:?}"
            );
        }
    }
}
