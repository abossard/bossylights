// Code in this file comes from Q Light Controller Plus, engine/src/rgbscriptv4.cpp.
// Copyright (c) Massimo Callegari.
// Licensed under the Apache License, Version 2.0.
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
//
// Code in this file comes from Q Light Controller Plus, engine/src/huescript.cpp.
// Copyright (c) QLC+ contributors.
// Licensed under the Apache License, Version 2.0.
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
//
// Code in this file comes from Q Light Controller Plus, engine/src/rgbmatrix.cpp.
// Copyright (c) Heikki Junnila, Massimo Callegari.
// Licensed under the Apache License, Version 2.0.
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
//
// The seeded random generator and the date in this file come from tests/test_audio_scripts.js of the QLC+ fork.
// Copyright (c) 2026 Andre Bossard.
// Licensed under the Apache License, Version 2.0, the licence of the fork (its file COPYING).
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
//
// Copyright (c) 2026 Andre Bossard.

//! One HUE Matrix script of the fork, as it is: a frame in, a picture out.
//!
//! `Script::load` takes the text of the library and the text of one script. `render` gives
//! the script one frame and writes its picture into a `MatrixPreview`. Each script has its
//! own JavaScript runtime, so a fault or a limit of one script does not touch another.
//!
//! The host follows the code of the fork: `engine/src/rgbscriptv4.cpp`, `huescript.cpp`,
//! `huecolor.h` and `audioview.cpp`. `REPORT.md` and `READY.md` list each difference.
//!
//! A script is equal in 2 runs: `Math.random` comes from the seed, `Date` gives the time of
//! the frame, and the limit of work is a count, not a time. A script cannot reach the clock
//! of the machine, a job queue or the garbage collector.
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

mod audio_view;
mod colour;
mod property;

use core::cell::Cell as Shared;
use core::fmt;
use core::time::Duration;
use std::rc::Rc;

use matrix_preview::{Cell, MatrixPreview};
use rquickjs::context::{EvalOptions, intrinsic};
use rquickjs::convert::Coerced;
use rquickjs::function::Args;
use rquickjs::{Array, Context, Ctx, Error, Function, Object, Persistent, Runtime, Value};

/// One script with its own JavaScript runtime.
pub struct Script {
    // The values of the engine are first: they must go before the context that owns them.
    algo: Persistent<Object<'static>>,
    map: Persistent<Function<'static>>,
    step_count: Persistent<Function<'static>>,
    /// The size of the preview at the last step count, and the count. `None` before the
    /// first render and after `set`.
    steps: Option<((u16, u16), u32)>,
    /// `rgbMapSetColors` of a script from version 3.
    set_colours: Option<Persistent<Function<'static>>>,
    /// A function of the prelude: the bytes of a typed array as hex text.
    hex: Persistent<Function<'static>>,
    /// A function of the prelude: it freezes an object or an array, and each object in it.
    keep: Persistent<Function<'static>>,
    /// The colour objects of the last render.
    palette: Option<Palette>,
    bands: audio_view::Bands,
    context: Context,
    /// The time of the frame in milliseconds: `Date.now()` of the script.
    clock: Rc<Shared<f64>>,
    /// The units of work of the engine in the current call.
    spent: Rc<Shared<u64>>,
    name: String,
    uses_audio: bool,
    /// The answer of `acceptColors` at load: the count of colours that the script takes.
    accepted: i32,
    properties: Vec<Property>,
    /// For each property, the names of the methods that write and read its value.
    methods: Vec<(String, String)>,
    since: audio_view::Cursor,
}

/// The most that one script can take. A limit of 0 for the memory or for the stack is no
/// limit.
#[derive(Clone, Copy, Debug)]
pub struct Limits {
    /// The limit of the JavaScript heap of the script in bytes: the engine counts only its own
    /// allocations. It is not a limit of the process. The host copies a text of the script
    /// into Rust only when the text has at most 64 KiB, and it reads at most 256 property
    /// texts. The host also allocates for each property and for the cells of each render.
    pub memory_bytes: usize,
    /// The stack of the engine in bytes. `Script::load` marks the place of the native stack
    /// where it makes the engine. Each later call of the script stops with `Fault::Limit`
    /// when the stack goes `stack_bytes` below that mark, from whatever place the call
    /// comes. So a call from a deeper place than `load` leaves less stack to the script.
    /// The thread that calls needs its stack down to that mark, plus `stack_bytes`, plus
    /// the frames of the engine and of the host after the last check of the engine. With
    /// less, the process stops, not the call. The engine takes a limit above 16 MiB as no
    /// limit.
    pub stack_bytes: usize,
    /// The units of work that one call of `Script` can do. This is a count, not a time, so
    /// 2 runs are equal. The size of a unit belongs to the engine inside: now it is 10,000
    /// loop turns and function calls.
    pub work: u64,
}

