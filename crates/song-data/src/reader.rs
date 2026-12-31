//! The files of the two programs below the Musicky folder. Only this file knows the paths below it.

use crate::project::with_grid;
use crate::waveform::waveform_of;
use crate::{Analysis, Grid, LeftOut, Part, START_ORDER, Song, Source, Track, Waveform, project};
use serde::Deserialize;
use serde_json::Value;
use std::cell::OnceCell;
use std::collections::BTreeMap;
use std::fs;
use std::io::ErrorKind;
use std::iter;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

/// The form of `final/<id>.json` that the desk knows.
const ANALYSIS_FORM: &str = "qlcplus-edm-final/3";
/// The form of a file with corrections that the desk knows.
pub(crate) const TRACK_FORM: &str = "song-corrections/1";
/// The file with the corrections of Bossylights, in the folder of its song.
pub(crate) const OWN_FILE: &str = "bossylights.json";
/// The beats of the analysis are this late, in s. Musicky takes it off too (D3).
pub(crate) const LATE: f64 = 0.012;
/// How far the length in the index can be from the length of the song, in s.
const SAME_LENGTH: f64 = 1.0;

/// What the reader has for a song.
#[derive(Clone, Debug)]
#[expect(
    clippy::large_enum_variant,
    reason = "a value lives only until the caller takes the song out of it"
)]
pub enum Found {
    /// No data of this song.
    None,
    /// The analysis has a form that the desk does not know.
    NewForm,
    /// A file that the desk cannot read.
    Unread,
    Read(Song),
}

impl Songs {
    /// What the error of the reading of a folder says about it.
    fn of(error: std::io::Error) -> Self {
        if matches!(error.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) {
            Self::NotFound
        } else {
            Self::Unread
        }
    }
}

/// The change time of each folder that holds song data. A program writes a file new and
/// renames it, so each write and each removal changes a folder.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Changed(Vec<(PathBuf, Option<SystemTime>)>);

#[derive(Deserialize)]
struct Indexed {
    path: PathBuf,
    duration: f64,
    /// The audio hash of the song in hex digits. An older index does not have it.
    audio: Option<String>,
}

struct Corrections {
    /// The audio hash of the song, when the file has it.
    audio: Option<String>,
    source: Source,
    track: Result<Track, LeftOut>,
}

/// What a folder below the Musicky folder has.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Songs {
    /// The number of the songs with a file in the folder.
    Count(usize),
    #[default]
    NotFound,
    /// The desk cannot read the folder.
    Unread,
}

/// A folder that the reader reads.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Folder {
    pub path: PathBuf,
    pub songs: Songs,
}

/// The Musicky folder of an operator who selected no other one, in the folder for application data
/// `support`.
pub fn default_folder(support: &Path) -> PathBuf {
    support.join("Musicky")
}

/// Reads the song data. It reads the index and the corrections one time: make a new reader to
/// see a change.
pub struct Reader {
    musicky: PathBuf,
    /// `None`: the index is there, and the desk cannot read it.
    index: OnceCell<Option<BTreeMap<String, Indexed>>>,
    corrections: OnceCell<BTreeMap<String, Vec<Corrections>>>,
}

impl Reader {
    /// A reader of the Musicky folder `musicky`.
    pub fn new(musicky: PathBuf) -> Self {
        Self {
            musicky,
            index: OnceCell::new(),
            corrections: OnceCell::new(),
        }
    }

    fn analysis_folder(&self) -> PathBuf {
        self.musicky.join("edm-analysis")
    }

    /// The folder of the analyses, with the number of the songs that have one.
    pub fn analyses(&self) -> Folder {
        let path = self.analysis_folder();
        let songs = fs::read_dir(&path).map_or_else(Songs::of, |_| {
            match fs::read_dir(path.join("final")) {
                Ok(files) => Songs::Count(
                    files
                        .flatten()
                        .filter(|file| file.path().extension().is_some_and(|end| end == "json"))
                        .count(),
                ),
                Err(error) if error.kind() == ErrorKind::NotFound => Songs::Count(0),
                Err(_) => Songs::Unread,
            }
        });
        Folder { path, songs }
    }

    /// The folder of the corrections, with the number of the songs that have some.
    pub fn corrected(&self) -> Folder {
        let path = corrections_folder(&self.musicky);
        let songs =
            fs::read_dir(&path).map_or_else(Songs::of, |_| Songs::Count(self.corrections().len()));
        Folder { path, songs }
    }

    /// Another value after a write or a removal of a file that the reader reads.
    pub fn changed(&self) -> Changed {
        let analysis = self.analysis_folder();
        let corrections = corrections_folder(&self.musicky);
        let mut folders = vec![analysis.join("final"), analysis, corrections.clone()];
        folders.extend(in_folder(&corrections));
        folders.sort();
        Changed(
            folders
                .into_iter()
                .map(|folder| {
                    let changed = fs::metadata(&folder).and_then(|data| data.modified());
                    (folder, changed.ok())
                })
                .collect(),
        )
    }

