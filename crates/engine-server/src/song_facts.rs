//! The data that another program made for each song of the Song list (SONG-DATA).
//!
//! ```text
//! thread "song data": each LOOK_EVERY, after a change of a file or of the Song list
//!                     --> song_data::Reader for each song --> watch<SongFacts>
//! follow() --> the phases of the open song --> the front --> watch<SongFacts> --> each picture
//! save() --> the file of Bossylights --> as follow(), with no reading
//! ```
//!
//! Neither the tick thread nor the API thread reads or writes a file of the song data. The engine
//! writes only the corrections of Bossylights, when the operator presses Save ([`save`]).

use crate::found::{LOOK_EVERY, look};
use crate::hashes::Hashes;
use crate::songs::{has_same_bars, in_list};
use crate::{Api, Turn, musicky};
use cue_stacks::{CorrectedPhase, Correction, PhaseMap, Show, SongMaps, phase_numbers};
use engine::Sender;
use engine_core::{BeatGrid, PhaseLabel, SelectedGrid};
use measure::{Summary, Times};
use song_data::{Found, Grid, Label, Part, Reader, Song, SongId, Source, bars_to, time_of};
use std::collections::{BTreeMap, HashMap};
use std::io;
use std::iter;
use std::path::{Path, PathBuf};
use std::ptr;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};
use tokio::sync::watch;
use wire::{
    AudioHash, BarStems, EventKind, LeftOutCorrections, Phase, SongData, SongDetail, SongEvent,
    SongParts, SongPhases, SongSource, SongStrip, SourceGrid, Waveform,
};

/// The data of each song, by its audio hash.
pub(crate) type Facts = HashMap<[u8; 32], Arc<SongRead>>;

/// The beat grid that the operator selected for each song, by its audio hash.
pub(crate) type SelectedGrids = BTreeMap<[u8; 32], SelectedGrid>;

/// What one reading gave for one song: the song on the grid of each source that has one
/// (PHASE-GRID). So a press that selects a grid reads no file.
#[derive(Clone, PartialEq)]
pub(crate) struct SongRead {
    /// The id under which the song data has the song: `None` when the desk did not read its data.
    id: Option<String>,
    /// What the analysis says alone about the phases, as the file of Bossylights takes it.
    analysis: Vec<Part>,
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
    /// What each source says: `None` when `data` is not read.
    detail: Option<SongDetail>,
    /// Whether the analysis is not sure of the grid, which is its own.
    unsure: bool,
}

