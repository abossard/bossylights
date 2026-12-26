//! What the MIDI controller mirrors, as the desk sees it.

use engine_core::{MappingAction, Text};
use serde::Serialize;

/// The MIDI controller and the place that it mirrors (Q37).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Controller<'a> {
    /// `None` while no controller has its cable.
    pub name: Option<&'a str>,
    /// How many times the controller showed another page. The desk shows `page` when it goes up.
    pub turn: u32,
    /// The layout that the desk shows.
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub layout: Text,
    /// The id of the page of Execute that the desk shows ([`crate::ShownPage`]).
    pub page: u32,
    /// What the next control that fits gets with Learn. `None` while Learn waits for none.
    pub learn: Option<MappingAction>,
}
