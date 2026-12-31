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
// Code and formulas in this file come from Q Light Controller Plus, engine/src/huecolor.h.
// Copyright (c) QLC+ contributors.
// Licensed under the Apache License, Version 2.0.
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
//
// Code and values in this file come from engine/src/audioview.cpp and engine/src/audioview.h of the QLC+ fork.
// Copyright (c) 2026 Andre Bossard.
// Licensed under the Apache License, Version 2.0, the licence of the fork (its file COPYING).
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
//
// The seeded random generator and the date in this file come from tests/test_audio_scripts.js of the QLC+ fork.
// Copyright (c) 2026 Andre Bossard.
// Licensed under the Apache License, Version 2.0, the licence of the fork (its file COPYING).
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
//
// Copyright (c) 2026 Andre Bossard.

// The oracle of the crate `fx-script`: a second host for the HUE Matrix scripts of the fork.
//
// It runs the same script files in V8 (`node:vm`) with the same seed, frames and audio values
// as the Rust test, and writes the pixels. It shares no code with the Rust host. Each rule is
// written again from the code of the fork:
//   engine/src/rgbscriptv4.cpp  (load, properties, step count)
//   engine/src/huescript.cpp    (colours, render, the Float32Array result)
//   engine/src/huecolor.h       (the 2 colour rules, in 32-bit arithmetic)
//   engine/src/audioview.cpp    (the `audio` argument, version 6)
//   tests/test_audio_scripts.js (the seeded `Math.random` and the `Date` of the test)
//
// Use: node oracle.mjs <inputs.json> <output folder>
// It writes `pixels.bin` (for each script, layout and frame: 3 bytes for each cell) and
// `facts.txt` (one fact on each line, parts divided by a tab).
//
// The inputs can name a file `math`. The oracle then runs that file before the library in
// each context, as the Rust test does: both engines get the same `Math` functions.

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const [inputsPath, outputFolder] = process.argv.slice(2);
const inputs = JSON.parse(fs.readFileSync(inputsPath, 'utf8'));

const compiled = (name, text) => new vm.Script(text, { filename: name });
const read = name => fs.readFileSync(path.join(inputs.scripts_dir, name), 'utf8');
const math = inputs.math ? compiled('math.js', fs.readFileSync(inputs.math, 'utf8')) : null;
const library = compiled(inputs.library, read(inputs.library));

// ---------------------------------------------------------------------------------------
// The colour rules of huecolor.h. `f` rounds to 32 bits after each step, as `float` does.
// ---------------------------------------------------------------------------------------
const f = Math.fround;

function hsvOf([red, green, blue]) {
    const r = f(red / 255), g = f(green / 255), b = f(blue / 255);
    const most = Math.max(r, g, b);
    const spread = f(most - Math.min(r, g, b));
    let h = 0;
    if (spread !== 0) {
        if (most === r) h = f(f(f(f(g - b) / spread) + 6) % 6 / 6);
        else if (most === g) h = f(f(f(f(b - r) / spread) + 2) / 6);
        else h = f(f(f(f(r - g) / spread) + 4) / 6);
    }
    return { h, s: most === 0 ? 0 : f(spread / most), v: most };
}

function rgbOf(h, s, v) {
    if (!Number.isFinite(h)) h = 0;
    if (!Number.isFinite(s)) s = 0;
    if (!Number.isFinite(v)) v = 0;
    h = f(h - Math.floor(h));
    if (h < 0) h = f(h + 1);
    s = Math.max(0, Math.min(1, s));
    v = Math.max(0, Math.min(1, v));
    const c = f(v * s);
    const six = f(h * 6);
    const x = f(c * f(1 - Math.abs(f(six % 2 - 1))));
    const m = f(v - c);
    const [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.trunc(six) % 6];
    // qRound of Qt with clang on arm64: add a half in 32 bits, then cut.
    const round = level => Math.trunc(f(f(f(level + m) * 255) + 0.5)) & 0xff;
    return [round(r), round(g), round(b)];
}

// ---------------------------------------------------------------------------------------
// The properties of rgbscriptv4.cpp:617-739.
// ---------------------------------------------------------------------------------------
const simplified = text => text.trim().split(/\s+/).filter(word => word !== '').join(' ');
const toInt = text => (/^\s*[+-]?\d+\s*$/.test(text) && Math.abs(Number(text)) < 2 ** 31 ? Number(text) : 0);
const toDouble = text => (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text) ? Number(text) : NaN);

