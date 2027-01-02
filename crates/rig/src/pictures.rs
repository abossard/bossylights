//! Where the FX of some values run: which light is which cell of the picture, and what each channel takes
//! from it. A light has 1 FX of a cue, by the rule of the values: a place in a fixture has priority over the
//! fixture, the fixture over its groups, and between equal places the later FX counts. An FX of a cue stack that
//! the cue contains works on the same light, on the channels that the FX above it do not set.

use crate::fields::Shows;
use crate::patch::{Entry, Swing};
use crate::places::{Places, Rank};
use crate::table::coarse;
use crate::{Cells, FxLayer, LayerField, LayerLight, LayerLights, LightFields, Patch, Words};
use alloc::boxed::Box;
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::vec::Vec;
use core::num::NonZeroU8;
use engine_core::{
    Control, ControlSet, FxWhite, Light, LightNumber, Lights, Member, Property, Rgb, Setting,
};
use show::{Draws, Fx, Grid, Kind, Layer, Of, Ref};

/// An FX on its places.
#[derive(Clone, Copy, Debug)]
pub struct FxOn<'a> {
    pub on: &'a [Ref],
    pub without: &'a [Ref],
    /// What it does not set, with the place: a value or an FX above it sets this.
    pub taken: &'a [(Of, Ref)],
    /// 0 for an FX of the cue, and more for an FX of a cue stack that the cue contains. The FX come in this
    /// order.
    pub depth: usize,
    /// `false`: other values run it, and here it only keeps its channels free of what is below it.
    pub runs: bool,
    /// `None`: it stops the FX below it.
    pub fx: Option<&'a Fx>,
}

/// The FX of some values on their lights.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct FxLights {
    /// Each FX in its order: `None` for one with no light, and for one that does not run here.
    pub paints: Vec<Option<Paint>>,
    /// The layers of each light. The layers of all FX count on, from 0.
    pub lights: LayerLights,
    /// What is under the pictures on each light, in the order of the lights.
    pub under: Vec<(LightNumber, Light)>,
    /// Each head with a picture and no dimmer, with each light whose dimmer opens for it, both in order.
    pub opened_for: Vec<(u32, u32)>,
    /// White for each light with a colour whose FX moves its intensity and not its colour. It shows while
    /// nothing gives the light a colour.
    pub white: Words,
    /// The lights where No FX has the priority.
    pub stopped: BTreeSet<u32>,
}

/// An FX on its lights.
#[derive(Debug, PartialEq, Eq)]
pub struct Paint {
    /// The number of its first layer.
    pub first: usize,
    pub cells: Cells,
    /// The lights that its movements move, and how many lights it has.
    pub swings: Box<[Swing]>,
    pub heads: u16,
}

/// The rows and columns of a picture, and the cell of each light, an index.
struct Board {
    columns: u32,
    rows: u32,
    cells: Vec<(LightNumber, usize)>,
}

/// A fixture of an FX, or a part of 1: its lights row by row, and the light of the fixture itself, which
/// has the cell of the first one.
struct Tile {
    /// With the part of each light.
    lights: Vec<(LightNumber, Ref)>,
    own: Option<LightNumber>,
    columns: usize,
}

const WHITE: Light = Light {
    colour: Some(Rgb {
        red: u16::MAX,
        green: u16::MAX,
        blue: u16::MAX,
    }),
    ..Light::DARK
};
/// More lights than this are a wall, as a pixel panel is.
const WALL: usize = 32;
/// The file of the shape that a shutter can show.
const STROBE: &str = "shapestrobe.js";
/// The control of the configuration for the shutter.
const SHUTTER: u8 = 25;
/// The setting of the shape Strobe with its flashes in 1 beat, and the first value of it.
const FLASHES: (&str, u8) = ("flashes", 4);

impl Tile {
    fn rows(&self) -> usize {
        self.lights.len().div_ceil(self.columns.max(1))
    }

    fn is_wall(&self) -> bool {
        self.lights.len() > WALL || (self.rows() > 1 && self.columns > 1)
    }
}

