//! The data that another program made for each song of the Song list (SONG-DATA).
//!
//! ```text
//! thread "song data": each LOOK_EVERY, after a change of a file or of the Song list
//!                     --> song_data::Reader for each song --> watch<SongFacts>
//! follow() --> the phases of the open song --> the front --> watch<SongFacts> --> each picture
//! ```
//!
//! Neither the tick thread nor the API thread reads a file of the song data. The engine writes
//! none.

use crate::found::{LOOK_EVERY, look};
use crate::hashes::Hashes;
use crate::{Api, Turn};
use engine::Sender;
use engine_core::{BeatGrid, PhaseLabel};
use looks::{CorrectedPhase, Looks, PhaseMap};
use measure::{Summary, Times};
use song_data::{Found, Grid, Label, Reader, Song, Source, time_of};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::watch;
use wire::{
    AudioHash, BarStems, EventKind, LeftOutCorrections, Phase, SongData, SongDetail, SongEvent,
    SongParts, SongPhases, SongSource, SongStrip, Waveform,
};

/// The data of each song, by its audio hash.
pub(crate) type Facts = HashMap<[u8; 32], SongRead>;

/// What one reading gave for one song.
#[derive(PartialEq)]
pub(crate) struct SongRead {
    /// As the picture shows it.
    pub(crate) data: SongData,
    /// The phases for the show of the song: `None` when `data` gives none.
    phases: Option<PhaseMap>,
    /// What each source says: `None` when `data` is not read.
    detail: Option<SongDetail>,
}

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

    /// The phases of the song with the audio hash `song`: `None` when its data gives none.
    pub(crate) fn phases_of(&self, song: &[u8; 32]) -> Option<&PhaseMap> {
        self.songs.get(song)?.phases.as_ref()
    }

    /// What each source says about the song with the audio hash `song`: `None` when its data is
    /// not read.
    pub(crate) fn detail_of(&self, song: &[u8; 32]) -> Option<&SongDetail> {
        self.songs.get(song)?.detail.as_ref()
    }

    /// The corrected phases of each song of `looks` that has corrections and data, as the picture
    /// shows them (PHASE-EDIT).
    pub(crate) fn corrected(&self, looks: &Looks) -> Arc<[SongPhases]> {
        (looks.song_shows())
            .filter(|(_, show)| !show.corrections.is_empty())
            .filter_map(|(song, _)| {
                let SongRead {
                    data: SongData::Read(parts),
                    phases: Some(map),
                    ..
                } = self.songs.get(song)?
                else {
                    return None;
                };
                let phases = (looks.phases_of(song, map).into_iter())
                    .map(|phase| corrected_phase(phase, map, &parts.phases))
                    .collect();
                Some(SongPhases {
                    song: AudioHash(*song),
                    phases,
                })
            })
            .collect()
    }
}

/// `phase` as the picture shows it, on the bars of `map`. `data` is the phases of the data. The
/// confidence is about the start of a phase of the data, so a piece without it has none.
fn corrected_phase(phase: CorrectedPhase, map: &PhaseMap, data: &[Phase]) -> Phase {
    let CorrectedPhase { label, time, of } = phase;
    let bar = |at: Duration| u32::try_from(map.bar_of(at)).unwrap_or(u32::MAX);
    let ms = |at: Duration| u32::try_from(at.as_millis()).unwrap_or(u32::MAX);
    let start = ms(time.start);
    let of = of.and_then(|place| data.get(place));
    Phase {
        label,
        start_bar: bar(time.start),
        end_bar: bar(time.end),
        start,
        end: ms(time.end),
        confidence: of
            .filter(|phase| phase.start == start)
            .and_then(|phase| phase.confidence),
        from: of.map_or(SongSource::Bossylights, |phase| phase.from),
    }
}

