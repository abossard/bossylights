//! The setting "Musicky folder" of this computer, and what the desk reads below it (SETTINGS).

use alloc::string::String;
use serde::Serialize;

/// What a folder below the Musicky folder has.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum DerivedSongs {
    /// The number of the songs with a file in the folder.
    Count(u32),
    #[default]
    NotFound,
    /// The desk cannot read the folder.
    Unread,
}

/// A folder that the desk reads below the Musicky folder.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct DerivedFolder {
    pub path: String,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub songs: DerivedSongs,
}

/// The Musicky folder, as the desk sees it.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Musicky {
    /// Empty with no folder.
    pub folder: String,
    /// Whether it is the folder of an operator who selected no other one.
    pub is_default: bool,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub analysis: DerivedFolder,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub corrections: DerivedFolder,
    /// The title of a song whose corrected phases the desk could not write: it tries again.
    pub not_saved: Option<String>,
}
