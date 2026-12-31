//! Which channel a control moves, and how (ALL-FADERS). A calculation on the names, the presets and the
//! ranges of the channels of a light. It knows no control by its name: a [`Want`] says what a line of
//! the configuration asks for.
//!
//! | The channel has | The control gets |
//! |---|---|
//! | another owner ([`Channel::has_an_owner`]) or a laser | nothing |
//! | a name with a movement or a program (rotation, macro, strobe, speed), and the line does not name one | nothing |
//! | 1 range with an amount | a band, and its direction |
//! | more than 1 such range | with words for its ends nothing, else the longest one |
//! | no such range, and ranges with a name | steps, but nothing with words for its ends: a step has no direction |
//! | a strobe, a pulse or a ramp, and the line asks for flashes | each kind of flash, with its own number on each type ([`FLASHES`]) |
//!
//! The direction comes from the words for the ends: in the text of the range, else in the preset and
//! the name of the channel. 2 colour temperatures in kelvin go from cold to warm, and the high number
//! is the cold one. With no words for its ends a control goes as the file says, else up.

use crate::model::{Byte, Channel, Direction, Does, Function, Pace, Range};
use alloc::format;
use alloc::string::{String, ToString};
use alloc::vec::Vec;
use serde::Deserialize;
use serde::de::IntoDeserializer;
use serde::de::value::{Error, StrDeserializer};

/// What a control asks of a channel.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Want {
    /// Any of these is enough.
    pub ways: Vec<Way>,
    /// Words that the name does not have.
    pub without: Vec<String>,
    /// The second channel that fits, and not the first one.
    pub second: bool,
    pub asks: Asks,
    /// The words for 0%.
    pub low: Vec<String>,
    /// The words for 100%.
    pub high: Vec<String>,
}

/// A channel with this function and with each of these words at the start of a word of its name.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Way {
    pub function: Option<Function>,
    /// In lower case, as all words here.
    pub words: Vec<String>,
}

/// What the hand sets with a control.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Asks {
    /// An amount, or a step on a channel that has no amount.
    #[default]
    Amount,
    /// A step, and there is no amount.
    Steps,
    /// A kind of flash, and its amount.
    Flashes,
}

/// How a control moves its channel: the ranges that it uses, by number. There is 1 or more beside Off.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Moves {
    pub steps: Vec<Step>,
    /// A number means the same on each type, as those of [`FLASHES`]. Else it is the place in the file.
    pub fixed: bool,
}

/// The values from `low` to `high` do one thing.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Step {
    /// 0 is Off.
    pub number: u8,
    pub name: String,
    pub low: u8,
    pub high: u8,
    /// The way from 0% to 100%, when the range has an amount.
    pub amount: Option<Direction>,
}

/// The names of the flashes, from number 1. The second 4 are the first 4 at random.
const FLASHES: [&str; 8] = [
    "Strobe",
    "Pulse",
    "Ramp up",
    "Ramp down",
    "Random",
    "Random pulse",
    "Random ramp up",
    "Random ramp down",
];

/// Parts of a word that name a movement, a program or a setting. A channel or a range with one of
/// them is no amount.
const MOVING: [&str; 24] = [
    "rotat",
    "macro",
    "puls",
    "strob",
    "random",
    "shak",
    "swing",
    "fast",
    "slow",
    "effect",
    "sound",
    "audio",
    "reset",
    "ramp",
    "raming",
    "scroll",
    "rainbow",
    "calib",
    "fade",
    "curve",
    "control",
    "chase",
    "program",
    "generator",
];
/// The same at the start of a word.
const MOVING_WORDS: [&str; 4] = ["auto", "index", "speed", "time"];
const OFF: [&str; 16] = [
    "off", "open", "opened", "no", "none", "without", "disable", "disabled", "unused", "not used",
    "nothing", "out", "empty", "blank", "inactive", "excluded",
];
/// A prism that is in the beam and does not turn.
const STILL: [&str; 7] = [
    "no rotat",
    "no spin",
    "in no rot",
    " stop",
    "static",
    "index",
    "position",
];
/// A range of a prism channel with one of these is no prism of its own.
const NO_PRISM: [&str; 7] = [
    "macro",
    "frost",
    "iris",
    "cto",
    "color",
    "colour",
    "animation",
];
/// These say that a range goes from less to more.
const AMOUNT: [&str; 8] = [
    "proportion",
    "increas",
    "decreas",
    "continu",
    "adjust",
    "variable",
    "->",
    ">>",
];
/// What stands between the 2 ends of an amount.
const TO: [&str; 9] = ["-", "–", "~", "to", "→", "…", "..", ">", "="];