function declared(text) {
    const cap = { name: '', display: '', type: '', list: [], range: [0, 0], float: null, write: '', read: '' };
    for (const part of text.split('|')) {
        const pieces = part.split(':');
        if (pieces.length < 2) continue;
        const key = simplified(pieces[0]);
        const value = pieces[1];
        if (key === 'name') cap.name = value;
        else if (key === 'type') { if (['list', 'float', 'range', 'string'].includes(value)) cap.type = value; }
        else if (key === 'display') cap.display = simplified(value);
        else if (key === 'write') cap.write = simplified(value);
        else if (key === 'read') cap.read = simplified(value);
        else if (key === 'values') {
            const values = value.split(',');
            if (cap.type === 'list') cap.list = values;
            else if (cap.type === 'range' && values.length >= 2) cap.range = [toInt(values[0]), toInt(values[1])];
            else if (cap.type === 'float' && values.length === 2) {
                const [min, max] = values.map(one => toDouble(one.trim()));
                if (Number.isFinite(min) && Number.isFinite(max) && min < max) cap.float = [min, max];
            }
        }
    }
    return cap.name !== '' && cap.type !== '' ? cap : null;
}

function kindText(cap) {
    if (cap.type === 'list') return 'list:' + cap.list.join(',');
    if (cap.type === 'range') return 'range:' + cap.range.join(',');
    if (cap.type === 'float') return 'float:' + (cap.float ? cap.float.join(',') : '');
    return 'text:';
}

// ---------------------------------------------------------------------------------------
// The `audio` argument: AudioEventCursor::advance and audioViewToVariant of audioview.cpp.
// The sound is the audio values of the frame. The beat is the beat of the desk.
// The view of the sound follows the fork (fromSnapshot). The beat, `dt`, the counts of
// events, `frameSequence`, `sourceEpoch` and `configRevision` follow the brief of the crate,
// not the fork: the fork has no beat of the desk.
// ---------------------------------------------------------------------------------------
// The audio input of a frame. `audio` is the values of the newest block, 'stale' (the input
// runs, but it gave no new block for 250 ms) or null (no audio input: no device, or a change
// of the device).
const inputOf = frame => (frame.audio === null ? 'lost' : frame.audio === 'stale' ? 'stale' : 'heard');
const hasTempo = frame => Number.isFinite(frame.bpm) && frame.bpm > 0;
// A grid or a count for motion that is not finite counts as 0 (the brief of the change).
const finite = value => (Number.isFinite(value) ? value : 0);

// A beat fires when the whole part of the grid passes the last beat that fired. A step back
// of more than 1 beat starts the count again. The same holds for a bar of 4 beats. `dt` is
// the difference of the count for motion, and `frameSequence` counts the renders (brief 4).
function advance(cursor, frame) {
    const input = inputOf(frame), heard = input === 'heard';
    const beat = finite(frame.beat), elapsed = finite(frame.elapsed);
    cursor.renders = (cursor.renders || 0) + 1;
    const since = { seconds: 0, beats: 0, wholeBeats: 0, bars: 0, onsets: 0, kicks: 0, epoch: 0, renders: cursor.renders };
    let counts = heard ? { onset: frame.audio.events.onset, kick: frame.audio.events.kick } : { onset: 0, kick: 0 };
    let firedBeat = Math.floor(beat), firedBar = Math.floor(beat / 4);
    if (cursor.seen) {
        since.seconds = Math.max(0, frame.time_ns - cursor.time_ns) / 1e9;
        since.beats = Math.max(0, elapsed - cursor.elapsed);
        if (cursor.beat - beat <= 1) {
            since.wholeBeats = Math.max(0, firedBeat - cursor.firedBeat);
            firedBeat = Math.max(firedBeat, cursor.firedBeat);
        }
        if (cursor.beat - beat <= 4) {
            since.bars = Math.max(0, firedBar - cursor.firedBar);
            firedBar = Math.max(firedBar, cursor.firedBar);
        }
        // The fork adds 1 to sourceEpoch when the capture stops (audiocapture.cpp:162-166): the
        // input is lost after it ran. A stale input runs.
        if (cursor.running && input === 'lost') cursor.epoch = (cursor.epoch || 0) + 1;
        if (heard && cursor.heard) {
            since.onsets = Math.max(0, counts.onset - cursor.counts.onset);
            since.kicks = Math.max(0, counts.kick - cursor.counts.kick);
        }
        if (!heard) counts = cursor.counts;
    }
    // The view of a stale snapshot is not available, so the fork gives no event
    // (audioview.cpp:103-105). A beat or a bar of the desk that passes in a stale frame does not
    // fire later.
    if (input === 'stale') since.wholeBeats = since.bars = 0;
    since.epoch = cursor.epoch || 0;
    Object.assign(cursor, { seen: true, time_ns: frame.time_ns, beat, elapsed, firedBeat, firedBar, counts, heard });
    cursor.running = input !== 'lost';
    return since;
}