    /// The data of the song at `path` with the audio hash `audio` and `length` s. `virtualdj`
    /// is the grid of VirtualDJ, and `hash` gives the audio hash of another file.
    pub fn song(
        &self,
        path: &Path,
        audio: [u8; 32],
        length: f64,
        virtualdj: Option<Grid>,
        hash: &dyn Fn(&Path) -> Option<[u8; 32]>,
    ) -> Found {
        for id in self.ids(path, audio, length, hash) {
            let Some(id) = id else {
                return Found::Unread;
            };
            if let Some(found) = self.analysed(id, audio, length, virtualdj) {
                return found;
            }
        }
        Found::None
    }

    /// The folder with the corrections of Bossylights of the song with the audio hash `audio`, by its
    /// id, and what the file has: nothing when the desk cannot read it.
    pub fn own(&self, audio: [u8; 32]) -> Option<(&str, &[Part])> {
        let (id, file) = self.own_file(audio)?;
        let parts = file.track.as_ref().map(|track| &*track.sections);
        Some((id, parts.unwrap_or_default()))
    }

    fn own_file(&self, audio: [u8; 32]) -> Option<(&str, &Corrections)> {
        let hex = hex(audio);
        (self.corrections().iter())
            .flat_map(|(id, files)| files.iter().map(move |file| (id.as_str(), file)))
            .find(|(_, file)| {
                file.source == Source::Bossylights && file.audio.as_deref() == Some(hex.as_str())
            })
    }

    /// The waveform of the song at `path` with the audio hash `audio` and `length` s, from its
    /// raw analysis. `None` when the song has none that the desk can read.
    pub fn waveform(
        &self,
        path: &Path,
        audio: [u8; 32],
        length: f64,
        hash: &dyn Fn(&Path) -> Option<[u8; 32]>,
    ) -> Option<Waveform> {
        let text = self
            .ids(path, audio, length, hash)
            .map_while(|id| id)
            .find_map(
                |id| match fs::read(self.analysis_folder().join(format!("{id}.json"))) {
                    Err(error) if error.kind() == ErrorKind::NotFound => None,
                    read => Some(read),
                },
            )?;
        waveform_of(&text.ok()?)
    }

