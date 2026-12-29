// The FX scripts of the desk, in this page: the real files of fx-scripts/, with the rules of the real host (crates/fx-script and crates/fx-2d, from the QLC+ fork, Apache License 2.0).
// The shapes (shapes.js) have the same form, so all of this works for them too.
// No screen and no clock here: the caller gives the sound and the time of each picture (music.js), so the same calls always give the same pictures.
import { SHAPES, shapeScript } from "./shapes.js";

// ---- the list
/** The name of each script on the screen. A script with "audio" in its id follows the music. */
const NAMES = {
  audioaurora: "Aurora", audiobands: "Bands", audiobandsmatrix: "Band columns", audiobarcode: "Barcode", audiobasslaser: "Bass laser", audiobeatcolors: "Beat colours", audiobladepower: "Light blade", audiobleep: "Sound trace", audioblocks: "Blocks", audioblurz: "Soft spots", audiobpmbar: "Beat bar", audiobuildup: "Buildup", audiocellular: "Cells", audiochaser: "Chaser", audioconcentric: "Rings", audiocrawler: "Crawler", audiodigitalrain: "Digital rain", audiodjlight: "DJ light",
  audioenergy: "Energy", audioenergy2: "Energy 2", audioequalizer: "Equalizer", audioequalizer2d: "Equalizer 2D", audiofilter: "Loudness", audiofire: "Fire", audiofireworks: "Fireworks", audioflame: "Flame", audioflowfield: "Flow", audiogameoflife: "Game of life", audioglitch: "Glitch", audioglitch2: "Glitch 2", audiogravimeter: "Gravity meter", audiohierarchy: "Bass, mid, high", audiohueshift: "Hue shift", audiolava: "Lava lamp", audiomagnitude: "Loudness gradient", audiomarching: "Marching",
  audiomelt: "Melt", audiomeltsparkle: "Melt and sparkle", audiomulticolorbar: "Colour bar", audionoise: "Coloured noise", audiopitchspectrum: "Pitch", audioplasma: "Music plasma", audiopower: "Bass and sparks", audiopuddles: "Puddles", audioreaction: "Coral", audioreactor: "Reactor", audioscan: "Scan", audioscanflare: "Scan and flare", audioscanmulti: "3 scans", audioshockwave: "Shockwave", audioshot: "Shots", audiosmoke: "Smoke", audiosoap: "Soap", audiospectralblocks: "Spectrum blocks", audiospectrum: "Spectrum",
  audiosplittower: "Split towers", audiospotlight: "Spotlights", audiostrobe: "Music strobe", audiotunnel: "Tunnel", audiovortex: "Vortex", audiovumeter: "Level meter", audiowater: "Water", audiowaterfall: "Waterfall", huefade: "Colour fade", huegradient: "Gradient", huemetro: "Metronome", huepixels: "Pixels", huerainbow: "Rainbow lines", huerandomflash: "Random flash", huesinglecolor: "1 colour",
};
/** { id, name, music }. It is here before the scripts are loaded. */
export const SCRIPTS = Object.entries(NAMES).map(([id, name]) => ({ id, name, music: id.startsWith("audio") }));
/** The shapes and then the scripts. */
export const PATTERNS = [...SHAPES, ...SCRIPTS];
export const patternOf = (id) => PATTERNS.find((x) => x.id === id);
/** The scripts with each word of the text in the name, or in the name of the file. `music`: true, false, or undefined for all. */
export const foundScripts = (text = "", music) => { const words = text.toLowerCase().split(/\s+/).filter(Boolean); return PATTERNS.filter((x) => (music === undefined || x.music === music) && words.every((w) => `${x.name} ${x.id}`.toLowerCase().includes(w))); };

let files, loading;
/** Loads the scripts, 1 time. `make`, `about` and `notices` work after it. */
export const loadScripts = () => (loading ??= import("./fx-scripts.js").then((m) => { files = { scripts: m.SCRIPTS, helper: m.HELPER(OwnMath), notices: m.NOTICES }; }));
export const scriptsReady = (id) => !!files || !!id?.includes("/");
/** The licences and the authors of the scripts. */
export const notices = () => files.notices;

