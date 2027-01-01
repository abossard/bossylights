//! The data that another program made for each song of the Song list (SONG-DATA).
//!
//! ```text
//! thread "song data": each LOOK_EVERY, after a change of a file or of the Song list
//!                     --> song_data::Reader for each song --> watch<SongFacts>
//!                     --> the audio hash of another file, when the reader asks for it (`hashes.rs`)
//! follow() --> the phases of the open song --> the front --> watch<SongFacts> --> each picture
//!                     (`corrections.rs` writes the corrections of the operator before each reading)
//! ```
//!
//! Neither the tick thread nor the API thread reads or writes a file of the song data.

use crate::corrections::{Corrections, Written};
use crate::found::{LOOK_EVERY, look};
use crate::hashes::Hashes;
use crate::songs::has_same_bars;
use crate::{Api, Turn, musicky};
use cue_stacks::{CorrectedPhase, Correction, PhaseMap, SongMaps, phase_numbers};
use engine::Sender;
use engine_core::{BeatGrid, PhaseLabel, SelectedGrid};
use measure::{Summary, Times};
use song_data::{Found, Grid, Label, Part, Reader, Song, Source, bars_to, from_start, time_of};
use std::collections::HashMap;
use std::iter;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::watch;
use wire::{
    AudioHash, BarStems, LeftOutCorrections, Phase, SongData, SongParts, SongPhases, SongSource,
    SourceGrid, Waveform,
};

/// The data of each song, by its audio hash.
pub(crate) type Facts = HashMap<[u8; 32], Arc<SongRead>>;

/// What one reading gave for one song: the song on the grid of each source that has one
/// (PHASE-GRID).
#[derive(Clone, PartialEq)]
pub(crate) struct SongRead {
    /// The id under which the song data has the song: `None` when the desk did not read its data.
    pub(crate) id: Option<String>,
    /// What the analysis says alone about the phases, as the file of Bossylights takes it.
    pub(crate) analysis: Vec<Part>,
    /// Why the desk has no data of the song: for a song with no grid.
    no_grid: SongData,
    /// The song on each grid, in the order in which the sources count.
    grids: Vec<(SelectedGrid, OnGrid)>,
    /// The bars of each of `grids`, the phases `below` and the saved corrections, for the show of the
    /// song. With no grid the operator can set the phases of a file by time.
    maps: SongMaps,
}

/// A song on the grid of one source.
#[derive(Clone, PartialEq)]
struct OnGrid {
    grid: BeatGrid,
    /// As the picture shows it.
    data: SongData,
    /// The phases of `data` without the corrections of Bossylights.
    below: Vec<Phase>,
    /// Whether the analysis is not sure of the grid, which is its own.
    unsure: bool,
}

impl SongRead {
    fn new(
        id: Option<String>,
        analysis: Vec<Part>,
        no_grid: SongData,
        on: Vec<(SelectedGrid, OnGrid, PhaseMap)>,
        saved: &[Correction],
        song: &show_file::Song,
    ) -> Self {
        let all: Vec<SourceGrid> = (on.iter())
            .filter_map(|(_, on, _)| {
                let SongData::Read(parts) = &on.data else {
                    return None;
                };
                Some(SourceGrid {
                    from: parts.grid_from,
                    grid: on.grid,
                })
            })
            .collect();
        let (grids, maps): (Vec<_>, _) = (on.into_iter())
            .map(|(from, mut on, map)| {
                if let SongData::Read(parts) = &mut on.data {
                    parts.grids.clone_from(&all);
                }
                ((from, on), (from, map))
            })
            .unzip();
        let maps = if grids.is_empty() && song.file().is_some() {
            SongMaps::with_no_grid(Duration::from_millis(u64::from(song.length)))
                .with_corrections(saved)
        } else {
            SongMaps(maps)
        };
        Self {
            id,
            analysis,
            no_grid,
            grids,
            maps,
        }
    }