    /// The ids of the analyses that can be of the song, the best first: by the hash in a file of
    /// corrections, then by the same path in the index, then by the hash in the index, then, for an
    /// entry without a hash, by the same file name and the same hash. `None` in place of an id:
    /// the index is there, and the desk cannot read it. The index and each other file are read only
    /// when the ids before them are not enough.
    fn ids<'a>(
        &'a self,
        path: &'a Path,
        audio: [u8; 32],
        length: f64,
        hash: &'a dyn Fn(&Path) -> Option<[u8; 32]>,
    ) -> impl Iterator<Item = Option<&'a str>> {
        let hex = hex(audio);
        let indexed_hex = hex.clone();
        let by_hash = self
            .corrections()
            .iter()
            .filter(move |(_, files)| {
                files
                    .iter()
                    .any(|file| file.audio.as_deref() == Some(hex.as_str()))
            })
            .map(|(id, _)| Some(id.as_str()));
        let by_index = iter::once_with(|| self.index()).flat_map(move |index| {
            let entries = move || index.into_iter().flatten();
            let near = move || {
                entries().filter(move |(_, entry)| (entry.duration - length).abs() <= SAME_LENGTH)
            };
            let by_path = near().filter(move |(_, entry)| entry.path == path);
            let hex = indexed_hex.clone();
            let by_audio =
                entries().filter(move |(_, entry)| entry.audio.as_deref() == Some(hex.as_str()));
            let by_name = near().filter(move |(_, entry)| {
                entry.audio.is_none()
                    && entry.path != path
                    && entry.path.file_name() == path.file_name()
                    && hash(&entry.path) == Some(audio)
            });
            let found = by_path.chain(by_audio).chain(by_name);
            let found = found.map(|(id, _)| Some(id.as_str()));
            index.is_none().then_some(None).into_iter().chain(found)
        });
        by_hash.chain(by_index)
    }

    /// The song of the analysis `id` with its corrections. `None` when it has no analysis. The
    /// corrections of Bossylights can be from before the analysis: then they are in another folder.
    fn analysed(
        &self,
        id: &str,
        audio: [u8; 32],
        length: f64,
        virtualdj: Option<Grid>,
    ) -> Option<Found> {
        let file = self.analysis_folder().join(format!("final/{id}.json"));
        let text = match fs::read(file) {
            Ok(text) => text,
            Err(error) if error.kind() == ErrorKind::NotFound => return None,
            Err(_) => return Some(Found::Unread),
        };
        let Ok(value) = serde_json::from_slice::<Value>(&text) else {
            return Some(Found::Unread);
        };
        if value.get("schema").and_then(Value::as_str) != Some(ANALYSIS_FORM) {
            return Some(Found::NewForm);
        }
        let Ok(mut analysis) = Analysis::deserialize(value) else {
            return Some(Found::Unread);
        };
        if analysis.grid.grid.period <= 0.0 {
            return Some(Found::Unread);
        }
        analysis.grid.grid.first_downbeat -= LATE;
        for event in &mut analysis.events {
            event.time -= LATE;
        }
        analysis.over_file(length);
        let mut tracks = Vec::new();
        let mut left_out = Vec::new();
        let here = self.corrections().get(id).map_or(&[][..], Vec::as_slice);
        let has_own = here.iter().any(|file| file.source == Source::Bossylights);
        let own = self.own_file(audio).filter(|_| !has_own);
        for file in here.iter().chain(own.map(|(_, file)| file)) {
            match &file.track {
                Ok(track) => tracks.push((file.source, track.clone())),
                Err(why) => left_out.push(*why),
            }
        }
        if let Some(grid) = virtualdj {
            let track = Track {
                grid: Some(grid),
                ..Track::default()
            };
            tracks.push((Source::VirtualDj, track));
        }
        let on = |source| Song {
            id: id.to_owned(),
            left_out: left_out.clone(),
            ..project(&analysis, &tracks, &START_ORDER, source)
        };
        let others = with_grid(&tracks, &START_ORDER).skip(1);
        Some(Found::Read(Song {
            others: others.map(|source| on(Some(source))).collect(),
            ..on(None)
        }))
    }

    /// The songs of the index, without each entry that the desk cannot read.
    fn index(&self) -> Option<&BTreeMap<String, Indexed>> {
        self.index
            .get_or_init(|| {
                let text = match fs::read(self.analysis_folder().join("index.json")) {
                    Ok(text) => text,
                    Err(error) if error.kind() == ErrorKind::NotFound => {
                        return Some(BTreeMap::new());
                    }
                    Err(_) => return None,
                };
                let entries: BTreeMap<String, Value> = serde_json::from_slice(&text).ok()?;
                Some(
                    entries
                        .into_iter()
                        .filter_map(|(id, entry)| Some((id, Indexed::deserialize(entry).ok()?)))
                        .collect(),
                )
            })
            .as_ref()
    }

    fn corrections(&self) -> &BTreeMap<String, Vec<Corrections>> {
        self.corrections.get_or_init(|| {
            in_folder(&corrections_folder(&self.musicky))
                .filter_map(|folder| {
                    let id = folder.file_name()?.to_str()?.to_owned();
                    let files = [
                        (Source::Bossylights, OWN_FILE),
                        (Source::Musicky, "musicky.json"),
                    ]
                    .into_iter()
                    .filter_map(|(source, name)| corrections_of(source, &folder.join(name)))
                    .collect();
                    Some((id, files))
                })
                .collect()
        })
    }
}

/// The audio hash `audio` as the files have it.
pub(crate) fn hex(audio: [u8; 32]) -> String {
    audio.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// The folder below `support` with one folder of corrections for each song, by its id.
pub(crate) fn corrections_folder(musicky: &Path) -> PathBuf {
    musicky.join("corrections")
}

/// What the folder `folder` holds: nothing when the desk cannot read it.
fn in_folder(folder: &Path) -> impl Iterator<Item = PathBuf> {
    fs::read_dir(folder)
        .into_iter()
        .flatten()
        .filter_map(|entry| Some(entry.ok()?.path()))
}

/// The corrections in `file`, or why the desk leaves them out. `None` when there is no file. The
/// audio hash also counts in a file of another form: with it the song keeps its analysis.
fn corrections_of(source: Source, file: &Path) -> Option<Corrections> {
    let value = match fs::read(file) {
        Ok(text) => serde_json::from_slice::<Value>(&text).ok(),
        Err(error) if error.kind() == ErrorKind::NotFound => return None,
        Err(_) => None,
    };
    let left_out = |new_form| LeftOut {
        of: source,
        new_form,
    };
    let audio = value
        .as_ref()
        .and_then(|value| value.pointer("/song/audio")?.as_str())
        .map(str::to_owned);
    let track = match value {
        None => Err(left_out(false)),
        Some(value) if value.get("schema").and_then(Value::as_str) != Some(TRACK_FORM) => {
            Err(left_out(true))
        }
        Some(value) => Track::deserialize(value).map_err(|_| left_out(false)),
    };
    Some(Corrections {
        audio,
        source,
        track,
    })
}
