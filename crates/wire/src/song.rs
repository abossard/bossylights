//! The Song list as the picture sends it.

use crate::AudioHash;
use engine_core::BeatGrids;
use serde::Serialize;

/// One song of the Song list: an audio file that the desk knows.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Song<'a> {
    /// The path of the audio file on the engine.
    pub path: &'a str,
    /// The audio hash of the file: two files with the same audio are one song.
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub hash: AudioHash,
    /// The title in the tag of the file, or the name of the file when the tag has no title.
    pub title: &'a str,
    /// The length of the audio in ms.
    pub length: u32,
    /// The beat grid of each source that has one: VirtualDJ, the analysis and the BPM tag. A
    /// source that has none is `null`, and a song has no grid until a source stores one.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub grids: &'a BeatGrids,
}

/// The song that the layout Song shows as the open song (SONG-OPEN). The engine holds it, so each
/// desk page that connects shows it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct OpenSong {
    /// The place in `songs` of the open song, counted from 0. `None` while no song is open.
    pub song: Option<u32>,
    /// The place of the Playhead in the open song, in ms from its start. 0 when a song opens.
    pub playhead: u32,
    /// Whether the Playhead runs: Play shows pressed (SONG-PLAY-RUN).
    pub runs: bool,
    /// Whether PERFORM is on: the Playhead follows VirtualDJ, and no press on Play, Pause or Jump
    /// moves it (SONG-PERFORM).
    pub perform: bool,
}
