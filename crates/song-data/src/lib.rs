//! The data of a song that another program made (SONG-DATA). Musicky owns the form of the
//! files: `docs/song-data.md` of its repository.
//!
//! ```text
//! <Musicky folder>/edm-analysis/index.json, final/<id>.json        the analysis
//! <Musicky folder>/corrections/<id>/{musicky,bossylights}.json     the corrections
//!        --> Reader::song --> project(analysis, tracks, order) --> Song
//! the corrections of the operator + the analysis --> save --> bossylights.json
//! ```
//!
//! The crate writes only `bossylights.json`: each other file belongs to another program.

mod project;
mod reader;
mod waveform;
mod writer;

pub use project::{
    Analysis, Event, Grid, Label, LeftOut, Part, Phase, START_ORDER, Song, Source, Track, bars_to,
    from_start, project, time_of,
};
pub use reader::{Changed, Folder, Found, Reader, Songs, default_folder};
pub use waveform::{BarStems, Waveform};
pub use writer::{SongId, save};
