//! An FX of a cue as a plan runs it (FX-ITEM): bound to the lights of its group, with the speed that
//! its cue stack gives it. `engine_core::FxPlaces` counts its beats and has its part.

use alloc::boxed::Box;
use alloc::collections::BTreeSet;
use alloc::string::ToString;
use alloc::sync::Arc;
use alloc::vec::Vec;
use core::ops::Deref;
use engine_core::{
    Cue, CueFx, Field, FxItem, FxKind, FxMove, FxNow, FxScript, FxShape, LightNumber, Offers, Real,
    Refusal, Since, Speed, Text, TimeUnit,
};
use fx_move::{Move, Shape};
use rig::{Axis, FxLights, FxOn, Patch, Swing, Targets, Words};
use show::{Draws, Follows, Fx, FxRow, Layer, Ref, Stored, Which};

use crate::layers::Layers;

/// The seeds of a cue: with more FX, some have the seed of an FX of the next cue.
const SEEDS: usize = 8;
/// The beats of one cycle of a movement at the speed 100%.
const CYCLE: f64 = 4.0;

/// An FX of a cue of a plan.
#[derive(Debug, PartialEq, Eq)]
pub struct LeafFx {
    pub item: FxItem,
    pub(crate) own: Own,
    /// The Speed of its cue stack.
    pub(crate) speed: Speed,
    /// What it changes on the lights of its group.
    bound: Bound,
}

/// The FX of a cue, or those of the programmer, in their order.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct FxList {
    all: Box<[LeafFx]>,
    /// The key of each layer with its place, in the order of the keys.
    by_key: Box<[(FxKey, usize)]>,
}

/// The key of a row of FX, and that of the layer in it.
type FxKey = (u32, u32);

impl FxList {
    fn new(all: Box<[LeafFx]>) -> Self {
        let keys = all.iter().enumerate();
        let mut by_key: Vec<_> = keys
            .filter_map(|(at, fx)| Some((fx.own.key()?, at)))
            .collect();
        by_key.sort_unstable();
        Self {
            all,
            by_key: by_key.into(),
        }
    }

    /// The layers with the key `key`, each with its place.
    fn with_key(&self, key: FxKey) -> &[(FxKey, usize)] {
        let from = self.by_key.partition_point(|(own, _)| *own < key);
        let rest = self.by_key.get(from..).unwrap_or_default();
        let count = rest.partition_point(|(own, _)| *own == key);
        rest.get(..count).unwrap_or_default()
    }
}

impl Deref for FxList {
    type Target = [LeafFx];

    fn deref(&self) -> &[LeafFx] {
        &self.all
    }
}

/// What an FX is in its cue.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Own {
    /// An FX of the old form of a cue.
    Old(Arc<CueFx>),
    /// A layer of a row of FX, by the key of the row.
    Layer(u32, Arc<Layer>),
}

impl Own {
    /// Whether `other` is this FX, also with other settings.
    fn is(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Layer(row, own), Self::Layer(of, other)) => (row, own.key) == (of, other.key),
            _ => self == other,
        }
    }

    fn key(&self) -> Option<FxKey> {
        match self {
            Self::Layer(row, layer) => Some((*row, layer.key)),
            Self::Old(_) => None,
        }
    }

    pub(crate) fn old(&self) -> Option<&CueFx> {
        match self {
            Self::Old(fx) => Some(fx),
            Self::Layer(..) => None,
        }
    }
}

/// A row of FX with its FX.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RowFx {
    pub key: u32,
    pub on: Vec<Ref>,
    pub without: Vec<Ref>,
    /// `None`: it stops the FX below it.
    pub fx: Option<Arc<Fx>>,
}

impl RowFx {
    fn on(&self) -> FxOn<'_> {
        FxOn {
            on: &self.on,
            without: &self.without,
            fx: self.fx.as_deref(),
        }
    }

    /// The rows `rows`, where `stored` has the FX of the show. A row with an FX that is gone is not there.
    pub fn all(rows: &[FxRow], stored: Stored) -> Box<[Self]> {
        let row = |row: &FxRow| {
            let fx = match &row.fx {
                Which::Own(fx) => Some(Arc::new(fx.clone())),
                Which::Stored(id) => Some(Arc::new(stored(*id)?)),
                Which::Off => None,
            };
            Some(Self {
                key: row.key,
                on: row.on.clone(),
                without: row.without.clone(),
                fx,
            })
        };
        rows.iter().filter_map(row).collect()
    }
}

