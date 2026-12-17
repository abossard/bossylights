//! Resolve a Wave's swatches and bind its spatial phase before a play reaches the tick.

use alloc::vec::Vec;
use engine_core::{Cue, Definition, Node, Palette, Pattern, Refusal, Rgb, Swatches};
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

/// The colour of each entry of `cue`, in the order of the entries (A 21), the group entries
/// first (M6): an entry with no colour gives no swatch, an entry that refers to a colour
/// palette gives the colour of the palette in `patch`. A Wave holds at most
/// [`Swatches::MOST`].
fn colours(cue: &Cue, patch: &Patch) -> Result<Swatches, Refusal> {
    let groups = cue.groups().iter().map(|entry| &entry.values);
    let colours = groups
        .chain(cue.as_slice().iter().map(|entry| &entry.values))
        .filter_map(|values| patch.cue_colour(values).transpose())
        .collect::<Result<Vec<Rgb>, Refusal>>()?;
    Swatches::new(&colours).ok_or(Refusal::WorkLimit)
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
