import { createSignal } from "solid-js";
import { createStore, produce } from "solid-js/store";

// The desk engine of the two layout concepts. It follows the cue model of DECISIONS.md:
// priority levels, HTP for intensity and LTP for the rest on one level, the programmer above all,
// Grand Master, group masters and Blackout on the intensity only.

export const LEVELS = ["Low", "Normal", "High"];
export const PRESS = ["Hybrid", "Toggle", "Flash"];
export const HYBRID_MS = 350;

const HERO = ["Pan", "Pan fine", "Tilt", "Tilt fine", "Pan/Tilt speed", "Spot: Dimmer", "Spot: Stroboscope", "Color wheel", "Static gobo", "Gobo wheel", "Gobo rotation", "Focus", "Prism", "Wash: Dimmer", "Wash: Stroboscope", "Red", "Green", "Blue", "White", "Colour temperature", "Color macro", "Colour Sequences", "Automatic Shows & Reset"];
const BALL = ["Pan", "Pan Fine", "Tilt", "Tilt Fine", "Pan/Tilt Speed", "Master Dimmer", "Strobe"];
const RGBW = ["Red", "Green", "Blue", "White"];
const lower = ["red", "green", "blue", "white"];

export const FIXTURES = [
  { id: "hero", name: "Mover", type: "Varytec Hero Spot Wash 140 2in1 RGBW+W", mode: "23 Channel", universe: 1, address: 1, channels: 23, pan: 540, tilt: 190, heads: 1 },
  { id: "hazer", name: "Haze", type: "Stairville Hz-200 DMX", mode: "Default", universe: 1, address: 25, channels: 2, heads: 1, excluded: true },
  { id: "thunder", name: "UV wash", type: "Cameo Thunderwash 600 UV", mode: "4 Channel", universe: 1, address: 27, channels: 4, heads: 1 },
  { id: "ball", name: "Ball", type: "Stairville Beam Ball 100 Quad LED", mode: "49-Channel", universe: 1, address: 31, channels: 49, pan: 540, tilt: 360, heads: 10 },
  { id: "frost", name: "Strobe", type: "Eurolite LED IP PIX Strobe Frost", mode: "7 Channel", universe: 1, address: 81, channels: 7, heads: 1 },
  ...[1, 2, 3, 4].map((n) => ({ id: `strip${n}`, name: `LED Matrix line ${n}`, type: "Generic RGBW strip", mode: "80 pixels", universe: n + 1, address: 1, channels: 320, heads: 80, line: n - 1 })),
];
export const fixtureOf = (id) => FIXTURES.find((f) => f.id === id);
const STRIPS = ["strip1", "strip2", "strip3", "strip4"];
export const GROUPS = [
  { name: "LED Matrix", fixtures: STRIPS },
  { name: "Mover", fixtures: ["hero"] },
  { name: "Ball", fixtures: ["ball"] },
  { name: "UV wash", fixtures: ["thunder"] },
  { name: "Strobe", fixtures: ["frost"] },
  { name: "Haze", fixtures: ["hazer"] },
];
const groupOf = (name) => GROUPS.find((g) => g.name === name);
export const hasColour = (f) => f.id !== "hazer" && f.id !== "thunder";

export function channelName(f, offset) {
  if (f.id === "hero") return HERO[offset];
  if (f.id === "hazer") return ["Haze", "Fan Speed"][offset];
  if (f.id === "thunder") return ["Dimmer", "Strobe", "Duration", "Sound"][offset];
  if (f.id === "frost") return ["Red", "Green", "Blue", "Warm white", "Cold white", "Strobe", "Frost"][offset];
  if (f.id === "ball") {
    if (offset < 7) return BALL[offset];
    if (offset > 46) return ["Scenes/Programmes", "Microphone Sensitivity"][offset - 47];
    return `${RGBW[(offset - 7) % 4]} LED ${1 + Math.floor((offset - 7) / 4)}`;
  }
  return `Pixel ${1 + Math.floor(offset / 4)} ${lower[offset % 4]}`;
}
// Which attribute a channel belongs to: Why reads the source of that attribute.
export function attributeOf(f, offset) {
  if (f.id === "hero") return offset < 5 ? "position" : offset === 5 || offset === 13 ? "intensity" : offset === 6 || offset === 14 ? "strobe" : offset >= 15 && offset <= 18 ? "colour" : offset >= 7 && offset <= 12 ? "beam" : null;
  if (f.id === "hazer" || f.id === "thunder") return offset === 0 ? "intensity" : null;
  if (f.id === "ball") return offset < 5 ? "position" : offset === 5 ? "intensity" : offset === 6 ? "strobe" : offset < 47 ? "colour" : null;
  if (f.id === "frost") return offset < 5 ? "colour" : offset === 5 ? "strobe" : null;
  return "colour";
}
export function fixtureAt(universe, address) {
  return FIXTURES.find((f) => f.universe === universe && address >= f.address && address < f.address + f.channels);
}

