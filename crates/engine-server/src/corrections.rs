//! The corrections of the phases of the songs (PHASE-EDIT). They belong to the song and not to the show:
//! each song has 1 file of them, `<Musicky folder>/corrections/<id>/bossylights.json`.
//!
//! ```text
//! an edit of a phase, Undo --> take(): the data of the song has them, in the turn of the change
//!                          --> Corrections --> thread "song data": write() --> the file
//! a reading of the song data --> over(): a song that waits for its file keeps its corrections
//! ```
//!
//! So a slow disk or a write that fails holds no edit. The thread tries again before each reading.

use crate::Api;
use crate::song_facts::{SongFacts, SongRead, shared_label};
use crate::songs::in_list;
use cue_stacks::Correction;
use engine::Sender;
use show_file::Song;
use song_data::{Part, SongId};
use std::collections::BTreeMap;
use std::io;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::SystemTime;

/// The number of the last corrections of each song that its file has, by its audio hash.
pub(crate) type Written = BTreeMap<[u8; 32], u64>;

/// The corrections that no reading of their file gave yet.
#[derive(Clone, Default)]
pub(crate) struct Corrections(Arc<Parts>);

#[derive(Default)]
struct Parts {
    numbers: AtomicU64,
    waiting: Mutex<BTreeMap<[u8; 32], Waiting>>,
    /// Its lock is held during a write, so the end of the engine and the thread never write at once.
    writer: Mutex<Writer>,
}

#[derive(Default)]
struct Writer {
    written: Written,
    /// The number of the corrections of each song that the last look could not write.
    failed: Written,
}

/// What a [`Corrections::write`] gives.
pub(crate) struct Wrote {
    pub written: Written,
    /// The title of the first song whose phases are not saved, because the write failed.
    pub not_saved: Option<String>,
}

#[derive(Clone)]
struct Waiting {
    /// Counts up with each change of the corrections of a song.
    number: u64,
    song: Song,
    read: Arc<SongRead>,
    corrections: Vec<Correction>,
}

fn locked<T>(of: &Mutex<T>) -> MutexGuard<'_, T> {
    of.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Gives the corrections that a change of the show made to the data of their songs. In the turn of the
/// change, so no client and no other show sees the song without them.
pub(crate) fn take(api: &Api, sender: &mut Sender) {
    let show = sender.show();
    for (hash, now) in show.corrections() {
        let read = api.facts.borrow().songs.get(hash).cloned();
        let songs = api.songs.all();
        let Some((read, (_, song))) = read.zip(in_list(&songs, hash)) else {
            continue;
        };
        sender.song_corrected(*hash, read.corrections(), now);
        api.facts.send_modify(|facts| facts.correct(hash, now));
        api.corrections.keep(song.clone(), read, now.to_vec());
    }
}

impl Corrections {
    fn keep(&self, song: Song, read: Arc<SongRead>, corrections: Vec<Correction>) {
        let mut waiting = locked(&self.0.waiting);
        let next = Waiting {
            number: self.0.numbers.fetch_add(1, Ordering::Relaxed),
            song,
            read,
            corrections,
        };
        waiting.insert(next.song.hash, next);
    }

    /// `facts`, which a reading gave, with the corrections that came after it. Those that it has wait no
    /// more.
    pub(crate) fn over(&self, facts: &mut SongFacts) {
        let mut waiting = locked(&self.0.waiting);
        waiting.retain(|song, waits| facts.written.get(song) != Some(&waits.number));
        for (song, waits) in &*waiting {
            facts.correct(song, &waits.corrections);
        }
    }

    /// Writes what waits below the Musicky folder `musicky`. What fails waits on, and the next call
    /// tries it again. Blocks.
    pub(crate) fn write(&self, musicky: Option<&Path>) -> Wrote {
        let mut writer = locked(&self.0.writer);
        let waiting = locked(&self.0.waiting).clone();
        let before = std::mem::take(&mut writer.failed);
        let mut not_saved = None;
        for (hash, one) in waiting {
            if writer.written.get(&hash) == Some(&one.number) {
                continue;
            }
            let Err(error) = one.write(musicky) else {
                writer.written.insert(hash, one.number);
                continue;
            };
            let title = one.song.title;
            if before.get(&hash) != Some(&one.number) {
                eprintln!(
                    "bossylights-engine: the phases of {title} are not saved, the desk tries again: {error}"
                );
            }
            writer.failed.insert(hash, one.number);
            not_saved.get_or_insert(title);
        }
        Wrote {
            written: writer.written.clone(),
            not_saved,
        }
    }

    /// Whether corrections wait for a reading of their file.
    pub(crate) fn wait(&self) -> bool {
        !locked(&self.0.waiting).is_empty()
    }
}

impl Waiting {
    fn write(&self, musicky: Option<&Path>) -> io::Result<()> {
        let musicky = musicky.ok_or_else(|| io::Error::other("no Musicky folder"))?;
        let seconds = |ms: u32| f64::from(ms) / 1000.0;
        let parts: Vec<Part> = (self.corrections.iter())
            .map(|correction| Part {
                start: seconds(correction.start),
                end: seconds(correction.end),
                label: shared_label(correction.label),
                changed: correction.changed,
            })
            .collect();
        let song = SongId {
            audio: self.song.hash,
            path: self.song.path.as_ref(),
            seconds: seconds(self.song.length),
        };
        let (id, analysis) = (self.read.id.as_deref(), &self.read.analysis);
        song_data::save(musicky, id, &song, &parts, analysis, SystemTime::now())
    }
}
