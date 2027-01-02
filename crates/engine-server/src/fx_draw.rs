//! The pictures of the FX scripts for the engine (SCRIPT-FX): loads the script of an FX from the
//! script folders, gives it the settings and the colours of the FX, and places what it draws on the
//! cells of the group. The engine calls this on the thread of the FX. A script hears the audio input
//! that the operator selected.

use crate::fx_film;
use crate::fx_scripts::{self, FxFolders, fault};
use beat_input::{Hears, Input};
use cue_stacks::FxDrawing;
use cue_stacks::light::FxFrame;
use engine::{ANSWERS, Draw, LoadDraw};
use engine_core::{
    CueColour, FxAlong, FxBlend, FxEffect, FxFault, FxSelection, FxTurn, Rgb, Speed, Text,
};
use fx_2d::{Along, Blend, Effect, Mirror, OnBeat, Placement, Selection, Turn};
use fx_layer::{Desk, Own, Pace, Pictures};
use fx_script::{AudioInput, Frame, Script};
use matrix_preview::{Cell, Channels, MatrixPreview};
use show::{Follows, Layer, Order};
use std::collections::BTreeMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

/// The calls of scripts that go on now, each with the text of its script and its start.
#[derive(Default)]
struct Calls(Mutex<BTreeMap<u64, (u64, Instant)>>);

/// 1 call, until its drop.
struct Call<'a>(&'a Calls, u64);

impl Calls {
    fn lock(&self) -> MutexGuard<'_, BTreeMap<u64, (u64, Instant)>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Whether a script with this text does not come back from its call.
    fn hangs(&self, text: u64) -> bool {
        (self.lock().values()).any(|(of, since)| *of == text && since.elapsed() >= ANSWERS)
    }

    fn begin(&self, text: u64) -> Call<'_> {
        let mut calls = self.lock();
        let number = calls.last_key_value().map_or(0, |(last, _)| last + 1);
        calls.insert(number, (text, Instant::now()));
        Call(self, number)
    }
}

impl Drop for Call<'_> {
    fn drop(&mut self) {
        self.0.lock().remove(&self.1);
    }
}

/// The memory of all scripts of a [`load_from`] in bytes.
#[derive(Clone, Default)]
pub(crate) struct Memory(Arc<AtomicUsize>);

impl Memory {
    pub(crate) fn bytes(&self) -> usize {
        self.0.load(Ordering::Relaxed)
    }
}

/// The part of 1 script in [`Memory`], until its drop.
struct Part {
    all: Memory,
    bytes: usize,
    /// When it was read. It is not read in each frame, because this takes time.
    read: Instant,
}

impl Part {
    const AGE: Duration = Duration::from_secs(1);

    fn new(all: &Memory, script: &Script) -> Self {
        let mut part = Self {
            all: all.clone(),
            bytes: 0,
            read: Instant::now(),
        };
        part.set(script.memory());
        part
    }

    fn follow(&mut self, script: &Script) {
        if self.read.elapsed() >= Self::AGE {
            self.set(script.memory());
            self.read = Instant::now();
        }
    }

    fn set(&mut self, bytes: usize) {
        self.all.0.fetch_add(bytes, Ordering::Relaxed);
        self.all.0.fetch_sub(self.bytes, Ordering::Relaxed);
        self.bytes = bytes;
    }
}

impl Drop for Part {
    fn drop(&mut self) {
        self.set(0);
    }
}

/// Loads each script from `folders`, as they are at the start of the script, which comes before the
/// start of its FX. It hears `input`, and its memory is in `memory`. A text that does not come back from a call does not start again.
pub(crate) fn load_from(
    folders: FxFolders,
    input: Input,
    memory: Memory,
    is_preview: bool,
) -> LoadDraw {
    let calls = Arc::new(Calls::default());
    Arc::new(move |drawing| {
        let (library, source) = fx_scripts::texts(&folders, drawing.file.as_str())?;
        let mut text = DefaultHasher::new();
        (&library, &source).hash(&mut text);
        let text = text.finish();
        if calls.hangs(text) {
            return Err(FxFault::Limit);
        }
        let seed = drawing.seed;
        let call = calls.begin(text);
        let script = fx_scripts::load(&library, &source, seed)?;
        drop(call);
        Ok(Box::new(Drawer {
            calls: Arc::clone(&calls),
            text,
            memory: Part::new(&memory, &script),
            script,
            library,
            source,
            seed,
            settings: BTreeMap::new(),
            refused: Vec::new(),
            canvas: MatrixPreview::new(0, 0, Channels::Rgb),
            placed: Vec::new(),
            pace: Pace::default(),
            last: None,
            pictures: Pictures::default(),
            input: input.clone(),
            is_preview,
        }))
    })
}

