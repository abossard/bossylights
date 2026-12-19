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
//! The list is outside `engine-core`. Neither the tick thread nor the API thread reads a folder
//! or a file. The audio files are MP3 files: the audio hash reads only these.

use crate::hashes::Hashes;
use crate::{Api, Turn};
use show_file::Song;
use std::fmt;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::sync::watch;
use wire::{AudioHash, OpenSong};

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
    /// The engine stopped before it added the songs.
    Stopping,
    /// The work on the blocking pool failed.
    Failed,
}

/// The songs of the desk, in the order that it got them, and the open song (SONG-OPEN). The list
/// only grows, so the place of a song in it names the song for as long as the engine runs.
pub(crate) struct Songs {
    list: watch::Sender<Arc<[Song]>>,
    open: watch::Sender<OpenSong>,
}

impl Songs {
    pub(crate) fn new(songs: Vec<Song>) -> Self {
        Self {
            list: watch::channel(songs.into()).0,
            open: watch::channel(OpenSong::default()).0,
        }
    }

    /// The songs now. The receiver sees each change.
    pub(crate) fn watch(&self) -> watch::Receiver<Arc<[Song]>> {
        self.list.subscribe()
    }

    /// The songs now.
    pub(crate) fn all(&self) -> Arc<[Song]> {
        Arc::clone(&self.list.borrow())
    }

    /// The open song now. The receiver sees each change.
    pub(crate) fn watch_open(&self) -> watch::Receiver<OpenSong> {
        self.open.subscribe()
    }

    /// The open song now.
    pub(crate) fn open(&self) -> OpenSong {
        *self.open.borrow()
    }

    /// Opens the song at place `song` of the list, with its Playhead at the start. It replaces the
    /// open song before it. Whether the list has such a song. The show file keeps no open song.
    pub(crate) fn open_at(&self, song: u32) -> bool {
        let listed = usize::try_from(song).is_ok_and(|song| song < self.list.borrow().len());
        if listed {
            let next = OpenSong {
                song: Some(song),
                playhead: 0,
            };
            self.open.send_if_modified(|open| {
                let changed = *open != next;
                *open = next;
                changed
            });
        }
        listed
    }

    /// Adds each song of `found`, in order, that has an audio hash that no song of the list
    /// has. Whether the list changed.
    fn add(&self, found: Vec<Song>) -> bool {
        self.list.send_if_modified(|list| {
            let mut next = list.to_vec();
            for song in found {
                if next.iter().all(|each| each.hash != song.hash) {
                    next.push(song);
                }
            }
            let changed = next.len() != list.len();
            if changed {
                *list = next.into();
            }
            changed
        })
    }
}

/// Adds each MP3 file of `path` to the Song list of `api`, as [`read_path`] and
/// [`Songs::add`] say. The files are read on the blocking pool. The list changes under an edit
/// turn, so the last save of the show has each song that an answer told.
pub(crate) async fn add_folder(api: &Arc<Api>, path: String) -> Outcome {
    let reading = Arc::clone(api);
    let read =
        tokio::task::spawn_blocking(move || read_path(&reading.hashes, Path::new(&path))).await;
    let Ok((found, unread)) = read else {
        return Outcome::Failed;
    };
    let _turn = api.turn(Turn::Edit).await;
    if !api.running() {
        return Outcome::Stopping;
    }
    if api.songs.add(found) {
        let songs = api.songs.all();
        api.patch.send_if_modified(|kept| kept.follow_songs(&songs));
    }
    unread.map_or(Outcome::Added, Outcome::Unread)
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
    file.is_file()
        && file
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("mp3"))
}

/// The songs as the picture sends them.
pub(crate) fn views(songs: &[Song]) -> Vec<wire::Song<'_>> {
    songs
        .iter()
        .map(|song| wire::Song {
            path: &song.path,
            hash: AudioHash(song.hash),
            title: &song.title,
            length: song.length,
            beats: &song.beats,
        })
        .collect()
}

/// The song of the file `file`: its path, its audio hash, its title (the title in its tag, or
/// the name of the file when the tag has no title), its length and no beats.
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
        length: read.length,
        beats: Vec::new(),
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
        match super::add_folder(&api, folder).await {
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