impl Default for Limits {
    /// 64 MiB of memory, 512 KiB of stack and 350 units of work. The 70 scripts of the fork
    /// need at most 432 KiB at 16 by 16 (`REPORT.md`, proof 4). They need at most 6 units
    /// of work at 16 by 16 and 42 units at 64 by 32 (`examples/cost.rs`). The limit is 8
    /// times 42, up to a round number.
    fn default() -> Limits {
        Limits {
            memory_bytes: 64 << 20,
            stack_bytes: 512 << 10,
            work: 350,
        }
    }
}

/// Why a call of a script failed.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Fault {
    /// The text is not JavaScript.
    Syntax(String),
    /// The script does not do what the host and the script agreed.
    Contract(String),
    /// The script threw an error.
    Thrown(String),
    /// The script passed a limit that the engine names: the units of work, the stack, or the
    /// heap ("out of memory"). A value that the script throws is `Thrown`, also `null`.
    Limit,
}

impl fmt::Display for Fault {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Fault::Syntax(text) => write!(formatter, "The text is not JavaScript: {text}"),
            Fault::Contract(text) => write!(formatter, "The script breaks the contract: {text}"),
            Fault::Thrown(text) => write!(formatter, "The script threw an error: {text}"),
            Fault::Limit => write!(formatter, "The script passed a limit."),
        }
    }
}

impl std::error::Error for Fault {}

/// One setting of a script, for the operator.
#[derive(Clone, Debug, PartialEq)]
pub struct Property {
    pub name: String,
    pub display: String,
    pub kind: Kind,
    /// The value now, as the script gives it.
    pub value: String,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    /// One of these texts.
    List(Vec<String>),
    /// A whole number from `min` to `max`.
    Range {
        min: i32,
        max: i32,
    },
    /// A number. `limits` is the lowest and the highest value, when the script gives them.
    Float {
        limits: Option<(f64, f64)>,
    },
    Text,
}

/// What a script gets for one render.
#[derive(Clone, Copy, Debug)]
pub struct Frame<'a> {
    /// The time of the engine. `Date.now()` of the script gives it in milliseconds.
    pub time: Duration,
    /// The beat grid of the desk. A whole number is a beat, a multiple of 4 is a bar. A tap
    /// or a heard beat moves it, forward or a little back. A value that is not finite
    /// counts as 0. A script that hears no sound reads it as `algo.beat`: the shapes stay on it.
    pub beat: f64,
    /// The beats for motion. This count never jumps: the script gets the difference between
    /// 2 frames as `audio.dt`. The script goes 1 step for each whole beat of this count, in
    /// a loop of its step count. A value below 0 or not finite counts as 0. The caller counts
    /// it in each frame, also when the desk has no tempo: the crate has no rule of its own
    /// for a frame with no tempo.
    pub elapsed: f64,
    /// The tempo of the desk in beats for each minute. `None` is no tempo.
    pub bpm: Option<f32>,
    /// The colours of the FX. The first is the step colour.
    pub colours: &'a [Cell],
    /// The state of the audio input in this frame.
    pub audio: AudioInput<'a>,
}

/// The audio input of one frame, in the 2 states of the fork for a gap in the sound.
#[derive(Clone, Copy, Debug)]
pub enum AudioInput<'a> {
    /// The newest values of the input. Give them in each frame while the newest block ended
    /// at most 250 ms before the frame, also when no new block came.
    Heard(&'a audio::Values),
    /// The input runs, but it gave no new block for more than 250 ms. The script keeps its
    /// audio state: it gets the source and the band layout of the last values, with no level
    /// and no event.
    Stale,
    /// There is no audio input: no device, or a change of the device. After a frame with an
    /// input that runs, the script gets a new `sourceEpoch`, so it starts its audio state
    /// again at the next frame with sound.
    Lost,
}

