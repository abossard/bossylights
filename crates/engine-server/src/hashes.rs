//! The audio hash of the file at a path, and the load that it reports (SONG-FINGERPRINT-CACHE).
//!
//! ```text
//! AudioHash { path } --> worker --> blocking pool: file change time known? --yes--> the hash
//!                                                          |no
//!                                                          +--> read the file, hash it, keep it
//!                                                               by path and file change time,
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

/// The hash that the engine made for a path, and the file change time that it was made at.
struct Known {
    changed: SystemTime,
    hash: [u8; 32],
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

    /// The audio hash of the file at `path`. It asks the file system for the file change time
    /// and reads the file only when `path` or its file change time is new. Blocks: call it on the
    /// blocking pool.
    pub(crate) fn of(&self, path: &str) -> io::Result<[u8; 32]> {
        let changed = fs::metadata(path)?.modified()?;
        if let Some(known) = self.known().get(path)
            && known.changed == changed
        {
            return Ok(known.hash);
        }
        let begun = Instant::now();
        let hash = song_fingerprint::audio_hash(&fs::read(path)?);
        let time = u64::try_from(begun.elapsed().as_micros()).unwrap_or(u64::MAX);
        self.known()
            .insert(path.to_owned(), Known { changed, hash });
        self.times
            .send_modify(|times| *times = times.iter().copied().chain([time]).collect());
        Ok(hash)
    }

    fn known(&self) -> std::sync::MutexGuard<'_, HashMap<String, Known>> {
        self.known.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