impl SongRead {
    fn new(
        id: Option<String>,
        analysis: Vec<Part>,
        no_grid: SongData,
        on: Vec<(SelectedGrid, OnGrid, PhaseMap)>,
        song: &show_file::Song,
    ) -> Self {
        let (grids, maps): (Vec<_>, _) = (on.into_iter())
            .map(|(from, on, map)| ((from, on), (from, map)))
            .unzip();
        let maps = if grids.is_empty() && song.file().is_some() {
            SongMaps::with_no_grid(Duration::from_millis(u64::from(song.length)))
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

    /// The song after Save wrote `saved` into the file of Bossylights.
    fn with_saved(&self, saved: &[Correction]) -> Self {
        let mut next = self.clone();
        for ((_, on), (_, map)) in next.grids.iter_mut().zip(&mut next.maps.0) {
            map.saved = saved.to_vec();
            if let SongData::Read(parts) = &mut on.data {
                parts.phases = corrected_phases(map.saved_phases(), map, &on.below);
            }
        }
        next
    }

    fn on(&self, selected: Option<SelectedGrid>) -> Option<&OnGrid> {
        SelectedGrid::counts(selected, &self.grids)
    }

    /// As the picture shows it on the grid that counts, while the operator selected `selected`.
    pub(crate) fn data(&self, selected: Option<SelectedGrid>) -> &SongData {
        self.on(selected).map_or(&self.no_grid, |on| &on.data)
    }

    /// The grid on which the bars of the song count: `None` when it has none.
    pub(crate) fn grid(&self, selected: Option<SelectedGrid>) -> Option<BeatGrid> {
        Some(self.on(selected)?.grid)
    }

    /// Each grid of the song.
    pub(crate) fn all_grids(&self, selected: Option<SelectedGrid>) -> Vec<SourceGrid> {
        let counts = self.on(selected);
        (self.grids.iter())
            .map(|(from, on)| SourceGrid {
                from: *from,
                grid: on.grid,
                counts: counts.is_some_and(|counts| ptr::eq(counts, on)),
            })
            .collect()
    }

    /// Whether the operator must check the grid that counts: he did not select it, and the analysis is
    /// not sure of it.
    pub(crate) fn must_check(&self, selected: Option<SelectedGrid>) -> bool {
        selected != Some(SelectedGrid::Analysis) && self.on(selected).is_some_and(|on| on.unsure)
    }

    /// Whether VirtualDJ gives the song a grid with other bars than the grid that counts.
    fn has_other_grid(&self, selected: Option<SelectedGrid>) -> bool {
        let virtualdj = (self.grids.iter()).find(|(from, _)| *from == SelectedGrid::VirtualDj);
        self.grid(selected)
            .zip(virtualdj)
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
    /// How many times Save wrote before the reading began. The desk takes no reading that a Save
    /// overtook, because it can have the file from before it.
    saves: u64,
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

    /// The bars and the phases of the song with the audio hash `song` on each grid that it has.
    pub(crate) fn maps_of(&self, song: &[u8; 32]) -> SongMaps {
        (self.songs.get(song)).map_or_else(SongMaps::default, |read| read.maps.clone())
    }

    /// The bars and the phases of the song with the audio hash `song` on the grid that counts, while
    /// the operator selected `selected`: `None` for a recording with no grid.
    pub(crate) fn phases_of(
        &self,
        song: &[u8; 32],
        selected: Option<SelectedGrid>,
    ) -> Option<&PhaseMap> {
        self.songs.get(song)?.maps.counts(selected)
    }

    /// As [`Self::maps_of`]: `None` when the desk could not read the saved corrections of the song: with
    /// no song data, or when it left out the file of Bossylights.
    fn saved_maps_of(&self, song: &[u8; 32]) -> Option<&SongMaps> {
        let read = self.songs.get(song)?;
        let SongData::Read(SongParts { left_out, .. }) = read.data(None) else {
            return None;
        };
        (left_out.iter())
            .all(|file| file.of != SongSource::Bossylights)
            .then_some(&read.maps)
    }

    /// What each source says about the song with the audio hash `song`, on the grid that counts:
    /// `None` when its data is not read.
    pub(crate) fn detail_of(
        &self,
        song: &[u8; 32],
        selected: Option<SelectedGrid>,
    ) -> Option<&SongDetail> {
        self.songs.get(song)?.on(selected)?.detail.as_ref()
    }

    /// Whether VirtualDJ gives the song a grid with other bars than the grid that counts.
    pub(crate) fn has_other_grid(&self, song: &[u8; 32], selected: Option<SelectedGrid>) -> bool {
        (self.songs.get(song)).is_some_and(|read| read.has_other_grid(selected))
    }

    /// The data after Save wrote `saved` for the song with the audio hash `song`.
    fn with_saved(&self, song: &[u8; 32], saved: &[Correction]) -> Self {
        let mut next = self.clone();
        next.saves += 1;
        if let Some(read) = Arc::make_mut(&mut next.songs).get_mut(song) {
            *read = Arc::new(read.with_saved(saved));
        }
        next
    }

    /// The corrected phases of each song of `show` that has data and a draft, as the picture shows
    /// them (PHASE-EDIT, PHASE-SAVE).
    pub(crate) fn corrected(&self, show: &Show) -> Arc<[SongPhases]> {
        (show.song_shows())
            .filter_map(|(song, _)| {
                let (read, selected) = (self.songs.get(song)?, show.selected_grid(song));
                let map = read.maps.counts(selected)?;
                let below = read.on(selected).map_or(&[][..], |on| &on.below);
                Some(SongPhases {
                    song: AudioHash(*song),
                    phases: corrected_phases(show.draft_of(song, map)?, map, below),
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

/// Gives the desk each reading of `read`. At the end each draft that Save wrote ends. Before the
/// pictures have the data, they would show the phases without it. A draft that said no more than the
/// data before the reading ends first, because a new analysis can change the marks of the data.
pub(crate) async fn follow(api: Arc<Api>, mut read: watch::Receiver<SongFacts>) {
    let mut life = api.life.subscribe();
    loop {
        tokio::select! {
            biased;
            () = async { let _ = life.wait_for(|life| life.ending()).await; } => break,
            changed = read.changed() => if changed.is_err() { break },
        }
        end_saved_drafts(&api).await;
        let facts = read.borrow_and_update().clone();
        take(&api, |now| {
            (facts.saves == now.saves).then(|| facts.clone())
        })
        .await;
        end_saved_drafts(&api).await;
    }
}

/// Gives the desk the data that `next` makes of the data that it has: `None` changes nothing. The
/// show of the open song follows its phases (SONG-SHOW), and then the pictures get the data: so no
/// picture shows phases that the output does not play yet.
async fn take(api: &Api, next: impl Fn(&SongFacts) -> Option<SongFacts>) {
    // Another song can open between 2 turns, so the turn that finds the phases at the front
    // also gives the data. The same phases are no change, because a change runs an engine frame
    // in virtual time. A refused change leaves the show as it was. The song that the change is for is
    // still open in the turn of the change, or nothing changes and the next turn looks again.
    let mut refused = None;
    loop {
        let turn = api.turn(Turn::Press).await;
        let Some(facts) = next(&api.facts.borrow()) else {
            return;
        };
        let song = turn.publisher.sender.song();
        let maps = song.map_or_else(SongMaps::default, |song| facts.maps_of(&song));
        let now = turn.publisher.sender.phases();
        if refused == Some(song) || now.map_or(maps.0.is_empty(), |now| *now == maps) {
            api.facts.send_replace(facts);
            return;
        }
        drop(turn);
        #[cfg(feature = "test-support")]
        if let Some(song) = song {
            held_phases(&song).await;
        }
        let set = |sender: &mut Sender| {
            if sender.song() == song {
                sender.set_phases(maps)
            } else {
                Ok(())
            }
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

/// Ends each draft that the desk has as saved corrections, in the show and in the steps of Undo. A
/// draft stays while the desk cannot read the saved ones, because the show file is then its only
/// place. It also stays while it says more on another grid of the song: on a grid with longer bars 2
/// borders can be one. With none in the show there is no change, because a change runs an engine
/// frame in virtual time.
async fn end_saved_drafts(api: &Api) {
    // Edit turns: an edit that is on its way keeps the show that it started from. The data comes from
    // inside the turn: a Save that the turn waited for changed it, and with the data from before that
    // Save the steps of Undo would lose the phases that they had.
    let mut turn = api.turn(Turn::Edit).await;
    let facts = api.facts.borrow().clone();
    let maps = |song: &[u8; 32]| facts.saved_maps_of(song);
    turn.publisher.sender.end_saved_drafts_of_steps(maps);
    let none = (turn.publisher.sender.show())
        .without_saved_drafts(maps)
        .is_none();
    drop(turn);
    if none {
        return;
    }
    let end = |sender: &mut Sender| {
        let facts = api.facts.borrow().clone();
        sender.end_saved_drafts(|song| facts.saved_maps_of(song));
        Ok(())
    };
    api.changing(Turn::Edit, None, end).await;
}

/// Writes the corrected phases of the open song into the file of Bossylights (PHASE-SAVE). With no
/// draft it writes nothing. `false` when the desk could not write. The desk has the saved
/// corrections before the next edit, and [`follow`] ends the draft.
pub(crate) async fn save(api: &Api) -> bool {
    let turn = api.turn(Turn::Edit).await;
    let Some((draft, save)) = turn.publisher.sender.corrections_to_save() else {
        return true;
    };
    let song = turn.publisher.sender.song();
    // `turn` keeps the gate to the end, so an edit compares with the corrections that the file has.
    // The presses go on.
    drop(turn.publisher);
    let songs = api.songs.all();
    let song = song.and_then(|hash| Some(in_list(&songs, &hash)?.1.clone()));
    let read = (song.as_ref()).and_then(|song| {
        let read = Arc::clone(api.facts.borrow().songs.get(&song.hash)?);
        Some((read.id.clone()?, read))
    });
    let (Some(song), Some((id, read)), Some(musicky)) = (song, read, api.musicky.folder()) else {
        return false;
    };
    let hash = song.hash;
    // A piece of a phase of the data is no correction.
    let saved: Vec<Correction> = (draft.into_iter())
        .filter(|phase| phase.of.is_none())
        .map(Correction::from)
        .collect();
    let seconds = |ms: u32| f64::from(ms) / 1000.0;
    let parts: Vec<Part> = (saved.iter())
        .map(|correction| Part {
            start: seconds(correction.start),
            end: seconds(correction.end),
            label: shared_label(correction.label),
            changed: correction.changed,
        })
        .collect();
    let written = tokio::task::spawn_blocking(move || {
        let song = SongId {
            audio: song.hash,
            path: song.path.as_ref(),
            seconds: seconds(song.length),
        };
        let now = SystemTime::now();
        song_data::save(&musicky, &id, &song, &parts, &read.analysis, now)
    });
    let written = (written.await).unwrap_or_else(|error| Err(io::Error::other(error)));
    if let Err(error) = written {
        eprintln!("bossylights-engine: the corrections are not saved: {error}");
        return false;
    }
    (api.turn(Turn::Press).await.publisher.sender).saved(&save);
    take(api, |now| Some(now.with_saved(&hash, &saved))).await;
    true
}

impl PartialEq for SongFacts {
    fn eq(&self, other: &Self) -> bool {
        self.same_songs(other)
            && (self.load, self.saves, &self.musicky) == (other.load, other.saves, &other.musicky)
    }
}

/// Reads the song data below the Musicky folder `folder` for each song of `songs`. With no folder,
/// no song has data, and each has only the grids of the Song list. After each Save in `shown`, the
/// data that the desk has, and after each other folder, it reads again.
pub(crate) fn watch(
    folder: watch::Receiver<Option<PathBuf>>,
    default: Option<PathBuf>,
    songs: watch::Receiver<Arc<[show_file::Song]>>,
    hashes: Arc<Hashes>,
    shown: watch::Receiver<SongFacts>,
) -> watch::Receiver<SongFacts> {
    let mut times = Times::ZERO;
    let mut seen = None;
    let mut facts = SongFacts::before_reading(folder.borrow().is_some());
    look("song data", LOOK_EVERY, facts.clone(), move || {
        // No borrow of the list while the files are read.
        let list = Arc::clone(&songs.borrow());
        let saves = shown.borrow().saves;
        let musicky = folder.borrow().clone();
        // The paths are in it, so another folder is a change too.
        let changed = musicky
            .clone()
            .map(|musicky| Reader::new(musicky).changed());
        if (seen.as_ref()).is_some_and(|(files, read)| {
            *files == changed && Arc::ptr_eq(read, &list) && facts.saves == saves
        }) {
            return facts.clone();
        }
        let begun = Instant::now();
        let reader = musicky.clone().map(Reader::new);
        facts.reads = reader.is_some();
        let shown = musicky::shown(musicky.as_deref(), reader.as_ref(), default.as_deref());
        // The same `Arc` for the same folder, as for the songs.
        if *facts.musicky != shown {
            facts.musicky = Arc::new(shown);
        }
        let read: Facts = list
            .iter()
            .map(|song| {
                let read = data_of(reader.as_ref(), &hashes, song);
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
        facts.saves = saves;
        seen = Some((changed, list));
        facts.clone()
    })
}

fn data_of(reader: Option<&Reader>, hashes: &Hashes, song: &show_file::Song) -> SongRead {
    let in_seconds = |grid: BeatGrid| Grid {
        period: grid.period_ms / 1000.0,
        first_downbeat: grid.bar_1_ms / 1000.0,
    };
    let length = f64::from(song.length) / 1000.0;
    // A recording has no file, so no program has data of it.
    let found = reader
        .zip(song.file())
        .map_or(Found::None, |(reader, file)| {
            let virtualdj = song.grids.virtualdj.map(in_seconds);
            reader.song(
                file.as_ref(),
                song.hash,
                length,
                virtualdj,
                &hash_of(hashes),
            )
        });
    let data = match found {
        Found::None => SongData::None,
        Found::NewForm => SongData::NewForm,
        Found::Unread => SongData::Unread,
        Found::Read(read) => {
            let on = (iter::once(&read).chain(&read.others))
                .filter_map(|read| on_grid(read, song.length))
                .collect();
            return SongRead::new(Some(read.id), read.analysis, SongData::Unread, on, song);
        }
    };
    let on = (song.grids.all())
        .filter_map(|(from, grid)| {
            let seconds = in_seconds(grid);
            let bars = (seconds, bars_to(seconds, length));
            let on = OnGrid {
                grid,
                data: data.clone(),
                below: Vec::new(),
                detail: None,
                unsure: false,
            };
            Some((from, on, phase_map(bars, &[], Vec::new(), song.length)?))
        })
        .collect();
    SongRead::new(None, Vec::new(), data, on, song)
}

/// The song `read` of `length` ms on its grid: `None` when its beat is no time.
fn on_grid(read: &Song, length: u32) -> Option<(SelectedGrid, OnGrid, PhaseMap)> {
    let below = phases(read, &read.below, length);
    let map = phase_map((read.grid, read.bars), &below, saved(read, length), length)?;
    let parts = parts(read, corrected_phases(map.saved_phases(), &map, &below));
    let on = OnGrid {
        grid: parts.grid,
        data: SongData::Read(parts),
        below,
        detail: Some(detail(read, length)),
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

/// The saved corrections of `song`, each at its time in the file. The [`PhaseMap`] puts them on bars.
fn saved(song: &Song, length: u32) -> Vec<Correction> {
    (song.saved.iter())
        .map(|part| Correction {
            start: inside(part.start, length),
            end: inside(part.end, length),
            label: label(part.label),
            changed: part.changed,
        })
        .collect()
}

/// The audio hash of another file, as the reader asks for it.
fn hash_of(hashes: &Hashes) -> impl Fn(&Path) -> Option<[u8; 32]> {
    |path| Some(hashes.of(path.to_str()?).ok()?.hash)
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

/// What each source says about the song `read` of `length` ms.
fn detail(read: &Song, length: u32) -> SongDetail {
    let time = |bar| bar_start((read.grid, read.bars), bar, length);
    SongDetail {
        strips: (read.strips.iter())
            .map(|(by, phases)| SongStrip {
                from: source(*by),
                phases: numbered(
                    (phases.iter())
                        .map(|phase| phase_of(phase, time(phase.start_bar), time(phase.end_bar)))
                        .collect(),
                ),
            })
            .collect(),
        events: (read.events.iter())
            .filter_map(|event| {
                Some(SongEvent {
                    kind: event_kind(&event.kind)?,
                    start: time(event.bar),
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

/// The opposite of [`label`].
fn shared_label(label: PhaseLabel) -> Label {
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