impl Script {
    /// Loads a script from its text. `library` is the text that the scripts share. It runs
    /// first, in the same global scope.
    pub fn load(library: &str, source: &str, seed: u32, limits: Limits) -> Result<Script, Fault> {
        let runtime = Runtime::new().map_err(|_| Fault::Limit)?;
        let spent = Rc::new(Shared::new(0_u64));
        let counter = Rc::clone(&spent);
        runtime.set_interrupt_handler(Some(Box::new(move || {
            counter.set(counter.get() + 1);
            counter.get() > limits.work
        })));
        runtime.set_max_stack_size(limits.stack_bytes);
        let context = Context::custom::<Globals>(&runtime).map_err(|_| Fault::Limit)?;
        // The limit comes after the standard objects, so a small limit cannot leave them half made.
        runtime.set_memory_limit(limits.memory_bytes);

        let clock = Rc::new(Shared::new(0.0));
        let loaded = context.with(|ctx| {
            let loaded = evaluated(&ctx, library, source, seed, &clock);
            loaded.map_err(|stop| fault(&ctx, stop))
        });
        let Loaded {
            algo,
            map,
            step_count,
            set_colours,
            hex,
            keep,
            name,
            uses_audio,
            accepted,
            declared,
        } = after(&runtime, loaded)?;
        let (properties, methods): (Vec<_>, Vec<_>) = declared
            .into_iter()
            .map(|one| (one.property, (one.write, one.read)))
            .unzip();
        let mut script = Script {
            algo,
            map,
            step_count,
            steps: None,
            set_colours,
            hex,
            keep,
            palette: None,
            bands: audio_view::Bands::default(),
            context,
            clock,
            spent,
            name,
            uses_audio,
            accepted,
            properties,
            methods,
            since: audio_view::Cursor::default(),
        };
        script.read_values()?;
        Ok(script)
    }

    pub fn name(&self) -> &str {
        &self.name
    }

    /// How many colours the script takes ([`Frame::colours`]).
    pub fn colours(&self) -> u8 {
        u8::try_from(self.accepted.max(0)).unwrap_or(u8::MAX)
    }

    /// The script reads the `audio` argument.
    pub fn uses_audio(&self) -> bool {
        self.uses_audio
    }

    pub fn properties(&self) -> &[Property] {
        &self.properties
    }

    /// The properties, also with the limits of a number whose text has none, when the script
    /// itself keeps the value in a range. It uses up the script, because it changes its values.
    pub fn into_limited_properties(mut self) -> Vec<Property> {
        const FAR: f64 = 1e6;
        let mut properties = self.properties.clone();
        for property in &mut properties {
            if property.kind != (Kind::Float { limits: None }) {
                continue;
            }
            let mut kept = |to: f64| {
                self.set(&property.name, &to.to_string()).ok()?;
                let now = (self.properties.iter()).find(|one| one.name == property.name)?;
                now.value.parse::<f64>().ok()
            };
            let limits = kept(-FAR)
                .zip(kept(FAR))
                .filter(|&(low, high)| low > -FAR && high < FAR && low < high);
            property.kind = Kind::Float { limits };
        }
        properties
    }

    /// Gives a new value to a property. The script decides what it keeps: read the result
    /// in `properties`. The next render asks the script for its step count again.
    pub fn set(&mut self, property: &str, value: &str) -> Result<(), Fault> {
        // One count of work for the method and the getters after it.
        self.spent.set(0);
        // `RGBMatrix::setProperty` of the fork asks for the step count after each property
        // (`rgbmatrix.cpp:492`).
        self.steps = None;
        let at = self
            .properties
            .iter()
            .position(|known| known.name == property);
        let Some((write, _)) = at.and_then(|at| self.methods.get(at)) else {
            return Err(Fault::Contract(format!(
                "The script has no property `{property}`."
            )));
        };
        enter(&self.context, &self.algo, |_, algo| {
            let written = method(algo, write)?.call::<_, Value>((value,));
            written.map(drop).map_err(Stop::from)
        })?;
        self.read_values()
    }

