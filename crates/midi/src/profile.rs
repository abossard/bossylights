//! A MIDI profile: what a controller has, as data. The rest of this file is calculations.

use engine_core::Press;
use serde::{Deserialize, Deserializer, de::Error};

const NOTE_OFF: u8 = 0x80;
const NOTE_ON: u8 = 0x90;
const CONTROLLER: u8 = 0xB0;
/// A data byte of a message, and a number of a colour, is less than this.
const DATA: u8 = 0x80;
const CHANNELS: u8 = 16;

/// The profile of one MIDI controller, as its JSON file holds it (owner, 2026-12-21).
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Profile {
    pub name: String,
    /// The name of the MIDI port with its controls and its LEDs.
    pub port: String,
    /// What a press on a mapping with no Press of its own does, and one on Blackout.
    pub press: Press,
    /// What the LED of Blackout shows while Blackout is on, when its mapping does not say it.
    pub blackout_on: Light,
    pad_led: PadLed,
    key_led: KeyLed,
    /// The colours of a pad. The place of a colour is its number, and the first one is off.
    palette: Vec<Colour>,
    pub controls: Vec<Control>,
}

/// The LED of a pad: its brightness is the MIDI channel.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct PadLed {
    dim: u8,
    bright: u8,
    states: States,
}

/// The LED of a key: it has one colour, and its state is the value.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct KeyLed {
    off: u8,
    on: u8,
    blink: u8,
    states: States,
}

/// What an LED shows in each state of its function.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct States {
    ready: Light,
    waiting: Light,
    running: Light,
}

#[derive(Clone, Copy, Debug, Deserialize)]
pub enum Light {
    Off,
    /// As `Bright` on a key.
    Dim,
    Bright,
    /// The controller blinks the LED, not on the beat. As `Beat` on a pad.
    Blink,
    /// Bright in the first half of each beat, and off in the second half.
    Beat,
}

/// A control of the controller.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Control {
    pub name: String,
    pub kind: Kind,
    /// Its column and its row on the controller. A pad mirrors the cell of a page of Execute at
    /// this place, and a fader mirrors the topmost fader of this column.
    pub place: [u16; 2],
    address: Address,
    /// What it does while the operator gives it no other function.
    pub function: Option<Function>,
    pub shift: Option<ShiftUse>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
pub enum Kind {
    /// It has an LED with colours.
    Pad,
    /// It has an LED with one colour.
    Key,
    Shift,
    Fader,
}

/// The number of a control in its MIDI messages, on the first channel.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
enum Address {
    Note(u8),
    Controller(u8),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
pub enum Function {
    /// Shows this page of Execute.
    Page(u16),
    Blackout,
    GrandMaster,
}

/// What the operator did with a control.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Input {
    Down,
    Up,
    /// Moved it to this position, from 0 to [`Input::MOST`].
    Position(u8),
}

impl Input {
    pub const MOST: u8 = DATA - 1;
}

/// What a control does while Shift is down.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
pub enum ShiftUse {
    /// The controller uses it for itself: it has no function on the desk.
    Device,
}

/// The state of the function of a control.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shows {
    Ready,
    /// It waits for its beat or its bar.
    Waiting,
    Running,
}

/// What an LED shows.
#[derive(Clone, Copy, Debug)]
pub struct Look {
    pub shows: Shows,
    /// The number of its colour, as [`Profile::nearest`] gives it. A key has one colour.
    pub colour: u8,
    /// In place of what the profile says for `Ready` and for `Running`.
    pub ready: Option<Light>,
    pub running: Option<Light>,
}

/// Red, green and blue. The text `#rrggbb` in the file.
#[derive(Clone, Copy, Debug)]
struct Colour([u8; 3]);

impl<'de> Deserialize<'de> for Colour {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let text = String::deserialize(deserializer)?;
        let number = text
            .strip_prefix('#')
            .filter(|digits| digits.len() == 6)
            .and_then(|digits| u32::from_str_radix(digits, 16).ok())
            .ok_or_else(|| D::Error::custom("a colour is #rrggbb"))?;
        let [_, red, green, blue] = number.to_be_bytes();
        Ok(Self([red, green, blue]))
    }
}

