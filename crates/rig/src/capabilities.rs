//! Wheels: the colours and gobos a light can choose, each bound to the byte of its slot,
//! and whether a light can show a value it is given.
//!
//! | Channel of a light | Binding |
//! |---|---|
//! | a colour wheel, and the light mixes colour (hybrid) | fixed at its bypass: the colour is mixed. No bypass: the range that names open, else its default, else 0. A static white over an added mix (RGB, white) is no bypass |
//! | a colour wheel, nothing mixes | picks each colour of the light's wheels: its own slot, else its neutral slot, else its rest |
//! | a gobo wheel, one of the first three | picks each gobo of the wheel and open, slot 1 first. Each wheel is its own property |
//! | a fourth gobo wheel | its default: no mode of the QLC+ library has one |
//!
//! | Word | Is |
//! |---|---|
//! | colour wheel | a colour channel with at least one static colour (`ColorMacro`, or a range without a preset that only names a colour) |
//! | gobo wheel | a gobo channel with at least one gobo that does not shake: a gobo preset, or a range without a preset named "Gobo" and a number |
//! | open gobo | a range without a preset named open, no gobo, open gobo, gobo open or "open - gobo selection" |
//! | neutral slot | white, or a range without a preset named open, white, no function, no colour or off. It shows white |
//! | bypass | a range without a preset that is neutral, or starts the channel and names the mix (RGB, CMY, mix) and no effect (random, cycle, fast, slow, speed, sound, music), or names the channels the light mixes with ("Channel 11-14"). Or the range at 0, whatever its preset, that turns the macro off (off, none, nothing, no function, not functional, inactive), never one that names black, blackout or the LEDs, two things ("OFF/Color") or a slot ("Color 1 (off)"). Else, when the light mixes only cyan, magenta and yellow, its white slot: open. Over red, green, blue or white a static white is a fixed white that overrides the mix |
//! | slot byte | the lower midpoint of its range: 20 to 29 is 24 |
//!
//! A colour wheel shows the slot of the nearest colour of the wheel (Q13, A 20). A gobo
//! that no wheel of the lights shows is refused. Beside a light that shows it, a wheel with no such
//! slot stays as it is. A light without a
//! wheel or mixing for a property lets the value through: it has nothing to show it with.

use crate::Unfit;
use crate::writer::{Part, Writer, pick};
use alloc::collections::BTreeMap;
use alloc::vec;
use alloc::vec::Vec;
use engine_core::{Channel, Gobo, Light, LightNumber, LightRun, Property, Refusal, Rgb, Wheel};
use fixture_library::{Byte, Does, Function, Mode, Range};

/// The wheels of one light.
pub(crate) struct Wheels {
    /// The mode's channel index of each channel the light mixes colour with: red, green,
    /// blue, white, cyan, magenta or yellow. None when it does not mix.
    mixers: Vec<usize>,
    /// The light adds light to mix: red, green, blue or white.
    adds: bool,
    /// Every colour of the light's colour wheels, each once, in channel and range order.
    colours: Vec<Rgb>,
    /// The mode's channel index of each gobo wheel, wheel 1 first.
    gobos: Vec<usize>,
}

impl Wheels {
    /// The wheels of a light with these channels, each with its index in the mode. `beside` are
    /// the channels that mix its colour: its own, or all of the mode for the light of the
    /// fixture itself, so a macro over the heads does not cover their mix.
    pub(crate) fn of(
        channels: &[(usize, &fixture_library::Channel)],
        beside: &[(usize, &fixture_library::Channel)],
    ) -> Self {
        let sets = |(_, c): &&(usize, &fixture_library::Channel)| {
            c.byte == Byte::Coarse && !c.drives_a_laser()
        };
        let coarse = || channels.iter().filter(sets);
        let beside = || beside.iter().filter(sets);
        let mut colours: Vec<Rgb> = Vec::new();
        for (_, channel) in coarse().filter(|(_, c)| is_colour_wheel(c)) {
            for (colour, _) in colour_slots(channel) {
                if !colours.contains(&colour) {
                    colours.push(colour);
                }
            }
        }
        Self {
            mixers: beside()
                .filter(|(_, c)| mixes(&c.role()))
                .map(|&(index, _)| index)
                .collect(),
            adds: beside().any(|(_, c)| adds(&c.role())),
            colours,
            gobos: coarse()
                .filter(|(_, c)| is_gobo_wheel(c))
                .map(|&(index, _)| index)
                .collect(),
        }
    }

