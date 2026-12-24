//! An FX of a cue as a plan runs it (FX-ITEM): bound to the heads of its group, with the speed that
//! its cue stack gives it. `engine_core::FxPlaces` counts its beats and has its part.

use alloc::boxed::Box;
use core::cmp::Ordering;
use core::mem::{size_of, size_of_val};
use engine_core::{Cue, CueFx, Field, FxItem, FxKind, FxMove, FxNow, FxShape, Refusal, Speed};
use fx_move::{Move, Shape};
use rig::{Axis, Patch, Swing, Targets};

/// The beats of one cycle of a movement at the speed 100%.
const CYCLE: f64 = 4.0;

/// An FX of a cue of a plan.
#[derive(Debug, PartialEq, Eq)]
pub struct LeafFx {
    pub(crate) item: FxItem,
    pub(crate) fx: CueFx,
    /// The Speed of its cue stack.
    speed: Speed,
    /// The heads that a movement moves. None for a colour: its values are in the words of its cue.
    moves: Option<Heads>,
}

/// How many heads a group has, and each field that moves one.
#[derive(Debug, PartialEq, Eq)]
struct Heads {
    count: u16,
    swings: Box<[Swing]>,
}

impl Heads {
    fn of(fx: &CueFx, patch: &Patch) -> Result<Option<Self>, Refusal> {
        match fx.kind {
            FxKind::Colour(_) => Ok(None),
            FxKind::Move(_) => {
                let (count, swings) = patch.bind_move(fx.group)?;
                Ok(Some(Self { count, swings }))
            }
        }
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
            Ok(Self {
                item: FxItem {
                    look,
                    cue: at,
                    at: number,
                },
                fx: *fx,
                speed,
                moves: Heads::of(fx, patch)?,
            })
        });
        bound.collect()
    }

    /// Whether it still moves the same heads on `patch`.
    pub(crate) fn matches(&self, patch: &Patch) -> bool {
        Heads::of(&self.fx, patch).is_ok_and(|heads| heads == self.moves)
    }

    /// Whether its values change in time.
    pub(crate) fn moves(&self) -> bool {
        self.moves.is_some()
    }

    fn swings(&self) -> &[Swing] {
        self.moves.as_ref().map_or(&[], |heads| &heads.swings)
    }

    /// The fields that it visits in a frame.
    pub(crate) fn visits(&self) -> usize {
        self.swings().len()
    }

    /// What it keeps in memory.
    pub(crate) fn bytes(&self) -> usize {
        size_of::<Self>() + size_of_val(self.swings())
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

    /// What it adds to the values below it when it is as `now` says: `emit` takes the field through
    /// `targets`, the words at the 2 ends of its travel, and the part of this travel to add. A
    /// colour adds nothing. Allocates nothing.
    pub fn offer(
        &self,
        now: FxNow,
        targets: Targets<'_>,
        mut emit: impl FnMut(Field, (u16, u16), f64),
    ) {
        let (FxKind::Move(path), Some(heads)) = (&self.fx.kind, &self.moves) else {
            return;
        };
        let path = path_of(path);
        let size = f64::from(self.fx.size.get()) / 100.0 * now.part;
        // the fields of a head come one after the other
        let mut last = None;
        for swing in &heads.swings {
            let by = match last {
                Some((head, by)) if head == swing.head => by,
                _ => path.offset(now.count / CYCLE, swing.head, heads.count),
            };
            last = Some((swing.head, by));
            let degrees = match swing.axis {
                Axis::Pan => by.pan,
                Axis::Tilt => by.tilt,
            };
            if let Some(field) = targets.of(swing.light).0.get(swing.field) {
                let part = f64::from(degrees) / f64::from(swing.degrees);
                emit(*field, swing.ends, part * size);
            }
        }
    }
}

/// The place in `next` of the FX at the place `at` of `now`, the FX of a cue before and after a
/// change: one FX comes or goes, else each FX keeps its place. `None` for the FX that is gone.
/// Allocates nothing.
pub(crate) fn place_after(now: &[LeafFx], next: &[LeafFx], at: usize) -> Option<usize> {
    let same = |(now, next): &(&LeafFx, &LeafFx)| now.fx == next.fx;
    let first = now.iter().zip(next).take_while(same).count();
    match next.len().cmp(&now.len()) {
        Ordering::Less if at == first => None,
        Ordering::Less if at > first => Some(at - 1),
        Ordering::Greater if at >= first => Some(at + 1),
        Ordering::Less | Ordering::Equal | Ordering::Greater => Some(at),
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