/// The FX of the programmer, with the words of what is under their pictures.
#[derive(Debug, PartialEq, Eq)]
pub struct ProgrammerFx {
    pub words: Words,
    pub(crate) fx: FxList,
    /// The lights where No FX stops the FX of the cue stacks too.
    pub(crate) no_fx: BTreeSet<u32>,
}

impl ProgrammerFx {
    /// The FX `rows` beside the other values of the programmer. `lit` says which lights have an intensity
    /// there.
    pub fn of(rows: &[RowFx], patch: &Patch, lit: impl Fn(LightNumber) -> bool) -> Self {
        let on: Vec<FxOn<'_>> = rows.iter().map(RowFx::on).collect();
        let mut lights = FxLights::of(patch, &on, BTreeSet::new(), lit);
        let no_fx = core::mem::take(&mut lights.stopped);
        let words = patch.under(&lights);
        let fx = LeafFx::of_rows(rows, lights, (None, 0), Speed::Normal);
        Self { words, fx, no_fx }
    }

    /// The lights that the FX `rows` give light.
    pub fn lit(rows: &[RowFx], patch: &Patch) -> Vec<LightNumber> {
        let on: Vec<FxOn<'_>> = rows.iter().map(RowFx::on).collect();
        let lights = FxLights::of(patch, &on, BTreeSet::new(), |_| false)
            .under
            .into_iter();
        let lit = lights.filter(|(_, own)| own.intensity == Some(u16::MAX));
        lit.map(|(light, _)| light).collect()
    }

    /// How many FX it has: each needs a place, and each one with a script a thread.
    pub fn count(&self) -> usize {
        self.fx.len()
    }

    /// The FX `item` of this as `next` has it. `None` for one that is gone.
    pub fn after(&self, item: FxItem, next: &Self) -> Option<FxItem> {
        let at = place_after(&self.fx, &next.fx, item.at)?;
        Some(FxItem { at, ..item })
    }
}

/// The picture that a script draws for an FX (SCRIPT-FX).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FxDrawing {
    /// The name of its file.
    pub file: Text,
    /// Its settings.
    pub layer: Arc<Layer>,
    /// The Speed of its cue stack.
    pub speed: Speed,
    /// The size of the picture in cells.
    pub columns: u16,
    pub rows: u16,
    /// Where what looks random in the picture starts: equal for the same FX of the same cue.
    pub seed: u32,
    /// The layers of its cue, which its picture joins.
    pub layers: Arc<Layers>,
}

impl FxDrawing {
    /// Whether its picture comes from its step.
    pub fn follows_steps(&self) -> bool {
        self.layer.follows == Follows::Steps
    }

    /// Whether its script draws the same picture as `other`: the layers of the cue take the picture and
    /// do not change it, so a change of how a layer joins needs no new picture.
    pub fn draws_as(&self, other: &Self) -> bool {
        let Self {
            file: _,
            layer,
            speed,
            columns,
            rows,
            seed,
            layers: _,
        } = self;
        (drawn(layer), speed, columns, rows, seed)
            == (
                drawn(&other.layer),
                &other.speed,
                &other.columns,
                &other.rows,
                &other.seed,
            )
    }
}

/// What a script draws its picture from. The level, the join and what the layer gives act on the lights.
fn drawn(layer: &Layer) -> impl PartialEq + '_ {
    let Layer {
        key,
        on,
        draws,
        settings,
        colours,
        invert,
        background,
        level: _,
        join: _,
        gives: _,
        speed,
        follows,
        order,
        back,
        round,
        fade_in,
        hold,
        fade_out,
        turn,
        mirror,
        x,
        y,
        on_beat,
    } = layer;
    (
        (key, on, draws, settings, colours, invert, background),
        (speed, follows, order, back, round, fade_in, hold, fade_out),
        (turn, mirror, x, y, on_beat),
    )
}

/// An FX with a script that a press can start, and the picture that the script draws for it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FxStart {
    pub item: FxItem,
    /// Whether it is in the cue with which its cue stack starts.
    pub first: bool,
    pub drawing: Arc<FxDrawing>,
}

/// What an FX changes in time on the lights of its group.
#[derive(Debug, PartialEq, Eq)]
enum Bound {
    /// Nothing: the values of a colour are in the words of its cue.
    Still,
    /// The movement, the number of heads of the group, and each field that moves one.
    Heads(FxMove, u16, Arc<Box<[Swing]>>),
    /// 1 colour, which joins the layers of its FX.
    Colour(Arc<Layers>),
    /// The picture, which joins the layers of its cue.
    Script(Arc<FxDrawing>),
}

