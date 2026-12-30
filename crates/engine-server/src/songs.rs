//! The Song list: the songs that the desk knows (SONG-ADD-FOLDER).
//!
//! ```text
//! AddFolder { path } --> worker --> blocking pool: each MP3 file of the folder, by file name (or the file)
//!                                      --> its audio hash, title and length (`hashes.rs`: one read, none for a file that did not change)
//!                      --> an edit turn at the front: a hash that a song of the list has adds no song,
//!                                                     a new song goes last --> watch --> each picture
//!                                                                          --> the show file
//! ```
//!
//! A deck of VirtualDJ that loads a song of the list gives the song its VirtualDJ beat grid
//! ([`keep_grids`], VDJ-DECKS).
//!
//! The list is outside `engine-core`. Neither the tick thread nor the API thread reads a folder
//! or a file. The audio files are MP3 files: the audio hash reads only these.
//!
//! `GET /song/<audio hash>` gives a page the file of a song, so that the page plays its sound
//! (SONG-PLAY-AUDIO). The engine itself plays no sound.

use crate::deck_songs::DeckSongs;
use crate::hashes::Hashes;
use crate::song_facts::{self, SelectedGrids, SongFacts};
use crate::{Api, Turn};
use axum::extract::{Path as Part, State};
use axum::http::header::{
    ACCEPT_RANGES, ACCESS_CONTROL_ALLOW_ORIGIN, CONTENT_RANGE, CONTENT_TYPE, RANGE,
};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use beat_input::VirtualDj;
use engine::{SongColours, Stage, song_colours};
use engine_core::{BeatGrid, BeatGrids, SelectedGrid};
use show_file::Song;
use std::fmt;
use std::fs;
use std::io::{self, Read, Seek, SeekFrom};
use std::ops::Range;
use std::path::{Path, PathBuf};
use std::sync::{Arc, PoisonError};
use std::time::{Duration, Instant};
use tokio::sync::watch;
use wire::{AudioHash, OtherTake, SongLight};

/// A folder or a file that the engine could not read.
#[derive(Debug)]
pub(crate) struct Unread {
    path: PathBuf,
    pub(crate) error: io::Error,
}

impl fmt::Display for Unread {
    fn fmt(&self, to: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(to, "{}: {}", self.path.display(), self.error)
    }
}

/// How an `AddFolder` ended.
pub(crate) enum Outcome {
    /// The engine read each file of the folder.
    Added,
    /// The engine could not read the folder or a file of it. It added the songs of the other files.
    Unread(Unread),
    /// The operator changed shows before the engine could add the songs.
    Stale,
    /// The engine stopped before it added the songs.
    Stopping,
    /// The work on the blocking pool failed.
    Failed,
}

/// The songs of the desk, in the order that it got them. The list only grows until another show
/// opens. The open song is not here: the Playhead has it ([`Picture::open_song`]).
pub(crate) struct Songs {
    list: watch::Sender<Arc<[Song]>>,
    /// It finds the deck that has the open song (SONG-FOLLOW).
    virtualdj: VirtualDj,
}

impl Songs {
    pub(crate) fn new(songs: Vec<Song>, virtualdj: VirtualDj) -> Self {
        Self {
            list: watch::channel(songs.into()).0,
            virtualdj,
        }
    }

    /// A different show has its own Song list and no open song.
    pub(crate) fn replace(&self, list: Arc<[Song]>) {
        self.virtualdj.open(None);
        self.list.send_replace(list);
    }

    /// The songs now. The receiver sees each change.
    pub(crate) fn watch(&self) -> watch::Receiver<Arc<[Song]>> {
        self.list.subscribe()
    }

    /// The songs now.
    pub(crate) fn all(&self) -> Arc<[Song]> {
        Arc::clone(&self.list.borrow())
    }

    /// The audio hash of the song at place `song` of the list, when the list has one there.
    pub(crate) fn hash_at(&self, song: u32) -> Option<[u8; 32]> {
        let place = usize::try_from(song).ok()?;
        Some(self.list.borrow().get(place)?.hash)
    }