    /// Lets the script draw one frame. The size of the preview is the size that the script
    /// draws. The step is the whole part of `frame.elapsed`, in a loop of the step count of
    /// the script for this size. The cells are RGB for both kinds of channels. After a fault
    /// the preview is as it was.
    ///
    /// Each call is the next frame of the script, also after a fault: call it 1 time for
    /// each frame. A second call for the same frame is a frame with no time between, so the
    /// script loses the beats and the events of the first call.
    pub fn render(&mut self, frame: &Frame<'_>, preview: &mut MatrixPreview) -> Result<(), Fault> {
        self.spent.set(0);
        self.clock.set(frame.time.as_nanos() as f64 / 1e6);
        // The fork moves its cursor before the call, so a failed render counts as seen.
        let since = self.uses_audio.then(|| self.since.advance(frame));
        let (columns, rows) = (preview.columns(), preview.rows());
        let wanted = preview.cells().len() * 3;
        let Script {
            algo,
            map,
            step_count,
            steps,
            set_colours,
            hex,
            keep,
            palette,
            bands,
            context,
            accepted,
            ..
        } = self;
        let drawn = enter(context, algo, |ctx, algo| {
            // The fork asks for the step count of a new script and of a new size of the
            // matrix (`huematrix.cpp:525`, `:471`), with `algorithmStepsCount` (`:534`).
            let count = match *steps {
                Some((size, count)) if size == (columns, rows) => count,
                _ => {
                    let count = counted(ctx, step_count, columns, rows)?;
                    *steps = Some(((columns, rows), count));
                    count
                }
            };
            let keep = keep.clone().restore(ctx)?;
            let (colours, step_colour) = palette_for(
                ctx,
                &keep,
                palette,
                set_colours.as_ref(),
                *accepted,
                frame.colours,
            )?;
            // `HUEScript::injectColors`: the fork sets them before each render.
            algo.set("colors", colours)?;
            if *accepted > 0 {
                algo.set("hasUserColors", !frame.colours.is_empty())?;
            }
            let mut arguments = Args::new(ctx.clone(), 5);
            arguments.push_arg(columns)?;
            arguments.push_arg(rows)?;
            arguments.push_arg(step_colour)?;
            arguments.push_arg(step(frame.elapsed, count))?;
            if let Some(since) = &since {
                // The fork gives the size of the matrix to a script that uses audio.
                algo.set("displayWidth", columns)?;
                algo.set("displayHeight", rows)?;
                arguments.push_arg(audio_view::object(ctx, &keep, frame, since, bands)?)?;
            } else {
                algo.set("beat", audio_view::finite(frame.beat))?;
            }
            let drawn: Value = arguments.apply(&map.clone().restore(ctx)?)?;

            let wrong = move || {
                let text = format!(
                    "`rgbMap` must return a Float32Array with {wanted} values that fills its buffer."
                );
                Stop::Fault(Fault::Contract(text))
            };
            let floats = drawn
                .as_object()
                .and_then(|object| object.as_typed_array::<f32>())
                .ok_or_else(wrong)?;
            // `TypedArray::len` and `ArrayBuffer::len` of `rquickjs` stop the process when the
            // script throws or passes a limit in a getter: the host reads the lengths as
            // properties.
            let length: usize = floats.get("length")?;
            let bytes: usize = floats.arraybuffer()?.get("byteLength")?;
            if length != wanted || bytes != wanted * 4 {
                return Err(wrong());
            }
            // `rquickjs` gives a view of the values only with `unsafe`. One call gives all of
            // them as hex text, 8 digits for each value: this is faster than one call for
            // each value.
            let hex: rquickjs::String = hex.clone().restore(ctx)?.call((floats.clone(),))?;
            let hex = hex.to_cstring()?;
            let (values, rest) = hex.as_bytes().as_chunks::<8>();
            if values.len() != wanted || !rest.is_empty() {
                return Err(wrong());
            }
            let value = |digits: &[u8; 8]| {
                let nibble = |digit: u8| char::from(digit).to_digit(16).unwrap_or(0) as u8;
                let byte = |high: u8, low: u8| (nibble(high) << 4) | nibble(low);
                let [a, b, c, d, e, f, g, h] = *digits;
                f32::from_ne_bytes([byte(a, b), byte(c, d), byte(e, f), byte(g, h)])
            };
            let cells = values.as_chunks::<3>().0.iter();
            let cells = cells.map(|[hue, saturation, level]| {
                colour::cell(value(hue), value(saturation), value(level))
            });
            Ok(cells.collect::<Vec<Cell>>())
        })?;
        for (cell, drawn) in preview.cells_mut().iter_mut().zip(drawn) {
            *cell = drawn;
        }
        Ok(())
    }