impl Function {
    /// The function with this name in the model. `None` for a name that no function has.
    pub fn named(name: &str) -> Option<Self> {
        let name: StrDeserializer<'_, Error> = name.into_deserializer();
        Self::deserialize(name).ok()
    }

    /// An LED or a part of a colour: its channel is an amount also when its name has another word.
    const fn is_of_the_colour(&self) -> bool {
        matches!(
            self,
            Self::White
                | Self::Amber
                | Self::Uv
                | Self::Indigo
                | Self::Lime
                | Self::Cyan
                | Self::Hue
                | Self::Saturation
        )
    }
}

impl Channel {
    /// The steps of a prism channel that can take the prism out. `None` for each other one, for
    /// example one that only turns it.
    #[must_use]
    pub fn prism_steps(&self) -> Option<Moves> {
        steps(&self.ranges, true)
    }

    /// Whether another value of a light has the channel: the intensity, the colour mix, a filter, a
    /// wheel with 2 colours or more, the position or a gobo wheel. A cyan LED has no owner, but
    /// beside a magenta one it is a part of the colour mix.
    fn has_an_owner(&self, beside_magenta: bool) -> bool {
        match self.role() {
            Function::Dimmer
            | Function::Red
            | Function::Green
            | Function::Blue
            | Function::Magenta
            | Function::Yellow
            | Function::Pan
            | Function::Tilt
            | Function::Gobo => true,
            Function::Cyan => beside_magenta || self.filters(),
            Function::ColorWheel => {
                let coloured =
                    |range: &&Range| matches!(range.does, Some(Does::Color(_) | Does::Colors(..)));
                self.ranges.iter().filter(coloured).count() >= 2
            }
            Function::White
            | Function::Amber
            | Function::Uv
            | Function::Indigo
            | Function::Lime
            | Function::Hue
            | Function::Saturation
            | Function::Lightness
            | Function::Value
            | Function::ColorTemperature
            | Function::Zoom
            | Function::Focus
            | Function::Iris
            | Function::Frost
            | Function::Strobe
            | Function::Shutter
            | Function::Prism
            | Function::Speed
            | Function::Effect
            | Function::Control
            | Function::NoFunction
            | Function::Other(_) => false,
        }
    }

    /// The text of its preset and its name, in lower case.
    fn says(&self) -> String {
        let mut text = String::from(" ");
        // "ColorCTBMixer" has the word "CTB"
        let preset = self.declared.preset.as_deref().unwrap_or_default();
        let next = preset.chars().skip(1).map(Some).chain([None]);
        let mut before = None;
        for (c, next) in preset.chars().zip(next) {
            let starts =
                before.is_some_and(char::is_lowercase) || next.is_some_and(char::is_lowercase);
            if c.is_uppercase() && starts {
                text.push(' ');
            }
            text.extend(c.to_lowercase());
            before = Some(c);
        }
        text.push(' ');
        text + &self.name.to_lowercase()
    }
}

impl Want {
    /// The channel of a light with `channels` that the control moves, and how.
    pub fn find<'a, T>(
        &self,
        channels: impl Iterator<Item = (T, &'a Channel)> + Clone,
    ) -> Option<(T, Moves)> {
        let magenta = (channels.clone()).any(|(_, each)| each.role() == Function::Magenta);
        channels
            .filter(|(_, channel)| {
                channel.byte == Byte::Coarse
                    && self.fits(channel)
                    && !channel.has_an_owner(magenta)
                    && !channel.drives_a_laser()
            })
            .filter_map(|(at, channel)| Some((at, self.moves(channel)?)))
            .nth(usize::from(self.second))
    }

