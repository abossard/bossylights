//! The name of a cue and of a cue stack that nobody typed. It says what the values do and then whose they are,
//! for example "Red Gobo 5 Mover", and it follows the contents. A calculation.

use crate::Patch;
use crate::choices::{ChoiceRange, Choices};
use crate::contents::{Line, LineIs, contents, same_cue, whole_places};
use alloc::borrow::ToOwned;
use alloc::collections::BTreeSet;
use alloc::format;
use alloc::string::String;
use alloc::vec::Vec;
use engine_core::{CueColour, Text, same_name};
use show::{Is, Kind, Ref, Show, ValueKind, Values, What, Which};

/// The first hue, in degrees, that does not have the name any more.
const HUES: [(f32, &str); 12] = [
    (14.0, "Red"),
    (38.0, "Orange"),
    (66.0, "Yellow"),
    (95.0, "Lime"),
    (150.0, "Green"),
    (178.0, "Turquoise"),
    (200.0, "Cyan"),
    (225.0, "Steel"),
    (256.0, "Blue"),
    (290.0, "Violet"),
    (326.0, "Magenta"),
    (346.0, "Pink"),
];

/// The show `now` after a change of the show `was`: each automatic name is the one of the contents, when these
/// changed. A cue stack follows its first cue.
#[must_use]
pub fn follow(now: Show, was: &Show, patch: &Patch) -> Show {
    let mut named = now.clone();
    for (stack, settings) in now.stacks() {
        for (at, (id, cue)) in now.cues(stack).enumerate() {
            let of_stack = at == 0 && settings.auto_name;
            if !(of_stack || cue.auto_name) {
                continue;
            }
            let is_first = was.cues(stack).next().is_some_and(|(first, _)| first == id);
            if same_cue(was, &now, id) && (is_first || !of_stack) {
                continue;
            }
            // a cue that only contains cue stacks keeps its name
            if cue.values.is_empty() && !cue.contains.is_empty() {
                continue;
            }
            let name = of_values(&now, &cue.values, patch);
            if cue.auto_name {
                named = named.with_auto_name(Ref::cue(id), Text::cut(&name));
            }
            if of_stack {
                let name = free(&named, Some(stack), &name);
                named = named.with_auto_name(Ref::stack(stack), name);
            }
        }
    }
    named
}

/// `name`, with the first number from 2 on that makes it other than the names of the cue stacks beside `of`.
pub fn free(show: &Show, of: Option<u16>, name: &str) -> Text {
    let is_free = |name: &Text| {
        let mut others = show.stacks().filter(|(stack, _)| Some(*stack) != of);
        others.all(|(_, other)| !same_name(other.name.as_str(), name.as_str()))
    };
    let numbered = (2_u32..).map(|number| {
        let end = format!(" {number}");
        let room = name.floor_char_boundary(Text::MOST.saturating_sub(end.len()));
        Text::cut(&format!("{}{end}", name.split_at(room).0))
    });
    (core::iter::once(Text::cut(name)).chain(numbered))
        .find(is_free)
        .unwrap_or_default()
}

/// The name of a cue with `values`.
pub fn of_values(show: &Show, values: &Values, patch: &Patch) -> String {
    let mut lines = contents(show, values, patch);
    // a release has no part in a name
    lines.retain(|line| !matches!(&line.is, LineIs::Value { what, .. } if what.is_release()));
    if lines.is_empty() {
        return "Empty".to_owned();
    }
    let mut name = words(&lines, show, patch);
    let owner = owner(&lines, patch);
    if !owner.is_empty() {
        name.push(' ');
        name.push_str(&owner);
    }
    name
}

/// The name of a colour: the one of the palette of `patch` with this colour, else the one of its hue. A colour
/// with little light in all its parts is dark.
pub(crate) fn of_colour(colour: CueColour, patch: &Patch) -> String {
    let Some(rgb) = colour.rgb() else {
        return "Colour".to_owned();
    };
    let palette = (patch.palettes().into_iter()).find(|palette| palette.colour == rgb);
    if let Some(palette) = palette {
        return palette.name.to_owned();
    }
    let [red, green, blue] = [rgb.red, rgb.green, rgb.blue].map(f32::from);
    let (top, low) = (red.max(green).max(blue), red.min(green).min(blue));
    if top < f32::from(u16::MAX) * 0.03 {
        return "Dark".to_owned();
    }
    let range = top - low;
    if range / top < 0.18 {
        return "White".to_owned();
    }
    let part = if top <= red {
        ((green - blue) / range + 6.0) % 6.0
    } else if top <= green {
        (blue - red) / range + 2.0
    } else {
        (red - green) / range + 4.0
    };
    let hue = HUES.iter().find(|(to, _)| part * 60.0 < *to);
    hue.map_or("Red", |(_, name)| name).to_owned()
}

