//! The audio hash, the title and the length of the file at a path, and the load that it reports
//! (SONG-FINGERPRINT-CACHE, SONG-TITLE-LENGTH). It has the 1 state of each song file: table 3 of
//! `design/round4/DJ-STATES.md`.
//!
//! ```text
//! a song --> blocking pool: file change time known? --yes--> the read
//!                                 |no
//!                                 +--> read the file once: hash, title and length,
//!                                      keep them by path and file change time,
//!                                      count its time in the load --> watch --> each picture
//! the files of the decks, a file of the song data --> thread "song file" of each read --> the same
//! ```
//!
//! Neither the tick thread nor the API thread reads a file or hashes it. A path whose file
//! change time is the same as at the last hash reads no file.
//!
//! A read waits when macOS asks the operator whether the app may use the folder of the file, or when a
//! disk is slow or gone. It holds only its own thread. The engine does not wait for it when it ends.

use crate::file_waits::TELL_AFTER;
use measure::{Summary, Times};
use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::Path;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant, SystemTime};
use tokio::sync::watch;

/// A file that no deck has, and that Record live waits for, is read again so long after a read that gave
/// an error: its disk can come back, but nobody plays it now.
const AGAIN_AFTER: Duration = Duration::from_secs(10);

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

/// The desk cannot read the file.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Unread;

/// What the engine read for a path.
struct Known {
    /// The file change time that it read it at.
    changed: SystemTime,
    /// The number of the read. A later read has a higher number.
    number: u64,
    read: Read,
}

/// Who needs a file now.
#[derive(Clone, Copy, PartialEq)]
enum By {
    Deck,
    RecordLive,
    SongData,
}

/// 1 file.
#[derive(Default)]
struct SongFile {
    /// `None` until the first answer.
    last: Option<Result<Known, Unread>>,
    /// The start of the oldest read with no answer.
    since: Option<Instant>,
    /// The start of the last read.
    began: Option<Instant>,
    on_deck: bool,
    for_take: bool,
    for_data: bool,
}

impl SongFile {
    /// `by` needs the file at `now`. Whether a read starts: it also finds a change of the file. A read
    /// with no answer holds the next one, but not when a deck gets the file and the read is late.
    fn needed(&mut self, by: By, now: Instant) -> bool {
        let needs = match by {
            By::Deck => &mut self.on_deck,
            By::RecordLive => &mut self.for_take,
            By::SongData => &mut self.for_data,
        };
        let gets = !std::mem::replace(needs, true);
        let again = by == By::Deck && gets && self.is_late(now);
        let is_recent = |began| now.saturating_duration_since(began) < AGAIN_AFTER;
        let failed = matches!(self.last, Some(Err(Unread))) && self.began.is_some_and(is_recent);
        let first = self.since.is_none() && !(by == By::RecordLive && failed);
        if first || again {
            self.since = self.since.or(Some(now));
            self.began = Some(now);
        }
        first || again
    }

    /// The answer of a read. The song of a later read stays, and an error takes no song away.
    fn answers(&mut self, answer: Result<Known, Unread>) {
        self.since = None;
        let keeps = match (&self.last, &answer) {
            (Some(Ok(last)), Ok(known)) => last.number > known.number,
            (Some(Ok(_)), Err(Unread)) => true,
            (Some(Err(Unread)) | None, _) => false,
        };
        if !keeps {
            self.last = Some(answer);
        }
    }

    /// Whether the desk has no song of the file, and waits longer than a disk that works needs.
    fn is_late(&self, now: Instant) -> bool {
        let late = |since| now.saturating_duration_since(since) >= TELL_AFTER;
        !matches!(self.last, Some(Ok(_))) && self.since.is_some_and(late)
    }

    fn hash(&self) -> Option<Result<[u8; 32], Unread>> {
        let last = self.last.as_ref()?;
        Some(
            last.as_ref()
                .map(|known| known.read.hash)
                .map_err(|_| Unread),
        )
    }
}

#[derive(Default)]
struct Files {
    files: HashMap<Arc<str>, SongFile>,
    /// How many reads began.
    reads: u64,
    /// How many late files of the song data got their answer.
    came: u64,
}

