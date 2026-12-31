//! Check the channel model against the declarations in every fixture and head.
//!
//! An independent oracle: it never asks the lowering's own pairing key. It reads only
//! what a definition declares (preset, group, `<Colour>`, capability ranges, heads, the
//! fixture's type) and checks every pair and every follows byte against it.
mod common;

use engine_core::{Aside, Ranks, RawHolds, Rows, Scratch};
use engine_core::{
    BlackoutHold, ChannelNumbers, Channels, Control, Controls, EngineCommand, Fade, FadeStart,
    Field, Follows, Grabs, Levels, Light as Value, LightNumber, Lights, PlayId, Priority,
    PriorityLevel, Progress, Property, Refusal, Rgb, Setting, State, Universes, When, frame,
    update,
};
use fixture_library::{Byte, Channel, Does, Function, Kind, Mode, Pace, Range, parse};
use rig::channels::{Lowered, Shape, lower};
use rig::stage::Form;
use rig::writer::{Part, Place, Scale, Take, Writer};
use rig::{ControlLines, Rigged, Unfit, compile};
use std::collections::BTreeMap;
use std::mem::{Discriminant, discriminant};
use std::num::NonZeroU8;
use std::path::{Path, PathBuf};
use std::time::Duration;
use std::{env, fs, io};

/// QXF files of the pinned QLC+ library. A smaller `QLCPLUS_FIXTURES` corpus is refused.
const PINNED: usize = 1782;

fn qxf_files(folder: &Path, files: &mut Vec<PathBuf>) -> io::Result<()> {
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let path = entry.path();
        if entry.file_type()?.is_dir() {
            qxf_files(&path, files)?;
        } else if path.extension().is_some_and(|e| e == "qxf") {
            files.push(path);
        }
    }
    Ok(())
}

fn stem(c: &Channel) -> Option<&str> {
    c.declared
        .preset
        .as_deref()
        .map(|p| p.strip_suffix("Fine").unwrap_or(p))
}

/// What a preset controls, without the way it runs (`BeamZoomSmallBig` is `BeamZoom`) and
/// with QLC+'s other names for the same control (a master dimmer is a dimmer, the X axis is pan).
fn kin(stem: &str) -> String {
    let stem = [
        "SlowFast", "FastSlow", "SmallBig", "BigSmall", "NearFar", "FarNear", "MinToMax",
        "MaxToMin",
    ]
    .into_iter()
    .find_map(|way| stem.strip_suffix(way))
    .unwrap_or(stem);
    stem.replace("Master", "")
        .replace("PositionXAxis", "PositionPan")
        .replace("PositionYAxis", "PositionTilt")
}

/// The QLC+ group: the `<Group>` text, or the group a preset belongs to.
fn group(c: &Channel) -> Option<&str> {
    if let Some(group) = &c.declared.group {
        return Some(group);
    }
    let preset = stem(c)?;
    match preset {
        "PositionXAxis" => Some("Pan"),
        "PositionYAxis" => Some("Tilt"),
        "NoFunction" => Some("Nothing"),
        _ => [
            ("Intensity", "Intensity"),
            ("PositionPan", "Pan"),
            ("PositionTilt", "Tilt"),
            ("Speed", "Speed"),
            ("Color", "Colour"),
            ("Gobo", "Gobo"),
            ("Shutter", "Shutter"),
            ("Beam", "Beam"),
            ("Prism", "Prism"),
        ]
        .into_iter()
        .find_map(|(prefix, group)| preset.starts_with(prefix).then_some(group)),
    }
}

/// The colour a channel emits or subtracts: its `<Colour>`, else its Intensity colour preset.
fn colour(c: &Channel) -> Option<Function> {
    use Function::{Amber, Blue, Cyan, Green, Indigo, Lime, Magenta, Red, Uv, White, Yellow};
    if let Some(colour) = &c.declared.colour {
        return Some(colour.clone());
    }
    Some(match stem(c)? {
        "IntensityRed" => Red,
        "IntensityGreen" => Green,
        "IntensityBlue" => Blue,
        "IntensityWhite" => White,
        "IntensityAmber" => Amber,
        "IntensityUV" => Uv,
        "IntensityLime" => Lime,
        "IntensityIndigo" => Indigo,
        "IntensityCyan" => Cyan,
        "IntensityMagenta" => Magenta,
        "IntensityYellow" => Yellow,
        _ => return None,
    })
}

/// What each range does, by kind, in order. A range with no capability preset is `None`.
fn kinds(c: &Channel) -> Vec<Option<Discriminant<Does>>> {
    c.ranges
        .iter()
        .map(|r| r.does.as_ref().map(discriminant))
        .collect()
}

/// A wheel selector: a range picks a gobo, a colour or a prism. A preset name alone
/// does not say it (Briteq BTX Saturn calls its rotation fine `GoboWheelFine`).
fn wheel(c: &Channel) -> bool {
    c.ranges.iter().any(|r| {
        matches!(
            r.does,
            Some(
                Does::Gobo { .. }
                    | Does::Color(_)
                    | Does::Colors(..)
                    | Does::Prism { .. }
                    | Does::PrismOff
            )
        )
    })
}

/// An index: its preset is an index, or a range turns or indexes.
fn index(c: &Channel) -> bool {
    stem(c).is_some_and(|s| s.ends_with("Index"))
        || c.ranges
            .iter()
            .any(|r| matches!(r.does, Some(Does::Rotation(_))))
}

/// What the ranges do, by kind, in order. No range, one range that names nothing and one
/// range over the whole byte are one shape: a plain byte (Arolla's gobo rotation fine runs
/// 0 to 255 as `RotationIndexed`).
fn shape(c: &Channel) -> Vec<Option<Discriminant<Does>>> {
    match (kinds(c).as_slice(), c.ranges.as_slice()) {
        ([] | [None], _) => Vec::new(),
        (_, [r]) if r.min == 0 && r.max == 255 => Vec::new(),
        (kinds, _) => kinds.to_vec(),
    }
}

/// The pairs a mode must have, as (coarse, fine), from the definition alone. A fine joins
/// only a coarse it certainly belongs to; every other fine stays a byte of its own. The
/// definition is the truth: where it contradicts the maker's chart, this follows it.
///
/// A coarse takes at most one fine, never an index to a wheel selector, and only within
/// the same heads (a fine in no head a coarse in no head) with the same colour, and never a
/// fog output to a light dimmer (on a smoke machine or hazer, `light` says which a dimmer
/// preset is: a pump with "no fog" then "fog" declared a dimmer fine stays apart from the
/// LED dimmer). The evidence, in order, each kind choosing before the next:
/// 1. `ActsOn`: the fine refines what it names, so it joins the channel that acts on the
///    same one (a gobo rotation fine names the wheel, as its rotation does), else the named
///    channel itself; sharing what they act on stands for the group (Ayrton's rotation sits
///    in group Speed, its fine in Gobo). Several: the one right before the fine. One that
///    finds no coarse stays apart.
/// 2. Preset: a fine with a preset joins the coarse with that preset (`kin`: the way it runs
///    and QLC+'s other names do not count) before the fine, or right after it when that is
///    the only coarse of its control (Briteq BT-250-EZ: Dimmer fine, then Dimmer). One such
///    coarse: it, unless the channel right before the fine is another coarse of its group
///    (two readings). Several: the one right before the fine, unless a fine follows (a run
///    of fines after a run of coarses: Showtec Acrobat's Pan 1, Tilt, Pan 2, then their
///    fines). It chooses before any fine that only sits next to a coarse.
/// 3. Adjacent: a fine with no preset, or with no coarse of its preset left, joins the
///    channel right before it, a coarse of its group that it fits (when the fine has a
///    preset, a coarse with no preset: Zoom never takes a Focus fine), unless coarses and
///    fines come in blocks: the channel before that coarse looks the same and the channel
///    after the fine is a fine of its group (Shutter B, C, D coarse, then B, C, D fine).
fn expected_pairs(mode: &Mode, kind: &Kind, heads: &[Vec<usize>]) -> Vec<(usize, usize)> {
    let channels = &mode.channels;
    // A dimmer preset on a smoke machine or hazer that neither dims light nor emits it
    // (a declared `<Colour>` is an emitter): the fog output.
    let fog = |j: usize| {
        let c = &channels[j];
        matches!(kind, Kind::Smoke | Kind::Hazer)
            && stem(c).is_some_and(|s| kin(s) == "IntensityDimmer")
            && light(c, kind, emitter_in(mode, heads, j)) == Light::Independent
    };
    let only_index = |c: &Channel| index(c) && !wheel(c);
    let only_wheel = |c: &Channel| wheel(c) && !index(c);
    let mixes = |i: usize, j: usize| {
        let (fine, coarse) = (&channels[i], &channels[j]);
        (only_index(fine) && only_wheel(coarse)) || (only_wheel(fine) && only_index(coarse))
    };
    // A coarse this fine could take, before the index and wheel guard.
    let open = |taken: &[bool], i: usize, j: usize| {
        let coarse = &channels[j];
        coarse.byte == Byte::Coarse
            && !taken[j]
            && heads[j] == heads[i]
            && colour(coarse) == colour(&channels[i])
            && fog(j) == fog(i)
    };
    let free = |taken: &[bool], i: usize, j: usize| open(taken, i, j) && !mixes(i, j);
    let same_group = |i: usize, j: usize| {
        group(&channels[i]).is_some() && group(&channels[j]) == group(&channels[i])
    };
    // A plain fine fits any coarse, a fine with steps only the same steps.
    let steps_fit = |i: usize, j: usize| {
        let steps = shape(&channels[i]);
        steps.is_empty() || shape(&channels[j]) == steps
    };
    let fits = |taken: &[bool], i: usize, j: usize| {
        free(taken, i, j) && same_group(i, j) && steps_fit(i, j)
    };
    let fines = || {
        channels
            .iter()
            .enumerate()
            .filter(|(_, c)| c.byte == Byte::Fine)
    };
    let mut taken = vec![false; channels.len()];
    let mut pairs = Vec::new();
    for (i, fine) in fines() {
        let Some(named) = fine.declared.acts_on.map(usize::from) else {
            continue;
        };
        // Every other channel that acts on the same one, coarse or not: a fine refines one
        // of them, never the parent they act on (Elation E-Spot III's index fine).
        let siblings: Vec<_> = (0..channels.len())
            .filter(|&j| j != i && channels[j].declared.acts_on == fine.declared.acts_on)
            .collect();
        let acting = if siblings.is_empty() && named < channels.len() {
            vec![named]
        } else {
            siblings
        };
        let fitting: Vec<_> = acting
            .into_iter()
            .filter(|&j| free(&taken, i, j) && steps_fit(i, j))
            .collect();
        let partner = match fitting.as_slice() {
            &[j] => Some(j),
            _ => i.checked_sub(1).filter(|b| fitting.contains(b)),
        };
        if let Some(j) = partner {
            taken[j] = true;
            pairs.push((j, i));
        }
    }
    // 2. Preset. A fine with no coarse of its preset left waits for 3.
    let mut adjacent_only = Vec::new();
    for (i, fine) in fines().filter(|(_, c)| c.declared.acts_on.is_none()) {
        let Some(preset) = stem(fine).map(kin) else {
            adjacent_only.push(i);
            continue;
        };
        let free = |j: usize| free(&taken, i, j);
        let before = i.checked_sub(1);
        let all: Vec<_> = (0..channels.len())
            .filter(|&j| free(j) && stem(&channels[j]).map(kin).as_ref() == Some(&preset))
            .collect();
        // A coarse right after the fine only when it is the one coarse of its control.
        let same: Vec<_> = all
            .iter()
            .copied()
            .filter(|&j| j < i || (j == i + 1 && all == [j]))
            .collect();
        let fine_after = channels.get(i + 1).is_some_and(|c| c.byte == Byte::Fine);
        let partner = match same.as_slice() {
            [] => {
                adjacent_only.push(i);
                None
            }
            &[j] if before == Some(j)
                || before.is_none_or(|b| !(open(&taken, i, b) && same_group(i, b))) =>
            {
                Some(j)
            }
            [_] => None,
            _ => before.filter(|b| same.contains(b) && !fine_after),
        };
        if let Some(j) = partner {
            taken[j] = true;
            pairs.push((j, i));
        }
    }
    // 3. Adjacent.
    for i in adjacent_only {
        let fine = &channels[i];
        let free = |j: usize| free(&taken, i, j);
        let fits = |j: usize| fits(&taken, i, j);
        let alike = |j: usize, k: usize| {
            free(k)
                && group(&channels[k]) == group(&channels[j])
                && stem(&channels[k]) == stem(&channels[j])
                && shape(&channels[k]) == shape(&channels[j])
        };
        let fine_after = channels.get(i + 1).is_some_and(|c| c.byte == Byte::Fine);
        let blocks = |j: usize| {
            fine_after
                && group(&channels[i + 1]) == group(fine)
                && j.checked_sub(1).is_some_and(|k| alike(j, k))
        };
        let partner = i.checked_sub(1).filter(|&j| {
            fits(j) && !blocks(j) && (stem(fine).is_none() || stem(&channels[j]).is_none())
        });
        if let Some(j) = partner {
            taken[j] = true;
            pairs.push((j, i));
        }
    }
    pairs.sort_unstable();
    pairs
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Light {
    Dimmer,
    Emitter,
    Shutter,
    Laser,
    Independent,
}

/// Positive charts in the pinned group-only Intensity corpus. Strip the section
/// numbers so one chart row covers, for example, all sixteen pixel dimmers. These
/// are observed labels, independent of the parser's grammar for new definitions.
fn charted_dimmer(c: &Channel) -> bool {
    let mut name = c.name.to_ascii_lowercase();
    name.retain(|ch| !ch.is_ascii_digit());
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    let brightness = matches!(
        name.as_str(),
        "a master dimmer"
            | "b master dimmer"
            | "background intensity"
            | "bg dimmer"
            | "block dimmer"
            | "brightness"
            | "dimmer"
            | "dimmer (spot )"
            | "dimmer fine"
            | "dimmer led"
            | "dimmer light external"
            | "intensity"
            | "layer dimmer"
            | "led (center) intensity"
            | "led - intensity"
            | "led intensity"
            | "master"
            | "master dimmer"
            | "pixel global intensity"
            | "quad-led dimmer"
            | "ring dimmer"
            | "r dim"
            | "g dim"
            | "b dim"
            | "w dim"
            | "r/r/r/r dimmer"
            | "g/g/g/g dimmer"
            | "b/b/b/b dimmer"
            | "w/w/w/w dimmer"
    );
    // These charts use the same name for mixed controls, numbered steps or
    // unmarked falling travel. Compare their actual band labels.
    brightness
        && !c.ranges.iter().any(|r| {
            matches!(
                r.label.to_ascii_lowercase().as_str(),
                "strobe"
                    | "strobe (slow to fast)"
                    | "strobe (slow>fast)"
                    | "strobe from slow to fast"
                    | "lamp on"
                    | "dimmer #15"
                    | "dimmer 15"
                    | "dimmer 100 -> 0"
                    | "spot intensity 100 to 0"
                    | "master dimmer(0-255)/speed(0-255)"
            )
        })
}

/// What a channel does to the light, from its declarations and the fixture's type.
/// On a smoke machine or hazer a dimmer preset is the fog output, unless it certainly
/// dims emitters: it is a plain byte (a level with steps, "fog off" then "fog output", is
/// a pump) and it shares a head with an emitter, or the mode has no heads and has emitters.
/// On a dimmer pack every group-only Intensity channel is a dimmer.
fn light(c: &Channel, kind: &Kind, dims_emitters: bool) -> Light {
    if of_a_laser(c, kind) {
        return Light::Laser;
    }
    if colour(c).is_some() {
        return Light::Emitter;
    }
    let fog = matches!(kind, Kind::Smoke | Kind::Hazer) && !(dims_emitters && shape(c).is_empty());
    match stem(c) {
        Some("IntensityDimmer" | "IntensityMasterDimmer") if !fog => Light::Dimmer,
        // The Value of HSV is the brightness of the light (#5.R4).
        Some("IntensityValue") => Light::Emitter,
        None if c.declared.group.as_deref() == Some("Intensity")
            && (*kind == Kind::Dimmer || (!fog && charted_dimmer(c))) =>
        {
            Light::Dimmer
        }
        None if group(c) == Some("Shutter")
            && c.ranges.iter().any(|r| r.does == Some(Does::Closed)) =>
        {
            Light::Shutter
        }
        _ => Light::Independent,
    }
}

fn non_light_name(c: &Channel) -> bool {
    c.name
        .to_ascii_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .any(|word| {
            matches!(
                word,
                "fog"
                    | "haze"
                    | "hazer"
                    | "smoke"
                    | "fan"
                    | "pump"
                    | "curve"
                    | "curves"
                    | "sensitivity"
            )
        })
}

/// What the maker's chart says of one fine byte, and what the lowering must do with it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Fine {
    /// The chart's coarse, and the definition makes the pair certain.
    Joins(usize),
    /// Not joined: the chart's coarse, which the definition does not make certain (the
    /// user joins it in Patch), or `None` when the chart has it as a channel of its own.
    Apart(Option<usize>),
}
use Fine::{Apart, Joins};

