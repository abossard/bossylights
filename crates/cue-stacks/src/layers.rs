//! How the layers of FX join (FX-LAYERS): each layer of a row of FX joins the layers before it.
//! [`Layers`] is the one owner of this join, and its 2 readers get the same picture: what goes out
//! ([`Layers::offsets`]), and the FX preview ([`Layers::preview`]). [`rig::FxLights`] says which
//! layers a light shows, and [`FxJoin::of`] joins 2 values.

use alloc::boxed::Box;
use alloc::collections::BTreeSet;
use alloc::vec::Vec;
use engine_core::{Field, FxGives, FxJoin, FxWhite, InFade, Percent, Rgb};
use rig::{Cells, FxLayer, LayerField, LayerLight, LayerLights, Shows, Targets, WheelTake, Words};
use show::{Draws, Fx};

const BLACK: Rgb = Rgb {
    red: 0,
    green: 0,
    blue: 0,
};

/// The layers of some FX, bound to the lights that show them.
#[derive(Debug, PartialEq, Eq)]
pub struct Layers {
    /// Each layer of the FX, one FX after the other.
    all: Box<[Layer]>,
    lights: LayerLights,
    /// The white of each light that has no colour of its own ([`rig::FxLights`]).
    pub(crate) white: Words,
}

/// How a layer of an FX joins.
#[derive(Debug, PartialEq, Eq)]
struct Layer {
    join: FxJoin,
    size: Percent,
    white: FxWhite,
    /// `None` for a layer after the first one of its FX: they share the cells.
    cells: Option<Cells>,
    /// It changes how bright the colour of the light is, not the colour.
    dims: bool,
    /// It is the lowest brightness of an FX that has no colour: the brightness shows on white.
    on_white: bool,
    /// It has no picture: each light shows this colour.
    fill: Option<[u8; 3]>,
    /// The colour in place of the picture on a light whose shutter flashes.
    still: [u8; 3],
}

/// A light with a colour wheel for the layers of an FX.
pub(crate) struct Turn<'a> {
    /// The light, an index.
    pub light: u32,
    /// The field of the wheel.
    pub wheel: (Field, &'a WheelTake),
    /// The dimmer that the brightness of the colour scales, with its dark word. `None` when the
    /// layers give the intensity themselves.
    pub shade: Option<(Field, u16)>,
    pub colour: Rgb,
    /// How bright the colour is, from 0 to 1.
    pub brightness: f64,
}

/// The joined picture on the cells of a group, as an operator sees it.
pub struct Preview {
    pub cells: Vec<[u8; 3]>,
    /// The white of each cell, when a light of the group has a white of its own.
    pub white: Vec<u8>,
}

/// The picture of an FX of a cue, and the part of it that shows, from 0 to 1. An FX with no picture yet is
/// black, and one that does not run has the part 0.
pub type Picture<'a> = (&'a [[u8; 3]], InFade<f64>);

impl Layers {
    /// The layers of `all`, the FX of some values one after the other, each with its cells, on `lights`.
    pub(crate) fn of<'a>(
        all: impl IntoIterator<Item = (&'a Fx, Cells)>,
        (lights, white): (LayerLights, Words),
    ) -> Self {
        let each = all.into_iter().flat_map(|(fx, cells)| {
            let mut cells = Some(cells);
            let draws = |layer: &show::Layer| layer.on && !matches!(layer.draws, Draws::Move(_));
            let lowest = fx.layers.iter().position(draws);
            let colour_of = |layer| draws(layer) && layer.gives == FxGives::Colour;
            let no_colour = !fx.layers.iter().any(colour_of);
            fx.layers.iter().enumerate().map(move |(at, layer)| {
                let still = colour(layer, 0);
                Layer {
                    // the lowest layer has nothing below it
                    join: if at == 0 { FxJoin::Normal } else { layer.join },
                    size: percent(layer.level),
                    white: fx.white,
                    cells: cells.take(),
                    dims: layer.gives == FxGives::Brightness,
                    on_white: no_colour && lowest == Some(at),
                    fill: (layer.draws == Draws::Colour).then_some(still),
                    still,
                }
            })
        });
        Self {
            all: each.collect(),
            lights,
            white,
        }
    }

