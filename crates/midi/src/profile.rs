//! A MIDI profile: what a controller has, as data. The rest of this file is calculations.

use engine_core::Press;
use serde::{Deserialize, Deserializer, de::Error};

const NOTE_OFF: u8 = 0x80;
const NOTE_ON: u8 = 0x90;
const CONTROLLER: u8 = 0xB0;
const PROGRAM: u8 = 0xC0;
const PITCH: u8 = 0xE0;
/// A data byte of a message, and a number of a colour, is less than this.
const DATA: u8 = 0x80;
const CHANNELS: u8 = 16;
/// The first and the last byte of a system exclusive message.
const EXCLUSIVE: u8 = 0xF0;
const END: u8 = 0xF7;

/// The other port of a controller, and what the desk says when the controller sends there.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OtherMode {
    pub port: String,
    pub says: String,
}

/// The profile of one MIDI controller, as its JSON file holds it (owner, 2026-12-21).
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Profile {
    pub name: String,
    #[serde(default)]
    pub maker: String,
    /// Where its numbers come from.
    pub source: Option<String>,
    /// The name of the MIDI port with its controls and its LEDs, or a part of that name. With none
    /// the desk proposes it for no port.
    pub port: Option<String>,
    /// The mode of the controller in which its pads send on another port, where the desk cannot use them.
    pub other_mode: Option<OtherMode>,
    /// The message that the controller gets before the first LED, and the one after the last one.
    #[serde(default)]
    pub(crate) open: Message,
    #[serde(default)]
    pub(crate) close: Message,
    /// What a press on a mapping with no Press of its own does, and one on Blackout.
    #[serde(default)]
    pub press: Press,
    /// What the LED of Blackout shows while Blackout is on, when its mapping does not say it.
    #[serde(default = "beat")]
    pub blackout_on: Light,
    pad_led: Option<Led>,
    key_led: Option<Led>,
    /// The colours of an LED with numbers for its colours. The place of a colour is its number,
    /// and the first one is off.
    #[serde(default)]
    palette: Vec<Colour>,
    pub controls: Vec<Control>,
}

const fn beat() -> Light {
    Light::Beat
}

const fn first_channel() -> u8 {
    1
}

/// How the controller takes what an LED shows.
#[derive(Debug, Deserialize)]
#[serde(tag = "kind")]
enum Led {
    Palette(PaletteLed),
    Rgb(RgbLed),
    OneColour(OneColourLed),
}

/// An LED with a number for each colour: its brightness is the MIDI channel.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct PaletteLed {
    dim: u8,
    bright: u8,
    /// The channels on which the controller itself pulses the LED, blinks it quickly and blinks it slowly.
    /// With none the desk does it on the beat.
    pulse: Option<u8>,
    blink_fast: Option<u8>,
    blink_slow: Option<u8>,
    states: States,
}

impl PaletteLed {
    /// The channel on which the controller shows `light` by itself.
    const fn channel(&self, light: Light) -> Option<u8> {
        match light {
            Light::Pulse => self.pulse,
            Light::BlinkFast => self.blink_fast,
            Light::BlinkSlow => self.blink_slow,
            Light::Off
            | Light::Dim
            | Light::Bright
            | Light::Blink
            | Light::Beat
            | Light::Slow
            | Light::Flash => None,
        }
    }
}

/// An LED that takes red, green and blue: `message`, the number of the control, the 3 parts and
/// the end of a system exclusive message.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct RgbLed {
    message: Message,
    /// The brightness of `Dim`, as a part of 127.
    dim: u8,
    states: States,
}

/// An LED with one colour: its state is the value.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct OneColourLed {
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
    #[serde(default = "slow")]
    hidden: Light,
    #[serde(default = "flash")]
    elsewhere: Light,
    #[serde(default = "pulse")]
    records: Light,
    #[serde(default = "blink_fast")]
    double: Light,
    #[serde(default = "blink_slow")]
    half: Light,
}

const fn slow() -> Light {
    Light::Slow
}

const fn flash() -> Light {
    Light::Flash
}

const fn pulse() -> Light {
    Light::Pulse
}

const fn blink_fast() -> Light {
    Light::BlinkFast
}