impl FxLights {
    /// The FX change no channel of `taken`. `lit` says which lights have an intensity of their own in the
    /// values.
    pub fn of(
        patch: &Patch,
        all: &[FxOn<'_>],
        mut taken: BTreeSet<u32>,
        lit: impl Fn(LightNumber) -> bool,
    ) -> Self {
        let places = Places::of(patch);
        let boards: Vec<Option<Board>> = (all.iter())
            .map(|place| Some(board(patch, &places, place.on, place.fx?)))
            .collect();
        let owners = owners(&places, all);
        let is_off = |number: usize| all.get(number).is_some_and(|place| place.fx.is_none());
        let stopped = (owners.iter()).filter(|(_, number)| is_off(**number));
        let mut bound = Self {
            stopped: stopped.map(|((light, _), _)| *light).collect(),
            ..Self::default()
        };
        let mut under: BTreeMap<u32, (LightNumber, Light)> = BTreeMap::new();
        let mut first = 0;
        let mut white_lights = Vec::new();
        for (number, (place, board)) in all.iter().zip(&boards).enumerate() {
            let (Some(fx), Some(board)) = (place.fx, board) else {
                bound.paints.push(None);
                continue;
            };
            let taken_of = taken_of(&places, place.taken);
            let mut cells = Vec::new();
            let mut white = false;
            let mut swings = Vec::new();
            // a movement goes through the heads in the order of the grid, row by row
            let mut heads = board.cells.clone();
            heads.sort_by_key(|(_, cell)| *cell);
            for (head, &(light, cell)) in (0..).zip(&heads) {
                let Some(fields) = patch.fields(light) else {
                    continue;
                };
                if owners.get(&(light.index(), place.depth)) != Some(&number) {
                    continue;
                }
                let gone = taken_of.get(&light.index()).map_or(&[][..], Vec::as_slice);
                let drives = fx.drives.iter().filter(|of| !gone.contains(of));
                let drives: Vec<Of> = drives.copied().collect();
                let own: Vec<LayerField> = (fields.driven(&drives))
                    .filter(|(at, _)| taken.insert(coarse(*at)))
                    .map(|(_, field)| field)
                    .collect();
                if fx.layers.iter().any(moves) && !gone.contains(&Of::Position) {
                    swings.extend(patch.swings_of(light, head, &mut taken));
                }
                // also a head whose intensity is the dimmer of its fixture
                let is_alone = drives.contains(&Of::Intensity) && !drives.contains(&Of::Colour);
                if place.runs && is_alone && fields.shows(Property::Colour) {
                    white_lights.push((light, WHITE));
                }
                if own.is_empty() {
                    continue;
                }
                let flashes = flash(fx, fields);
                let values = below(&drives, fields, &own, flashes, lit(light));
                under
                    .entry(light.index())
                    .and_modify(|(_, above)| {
                        *above = joined(above, values, patch.controls().parts())
                    })
                    .or_insert((light, values));
                if !place.runs {
                    continue;
                }
                let layers: Vec<FxLayer> = (first..)
                    .zip(&fx.layers)
                    .filter(|(_, layer)| layer.on && !moves(layer))
                    .map(|(fx, layer)| FxLayer {
                        fx,
                        cell,
                        still: flashes.is_some() && is_strobe(layer),
                    })
                    .collect();
                white |= fields.has_white();
                let place = bound.lights.push(LayerLight {
                    light: light.index(),
                    white: if fields.has_white() {
                        fx.white
                    } else {
                        FxWhite::Rgb
                    },
                    layers: &layers,
                    fields: &own,
                });
                cells.push((place, cell));
            }
            if !place.runs {
                bound.paints.push(None);
                continue;
            }
            bound.paints.push(Some(Paint {
                first,
                cells: Cells {
                    columns: u16::try_from(board.columns).unwrap_or(u16::MAX),
                    rows: u16::try_from(board.rows).unwrap_or(u16::MAX),
                    white,
                    lights: cells.into(),
                },
                swings: swings.into(),
                heads: u16::try_from(board.cells.len()).unwrap_or(u16::MAX),
            }));
            first += fx.layers.len();
        }
        bound.opened_for = open_shared_dimmers(patch, &mut under, lit);
        bound.under = under.into_values().collect();
        white_lights.sort_unstable_by_key(|(light, _)| light.index());
        bound.white = patch.words_of(&white_lights);
        bound
    }
}

/// Opens the dimmer that the heads of a fixture share, when an FX gives them light: it is on another light of
/// the fixture. A dimmer with a value of its own keeps it. Gives [`FxLights::opened_for`].
fn open_shared_dimmers(
    patch: &Patch,
    under: &mut BTreeMap<u32, (LightNumber, Light)>,
    lit: impl Fn(LightNumber) -> bool,
) -> Vec<(u32, u32)> {
    let mut opened_for = Vec::new();
    let dims = |light| (patch.fields(light)).is_some_and(|own| own.shows(Property::Intensity));
    for heads in patch.fixture_lights() {
        let needs_it = |(light, values): &(LightNumber, Light)| {
            values.intensity == Some(u16::MAX) && !dims(*light)
        };
        let dark = under.range(heads.clone()).filter(|(_, own)| needs_it(own));
        let dark: Vec<u32> = dark.map(|(head, _)| *head).collect();
        if dark.is_empty() {
            continue;
        }
        let open = Light {
            intensity: Some(u16::MAX),
            ..Light::DARK
        };
        for light in heads.filter_map(|index| LightNumber::new(index, Lights::MOST)) {
            if dims(light) && !lit(light) {
                under.entry(light.index()).or_insert((light, open));
                opened_for.extend(dark.iter().map(|head| (*head, light.index())));
            }
        }
    }
    opened_for.sort_unstable();
    opened_for
}

const fn moves(layer: &Layer) -> bool {
    matches!(layer.draws, Draws::Move(_))
}

fn is_strobe(layer: &Layer) -> bool {
    matches!(&layer.draws, Draws::Script(file) if file == STROBE)
}

/// The setting of the shutter for a layer with the shape Strobe, on a light with a shutter: it flashes
/// faster than the DMX values change. The FX of a picture on the shutter stays as it is.
fn flash(fx: &Fx, fields: &LightFields) -> Option<(Control, Setting)> {
    let shutter = Control::new(SHUTTER)?;
    let strobe = (fx.layers.iter()).find(|layer| layer.on && is_strobe(layer))?;
    if fx.drives.contains(&Of::Control(shutter)) || !fields.has_shutter(shutter) {
        return None;
    }
    let (name, usual) = FLASHES;
    let own = strobe.settings.get(name).and_then(|own| own.parse().ok());
    // 8 flashes in 1 beat, the most of the shape, are the fastest ones of the shutter
    let amount = match own.unwrap_or(usual) {
        0 | 1 => 64,
        2 | 3 => 128,
        4..8 => 191,
        8.. => u8::MAX,
    };
    let step = NonZeroU8::MIN;
    Some((shutter, Setting::In { step, amount }))
}

/// What a light has under the picture of an FX with `drives`, which sets `own` on it: black, and each control that the
/// picture moves at 0 %. An FX that gives light opens a light with no intensity of its own.
fn below(
    drives: &[Of],
    fields: &LightFields,
    own: &[LayerField],
    flashes: Option<(Control, Setting)>,
    is_lit: bool,
) -> Light {
    let mut light = Light::DARK;
    if own
        .iter()
        .any(|field| matches!(field.shows, Shows::Colour(_) | Shows::Wheel(_)))
    {
        light.colour = Some(Rgb::BLACK);
    }
    let mut gives_light = light.colour.is_some();
    for drive in drives {
        if let Of::Control(control) = *drive
            && fields.shows(Property::Control(control))
        {
            light.controls.set(control, Some(Setting::Amount(0)));
            gives_light |= fields.is_lit_by_intensity(Property::Control(control))
                || fields.is_a_colour(control);
        }
    }
    if let Some((shutter, setting)) = flashes {
        light.controls.set(shutter, Some(setting));
    }
    if drives.contains(&Of::Intensity) {
        light.intensity = Some(0);
    } else if gives_light && !is_lit {
        light.intensity = Some(u16::MAX);
    }
    light
}

/// What a light has under the pictures of 2 FX: `above` wins over `below`. The light is open at 100 % only when
/// no picture sets its intensity.
fn joined(above: &Light, below: Light, parts: ControlSet) -> Light {
    let intensity = [above.intensity, below.intensity]
        .into_iter()
        .flatten()
        .min();
    Light {
        intensity,
        ..with_under(below, above, parts)
    }
}

/// `values` with what is `under` a picture in place of its own. A colour is complete: it takes the place of the
/// controls `parts` too.
pub(crate) fn with_under(values: Light, under: &Light, parts: ControlSet) -> Light {
    let mut light = values;
    if under.colour.is_some() {
        light = light.with(Property::Colour, under);
        light.controls = light.controls.without(parts);
    }
    if under.intensity.is_some() {
        light = light.with(Property::Intensity, under);
    }
    for control in under.controls.held().iter() {
        light = light.with(Property::Control(control), under);
    }
    light
}

/// What each light has of `taken`.
fn taken_of(places: &Places<'_>, taken: &[(Of, Ref)]) -> BTreeMap<u32, Vec<Of>> {
    let mut all: BTreeMap<u32, Vec<Of>> = BTreeMap::new();
    for (of, on) in taken {
        for (light, _) in lights_of(places, *on) {
            all.entry(light.index()).or_default().push(*of);
        }
    }
    all
}

/// The number of the FX that each light has at each depth ([`FxOn::depth`]).
pub(crate) fn owners(places: &Places<'_>, all: &[FxOn<'_>]) -> BTreeMap<(u32, usize), usize> {
    let mut owners: BTreeMap<(u32, usize), (Rank, usize)> = BTreeMap::new();
    for (number, place) in all.iter().enumerate() {
        let gone: BTreeSet<u32> = (place.without.iter())
            .flat_map(|on| lights_of(places, *on))
            .map(|(light, _)| light.index())
            .collect();
        for on in place.on {
            let rank = places.rank(*on);
            for (light, _) in lights_of(places, *on) {
                let light = light.index();
                let at = (light, place.depth);
                let is_lower = |(own, _): &(Rank, usize)| *own <= rank;
                if !gone.contains(&light) && owners.get(&at).is_none_or(is_lower) {
                    owners.insert(at, (rank, number));
                }
            }
        }
    }
    (owners.into_iter())
        .map(|(at, (_, number))| (at, number))
        .collect()
}

