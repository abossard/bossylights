//! The controls of the programmer as text (ALL-FADERS). Each line names a control: its number, its
//! place, what it moves on a fixture and how the hand sets it. The engine and the window know no
//! control by its name. A wrong line has its number and its reason, and the other lines count.
//!
//! ```text
//! control N NAME in PLACE moves WHAT as KIND [from 0 "WORDS" to MOST "WORDS" UNIT] [by STEP] [part of Colour]
//! ```
//!
//! | Part | Text |
//! |---|---|
//! | WHAT | a part of a value that has its own type ([`PARTS`], a fader), or a channel: a function (`Amber`), words of its name (`"iris"`) or both (`White "warm"`), each way after `or`, words that the name does not have after `but not`, and `second` before it for the second such channel |
//! | KIND | `fader`, `fader with Off`, `buttons` |
//! | WORDS | the words of the file for this end, which give the direction |
//! | UNIT | `%`, `degrees` |
//! | MOST | a number, or `travel` for a position: the degrees of the fixture |
//!
//! [`fixture_library::Want`] finds the channel. A line never takes the channel of a laser, and no LED
//! that is the only intensity of its light. A part of the colour follows a new colour: with no value of
//! its own it goes to its rest, on a light that has a colour.

use crate::capabilities::slot_byte;
use crate::channels::{self, Carry};
use crate::fields::amount;
use crate::writer::{Part, Sense, Take, Travel, times};
use alloc::borrow::ToOwned;
use alloc::format;
use alloc::string::String;
use alloc::vec::Vec;
use engine_core::{Control, ControlSet, Field, FixtureOptions, Real, Setting};
use fixture_library::{Channel, Direction, Function, Moves, Range, Step, Want, Way};

/// The attribute of the programmer that has the control.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ControlPlace {
    Intensity,
    Colour,
    Position,
    Beam,
}

/// How the hand sets a control.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ControlKind {
    Fader,
    /// The fader has an Off: its channel goes to its home value.
    FaderWithOff,
    Buttons,
}

/// One control.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ControlLine {
    pub control: Control,
    pub name: String,
    pub place: ControlPlace,
    pub kind: ControlKind,
    /// The number that the window shows for the full value, in its unit. 0: the travel of the
    /// fixture.
    pub most: u16,
    pub unit: &'static str,
    /// How far one step of the hand goes.
    pub by: Real,
    /// It is a part of the colour.
    pub part: bool,
    moves: Moved,
}

/// What a line moves.
#[derive(Clone, Debug, PartialEq, Eq)]
enum Moved {
    /// A part of the intensity, the colour or the position.
    Value(Part),
    /// A channel that has no other owner.
    Channel(Want),
}

impl ControlLine {
    /// The part of a value with its own type that it moves. `None` for a line of a channel.
    pub const fn part_of_value(&self) -> Option<Part> {
        match self.moves {
            Moved::Value(part) => Some(part),
            Moved::Channel(_) => None,
        }
    }

    /// The function of the first channels that it names.
    pub(crate) fn function(&self) -> Option<&Function> {
        match &self.moves {
            Moved::Value(_) => None,
            Moved::Channel(want) => want.ways.first()?.function.as_ref(),
        }
    }
}

/// A line that does not count.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ControlFault {
    /// Counted from 1.
    pub line: usize,
    pub why: String,
}

/// The lines of the configuration that count, by number, and each wrong line.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ControlLines {
    lines: Vec<ControlLine>,
    faults: Vec<ControlFault>,
    parts: ControlSet,
}

const PLACES: [(&str, ControlPlace); 4] = [
    ("Intensity", ControlPlace::Intensity),
    ("Colour", ControlPlace::Colour),
    ("Position", ControlPlace::Position),
    ("Beam", ControlPlace::Beam),
];

/// The longer text comes first.
const KINDS: [(&str, ControlKind); 3] = [
    ("fader with Off", ControlKind::FaderWithOff),
    ("fader", ControlKind::Fader),
    ("buttons", ControlKind::Buttons),
];

const UNITS: [&str; 2] = ["%", "degrees"];