struct Drawer {
    calls: Arc<Calls>,
    /// The number of the text of the library and the script.
    text: u64,
    library: String,
    source: String,
    seed: u32,
    script: Script,
    memory: Part,
    /// The settings that the script got.
    settings: BTreeMap<String, String>,
    /// The names of those that it did not take.
    refused: Vec<String>,
    /// What the script draws, before the turn, the mirror and the change on the beat.
    canvas: MatrixPreview,
    /// The same on the cells of the lights.
    placed: Vec<[u8; 3]>,
    /// The clock of the script.
    pace: Pace,
    /// The place in time of the last picture of the layer.
    last: Option<f64>,
    pictures: Pictures,
    input: Input,
    /// A preview hears an example of music while no audio input is open. The stage does not.
    is_preview: bool,
}

impl Draw for Drawer {
    fn draw(
        &mut self,
        drawing: &FxDrawing,
        frame: FxFrame,
        cells: &mut [[u8; 3]],
    ) -> Result<(), FxFault> {
        let calls = Arc::clone(&self.calls);
        let _call = calls.begin(self.text);
        let layer = &*drawing.layer;
        let settled = self.settle(&layer.settings);
        let placement = placement(layer, self.seed);
        let (columns, rows) = placement.canvas(drawing.columns, drawing.rows);
        if (self.canvas.columns(), self.canvas.rows()) != (columns, rows) {
            self.canvas = MatrixPreview::new(columns, rows, Channels::Rgb);
        }
        let heard = (self.input).hears(i64::try_from(frame.sound.as_nanos()).unwrap_or(i64::MAX));
        let colours: Vec<Cell> = (layer.colours.iter())
            .map(|own| {
                let Cell { r, g, b } = cell(own);
                let inverted = Cell::rgb(u8::MAX - r, u8::MAX - g, u8::MAX - b);
                if layer.invert { inverted } else { cell(own) }
            })
            .collect();
        let own = self.clock(drawing, frame);
        let example = (self.is_preview && matches!(heard, Hears::Lost))
            .then(|| fx_film::example(frame.time, frame.beat));
        let frame_of_script = Frame {
            time: Duration::try_from_secs_f64(own.seconds).unwrap_or(frame.time),
            beat: if self.script.uses_audio() {
                frame.beat
            } else {
                own.beat
            },
            elapsed: own.count,
            bpm: Some(frame.bpm as f32),
            colours: &colours,
            audio: match (&heard, &example) {
                (Hears::Values(values), _) | (Hears::Lost, Some(values)) => {
                    AudioInput::Heard(values)
                }
                (Hears::Stale, _) => AudioInput::Stale,
                (Hears::Lost, None) => AudioInput::Lost,
            },
        };
        (self.script.render(&frame_of_script, &mut self.canvas)).map_err(fault)?;
        self.memory.follow(&self.script);
        let places =
            (0..drawing.rows).flat_map(|row| (0..drawing.columns).map(move |at| (at, row)));
        self.placed.clear();
        self.placed.extend(places.map(|(column, row)| {
            let Cell { r, g, b } = placement.cell(&self.canvas, frame.beat, column, row);
            [r, g, b]
        }));
        let at = match layer.follows {
            Follows::Tempo | Follows::Steps => frame.beat,
            Follows::Seconds => frame.time.as_secs_f64(),
        };
        // a jump of the beat is no time that passed
        let passed = (at - self.last.replace(at).unwrap_or(at)).clamp(0.0, 1.0);
        let columns = usize::from(drawing.columns);
        let colour = colours
            .first()
            .map_or([u8::MAX; 3], |of| [of.r, of.g, of.b]);
        let settings = pictures(layer, colour);
        let shown = (self.pictures).next(&self.placed, columns, &settings, (at, passed));
        for (cell, shown) in cells.iter_mut().zip(shown) {
            *cell = *shown;
        }
        settled
    }
}

impl Drawer {
    /// What the script gets for `frame`: an FX of an old show has the time of the engine.
    fn clock(&mut self, drawing: &FxDrawing, frame: FxFrame) -> Own {
        let layer = &drawing.layer;
        let follows = match layer.follows {
            Follows::Steps => {
                return Own {
                    seconds: frame.time.as_secs_f64(),
                    count: frame.count,
                    beat: frame.beat,
                };
            }
            Follows::Tempo => fx_layer::Follows::Tempo,
            Follows::Seconds => fx_layer::Follows::Seconds,
        };
        let of_the_stack = match drawing.speed {
            Speed::Half => 0.5,
            Speed::Normal => 1.0,
            Speed::Double => 2.0,
        };
        let desk = Desk {
            seconds: frame.time.as_secs_f64(),
            beat: frame.beat,
            bpm: frame.bpm,
        };
        (self.pace).next(desk, layer.speed.units() * of_the_stack, follows)
    }

