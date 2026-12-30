//! A range can select a mode and, within that mode, adjust an amount or rate.
use super::axis::Axis;
use super::{Change, Sense, Slot, Travel, slot_byte};
use alloc::vec::Vec;
use fixture_library::{Byte, Channel, Direction, Does, Function, Pace, Range, Turn};

pub(super) fn controls(
    channel: &Channel,
    role: &Function,
    axis: Option<Axis>,
    default: Change,
) -> (Change, Vec<Slot>) {
    let mixed = matches!(axis, Some(Axis::Mixed(_)));
    let position = match axis {
        Some(Axis::Mixed(travel)) => travel,
        _ => None,
    };
    let slots: Vec<_> = channel
        .ranges
        .iter()
        .map(|range| Slot {
            label: range.label.clone(),
            byte: slot_byte(range),
            sweep: position
                .filter(|t| (t.low, t.high) == (range.min, range.max))
                .or_else(|| sweep(channel, role, range)),
        })
        .collect();
    let full = match slots.as_slice() {
        [slot] => slot.sweep.is_some_and(|t| t.low == 0 && t.high == 255),
        [] => {
            (matches!(role, Function::Speed | Function::Strobe | Function::Prism)
                && channel.direction.is_some())
                || channel.is_fog_dimmer()
        }
        _ => false,
    };
    let change = if mixed {
        Change::Jump
    } else if full {
        Change::Fade
    } else {
        default
    };
    let named = channel.byte == Byte::Coarse
        && (change == Change::Jump || slots.iter().any(|slot| slot.sweep.is_some()));
    (change, if named { slots } else { Vec::new() })
}

/// The values from slow to fast, or from small to large. `None` for a range with no amount.
pub fn sweep(channel: &Channel, role: &Function, range: &Range) -> Option<Travel> {
    if range.min == range.max || matches!(role, Function::Control | Function::NoFunction) {
        return None;
    }
    let sense = match &range.does {
        Some(Does::Runs(direction)) => sense(*direction),
        Some(
            Does::Strobe(pace)
            | Does::Pulse(pace)
            | Does::RampUp(pace)
            | Does::RampDown(pace)
            | Does::Rotation(Turn::Clockwise(pace) | Turn::CounterClockwise(pace)),
        ) => match pace {
            Pace::Goes(direction) | Pace::RandomGoes(direction) => sense(*direction),
            Pace::Hertz(rate) => match rate.from.cmp(&rate.to) {
                core::cmp::Ordering::Less => Sense::Rising,
                core::cmp::Ordering::Greater => Sense::Falling,
                core::cmp::Ordering::Equal => return None,
            },
            Pace::Random | Pace::Unsaid => return None,
        },
        None => label_sense(channel, role, range)?,
        Some(_) => return None,
    };
    Some(Travel {
        low: range.min,
        high: range.max,
        sense,
    })
}

fn sense(direction: Direction) -> Sense {
    match direction {
        Direction::Up => Sense::Rising,
        Direction::Down => Sense::Falling,
    }
}

/// Group-only haze, fan and frost controls can label their entire travel in percent.
/// An untyped range on a prism, a shutter or a dimmer that strobes must actually name a change in
/// speed.
fn label_sense(channel: &Channel, role: &Function, range: &Range) -> Option<Sense> {
    let name = channel.name.trim();
    let amount = [
        "haze",
        "haze output",
        "fog",
        "fog output",
        "fan",
        "fan speed",
        "frost",
    ]
    .iter()
    .any(|known| name.eq_ignore_ascii_case(known));
    if !amount
        && !matches!(
            role,
            Function::Prism
                | Function::Dimmer
                | Function::Shutter
                | Function::Strobe
                | Function::Speed
                | Function::Frost
        )
    {
        return None;
    }
    // Charts also write "fast -> slow", "fast > slow" and "slow → fast".
    let label = range.label.to_ascii_lowercase().replace(['>', '→'], " to ");
    let words: Vec<_> = label
        .split(|c: char| !c.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect();
    let says = |phrase: &[&str]| words.windows(phrase.len()).any(|seen| seen == phrase);
    let percent = (amount || role == &Function::Frost) && range.label.contains('%');
    let percent_span =
        |from: &str, to: &str| percent && (says(&[from, to]) || says(&[from, "to", to]));
    let rising = says(&["increasing", "speed"])
        || says(&["speed", "increasing"])
        || says(&["slow", "to", "fast"])
        || percent_span("0", "100");
    let falling = says(&["decreasing", "speed"])
        || says(&["speed", "decreasing"])
        || says(&["fast", "to", "slow"])
        || percent_span("100", "0");
    match (rising, falling) {
        (true, false) => Some(Sense::Rising),
        (false, true) => Some(Sense::Falling),
        _ => None,
    }
}
