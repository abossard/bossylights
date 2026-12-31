//! What the engine reports about the work of its running parts, and the audio hash of
//! a song file.

use alloc::vec::Vec;
use core::{fmt, time::Duration};
use engine_core::{Draws, FxFault, OutputNumber, Text, health::OutputWait};
use measure::{ShortSummary, Summary};
use serde::{Deserialize, Serialize, Serializer};

/// The audio hash of a song file: 32 bytes, sent as 64 lowercase hex characters.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct AudioHash(pub [u8; 32]);

impl fmt::Display for AudioHash {
    fn fmt(&self, to: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.iter().try_for_each(|byte| write!(to, "{byte:02x}"))
    }
}

impl Serialize for AudioHash {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}

/// The load that each running part of the engine reports, as the engine measures it: the
/// `Summary` of its times (A 184). A part that has not run is `None`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Load {
    /// The Playhead of the open song: its work in each frame of the engine in which it ran,
    /// so its count is the number of these frames (SONG-PLAYHEAD-LOAD, A 173).
    #[cfg_attr(feature = "ts", ts(inline))]
    pub playhead: Option<Summary>,
    /// How far the calculated song time of the deck that has the open song was from each song
    /// time that the deck reported while it played (SONG-FOLLOW-LOAD). A jump of the deck counts
    /// too. These are times of the song, and not the work of a part.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub playhead_error: Option<Summary>,
    /// The time of each audio hash that the engine made. An answer from the cache adds none.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub audio_hash: Option<Summary>,
    /// The time of each reading of the song data: one reading takes each song of the Song list.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub song_data: Option<Summary>,
    /// The link to VirtualDJ (A 186). The field is always there.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub link: LinkLoad,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub undo: UndoLoad,
    /// The time of each search for devices on the network.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub network_search: Option<Summary>,
}

/// The steps that Undo and Redo keep since the show opened.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct UndoLoad {
    pub steps: usize,
    /// Their memory in bytes. The things that the show has too do not count.
    pub bytes: usize,
}

/// An FX that runs.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct FxLoad {
    /// Its cue stack, its cue and its place in the cue, each from 1. No cue stack: the show of a song.
    /// The session log has the load, and no name of the show.
    pub stack: Option<u16>,
    pub cue: usize,
    pub place: usize,
    /// The work of each frame of the engine since it started, with the pictures that came for it.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub work: Option<ShortSummary>,
    /// `None` for an FX with no script.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(inline, optional))]
    pub picture: Option<PictureLoad>,
}

/// The pictures of all scripts together, since the engine started.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct AllScriptsLoad {
    /// How long each picture took.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub took: Option<Summary>,
    /// How old the picture was in each frame of the light that showed it.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub age: Option<Summary>,
    /// The scripts that missed a frame because no thread was free, and that still wait.
    pub waiting: usize,
    /// How old the oldest picture of these scripts is.
    #[cfg_attr(feature = "ts", ts(type = "{ secs: number, nanos: number } | null"))]
    pub oldest: Option<Duration>,
    /// The memory of the scripts in bytes.
    pub memory: usize,
}

/// The pictures of a script since its FX started.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct PictureLoad {
    /// How long each picture took.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub took: Option<ShortSummary>,
    /// How old the picture was in each frame of the light that showed it.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub age: Option<ShortSummary>,
    /// The frames that the script did not draw, because it was too slow.
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub missed: u64,
}

/// The load of the link to VirtualDJ (VDJ-LINK-LATENCY, A 186). A `Summary` is `None` until
/// its first count.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct LinkLoad {
    /// The time from the arrival of the bytes of a message to the engine frame that uses its
    /// beat or its tempo: one count for each such message.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub latency: Option<Summary>,
    /// The work of the decoder for a message that it read to its end, also a message that
    /// gives no beat and no tempo.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub work: Option<Summary>,
    /// The messages that the grammar of JSON stopped before their end.
    pub refused: u32,
}

/// The load of the previews (`Watch`): the thread that calculates the light before the press.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct PreviewLoad {
    /// The topics that all connections watch now.
    pub watched: usize,
    /// The time of each round that calculated a light: all topics, one after the other.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub round: Option<Summary>,
    /// How old each light was when it left the engine: the time since the engine frame that it is
    /// calculated from.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub age: Option<Summary>,
    /// The scripts that wait because no thread is free.
    pub waiting: usize,
    /// The memory of the scripts in bytes.
    pub memory: usize,
    /// The scripts that did not answer in the last round.
    pub no_answer: usize,
}

/// A script of an FX that runs, or a script of a preview that does not answer.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ScriptLoad {
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub file: Text,
    /// It draws for a preview, and not for the stage.
    pub preview: bool,
    /// The cue stack of the FX. `None` for a preview, and in the show of a song.
    pub stack: Option<u16>,
    /// The frames in 1 second that it did not draw.
    pub missed: u32,
    /// `false` when it gave no picture for 1 second.
    pub answers: bool,
    /// Why it did not draw the last frame.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub fault: Option<FxFault>,
}

/// How a window drew the Visualizer, or the pictures of the rig, in one way (VISUALIZER-LIVE).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct VisualizerDrew {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub draws: Draws,
    /// `None`: the window shows nothing in this way any more.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub rate: Option<DrawRate>,
}

/// How fast a window drew in the last second.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct DrawRate {
    pub frames_per_second: u32,
    /// The mean time of one draw, in ns.
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub frame_time: u64,
}

/// The load of the pictures of the rig in the windows (VISUALIZER-LIVE): for each way the numbers of
/// each window that shows it.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct VisualizerLoad {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub two_d: Vec<Drawing>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub three_d: Vec<Drawing>,
}

/// The frames of a window in the last second, and the mean time of one.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Drawing {
    pub frames_per_second: u32,
    #[cfg_attr(feature = "ts", ts(type = "{ secs: number, nanos: number }"))]
    pub frame_time: Duration,
}

impl FromIterator<(Draws, DrawRate)> for VisualizerLoad {
    fn from_iter<T: IntoIterator<Item = (Draws, DrawRate)>>(rates: T) -> Self {
        let mut load = Self::default();
        for (draws, rate) in rates {
            let windows = match draws {
                Draws::TwoD => &mut load.two_d,
                Draws::ThreeD => &mut load.three_d,
            };
            windows.push(Drawing {
                frames_per_second: rate.frames_per_second,
                frame_time: Duration::from_nanos(rate.frame_time),
            });
        }
        load
    }
}

/// The load of one output: how late its device was handed its frames, and the time from a
/// press to the frame that carries it. `None` until its first sample.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct OutputLoad {
    pub output: OutputNumber,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub lateness: Option<Summary>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub press: Option<Summary>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub wait: OutputWait,
    /// The time from the arrival of the last press to its frame at the device (REAL-DELAY).
    #[cfg_attr(feature = "ts", ts(type = "{ secs: number, nanos: number } | null"))]
    pub last_press: Option<Duration>,
}
