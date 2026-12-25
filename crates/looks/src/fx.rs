//! An FX of a cue as a plan runs it (FX-ITEM): bound to the lights of its group, with the speed that
//! its cue stack gives it. `engine_core::FxPlaces` counts its beats and has its part.

use alloc::boxed::Box;
use alloc::sync::Arc;
use core::mem::{size_of, size_of_val};
use engine_core::{
    Cue, CueFx, FxItem, FxKind, FxMove, FxNow, FxScript, FxShape, Offers, Refusal, Since, Speed,
    TimeUnit,
};
use fx_move::{Move, Shape};
use rig::{Axis, Paint, Paints, Patch, Swing, Targets};

/// The beats of one cycle of a movement at the speed 100%.
const CYCLE: f64 = 4.0;

/// An FX of a cue of a plan.
#[derive(Debug, PartialEq, Eq)]
pub struct LeafFx {
    pub item: FxItem,
    pub(crate) fx: CueFx,
    /// The Speed of its cue stack.
    speed: Speed,
    /// What it changes on the lights of its group.
    bound: Bound,
}

/// The picture that a script draws for an FX (SCRIPT-FX).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FxDrawing {
    pub script: FxScript,
    /// The size of the picture in cells.
    pub columns: u16,
    pub rows: u16,
    /// A light of the group has a white of its own.
    pub white: bool,
    /// Where what looks random in the picture starts: equal for the same FX of the same cue.
    pub seed: u32,
}

/// An FX with a script that a press can start, and the picture that the script draws for it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FxStart {
    pub item: FxItem,
    pub drawing: Arc<FxDrawing>,
}

/// What an FX changes in time on the lights of its group.
#[derive(Debug, PartialEq, Eq)]
enum Bound {
    /// Nothing: the values of a colour are in the words of its cue.
    Still,
    /// The movement, the number of heads of the group, and each field that moves one.
    Heads(FxMove, u16, Box<[Swing]>),
    /// The picture, and each field that shows a part of it.
    Paints(Arc<FxDrawing>, Box<[Paint]>),
}

impl Bound {
    /// What the FX `at` of `cue` changes, which is `item` of the plan.
    fn of(cue: &Cue, item: FxItem, fx: &CueFx, patch: &Patch) -> Result<Self, Refusal> {
        Ok(match &fx.kind {
            FxKind::Colour(_) => Self::Still,
            FxKind::Move(path) => {
                let (count, swings) = patch.bind_move(fx.group)?;
                Self::Heads(*path, count, swings)
            }
            FxKind::Script(script) => {
                if script.colours().iter().any(|each| each.rgb().is_none()) {
                    return Err(Refusal::OutsideTravel);
                }
                let Paints {
                    columns,
                    rows,
                    white,
                    paints,
                } = patch.bind_paint(cue, item.at)?;
                let drawing = FxDrawing {
                    script: *script,
                    columns,
                    rows,
                    white,
                    seed: u32::try_from(item.cue * Cue::FX + item.at).unwrap_or_default(),
                };
                Self::Paints(Arc::new(drawing), paints)
            }
        })
    }
}

impl LeafFx {
    /// The FX of `cue`, the cue `at` of the cue stack `look`, which has the Speed `speed`.
    pub(crate) fn bind(
        cue: &Cue,
        (look, at): (Option<u16>, usize),
        speed: Speed,
        patch: &Patch,
    ) -> Result<Box<[Self]>, Refusal> {
        let bound = cue.fx().iter().enumerate().map(|(number, fx)| {
            let item = FxItem {
                look,
                cue: at,
                at: number,
            };
            Ok(Self {
                item,
                fx: *fx,
                speed,
                bound: Bound::of(cue, item, fx, patch)?,
            })
        });
        bound.collect()
    }

    /// Whether it still does the same to the same lights on `patch`. It is an FX of `cue`.
    pub(crate) fn matches(&self, cue: &Cue, patch: &Patch) -> bool {
        Bound::of(cue, self.item, &self.fx, patch).is_ok_and(|bound| bound == self.bound)
    }

    /// What it keeps in memory.
    pub(crate) fn bytes(&self) -> usize {
        let bound = match &self.bound {
            Bound::Still => 0,
            Bound::Heads(_, _, swings) => size_of_val(swings.as_ref()),
            Bound::Paints(_, paints) => size_of::<FxDrawing>() + size_of_val(paints.as_ref()),
        };
        size_of::<Self>() + bound
    }

