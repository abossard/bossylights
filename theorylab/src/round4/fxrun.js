// Runs an FX that he builds from layers: each layer is a script or a shape with its settings, and all together are 1 picture on the lights of a fixture, a selection or a group. No store and no screen here.
import { about, change, COLOURS, draw, GIVES, join, LAYERS, LOOK, make, patternOf, scriptsReady } from "./scripts.js";
import { spend } from "./load.js";
import { hear, LOOP } from "./music.js";
import { moveOf } from "./shapes.js";

export { GIVES, LAYERS };
export const ORDERS = ["Loop", "Ping-pong", "Once", "Random"], DIRECTIONS = ["Forward", "Backward"], ROUNDS = [2, 4, 8, 16], RATES = [0.25, 0.5, 1, 2, 4], UNITS = ["Beats", "Seconds"], WAYS = ["RGB", "RGBW exact", "RGBW brighter"];
const copy = (x) => JSON.parse(JSON.stringify(x));
/** What a layer has when it starts. `hold` and the fades are in beats, or in seconds with `per` "Seconds". `round`: how many beats an order that is not Loop takes for 1 way. */
export const LAYER = { settings: {}, colours: COLOURS, invert: false, background: null, order: "Loop", back: false, round: 8, ...LOOK, fadeIn: 0, hold: 0, fadeOut: 0, x: 0, y: 0, layer: "Normal", level: 100, gives: "Colour", on: true };
let count = 0;
export const newLayer = (script, part = {}) => ({ ...copy(LAYER), ...copy(part), script, id: `${Date.now().toString(36)}${count++}` });
/** An FX as a value of a cue: { shape: its name, layers: the lowest first, drives: the channels that it moves, way: how colour goes to the lamps, of: the stored FX }. */
export const newFx = (script, part = {}) => ({ shape: patternOf(script).name, layers: [newLayer(script)], drives: ["Colour"], way: WAYS[1], ...part });
export const nameOfLayer = (x) => patternOf(x.script)?.name ?? x.script;
/** The layers that move the heads, as FX values of model.js. */
export const movesOf = (def) => def.layers.filter((x) => x.on).map((x) => { const m = moveOf(x); return m && { ...m, beats: m.beats / x.speed, way: x.back ? -1 : 1 }; }).filter(Boolean);
/** The colours that a layer gives to its script. */
export const coloursOf = ({ colours, invert }) => (invert ? colours.map((c) => c.map((x) => 1 - x)) : colours);