    /// Reads the value of each property from the script.
    fn read_values(&mut self) -> Result<(), Fault> {
        let methods = &self.methods;
        let values = enter(&self.context, &self.algo, |_, algo| {
            let value = |(_, read): &(String, String)| -> Result<String, Stop> {
                let value: Value = method(algo, read)?.call(())?;
                Ok(if value.is_undefined() {
                    String::new()
                } else {
                    bounded(value.get::<Coerced<rquickjs::String>>()?.0)?
                })
            };
            methods
                .iter()
                .map(value)
                .collect::<Result<Vec<String>, Stop>>()
        })?;
        for (property, value) in self.properties.iter_mut().zip(values) {
            property.value = value;
        }
        Ok(())
    }
}

/// Runs `work` in the engine. The units of work count on from the start of the public call:
/// `load`, `set` and `render` set the count to 0, so the getters after a load or a `set`
/// share the limit of that call.
fn enter<T>(
    context: &Context,
    algo: &Persistent<Object<'static>>,
    work: impl for<'js> FnOnce(&Ctx<'js>, &Object<'js>) -> Result<T, Stop>,
) -> Result<T, Fault> {
    let done = context.with(|ctx| {
        let algo = algo.clone().restore(&ctx).map_err(Stop::from);
        algo.and_then(|algo| work(&ctx, &algo))
            .map_err(|stop| fault(&ctx, stop))
    });
    after(context.runtime(), done)
}

/// The result of a call in the engine, after the host looks at what the call left.
fn after<T>(runtime: &Runtime, done: Result<T, Fault>) -> Result<T, Fault> {
    if matches!(done, Err(Fault::Limit)) {
        // The call that stopped left objects behind. Without them the next call can work.
        runtime.run_gc();
    }
    // The host runs no job, so each job stays in the memory. A job comes from `await` or
    // from `then` on a promise of an `async` function. The job stays, so each later call
    // gives this fault too.
    if done.is_ok() && runtime.is_job_pending() {
        return Err(Fault::Contract(
            "The script waits for a job that the host never runs: `await` or `then`.".to_owned(),
        ));
    }
    done
}

/// The count of steps of a script for a matrix of this size. It is 0 when the script gives
/// no count above 0: the fork takes -1 for no count.
fn counted(
    ctx: &Ctx<'_>,
    step_count: &Persistent<Function<'static>>,
    columns: u16,
    rows: u16,
) -> Result<u32, Stop> {
    let count: Value = step_count.clone().restore(ctx)?.call((columns, rows))?;
    // The fork takes only a number, as a 32-bit integer.
    let count = if count.is_number() {
        count.get::<Coerced<i32>>()?.0
    } else {
        -1
    };
    Ok(u32::try_from(count).unwrap_or(0))
}

/// The step of a render: the whole beats of `elapsed`, in a loop of `count` steps. With no
/// steps, or with `elapsed` below 0 or not finite, the step is 0.
fn step(elapsed: f64, count: u32) -> u32 {
    if count == 0 || !elapsed.is_finite() || elapsed < 0.0 {
        return 0;
    }
    (elapsed.floor() % f64::from(count)) as u32
}

/// The colour objects of one list of colours. The host keeps them while the colours are
/// equal, and freezes them, so a script cannot change them for the next frame.
struct Palette {
    colours: Vec<Cell>,
    /// `colors` of the script.
    list: Persistent<Array<'static>>,
    /// The step colour: the third argument of `rgbMap`.
    step: Persistent<Object<'static>>,
}