impl Bound {
    /// What `fx` changes, which is `item` of the plan in a cue with `layers`.
    fn of(
        layers: &Arc<Layers>,
        item: FxItem,
        (fx, speed): (&CueFx, Speed),
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        Ok(match &fx.kind {
            FxKind::Colour(_) => Self::Still,
            FxKind::Move(path) => {
                let (count, swings) = patch.bind_move(fx.group)?;
                Self::Heads(*path, count, Arc::new(swings))
            }
            FxKind::Script(script) => {
                if script.colours().iter().any(|each| each.rgb().is_none()) {
                    return Err(Refusal::OutsideTravel);
                }
                let (columns, rows) = layers.size(item.at).ok_or(Refusal::NotACommand)?;
                Self::Script(Arc::new(FxDrawing {
                    file: script.file,
                    layer: Arc::new(layer_of(script)),
                    speed,
                    columns,
                    rows,
                    seed: u32::try_from(item.cue * SEEDS + item.at).unwrap_or_default(),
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
    ) -> Result<FxList, Refusal> {
        let layers = Arc::new(Layers::bind(cue, patch)?);
        let bound = cue.fx().iter().enumerate().map(|(number, fx)| {
            let item = FxItem {
                stack,
                cue: at,
                at: number,
            };
            Ok(Self {
                item,
                own: Own::Old(Arc::new(*fx)),
                speed,
                bound: Bound::of(&layers, item, (fx, speed), patch)?,
            })
        });
        Ok(FxList::new(bound.collect::<Result<_, Refusal>>()?))
    }

    /// The FX `rows` of `cue`, and its words with what is under their pictures. `of` and `speed` are those
    /// of the cue.
    pub(crate) fn bind_rows(
        (cue, rows): (&Cue, &[RowFx]),
        of: (Option<u16>, usize),
        speed: Speed,
        patch: &Patch,
    ) -> Result<(FxList, Words), Refusal> {
        let on: Vec<FxOn<'_>> = rows.iter().map(RowFx::on).collect();
        let (lights, words) = patch.bind_fx(cue, &on)?;
        Ok((Self::of_rows(rows, lights, of, speed), words))
    }

    /// The FX `rows` on `lights`: 1 for each layer, in their order.
    fn of_rows(
        rows: &[RowFx],
        lights: FxLights,
        (stack, cue): (Option<u16>, usize),
        speed: Speed,
    ) -> FxList {
        let all = rows
            .iter()
            .filter_map(|row| Some((row.key, &**row.fx.as_ref()?)));
        let all: Vec<(u32, &Fx)> = all.collect();
        let paints: Vec<_> = lights.paints.into_iter().flatten().collect();
        let mut moving = Vec::new();
        let cells = all.iter().zip(paints).map(|((_, fx), paint)| {
            moving.push((paint.swings, paint.heads));
            (*fx, paint.cells)
        });
        let layers = Arc::new(Layers::of(cells, (lights.lights, lights.white)));
        let each = all
            .iter()
            .zip(moving)
            .flat_map(|((key, fx), (swings, heads))| {
                let swings = Arc::new(swings);
                fx.layers
                    .iter()
                    .map(move |layer| (*key, layer, Arc::clone(&swings), heads))
            });
        let each = each
            .enumerate()
            .map(|(at, (key, layer, swings, heads))| {
                let bound = match &layer.draws {
                    Draws::Move(path) if layer.on => Bound::Heads(*path, heads, swings),
                    Draws::Script(file) if layer.on => {
                        let (columns, rows) = layers.size(at).unwrap_or_default();
                        Bound::Script(Arc::new(FxDrawing {
                            file: Text::cut(file),
                            layer: Arc::new(layer.clone()),
                            speed,
                            columns,
                            rows,
                            seed: key.wrapping_mul(31).wrapping_add(layer.key),
                            layers: Arc::clone(&layers),
                        }))
                    }
                    Draws::Colour => Bound::Colour(Arc::clone(&layers)),
                    Draws::Move(_) | Draws::Script(_) => Bound::Still,
                };
                Self {
                    item: FxItem { stack, cue, at },
                    own: Own::Layer(key, Arc::new(layer.clone())),
                    speed,
                    bound,
                }
            })
            .collect();
        FxList::new(each)
    }

    /// Whether `all`, the FX of `cue`, still do the same to the same lights on `patch`.
    pub(crate) fn match_all(all: &[Self], cue: &Cue, patch: &Patch) -> bool {
        all.first().is_none_or(|first| {
            let FxItem { stack, cue: at, .. } = first.item;
            Self::bind(cue, (stack, at), first.speed, patch).is_ok_and(|fx| *fx == *all)
        })
    }

    /// The picture that a script draws for it. `None` for an FX with no script.
    pub fn drawing(&self) -> Option<&Arc<FxDrawing>> {
        match &self.bound {
            Bound::Script(drawing) => Some(drawing),
            Bound::Still | Bound::Colour(_) | Bound::Heads(..) => None,
        }
    }

    /// The layers that it joins. `None` for a movement, and for 1 colour in the old form of a cue.
    pub(crate) fn layers(&self) -> Option<&Layers> {
        match &self.bound {
            Bound::Script(drawing) => Some(&drawing.layers),
            Bound::Colour(layers) => Some(layers),
            Bound::Still | Bound::Heads(..) => None,
        }
    }

    /// Each field that its movement moves, or that shows its picture. A layer that another one hides is none.
    pub(crate) fn fields(&self, targets: Targets<'_>, mut emit: impl FnMut(Field)) {
        if let Bound::Heads(_, _, swings) = &self.bound {
            let moved = |swing: &Swing| targets.of(swing.light).get(swing.field).copied();
            swings.iter().filter_map(moved).for_each(&mut emit);
        }
        if let Some(layers) = self.layers() {
            layers.fields(self.item.at, targets, emit);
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
        let own = match &self.own {
            Own::Old(fx) => f64::from(fx.speed.get()) / 100.0,
            Own::Layer(_, layer) if layer.back => -layer.speed.units(),
            Own::Layer(_, layer) => layer.speed.units(),
        };
        own * stack
    }

    /// The part of its size that it has, from 0 to 1.
    fn size(&self) -> f64 {
        match &self.own {
            Own::Old(fx) => f64::from(fx.size.get()) / 100.0,
            Own::Layer(_, layer) => layer.level.units() / 100.0,
        }
    }

    /// Adds its movement, as it is `now`, to the values below it in `offers`, for the play with the
    /// entry `entry` (M11). Another FX adds nothing, and a light in `no_fx` does not move. `level` is the
    /// level of the item ([`Offers::item`]), and `stays` the part that the Fade out of the play leaves.
    /// Allocates nothing.
    pub fn offer(
        &self,
        now: FxNow,
        (targets, no_fx): (Targets<'_>, &BTreeSet<u32>),
        (offers, entry): (&mut Offers<'_>, usize),
        (level, stays): (u8, f64),
    ) {
        let part = now.part * stays;
        match &self.bound {
            Bound::Still | Bound::Colour(_) | Bound::Script(_) => {}
            Bound::Heads(path, count, swings) => {
                let level = f64::from(level) / f64::from(u8::MAX);
                let size = self.size() * part * level;
                let path = path_of(path);
                // the fields of a head come one after the other
                let mut last = None;
                for swing in swings.iter().filter(|swing| !no_fx.contains(&swing.light)) {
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
/// place. A layer has a key, so its place comes from 1 search. `None` for an FX that is gone. Allocates nothing.
pub(crate) fn place_after(now: &FxList, next: &FxList, at: usize) -> Option<usize> {
    if let Some(key) = now.get(at)?.own.key() {
        // the first one of 2 layers with the same key stays the first one
        let place = (now.with_key(key).iter()).position(|(_, place)| *place == at)?;
        return (next.with_key(key).get(place)).map(|(_, place)| *place);
    }
    let (now, next) = (&**now, &**next);
    let same = |(now, next): &(&LeafFx, &LeafFx)| now.own.is(&next.own);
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
        let own = &now.get(at)?.own;
        let changed = |all: &'_ [LeafFx]| start..all.len() - end;
        let equal =
            |all: &'_ [LeafFx], place: &usize| all.get(*place).is_some_and(|e| e.own.is(own));
        // the first one of 2 equal FX stays the first one
        let before = (start..at).filter(|place| equal(now, place)).count();
        let mut places = changed(next).filter(|place| equal(next, place));
        let moved = places.nth(before);
        let has_other_settings = now.len() == next.len();
        moved.or_else(|| has_other_settings.then_some(at))
    }
}

/// The settings of `script` as those of a layer. Its colours, its level and its join are for the lights, and
/// the FX has them.
fn layer_of(script: &FxScript) -> Layer {
    let text = |(name, value): (&str, &str)| (name.to_string(), value.to_string());
    Layer {
        draws: Draws::Script(script.file.as_str().to_string()),
        settings: script.settings.iter().map(text).collect(),
        colours: script.colours().to_vec(),
        speed: Real::default(),
        follows: Follows::Steps,
        turn: script.turn,
        mirror: script.mirror,
        on_beat: script.on_beat,
        ..Layer::default()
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