export const PALETTES = {
  Ember: [1, 0.22, 0.02, 0],
  Sodium: [1, 0.55, 0.05, 0.1],
  Steel: [0.35, 0.6, 1, 0.25],
  Ice: [0.6, 0.9, 1, 0.8],
  Cobalt: [0.02, 0.1, 1, 0],
  Red: [1, 0, 0, 0],
  White: [0.8, 0.8, 0.8, 1],
};
const swatch = ([r, g, b, w]) => `rgb(${[r, g, b].map((v) => Math.round(255 * Math.min(1, v * 0.85 + w * 0.3))).join(",")})`;
export const paletteSwatch = (name) => swatch(PALETTES[name]);
const WHEEL = { White: 0, Orange: 32, "Light blue": 104 };
// Position palettes: a cue of round 2 refers to them by name.
export const POSITIONS = {
  Door: { pan: 0.5, tilt: 0.2 },
  Floor: { pan: 0.5, tilt: 0.3 },
  Crowd: { pan: 0.5, tilt: 0.25 },
  "Ball home": { pan: 0.5, tilt: 0.42 },
};

// The garage show "Sodium and steel" as cue stacks to busk. One row for each part of the rig.
const p = (palette) => ({ palette });
export const STACKS = [
  { name: "Ember", colour: "Ember", cue: [{ group: "LED Matrix", intensity: { fx: "breathe", base: 0.25, depth: 0.2, beats: 8 }, colour: p("Ember") }] },
  { name: "Sodium tide", colour: "Sodium", cue: [{ group: "LED Matrix", intensity: 0.7, colour: { fx: "tide", a: "Sodium", b: "Ember", beats: 8 } }] },
  { name: "Steel", colour: "Steel", cue: [{ group: "LED Matrix", intensity: 0.8, colour: { fx: "tide", a: "Steel", b: "Ice", beats: 4 } }] },
  { name: "Cobalt", colour: "Cobalt", cue: [{ group: "LED Matrix", intensity: 0.6, colour: p("Cobalt") }] },
  { name: "Steel run", colour: "Ice", cue: [{ group: "LED Matrix", intensity: 1, colour: { fx: "run", a: "Ice", b: "Cobalt", beats: 2 } }] },
  { name: "Sparkle", colour: "White", cue: [{ group: "LED Matrix", intensity: 1, colour: { fx: "sparkle", a: "White", b: "Steel", beats: 1 } }] },
  { name: "Lines swap", colour: "Sodium", cue: [{ group: "LED Matrix", intensity: 0.9, colour: { fx: "split", a: "Sodium", b: "Steel", beats: 1 } }] },
  null,
  { name: "Door gobo", colour: "Sodium", cue: [{ group: "Mover", intensity: 1, position: { pan: 0.5, tilt: 0.2 }, beam: { wheel: "Orange", rgobo: 42 } }] },
  { name: "Floor eight", colour: "Sodium", cue: [{ group: "Mover", intensity: 1, position: { pan: 0.5, tilt: 0.3, fx: "eight", size: [0.07, 0.07], beats: 16 }, beam: { wheel: "Orange", rgobo: 42, spin: 40 } }] },
  { name: "Wall sweep", colour: "Steel", cue: [{ group: "Mover", intensity: 1, position: { pan: 0.5, tilt: 0.3, fx: "sweep", size: [0.16, 0], beats: 16 }, beam: { wheel: "Light blue", rgobo: 22 } }] },
  { name: "Prism", colour: "Ice", cue: [{ group: "Mover", intensity: 1, position: { pan: 0.5, tilt: 0.3, fx: "eight", size: [0.1, 0.05], beats: 8 }, beam: { wheel: "White", rgobo: 52, prism: 146 } }] },
  { name: "Mover wash", colour: "Cobalt", cue: [{ group: "Mover", intensity: 0.9, colour: p("Cobalt"), position: { pan: 0.5, tilt: 0.25 } }] },
  null, null, null,
  { name: "UV", colour: "Cobalt", cue: [{ group: "UV wash", intensity: 1 }] },
  { name: "Ball sweep", colour: "Steel", cue: [{ group: "Ball", intensity: 1, colour: { fx: "tide", a: "Steel", b: "Cobalt", beats: 4 }, position: { pan: 0.5, tilt: 0.42, fx: "sweep", size: [0.4, 0.06], beats: 16 } }] },
  { name: "Ball sodium", colour: "Sodium", cue: [{ group: "Ball", intensity: 1, colour: { fx: "split", a: "Sodium", b: "Ember", beats: 2 }, position: { pan: 0.5, tilt: 0.42, fx: "eight", size: [0.2, 0.1], beats: 8 } }] },
  { name: "Blinder hit", colour: "White", press: "Flash", level: "High", cue: [{ group: "Strobe", intensity: 1, colour: p("White") }, { group: "LED Matrix", intensity: 1, colour: p("White") }] },
  { name: "Strobe", colour: "White", press: "Flash", level: "High", cue: [{ group: "Strobe", intensity: 1, colour: p("White"), strobe: 0.7 }] },
  { name: "Red wash", colour: "Red", cue: [{ group: "Strobe", intensity: 0.5, colour: p("Red") }] },
  null, null,
  { name: "Peak", colour: "Ice", cols: 2, cue: [{ group: "LED Matrix", intensity: 1, colour: { fx: "run", a: "Sodium", b: "Steel", beats: 1 } }, { group: "Ball", intensity: 1, colour: { fx: "split", a: "Sodium", b: "Steel", beats: 1 }, position: { pan: 0.5, tilt: 0.42, fx: "sweep", size: [0.4, 0.1], beats: 4 } }, { group: "Mover", intensity: 1, position: { pan: 0.5, tilt: 0.3, fx: "eight", size: [0.12, 0.06], beats: 4 }, beam: { wheel: "White", rgobo: 52, prism: 60 } }] },
  null,
  { name: "Undertow", colour: "Cobalt", cols: 2, cue: [{ group: "LED Matrix", intensity: 0.4, colour: p("Cobalt") }, { group: "UV wash", intensity: 1 }, { group: "Ball", intensity: 0.8, colour: p("Cobalt"), position: { pan: 0.5, tilt: 0.42, fx: "sweep", size: [0.3, 0], beats: 32 } }] },
  null,
  { name: "Last light", colour: "Ember", cols: 2, level: "Low", cue: [{ group: "LED Matrix", intensity: 0.12, colour: p("Ember") }, { group: "Mover", intensity: 0.5, position: { pan: 0.5, tilt: 0.2 }, beam: { wheel: "Orange", gobo: 44 } }] },
];