/// The colour objects for a render: `colors` and the step colour. When the colours change,
/// the host makes them again and gives the colours to `rgbMapSetColors`, as
/// `RGBMatrix::setMapColors` of the fork does (`rgbmatrix.cpp:438-466`, `huescript.cpp:263-297`).
fn palette_for<'js>(
    ctx: &Ctx<'js>,
    keep: &Function<'js>,
    kept: &mut Option<Palette>,
    set_colours: Option<&Persistent<Function<'static>>>,
    accepted: i32,
    colours: &[Cell],
) -> Result<(Array<'js>, Object<'js>), Stop> {
    if let Some(kept) = kept.as_ref().filter(|kept| kept.colours == colours) {
        return Ok((
            kept.list.clone().restore(ctx)?,
            kept.step.clone().restore(ctx)?,
        ));
    }
    *kept = None;
    let count = usize::try_from(accepted).unwrap_or(0);
    let step_colour = colours.first().copied().unwrap_or_default();
    if let Some(set_colours) = set_colours {
        // The fork gives black for a colour that the FX does not have.
        let given = Array::new(ctx.clone())?;
        for at in 0..count {
            given.set(
                at,
                hsv_object(ctx, colours.get(at).copied().unwrap_or_default())?,
            )?;
        }
        set_colours
            .clone()
            .restore(ctx)?
            .call::<_, Value>((given,))?;
    }
    // `HUEScript::injectColors`: a colour that the FX does not have is the step colour.
    let list = Array::new(ctx.clone())?;
    for at in 0..count {
        list.set(
            at,
            hsv_object(ctx, colours.get(at).copied().unwrap_or(step_colour))?,
        )?;
    }
    let step = hsv_object(ctx, step_colour)?;
    let (list, step): (Array, Object) = (keep.call((list,))?, keep.call((step,))?);
    *kept = Some(Palette {
        colours: colours.to_vec(),
        list: Persistent::save(ctx, list.clone()),
        step: Persistent::save(ctx, step.clone()),
    });
    Ok((list, step))
}

/// The standard objects of JavaScript. These are not here: `performance` (a clock that is not
/// the clock of the engine), and `WeakRef` with `FinalizationRegistry` (they follow the
/// garbage collector). `Promise` is here only for the `async` functions: with no `Promise`
/// the engine stops the process when it frees a script with an `async` function. The
/// prelude takes away its global name.
type Globals = (
    intrinsic::Date,
    intrinsic::Eval,
    intrinsic::RegExpCompiler,
    intrinsic::RegExp,
    intrinsic::Json,
    intrinsic::Proxy,
    intrinsic::MapSet,
    intrinsic::TypedArrays,
    intrinsic::Promise,
);

/// What the host puts into the global scope before the library. `Math.random` is the
/// generator of the fork test (`tests/test_audio_scripts.js:477-483`). `Date` gives the time
/// of the frame, as `sandboxDate` of the same test does. No prototype and no `constructor`
/// leads from it to the `Date` of the engine, which reads the clock of the machine.
/// `Promise` and `queueMicrotask` go: the host runs no job. The result is 2 functions for the host: the
/// bytes of a typed array as hex text, and a freeze of an object and each object in it.
const PRELUDE: &str = r"(function (seed, now) {
    var value = seed >>> 0;
    Math.random = function () {
        value = (value * 1664525 + 1013904223) >>> 0;
        return value / 0x100000000;
    };
    var EngineDate = Date, construct = Reflect.construct;
    Date = function Date(...parts) {
        if (new.target === undefined) return new EngineDate(now()).toString();
        return construct(EngineDate, parts.length === 0 ? [now()] : parts, new.target);
    };
    Date.prototype = EngineDate.prototype;
    Date.prototype.constructor = Date;
    Date.now = function now_() { return now(); };
    Date.parse = EngineDate.parse;
    Date.UTC = EngineDate.UTC;
    delete globalThis.Promise;
    delete globalThis.queueMicrotask;
    var Bytes = Uint8Array, hex = Uint8Array.prototype.toHex;
    var freeze = Object.freeze, values = Object.values;
    function keep(object) {
        var parts = values(object);
        for (var at = 0; at < parts.length; at++) {
            if (typeof parts[at] === 'object' && parts[at] !== null) keep(parts[at]);
        }
        return freeze(object);
    }
    return [function (values) {
        return hex.call(new Bytes(values.buffer, values.byteOffset, values.byteLength));
    }, keep];
})";