// ---- 1 layer
const chance = (n) => { const x = Math.sin(n * 127.1 + 3.7) * 43758.5; return x - Math.floor(x); }, TICKS = 8;
function open(layer, columns, rows) { return { text: "", one: make(layer.script, columns, rows, layer.settings, coloursOf(layer), layer), raw: null, tick: null, from: null, now: [], old: [], cell: -1, round: 0, out: new Uint8ClampedArray(columns * rows * 4), at: new Float32Array(columns * rows * 4) }; }
/** The picture of an order that is not Loop: the round before it, or the first half of this one, comes again from a recording of 8 pictures for each beat. */
function ordered(x, layer, live, pos) {
  x.from ??= pos; const all = layer.round * TICKS, n = Math.max(0, Math.floor((pos - x.from) * TICKS)), k = Math.floor(n / all), j = n % all, turn = layer.order === "Ping-pong", play = turn && k % 2 === 1;
  if (k !== x.round) { if (!turn || k % 2 === 0) { x.old = x.now; if (layer.order !== "Once" || k < 1) x.now = []; } x.round = k; }
  if (!play && !(layer.order === "Once" && k > 0) && x.cell !== n) x.now[j] = live.slice(); x.cell = n; const list = layer.order === "Once" || turn ? x.now : x.old, back = (l) => { for (let i = all - 1 - j; i >= 0; i--) if (l[i]) return l[i]; return l.find(Boolean); };
  if (layer.order === "Random") return (x.old.length ? x.old : x.now)[Math.floor(chance(n) * (x.old.length || x.now.length))] ?? live;
  if (layer.order === "Once") return !k ? live : layer.back ? (k === 1 ? back(list) : list.find(Boolean)) ?? live : list.findLast(Boolean) ?? live;
  return (turn ? play && back(list) : k && back(x.old)) || live;
}
function layerNow(x, layer, columns, rows, now, dt) {
  const text = JSON.stringify([layer.settings, layer.colours, layer.invert, layer.turn, layer.mirror, layer.blend, layer.beat, layer.parts, layer.along, layer.speed, layer.per]); if (x.text !== text) { if (x.text) change(x.one, { settings: layer.settings, colours: coloursOf(layer), look: layer }); x.text = text; }
  const beats = layer.per !== "Seconds", pos = beats ? now.beat : now.time, live = draw(x.one, now); let from = live;
  if (layer.order !== "Loop" || layer.back) from = ordered(x, layer, live, pos); else x.from = null;
  if (layer.hold > 0) { const tick = Math.floor(pos / layer.hold); if (tick !== x.tick || !x.raw) { x.tick = tick; x.raw = from.slice(); } from = x.raw; } else x.raw = null;
  const back = layer.background?.map((v) => v * 255), { out, at } = x, up = layer.fadeIn > 0 ? (255 * dt * (beats ? now.bpm / 60 : 1)) / layer.fadeIn : 1e9, down = layer.fadeOut > 0 ? (255 * dt * (beats ? now.bpm / 60 : 1)) / layer.fadeOut : 1e9, dx = ((-layer.x % columns) + columns) % columns, dy = ((-layer.y % rows) + rows) % rows;
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    const o = (r * columns + c) * 4, p = (((r + dy) % rows) * columns + ((c + dx) % columns)) * 4, lit = back ? Math.max(from[p], from[p + 1], from[p + 2]) / 255 : 1;
    for (let k = 0; k < 3; k++) { const to = back ? from[p + k] + back[k] * (1 - lit) : from[p + k], was = at[o + k]; out[o + k] = at[o + k] = to > was ? Math.min(to, was + up) : Math.max(to, was - down); } out[o + 3] = 255;
  }
  return out;
}

// ---- all layers of an FX
const runs = new Map(), DARK = new Uint8ClampedArray(0); let made = 0;
/** 1 FX that runs. `picture(def, columns, rows, now)` gives red, green, blue and 255 for each light, and the same `now` again costs nothing. `layers`: the picture of each layer alone, by its id. `stage`: its light goes to the outputs, so each script reports its time. */
export function runner(stage) {
  let last = null, size = "", all = new Map(), out = DARK;
  return {
    layers: (id) => all.get(id)?.out, fault: () => [...all.values()].map((x) => x.one.fault).find(Boolean) ?? null,
    picture(def, columns, rows, now) {
      const text = `${columns} ${rows}`; if (text !== size) { size = text; all = new Map(); last = null; out = new Uint8ClampedArray(columns * rows * 4); }
      if (last === now) return out; const dt = last ? Math.max(0, Math.min(1, now.time - last.time)) : 0; last = now; const list = [];
      for (const layer of def.layers) {
        if (!scriptsReady(layer.script) || !patternOf(layer.script) || moveOf(layer)) continue; let x = all.get(layer.id); if (x?.one.script !== layer.script) all.set(layer.id, (x = open(layer, columns, rows)));
        const run = () => layerNow(x, layer, columns, rows, now, dt), pixels = stage ? spend(nameOfLayer(layer), run, true) : run(); if (layer.on) list.push({ pixels, layer: list.length ? layer.layer : "Normal", size: layer.level, gives: list.length ? layer.gives : "Colour" });
      }
      if (all.size > def.layers.length) for (const id of all.keys()) if (!def.layers.some((l) => l.id === id)) all.delete(id);
      if (list.length) join(list, undefined, out); else { out.fill(0); for (let i = 3; i < out.length; i += 4) out[i] = 255; } return out;
    },
  };
}
/** The run with this key: the same FX in the same place goes on while its settings change. The keys that nobody asked for in the last 600 pictures go. */
export function runOf(key) { made++; let x = runs.get(key); if (!x) { for (const [k, y] of runs) if (made - y.seen > 200000) runs.delete(k); runs.set(key, (x = { run: runner(key.startsWith("stage ")), seen: 0 })); } x.seen = made; return x.run; }
const stills = new Map(), known = new WeakMap();
/** The picture of an FX that stands still: the brightest one of a part of a loop of music. The same each time. */
export function stillOf(def, columns, rows) {
  const size = `${columns} ${rows} ${scriptsReady()}`, mine = known.get(def.layers) ?? known.set(def.layers, new Map()).get(def.layers); if (mine.has(size)) return mine.get(size);
  const key = JSON.stringify([def.layers.map(({ id, ...x }) => x), size]); let got = stills.get(key); if (got) { mine.set(size, got); return got; } const run = runner(); let most = -1;
  for (let n = 24; n >= 0; n--) { const p = run.picture(def, columns, rows, hear(LOOP, 14.2 - n * 0.25, 120)); if (n < 8) { let sum = 0; for (let i = 0; i < p.length; i += 4) sum += p[i] + p[i + 1] + p[i + 2]; if (sum > most) { most = sum; got = p.slice(); } } }
  if (stills.size > 400) stills.clear(); stills.set(key, got); mine.set(size, got); return got;
}

