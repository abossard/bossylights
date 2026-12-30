//! Which light comes out of a channel at a value: dark, open, the band that dims, and whether
//! it drives a laser. A calculation on the channel's ranges: no light is dark because a shutter
//! was left at 0 by accident.

use crate::model::{Byte, Channel, Dimming, Direction, Does, Function, Range};
use alloc::string::String;
use alloc::vec::Vec;

/// The values of a dimmer from one end to the other, both included.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Band {
    pub low: u8,
    pub high: u8,
    /// Up: 100% is `high`. Down: 100% is `low`.
    pub direction: Direction,
}

impl Band {
    fn of(range: &Range, direction: Direction) -> Self {
        Self {
            low: range.min,
            high: range.max,
            direction,
        }
    }

    /// The value of 0%.
    fn none(self) -> u8 {
        match self.direction {
            Direction::Up => self.low,
            Direction::Down => self.high,
        }
    }

    /// The value of 100%.
    fn full(self) -> u8 {
        match self.direction {
            Direction::Up => self.high,
            Direction::Down => self.low,
        }
    }
}

impl Channel {
    /// The value that lets light out, for a shutter or a strobe channel, and for a channel of
    /// the Intensity group that dims and strobes. `None` for any other channel. One rule, first
    /// match wins:
    ///
    /// | # | When | Value |
    /// |---|---|---|
    /// | 0 | ranges are steps of a dimmer ("Dimmer 1") | the highest value of the last step |
    /// | 1 | a range is marked open (`ShutterOpen`) | the lowest value of the first such range, or the 100% of its band |
    /// | 2 | a value, the channel's default first and then from 0 up, that no range covers, or whose range is not closed, a strobe or dark. In a band only its 100%, and only beside a range that closes: else the channel is the dimmer of a lamp of its own, which stays dark | that value |
    /// | 3 | every value is closed, a strobe or dark | the channel's default, else 0 |
    #[must_use]
    pub fn open(&self) -> Option<u8> {
        if !self.gates() {
            return None;
        }
        let closes = self.ranges.iter().any(Range::closes);
        let steady = |range: &Range, value: u8| match self.dims(range) {
            Some(band) => closes && band.full() == value,
            None => range.lets_light_out(),
        };
        let marked = |range: &&Range| range.does == Some(Does::Open) && !range.says_dark();
        let marked = self.ranges.iter().find(marked);
        // "Dimmer 1" to "Dimmer 16": the last step is the brightest
        let steps = self.ranges.iter().filter_map(|r| Some((r.step()?, r.max)));
        if let Some((_, brightest)) = steps.max() {
            return Some(brightest);
        }
        let free = || {
            self.default.into_iter().chain(0..=u8::MAX).find(|value| {
                self.ranges
                    .iter()
                    .find(|r| (r.min..=r.max).contains(value))
                    .is_none_or(|range| steady(range, *value))
            })
        };
        Some(
            marked
                .map(|r| self.dims(r).map_or(r.min, Band::full))
                .or_else(free)
                .unwrap_or(self.default.unwrap_or(0)),
        )
    }

    /// The value where a shutter, a strobe or a channel that dims and strobes is dark: the
    /// lowest value of the first range that is closed or says dark, else the 0% of its band. "Lamp off" is a command to
    /// the lamp of the fixture, but on a dimmer it is dark. `None` for any other channel and without such a range.
    #[must_use]
    pub fn dark(&self) -> Option<u8> {
        self.closed().or_else(|| {
            let switch = words(&self.name).iter().any(|word| word == "dimmer");
            let dark = |r: &&Range| r.closes() && (switch || !r.is_of_the_lamp());
            if !self.gates() {
                return None;
            }
            let said = self.ranges.iter().find(dark).map(|r| r.min);
            said.or_else(|| Some(self.ranges.iter().find_map(|r| self.dims(r))?.none()))
        })
    }

    /// Whether the channel lets light out and closes, and no more: a shutter, a strobe, or an
    /// Intensity group with steps that no reader could show to dim.
    fn gates(&self) -> bool {
        let role = self.role();
        let steps = || {
            !self.runs_fog()
                && self.declared.preset.is_none()
                && self.declared.group.as_deref() == Some("Intensity")
                && !self.ranges.is_empty()
        };
        matches!(role, Function::Shutter | Function::Strobe)
            || (matches!(role, Function::Other(_)) && steps())
    }

