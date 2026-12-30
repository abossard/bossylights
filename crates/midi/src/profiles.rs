//! The MIDI profiles that the operator can select.

use crate::profile::Profile;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// The profiles that are in the program.
const BUILT_IN: [&str; 2] = [
    include_str!("../profiles/apc-mini-mk2.json"),
    include_str!("../profiles/launchpad-mini-mk3.json"),
];

/// The controls of more controllers, from the input profiles of QLC+ (Apache License 2.0). They have no
/// drawing and no LEDs. `theorylab/src/round4/make_profiles.py` read them.
const OF_QLC: &str = include_str!("../profiles/qlcplus.json");

/// All profiles. Each clone is the same list.
#[derive(Clone, Debug)]
pub struct Profiles {
    of_models: Arc<[Arc<Profile>]>,
    generic: Arc<Profile>,
}

impl Default for Profiles {
    fn default() -> Self {
        Self::new(None)
    }
}

impl Profiles {
    /// The profiles of the program. A profile in the folder `own` replaces the one with its name.
    pub fn new(own: Option<&Path>) -> Self {
        let drawn = BUILT_IN.iter().map(|text| Profile::read(text));
        let drawn: Result<Vec<Profile>, _> = drawn.collect();
        let more: Result<Vec<Profile>, _> = serde_json::from_str(OF_QLC);
        let mut profiles: Vec<Profile> = [drawn, more]
            .into_iter()
            .flat_map(|read| {
                read.unwrap_or_else(|error| {
                    eprintln!("the MIDI profiles of the program have an error: {error}");
                    Vec::new()
                })
            })
            .collect();
        if let Some(folder) = own {
            replace(folder, &mut profiles);
        }
        Self {
            of_models: profiles.into_iter().map(Arc::new).collect(),
            generic: Arc::new(Profile::generic()),
        }
    }

    /// Each profile, "Generic MIDI" the last one.
    pub fn iter(&self) -> impl Iterator<Item = &Arc<Profile>> {
        self.of_models.iter().chain([&self.generic])
    }

    /// The profile with this name, else "Generic MIDI".
    pub fn named(&self, name: &str) -> &Arc<Profile> {
        let named = self.iter().find(|each| each.name == name);
        named.unwrap_or(&self.generic)
    }

    /// The profile that fits the port `name` best: the one with the longest name of a port in it, else
    /// "Generic MIDI".
    pub fn proposed(&self, name: &str) -> &Arc<Profile> {
        let fits = self.iter().filter(|each| each.fits_port(name));
        let best = fits.max_by_key(|each| each.port.as_ref().map(String::len));
        best.unwrap_or(&self.generic)
    }

    /// How good the best profile fits the port `name`: 0 for none.
    pub(crate) fn fit(&self, name: &str) -> usize {
        self.proposed(name).port.as_ref().map_or(0, String::len)
    }
}

/// Puts each profile of the operator in the place of the built-in profile with its name: of the
/// JSON files in `folder`, the first one by the name of the file. The engine says which files it
/// does not use.
fn replace(folder: &Path, profiles: &mut [Profile]) {
    let entries = fs::read_dir(folder).into_iter().flatten().flatten();
    let mut files: Vec<PathBuf> = entries
        .map(|entry| entry.path())
        .filter(|file| file.extension().is_some_and(|kind| kind == "json"))
        .collect();
    files.sort();
    let mut replaced = vec![false; profiles.len()];
    for file in files {
        let read = fs::read_to_string(&file).and_then(|text| Ok(Profile::read(&text)?));
        let reason = match read {
            Ok(profile) => match profiles.iter().position(|each| each.name == profile.name) {
                None => {
                    "no profile of the desk has this name. Load the file in the layout I/O".into()
                }
                Some(at) if replaced[at] => "a file before it has a profile with this name".into(),
                Some(at) => {
                    (profiles[at], replaced[at]) = (profile, true);
                    continue;
                }
            },
            Err(error) => error.to_string(),
        };
        eprintln!("the MIDI profile {} is not used: {reason}", file.display());
    }
}