// The revision of the analysis: 1 at the start (audiochannel.h:53), and 1 more for each change
// of the band layout after the first frame with sound.
function revision(script, frame) {
    if (inputOf(frame) !== 'heard') return 1 + script.layoutChanges;
    const layout = JSON.stringify(frame.audio.banks.map(one => [one.count, one.min_hz, one.max_hz, one.centres_hz]));
    if (script.layout !== null && script.layout !== layout) script.layoutChanges += 1;
    script.layout = layout;
    return 1 + script.layoutChanges;
}

// AudioRenderView::fromSnapshot (audioview.cpp:20-89) with the defaults of audioview.h:23-37.
// `snapshot` is the last audio values that the input gave, or null: the snapshot that the fork
// never published, and the snapshot that AudioChannel::invalidate makes after a lost input
// (audiochannel.cpp:196-211), have no source, 0 bands and each counter 0 (audiosnapshot.h:28-75).
// With no new values in this frame, the view is not available: an old snapshot keeps its
// source, the layout of each bank with each level 0 and its counters, and its status is
// "stale" (audioview.cpp:23-33). Each other value is its default.
function viewOf(snapshot, available) {
    const v = {
        available, gateOpen: false,
        sourceId: snapshot ? 'audio' : '',
        status: available ? 'available' : snapshot ? 'stale' : 'unavailable',
        rawRms: 0, rmsDb: -96, peakDb: -96, volume: 0,
        beat: 0, bass: 0, low: 0, mid: 0, high: 0, onsetIntensity: 0,
        rawBeat: 0, rawBass: 0, rawLow: 0, rawMid: 0, rawHigh: 0,
        pitchValid: false, pitchHz: 0, pitchMidi: 0, pitchConfidence: 0,
        counters: snapshot ? { onset: snapshot.events.onset, kick: snapshot.events.kick } : { onset: 0, kick: 0 },
        banks: [0, 1, 2].map(at => {
            const src = snapshot ? snapshot.banks[at] : { count: 0, min_hz: 0, max_hz: 0 };
            const count = Math.min(Math.max(src.count, 0), 64);
            const bank = { centersHz: [], processed: [], novelty: [], minHz: src.min_hz, maxHz: src.max_hz };
            for (let j = 0; j < count; j++) {
                bank.centersHz.push(src.centres_hz[j]);
                bank.processed.push(available ? src.processed[j] : 0);
                bank.novelty.push(available ? src.novelty[j] : 0);
            }
            return bank;
        }),
    };
    if (!available) return v;
    const s = snapshot;
    Object.assign(v, {
        gateOpen: s.gate_open, rawRms: s.volume.raw_rms, rmsDb: s.volume.rms_db, peakDb: s.volume.peak_db,
        volume: s.volume.normalised,
        beat: s.powers.beat, bass: s.powers.bass, low: s.powers.low, mid: s.powers.mid, high: s.powers.high,
        rawBeat: s.powers_raw.beat, rawBass: s.powers_raw.bass, rawLow: s.powers_raw.low,
        rawMid: s.powers_raw.mid, rawHigh: s.powers_raw.high,
        onsetIntensity: s.onset_level,
    });
    v.pitchValid = Number.isFinite(s.pitch.hz) && s.pitch.hz > 0;
    if (v.pitchValid) {
        v.pitchHz = s.pitch.hz;
        v.pitchMidi = 69 + 12 * Math.log2(s.pitch.hz / 440);
        if (Number.isFinite(s.pitch.confidence)) v.pitchConfidence = s.pitch.confidence;
    }
    return v;
}

