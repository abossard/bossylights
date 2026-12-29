// Rules of the bench. Each function is a calculation: no state, no screen.
import library from "./library.json";

export const LETTERS = {
  d: ["Dimmer", "Intensity"], s: ["Strobe", "Intensity"],
  r: ["Red", "Colour"], g: ["Green", "Colour"], b: ["Blue", "Colour"], w: ["White", "Colour"], a: ["Amber", "Colour"], u: ["UV", "Colour"], l: ["Lime", "Colour"], c: ["Cyan", "Colour"], m: ["Magenta", "Colour"], y: ["Yellow", "Colour"], C: ["Colour wheel", "Colour"],
  P: ["Pan", "Position"], T: ["Tilt", "Position"], v: ["Speed", "Position"],
  z: ["Zoom", "Beam"], f: ["Focus", "Beam"], G: ["Gobo", "Beam"], X: ["Prism", "Beam"], F: ["Frost", "Beam"], i: ["Iris", "Beam"],
  e: ["Program", "Other"], h: ["Mic", "Other"], n: ["Fan", "Other"], o: ["Haze", "Other"], k: ["Control", "Other"],
};
export const GROUPS = ["Intensity", "Colour", "Position", "Beam", "Other"];
const KIND = { "Color Changer": "Wash", Flower: "Effect", "LED Bar (Beams)": "Bar", "LED Bar (Pixels)": "Bar", Smoke: "Haze", Hazer: "Haze", Scanner: "Moving head", "Moving Head": "Moving head", Fan: "Effect" };
export const KINDS = ["Moving head", "Wash", "Bar", "Strobe", "Effect", "Laser", "Haze", "Dimmer", "Other"];
export const TYPES = Object.entries(library).flatMap(([maker, list]) => list.map(([name, kind, modes]) => ({
  key: `${maker}/${name}`, maker, name, kind: KIND[kind] ?? kind,
  modes: modes.map(([mode, letters, heads]) => ({ name: mode, letters, heads: heads ?? null })),
}))).sort((a, b) => a.maker.localeCompare(b.maker) || a.name.localeCompare(b.name));
export const TYPE = new Map(TYPES.map((t) => [t.key, t]));
export const modeOf = (f) => (f.panel ? null : TYPE.get(f.type).modes.find((m) => m.name === f.mode));

// ---- pixel panels
export const CORNERS = ["Top left", "Top right", "Bottom left", "Bottom right"];
export const SPLITS = ["Full rows", "Full pixels", "Fill each universe"];
export const newPanel = () => ({ cols: 80, rows: 4, px: "RGBW", corner: "Top left", wire: "Snake", dir: "Rows", split: "Fill each universe" });
/** Each pixel in the order of the wire: its column and its row on the panel. */
export function wire(p) {
  const down = p.dir === "Columns", lines = down ? p.cols : p.rows, long = down ? p.rows : p.cols, out = [];
  const right = p.corner.endsWith("right"), low = p.corner.startsWith("Bottom");
  for (let line = 0; line < lines; line++) for (let n = 0; n < long; n++) {
    const at = p.wire === "Snake" && line % 2 ? long - 1 - n : n;
    let col = down ? line : at, row = down ? at : line;
    if (right) col = p.cols - 1 - col;
    if (low) row = p.rows - 1 - row;
    out.push([col, row]);
  }
  return out;
}
/** Where each pixel of the wire starts, as an address counted over all universes from 0. */
export function addresses(p, start) {
  const size = p.px.length, line = (p.dir === "Columns" ? p.rows : p.cols) * size, count = p.cols * p.rows, out = [];
  let at = start;
  const jump = (need) => { const rest = 512 - (at % 512); if (need > rest && need <= 512) at += rest; };
  for (let n = 0; n < count; n++) {
    if (p.split === "Full rows" && (n * size) % line === 0) jump(line);
    if (p.split !== "Fill each universe") jump(size);
    out.push(at); at += size;
  }
  return out;
}
const join = (starts, size) => {
  const out = [];
  for (const at of starts) { const last = out.at(-1); if (last && last[0] + last[1] === at && at % 512) last[1] += size; else out.push([at, size]); }
  return out;
};
/** The channels that a fixture takes when it starts at `at`: a list of [first, count]. */
export const span = (f, at) => (f.panel ? join(addresses(f.panel, at), f.panel.px.length) : [[at, modeOf(f).letters.length]]);
export const uni = (at) => Math.floor(at / 512) + 1;
export const place = (at) => `${uni(at)}/${(at % 512) + 1}`;
export const channels = (f) => (f.panel ? f.panel.cols * f.panel.rows * f.panel.px.length : modeOf(f).letters.length);