/// The words for each part of a value that has its own type.
const PARTS: [(&str, Part); 6] = [
    ("intensity", Part::Intensity),
    ("colour.red", Part::Red),
    ("colour.green", Part::Green),
    ("colour.blue", Part::Blue),
    ("position.pan", Part::Pan),
    ("position.tilt", Part::Tilt),
];

impl ControlLines {
    /// The lines that come with the engine.
    pub fn shipped() -> Self {
        Self::parse(include_str!("default.controls"))
    }

    /// Text after `#` is a comment. The first line with a number counts.
    pub fn parse(text: &str) -> Self {
        let mut read = Self::default();
        for (at, text) in text.lines().enumerate() {
            let text = text.split('#').next().unwrap_or_default();
            let words: Vec<&str> = text.split_whitespace().collect();
            if words.is_empty() {
                continue;
            }
            let own = line(&words.join(" ")).and_then(|line| {
                let taken = read.line(line.control).is_some();
                if taken {
                    return Err(format!("the number {} is in use", line.control.number()));
                }
                Ok(line)
            });
            match own {
                Ok(line) => read.lines.push(line),
                Err(why) => read.faults.push(ControlFault { line: at + 1, why }),
            }
        }
        read.in_order()
    }

    /// These lines with the ones of `text`: a right line takes the place of the one here with its
    /// number, and a wrong one is a fault that changes nothing.
    #[must_use]
    pub fn with_own(self, text: &str) -> Self {
        let mut own = Self::parse(text);
        let kept = (self.lines.into_iter()).filter(|line| own.line(line.control).is_none());
        let kept: Vec<_> = kept.collect();
        own.lines.extend(kept);
        own.in_order()
    }

    fn in_order(mut self) -> Self {
        self.lines.sort_by_key(|line| line.control);
        self.parts = (self.lines.iter().filter(|line| line.part))
            .map(|line| line.control)
            .collect();
        self
    }

    pub fn lines(&self) -> &[ControlLine] {
        &self.lines
    }

    pub fn faults(&self) -> &[ControlFault] {
        &self.faults
    }

    /// The controls that are a part of the colour.
    pub const fn parts(&self) -> ControlSet {
        self.parts
    }

    /// The part of a value that `control` moves. `None` for a control of a channel.
    pub fn part_of_value(&self, control: Control) -> Option<Part> {
        self.line(control)?.part_of_value()
    }

    /// The function of the first channels that the line of `control` names.
    pub(crate) fn function_of(&self, control: Control) -> Option<&Function> {
        self.line(control)?.function()
    }

    pub(crate) fn line(&self, control: Control) -> Option<&ControlLine> {
        self.lines.iter().find(|line| line.control == control)
    }

    /// The controls of `held` that no line of a channel has.
    pub fn missing(&self, held: ControlSet) -> ControlSet {
        let known = |control: &Control| {
            (self.line(*control)).is_some_and(|line| line.part_of_value().is_none())
        };
        held.iter().filter(|control| !known(control)).collect()
    }

    /// What each line moves on a light with `channels`, each with what carries it: the place of the
    /// channel in `channels`, and how the channel takes the value. The first line gets a channel that
    /// 2 lines ask for. `dimmer`: the light has a dimmer of its own.
    pub(crate) fn takes(
        &self,
        channels: &[&Channel],
        carries: &[Carry],
        dimmer: bool,
    ) -> Vec<(usize, ControlTake)> {
        // a single LED of a light with no colour is its light, and 2 have a balance
        let few = |of: Carry| carries.iter().filter(|carry| **carry == of).count() < 2;
        let alone = [Carry::RestsOpen, Carry::Intensity].map(|of| few(of).then_some(of));
        let free = (channels.iter().zip(carries))
            .enumerate()
            .filter(|(_, (channel, carry))| {
                !alone.contains(&Some(**carry))
                    && (**carry != Carry::Intensity || is_an_led(channel))
            })
            .map(|(at, (channel, carry))| ((at, *carry), *channel));
        let take = |line: &ControlLine| {
            let Moved::Channel(want) = &line.moves else {
                return None;
            };
            let ((at, carry), moves) = want.find(free.clone())?;
            Some((
                at,
                ControlTake {
                    control: line.control,
                    rest: if carry == Carry::Intensity {
                        Some(PartRest::Light(Take::INTENSITY))
                    } else {
                        line.part.then_some(PartRest::Off)
                    },
                    scaled: carry == Carry::Lit && !dimmer && is_an_led(channels.get(at)?),
                    how: How::of(moves),
                    off: line.kind == ControlKind::FaderWithOff,
                    homes: [None; 2],
                    home: 0,
                },
            ))
        };
        self.lines.iter().filter_map(take).collect()
    }
}