function audioOf(frame, v, since, configRevision) {
    const tempo = hasTempo(frame);
    const beat = finite(frame.beat);
    const phase = beat - Math.floor(beat);
    const barPhase = beat / 4 - Math.floor(beat / 4);
    const bank = one => ({
        count: one.processed.length, centersHz: one.centersHz, minHz: one.minHz, maxHz: one.maxHz,
        processed: one.processed, novelty: one.novelty,
    });
    return {
        version: 6,
        beat: v.beat, bass: v.bass, low: v.low, mid: v.mid, high: v.high,
        onset: since.onsets > 0,
        onsetIntensity: v.onsetIntensity,
        beatFired: since.wholeBeats > 0,
        kickFired: since.kicks > 0,
        downbeat: since.bars > 0,
        bpm: tempo ? frame.bpm : 120,
        phase, barPhase,
        dt: since.beats,
        cosPulse: tempo ? Math.max(0, Math.cos(phase * 3.141592653589793)) : 0,
        sourceId: v.sourceId,
        profileId: 0, sourceEpoch: since.epoch,
        frameSequence: since.renders,
        configRevision, sampleTime: 0, publishTimeNs: 0,
        available: v.available,
        status: v.status,
        staleAgeMs: 0,
        gateOpen: v.gateOpen,
        banks: { low: bank(v.banks[0]), mid: bank(v.banks[1]), full: bank(v.banks[2]) },
        volume: { rawRms: v.rawRms, rmsDb: v.rmsDb, peakDb: v.peakDb, normalized: v.volume },
        tempo: {
            valid: tempo, bpm: tempo ? frame.bpm : 0, confidence: tempo ? 1 : 0, beatPhase: phase, barPhase,
            beatInBar: ((Math.floor(beat) % 4) + 4) % 4, beatsPerBar: 4,
        },
        powers: { raw: { beat: v.rawBeat, bass: v.rawBass, low: v.rawLow, mid: v.rawMid, high: v.rawHigh } },
        pitch: { valid: v.pitchValid, hz: v.pitchHz, midi: v.pitchMidi, confidence: v.pitchConfidence },
        events: {
            counters: { onset: v.counters.onset, beat: Math.floor(beat), kick: v.counters.kick, bar: Math.floor(beat / 4) },
            delta: { onset: since.onsets, beat: since.wholeBeats, kick: since.kicks, bar: since.bars },
        },
        timing: { deltaSeconds: since.seconds, elapsedBeats: tempo ? since.beats : 0 },
    };
}

// ---------------------------------------------------------------------------------------
// One script in its own context: load as RGBScript::evaluate, render as HUEScript::renderMap.
// ---------------------------------------------------------------------------------------
// The seeded generator and the clock of tests/test_audio_scripts.js:477-498, made in the
// context, so the script and its `Math` and `Date` are of one realm.
const PRELUDE = compiled('prelude', `(function (seed, clock) {
    var state = seed >>> 0;
    Math.random = function () {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 0x100000000;
    };
    var Engine = Date;
    Date = class ScriptDate extends Engine {
        constructor(...args) { super(...(args.length ? args : [clock()])); }
        static now() { return clock(); }
    };
})`);
// Makes a copy of a plain value with the objects and arrays of the context.
const COPY = compiled('copy', `(function copy(value) {
    if (value === null || typeof value !== 'object') return value;
    var made, key;
    if (Array.isArray(value)) { made = []; for (key = 0; key < value.length; key++) made.push(copy(value[key])); return made; }
    made = {};
    for (key in value) made[key] = copy(value[key]);
    return made;
})`);

class Fault extends Error {}

function load(name, source, seed, last = inputs.settings === 'last') {
    const clock = { ms: 0 };
    const context = vm.createContext({});
    PRELUDE.runInContext(context)(seed, () => clock.ms);
    if (math) math.runInContext(context);
    library.runInContext(context);
    const algo = source.runInContext(context);
    const callable = method => typeof algo?.[method] === 'function';
    if (!callable('rgbMap') || !callable('rgbMapStepCount')) throw new Fault('no rgbMap or rgbMapStepCount');
    const version = algo.apiVersion | 0;
    if (version <= 0) throw new Fault('apiVersion');
    if (version >= 3 && !callable('rgbMapSetColors')) throw new Fault('no rgbMapSetColors');
    let properties = [];
    if (version >= 2) {
        if (!Array.isArray(algo.properties)) throw new Fault('properties is not an array');
        properties = Array.from(algo.properties, text => declared(String(text))).filter(cap => cap !== null);
    }
    const script = {
        name, algo, clock, properties,
        copy: COPY.runInContext(context),
        rgbMap: algo.rgbMap,
        stepCount: algo.rgbMapStepCount,
        title: algo.name === undefined ? '' : String(algo.name),
        usesAudio: algo.usesAudio !== undefined && Boolean(algo.usesAudio),
        cursor: { seen: false },
        layout: null, layoutChanges: 0,
        // The last audio values of the input: the snapshot of the fork.
        snapshot: null,
        // The colours of the last call of rgbMapSetColors.
        given: null,
    };
    script.values = () => properties.map(cap => {
        if (typeof algo[cap.read] !== 'function') throw new Fault('no method ' + cap.read);
        const value = Reflect.apply(algo[cap.read], undefined, []);
        return value === undefined ? '' : String(value);
    });
    // The settings of the run. `last` gives each property the last text of its list or its
    // largest number, as text: RGBScript::setProperty gives a script a string.
    if (last) {
        for (const cap of properties) {
            const value = cap.type === 'list' ? cap.list.at(-1)
                : cap.type === 'range' ? cap.range[1]
                : cap.type === 'float' && cap.float ? cap.float[1] : undefined;
            if (value === undefined) continue;
            if (typeof algo[cap.write] !== 'function') throw new Fault('no method ' + cap.write);
            Reflect.apply(algo[cap.write], undefined, [String(value)]);
        }
    }
    return script;
}

