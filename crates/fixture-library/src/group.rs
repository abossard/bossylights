//! Some QXFs supply only a group, a channel name and its ranges. A brightness
//! or beam writer needs evidence that the whole control does that one thing.

use crate::model::{Channel, Dimming, Does, Function, Range};
use alloc::string::String;

pub(crate) fn intensity(channel: &Channel) -> Function {
    if channel.declared.dimming == Dimming::DimmerPack {
        return Function::Dimmer;
    }
    let name = channel.name.trim().to_ascii_lowercase();
    match name.as_str() {
        "red" => Function::Red,
        "green" => Function::Green,
        "blue" => Function::Blue,
        "white" => Function::White,
        "amber" => Function::Amber,
        "uv" => Function::Uv,
        _ if !channel.runs_fog()
            && (dimmer_name(&name) || (is_percent(&channel.ranges) && light_name(&name)))
            && brightness_ranges(&channel.ranges) =>
        {
            Function::Dimmer
        }
        _ => Function::Other("Intensity".into()),
    }
}

/// Some files have the iris in the group of the shutter. With a closed range it is a shutter.
pub(crate) fn shutter(channel: &Channel) -> Function {
    let closes = |range: &Range| range.does == Some(Does::Closed);
    if channel.name.trim().eq_ignore_ascii_case("iris") && !channel.ranges.iter().any(closes) {
        Function::Iris
    } else {
        Function::Shutter
    }
}

fn words(text: &str) -> impl Iterator<Item = &str> {
    text.split(|c: char| !c.is_alphabetic())
        .filter(|w| !w.is_empty())
}

/// The name has a word for brightness, and each other word names a lamp.
fn dimmer_name(name: &str) -> bool {
    words(name).any(brightness_word)
        && words(name).all(|word| brightness_word(word) || lamp_word(word))
}

/// The name of a channel from 0% to 100% says of which lamp: "Pixel 1", "Strobe Dimmer". On a
/// "Strobe" the percents are its speed.
fn light_name(name: &str) -> bool {
    let strobe = |word| word == "strobe";
    words(name).any(|word| !strobe(word))
        && words(name).all(|word| brightness_word(word) || lamp_word(word) || strobe(word))
        && (!words(name).any(strobe) || words(name).any(brightness_word))
}

fn brightness_word(word: &str) -> bool {
    matches!(
        word,
        "dim" | "dimmer" | "dimming" | "brightness" | "intensity" | "master" | "level"
    )
}

/// One range over the full byte from 0% to 100%.
fn is_percent(ranges: &[Range]) -> bool {
    matches!(ranges, [range] if (range.min, range.max) == (0, u8::MAX) && range.label.trim() == "0-100%")
}

fn lamp_word(word: &str) -> bool {
    matches!(
        word,
        "a" | "b"
            | "bg"
            | "background"
            | "beam"
            | "block"
            | "center"
            | "external"
            | "fine"
            | "flash"
            | "global"
            | "layer"
            | "led"
            | "light"
            | "par"
            | "pixel"
            | "quad"
            | "ring"
            | "spot"
            | "wash"
            | "bit"
            | "r"
            | "g"
            | "w"
            | "amber"
            | "blue"
            | "green"
            | "red"
            | "white"
            | "uv"
    )
}

fn brightness_ranges(ranges: &[Range]) -> bool {
    let mut numbered = false;
    for range in ranges {
        if !matches!(
            range.does,
            None | Some(Does::Open | Does::Closed | Does::Runs(_))
        ) {
            return false;
        }
        let label = range.label.to_ascii_lowercase();
        if other_function(&label) || (range.does.is_none() && falls(&label)) {
            return false;
        }
        let mut terms = label
            .split(|c: char| !c.is_alphanumeric())
            .filter(|w| !w.is_empty());
        if matches!(terms.next(), Some("dimmer" | "level"))
            && terms
                .next()
                .is_some_and(|word| word.bytes().all(|b| b.is_ascii_digit()))
            && terms.next().is_none()
        {
            if numbered {
                return false;
            }
            numbered = true;
        }
    }
    true
}