    /// The value at rest of a channel that is not the brightness of its light: open for a
    /// shutter, 255 for an iris that opens from 0 to 255, else its default, else 0. An effect or
    /// a wheel does not rest in a range that says dark when another one says that it does
    /// nothing.
    #[must_use]
    pub fn at_rest(&self) -> u8 {
        const THROUGH: [&str; 9] = [
            "open", "no", "none", "nothing", "manual", "dmx", "mix", "mixing", "normal",
        ];
        let opens = self.role() == Function::Iris
            && self.direction == Some(Direction::Up)
            && self.is_plain();
        let rest = self.default.unwrap_or(if opens { u8::MAX } else { 0 });
        let through = |range: &&Range| {
            let words = range.words();
            range.lets_light_out() && words.iter().any(|word| THROUGH.contains(&word.as_str()))
        };
        self.open().unwrap_or_else(|| {
            self.ranges
                .iter()
                .find(|r| (r.min..=r.max).contains(&rest))
                .filter(|r| r.says_dark() && !(self.is_of_a_gobo() && r.is_closed_pattern()))
                .and_then(|_| self.ranges.iter().find(through))
                .map_or(rest, |range| range.min)
        })
    }

    /// The values over which a dimmer dims: the first range that says so, else the first one
    /// that runs. `None` for any other channel, and for a dimmer with no such range: it dims
    /// over the full byte.
    #[must_use]
    pub fn band(&self) -> Option<Band> {
        if self.role() != Function::Dimmer {
            return None;
        }
        let runs = |range: &Range| match range.does {
            Some(Does::Runs(direction)) => Some(Band::of(range, direction)),
            _ => None,
        };
        let said = self.ranges.iter().find_map(|range| self.dims(range));
        said.or_else(|| self.ranges.iter().find_map(runs))
    }

    /// The lowest and the highest value of a channel that are more or less of 1 thing. For a dimmer
    /// these are its band, the closed values right beside its 0% and the open ones right beside
    /// its 100%. Each other value, such as a strobe, is no brightness. The full byte for any other
    /// channel.
    #[must_use]
    pub fn dims_over(&self) -> [u8; 2] {
        let Some(band) = self.band() else {
            return [0, u8::MAX];
        };
        let rises = band.direction == Direction::Up;
        let joins = |value: &u8, dark: bool| {
            let mut ranges = self.ranges.iter();
            let range = ranges.find(|range| (range.min..=range.max).contains(value));
            range.is_none_or(|range| {
                if dark {
                    range.closes()
                } else {
                    range.is_open()
                }
            })
        };
        let below = (0..band.low).rev().take_while(|value| joins(value, rises));
        let above = (band.high..=u8::MAX).skip(1);
        let above = above.take_while(|value| joins(value, !rises));
        [
            below.last().unwrap_or(band.low),
            above.last().unwrap_or(band.high),
        ]
    }

    /// Whether `range` is beside the band of a dimmer and lets all light out: it is open, or it
    /// flashes.
    #[must_use]
    pub fn opens_beside_its_band(&self, range: &Range) -> bool {
        let opens = range.does == Some(Does::Open)
            || range.has_a_flash()
            || range.flashes()
            || range
                .words()
                .iter()
                .any(|word| word == "open" || word.starts_with("strob"));
        opens && !range.closes() && self.band().is_some_and(|band| band.low != range.min)
    }

    /// The band of a range whose label says that it dims: a word such as dimmer, or percents
    /// ("100% -> 0%"). One number ("RGB 100%", "Dimmer 1") or "Full intensity" is a step and
    /// no band.
    fn dims(&self, range: &Range) -> Option<Band> {
        const DIMS: [&str; 5] = ["dimmer", "dimming", "intensity", "brightness", "output"];
        let words = range.words();
        let names = words.iter().any(|word| DIMS.contains(&word.as_str()));
        let percent = range.label.contains('%');
        if !(names || percent)
            || range.flashes()
            || range.says_dark()
            || words == ["full", "intensity"]
            || self.names_another_amount()
        {
            return None;
        }
        let run = match range.does {
            None | Some(Does::LampOn) => Direction::Up,
            // "Dimmer" beside a closed range is where another channel dims
            Some(Does::Open) if percent => Direction::Up,
            Some(Does::Runs(direction)) => direction,
            Some(_) => return None,
        };
        let numbers: Vec<u16> = words.iter().filter_map(|word| word.parse().ok()).collect();
        let direction = match numbers.as_slice() {
            [.., from, to] if from == to => return None,
            [.., from, to] if from > to => Direction::Down,
            [.., _, _] => Direction::Up,
            [_] => return None,
            _ => run,
        };
        Some(Band::of(range, direction))
    }