/// Ground truth for every fixture the reviews named (rounds 3 to 7): written by hand from
/// the maker's DMX chart, never from the rule. Where no chart was at hand, from the channel
/// names the definition copies from it. Every fine byte of the mode is listed once.
/// Where the definition contradicts the chart (a slot moved, a fine declared coarse), the
/// entry says "definition error, follows the definition" and lists what the definition
/// makes certain: the fix is the definition (Patch, and upstream to QLC+), never a rule
/// for one fixture.
/// (file, mode, every fine byte with what the chart says of it)
type Chart = (&'static str, &'static str, &'static [(usize, Fine)]);

const CHARTS: &[Chart] = &[
    // Maker's chart, Option 16 b column: gobo rotation 1 (11) with fine 1 (27), rotation 2
    // (13) with fine 2 (28). Nothing in the definition says which fine is which rotation.
    (
        "Clay-Paky-Alpha-Spot-575-HPE.qxf",
        "Option 16b",
        &[
            (24, Joins(20)),
            (25, Joins(21)),
            (26, Apart(Some(10))),
            (27, Apart(Some(12))),
        ],
    ),
    // The gobo index is a channel of its own, declared fine (with `ActsOn` the wheel).
    (
        "Vari-Lite-VL2202-Spot.qxf",
        "Standard 16bit",
        &[(2, Joins(1)), (4, Joins(3)), (12, Apart(None))],
    ),
    (
        "Vari-Lite-VL2202-Spot.qxf",
        "Enhanced 16bit",
        &[(2, Joins(1)), (4, Joins(3)), (12, Apart(None))],
    ),
    (
        "Vari-Lite-VL2202-Spot.qxf",
        "Standard 8bit",
        &[(10, Apart(None))],
    ),
    (
        "Vari-Lite-VL2202-Spot.qxf",
        "Enhanced 8bit",
        &[(10, Apart(None))],
    ),
    // External light 1 and 2 on/off, declared fine.
    (
        "Cameo-CLMPAR3.qxf",
        "9 Channel",
        &[(7, Apart(None)), (8, Apart(None))],
    ),
    (
        "Cameo-CLMPAR3.qxf",
        "21 Channel",
        &[(19, Apart(None)), (20, Apart(None))],
    ),
    // Static gobo fine positioning is declared an index beside the static wheel selector;
    // the Iris fine is in group Shutter, its Iris in group Beam.
    (
        "Robe-ColorSpot-575-AT.qxf",
        "1 - 27-Channel",
        &[
            (1, Joins(0)),
            (3, Joins(2)),
            (7, Joins(6)),
            (9, Joins(8)),
            (11, Apart(Some(10))),
            (14, Joins(13)),
            (18, Joins(17)),
            (20, Apart(Some(19))),
            (23, Joins(22)),
            (26, Joins(25)),
        ],
    ),
    // Contest Evora-Beam15R manual v1.0, p. 16, column Ex: DMX 12 gobo rotation with its
    // fine at DMX 13. Definition error, follows the definition: DMX 13 is "Gobo indexing",
    // declared coarse (`GoboIndex`), so 11 and 12 stay two channels. The fixed gobos (13)
    // are a wheel selector; the fixed gobo index fine (14) stays apart from it.
    (
        "Contest-Evora-Beam-15R.qxf",
        "Extended",
        &[
            (1, Joins(0)),
            (3, Joins(2)),
            (7, Joins(6)),
            (9, Joins(8)),
            (14, Apart(Some(13))),
            (17, Joins(16)),
            (19, Joins(18)),
        ],
    ),
    // ADB WARP/M M5084-D v1.1, p. 34: each shutter's coarse and fine side by side (DMX
    // 11/12, 14/15, 17/18). Definition error, follows the definition: it declares Shutter
    // A, then B, C, D coarse, then B, C, D fine, then In/Out declared fine; blocks stay
    // apart (the coarse is the one the fine's name gives).
    (
        "ADB-Warp-M.qxf",
        "34 Channel",
        &[
            (2, Joins(1)),
            (4, Joins(3)),
            (8, Joins(7)),
            (9, Apart(None)),
            (13, Apart(Some(10))),
            (14, Apart(Some(11))),
            (15, Apart(Some(12))),
            (16, Apart(None)),
            (17, Apart(None)),
            (18, Apart(None)),
            (20, Joins(19)),
            (22, Joins(21)),
            (24, Joins(23)),
        ],
    ),
    // Fixed gobo indexing fine is declared an index beside the fixed gobo wheel selector.
    (
        "Elation-Platinum-Spot-5R.qxf",
        "Extended",
        &[
            (1, Joins(0)),
            (3, Joins(2)),
            (5, Joins(4)),
            (8, Joins(7)),
            (10, Apart(Some(9))),
            (13, Joins(12)),
            (15, Joins(14)),
            (18, Joins(17)),
            (20, Joins(19)),
        ],
    ),
    (
        "Shehds-120W-4in1-RGBW-LED-Wash-Moving-Head.qxf",
        "23 Channel",
        &[(1, Joins(0)), (3, Joins(2))],
    ),
    ("Stairville-AF-180-LED-Fogger-Co2-FX.qxf", "7 Channel", &[]),
    ("Botex-DSP-405.qxf", "4 Channels", &[]),
    // Ayrton's chart: each gobo index/rotation is a channel of its own (declared fine here),
    // its index fine right after it; each blade A fine right after its blade.
    // Basic: definition error, follows the definition. The chart has Prism 2 insertion at
    // DMX 31 and its rotation at 32; the definition drops the insertion and declares 31 the
    // Prism 2 rotation, 32 its fine, so they join.
    (
        "Ayrton-Domino-LT.qxf",
        "Standard",
        &[
            (1, Joins(0)),
            (3, Joins(2)),
            (23, Apart(None)),
            (25, Apart(None)),
        ],
    ),
    (
        "Ayrton-Domino-LT.qxf",
        "Basic",
        &[(21, Apart(None)), (23, Apart(None)), (31, Joins(30))],
    ),
    // Extended: definition error, follows the definition. The chart has each blade B fine
    // after its blade B (DMX 54/55, 58/59, 62/63, 66/67); the definition declares the four
    // Blade B Fine channels (54, 58, 62, 66) coarse, so they are channels of their own.
    (
        "Ayrton-Domino-LT.qxf",
        "Extended",
        &[
            (1, Joins(0)),
            (3, Joins(2)),
            (7, Joins(6)),
            (9, Joins(8)),
            (11, Joins(10)),
            (15, Joins(14)),
            (17, Joins(16)),
            (19, Joins(18)),
            (21, Joins(20)),
            (23, Joins(22)),
            (25, Joins(24)),
            (27, Joins(26)),
            (33, Apart(None)),
            (34, Apart(Some(33))),
            (36, Apart(None)),
            (37, Apart(Some(36))),
            (42, Joins(41)),
            (45, Joins(44)),
            (48, Joins(47)),
            (52, Joins(51)),
            (56, Joins(55)),
            (60, Joins(59)),
            (64, Joins(63)),
            (68, Joins(67)),
        ],
    ),
    // Auto Focus fine names its coarse: `ActsOn="12"`, `ActsOn="10"`.
    (
        "Ayrton-Mistral.qxf",
        "Standard",
        &[(1, Joins(0)), (3, Joins(2)), (13, Joins(12))],
    ),
    ("Ayrton-Mistral.qxf", "Basic", &[(11, Joins(10))]),
    (
        "Clay-Paky-Arolla-Profile-HP.qxf",
        "Standard",
        &[
            (8, Joins(7)),
            (13, Joins(12)),
            (34, Joins(33)),
            (36, Joins(35)),
        ],
    ),
    // Showtec 41377 manual: DMX 1/4 Pan #1, 2/5 Tilt, 3/6 Pan #2. Two pan coarses and two
    // pan fines: the definition does not say which is which.
    (
        "Showtec-Acrobat.qxf",
        "16 Channel",
        &[(3, Apart(Some(0))), (4, Joins(1)), (5, Apart(Some(2)))],
    ),
    // Robe Robin 800 LEDWash "38 Channel #2" lists each zone head one channel early: it
    // is refused (`Problem::CellsShifted`, #395), so it has no chart here.
    // Ayrton Mistral 1.1, p. 16: the gobo rotation fine (29) after the rotation (28),
    // which sits in group Speed with the same `ActsOn` (27). Auto Focus fine names its
    // coarse (`ActsOn="15"`); the Iris fine has no Iris coarse of its preset.
    (
        "Ayrton-Mistral.qxf",
        "Extended",
        &[
            (1, Joins(0)),
            (3, Joins(2)),
            (7, Joins(6)),
            (12, Joins(11)),
            (14, Joins(13)),
            (16, Joins(15)),
            (18, Joins(17)),
            (20, Joins(19)),
            (22, Joins(21)),
            (24, Joins(23)),
            (26, Joins(25)),
            (29, Joins(28)),
            (33, Joins(32)),
            (36, Joins(35)),
        ],
    ),
    // Ayrton Rivale Profile DMX chart V115: the gobo rotation fine after the rotation, in
    // group Speed with the same `ActsOn`; Standard 21/22, Extended 32/33. The Extended Iris
    // fine is in group Shutter, its Iris in group Beam.
    (
        "Ayrton-Rivale-Profile.qxf",
        "Standard",
        &[
            (1, Joins(0)),
            (3, Joins(2)),
            (8, Joins(7)),
            (10, Joins(9)),
            (12, Joins(11)),
            (14, Joins(13)),
            (22, Joins(21)),
        ],
    ),
    (
        "Ayrton-Rivale-Profile.qxf",
        "Extended",
        &[
            (1, Joins(0)),
            (3, Joins(2)),
            (9, Joins(8)),
            (11, Joins(10)),
            (13, Joins(12)),
            (15, Joins(14)),
            (17, Joins(16)),
            (19, Joins(18)),
            (21, Joins(20)),
            (23, Joins(22)),
            (25, Joins(24)),
            (27, Joins(26)),
            (33, Joins(32)),
            (37, Apart(Some(36))),
            (40, Joins(39)),
            (43, Joins(42)),
            (47, Joins(46)),
            (49, Joins(48)),
            (51, Joins(50)),
            (53, Joins(52)),
            (55, Joins(54)),
            (57, Joins(56)),
            (59, Joins(58)),
            (61, Joins(60)),
            (63, Joins(62)),
        ],
    ),
    // Elation E Spot III DMX Traits v1, p. 1: the gobo index/rotation (8) is a coarse with
    // its fine at DMX 9. Definition error, follows the definition: it declares the index
    // `Byte="1"`, so it is a channel of its own and its fine stays apart.
    (
        "Elation-E-Spot-III.qxf",
        "Extended",
        &[
            (1, Joins(0)),
            (3, Joins(2)),
            (5, Joins(4)),
            (7, Apart(None)),
            (8, Apart(Some(7))),
            (11, Joins(10)),
            (15, Joins(14)),
        ],
    ),
];

/// The chart of a mode, by file name and mode name.
fn chart(file: &str, mode: &str) -> Option<&'static [(usize, Fine)]> {
    let file = Path::new(file).file_name()?.to_str()?;
    CHARTS
        .iter()
        .find(|(f, m, _)| *f == file && *m == mode)
        .map(|(_, _, fines)| *fines)
}

fn chart_pairs(fines: &[(usize, Fine)]) -> Vec<(usize, usize)> {
    let mut pairs: Vec<_> = fines
        .iter()
        .filter_map(|&(fine, says)| match says {
            Joins(coarse) => Some((coarse, fine)),
            Apart(_) => None,
        })
        .collect();
    pairs.sort_unstable();
    pairs
}

/// Fog dimmer recognition uses the heads: declared QXF heads, else named beam sections
/// (#522). Without either, an emitter anywhere in the mode qualifies a plain dimmer.
fn emitter_in(mode: &Mode, heads: &[Vec<usize>], i: usize) -> bool {
    let channels = &mode.channels;
    if mode.heads().is_empty() {
        channels.iter().any(|c| colour(c).is_some())
    } else {
        (0..channels.len()).any(|j| {
            heads[i].iter().any(|h| heads[j].contains(h)) && colour(&channels[j]).is_some()
        })
    }
}

fn head_lists(mode: &Mode) -> Vec<Vec<usize>> {
    let mut heads = vec![Vec::new(); mode.channels.len()];
    for (head, indices) in mode.heads().iter().enumerate() {
        for &i in indices {
            heads[usize::from(i)].push(head);
        }
    }
    heads
}

