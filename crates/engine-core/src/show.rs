//! The show file as the picture shows it: whether the engine keeps its patch and groups
//! in one, and why not. A state machine: [`ShowFile::changed`] and [`ShowFile::saved`] hold every transition.
//!
//! | State | A change of the show | Then, saved whole | Then, not |
//! |---|---|---|---|
//! | `None` (no `--show`) | not saved | | |
//! | `Kept` | `Saving` | | |
//! | `Saving` | `Saving` | `Kept`, or `Saving` when a newer change waits | `NotSaved` |
//! | `NotSaved` | `NotSaved` | as `Saving` | `NotSaved` |
//! | `LeftAlone` | not saved: the file is never written | | |

use crate::{Refusal, Text};
use serde::{Deserialize, Serialize};

/// Whether the engine keeps its patch in a show file.
#[expect(clippy::large_enum_variant, reason = "as `Unopened`")]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ShowFile {
    /// The engine was started without one: nothing is kept.
    None,
    /// The file on the disk has every change of the show.
    Kept,
    /// A save of the last changes waits or runs: the file does not have them yet.
    Saving,
    /// The last save failed: the file holds an older patch, or the new one not yet safe
    /// from a power cut. The next change saves again.
    NotSaved,
    /// The file is deleted or in the Trash. Nothing is written until it is back or the operator chooses
    /// a file with Save as.
    Gone,
    /// The file was not opened: the engine started with an empty patch and never writes it.
    LeftAlone { why: Unopened },
}

/// Why a show file was not opened.
#[expect(
    clippy::large_enum_variant,
    reason = "`Copy`, and there is 1 at a time"
)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Unopened {
    /// It is there, but could not be read.
    CannotRead,
    /// An older desk wrote it.
    OldFormat,
    /// Not a show file: not JSON, or not in its shape. Where it went wrong, from 1.
    Broken { line: u32, column: u32 },
    /// The fixture has the number or one of the lights of another fixture.
    Taken { fixture: u16 },
    /// A thing of the file has a wrong value or a value that is not known, in its field `field`.
    Thing {
        #[cfg_attr(feature = "ts", ts(inline))]
        kind: ThingKind,
        id: u32,
        /// Empty when the file has no name for it.
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
        /// The cue stack of a cue. `None` for a cue stack, and when the file does not have it.
        #[cfg_attr(feature = "ts", ts(inline))]
        stack: Option<NamedStack>,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        field: Text,
    },
    /// Another saved cue stack has this number.
    StackTaken { stack: u16 },
    /// A fixture or a group of the file is refused as its command would be.
    Refused { reason: Refusal },
}

/// What a thing of the show is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ThingKind {
    Stack,
    Cue,
    Fixture,
    Group,
    /// A MIDI controller.
    Input,
    Output,
    Page,
    /// A place on a page with a button, a fader or a control.
    Cell,
    /// An FX with a name, which cues use.
    Fx,
    /// Values of the beam with a name.
    Palette,
    /// A rule of Auto-DJ.
    Rule,
    /// The values of the Programmer. There is 1, with the id 1, and it is not in the show file.
    Hand,
}

/// A cue stack as the operator finds it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct NamedStack {
    pub id: u32,
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub name: Text,
}

impl ShowFile {
    /// The state after a change of the show. After a save that failed it stays `NotSaved` until a
    /// save works.
    pub const fn changed(self) -> Self {
        match self {
            Self::Kept => Self::Saving,
            Self::None | Self::Saving | Self::NotSaved | Self::Gone | Self::LeftAlone { .. } => {
                self
            }
        }
    }

    /// The state after a save: `whole` when the file was written whole.
    pub const fn saved(self, whole: bool) -> Self {
        match self {
            Self::Kept | Self::Saving | Self::NotSaved if whole => Self::Kept,
            Self::Kept | Self::Saving | Self::NotSaved => Self::NotSaved,
            Self::None | Self::Gone | Self::LeftAlone { .. } => self,
        }
    }

    /// Whether a change of the patch is saved.
    pub const fn saves(self) -> bool {
        match self {
            Self::Kept | Self::Saving | Self::NotSaved => true,
            Self::None | Self::Gone | Self::LeftAlone { .. } => false,
        }
    }
}
