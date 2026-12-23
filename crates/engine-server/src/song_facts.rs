//! The data that another program made for each song of the Song list (SONG-DATA).
//!
//! ```text
//! thread "song data": each LOOK_EVERY, after a change of a file or of the Song list
//!                     --> song_data::Reader for each song --> watch<SongFacts> --> each picture
//! ```
//!
//! Neither the tick thread nor the API thread reads a file of the song data. The engine writes
//! none.

use crate::found::{LOOK_EVERY, look};
use crate::hashes::Hashes;
use engine_core::BeatGrid;
use measure::{Summary, Times};
use song_data::{Found, Grid, Label, Reader, Song, Source, time_of};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;
use tokio::sync::watch;
use wire::{LeftOutCorrections, Phase, PhaseLabel, SongData, SongParts, SongSource};

/// The data of each song, by its audio hash.
pub(crate) type Facts = HashMap<[u8; 32], SongData>;

/// What one reading gave.
#[derive(Clone, Default)]
pub(crate) struct SongFacts {
    /// The same `Arc` until a reading gives other data.
    pub(crate) songs: Arc<Facts>,
    /// The summary of the time of each reading.
    pub(crate) load: Option<Summary>,
}

impl SongFacts {
    /// Whether both have the same data. Compared by identity, as the Song list, so that a frame
    /// does not compare every phase of every song.
    pub(crate) fn same_songs(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.songs, &other.songs)
    }
}

impl PartialEq for SongFacts {
    fn eq(&self, other: &Self) -> bool {
        self.same_songs(other) && self.load == other.load
    }
}

/// Reads the song data below `support` for each song of `songs`. With no folder, no song has
/// data.
pub(crate) fn watch(
    support: Option<PathBuf>,
    songs: watch::Receiver<Arc<[show_file::Song]>>,
    hashes: Arc<Hashes>,
) -> watch::Receiver<SongFacts> {
    let Some(support) = support else {
        return watch::channel(SongFacts::default()).1;
    };
    let watched = Reader::new(support.clone());
    let mut times = Times::ZERO;
    let mut seen = None;
    let mut facts = SongFacts::default();
    look("song data", LOOK_EVERY, facts.clone(), move || {
        // No borrow of the list while the files are read.
        let list = Arc::clone(&songs.borrow());
        let changed = watched.changed();
        if seen
            .as_ref()
            .is_some_and(|(files, read)| *files == changed && Arc::ptr_eq(read, &list))
        {
            return facts.clone();
        }
        let begun = Instant::now();
        let reader = Reader::new(support.clone());
        let read: Facts = list
            .iter()
            .map(|song| (song.hash, data_of(&reader, &hashes, song)))
            .collect();
        times.count(begun.elapsed());
        facts.load = times.summary();
        // Most changes are for songs outside the list: then no client gets the Song list again.
        if *facts.songs != read {
            facts.songs = Arc::new(read);
        }
        seen = Some((changed, list));
        facts.clone()
    })
}

fn data_of(reader: &Reader, hashes: &Hashes, song: &show_file::Song) -> SongData {
    let virtualdj = song.grids.virtualdj.map(|grid| Grid {
        period: grid.period_ms / 1000.0,
        first_downbeat: grid.bar_1_ms / 1000.0,
    });
    let hash = |path: &std::path::Path| Some(hashes.of(path.to_str()?).ok()?.hash);
    let found = reader.song(
        song.path.as_ref(),
        song.hash,
        f64::from(song.length) / 1000.0,
        virtualdj,
        &hash,
    );
    match found {
        Found::None => SongData::None,
        Found::NewForm => SongData::NewForm,
        Found::Unread => SongData::Unread,
        Found::Read(read) => SongData::Read(parts(&read, song.length)),
    }
}

/// `seconds` in ms, without the small error of the calculation: with 1000.0000000000002 a beat
/// shows one beat early.
fn ms(seconds: f64) -> f64 {
    (seconds * 1e9).round() / 1e6
}

fn parts(song: &Song, length: u32) -> SongParts {
    let time = |bar: u32| {
        let at = ms(time_of(song.grid, f64::from(bar)));
        #[expect(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "clamped to the length of the song"
        )]
        let at = at.round().clamp(0.0, f64::from(length)) as u32;
        at
    };
    let last = song.phases.len().saturating_sub(1);
    let phases = song
        .phases
        .iter()
        .enumerate()
        .map(|(place, phase)| Phase {
            label: label(phase.label),
            start_bar: phase.start_bar,
            end_bar: phase.end_bar,
            start: if place == 0 { 0 } else { time(phase.start_bar) },
            end: if place == last {
                length
            } else {
                time(phase.end_bar)
            },
            confidence: phase.confidence,
            from: source(phase.from),
        })
        .collect();
    SongParts {
        grid: BeatGrid {
            bar_1_ms: ms(song.grid.first_downbeat),
            period_ms: ms(song.grid.period),
        },
        grid_from: source(song.grid_from),
        phases,
        left_out: song
            .left_out
            .iter()
            .map(|file| LeftOutCorrections {
                of: source(file.of),
                new_form: file.new_form,
            })
            .collect(),
    }
}

fn label(label: Label) -> PhaseLabel {
    match label {
        Label::Intro => PhaseLabel::Intro,
        Label::Buildup => PhaseLabel::Buildup,
        Label::Drop => PhaseLabel::Drop,
        Label::Breakdown => PhaseLabel::Breakdown,
        Label::Outro => PhaseLabel::Outro,
    }
}

fn source(source: Source) -> SongSource {
    match source {
        Source::Bossylights => SongSource::Bossylights,
        Source::Musicky => SongSource::Musicky,
        Source::VirtualDj => SongSource::VirtualDj,
        Source::Analysis => SongSource::Analysis,
    }
}