/// Gives the desk each reading of `read`. The show of the open song follows its phases
/// (SONG-SHOW), and then the pictures get the data: so no picture shows phases that the output
/// does not play yet.
pub(crate) async fn follow(api: Arc<Api>, mut read: watch::Receiver<SongFacts>) {
    let mut life = api.life.subscribe();
    loop {
        tokio::select! {
            biased;
            () = async { let _ = life.wait_for(|life| life.ending()).await; } => break,
            changed = read.changed() => if changed.is_err() { break },
        }
        let facts = read.borrow_and_update().clone();
        let phases = || facts.phases_of(&api.songs.hash_at(api.songs.open()?)?);
        // Another song can open between 2 turns, so the turn that finds the phases at the front
        // also gives the data. The same phases are no change, because a change runs an engine frame
        // in virtual time. A refused change leaves the show as it was.
        let mut refused = false;
        loop {
            let turn = api.turn(Turn::Press).await;
            if refused || turn.publisher.sender.phases() == phases() {
                api.facts.send_replace(facts);
                break;
            }
            drop(turn);
            let set = |sender: &mut Sender| sender.set_phases(phases().cloned());
            let changed = api.changing(Turn::Press, None, &mut None, set).await;
            refused = !matches!(changed, Some(Ok(())));
        }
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

fn data_of(reader: &Reader, hashes: &Hashes, song: &show_file::Song) -> SongRead {
    let virtualdj = song.grids.virtualdj.map(|grid| Grid {
        period: grid.period_ms / 1000.0,
        first_downbeat: grid.bar_1_ms / 1000.0,
    });
    let found = reader.song(
        song.path.as_ref(),
        song.hash,
        f64::from(song.length) / 1000.0,
        virtualdj,
        &hash_of(hashes),
    );
    let data = match found {
        Found::None => SongData::None,
        Found::NewForm => SongData::NewForm,
        Found::Unread => SongData::Unread,
        Found::Read(read) => {
            let parts = parts(&read, song.length);
            return SongRead {
                phases: phase_map(&parts, &read, song.length),
                detail: Some(detail(&read, song.length)),
                data: SongData::Read(parts),
            };
        }
    };
    SongRead {
        data,
        phases: None,
        detail: None,
    }
}

/// The phases that `parts` gives the song `read` of `length` ms for its show (SONG-SHOW), with
/// the bars and the beat of the grid on which they count: `None` when it has no phase. A phase
/// plays with each confidence.
fn phase_map(parts: &SongParts, read: &Song, length: u32) -> Option<PhaseMap> {
    if parts.phases.is_empty() {
        return None;
    }
    let at = |ms: u32| Duration::from_millis(u64::from(ms));
    let inner = (1..read.bars).map(|bar| bar_start(read.grid, bar, length));
    Some(PhaseMap {
        phases: (parts.phases.iter())
            .map(|phase| (phase.label, at(phase.start)..at(phase.end)))
            .collect(),
        bars: [0]
            .into_iter()
            .chain(inner)
            .chain([length])
            .map(at)
            .collect(),
        beat: Duration::try_from_secs_f64(parts.grid.period_ms / 1000.0).ok()?,
    })
}

/// The audio hash of another file, as the reader asks for it.
fn hash_of(hashes: &Hashes) -> impl Fn(&Path) -> Option<[u8; 32]> {
    |path| Some(hashes.of(path.to_str()?).ok()?.hash)
}

/// The waveform of `song` from the song data below `support`. Blocks: call it on the blocking pool.
pub(crate) fn waveform(
    support: PathBuf,
    hashes: &Hashes,
    song: &show_file::Song,
) -> Option<Waveform> {
    let read = Reader::new(support).waveform(
        song.path.as_ref(),
        song.hash,
        f64::from(song.length) / 1000.0,
        &hash_of(hashes),
    )?;
    Some(Waveform {
        rate: read.rate,
        peaks: read.peaks,
        bars: read
            .bars
            .iter()
            .map(|bar| BarStems {
                start: ms(bar.start),
                levels: bar.levels,
            })
            .collect(),
    })
}

/// `seconds` in ms, without the small error of the calculation: with 1000.0000000000002 a beat
/// shows one beat early.
fn ms(seconds: f64) -> f64 {
    (seconds * 1e9).round() / 1e6
}

/// The start of the bar `bar` on `grid` in ms, inside a song of `length` ms.
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "clamped to the length of the song"
)]
fn bar_start(grid: Grid, bar: u32, length: u32) -> u32 {
    ms(time_of(grid, f64::from(bar)))
        .round()
        .clamp(0.0, f64::from(length)) as u32
}

fn parts(song: &Song, length: u32) -> SongParts {
    let time = |bar| bar_start(song.grid, bar, length);
    let last = song.phases.len().saturating_sub(1);
    let phases = song
        .phases
        .iter()
        .enumerate()
        .map(|(place, phase)| {
            let start = if place == 0 { 0 } else { time(phase.start_bar) };
            let end = if place == last {
                length
            } else {
                time(phase.end_bar)
            };
            phase_of(phase, start, end)
        })
        .collect();
    SongParts {
        grid: BeatGrid {
            bar_1_ms: ms(song.grid.first_downbeat),
            period_ms: ms(song.grid.period),
        },
        grid_from: source(song.grid_from),
        grid_confidence: song.grid_confidence,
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

fn phase_of(phase: &song_data::Phase, start: u32, end: u32) -> Phase {
    Phase {
        label: label(phase.label),
        start_bar: phase.start_bar,
        end_bar: phase.end_bar,
        start,
        end,
        confidence: phase.confidence,
        from: source(phase.from),
    }
}

/// What each source says about the song `read` of `length` ms. A phase that has the first or the
/// last bar of the song goes to that end of the song, as the phases of the song do.
fn detail(read: &Song, length: u32) -> SongDetail {
    let time = |bar| match bar {
        0 => 0,
        bar if bar >= read.bars => length,
        bar => bar_start(read.grid, bar, length),
    };
    SongDetail {
        strips: (read.strips.iter())
            .map(|(by, phases)| SongStrip {
                from: source(*by),
                phases: (phases.iter())
                    .map(|phase| phase_of(phase, time(phase.start_bar), time(phase.end_bar)))
                    .collect(),
            })
            .collect(),
        events: (read.events.iter())
            .filter_map(|event| {
                Some(SongEvent {
                    kind: event_kind(&event.kind)?,
                    start: bar_start(read.grid, event.bar, length),
                })
            })
            .collect(),
        energy: read.energy.iter().copied().map(percent).collect(),
    }
}

/// The events that the desk knows: it has no word for another one.
fn event_kind(kind: &str) -> Option<EventKind> {
    match kind {
        "entry" => Some(EventKind::Entry),
        "lift" => Some(EventKind::Lift),
        "vocal_in" => Some(EventKind::VocalIn),
        "vocal_out" => Some(EventKind::VocalOut),
        _ => None,
    }
}

#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "clamped to 0 to 100"
)]
fn percent(energy: f32) -> u8 {
    (energy * 100.0).round().clamp(0.0, 100.0) as u8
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
