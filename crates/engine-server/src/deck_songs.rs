//! Which song of the Song list each deck of VirtualDJ has, and the beat grid that the deck gives
//! it (VDJ-DECKS). Only this module knows that the path of a deck is a file on this computer:
//! VirtualDJ runs on the same computer for now, and later on the same network.
//!
//! ```text
//! thread "deck songs": each LOOK_EVERY, the audio hash of the file of each deck with a song, and of each
//!                      file that Record live waits for (`hashes.rs`)
//!                      --> `file_waits.rs`: the files that the desk waits for, also those of the song data
//!                      --> watch<DeckSongs> --> each picture: what the deck line says
//!                                           --> `songs::keep_grids`: the VirtualDJ grid
//!                      --> `VirtualDj::songs`: the deck that the Playhead follows (SONG-FOLLOW)
//! the Playheads of the sides in each picture --> [`follow`]: the shows of the songs on the decks (DECK-SHOWS)
//! ```
//!
//! Neither the tick thread nor the API thread reads the file of a deck. A file that gives its
//! bytes late holds only its own thread, so the desk still finds the songs of the other decks.

use crate::file_waits::{FileWaits, Told};
use crate::found::{LOOK_EVERY, look};
use crate::hashes::{Hashes, Unread};
use crate::record_live::View;
use crate::songs::{self, is_mp3};
use crate::{Api, Picture, Turn};
use beat_input::{Deck, VirtualDj};
use engine_core::{BeatGrid, Refusal};
use show_file::Song;
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use tokio::sync::watch;
use wire::OnDeck;

/// Why the file of a deck gives no song.
#[derive(Clone, Copy, Debug, PartialEq)]
enum NoSong {
    /// No song of the list has its audio.
    NotInList,
    /// It is no MP3 file.
    NotMp3,
    /// The desk cannot read it.
    Unread,
}

/// What one look at the files of the decks gave.
#[derive(Debug, Default, PartialEq)]
pub(crate) struct DeckSongs {
    /// The audio hash of the song of the list at each path of a deck.
    songs: HashMap<Arc<str>, Result<[u8; 32], NoSong>>,
    /// The beat grid that each deck with a song of the list gives, from deck 1.
    pub(crate) grids: Vec<([u8; 32], BeatGrid)>,
}

impl DeckSongs {
    /// `waits` are the files that Record live waits for, also when no deck has them now.
    fn of(decks: &[Deck], waits: &[Arc<str>], list: &[Song], hashes: &Hashes) -> Self {
        let mut found = Self::default();
        for path in waits {
            if let Some(song) = song_of(path, list, hashes) {
                found.songs.insert(Arc::clone(path), song);
            }
        }
        for deck in decks {
            let Some(path) = path_of(deck) else { continue };
            let Some(song) = song_of(path, list, hashes) else {
                continue;
            };
            found.songs.insert(Arc::clone(path), song);
            if let (Ok(hash), Some(grid)) = (song, deck.grid()) {
                found.grids.push((hash, grid));
            }
        }
        found
    }

    /// The audio hash of the song of the list at each path, or `None` for a file that is no song of
    /// the list. A file that the desk could not read now is not one of them: it can still be the
    /// song that the deck plays.
    fn hashes(&self) -> impl Iterator<Item = (Arc<str>, Option<[u8; 32]>)> {
        self.songs.iter().filter_map(|(path, song)| match song {
            Ok(hash) => Some((Arc::clone(path), Some(*hash))),
            Err(NoSong::NotInList | NoSong::NotMp3) => Some((Arc::clone(path), None)),
            Err(NoSong::Unread) => None,
        })
    }

