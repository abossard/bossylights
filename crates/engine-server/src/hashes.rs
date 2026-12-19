//! The audio hash, the title and the length of the file at a path, and the load that it reports
//! (SONG-FINGERPRINT-CACHE, SONG-TITLE-LENGTH).
//!
//! ```text
//! AudioHash { path } --> worker --> blocking pool: file change time known? --yes--> the read
//!                                                          |no
//!                                                          +--> read the file once: hash, title and length,
//!                                                               keep them by path and file change time,
//!                                                               add its time to the load --> watch --> each picture
//! ```
//!
//! Neither the tick thread nor the API thread reads a file or hashes it. A path whose file
//! change time is the same as at the last hash reads no file.

use std::collections::HashMap;
use std::fs;
use std::io;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Instant, SystemTime};
use tokio::sync::watch;

/// What the engine read from the file at a path.
#[derive(Clone)]
pub(crate) struct Read {
    /// The audio hash.
    pub(crate) hash: [u8; 32],
    /// The title in the ID3v2 tag, if the file has one.
    pub(crate) title: Option<String>,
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
    /// The time of each hash that was made, in microseconds, in order.
    times: watch::Sender<Arc<[u64]>>,
}

impl Hashes {
    pub(crate) fn new() -> Self {
        Self {
            known: Mutex::new(HashMap::new()),
            times: watch::channel(Arc::from([])).0,
        }
    }

    /// The time of each hash that was made, newest last. The receiver sees each new one.
    pub(crate) fn times(&self) -> watch::Receiver<Arc<[u64]>> {
        self.times.subscribe()
    }

    /// The time of each hash that was made until now.
    pub(crate) fn made(&self) -> Arc<[u64]> {
        Arc::clone(&self.times.borrow())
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
            length: found.length,
        };
        let time = u64::try_from(begun.elapsed().as_micros()).unwrap_or(u64::MAX);
        self.known().insert(
            path.to_owned(),
            Known {
                changed,
                read: read.clone(),
            },
        );
        self.times
            .send_modify(|times| *times = times.iter().copied().chain([time]).collect());
        Ok(read)
    }

    fn known(&self) -> std::sync::MutexGuard<'_, HashMap<String, Known>> {
        self.known.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