/// The texts with which the engine reports that the memory or the stack is at its limit.
const AT_LIMIT: [&str; 2] = ["out of memory", "Maximum call stack size exceeded"];

/// The most bytes of one text that the host copies from the script into Rust: a name, a
/// property text or value, or the text of a fault (the host cuts a fault text there).
const MOST_TEXT_BYTES: usize = 64 << 10;
/// The most property texts that the host reads from a script.
const MOST_PROPERTIES: usize = 256;

/// A text of the script as a Rust string. The engine makes the UTF-8 bytes in its own heap,
/// and the host copies them only when they are at most `MOST_TEXT_BYTES`.
fn bounded(text: rquickjs::String<'_>) -> Result<String, Stop> {
    let text = text.to_cstring()?;
    if text.len() > MOST_TEXT_BYTES {
        return Err(Stop::Fault(Fault::Contract(format!(
            "A text of the script has more than {MOST_TEXT_BYTES} bytes."
        ))));
    }
    Ok(String::from_utf8_lossy(text.as_bytes()).into_owned())
}

/// What `load` learns from a script.
struct Loaded {
    algo: Persistent<Object<'static>>,
    map: Persistent<Function<'static>>,
    step_count: Persistent<Function<'static>>,
    set_colours: Option<Persistent<Function<'static>>>,
    hex: Persistent<Function<'static>>,
    keep: Persistent<Function<'static>>,
    name: String,
    uses_audio: bool,
    accepted: i32,
    declared: Vec<property::Declared>,
}

/// Why work in the engine stopped: an error of the engine, or a fault that the host found.
enum Stop {
    Engine(Error),
    Fault(Fault),
}

impl From<Error> for Stop {
    fn from(error: Error) -> Stop {
        Stop::Engine(error)
    }
}

/// Runs the prelude, the library and the script, and reads what `RGBScript::evaluate` and
/// `HUEScript::parseAudioMetadata` of the fork read.
fn evaluated(
    ctx: &Ctx<'_>,
    library: &str,
    source: &str,
    seed: u32,
    clock: &Rc<Shared<f64>>,
) -> Result<Loaded, Stop> {
    let clock = Rc::clone(clock);
    let now = Function::new(ctx.clone(), move || clock.get())?;
    let tools: Array = ctx.eval::<Function, _>(PRELUDE)?.call((seed, now))?;
    let (hex, keep): (Function, Function) = (tools.get(0)?, tools.get(1)?);
    run(ctx, "library", library)?;
    let algo = run(ctx, "script", source)?;

    let contract = |text: &str| Stop::Fault(Fault::Contract(text.to_owned()));
    let algo = algo
        .as_object()
        .ok_or_else(|| contract("The script must give an object with the method `rgbMap`."))?;
    let map = method(algo, "rgbMap")?;
    let step_count = method(algo, "rgbMapStepCount")?;
    let version = algo.get::<_, Coerced<i32>>("apiVersion")?.0;
    if version <= 0 {
        return Err(contract("The script must have an `apiVersion` above 0."));
    }
    let set_colours = if version >= 3 {
        Some(Persistent::save(ctx, method(algo, "rgbMapSetColors")?))
    } else {
        None
    };
    let mut declared = Vec::new();
    if version >= 2 {
        let properties: Value = algo.get("properties")?;
        let properties = properties
            .as_array()
            .ok_or_else(|| contract("`properties` of the script must be an array."))?;
        if properties.len() > MOST_PROPERTIES {
            return Err(contract(&format!(
                "`properties` of the script has more than {MOST_PROPERTIES} texts."
            )));
        }
        for text in properties.iter::<Coerced<rquickjs::String>>() {
            declared.extend(property::declared(&bounded(text?.0)?));
        }
    }
    let name: Value = algo.get("name")?;
    let name = if name.is_undefined() {
        String::new()
    } else {
        bounded(name.get::<Coerced<rquickjs::String>>()?.0)?
    };
    let uses_audio: Value = algo.get("usesAudio")?;
    let uses_audio = !uses_audio.is_undefined() && uses_audio.get::<Coerced<bool>>()?.0;
    // `RGBScript::acceptColors`: 2 when the script does not tell.
    let accepted: Value = algo.get("acceptColors")?;
    let accepted = if accepted.is_undefined() {
        2
    } else {
        accepted.get::<Coerced<i32>>()?.0
    };
    Ok(Loaded {
        algo: Persistent::save(ctx, algo.clone()),
        map: Persistent::save(ctx, map),
        step_count: Persistent::save(ctx, step_count),
        set_colours,
        hex: Persistent::save(ctx, hex),
        keep: Persistent::save(ctx, keep),
        name,
        uses_audio,
        accepted,
        declared,
    })
}