    /// The corrections of the operator.
    pub(crate) fn corrections(&self) -> &[Correction] {
        self.maps.corrections()
    }

    /// The song with the corrections `saved`.
    fn with_corrections(&self, saved: &[Correction]) -> Self {
        let mut next = self.clone();
        next.maps = next.maps.with_corrections(saved);
        for ((_, on), (_, map)) in next.grids.iter_mut().zip(&next.maps.0) {
            if let SongData::Read(parts) = &mut on.data {
                parts.phases = corrected_phases(map.saved_phases(), map, &on.below);
            }
        }
        next
    }

    fn on(&self) -> Option<&OnGrid> {
        self.grids.first().map(|(_, on)| on)
    }

    /// As the picture shows it on the grid that counts.
    pub(crate) fn data(&self) -> &SongData {
        self.on().map_or(&self.no_grid, |on| &on.data)
    }

    /// The grid on which the bars of the song count: `None` when it has none.
    pub(crate) fn grid(&self) -> Option<BeatGrid> {
        Some(self.on()?.grid)
    }

    /// Whether the operator must check the grid that counts: the analysis is not sure of it.
    pub(crate) fn must_check(&self) -> bool {
        self.on().is_some_and(|on| on.unsure)
    }

    /// Whether VirtualDJ gives the song a grid with other bars than the grid that counts.
    fn has_other_grid(&self) -> bool {
        let virtualdj = (self.grids.iter()).find(|(from, _)| *from == SelectedGrid::VirtualDj);
        (self.grid().zip(virtualdj))
            .is_some_and(|(counts, (_, on))| !has_same_bars(counts, on.grid))
    }
}

/// What one reading gave.
#[derive(Clone, Default)]
pub(crate) struct SongFacts {
    /// The same `Arc` until a reading gives other data.
    pub(crate) songs: Arc<Facts>,
    /// The summary of the time of each reading.
    pub(crate) load: Option<Summary>,
    /// The corrections that the files had before the reading began.
    pub(crate) written: Written,
    /// Whether the desk reads song data: it has a folder of it.
    pub(crate) reads: bool,
    /// The Musicky folder of this reading, and what is below it.
    pub(crate) musicky: Arc<wire::Musicky>,
}

impl SongFacts {
    /// Before the first reading. `reads` is whether the desk has a folder of song data.
    pub(crate) fn before_reading(reads: bool) -> Self {
        Self {
            reads,
            ..Self::default()
        }
    }

    /// Whether both have the same data. Compared by identity, as the Song list, so that a frame
    /// does not compare every phase of every song.
    pub(crate) fn same_songs(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.songs, &other.songs)
    }

    /// Whether the desk still reads the data of `song`. A recording has no file, so no program has data
    /// of it.
    pub(crate) fn still_reads(&self, song: &show_file::Song) -> bool {
        self.reads && song.file().is_some() && !self.songs.contains_key(&song.hash)
    }

    /// The bars and the phases of the song with the audio hash `song` on each grid that it has.
    pub(crate) fn maps_of(&self, song: &[u8; 32]) -> SongMaps {
        (self.songs.get(song)).map_or_else(SongMaps::default, |read| read.maps.clone())
    }

    /// The bars and the phases of the song with the audio hash `song` on the grid that counts:
    /// `None` for a recording with no grid.
    pub(crate) fn phases_of(&self, song: &[u8; 32]) -> Option<&PhaseMap> {
        self.songs.get(song)?.maps.counts()
    }

    /// Whether VirtualDJ gives the song a grid with other bars than the grid that counts.
    pub(crate) fn has_other_grid(&self, song: &[u8; 32]) -> bool {
        (self.songs.get(song)).is_some_and(|read| read.has_other_grid())
    }

    /// The song with the audio hash `song` gets the corrections `now`.
    pub(crate) fn correct(&mut self, song: &[u8; 32], now: &[Correction]) {
        if let Some(read) = self
            .songs
            .get(song)
            .filter(|read| read.corrections() != now)
        {
            let next = Arc::new(read.with_corrections(now));
            Arc::make_mut(&mut self.songs).insert(*song, next);
        }
    }

    /// The phases of each song that has only those of the operator, because the desk has no data of
    /// it.
    pub(crate) fn own_phases(&self) -> Arc<[SongPhases]> {
        (self.songs.iter())
            .filter(|(_, read)| !matches!(read.data(), SongData::Read(_)))
            .filter_map(|(song, read)| {
                let map = read.maps.counts().filter(|map| !map.saved.is_empty())?;
                Some(SongPhases {
                    song: AudioHash(*song),
                    phases: corrected_phases(map.saved_phases(), map, &[]),
                })
            })
            .collect()
    }
}