    /// Where the file of the song `song` of the list ends. `None` for a recording: it has no file.
    pub(crate) fn end_at(&self, song: u32) -> Option<Duration> {
        let place = usize::try_from(song).ok()?;
        let length = self.list.borrow().get(place)?.length;
        (length > 0).then(|| Duration::from_millis(length.into()))
    }

    /// The decks look for the song with the audio hash `hash`, which the front opened
    /// ([`engine::Sender::open_song`]). The show file keeps no open song.
    pub(crate) fn follow(&self, hash: [u8; 32]) {
        self.virtualdj.open(Some(hash));
    }

    /// Adds each song of `found`, in order, that has an audio hash that no song of the list
    /// has. A song of the list with no artist gets the one of its file. Whether the list changed.
    fn add(&self, found: Vec<Song>) -> bool {
        self.list.send_if_modified(|list| {
            let mut next = list.to_vec();
            let mut changed = false;
            for song in found {
                match next.iter_mut().find(|each| each.hash == song.hash) {
                    Some(known) if known.artist.is_empty() && !song.artist.is_empty() => {
                        known.artist = song.artist;
                        changed = true;
                    }
                    Some(_) => {}
                    None => {
                        next.push(song);
                        changed = true;
                    }
                }
            }
            if changed {
                *list = next.into();
            }
            changed
        })
    }

    /// Adds a new recording at the end of the list, with the first number that no recording of the
    /// list has. Gives its place.
    fn add_recording(&self) -> u32 {
        let list = self.all();
        let song = (1..)
            .map(Song::recording)
            .find(|song| list.iter().all(|each| each.hash != song.hash));
        self.add(song.into_iter().collect());
        u32::try_from(list.len()).unwrap_or(u32::MAX)
    }

    /// Takes the VirtualDJ grids of `grids`, as [`with_grids`] says. Whether the list changed.
    fn take_grids(&self, grids: &[([u8; 32], BeatGrid)]) -> bool {
        self.list
            .send_if_modified(|list| with_grids(list, grids).map(|next| *list = next).is_some())
    }
}

/// The song of `list` with the audio hash `hash`, and its place.
pub(crate) fn in_list<'a>(list: &'a [Song], hash: &[u8; 32]) -> Option<(u32, &'a Song)> {
    (0..).zip(list).find(|(_, song)| song.hash == *hash)
}

/// The least differences of bar 1 and of the beat period, in ms, that make another grid: the
/// small changes that come with the pitch of a deck do not save the show again.
const OTHER_BAR_1_MS: f64 = 0.5;
const OTHER_PERIOD_MS: f64 = 0.0015;

fn is_grid(one: BeatGrid, other: BeatGrid) -> bool {
    (one.bar_1_ms - other.bar_1_ms).abs() < OTHER_BAR_1_MS
        && (one.period_ms - other.period_ms).abs() < OTHER_PERIOD_MS
}

/// Whether the bars of both grids start at the same times: each source can count another bar as
/// bar 1.
pub(crate) fn has_same_bars(one: BeatGrid, other: BeatGrid) -> bool {
    let bar = 4.0 * one.period_ms;
    let bars = ((one.bar_1_ms - other.bar_1_ms) / bar).round();
    let bar_1_ms = other.bar_1_ms + bars * bar;
    is_grid(one, BeatGrid { bar_1_ms, ..other })
}

/// `list` with the VirtualDJ grid that `grids` has for a song, by its audio hash: the first grid
/// of a hash counts. `None` when no song gets another grid.
fn with_grids(list: &[Song], grids: &[([u8; 32], BeatGrid)]) -> Option<Arc<[Song]>> {
    let mut next: Option<Vec<Song>> = None;
    for (at, song) in list.iter().enumerate() {
        let Some((_, grid)) = grids.iter().find(|(hash, _)| *hash == song.hash) else {
            continue;
        };
        let kept = (song.grids.virtualdj).is_some_and(|kept| is_grid(kept, *grid));
        if !kept {
            next.get_or_insert_with(|| list.to_vec())[at]
                .grids
                .virtualdj = Some(*grid);
        }
    }
    next.map(Into::into)
}

