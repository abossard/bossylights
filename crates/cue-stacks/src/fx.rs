//! An FX of a cue as a plan runs it (FX-ITEM): bound to the lights of its group, with the speed that
//! its cue stack gives it. `engine_core::FxPlaces` counts its beats and has its part.

use alloc::boxed::Box;
use alloc::sync::Arc;
use core::mem::{size_of, size_of_val};
use engine_core::{
    Cue, CueFx, Field, FxItem, FxKind, FxMove, FxNow, FxScript, FxShape, Offers, Refusal, Since,
    Speed, TimeUnit,
};
use fx_move::{Move, Shape};
use rig::{Axis, Patch, Swing, Targets};

use crate::layers::Layers;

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
    /// Where what looks random in the picture starts: equal for the same FX of the same cue.
    pub seed: u32,
    /// The layers of its cue, which its picture joins.
    pub layers: Arc<Layers>,
}

impl FxDrawing {
    /// Whether its script draws the same picture as `other`: the layers of the cue take the picture and
    /// do not change it.
    pub fn draws_as(&self, other: &Self) -> bool {
        let Self {
            script,
            columns,
            rows,
            seed,
            layers: _,
        } = self;
        (script, columns, rows, seed) == (&other.script, &other.columns, &other.rows, &other.seed)
    }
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
    /// The picture, which joins the layers of its cue.
    Script(Arc<FxDrawing>),
}

impl Bound {
    /// What `fx` changes, which is `item` of the plan in a cue with `layers`.
    fn of(layers: &Arc<Layers>, item: FxItem, fx: &CueFx, patch: &Patch) -> Result<Self, Refusal> {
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
                let (columns, rows) = layers.size(item.at).ok_or(Refusal::NotACommand)?;
                Self::Script(Arc::new(FxDrawing {
                    script: *script,
                    columns,
                    rows,
                    seed: u32::try_from(item.cue * Cue::FX + item.at).unwrap_or_default(),
                    layers: Arc::clone(layers),
                }))
            }
        })
    }
}

impl LeafFx {
    /// The FX of `cue`, the cue `at` of the cue stack `stack`, which has the Speed `speed`.
    pub(crate) fn bind(
        cue: &Cue,
        (stack, at): (Option<u16>, usize),
        speed: Speed,
        patch: &Patch,
    ) -> Result<Box<[Self]>, Refusal> {
        let layers = Arc::new(Layers::bind(cue, patch)?);
        let bound = cue.fx().iter().enumerate().map(|(number, fx)| {
            let item = FxItem {
                stack,
                cue: at,
                at: number,
            };
            Ok(Self {
                item,
                fx: *fx,
                speed,
                bound: Bound::of(&layers, item, fx, patch)?,
            })
        });
        bound.collect()
    }

    /// Whether `all`, the FX of `cue`, still do the same to the same lights on `patch`.
    pub(crate) fn match_all(all: &[Self], cue: &Cue, patch: &Patch) -> bool {
        all.first().is_none_or(|first| {
            let FxItem { stack, cue: at, .. } = first.item;
            Self::bind(cue, (stack, at), first.speed, patch).is_ok_and(|fx| *fx == *all)
        })
    }

    /// What it keeps in memory. The first FX with a script counts the layers of the cue.
    pub(crate) fn bytes(&self) -> usize {
        let bound = match &self.bound {
            Bound::Still => 0,
            Bound::Heads(_, _, swings) => size_of_val(swings.as_ref()),
            Bound::Script(drawing) => {
                let layers = &drawing.layers;
                let counts = layers.first_script() == Some(self.item.at);
                size_of::<FxDrawing>() + if counts { layers.bytes() } else { 0 }
            }
        };
        size_of::<Self>() + bound
    }

    /// The picture that a script draws for it. `None` for an FX with no script.
    pub fn drawing(&self) -> Option<&Arc<FxDrawing>> {
        match &self.bound {
            Bound::Script(drawing) => Some(drawing),
            Bound::Still | Bound::Heads(..) => None,
        }
    }

    /// Whether it is a movement that moves one of `fields`.
    pub(crate) fn moves(&self, fields: &[Field], targets: Targets<'_>) -> bool {
        let Bound::Heads(_, _, swings) = &self.bound else {
            return false;
        };
        (swings.iter())
            .filter_map(|swing| targets.of(swing.light).get(swing.field))
            .any(|field| fields.contains(field))
    }

    /// Whether its picture is a layer that one of `fields` shows. A layer that another one hides is none.
    pub(crate) fn joins(&self, fields: &[Field], targets: Targets<'_>) -> bool {
        self.drawing()
            .is_some_and(|drawing| drawing.layers.shows(self.item.at, fields, targets))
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

    /// Adds its movement, as it is `now`, to the values below it in `offers`, for the play with the
    /// entry `entry` (M11). Another FX adds nothing. `level` is the level of the item
    /// ([`Offers::item`]), and `stays` the part that the Fade out of the play leaves. Allocates
    /// nothing.
    pub fn offer(
        &self,
        now: FxNow,
        targets: Targets<'_>,
        (offers, entry): (&mut Offers<'_>, usize),
        (level, stays): (u8, f64),
    ) {
        let part = now.part * stays;
        match &self.bound {
            Bound::Still | Bound::Script(_) => {}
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
                    if let Some(field) = targets.of(swing.light).get(swing.field) {
                        let of_travel = f64::from(degrees) / f64::from(swing.degrees);
                        offers.shift(entry, *field, swing.ends, of_travel * size);
                    }
                }
            }
        }
    }
}

/// The place in `next` of the FX at the place `at` of `now`, the FX of a cue before and after a
/// change. The FX before the first change and after the last one stay in their order. Between them an
/// FX that moved is at the place of its equal, and an FX that only got other settings keeps its
/// place. `None` for an FX that is gone. Allocates nothing.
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
        let fx = &now.get(at)?.fx;
        let changed = |all: &'_ [LeafFx]| start..all.len() - end;
        let equal = |all: &'_ [LeafFx], place: &usize| all.get(*place).is_some_and(|e| e.fx == *fx);
        // the first one of 2 equal FX stays the first one
        let before = (start..at).filter(|place| equal(now, place)).count();
        let mut places = changed(next).filter(|place| equal(next, place));
        let moved = places.nth(before);
        moved.or_else(|| (now.len() == next.len()).then_some(at))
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