const fn blink_slow() -> Light {
    Light::BlinkSlow
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
pub enum Light {
    Off,
    /// As `Bright` on an LED with one colour.
    Dim,
    Bright,
    /// The controller blinks an LED with one colour, not on the beat. As `Beat` on each other LED.
    Blink,
    /// Bright in the first half of each beat, and off in the second half.
    Beat,
    /// Bright for 2 beats, and dim for 2 beats. An LED with one colour is off in place of dim.
    Slow,
    /// Bright for the first quarter of each second beat, else dim. An LED with one colour is off in place
    /// of dim.
    Flash,
    /// Bright in the first half of each beat, and dim in the second half. An LED with one colour is off in
    /// place of dim.
    Pulse,
    /// On and off 2 times in each beat.
    BlinkFast,
    /// On for 1 beat, and off for 1 beat.
    BlinkSlow,
}

/// A control of the controller.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Control {
    pub name: String,
    pub kind: Kind,
    /// Its column and its row on the controller. A pad mirrors the cell of a page of Execute at
    /// this place, and a fader mirrors the topmost fader of this column. With none it has no place in
    /// the drawing, and only a mapping gives it a function.
    pub place: Option<[u16; 2]>,
    address: Address,
    /// The MIDI channel of its messages, from 1.
    #[serde(default = "first_channel")]
    channel: u8,
    /// What it does while the operator gives it no other function.
    pub function: Option<Function>,
    pub shift: Option<ShiftUse>,
    /// The colour of its LED, when the LED has only one.
    colour: Option<Colour>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
pub enum Kind {
    /// Its LED is `pad_led` of the profile.
    Pad,
    /// Its LED is `key_led` of the profile.
    Key,
    Shift,
    Fader,
    Knob,
    /// A controller change of Generic MIDI. Its messages do not say if it is a button or a fader: its
    /// function decides it.
    Any,
}

impl Kind {
    /// Whether a level can be its function, and whether a press can.
    pub const fn takes(self, level: bool) -> bool {
        match self {
            Self::Fader | Self::Knob => level,
            Self::Pad | Self::Key => !level,
            Self::Any => true,
            Self::Shift => false,
        }
    }
}

impl Control {
    /// The message that it sends, for example "CC 7, channel 2".
    pub fn sends(&self) -> String {
        let (what, number) = match self.address {
            Address::Note(number) => ("Note", format!(" {number}")),
            Address::Controller(number) => ("CC", format!(" {number}")),
            Address::Program(number) => ("Program", format!(" {number}")),
            Address::Pitch => ("Pitch bend", String::new()),
        };
        match self.channel {
            1 => format!("{what}{number}"),
            channel => format!("{what}{number}, channel {channel}"),
        }
    }
}

/// The number of a control in its MIDI messages.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
enum Address {
    Note(u8),
    Controller(u8),
    /// A program change. It has no message for its end.
    Program(u8),
    /// The pitch bend of the channel: a fader.
    Pitch,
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
    /// Pressed it, and the controller does not say when the press ends.
    Tap,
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
    /// It waits for its beat or its bar, or it shows the beat.
    Waiting,
    Running,
    /// It runs, but other cue stacks have all of its channels.
    Hidden,
    /// A page that is not open, and a cue stack of it runs.
    Elsewhere,
    /// A free cell while Record waits for a cell.
    Records,
    /// The Speed is Double, or Half.
    Double,
    Half,
}

/// The part of 4 beats, for the LEDs that change with the beat.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Phase {
    /// The quarters of a beat since the first of the 4 beats, 0 to 15.
    quarter: u8,
}

impl Phase {
    pub fn at(beat: f64) -> Self {
        let quarters = beat.rem_euclid(4.0) * 4.0;
        let quarter = (1..16).rev().find(|each| f64::from(*each) <= quarters);
        Self {
            quarter: quarter.unwrap_or(0),
        }
    }

    const fn first_half(self) -> bool {
        self.quarter % 4 < 2
    }
}

/// What an LED shows at 1 moment.
#[derive(Clone, Copy)]
enum Lit {
    Off,
    Dim,
    Bright,
    /// The controller blinks it.
    Blink,
}

impl Light {
    /// What the LED shows in the phase `phase`. `one`: the LED has one colour, and the
    /// controller blinks it.
    const fn at(self, phase: Phase, one: bool) -> Lit {
        let on = match self {
            Self::Off => return Lit::Off,
            Self::Dim => return Lit::Dim,
            Self::Bright => return Lit::Bright,
            Self::Blink if one => return Lit::Blink,
            Self::Beat | Self::Blink | Self::Pulse => phase.first_half(),
            Self::Slow => phase.quarter < 8,
            Self::Flash => phase.quarter.is_multiple_of(8),
            Self::BlinkFast => phase.quarter.is_multiple_of(2),
            Self::BlinkSlow => phase.quarter % 8 < 4,
        };
        let dims = matches!(self, Self::Slow | Self::Flash | Self::Pulse) && !one;
        if on {
            Lit::Bright
        } else if dims {
            Lit::Dim
        } else {
            Lit::Off
        }
    }
}