    /// Gives the script the settings `wanted`. It draws with those that it takes, and the fault
    /// names the first one that it does not.
    fn settle(&mut self, wanted: &BTreeMap<String, String>) -> Result<(), FxFault> {
        if self.settings != *wanted {
            self.change(wanted)?;
        }
        self.refused.first().map_or(Ok(()), |name| {
            let name = Text::cut(name);
            Err(FxFault::Setting { name })
        })
    }

    fn change(&mut self, wanted: &BTreeMap<String, String>) -> Result<(), FxFault> {
        let before = std::mem::replace(&mut self.settings, wanted.clone());
        let same = |name: &str| before.get(name) == wanted.get(name);
        self.refused.retain(|name| same(name));
        // a setting that goes back to the value of the script: only a new start has this value
        let mut starts = before.keys().any(|name| !wanted.contains_key(name));
        loop {
            if starts {
                self.script = fx_scripts::load(&self.library, &self.source, self.seed)?;
            }
            let fault = wanted.iter().find(|(name, value)| {
                let gets = (starts || !same(name)) && !self.refused.contains(*name);
                gets && self.script.set(name, value).is_err()
            });
            let Some((name, _)) = fault else {
                return Ok(());
            };
            // a fault can leave the script between 2 values, so it starts again without this setting
            self.refused.push(name.to_owned());
            starts = true;
        }
    }
}

/// A colour of the FX as a script gets it.
pub(crate) fn cell(colour: &CueColour) -> Cell {
    let Rgb { red, green, blue } = colour.rgb().unwrap_or(Rgb::BLACK); // checked with the cue
    let [red, green, blue] = [red, green, blue].map(|part| part.to_be_bytes()[0]);
    Cell::rgb(red, green, blue)
}

/// The settings of `layer` for its pictures. `colour` is its first colour.
fn pictures(layer: &Layer, colour: [u8; 3]) -> fx_layer::Settings {
    fx_layer::Settings {
        order: match layer.order {
            Order::Loop => fx_layer::Order::Loop,
            Order::PingPong => fx_layer::Order::PingPong,
            Order::Once => fx_layer::Order::Once,
            Order::Random => fx_layer::Order::Random,
        },
        back: layer.back,
        round: layer.round.units(),
        hold: layer.hold.units(),
        fade_in: layer.fade_in.units(),
        fade_out: layer.fade_out.units(),
        x: layer.x,
        y: layer.y,
        background: layer.background.as_ref().map(|own| {
            let Cell { r, g, b } = cell(own);
            [r, g, b]
        }),
        range: fx_layer::Range {
            least: (layer.least.units() / 100.0) as f32,
            most: (layer.most.units() / 100.0) as f32,
            colour,
        },
    }
}

fn placement(script: &Layer, seed: u32) -> Placement {
    Placement {
        turn: match script.turn {
            FxTurn::None => Turn::None,
            FxTurn::Quarter => Turn::Quarter,
            FxTurn::Half => Turn::Half,
            FxTurn::ThreeQuarters => Turn::ThreeQuarters,
        },
        mirror: Mirror {
            horizontal: script.mirror.horizontal,
            vertical: script.mirror.vertical,
            blend: match script.mirror.blend {
                FxBlend::Flip => Blend::Flip,
                FxBlend::Max => Blend::Max,
                FxBlend::Average => Blend::Average,
                FxBlend::Add => Blend::Add,
            },
        },
        on_beat: script.on_beat.map(|on_beat| OnBeat {
            effect: match on_beat.effect {
                FxEffect::Mirror => Effect::Mirror,
                FxEffect::Invert => Effect::Invert,
                FxEffect::Blackout => Effect::Blackout,
                FxEffect::Whiteout => Effect::Whiteout,
            },
            selection: match on_beat.selection {
                FxSelection::Downbeat => Selection::Downbeat,
                FxSelection::Walk => Selection::Walk,
                FxSelection::Random => Selection::Random { seed },
            },
            along: match on_beat.along {
                FxAlong::Rows => Along::Rows,
                FxAlong::Columns => Along::Columns,
            },
        }),
    }
}