/// Each light of `on`, with its fixture.
pub(crate) fn lights_of<'a>(places: &Places<'a>, on: Ref) -> Vec<(LightNumber, &'a Entry)> {
    let fixtures = places.fixtures(on).unwrap_or_default();
    (fixtures.into_iter())
        .filter_map(|of| places.fixture(of).ok())
        .flat_map(|(entry, lights)| {
            (lights.into_iter()).filter_map(move |at| Some((light_at(entry, at)?, entry)))
        })
        .collect()
}

fn light_at(entry: &Entry, at: usize) -> Option<LightNumber> {
    let index = entry.first.index().checked_add(u32::try_from(at).ok()?)?;
    LightNumber::new(index, Lights::MOST)
}

/// The board of `fx` on `on`: the grid of the FX, the grid that the operator gave a group, or
/// [`arranged`].
fn board(patch: &Patch, places: &Places<'_>, on: &[Ref], fx: &Fx) -> Board {
    let tiles = tiles(patch, places, on);
    if let Some(grid) = &fx.grid {
        return own_board(tiles, grid);
    }
    let group = match on {
        [
            Ref {
                kind: Kind::Group,
                id,
                part: None,
            },
        ] => patch.arranged_group(*id),
        _ => None,
    };
    let own = group.and_then(|group| patch.cells(group).ok());
    let Some((cells, lights)) = own else {
        return arranged(tiles);
    };
    let light = |(light, cell)| Some((LightNumber::new(light, Lights::MOST)?, cell));
    Board {
        columns: cells.columns.into(),
        rows: cells.rows.into(),
        cells: lights.into_iter().filter_map(light).collect(),
    }
}