    /// What the line of `deck` says about its song, with the place of the song in `list`. `None`
    /// while the deck has no song or no path.
    pub(crate) fn on_deck(&self, deck: &Deck, list: &[Song]) -> Option<OnDeck> {
        let found = self.songs.get(path_of(deck)?);
        Some(match found {
            None => OnDeck::Reading,
            Some(Err(NoSong::Unread)) => OnDeck::Unread,
            Some(Err(NoSong::NotInList)) => OnDeck::NotInList,
            Some(Err(NoSong::NotMp3)) => OnDeck::NotMp3,
            Some(Ok(hash)) => songs::in_list(list, hash)
                .map_or(OnDeck::NotInList, |(song, _)| OnDeck::InList { song }),
        })
    }
}

impl Picture {
    /// The path of each song that [`add_new`] adds: `None` while the desk needs no song of a deck.
    fn new_deck_songs(&self) -> Option<Vec<Arc<str>>> {
        let rules = self.auto_dj.shown.on && self.snapshot.performance().performs();
        let finds = &self.finds;
        let recorded = &finds.record_live;
        if !rules && !recorded.on && recorded.waits.is_empty() {
            return None;
        }
        let decks = (finds.mixer.iter())
            .filter(|_| rules)
            .flat_map(|mixer| &mixer.decks);
        let paths = decks.filter_map(path_of).chain(&*recorded.waits);
        let new =
            paths.filter(|path| finds.deck_songs.songs.get(*path) == Some(&Err(NoSong::NotInList)));
        Some(new.cloned().collect())
    }
}

/// The path of the song of `deck`, while it has a song.
fn path_of(deck: &Deck) -> Option<&Arc<str>> {
    deck.song.path.as_ref().filter(|_| deck.loaded)
}

fn mp3_files<'a>(paths: impl Iterator<Item = &'a Arc<str>>) -> Vec<Arc<str>> {
    let files = paths.filter(|path| is_mp3(Path::new(&***path)));
    files.cloned().collect()
}

/// The audio hash of the song of `list` that has the audio of the file `path`. `None` while the desk
/// reads the file. A file that is no MP3 file is not read.
fn song_of(path: &str, list: &[Song], hashes: &Hashes) -> Option<Result<[u8; 32], NoSong>> {
    if !is_mp3(Path::new(path)) {
        return Some(Err(NoSong::NotMp3));
    }
    Some(match hashes.hash_of(path)? {
        Err(Unread) => Err(NoSong::Unread),
        Ok(hash) => songs::in_list(list, &hash)
            .map(|_| hash)
            .ok_or(NoSong::NotInList),
    })
}

/// Looks at the files of the decks of `virtualdj` for each song of `songs`. A file that comes
/// later is found at the next look.
///
/// VirtualDJ sends the values of a new song in more than one piece, so a cue stack can see the path
/// of one song with the BPM of another. A grid counts only when 2 looks in a row have it. With
/// a Report period above [`LOOK_EVERY`], 2 looks can still fall between the same pieces.
pub(crate) fn watch(
    virtualdj: VirtualDj,
    songs: watch::Receiver<Arc<[Song]>>,
    record_live: watch::Receiver<View>,
    hashes: Arc<Hashes>,
    waits: FileWaits,
) -> watch::Receiver<Arc<DeckSongs>> {
    let mut before = Vec::new();
    let mut told: HashMap<Arc<str>, Told> = HashMap::new();
    look("deck songs", LOOK_EVERY, Arc::default(), move || {
        let list = Arc::clone(&songs.borrow());
        let mixer = virtualdj.view().unwrap_or_default();
        let recorded = Arc::clone(&record_live.borrow().waits);
        let on_decks = mp3_files(mixer.decks.iter().filter_map(path_of));
        hashes.on_decks(&on_decks, &mp3_files(recorded.iter()));
        let late = hashes.late();
        told.retain(|path, _| late.contains(path));
        for path in late {
            told.entry(path)
                .or_insert_with_key(|path| waits.tell(Arc::clone(path)));
        }
        let mut found = DeckSongs::of(&mixer.decks, &recorded, &list, &hashes);
        let now = found.grids.clone();
        found.grids.retain(|grid| before.contains(grid));
        before = now;
        // before the page says that the deck has the song, so that the Playhead follows it then
        virtualdj.songs(found.hashes());
        Arc::new(found)
    })
}

