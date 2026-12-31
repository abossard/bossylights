//! The setting "Musicky folder" of this computer (SETTINGS). The operator sets it, and the desk
//! never changes it itself.

use crate::Api;
use song_data::{Folder, Reader, Songs, default_folder};
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::sync::watch;
use wire::{DerivedFolder, DerivedSongs, Musicky};

pub(crate) struct Setting {
    /// The folder with no choice of the operator: `None` with no folder for application data.
    pub default: Option<PathBuf>,
    /// The file that keeps his choice. `None`: the choice ends with the engine.
    file: Option<PathBuf>,
    folder: watch::Sender<Option<PathBuf>>,
}

impl Setting {
    /// The setting of the file `file`, for the folder for application data `support`.
    pub fn new(support: Option<&Path>, file: Option<PathBuf>) -> Self {
        let default = support.map(default_folder);
        let chosen = file
            .as_deref()
            .and_then(|file| fs::read_to_string(file).ok())
            .and_then(|text| named(&text));
        let folder = watch::channel(chosen.or_else(|| default.clone())).0;
        Self {
            default,
            file,
            folder,
        }
    }

    /// The Musicky folder of now.
    pub fn folder(&self) -> Option<PathBuf> {
        self.folder.borrow().clone()
    }

    pub fn watch(&self) -> watch::Receiver<Option<PathBuf>> {
        self.folder.subscribe()
    }

    /// Takes the folder `text` that the operator typed or selected. `None`, or a text with no
    /// path: the default folder. Blocks.
    fn choose(&self, text: Option<&str>) -> io::Result<()> {
        let chosen = text.and_then(named);
        if let Some(file) = &self.file {
            match &chosen {
                Some(folder) => fs::write(file, folder.as_os_str().as_encoded_bytes())?,
                None => fs::remove_file(file).or_else(|error| {
                    if error.kind() == ErrorKind::NotFound {
                        Ok(())
                    } else {
                        Err(error)
                    }
                })?,
            }
        }
        self.folder
            .send_replace(chosen.or_else(|| self.default.clone()));
        Ok(())
    }
}

/// The folder that `text` names, from the root: `~` is the home folder. So the desk looks in no
/// folder beside the one where it runs.
fn named(text: &str) -> Option<PathBuf> {
    let text = text.trim();
    let home = text
        .strip_prefix('~')
        .filter(|rest| rest.is_empty() || rest.starts_with('/'));
    let path = match home {
        Some(rest) => PathBuf::from(std::env::var_os("HOME")?).join(rest.trim_start_matches('/')),
        None => PathBuf::from(text),
    };
    (!text.is_empty()).then(|| Path::new("/").join(path))
}

/// The folder of `reader` as the desk shows it, with the default folder `default`.
pub(crate) fn shown(
    folder: Option<&Path>,
    reader: Option<&Reader>,
    default: Option<&Path>,
) -> Musicky {
    let text = |path: &Path| path.to_string_lossy().into_owned();
    let derived = |of: Folder| DerivedFolder {
        path: text(&of.path),
        songs: match of.songs {
            Songs::Count(songs) => DerivedSongs::Count(u32::try_from(songs).unwrap_or(u32::MAX)),
            Songs::NotFound => DerivedSongs::NotFound,
            Songs::Unread => DerivedSongs::Unread,
        },
    };
    Musicky {
        folder: folder.map(text).unwrap_or_default(),
        is_default: folder == default,
        analysis: reader.map_or_else(DerivedFolder::default, |reader| derived(reader.analyses())),
        corrections: reader
            .map_or_else(DerivedFolder::default, |reader| derived(reader.corrected())),
        not_saved: None,
    }
}

/// [`Setting::choose`] on the blocking pool. `false` when the desk could not keep the choice:
/// then the folder stays.
pub(crate) async fn choose(api: Arc<Api>, text: Option<String>) -> bool {
    let chosen = tokio::task::spawn_blocking(move || api.musicky.choose(text.as_deref()));
    let chosen = chosen
        .await
        .unwrap_or_else(|error| Err(io::Error::other(error)));
    if let Err(error) = &chosen {
        eprintln!("bossylights-engine: the Musicky folder is not saved: {error}");
    }
    chosen.is_ok()
}