/// `phases`, each with its number.
fn numbered(mut phases: Vec<Phase>) -> Vec<Phase> {
    let numbers: Vec<u16> = phase_numbers(phases.iter().map(|phase| phase.label)).collect();
    for (phase, number) in phases.iter_mut().zip(numbers) {
        phase.number = number;
    }
    phases
}

/// `phases` as the picture shows them, on the bars of `map`. `data` is the phases of the data
/// without the corrections of Bossylights.
fn corrected_phases(phases: Vec<CorrectedPhase>, map: &PhaseMap, data: &[Phase]) -> Vec<Phase> {
    let phases = phases.into_iter();
    numbered(
        phases
            .map(|phase| corrected_phase(phase, map, data))
            .collect(),
    )
}

/// A phase of [`corrected_phases`], before [`numbered`]. The confidence is about the start of a phase of the data, so a piece without it has none.
fn corrected_phase(phase: CorrectedPhase, map: &PhaseMap, data: &[Phase]) -> Phase {
    let CorrectedPhase {
        label,
        time,
        of,
        changed,
    } = phase;
    let ms = |at: Duration| u32::try_from(at.as_millis()).unwrap_or(u32::MAX);
    let start = ms(time.start);
    let of = of.and_then(|place| data.get(place));
    Phase {
        label,
        number: 0,
        start_bar: map.place_of(time.start),
        end_bar: map.place_of(time.end),
        start,
        end: ms(time.end),
        confidence: of
            .filter(|phase| phase.start == start)
            .and_then(|phase| phase.confidence),
        from: of.map_or(SongSource::Bossylights, |phase| phase.from),
        changed,
    }
}

/// Gives the desk each reading of `read`.
pub(crate) async fn follow(api: Arc<Api>, mut read: watch::Receiver<SongFacts>) {
    let mut life = api.life.subscribe();
    loop {
        tokio::select! {
            biased;
            () = async { let _ = life.wait_for(|life| life.ending()).await; } => break,
            changed = read.changed() => if changed.is_err() { break },
        }
        let facts = read.borrow_and_update().clone();
        take(&api, &facts).await;
    }
}

/// Gives the desk the data `read`, with the corrections that came after the reading. The show of the
/// open song follows its phases (SONG-SHOW), and then the pictures get the data: so no picture shows
/// phases that the output does not play yet.
async fn take(api: &Api, read: &SongFacts) {
    let now = || {
        let mut facts = read.clone();
        api.corrections.over(&mut facts);
        facts
    };
    // Another song can open between 2 turns, so the turn that finds the phases at the front
    // also gives the data. The same phases are no change, because a change runs an engine frame
    // in virtual time. A refused change leaves the show as it was. The song that the change is for is
    // still open in the turn of the change, or nothing changes and the next turn looks again.
    let mut refused = None;
    loop {
        let turn = api.turn(Turn::Press).await;
        let facts = now();
        let song = turn.publisher.sender.song();
        let maps = song.map_or_else(SongMaps::default, |song| facts.maps_of(&song));
        let has = turn.publisher.sender.phases();
        if refused == Some(song) || has.map_or(maps.0.is_empty(), |has| *has == maps) {
            api.facts.send_replace(facts);
            return;
        }
        drop(turn);
        #[cfg(feature = "test-support")]
        if let Some(song) = song {
            held_phases(&song).await;
        }
        // An edit can correct a phase between the 2 turns.
        let set = |sender: &mut Sender| match song.filter(|_| sender.song() == song) {
            Some(open) => sender.set_phases(now().maps_of(&open)),
            None => Ok(()),
        };
        let changed = api.changing(Turn::Press, None, set).await;
        refused = (!matches!(changed, Some(Ok(())))).then_some(song);
    }
}

