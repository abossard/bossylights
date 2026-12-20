//! What the engine reports about the work of its running parts, and the audio hash that
//! `AudioHash` answers.

use core::fmt;
use engine_core::OutputNumber;
use measure::Summary;
use serde::{Serialize, Serializer};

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
    /// The time of each audio hash that the engine made. An answer from the cache adds none.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub audio_hash: Option<Summary>,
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
}