    fn fits(&self, channel: &Channel) -> bool {
        let name = format!(" {}", channel.name.to_lowercase());
        let role = channel.role();
        let way = |way: &Way| {
            way.function.as_ref().is_none_or(|of| *of == role)
                && way.words.iter().all(|word| begins(&name, word))
        };
        self.ways.iter().any(way)
            && !self.without.iter().any(|word| begins(&name, word))
            && (role.is_of_the_colour() || self.names_a_movement() || !is_moving(&channel.says()))
    }

    /// Whether the line asks for a movement with its own words.
    fn names_a_movement(&self) -> bool {
        let mut words = self.ways.iter().flat_map(|way| &way.words);
        words.any(|word| is_moving(&format!(" {word}")))
    }

    fn has_ends(&self) -> bool {
        !self.low.is_empty() || !self.high.is_empty()
    }

    fn moves(&self, channel: &Channel) -> Option<Moves> {
        if self.asks == Asks::Flashes {
            return flashes(channel);
        }
        if self.asks == Asks::Amount {
            let all = Range {
                min: 0,
                max: u8::MAX,
                label: String::new(),
                does: None,
            };
            let mut runs: Vec<&Range> = (channel.ranges.iter())
                .filter(|range| self.is_run(range, channel.ranges.len() == 1))
                .collect();
            if channel.ranges.is_empty() {
                runs.push(&all);
            }
            if runs.len() > 1 && self.has_ends() {
                return None;
            }
            // of equal ones the first
            let longest = (runs.into_iter().rev()).max_by_key(|range| range.max - range.min);
            if let Some(range) = longest {
                return self.band(channel, range);
            }
            if self.has_ends() {
                return None;
            }
        }
        steps(&channel.ranges, self.asks == Asks::Steps)
    }

    /// Whether `range` is an amount. `alone`: the channel has no other range.
    fn is_run(&self, range: &Range, alone: bool) -> bool {
        let mut text = format!(" {}", range.label.to_lowercase());
        for word in self.ways.iter().flat_map(|way| &way.words) {
            text = text.replace(word.as_str(), "");
        }
        if is_moving(&text) || range.max - range.min < 15 {
            return false;
        }
        let ends = || {
            let text = in_kelvin(&text);
            let has = |ends: &[String]| ends.iter().any(|word| whole(&text, word).is_some());
            has(&self.low) && has(&self.high)
        };
        let runs = matches!(range.does, Some(Does::Runs(_)));
        alone || runs || (self.has_ends() && ends()) || says_an_amount(&text)
    }

    /// `range` from 0% to 100%. `None` when the text does not say the direction and the line asks
    /// for one.
    fn band(&self, channel: &Channel, range: &Range) -> Option<Moves> {
        let text = format!(" {}", range.label.to_lowercase());
        let file = match range.does {
            Some(Does::Runs(direction)) => Some(direction),
            _ => None,
        };
        let falls = spans(&text).any(|(from, to)| from > to);
        let direction = if self.has_ends() {
            (self.toward(&text, falls))
                .or_else(|| self.toward(&channel.says(), false))
                .or(file)?
        } else {
            let said = falls.then_some(Direction::Down);
            (file.or(said).or(channel.direction)).unwrap_or(Direction::Up)
        };
        let beside = |other: &&Range| match direction {
            Direction::Up => other.max.checked_add(1) == Some(range.min),
            Direction::Down => other.min.checked_sub(1) == Some(range.max),
        };
        let none = (channel.ranges.iter())
            .filter(|_| !self.has_ends())
            .filter(beside)
            .find(|other| is_off(other))
            .map(|other| Step::of(0, "Off", other, None));
        let band = Step::of(1, "", range, Some(direction));
        Some(Moves {
            steps: none.into_iter().chain([band]).collect(),
            fixed: false,
        })
    }