/// Whether the channel gives light: the intensity of a light with no dimmer scales it.
fn is_an_led(channel: &Channel) -> bool {
    matches!(
        channel.role(),
        Function::White
            | Function::Amber
            | Function::Uv
            | Function::Indigo
            | Function::Lime
            | Function::Cyan
    )
}

/// What a control gives that has no value: a part of the colour while the light has a colour, and an
/// LED that is the light while the light has an intensity.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum PartRest {
    /// [`Setting::Off`].
    Off,
    /// The part that red, green and blue have together: a white LED.
    Shared(Take),
    /// The intensity: one of 2 or more LEDs of a light with no dimmer and no colour. The intensity
    /// also scales the value of the control.
    Light(Take),
}

/// How a channel takes the value of a control.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ControlTake {
    pub control: Control,
    /// `Some` for a part of the colour of the light, and for an LED that is the light.
    pub rest: Option<PartRest>,
    /// Times the intensity of the light: no dimmer carries the light.
    pub scaled: bool,
    how: How,
    /// Off is the home value of the channel, else 0%.
    off: bool,
    /// The channels of its field, from 1 in the fixture, the coarse one first, each with its value at
    /// rest as the file says.
    homes: [Option<(u16, u8)>; 2],
    /// The word of its field at rest, with the options of the fixture.
    home: u16,
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum How {
    Band {
        sense: Sense,
        travel: Travel,
        /// The values that mean off, right beside 0%.
        none: Option<[u8; 2]>,
    },
    /// Off, and then the steps from 1. There is 1 or more.
    Steps(Vec<Step>),
}

impl How {
    fn of(moves: Moves) -> Self {
        match moves {
            Moves::Band { band, none } => Self::Band {
                sense: match band.direction {
                    Direction::Up => Sense::Rising,
                    Direction::Down => Sense::Falling,
                },
                travel: Travel {
                    low: band.low,
                    high: band.high,
                },
                none,
            },
            Moves::Steps { off, on } => Self::Steps([off].into_iter().chain(on).collect()),
        }
    }
}

impl ControlTake {
    /// Whether the control is one of the LEDs that are the intensity of the light.
    pub fn is_the_light(&self) -> bool {
        matches!(self.rest, Some(PartRest::Light(_)))
    }

    /// This take on the channels `homes` of its fixture, with their values at rest as the file says.
    pub fn on(self, homes: [Option<(u16, u8)>; 2]) -> Self {
        let taken = Self { homes, ..self };
        taken.at_home(&FixtureOptions::default())
    }

    /// This take on a fixture with `options`, which can have other home values.
    pub fn at_home(self, options: &FixtureOptions) -> Self {
        let home = |own: Option<(u16, u8)>| {
            own.map_or(0, |(channel, file)| {
                options.home.of(channel).unwrap_or(file)
            })
        };
        let [coarse, fine] = self.homes;
        Self {
            home: u16::from_be_bytes([home(coarse), home(fine)]),
            ..self
        }
    }

