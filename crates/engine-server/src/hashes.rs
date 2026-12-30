//! The audio hash, the title and the length of the file at a path, and the load that it reports
//! (SONG-FINGERPRINT-CACHE, SONG-TITLE-LENGTH).
//!
//! ```text
//! AudioHash { path } --> worker --> blocking pool: file change time known? --yes--> the read
//!                                                          |no
//!                                                          +--> read the file once: hash, title and length,
//!                                                               keep them by path and file change time,
//!                                                               count its time in the load --> watch --> each picture
//! ```
//!
//! Neither the tick thread nor the API thread reads a file or hashes it. A path whose file
//! change time is the same as at the last hash reads no file.

use measure::{Summary, Times};
use std::collections::HashMap;
use std::fs;
use std::io;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant, SystemTime};
use tokio::sync::watch;

/// What the engine read from the file at a path.
#[derive(Clone)]
pub(crate) struct Read {
    /// The audio hash.
    pub(crate) hash: [u8; 32],
    /// The title in the ID3v2 tag, if the file has one.
    pub(crate) title: Option<String>,
    /// The artist in the ID3v2 tag, if the file has one.
    pub(crate) artist: Option<String>,
    /// The length of the audio in ms.
    pub(crate) length: u32,
}

/// What the engine read for a path, and the file change time that it read it at.
struct Known {
    changed: SystemTime,
    read: Read,
}

/// The hashes that the engine made, and the time of each one.
pub(crate) struct Hashes {
    known: Mutex<HashMap<String, Known>>,
    /// The time of each hash that was made.
    times: Mutex<Times>,
    /// The summary of `times`, `None` until the first hash.
    load: watch::Sender<Option<Summary>>,
}

impl Hashes {
    pub(crate) fn new() -> Self {
        Self {
            known: Mutex::new(HashMap::new()),
            times: Mutex::new(Times::ZERO),
            load: watch::channel(None).0,
        }
    }

    /// The summary of the time of each hash that was made. The receiver sees each new one.
    pub(crate) fn load(&self) -> watch::Receiver<Option<Summary>> {
        self.load.subscribe()
    }

    /// The summary of the time of each hash that was made until now.
    pub(crate) fn made_load(&self) -> Option<Summary> {
        *self.load.borrow()
    }

    /// The audio hash, the title and the length of the file at `path`. It asks the file system
    /// for the file change time and reads the file only when `path` or its file change time is
    /// new. Blocks: call it on the blocking pool.
    pub(crate) fn of(&self, path: &str) -> io::Result<Read> {
        let changed = fs::metadata(path)?.modified()?;
        if let Some(known) = self.known().get(path)
            && known.changed == changed
        {
            return Ok(known.read.clone());
        }
        let begun = Instant::now();
        let bytes = fs::read(path)?;
        let found = song_fingerprint::fingerprint(&bytes);
        let read = Read {
            hash: found.hash,
            title: found.title.map(|title| title.to_string()),
            artist: found.artist.map(|artist| artist.to_string()),
            length: found.length,
        };
        let time = begun.elapsed();
        self.known().insert(
            path.to_owned(),
            Known {
                changed,
                read: read.clone(),
            },
        );
        self.count_load(time);
        Ok(read)
    }

    /// Counts the `time` of one hash and tells the pictures.
    fn count_load(&self, time: Duration) {
        let mut times = self.times.lock().unwrap_or_else(PoisonError::into_inner);
        times.count(time);
        self.load.send_replace(times.summary());
    }

    fn known(&self) -> std::sync::MutexGuard<'_, HashMap<String, Known>> {
        self.known.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