/// Changes the Song list with `change`: the show that the desk saves follows the list.
fn change_list<T>(api: &Api, change: impl FnOnce(&Songs) -> T) -> T {
    let done = change(&api.songs);
    let songs = api.songs.all();
    api.change_kept(|kept| kept.follow_songs(&songs));
    done
}

/// Gives the songs of the list the grids of `decks`, after each change of the decks or of the
/// list, until the engine of `api` ends. The list changes under an edit turn, as in
/// [`add_folder`].
pub(crate) async fn keep_grids(api: Arc<Api>, mut decks: watch::Receiver<Arc<DeckSongs>>) {
    let mut list = api.songs.watch();
    let mut life = api.life.subscribe();
    loop {
        let found = Arc::clone(&decks.borrow_and_update());
        if with_grids(&list.borrow_and_update(), &found.grids).is_some() {
            let _turn = api.turn(Turn::Edit).await;
            if !api.running() {
                break;
            }
            change_list(&api, |songs| songs.take_grids(&found.grids));
        }
        tokio::select! {
            () = async { let _ = life.wait_for(|life| life.ending()).await; } => break,
            changed = decks.changed() => if changed.is_err() { break },
            changed = list.changed() => if changed.is_err() { break },
        }
    }
}

/// Adds each MP3 file of `path` to the Song list of `api`, as [`read_path`] and
/// [`Songs::add`] say. The files are read on the blocking pool.
pub(crate) async fn add_folder(api: &Arc<Api>, path: String, show_id: u32) -> Outcome {
    let reading = Arc::clone(api);
    let path = PathBuf::from(path);
    let folder = path.clone();
    let read = api.with_file(&path, move || read_path(&reading.hashes, &folder));
    let (found, unread) = match read.await {
        Some(Ok(read)) => read,
        Some(Err(_)) => return Outcome::Failed,
        None => return Outcome::Stopping,
    };
    match changed(api, show_id, |songs| songs.add(found)).await {
        Ok(_) => unread.map_or(Outcome::Added, Outcome::Unread),
        Err(ended) => ended,
    }
}

/// Adds a new recording to the Song list of `api` (SONG-CUES). Gives its place in the list.
pub(crate) async fn add_recording(api: &Api, show_id: u32) -> Result<u32, Outcome> {
    changed(api, show_id, Songs::add_recording).await
}

/// Does `change` to the Song list of the show `show_id`. The list changes under an edit turn, so
/// the last save of the show has each song that an answer told.
async fn changed<T>(
    api: &Api,
    show_id: u32,
    change: impl FnOnce(&Songs) -> T,
) -> Result<T, Outcome> {
    let turn = api.turn(Turn::Edit).await;
    if !api.running() {
        return Err(Outcome::Stopping);
    }
    if turn.publisher.show_id != show_id {
        return Err(Outcome::Stale);
    }
    Ok(change_list(api, change))
}

/// The most bytes of a file in one answer to a range. The browser asks for the rest, so the
/// recording of a long set does not take its full size in memory at each jump.
const MOST_PART: u64 = 16 * 1024 * 1024;

/// `GET /song/<audio hash>`: the file of the song in the Song list, in full or the one range
/// that the header `Range` asks for. Status 404 when no song has the hash or the file is gone.
pub(crate) async fn file(
    State(api): State<Arc<Api>>,
    Part(hash): Part<String>,
    headers: HeaderMap,
) -> Response {
    let song = with_hash(&api, &hash);
    let Some(path) = song.and_then(|song| song.file().map(str::to_owned)) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let range = headers
        .get(RANGE)
        .map(|range| range.to_str().unwrap_or_default().to_owned());
    tokio::task::spawn_blocking(move || read_part(&path, range.as_deref()))
        .await
        .unwrap_or_else(|error| Err(io::Error::other(error)))
        .unwrap_or_else(|_| StatusCode::NOT_FOUND.into_response())
}