    /// The byte a colour wheel of a light that mixes colour rests at: its bypass, so the
    /// mix shows. `None` for any other channel, and for a wheel without a bypass.
    pub(crate) fn rest(&self, channel: &fixture_library::Channel) -> Option<u8> {
        (is_colour_wheel(channel) && !self.mixers.is_empty())
            .then(|| bypass(channel, self.adds, &self.mixers))
    }

    /// The writers of the coarse channel `index` of the mode, at `at`, when it is a wheel
    /// of `light`. `None` when it is not a wheel.
    pub(crate) fn bind(
        &self,
        index: usize,
        channel: &fixture_library::Channel,
        light: LightNumber,
        at: Channel,
        unheld: u8,
    ) -> Option<Result<Vec<Writer>, Unfit>> {
        if is_colour_wheel(channel) {
            if !self.mixers.is_empty() {
                return Some(Ok(vec![Writer::Fixed { at, value: unheld }]));
            }
            let own = colour_slots(channel);
            let neutral = neutral(channel).unwrap_or(unheld);
            let slots = self
                .colours
                .iter()
                .map(|&colour| Writer::ColourSlot {
                    colour,
                    value: own
                        .iter()
                        .find(|(slot, _)| *slot == colour)
                        .map_or(neutral, |&(_, value)| value),
                })
                .collect();
            return Some(picks(light, at, unheld, slots));
        }
        let wheel = self.gobos.iter().position(|&gobo| gobo == index)?;
        let wheel = u8::try_from(wheel + 1).ok().and_then(Wheel::new)?;
        let slots = gobo_slots(channel)
            .into_iter()
            .zip(1..=u8::MAX)
            .map(|(value, slot)| Writer::GoboSlot {
                gobo: Gobo { wheel, slot },
                value,
            })
            .collect();
        Some(picks(light, at, unheld, slots).map_err(|_| {
            Unfit::Refused(unsupported(
                light.index().saturating_add(1),
                Property::Gobo(wheel),
            ))
        }))
    }
}

/// A `Picks` writer, then its slots.
fn picks(
    light: LightNumber,
    at: Channel,
    unheld: u8,
    slots: Vec<Writer>,
) -> Result<Vec<Writer>, Unfit> {
    let count = u8::try_from(slots.len()).map_err(|_| {
        Unfit::Refused(unsupported(
            light.index().saturating_add(1),
            Property::Colour,
        ))
    })?;
    let mut writers = vec![Writer::Picks {
        light,
        at,
        slots: count,
        unheld,
    }];
    writers.extend(slots);
    Ok(writers)
}