/// What the lines do, in 1 to 3 words: 1 or 2 colours by name and more as "Colours", the FX, then the position
/// and the beam. With none of them it is the intensity.
fn words(lines: &[Line], show: &Show, patch: &Patch) -> String {
    let (mut colours, mut fx, mut beam) = (Vec::new(), Vec::new(), Vec::new());
    let (mut moves, mut flashes) = (false, false);
    for line in lines {
        let (what, to, palette) = match &line.is {
            LineIs::Value {
                what, to, palette, ..
            } => (what, to, palette),
            LineIs::Fx { fx: which, .. } => {
                match which {
                    Which::Off => fx.push("No FX".to_owned()),
                    Which::Own(own) => {
                        fx.extend(own.layers.iter().map(|layer| layer.draws.name().to_owned()));
                    }
                    Which::Stored(id) => {
                        fx.extend(show.fx(*id).map(|stored| stored.name.as_str().to_owned()));
                    }
                }
                continue;
            }
        };
        if let Some(palette) = palette {
            match line.kind {
                ValueKind::Colour => colours.push(palette.clone()),
                ValueKind::Position => moves = true,
                ValueKind::Beam => beam.push(palette.clone()),
                ValueKind::Intensity | ValueKind::StopFx => {}
            }
            continue;
        }
        for what in core::iter::once(what).chain(to) {
            match what {
                What::Colour(colour) => colours.push(of_colour(*colour, patch)),
                What::Position(_) => moves = true,
                What::Choice { .. } | What::Raw { .. } => {
                    let Some(range) = range_of(what, &line.on, patch) else {
                        continue;
                    };
                    if !range.colours.is_empty() {
                        colours.push(range.name);
                    } else if let What::Choice { is, .. } = what {
                        flashes |= matches!(is, Is::Flash { .. });
                        if line.kind == ValueKind::Beam && is_picked(is) {
                            beam.push(range.name);
                        }
                    }
                }
                What::Amount { .. }
                | What::Palette(_)
                | What::PatchPalette { .. }
                | What::Setting { .. }
                | What::Release(_) => {}
            }
        }
    }
    let mut seen = BTreeSet::new();
    colours.retain(|name| seen.insert(name.clone()));
    if colours.len() > 2 {
        colours = Vec::from(["Colours".to_owned()]);
    }
    beam.truncate(2);
    let position = moves.then(|| "Position".to_owned());
    let mut all: Vec<String> = Vec::new();
    for word in (colours.into_iter().chain(fx)).chain(position).chain(beam) {
        if !all.contains(&word) {
            all.push(word);
        }
    }
    all.truncate(3);
    if all.is_empty() {
        return if flashes { "Strobe" } else { "Intensity" }.to_owned();
    }
    all.join(" ")
}

/// A cue is named after a gobo, a prism or a frost, and not after the rest position of a wheel or its turn.
const fn is_picked(is: &Is) -> bool {
    !matches!(is, Is::Open | Is::Turn(_) | Is::Flash { .. })
}

/// The range that the fixtures `on` have for `what`.
fn range_of(what: &What, on: &[Ref], patch: &Patch) -> Option<ChoiceRange> {
    let of = what.of()?;
    let controls = Choices::of(on, patch).controls.into_iter();
    let mut ranges = controls
        .filter(|control| control.of == of)
        .flat_map(|control| control.ranges);
    ranges.find(|range| match (what, range.values) {
        (What::Raw { value, .. }, Some([from, to])) => {
            (from.min(to)..=from.max(to)).contains(value)
        }
        _ => crate::choices::same(&range.what, what),
    })
}

/// Whose values they are, in short: a group with exactly these fixtures, or fixtures with 1 name. Nothing for
/// all fixtures and for different ones.
fn owner(lines: &[Line], patch: &Patch) -> String {
    let (named, fixtures) = whole_places(lines, patch);
    let name_of = |of: Ref| {
        if of.kind == Kind::Group {
            let group = patch.groups().into_iter().find(|group| group.id == of.id);
            return group.map(|group| group.name.to_owned());
        }
        let fixture = patch.fixtures().into_iter();
        let mut fixture = fixture.filter(|fixture| u32::from(fixture.fixture) == of.id);
        fixture.next().map(|fixture| fixture.name.to_owned())
    };
    let only = if let [only] = fixtures.as_slice() {
        Some(*only)
    } else if let [only] = named.as_slice() {
        // the group of all fixtures has no name of its own
        if *only == Ref::new(Kind::Group, 0) {
            return String::new();
        }
        Some(*only)
    } else {
        None
    };
    if let Some(only) = only {
        return name_of(only).unwrap_or_default();
    }
    let names = fixtures.into_iter().filter_map(name_of);
    let bases: BTreeSet<String> = names.map(|name| base_of(&name).to_owned()).collect();
    let mut bases = bases.into_iter();
    match (bases.next(), bases.next()) {
        (Some(base), None) => base,
        _ => String::new(),
    }
}

/// The name without the number at its end.
fn base_of(name: &str) -> &str {
    let base = name.trim_end_matches(|last: char| last.is_ascii_digit());
    match base.strip_suffix(' ') {
        Some(own) if base.len() < name.len() => own,
        _ => name,
    }
}

/// The name of the colour of `what`, and of both colours of a spread.
pub(crate) fn of_colours(what: &What, to: Option<&What>, patch: &Patch) -> Option<String> {
    let name = |what: &What| {
        if let What::Colour(colour) = what {
            Some(of_colour(*colour, patch))
        } else {
            None
        }
    };
    let from = name(what)?;
    match to.and_then(name) {
        Some(to) if to != from => Some(format!("{from} to {to}")),
        _ => Some(from),
    }
}
