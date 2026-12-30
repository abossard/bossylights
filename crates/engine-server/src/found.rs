//! The DMX USB Pro adapters and the DDP devices that this engine finds: output setup
//! lists them.
//!
//! ```text
//! start() --> thread "adapters": the serial numbers in the list, each LOOK_EVERY -> watch<[Serial]>
//!         --> thread "song data" (`song_facts.rs`): the data of each song -------> watch<SongFacts>
//!         --> thread "deck songs" (`deck_songs.rs`): the song on each deck ------> watch<DeckSongs>
//!         --> thread "ddp": the devices that answer a query, each ASK_AGAIN -----> watch<[SocketAddrV4]>
//!                                                                                  --> each picture
//!         the audio inputs come from the threads of `beat_input::listen`, and the decks of VirtualDJ from `beat_input::Link`, or from a debug route
//!         the audio hashes of the list, the Song list, Play again, Record live, the place of the MIDI controller and the session log come from a request, not from a thread
//! ```
//!
//! Neither the tick thread nor the API thread asks the system for its ports or the network
//! for its devices. A thread stops when no picture reads what it finds any more.

use crate::Sources;
use crate::controller::Place;
use crate::deck_songs::{self, DeckSongs};
use crate::hashes::Hashes;
use crate::played::Played;
use crate::record_live::View;
use crate::song_facts::SongFacts;
use engine::Hand;
use engine_core::Serial;
use measure::Summary;
use std::net::SocketAddrV4;
use std::sync::Arc;
use std::thread;
use std::time::Duration;
use tokio::sync::watch;

/// How often the engine looks for adapters: one that the operator plugs in shows in
/// output setup within this time.
pub(crate) const LOOK_EVERY: Duration = Duration::from_millis(500);

/// How long the engine waits after the replies to one DDP query before it asks again. A
/// device that comes on the network shows in output setup within this time and the wait
/// for the replies.
const ASK_AGAIN: Duration = Duration::from_secs(2);

/// What the engine finds, each looked at again on its own thread.
pub(crate) struct Found {
    /// The USB serial number of each DMX USB Pro that the system lists. None until the first look.
    pub adapters: watch::Receiver<Arc<[Serial]>>,
    /// The IP address of each DDP device that answers, in order. None until the first
    /// replies.
    pub ddp: watch::Receiver<Arc<[SocketAddrV4]>>,
    /// The summary of the time of each audio hash that the engine made. A request makes it,
    /// not a thread of this file (`hashes.rs`).
    pub load: watch::Receiver<Option<Summary>>,
    /// What the requests change.
    pub asked: Asked,
    /// The data of each song of the list, from its own thread (`song_facts.rs`).
    pub facts: watch::Receiver<SongFacts>,
    /// The audio inputs and the decks of VirtualDJ. Each picture gives them the choices of the
    /// show.
    pub sources: Sources,
    /// The song of the list on each deck, from its own thread (`deck_songs.rs`).
    pub deck_songs: watch::Receiver<Arc<DeckSongs>>,
}

/// What a request changes, and not a thread of this file.
pub(crate) struct Asked {
    /// The Song list (`songs.rs`).
    pub songs: watch::Receiver<Arc<[show_file::Song]>>,
    /// What Play again starts (`played.rs`).
    pub offer: watch::Receiver<Option<Arc<Played>>>,
    /// Record live. The front and the pictures change it too (`record_live.rs`).
    pub record_live: watch::Receiver<View>,
    /// What the MIDI controller mirrors. The controller changes it too (`controller.rs`).
    pub place: watch::Receiver<Place>,
    /// The connection that draws the Visualizer in its own window.
    pub visualizer_window: watch::Receiver<Option<Hand>>,
    /// The songs on the decks that have no show for want of room.
    pub no_room: watch::Receiver<engine::NoRoom>,
    /// The choice for the session log (`session_log.rs`).
    pub session_log: watch::Receiver<Arc<wire::SessionLog>>,
    /// Doctor (`doctor.rs`).
    pub doctor: watch::Receiver<Option<Arc<wire::Doctor>>>,
}

/// Starts the threads of this file and of `deck_songs.rs`. A thread that cannot start finds nothing.
pub(crate) fn start(
    hashes: Arc<Hashes>,
    asked: Asked,
    facts: watch::Receiver<SongFacts>,
    sources: Sources,
) -> Found {
    Found {
        load: hashes.load(),
        deck_songs: deck_songs::watch(sources.virtualdj.clone(), asked.songs.clone(), hashes),
        asked,
        facts,
        sources,
        adapters: look("adapters", LOOK_EVERY, Arc::from([]), || {
            outputs::dmx_usb_pro::found().into()
        }),
        ddp: look("ddp", ASK_AGAIN, Arc::from([]), || {
            outputs::ddp::found().into()
        }),
    }
}

/// What `now` gives, again after each `every`, from `none` until the first look.
pub(crate) fn look<T: PartialEq + Send + Sync + 'static>(
    name: &str,
    every: Duration,
    none: T,
    mut now: impl FnMut() -> T + Send + 'static,
) -> watch::Receiver<T> {
    let (tell, found) = watch::channel(none);
    let _ = thread::Builder::new().name(name.into()).spawn(move || {
        while !tell.is_closed() {
            let now = now();
            tell.send_if_modified(|was| {
                let changed = *was != now;
                if changed {
                    *was = now;
                }
                changed
            });
            thread::sleep(every);
        }
    });
    found
}
