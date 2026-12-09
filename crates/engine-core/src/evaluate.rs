//! Sample a compiled look at one clock position for one target: a word per field, where
//! a field is a channel or a 16-bit pair. The compiler supplies its target order for each
//! linked look, including shared children used in two places, and the words of each step
//! and wave per target, so nothing here knows a light or a colour.

#[path = "wave.rs"]
mod wave;

use crate::{BeatTime, Percent, Repeat, Speed, Use};

/// The maximum number of looks from the root to a leaf, counting both.
pub const MAX_DEPTH: usize = 8;

/// A compiled look. Sequence ends and measures use the clock's Q32 beats. A step's and a
/// wave's words are per target, in the target's [`Binding`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Node {
    Step,
    Wave {
        /// Whole beats. Keeping the authored period here lets every instruction
        /// fit in the same space as a v5 sequence or step.
        period: u8,
        /// How many swatches the ramp has: the binding's words hold one set each.
        swatches: u8,
    },
    Sequence {
        first: usize,
        count: usize,
        measure: u64,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Item {
    pub child: usize,
    pub end: u64,
    pub settings: Use,
    pub transition: u8,
}

/// A target's place in the ordered target, or its column and width for a matrix Wave,
/// and where its words for this node start in the program's `words`: one per field of
/// the target for a step, one set per swatch for a wave. A word that is `None` offers
/// nothing (a gap).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Binding {
    pub node: u32,
    pub index: u16,
    pub count: u16,
    pub words: u32,
}

/// The nodes reachable from one playing look. Each target's bindings are sorted by node.
pub struct Program<'a> {
    pub nodes: &'a [Node],
    pub items: &'a [Item],
    pub root: usize,
    /// Every binding's words, by [`Binding::words`].
    pub words: &'a [Option<u16>],
}

/// One target of a program: its bindings, and which of its fields fade (the others cut
/// at entry: wheels, gobos).
#[derive(Clone, Copy)]
pub struct Sampled<'a> {
    pub bindings: &'a [Binding],
    pub fades: &'a [bool],
}

impl Program<'_> {
    /// A once-use ends when the *unspread* clock reaches its measure. Its final
    /// sample still exists: the Mixer decides whether to keep or remove it.
    pub fn finished(&self, elapsed: impl Into<Elapsed>, settings: Use) -> bool {
        let measure = match self.nodes.get(self.root) {
            Some(Node::Sequence { measure, .. }) => *measure,
            Some(Node::Wave { period, .. }) => u64::from(*period) << 32,
            Some(Node::Step) | None => return false,
        };
        let time = elapsed.into().0;
        settings.repeat == Repeat::Once && !time.at_speed(settings.speed).before(time.at(measure))
    }

    /// Sample one target at the clock's elapsed count since this play began: a word per
    /// field into `out` (`None`: a gap), its length the target's fields. `spare` holds
    /// what a crossfade blends from: [`MAX_DEPTH`] times the fields is always enough, a
    /// shorter one cuts where it runs out. Allocates nothing.
    pub fn sample(
        &self,
        target: Sampled<'_>,
        elapsed: impl Into<Elapsed>,
        settings: Use,
        out: &mut [Option<u16>],
        spare: &mut [Option<u16>],
    ) {
        Sampler {
            program: self,
            target,
        }
        .visit(self.root, elapsed.into().0, settings, MAX_DEPTH, out, spare);
    }
}

/// Time since a play started, ready for every light that uses the same clock.
#[derive(Clone, Copy)]
pub struct Elapsed(Moment);

impl From<u64> for Elapsed {
    fn from(whole: u64) -> Self {
        Self::between(whole.into(), 0.into())
    }
}

impl Elapsed {
    /// Subtract the exact start position, even if a tap has changed the clock's span.
    pub fn between(now: BeatTime, start: BeatTime) -> Self {
        let (now_count, now_part, now_span) = now.parts();
        let (start_count, start_part, start_span) = start.parts();
        // One Q32 count has this many subcounts. The larger span divides the scale
        // exactly; only the smaller span can leave a fractional subcount. Keep
        // 2^MAX_DEPTH for nested half speeds and 100 for percentage offsets.
        let factor = 100 << MAX_DEPTH;
        let span = now_span.max(start_span);
        let scale = u128::from(span) * factor;
        let position = |whole: u64, part: u64, clock_span: u64| {
            let count = u128::from(whole) * scale;
            if clock_span == span {
                (count + u128::from(part) * factor, 0)
            } else {
                let fraction = u128::from(part) * scale;
                let divisor = u128::from(clock_span);
                (count + fraction / divisor, fraction % divisor)
            }
        };
        let (now, end_part) = position(now_count, now_part, now_span);
        let (from, begin_part) = position(start_count, start_part, start_span);
        let mut time = Moment {
            count: 0,
            scale,
            part: 0,
            divisor: 1,
            left: false,
        };
        if (now, end_part) > (from, begin_part) {
            let divisor = u128::from(now_span.min(start_span));
            let borrow = begin_part > end_part;
            time.count = now - from - u128::from(borrow);
            time.part = end_part + u128::from(borrow) * divisor - begin_part;
            if time.part != 0 {
                time.divisor = divisor;
            }
        }
        Self(time)
    }
}

