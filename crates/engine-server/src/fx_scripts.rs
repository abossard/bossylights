//! The FX scripts that the desk has: the `.js` files of the script folders, read at each
//! request, so a new file counts with no build and no restart. Only this file knows which
//! file wins: a file of the operator replaces the shipped file with the same name. The library
//! that the scripts share comes only from the shipped folder.

use fx_script::{Fault, Limits, Script};
use std::collections::BTreeMap;
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use wire::{FxFailure, FxFault, FxScript};

/// The file of the library. It is no script.
const LIBRARY: &str = "hsvutil.js";

/// The folders of FX scripts.
#[derive(Clone, Debug, Default)]
pub struct FxFolders {
    pub shipped: Option<PathBuf>,
    /// The folder of the operator. It can be missing: then he has no scripts.
    pub own: Option<PathBuf>,
}

/// What the folders hold now, both lists in the order of the files' names.
pub(crate) struct FxScripts {
    pub scripts: Vec<FxScript>,
    pub failures: Vec<FxFailure>,
}

/// Reads `folders` and loads each script. A missing folder has no scripts. A file that the
/// engine cannot read or load is a failure, also the library, and the others stay.
pub(crate) fn read(folders: &FxFolders) -> FxScripts {
    let mut failures = Vec::new();
    let mut fail = |path: &Path, why: FxFault| {
        failures.push(FxFailure {
            path: path.display().to_string(),
            why,
        });
    };
    let mut files = BTreeMap::new();
    for folder in [&folders.shipped, &folders.own].into_iter().flatten() {
        match list(folder) {
            Ok(found) => files.extend(found),
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => fail(folder, cannot_read(&error)),
        }
    }
    let mut library = String::new();
    if let Some(shipped) = &folders.shipped {
        let path = shipped.join(LIBRARY);
        match text(&path) {
            Ok(text) => library = text,
            Err(why) => fail(&path, why),
        }
    }
    let mut scripts = Vec::new();
    for (file, path) in files {
        let loaded = text(&path).and_then(|source| {
            Script::load(&library, &source, 0, Limits::default()).map_err(not_loaded)
        });
        match loaded {
            Ok(script) => scripts.push(FxScript {
                file,
                name: script.name().to_owned(),
            }),
            Err(why) => fail(&path, why),
        }
    }
    FxScripts { scripts, failures }
}

/// The name and the path of each script file in `folder`.
fn list(folder: &Path) -> io::Result<Vec<(String, PathBuf)>> {
    let mut found = Vec::new();
    for entry in fs::read_dir(folder)? {
        let path = entry?.path();
        if path.extension().is_some_and(|extension| extension == "js")
            && let Some(name) = path.file_name()
            && name != LIBRARY
        {
            found.push((name.to_string_lossy().into_owned(), path));
        }
    }
    Ok(found)
}

/// The text of a file. A pipe or a device with a `.js` name would never end.
fn text(path: &Path) -> Result<String, FxFault> {
    if !fs::metadata(path)
        .map_err(|error| cannot_read(&error))?
        .is_file()
    {
        return Err(FxFault::NotAFile);
    }
    fs::read_to_string(path).map_err(|error| cannot_read(&error))
}

fn cannot_read(error: &io::Error) -> FxFault {
    FxFault::CannotRead {
        with: error.raw_os_error(),
    }
}

/// The fault of a script, as the UI gets it.
fn not_loaded(fault: Fault) -> FxFault {
    match fault {
        Fault::Syntax(text) => FxFault::Syntax { text },
        Fault::Contract(text) => FxFault::Contract { text },
        Fault::Thrown(text) => FxFault::Thrown { text },
        Fault::Limit => FxFault::Limit,
    }
}