// ---- what a script sees of the page: random numbers and a clock that belong to the instance that draws
let turnOf = { dice: 0, ms: 0, beats: 0 };
const OwnMath = Object.defineProperties({}, Object.getOwnPropertyDescriptors(Math)); OwnMath.random = () => (turnOf.dice = (Math.imul(turnOf.dice, 1664525) + 1013904223) >>> 0) / 0x100000000;
class OwnDate extends Date { constructor(...parts) { super(...(parts.length ? parts : [turnOf.ms])); } static now() { return turnOf.ms; } }
/** The start of the random numbers. Another number gives other sparks. */
export const SEED = 0x5eed;

// ---- colours: outside [red, green, blue] from 0 to 1, for a script { h, s, v }. In 32 bits, as the fork.
const f = Math.fround, byte = (x) => Math.max(0, Math.min(255, Math.round(x * 255)));
/** The colours of an FX as it starts. */
export const COLOURS = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 1], [0, 0, 0]];
function toHsv(rgb) {
  const [r, g, b] = rgb.map((x) => f(byte(x) / 255)), most = Math.max(r, g, b), wide = f(most - Math.min(r, g, b));
  const h = !wide ? 0 : most === r ? f(f(f(f(g - b) / wide) + 6) % 6 / 6) : most === g ? f(f(f(f(b - r) / wide) + 2) / 6) : f(f(f(f(r - g) / wide) + 4) / 6);
  return Object.freeze({ h, s: most ? f(wide / most) : 0, v: most });
}
const real = (x) => (x - x === 0 ? x : 0), unit = (x) => (x < 0 ? 0 : x > 1 ? 1 : x), level = (x) => f(f(x * 255) + 0.5) | 0;
/** The picture of a script, { h, s, v } for each cell, as red, green, blue and 255. */
function toPixels(map, out) {
  for (let i = 0, o = 0; i < map.length; i += 3, o += 4) {
    let h = real(map[i]); h = f(h - Math.floor(h)); const v = unit(real(map[i + 2])), c = f(v * unit(real(map[i + 1]))), six = f(h * 6), side = six | 0, x = f(c * f(1 - Math.abs(f(six - (side & ~1) - 1)))), low = f(v - c);
    const a = level(f(c + low)), b = level(f(x + low)), z = level(low); let r = a, g = z, l = b;
    switch (side % 6) { case 0: g = b; l = z; break; case 1: r = b; g = a; l = z; break; case 2: r = z; g = a; l = b; break; case 3: r = z; g = b; l = a; break; case 4: r = b; g = z; l = a; break; }
    out[o] = r; out[o + 1] = g; out[o + 2] = l; out[o + 3] = 255;
  }
}