/// Whether a light of `runs` can show each property of `values`, or none has a wheel for it. Else
/// `Unsupported` names the first light and property that cannot: a light that cannot beside one that
/// can stays as it is. `writers` are the writers of the whole patch.
pub fn supports(writers: &[Writer], runs: &[LightRun], values: &Light) -> Result<(), Refusal> {
    /// What a light's writers say of one property: bound by a wheel, shown.
    #[derive(Clone, Copy, Default)]
    struct Seen {
        wheel: bool,
        shown: bool,
    }
    // by light and property index: the property and what was seen of it
    let mut seen: BTreeMap<(u32, usize), (Property, Seen)> = BTreeMap::new();
    let mut note = |light: LightNumber, property: Property, wheel: bool, shown: bool| {
        let (_, entry) = seen
            .entry((light.index(), property.index()))
            .or_insert((property, Seen::default()));
        entry.wheel |= wheel;
        entry.shown |= shown;
    };
    for writer in writers {
        if let Writer::Takes { light, take, .. } = *writer
            && matches!(take.of, Part::Red | Part::Green | Part::Blue | Part::Shared)
            && within(runs, light)
        {
            note(light, Property::Colour, false, true);
        }
    }
    for (index, writer) in writers.iter().enumerate() {
        if let Writer::Picks { light, slots, .. } = *writer
            && within(runs, light)
            && let Some(slots) = writers.get(index + 1..index + 1 + usize::from(slots))
            && let Some(property) = slots.first().and_then(Writer::picks)
        {
            note(light, property, true, pick(slots, values).is_some());
        }
    }
    let shown =
        |of: Property| (seen.values()).any(|(property, seen)| *property == of && seen.shown);
    match seen
        .iter()
        .find(|(_, (property, seen))| values.has(*property) && seen.wheel && !shown(*property))
    {
        Some(((light, _), (property, _))) => Err(unsupported(light.saturating_add(1), *property)),
        None => Ok(()),
    }
}

/// Whether `light` is one of `runs`.
fn within(runs: &[LightRun], light: LightNumber) -> bool {
    runs.iter().any(|run| {
        let first = run.first().index();
        (first..first.saturating_add(run.count())).contains(&light.index())
    })
}

fn adds(function: &Function) -> bool {
    matches!(
        function,
        Function::Red | Function::Green | Function::Blue | Function::White
    )
}

/// Whether a channel that does this mixes colour.
fn mixes(function: &Function) -> bool {
    matches!(
        function,
        Function::Red
            | Function::Green
            | Function::Blue
            | Function::White
            | Function::Cyan
            | Function::Magenta
            | Function::Yellow
    )
}

/// The place in `modes` of the mode for a new fixture when the operator selected none: of those
/// that can do the most for the light the one with the most channels, and of those the last one.
/// Some modes have the same channels as that one in another order, apart from 1 dimmer. Of
/// those it is one with a dimmer, then one with red, green, blue and white in this order, then one
/// with the dimmer before them, then one with the fewest channels.
pub fn usual_mode(modes: &[Mode]) -> usize {
    let most = (modes.iter().enumerate()).max_by_key(|(_, mode)| (work(mode), mode.channels.len()));
    let Some((place, most)) = most else { return 0 };
    let (able, parts) = (work(most), parts_but_one_dimmer(most));
    (modes.iter().enumerate())
        .rev()
        .filter(|(_, mode)| work(mode) == able && same(&parts_but_one_dimmer(mode), &parts))
        .min_by_key(|(_, mode)| (unusual_order(mode), mode.channels.len()))
        .map_or(place, |(place, _)| place)
}

/// What each channel of `mode` does, but for 1 dimmer channel.
fn parts_but_one_dimmer(mode: &Mode) -> Vec<(Function, Byte)> {
    let mut parts: Vec<_> = mode.channels.iter().map(|c| (c.role(), c.byte)).collect();
    let dimmer = (Function::Dimmer, Byte::Coarse);
    if let Some(at) = parts.iter().position(|part| *part == dimmer) {
        parts.remove(at);
    }
    parts
}

/// Whether two lists hold the same parts, in any order.
fn same(one: &[(Function, Byte)], other: &[(Function, Byte)]) -> bool {
    let count = |list: &[(Function, Byte)], of| list.iter().filter(|part| *part == of).count();
    one.len() == other.len()
        && one
            .iter()
            .all(|part| count(one, part) == count(other, part))
}