    /// The direction in which `text` goes to 100%. `falls`: its percents go down. The first word of
    /// each list that the text has counts, so "Open min to max" goes up.
    fn toward(&self, text: &str, falls: bool) -> Option<Direction> {
        let text = in_kelvin(text);
        let at = |ends: &[String]| ends.iter().find_map(|word| whole(&text, word));
        let up = match (at(&self.low), at(&self.high)) {
            (Some(low), Some(high)) => low < high,
            // "100…15% open"
            (None, Some(_)) => !falls,
            (Some(_), None) => falls,
            (None, None) => return None,
        };
        Some(if up { Direction::Up } else { Direction::Down })
    }
}

impl Step {
    fn of(number: u8, name: &str, range: &Range, amount: Option<Direction>) -> Self {
        Self {
            number,
            name: name.to_string(),
            low: range.min,
            high: range.max,
            amount,
        }
    }
}

/// The flashes of a channel. Off is the range that lets light out without a flash. Of more ranges with
/// 1 kind of flash the first one with an amount counts, else the first one. `None` with no flash.
fn flashes(channel: &Channel) -> Option<Moves> {
    let all = Range {
        min: 0,
        max: u8::MAX,
        label: String::new(),
        does: Some(Does::Strobe(Pace::Goes(
            channel.direction.unwrap_or(Direction::Up),
        ))),
    };
    let ranges = if channel.ranges.is_empty() && channel.role() == Function::Strobe {
        core::slice::from_ref(&all)
    } else {
        &channel.ranges
    };
    let found: Vec<(u8, &Range, Option<Direction>)> = (ranges.iter())
        .filter_map(|range| {
            let (number, pace) = flash(range.does.as_ref()?)?;
            Some((number, range, way(pace).filter(|_| range.min < range.max)))
        })
        .collect();
    let on = (1..).zip(FLASHES).filter_map(|(number, name)| {
        let mut same = found.iter().filter(|(of, ..)| *of == number);
        let first = same.clone().next()?;
        let (_, range, amount) = same.find(|(.., amount)| amount.is_some()).unwrap_or(first);
        Some(Step::of(number, name, range, *amount))
    });
    let open = channel.open().unwrap_or_else(|| channel.at_rest());
    let around = (channel.ranges.iter()).find(|range| (range.min..=range.max).contains(&open));
    let off = Step {
        number: 0,
        name: "Off".to_string(),
        low: around.map_or(open, |range| range.min),
        high: around.map_or(open, |range| range.max),
        amount: None,
    };
    let steps: Vec<Step> = [off].into_iter().chain(on).collect();
    (steps.len() > 1).then_some(Moves { steps, fixed: true })
}

/// The number of a flash in [`FLASHES`], and its pace.
fn flash(does: &Does) -> Option<(u8, Pace)> {
    let pace = does.flashes()?;
    let number = if matches!(does, Does::Pulse(_)) {
        2
    } else if matches!(does, Does::RampUp(_)) {
        3
    } else if matches!(does, Does::RampDown(_)) {
        4
    } else {
        1
    };
    let random = matches!(pace, Pace::Random | Pace::RandomGoes(_));
    Some((if random { number + 4 } else { number }, pace))
}

/// The way from the slowest to the fastest flash. `None` when the file does not say it.
fn way(pace: Pace) -> Option<Direction> {
    match pace {
        Pace::Goes(direction) | Pace::RandomGoes(direction) => Some(direction),
        Pace::Hertz(rate) if rate.from < rate.to => Some(Direction::Up),
        Pace::Hertz(rate) if rate.from > rate.to => Some(Direction::Down),
        Pace::Hertz(_) | Pace::Random | Pace::Unsaid => None,
    }
}

