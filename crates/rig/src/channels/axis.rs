//! Only the positional part of a Pan or Tilt channel belongs to XY.

use super::{Travel, sense, travel};
use fixture_library::{Channel, Does, Range, Turn};

#[derive(Clone, Copy)]
pub(crate) enum Axis {
    Plain(Travel),
    /// The whole channel jumps between modes. It may have one positional band.
    Mixed(Option<Travel>),
}

impl Axis {
    pub(crate) fn travel(self) -> Option<Travel> {
        match self {
            Self::Plain(travel) => Some(travel),
            Self::Mixed(travel) => travel,
        }
    }
}

/// Called for channels already identified as Pan or Tilt.
pub(crate) fn classify(channel: &Channel) -> Axis {
    let ranges = &channel.ranges;
    match ranges.as_slice() {
        [] => return Axis::Plain(travel(channel)),
        [range]
            if range.min != range.max
                && matches!(
                    range.does,
                    None | Some(Does::Runs(_) | Does::Rotation(Turn::Indexed))
                )
                && !competes(range) =>
        {
            return Axis::Plain(band(channel, range));
        }
        _ => {}
    }
    if all_positions(ranges) {
        return Axis::Plain(travel(channel));
    }
    let mut positions = ranges.iter().enumerate().filter(|(_, r)| positional(r));
    let Some((index, selected)) = positions.next() else {
        return Axis::Mixed(None);
    };
    let overlaps =
        |(i, r): (usize, &Range)| i != index && r.min <= selected.max && selected.min <= r.max;
    let unique = positions.next().is_none() && !ranges.iter().enumerate().any(overlaps);
    Axis::Mixed(unique.then(|| band(channel, selected)))
}

fn band(channel: &Channel, range: &Range) -> Travel {
    Travel {
        low: range.min,
        high: range.max,
        sense: sense(match range.does {
            Some(Does::Runs(direction)) => Some(direction),
            _ => channel.direction,
        }),
    }
}

/// "Manual positioning" or an indexed preset is positive evidence. A rotation speed,
/// even one bearing a generic directional preset, is a different control.
fn positional(range: &Range) -> bool {
    if range.min == range.max || competes(range) {
        return false;
    }
    if range.does == Some(Does::Rotation(Turn::Indexed)) {
        return true;
    }
    if !matches!(range.does, None | Some(Does::Runs(_))) {
        return false;
    }
    let words = range.words();
    // Only qualifications of position belong here. "Fixed position and shutter",
    // for example, names a second function of the same bytes.
    const POSITION_WORDS: &[&str] = &[
        "fixed",
        "manual",
        "position",
        "positions",
        "positioning",
        "pan",
        "tilt",
        "different",
        "on",
        "x",
        "y",
        "axis",
        "to",
        "horizontal",
        "vertical",
        "points",
        "degrees",
    ];
    words == ["indexing"]
        || words
            .iter()
            .all(|w| w.parse::<u16>().is_ok() || POSITION_WORDS.contains(&w.as_str()))
            && words.windows(2).any(|pair| match pair {
                [first, second] => {
                    matches!(first.as_str(), "fixed" | "manual")
                        && matches!(second.as_str(), "position" | "positions" | "positioning")
                        || first == "manual" && matches!(second.as_str(), "pan" | "tilt")
                }
                _ => false,
            })
}

fn competes(range: &Range) -> bool {
    const OTHER: &[&str] = &[
        "auto",
        "automatic",
        "clockwise",
        "counterclockwise",
        "anticlockwise",
        "cw",
        "ccw",
        "spin",
        "continuous",
        "infinite",
        "endless",
        "fast",
        "slow",
        "speed",
        "reset",
        "mode",
        "macro",
        "shake",
        "stop",
        "off",
        "no",
        "not",
        "effect",
        "shutter",
        "strobe",
        "lamp",
        "gobo",
        "prism",
        "program",
        "sound",
        "music",
    ];
    range.words().iter().any(|word| {
        OTHER.contains(&word.as_str())
            || (matches!(word.as_str(), "rotation" | "rotate")
                && range.does != Some(Does::Rotation(Turn::Indexed)))
    })
}

/// Some plain axes annotate their directions or angles in adjacent bands. Every byte
/// must belong to such a band before XY may sweep across the whole channel.
fn all_positions(ranges: &[Range]) -> bool {
    let mut next = 0;
    for range in ranges {
        let words = range.words();
        let angle = range.label.contains('°')
            && words.first().is_some_and(|w| w.parse::<u16>().is_ok())
            && words
                .iter()
                .all(|word| word == "to" || word.parse::<u16>().is_ok());
        let direction = matches!(words.as_slice(), [word] if matches!(
            word.as_str(), "left" | "center" | "centre" | "right" | "up" | "down" | "top" | "bottom"
        ));
        if u16::from(range.min) != next || range.does.is_some() || !(angle || direction) {
            return false;
        }
        next = u16::from(range.max) + 1;
    }
    next == 256
}