/// How `mode` differs from the usual order of a simple colour fixture: no dimmer, red, green,
/// blue and white in another order, a dimmer that does not come first. `false` sorts first.
fn unusual_order(mode: &Mode) -> [bool; 3] {
    let roles: Vec<Function> = mode
        .channels
        .iter()
        .map(fixture_library::Channel::role)
        .collect();
    let at = |part| roles.iter().position(|role| *role == part);
    let colours = [
        Function::Red,
        Function::Green,
        Function::Blue,
        Function::White,
    ];
    let colours: Vec<usize> = colours.into_iter().filter_map(at).collect();
    let dimmer = at(Function::Dimmer);
    [
        dimmer.is_none(),
        !colours.is_sorted(),
        dimmer.is_none_or(|dimmer| colours.iter().any(|colour| *colour < dimmer)),
    ]
}

/// What a fixture in the mode `mode` can do for the light. The first ones count more: a dimmer,
/// colour, colour mixing, pan and tilt, gobo, strobe and zoom. Colours that a fixture mixes are
/// also a dimmer.
fn work(mode: &Mode) -> [bool; 7] {
    let lit = (mode.channels.iter()).filter(|c| c.byte == Byte::Coarse && !c.drives_a_laser());
    let roles: Vec<Function> = lit.map(fixture_library::Channel::role).collect();
    let has = |part: Function| roles.contains(&part);
    let mixes = (has(Function::Red) && has(Function::Green) && has(Function::Blue))
        || (has(Function::Cyan) && has(Function::Magenta) && has(Function::Yellow));
    [
        has(Function::Dimmer) || has(Function::Uv) || mixes,
        mixes || mode.channels.iter().any(is_colour_wheel),
        mixes,
        has(Function::Pan) && has(Function::Tilt),
        has(Function::Gobo),
        has(Function::Strobe) || has(Function::Shutter),
        has(Function::Zoom),
    ]
}

pub(crate) fn is_colour_wheel(channel: &fixture_library::Channel) -> bool {
    channel.byte == Byte::Coarse
        && channel.role() == Function::ColorWheel
        && !channel.drives_a_laser()
        && channel.ranges.iter().any(|r| static_colour(r).is_some())
}

/// Each colour of a colour wheel and its byte, in range order, each colour once: its
/// neutral slot is white.
fn colour_slots(channel: &fixture_library::Channel) -> Vec<(Rgb, u8)> {
    let mut slots: Vec<(Rgb, u8)> = Vec::new();
    for range in &channel.ranges {
        let colour = static_colour(range).or_else(|| is_neutral(range).then_some(WHITE));
        if let Some(colour) = colour
            && !slots.iter().any(|(slot, _)| *slot == colour)
        {
            slots.push((colour, slot_byte(range)));
        }
    }
    slots
}

/// The gobo that each range of `channel` picks on a light with the channels `light`, in
/// range order: `None` for a range that is no slot, and for each range of a channel that is
/// no gobo wheel of the light.
pub fn gobos<'a>(
    light: impl IntoIterator<Item = &'a fixture_library::Channel>,
    channel: &fixture_library::Channel,
) -> Vec<Option<Gobo>> {
    let wheel = light
        .into_iter()
        .filter(|other| is_gobo_wheel(other))
        .position(|other| core::ptr::eq(other, channel))
        .and_then(|at| Wheel::new(u8::try_from(at + 1).ok()?));
    let mut slots = 1..=u8::MAX;
    let slot = |range| {
        let wheel = wheel.filter(|_| is_gobo_slot(range))?;
        slots.next().map(|slot| Gobo { wheel, slot })
    };
    channel.ranges.iter().map(slot).collect()
}

/// Whether `channel` is a gobo wheel: a coarse gobo channel with at least one gobo that
/// does not shake.
fn is_gobo_wheel(channel: &fixture_library::Channel) -> bool {
    channel.byte == Byte::Coarse
        && channel.role() == Function::Gobo
        && !channel.drives_a_laser()
        && channel.ranges.iter().any(is_static_gobo)
}

/// The byte of each slot of a gobo wheel, slot 1 first.
fn gobo_slots(channel: &fixture_library::Channel) -> Vec<u8> {
    channel
        .ranges
        .iter()
        .filter(|range| is_gobo_slot(range))
        .map(slot_byte)
        .collect()
}