/// The steps of a channel: the first range that means off, and each other one that has a name of its
/// own. On a channel with a `prism` only a prism is a step. `None` with no off or nothing beside it.
fn steps(ranges: &[Range], prism: bool) -> Option<Moves> {
    let (mut off, mut on) = (None, Vec::<Step>::new());
    for range in ranges {
        let text = format!(" {}", range.label.trim().to_lowercase());
        let has = |words: &[&str]| words.iter().any(|word| text.contains(word));
        let still = has(&STILL);
        let is_prism = has(&["facet", "shutter open"]) || still;
        if range.does == Some(Does::PrismOff) || (is_off(range) && !(prism && is_prism)) {
            off = off.or_else(|| Some(Step::of(0, "Off", range, None)));
            continue;
        }
        let turns = turns(&text) && !still && !matches!(range.does, Some(Does::Prism { .. }));
        let other = if prism {
            has(&NO_PRISM) || turns
        } else {
            is_moving(&text)
        };
        if other || has(&["reserved", "no change"]) {
            continue;
        }
        let name = if prism && !has(&["prism", "facet"]) {
            "Prism"
        } else {
            range.label.trim()
        };
        let known = |each: &Step| each.name.eq_ignore_ascii_case(name);
        if !on.iter().any(known) {
            let number = u8::try_from(on.len() + 1).ok()?;
            on.push(Step::of(number, name, range, None));
        }
    }
    let off = off.filter(|_| !on.is_empty())?;
    Some(Moves {
        steps: [off].into_iter().chain(on).collect(),
        fixed: false,
    })
}

/// Whether the words of a prism say that it turns. "Rotating prism" is its name.
fn turns(text: &str) -> bool {
    let text = ["rotating prism", "prism rotating", "facet rotating"]
        .iter()
        .fold(text.to_string(), |text, name| text.replace(name, ""));
    ["rotat", "fast", "slow", "spin", "increas"]
        .iter()
        .any(|word| text.contains(word))
        || text.split("effect ").skip(1).any(starts_with_a_digit)
}

fn starts_with_a_digit(text: &str) -> bool {
    text.starts_with(|c: char| c.is_ascii_digit())
}

fn is_off(range: &Range) -> bool {
    let text = range.label.to_lowercase();
    range.does == Some(Does::PrismOff)
        || !text.contains("no change") && OFF.iter().any(|word| whole(&text, word).is_some())
}

/// Whether `text`, in lower case with a space before it, names a movement or a program.
fn is_moving(text: &str) -> bool {
    MOVING.iter().any(|part| text.contains(part))
        || MOVING_WORDS.iter().any(|word| begins(text, word))
        || (text.match_indices("mode")).any(|(at, _)| !goes_on(text, at + "mode".len()))
}

/// Whether the text of a range says that it goes from less to more.
fn says_an_amount(text: &str) -> bool {
    let then = |first: &str, then: &[&str]| {
        text.split_once(first)
            .is_some_and(|(_, rest)| then.iter().any(|word| rest.contains(word)))
    };
    let linear = text.match_indices("linear");
    !text.contains("facet")
        && (AMOUNT.iter().any(|word| text.contains(word))
            || text.contains(['→', '…'])
            || then("min", &["max"])
            || then("max", &["min"])
            || then("off", &["full", "max", "high"])
            || then("small", &["big", "large"])
            || then("light", &["heavy", "strong"])
            || linear
                .map(|(at, word)| text.get(at + word.len()..).unwrap_or_default())
                .any(|rest| !rest.starts_with(" prism"))
            || spans(text).next().is_some())
}

/// Whether the character at `at` goes on with a word.
fn goes_on(text: &str, at: usize) -> bool {
    let rest = text.get(at..).unwrap_or_default();
    rest.starts_with(|c: char| c.is_alphanumeric() || c == '_')
}

/// Whether a word of `text` starts with `word`.
fn begins(text: &str, word: &str) -> bool {
    starts(text, word).next().is_some()
}

/// Each place of `text` at which a word starts with `word`.
fn starts<'a>(text: &'a str, word: &'a str) -> impl Iterator<Item = usize> + 'a {
    let at = text.match_indices(word).map(|(at, _)| at);
    at.filter(|at| {
        let before = text.get(..*at).unwrap_or_default();
        !before.ends_with(|c: char| c.is_alphanumeric() || c == '_')
    })
}

/// The place of the whole word `word`.
fn whole(text: &str, word: &str) -> Option<usize> {
    starts(text, word).find(|at| !goes_on(text, at + word.len()))
}

