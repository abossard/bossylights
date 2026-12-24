//! The files of the two programs below the folder for application data.

use crate::{Analysis, Grid, LeftOut, START_ORDER, Song, Source, Track, project};
use serde::Deserialize;
use serde_json::Value;
use std::cell::OnceCell;
use std::collections::BTreeMap;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

/// The form of `final/<id>.json` that the desk knows.
const ANALYSIS_FORM: &str = "qlcplus-edm-final/3";
/// The form of a file with corrections that the desk knows.
const TRACK_FORM: &str = "song-corrections/1";
/// The beats of the analysis are this late, in s. Musicky takes it off too (D3).
const LATE: f64 = 0.012;
/// How far the length in the index can be from the length of the song, in s.
const SAME_LENGTH: f64 = 1.0;

/// What the reader has for a song.
#[derive(Clone, Debug)]
pub enum Found {
    /// No data of this song.
    None,
    /// The analysis has a form that the desk does not know.
    NewForm,
    /// A file that the desk cannot read.
    Unread,
    Read(Song),
}

/// The change time of each folder that holds song data. A program writes a file new and
/// renames it, so each write and each removal changes a folder.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Changed(Vec<(PathBuf, Option<SystemTime>)>);

#[derive(Deserialize)]
struct Indexed {
    path: PathBuf,
    duration: f64,
}

struct Corrections {
    /// The audio hash of the song, when the file has it.
    audio: Option<String>,
    source: Source,
    track: Result<Track, LeftOut>,
}

/// Reads the song data. It reads the index and the corrections one time: make a new reader to
/// see a change.
pub struct Reader {
    support: PathBuf,
    /// `None`: the index is there, and the desk cannot read it.
    index: OnceCell<Option<BTreeMap<String, Indexed>>>,
    corrections: OnceCell<BTreeMap<String, Vec<Corrections>>>,
}

impl Reader {
    /// A reader of the folder for application data at `support`.
    pub fn new(support: PathBuf) -> Self {
        Self {
            support,
            index: OnceCell::new(),
            corrections: OnceCell::new(),
        }
    }

    fn analysis_folder(&self) -> PathBuf {
        self.support.join("QLC+/edm-analysis")
    }

    fn corrections_folder(&self) -> PathBuf {
        self.support.join("Musicky/corrections")
    }

    /// Another value after a write or a removal of a file that the reader reads.
    pub fn changed(&self) -> Changed {
        let analysis = self.analysis_folder();
        let corrections = self.corrections_folder();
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
    ///
    /// The song matches by the hash in a file of corrections, then by the same path in the
    /// index, then by the same file name and the same hash.
    pub fn song(
        &self,
        path: &Path,
        audio: [u8; 32],
        length: f64,
        virtualdj: Option<Grid>,
        hash: &dyn Fn(&Path) -> Option<[u8; 32]>,
    ) -> Found {
        let hex: String = audio.iter().map(|byte| format!("{byte:02x}")).collect();
        let by_hash = self.corrections().iter().filter(|(_, files)| {
            files
                .iter()
                .any(|file| file.audio.as_deref() == Some(hex.as_str()))
        });
        for (id, _) in by_hash {
            if let Some(found) = self.analysed(id, virtualdj) {
                return found;
            }
        }
        let Some(index) = self.index() else {
            return Found::Unread;
        };
        let near = || {
            index
                .iter()
                .filter(|(_, entry)| (entry.duration - length).abs() <= SAME_LENGTH)
                .map(|(id, entry)| (id, entry.path.as_path()))
        };
        for (id, _) in near().filter(|(_, indexed)| *indexed == path) {
            if let Some(found) = self.analysed(id, virtualdj) {
                return found;
            }
        }
        let name = path.file_name();
        for (id, indexed) in near().filter(|(_, indexed)| indexed.file_name() == name) {
            if indexed != path
                && hash(indexed) == Some(audio)
                && let Some(found) = self.analysed(id, virtualdj)
            {
                return found;
            }
        }
        Found::None
    }

    /// The song of the analysis `id` with its corrections. `None` when it has no analysis.
    fn analysed(&self, id: &str, virtualdj: Option<Grid>) -> Option<Found> {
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
        let mut tracks = Vec::new();
        let mut left_out = Vec::new();
        for file in self.corrections().get(id).into_iter().flatten() {
            match &file.track {
                Ok(track) => tracks.push((file.source, track.clone())),
                Err(why) => left_out.push(*why),
            }
        }
        if let Some(grid) = virtualdj {
            let track = Track {
                grid: Some(grid),
                sections: Vec::new(),
            };
            tracks.push((Source::VirtualDj, track));
        }
        Some(Found::Read(Song {
            left_out,
            ..project(&analysis, &tracks, &START_ORDER)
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
            in_folder(&self.corrections_folder())
                .filter_map(|folder| {
                    let id = folder.file_name()?.to_str()?.to_owned();
                    let files = [
                        (Source::Bossylights, "bossylights.json"),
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
