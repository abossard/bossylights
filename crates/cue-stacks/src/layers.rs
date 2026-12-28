//! How the layers of a cue join (FX-LAYERS): each FX of a cue is a layer over the FX before it and
//! the values of the cue. [`Layers`] is the one owner of this join, and its 2 readers get the same
//! picture: what goes out ([`Layers::offsets`]), and the FX preview ([`Layers::preview`]). The patch
//! says which layers a light shows ([`Patch::bind_layers`]), and [`FxJoin::of`] joins 2 values.

use alloc::boxed::Box;
use alloc::vec::Vec;
use core::array;
use core::mem::{size_of, size_of_val};
use engine_core::{Cue, Field, FxJoin, FxKind, FxScript, FxWhite, InFade, Percent, Refusal, Rgb};
use rig::{Cells, FxLayer, LayerField, LayerLight, LayerLights, Patch, Shows, Targets};

const BLACK: Rgb = Rgb {
    red: 0,
    green: 0,
    blue: 0,
};

/// The layers of a cue, bound to the lights that show them.
#[derive(Debug, PartialEq, Eq)]
pub struct Layers {
    /// Each FX of the cue: `None` for one with no script.
    scripts: Box<[Option<Layer>]>,
    lights: LayerLights,
}

/// A script as a layer.
#[derive(Debug, PartialEq, Eq)]
struct Layer {
    join: FxJoin,
    size: Percent,
    white: FxWhite,
    cells: Cells,
}

/// The joined picture on the cells of a group, as an operator sees it.
pub struct Preview {
    pub cells: Vec<[u8; 3]>,
    /// The white of each cell, when a light of the group has a white of its own.
    pub white: Vec<u8>,
}

/// The picture of each FX of a cue, and the part of it that shows, from 0 to 1. An FX with no picture
/// yet is black, and one that does not run has the part 0.
pub type Pictures<'a> = [(&'a [[u8; 3]], InFade<f64>); Cue::FX];

/// The part of a layer that shows, and the value of a light before and after the layer joins it.
type Joined<T> = [Option<(InFade<f64>, T, T)>; Cue::FX];

impl Layers {
    pub(crate) fn bind(cue: &Cue, patch: &Patch) -> Result<Self, Refusal> {
        let (cells, lights) = patch.bind_layers(cue)?;
        let scripts = cue.fx().iter().zip(cells).map(|(fx, cells)| {
            let FxKind::Script(FxScript { join, white, .. }) = fx.kind else {
                return None;
            };
            Some(Layer {
                join,
                size: fx.size,
                white,
                cells: cells?,
            })
        });
        Ok(Self {
            scripts: scripts.collect(),
            lights,
        })
    }

    /// The columns and the rows of the picture that the FX `at` draws.
    pub(crate) fn size(&self, at: usize) -> Option<(u16, u16)> {
        let Cells { columns, rows, .. } = self.script(at)?.cells;
        Some((columns, rows))
    }

    /// The place of the first FX with a script.
    pub(crate) fn first_script(&self) -> Option<usize> {
        self.scripts.iter().position(Option::is_some)
    }

    pub(crate) fn bytes(&self) -> usize {
        let scripts = self.scripts.iter().flatten();
        size_of::<Self>()
            + size_of_val(self.scripts.as_ref())
            + scripts
                .map(|script| size_of_val(script.cells.lights.as_ref()))
                .sum::<usize>()
            + self.lights.bytes()
    }

    fn script(&self, at: usize) -> Option<&Layer> {
        self.scripts.get(at)?.as_ref()
    }

    /// Whether one of `fields` shows the layer of the FX `at`.
    pub(crate) fn shows(&self, at: usize, fields: &[Field], targets: Targets<'_>) -> bool {
        self.lights.iter().any(|light| {
            let own = targets.of(light.light);
            light.fields.iter().any(|LayerField { place, shows }| {
                let layers = match shows {
                    Shows::Colour(_) => light.colours,
                    Shows::Intensity(_) => light.intensities,
                };
                own.get(*place).is_some_and(|field| fields.contains(field))
                    && layers.iter().any(|layer| layer.fx == at)
            })
        })
    }