// ---- the settings of a script: "name:presetSize|type:float|display:Size %|values:1,100|write:setSize|read:getSize"
const tidy = (x) => x.trim().split(/\s+/).join(" ");
const SMALL = /\b(?!RGB|BPM|Bass|Mids|Highs|Lows)[A-Z](?=[a-z])/g, UNITS = { "cyc/beat": "cycles each beat", "px/tick": "lights each step", "px/s": "lights each second", "strips/s": "strips each second", "rows/beat": "rows each beat", "%/s": "% each second", "linear/s": "each second" };
/** A name of a script for the screen: with no format of the value and in the English of the desk. */
const nameOf = (x) => { const text = tidy(x.replace(/\s*\((#|hex|[-\d.]+\.\.|x1e)[^)]*\)/g, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/Color/g, "Colour").replace(/Center/g, "Centre").replace(/\(([^)]*)\)/g, (all, unit) => `(${UNITS[unit] ?? unit})`)); return text[0].toUpperCase() + text.slice(1).replace(SMALL, (c) => c.toLowerCase()); };
function settingOf(text) {
  const x = {}; for (const part of text.split("|")) { const [key, value] = part.split(":"); if (value !== undefined) x[tidy(key)] = tidy(key) === "name" || tidy(key) === "values" ? value : tidy(value); }
  const values = x.values?.split(",") ?? [], [from, to] = values.map(Number), kind = { list: "choice", range: "amount", float: "amount", string: "text" }[x.type]; if (!kind || !x.name) return null;
  return { id: x.name, name: x.display ?? x.name, kind, ...(kind === "choice" ? { choices: values } : kind === "amount" ? { whole: x.type === "range", ...(from < to ? { from, to } : {}) } : {}), write: x.write, read: x.read };
}
/** What the operator sees of a setting. With no range in its text, the script says itself how far it goes. */
function shown(one, { write: set, read, ...x }, response) {
  const value = () => { const v = one.algo[read]?.(); return v === undefined ? "" : String(v); }, first = value(), part = response && x.name.match(/^(Reference|LedFx|Segment|Wled) /)?.[1], choices = part && response.choices.filter((c) => c.toLowerCase().includes(part.toLowerCase()));
  const own = { ...x, name: nameOf(part ? x.name.slice(part.length) : x.name), ...(choices?.length ? { when: { id: response.id, choices } } : {}) };
  if (x.kind === "text") return { ...own, kind: /^#[0-9a-f]{6}$/i.test(first) ? "colour" : "text", first }; if (x.kind === "choice") return { ...own, first };
  if (x.to === undefined) { const most = 1e6, end = (v) => { one.algo[set](String(v)); return Number(value()); }, from = end(-most), to = end(most); Object.assign(own, from > -most && to < most ? { from, to } : { from: 0, to: Number(first) * 4 }); }
  return { ...own, first: Number(first) };
}

// ---- 1 script that draws
/** How the picture lies on the lights, with the words of the desk, and the speed. `speed` 2 goes 2 times as fast. With `per` "Beats" the script also follows the tempo, and 120 beats for each minute is its own speed. With "Seconds" the tempo does not change it. */
export const LOOK = { turn: 0, mirror: "Off", blend: "Flip", beat: "Off", parts: "Once each bar", along: "Rows", speed: 1, per: "Beats" };
export const TURNS = [0, 90, 180, 270], MIRRORS = ["Off", "Left and right", "Top and bottom", "Both"], BLENDS = ["Flip", "Highest", "Average", "Add"], ON_BEAT = ["Off", "Mirror", "Invert", "Blackout", "Whiteout"], PARTS = ["Once each bar", "In turn", "Random"], ALONG = ["Rows", "Columns"];
/** Starts a script on `columns` x `rows` lights. `settings`: { id: value }, those that are not here keep the value of the script. Several of 1 script can run at the same time. */
export function make(script, columns, rows, settings = {}, colours = COLOURS, look = {}, seed = SEED) {
  const one = { script, columns, rows, settings: {}, colours, look: { ...LOOK, ...look }, seed, pixels: new Uint8ClampedArray(columns * rows * 4), fault: null };
  start(one, settings); return one;
}
/** From the first picture again: as a new start of its cue. */
export const restart = (one) => start(one, one.settings);
function start(one, settings) {
  Object.assign(one, { dice: one.seed >>> 0, ms: 0, elapsed: 0, renders: 0, last: null, runs: false, steps: null, given: null, canvas: null, epoch: 0, heard: false, settings }); one.pixels.fill(0); for (let i = 3; i < one.pixels.length; i += 4) one.pixels[i] = 255;
  within(one, () => {
    const algo = (one.algo = one.script.includes("/") ? shapeScript(one.script, () => turnOf.beats) : files.scripts[one.script](files.helper, OwnMath, OwnDate)); one.known = (algo.apiVersion >= 2 ? algo.properties : []).map(settingOf).filter(Boolean); one.takes = algo.acceptColors === undefined ? 2 : algo.acceptColors | 0;
    for (const [id, value] of Object.entries(settings)) write(one, id, value);
  });
}
const write = (one, id, value) => { const x = one.known.find((k) => k.id === id); if (x) one.algo[x.write](String(value)); };
/** Runs the code of the script with its own random numbers. A fault stays in `fault`, and the picture before it stays too. */
function within(one, run) { const before = turnOf; turnOf = one; try { one.fault = null; return run(); } catch (e) { one.fault = `${e?.message ?? e}`; } finally { turnOf = before; } }
/** New settings, colours or look for a script that runs. It goes on, but a setting that goes back to the value of the script starts it again. */
export function change(one, { settings, colours, look }) {
  if (colours) one.colours = colours; if (look) one.look = { ...LOOK, ...look };
  if (settings) { const was = one.settings; if (Object.keys(was).some((id) => settings[id] === undefined)) start(one, settings); else { one.settings = settings; one.steps = null; within(one, () => { for (const [id, value] of Object.entries(settings)) if (was[id] !== value) write(one, id, value); }); } }
  if (one.last) one.last = { ...one.last, fresh: true };
}
const facts = new Map();
/** What the operator can set: { colours: how many it takes, settings: [{ id, name, kind, first }] }. `kind`: "choice" with `choices`, "amount" with `from`, `to` and `whole`, "colour" as "#ff0000", or "text". A setting with `when` acts only while the setting `when.id` is one of `when.choices`. */
export function about(script) {
  if (!facts.has(script)) { const one = make(script, 1, 1); facts.set(script, { colours: one.takes, settings: one.known.map((x) => shown(one, x, one.known.find((k) => k.name === "Response"))) }); }
  return facts.get(script);
}

/** The next picture: `pixels`, red, green, blue and 255 for each light, row by row. The array stays the same one: new ImageData(pixels, columns, rows).
 * `now` comes from music.js: { time, beat, bpm, values }. `values` null is no sound. The same `now` again gives the same picture with no work, so each view can ask.
 * After a gap of more than 1 second, or a jump of the song, the script starts again. */
export function draw(one, now) {
  const { last } = one; if (last && last.now === now && !last.fresh) return one.pixels;
  if (last && (now.time < last.now.time - 0.25 || now.time > last.now.time + 1 || now.beat < last.now.beat - 1 || now.beat > last.now.beat + 4)) restart(one);
  const { look } = one, turned = look.turn % 180 !== 0, columns = turned ? one.rows : one.columns, rows = turned ? one.columns : one.rows, plain = !look.turn && look.mirror === "Off" && look.beat === "Off";
  within(one, () => {
    // The clock of the script: with a speed, all that it counts goes faster or slower. The sound stays as it is.
    const { algo } = one, since = passed(one, now), rate = look.speed * (look.per === "Seconds" ? 1 : now.bpm / 120); if (!one.runs) { one.runs = true; one.ms = now.time * 1000; } since.seconds *= rate; one.ms += since.seconds * 1000; one.elapsed += since.seconds * 2; one.beats = look.per === "Seconds" ? one.elapsed : now.beat * look.speed;
    if (one.steps?.columns !== columns || one.steps.rows !== rows) { const n = algo.rgbMapStepCount(columns, rows); one.steps = { columns, rows, count: typeof n === "number" ? Math.max(0, n | 0) : 0 }; }
    if (one.given !== one.colours) paint(one); algo.colors = one.list; if (one.takes > 0) algo.hasUserColors = one.colours.length > 0;
    const step = one.steps.count ? Math.floor(one.elapsed) % one.steps.count : 0; let map;
    if (algo.usesAudio) { algo.displayWidth = columns; algo.displayHeight = rows; map = algo.rgbMap(columns, rows, one.first, step, heardAs(one, now, since)); } else map = algo.rgbMap(columns, rows, one.first, step);
    if (!(map instanceof Float32Array) || map.length !== columns * rows * 3) throw new Error("The script gave no picture");
    if (plain) toPixels(map, one.pixels); else { one.canvas = one.canvas?.length === one.pixels.length ? one.canvas : new Uint8ClampedArray(one.pixels.length); toPixels(map, one.canvas); lay(one, now.beat, columns, rows); }
  });
  one.last = { ...one.last, now, fresh: false }; return one.pixels;
}
/** Settings for a picture that shows what a script can do. With its own values it stands still or stays dark. */
export const SAMPLE = { huemetro: { presetPeriod: "1" }, huerandomflash: { presetProbability: "1" }, huesinglecolor: { presetModulation: "Breath" } };
/** 1 picture that stands still, the same each time: the script runs for `seconds` up to `at`, a beat or a time that `hear` takes, and the picture with the most light of the last second stays. */
export function still(one, hear, at, seconds = 3, rate = 20) {
  restart(one); let most = -1, best; for (let n = Math.round(seconds * rate); n >= 0; n--) { draw(one, hear(at - n / rate)); if (n < rate) { const light = one.pixels.reduce((sum, x) => sum + x, 0); if (light > most) { most = light; best = one.pixels.slice(); } } }
  one.pixels.set(best); return one.pixels;
}
/** The colour of 1 light, from 0 to 1. */
export const lightAt = (one, i) => [one.pixels[i * 4] / 255, one.pixels[i * 4 + 1] / 255, one.pixels[i * 4 + 2] / 255];

/** The colours go to the script when they change. For a colour that the FX does not have, the script gets the first one. */
function paint(one) {
  const { algo, takes, colours } = one, all = colours.map(toHsv), black = toHsv([0, 0, 0]), first = all[0] ?? black, some = (other) => Array.from({ length: Math.max(0, takes) }, (_, i) => all[i] ?? other);
  if ((algo.apiVersion | 0) >= 3) algo.rgbMapSetColors(some(black).map((x) => ({ ...x }))); one.first = first; one.list = Object.freeze(some(first)); one.given = colours;
}
/** What passed since the picture before: seconds, beats, and the beats, bars, onsets and kicks that came. A beat comes 1 time, also when a tap moves it back a little. */
function passed(one, { time, beat, values }) {
  const was = one.last, whole = Math.floor(beat), bar = Math.floor(beat / 4), got = { seconds: 0, beats: 0, bars: 0, onsets: 0, kicks: 0 }; let firedBeat = whole, firedBar = bar;
  if (was) { got.seconds = Math.max(0, time - was.now.time); got.beats = Math.max(0, whole - was.firedBeat); firedBeat = Math.max(whole, was.firedBeat); got.bars = Math.max(0, bar - was.firedBar); firedBar = Math.max(bar, was.firedBar); if (was.now.values && !values) one.epoch++; if (was.now.values && values) { got.onsets = Math.max(0, values.events.onset - was.now.values.events.onset); got.kicks = Math.max(0, values.events.kick - was.now.values.events.kick); } }
  one.renders++; one.last = { now: { time, beat, values }, firedBeat, firedBar, fresh: false }; return got;
}
const NO_BANK = Object.freeze({ count: 0, centersHz: [], minHz: 0, maxHz: 0, processed: [], novelty: [] });
const SILENT = { gateOpen: false, onsetLevel: 0, powers: { beat: 0, bass: 0, low: 0, mid: 0, high: 0 }, raw: { beat: 0, bass: 0, low: 0, mid: 0, high: 0 }, banks: { low: NO_BANK, mid: NO_BANK, full: NO_BANK }, volume: { rawRms: 0, rmsDb: -96, peakDb: -96, normalized: 0 }, pitch: { hz: 0, confidence: 0 }, events: { onset: 0, kick: 0 } };
/** The 5th argument of a script, version 6: the sound, and the beat of the desk. */
function heardAs(one, { beat, bpm, values }, since) {
  const v = values ?? SILENT, phase = beat - Math.floor(beat), barPhase = beat / 4 - Math.floor(beat / 4), beats = since.seconds * 2, { hz } = v.pitch;
  return {
    version: 6, ...v.powers, onset: since.onsets > 0, onsetIntensity: v.onsetLevel, beatFired: since.beats > 0, kickFired: since.kicks > 0, downbeat: since.bars > 0, bpm, phase, barPhase, dt: beats, cosPulse: Math.max(0, Math.cos(phase * Math.PI)),
    sourceId: values ? "audio" : "", profileId: 0, sourceEpoch: one.epoch, frameSequence: one.renders, configRevision: 1, sampleTime: 0, publishTimeNs: 0, available: !!values, status: values ? "available" : "unavailable", staleAgeMs: 0, gateOpen: v.gateOpen,
    banks: v.banks, volume: v.volume, tempo: { valid: true, bpm, confidence: 1, beatPhase: phase, barPhase, beatInBar: ((Math.floor(beat) % 4) + 4) % 4, beatsPerBar: 4 }, powers: { raw: v.raw },
    pitch: { valid: hz > 0, hz, midi: hz > 0 ? 69 + 12 * Math.log2(hz / 440) : 0, confidence: hz > 0 ? v.pitch.confidence : 0 },
    events: { counters: { onset: v.events.onset, beat: Math.floor(beat), kick: v.events.kick, bar: Math.floor(beat / 4) }, delta: { onset: since.onsets, beat: since.beats, kick: since.kicks, bar: since.bars } }, timing: { deltaSeconds: since.seconds, elapsedBeats: beats },
  };
}

// ---- Turn, Mirror and On the beat, as crates/fx-2d
const U64 = (1n << 64n) - 1n, dice = { key: "", part: 0 };
/** Which of the 4 parts a beat changes at random. */
function partAt(seed, beat) { const key = `${seed} ${beat}`; if (dice.key !== key) { let z = ((BigInt(seed) * 0x9e3779b97f4a7c15n) & U64) ^ BigInt(Math.max(0, beat)); z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & U64; z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & U64; dice.key = key; dice.part = Number((z ^ (z >> 31n)) % 4n); } return dice.part; }
/** Lays the picture of the script on the lights: from `canvas` into `pixels`. `w` and `h` are the size of the canvas. */
function lay(one, beat, w, h) {
  const { columns, rows, canvas, pixels, look } = one, { turn, blend, beat: effect } = look, across = look.mirror === "Left and right" || look.mirror === "Both", down = look.mirror === "Top and bottom" || look.mirror === "Both", byRow = look.along === "Rows", whole = Math.max(0, Math.floor(beat)), inBar = whole % 4;
  const source = (c, r) => (turn === 90 ? (h - 1 - c) * w + r : turn === 180 ? (h - 1 - r) * w + w - 1 - c : turn === 270 ? c * w + w - 1 - r : r * w + c) * 4;
  const join = blend === "Highest" ? Math.max : blend === "Average" ? (a, b) => (a + b) >> 1 : (a, b) => Math.min(255, a + b);
  const total = byRow ? rows : columns, edge = (n) => n * Math.floor(total / 4) + Math.min(n, total % 4), part = look.parts === "In turn" ? inBar : partAt(one.seed, whole); let from = 0, to = 0;
  // "Once each bar" changes all 4 parts, and each part mirrors in itself along the columns.
  const all = look.parts === "Once each bar", hits = effect !== "Off" && (!all || inBar === 3), spans = all ? [0, 1, 2, 3] : [part];
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    const o = (r * columns + c) * 4, at = byRow ? r : c, n = hits ? spans.find((k) => at >= edge(k) && at < edge(k + 1)) : undefined, hit = n !== undefined; if (hit) { from = edge(n); to = edge(n + 1); }
    if (hit && (effect === "Blackout" || effect === "Whiteout")) { pixels[o] = pixels[o + 1] = pixels[o + 2] = effect === "Whiteout" ? 255 : 0; continue; }
    const x = hit && effect === "Mirror" ? (byRow ? columns - 1 - c : from + to - 1 - c) : c, invert = hit && effect === "Invert", ox = columns - 1 - x, or = rows - 1 - r;
    if (blend === "Flip") { const p = source(across && x >= columns - (columns >> 1) ? ox : x, down && r >= rows - (rows >> 1) ? or : r); for (let k = 0; k < 3; k++) pixels[o + k] = invert ? 255 - canvas[p + k] : canvas[p + k]; continue; }
    const left = across && ox !== x, under = down && or !== r, a = source(x, r), b = left ? source(ox, r) : 0, d = under ? source(x, or) : 0, e = left && under ? source(ox, or) : 0;
    for (let k = 0; k < 3; k++) { let v = left ? join(canvas[a + k], canvas[b + k]) : canvas[a + k]; if (under) v = join(v, left ? join(canvas[d + k], canvas[e + k]) : canvas[d + k]); pixels[o + k] = invert ? 255 - v : v; }
  }
}

// ---- layers
export const LAYERS = ["Normal", "Mask", "Add", "Subtract"], GIVES = ["Colour", "Brightness"], WHITES = ["RGB", "RGBW", "RGBW brighter"];
const over = (layer, below, value, size) => (layer === "Mask" ? below * (1 - size + size * value / 255) : layer === "Add" ? Math.min(255, below + size * value) : layer === "Subtract" ? Math.max(0, below - size * value) : size * value);
/** Joins the pictures of the FX of 1 cue, all of 1 size, the lowest first: { pixels, layer, size: 0 to 100, gives }. `under`: the light of the cue below them, [r, g, b] from 0 to 1. A script that gives its brightness changes how bright the colours below it are. Writes into `out` and gives it back. */
export function join(list, under = [0, 0, 0], out = new Uint8ClampedArray(list[0].pixels.length)) {
  // A brightness with no colour below it shows on white, as in the FX preview.
  const colours = list.some((x) => x.gives !== "Brightness") || under.some(Boolean), base = colours ? under.map((x) => x * 255) : [255, 255, 255];
  for (let i = 0; i < out.length; i += 4) {
    let [r, g, b] = base, bright = 255;
    for (const { pixels: p, layer = "Normal", size = 100, gives } of list) { const s = size / 100; if (gives === "Brightness") bright = over(layer, bright, 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2], s); else { r = over(layer, r, p[i], s); g = over(layer, g, p[i + 1], s); b = over(layer, b, p[i + 2], s); } }
    const k = bright / 255; out[i] = r * k; out[i + 1] = g * k; out[i + 2] = b * k; out[i + 3] = 255;
  }
  return out;
}
/** The light of 1 lamp that has a white of its own: [red, green, blue, white], from 0 to 1. */
export const whiteOf = (white, [r, g, b]) => { const w = Math.min(r, g, b); return white === "RGBW" ? [r - w, g - w, b - w, w] : white === "RGBW brighter" ? [r, g, b, w] : [r, g, b, 0]; };
