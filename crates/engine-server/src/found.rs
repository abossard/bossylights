//! The DMX USB Pro adapters and the DDP devices that this engine finds: output setup
//! lists them.
//!
//! ```text
//! start() --> thread "adapters": the serial numbers in the list, each LOOK_EVERY -> watch<[Serial]>
//!         --> thread "song data" (`song_facts.rs`): the data of each song -------> watch<SongFacts>
//!         --> thread "deck songs" (`deck_songs.rs`): the song on each deck ------> watch<DeckSongs>
//!         --> thread "network": the devices on the network, each ASK_AGAIN --------> watch<Network>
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
use crate::file_waits::FileWaits;
use crate::hashes::Hashes;
use crate::played::Played;
use crate::record_live::{AsRecorded, View};
use crate::song_facts::SongFacts;
use engine_core::Serial;
use measure::{Summary, Times};
use outputs::network;
use std::net::{Ipv4Addr, SocketAddrV4};
use std::sync::Arc;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::thread;
use std::time::{Duration, Instant};
use tokio::sync::watch;

/// How often the engine looks for adapters: one that the operator plugs in shows in
/// output setup within this time.
pub(crate) const LOOK_EVERY: Duration = Duration::from_millis(500);

/// How long the engine waits after a search of the network before the next one.
const ASK_AGAIN: Duration = Duration::from_secs(2);

/// How often a search reads the pages of the devices again. A search that the operator starts always does.
const READ_AGAIN: Duration = Duration::from_secs(30);

/// What the engine finds, each looked at again on its own thread.
pub(crate) struct Found {
    /// The USB serial number of each DMX USB Pro that the system lists. None until the first look.
    pub adapters: watch::Receiver<Arc<[Serial]>>,
    /// The devices on the network. None until the first replies.
    pub network: watch::Receiver<Network>,
    /// The time of each search of the network.
    pub search_load: watch::Receiver<Option<Summary>>,
    /// The address of each output, for the next search.
    pub used: watch::Sender<Vec<SocketAddrV4>>,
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
    pub as_recorded: watch::Receiver<Option<Arc<AsRecorded>>>,
    /// What the MIDI controller mirrors. The controller changes it too (`controller.rs`).
    pub place: watch::Receiver<Place>,
    /// The songs on the decks that have no show for want of room.
    pub no_room: watch::Receiver<engine::NoRoom>,
    /// The choice for the session log (`session_log.rs`).
    pub session_log: watch::Receiver<Arc<wire::SessionLog>>,
    /// The files that the engine waits for (`file_waits.rs`).
    pub file_waits: watch::Receiver<Vec<Arc<str>>>,
    /// Doctor (`doctor.rs`).
    pub doctor: watch::Receiver<Option<Arc<wire::Doctor>>>,
}

/// Starts the threads of this file and of `deck_songs.rs`. A thread that cannot start finds nothing.
/// The search of the network listens on `listen`.
pub(crate) fn start(
    hashes: Arc<Hashes>,
    asked: Asked,
    facts: watch::Receiver<SongFacts>,
    sources: Sources,
    searches: mpsc::Receiver<()>,
    file_waits: FileWaits,
    listen: Ipv4Addr,
) -> Found {
    let (used, addresses) = watch::channel(Vec::new());
    let (network, search_load) = network(listen, searches, addresses);
    Found {
        load: hashes.load(),
        deck_songs: deck_songs::watch(
            sources.virtualdj.clone(),
            asked.songs.clone(),
            asked.record_live.clone(),
            hashes,
            file_waits,
        ),
        asked,
        facts,
        sources,
        adapters: look("adapters", LOOK_EVERY, Arc::from([]), || {
            outputs::dmx_usb_pro::found().into()
        }),
        network,
        search_load,
        used,
    }
}

/// The devices on the network.
#[derive(Clone, Default, PartialEq)]
pub(crate) struct Network {
    /// Those that answer, in the order of their addresses.
    pub devices: Arc<[network::Found]>,
    /// The addresses of the outputs that the last search asked.
    pub asked: Arc<[SocketAddrV4]>,
    /// A client asked for a search, and it runs.
    pub searching: bool,
}

impl Network {
    pub fn addresses(&self) -> Vec<SocketAddrV4> {
        self.devices.iter().map(|device| device.address).collect()
    }
}

/// Searches again [`ASK_AGAIN`] after each search, and at once for each message of `searches`. `used`
/// has the addresses of the outputs.
fn network(
    listen: Ipv4Addr,
    searches: mpsc::Receiver<()>,
    used: watch::Receiver<Vec<SocketAddrV4>>,
) -> (watch::Receiver<Network>, watch::Receiver<Option<Summary>>) {
    let (tell, found) = watch::channel(Network::default());
    let (tell_load, load) = watch::channel(None);
    let _ = thread::Builder::new()
        .name("network".into())
        .spawn(move || {
            let mut search = network::Search::new(listen);
            let mut times = Times::ZERO;
            let (mut was_read, mut is_asked) = (Instant::now(), false);
            while !tell.is_closed() {
                let asked = used.borrow().clone();
                let began = Instant::now();
                let read_again = is_asked || began.duration_since(was_read) >= READ_AGAIN;
                if read_again {
                    was_read = began;
                }
                let next = Network {
                    devices: search.look(&asked, read_again).into(),
                    asked: asked.into(),
                    searching: false,
                };
                times.count(began.elapsed());
                tell_load.send_replace(times.summary());
                tell.send_if_modified(|was| {
                    let changed = *was != next;
                    *was = next;
                    changed
                });
                let waited = searches.recv_timeout(ASK_AGAIN);
                is_asked = waited.is_ok();
                match waited {
                    Ok(()) => {
                        while searches.try_recv().is_ok() {}
                        tell.send_modify(|now| now.searching = true);
                    }
                    Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => break,
                }
            }
        });
    (found, load)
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
