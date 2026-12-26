//! The choice of the operator for the session log (SESSION-LOG).

use alloc::string::String;
use core::net::SocketAddrV4;
use serde::{Deserialize, Serialize};

/// What the engine writes of this session. A session is one run of the engine, and it starts at
/// `Off`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum LogChoice {
    #[default]
    Off,
    /// The load of each running part.
    Metrics,
    /// The load, and the way of each press, of each report of a deck, of each beat of the sound and of each MIDI message.
    Traces,
}

/// What the operator changes of the session log. The other setting stays.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum LogSetting {
    Choice(#[cfg_attr(feature = "ts", ts(inline))] LogChoice),
    /// The address of the collector that gets the numbers and the traces of the file. `None`:
    /// nothing goes over the network.
    Collector(Option<SocketAddrV4>),
}

/// The session log, as the desk sees it.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SessionLog {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub choice: LogChoice,
    /// The path of the file of this session. `None` before the first choice that is not `Off`.
    pub file: Option<String>,
    /// The collector, also at `Off`: then it gets nothing.
    pub collector: Option<SocketAddrV4>,
    /// Whether the collector took the last request. `None` while there was none.
    pub answers: Option<bool>,
    /// Whether the log ended because the disk refused the file: until the disk takes a choice.
    pub refused: bool,
}