/// The song of the Song list whose audio hash is `hash`.
fn with_hash(api: &Api, hash: &str) -> Option<Song> {
    let songs = api.songs.all();
    songs
        .iter()
        .find(|song| AudioHash(song.hash).to_string() == hash)
        .cloned()
}

/// `GET /song/<audio hash>/waveform`: the waveform of the song in the Song list as JSON
/// (`wire::Waveform`). Status 404 when no song has the hash or the song has no waveform.
pub(crate) async fn waveform(State(api): State<Arc<Api>>, Part(hash): Part<String>) -> Response {
    let found = match (api.song_data.clone(), with_hash(&api, &hash)) {
        (Some(support), Some(song)) => tokio::task::spawn_blocking(move || {
            song_facts::waveform(support, &api.hashes, &song)
                .and_then(|read| serde_json::to_string(&read).ok())
        })
        .await
        .ok()
        .flatten(),
        _ => None,
    };
    json_of(found)
}

/// `GET /song/<audio hash>/detail`: what each source says about the song in the Song list as JSON
/// (`wire::SongDetail`), on the grid that counts in the last picture, with no file read. Status 404 when
/// no song has the hash or the desk has no data of it.
pub(crate) async fn detail(State(api): State<Arc<Api>>, Part(hash): Part<String>) -> Response {
    let found = with_hash(&api, &hash).and_then(|song| {
        let picture = Arc::clone(&api.pictures.borrow());
        let selected = picture.selected_grids.get(&song.hash).copied();
        serde_json::to_string(picture.finds.facts.detail_of(&song.hash, selected)?).ok()
    });
    json_of(found)
}

/// The answer with the JSON `found` to a page, which has another origin. Status 404 with none.
fn json_of(found: Option<String>) -> Response {
    let any = [(ACCESS_CONTROL_ALLOW_ORIGIN, "*")];
    match found {
        Some(json) => (any, [(CONTENT_TYPE, "application/json")], json).into_response(),
        None => (StatusCode::NOT_FOUND, any).into_response(),
    }
}

/// The answer with the part `range` of the file `path`, or with the full file. Blocks: call it
/// on the blocking pool.
fn read_part(path: &str, range: Option<&str>) -> io::Result<Response> {
    let mut file = fs::File::open(path)?;
    let size = file.metadata()?.len();
    let part = match range {
        None => Some(0..size),
        Some(range) => part_of(range, size),
    };
    let Some(part) = part else {
        let range = [(CONTENT_RANGE, format!("bytes */{size}"))];
        return Ok((StatusCode::RANGE_NOT_SATISFIABLE, range).into_response());
    };
    let length = usize::try_from(part.end - part.start).map_err(io::Error::other)?;
    let mut bytes = vec![0; length];
    file.seek(SeekFrom::Start(part.start))?;
    file.read_exact(&mut bytes)?;
    let audio = [(CONTENT_TYPE, "audio/mpeg"), (ACCEPT_RANGES, "bytes")];
    if range.is_none() {
        return Ok((audio, bytes).into_response());
    }
    let range = format!("bytes {}-{}/{size}", part.start, part.end - 1);
    Ok((
        StatusCode::PARTIAL_CONTENT,
        audio,
        [(CONTENT_RANGE, range)],
        bytes,
    )
        .into_response())
}

/// The bytes that the header `Range` asks for in a file of `size` bytes, at most [`MOST_PART`]:
/// `bytes=0-1`, `bytes=100-` or, for the last 100, `bytes=-100`. `None` when it is not one range
/// with a byte of the file. A calculation.
fn part_of(range: &str, size: u64) -> Option<Range<u64>> {
    let (first, last) = range.strip_prefix("bytes=")?.split_once('-')?;
    let (start, end) = match (first, last) {
        ("", last) => (size.saturating_sub(last.parse().ok()?), size),
        (first, "") => (first.parse().ok()?, size),
        (first, last) => {
            let last: u64 = last.parse().ok()?;
            (first.parse().ok()?, last.saturating_add(1).min(size))
        }
    };
    (start < end).then(|| start..end.min(start + MOST_PART))
}