    /// [`LayerLights::have_intensity`].
    pub(crate) fn have_intensity(&self) -> bool {
        self.lights.have_intensity()
    }

    /// The columns and the rows of the picture that the FX `at` draws.
    pub(crate) fn size(&self, at: usize) -> Option<(u16, u16)> {
        let Cells { columns, rows, .. } = self.cells(at)?;
        Some((*columns, *rows))
    }

    /// The cells of the FX that has the layer `at`.
    fn cells(&self, at: usize) -> Option<&Cells> {
        let mut before = self.all.get(..=at)?.iter().rev();
        before.find_map(|layer| layer.cells.as_ref())
    }

    /// Each field that shows the layer of the FX `at`.
    pub(crate) fn fields(&self, at: usize, targets: Targets<'_>, mut emit: impl FnMut(Field)) {
        let has = |light: &LayerLight<'_>| light.layers.iter().any(|layer| layer.fx == at);
        for light in self.lights.iter().filter(has) {
            let own = targets.of(light.light);
            for LayerField { place, .. } in light.fields {
                if let Some(field) = own.get(*place) {
                    emit(*field);
                }
            }
        }
    }

    /// Each light that shows layers, with the fields that show them.
    pub(crate) fn each(&self, mut emit: impl FnMut(u32, &[LayerField])) {
        for light in self.lights.iter() {
            emit(light.light, light.fields);
        }
    }