/// The 2 numbers of each amount in `text`, for example 100 and 0 of "100% -> 0%". The second one has
/// a percent, or it is "0-100".
fn spans(text: &str) -> impl Iterator<Item = (u32, u32)> + '_ {
    let numbers = numbers(text);
    let next: Vec<_> = numbers.iter().skip(1).copied().collect();
    numbers.into_iter().zip(next).filter_map(|(from, to)| {
        let between = text.get(from.end..to.start)?.replace('%', "");
        let percent = text.get(to.end..)?.trim_start().starts_with('%');
        let counts = percent || (from.value, to.value) == (0, 100);
        (counts && is_to(&between)).then_some((from.value, to.value))
    })
}

/// Whether `between` has nothing but what stands between the ends of an amount.
fn is_to(between: &str) -> bool {
    let rest = TO
        .iter()
        .fold(between.to_string(), |text, to| text.replace(to, ""));
    rest.trim().is_empty() && !between.trim().is_empty()
}

/// A number in a text, with its place.
#[derive(Clone, Copy)]
struct Number {
    value: u32,
    start: usize,
    end: usize,
}

fn numbers(text: &str) -> Vec<Number> {
    let mut found = Vec::new();
    let mut at = 0;
    while let Some(start) = (text.get(at..))
        .and_then(|rest| rest.find(|c: char| c.is_ascii_digit()))
        .map(|next| at + next)
    {
        let rest = text.get(start..).unwrap_or_default();
        let digits = rest.find(|c: char| !c.is_ascii_digit());
        at = start + digits.unwrap_or(rest.len());
        let value = text.get(start..at).and_then(|digits| digits.parse().ok());
        found.extend(value.map(|value| Number {
            value,
            start,
            end: at,
        }));
    }
    found
}

/// `text` with the words "cold" and "warm" before it, in the order of its colour temperatures.
fn in_kelvin(text: &str) -> String {
    let order = match kelvins(text).as_slice() {
        [from, .., to] if from > to => " cold warm",
        [from, .., to] if from < to => " warm cold",
        _ => "",
    };
    format!("{order}{text}")
}

/// The colour temperatures of `text`: "10000K → 2500K", "3 200 - 5 600 K", "32-56k". Empty when one of
/// them is no colour temperature of a lamp.
fn kelvins(text: &str) -> Vec<u32> {
    // "3.200", "3,200" and "3 200" are 1 number
    let mut numbers = numbers(text);
    let mut at = 1;
    while let (Some(&first), Some(&rest)) = (numbers.get(at - 1), numbers.get(at)) {
        let between = text.get(first.end..rest.start).unwrap_or_default();
        if first.value < 100
            && rest.end - rest.start == 3
            && [".", ",", "'", " "].contains(&between)
        {
            numbers.remove(at);
            if let Some(joined) = numbers.get_mut(at - 1) {
                joined.value = first.value * 1_000 + rest.value;
                joined.end = rest.end;
            }
        }
        at += 1;
    }
    let after = |number: &Number| text.get(number.end..).unwrap_or_default().trim_start();
    let has_unit = |number: &Number| {
        let after = after(number).trim_start_matches('°');
        after.starts_with('k') && !goes_on(after, 1)
    };
    let next = numbers.iter().skip(1).map(Some).chain([None]);
    let temperatures: Vec<u32> = (numbers.iter().zip(next))
        .filter(|(number, next)| {
            let linked = |next: &Number| {
                let between = text.get(number.end..next.start).unwrap_or_default();
                has_unit(next) && is_to(&between.replace('°', ""))
            };
            has_unit(number) || next.is_some_and(linked)
        })
        .map(|(number, _)| match number.value {
            value @ 0..100 => value * 1_000,
            value => value,
        })
        .collect();
    let of_a_lamp = |value: &u32| (1_500..=20_000).contains(value);
    if temperatures.len() < 2 || !temperatures.iter().all(of_a_lamp) {
        return Vec::new();
    }
    temperatures
}