    /// The layers of `layers` over the value `below`, from the lowest to the highest: the part of each
    /// one that shows, and the value before and after `join` puts it on.
    fn fold<'a, T: Copy + 'a>(
        &'a self,
        layers: &'a [FxLayer],
        below: T,
        pictures: &'a Pictures<'_>,
        join: fn(&Layer, T, [u8; 3]) -> T,
    ) -> impl Iterator<Item = (InFade<f64>, T, T)> + 'a {
        layers.iter().scan(below, move |value, layer| {
            let (cells, part) = pictures.get(layer.fx).copied().unwrap_or_default();
            let cell = cells.get(layer.cell).copied().unwrap_or_default();
            let before = *value;
            *value = join(self.script(layer.fx)?, before, cell);
            Some((part, before, *value))
        })
    }

    /// What the layers add to the word of their cue on each field, in 16 bits: a layer of `pictures`
    /// in a fade adds a part of its step. Allocates nothing.
    pub fn offsets(
        &self,
        pictures: &Pictures<'_>,
        targets: Targets<'_>,
        mut emit: impl FnMut(Field, InFade<i32>),
    ) {
        let joined = |light: &LayerLight<'_>| {
            let below = light.colour.unwrap_or(BLACK);
            let mut colours = self.fold(light.colours, below, pictures, Layer::colour);
            let below = light.intensity;
            let mut levels = self.fold(light.intensities, below, pictures, Layer::intensity);
            let colours: Joined<Rgb> = array::from_fn(|_| colours.next());
            let levels: Joined<u16> = array::from_fn(|_| levels.next());
            (colours, levels)
        };
        for light in self.lights.iter() {
            let fields = targets.of(light.light);
            let (colours, levels) = joined(&light);
            for LayerField { place, shows } in light.fields {
                let Some(field) = fields.get(*place) else {
                    continue;
                };
                let by = match shows {
                    Shows::Colour(colour) => {
                        step(&colours, |value| colour.word(value, light.white))
                    }
                    Shows::Intensity(dimmer) => step(&levels, |value| dimmer.word(value)),
                };
                emit(*field, by);
            }
        }
    }

    /// The joined picture of the whole cue on the cells of the FX `at`, with no fade. The most that
    /// the layers can give a light shows as 100%, so the intensity of the cue and the size of the
    /// layer that gives it do not act on the picture.
    /// A cell shows the script alone when its light shows no layer.
    pub fn preview(&self, at: usize, pictures: &Pictures<'_>) -> Preview {
        let (own, _) = pictures.get(at).copied().unwrap_or_default();
        let Some(script) = self.script(at) else {
            return Preview {
                cells: own.to_vec(),
                white: Vec::new(),
            };
        };
        let has_white = script.cells.white;
        let white = if has_white {
            script.white
        } else {
            FxWhite::Rgb
        };
        let mut shown: Vec<[u16; 4]> = (own.iter()).map(|cell| white.of(cell.map(wide))).collect();
        let lights: Vec<_> = (self.lights.iter())
            .map(|light| self.shown(&light, pictures))
            .collect();
        for (light, cell) in &script.cells.lights {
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
    fn shown(&self, light: &LayerLight<'_>, pictures: &Pictures<'_>) -> [u16; 4] {
        // the brightness of a light that has its colour from another cue stack shows on white
        let below = light.colour.unwrap_or(Rgb::WHITE);
        let colours = self.fold(light.colours, below, pictures, Layer::colour);
        let Rgb { red, green, blue } = colours.last().map_or(below, |(.., colour)| colour);
        let below = light.intensity;
        let levels = self.fold(light.intensities, below, pictures, Layer::intensity);
        let most = (light.intensities.iter())
            .filter_map(|layer| self.script(layer.fx))
            .fold(below, Layer::most);
        let colour = match levels.last() {
            Some((.., level)) => [red, green, blue].map(|part| {
                let part = u32::from(part) * u32::from(level) / u32::from(most).max(1);
                u16::try_from(part).unwrap_or(u16::MAX)
            }),
            None => [red, green, blue],
        };
        light.white.of(colour)
    }
}

impl Layer {
    /// The colour of a light with this layer over the colour `below`. The size of a layer that covers
    /// the others is in the intensity of the light.
    fn colour(&self, below: Rgb, cell: [u8; 3]) -> Rgb {
        let size = if self.join.hides() {
            Percent::MOST
        } else {
            self.size
        };
        let [red, green, blue] = cell.map(wide);
        Rgb {
            red: self.join.of(below.red, red, size),
            green: self.join.of(below.green, green, size),
            blue: self.join.of(below.blue, blue, size),
        }
    }

    /// The intensity of a light with this layer over the intensity `below`.
    fn intensity(&self, below: u16, cell: [u8; 3]) -> u16 {
        self.join.of(below, brightness(cell), self.size)
    }

    /// The most that this layer gives over at most `below`.
    fn most(below: u16, layer: &Self) -> u16 {
        match layer.join {
            FxJoin::Normal | FxJoin::Mask | FxJoin::Add => layer.intensity(below, [u8::MAX; 3]),
            FxJoin::Subtract => below,
        }
    }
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

/// How far the parts of the layers move the word that `word` gives for a value.
fn step<T: Copy>(joined: &Joined<T>, word: impl Fn(T) -> u16) -> InFade<i32> {
    let mut all = InFade::from(0.0);
    for (part, before, after) in joined.iter().flatten() {
        let step = f64::from(word(*after)) - f64::from(word(*before));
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