    /// The layers of `layers` over the value `below`, from the lowest to the highest: the part of each
    /// one that shows, and the value before and after `join` puts it on.
    fn fold<'a, T: Copy + 'a>(
        &'a self,
        layers: &'a [FxLayer],
        below: T,
        picture: &'a impl Fn(usize) -> Picture<'a>,
        join: fn(&Layer, T, [u8; 3]) -> T,
    ) -> impl Iterator<Item = (InFade<f64>, T, T)> + 'a {
        layers.iter().scan(below, move |value, layer| {
            let (cells, part) = picture(layer.fx);
            let own = self.all.get(layer.fx)?;
            let cell = own.fill.or(layer.still.then_some(own.still));
            let cell = cell.or_else(|| cells.get(layer.cell).copied());
            let before = *value;
            *value = join(own, before, cell.unwrap_or_default());
            Some((part, before, *value))
        })
    }

    /// The colour of a light with `layers` over black, as [`Self::fold`] gives it. The layers that give
    /// a colour join, those that give a brightness join apart from 100%, and the brightness dims the
    /// colour.
    fn colours<'a>(
        &'a self,
        layers: &'a [FxLayer],
        picture: &'a impl Fn(usize) -> Picture<'a>,
    ) -> impl Iterator<Item = (InFade<f64>, Rgb, Rgb)> + 'a {
        let joined = self.fold(layers, (BLACK, u16::MAX), picture, Layer::paint);
        joined.map(|(part, before, after)| (part, dimmed(before), dimmed(after)))
    }

    /// What the layers add to the word of their cue on each field, in 16 bits: a layer in a fade adds a part
    /// of its step. With no fade, all fields of a light share 1 join of its layers. `picture` gives that of the
    /// FX at a place of the cue. A light in `no_fx` has no layers, and nobody sees a field for which `hidden` holds.
    /// Allocates nothing.
    pub fn offsets<'a>(
        &'a self,
        picture: &'a impl Fn(usize) -> Picture<'a>,
        (targets, no_fx): (Targets<'_>, &BTreeSet<u32>),
        hidden: impl Fn(Field) -> bool,
        mut emit: impl FnMut(Field, InFade<i32>),
    ) {
        for light in (self.lights.iter()).filter(|light| !no_fx.contains(&light.light)) {
            let fields = targets.of(light.light);
            let shown = |at: &LayerField| fields.get(at.place).copied().filter(|at| !hidden(*at));
            if !light.fields.iter().any(|at| shown(at).is_some()) {
                continue;
            }
            let colours = || self.colours(light.layers, picture);
            let colour = whole(BLACK, colours());
            for at in light.fields {
                let Some(field) = shown(at) else {
                    continue;
                };
                let of_colour = |word: &dyn Fn(Rgb) -> u16| match colour {
                    Some(colour) => between(word(BLACK), word(colour)),
                    None => step(colours(), word),
                };
                let by = match &at.shows {
                    Shows::Colour(mix) => of_colour(&|value| mix.word(value, light.white)),
                    Shows::Dimmer(dimmer) => of_colour(&|value| dimmer.word(brightest(value))),
                    Shows::Amount(amount) if amount.jumps && colour.is_none() => {
                        let at_once = |(part, before, after): (InFade<f64>, _, _)| {
                            let whole = |part: f64| if part > 0.0 { 1.0 } else { 0.0 };
                            let (now, to) = (whole(part.now), whole(part.to));
                            (InFade { now, to }, before, after)
                        };
                        step(colours().map(at_once), |value| {
                            amount.word(brightest(value))
                        })
                    }
                    Shows::Amount(amount) => of_colour(&|value| amount.word(brightest(value))),
                    // no picture adds to them: [`Self::turns`] sets them after the words
                    Shows::Shade(_) | Shows::Wheel(_) => continue,
                };
                emit(field, by);
            }
        }
    }

    /// Each light that has a colour wheel for its layers, outside `no_fx`, with the joined colour
    /// that they have now.
    pub(crate) fn turns<'a>(
        &'a self,
        picture: &'a impl Fn(usize) -> Picture<'a>,
        (targets, no_fx): (Targets<'_>, &BTreeSet<u32>),
        mut emit: impl FnMut(Turn<'_>),
    ) {
        for light in (self.lights.iter()).filter(|light| !no_fx.contains(&light.light)) {
            let fields = targets.of(light.light);
            let of = |at: &LayerField| fields.get(at.place).copied();
            let wheel = (light.fields.iter()).find_map(|at| match &at.shows {
                Shows::Wheel(take) => Some((of(at)?, take)),
                Shows::Colour(_) | Shows::Dimmer(_) | Shows::Amount(_) | Shows::Shade(_) => None,
            });
            let Some(wheel) = wheel else {
                continue;
            };
            let shade = (light.fields.iter()).find_map(|at| match &at.shows {
                Shows::Shade(dimmer) => Some((of(at)?, dimmer.word(0))),
                Shows::Colour(_) | Shows::Dimmer(_) | Shows::Amount(_) | Shows::Wheel(_) => None,
            });
            let colours = self.colours(light.layers, picture);
            let colour = colours.fold(
                BLACK,
                |below, (part, _, after)| {
                    if part.now > 0.0 { after } else { below }
                },
            );
            emit(Turn {
                light: light.light,
                wheel,
                shade,
                colour,
                brightness: f64::from(brightest(colour)) / f64::from(u16::MAX),
            });
        }
    }

    /// The joined picture of the whole cue on the cells of the FX `at`, with no fade. The most that
    /// the layers can give a light shows as 100%, so the intensity of the cue and the size of the
    /// layer that gives it do not act on the picture.
    /// A cell shows the script alone when its light shows no layer.
    pub fn preview<'a>(&'a self, at: usize, picture: &'a impl Fn(usize) -> Picture<'a>) -> Preview {
        let (own, _) = picture(at);
        let (Some(layer), Some(grid)) = (self.all.get(at), self.cells(at)) else {
            return Preview {
                cells: own.to_vec(),
                white: Vec::new(),
            };
        };
        let has_white = grid.white;
        let white = if has_white { layer.white } else { FxWhite::Rgb };
        let mut shown: Vec<[u16; 4]> = (own.iter()).map(|cell| white.of(cell.map(wide))).collect();
        let lights: Vec<_> = (self.lights.iter())
            .map(|light| self.shown(&light, picture))
            .collect();
        for (light, cell) in &grid.lights {
            if let (Some(cell), Some(light)) = (shown.get_mut(*cell), lights.get(*light)) {
                *cell = *light;
            }
        }
        let byte = |part: u16| part.to_be_bytes()[0];
        Preview {
            cells: (shown.iter())
                .map(|[red, green, blue, white]| {
                    [red, green, blue].map(|part| byte(part.saturating_add(*white)))
                })
                .collect(),
            white: (shown.iter().filter(|_| has_white))
                .map(|[.., white]| byte(*white))
                .collect(),
        }
    }

    /// The red, green, blue and white of `light` with all its layers.
    fn shown<'a>(
        &'a self,
        light: &LayerLight<'a>,
        picture: &'a impl Fn(usize) -> Picture<'a>,
    ) -> [u16; 4] {
        let colours = self.colours(light.layers, picture);
        let Rgb { red, green, blue } = colours.last().map_or(BLACK, |(.., colour)| colour);
        light.white.of([red, green, blue])
    }
}

