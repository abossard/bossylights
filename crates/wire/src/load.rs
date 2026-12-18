//! What the engine reports about the work of its running parts, and the audio hash that
//! `AudioHash` answers.

use core::fmt;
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

/// The load that each running part of the engine reports, as the engine measures it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Load<'a> {
    /// The time of each audio hash that the engine made, in microseconds, in the order of the
    /// hashes. An answer from the cache adds none.
    #[cfg_attr(feature = "ts", ts(type = "Array<number>"))]
    pub audio_hash: &'a [u64],
}
