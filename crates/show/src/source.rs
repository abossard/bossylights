//! What goes from the Library onto a page and is no cue stack yet. [`crate::Edit`] names it, and the
//! crate that knows the fixtures makes the cue stack.

use alloc::string::String;
use alloc::vec::Vec;
use engine_core::{FxShape, GridCell, Text, Wheel};
use serde::Deserialize;

/// A thing that gives light.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Source {
    /// The colour palette with this number, from 1.
    Colour(u16),
    /// The position palette with this number, from 1.
    Position(u16),
    /// A gobo, by its picture on each type of fixture. A gobo with no picture has the same slot.
    Gobo {
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        wheel: Wheel,
        #[serde(default)]
        picture: Option<String>,
        slot: u8,
    },
    /// The FX with this script, by its file.
    Script(#[cfg_attr(feature = "ts", ts(type = "string"))] Text),
    /// The FX with this movement.
    Shape(#[cfg_attr(feature = "ts", ts(inline))] FxShape),
}

/// Puts a button for `what` on a page. A cue stack that has this light already gets 1 more button, else
/// a new one is made with the name `name`. What the change made starts with this cue stack, also when it
/// was there before.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Add {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub what: Source,
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub name: Text,
    /// The group that shows it. `None`: each fixture that can.
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(type = "string | null"))]
    pub on: Option<Text>,
    /// `None`: only the cue stack, with no new button.
    #[serde(default)]
    pub page: Option<u32>,
    /// `None`: the first free place of the page.
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(type = "[column: number, row: number] | null"))]
    pub cell: Option<GridCell>,
}

/// An FX of the Library that Fill the page can use.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Script {
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub file: Text,
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub name: Text,
}

/// Fills the free places of a page with buttons for the fixtures of the show: colours, movements, the
/// FX of `scripts` and gobos.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Fill {
    pub page: u32,
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(inline))]
    pub scripts: Vec<Script>,
}
