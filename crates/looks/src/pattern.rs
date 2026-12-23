//! Resolve a Wave's swatches and bind its spatial phase before a play reaches the tick.

use alloc::vec::Vec;
use engine_core::{
    Cue, CueValues, Definition, NameChange, Node, Palette, Pattern, Real, Refusal, Rgb, Swatches,
    WaveTarget,
};
use rig::{Patch, WaveBinding};

pub(crate) fn reference(pattern: &Pattern) -> Option<u16> {
    match pattern {
        Pattern::Wave {
            palette: Palette::Cue { look },
            ..
        } => Some(*look),
        Pattern::Wave {
            palette: Palette::Inline(_),
            ..
        } => None,
    }
}

/// `pattern` after `change`: a Wave follows the new name of its group. A Wave of a group that
/// goes keeps the name, so the patch without the group refuses to bind it.
pub(crate) fn after(pattern: Pattern, change: NameChange) -> Pattern {
    let Pattern::Wave {
        target,
        period,
        palette,
    } = pattern;
    Pattern::Wave {
        target: match target {
            WaveTarget::Group { group } => WaveTarget::Group {
                group: change.group(group).unwrap_or(group),
            },
            WaveTarget::Matrix { .. } => target,
        },
        period,
        palette,
    }
}

/// The values of each entry of `cue`, in the order of the entries (A 21), the group entries
/// first (M6).
fn values(cue: &Cue) -> impl Iterator<Item = &CueValues> {
    let groups = cue.groups().iter().map(|entry| &entry.values);
    groups.chain(cue.as_slice().iter().map(|entry| &entry.values))
}

/// The colour of each entry of `cue`, in the order of [`values`]: an entry with no colour gives
/// no swatch, an entry that refers to a colour palette gives the colour of the palette in
/// `patch`. A Wave holds at most [`Swatches::MOST`].
fn colours(cue: &Cue, patch: &Patch) -> Result<Swatches, Refusal> {
    let colours = values(cue)
        .filter_map(|values| patch.cue_colour(values).transpose())
        .collect::<Result<Vec<Rgb>, Refusal>>()?;
    Swatches::new(&colours).ok_or(Refusal::WorkLimit)
}

/// The first colour of `cue` that gives light, at full brightness, so that a dim cue has a
/// colour that shows (A 242): no black, and no entry at intensity 0. `None` when `cue` has no
/// such colour.
pub(crate) fn lit_colour(cue: &Cue, patch: &Patch) -> Option<Rgb> {
    values(cue)
        .filter(|values| values.intensity != Some(Real::default()))
        .filter_map(|values| patch.cue_colour(values).ok().flatten())
        .find_map(|Rgb { red, green, blue }| {
            let most = red.max(green).max(blue);
            let full = |part: u16| {
                let part = (u32::from(part) * u32::from(u16::MAX)).checked_div(u32::from(most))?;
                u16::try_from(part).ok()
            };
            Some(Rgb {
                red: full(red)?,
                green: full(green)?,
                blue: full(blue)?,
            })
        })
}

/// The wave's node, its swatches and its bound lights.
pub(crate) fn compile(
    pattern: &Pattern,
    linked: Option<&Definition>,
    patch: &Patch,
) -> Result<(Node, Swatches, WaveBinding), Refusal> {
    let Pattern::Wave {
        target,
        period,
        palette,
    } = *pattern;
    let swatches = match palette {
        Palette::Inline(swatches) => swatches,
        Palette::Cue { .. } => match linked.ok_or(Refusal::NoSuchLook)? {
            Definition::Cue(cue) => colours(cue, patch)?,
            Definition::Pattern(_) => {
                return Err(Refusal::WrongLookKind);
            }
        },
    };
    if swatches.is_empty() {
        return Err(Refusal::EmptyPalette);
    }
    let count = u8::try_from(swatches.as_slice().len()).map_err(|_| Refusal::WorkLimit)?;
    Ok((
        Node::Wave {
            period: period.get(),
            swatches: count,
        },
        swatches,
        patch.bind_wave(target)?,
    ))
}