/// An exact position or its left limit. Carrying the side through nested clocks
/// makes an outgoing loop at its wrap select its final item, even after a late wake.
#[derive(Clone, Copy)]
struct Moment {
    count: u128,
    scale: u128,
    /// Fraction of the next subcount, carried through each linked target's spread.
    part: u128,
    divisor: u128,
    left: bool,
}

impl Moment {
    fn subcounts(self, clock_count: u64) -> u128 {
        u128::from(clock_count) * self.scale
    }

    fn at(self, count: u64) -> Self {
        Self {
            count: self.subcounts(count),
            scale: self.scale,
            part: 0,
            divisor: 1,
            left: false,
        }
    }

    fn left(self, count: u64) -> Self {
        Self {
            left: true,
            ..self.at(count)
        }
    }

    fn before(self, edge: Self) -> bool {
        let phase = (self.count, self.part * edge.divisor);
        let edge = (edge.count, edge.part * self.divisor);
        phase < edge || (self.left && phase == edge)
    }

    fn since(self, start: u64) -> Self {
        Self {
            count: self.count.saturating_sub(self.subcounts(start)),
            ..self
        }
    }

    /// Normalize after adding two proper fractions or doubling one.
    fn carry(mut self) -> Self {
        if self.part >= self.divisor {
            self.count += 1;
            self.part -= self.divisor;
        }
        self
    }

    fn times(mut self, factor: u128) -> Self {
        let fraction = self.part * factor;
        self.count = self.count * factor + fraction / self.divisor;
        self.part = fraction % self.divisor;
        self
    }

    /// Progress through the part of an item left after its step-entry delay.
    /// Keep both weights in the same units so a fractional delay cancels exactly.
    fn fade_weight(mut self, delay: Self, width: u128, percent: u8) -> Option<(Self, u128)> {
        if percent == 0 {
            return None;
        }
        self.count -= delay.count;
        let mut remaining = width - delay.count;
        if delay.part != 0 {
            self = self.times(delay.divisor);
            self.count -= delay.part;
            remaining = remaining * delay.divisor - delay.part;
        }
        let span = if remaining.is_multiple_of(100) {
            remaining / 100 * u128::from(percent)
        } else {
            // A tapped tempo and fractional delay can leave a non-integral
            // percentage. Keep the factor of 100 on the progress in that case.
            self = self.times(100);
            remaining * u128::from(percent)
        };
        (self.count < span).then_some((self, span))
    }

    fn at_speed(mut self, speed: Speed) -> Self {
        match speed {
            Speed::Half => {
                self.part = ((self.count % 2) * self.divisor + self.part) / 2;
                self.count /= 2;
                self
            }
            Speed::Normal => self,
            Speed::Double => {
                self.count *= 2;
                self.part *= 2;
                self.carry()
            }
        }
    }

    /// Add span × spread/100 × index/count. Leave 16 bits for an RGB16
    /// product. Compiled plans fit: at depth eight their per-light visit cost
    /// caps the root at 425 lights. Eight such divisors and the smaller tap
    /// span take under 101 bits. Reject oversized caller-built programs.
    fn shifted(mut self, span: u128, spread: Percent, binding: &Binding) -> Option<Self> {
        let spread = spread.get();
        if spread == 0 || binding.index == 0 || binding.count == 0 {
            return Some(self);
        }
        let offset = (span / 100) * u128::from(spread) * u128::from(binding.index);
        let lights = u128::from(binding.count);
        self.count += offset / lights;
        let remainder = offset % lights;
        if remainder != 0 {
            let divisor = self.divisor * lights;
            if divisor > 1u128 << 112 {
                return None;
            }
            self.part = self.part * lights + remainder * self.divisor;
            self.divisor = divisor;
            self = self.carry();
        }
        Some(self)
    }

    /// Phase in this use and whether it has a predecessor across a loop boundary.
    fn phase(self, measure: u64, settings: Use, binding: &Binding) -> Option<(Self, bool)> {
        let end = self.at(measure);
        let mut phase =
            self.at_speed(settings.speed)
                .shifted(end.count, settings.spread, binding)?;
        if phase.before(end) {
            return Some((phase, false));
        }
        if settings.repeat == Repeat::Once {
            return Some((self.left(measure), false));
        }
        phase.count %= end.count;
        if phase.left && phase.count == 0 && phase.part == 0 {
            Some((self.left(measure), true))
        } else {
            Some((phase, true))
        }
    }
}

struct Sampler<'a> {
    program: &'a Program<'a>,
    target: Sampled<'a>,
}