/// The files that `path` names: the files of the folder when it is a folder (a drop of files
/// gives paths of files), else the file itself.
fn files_of(path: &Path) -> io::Result<Vec<PathBuf>> {
    if !fs::metadata(path)?.is_dir() {
        return Ok(vec![path.to_owned()]);
    }
    fs::read_dir(path)?
        .map(|entry| entry.map(|entry| entry.path()))
        .collect()
}

/// `GET /song/<audio hash>/take/<number>`: a take of the song and the times in which it has its
/// things on, as JSON (`wire::OtherTake`). Status 404 when the show has no such take of the song.
pub(crate) async fn take(
    State(api): State<Arc<Api>>,
    Part((hash, number)): Part<(String, u16)>,
) -> Response {
    let picture = Arc::clone(&api.pictures.borrow());
    let found = match with_hash(&api, &hash) {
        Some(song) => tokio::task::spawn_blocking(move || {
            let data = picture.phases_of(&song.hash);
            let show = picture.source.upgrade()?;
            let (take, times) = show.take_with_times(&song.hash, data, number, &picture.patch)?;
            let (take, times) = (&*take, times.as_slice());
            serde_json::to_string(&OtherTake { take, times }).ok()
        })
        .await
        .ok()
        .flatten(),
        None => None,
    };
    json_of(found)
}

/// `GET /song/<audio hash>/light/<from>/<to>/<count>`: the light of the song at `count` times between 2 of
/// its times in ms, as JSON (`wire::SongLight`), as the show of the last picture gives it. Status 404 when
/// no song has the hash.
pub(crate) async fn light(
    State(api): State<Arc<Api>>,
    Part((hash, from, to, count)): Part<(String, u32, u32, u16)>,
) -> Response {
    let picture = Arc::clone(&api.pictures.borrow());
    let found = match with_hash(&api, &hash) {
        Some(song) => tokio::task::spawn_blocking(move || {
            let begun = Instant::now();
            let show = picture.source.upgrade()?;
            let plan = show.song_show(&song.hash, picture.phases_of(&song.hash));
            let stage = Stage {
                show,
                patch: Arc::clone(&picture.patch),
                state: picture.snapshot.performance().clone(),
            };
            let count = u64::from(count);
            let long = u64::from(to.saturating_sub(from));
            let times: Vec<Duration> = (0..count)
                .map(|at| Duration::from_millis(u64::from(from) + long * at / count))
                .collect();
            let colours = song_colours(&stage, (song.hash, plan), &times);
            let answer: Vec<SongLight> = (colours.into_iter())
                .map(|SongColours { most, few }| SongLight { most, few })
                .collect();
            let mut times = (api.song_light.lock()).unwrap_or_else(PoisonError::into_inner);
            times.count(begun.elapsed());
            drop(times);
            serde_json::to_string(&answer).ok()
        })
        .await
        .ok()
        .flatten(),
        None => None,
    };
    json_of(found)
}

/// The song of each MP3 file that `path` names, by file name. A file that it cannot read adds no
/// song, and the other files go on: the first one that failed is the second part of the answer.
/// A file that is not an MP3 file adds no song. Blocks: call it on the blocking pool.
fn read_path(hashes: &Hashes, path: &Path) -> (Vec<Song>, Option<Unread>) {
    let mut files = match files_of(path) {
        Ok(files) => files,
        Err(error) => {
            let unread = Unread {
                path: path.to_owned(),
                error,
            };
            return (Vec::new(), Some(unread));
        }
    };
    files.retain(|file| is_audio(file));
    files.sort();
    let mut songs = Vec::new();
    let mut failure = None;
    for file in files {
        match song_of(hashes, &file) {
            Ok(song) => songs.push(song),
            Err(error) => {
                failure.get_or_insert(Unread { path: file, error });
            }
        }
    }
    (songs, failure)
}

/// Whether the file is an audio file that the desk knows: an MP3 file.
fn is_audio(file: &Path) -> bool {
    file.is_file() && is_mp3(file)
}

