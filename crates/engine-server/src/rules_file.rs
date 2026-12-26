//! The own file of the rules of the view Engine (`--engine-rules`): while it is there, it replaces
//! the default rules.

use projection::{DEFAULT_RULES, Rules};
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

/// The rules that count, as text, and the file that they come from.
pub(crate) struct RulesFile {
    path: Option<PathBuf>,
    /// The change time and the length of the file when it was read. `None`: there is none.
    read: Option<(SystemTime, u64)>,
    text: Option<String>,
}

impl RulesFile {
    pub(crate) fn new(path: Option<PathBuf>) -> Self {
        Self {
            path,
            read: None,
            text: None,
        }
    }

    /// The rules of the file, when it changed since the last call.
    pub(crate) fn changed(&mut self) -> Option<Rules> {
        let path = self.path.as_ref()?;
        let found = fs::metadata(path).ok();
        let found = found.and_then(|file| Some((file.modified().ok()?, file.len())));
        if found == self.read {
            return None;
        }
        self.read = found;
        self.text = found.and_then(|_| fs::read_to_string(path).ok());
        Some(Rules::parse(self.text()))
    }

    pub(crate) fn text(&self) -> &str {
        self.text.as_deref().unwrap_or(DEFAULT_RULES)
    }

    /// Whether the desk can write a file of its own.
    pub(crate) fn own(&self) -> bool {
        self.path.is_some()
    }

    /// Writes `text` as the own file. `None` removes the own file.
    pub(crate) fn write(&self, text: Option<&str>) -> io::Result<()> {
        let Some(path) = &self.path else {
            return Err(ErrorKind::Unsupported.into());
        };
        let Some(text) = text else {
            return match fs::remove_file(path) {
                Err(error) if error.kind() != ErrorKind::NotFound => Err(error),
                _ => Ok(()),
            };
        };
        replace(path, text)
    }
}

/// Writes `text` as the file `path`, first as a new file and then in its place.
pub(crate) fn replace(path: &Path, text: &str) -> io::Result<()> {
    let new = path.with_extension("new");
    fs::write(&new, text)?;
    fs::rename(&new, path)
}