    /// Whether percents on the channel are not a brightness: the speed of a strobe, the time of a
    /// fade, an iris, a mode, a curve, fog, or the command that lights the lamp.
    fn names_another_amount(&self) -> bool {
        const OTHER: [&str; 12] = [
            "iris",
            "time",
            "mode",
            "fog",
            "haze",
            "hazer",
            "smoke",
            "fan",
            "pump",
            "curve",
            "curves",
            "sensitivity",
        ];
        let words = words(&self.name);
        let names = |word: &str| words.iter().any(|name| name == word);
        // with a range that flashes, the percents of another range are a brightness
        let strobe = words.iter().any(|word| word.starts_with("strob"))
            && !self.ranges.iter().any(Range::flashes);
        OTHER.into_iter().any(names)
            || ((strobe || names("lamp")) && !names("dimmer") && !names("shutter"))
    }

    /// Whether the channel can be the dimmer of a mode with no other one: a channel of the
    /// Intensity or the Shutter group with a band that dims beside a strobe or a closed range,
    /// or one band that says dimmer and percents over the full byte.
    fn can_dim(&self) -> bool {
        self.byte == Byte::Coarse
            && !self.drives_a_laser()
            && self.gates()
            && self.declared.preset.is_none()
            && !matches!(self.ranges.as_slice(), [range] if !range.is_a_full_dimmer())
            && self.ranges.iter().any(|range| self.dims(range).is_some())
    }

    /// The lowest value of the first range marked closed (`ShutterClose`): where no light
    /// comes out. `None` when no range is marked closed.
    #[must_use]
    pub fn closed(&self) -> Option<u8> {
        self.ranges
            .iter()
            .find(|r| r.does == Some(Does::Closed))
            .map(|r| r.min)
    }

    /// Where a laser is dark: the lowest value of the first range that is closed or says dark,
    /// else 255 for a filter (cyan, magenta, yellow), else 0. Never the default of the file and
    /// never [`Self::open`]: these can turn it on. "Lamp off" is a command to the lamp of the
    /// fixture, and "Closed" on a gobo wheel is a pattern: they say nothing of the laser.
    /// `channels` are those of its mode: a channel with mode or control in its name that runs a
    /// program at 0 stays on the first range that runs none, when another laser channel of the
    /// mode names a dark value.
    #[must_use]
    pub fn dark_of_a_laser(&self, channels: &[Self]) -> u8 {
        let control = || {
            let selects = words(&self.name)
                .iter()
                .any(|word| word == "mode" || word == "control");
            let runs = selects && self.ranges.first().is_some_and(Range::runs_a_program);
            let mut lasers = channels.iter().filter(|c| c.drives_a_laser());
            (runs && lasers.any(|c| c.named_dark().is_some()))
                .then(|| self.ranges.iter().find(|r| !r.runs_a_program()))
                .flatten()
                .map(|r| r.min)
        };
        (self.named_dark())
            .or_else(control)
            .unwrap_or(if self.filters() { u8::MAX } else { 0 })
    }

    /// The lowest value of the first range that says that a laser is dark, also as "No beam".
    fn named_dark(&self) -> Option<u8> {
        self.ranges
            .iter()
            .filter(|r| !self.is_of_a_gobo() && !r.is_of_the_lamp())
            .find(|r| r.closes() || r.words() == ["no", "beam"])
            .map(|r| r.min)
    }
}

/// In a mode with no dimmer, the first channel that dims and strobes is the dimmer, with each
/// one that has the same ranges: one for each lamp of a bar. Any other one is for another lamp,
/// such as a white strobe beside the pars.
pub(crate) fn set_dimmer(channels: &mut [Channel]) {
    if channels
        .iter()
        .any(|c| c.role() == Function::Dimmer && !c.drives_a_laser())
    {
        return;
    }
    let Some(first) = channels.iter().find(|c| c.can_dim()).cloned() else {
        return;
    };
    let same = |c: &Channel| c.can_dim() && c.ranges == first.ranges;
    for channel in channels.iter_mut().filter(|c| same(c)) {
        channel.declared.dimming = Dimming::Band;
    }
}

