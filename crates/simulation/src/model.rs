//! The reference model of the slice, as `contract/slice.mjs` gives it. The latest press wins.
//! Master scales each byte with one rounding, to the nearest. Blackout makes the output dark and
//! keeps the press and Master. A command takes a place of the queue of the engine front; a wake
//! drains it.

use crate::trace::{Refusal, Reply};
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::vec::Vec;
use serde::Serialize;
use serde_json::Value;

/// The largest number of plays at one time.
pub const PLAYS: usize = 32;

/// The places of the command queue of the engine front.
pub const QUEUE: usize = 256;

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
    /// The commands in the queue since the last wake.
    queued: usize,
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
            queued: 0,
        }
    }

    /// Takes one command of `hand` and gives the reply.
    pub fn take(&mut self, hand: u8, command: Command) -> Reply {
        self.apply(hand, command)
            .unwrap_or_else(|reason| Reply::Refused { reason })
    }

    /// A press checks the look, then a free play, then the queue. A step of Blackout or the
    /// latch that changes nothing takes no place. A hand that starts to hold Blackout keeps one
    /// more place for its let-go, so the let-go always fits.
    fn apply(&mut self, hand: u8, command: Command) -> Result<Reply, Refusal> {
        match command {
            Command::Start(look) => {
                if !self.saved(look) {
                    return Err(Refusal::NoSuchLook);
                }
                let slot = match self.plays.iter().position(|&playing| playing == look) {
                    Some(slot) => slot,
                    None if self.plays.len() < PLAYS => self.plays.len(),
                    None => return Err(Refusal::PlayFull),
                };
                self.queue(1)?;
                if slot == self.plays.len() {
                    self.plays.push(look);
                }
                self.generation += 1;
                self.pressed = Some(look);
                Ok(Reply::Started {
                    slot: slot as u8,
                    generation: self.generation,
                })
            }
            Command::Master(level) => {
                self.queue(1)?;
                self.master = level;
                Ok(Reply::Accepted)
            }
            Command::Blackout(true) if !self.holding.contains(&hand) => {
                self.queue(2)?;
                self.holding.insert(hand);
                Ok(Reply::Accepted)
            }
            Command::Blackout(true) => Ok(Reply::Accepted),
            Command::Blackout(false) => {
                self.drop_hand(hand);
                Ok(Reply::Accepted)
            }
            Command::Latch(on) => {
                if on != self.latched {
                    self.queue(1)?;
                    self.latched = on;
                }
                Ok(Reply::Accepted)
            }
            Command::Marker => self.queue(1).map(|()| Reply::Accepted),
        }
    }

    /// Takes one place of the queue when `places` are free: the places that no command and no
    /// kept let-go takes.
    fn queue(&mut self, places: usize) -> Result<(), Refusal> {
        if QUEUE - self.queued - self.holding.len() < places {
            return Err(Refusal::QueueFull);
        }
        self.queued += 1;
        Ok(())
    }

    /// The connection of `hand` closed: it holds no Blackout. Its let-go takes its kept place.
    pub fn drop_hand(&mut self, hand: u8) {
        if self.holding.remove(&hand) {
            self.queued += 1;
        }
    }

    /// A wake drains the queue.
    pub fn wake(&mut self) {
        self.queued = 0;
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
