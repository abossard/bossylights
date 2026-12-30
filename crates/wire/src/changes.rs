use alloc::string::String;
use alloc::vec::Vec;
use engine_core::{Changed, Panel, Rgb};
use serde::Serialize;

/// A change that waits until the operator accepts or rejects it, because it can break the show or the real
/// rig must follow it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct WaitingChange {
    pub of: Changed,
    pub name: String,
    /// He removed the thing. Else it has other settings.
    pub removed: bool,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub used: ChangeUse,
    /// As he accepted it, and as it is now: `null` for what has no setting to show.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub was: Option<ChangeOf>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub now: Option<ChangeOf>,
    /// What cues use of a fixture and its new type or mode does not have.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub lost: Vec<LostUse>,
}

/// What uses the thing.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ChangeUse {
    pub stacks: usize,
    pub songs: usize,
    pub all_songs: bool,
    /// The controls of MIDI controllers.
    pub controls: usize,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ChangeOf {
    Fixture {
        universe: u16,
        address: u16,
        maker: String,
        model: String,
        mode: String,
        panel: Option<Panel>,
    },
    Colour(Rgb),
    Universes(Vec<u16>),
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct LostUse {
    pub name: String,
    pub cues: usize,
}