// Gives a property of a script a new value, as RGBScript::setProperty does: as text.
function written(script, name, value) {
    const cap = script.properties.find(cap => cap.name === name);
    if (!cap || typeof script.algo[cap.write] !== 'function') throw new Fault('no property ' + name);
    Reflect.apply(script.algo[cap.write], undefined, [String(value)]);
}

function steps(script, columns, rows) {
    const count = Reflect.apply(script.stepCount, undefined, [columns, rows]);
    return typeof count === 'number' && (count | 0) > 0 ? count | 0 : 0;
}

// Draws one frame. Gives the bytes of the cells, or throws.
function render(script, frame, columns, rows, step) {
    const { algo, copy } = script;
    script.clock.ms = frame.time_ns / 1e6;
    const stepColour = frame.colours.length > 0 ? frame.colours[0] : [0, 0, 0];
    const accepted = algo.acceptColors === undefined ? 2 : algo.acceptColors | 0;
    // RGBMatrix::setMapColors and HUEScript::rgbMapSetColors: the colours go to the script
    // when they change. A colour that the FX does not have is black.
    const given = JSON.stringify(frame.colours);
    if (typeof algo.rgbMapSetColors === 'function' && (algo.apiVersion | 0) >= 3 && script.given !== given) {
        const palette = [];
        for (let at = 0; at < accepted; at++) palette.push(hsvOf(at < frame.colours.length ? frame.colours[at] : [0, 0, 0]));
        Reflect.apply(algo.rgbMapSetColors, undefined, [copy(palette)]);
    }
    script.given = given;
    const colours = [];
    for (let at = 0; at < accepted; at++) colours.push(hsvOf(at < frame.colours.length ? frame.colours[at] : stepColour));
    algo.colors = copy(colours);
    if (accepted > 0) algo.hasUserColors = frame.colours.length > 0;
    const args = [columns, rows, copy(hsvOf(stepColour)), step];
    if (script.usesAudio) {
        const since = advance(script.cursor, frame), input = inputOf(frame);
        // A stale input keeps the snapshot. A lost input clears it (audiochannel.cpp:196-211).
        if (input === 'heard') script.snapshot = frame.audio;
        if (input === 'lost') script.snapshot = null;
        algo.displayWidth = columns;
        algo.displayHeight = rows;
        args.push(copy(audioOf(frame, viewOf(script.snapshot, input === 'heard'), since, revision(script, frame))));
    }
    const map = Reflect.apply(script.rgbMap, undefined, args);
    const count = columns * rows * 3;
    if (Object.prototype.toString.call(map) !== '[object Float32Array]' || map.length !== count
        || map.buffer.byteLength !== count * 4)
        throw new Fault('rgbMap did not return a Float32Array of ' + count + ' values that fills its buffer');
    const bytes = Buffer.alloc(count);
    for (let at = 0; at < count; at += 3) bytes.set(rgbOf(map[at], map[at + 1], map[at + 2]), at);
    return bytes;
}

// ---------------------------------------------------------------------------------------
// The run.
// ---------------------------------------------------------------------------------------
const facts = [];
const fact = (...parts) => facts.push(parts.join('\t'));
const pixels = [];
// The step rule of the crate: 1 step for each whole beat of `elapsed`, in a loop of the step
// count. With no steps, or with `elapsed` below 0 or not finite, the step is 0.
const stepOf = (elapsed, count) => (count === 0 || !Number.isFinite(elapsed) || elapsed < 0 ? 0 : Math.floor(elapsed) % count);
const message = error => String(error && error.stack ? error.stack.split('\n').slice(0, 2).join(' ') : error);

