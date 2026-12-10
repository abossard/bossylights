//! Resolve a Wave's swatches and bind its spatial phase before a play reaches the tick.

use engine_core::{Definition, Node, Palette, Pattern, Refusal, Swatches};
use rig::{Patch, WaveBinding};

pub(crate) fn reference(pattern: &Pattern) -> Option<u16> {
    match pattern {
        Pattern::Wave {
            palette: Palette::Step { look },
            ..
        } => Some(*look),
        Pattern::Wave {
            palette: Palette::Inline(_),
            ..
        } => None,
    }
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
        Palette::Step { .. } => match linked.ok_or(Refusal::NoSuchLook)? {
            Definition::Step(step) => step.swatches,
            Definition::Pattern(_) | Definition::Sequence(_) | Definition::Cue(_) => {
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
