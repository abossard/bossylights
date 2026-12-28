//! The colour of a cue that the desk shows for its cue stack.

use engine_core::{Cue, CueValues, Real, Rgb};
use rig::Patch;

/// The values of each entry of `cue`, in the order of the entries, the group entries
/// first (M6).
fn values(cue: &Cue) -> impl Iterator<Item = &CueValues> {
    let groups = cue.groups().iter().map(|entry| &entry.values);
    groups.chain(cue.as_slice().iter().map(|entry| &entry.values))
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