/// What an LED shows.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LedPicture {
    pub shows: Shows,
    /// Red, green and blue. An LED shows the nearest colour that it has.
    pub colour: [u8; 3],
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

/// The bytes of a MIDI message. Hex digits in the file.
#[derive(Debug, Default)]
pub(crate) struct Message(pub(crate) Vec<u8>);

impl<'de> Deserialize<'de> for Message {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let text = String::deserialize(deserializer)?;
        let digit = |digit: char| digit.to_digit(16).and_then(|it| u8::try_from(it).ok());
        let digits: Option<Vec<u8>> = text.chars().map(digit).collect();
        let digits = digits
            .filter(|digits| digits.len() % 2 == 0)
            .ok_or_else(|| D::Error::custom("a message is pairs of hex digits"))?;
        let byte = |pair: &[u8]| pair.iter().fold(0, |byte, digit| byte << 4 | digit);
        Ok(Self(digits.chunks(2).map(byte).collect()))
    }
}

/// Whether `bytes` can start a system exclusive message.
fn starts_exclusive(bytes: &[u8]) -> bool {
    matches!(bytes, [EXCLUSIVE, data @ ..] if data.iter().all(|byte| *byte < DATA))
}

impl States {
    /// The states of a control with no LED: the drawing shows them.
    const DRAWN: Self = Self {
        ready: Light::Dim,
        waiting: Light::Beat,
        running: Light::Bright,
        hidden: Light::Slow,
        elsewhere: Light::Flash,
        records: Light::Pulse,
        double: Light::BlinkFast,
        half: Light::BlinkSlow,
    };

    fn light(self, picture: LedPicture) -> Light {
        match picture.shows {
            Shows::Ready => picture.ready.unwrap_or(self.ready),
            Shows::Waiting => self.waiting,
            Shows::Running => picture.running.unwrap_or(self.running),
            Shows::Hidden => self.hidden,
            Shows::Elsewhere => self.elsewhere,
            Shows::Records => self.records,
            Shows::Double => self.double,
            Shows::Half => self.half,
        }
    }
}

impl Led {
    /// Whether each number has room at its place in a message.
    fn fits(&self) -> bool {
        match self {
            Self::Palette(led) => {
                let own = [led.pulse, led.blink_fast, led.blink_slow];
                (own.iter().flatten())
                    .chain([&led.dim, &led.bright])
                    .all(|channel| *channel < CHANNELS)
            }
            Self::Rgb(led) => led.dim < DATA && starts_exclusive(&led.message.0),
            Self::OneColour(led) => [led.off, led.on, led.blink].iter().all(|each| *each < DATA),
        }
    }

