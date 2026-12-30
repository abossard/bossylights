//! The light that the operator gives fixtures to see where they are: Find and Highlight. It is not in the
//! show and not in the programmer. The channels are over those of the programmer and of Doctor, and below the
//! Grand Master and Blackout.
//!
//! ```text
//! Find, Highlight --> Lit --shines--> EngineCommand::Shine --> tick: Shines::over, by the time of the frame
//! ```

use crate::doctor_light::DoctorHolds;
use crate::grabs::holds_of;
use engine_core::{EngineCommand, Light, RawChange, RawHolds, Rgb, Rows};
use rig::Patch;
use std::time::Duration;

/// A fixture of Find is at full for [`BRIGHT`] of each [`ROUND`], and almost dark for the rest.
const ROUND: Duration = Duration::from_millis(500);
const BRIGHT: Duration = Duration::from_millis(300);
/// 5 % of the full intensity.
const DIM: u16 = u16::MAX / 20;

/// The fixtures with this light, by their ids.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Lit {
    /// They blink.
    pub find: Vec<u16>,
    /// They are at full.
    pub highlight: Vec<u16>,
}

impl Lit {
    pub fn is_empty(&self) -> bool {
        self.find.is_empty() && self.highlight.is_empty()
    }

    /// Those that `patch` still has.
    pub(crate) fn within(&self, patch: &Patch) -> Self {
        let there = |fixtures: &[u16]| {
            let there = fixtures.iter().copied();
            there.filter(|each| patch.has_fixture(*each)).collect()
        };
        Self {
            find: there(&self.find),
            highlight: there(&self.highlight),
        }
    }

    /// The commands that give the fixtures their light and take away the light from before.
    pub(crate) fn shines(&self, patch: &Patch) -> Vec<EngineCommand> {
        [true, false]
            .into_iter()
            .flat_map(|bright| {
                let white = |intensity| Light {
                    intensity: Some(intensity),
                    colour: Some(Rgb::WHITE),
                    ..Light::DARK
                };
                let blinks = white(if bright { u16::MAX } else { DIM });
                let find = self.find.iter().map(move |each| (*each, blinks));
                let highlight = self.highlight.iter();
                let highlight = highlight.map(move |each| (*each, white(u16::MAX)));
                // a fixture of both does not blink: the later value of a channel is the one that counts
                let bytes: std::collections::BTreeMap<_, _> = find
                    .chain(highlight)
                    .flat_map(|(fixture, value)| patch.bytes_on(fixture, &value))
                    .collect();
                let holds = holds_of(bytes.into_iter().map(|(at, byte)| (at as usize, byte)));
                core::iter::once(RawChange::Clear)
                    .chain(holds)
                    .map(move |change| EngineCommand::Shine { bright, change })
            })
            .collect()
    }
}

/// The channels of this light in the tick thread: those of the bright part of a round, and those of the rest.
pub(crate) struct Shines {
    bright: DoctorHolds,
    dim: DoctorHolds,
}

impl Shines {
    /// Room for `rows` but not for those in `had`.
    pub(crate) fn new(rows: &Rows, had: &Rows) -> Self {
        Self {
            bright: DoctorHolds::new(rows, had),
            dim: DoctorHolds::new(rows, had),
        }
    }

    pub(crate) fn take_room(&mut self, room: &mut Self) {
        self.bright.take_room(&mut room.bright);
        self.dim.take_room(&mut room.dim);
    }

    pub(crate) fn apply(&mut self, bright: bool, change: RawChange) {
        if bright {
            self.bright.apply(change);
        } else {
            self.dim.apply(change);
        }
    }

    /// The channels `raw` with this light over them, in the frame at `now`.
    pub(crate) fn over<'a>(&'a mut self, raw: &'a RawHolds, now: Duration) -> &'a RawHolds {
        if is_bright(now) {
            self.bright.over(raw)
        } else {
            self.dim.over(raw)
        }
    }
}

const fn is_bright(now: Duration) -> bool {
    now.as_millis() % ROUND.as_millis() < BRIGHT.as_millis()
}