/// No declared falling run to give a reversed brightness range its direction.
fn falls(label: &str) -> bool {
    let mut numbers = label
        .split(|c: char| !c.is_ascii_digit())
        .filter_map(|n| n.parse::<u32>().ok());
    matches!((numbers.next(), numbers.next(), numbers.next()), (Some(from), Some(to), None) if from > to)
}

fn other_function(label: &str) -> bool {
    // The strobe lamp's dimmer, distinct from a range that changes the flash rate.
    if matches!(label.trim(), "strobe dimmer" | "strobe engine dimmer") {
        return false;
    }
    let competing = |text: &str| {
        words(text).any(|word| {
            matches!(
                word,
                "strobe"
                    | "strobes"
                    | "strobing"
                    | "stroboscope"
                    | "shutter"
                    | "rotation"
                    | "rotating"
                    | "clockwise"
                    | "counterclockwise"
                    | "gobo"
                    | "prism"
                    | "rainbow"
                    | "speed"
                    | "speeds"
                    | "fast"
                    | "slow"
                    | "reset"
                    | "lamp"
                    | "fog"
                    | "haze"
                    | "smoke"
                    | "pump"
                    | "fan"
                    | "mode"
                    | "modes"
                    | "sound"
                    | "sensitivity"
                    | "macro"
                    | "macros"
                    | "program"
                    | "programs"
                    | "auto"
                    | "automatic"
                    | "curve"
                    | "curves"
                    | "time"
                    | "delay"
                    | "switch"
            )
        })
    };
    // A percentage can name the modes in which it works, e.g.
    // "Intensity 0% - 100% (RGB/Macro modes)". A speed band after that still counts.
    if let Some((before, rest)) = label.split_once('(')
        && let Some((condition, after)) = rest.split_once(')')
        && (before.contains('%') || after.contains('%'))
        && (condition.ends_with(" modes")
            || condition.ends_with(" mode")
            || condition.ends_with("channel must be active"))
    {
        return competing(before) || competing(after);
    }
    competing(label)
}

pub(crate) fn beam(channel: &Channel) -> Function {
    let other = || Function::Other(String::from("Beam"));
    let name = channel.name.to_ascii_lowercase();
    let mut optic = None;
    for word in words(&name) {
        let named = match word {
            "focus" => Function::Focus,
            "zoom" => Function::Zoom,
            "iris" => Function::Iris,
            "frost" => Function::Frost,
            "fine" | "coarse" | "msb" | "lsb" | "bit" | "significant" | "least" | "most"
            | "light" | "heavy" | "filter" | "motorized" | "digital" => continue,
            _ => return other(),
        };
        if optic.replace(named).is_some() {
            return other();
        }
    }
    let plain = match channel.ranges.as_slice() {
        [] => true,
        [range] => {
            (range.min == 0 && range.max == 255 || matches!(range.does, Some(Does::Runs(_))))
                && matches!(range.does, None | Some(Does::Runs(_)))
                && !other_function(&range.label.to_ascii_lowercase())
        }
        ranges => {
            // MAC2000 Wash: the zoom runs over 0..244. Its other values hold
            // or open the lens. The rig uses the declared run for the writer.
            let mut running = ranges
                .iter()
                .filter(|r| matches!(r.does, Some(Does::Runs(_))));
            let Some(run) = running.next() else {
                return other();
            };
            running.next().is_none()
                && !other_function(&run.label.to_ascii_lowercase())
                && ranges
                    .iter()
                    .filter(|r| !matches!(r.does, Some(Does::Runs(_))))
                    .all(|r| {
                        (r.max < run.min || r.min > run.max)
                            && r.does.is_none()
                            && matches!(
                                r.label.trim().to_ascii_lowercase().as_str(),
                                "no change" | "no changes" | "no function" | "open"
                            )
                    })
        }
    };
    if plain {
        optic.unwrap_or_else(other)
    } else {
        other()
    }
}
