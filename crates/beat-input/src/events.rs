//! The list of what came to the decks, and of what the operator did in the window and on a MIDI controller, in
//! 1 order: the file has it, and a test plays it again ([`play`], [`Entry::came`]).
//!
//! ```text
//! a connection, the songs of the files, the open song --> VirtualDj --> EventLog --> thread "deck events" --> file
//! file --> read --> play --> the same calls of another VirtualDj
//! ```
//!
//! The file is there from the first connection on. It has the bytes as VirtualDJ sent them, so it also
//! has the paths of the songs. A disk that refuses it ends the list, and nothing waits for it.

use crate::{Connection, VirtualDj};
use engine_core::SourceBeat;
use flate2::Compression;
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// The files that the folder keeps.
const KEPT: usize = 10;
/// The longest time that an event waits for the disk.
const FLUSH: Duration = Duration::from_secs(1);
const START: &str = "decks-";
const END: &str = ".jsonl.gz";

/// One line of the file.
#[derive(Debug, Serialize, Deserialize)]
pub struct Entry {
    /// The engine time in ns.
    at: i64,
    #[serde(flatten)]
    event: Event,
}

/// What came. A connection has its number.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Event {
    Opens(u64),
    /// Each character is 1 byte, because a read can end inside a letter.
    Says(u64, String),
    Closes(u64),
    /// The audio hash of the song at each path, as [`VirtualDj::songs`] takes it.
    Songs(Vec<(String, Option<[u8; 32]>)>),
    /// The open song.
    Open(Option<[u8; 32]>),
    /// A request of the window that changes something, as the window sent it. A press on a MIDI controller is
    /// here as the request of the window that does the same.
    Press(String),
}

/// What came from outside the desk. The other events follow from it.
#[derive(Debug, PartialEq, Eq)]
pub enum Came {
    /// The bytes of VirtualDJ.
    Bytes(Vec<u8>),
    /// A request of the window.
    Press(String),
}

impl Entry {
    /// What came from outside, with its engine time in ns. A desk that gets the same show file, song files
    /// and these events, each at its time, sends the same DMX values.
    pub fn came(self) -> Option<(i64, Came)> {
        let came = match self.event {
            Event::Says(_, text) => Came::Bytes(bytes_of(&text)),
            Event::Press(text) => Came::Press(text),
            Event::Opens(_) | Event::Closes(_) | Event::Songs(_) | Event::Open(_) => return None,
        };
        Some((self.at, came))
    }
}

/// The bytes of [`Event::Says`].
fn bytes_of(text: &str) -> Vec<u8> {
    (text.chars())
        .filter_map(|byte| u8::try_from(byte).ok())
        .collect()
}

impl Event {
    pub(crate) fn says(connection: u64, bytes: &[u8]) -> Self {
        Self::Says(connection, bytes.iter().copied().map(char::from).collect())
    }
}

/// The way to the file. Dropping it writes the last events.
pub struct EventLog {
    entries: Option<Sender<Entry>>,
    writer: Option<JoinHandle<()>>,
    /// The engine time at `begun`, in ns.
    start: i64,
    begun: Instant,
}

impl EventLog {
    /// Writes a new file in `folder`. The engine time is `now`, in ns.
    pub fn start(folder: PathBuf, now: i64) -> io::Result<Self> {
        let (entries, waiting) = channel();
        let writer = thread::Builder::new()
            .name("deck events".into())
            .spawn(move || {
                if let Err(error) = write(&folder, &waiting) {
                    eprintln!("bossylights-engine: no list of the deck events: {error}");
                }
            })?;
        Ok(Self {
            entries: Some(entries),
            writer: Some(writer),
            start: now,
            begun: Instant::now(),
        })
    }

    /// Adds `event`, which came at the engine time `at` in ns, or now.
    pub(crate) fn add(&self, at: Option<i64>, event: Event) {
        let now = || {
            let since = i64::try_from(self.begun.elapsed().as_nanos()).unwrap_or(i64::MAX);
            self.start.saturating_add(since)
        };
        if let Some(entries) = &self.entries {
            let at = at.unwrap_or_else(now);
            let _ = entries.send(Entry { at, event }); // the thread ended with the disk
        }
    }
}

impl Drop for EventLog {
    fn drop(&mut self) {
        drop(self.entries.take());
        if let Some(writer) = self.writer.take() {
            let _ = writer.join();
        }
    }
}

/// Writes `entries` until nobody gives them.
fn write(folder: &Path, entries: &Receiver<Entry>) -> io::Result<()> {
    let mut before = Vec::new();
    loop {
        let Ok(entry) = entries.recv() else {
            return Ok(());
        };
        let opens = matches!(entry.event, Event::Opens(_));
        before.push(entry);
        if opens {
            break;
        }
    }
    let mut file = GzEncoder::new(create(folder)?, Compression::fast());
    let line = |file: &mut GzEncoder<File>, entry: &Entry| {
        writeln!(file, "{}", serde_json::to_string(entry)?)
    };
    for entry in &before {
        line(&mut file, entry)?;
    }
    file.flush()?;
    while let Ok(entry) = entries.recv() {
        line(&mut file, &entry)?;
        let until = Instant::now() + FLUSH;
        while let Ok(entry) = entries.recv_timeout(until.saturating_duration_since(Instant::now()))
        {
            line(&mut file, &entry)?;
        }
        file.flush()?;
    }
    file.finish().map(drop)
}

/// A new file in `folder`, which then has the newest [`KEPT`] files.
fn create(folder: &Path) -> io::Result<File> {
    fs::create_dir_all(folder)?;
    let unix = SystemTime::now().duration_since(UNIX_EPOCH);
    let name = format!("{START}{}{END}", unix.unwrap_or_default().as_millis());
    let file = File::create(folder.join(name))?;
    let mut files: Vec<PathBuf> = fs::read_dir(folder)?
        .filter_map(|entry| Some(entry.ok()?.path()))
        .filter(|path| {
            let name = path.file_name().and_then(|name| name.to_str());
            name.is_some_and(|name| name.starts_with(START) && name.ends_with(END))
        })
        .collect();
    files.sort_unstable();
    let old = files.len().saturating_sub(KEPT);
    files.iter().take(old).try_for_each(fs::remove_file)?;
    Ok(file)
}

/// The events of the file at `path`, up to the first one that is not complete: an engine that
/// stopped suddenly leaves a part of a line.
pub fn read(path: &Path) -> io::Result<impl Iterator<Item = Entry>> {
    let lines = BufReader::new(GzDecoder::new(File::open(path)?)).lines();
    Ok(lines.map_while(|line| serde_json::from_str(&line.ok()?).ok()))
}

/// Gives `virtualdj` each event of `entries` in its order, and adds the beats to `beats`. A press changes no
/// deck.
pub fn play(
    entries: impl IntoIterator<Item = Entry>,
    virtualdj: &VirtualDj,
    beats: &mut Vec<SourceBeat>,
) {
    let mut connections = HashMap::new();
    for Entry { at, event } in entries {
        match event {
            Event::Opens(number) => {
                connections.insert(number, Connection::of(virtualdj));
            }
            Event::Says(number, text) => {
                let bytes = bytes_of(&text);
                if let Some(connection) = connections.get_mut(&number) {
                    connection.push(at, &bytes, beats);
                }
            }
            Event::Closes(number) => {
                connections.remove(&number);
            }
            Event::Songs(songs) => {
                virtualdj.songs(songs.into_iter().map(|(path, song)| (path.into(), song)));
            }
            Event::Open(song) => virtualdj.open(song),
            Event::Press(_) => {}
        }
    }
}