function firstShow() {
  const stacks = {};
  const cells = [];
  STACKS.forEach((s, i) => {
    if (!s) return;
    const id = `s${i}`;
    stacks[id] = { id, number: Object.keys(stacks).length + 1, name: s.name, colour: s.colour, level: s.level ?? "Normal", press: s.press ?? "Hybrid", cue: s.cue };
    cells.push({ stack: id, col: 1 + (i % 8), row: 1 + Math.floor(i / 8), cols: s.cols ?? 1, rows: 1 });
  });
  return { stacks, pages: [{ name: "Page 1", cells }, { name: "Page 2", cells: [] }] };
}

const TAU = Math.PI * 2;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const frac = (v) => v - Math.floor(v);
const colourOf = (v) => (typeof v === "string" ? PALETTES[v] : v);
const noise = (n) => frac(Math.sin(n * 127.1) * 43758.5453);

function colourAt(value, head, heads, line, beat) {
  if (Array.isArray(value)) return value;
  if (value.palette) return PALETTES[value.palette];
  const a = colourOf(value.a);
  const b = colourOf(value.b);
  const x = head / heads / (value.size ?? 1);
  const turn = beat / value.beats;
  if (value.fx === "tide") return mix(a, b, 0.5 + 0.5 * Math.sin(TAU * (x * 1.5 - turn + line * 0.13)));
  if (value.fx === "run") return mix(b.map((v) => v * 0.08), a, Math.max(0, 1 - Math.abs(frac(x - turn + line * 0.25) - 0.5) * 7));
  if (value.fx === "sparkle") return mix(b.map((v) => v * 0.05), a, noise(head + line * 97 + Math.floor(beat * 4) * 13) > 0.9 ? 1 : 0);
  if (value.fx === "split") return (Math.floor(turn) + line + Math.floor(x * 2)) % 2 ? a : b;
  return a;
}
function intensityAt(value, beat) {
  if (typeof value === "number") return value;
  return value.base + value.depth * (0.5 + 0.5 * Math.sin((TAU * beat) / value.beats));
}
function positionAt(value, beat) {
  let { pan, tilt } = value.palette ? POSITIONS[value.palette] : value;
  const a = (TAU * beat) / (value.beats ?? 1);
  if (value.fx === "eight") [pan, tilt] = [pan + value.size[0] * Math.sin(a), tilt + value.size[1] * Math.sin(2 * a)];
  if (value.fx === "sweep") [pan, tilt] = [pan + value.size[0] * Math.sin(a), tilt + value.size[1] * Math.cos(a)];
  return { pan, tilt };
}
const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
const put16 = (u, at, v) => {
  const n = Math.max(0, Math.min(65535, Math.round(v * 65535)));
  u[at] = n >> 8;
  u[at + 1] = n & 255;
};
const ATTRIBUTES = ["intensity", "colour", "position", "beam", "strobe", "channels"];
const keyOf = (cell) => cell.id ?? cell.stack;
const entryOf = (stack, id, attribute) =>
  stack.cue.find((e) => e.fixture === id && e[attribute] !== undefined) ?? stack.cue.find((e) => e.group && groupOf(e.group).fixtures.includes(id) && e[attribute] !== undefined);