/// The grid that the operator gave the group `group`, for an FX of its own. `None` for a group with no grid: its
/// members have the same board.
pub(crate) fn grid_of(patch: &Patch, places: &Places<'_>, group: u32) -> Option<Grid> {
    let (cells, lights) = patch.cells(patch.arranged_group(group)?).ok()?;
    let lights: BTreeMap<u32, usize> = lights.into_iter().collect();
    let tiles = tiles(patch, places, &[Ref::new(Kind::Group, group)]);
    let cell = |(light, of): &(LightNumber, Ref)| {
        let cell = lights.get(&light.index())?;
        Some((*of, u32::try_from(*cell).ok()?))
    };
    Some(Grid {
        columns: cells.columns,
        rows: cells.rows,
        cells: (tiles.iter().flat_map(|tile| &tile.lights))
            .filter_map(cell)
            .collect(),
    })
}

fn tiles(patch: &Patch, places: &Places<'_>, on: &[Ref]) -> Vec<Tile> {
    let mut seen = BTreeSet::new();
    let fixtures = on
        .iter()
        .flat_map(|on| places.fixtures(*on).unwrap_or_default());
    fixtures
        .filter(|of| seen.insert(*of))
        .filter_map(|of| {
            let (entry, lights) = places.fixture(of).ok()?;
            let parts = places.inside(of);
            let member = Member::Fixture {
                fixture: entry.number,
            };
            let pixels = patch.pixels(member).ok()?;
            let named = lights.iter().enumerate().filter_map(|(at, light)| {
                Some((
                    light_at(entry, *light)?,
                    parts.get(at).copied().unwrap_or(of),
                ))
            });
            let mut lights: Vec<_> = named.collect();
            if of.part.is_some() {
                return Some(Tile {
                    lights,
                    own: None,
                    columns: 1,
                });
            }
            let own = (pixels.own > 0 && lights.len() > 1).then(|| lights.remove(0).0);
            Some(Tile {
                lights,
                own,
                columns: pixels.columns as usize,
            })
        })
        .collect()
}