/// Whether the name of `file` is the one of an MP3 file.
pub(crate) fn is_mp3(file: &Path) -> bool {
    file.extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("mp3"))
}

/// The songs as the picture sends them, each on the grid that counts while the operator selected
/// `selected`.
pub(crate) fn views<'a>(
    songs: &'a [Song],
    facts: &'a SongFacts,
    selected: &SelectedGrids,
) -> Vec<wire::Song<'a>> {
    const NONE: &wire::SongData = &wire::SongData::None;
    const READING: &wire::SongData = &wire::SongData::Reading;
    songs
        .iter()
        .map(|song| {
            let read = facts.songs.get(&song.hash);
            let selected = selected.get(&song.hash).copied();
            // A recording has no file, so no program has data of it.
            let unread = if facts.reads && song.file().is_some() {
                READING
            } else {
                NONE
            };
            wire::Song {
                path: song.file(),
                hash: AudioHash(song.hash),
                title: &song.title,
                artist: &song.artist,
                length: song.length,
                grids: &song.grids,
                // the bars on which the show of the song counts, once the desk read its data
                grid: match read {
                    Some(read) => read.grid(selected),
                    None => {
                        let all: Vec<_> = song.grids.all().collect();
                        SelectedGrid::counts(selected, &all).copied()
                    }
                },
                all_grids: read.map_or_else(Vec::new, |read| read.all_grids(selected)),
                check_grid: read.is_some_and(|read| read.must_check(selected)),
                data: read.map_or(unread, |read| read.data(selected)),
            }
        })
        .collect()
}

/// The song of the file `file`: its path, its audio hash, its title (the title in its tag, or
/// the name of the file when the tag has no title), its length and no beat grid.
fn song_of(hashes: &Hashes, file: &Path) -> io::Result<Song> {
    let invalid = || io::Error::new(io::ErrorKind::InvalidData, "the path is not UTF-8 text");
    let path = file.to_str().ok_or_else(invalid)?;
    let name = file
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(invalid)?;
    let read = hashes.of(path)?;
    Ok(Song {
        path: path.to_owned(),
        hash: read.hash,
        title: read.title.unwrap_or_else(|| name.to_owned()),
        artist: read.artist.unwrap_or_default(),
        length: read.length,
        grids: BeatGrids::default(),
    })
}

#[cfg(debug_assertions)]
pub(crate) use debug::routes;

/// A release build has no debug route.
#[cfg(not(debug_assertions))]
pub(crate) fn routes(
    routes: axum::Router<std::sync::Arc<crate::Api>>,
) -> axum::Router<std::sync::Arc<crate::Api>> {
    routes
}

/// The debug route that stands in for the folder dialog (A 163).
#[cfg(debug_assertions)]
mod debug {
    use super::Outcome;
    use crate::Api;
    use axum::Router;
    use axum::extract::State;
    use axum::http::StatusCode;
    use axum::response::{IntoResponse, Response};
    use axum::routing::post;
    use std::sync::Arc;

    pub(crate) fn routes(routes: Router<Arc<Api>>) -> Router<Arc<Api>> {
        routes.route("/test/add-folder", post(add_folder))
    }

    /// `POST /test/add-folder`: the body is the path of a folder. Status 200 when the engine
    /// read each audio file of it, else another status and the reason as the body.
    async fn add_folder(State(api): State<Arc<Api>>, folder: String) -> Response {
        let show_id = api.pictures.borrow().show_id;
        match super::add_folder(&api, folder, show_id).await {
            Outcome::Stale => StatusCode::CONFLICT.into_response(),
            Outcome::Added => StatusCode::OK.into_response(),
            Outcome::Unread(unread) => {
                (StatusCode::UNPROCESSABLE_ENTITY, unread.to_string()).into_response()
            }
            Outcome::Stopping => {
                (StatusCode::SERVICE_UNAVAILABLE, "the engine is stopping").into_response()
            }
            Outcome::Failed => (
                StatusCode::INTERNAL_SERVER_ERROR,
                "the work on the folder failed",
            )
                .into_response(),
        }
    }
}