// `show` makes the first show: round 2 gives its own. The default is the show of concepts A and B.
export function createDesk({ show = firstShow } = {}) {
  const first = show();
  const [state, set] = createStore({
    stacks: first.stacks,
    pages: first.pages,
    page: 0,
    running: {},
    grand: 100,
    masters: [{ group: "LED Matrix", level: 100 }, { group: "Mover", level: 100 }, { group: "Ball", level: 100 }, { group: "UV wash", level: 100 }, { group: "Strobe", level: 100 }],
    haze: 60,
    blackout: false,
    bpm: 120,
    lock: false,
    tool: null,
    optionsOf: null,
    moving: null,
    refusal: "",
    selection: [],
    programmer: {},
    channel: null,
    fixture: null,
    debug: false,
    palettes: Object.keys(PALETTES),
  });
  let order = 0;
  let held = false;
  let beat = 0;
  let last = performance.now();
  let taps = [];
  let universes = new Map([1, 2, 3, 4, 5].map((u) => [u, new Uint8Array(512)]));
  let why = {};
  // When each programmer value was set, and the value of the selected channel over the last 60 s.
  const handAt = {};
  let history = [];
  let historyOf = "";
  const [frame, setFrame] = createSignal({ universes, why, beat: 0 }, { equals: false });
  let shown = 0;

  const refuse = (text) => {
    set("refusal", text);
    if (text) setTimeout(() => state.refusal === text && set("refusal", ""), 3500);
    return false;
  };
  const cellOf = (stack) => {
    for (const [index, page] of state.pages.entries()) {
      const cell = page.cells.find((c) => keyOf(c) === stack);
      if (cell) return { ...cell, page: index };
    }
    return null;
  };
  // A page has its own grid: 8 by 8 when it gives no columns and rows.
  const gridOf = (page) => [state.pages[page].cols ?? 8, state.pages[page].rows ?? 8];
  const freeAt = (page, col, row, cols, rows, but) =>
    col + cols - 1 <= gridOf(page)[0] && row + rows - 1 <= gridOf(page)[1] &&
    !state.pages[page].cells.some((c) => keyOf(c) !== but && col < c.col + c.cols && c.col < col + cols && row < c.row + c.rows && c.row < row + rows);
  const firstFree = () => {
    for (const [index] of state.pages.entries())
      for (let row = 1; row <= gridOf(index)[1]; row += 1) for (let col = 1; col <= gridOf(index)[0]; col += 1) if (freeAt(index, col, row, 1, 1)) return { page: index, col, row };
    return null;
  };

  // `by`: the cue stack and the cue that started it with Go. Null: by hand.
  const start = (id, flash = false, by = null) => set("running", id, { since: (order += 1), flash, at: Date.now(), by });
  const stop = (id) => {
    if (state.stacks[id]?.cues) {
      for (const ref of Object.keys(state.running).filter((ref) => state.running[ref].by?.stack === id)) stop(ref);
      set("stacks", id, "at", -1);
    }
    set("running", produce((r) => { delete r[id]; }));
  };
  // The fader of a cue stack: zero stops it, it starts again when the fader leaves zero (M17, M18).
  function fade(id, level) {
    const was = state.stacks[id].fader ?? 0;
    set("stacks", id, "fader", level);
    if (level === 0) stop(id);
    else if (was === 0 || !state.running[id]) start(id);
  }
  // Go and Back of a cue stack with cue timing: the cue starts the cue stacks it refers to (M4).
  // `from`: the cue of the cue stack above that starts this cue stack (a cue stack in a cue stack).
  function go(id, by = 1, from = null) {
    const stack = state.stacks[id];
    const next = stack.at + by;
    if (next >= stack.cues.length) return refuse(`${stack.cues[stack.cues.length - 1].name} is the last cue.`);
    if (next < 0) return refuse(stack.at < 0 ? "Press Go first." : `${stack.cues[0].name} is the first cue.`);
    const before = stack.at >= 0 ? stack.cues[stack.at].refs : [];
    const now = stack.cues[next].refs;
    for (const ref of before) if (!now.includes(ref) && state.running[ref]?.by?.stack === id) stop(ref);
    set("stacks", id, "at", next);
    start(id, false, from ?? state.running[id]?.by ?? null);
    for (const ref of now) {
      if (!state.stacks[ref].cues) start(ref, false, { stack: id, cue: next });
      else if (!state.running[ref]) go(ref, 1, { stack: id, cue: next });
    }
  }

  // A press on the button of a cue stack. The tools Move, Cue stack options and Remove take the press first.
  function down(id) {
    if (state.tool === "Cue stack options") return void set("optionsOf", id);
    if (state.tool === "Move") return void set("moving", id);
    if (state.tool === "Remove") {
      stop(id);
      set("pages", (pages) => pages.map((page) => ({ ...page, cells: page.cells.filter((c) => c.stack !== id) })));
      set("stacks", produce((s) => { delete s[id]; }));
      return void set("tool", null);
    }
    const stack = state.stacks[id];
    const run = state.running[id];
    if (stack.press === "Toggle") return run ? stop(id) : start(id);
    if (run && !run.flash) return void set("running", id, "ending", true);
    start(id, true);
    set("running", id, "downAt", performance.now());
  }
  function up(id) {
    const run = state.running[id];
    if (!run || state.tool) return;
    if (run.ending) return stop(id);
    if (!run.flash) return;
    const tap = performance.now() - run.downAt < HYBRID_MS;
    if (state.stacks[id].press === "Hybrid" && tap) set("running", id, { flash: false });
    else stop(id);
  }
  function pressCell(col, row) {
    if (state.tool !== "Move" || !state.moving) return;
    const cell = cellOf(state.moving);
    if (!freeAt(state.page, col, row, cell.cols, cell.rows, keyOf(cell))) refuse(col + cell.cols - 1 > gridOf(state.page)[0] || row + cell.rows - 1 > gridOf(state.page)[1] ? "The button goes past the edge of the page." : "The button covers another control.");
    else {
      const { page: _, ...moved } = cell;
      set("pages", cell.page, "cells", (cells) => cells.filter((c) => keyOf(c) !== keyOf(cell)));
      set("pages", state.page, "cells", (cells) => [...cells, { ...moved, col, row }]);
    }
    set({ tool: null, moving: null });
  }
  function tool(name) {
    if (name === "Lock") return void set({ lock: !state.lock, tool: null, moving: null });
    if (state.lock && name === "Move") return refuse("Execute is locked.");
    set({ tool: state.tool === name ? null : name, moving: null, optionsOf: name === "Cue stack options" ? state.optionsOf : null });
  }
  function size(id, cols, rows) {
    if (state.lock) return refuse("Execute is locked.");
    const cell = cellOf(id);
    if (cell.col + cols - 1 > gridOf(cell.page)[0] || cell.row + rows - 1 > gridOf(cell.page)[1]) return refuse("The button goes past the edge of the page.");
    if (!freeAt(cell.page, cell.col, cell.row, cols, rows, id)) return refuse("The button covers another control.");
    set("pages", cell.page, "cells", (c) => keyOf(c) === id, { cols, rows });
  }

  // ---- the programmer
  function select(ids) {
    const all = ids.every((id) => state.selection.includes(id));
    set("selection", all ? state.selection.filter((id) => !ids.includes(id)) : [...new Set([...state.selection, ...ids])]);
  }
  function setValue(attribute, value, ids = state.selection) {
    for (const id of ids) {
      set("programmer", produce((p) => {
        p[id] ??= {};
        if (value === undefined) delete p[id][attribute];
        else p[id][attribute] = value;
      }));
      handAt[id] = { ...handAt[id], [attribute]: Date.now() };
    }
  }
  // One DMX value of one fixture, by hand. The engine applies it last.
  function setChannel(id, offset, value) {
    set("programmer", id, (v) => ({ ...(v ?? {}), channels: { ...(v?.channels ?? {}), [offset]: value } }));
    handAt[id] = { ...handAt[id], channels: Date.now() };
  }
  const programmed = (attribute) => state.programmer[state.selection[0]]?.[attribute];
  function release() {
    set("programmer", produce((p) => { for (const id of Object.keys(p)) delete p[id]; }));
    for (const id of Object.keys(handAt)) delete handAt[id];
  }
  function record() {
    const ids = Object.keys(state.programmer);
    if (!ids.length) return refuse("Select a fixture");
    const free = firstFree();
    if (!free) return refuse("No cell is free.");
    const number = 1 + Math.max(0, ...Object.values(state.stacks).map((s) => s.number));
    const id = `r${number}`;
    const cue = ids.map((fixture) => ({ fixture, ...JSON.parse(JSON.stringify(state.programmer[fixture])) }));
    set("stacks", id, { id, number, name: `Cue stack ${number}`, colour: "White", level: "Normal", press: "Hybrid", cue });
    set("pages", free.page, "cells", (cells) => [...cells, { stack: id, col: free.col, row: free.row, cols: 1, rows: 1 }]);
    release();
    set("selection", []);
    start(id);
  }
  function releaseAll() {
    set("running", produce((r) => { for (const id of Object.keys(r)) delete r[id]; }));
    for (const stack of Object.values(state.stacks)) if (stack.cues) set("stacks", stack.id, "at", -1);
    release();
  }
  function tap() {
    const now = performance.now();
    taps = [...taps.filter((t) => now - t < 2500), now];
    if (taps.length > 1) set("bpm", Math.round((60000 * (taps.length - 1)) / (now - taps[0])));
  }

  // ---- one frame: each attribute of each fixture from its source, then the DMX bytes
  function resolve(now) {
    beat += ((now - last) / 60000) * state.bpm;
    last = now;
    const next = new Map([1, 2, 3, 4, 5].map((u) => [u, new Uint8Array(512)]));
    const sources = {};
    const dark = state.blackout || held;
    for (const f of FIXTURES) {
      const got = {};
      const from = {};
      for (const attribute of ATTRIBUTES) {
        const hand = state.programmer[f.id]?.[attribute];
        if (hand !== undefined) {
          got[attribute] = hand;
          from[attribute] = { programmer: true };
          continue;
        }
        let best = null;
        for (const id of Object.keys(state.running)) {
          const stack = state.stacks[id];
          if (!stack) continue;
          const entry = entryOf(stack, f.id, attribute);
          if (!entry) continue;
          const level = LEVELS.indexOf(stack.level);
          const value = attribute === "intensity" ? intensityAt(entry.intensity, beat) * ((stack.fader ?? 100) / 100) : entry[attribute];
          const since = state.running[id].since;
          const wins = !best || level > best.level || (level === best.level && (attribute === "intensity" ? value > best.value : since > best.since));
          if (wins) best = { level, value, since, stack: id, palette: attribute === "colour" ? entry.colour.palette : undefined };
        }
        if (best) {
          got[attribute] = best.value;
          from[attribute] = { stack: best.stack, palette: best.palette };
        }
      }
      sources[f.id] = from;
      const u = next.get(f.universe);
      const at = f.address - 1;
      // The channel values of the programmer and of a cue come last. Blackout still takes the intensity.
      const raw = () => {
        for (const [offset, v] of Object.entries(got.channels ?? {})) {
          const kind = attributeOf(f, Number(offset));
          if (!(dark && (kind === "intensity" || (kind === "colour" && f.id !== "hero")))) u[at + Number(offset)] = v;
        }
      };
      if (f.id === "hazer") {
        const haze = got.intensity ?? state.haze / 100;
        u[at] = byte(haze);
        u[at + 1] = haze > 0 ? 200 : 0;
        raw();
        continue;
      }
      let level = got.intensity === undefined ? 0 : typeof got.intensity === "number" ? got.intensity : intensityAt(got.intensity, beat);
      level *= state.grand / 100;
      for (const master of state.masters) if (groupOf(master.group)?.fixtures.includes(f.id)) level *= master.level / 100;
      if (dark) level = 0;
      const strobe = got.strobe ? got.strobe : 0;
      const position = got.position ? positionAt(got.position, beat) : { pan: 0.5, tilt: f.id === "ball" ? 0.42 : 0.25 };
      const colour = (head) => (got.colour ? colourAt(got.colour, head, f.heads, f.line ?? 0, beat) : [1, 1, 1, 1]);
      if (f.id === "hero") {
        put16(u, at, position.pan);
        put16(u, at + 2, position.tilt);
        const beam = got.beam ?? {};
        const wash = got.colour !== undefined && !got.beam;
        u[at + 5] = wash ? 0 : byte(level);
        u[at + 6] = strobe ? 10 + Math.round(strobe * 240) : 0;
        u[at + 7] = typeof beam.wheel === "number" ? beam.wheel : WHEEL[beam.wheel] ?? 0;
        u[at + 8] = beam.gobo ?? 0;
        u[at + 9] = beam.rgobo ?? 0;
        u[at + 10] = beam.spin ?? 0;
        u[at + 12] = beam.prism ?? 0;
        u[at + 13] = wash ? byte(level) : 0;
        if (wash) colour(0).forEach((v, i) => { u[at + 15 + i] = byte(v); });
      } else if (f.id === "thunder") {
        u[at] = byte(level);
      } else if (f.id === "ball") {
        put16(u, at, position.pan);
        put16(u, at + 2, position.tilt);
        u[at + 5] = byte(level);
        u[at + 6] = strobe ? 10 + Math.round(strobe * 245) : 0;
        for (let head = 0; head < 10; head += 1) colour(head).forEach((v, i) => { u[at + 7 + head * 4 + i] = byte(v); });
      } else if (f.id === "frost") {
        const c = colour(0);
        [c[0], c[1], c[2], c[3], c[3]].forEach((v, i) => { u[at + i] = byte(v * level); });
        u[at + 5] = strobe ? 9 + Math.round(strobe * 246) : 0;
      } else {
        for (let head = 0; head < 80; head += 1) {
          const c = colour(head);
          for (let i = 0; i < 4; i += 1) u[at + head * 4 + i] = byte(c[i] * level);
        }
      }
      raw();
    }
    universes = next;
    why = sources;
    if (now - shown > 90) {
      shown = now;
      const picked = state.channel ? `${state.channel.universe}/${state.channel.address}` : "";
      if (picked !== historyOf) [history, historyOf] = [[], picked];
      if (picked) {
        history.push([now, next.get(state.channel.universe)[state.channel.address - 1]]);
        while (history[0][0] < now - 60000) history.shift();
      }
      setFrame({ universes, why, beat });
    }
    return universes;
  }

  // Why: the chain that gives one channel its value.
  function whyOf(universe, address) {
    const f = fixtureAt(universe, address);
    if (!f) return null;
    const offset = address - f.address;
    const attribute = attributeOf(f, offset);
    const from = attribute ? frame().why[f.id]?.[attribute] : null;
    const value = frame().universes.get(universe)[address - 1];
    const base = { fixture: f, channel: channelName(f, offset), value, attribute };
    if (!from) return base;
    if (from.programmer) return { ...base, programmer: true };
    const cell = cellOf(from.stack);
    return { ...base, stack: state.stacks[from.stack], cell, palette: from.palette };
  }

  // Why, round 2: each source that sets the attribute of a fixture, the source in control first.
  function sourcesOf(id, attribute) {
    const list = [];
    const hand = state.programmer[id]?.[attribute];
    if (hand !== undefined) list.push({ programmer: true, at: handAt[id]?.[attribute] ?? Date.now(), value: typeof hand === "number" ? hand : null });
    for (const sid of Object.keys(state.running)) {
      const stack = state.stacks[sid];
      const entry = stack && entryOf(stack, id, attribute);
      if (!entry) continue;
      const run = state.running[sid];
      const value = attribute === "intensity" ? intensityAt(entry.intensity, beat) * ((stack.fader ?? 100) / 100) : null;
      list.push({ stack, cell: cellOf(sid), level: LEVELS.indexOf(stack.level), value, since: run.since, at: run.at, by: run.by && { stack: state.stacks[run.by.stack], cue: run.by.cue } });
    }
    const rank = (x) => (x.programmer ? [9, 0] : [x.level, attribute === "intensity" ? x.value : x.since]);
    list.sort((x, y) => { const [a, b] = [rank(x), rank(y)]; return b[0] - a[0] || b[1] - a[1]; });
    const top = list[0];
    return list.map((x, i) => {
      if (i === 0) {
        const next = list[1];
        const reason = x.programmer ? "The programmer has priority" : !next ? "No other source sets it" : next.level < x.level ? "Higher priority level" : attribute === "intensity" ? "Highest intensity" : "Latest";
        return { ...x, control: true, reason };
      }
      const reason = top.programmer ? "The programmer has priority" : x.level < top.level ? "Lower priority level" : attribute === "intensity" ? "Lower intensity" : "Not the latest";
      return { ...x, control: false, reason };
    });
  }
  // The masters that scale the intensity of a fixture, each with the value before and after it.
  function mastersOf(id) {
    const top = sourcesOf(id, "intensity")[0];
    let level = top?.value ?? 0;
    const chain = [];
    const scale = (name, by) => { const before = level; level *= by; chain.push({ name, before, after: level }); };
    scale(`Grand Master ${state.grand}%`, state.grand / 100);
    for (const master of state.masters) if (groupOf(master.group)?.fixtures.includes(id)) scale(`Group master ${master.group} ${master.level}%`, master.level / 100);
    scale(state.blackout || held ? "Blackout on" : "Blackout off", state.blackout || held ? 0 : 1);
    return chain;
  }
  function storePalette(name, value) {
    PALETTES[name] = value;
    set("palettes", Object.keys(PALETTES));
  }

  return {
    state, set, frame, resolve, whyOf, cellOf, keyOf, gridOf,
    fade, go, setChannel, sourcesOf, mastersOf, storePalette,
    history: () => history,
    down, up, pressCell, tool, size, start, stop,
    select, setValue, programmed, release, record, releaseAll, tap, refuse,
    hold: (on) => { held = on; },
    addPage: () => (state.lock ? refuse("Execute is locked.") : set("pages", (pages) => [...pages, { name: `Page ${pages.length + 1}`, cells: [] }])),
    usedBy: (palette) => Object.values(state.stacks).filter((s) => s.cue.some((e) => e.colour?.palette === palette || e.colour?.a === palette || e.colour?.b === palette || e.position?.palette === palette)),
  };
}