/// Whether a range of a gobo wheel is a slot: a gobo that does not shake, or open without a
/// preset.
fn is_gobo_slot(range: &Range) -> bool {
    is_static_gobo(range) || range.does.is_none() && is_open_gobo(range)
}

/// Whether a range of a gobo wheel is open: its name says it, or its picture does.
pub(crate) fn is_open_gobo(range: &Range) -> bool {
    /// The names of open without a preset.
    const OPEN: [&str; 5] = [
        "open",
        "no gobo",
        "open gobo",
        "gobo open",
        "open - gobo selection",
    ];
    let picture = matches!(&range.does, Some(Does::Gobo { picture: Some(picture), .. }) if picture.ends_with("open.svg"));
    picture
        || OPEN
            .iter()
            .any(|name| range.label.trim().eq_ignore_ascii_case(name))
}

fn is_static_gobo(range: &Range) -> bool {
    matches!(range.does, Some(Does::Gobo { shakes: false, .. }))
        || range.does.is_none() && names_a_gobo(&range.label)
}

/// Whether a label names one gobo: "Gobo 2" or "Gobo2", not "Gobo 2 shake".
fn names_a_gobo(label: &str) -> bool {
    let label = label.trim();
    label
        .get(..4)
        .filter(|word| word.eq_ignore_ascii_case("gobo"))
        .and_then(|_| label.get(4..))
        .map(str::trim_start)
        .is_some_and(|number| !number.is_empty() && number.bytes().all(|b| b.is_ascii_digit()))
}

/// The byte of the neutral slot of a colour wheel: white, or open.
fn neutral(channel: &fixture_library::Channel) -> Option<u8> {
    colour_slots(channel)
        .into_iter()
        .find(|(colour, _)| *colour == WHITE)
        .map(|(_, value)| value)
}

/// The byte where a hybrid's colour wheel lets the mix of `mixers` through: a range
/// without a preset that is neutral or lets the mix through, or the range at 0 that turns
/// the macro off. Else its neutral slot, unless the light `adds` light to mix: then a static
/// white is a fixed white over the mix. Else the range that names open, else its rest.
fn bypass(channel: &fixture_library::Channel, adds: bool, mixers: &[usize]) -> u8 {
    let through = channel.ranges.iter().find(|range| {
        is_neutral(range)
            || lets_the_mix_through(range)
            || names_the_mix(range, mixers)
            || turns_the_macro_off(range)
    });
    let open = || {
        let names_open = |range: &&Range| range.words().iter().any(|word| word == "open");
        channel.ranges.iter().find(names_open)
    };
    through
        .map(slot_byte)
        .or_else(|| neutral(channel).filter(|_| !adds))
        .or_else(|| open().map(slot_byte))
        .unwrap_or_else(|| channel.at_rest())
}

/// The range at 0 of a colour macro, whatever its preset (white, black or none), when its
/// label says the macro is off: off, none, nothing, no function, not functional or
/// inactive. Never when it names black, blackout or the LEDs ("All LEDs off" is dark), more
/// than one thing ("OFF/Color") or a slot ("Color 1 (off)").
fn turns_the_macro_off(range: &Range) -> bool {
    const OFF: [&[&str]; 6] = [
        &["off"],
        &["none"],
        &["nothing"],
        &["no", "function"],
        &["not", "functional"],
        &["inactive"],
    ];
    const SLOTS: [&str; 3] = ["color", "colour", "macro"];
    let words = range.words();
    let says = |phrase: &[&str]| words.windows(phrase.len()).any(|seen| seen == phrase);
    let names_a_slot = words.windows(2).any(|pair| match pair {
        [word, number] => {
            SLOTS.contains(&word.as_str()) && number.bytes().all(|b| b.is_ascii_digit())
        }
        _ => false,
    });
    range.min == 0
        && !range.label.contains('/')
        && !range.names_black_or_leds()
        && !names_a_slot
        && OFF.iter().any(|phrase| says(phrase))
}