/// Runs a text in the global scope, as the fork does: not in strict mode.
fn run<'js>(ctx: &Ctx<'js>, name: &str, text: &str) -> Result<Value<'js>, Stop> {
    let mut options = EvalOptions::default();
    options.strict = false;
    options.filename = Some(name.to_owned());
    ctx.eval_with_options(text, options).map_err(|error| {
        if !error.is_exception() {
            return Stop::Engine(error);
        }
        let thrown = ctx.catch();
        let syntax = thrown
            .as_object()
            .is_some_and(|error| said(ctx, error.get("name")).as_deref() == Some("SyntaxError"));
        if syntax {
            Stop::Fault(Fault::Syntax(text_of(ctx, &thrown)))
        } else {
            Stop::Engine(ctx.throw(thrown))
        }
    })
}

/// A method of the script, by its name.
fn method<'js>(algo: &Object<'js>, name: &str) -> Result<Function<'js>, Stop> {
    let value: Value = algo.get(name)?;
    value.into_function().ok_or_else(|| {
        Stop::Fault(Fault::Contract(format!(
            "The script has no method `{name}`."
        )))
    })
}

/// A colour as a script reads it: `{h, s, v}`, each from 0 to 1.
fn hsv_object<'js>(ctx: &Ctx<'js>, colour: Cell) -> Result<Object<'js>, Error> {
    let [hue, saturation, value] = colour::hsv(colour);
    let object = Object::new(ctx.clone())?;
    object.set("h", hue)?;
    object.set("s", saturation)?;
    object.set("v", value)?;
    Ok(object)
}

/// What a stop means for the caller.
fn fault(ctx: &Ctx<'_>, stop: Stop) -> Fault {
    let error = match stop {
        Stop::Fault(fault) => return fault,
        Stop::Engine(error) => error,
    };
    if matches!(error, Error::Allocation) {
        return Fault::Limit;
    }
    if !error.is_exception() {
        return Fault::Contract(error.to_string());
    }
    let thrown = ctx.catch();
    // The engine stops a script that has no units of work left with an error that the
    // script cannot catch. A thrown `null` is a value of the script: the engine names no
    // limit with it.
    if thrown.is_uncatchable_error() {
        return Fault::Limit;
    }
    let text = text_of(ctx, &thrown);
    if AT_LIMIT.iter().any(|limit| text.contains(limit)) {
        Fault::Limit
    } else {
        Fault::Thrown(text)
    }
}

/// The text of a thrown value, with the place in the script when the engine knows it.
fn text_of<'js>(ctx: &Ctx<'js>, thrown: &Value<'js>) -> String {
    let text = said(ctx, Ok(thrown.clone()))
        .unwrap_or_else(|| "The script threw a value that has no text.".to_owned());
    let stack = thrown
        .as_object()
        .and_then(|error| said(ctx, error.get("stack")));
    let place = stack
        .as_deref()
        .and_then(|stack| stack.lines().next())
        .map(str::trim)
        .filter(|place| !place.is_empty());
    match place {
        Some(place) => format!("{text}, {place}"),
        None => text,
    }
}

/// A value of the script as text. Code of the script can run here and can fail.
fn said<'js>(ctx: &Ctx<'js>, value: Result<Value<'js>, Error>) -> Option<String> {
    let text = value.and_then(|value| {
        if value.is_undefined() {
            return Ok(None);
        }
        let text = value.get::<Coerced<rquickjs::String>>()?.0.to_cstring()?;
        let bytes = text.as_bytes();
        let cut = bytes.get(..MOST_TEXT_BYTES).unwrap_or(bytes);
        Ok(Some(String::from_utf8_lossy(cut).into_owned()))
    });
    text.unwrap_or_else(|_| {
        ctx.catch();
        None
    })
}