    /// The word that `setting` gives. `by`: the intensity that scales it.
    ///
    /// | Setting | Band | Steps |
    /// |---|---|---|
    /// | 0% | the values that mean off, else its low end | Off |
    /// | an amount | in the band | the steps share the amounts |
    /// | Off | the home value, else as 0% | Off |
    /// | a step | as 100% | this step, else the first one |
    pub fn word(&self, setting: Setting, by: Option<u16>) -> u16 {
        let of = |[low, high]: [u8; 2]| u16::from_be_bytes([middle(low, high), 0]);
        let nothing = Setting::Amount(0);
        match (&self.how, setting) {
            (How::Band { .. }, Setting::Off) if self.off => self.home,
            (How::Band { .. }, Setting::Off) => self.word(nothing, None),
            (How::Band { .. }, Setting::Step(_)) => self.word(Setting::Amount(u16::MAX), by),
            (
                &How::Band {
                    none: Some(off), ..
                },
                Setting::Amount(0),
            ) => of(off),
            (How::Band { .. }, Setting::Amount(amount)) => {
                self.laid(by.map_or(amount, |by| times(amount, by)))
            }
            (How::Steps(steps), setting) => {
                let on = steps.len().saturating_sub(1);
                let at = match setting {
                    Setting::Off | Setting::Amount(0) => 0,
                    Setting::Amount(amount) => {
                        1 + usize::from(amount - 1) * on / usize::from(u16::MAX)
                    }
                    Setting::Step(step) if usize::from(step.get()) <= on => step.get().into(),
                    Setting::Step(_) => 1,
                };
                steps.get(at).map_or(0, |step| of([step.low, step.high]))
            }
        }
    }

    /// `amount` in the band.
    fn laid(&self, amount: u16) -> u16 {
        match self.how {
            How::Band { sense, travel, .. } => travel.over(match sense {
                Sense::Rising => amount,
                Sense::Falling => u16::MAX - amount,
            }),
            How::Steps(_) => 0,
        }
    }

    /// The values from 0% to 100%, as the lowering has them. `None` for steps.
    pub fn band(&self) -> Option<channels::Travel> {
        match self.how {
            How::Band { sense, travel, .. } => Some(channels::Travel {
                low: travel.low,
                high: travel.high,
                sense: match sense {
                    Sense::Rising => channels::Sense::Rising,
                    Sense::Falling => channels::Sense::Falling,
                },
            }),
            How::Steps(_) => None,
        }
    }

    /// The setting that gives `word` on the field `at`, which `by` scales. `None` when the channel
    /// does something else there, for example a pulse.
    pub fn setting(&self, at: Field, word: u16, by: Option<u16>) -> Option<Setting> {
        let (byte, home) = match at {
            Field::Byte(_) => (u8::try_from(word).ok()?, self.home >> 8),
            Field::Word(_) => {
                let [byte, _] = word.to_be_bytes();
                (byte, self.home)
            }
        };
        match &self.how {
            How::Band {
                sense,
                travel,
                none,
            } => {
                if none.is_some_and(|[low, high]| (low..=high).contains(&byte)) {
                    Some(Setting::Amount(0))
                } else if (travel.low..=travel.high).contains(&byte) {
                    let laid = |part| self.laid(by.map_or(part, |by| times(part, by)));
                    Some(Setting::Amount(amount(at, word, *sense, laid)))
                } else {
                    (self.off && word == home).then_some(Setting::Off)
                }
            }
            How::Steps(steps) => {
                let on = |step: &Step| (step.low..=step.high).contains(&byte);
                let at = steps.iter().position(on)?;
                let step = u8::try_from(at).ok()?;
                Some(core::num::NonZeroU8::new(step).map_or(Setting::Off, Setting::Step))
            }
        }
    }

    /// Whether `setting`, which the field `at` shows with `word`, gives this value again. An amount in
    /// the band is always near enough.
    pub fn gives(&self, setting: Setting, at: Field, word: u16) -> bool {
        let in_band = matches!(self.how, How::Band { .. }) && setting != Setting::Amount(0);
        let byte = match at {
            Field::Byte(_) => word,
            Field::Word(_) => word >> 8,
        };
        in_band || self.word(setting, None) >> 8 == byte
    }

    /// The amount from which a hand moves the control when the channel shows no amount: the one of
    /// the home value, else 0%.
    pub fn start(&self, at: Field) -> u16 {
        self.rest(at).and_then(Setting::amount).unwrap_or(0)
    }

    /// What a hand reads when the field `at` shows `setting`: Off for the home value of a control
    /// that has an Off, also where this value is an amount, as 100% of a filter to blue.
    pub fn read(&self, setting: Setting, at: Field) -> Setting {
        if self.off && self.rest(at) == Some(setting) {
            Setting::Off
        } else {
            setting
        }
    }

