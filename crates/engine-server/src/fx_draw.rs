//! The pictures of the FX scripts for the engine (SCRIPT-FX): loads the script of an FX from the
//! script folders, gives it the settings and the colours of the FX, and places what it draws on the
//! cells of the group. The engine calls this on the thread of the FX. A script hears the audio input
//! that the operator selected.

use crate::fx_scripts::{self, FxFolders, fault};
use beat_input::{Hears, Input};
use cue_stacks::FxDrawing;
use cue_stacks::light::FxFrame;
use engine::{Draw, LoadDraw};
use engine_core::{
    CueColour, FxAlong, FxBlend, FxEffect, FxFault, FxScript, FxSelection, FxSettings, FxTurn, Rgb,
    Text,
};
use fx_2d::{Along, Blend, Effect, Mirror, OnBeat, Placement, Selection, Turn};
use fx_script::{AudioInput, Frame, Script};
use matrix_preview::{Cell, Channels, MatrixPreview};
use std::sync::Arc;

/// Loads each script from `folders`, as they are at the start of the script, which comes before the
/// start of its FX. It hears `input`.
pub(crate) fn load_from(folders: FxFolders, input: Input) -> LoadDraw {
    Arc::new(move |drawing| {
        let (library, source) = fx_scripts::texts(&folders, drawing.script.file.as_str())?;
        let seed = drawing.seed;
        Ok(Box::new(Drawer {
            script: fx_scripts::load(&library, &source, seed)?,
            library,
            source,
            seed,
            settings: FxSettings::default(),
            refused: Vec::new(),
            canvas: MatrixPreview::new(0, 0, Channels::Rgb),
            input: input.clone(),
        }))
    })
}

struct Drawer {
    library: String,
    source: String,
    seed: u32,
    script: Script,
    /// The settings that the script got.
    settings: FxSettings,
    /// The names of those that it did not take.
    refused: Vec<String>,
    /// What the script draws, before the turn, the mirror and the change on the beat.
    canvas: MatrixPreview,
    input: Input,
}

impl Draw for Drawer {
    fn draw(
        &mut self,
        drawing: &FxDrawing,
        frame: FxFrame,
        cells: &mut [[u8; 3]],
    ) -> Result<(), FxFault> {
        let settled = self.settle(&drawing.script.settings);
        let placement = placement(&drawing.script, self.seed);
        let (columns, rows) = placement.canvas(drawing.columns, drawing.rows);
        if (self.canvas.columns(), self.canvas.rows()) != (columns, rows) {
            self.canvas = MatrixPreview::new(columns, rows, Channels::Rgb);
        }
        let heard = (self.input).hears(i64::try_from(frame.sound.as_nanos()).unwrap_or(i64::MAX));
        let colours: Vec<Cell> = drawing.script.colours().iter().map(cell).collect();
        let frame_of_script = Frame {
            time: frame.time,
            beat: frame.beat,
            elapsed: frame.count,
            bpm: Some(frame.bpm as f32),
            colours: &colours,
            audio: match &heard {
                Hears::Values(values) => AudioInput::Heard(values),
                Hears::Stale => AudioInput::Stale,
                Hears::Lost => AudioInput::Lost,
            },
        };
        (self.script.render(&frame_of_script, &mut self.canvas)).map_err(fault)?;
        let places =
            (0..drawing.rows).flat_map(|row| (0..drawing.columns).map(move |at| (at, row)));
        for (shown, (column, row)) in cells.iter_mut().zip(places) {
            let Cell { r, g, b } = placement.cell(&self.canvas, frame.beat, column, row);
            *shown = [r, g, b];
        }
        settled
    }
}

impl Drawer {
    /// Gives the script the settings `wanted`. It draws with those that it takes, and the fault
    /// names the first one that it does not.
    fn settle(&mut self, wanted: &FxSettings) -> Result<(), FxFault> {
        if self.settings != *wanted {
            self.change(wanted)?;
        }
        self.refused.first().map_or(Ok(()), |name| {
            let name = Text::cut(name);
            Err(FxFault::Setting { name })
        })
    }

    fn change(&mut self, wanted: &FxSettings) -> Result<(), FxFault> {
        let before = std::mem::replace(&mut self.settings, *wanted);
        let same = |name: &str| before.get(name) == wanted.get(name);
        self.refused.retain(|name| same(name));
        // a setting that goes back to the value of the script: only a new start has this value
        let mut starts = before.iter().any(|(name, _)| wanted.get(name).is_none());
        loop {
            if starts {
                self.script = fx_scripts::load(&self.library, &self.source, self.seed)?;
            }
            let fault = wanted.iter().find(|(name, value)| {
                let gets = (starts || !same(name)) && !self.refused.iter().any(|each| each == name);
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

fn placement(script: &FxScript, seed: u32) -> Placement {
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