/// Under `test-support`, a reading that a test holds: the open song, where the reading says that it
/// waits, and the release.
#[cfg(feature = "test-support")]
type HeldPhases = (
    [u8; 32],
    tokio::sync::oneshot::Sender<()>,
    tokio::sync::oneshot::Receiver<()>,
);

/// Under `test-support`, the readings that tests hold, in this process.
#[cfg(feature = "test-support")]
static HELD_PHASES: std::sync::Mutex<Vec<HeldPhases>> = std::sync::Mutex::new(Vec::new());

/// Under `test-support`: the next reading that the show of the open song `song` must follow waits
/// after the desk looked which song is open, and before the show follows, until `release` gives a
/// message or closes. `reached` hears when it waits.
#[cfg(feature = "test-support")]
pub fn hold_phases(
    song: [u8; 32],
    reached: tokio::sync::oneshot::Sender<()>,
    release: tokio::sync::oneshot::Receiver<()>,
) {
    if let Ok(mut held) = HELD_PHASES.lock() {
        held.push((song, reached, release));
    }
}

/// Under `test-support`: waits while a test holds a reading for the open song `song`.
#[cfg(feature = "test-support")]
async fn held_phases(song: &[u8; 32]) {
    let held = HELD_PHASES.lock().ok().and_then(|mut held| {
        let at = held.iter().position(|(open, ..)| open == song)?;
        Some(held.swap_remove(at))
    });
    if let Some((_, reached, release)) = held {
        let _ = reached.send(());
        let _ = release.await;
    }
}

impl PartialEq for SongFacts {
    fn eq(&self, other: &Self) -> bool {
        self.same_songs(other)
            && (self.load, &self.written, &self.musicky)
                == (other.load, &other.written, &other.musicky)
    }
}

/// Reads the song data below the Musicky folder `folder` for each song of `songs`. With no folder,
/// no song has data, and each has only the grids of the Song list. First it writes `corrections`. After a
/// write, after each other folder, and when a late song file came, it reads again.
pub(crate) fn watch(
    folder: watch::Receiver<Option<PathBuf>>,
    default: Option<PathBuf>,
    songs: watch::Receiver<Arc<[show_file::Song]>>,
    hashes: Arc<Hashes>,
    corrections: Corrections,
) -> watch::Receiver<SongFacts> {
    let mut times = Times::ZERO;
    let (mut seen, mut came) = (None, 0);
    let mut facts = SongFacts::before_reading(folder.borrow().is_some());
    look("song data", LOOK_EVERY, facts.clone(), move || {
        // No borrow of the list while the files are read.
        let list = Arc::clone(&songs.borrow());
        let musicky = folder.borrow().clone();
        let wrote = corrections.write(musicky.as_deref());
        // The paths are in it, so another folder is a change too.
        let changed = musicky
            .clone()
            .map(|musicky| Reader::new(musicky).changed());
        if (seen.as_ref()).is_some_and(|(files, read)| {
            *files == changed
                && Arc::ptr_eq(read, &list)
                && facts.written == wrote.written
                && facts.musicky.not_saved == wrote.not_saved
                && hashes.came() == came
        }) {
            return facts.clone();
        }
        let begun = Instant::now();
        let reader = musicky.clone().map(Reader::new);
        facts.reads = reader.is_some();
        let shown = wire::Musicky {
            not_saved: wrote.not_saved,
            ..musicky::shown(musicky.as_deref(), reader.as_ref(), default.as_deref())
        };
        // The same `Arc` for the same folder, as for the songs.
        if *facts.musicky != shown {
            facts.musicky = Arc::new(shown);
        }
        came = hashes.data_again();
        let hash = |path: &Path| hashes.hash_soon(path.to_str()?);
        let read: Facts = list
            .iter()
            .map(|song| {
                let read = data_of(reader.as_ref(), &hash, song);
                (song.hash, Arc::new(read))
            })
            .collect();
        if reader.is_some() {
            times.count(begun.elapsed());
            facts.load = times.summary();
        }
        // Most changes are for songs outside the list: then no client gets the Song list again.
        if *facts.songs != read {
            facts.songs = Arc::new(read);
        }
        facts.written = wrote.written;
        seen = Some((changed, list));
        facts.clone()
    })
}