/// Check a lowering. The pairs come from the hand-written chart when the mode has one,
/// else from the rule.
fn check_mode(file: &str, mode: &Mode, kind: &Kind, result: &Lowered) -> Vec<String> {
    let channels = &mode.channels;
    let mut errors = Vec::new();
    if result.channels.len() != channels.len() {
        errors.push(format!(
            "expected {} configs, got {}",
            channels.len(),
            result.channels.len()
        ));
    }
    let mut report = |i: usize, why: String| {
        let name = channels
            .get(i)
            .map_or("(outside mode)", |c| c.name.as_str());
        errors.push(format!("{i} {name}: {why}"));
    };
    let heads = head_lists(mode);
    let share_head = |i: usize, j: usize| heads[i].iter().any(|h| heads[j].contains(h));

    let mut lowered: Vec<_> = result
        .pairs
        .iter()
        .map(|p| (p.coarse as usize, p.fine as usize))
        .collect();
    lowered.sort_unstable();
    for twice in lowered.windows(2).filter(|w| w[0] == w[1]) {
        report(twice[0].1, format!("joined {} twice", twice[0].0));
    }
    let expected =
        chart(file, &mode.name).map_or_else(|| expected_pairs(mode, kind, &heads), chart_pairs);
    let name = |i: usize| {
        channels
            .get(i)
            .map_or("(outside mode)", |c| c.name.as_str())
    };
    for &(coarse, fine) in &lowered {
        if !expected.contains(&(coarse, fine)) {
            report(
                fine,
                format!("joined {coarse} {}: not certain", name(coarse)),
            );
        }
    }
    for &(coarse, fine) in &expected {
        if !lowered.contains(&(coarse, fine)) {
            report(fine, format!("not joined to {coarse} {}", name(coarse)));
        }
    }
    let mut owner = vec![None; channels.len()];
    for &(coarse, fine) in &expected {
        owner[fine] = Some(coarse);
    }

    let mut roles: Vec<_> = channels
        .iter()
        .enumerate()
        .map(|(i, c)| light(c, kind, emitter_in(mode, &heads, i)))
        .collect();
    // With no dimmer, the first channel that dims and strobes is the dimmer. Any other channel
    // that can make the light dark closes in Blackout, also when its file marks no closed range.
    let fogs = matches!(kind, Kind::Smoke | Kind::Hazer);
    if !fogs {
        let gates = Lamp::of(mode, kind).gates;
        if !roles.contains(&Light::Dimmer)
            && let Some(&(index, _)) = gates.iter().find(|&&(_, dims)| dims)
        {
            roles[index] = Light::Dimmer;
        }
        for (index, _) in gates {
            if roles[index] == Light::Independent {
                roles[index] = Light::Shutter;
            }
        }
    }
    // With no dimmer and no mix, a shutter is the intensity.
    let shutter_is_the_intensity =
        !fogs && !roles.contains(&Light::Dimmer) && !roles.contains(&Light::Emitter);
    let dimmers: Vec<_> = channels
        .iter()
        .enumerate()
        .filter_map(|(i, c)| (c.byte == Byte::Coarse && roles[i] == Light::Dimmer).then_some(i))
        .collect();
    let both = Follows::MASTER.bits() | Follows::BLACKOUT.bits();
    // A dimmer carries the emitters of its own heads. A dimmer in no head is shared: it
    // carries everything, but beside head dimmers only what is in no head, and it keeps
    // its value under Master (owner, 2026-11-21, #251).
    let head_dimmers = dimmers.iter().any(|&d| !heads[d].is_empty());
    let carried = |i: usize| {
        dimmers.iter().any(|&d| {
            share_head(i, d) || (heads[d].is_empty() && (heads[i].is_empty() || !head_dimmers))
        })
    };
    let expected_mask = |i: usize| match roles[i] {
        Light::Dimmer if heads[i].is_empty() && head_dimmers => Follows::BLACKOUT.bits(),
        Light::Dimmer | Light::Laser => both,
        Light::Emitter if carried(i) => 0,
        Light::Emitter => both,
        Light::Shutter if shutter_is_the_intensity => both,
        Light::Shutter => Follows::BLACKOUT.bits(),
        Light::Independent => 0,
    };
    for (i, (c, config)) in channels.iter().zip(&result.channels).enumerate() {
        // This corpus is patched at zero, so every QXF link is its absolute address.
        let target = c.declared.acts_on.map(u32::from);
        if config.acts_on != target {
            report(
                i,
                format!("ActsOn {:?}, expected {target:?}", config.acts_on),
            );
        }
        // The coarse supplies a word's policy. An orphan emitter is a light byte of its own.
        let controlling =
            if c.byte == Byte::Coarse || (owner[i].is_none() && roles[i] == Light::Emitter) {
                Some(i)
            } else {
                owner[i]
            };
        let expected = controlling.map_or(0, expected_mask);
        if config.follows.bits() != expected {
            report(
                i,
                format!(
                    "follows {}, expected {expected} ({:?}, controlling channel {controlling:?})",
                    config.follows.bits(),
                    roles[i]
                ),
            );
        }
        if non_light_name(c) && roles[i] == Light::Independent && config.follows != Follows::NONE {
            report(
                i,
                "non-light name and no declared light, yet follows a modifier".into(),
            );
        }
    }
    errors.extend(colour_compounds(mode, &heads, result));
    errors
}

/// Each head's coarse colour channels, 2 to 8 of them, make one colour compound that names
/// each once; past 8, or fewer than 2, none.
fn colour_compounds(mode: &Mode, heads: &[Vec<usize>], result: &Lowered) -> Vec<String> {
    let mut expected: BTreeMap<Option<u16>, Vec<u32>> = BTreeMap::new();
    for (i, c) in mode.channels.iter().enumerate() {
        if c.byte == Byte::Coarse && colour(c).is_some() {
            let head = match heads[i].as_slice() {
                &[head] => u16::try_from(head).ok(),
                _ => None,
            };
            expected
                .entry(head)
                .or_default()
                .push(result.channels[i].at);
        }
    }
    let coarse = |field: &Field| match field {
        Field::Byte(at) => *at,
        Field::Word(pair) => pair.coarse,
    };
    let mut lowered: BTreeMap<Option<u16>, Vec<Vec<u32>>> = BTreeMap::new();
    for compound in &result.compounds {
        let fields: Vec<u32> = match &compound.shape {
            Shape::Rgb(f) | Shape::Cmy(f) => f.iter().map(coarse).collect(),
            Shape::Rgbw(f) | Shape::Rgba(f) => f.iter().map(coarse).collect(),
            Shape::Components(parts) if parts.iter().all(|(role, _)| colour_role(role)) => {
                parts.iter().map(|(_, field)| coarse(field)).collect()
            }
            Shape::Byte(_)
            | Shape::Word(_)
            | Shape::Xy { .. }
            | Shape::Slot { .. }
            | Shape::Components(_) => continue,
        };
        lowered.entry(compound.head).or_default().push(fields);
    }
    let mut errors = Vec::new();
    for head in expected
        .keys()
        .chain(lowered.keys())
        .collect::<std::collections::BTreeSet<_>>()
    {
        let mut want = expected.get(head).cloned().unwrap_or_default();
        want.sort_unstable();
        let want: Vec<Vec<u32>> = if (2..=8).contains(&want.len()) {
            vec![want]
        } else {
            vec![]
        };
        let mut got = lowered.get(head).cloned().unwrap_or_default();
        got.iter_mut().for_each(|fields| fields.sort_unstable());
        if got != want {
            errors.push(format!(
                "head {head:?}: colour compounds {got:?}, expected {want:?}"
            ));
        }
    }
    errors
}

fn colour_role(role: &Function) -> bool {
    !matches!(
        role,
        Function::Hue | Function::Saturation | Function::Lightness | Function::Value
    )
}

/// The patch gives one body and one light for a fixture in `mode`, with 3 bytes for each
/// head of the body and one aim for each head, or one for all pixels of a panel, when all
/// channels are 0 and when all are 255. A mode refused for a
/// colour it cannot show (`mover_properties_to_bytes`) cannot be patched and has no light.
fn check_light(mode: &Mode) -> Vec<String> {
    if let Err(Unfit::Refused(Refusal::Unsupported {
        property: Property::Colour,
        ..
    })) = light_paths(mode)
    {
        return Vec::new();
    }
    let patch = common::alone(mode.clone());
    let bodies = patch.bodies();
    let [body] = bodies.as_slice() else {
        return vec![format!("{} bodies", bodies.len())];
    };
    let aims = if body.form == Form::Panel {
        1
    } else {
        usize::from(body.heads)
    };
    [0, u8::MAX]
        .into_iter()
        .filter_map(|byte| {
            let levels = Levels([byte; 512]);
            let lights = patch.lights(|_| Some(&levels));
            let right = matches!(lights.as_slice(), [light] if light.fixture == body.fixture
                && light.rgb.len() == 3 * usize::from(body.heads)
                && light.heads.len() == aims);
            (!right).then(|| format!("all channels at {byte}: {body:?} has {lights:?}"))
        })
        .collect()
}

#[test]
fn every_mode_obeys_the_channel_rules() -> io::Result<()> {
    let mut paths = Vec::new();
    for folder in common::folders() {
        qxf_files(&folder, &mut paths)?;
    }
    let pinned_root = env::var_os("QLCPLUS_FIXTURES").map(PathBuf::from);
    let mut pinned_files = 0;
    if let Some(root) = &pinned_root {
        let mut pinned = Vec::new();
        for maker in fs::read_dir(root)? {
            let maker = maker?;
            if maker.file_type()?.is_dir() {
                qxf_files(&maker.path(), &mut pinned)?;
            }
        }
        assert!(
            pinned.len() >= PINNED,
            "{} QXF files under {root:?}/*/, the pinned library has {PINNED}",
            pinned.len()
        );
        pinned_files = pinned.len();
        paths.extend(pinned);
    }

    paths.sort();
    let mut errors = Vec::new();
    let (mut candidates, mut candidate_modes, mut dimmers, mut dimmer_modes) = (0, 0, 0, 0);
    for path in paths {
        let file = path.display().to_string();
        let fixture = match parse(&file, &fs::read(&path)?) {
            Ok(fixture) => fixture,
            Err(error) => {
                errors.push(error.to_string());
                continue;
            }
        };
        for mode in &fixture.modes {
            if pinned_root
                .as_ref()
                .is_some_and(|root| path.starts_with(root))
                && fixture.kind != Kind::Dimmer
            {
                let (mut found, mut proven) = (0, 0);
                for c in &mode.channels {
                    let name = c.name.to_ascii_lowercase();
                    if c.byte == Byte::Coarse
                        && stem(c).is_none()
                        && c.declared.colour.is_none()
                        && group(c) == Some("Intensity")
                        && ["dimmer", "master", "intensity", "brightness"]
                            .iter()
                            .any(|w| name.contains(w))
                    {
                        found += 1;
                        if c.role() == Function::Dimmer {
                            proven += 1;
                        }
                    }
                }
                candidates += found;
                dimmers += proven;
                candidate_modes += usize::from(found > 0);
                dimmer_modes += usize::from(proven > 0);
            }
            let space = u32::try_from(mode.channels.len()).unwrap();
            let problems = match std::panic::catch_unwind(|| lower(mode, 0, space)) {
                Ok(Ok(result)) => check_mode(&file, mode, &fixture.kind, &result),
                Ok(Err(error)) => vec![format!("lower refused a mode that fits: {error:?}")],
                Err(_) => vec!["lower panicked".into()],
            };
            let lit = std::panic::catch_unwind(|| check_light(mode))
                .unwrap_or_else(|_| vec!["its body or its light panicked".into()]);
            errors.extend(
                problems
                    .into_iter()
                    .chain(lit)
                    .map(|why| format!("{file} / {} / {why}", mode.name)),
            );
        }
    }
    assert!(
        errors.is_empty(),
        "{} problems:\n{}",
        errors.len(),
        errors.join("\n")
    );
    if pinned_files == PINNED {
        assert_eq!(
            (candidates, candidate_modes, dimmers, dimmer_modes),
            (352, 249, 182, 114)
        );
    }
    Ok(())
}

