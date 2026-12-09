//! A cyclic ramp over swatches, per field. The timed sampler supplies the local position
//! for this target; the compiler gave the target's words for each swatch.

use super::{Moment, interpolate};

/// One target's words of a wave: `fields` per swatch, swatch after swatch, and which
/// fields fade.
pub(super) struct Ramp<'a> {
    pub words: &'a [Option<u16>],
    pub swatches: usize,
    pub fields: usize,
    pub fades: &'a [bool],
}

impl Ramp<'_> {
    /// The words at `phase` of a pass of `span` into `out`: between two swatches each
    /// fading field interpolates in 16 bits, a field that does not fade (a wheel) shows
    /// the swatch the phase is in; a field with no word on either side is a gap.
    pub(super) fn sample(&self, phase: Moment, span: u128, out: &mut [Option<u16>]) {
        let count = self.swatches;
        // The whole spans select the pair. Its fractional position sets the blend.
        let position = phase.times(count as u128);
        let index = (position.count / span) as usize % count;
        let weight = Moment {
            count: position.count % span,
            ..position
        };
        let set = |swatch: usize| {
            let first = swatch * self.fields;
            self.words
                .get(first..first + self.fields)
                .unwrap_or_default()
        };
        let (a, b) = (set(index), set((index + 1) % count));
        for (field, out) in out.iter_mut().enumerate() {
            let fades = self.fades.get(field).copied().unwrap_or(false);
            *out = match (
                a.get(field).copied().flatten(),
                b.get(field).copied().flatten(),
            ) {
                (Some(a), Some(b)) if fades => Some(interpolate(a, b, weight, span)),
                (a, b) => a.or(b),
            };
        }
    }
}
