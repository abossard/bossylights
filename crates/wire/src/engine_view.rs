//! What the view Engine shows (ENGINE-VIEW).

use alloc::string::String;
use projection::Answer;
use serde::Serialize;

/// The answer to `Engine` and to `GET /engine/projection`.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct EngineView {
    /// The engine time at the question, in ms since the engine started.
    pub at: f64,
    /// The records that the engine lost in a full ring since it started.
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub lost: u64,
    /// The text of the rules that count, when the question asks for it.
    pub text: Option<String>,
    /// Whether the engine has a place for an own file of rules (`--engine-rules`).
    pub own: bool,
    #[serde(flatten)]
    #[cfg_attr(feature = "ts", ts(flatten))]
    pub answer: Answer,
}