    const fn states(&self) -> States {
        match self {
            Self::Palette(led) => led.states,
            Self::Rgb(led) => led.states,
            Self::OneColour(led) => led.states,
        }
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

    /// The profile of a controller that has none: each control is a note or a controller change on a
    /// channel, and its message is its name.
    pub(crate) fn generic() -> Self {
        let controls = (1..=CHANNELS).flat_map(|channel| {
            let control = move |kind, address| {
                let control = Control {
                    name: String::new(),
                    kind,
                    place: None,
                    address,
                    channel,
                    function: None,
                    shift: None,
                    colour: None,
                };
                Control {
                    name: control.sends(),
                    ..control
                }
            };
            let notes = (0..DATA).map(move |number| control(Kind::Key, Address::Note(number)));
            let others =
                (0..DATA).map(move |number| control(Kind::Any, Address::Controller(number)));
            let programs =
                (0..DATA).map(move |number| control(Kind::Key, Address::Program(number)));
            let pitch = control(Kind::Fader, Address::Pitch);
            notes.chain(others).chain(programs).chain([pitch])
        });
        Self {
            name: Self::GENERIC.into(),
            maker: String::new(),
            source: None,
            port: None,
            other_mode: None,
            open: Message::default(),
            close: Message::default(),
            press: Press::default(),
            blackout_on: beat(),
            pad_led: None,
            key_led: None,
            palette: Vec::new(),
            controls: controls.collect(),
        }
    }

    pub const GENERIC: &str = "Generic MIDI";

    /// Whether its controls are all the messages that a controller can send.
    pub fn is_generic(&self) -> bool {
        self.name == Self::GENERIC
    }

    /// Whether the port `name` is the one of the other mode of this profile.
    pub(crate) fn fits_other_mode(&self, name: &str) -> bool {
        let other = self.other_mode.as_ref();
        other.is_some_and(|other| plain(name).contains(&plain(&other.port)))
    }

    /// Whether the port `name` can be the one of this profile.
    pub(crate) fn fits_port(&self, name: &str) -> bool {
        let own = self.port.as_deref();
        own.is_some_and(|own| plain(name).contains(&plain(own)))
    }

    /// Whether it has a drawing: each of its controls has a place.
    pub fn is_drawn(&self) -> bool {
        self.controls.iter().all(|each| each.place.is_some())
    }

    /// The control of `to` that takes the place of the control `name` of this profile: with 2 drawings
    /// the one at the same place, else the one with the same message.
    pub fn partner<'a>(&self, name: &str, to: &'a Self) -> Option<&'a Control> {
        let from = self.controls.iter().find(|each| each.name == name)?;
        let drawn = self.is_drawn() && to.is_drawn();
        to.controls.iter().find(|each| {
            if drawn {
                (each.kind, each.place) == (from.kind, from.place)
            } else {
                (each.address, each.channel) == (from.address, from.channel)
            }
        })
    }

    /// Whether each number has room at its place in a message.
    fn fits(&self) -> bool {
        let mut addresses = self.controls.iter().map(|each| match each.address {
            Address::Note(number) | Address::Controller(number) | Address::Program(number) => {
                number
            }
            Address::Pitch => 0,
        });
        let whole = |message: &Message| {
            message.0.is_empty() || message.0.strip_suffix(&[END]).is_some_and(starts_exclusive)
        };
        let leds = [&self.pad_led, &self.key_led];
        leds.into_iter().flatten().all(Led::fits)
            && (self.controls.iter()).all(|each| (1..=CHANNELS).contains(&each.channel))
            && self.palette.len() <= usize::from(DATA)
            && whole(&self.open)
            && whole(&self.close)
            && addresses.all(|each| each < DATA)
    }

    /// What the operator did with a control in `message`, with the place of the control in
    /// `controls`. `None` for each other message.
    pub(crate) fn input(&self, [status, number, value]: [u8; 3]) -> Option<(usize, Input)> {
        let (status, channel) = (status & !(CHANNELS - 1), status % CHANNELS + 1);
        let address = match status {
            NOTE_ON | NOTE_OFF => Address::Note(number),
            CONTROLLER => Address::Controller(number),
            PROGRAM => Address::Program(number),
            PITCH => Address::Pitch,
            _ => return None,
        };
        let is_it = |control: &Control| control.address == address && control.channel == channel;
        let at = self.controls.iter().position(is_it)?;
        let input = match status {
            PROGRAM => Input::Tap,
            PITCH => Input::Position(value),
            CONTROLLER if self.controls[at].kind.takes(true) => Input::Position(value),
            NOTE_OFF => Input::Up,
            _ if value > 0 => Input::Down,
            _ => Input::Up,
        };
        Some((at, input))
    }

    /// The columns and the rows of the pads.
    pub fn pads(&self) -> [u16; 2] {
        let pads = self.controls.iter().filter(|each| each.kind == Kind::Pad);
        (pads.filter_map(|pad| pad.place)).fold([0, 0], |[columns, rows], [column, row]| {
            [columns.max(column), rows.max(row)]
        })
    }

    /// Whether the desk can set LEDs of the controller.
    pub const fn has_leds(&self) -> bool {
        self.pad_led.is_some() || self.key_led.is_some()
    }

    /// The number of the colour that is nearest to `colour`. Of two equal colours the first one
    /// counts. It is never the colour for off. A colour with a tint gets one with the same weakest part and
    /// never a grey or white, so that Warm white is warm and not the same as White.
    fn nearest(&self, colour: [u8; 3]) -> u8 {
        let ends = |[red, green, blue]: [u8; 3]| {
            let (least, most) = (red.min(green).min(blue), red.max(green).max(blue));
            (least, u16::from(most - least) * 10 > u16::from(most))
        };
        let (least, has_tint) = ends(colour);
        let weakest = colour.iter().position(|part| *part == least).unwrap_or(0);
        let other_tint = |Colour(each): &Colour| {
            let (least, tinted) = ends(*each);
            has_tint && !(tinted && each[weakest] == least)
        };
        let far = |Colour(each): &Colour| -> u32 {
            let parts = each.iter().zip(colour);
            parts.map(|(a, b)| u32::from(a.abs_diff(b)).pow(2)).sum()
        };
        let lit = self.palette.iter().enumerate().skip(1);
        lit.min_by_key(|(_, each)| (other_tint(each), far(each)))
            .and_then(|(number, _)| u8::try_from(number).ok())
            .unwrap_or(0)
    }

    /// The colour that the LED of `control` gives for `picture`, as [`Self::led`] sets it, and whether
    /// the controller blinks it. A control with no LED has the colour for the drawing.
    pub fn shown(&self, control: &Control, picture: LedPicture, phase: Phase) -> ([u8; 3], bool) {
        let led = match control.kind {
            Kind::Pad => self.pad_led.as_ref(),
            Kind::Key => self.key_led.as_ref(),
            Kind::Shift | Kind::Fader | Kind::Knob | Kind::Any => None,
        };
        let one = matches!(led, Some(Led::OneColour(_)));
        let light = led
            .map_or(States::DRAWN, Led::states)
            .light(picture)
            .at(phase, one);
        let full = match led {
            Some(Led::Palette(_)) => {
                let nearest = self.palette.get(usize::from(self.nearest(picture.colour)));
                nearest.map_or(picture.colour, |Colour(colour)| *colour)
            }
            Some(Led::OneColour(_)) => control.colour.map_or([u8::MAX; 3], |Colour(own)| own),
            Some(Led::Rgb(_)) | None => picture.colour,
        };
        let colour = match light {
            Lit::Dim if !one => full.map(|part| part / 2),
            Lit::Dim | Lit::Bright | Lit::Blink => full,
            Lit::Off => [0; 3],
        };
        (colour, matches!(light, Lit::Blink))
    }

    /// The message that sets the LED of `control` to `picture`, off with none. `None` for a
    /// control with no LED.
    pub fn led(
        &self,
        control: &Control,
        picture: Option<LedPicture>,
        phase: Phase,
    ) -> Option<Vec<u8>> {
        let led = match control.kind {
            Kind::Pad => self.pad_led.as_ref(),
            Kind::Key => self.key_led.as_ref(),
            Kind::Shift | Kind::Fader | Kind::Knob | Kind::Any => None,
        }?;
        let (status, number) = match control.address {
            Address::Note(number) => (NOTE_ON, number),
            Address::Controller(number) => (CONTROLLER, number),
            Address::Program(_) | Address::Pitch => return None,
        };
        let one = matches!(led, Led::OneColour(_));
        let state = picture.map_or(Light::Off, |picture| led.states().light(picture));
        let light = state.at(phase, one);
        Some(match led {
            Led::Palette(led) => {
                let colour = picture.map_or(0, |picture| self.nearest(picture.colour));
                let (channel, colour) = match (led.channel(state), light) {
                    (Some(channel), _) => (channel, colour),
                    (None, Lit::Dim) => (led.dim, colour),
                    (None, Lit::Bright) => (led.bright, colour),
                    (None, Lit::Off | Lit::Blink) => (led.bright, 0),
                };
                vec![status | channel, number, colour]
            }
            Led::OneColour(led) => {
                let value = match light {
                    Lit::Dim | Lit::Bright => led.on,
                    Lit::Blink => led.blink,
                    Lit::Off => led.off,
                };
                vec![status, number, value]
            }
            Led::Rgb(led) => {
                // A part of a colour has 7 bits in a message.
                let full = picture.map_or([0; 3], |picture| picture.colour.map(|part| part / 2));
                let dimmed = |part: u8| {
                    let part = u16::from(part) * u16::from(led.dim) / u16::from(DATA - 1);
                    u8::try_from(part).unwrap_or(DATA - 1)
                };
                let parts = match light {
                    Lit::Dim => full.map(dimmed),
                    Lit::Bright => full,
                    Lit::Off | Lit::Blink => [0; 3],
                };
                [led.message.0.as_slice(), &[number], &parts, &[END]].concat()
            }
        })
    }
}

/// The letters and the digits of the name of a port or a model.
fn plain(name: &str) -> String {
    let kept = name.chars().filter(char::is_ascii_alphanumeric);
    kept.map(|letter| letter.to_ascii_lowercase()).collect()
}