/// The data of `song`. `hash` gives the audio hash of another file.
fn data_of(
    reader: Option<&Reader>,
    hash: &dyn Fn(&Path) -> Option<[u8; 32]>,
    song: &show_file::Song,
) -> SongRead {
    let in_seconds = |grid: BeatGrid| Grid {
        period: grid.period_ms / 1000.0,
        first_downbeat: grid.bar_1_ms / 1000.0,
    };
    let length = f64::from(song.length) / 1000.0;
    // A recording has no file, so no program has data of it.
    let found = reader
        .zip(song.file())
        .map_or(Found::None, |(reader, file)| {
            let virtualdj = song.virtualdj.map(in_seconds);
            reader.song(file.as_ref(), song.hash, length, virtualdj, hash)
        });
    let data = match found {
        Found::None => SongData::None,
        Found::NewForm => SongData::NewForm,
        Found::Unread => SongData::Unread,
        Found::Read(read) => {
            let on = (iter::once(&read).chain(&read.others))
                .filter_map(|read| on_grid(read, song.length))
                .collect();
            return SongRead::new(
                Some(read.id),
                read.analysis,
                SongData::Unread,
                on,
                &[],
                song,
            );
        }
    };
    // The operator can also set the phases of a song with no analysis.
    let own = reader.and_then(|reader| reader.own(song.hash));
    let own = own.map_or_else(Vec::new, |(_, parts)| saved(parts, song.length));
    let on = (song.virtualdj.into_iter())
        .filter_map(|grid| {
            let seconds = from_start(in_seconds(grid));
            let bars = (seconds, bars_to(seconds, length));
            let on = OnGrid {
                grid: BeatGrid {
                    bar_1_ms: ms(seconds.first_downbeat),
                    ..grid
                },
                data: data.clone(),
                below: Vec::new(),
                unsure: false,
            };
            Some((
                SelectedGrid::VirtualDj,
                on,
                phase_map(bars, &[], own.clone(), song.length)?,
            ))
        })
        .collect();
    SongRead::new(None, Vec::new(), data, on, &own, song)
}

/// The song `read` of `length` ms on its grid: `None` when its beat is no time.
fn on_grid(read: &Song, length: u32) -> Option<(SelectedGrid, OnGrid, PhaseMap)> {
    let below = phases(read, &read.below, length);
    let map = phase_map(
        (read.grid, read.bars),
        &below,
        saved(&read.saved, length),
        length,
    )?;
    let parts = parts(read, corrected_phases(map.saved_phases(), &map, &below));
    let on = OnGrid {
        grid: parts.grid,
        data: SongData::Read(parts),
        below,
        unsure: read.has_unsure_grid(),
    };
    Some((selected_grid(read.grid_from), on, map))
}