impl Profile {
    /// The profile that a JSON text holds. The operator can write one.
    pub fn read(text: &str) -> serde_json::Result<Self> {
        let profile: Self = serde_json::from_str(text)?;
        if profile.fits() {
            Ok(profile)
        } else {
            Err(serde_json::Error::custom(
                "a number does not fit in its MIDI message",
            ))
        }
    }

    /// Whether each number has room at its place in a message.
    fn fits(&self) -> bool {
        let KeyLed { off, on, blink, .. } = self.key_led;
        let addresses = self.controls.iter().map(|each| match each.address {
            Address::Note(number) | Address::Controller(number) => number,
        });
        self.pad_led.dim < CHANNELS
            && self.pad_led.bright < CHANNELS
            && self.palette.len() <= usize::from(DATA)
            && addresses.chain([off, on, blink]).all(|each| each < DATA)
    }

    /// What the operator did with a control in `message`, with the place of the control in
    /// `controls`. `None` for each other message, also for one on another channel.
    pub(crate) fn input(&self, [status, number, value]: [u8; 3]) -> Option<(usize, Input)> {
        let (address, input) = match status {
            NOTE_ON if value > 0 => (Address::Note(number), Input::Down),
            NOTE_ON | NOTE_OFF => (Address::Note(number), Input::Up),
            CONTROLLER => (Address::Controller(number), Input::Position(value)),
            _ => return None,
        };
        let is_it = |control: &Control| control.address == address;
        Some((self.controls.iter().position(is_it)?, input))
    }

    /// The columns and the rows of the pads.
    pub fn pads(&self) -> [u16; 2] {
        let pads = self.controls.iter().filter(|each| each.kind == Kind::Pad);
        pads.fold([0, 0], |[columns, rows], pad| {
            [columns.max(pad.place[0]), rows.max(pad.place[1])]
        })
    }

    /// The number of the colour of a pad that is nearest to `colour`. Of two equal colours the
    /// first one counts. It is never the colour for off.
    pub fn nearest(&self, colour: [u8; 3]) -> u8 {
        let far = |Colour(each): &Colour| -> u32 {
            let parts = each.iter().zip(colour);
            parts.map(|(a, b)| u32::from(a.abs_diff(b)).pow(2)).sum()
        };
        let lit = self.palette.iter().enumerate().skip(1);
        lit.min_by_key(|(_, each)| far(each))
            .and_then(|(number, _)| u8::try_from(number).ok())
            .unwrap_or(0)
    }

    /// The message that sets the LED of `control` to `look`, off with none. `first_half` says
    /// whether a beat is in its first half. `None` for a control with no LED.
    pub fn led(&self, control: &Control, look: Option<Look>, first_half: bool) -> Option<[u8; 3]> {
        let Address::Note(note) = control.address else {
            return None;
        };
        let light = |states: States| {
            look.map_or(Light::Off, |look| match look.shows {
                Shows::Ready => look.ready.unwrap_or(states.ready),
                Shows::Waiting => states.waiting,
                Shows::Running => look.running.unwrap_or(states.running),
            })
        };
        match control.kind {
            Kind::Pad => {
                let led = &self.pad_led;
                let colour = look.map_or(0, |look| look.colour);
                let (channel, colour) = match light(led.states) {
                    Light::Dim => (led.dim, colour),
                    Light::Bright => (led.bright, colour),
                    Light::Blink | Light::Beat if first_half => (led.bright, colour),
                    Light::Off | Light::Blink | Light::Beat => (led.bright, 0),
                };
                Some([NOTE_ON | channel, note, colour])
            }
            Kind::Key => {
                let led = &self.key_led;
                let value = match light(led.states) {
                    Light::Dim | Light::Bright => led.on,
                    Light::Blink => led.blink,
                    Light::Beat if first_half => led.on,
                    Light::Off | Light::Beat => led.off,
                };
                Some([NOTE_ON, note, value])
            }
            Kind::Shift | Kind::Fader => None,
        }
    }
}