    /// The picture that a script draws for it. `None` for an FX with no script.
    pub fn drawing(&self) -> Option<&Arc<FxDrawing>> {
        match &self.bound {
            Bound::Paints(drawing, _) => Some(drawing),
            Bound::Still | Bound::Heads(..) => None,
        }
    }

    /// What it counts when it starts now, `moving` after the start of its play.
    pub fn count(&self, moving: Since) -> f64 {
        moving.of(TimeUnit::Beats).as_secs_f64() * self.rate()
    }

    /// What it counts in one beat: 1 at the speed 100% in a cue stack with the Speed Normal.
    pub(crate) fn rate(&self) -> f64 {
        let stack = match self.speed {
            Speed::Half => 0.5,
            Speed::Normal => 1.0,
            Speed::Double => 2.0,
        };
        f64::from(self.fx.speed.get()) / 100.0 * stack
    }

    /// Adds what it does, as it is `now`, to the values in `offers`, for the play with the entry
    /// `entry`: a movement to the values below it (M11), and a script the colours of `cells`, its
    /// picture row by row, to the values of its own play. A colour adds nothing, and so does a script
    /// with no picture yet. `level` is the level of the item ([`Offers::item`]). It does not act on a
    /// script, because the intensity of the light has it ([`Offers::add`]). `stays` is the part that
    /// the Fade out of the play leaves, and the same part below 0 takes a script off again. Allocates
    /// nothing.
    pub fn offer(
        &self,
        now: FxNow,
        targets: Targets<'_>,
        cells: &[[u8; 3]],
        (offers, entry): (&mut Offers<'_>, usize),
        (level, stays): (u8, f64),
    ) {
        let part = now.part * stays;
        match &self.bound {
            Bound::Still => {}
            Bound::Heads(path, count, swings) => {
                let level = f64::from(level) / f64::from(u8::MAX);
                let size = f64::from(self.fx.size.get()) / 100.0 * part * level;
                let path = path_of(path);
                // the fields of a head come one after the other
                let mut last = None;
                for swing in swings {
                    let by = match last {
                        Some((head, by)) if head == swing.head => by,
                        _ => path.offset(now.count / CYCLE, swing.head, *count),
                    };
                    last = Some((swing.head, by));
                    let degrees = match swing.axis {
                        Axis::Pan => by.pan,
                        Axis::Tilt => by.tilt,
                    };
                    if let Some(field) = targets.of(swing.light).0.get(swing.field) {
                        let of_travel = f64::from(degrees) / f64::from(swing.degrees);
                        offers.shift(entry, *field, swing.ends, of_travel * size);
                    }
                }
            }
            Bound::Paints(drawing, paints) => {
                for paint in paints {
                    let field = targets.of(paint.light).0.get(paint.field);
                    if let (Some(field), Some(rgb)) = (field, cells.get(paint.cell)) {
                        let ends = paint.ends(*rgb, drawing.script.white);
                        offers.add(entry, *field, ends, part);
                    }
                }
            }
        }
    }
}

/// The place in `next` of the FX at the place `at` of `now`, the FX of a cue before and after a
/// change. The FX before the first change and after the last one stay in their order, and an FX
/// that only got other settings keeps its place. `None` for an FX that is gone. Allocates nothing.
pub(crate) fn place_after(now: &[LeafFx], next: &[LeafFx], at: usize) -> Option<usize> {
    let same = |(now, next): &(&LeafFx, &LeafFx)| now.fx == next.fx;
    let start = now.iter().zip(next).take_while(same).count();
    let rest = |all: &'_ [LeafFx]| all.len() - start;
    let end = (now.iter().rev().zip(next.iter().rev()))
        .take(rest(now).min(rest(next)))
        .take_while(same)
        .count();
    if at < start {
        Some(at)
    } else if at + end >= now.len() {
        (next.len() + at).checked_sub(now.len())
    } else {
        (now.len() == next.len()).then_some(at)
    }
}

fn path_of(path: &FxMove) -> Move {
    Move {
        shape: match path.shape {
            FxShape::Circle => Shape::Circle,
            FxShape::Eight => Shape::Eight,
            FxShape::Line => Shape::Line,
            FxShape::Line2 => Shape::Line2,
            FxShape::Diamond => Shape::Diamond,
            FxShape::Square => Shape::Square,
            FxShape::SquareChoppy => Shape::SquareChoppy,
            FxShape::SquareTrue => Shape::SquareTrue,
            FxShape::Leaf => Shape::Leaf,
        },
        width: path.width.units() as f32,
        height: path.height.units() as f32,
        turn: path.turn.units() as f32,
        spread: f32::from(path.spread.get()) / 100.0,
    }
}