/// One or two of cyan, magenta and yellow beside red, green and blue are LEDs. All three are
/// filters.
pub(crate) fn set_leds(channels: &mut [Channel]) {
    const FILTERS: [Function; 3] = [Function::Cyan, Function::Magenta, Function::Yellow];
    let has = |role: &Function| channels.iter().any(|c| c.role() == *role);
    let mixes = [Function::Red, Function::Green, Function::Blue]
        .iter()
        .all(has);
    if !mixes || FILTERS.iter().all(has) {
        return;
    }
    for channel in channels.iter_mut().filter(|c| c.filters()) {
        channel.declared.dimming = Dimming::Led;
    }
}

/// The words of a range label that say no light comes out.
const DARK: [&str; 3] = ["blackout", "close", "closed"];
/// The words of a range label that name what makes the light.
const EMITTERS: [&str; 8] = [
    "lamp", "lamps", "led", "leds", "light", "lights", "laser", "lasers",
];

/// The words of a name or a label in lower case: runs of letters and digits, split at all else.
fn words(text: &str) -> Vec<String> {
    text.to_ascii_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(String::from)
        .collect()
}

impl Range {
    /// The words of the label in lower case.
    #[must_use]
    pub fn words(&self) -> Vec<String> {
        words(&self.label)
    }

    /// The label says no light comes out: blackout, black out, close, closed, or an emitter
    /// (lamp, LED, light, laser) that is off, and it does not say open. The one word dark says
    /// it too: "Dark blue" is a colour. A bare "off" is a strobe that is off: light.
    #[must_use]
    pub fn says_dark(&self) -> bool {
        let words = self.words();
        let words: Vec<&str> = words.iter().map(String::as_str).collect();
        let off =
            words
                .iter()
                .zip(1..)
                .any(|(word, next)| match words.get(next..).unwrap_or_default() {
                    ["out", ..] => *word == "black",
                    ["off", ..] | ["is" | "are", "off", ..] => EMITTERS.contains(word),
                    _ => false,
                });
        words == ["dark"]
            || (!words.contains(&"open") && (off || words.iter().any(|word| DARK.contains(word))))
    }

    /// The label says that the light flashes or runs a program, and not that it does none
    /// ("No strobe").
    fn flashes(&self) -> bool {
        const FLASHES: [&str; 11] = [
            "pulse", "random", "ramp", "flash", "sound", "music", "auto", "program", "hz", "speed",
            "time",
        ];
        const STEADY: [&str; 4] = ["no", "off", "open", "without"];
        let words = self.words();
        let says = |known: &[&str]| words.iter().any(|word| known.contains(&word.as_str()));
        (says(&FLASHES) || words.iter().any(|word| word.starts_with("strob"))) && !says(&STEADY)
    }

    /// The label says that the fixture runs a program of its own, also one that follows the sound.
    fn runs_a_program(&self) -> bool {
        const PROGRAMS: [&str; 6] = ["auto", "automatic", "sound", "music", "audio", "program"];
        let words = self.words();
        words.iter().any(|word| PROGRAMS.contains(&word.as_str()))
    }

    /// The number of a step of a dimmer: "Dimmer 3", "Dimmer #3".
    fn step(&self) -> Option<u16> {
        match self.words().as_slice() {
            [dimmer, number] if dimmer == "dimmer" => number.parse().ok(),
            _ => None,
        }
    }

    fn is_a_full_dimmer(&self) -> bool {
        let dimmer = self.words().first().is_some_and(|word| word == "dimmer");
        dimmer && self.label.contains('%') && (self.min, self.max) == (0, u8::MAX)
    }

    fn closes(&self) -> bool {
        self.does == Some(Does::Closed) || self.says_dark()
    }

    fn is_open(&self) -> bool {
        let says = |word: &String| word == "open" || word == "full";
        self.lets_light_out() && (self.does == Some(Does::Open) || self.words().iter().any(says))
    }

    fn is_of_the_lamp(&self) -> bool {
        self.words().iter().any(|word| word == "lamp")
    }

    fn is_closed_pattern(&self) -> bool {
        self.words().iter().any(|w| w == "close" || w == "closed")
    }

    /// The preset says that the light flashes.
    fn has_a_flash(&self) -> bool {
        self.does.as_ref().and_then(Does::flashes).is_some()
    }

    fn lets_light_out(&self) -> bool {
        self.does != Some(Does::Closed)
            && !self.has_a_flash()
            && !self.says_dark()
            && !self.flashes()
    }

    /// The label names black, a blackout or the LEDs ("All LEDs off"): it is about the
    /// light going dark, not about a colour macro being off.
    #[must_use]
    pub fn names_black_or_leds(&self) -> bool {
        self.words()
            .iter()
            .any(|w| matches!(w.as_str(), "black" | "blackout" | "led" | "leds"))
    }
}