/// What the show of a song of `length` ms needs (SONG-SHOW): its `bars` on `grid`, the beat, and
/// `phases`, which count on them, with the corrections `saved`. A phase plays with each confidence.
fn phase_map(
    (grid, bars): (Grid, u32),
    phases: &[Phase],
    saved: Vec<Correction>,
    length: u32,
) -> Option<PhaseMap> {
    let at = |ms: u32| Duration::from_millis(u64::from(ms));
    Some(PhaseMap {
        phases: (phases.iter())
            .map(|phase| (phase.label, at(phase.start)..at(phase.end)))
            .collect(),
        bars: (0..=bars)
            .map(|bar| at(bar_start((grid, bars), bar, length)))
            .collect(),
        beat: Duration::try_from_secs_f64(ms(grid.period) / 1000.0).ok()?,
        saved,
    })
}

/// The corrections `parts` of a song of `length` ms, each at its time in the file. The [`PhaseMap`] puts them on bars.
fn saved(parts: &[Part], length: u32) -> Vec<Correction> {
    (parts.iter())
        .map(|part| Correction {
            start: inside(part.start, length),
            end: inside(part.end, length),
            label: label(part.label),
            changed: part.changed,
        })
        .collect()
}

/// The waveform of `song` from the song data below the Musicky folder `musicky`. Blocks: call it on the blocking pool.
pub(crate) fn waveform(
    musicky: PathBuf,
    hashes: &Hashes,
    song: &show_file::Song,
) -> Option<Waveform> {
    let read = Reader::new(musicky).waveform(
        song.file()?.as_ref(),
        song.hash,
        f64::from(song.length) / 1000.0,
        &|path| Some(hashes.of(path.to_str()?).ok()?.hash),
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

/// `seconds` in ms, inside a song of `length` ms.
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "clamped to the length of the song"
)]
fn inside(seconds: f64, length: u32) -> u32 {
    ms(seconds).round().clamp(0.0, f64::from(length)) as u32
}

/// The start of the bar `bar` in ms, in a song of `length` ms with `bars` bars on `grid`. The first
/// bar starts with the song, and the last one ends with it.
fn bar_start((grid, bars): (Grid, u32), bar: u32, length: u32) -> u32 {
    match bar {
        0 => 0,
        bar if bar >= bars => length,
        bar => inside(time_of(grid, f64::from(bar)), length),
    }
}

/// `phases` of `song` as the picture shows them: the first one starts with the song, and the last
/// one ends with it.
fn phases(song: &Song, phases: &[song_data::Phase], length: u32) -> Vec<Phase> {
    let time = |bar| bar_start((song.grid, song.bars), bar, length);
    let last = phases.len().saturating_sub(1);
    let phases = (phases.iter().enumerate())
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
    numbered(phases)
}

/// `song` with its corrected `phases`, as the picture shows it.
fn parts(song: &Song, phases: Vec<Phase>) -> SongParts {
    SongParts {
        grid: BeatGrid {
            bar_1_ms: ms(song.grid.first_downbeat),
            period_ms: ms(song.grid.period),
        },
        grid_from: source(song.grid_from),
        grids: Vec::new(),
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
        number: 0,
        start_bar: phase.start_bar,
        end_bar: phase.end_bar,
        start,
        end,
        confidence: phase.confidence,
        from: source(phase.from),
        changed: false,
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

/// The opposite of [`label`].
pub(crate) fn shared_label(label: PhaseLabel) -> Label {
    match label {
        PhaseLabel::Intro => Label::Intro,
        PhaseLabel::Buildup => Label::Buildup,
        PhaseLabel::Drop => Label::Drop,
        PhaseLabel::Breakdown => Label::Breakdown,
        PhaseLabel::Outro => Label::Outro,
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

fn selected_grid(source: Source) -> SelectedGrid {
    match source {
        Source::Bossylights => SelectedGrid::Bossylights,
        Source::Musicky => SelectedGrid::Musicky,
        Source::VirtualDj => SelectedGrid::VirtualDj,
        Source::Analysis => SelectedGrid::Analysis,
    }
}