impl Layer {
    /// The colour and the brightness of a light with this layer over those below it.
    fn paint(&self, (below, bright): (Rgb, u16), cell: [u8; 3]) -> (Rgb, u16) {
        if self.dims {
            let below = if self.on_white { Rgb::WHITE } else { below };
            return (below, self.intensity(bright, cell));
        }
        let [red, green, blue] = cell.map(wide);
        let colour = Rgb {
            red: self.join.of(below.red, red, self.size),
            green: self.join.of(below.green, green, self.size),
            blue: self.join.of(below.blue, blue, self.size),
        };
        (colour, bright)
    }

    /// The brightness with this layer over the brightness `below`.
    fn intensity(&self, below: u16, cell: [u8; 3]) -> u16 {
        self.join.of(below, brightness(cell), self.size)
    }
}

/// The colour at the brightness `bright`.
fn dimmed((colour, bright): (Rgb, u16)) -> Rgb {
    let part = |part: u16| {
        let part = u32::from(part) * u32::from(bright) / u32::from(u16::MAX);
        u16::try_from(part).unwrap_or(u16::MAX)
    };
    Rgb {
        red: part(colour.red),
        green: part(colour.green),
        blue: part(colour.blue),
    }
}

/// The colour `at` of `layer`, or its first one, as its script gets it.
pub(crate) fn colour(layer: &show::Layer, at: usize) -> [u8; 3] {
    let own = layer.colours.get(at).or(layer.colours.first());
    let rgb = own.and_then(|own| own.rgb()).unwrap_or(BLACK);
    let whole = [rgb.red, rgb.green, rgb.blue].map(|part| part.to_be_bytes()[0]);
    if layer.invert {
        whole.map(|part| u8::MAX - part)
    } else {
        whole
    }
}

/// `level` to the nearest percent.
fn percent(level: engine_core::Real) -> Percent {
    let level = (level.units() + 0.5) as u8;
    Percent::try_from(level).unwrap_or(Percent::MOST)
}

/// The brightest part of a colour.
fn brightest(colour: Rgb) -> u16 {
    colour.red.max(colour.green).max(colour.blue)
}

/// `byte` in 16 bits.
fn wide(byte: u8) -> u16 {
    u16::from_be_bytes([byte; 2])
}

/// The brightness of a cell, in 16 bits, as the grey of QLC+.
fn brightness(cell: [u8; 3]) -> u16 {
    let [red, green, blue] = cell.map(|part| u32::from(wide(part)));
    let grey = (299 * red + 587 * green + 114 * blue + 500) / 1000;
    u16::try_from(grey).unwrap_or(u16::MAX)
}

/// The value with all layers over `below`. `None` while a layer is in a fade.
fn whole<T>(below: T, joined: impl IntoIterator<Item = (InFade<f64>, T, T)>) -> Option<T> {
    let mut joined = joined.into_iter();
    joined.try_fold(below, |_, (InFade { now, to }, _, after)| {
        (now == 1.0 && to == 1.0).then_some(after)
    })
}

/// The way from the word `below` to the word `whole`, with no fade.
fn between(below: u16, whole: u16) -> InFade<i32> {
    InFade::from(i32::from(whole) - i32::from(below))
}

/// How far the parts of the layers move the word that `word` gives for a value.
fn step<T: Copy>(
    joined: impl Iterator<Item = (InFade<f64>, T, T)>,
    word: impl Fn(T) -> u16,
) -> InFade<i32> {
    let mut all = InFade::from(0.0);
    for (part, before, after) in joined {
        let step = f64::from(word(after)) - f64::from(word(before));
        all.now += part.now * step;
        all.to += part.to * step;
    }
    // a cast cuts the decimals
    let whole = |by: f64| (by + 0.5_f64.copysign(by)) as i32;
    InFade {
        now: whole(all.now),
        to: whole(all.to),
    }
}