/** Why `items` ([{ f, at }]) cannot go there, or "". `others`: the fixtures that stay. */
export function refusal(items, others) {
  const used = others.flatMap((o) => span(o, o.at).map(([a, n]) => [a, n, o.name])), mine = [];
  for (const { f, at } of items) {
    if (at < 0 || at >= 512 * 64) return "There is no universe here";
    for (const [a, n] of span(f, at)) {
      if (!f.panel && (a % 512) + n > 512) return `Universe ${uni(a)} ends here`;
      if (a + n > 512 * 64) return "The last universe is 64";
      const hit = used.find(([b, m]) => a < b + m && b < a + n) ?? mine.find(([b, m]) => a < b + m && b < a + n);
      if (hit) return `${hit[2]} is here`;
      mine.push([a, n, f.name]);
    }
  }
  return "";
}
/** Places for `list` one after the other from `from`, each at the next free place. */
export function pack(list, others, from) {
  const done = [], all = [...others]; let at = Math.max(0, from);
  for (const f of list) {
    for (let guard = 0; guard < 5000 && refusal([{ f, at }], all); guard++) {
      const n = f.panel ? 0 : channels(f), over = !f.panel && (at % 512) + n > 512;
      const hit = all.flatMap((o) => span(o, o.at)).filter(([b, m]) => span(f, at).some(([a, k]) => a < b + m && b < a + k)).sort((x, y) => x[0] - y[0])[0];
      at = over ? (Math.floor(at / 512) + 1) * 512 : hit ? hit[0] + hit[1] : at + 1;
    }
    const got = { ...f, at }; done.push(got); all.push(got);
    const last = span(got, at).at(-1); at = last[0] + last[1];
  }
  return done;
}

// ---- light
export const lettersOf = (f) => (f.panel ? ["d", ...f.panel.px.toLowerCase()] : [...new Set(modeOf(f).letters)].filter((l) => LETTERS[l]));
export const headsOf = (f) => (f.panel ? f.panel.cols * f.panel.rows : modeOf(f).heads?.length ?? 1);
export const boardOf = (f) => (f.panel ? [f.panel.cols, f.panel.rows] : [headsOf(f), 1]);
export const hasColour = (f) => lettersOf(f).some((l) => "rgbcmy".includes(l));
/** The colour of 1 head from its values in percent, as [r, g, b] from 0 to 1. `get(letter)` gives a value or undefined. */
export function colourOf(f, get) {
  const has = lettersOf(f), v = (l) => (has.includes(l) ? (get(l) ?? 0) / 100 : 0);
  let c;
  if (has.includes("r")) c = [v("r") + v("w") + v("a") + v("l") * 0.7 + v("u") * 0.35, v("g") + v("w") * 0.95 + v("a") * 0.6 + v("l"), v("b") + v("w") * 0.85 + v("u")];
  else if (has.includes("c")) c = [1 - v("c"), 1 - v("m"), 1 - v("y")];
  else c = /uv/i.test(f.type ?? "") ? [0.42, 0.12, 1] : [1, 0.95, 0.86];
  const level = has.includes("d") ? v("d") : has.includes("r") ? 1 : has.includes("s") ? v("s") : has.includes("o") ? v("o") : 0;
  return c.map((x) => Math.min(1, x) * level);
}
/** The values that give the colour `rgb` (0 to 1 each) on a fixture. */
export function valuesFor(f, [r, g, b]) {
  const has = lettersOf(f), top = Math.max(r, g, b), low = Math.min(r, g, b), out = {}, p = (x) => Math.round(x * 100);
  if (has.includes("r")) {
    const white = has.includes("w") && low > 0.55 ? low : 0;
    Object.assign(out, { r: p(r - white), g: p(g - white), b: p(b - white) }); if (has.includes("w")) out.w = p(white);
  } else if (has.includes("c")) Object.assign(out, { c: p(1 - r), m: p(1 - g), y: p(1 - b) });
  return top >= 0 ? out : out;
}
export const hsv = (h, s, v = 1) => { const f = (n) => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)]; };
export const css = ([r, g, b]) => `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;
export function colourName([r, g, b]) {
  const top = Math.max(r, g, b), low = Math.min(r, g, b); if (top < 0.03) return "Dark"; if ((top - low) / top < 0.18) return "White";
  let h = top === r ? ((g - b) / (top - low) + 6) % 6 : top === g ? (b - r) / (top - low) + 2 : (r - g) / (top - low) + 4; h *= 60;
  return [[14, "Red"], [38, "Orange"], [66, "Yellow"], [95, "Lime"], [150, "Green"], [178, "Turquoise"], [200, "Cyan"], [225, "Steel"], [256, "Blue"], [290, "Violet"], [326, "Magenta"], [346, "Pink"], [361, "Red"]].find(([to]) => h < to)[1];
}