    /// The setting that the home value shows on the field `at`.
    fn rest(&self, at: Field) -> Option<Setting> {
        let home = match at {
            Field::Byte(_) => self.home >> 8,
            Field::Word(_) => self.home,
        };
        self.setting(at, home, None)
    }

    /// The names of its steps, with Off as the first one. `None` for a band.
    pub fn steps(&self) -> Option<impl Iterator<Item = &str>> {
        match &self.how {
            How::Band { .. } => None,
            How::Steps(steps) => Some(steps.iter().map(|step| step.name.as_str())),
        }
    }

    /// The values that fade into each other. Each other value jumps. `None`: all of them jump.
    pub fn fades(&self) -> Option<[u8; 2]> {
        match self.how {
            How::Band { travel, none, .. } => {
                let [low, high] = none.unwrap_or([travel.low, travel.high]);
                Some([travel.low.min(low), travel.high.max(high)])
            }
            How::Steps(_) => None,
        }
    }
}

/// The value of a step from `low` to `high`, as a wheel has it.
fn middle(low: u8, high: u8) -> u8 {
    slot_byte(&Range {
        min: low,
        max: high,
        label: String::new(),
        does: None,
    })
}

/// `text` before and after `word`.
fn cut<'a>(text: &'a str, word: &str) -> Result<(&'a str, &'a str), String> {
    (text.split_once(&format!(" {word} "))).ok_or_else(|| format!("the word \"{word}\" is missing"))
}

fn named(what: &str, text: &str) -> String {
    format!("\"{text}\" is no {what}")
}

fn line(text: &str) -> Result<ControlLine, String> {
    let text = text
        .strip_prefix("control ")
        .ok_or_else(|| "a line starts with \"control\"".to_owned())?;
    let (number, text) = text
        .split_once(' ')
        .ok_or_else(|| "the name is missing".to_owned())?;
    let control = (number.parse().ok().and_then(Control::new))
        .ok_or_else(|| format!("\"{number}\" is no number from 1 to {}", Control::COUNT))?;
    let (name, text) = cut(text, "in")?;
    let (place, text) = cut(text, "moves")?;
    let (moves, text) = cut(text, "as")?;
    let place = (PLACES.iter().find(|(each, _)| *each == place))
        .ok_or_else(|| named("attribute", place))?
        .1;
    let (text, part) = match text.strip_suffix(" part of Colour") {
        Some(text) => (text, true),
        None => (text, false),
    };
    let (kind, rest) = (KINDS.iter())
        .find_map(|(word, kind)| Some((*kind, text.strip_prefix(word)?)))
        .filter(|(_, rest)| rest.is_empty() || rest.starts_with(' '))
        .ok_or_else(|| named("kind of a control, for example fader from 0 to 100 %", text))?;
    let scale = match kind {
        ControlKind::Buttons if rest.is_empty() => Scale::default(),
        ControlKind::Buttons => return Err(named("part of buttons", rest.trim())),
        ControlKind::Fader | ControlKind::FaderWithOff => scale(rest.trim())?,
    };
    let moves = match PARTS.iter().find(|(word, _)| *word == moves) {
        Some(&(_, of)) if kind == ControlKind::Fader && !part => Moved::Value(of),
        Some(_) => return Err(named("control of this value: it is a fader", moves)),
        None => Moved::Channel(Want {
            steps: kind == ControlKind::Buttons,
            low: scale.low,
            high: scale.high,
            ..want(moves)?
        }),
    };
    let travels = matches!(moves, Moved::Value(Part::Pan | Part::Tilt));
    if scale.most == 0 && kind != ControlKind::Buttons && !travels {
        return Err("only a position has the range to travel".to_owned());
    }
    Ok(ControlLine {
        control,
        name: name.to_owned(),
        place,
        kind,
        most: scale.most,
        unit: scale.unit,
        by: scale.by,
        part,
        moves,
    })
}

/// The numbers of a fader.
struct Scale {
    low: Vec<String>,
    high: Vec<String>,
    most: u16,
    unit: &'static str,
    by: Real,
}

impl Default for Scale {
    fn default() -> Self {
        Self {
            low: Vec::new(),
            high: Vec::new(),
            most: 100,
            unit: "%",
            by: Real::of_millis(1_000),
        }
    }
}

