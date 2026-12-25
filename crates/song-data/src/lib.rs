//! The data of a song that another program made (SONG-DATA). Musicky owns the form of the
//! files: `docs/song-data.md` of its repository.
//!
//! ```text
//! QLC+/edm-analysis/index.json, final/<id>.json          the analysis
//! Musicky/corrections/<id>/{musicky,bossylights}.json    the corrections
//!        --> Reader::song --> project(analysis, tracks, order) --> Song
//! ```
//!
//! The crate reads and never writes.

mod project;
mod reader;
mod waveform;

pub use project::{
    Analysis, Event, Grid, Label, LeftOut, Part, Phase, START_ORDER, Song, Source, Track, bars_to,
    project, time_of,
};
pub use reader::{Changed, Found, Reader};
pub use waveform::{BarStems, Waveform};