// ---- which light is which point of the picture
/** Puts lights on 1 picture. `lights`: [{ id, columns, rows, panel }], `grid`: his own rows and columns, { columns, rows, cells: { "12/0": the number of the cell } }. Gives { columns, rows, at: id -> the cell of each head, own: he arranged it }.
 * 1 fixture is its own picture. Bars of 1 size stand below each other. A panel gives its size to the picture, and the other lights take the place of their number in it. All else is a line. */
export function arrange(lights, grid) {
  const at = new Map(), heads = (x) => x.columns * x.rows, total = lights.reduce((n, x) => n + heads(x), 0), all = (n, of) => { const list = Int32Array.from({ length: n }, of); return list; };
  const wall = lights.filter((x) => x.panel || heads(x) > 32).sort((a, b) => heads(b) - heads(a))[0];
  if (grid && !wall) {
    const { columns } = grid, used = new Set(Object.values(grid.cells)); let next = 0, rows = grid.rows; const free = () => { while (used.has(next)) next++; used.add(next); return next; };
    for (const x of lights) at.set(x.id, all(heads(x), (_, h) => { const cell = grid.cells[`${x.id}/${h}`] ?? free(); rows = Math.max(rows, Math.floor(cell / columns) + 1); return cell; })); return { columns, rows, at, own: true };
  }
  if (wall) { let n = 0; const rest = total - heads(wall); for (const x of lights) at.set(x.id, all(heads(x), (_, h) => { if (x === wall) return h; const c = x.panel ? ((h % x.columns) + 0.5) / x.columns : (n++ + 0.5) / rest, r = x.panel ? (Math.floor(h / x.columns) + 0.5) / x.rows : 0.5; return Math.floor(r * wall.rows) * wall.columns + Math.min(wall.columns - 1, Math.floor(c * wall.columns)); })); return { columns: wall.columns, rows: wall.rows, at, wall: wall.id }; }
  if (lights.length > 1 && lights[0].columns > 1 && lights.every((x) => x.columns === lights[0].columns && x.rows === 1)) { lights.forEach((x, r) => at.set(x.id, all(x.columns, (_, h) => r * x.columns + h))); return { columns: lights[0].columns, rows: lights.length, at }; }
  if (lights.length === 1) { at.set(lights[0].id, all(heads(lights[0]), (_, h) => h)); return { columns: lights[0].columns, rows: lights[0].rows, at }; }
  let n = 0; for (const x of lights) at.set(x.id, all(heads(x), () => n++)); return { columns: Math.max(1, total), rows: 1, at };
}
export { about, patternOf };
