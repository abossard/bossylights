// The shapes of an FX as scripts: the same contract as the files of fx-scripts/ (rgbMap gives { h, s, v } for each light), so layers, turn, mirror and drives work for both.

export const FX = { Intensity: ["Chase", "Wave", "Pulse", "Sparkle", "Noise", "Strobe"], Colour: ["Rainbow", "Plasma"], Position: ["Circle", "Eight", "Line"] };
export const hsv = (h, s, v = 1) => { const f = (n) => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)]; };
const part = (x) => x - Math.floor(x), turn = (x) => Math.sin(x * 2 * Math.PI), chance = (n) => part(Math.sin(n * 127.1 + 3.7) * 43758.5);
/** An FX now, for the head at `[x, y]` (0 to 1) of its fixture. Intensity gives a factor, Colour an [r, g, b], Position the way of pan and tilt. `lamp` of `count`: its place in all heads of the FX. With few heads, 1 of them always sparkles. */
export function fxNow(fx, beats, [x, y], seed = 0, lamp = 0, count = 99) {
  const at = fx.one ? fx.i / fx.of : (fx.i + x) / fx.of, t = beats / fx.beats, go = part(t - at * (fx.spread / 100)), size = fx.size / 100, plasma = 0.5 + 0.25 * (turn(at * 1.7 + t) + turn(y * 0.8 - t * 0.7 + at));
  if (fx.shape === "Rainbow" || fx.shape === "Plasma") return hsv(part(fx.shape === "Rainbow" ? go : plasma + t * 0.2), size);
  if (FX.Position.includes(fx.shape)) return [(fx.shape === "Eight" ? turn(go * 2) * 0.6 : turn(go)) * 25 * size, fx.shape === "Line" ? 0 : turn(go + 0.25) * 25 * size];
  const w = { Chase: go < 0.25 ? 1 : 0, Strobe: go < 0.4 ? 1 : 0, Wave: 0.5 + 0.5 * turn(go), Pulse: (1 - go) ** 2, Sparkle: chance(seed + Math.floor(t * 8) * 31) > 0.8 || (count <= 16 && lamp === Math.floor(chance(Math.floor(t * 8) * 17.3 + 5) * count)) ? 1 : 0, Noise: plasma ** 2 * 1.4 }[fx.shape];
  return 1 - size * (1 - Math.min(1, w));
}

const AXIS = ["Columns", "Rows", "Both"], SETTINGS = { beats: ["choice", "Beats for 1 cycle", ["1", "2", "4", "8", "16"]], flashes: ["choice", "Flashes in 1 beat", ["1", "2", "4", "8"]], along: ["choice", "Along", AXIS], spread: ["range", "Spread", [0, 100]], size: ["range", "Size", [0, 100]] };
/** Rainbow and Plasma bring their own colours. The others take 1 colour. */
const OWN = FX.Colour, first = (shape) => (shape === "Strobe" ? { flashes: "4", size: 100 } : { beats: OWN.includes(shape) || FX.Position.includes(shape) ? "8" : "4", ...(FX.Position.includes(shape) ? {} : { along: "Columns" }), spread: 100, size: 100 });
/** The shapes: { id, name, group }. Position moves the heads, and has no picture. */
export const SHAPES = Object.entries(FX).flatMap(([group, all]) => all.map((shape) => ({ id: `${group}/${shape}`, name: shape, group, music: false, shape: true })));
/** The movement of a layer as an FX value of model.js, or null when it is a picture. */
export const moveOf = ({ script, settings = {}, level = 100 }) => { const [group, shape] = script.split("/"); if (group !== "Position") return null; const v = { ...first(shape), ...settings }; return { shape, beats: Number(v.beats), size: (Number(v.size) * level) / 100, spread: Number(v.spread) }; };
/** A shape as a script. `beats()` gives the beat of the picture. */
export function shapeScript(id, beats) {
  const [group, shape] = id.split("/"), now = first(shape), algo = { apiVersion: 3, name: shape, acceptColors: group === "Intensity" ? 1 : 0, usesAudio: false, rgbMapStepCount: () => 1, rgbMapSetColors() {}, colors: [] };
  algo.properties = Object.keys(now).map((key) => { const [kind, name, values] = SETTINGS[key]; algo[`set_${key}`] = (v) => { now[key] = kind === "choice" ? (values.includes(`${v}`) ? `${v}` : now[key]) : Math.max(0, Math.min(100, Number(v) || 0)); }; algo[`get_${key}`] = () => now[key]; return `name:${key}|type:${kind === "choice" ? "list" : "range"}|display:${name}|values:${values}|write:set_${key}|read:get_${key}`; });
  algo.rgbMap = (columns, rows) => {
    const map = new Float32Array(columns * rows * 3), fx = { shape, beats: now.flashes ? 1 / Number(now.flashes) : Number(now.beats), size: Number(now.size), spread: now.flashes ? 0 : Number(now.spread), i: 0, of: 1 }, t = beats(), count = columns * rows, paint = algo.colors[0] ?? { h: 0, s: 0, v: 1 };
    if (group === "Position") return map;
    for (let i = 0; i < count; i++) {
      const c = i % columns, r = Math.floor(i / columns), x = (c + 0.5) / columns, y = (r + 0.5) / rows, at = now.along === "Rows" ? [y, x] : now.along === "Both" ? [(x * columns + y * rows) / (columns + rows), y] : [x, y], v = fxNow(fx, t, at, 0, i, count), o = i * 3;
      if (group === "Colour") { const [red, green, blue] = v, top = Math.max(...v), wide = top - Math.min(...v); map[o] = !wide ? 0 : top === red ? (((green - blue) / wide + 6) % 6) / 6 : top === green ? ((blue - red) / wide + 2) / 6 : ((red - green) / wide + 4) / 6; map[o + 1] = top ? wide / top : 0; map[o + 2] = top; }
      else { map[o] = paint.h; map[o + 1] = paint.s; map[o + 2] = paint.v * v; }
    }
    return map;
  };
  return algo;
}