/// Puts `tiles` on 1 picture. Bars of 1 length stand below each other. A wall gives its size to the picture, and
/// the others take the cells at their place beside it. All else is 1 line.
fn arranged(tiles: Vec<Tile>) -> Board {
    let count = |tile: &Tile| tile.lights.len();
    let total: usize = tiles.iter().map(count).sum();
    let wall = (tiles.iter().enumerate())
        .filter(|(_, tile)| tile.is_wall())
        .max_by_key(|(at, tile)| (count(tile), usize::MAX - at));
    // the lines of 1 wall can be fixtures of their own
    let is_line = |tile: &Tile| {
        let columns = wall.filter(|(_, wall)| wall.rows() == 1);
        tile.rows() == 1 && columns.is_some_and(|(_, wall)| wall.columns == tile.columns)
    };
    let lines = tiles.iter().filter(|tile| is_line(tile)).count();
    let first = tiles.first().map_or(0, |tile| tile.columns);
    let bars = first > 1 && (tiles.iter()).all(|tile| tile.columns == first && tile.rows() == 1);
    let (columns, rows) = match wall {
        Some((_, wall)) => (wall.columns, wall.rows().max(lines)),
        None if bars => (first, tiles.len()),
        None => (total, 1),
    };
    let own = wall.map(|(at, _)| at);
    let in_walls: usize = tiles.iter().filter(|tile| tile.is_wall()).map(count).sum();
    let rest = (total - in_walls).max(1);
    let mut next = 0;
    let mut line = 0;
    let mut cells = Vec::new();
    for (number, tile) in tiles.iter().enumerate() {
        let start = cells.len();
        let above = line * columns;
        line += usize::from(is_line(tile));
        for (at, (light, _)) in tile.lights.iter().enumerate() {
            let cell = match own {
                Some(own) if own == number && lines == 0 => at,
                Some(_) if is_line(tile) => above + at,
                Some(_) if tile.is_wall() => {
                    let (x, y) = (at % tile.columns, at / tile.columns);
                    let x = (2 * x + 1) * columns / (2 * tile.columns);
                    (2 * y + 1) * rows / (2 * tile.rows()) * columns + x
                }
                Some(_) => {
                    let x = (2 * next + 1) * columns / (2 * rest);
                    next += 1;
                    rows / 2 * columns + x.min(columns.saturating_sub(1))
                }
                None => {
                    next += 1;
                    next - 1
                }
            };
            cells.push((*light, cell));
        }
        let cell = cells.get(start).map_or(0, |(_, cell)| *cell);
        cells.extend(tile.own.map(|own| (own, cell)));
    }
    Board {
        columns: u32::try_from(columns.max(1)).unwrap_or(u32::MAX),
        rows: u32::try_from(rows.max(1)).unwrap_or(u32::MAX),
        cells,
    }
}

/// The board that the operator arranged. A light with no cell takes the next free one.
fn own_board(tiles: Vec<Tile>, grid: &Grid) -> Board {
    let columns = usize::from(grid.columns).max(1);
    let own: BTreeMap<Ref, u32> = grid.cells.iter().copied().collect();
    let mut used: BTreeSet<usize> = own.values().map(|cell| *cell as usize).collect();
    let mut cells = Vec::new();
    for tile in &tiles {
        let start = cells.len();
        for (light, of) in &tile.lights {
            let whole = Ref { part: None, ..*of };
            let alone = (tile.lights.len() == 1).then(|| own.get(&whole)).flatten();
            let cell = own.get(of).or(alone).map(|cell| *cell as usize);
            let cell = cell.unwrap_or_else(|| {
                let free = (0..).find(|cell| !used.contains(cell)).unwrap_or(0);
                used.insert(free);
                free
            });
            cells.push((*light, cell));
        }
        let cell = cells.get(start).map_or(0, |(_, cell)| *cell);
        cells.extend(tile.own.map(|own| (own, cell)));
    }
    let last = cells.iter().map(|(_, cell)| cell / columns + 1).max();
    let rows = usize::from(grid.rows).max(last.unwrap_or(1)).max(1);
    Board {
        columns: u32::try_from(columns).unwrap_or(u32::MAX),
        rows: u32::try_from(rows).unwrap_or(u32::MAX),
        cells,
    }
}
