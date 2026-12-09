//! The reference model of the slice, as `contract/slice.mjs` gives it. The latest press wins.
//! Master scales each byte with one rounding, to the nearest. Blackout makes the output dark and
//! keeps the press and Master.

use crate::trace::{Refusal, Reply};
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::vec::Vec;
use serde::Serialize;
use serde_json::Value;

/// The largest number of plays at one time.
pub const PLAYS: usize = 32;

/// The value of the marker: a raw hold on a channel that no light uses.
pub const MARK: u8 = 77;

/// One command of the slice.
#[derive(Debug, Clone, Copy)]
pub enum Command {
    Start(u16),
    Master(u8),
    Blackout(bool),
    Latch(bool),
    Marker,
}

impl Command {
    /// The slice command of a wire command. `None` for each other command.
    pub fn read(command: &Value) -> Option<Self> {
        let (name, body) = command.as_object()?.iter().next()?;
        let number = |key| body.get(key).and_then(Value::as_u64);
        let on = body.get("on").and_then(Value::as_bool);
        match name.as_str() {
            "StartLook" => number("look")
                .and_then(|look| u16::try_from(look).ok())
                .map(Self::Start),
            "SetMaster" => number("level")
                .and_then(|level| u8::try_from(level).ok())
                .map(Self::Master),
            "Blackout" => on.map(Self::Blackout),
            "SetBlackoutLatch" => on.map(Self::Latch),
            "SetChannel" => (number("value") == Some(MARK.into())).then_some(Self::Marker),
            _ => None,
        }
    }
}

/// What the slice model shows: the light bytes, Master and dark.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Expected {
    pub light: [u8; 6],
    pub master: u8,
    pub dark: bool,
}

/// The state of the slice model after the commands that it took.
#[derive(Debug)]
pub struct Model {
    looks: BTreeMap<u16, [u8; 3]>,
    master: u8,
    holding: BTreeSet<u8>,
    latched: bool,
    /// The look of each play, by slot. No play stops in the slice.
    plays: Vec<u16>,
    generation: u32,
    pressed: Option<u16>,
}

impl Model {
    /// The start: Master at 255, no Blackout, no plays.
    pub fn new(looks: &[(u16, [u8; 3])]) -> Self {
        Self {
            looks: looks.iter().copied().collect(),
            master: 255,
            holding: BTreeSet::new(),
            latched: false,
            plays: Vec::new(),
            generation: 0,
            pressed: None,
        }
    }

    /// Takes one command of `hand` and gives the reply.
    pub fn take(&mut self, hand: u8, command: Command) -> Reply {
        match command {
            Command::Start(look) if !self.saved(look) => Reply::Refused {
                reason: Refusal::NoSuchLook,
            },
            Command::Start(look) => {
                let slot = match self.plays.iter().position(|&playing| playing == look) {
                    Some(slot) => slot,
                    None if self.plays.len() < PLAYS => {
                        self.plays.push(look);
                        self.plays.len() - 1
                    }
                    None => {
                        return Reply::Refused {
                            reason: Refusal::PlayFull,
                        };
                    }
                };
                self.generation += 1;
                self.pressed = Some(look);
                Reply::Started {
                    slot: slot as u8,
                    generation: self.generation,
                }
            }
            Command::Master(level) => {
                self.master = level;
                Reply::Accepted
            }
            Command::Blackout(true) => {
                self.holding.insert(hand);
                Reply::Accepted
            }
            Command::Blackout(false) => {
                self.holding.remove(&hand);
                Reply::Accepted
            }
            Command::Latch(on) => {
                self.latched = on;
                Reply::Accepted
            }
            Command::Marker => Reply::Accepted,
        }
    }

    /// The connection of `hand` closed: it holds no Blackout.
    pub fn drop_hand(&mut self, hand: u8) {
        self.holding.remove(&hand);
    }

    /// The look is saved.
    pub fn saved(&self, look: u16) -> bool {
        self.looks.contains_key(&look)
    }

    /// The look of the latest press that started, if any.
    pub fn pressed(&self) -> Option<u16> {
        self.pressed
    }

    /// The light bytes of `look` under `master`, on both pixels. No look gives 0.
    pub fn frame(&self, look: Option<u16>, master: u8) -> [u8; 6] {
        let [red, green, blue] = look
            .and_then(|look| self.looks.get(&look))
            .map_or([0; 3], |pixel| {
                pixel.map(|byte| ((u16::from(byte) * u16::from(master) + 127) / 255) as u8)
            });
        [red, green, blue, red, green, blue]
    }

    /// What the model shows now.
    pub fn expected(&self) -> Expected {
        let dark = self.latched || !self.holding.is_empty();
        Expected {
            light: if dark {
                [0; 6]
            } else {
                self.frame(self.pressed, self.master)
            },
            master: self.master,
            dark,
        }
    }
}