impl Sampler<'_> {
    fn binding(&self, node: usize) -> Option<&Binding> {
        let bindings = self.target.bindings;
        let index = bindings
            .binary_search_by_key(&node, |b| b.node as usize)
            .ok()?;
        bindings.get(index)
    }

    /// The words from `at` on, one per field of `out`, into `out`; `None` past the end.
    fn words(&self, at: usize, out: &mut [Option<u16>]) {
        let words = self.program.words.get(at..).unwrap_or_default();
        for (index, word) in out.iter_mut().enumerate() {
            *word = words.get(index).copied().flatten();
        }
    }

    /// Descend at most MAX_DEPTH nodes, including the terminal step or Wave. Writes every
    /// field of `out`; a node that shows nothing writes gaps.
    fn visit(
        &self,
        node: usize,
        time: Moment,
        settings: Use,
        depth: usize,
        out: &mut [Option<u16>],
        spare: &mut [Option<u16>],
    ) {
        let (Some(depth), Some(binding)) = (depth.checked_sub(1), self.binding(node)) else {
            out.fill(None);
            return;
        };
        let (items, measure) = match self.program.nodes.get(node) {
            Some(Node::Step) => return self.words(binding.words as usize, out),
            Some(Node::Wave { period, swatches }) if *period > 0 && *swatches > 0 => {
                let measure = u64::from(*period) << 32;
                match time.phase(measure, settings, binding) {
                    Some((phase, _)) => {
                        let ramp = wave::Ramp {
                            words: self
                                .program
                                .words
                                .get(binding.words as usize..)
                                .unwrap_or_default(),
                            swatches: usize::from(*swatches),
                            fields: out.len(),
                            fades: self.target.fades,
                        };
                        ramp.sample(phase, time.subcounts(measure), out);
                    }
                    None => out.fill(None),
                }
                return;
            }
            Some(Node::Sequence {
                first,
                count,
                measure,
            }) if *measure > 0 && depth != 0 => {
                let Some(items) = self.program.items.get(*first..first.saturating_add(*count))
                else {
                    out.fill(None);
                    return;
                };
                (items, *measure)
            }
            Some(Node::Sequence { .. } | Node::Wave { .. }) | None => {
                out.fill(None);
                return;
            }
        };
        let Some((phase, wrapped)) = time.phase(measure, settings, binding) else {
            out.fill(None);
            return;
        };
        let index = items.partition_point(|item| !phase.before(time.at(item.end)));
        let Some((incoming, start)) = item_at(items, index) else {
            out.fill(None);
            return;
        };
        let age = phase.since(start);
        let width = time.subcounts(incoming.end.saturating_sub(start));
        let delay = if incoming.settings.spread != Percent::LEAST
            && matches!(self.program.nodes.get(incoming.child), Some(Node::Step))
        {
            self.binding(incoming.child)
                .and_then(|b| time.at(0).shifted(width, incoming.settings.spread, b))
                .unwrap_or(time.at(0))
        } else {
            time.at(0)
        };
        // the outgoing item, into `into`: false when there is none
        let previous = |into: &mut [Option<u16>], spare: &mut [Option<u16>]| {
            let Some(index) = index
                .checked_sub(1)
                .or_else(|| wrapped.then(|| items.len().saturating_sub(1)))
            else {
                return false;
            };
            let Some((outgoing, start)) = item_at(items, index) else {
                return false;
            };
            self.visit(
                outgoing.child,
                time.left(outgoing.end.saturating_sub(start)),
                outgoing.settings,
                depth,
                into,
                spare,
            );
            true
        };
        if age.before(delay) {
            if !previous(out, spare) {
                out.fill(None);
            }
            return;
        }
        self.visit(incoming.child, age, incoming.settings, depth, out, spare);
        let Some((progress, fade)) = age.fade_weight(delay, width, incoming.transition) else {
            return;
        };
        let Some((from, deeper)) = spare.split_at_mut_checked(out.len()) else {
            return;
        };
        if previous(from, deeper) {
            blend(from, out, self.target.fades, progress, fade);
        }
    }
}

/// The item and its inclusive start. Only a left-limit sample can reach its end.
fn item_at(items: &[Item], index: usize) -> Option<(&Item, u64)> {
    let start = index
        .checked_sub(1)
        .and_then(|i| items.get(i))
        .map_or(0, |i| i.end);
    Some((items.get(index)?, start))
}

/// Round the exact weighted channel. The position may lie a fraction of a subcount
/// on either side of a half tie. At a rising tie the outgoing left limit rounds down.
fn interpolate(from: u16, to: u16, weight: Moment, span: u128) -> u16 {
    let rounded =
        u128::from(from) * (span - weight.count) + u128::from(to) * weight.count + span / 2;
    let fraction = weight.part * u128::from(to.abs_diff(from));
    let numerator = if from < to {
        let left_of_integer = weight.left && fraction.is_multiple_of(weight.divisor);
        rounded + fraction / weight.divisor - u128::from(left_of_integer)
    } else {
        rounded - fraction.div_ceil(weight.divisor)
    };
    (numerator / span) as u16
}

/// Only the incoming sample can claim a field. A field that fades and has a word on
/// both sides interpolates in 16 bits, rounded to nearest; the others cut at entry.
fn blend(
    from: &[Option<u16>],
    to: &mut [Option<u16>],
    fades: &[bool],
    progress: Moment,
    fade: u128,
) {
    for ((to, from), fades) in to.iter_mut().zip(from).zip(fades) {
        if *fades && let (Some(a), Some(b)) = (*from, *to) {
            *to = Some(interpolate(a, b, progress, fade));
        }
    }
}