const names = fs.readdirSync(inputs.scripts_dir).filter(name => name.endsWith('.js') && name !== inputs.library && !name.startsWith('shape')).sort();
let faults = 0;
for (const name of names) {
    const source = compiled(name, read(name));
    try {
        const script = load(name, source, inputs.seed);
        fact('script', name, script.title, script.usesAudio ? 1 : 0, script.properties.length);
        const values = script.values();
        script.properties.forEach((cap, at) => fact('property', name, at, cap.name, cap.display, kindText(cap), values[at]));
    } catch (error) {
        faults++;
        fact('fault', name, 0, 0, -1, message(error));
    }
    for (const [columns, rows] of inputs.layouts) {
        const bytes = Buffer.alloc(columns * rows * 3 * inputs.frames.length);
        let index = -1;
        try {
            const script = load(name, source, inputs.seed);
            const count = steps(script, columns, rows);
            fact('steps', name, columns, rows, count);
            for (index = 0; index < inputs.frames.length; index++)
                bytes.set(render(script, inputs.frames[index], columns, rows, stepOf(inputs.frames[index].elapsed, count)), index * columns * rows * 3);
        } catch (error) {
            faults++;
            fact('fault', name, columns, rows, index, message(error));
        }
        pixels.push(bytes);
    }
}

// The rows of settings: a script with its own settings from its defaults, and one change of a
// property while it plays. The fork asks for the step count again after the change.
const rowPixels = [];
inputs.rows.forEach((row, at) => {
    const [columns, rows] = inputs.probe.layout;
    const bytes = Buffer.alloc(columns * rows * 3 * inputs.frames.length);
    let index = -1;
    try {
        const script = load(row.script, compiled(row.script, read(row.script)), inputs.seed, false);
        for (const [name, value] of row.settings) written(script, name, value);
        let count = steps(script, columns, rows);
        fact('row-steps', at, 0, count);
        for (index = 0; index < inputs.frames.length; index++) {
            if (row.change && row.change.frame === index) {
                written(script, row.change.name, row.change.value);
                count = steps(script, columns, rows);
                fact('row-steps', at, index, count);
            }
            bytes.set(render(script, inputs.frames[index], columns, rows, stepOf(inputs.frames[index].elapsed, count)), index * columns * rows * 3);
        }
    } catch (error) {
        faults++;
        fact('fault', row.script, columns, rows, index, message(error));
    }
    rowPixels.push(bytes);
});

// The probe: a script of the Rust test that tells what its host gave it. The oracle runs the
// same script with its own host, and compares each value with the value of the Rust host.
let compared = 0;
const different = [];
function compare(place, host, own) {
    if (host !== null && own !== null && typeof host === 'object' && typeof own === 'object') {
        for (const key of new Set([...Object.keys(host), ...Object.keys(own)])) compare(place + '.' + key, host[key], own[key]);
        return;
    }
    compared++;
    if (host !== own) different.push([place, JSON.stringify(host), JSON.stringify(own)]);
}
{
    const [columns, rows] = inputs.probe.layout;
    const script = load('probe', compiled('probe', inputs.probe.source), inputs.seed);
    const count = steps(script, columns, rows);
    inputs.frames.forEach((frame, index) => {
        render(script, frame, columns, rows, stepOf(frame.elapsed, count));
        compare('frame' + index, JSON.parse(inputs.probe.host_seen[index]), JSON.parse(script.values()[0]));
    });
    fact('seen', inputs.frames.length, compared, different.length);
    for (const [place, host, own] of different) fact('seen-different', place, host, own);
}

fs.mkdirSync(outputFolder, { recursive: true });
fs.writeFileSync(path.join(outputFolder, 'pixels.bin'), Buffer.concat(pixels));
fs.writeFileSync(path.join(outputFolder, 'rows.bin'), Buffer.concat(rowPixels));
fs.writeFileSync(path.join(outputFolder, 'facts.txt'), facts.join('\n') + '\n');
console.log(`oracle: node ${process.version}, V8 ${process.versions.v8}, seed ${inputs.seed}, settings ${inputs.settings}, Math of ${inputs.math ? 'math.js' : 'V8'}`);
console.log(`oracle: ${names.length} scripts, ${inputs.layouts.length} layouts, ${inputs.frames.length} frames, ${faults} faults`);
console.log(`oracle: probe values compared ${compared}, different ${different.length}`);