/// Adds the songs of the decks that the Song list does not have, until the engine of `api` ends. It adds each
/// song that Record live stored presses for, which then gets its take. While Auto-DJ and PERFORM are
/// on it adds the song of each deck, which then plays the rules from its analysis. A file goes to the list 1
/// time for each use of them.
pub(crate) async fn add_new(api: Arc<Api>) {
    let mut life = api.life.subscribe();
    let mut pictures = api.pictures.clone();
    let mut asked: Vec<Arc<str>> = Vec::new();
    loop {
        tokio::select! {
            biased;
            () = async { let _ = life.wait_for(|life| life.ending()).await; } => return,
            changed = pictures.changed() => if changed.is_err() { return },
        }
        let (wanted, show_id) = {
            let picture = pictures.borrow_and_update();
            (picture.new_deck_songs(), picture.show_id)
        };
        if wanted.is_none() {
            asked.clear();
        }
        for path in wanted.into_iter().flatten() {
            if asked.contains(&path) {
                continue;
            }
            asked.push(Arc::clone(&path));
            // a file that the desk cannot read shows in the header of the Timeline
            songs::add_folder(&api, path.to_string(), show_id).await;
        }
    }
}

/// Gives the front the song on each side of the crossfader with the phases that its data gives, after
/// each change of these songs or of the data, until the engine of `api` ends. The front starts and ends
/// the shows of these songs ([`engine::Sender::deck_songs`]). While a show has no room, or the front
/// refused the songs, it gets them again after each new picture: room gets free with no word of it.
pub(crate) async fn follow(api: Arc<Api>) {
    let mut facts = api.facts.subscribe();
    let mut life = api.life.subscribe();
    let mut no_room = api.no_room.subscribe();
    let mut pictures = api.pictures.clone();
    loop {
        let now = songs_of(&pictures.borrow_and_update());
        let given = give(&api, now).await;
        let waits = given.is_err() || no_room.borrow_and_update().iter().any(Option::is_some);
        tokio::select! {
            biased;
            () = async { let _ = life.wait_for(|life| life.ending()).await; } => break,
            changed = facts.changed() => if changed.is_err() { break },
            // PERFORM can start with no room for a show
            changed = no_room.changed() => if changed.is_err() { break },
            changed = async {
                if waits {
                    pictures.changed().await
                } else {
                    pictures.wait_for(|picture| songs_of(picture) != now).await.map(drop)
                }
            } => if changed.is_err() { break },
        }
    }
}

/// The audio hash of the song on each side of the crossfader, and of the song whose light stays on.
type SongsWithShow = ([Option<[u8; 32]>; 2], Option<[u8; 32]>);

fn songs_of(picture: &Picture) -> SongsWithShow {
    let state = picture.snapshot.performance();
    let stays_on = state.stays_on().and_then(engine_core::Playhead::song);
    (state.sides().map(engine_core::Playhead::song), stays_on)
}

/// Gives the front the songs of the sides and the one that stays on. In virtual time an engine frame runs only when this sent
/// something to the engine thread: the songs come at any moment, and each frame moves the time.
async fn give(api: &Api, (sides, stays_on): SongsWithShow) -> Result<(), Refusal> {
    let mut turn = api.turn(Turn::Press).await;
    if !api.running() {
        return Ok(());
    }
    let songs = {
        let facts = api.facts.borrow();
        sides.map(|side| side.map(|song| (song, facts.maps_of(&song))))
    };
    let before = turn.publisher.sender.sent();
    let given = api.publish(&mut turn.publisher, |sender| {
        sender.deck_songs(songs, stays_on)
    });
    if turn.publisher.sender.sent() != before
        && let Some(clock) = &api.clock
    {
        clock.frame().await;
    }
    given
}
