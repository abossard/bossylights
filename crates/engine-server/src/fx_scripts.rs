//! The FX scripts that the desk has: the `.js` files of the script folders, read at each
//! request and at each start of an FX, so a new file counts with no build and no restart. Only
//! this file knows which file wins: a file of the operator replaces the shipped file with the same name. The library
//! that the scripts share comes only from the shipped folder.

use engine_core::{FxFault, Text};
use fx_script::{Fault, Kind, Limits, Property, Script};
use std::collections::BTreeMap;
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use wire::{FxFailure, FxNeed, FxProperty, FxPropertyKind, FxScript};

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
    let files = files(folders, &mut fail);
    let library = library(folders, &mut fail);
    let mut scripts = Vec::new();
    for (file, path) in files {
        let loaded = text(&path).and_then(|source| load(&library, &source, 0));
        match loaded {
            Ok(script) => scripts.push(FxScript {
                file,
                name: script.name().to_owned(),
                colours: script.colours(),
                music: script.uses_audio(),
                properties: script
                    .into_limited_properties()
                    .iter()
                    .map(property)
                    .collect(),
            }),
            Err(why) => fail(&path, why),
        }
    }
    FxScripts { scripts, failures }
}

/// Stores the script `source` as `file` in the folder of the operator, and reads the folders again. A
/// script that does not load is not stored: it is a failure with the path `file`.
pub(crate) fn add(folders: &FxFolders, file: &str, source: &str) -> FxScripts {
    let stored = store(folders, file, source);
    let mut found = read(folders);
    if let Err(why) = stored {
        found.failures.push(FxFailure {
            path: file.to_owned(),
            why,
        });
    }
    found
}

fn store(folders: &FxFolders, file: &str, source: &str) -> Result<(), FxFault> {
    let own = (folders.own.as_ref()).ok_or(FxFault::CannotRead { with: None })?;
    // The name comes from a client, so it must not lead to another folder.
    let is_name = Path::new(file).file_name().is_some_and(|name| name == file);
    if !is_name || !file.ends_with(".js") || file == LIBRARY {
        return Err(FxFault::NotAFile);
    }
    load(&library(folders, |_, _| {}), source, 0)?;
    // An FX that starts now reads the old script or the new one, and never a part of it.
    let part = own.join(format!("{file}.part"));
    fs::create_dir_all(own)
        .and_then(|()| fs::write(&part, source))
        .and_then(|()| fs::rename(&part, own.join(file)))
        .map_err(|error| cannot_read(&error))
}

/// The text of the library and the text of the script `file`.
pub(crate) fn texts(folders: &FxFolders, file: &str) -> Result<(String, String), FxFault> {
    let files = files(folders, |_, _| {});
    // a show from another computer can name a script that this one does not have
    let path = files.get(file).ok_or(FxFault::CannotRead { with: None })?;
    Ok((library(folders, |_, _| {}), text(path)?))
}

/// The script with the text `source`, as the engine runs it.
pub(crate) fn load(library: &str, source: &str, seed: u32) -> Result<Script, FxFault> {
    Script::load(library, source, seed, Limits::default()).map_err(|why| match why {
        Fault::Thrown(why) => FxFault::ThrownAtStart {
            text: Text::cut(&why),
        },
        Fault::Syntax(_) | Fault::Contract(_) | Fault::Limit => fault(why),
    })
}

/// The path of each script by the name of its file. `fail` gets each folder that the engine cannot
/// read.
fn files(folders: &FxFolders, mut fail: impl FnMut(&Path, FxFault)) -> BTreeMap<String, PathBuf> {
    let mut files = BTreeMap::new();
    for folder in [&folders.shipped, &folders.own].into_iter().flatten() {
        match list(folder) {
            Ok(found) => files.extend(found),
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => fail(folder, cannot_read(&error)),
        }
    }
    files
}

/// The text of the library. Empty when the engine cannot read it: `fail` gets why.
fn library(folders: &FxFolders, mut fail: impl FnMut(&Path, FxFault)) -> String {
    let Some(path) = (folders.shipped.as_ref()).map(|shipped| shipped.join(LIBRARY)) else {
        return String::new();
    };
    text(&path).unwrap_or_else(|why| {
        fail(&path, why);
        String::new()
    })
}

fn property(of: &Property) -> FxProperty {
    FxProperty {
        name: of.name.clone(),
        display: of.display.clone(),
        kind: match &of.kind {
            Kind::List(values) => FxPropertyKind::List(values.clone()),
            Kind::Range { min, max } => FxPropertyKind::Range {
                min: *min,
                max: *max,
            },
            Kind::Float { limits } => FxPropertyKind::Float { limits: *limits },
            Kind::Text => FxPropertyKind::Text,
        },
        value: of.value.clone(),
        needs: (of.needs.iter())
            .map(|need| FxNeed {
                name: need.name.clone(),
                values: need.values.clone(),
            })
            .collect(),
    }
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

/// The fault of a script that is loaded, as the UI gets it.
pub(crate) fn fault(of: Fault) -> FxFault {
    let text = |text: String| Text::cut(&text);
    match of {
        Fault::Syntax(why) => FxFault::Syntax { text: text(why) },
        Fault::Contract(why) => FxFault::Contract { text: text(why) },
        Fault::Thrown(why) => FxFault::Thrown { text: text(why) },
        Fault::Limit => FxFault::Limit,
    }
}