#[test]
fn every_charted_fine_joins_as_its_chart_says() {
    let mut wrong = Vec::new();
    for &(file, name, fines) in CHARTS {
        let mode = common::mode(file, name);
        let lowered = lower(&mode, 0, u32::try_from(mode.channels.len()).unwrap()).unwrap();
        for &(fine, says) in fines {
            let joined = lowered
                .pairs
                .iter()
                .find(|p| p.fine as usize == fine)
                .map(|p| p.coarse as usize);
            let expected = match says {
                Joins(coarse) => Some(coarse),
                Apart(_) => None,
            };
            if joined != expected {
                wrong.push(format!(
                    "{file} / {name} / {fine} {}: joined {joined:?}, chart says {says:?}",
                    mode.channels[fine].name
                ));
            }
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

fn inline(xml: &str) -> (Kind, Mode) {
    let mut fixture = parse("inline.qxf", xml.as_bytes()).unwrap();
    (fixture.kind, fixture.modes.remove(0))
}

#[test]
fn a_fog_pump_never_follows_master_or_blackout() {
    // (type, the pump in a head of its own, follows of pump, LED dimmer, red, green, blue)
    let cases = [
        ("Smoke", true, [0, 3, 0, 0, 0]),
        ("Hazer", true, [0, 3, 0, 0, 0]),
        ("Smoke", false, [0, 3, 0, 0, 0]),
        ("Hazer", false, [0, 3, 0, 0, 0]),
    ];
    let mut wrong = Vec::new();
    for (kind, own_head, expected) in cases {
        let pump_head = if own_head {
            "<Head><Channel>0</Channel></Head>"
        } else {
            ""
        };
        let (kind_read, mode) = inline(&format!(
            r#"<FixtureDefinition><Manufacturer>Test</Manufacturer><Model>Fog and LED</Model><Type>{kind}</Type>
            <Channel Name="Pump" Preset="IntensityMasterDimmer"/>
            <Channel Name="LED dimmer" Preset="IntensityDimmer"/>
            <Channel Name="Red" Preset="IntensityRed"/>
            <Channel Name="Green" Preset="IntensityGreen"/>
            <Channel Name="Blue" Preset="IntensityBlue"/>
            <Mode Name="Both">
                <Channel Number="0">Pump</Channel><Channel Number="1">LED dimmer</Channel>
                <Channel Number="2">Red</Channel><Channel Number="3">Green</Channel>
                <Channel Number="4">Blue</Channel>
                {pump_head}
                <Head><Channel>1</Channel><Channel>2</Channel><Channel>3</Channel><Channel>4</Channel></Head>
            </Mode></FixtureDefinition>"#
        ));
        let lowered = lower(&mode, 0, 5).unwrap();
        let follows: Vec<_> = lowered.channels.iter().map(|c| c.follows.bits()).collect();
        let oracle = check_mode("inline.qxf", &mode, &kind_read, &lowered);
        if follows != expected || !oracle.is_empty() {
            wrong.push(format!(
                "{kind}, own head {own_head}: follows {follows:?}, expected {expected:?}; oracle {oracle:?}"
            ));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn a_fine_in_no_head_joins_a_coarse_in_no_head() {
    let (kind, mode) = inline(
        r#"<FixtureDefinition><Manufacturer>Test</Manufacturer><Model>Shared red</Model><Type>Other</Type>
        <Channel Name="Shared red" Preset="IntensityRed"/>
        <Channel Name="Head dimmer" Preset="IntensityDimmer"/>
        <Channel Name="Head red" Preset="IntensityRed"/>
        <Channel Name="Shared red fine" Preset="IntensityRedFine"/>
        <Mode Name="Both">
            <Channel Number="0">Shared red</Channel><Channel Number="1">Head dimmer</Channel>
            <Channel Number="2">Head red</Channel><Channel Number="3">Shared red fine</Channel>
            <Head><Channel>1</Channel><Channel>2</Channel></Head>
        </Mode></FixtureDefinition>"#,
    );
    let lowered = lower(&mode, 0, 4).unwrap();
    let pairs: Vec<_> = lowered.pairs.iter().map(|p| (p.coarse, p.fine)).collect();
    let follows: Vec<_> = lowered.channels.iter().map(|c| c.follows.bits()).collect();
    assert_eq!(
        (
            pairs,
            follows,
            check_mode("inline.qxf", &mode, &kind, &lowered)
        ),
        (vec![(0, 3)], vec![3, 3, 0, 3], Vec::<String>::new())
    );
}

#[test]
fn the_oracle_refuses_a_changed_pair() {
    // (file, mode, pairs taken out, pairs put in)
    type Case<'a> = (&'a str, &'a str, &'a [(u32, u32)], &'a [(u32, u32)]);
    let clay = "Clay-Paky-Alpha-Spot-575-HPE.qxf";
    let cases: &[Case] = &[
        (clay, "Option 16b", &[], &[(10, 26)]),
        (clay, "Option 16b", &[], &[(10, 27), (12, 26)]),
        (
            clay,
            "Option 16b",
            &[(20, 24), (21, 25)],
            &[(20, 25), (21, 24)],
        ),
        (clay, "Option 16b", &[(20, 24)], &[]),
        (
            "Robe-ColorSpot-575-AT.qxf",
            "1 - 27-Channel",
            &[],
            &[(24, 20)],
        ),
        ("Contest-Evora-Beam-15R.qxf", "Extended", &[], &[(12, 14)]),
        ("ADB-Warp-M.qxf", "34 Channel", &[], &[(12, 13)]),
        ("Ayrton-Domino-LT.qxf", "Extended", &[], &[(38, 34)]),
    ];
    let mut wrong = Vec::new();
    for &(file, name, out, put) in cases {
        let fixture = common::fixture(file);
        let mode = common::mode(file, name);
        let mut lowered = lower(&mode, 0, u32::try_from(mode.channels.len()).unwrap()).unwrap();
        let before = check_mode(file, &mode, &fixture.kind, &lowered);
        lowered.pairs.retain(|p| !out.contains(&(p.coarse, p.fine)));
        lowered.pairs.extend(
            put.iter()
                .map(|&(coarse, fine)| engine_core::Pair { coarse, fine }),
        );
        let after = check_mode(file, &mode, &fixture.kind, &lowered);
        if !before.is_empty() || after.is_empty() {
            wrong.push(format!(
                "{file} / {name} -{out:?} +{put:?}: before {before:?}, after {after:?}"
            ));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn a_fog_pump_with_steps_never_follows_whatever_the_heads() {
    let led_head = "<Head><Channel>1</Channel><Channel>2</Channel></Head>";
    let shared = "<Head><Channel>0</Channel><Channel>1</Channel><Channel>2</Channel></Head>";
    let pump_head = "<Head><Channel>0</Channel></Head>";
    let layouts = [
        ("headless", String::new()),
        ("pump in the LED head", shared.to_string()),
        ("pump in no head", led_head.to_string()),
        (
            "pump in a head of its own",
            format!("{led_head}{pump_head}"),
        ),
    ];
    let mut wrong = Vec::new();
    for kind in ["Smoke", "Hazer"] {
        for (layout, heads) in &layouts {
            let (kind_read, mode) = inline(&format!(
                r#"<FixtureDefinition><Manufacturer>Test</Manufacturer><Model>Fog with LEDs</Model><Type>{kind}</Type>
                <Channel Name="Fog pump" Preset="IntensityMasterDimmer">
                    <Capability Min="0" Max="9">No fog output</Capability>
                    <Capability Min="10" Max="255">Fog output</Capability>
                </Channel>
                <Channel Name="LED dimmer" Preset="IntensityDimmer"/>
                <Channel Name="Red" Preset="IntensityRed"/>
                <Mode Name="3 channels">
                    <Channel Number="0">Fog pump</Channel><Channel Number="1">LED dimmer</Channel>
                    <Channel Number="2">Red</Channel>{heads}
                </Mode></FixtureDefinition>"#
            ));
            let lowered = lower(&mode, 0, 3).unwrap();
            let follows: Vec<_> = lowered.channels.iter().map(|c| c.follows.bits()).collect();
            let oracle = check_mode("inline.qxf", &mode, &kind_read, &lowered);
            if follows != [0, 3, 0] || !oracle.is_empty() {
                wrong.push(format!(
                    "{kind}, {layout}: follows {follows:?}, expected [0, 3, 0]; oracle {oracle:?}"
                ));
            }
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn a_fine_never_joins_a_coarse_of_another_preset() {
    // (coarse, its preset, fine, its preset)
    let cases = [
        ("Zoom", "BeamZoomSmallBig", "Focus fine", "BeamFocusFine"),
        ("Focus", "BeamFocusNearFar", "Zoom fine", "BeamZoomFine"),
        ("Pan", "PositionPan", "Tilt fine", "PositionTiltFine"),
    ];
    let mut wrong = Vec::new();
    for (coarse, high, fine, low) in cases {
        let (kind, mode) = inline(&format!(
            r#"<FixtureDefinition><Manufacturer>Test</Manufacturer><Model>Two</Model><Type>Moving Head</Type>
            <Channel Name="{coarse}" Preset="{high}"/>
            <Channel Name="{fine}" Preset="{low}"/>
            <Mode Name="Both"><Channel Number="0">{coarse}</Channel><Channel Number="1">{fine}</Channel></Mode>
            </FixtureDefinition>"#
        ));
        let lowered = lower(&mode, 0, 2).unwrap();
        let oracle = check_mode("inline.qxf", &mode, &kind, &lowered);
        if !lowered.pairs.is_empty() || !oracle.is_empty() {
            wrong.push(format!(
                "{fine} joined {coarse}: pairs {:?}; oracle {oracle:?}",
                lowered.pairs
            ));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn acts_on_decides_before_any_other_evidence() {
    // (ActsOn of fine 1, ActsOn of fine 2, the pairs as (coarse, fine))
    type Case<'a> = (&'a str, &'a str, &'a [(u32, u32)]);
    // An ActsOn past the mode refuses the mode: fixture-library's `modes` test.
    let cases: [Case; 3] = [
        ("", "", &[(0, 1)]),
        // fine 2 names the dimmer, so the fine right after it stays apart
        ("", r#" ActsOn="0""#, &[(0, 2)]),
        // a fine that names a channel it may not take stays apart, even with a coarse at hand
        (r#" ActsOn="2""#, "", &[]),
    ];
    let mut wrong = Vec::new();
    for (first, second, expected) in cases {
        let (kind, mode) = inline(&format!(
            r#"<FixtureDefinition><Manufacturer>Test</Manufacturer><Model>Acts on</Model><Type>Moving Head</Type>
            <Channel Name="Dimmer" Preset="IntensityDimmer"/>
            <Channel Name="Dimmer fine" Preset="IntensityDimmerFine"/>
            <Channel Name="Other fine"><Group Byte="1">Intensity</Group></Channel>
            <Mode Name="Three">
                <Channel Number="0">Dimmer</Channel><Channel Number="1"{first}>Dimmer fine</Channel>
                <Channel Number="2"{second}>Other fine</Channel>
            </Mode></FixtureDefinition>"#
        ));
        let lowered = lower(&mode, 0, 3).unwrap();
        let pairs: Vec<_> = lowered.pairs.iter().map(|p| (p.coarse, p.fine)).collect();
        let oracle = check_mode("inline.qxf", &mode, &kind, &lowered);
        if pairs != expected || !oracle.is_empty() {
            wrong.push(format!(
                "ActsOn {first:?} {second:?}: pairs {pairs:?}, expected {expected:?}; oracle {oracle:?}"
            ));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn a_coarse_after_its_fine_only_when_it_is_the_only_one() {
    // (channels as (name, preset), the pairs as (coarse, fine))
    type Case<'a> = (&'a [(&'a str, &'a str)], &'a [(u32, u32)]);
    let cases: [Case; 4] = [
        (
            &[
                ("Dimmer fine", "IntensityDimmerFine"),
                ("Dimmer", "IntensityDimmer"),
            ],
            &[(1, 0)],
        ),
        (
            &[
                ("Pan fine", "PositionPanFine"),
                ("Pan", "PositionPan"),
                ("Pan 2", "PositionPan"),
            ],
            &[],
        ),
        (
            &[
                ("Zoom fine", "BeamZoomFine"),
                ("Zoom", "BeamZoomSmallBig"),
                ("Zoom fine 2", "BeamZoomFine"),
                ("Zoom 2", "BeamZoomSmallBig"),
            ],
            &[(1, 2)],
        ),
        (
            &[
                ("Pan", "PositionPan"),
                ("Pan fine", "PositionPanFine"),
                ("Pan 2", "PositionPan"),
            ],
            &[(0, 1)],
        ),
    ];
    let mut wrong = Vec::new();
    for (channels, expected) in cases {
        let defined: String = channels
            .iter()
            .map(|(name, preset)| format!(r#"<Channel Name="{name}" Preset="{preset}"/>"#))
            .collect();
        let numbered: String = channels
            .iter()
            .enumerate()
            .map(|(i, (name, _))| format!(r#"<Channel Number="{i}">{name}</Channel>"#))
            .collect();
        let (kind, mode) = inline(&format!(
            r#"<FixtureDefinition><Manufacturer>Test</Manufacturer><Model>After</Model><Type>Moving Head</Type>
            {defined}<Mode Name="All">{numbered}</Mode></FixtureDefinition>"#
        ));
        let lowered = lower(&mode, 0, u32::try_from(channels.len()).unwrap()).unwrap();
        let pairs: Vec<_> = lowered.pairs.iter().map(|p| (p.coarse, p.fine)).collect();
        let oracle = check_mode("inline.qxf", &mode, &kind, &lowered);
        if pairs != expected || !oracle.is_empty() {
            wrong.push(format!(
                "{channels:?}: pairs {pairs:?}, expected {expected:?}; oracle {oracle:?}"
            ));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn a_unique_preset_chooses_before_a_fine_that_only_sits_next_to_a_coarse() {
    // (name, its preset, the fine's preset, group of the group-only fine, its name)
    let cases = [
        ("Pan", "PositionPan", "PositionPanFine", "Pan", "Pan trim"),
        ("Focus", "BeamFocus", "BeamFocusFine", "Beam", "Iris fine"),
    ];
    let mut wrong = Vec::new();
    for (name, preset, fine_preset, group, adjacent) in cases {
        let (kind, mode) = inline(&format!(
            r#"<FixtureDefinition><Manufacturer>Test</Manufacturer><Model>Preset first</Model><Type>Moving Head</Type>
            <Channel Name="{name}" Preset="{preset}"/>
            <Channel Name="{adjacent}"><Group Byte="1">{group}</Group></Channel>
            <Channel Name="{name} fine" Preset="{fine_preset}"/>
            <Mode Name="Three">
                <Channel Number="0">{name}</Channel><Channel Number="1">{adjacent}</Channel>
                <Channel Number="2">{name} fine</Channel>
            </Mode></FixtureDefinition>"#
        ));
        let lowered = lower(&mode, 0, 3).unwrap();
        let pairs: Vec<_> = lowered.pairs.iter().map(|p| (p.coarse, p.fine)).collect();
        let oracle = check_mode("inline.qxf", &mode, &kind, &lowered);
        if pairs != [(0, 2)] || !oracle.is_empty() {
            wrong.push(format!(
                "{name}: pairs {pairs:?}, expected [(0, 2)]; oracle {oracle:?}"
            ));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn a_fog_pump_declared_a_dimmer_fine_never_joins_and_never_follows() {
    let shared = "<Head><Channel>0</Channel><Channel>1</Channel><Channel>2</Channel></Head>";
    let layouts = [("headless", ""), ("one shared head", shared)];
    let mut wrong = Vec::new();
    for kind in ["Smoke", "Hazer"] {
        for (layout, heads) in layouts {
            let (kind_read, mode) = inline(&format!(
                r#"<FixtureDefinition><Manufacturer>Test</Manufacturer><Model>Fog with an LED dimmer</Model><Type>{kind}</Type>
                <Channel Name="LED dimmer" Preset="IntensityDimmer"/>
                <Channel Name="Fog pump" Preset="IntensityDimmerFine">
                    <Capability Min="0" Max="9">No fog output</Capability>
                    <Capability Min="10" Max="255">Fog output</Capability>
                </Channel>
                <Channel Name="Red" Preset="IntensityRed"/>
                <Mode Name="3 channels">
                    <Channel Number="0">LED dimmer</Channel><Channel Number="1">Fog pump</Channel>
                    <Channel Number="2">Red</Channel>{heads}
                </Mode></FixtureDefinition>"#
            ));
            let lowered = lower(&mode, 0, 3).unwrap();
            let follows: Vec<_> = lowered.channels.iter().map(|c| c.follows.bits()).collect();
            let oracle = check_mode("inline.qxf", &mode, &kind_read, &lowered);
            if follows != [3, 0, 0] || !lowered.pairs.is_empty() || !oracle.is_empty() {
                wrong.push(format!(
                    "{kind}, {layout}: follows {follows:?}, expected [3, 0, 0]; pairs {:?}, expected []; oracle {oracle:?}",
                    lowered.pairs
                ));
            }
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn a_fog_switch_declared_a_shutter_follows_the_definition() {
    // Stairville SF-1500, mode Normal, DMX 1 (the pinned definition, first channel only).
    // The maker's switch turns fog output on and off; QLC+ declares it a shutter that
    // closes at 0 to 13. Definition error, follows the definition: it follows Blackout.
    let (kind, mode) = inline(
        r#"<FixtureDefinition><Manufacturer>Stairville</Manufacturer><Model>SF-1500</Model><Type>Smoke</Type>
        <Channel Name="On-Off">
            <Group Byte="0">Shutter</Group>
            <Capability Min="0" Max="13" Preset="ShutterClose">Off</Capability>
            <Capability Min="14" Max="127">Continuos CH2</Capability>
            <Capability Min="128" Max="231">Timer-Controlled CH2,3,4</Capability>
            <Capability Min="232" Max="255">Continuos to MAX</Capability>
        </Channel>
        <Mode Name="Normal"><Channel Number="0">On-Off</Channel></Mode>
        </FixtureDefinition>"#,
    );
    let lowered = lower(&mode, 0, 1).unwrap();
    assert_eq!(lowered.channels[0].follows, Follows::BLACKOUT);
    assert_eq!(
        check_mode("inline.qxf", &mode, &kind, &lowered),
        Vec::<String>::new()
    );
}

/// Each light path of `mode` at address 1: how many channels take an intensity on it, and
/// whether one of its channels rests dark; and whether a dimmer in no cell takes one. A path is a cell and each emitter it shows: its
/// own, else the emitters in no cell (Cameo HydraBeam 4000: one RGBW for four dimmed
/// cells), else its dimmer (a strobe cell). The emitters in no cell are a path of their own
/// too when a cell has an emitter of its own. On a path count the emitter's writer when it
/// scales by intensity, each dimmer writer the cell names, and the dimmer writer in no cell.
/// Read from the writers, the rests and the file's cells only, never from the carry.
fn light_paths(mode: &Mode) -> Result<(Vec<(usize, bool)>, bool), Unfit> {
    let rigged = compile(
        mode,
        common::at(1),
        common::light(0),
        Universes::ONE,
        common::lights(),
    )?;
    let in_cell = |index: usize, cell: &Vec<u16>| cell.contains(&u16::try_from(index).unwrap());
    let in_none = |index: usize| !mode.pixels.iter().any(|cell| in_cell(index, cell));
    let dark = |index: usize| {
        rigged
            .configured
            .iter()
            .any(|c| c.at as usize == index && c.rest == c.dark)
    };
    let takes: Vec<(usize, Take)> = rigged
        .writers
        .iter()
        .filter_map(|writer| match *writer {
            Writer::Takes {
                take,
                at: Place::Byte(at) | Place::Pair { coarse: at, .. },
                ..
            } => Some((usize::from(common::address(at)) - 1, take)),
            Writer::Fixed { .. }
            | Writer::Picks { .. }
            | Writer::ColourSlot { .. }
            | Writer::GoboSlot { .. } => None,
        })
        .collect();
    // a white, an amber or a UV that is the intensity is the light, and no dimmer of another one
    let is_emitter = |index: usize| colour(&mode.channels[index]).is_some();
    let dimmers: Vec<usize> = takes
        .iter()
        .filter(|&&(index, take)| take.of == Part::Intensity && !is_emitter(index))
        .map(|&(index, _)| index)
        .collect();
    let shared = usize::from(dimmers.iter().any(|&index| in_none(index)));
    // every dimmer in no cell, with a writer or not: one at rest dark darkens each path
    let shared_dark = (0..mode.channels.len()).any(|index| {
        let c = &mode.channels[index];
        in_none(index) && c.byte == Byte::Coarse && c.role() == Function::Dimmer && dark(index)
    });
    let emitters: Vec<(usize, bool)> = takes
        .iter()
        .filter(|&&(index, take)| {
            matches!(take.of, Part::Red | Part::Green | Part::Blue | Part::Shared)
                || (take.of == Part::Intensity && is_emitter(index))
        })
        .map(|&(index, take)| {
            let scales = take.scale == Scale::ByIntensity || take.of == Part::Intensity;
            (index, scales)
        })
        .collect();
    let loose: Vec<(usize, bool)> = emitters
        .iter()
        .copied()
        .filter(|&(index, _)| in_none(index))
        .collect();
    let cells_emit = emitters
        .iter()
        .any(|&(index, _)| mode.pixels.iter().any(|cell| in_cell(index, cell)));
    let mut paths: Vec<(usize, bool)> = if cells_emit {
        loose
            .iter()
            .map(|&(index, scales)| (shared + usize::from(scales), shared_dark || dark(index)))
            .collect()
    } else {
        vec![]
    };
    for cell in &mode.pixels {
        let own: Vec<(usize, bool)> = emitters
            .iter()
            .copied()
            .filter(|&(index, _)| in_cell(index, cell))
            .collect();
        let named: Vec<usize> = dimmers
            .iter()
            .copied()
            .filter(|&index| in_cell(index, cell))
            .collect();
        let named_dark = cell.iter().any(|&index| {
            let c = &mode.channels[usize::from(index)];
            c.byte == Byte::Coarse && c.role() == Function::Dimmer && dark(usize::from(index))
        });
        let shows = match (own.is_empty(), loose.is_empty(), named.len()) {
            (false, _, _) => own,
            (true, false, _) => loose.clone(),
            (true, true, 0) => vec![],
            // its dimmer is its light (a strobe cell)
            (true, true, _) => vec![(named[0], false)],
        };
        paths.extend(shows.iter().map(|&(index, scales)| {
            (
                named.len() + shared + usize::from(scales),
                shared_dark || named_dark || dark(index),
            )
        }));
    }
    Ok((paths, shared == 1))
}

/// The modes of the shelf with a shared dimmer beside cell dimmers that keep its take, so
/// a light path has two dimmings: a channel in no cell may shine on its own, and the file
/// does not say (#395 part 3, `rests_open` in `rig`). #483 takes them.
const KEEP_TODAY: &[&str] = &[
    "Blizzard-Lighting-Stimul-Eye.qxf / 19 Channel Mode",
    "Briteq-BT-ORBIT.qxf / 27 Channel",
    "Briteq-Tornado-7.qxf / Extended",
    "Chauvet-Legend-412Z.qxf / 31-channel",
    "Chauvet-Legend-412Z.qxf / 34-channel",
    "Chauvet-Rogue-R1-FX-B.qxf / Tour 2",
    "Clay-Paky-Tambora-Linear-100.qxf / Advanced",
    "GLP-Impression-X4-Bar-10.qxf / Normal",
    "GLP-Impression-X4-Bar-10.qxf / High-Resolution (Extended)",
    "Martin-MAC-Aura_XIP.qxf / Extended",
    "Pro-Lights-Sunblast-3000-FC.qxf / Advanced - Advanced 3 Function With L2 Fx",
    "Pro-Lights-Sunblast-3000-FC.qxf / Advanced - Advanced 4 - Basic Function - Artnet DMX",
    "Pro-Lights-Sunblast-3000-FC.qxf / Advanced - Advanced 4 - Basic Function - Artnet+DMX (Dmx)",
    "Pro-Lights-Sunblast-3000-FC.qxf / Advanced - Advanced 4 - Function with L2 FX - Artnet DMX",
    "Pro-Lights-Sunblast-3000-FC.qxf / Advanced - Advanced 4 - Function with L2 FX - Artnet+DMX (Dmx)",
    "Pro-Lights-Sunblast-3000-FC.qxf / Expert - K Advanced 4 - Artnet/KlingNet + DMX (Dmx)",
    "Robe-Robin-Tetra-1.qxf / 1-Wash",
    "Robe-Robin-Tetra-1.qxf / 2-Pattern",
    "Robe-Spiider.qxf / (1) 3-zones [RGBW]",
    "Robe-Spiider.qxf / (1) 3-zones [CMY]",
    "Robe-Spiider.qxf / (2) Basic [RGBW]",
    "Robe-Spiider.qxf / (2) Basic [CMY]",
    "Robe-Spiider.qxf / (3) Advanced [RGBW]",
    "Robe-Spiider.qxf / (3) Advanced [CMY]",
    "Robe-Spiider.qxf / (4) Full RGBW [RGBW]",
    "Robe-Spiider.qxf / (4) Full RGBW [CMY]",
    "Varytec-Colors-NerveStrobe-HP.qxf / 16 Channel",
];

/// The modes of the shelf with more than one dimming on a light path from their cells, not
/// from a dimmer in no cell: a cell names two dimmers, or several cells name one dimmer
/// beside cell dimmers. The file does not say which dims what (#483).
const FROM_CELLS: &[&str] = &[
    "American-DJ-Event-Bar-LED.qxf / 14 Channel Mode",
    "Eurolite-LED-PIX-16-QCL-Bar.qxf / 21-1 Channel",
    "Eurolite-LED-PIX-16-QCL-Bar.qxf / 21-2 Channel",
    "Mac-Mah-Moving-FX-Bar.qxf / 26 Channel",
    "Mac-Mah-Moving-FX-Bar.qxf / 46 Channel",
];

/// The modes of the shelf with a light path that is not dark at rest, as on main before
/// #395 part 3: the file gives an emitter or a dimmer a default above dark.
const LIT_AT_REST: &[&str] = &[];

/// The modes of the shelf with cells that the rig refuses and that the test judges.
const REFUSED: &[&str] = &[];

/// One dimming for each light path (#395): in every mode of the shelf with cells, each
/// emitter has exactly one channel that takes an intensity. A shared dimmer beside cells
/// without one is that channel (part 2); beside cell dimmers it rests open (part 3), except
/// in [`KEEP_TODAY`] and [`FROM_CELLS`]. At rest each path of every mode has a channel that rests dark (W14),
/// except in [`LIT_AT_REST`].
/// Not judged: the modes with two dimmers in no cell (the file does not say which cells each
/// dims). The modes the rig refuses are in [`REFUSED`].
#[test]
fn every_light_path_of_the_shelf_is_dimmed_once() {
    let shelf = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/qlcplus");
    let mut paths = Vec::new();
    for maker in fs::read_dir(&shelf).unwrap() {
        let maker = maker.unwrap().path();
        if maker.is_dir() {
            qxf_files(&maker, &mut paths).unwrap();
        }
    }
    paths.sort();
    let mut read = 0;
    let (mut beside_cells, mut from_cells, mut lit) = (Vec::new(), Vec::new(), Vec::new());
    let mut refused = Vec::new();
    for path in &paths {
        let Ok(fixture) = parse(&path.display().to_string(), &fs::read(path).unwrap()) else {
            continue;
        };
        read += 1;
        for mode in fixture.modes.iter().filter(|m| !m.pixels.is_empty()) {
            let name = format!("{} / {}", path.file_name().unwrap().display(), mode.name);
            let dimmer = |c: &Channel| c.byte == Byte::Coarse && c.role() == Function::Dimmer;
            let in_cells = |index: usize| {
                let index = u16::try_from(index).unwrap();
                mode.pixels.iter().filter(|p| p.contains(&index)).count()
            };
            let dimmers: Vec<usize> = (0..mode.channels.len())
                .filter(|&i| dimmer(&mode.channels[i]))
                .map(in_cells)
                .collect();
            let cell_dimmer = dimmers.contains(&1);
            let judged = dimmers.iter().filter(|&&cells| cells == 0).count() < 2;
            let Ok((light, shared_takes)) = light_paths(mode) else {
                if judged {
                    refused.push(name);
                }
                continue;
            };
            if light.iter().any(|&(_, dark)| !dark) {
                lit.push(name.clone());
            }
            if !judged || light.iter().all(|&(n, _)| n == 1) {
            } else if shared_takes && cell_dimmer {
                beside_cells.push(name);
            } else {
                from_cells.push(name);
            }
        }
    }
    assert_eq!(from_cells, FROM_CELLS);
    assert_eq!(lit, LIT_AT_REST);
    assert_eq!(beside_cells, KEEP_TODAY);
    assert_eq!(refused, REFUSED);
    assert_eq!(
        read,
        paths.len(),
        "files of the shelf that the library does not read"
    );
}

/// Every mode of the shelf with the name of its file and the type of its fixture.
fn shelf_modes() -> Vec<(String, Kind, Mode)> {
    let mut paths = Vec::new();
    for maker in
        fs::read_dir(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/qlcplus")).unwrap()
    {
        let maker = maker.unwrap().path();
        if maker.is_dir() {
            qxf_files(&maker, &mut paths).unwrap();
        }
    }
    paths.sort();
    paths
        .iter()
        .flat_map(|path| {
            let file = path.file_name().unwrap().display().to_string();
            let fixture = parse(&file, &fs::read(path).unwrap()).unwrap();
            let kind = fixture.kind;
            fixture
                .modes
                .into_iter()
                .map(move |mode| (format!("{file} / {}", mode.name), kind.clone(), mode))
        })
        .collect()
}

fn on_the_desk(mode: &Mode) -> Result<Rigged, Unfit> {
    compile(
        mode,
        common::at(1),
        LightNumber::new(0, Lights::MOST).unwrap(),
        Universes::new(8).unwrap(),
        Lights::MOST,
    )
}

/// The desk with one mode: it plays `value` on each light, holds the raw channels `raw`, and
/// has the Grand Master at `master`.
struct Desk<'a> {
    rigged: &'a Rigged,
    all: &'a mut Channels,
}

impl<'a> Desk<'a> {
    fn new(rigged: &'a Rigged, all: &'a mut Channels) -> Self {
        all.configure(&[], &rigged.configured);
        Self { rigged, all }
    }

    /// The bytes that go out on the channels of the mode, in channel order.
    fn sends(
        &mut self,
        value: Option<&Value>,
        raw: &[(usize, u8)],
        commands: &[EngineCommand],
    ) -> Vec<u8> {
        const NO_FADE: Fade = Fade {
            from: FadeStart::Below,
            to_below: false,
            fade_in: Progress {
                elapsed: Duration::ZERO,
                time: Duration::ZERO,
            },
            fade_out: None,
        };
        let mut held_raw = RawHolds::new(&Rows::new(0..8, 0), &Rows::default());
        let mut grabs = Grabs::new(0);
        let play = EngineCommand::Start {
            play: PlayId::new(0, 1).unwrap(),
            stack: 1,
            priority: PriorityLevel::Normal,
            when: When::Now,
            at_once: false,
            level: u8::MAX,
        };
        let held = raw.iter().map(|&(index, value)| EngineCommand::SetChannel {
            channel: numbers(index).check(Universes::new(8).unwrap()).unwrap(),
            value,
        });
        let state = [play]
            .into_iter()
            .chain(held)
            .chain(commands.iter().copied())
            .fold(
                State::new(Priority::RealTime).with_room(1, 0, 0, 0),
                |state, command| update(state, &mut held_raw, &mut grabs, command),
            );
        let followers = [engine_core::Followers {
            masters: Vec::new(),
            fields: self.rigged.followers.clone(),
        }];
        let patched = (
            self.rigged.configured.as_slice(),
            followers.as_slice(),
            [].as_slice(),
        );
        let mut scratch = Scratch {
            aside: Aside::new(8 * 512),
            ranks: Ranks::default(),
        };
        frame(
            &state,
            &grabs,
            &held_raw,
            patched,
            (&mut *self.all, &mut scratch),
            |out| {
                for fields in self.rigged.fields.iter().filter(|_| value.is_some()) {
                    for (field, word) in fields.offers(value.unwrap()) {
                        out.play(0, field, word, NO_FADE);
                    }
                }
            },
        );
        (0..self.rigged.configured.len())
            .map(|index| self.all.values(index / 512).unwrap().0[index % 512])
            .collect()
    }
}

impl Drop for Desk<'_> {
    fn drop(&mut self) {
        self.all.configure(&self.rigged.configured, &[]);
    }
}

fn numbers(index: usize) -> ChannelNumbers {
    ChannelNumbers {
        universe: u16::try_from(index / 512 + 1).unwrap(),
        address: u16::try_from(index % 512 + 1).unwrap(),
    }
}

const BLACKOUT: EngineCommand = EngineCommand::Blackout {
    hold: BlackoutHold {
        latched: true,
        holders: 0,
    },
};

fn master(level: u8) -> EngineCommand {
    EngineCommand::Master { level }
}

fn shows(intensity: u16, [red, green, blue]: [u16; 3]) -> Value {
    Value {
        intensity: Some(intensity),
        colour: Some(Rgb { red, green, blue }),
        ..Value::default()
    }
}

/// The words of a name or a label, in lower case.
fn words_of(text: &str) -> Vec<String> {
    text.to_ascii_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(String::from)
        .collect()
}

/// The channel is about a laser: any channel of a fixture of the type Laser, a name with a
/// laser, or a range with a laser. A gobo with the name Laser is a pattern.
fn of_a_laser(c: &Channel, kind: &Kind) -> bool {
    let names = |text: &str| words_of(text).iter().any(|w| w == "laser" || w == "lasers");
    *kind == Kind::Laser
        || names(&c.name)
        || (group(c) != Some("Gobo") && c.ranges.iter().any(|range| names(&range.label)))
}

/// The preset or the label of a range says that no light comes out of it.
fn is_dark(range: &fixture_library::Range) -> bool {
    const DARK: [&str; 3] = ["blackout", "close", "closed"];
    const LAMPS: [&str; 8] = [
        "lamp", "lamps", "led", "leds", "light", "lights", "laser", "lasers",
    ];
    let words = words_of(&range.label);
    let words: Vec<&str> = words.iter().map(String::as_str).collect();
    let off = words
        .iter()
        .zip(1..)
        .any(|(word, next)| match (word, &words[next..]) {
            (&"black", ["out", ..]) => true,
            (lamp, ["off", ..] | ["is" | "are", "off", ..]) => LAMPS.contains(lamp),
            _ => false,
        });
    // "Dark blue" is a colour
    range.does == Some(Does::Closed)
        || words == ["dark"]
        || (!words.contains(&"open") && (off || words.iter().any(|word| DARK.contains(word))))
}

/// Where a laser is dark: the start of the first range that says so, else 255 for a channel
/// that takes light away, else 0. Never the default of the file. "Lamp OFF" is a command to the
/// lamp of the fixture, and "Closed half circle" is a pattern: they say nothing of the laser.
fn dark_laser(c: &Channel) -> u8 {
    let takes_away = matches!(
        colour(c),
        Some(Function::Cyan | Function::Magenta | Function::Yellow)
    );
    named_dark(c).unwrap_or(if takes_away { 255 } else { 0 })
}

/// The start of the first range that says that the laser is dark.
fn named_dark(c: &Channel) -> Option<u8> {
    let of_the_lamp = |label: &str| words_of(label).iter().any(|word| word == "lamp");
    c.ranges
        .iter()
        .filter(|range| group(c) != Some("Gobo") && !of_the_lamp(&range.label))
        .find(|range| is_dark(range) || words_of(&range.label) == ["no", "beam"])
        .map(|range| range.min)
}

/// The value of the channel `c` that keeps the control of a laser away from its own programs. Such
/// a channel has the word mode or control in its name and runs an automatic or a sound program at 0. It
/// counts only when a channel of `lasers` names a dark value: else no value is known to be dark.
fn controlled(c: &Channel, lasers: &[&Channel]) -> Option<u8> {
    const PROGRAMS: [&str; 6] = ["auto", "automatic", "sound", "music", "audio", "program"];
    let runs = |range: &fixture_library::Range| {
        words_of(&range.label)
            .iter()
            .any(|word| PROGRAMS.contains(&word.as_str()))
    };
    let selects = words_of(&c.name)
        .iter()
        .any(|word| word == "mode" || word == "control")
        && named_dark(c).is_none()
        && c.ranges.first().is_some_and(runs);
    let known = lasers.iter().any(|laser| named_dark(laser).is_some());
    (selects && known)
        .then(|| c.ranges.iter().find(|range| !runs(range)))
        .flatten()
        .map(|range| range.min)
}

/// The modes with a channel that selects who has the control of a laser, with this channel and the
/// value that its file calls DMX, manual or static patterns. At 0 each one runs an automatic or a
/// sound program. The colour channel of the mode names the dark value.
const CONTROLLED: [(&str, usize, u8); 7] = [
    (
        "Kam-iLink-All-Colour-Models.qxf / Multi-colour - green, blue, cyan (GBC)",
        1,
        240,
    ),
    (
        "Kam-iLink-All-Colour-Models.qxf / Multi-colour - red, blue, purple (RBP)",
        1,
        240,
    ),
    (
        "Kam-iLink-All-Colour-Models.qxf / Multi-colour - red, green, yellow (RGY)",
        1,
        240,
    ),
    ("Laserworld-RS400G.qxf / Laserworld RS400G", 1, 192),
    ("Microh-Firefly-RGY-II.qxf / Generic", 1, 150),
    ("Stairville-DJ-Lase-150-RGY-MkII.qxf / DMX", 1, 240),
    ("beamZ-LS-3DRG.qxf / Mode 1", 1, 156),
];

/// A laser can hurt eyes. So only the operator turns it on, with a value of Channels: at rest,
/// with each colour and intensity, each channel of a laser is at its dark value. The Grand Master
/// at 50% leaves the value of the operator, the Grand Master at 0% and Blackout make it dark.
/// None of them gives the control to an automatic program ([`CONTROLLED`], REPAIR-COLOUR).
#[test]
fn only_the_operator_turns_a_laser_on() {
    let mut all = Channels::new(&Rows::new(0..8, 512), &Rows::default());
    let (mut modes, mut faults) = (0, Vec::new());
    let mut under_control = Vec::new();
    for (name, kind, mode) in shelf_modes() {
        let lasers: Vec<usize> = (0..mode.channels.len())
            .filter(|&index| of_a_laser(&mode.channels[index], &kind))
            .collect();
        if lasers.is_empty() {
            continue;
        }
        // a mode that the patch refuses sends nothing
        let Ok(rigged) = on_the_desk(&mode) else {
            continue;
        };
        modes += 1;
        let mut desk = Desk::new(&rigged, &mut all);
        let channels: Vec<&Channel> = lasers.iter().map(|&index| &mode.channels[index]).collect();
        let dark: Vec<(usize, u8)> = lasers
            .iter()
            .map(|&index| {
                let channel = &mode.channels[index];
                let control = controlled(channel, &channels);
                under_control.extend(control.map(|value| (name.clone(), index + 1, value)));
                (index, control.unwrap_or_else(|| dark_laser(channel)))
            })
            .collect();
        // a value of the operator that is not the dark one
        let on: Vec<(usize, u8)> = dark
            .iter()
            .map(|&(index, value)| {
                (
                    index,
                    if value < 128 {
                        value + 100
                    } else {
                        value - 100
                    },
                )
            })
            .collect();
        const FULL: u16 = u16::MAX;
        let colours = [
            [FULL; 3],
            [FULL, 0, 0],
            [0, FULL, 0],
            [0, 0, FULL],
            [0, 0, 0],
        ];
        let mut check = |case: &str, sent: &[u8], expected: &[(usize, u8)]| {
            for &(index, value) in expected {
                if sent[index] != value {
                    let channel = &mode.channels[index].name;
                    faults.push(format!(
                        "{name}: {channel} is {} and not {value}, {case}",
                        sent[index]
                    ));
                }
            }
        };
        check("at rest", &desk.sends(None, &[], &[]), &dark);
        check("in Blackout", &desk.sends(None, &[], &[BLACKOUT]), &dark);
        for colour in colours {
            for intensity in [FULL, 0] {
                let sent = desk.sends(Some(&shows(intensity, colour)), &[], &[]);
                check(
                    &format!("intensity {intensity}, colour {colour:?}"),
                    &sent,
                    &dark,
                );
            }
        }
        check("set in Channels", &desk.sends(None, &on, &[]), &on);
        let half = desk.sends(None, &on, &[master(128)]);
        check("set in Channels, Grand Master 50%", &half, &on);
        let none = desk.sends(None, &on, &[master(0)]);
        check("set in Channels, Grand Master 0%", &none, &dark);
        let blackout = desk.sends(None, &on, &[BLACKOUT]);
        check("set in Channels, Blackout", &blackout, &dark);
    }
    assert!(modes > 100, "{modes} modes with a laser");
    under_control.sort();
    assert_eq!(
        under_control,
        CONTROLLED.map(|(name, channel, value)| (name.to_string(), channel, value))
    );
    assert!(
        faults.is_empty(),
        "{} faults in {modes} modes:\n{}",
        faults.len(),
        faults.join("\n")
    );
}

/// What one value of a channel lets out, as the preset and the label of its range say.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Glow {
    Dark,
    Part,
    Full,
    /// A strobe, a pulse or a program: no steady light.
    Flash,
}

/// The percent at both ends of a range that dims: "0-100%", "100% -> 0%", "Dimmer 20%".
/// `None` when the label names no brightness.
fn band(c: &Channel, range: &fixture_library::Range) -> Option<(u32, u32)> {
    const DIMS: [&str; 5] = ["dimmer", "dimming", "intensity", "brightness", "output"];
    let words = words_of(&range.label);
    let dims = words.iter().any(|word| DIMS.contains(&word.as_str()));
    let alone =
        c.ranges.len() == 1 && matches!(stem(c), Some("IntensityDimmer" | "IntensityMasterDimmer"));
    if !dims && !alone && !range.label.contains('%') {
        return None;
    }
    let numbers: Vec<u32> = words
        .iter()
        .filter_map(|word| word.parse().ok())
        .filter(|&number| number <= 100)
        .collect();
    Some(match (numbers.as_slice(), &range.does) {
        // the end of a band from 0% is its full light, also "0-90%"
        ([.., 0 | 1, _], _) => (0, 100),
        ([.., _, 0 | 1], _) => (100, 0),
        ([.., first, last], _) if range.label.contains('%') => (*first, *last),
        ([only], _) if range.label.contains('%') => (*only, *only),
        (_, Some(Does::Runs(fixture_library::Direction::Down))) => (100, 0),
        _ => (0, 100),
    })
}

/// The number that a flash has as a step of the control Strobe: 1 Strobe, 2 Pulse, 3 Ramp up, 4 Ramp
/// down, and 5 to 8 the same at random.
fn flash_of(does: &Does) -> Option<u8> {
    let (step, pace) = if let Does::Strobe(pace) = does {
        (1, pace)
    } else if let Does::Pulse(pace) = does {
        (2, pace)
    } else if let Does::RampUp(pace) = does {
        (3, pace)
    } else if let Does::RampDown(pace) = does {
        (4, pace)
    } else {
        return None;
    };
    let random = matches!(pace, Pace::Random | Pace::RandomGoes(_));
    Some(if random { step + 4 } else { step })
}

fn glow(c: &Channel, value: u8) -> Glow {
    const FLASHES: [&str; 11] = [
        "pulse", "random", "ramp", "flash", "sound", "music", "auto", "program", "hz", "speed",
        "time",
    ];
    let at = |percent: u32| match percent {
        0 => Glow::Dark,
        100 => Glow::Full,
        _ => Glow::Part,
    };
    let Some(range) = c.ranges.iter().find(|r| (r.min..=r.max).contains(&value)) else {
        return if c.ranges.is_empty() {
            at(u32::from(value) * 100 / 255)
        } else {
            Glow::Full
        };
    };
    let words = words_of(&range.label);
    // "Strobe Dimmer" is the brightness of a layer, and no strobe
    let flashes = words != ["strobe", "dimmer"]
        && words
            .iter()
            .any(|word| word.starts_with("strob") || FLASHES.contains(&word.as_str()));
    let steady = words
        .iter()
        .any(|word| ["no", "off", "open", "without"].contains(&word.as_str()));
    // "No function" or "Off" below the 0% of a dimmer gives no light either
    let below_0 = || {
        let nothing = matches!(
            words.iter().map(String::as_str).collect::<Vec<_>>()[..],
            ["off" | "nothing" | "none"] | ["no", "function" | "effect"]
        );
        let dims = c
            .ranges
            .iter()
            .find(|r| r.min > range.max && band(c, r) == Some((0, 100)));
        nothing
            && group(c) == Some("Intensity")
            && dims.is_some_and(|r| glow(c, r.min) == Glow::Dark)
    };
    // "Dimmer 0-100%" with the preset ShutterOpen dims all the same
    let dims = || range.label.contains('%') && band(c, range).is_some_and(|(a, b)| a != b);
    if is_dark(range) || range.does == Some(Does::LampOff) || below_0() {
        Glow::Dark
    } else if (range.does == Some(Does::Open) && !dims()) || words == ["full", "intensity"] {
        Glow::Full
    } else if range.does.as_ref().and_then(flash_of).is_some() || (flashes && !steady) {
        Glow::Flash
    } else if let Some((first, last)) = band(c, range) {
        let (way, width) = (
            u32::from(value - range.min),
            u32::from(range.max - range.min).max(1),
        );
        at((first * (width - way.min(width)) + last * way) / width)
    } else {
        Glow::Full
    }
}

/// The channels of a mode that make its light, as its file says.
struct Lamp<'a> {
    mode: &'a Mode,
    kind: &'a Kind,
    /// A channel that can make the light dark and let it out: a dimmer, a shutter, or both on one
    /// channel. `true` when it dims. Beside a dimmer with a preset, only such a dimmer dims.
    gates: Vec<(usize, bool)>,
    /// A colour, white, amber or UV that adds light. None beside filters: there a white lamp
    /// gives the light, and an amber or an indigo is an extra lamp.
    emitters: Vec<usize>,
}

impl<'a> Lamp<'a> {
    fn of(mode: &'a Mode, kind: &'a Kind) -> Self {
        let coarse = || {
            let light = |c: &Channel| c.byte == Byte::Coarse && !of_a_laser(c, kind);
            let channels = mode.channels.iter().enumerate();
            channels.filter(move |(_, c)| light(c))
        };
        let gate = |(index, c): (usize, &Channel)| {
            let dimmer = matches!(stem(c), Some("IntensityDimmer" | "IntensityMasterDimmer"));
            let ranges = matches!(group(c), Some("Intensity" | "Shutter"))
                && stem(c).is_none()
                && !c.ranges.is_empty();
            // the time of a fade, a mode, or the command that lights the lamp
            let names = |word: &str| words_of(&c.name).iter().any(|w| w == word);
            let is_command =
                !dimmer && (names("time") || names("mode") || (names("lamp") && !names("dimmer")));
            if non_light_name(c) || is_command || colour(c).is_some() || !(dimmer || ranges) {
                return None;
            }
            let glows: Vec<Glow> = (0..=u8::MAX).map(|value| glow(c, value)).collect();
            (glows.contains(&Glow::Dark) && glows.contains(&Glow::Full))
                .then(|| (index, glows.contains(&Glow::Part)))
        };
        let has = |of: [Function; 3]| {
            of.map(|of| coarse().any(|(_, c)| colour(c) == Some(of.clone())))
                .iter()
                .filter(|&&has| has)
                .count()
        };
        let added = has([Function::Red, Function::Green, Function::Blue]);
        let taken = has([Function::Cyan, Function::Magenta, Function::Yellow]);
        // one or two of them beside red, green and blue are LEDs: the yellow of the Both Lighting
        // BO-TUBE192, the cyan of the ETC Lustr. All three are filters.
        let is_led = added == 3 && taken < 3;
        let takes_away = |c: &Channel| {
            let filter = matches!(
                colour(c),
                Some(Function::Cyan | Function::Magenta | Function::Yellow)
            );
            filter && !is_led
        };
        let filters = added == 0 && taken > 0;
        let adds = |c: &Channel| !filters && colour(c).is_some() && !takes_away(c);
        let mut gates: Vec<(usize, bool)> = coarse().filter_map(gate).collect();
        let is_dimmer = |index: usize| {
            matches!(
                stem(&mode.channels[index]),
                Some("IntensityDimmer" | "IntensityMasterDimmer")
            )
        };
        if gates.iter().any(|&(index, _)| is_dimmer(index)) {
            for (index, dims) in &mut gates {
                *dims = is_dimmer(*index);
            }
        }
        Self {
            mode,
            kind,
            gates,
            emitters: coarse().filter(|(_, c)| adds(c)).map(|(i, _)| i).collect(),
        }
    }

    /// The file has a way to make the light dark: an emitter, a dimmer or a shutter.
    fn can_go_dark(&self) -> bool {
        !self.gates.is_empty() || !self.emitters.is_empty()
    }

    /// The mode has a colour wheel or a gobo wheel. A mode with none, no dimmer, no shutter and
    /// no emitter has only programs, and no light of the desk.
    fn has_a_wheel(&self) -> bool {
        self.mode.channels.iter().any(|c| {
            !of_a_laser(c, self.kind)
                && match group(c) {
                    Some("Gobo") => c
                        .ranges
                        .iter()
                        .any(|r| matches!(r.does, Some(Does::Gobo { .. }))),
                    Some("Colour") => c
                        .ranges
                        .iter()
                        .any(|r| matches!(r.does, Some(Does::Color(_)))),
                    _ => false,
                }
        })
    }

    fn glows(&self, index: usize, sent: &[u8]) -> Glow {
        glow(&self.mode.channels[index], sent[index])
    }

    /// A shutter in cells with no emitter, beside cells that have one, is another lamp: the SMD
    /// LEDs of the Eurolite LED Bar-8, as the White Strobe of the Chauvet GigBAR 2. The desk
    /// leaves it dark.
    fn is_of_another_lamp(&self, index: usize) -> bool {
        let holds = |cell: &Vec<u16>, index: usize| cell.iter().any(|&at| usize::from(at) == index);
        let emits = |cell: &Vec<u16>| self.emitters.iter().any(|&i| holds(cell, i));
        let cells = &self.mode.pixels;
        cells.iter().any(emits)
            && cells.iter().any(|cell| holds(cell, index))
            && !cells.iter().any(|cell| holds(cell, index) && emits(cell))
    }

    /// No light comes out: each emitter is at 0, or a shutter is closed, or each dimmer is at 0%.
    /// A dimmer in no cell can stay open when each cell is dark on its own. A cell with no
    /// dimmer, shutter or emitter has only lasers or a strobe: it is dark when no channel with a
    /// dark range has left it.
    fn is_dark(&self, sent: &[u8]) -> bool {
        let in_cell = |index: usize, cell: &[u16]| cell.iter().any(|&at| usize::from(at) == index);
        let cells = &self.mode.pixels;
        let dark = |index: usize| self.glows(index, sent) == Glow::Dark;
        let shared = || {
            let in_none = |index: usize| !cells.iter().any(|cell| in_cell(index, cell));
            self.gates.iter().filter(move |(index, _)| in_none(*index))
        };
        let off = |cell: &Vec<u16>| {
            let own: Vec<_> = self
                .emitters
                .iter()
                .filter(|&&i| in_cell(i, cell))
                .collect();
            let gated = self.gates.iter().any(|&(i, _)| in_cell(i, cell));
            let can_be_dark = |i: usize| self.mode.channels[i].ranges.iter().any(is_dark);
            self.gates.iter().any(|&(i, _)| in_cell(i, cell) && dark(i))
                || (!own.is_empty() && own.iter().all(|&&i| sent[i] == 0))
                || (own.is_empty()
                    && !gated
                    && cell
                        .iter()
                        .map(|&at| usize::from(at))
                        .all(|i| !can_be_dark(i) || dark(i)))
        };
        (!self.emitters.is_empty() && self.emitters.iter().all(|&i| sent[i] == 0))
            || shared().any(|&(index, dims)| !dims && dark(index))
            || (shared().any(|&(_, dims)| dims)
                && shared().all(|&(index, dims)| !dims || dark(index)))
            || (!cells.is_empty() && cells.iter().all(off))
    }

    /// Why no steady light comes out at Intensity 100% and white: a channel stands in a range that
    /// is dark while the file has another one, a dimmer or a shutter flashes, none of them is fully
    /// open, or no emitter is on.
    fn faults_at_full(&self, sent: &[u8]) -> Option<String> {
        let channels = &self.mode.channels;
        let range = |index: usize| {
            let at = |r: &&fixture_library::Range| (r.min..=r.max).contains(&sent[index]);
            channels[index].ranges.iter().find(at)
        };
        let says = |index: usize, what: &str| {
            let label = range(index).map_or("", |range| range.label.as_str());
            Some(format!(
                "{} {what} {} {label:?}",
                channels[index].name, sent[index]
            ))
        };
        // "Blackout" of a program or a macro is often its "off", and each other range has a colour or
        // a program of its own. So such a channel has to leave it only for a range that says so.
        const THROUGH: [&str; 9] = [
            "open", "no", "none", "nothing", "manual", "dmx", "mix", "mixing", "normal",
        ];
        for (index, c) in channels.iter().enumerate() {
            let gate = matches!(group(c), Some("Intensity" | "Shutter"));
            let other = |r: &fixture_library::Range| {
                let through = || {
                    words_of(&r.label)
                        .iter()
                        .any(|w| THROUGH.contains(&w.as_str()))
                };
                !is_dark(r) && glow(c, r.max) == Glow::Full && (gate || through())
            };
            let closed = |r: &fixture_library::Range| {
                let closes = words_of(&r.label)
                    .iter()
                    .any(|w| w == "close" || w == "closed");
                is_dark(r) && (gate || !closes)
            };
            if c.byte == Byte::Coarse
                && !of_a_laser(c, self.kind)
                && range(index).is_some_and(closed)
                && c.ranges.iter().any(other)
            {
                return says(index, "is dark at");
            }
        }
        let is = |wanted: Glow| {
            let mut gates = self.gates.iter().map(|&(index, _)| index);
            gates.find(|&index| self.glows(index, sent) == wanted)
        };
        if let Some(index) = is(Glow::Flash) {
            return says(index, "flashes at");
        }
        let mut own = self.gates.iter().map(|&(index, _)| index);
        let own = own.find(|&index| !self.is_of_another_lamp(index));
        if let Some(index) = own
            && is(Glow::Full).is_none()
        {
            return says(index, "is not open at");
        }
        (!self.emitters.is_empty() && self.emitters.iter().all(|&index| sent[index] == 0))
            .then(|| String::from("no emitter is on"))
    }
}

/// The modes with a wheel and no dimmer, no shutter that closes and no emitter: the desk cannot
/// make them dark.
const NEVER_DARK: &[&str] = &[
    "Abstract-VR8.qxf / VR",
    "Abstract-VR8.qxf / CE on",
    "Abstract-VR8.qxf / CE  off",
    "American-DJ-COB-Cannon-Wash-DW.qxf / 1 Channel",
    "American-DJ-DJ-Spot-250.qxf / Normal",
    "American-DJ-DJ-Spot-300.qxf / normal",
    "American-DJ-Dotz-Flood.qxf / 1-Channel",
    "American-DJ-Event-Bar-Q4.qxf / 12 Channel Mode",
    "American-DJ-Flat-Par-QA12X.qxf / 1 Channel",
    "American-DJ-Flat-Par-Tri7X.qxf / 1 Channel",
    "American-DJ-Mega-QA-Par38.qxf / 1 Channel",
    "American-DJ-Mega-Tri-Par.qxf / 1 Channel",
    "American-DJ-Nucleus-LED.qxf / 18 Channel Mode",
    "American-DJ-Nucleus-LED.qxf / 22 Channel Mode",
    "American-DJ-Nucleus-PRO.qxf / 18 Channel Mode",
    "American-DJ-Nucleus-PRO.qxf / 22 Channel Mode",
    "American-DJ-VBar.qxf / 1 Channel Mode",
    "American-DJ-WiFly-PAR-QA5.qxf / 1 channel",
    "Cameo-CLM-PAR-COB-1.qxf / 4-channel",
    "Cameo-CLMPAR3.qxf / 4 Channel 2",
    "Cameo-LED-MultiPAR-CLM-PAR-COB1.qxf / 4 Channel",
    "Cameo-Multi-PAR-3.qxf / 4*-Channel",
    "Chauvet-4Play.qxf / Mode 1",
    "Chauvet-6-Spot.qxf / Standard",
    "Chauvet-COLORrail-IRC2.qxf / 2 Channel",
    "Chauvet-Cubix-2.0.qxf / 7 channels",
    "Chauvet-Derby-X.qxf / Standard",
    "Chauvet-Kinta-FX.qxf / 9 Channel",
    "Chauvet-Mini-Kinta-IRC.qxf / 4-Channel",
    "Chauvet-MiniSphere-3.qxf / DMX",
    "Chauvet-Omega-I-DMX-155.qxf / Default",
    "Chauvet-RotoSphere-LED.qxf / 4 Channel",
    "Chauvet-Swarm-4-FX.qxf / 12 Channel",
    "Chauvet-Trident.qxf / 3 Channel",
    "Clay-Paky-Mini-Scan-150.qxf / Normal",
    "Clay-Paky-Mini-Scan-300.qxf / Normal",
    "Contest-MiniCube-6TCb.qxf / 2-channel mode",
    "Contest-SFX-HO150QC.qxf / 1 Channel",
    "Contest-irLED64-18x10FIVE.qxf / 2 Channel (CHC2)",
    "Eliminator-Lighting-Stealth-Beam.qxf / 5 Channel",
    "Eliminator-Lighting-Stealth-Wash-Zoom.qxf / 5 Channel",
    "Equinox-Photon.qxf / 14 Channel",
    "Eurolite-LED-B-40-Beam.qxf / 4 channel",
    "Eurolite-LED-D-400-RGBAW-3W-DMX.qxf / Default",
    "Eurolite-LED-FE-1500.qxf / 9-channel",
    "Eurolite-LED-FE-700.qxf / 3 Channel",
    "Eurolite-LED-FE-800.qxf / 4 Channel",
    "Eurolite-LED-KLS-2500.qxf / 4 Channel",
    "Eurolite-LED-SCY-100-RGBW-DMX.qxf / Default",
    "Eurolite-LED-SLS-603.qxf / 4-Channel",
    "Eurolite-LED-TMH-9.qxf / 4 channel",
    "Fun-Generation-LED-Diamond-Dome.qxf / 4 Channel - RGBW",
    "Fun-Generation-SePar-Quad-UV.qxf / 2 Channel",
    "Futurelight-CF-200.qxf / Mode 1",
    "Futurelight-CY-200.qxf / Mode 1",
    "Ghost-Venum-12W-RGBW.qxf / 5 Channel",
    "Ibiza-PAR-LED-712IR.qxf / 4 Channel",
    "Involight-AX470.qxf / Normal",
    "Involight-COBBAR815.qxf / 2 channel",
    "Involight-LED-PAR-180.qxf / 1 Channel",
    "Involight-SBL3000.qxf / 2 channel (d-P.5)",
    "JB-Systems-The-WinnerII.qxf / Mode 1",
    "Lanta-Fireball-P64s.qxf / DMX Mode 1 [1C] Preset Colours",
    "Ledj-58-7Q5-RGBW.qxf / 2 Channel",
    "Ledj-59-7Q5-RGBA.qxf / 2 Channel",
    "Ledj-59-7Q5-RGBW.qxf / 2 Channel",
    "Mac-Mah-FLAT-PAR-7x12W-6in1.qxf / 4 Channel",
    "Martin-RoboColor-III.qxf / Mode 1",
    "Martin-RoboColor-III.qxf / Mode 2",
    "Nicols-Movelight.qxf / Auto",
    "Pulse-LEDBAR-320.qxf / Mode 5 (d-P5)",
    "Robe-ClubScan-150CT.qxf / 8bit",
    "Robe-DJ-Scan-150-XT.qxf / Default",
    "Shehds-3000mW-RGB-Laser.qxf / 25 Channel",
    "Shehds-3000mW-RGB-Laser.qxf / 25 Channel enhanced",
    "Showtec-Blade-Runner.qxf / 2 Channels",
    "Showtec-Compact-Par-18-MKII.qxf / 1 Channel",
    "Showtec-Compact-Par-18-Tri-MKII.qxf / 1 Channel",
    "Showtec-Cyclone-4.qxf / 4 Channel",
    "Showtec-LED-Light-Bar-8.qxf / d-P5",
    "Showtec-Starforce-LED.qxf / 4 Channel",
    "Showtec-Sunraise-LED.qxf / 4-channel",
    "Showtec-XB-Wave.qxf / 4 Channels",
    "Showtec-ZIPP-LED-DMX.qxf / Mode1",
    "Stairville-CLB2.4-CompactLED.qxf / 2 Channel",
    "Stairville-CLB4-RGB-Compact-LED-Bar-4.qxf / 2 Channel",
    "Stairville-Mobile-Color.qxf / Default",
    "Stairville-Stage-Quad-LED-Bundle-RGB-WW.qxf / 2 Channel",
    "Varytec-LED-Derby-ST.qxf / 4 Channel",
    "Varytec-Razor-Derby.qxf / 9 Channel",
    "Varytec-Typhoon-True-Kid-720Z-RGBW-IP65.qxf / 2 Channel",
    "Velleman-Beam-Driver-250.qxf / VDP250MH7",
    "Venue-Scanner-4.qxf / 4 channel",
    "XStatic-X-240Bar-RGB.qxf / 2 Channel",
    "beamZ-BAC406.qxf / 4 Channel",
    "beamZ-BT310-LED-FlatPAR.qxf / 4 Channel",
    "beamZ-Radical-II.qxf / Default",
    "iSolution-5-Series.qxf / iMove 5S",
];

/// The modes that the test cannot judge, because the file does not say enough or is wrong.
const UNCLEAR: &[&str] = &[
    // the dimmer is "Off" and "On, Dim -> Bright"
    "Blizzard-Lighting-Puck-Fab5.qxf / 3 Channel",
    "Blizzard-Lighting-Puck-Fab5.qxf / 12 Channel",
    "Blizzard-Lighting-Puck-RGBAW.qxf / 3 Channel",
    "Blizzard-Lighting-Puck-RGBAW.qxf / 12 Channel",
    // the heads name the wrong dimmers
    "American-DJ-Event-Bar-LED.qxf / 14 Channel Mode",
    // a shutter that is closed at "No function"
    "Chauvet-Maverick-MK3-Profile-CX.qxf / 38 Channel",
    "Chauvet-Maverick-MK3-Profile-CX.qxf / 54 Channel",
    // a second dimmer that needs a program, and the colour Red on the channel of the programs
    "Chauvet-FXpar9.qxf / 22 Channel",
    "Chauvet-FXpar9.qxf / 2 Channel",
];

/// Each lamp of the shelf, judged by the bytes that go out and by the presets and the labels of
/// its file: the patch takes it, it is dark at rest, at Intensity 0% and in Blackout, and it gives
/// light at Intensity 100% with white. A strobe that the operator sets on its dimmer or shutter
/// stays as set at the Grand Master 50%, and its "Open" does not become a strobe.
/// [`NEVER_DARK`] and [`UNCLEAR`] can only get shorter.
#[test]
fn every_lamp_of_the_shelf_goes_dark_and_gives_light() {
    let mut all = Channels::new(&Rows::new(0..8, 512), &Rows::default());
    let (mut lamps, mut never, mut faults) = (0, Vec::new(), Vec::new());
    for (name, kind, mode) in shelf_modes() {
        let Ok(rigged) = on_the_desk(&mode) else {
            faults.push(format!("{name}: the patch refuses it"));
            continue;
        };
        let lamp = Lamp::of(&mode, &kind);
        let no_lamp = matches!(kind, Kind::Smoke | Kind::Hazer | Kind::Fan | Kind::Laser);
        if no_lamp
            || UNCLEAR.contains(&name.as_str())
            || !(lamp.can_go_dark() || lamp.has_a_wheel())
        {
            continue;
        }
        lamps += 1;
        let mut desk = Desk::new(&rigged, &mut all);
        const FULL: u16 = u16::MAX;
        if !lamp.can_go_dark() {
            never.push(name);
            continue;
        }
        let white = shows(FULL, [FULL; 3]);
        let full = desk.sends(Some(&white), &[], &[]);
        if let Some(why) = lamp.faults_at_full(&full) {
            faults.push(format!("{name}: at 100% {why}"));
        }
        let cases = [
            ("at rest", desk.sends(None, &[], &[])),
            ("at 0%", desk.sends(Some(&shows(0, [FULL; 3])), &[], &[])),
            ("in Blackout", desk.sends(Some(&white), &[], &[BLACKOUT])),
        ];
        for (case, sent) in cases {
            if !lamp.is_dark(&sent) {
                let gates = lamp.gates.iter().map(|&(index, _)| index);
                let on: Vec<String> = gates
                    .chain(lamp.emitters.iter().copied())
                    .filter(|&index| lamp.glows(index, &sent) != Glow::Dark)
                    .map(|index| format!("{} {}", mode.channels[index].name, sent[index]))
                    .collect();
                faults.push(format!("{name}: gives light {case}: {}", on.join(", ")));
            }
        }
        for &(index, _) in &lamp.gates {
            let c = &mode.channels[index];
            for value in c.ranges.iter().map(|range| range.max) {
                let is = glow(c, value);
                if !matches!(is, Glow::Flash | Glow::Full) {
                    continue;
                }
                let at = |sent: Vec<u8>| sent[index];
                let half = at(desk.sends(None, &[(index, value)], &[master(128)]));
                if (is == Glow::Flash && half != value)
                    || glow(c, half) != is && glow(c, half) == Glow::Flash
                {
                    faults.push(format!(
                        "{name}: {} {value} is {half} at the Grand Master 50%",
                        c.name
                    ));
                }
            }
        }
    }
    assert!(lamps > 4000, "{lamps} modes with a lamp");
    assert_eq!(never, NEVER_DARK);
    assert!(
        faults.is_empty(),
        "{} faults in {lamps} modes:\n{}",
        faults.len(),
        faults.join("\n")
    );
}

/// What a control does on its channel, by hand from the file of the mode.
#[derive(Clone, Copy, Debug)]
enum Moves {
    /// The bytes at 0% and at 100%.
    Fader(u8, u8),
    /// The same, and the byte of Off.
    WithOff(u8, u8, u8),
    /// The byte of Off, and then the one of each step.
    Buttons(&'static [u8]),
}

/// ALL-FADERS: modes of the shelf, and in each one the number of a control, the channel that it
/// moves, counted from 1, and the bytes. Each byte is by hand from the file.
type Moved = (u8, usize, Moves);
const MOVED: &[(&str, &[Moved])] = {
    use Moves::{Buttons, Fader, WithOff};
    &[
        (
            "American-DJ-12P-Hex.qxf / 6 Channel Mode",
            &[
                (7, 4, Fader(0, 255)),
                (10, 5, Fader(0, 255)),
                (14, 6, Fader(0, 255)),
            ],
        ),
        // 4 is 2000 K and 255 is 7000 K, and 0 to 3 have no effect
        (
            "Astera-AX5.qxf / 7: RGB CCT DIM IND (Pixel=1, Strobe=Off)",
            &[(15, 4, WithOff(255, 4, 0))],
        ),
        (
            "Shehds-JMS-WEBB-LED-Wash-BigBeeEye-19X40W.qxf / 23 Channel",
            &[(15, 14, WithOff(0, 255, 0))],
        ),
        (
            "Cameo-FLAT-PRO-7.qxf / 5 Channel RGBWA",
            &[(7, 4, Fader(0, 255)), (10, 5, Fader(0, 255))],
        ),
        (
            "ETC-s4-Lustr2.qxf / Direct",
            &[
                (10, 3, Fader(0, 255)),
                (11, 2, Fader(0, 255)),
                (12, 5, Fader(0, 255)),
                (13, 7, Fader(0, 255)),
            ],
        ),
        // the hue has a fine channel
        (
            "ETC-s4-Lustr2.qxf / HSI Plus 7",
            &[
                (10, 11, Fader(0, 255)),
                (11, 10, Fader(0, 255)),
                (12, 13, Fader(0, 255)),
                (13, 15, Fader(0, 255)),
                (16, 1, Fader(0, 255)),
                (17, 3, Fader(0, 255)),
            ],
        ),
        (
            "Chauvet-COLORado-1-Quad-Zoom-Tour.qxf / HSV",
            &[(16, 1, Fader(0, 255)), (17, 2, Fader(0, 255))],
        ),
        (
            "Chauvet-GigBAR-2.qxf / 11-channel",
            &[(14, 4, Fader(0, 255))],
        ),
        (
            "American-DJ-COB-Cannon-Wash-DW.qxf / 3 Channel",
            &[(8, 1, Fader(0, 255)), (9, 2, Fader(0, 255))],
        ),
        // the warm LEDs come first
        (
            "Varytec-LED-BAR-240-8-CW-WW.qxf / 6 Channel",
            &[(8, 3, Fader(0, 255)), (9, 2, Fader(0, 255))],
        ),
        // CTC "10000K → 2500K" from 20 on, and 0 to 19 is "Disabled". The zoom goes from big to small
        (
            "Martin-MAC-Aura.qxf / Standard",
            &[
                (7, 13, Fader(0, 255)),
                (15, 14, WithOff(20, 255, 0)),
                (18, 3, Fader(255, 0)),
            ],
        ),
        // CTB is a blue filter, the iris goes from max to min, zoom and focus run down
        (
            "Martin-MAC-Encore-Performance.qxf / WRM",
            &[
                (15, 7, WithOff(255, 0, 0)),
                (18, 16, Fader(255, 0)),
                (19, 18, Fader(255, 0)),
                (20, 15, Fader(255, 0)),
                (21, 14, Fader(0, 255)),
            ],
        ),
        // "CTC 2000K -> 10000K" from 5 on. 0 is 5600 K and the home value
        (
            "SGM-P-5.qxf / 6 Channel (CTC)",
            &[(15, 3, WithOff(255, 5, 0))],
        ),
        (
            "Ayrton-Rivale-Profile.qxf / Standard",
            &[
                (15, 19, WithOff(0, 255, 0)),
                (18, 10, Fader(0, 255)),
                (19, 12, Fader(0, 255)),
                (20, 26, Fader(191, 0)),
                (21, 31, Fader(0, 255)),
                (22, 32, Fader(0, 255)),
                (23, 27, Buttons(&[63, 191])),
                (24, 29, Buttons(&[63, 191])),
            ],
        ),
        // "Iris 100…15% open"
        (
            "Ayrton-Mistral.qxf / Standard",
            &[(20, 24, Fader(191, 0)), (23, 25, Buttons(&[63, 191]))],
        ),
        // the frost and the iris have "Open" at 0, and their pulses from 190 and 192 on
        (
            "Robe-Robin-600E-Spot.qxf / Mode 1",
            &[
                (15, 12, WithOff(0, 255, 0)),
                (18, 25, Fader(255, 0)),
                (19, 27, Fader(255, 0)),
                (20, 23, Fader(179, 1)),
                (21, 22, Fader(0, 179)),
                (23, 20, Buttons(&[9, 73])),
            ],
        ),
        // no macros, and no rotation. The indexing counts as the prism
        (
            "Robe-Pointe.qxf / Main",
            &[
                (18, 17, Fader(0, 255)),
                (19, 19, Fader(0, 255)),
                (21, 16, Fader(0, 179)),
                (23, 14, Buttons(&[9, 34, 90])),
            ],
        ),
        (
            "Chauvet-Intimidator-Spot-375Z-IRC.qxf / 15 channel",
            &[
                (18, 15, Fader(255, 0)),
                (19, 10, Fader(0, 255)),
                (23, 9, Buttons(&[1, 5, 133])),
            ],
        ),
        // "Disable frost" and "Enable frost". The prism with "No rotation"
        (
            "Elation-Platinum-Beam-5R.qxf / Basic",
            &[(21, 9, Fader(63, 191)), (23, 6, Buttons(&[1, 65]))],
        ),
        (
            "Stairville-BS-280-R10-BeamSpot.qxf / 15 Channel",
            &[
                (18, 11, Fader(0, 255)),
                (19, 12, Fader(0, 255)),
                (23, 9, Buttons(&[3, 35, 159])),
            ],
        ),
        (
            "American-DJ-Focus-Spot-4Z.qxf / 22 Channel",
            &[
                (18, 18, Fader(0, 255)),
                (19, 17, Fader(255, 0)),
                (23, 11, Buttons(&[15, 143])),
                (24, 14, Buttons(&[15, 143])),
            ],
        ),
        (
            "American-DJ-Focus-Spot-5Z.qxf / Basic",
            &[(21, 15, Fader(0, 255)), (22, 16, Fader(0, 255))],
        ),
        // the zoom is 0 to 244, wide to narrow: 245 to 251 is "No changes" and 252 is "Open"
        (
            "Martin-MAC-2000-Wash.qxf / 8-bit with Color Wheel 2",
            &[(18, 9, Fader(244, 0))],
        ),
        (
            "Martin-Rush-MH6-Wash.qxf / Standard",
            &[(7, 7, Fader(0, 255)), (18, 9, Fader(255, 0))],
        ),
    ]
};

/// Modes that have no channel for a control: a filter is no LED, an LED that is the only light is
/// the intensity, and no line takes a colour wheel, a channel with the turn of the prism alone or a
/// channel with a laser.
const NOT_MOVED: &[(&str, &[u8])] = &[
    ("American-DJ-UV-COB-Cannon.qxf / 1 Channel", &[14]),
    ("Ayrton-Rivale-Profile.qxf / Standard", &[7, 10, 12, 14]),
    ("Martin-MAC-Aura.qxf / Standard", &[10, 19, 20, 21, 23]),
    (
        "American-DJ-Focus-Spot-4Z.qxf / 22 Channel",
        &[12, 15, 20, 21],
    ),
    (
        "Chauvet-Intimidator-Spot-375Z-IRC.qxf / 15 channel",
        &[15, 20, 24],
    ),
];

/// Modes with an amber or a white LED that the file sets to 255 at rest, and the channel of this LED,
/// counted from 1. A colour that has no value for it sets it to 0.
const RESTS_HIGH: &[(&str, usize)] = &[
    ("Robe-LEDBeam-350-RGBA.qxf / Standard 16-bit", 14),
    ("Robe-LEDBeam-350.qxf / Standard 16-bit", 14),
];

/// How many modes of the library have a channel for each line, as a scan of the files counted them. The
/// scan also counted an LED that is the only light, and the channels of a laser. It did not read the
/// colour temperature of 5 modes, which are here: 2 of the Astera AX5, with the text "2000..7000K", and
/// 3 of the Shehds JMS WEBB, with a preset and no text. [`MOVED`] has 1 mode of each. Strobe counts
/// the modes with a range of the presets Strobe, Pulse or Ramp (2,475), and those with a channel that
/// is a strobe in its whole range and has no ranges (483 more). No laser is in it.
const SCANNED: [(u8, usize); 19] = [
    (7, 1600),
    (8, 107),
    (9, 101),
    (10, 693),
    (11, 108),
    (12, 16),
    (13, 27),
    (14, 355),
    (15, 282),
    (16, 69),
    (17, 69),
    (18, 657),
    (19, 447),
    (20, 178),
    (21, 236),
    (22, 21),
    (23, 333),
    (24, 23),
    (STROBE, 2958),
];

/// The control Strobe.
const STROBE: u8 = 25;

/// For each control, a checksum of each mode with a channel for it: the channel and its words.
/// Only a change that moves a control, or a new library, changes a number. The test prints the list.
const FOUND: [(u8, u64); 18] = [
    (7, 0xaae4_6a63_4757_7308),
    (8, 0x9260_85ee_7fdc_ad18),
    (9, 0xab77_f26c_6ee0_d2dd),
    (10, 0x2271_88e4_51be_cf96),
    (11, 0x8b73_3680_8152_21a3),
    (12, 0x253e_0d08_8413_2df7),
    (13, 0xa309_58e6_d783_af11),
    (14, 0x7140_bfd3_7c11_aa68),
    (15, 0xffe3_0242_18c2_b237),
    (16, 0xf4b9_a8d2_91a4_c9e5),
    (17, 0x1e59_0bde_0b63_3cd7),
    (18, 0x3f5b_cbd4_235e_6f73),
    (19, 0x66c4_b6f6_a8fb_aa45),
    (20, 0xc541_f778_c715_1018),
    (21, 0xa38a_7fbc_3786_f373),
    (22, 0x0bf3_9c31_095c_bf1a),
    (23, 0x2398_f533_dc2d_482e),
    (24, 0x25b7_2dd1_429a_2386),
];

/// `sum` with `text`, as FNV-1a has it.
fn summed(sum: u64, text: &str) -> u64 {
    text.bytes().fold(sum, |sum, byte| {
        (sum ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
    })
}

/// A light at full, and `setting` in the control `number`.
fn with_control(number: u8, setting: Setting) -> Value {
    let mut controls = Controls::NONE;
    controls.set(Control::new(number).unwrap(), Some(setting));
    Value {
        intensity: Some(u16::MAX),
        controls,
        ..Value::default()
    }
}

/// ALL-FADERS: the lines that come with the desk, on the whole shelf. Each line gives the bytes of
/// [`MOVED`], and a colour gives those of [`RESTS_HIGH`]. On each mode a control moves no channel of a laser and none that has another owner,
/// and neither its ends nor its steps are a strobe, a pulse, a macro or a reset. Only the control
/// Strobe gives these: each of its steps gives a range with this flash, and a type without it gives
/// nothing. Each other control has the channels and the words of [`FOUND`].
#[test]
fn each_line_moves_its_own_channel_and_no_other_one() {
    const FULL: Setting = Setting::Amount(u16::MAX);
    let step = |number: usize| u8::try_from(number).ok().and_then(NonZeroU8::new);
    let lines = ControlLines::shipped();
    assert_eq!(lines.faults(), [], "the text of the desk has no wrong line");
    let numbers: Vec<u8> = (lines.lines().iter())
        .map(|line| line.control.number())
        .collect();
    for (number, _) in SCANNED {
        assert!(numbers.contains(&number), "the desk has the line {number}");
    }
    let mut all = Channels::new(&Rows::new(0..8, 512), &Rows::default());
    let (mut faults, mut judged) = (Vec::new(), 0);
    let mut modes: BTreeMap<u8, usize> = BTreeMap::new();
    let mut found: BTreeMap<u8, u64> = BTreeMap::new();
    for (name, kind, mode) in shelf_modes() {
        let Ok(rigged) = on_the_desk(&mode) else {
            continue;
        };
        let mut desk = Desk::new(&rigged, &mut all);
        let by_hand = MOVED.iter().find(|(own, _)| *own == name);
        let none = NOT_MOVED.iter().find(|(own, _)| *own == name);
        judged += usize::from(by_hand.is_some()) + usize::from(none.is_some());
        for &(number, channel, moves) in by_hand.map_or(&[][..], |(_, moved)| *moved) {
            let settings: Vec<(Setting, u8)> = match moves {
                Moves::Fader(zero, full) => vec![(Setting::Amount(0), zero), (FULL, full)],
                Moves::WithOff(zero, full, off) => vec![
                    (Setting::Amount(0), zero),
                    (FULL, full),
                    (Setting::Off, off),
                ],
                Moves::Buttons(bytes) => (bytes.iter().enumerate())
                    .map(|(at, byte)| (step(at).map_or(Setting::Off, Setting::Step), *byte))
                    .collect(),
            };
            for (setting, byte) in settings {
                let sent = desk.sends(Some(&with_control(number, setting)), &[], &[]);
                if sent[channel - 1] != byte {
                    faults.push(format!(
                        "{name}: control {number} at {setting:?} gives {} on channel {channel}, and not {byte}",
                        sent[channel - 1]
                    ));
                }
            }
        }

        for (_, channel) in RESTS_HIGH.iter().filter(|(own, _)| *own == name) {
            judged += 1;
            let red = shows(u16::MAX, [u16::MAX, 0, 0]);
            let sent = [Value::default(), red]
                .map(|light| desk.sends(Some(&light), &[], &[])[channel - 1]);
            if sent != [255, 0] {
                faults.push(format!(
                    "{name}: channel {channel} at rest and in red: {sent:?}"
                ));
            }
        }

        let offers = |light: &Value| -> Vec<(Field, u16)> {
            let own = rigged.fields.iter().map(|fields| fields.offers(light));
            own.flatten().collect()
        };
        for number in (1..=Control::COUNT).filter_map(|number| u8::try_from(number).ok()) {
            let settings = [Setting::Amount(0), FULL]
                .into_iter()
                .chain((1..=3).filter_map(step).map(Setting::Step))
                .map(|setting| with_control(number, setting));
            let flashes = (1..=8).filter_map(step).flat_map(|step| {
                [0, u8::MAX].map(|amount| with_control(number, Setting::In { step, amount }))
            });
            let settings: Vec<Value> = if number == STROBE {
                flashes.collect()
            } else {
                settings.collect()
            };
            let words: Vec<Vec<(Field, u16)>> = settings.iter().map(offers).collect();
            if words.iter().all(|each| *each == words[0]) {
                continue;
            }
            *modes.entry(number).or_default() += 1;
            let moved: Vec<Vec<&(Field, u16)>> = (words.iter())
                .map(|each| {
                    let other = |word: &&(Field, u16)| !words.iter().all(|all| all.contains(word));
                    each.iter().filter(other).collect()
                })
                .collect();
            let sum = found.entry(number).or_insert(0xcbf2_9ce4_8422_2325);
            *sum = summed(*sum, &format!("{name} {moved:?}"));
            if none.is_some_and(|(_, numbers)| numbers.contains(&number)) {
                faults.push(format!("{name}: control {number} moves a channel"));
            }
            let sent: Vec<Vec<u8>> = (settings.iter())
                .map(|light| desk.sends(Some(light), &[], &[]))
                .collect();
            for (index, c) in mode.channels.iter().enumerate() {
                if sent.iter().all(|bytes| bytes[index] == sent[0][index]) {
                    continue;
                }
                let has = |role: Function| {
                    let mut all = mode.channels.iter();
                    all.any(|each| each.role() == role)
                };
                let taken = matches!(
                    c.role(),
                    Function::Dimmer
                        | Function::Red
                        | Function::Green
                        | Function::Blue
                        | Function::Magenta
                        | Function::Yellow
                        | Function::Pan
                        | Function::Tilt
                        | Function::Gobo
                ) || (c.role() == Function::Cyan && has(Function::Magenta));
                if taken || of_a_laser(c, &kind) {
                    faults.push(format!("{name}: control {number} moves {}", c.name));
                }
                if c.byte != Byte::Coarse {
                    continue;
                }
                if number == STROBE {
                    let full = Value {
                        intensity: Some(u16::MAX),
                        ..Value::default()
                    };
                    let rest = desk.sends(Some(&full), &[], &[])[index];
                    for (step, ends) in (1..).zip(sent.chunks(2)) {
                        let ranges: Vec<&Range> = (c.ranges.iter())
                            .filter(|range| range.does.as_ref().and_then(flash_of) == Some(step))
                            .collect();
                        let whole = c.ranges.is_empty() && step == 1;
                        for byte in ends.iter().map(|bytes| bytes[index]) {
                            let fits = if ranges.is_empty() {
                                whole || byte == rest
                            } else {
                                (ranges.iter()).any(|r| (r.min..=r.max).contains(&byte))
                            };
                            if !fits {
                                faults.push(format!(
                                    "{name}: step {step} of Strobe gives {byte} on {}",
                                    c.name
                                ));
                            }
                        }
                    }
                    continue;
                }
                for bytes in &sent {
                    let of = |range: &&Range| (range.min..=range.max).contains(&bytes[index]);
                    let label = c.ranges.iter().find(of).map_or("", |range| &range.label);
                    let wrong = ["strobe", "pulse", "macro", "random", "reset"];
                    if words_of(label).iter().any(|w| wrong.contains(&w.as_str())) {
                        faults.push(format!(
                            "{name}: control {number} gives {} on {}, which is {label}",
                            bytes[index], c.name
                        ));
                    }
                }
            }
        }
    }
    for (number, scanned) in SCANNED {
        let found = modes.get(&number).copied().unwrap_or_default();
        if !(scanned * 9 / 10..=scanned).contains(&found) {
            faults.push(format!(
                "control {number} has a channel in {found} modes, and the scan found {scanned}"
            ));
        }
    }
    let by_hand = MOVED.len() + NOT_MOVED.len() + RESTS_HIGH.len();
    assert_eq!(judged, by_hand, "the modes by hand");
    assert!(faults.is_empty(), "{}", faults.join("\n"));
    let before = found.into_iter().filter(|(number, _)| *number != STROBE);
    assert_eq!(
        before.collect::<Vec<_>>(),
        FOUND,
        "a control has another channel or other words"
    );
}
