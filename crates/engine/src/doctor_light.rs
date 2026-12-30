//! The light of Doctor (DOCTOR-LIGHT): it lights fixtures on the real rig, and it is not in the show
//! and not in the programmer. This module says who has the light, when Doctor can have it, and
//! which channels it holds.
//!
//! ```text
//! permit --> the front: the hand that permitted it --> EngineCommand::Doctor --> tick: DoctorHolds
//! a cue stack starts, Blackout, PERFORM, the Grand Master moves, Patch changes,
//! the hand is gone, End step --> the holds go
//! ```
//!
//! The channels are over the raw channels of the programmer, and below Master and Blackout. So
//! Doctor has its light only while the Grand Master is at full: the lights get what it sends. Record
//! reads the holds of the front, which do not have them.

use crate::Hand;
use crate::grabs::holds_of;
use engine_core::{EngineCommand, Light, RawChange, RawHolds, Rows};
use rig::Patch;

/// Why Doctor can have no light now.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DoctorWaits {
    /// A cue stack plays, or is in its Fade out.
    Plays,
    /// The Grand Master is not at full.
    Master,
    Blackout,
    Perform,
}

impl DoctorWaits {
    pub(crate) fn of(plays: bool, master: u8, blackout: bool, perform: bool) -> Option<Self> {
        let why = [
            (perform, Self::Perform),
            (plays, Self::Plays),
            (master < u8::MAX, Self::Master),
            (blackout, Self::Blackout),
        ];
        why.into_iter().find_map(|(is, why)| is.then_some(why))
    }
}

/// Who permitted the light of Doctor. The light ends with this permission.
#[derive(Debug, Default)]
pub(crate) struct DoctorLight(Option<Hand>);

impl DoctorLight {
    pub(crate) fn permit(&mut self, hand: Hand) {
        self.0 = Some(hand);
    }

    pub(crate) fn is_permitted(&self) -> bool {
        self.0.is_some()
    }

    pub(crate) fn is_of(&self, hand: Hand) -> bool {
        self.0 == Some(hand)
    }

    /// The command that ends the light. `None` when nobody permitted it.
    pub(crate) fn end(&self) -> Option<EngineCommand> {
        self.0.map(|_| EngineCommand::Doctor(RawChange::Clear))
    }

    pub(crate) fn ended(&mut self) {
        self.0 = None;
    }
}

/// The commands that give each fixture of `lights` its values and take away the light from before.
pub(crate) fn shows(patch: &Patch, lights: &[(String, Light)]) -> Vec<EngineCommand> {
    let bytes = lights
        .iter()
        .flat_map(|(name, value)| patch.bytes_of(name, value));
    let holds = holds_of(bytes.map(|(at, byte)| (at as usize, byte)));
    let changes = core::iter::once(RawChange::Clear).chain(holds);
    changes.map(EngineCommand::Doctor).collect()
}

/// The channels of the light in the tick thread.
pub(crate) struct DoctorHolds {
    held: RawHolds,
    lights: bool,
    /// The raw channels of the programmer with this light over them.
    shown: RawHolds,
}

impl DoctorHolds {
    /// Room for `rows` but not for those in `had`.
    pub(crate) fn new(rows: &Rows, had: &Rows) -> Self {
        Self {
            held: RawHolds::new(rows, had),
            lights: false,
            shown: RawHolds::new(rows, had),
        }
    }

    pub(crate) fn take_room(&mut self, room: &mut Self) {
        self.held.take_room(&mut room.held);
        self.shown.take_room(&mut room.shown);
    }

    pub(crate) fn apply(&mut self, change: RawChange) {
        self.held.change(change);
        self.lights = change != RawChange::Clear;
    }

    /// The channels of this light with their values, while there is one.
    pub(crate) fn holds(&self) -> Option<&RawHolds> {
        self.lights.then_some(&self.held)
    }

    /// The raw channels `raw` with this light over them.
    pub(crate) fn over<'a>(&'a mut self, raw: &'a RawHolds) -> &'a RawHolds {
        if !self.lights {
            return raw;
        }
        self.shown.lay(raw, &self.held);
        &self.shown
    }
}