/// The song files, and the time of each hash.
pub(crate) struct Hashes {
    files: Mutex<Files>,
    /// Each answer of a read.
    answered: Condvar,
    /// The time of each hash that was made.
    times: Mutex<Times>,
    /// The summary of `times`, `None` until the first hash.
    load: watch::Sender<Option<Summary>>,
}

impl Hashes {
    pub(crate) fn new() -> Self {
        Self {
            files: Mutex::default(),
            answered: Condvar::new(),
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
        let number = {
            let mut files = self.files();
            files.reads += 1;
            files.reads
        };
        let changed = fs::metadata(path)?.modified()?;
        if let Some(Some(Ok(known))) = self.files().files.get(path).map(|file| &file.last)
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
        self.count_load(begun.elapsed());
        let known = Known {
            changed,
            number,
            read: read.clone(),
        };
        self.answers(path, Ok(known));
        Ok(read)
    }

    /// The decks have the files `decks` now, and Record live waits for the files `takes`. Reads them again.
    pub(crate) fn on_decks(self: &Arc<Self>, decks: &[Arc<str>], takes: &[Arc<str>]) {
        let mut files = self.files();
        for (path, file) in &mut files.files {
            file.on_deck &= decks.contains(path);
            file.for_take &= takes.contains(path);
        }
        for (paths, by) in [(decks, By::Deck), (takes, By::RecordLive)] {
            for path in paths {
                self.need(&mut files, path, by);
            }
        }
    }

    /// The audio hash of the file at `path`. `None` until its first answer.
    pub(crate) fn hash_of(&self, path: &str) -> Option<Result<[u8; 32], Unread>> {
        self.files().files.get(path)?.hash()
    }

    /// The audio hash of the file at `path` as it is now, for the song data. It waits for the read, but not
    /// longer than a disk that works needs. `None` for a file that is late or that the desk cannot read.
    /// While a file of a folder is late, the desk reads no other one of this folder: each would wait for
    /// the same thing.
    pub(crate) fn hash_soon(self: &Arc<Self>, path: &str) -> Option<[u8; 32]> {
        let folder = |path: &str| Path::new(path).parent().map(Path::to_owned);
        let mut files = self.files();
        let now = Instant::now();
        let mut late = files.files.iter().filter(|(_, file)| file.is_late(now));
        if late.any(|(late, _)| folder(late) == folder(path)) {
            return None;
        }
        self.need(&mut files, &path.into(), By::SongData);
        let waits =
            |files: &mut Files| (files.files.get(path)).is_some_and(|file| file.since.is_some());
        let (files, _) = (self.answered)
            .wait_timeout_while(files, TELL_AFTER, waits)
            .unwrap_or_else(PoisonError::into_inner);
        files.files.get(path)?.hash()?.ok()
    }

    /// The song data gets read again and needs no file up to now. Gives how many late files got
    /// their answer.
    pub(crate) fn data_again(&self) -> u64 {
        let mut files = self.files();
        files
            .files
            .values_mut()
            .for_each(|file| file.for_data = false);
        files.came
    }

    /// How many late files of the song data got their answer up to now.
    pub(crate) fn came(&self) -> u64 {
        self.files().came
    }

    /// The files that the desk needs and waits for.
    pub(crate) fn late(&self) -> Vec<Arc<str>> {
        let now = Instant::now();
        let files = self.files();
        let late = (files.files.iter()).filter(|(_, file)| {
            (file.on_deck || file.for_take || file.for_data) && file.is_late(now)
        });
        late.map(|(path, _)| Arc::clone(path)).collect()
    }

    /// `by` needs the file at `path` now.
    fn need(self: &Arc<Self>, files: &mut Files, path: &Arc<str>, by: By) {
        let file = files.files.entry(Arc::clone(path)).or_default();
        if !file.needed(by, Instant::now()) {
            return;
        }
        let (hashes, of) = (Arc::clone(self), Arc::clone(path));
        let thread = thread::Builder::new().name("song file".into());
        let began = thread.spawn(move || match hashes.of(&of) {
            // the song is there, also when the file did not change
            Ok(_) => hashes.ends(&of),
            Err(_) => hashes.answers(&of, Err(Unread)),
        });
        if began.is_err() {
            file.answers(Err(Unread));
        }
    }

    fn answers(&self, path: &str, answer: Result<Known, Unread>) {
        self.end(path, |file| file.answers(answer));
    }

    fn ends(&self, path: &str) {
        self.end(path, |file| file.since = None);
    }

    fn end(&self, path: &str, end: impl FnOnce(&mut SongFile)) {
        let mut files = self.files();
        let file = files.files.entry(path.into()).or_default();
        let late = file.for_data && file.is_late(Instant::now());
        end(file);
        files.came += u64::from(late);
        self.answered.notify_all();
    }

    /// Counts the `time` of one hash and tells the pictures.
    fn count_load(&self, time: Duration) {
        let mut times = self.times.lock().unwrap_or_else(PoisonError::into_inner);
        times.count(time);
        self.load.send_replace(times.summary());
    }

    fn files(&self) -> MutexGuard<'_, Files> {
        self.files.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[cfg(test)]
mod tests {
    use super::{By, Hashes, Known, Read, SongFile, Unread};
    use std::fs::{self, File, Permissions};
    use std::os::unix::fs::PermissionsExt;
    use std::path::Path;
    use std::process::Command;
    use std::sync::Arc;
    use std::time::{Duration, Instant, SystemTime};

    /// What can happen to a file. Each answer has the number of its read.
    #[derive(Clone, Copy, Debug)]
    enum Does {
        DeckGets,
        /// A deck has the file, at the next look.
        DeckHas,
        DeckLoses,
        /// Record live waits for the file, at this look.
        TakeWaits,
        SongComes(u64),
        ErrorComes,
        /// So many ms go by.
        Wait(u64),
    }
    use Does::{DeckGets, DeckHas, DeckLoses, ErrorComes, SongComes, TakeWaits, Wait};

    /// Table 3 of `design/round4/DJ-STATES.md`. After the steps: the number of the read whose song the
    /// desk has or the error, how many reads began, and whether the window names the file.
    #[test]
    fn a_file_reads_until_its_first_answer_and_keeps_its_song() {
        type Song = Option<Result<u64, Unread>>;
        type Case<'a> = (&'a [Does], (Song, usize, bool));
        const ERROR: Song = Some(Err(Unread));
        const fn song(number: u64) -> Song {
            Some(Ok(number))
        }
        let cases: [Case<'_>; 21] = [
            // not read
            (&[], (None, 0, false)),
            (&[SongComes(1)], (song(1), 0, false)),
            (&[ErrorComes], (ERROR, 0, false)),
            // reads
            (&[DeckGets], (None, 1, false)),
            (&[DeckGets, DeckHas], (None, 1, false)),
            (
                &[DeckGets, Wait(499), DeckLoses, DeckGets],
                (None, 1, false),
            ),
            (&[DeckGets, Wait(500), DeckHas], (None, 1, true)),
            (&[DeckGets, Wait(500), DeckLoses, DeckGets], (None, 2, true)),
            (&[DeckGets, SongComes(1)], (song(1), 1, false)),
            (&[DeckGets, ErrorComes], (ERROR, 1, false)),
            (&[DeckGets, DeckLoses, SongComes(1)], (song(1), 1, false)),
            // known: each look finds a change of the file, and the old song counts until then
            (&[SongComes(1), DeckGets, Wait(500)], (song(1), 1, false)),
            (&[SongComes(1), DeckGets, SongComes(2)], (song(2), 1, false)),
            (&[SongComes(2), SongComes(1)], (song(2), 0, false)),
            (&[SongComes(1), ErrorComes], (song(1), 0, false)),
            // not known
            (&[DeckGets, ErrorComes, DeckHas], (ERROR, 2, false)),
            (&[ErrorComes, SongComes(1)], (song(1), 0, false)),
            // not known, and only Record live waits for it
            (
                &[TakeWaits, ErrorComes, Wait(9_999), TakeWaits],
                (ERROR, 1, false),
            ),
            (
                &[TakeWaits, ErrorComes, Wait(10_000), TakeWaits],
                (ERROR, 2, false),
            ),
            (&[TakeWaits, ErrorComes, DeckGets], (ERROR, 2, false)),
            (&[TakeWaits, Wait(500), DeckGets], (None, 2, true)),
        ];
        for (steps, expected) in cases {
            let (mut file, mut now, mut reads) = (SongFile::default(), Instant::now(), 0);
            for step in steps {
                match *step {
                    DeckGets | DeckHas => reads += usize::from(file.needed(By::Deck, now)),
                    DeckLoses => file.on_deck = false,
                    TakeWaits => reads += usize::from(file.needed(By::RecordLive, now)),
                    SongComes(number) => file.answers(Ok(Known {
                        changed: SystemTime::UNIX_EPOCH,
                        number,
                        read: Read {
                            hash: [0; 32],
                            title: None,
                            artist: None,
                            length: 0,
                        },
                    })),
                    ErrorComes => file.answers(Err(Unread)),
                    Wait(ms) => now += Duration::from_millis(ms),
                }
            }
            let last = file.last.as_ref();
            let has = last.map(|last| last.as_ref().map(|known| known.number).map_err(|_| Unread));
            assert_eq!((has, reads, file.is_late(now)), expected, "{steps:?}");
        }
    }

    /// To open a pipe waits until another program writes to it, as while macOS asks the operator whether
    /// the app may use the folder.
    #[test]
    fn a_deck_that_gets_a_late_file_again_reads_it_again() {
        let folder = tempfile::tempdir().unwrap();
        let path: Arc<str> = folder.path().join("song.mp3").to_str().unwrap().into();
        assert!(
            Command::new("mkfifo")
                .arg(&*path)
                .status()
                .unwrap()
                .success()
        );
        let hashes = Arc::new(Hashes::new());
        let until = |done: &dyn Fn() -> bool| {
            while !done() {
                std::thread::sleep(Duration::from_millis(5));
            }
        };
        hashes.on_decks(&[Arc::clone(&path)], &[]);
        until(&|| hashes.late() == [Arc::clone(&path)]);
        fs::remove_file(&*path).unwrap();
        fs::write(&*path, [0; 9]).unwrap();
        hashes.on_decks(&[Arc::clone(&path)], &[]);
        assert_eq!(hashes.hash_of(&path), None, "the first read still waits");
        hashes.on_decks(&[], &[]);
        hashes.on_decks(&[Arc::clone(&path)], &[]);
        until(&|| matches!(hashes.hash_of(&path), Some(Ok(_))));
        assert_eq!(hashes.late(), []);
    }

    #[test]
    fn a_known_file_is_not_read_and_a_new_change_time_hashes_again() {
        let song = Path::new(env!("CARGO_MANIFEST_DIR")).join(
            "../../.music/Sofi Tukker - Purple Hat (Adam Sellouk & Doriann Extended Remix) 2025 [125 A Major].mp3",
        );
        let folder = tempfile::tempdir().expect("the folder of the copy");
        let copy = folder.path().join("copy.mp3");
        fs::copy(&song, &copy).unwrap_or_else(|error| panic!("{}: {error}", song.display()));
        let expected = song_fingerprint::fingerprint(&fs::read(&song).unwrap()).hash;
        let hashes = Hashes::new();
        let read = || hashes.of(copy.to_str().unwrap()).unwrap().hash;
        let count = || hashes.made_load().map_or(0, |load| load.count);

        assert_eq!((read(), count()), (expected, 1), "the first read");

        // The file has no read permission now: its change time stays, and a read would fail.
        fs::set_permissions(&copy, Permissions::from_mode(0o000)).unwrap();
        let again = read();
        fs::set_permissions(&copy, Permissions::from_mode(0o644)).unwrap();
        assert_eq!((again, count()), (expected, 1), "the known file");

        let changed = fs::metadata(&copy).unwrap().modified().unwrap() + Duration::from_secs(3600);
        File::options()
            .write(true)
            .open(&copy)
            .unwrap()
            .set_modified(changed)
            .unwrap();
        assert_eq!((read(), count()), (expected, 2), "a new change time");
    }
}