/// A range at 0 without a preset that names channels of the mode, each one of `mixers`:
/// "Use channels 29-32 to control colour", "All LEDs Set via Channels 1-3".
fn names_the_mix(range: &Range, mixers: &[usize]) -> bool {
    range.min == 0
        && range.does.is_none()
        && channels_named(&range.label).is_some_and(|(first, last)| {
            first <= last
                && (first..=last).all(|number| {
                    number
                        .checked_sub(1)
                        .is_some_and(|index| mixers.contains(&index))
                })
        })
}

/// The channels a label names, counted from 1: "Channels 1-3" is 1 to 3.
fn channels_named(label: &str) -> Option<(usize, usize)> {
    let label = label.to_ascii_lowercase();
    let (_, after) = label.split_once("channel")?;
    let after = after.strip_prefix('s').unwrap_or(after);
    let (first, rest) = after.split_once('-')?;
    let last = rest.split(|c: char| !c.is_ascii_digit()).next()?;
    Some((first.trim().parse().ok()?, last.parse().ok()?))
}

/// A range without a preset at the start of its channel that names the mix (RGB, CMY,
/// mix) and no effect: "Colors adjustable via RGBW", not "Random color CMY, fast" at 244
/// or "CYM mixing from slow to fast".
fn lets_the_mix_through(range: &Range) -> bool {
    const MIXES: [&str; 3] = ["rgb", "cmy", "mix"];
    const EFFECTS: [&str; 7] = ["random", "cycle", "fast", "slow", "speed", "sound", "music"];
    let label = range.label.to_ascii_lowercase();
    let names = |words: &[&str]| words.iter().any(|word| label.contains(word));
    range.does.is_none() && range.min == 0 && names(&MIXES) && !names(&EFFECTS)
}

const WHITE: Rgb = Rgb {
    red: u16::MAX,
    green: u16::MAX,
    blue: u16::MAX,
};

/// The colours of the slots that a file only names.
const NAMED: [(&str, [u8; 3]); 14] = [
    ("white", [255, 255, 255]),
    ("red", [255, 0, 0]),
    ("orange", [255, 128, 0]),
    ("amber", [255, 191, 0]),
    ("yellow", [255, 255, 0]),
    ("green", [0, 255, 0]),
    ("cyan", [0, 255, 255]),
    ("light blue", [128, 192, 255]),
    ("blue", [0, 0, 255]),
    ("dark blue", [0, 0, 139]),
    ("violet", [143, 0, 255]),
    ("purple", [128, 0, 255]),
    ("magenta", [255, 0, 255]),
    ("pink", [255, 105, 180]),
];

/// The colour of a range that shows one colour, at full 16 bits: from its preset, else from its
/// name.
pub(crate) fn static_colour(range: &Range) -> Option<Rgb> {
    let [red, green, blue] = match range.does {
        Some(Does::Color(rgb)) => [rgb.red, rgb.green, rgb.blue],
        Some(_) => return None,
        None => {
            let name = range.words().join(" ");
            NAMED.iter().find(|(known, _)| *known == name)?.1
        }
    }
    .map(|part| u16::from(part) * 257);
    Some(Rgb { red, green, blue })
}

/// A range without a preset whose name says the wheel lets white through.
fn is_neutral(range: &Range) -> bool {
    const NAMES: [&str; 6] = [
        "open",
        "white",
        "no function",
        "no colour",
        "no color",
        "off",
    ];
    range.does.is_none()
        && NAMES
            .iter()
            .any(|name| range.label.trim().eq_ignore_ascii_case(name))
}

/// The refusal of a value `light` (counted from 1) cannot show.
const fn unsupported(light: u32, property: Property) -> Refusal {
    Refusal::Unsupported { light, property }
}

/// The byte of a slot: the lower midpoint of its range, 20 to 29 is 24.
#[must_use]
pub fn slot_byte(range: &Range) -> u8 {
    let mid = (u16::from(range.min) + u16::from(range.max)) / 2;
    u8::try_from(mid).unwrap_or(range.min)
}