/// `from 0 "near" to 100 "far" % by 0.1`
fn scale(text: &str) -> Result<Scale, String> {
    let wrong = || named("range of a fader, for example from 0 to 100 %", text);
    let (range, by) = match text.split_once(" by ") {
        Some((range, by)) => (range, by),
        None => (text, "1"),
    };
    let (from, to) = (range.strip_prefix("from 0 "))
        .and_then(|range| format!(" {range}").split_once(" to ").map(owned))
        .ok_or_else(wrong)?;
    let unit = (UNITS.into_iter())
        .find(|unit| to.ends_with(&format!(" {unit}")))
        .ok_or_else(wrong)?;
    let to = to.strip_suffix(unit).unwrap_or(&to).trim();
    let (most, high) = to.split_once(' ').unwrap_or((to, ""));
    let most = match most {
        "travel" => 0,
        most => (most.parse().ok())
            .filter(|most| *most > 0)
            .ok_or_else(wrong)?,
    };
    let by = millis(by)
        .filter(|by| *by > 0)
        .ok_or_else(|| named("step of a fader, for example 0.1", by))?;
    Ok(Scale {
        low: quoted(from.trim())?,
        high: quoted(high)?,
        most,
        unit,
        by: Real::of_millis(by),
    })
}

fn owned((from, to): (&str, &str)) -> (String, String) {
    (from.to_owned(), to.to_owned())
}

/// A number with at most 3 decimals, in thousandths.
fn millis(text: &str) -> Option<u32> {
    let (whole, part) = text.split_once('.').unwrap_or((text, ""));
    let digits = |text: &str| text.chars().all(|c| c.is_ascii_digit());
    if part.len() > 3 || !digits(part) || !digits(whole) {
        return None;
    }
    let whole: u32 = whole.parse().ok()?;
    let part: u32 = format!("{part:0<3}").parse().ok()?;
    whole.checked_mul(1_000)?.checked_add(part)
}

/// The words of `"near close"`, in lower case. Nothing for an empty text.
fn quoted(text: &str) -> Result<Vec<String>, String> {
    if text.is_empty() {
        return Ok(Vec::new());
    }
    let words = (text.strip_prefix('"')).and_then(|text| text.strip_suffix('"'));
    let words = words.filter(|words| !words.contains('"'));
    let words = words.ok_or_else(|| named("list of words in quotes", text))?;
    Ok(words.split(' ').map(str::to_lowercase).collect())
}

/// `second White "cold" or "cool" but not "strobe"`
fn want(text: &str) -> Result<Want, String> {
    let (text, second) = match text.strip_prefix("second ") {
        Some(text) => (text, true),
        None => (text, false),
    };
    let (ways, without) = text.split_once(" but not ").unwrap_or((text, ""));
    Ok(Want {
        ways: ways.split(" or ").map(way).collect::<Result<_, _>>()?,
        without: phrases(without)?,
        second,
        ..Want::default()
    })
}

/// `White "cold"`: a function, words of the name, or both.
fn way(text: &str) -> Result<Way, String> {
    let at = text.find('"').unwrap_or(text.len());
    let (function, words) = text.split_at(at);
    let function = function.trim();
    if function.is_empty() && words.is_empty() {
        return Err("what the control moves is missing".to_owned());
    }
    let function = match function {
        "" => None,
        name => Some(Function::named(name).ok_or_else(|| named("function of a channel", name))?),
    };
    let words = phrases(words)?;
    Ok(Way { function, words })
}

/// Each phrase in quotes of `"all blade rotation" "fine"`, in lower case.
fn phrases(text: &str) -> Result<Vec<String>, String> {
    let mut phrases = Vec::new();
    for (at, part) in text.split('"').enumerate() {
        // what is between 2 phrases is a space
        if at % 2 == 1 && !part.trim().is_empty() {
            phrases.push(part.to_lowercase());
        } else if at % 2 == 1 || !part.trim().is_empty() {
            return Err(named("list of words in quotes", text));
        }
    }
    if text.matches('"').count() % 2 == 1 {
        return Err(named("list of words in quotes", text));
    }
    Ok(phrases)
}
