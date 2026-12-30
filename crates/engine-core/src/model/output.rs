//! Plain values that describe an output across the API and the tick.

use core::time::Duration;
use serde::{Deserialize, Serialize};

/// Which output, from 1 as a client counts.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(try_from = "u16")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(type = "number"))]
pub struct OutputNumber(u16);

impl OutputNumber {
    pub const FIRST: Self = Self(0);

    /// The number for a zero-based output slot, if the slot exists.
    pub const fn from_slot(slot: usize) -> Option<Self> {
        if slot < u16::MAX as usize {
            Some(Self(slot as u16))
        } else {
            None
        }
    }

    /// Counted from 0.
    pub const fn slot(self) -> usize {
        self.0 as usize
    }
}

impl TryFrom<u16> for OutputNumber {
    type Error = &'static str;
    fn try_from(number: u16) -> Result<Self, Self::Error> {
        if number >= 1 {
            Ok(Self(number - 1))
        } else {
            Err("outputs count from 1")
        }
    }
}

/// Frames a second.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Rate {
    #[serde(rename = "30")]
    Thirty,
    #[serde(rename = "44")]
    FortyFour,
    #[serde(rename = "60")]
    Sixty,
}

impl Rate {
    pub const fn per_second(self) -> u32 {
        match self {
            Self::Thirty => 30,
            Self::FortyFour => 44,
            Self::Sixty => 60,
        }
    }

    pub const fn period(self) -> Duration {
        Duration::from_nanos(1_000_000_000 / self.per_second() as u64)
    }
}

/// Where an attached output is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Status {
    /// No frame accepted since the output was set. Served like any other status: it
    /// stays so the user tells a device never seen from one lost (`Reconnecting`).
    NotFound,
    Connecting,
    Running,
    /// Sends failed; `failures` in a row so far, counted up to `u16::MAX`.
    Reconnecting {
        failures: u16,
    },
}

/// What happened when a frame was handed to an output.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// The device took all of it. For a kind with a thread of its own: that thread took it.
    Accepted,
    /// The device was busy: the frame was dropped, nothing waited.
    Dropped,
    /// The device refused or is gone.
    Failed,
}

/// Whether the engine's recovery worker holds a request for an output's lane.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Watch {
    Unwatched,
    Watched,
}
