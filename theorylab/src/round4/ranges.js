// What each part of the values of a channel does: a colour, a gobo, open, a strobe from slow to fast. Pure functions. The data is ranges.json (make-library.py), and loadRanges() gets it after the start of the page.
// A range is { name, kind, from, to, amount, up, ... }: `from` and `to` are DMX, 0 to 255. An amount has a meaning at each place, and `up` is 1 from slow to fast and -1 from fast to slow.
// Kinds: open, closed, none, colour (colours: 1 or 2), gobo (gobo, shake; with half also gobo2), prism (facets), turn (turn: 1 clockwise, -1, 0 stop; prism: it is in the light), angle (degrees), rainbow, strobe (wave, hz), level, program, sound, control.
let data = null, loading = null;
const unpacked = new Map();
/** The data, 1 time. All other functions say "no ranges" until it is here. */
export const loadRanges = () => (loading ??= import("./ranges.json", { with: { type: "json" } }).then(async ({ default: { gzip } }) => {
  const bytes = Uint8Array.from(atob(gzip), (x) => x.charCodeAt(0));
  data = JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
}));

const unpack = (i) => { // a list as it is in the file: [width, item, number of the name], or [-n, ...] for n ranges that count up
  const x = data.lists[i], out = []; let at = 0;
  for (let p = 0; p < x.length;) {
    const n = x[p] < 0 ? -x[p++] : 1, width = x[p++], [name, kind, m = {}] = data.items[x[p++]], first = name.includes("#") ? x[p++] : 0;
    for (let k = 0; k < n; k++, at += width) out.push({ name: name.replace("#", first + k), kind, from: at, to: at + width - 1, amount: "u" in m, up: m.u ?? 1, ...(m.c && { colours: m.c }), ...("g" in m && { gobo: data.gobos[m.g] }), ...("g2" in m && { gobo2: data.gobos[m.g2] }), ...(m.half && { half: true }), ...(m.k && { shake: true }), ...("t" in m && { turn: m.t }), ...(m.p && { prism: true }), ...(m.f && { facets: m.f }), ...(m.d && { degrees: m.d }), ...(m.h && { hz: m.h }), ...(m.w && { wave: m.w }) });
  }
  return out;
};
const listOf = (i) => { if (!unpacked.has(i)) unpacked.set(i, unpack(i)); return unpacked.get(i); };

/** The channels of a letter that have ranges: [{ name, list }]. The best one is first: the wheel before its rotation. `mode` is the place of the mode in the library; without it, all channels of the type. */
export function channelsOf(type, letter, mode) {
  const [letters, names, lists, modes] = data?.types[type] ?? [""], has = modes && mode !== undefined ? BigInt(`0x${modes[mode] ?? 0}`) : null;
  return [...letters].flatMap((l, i) => (l === letter && (has === null || (has >> BigInt(i)) & 1n) ? [{ name: data.names[names[i]], list: listOf(lists[i]) }] : []));
}
/** The ranges of the best channel of a letter, or null: then the letter is a plain slider. */
export const rangesOf = (type, letter, mode) => channelsOf(type, letter, mode)[0]?.list ?? null;

/** The value of DMX that a percent gives. 1 place after the point is enough for each of the 256 values. */
export const dmx = (percent) => Math.max(0, Math.min(255, Math.round(percent * 2.55)));
const percent = (value) => Math.round(value / 0.255) / 10;
/** The range of a value in percent. */
export const rangeAt = (list, value) => { const v = dmx(value); return list.find((r) => v <= r.to) ?? list.at(-1); };
/** Where a value is in its range, from 0 (slow, small) to 1 (fast, big). */
export const placeIn = (range, value) => { const t = range.to > range.from ? Math.max(0, Math.min(1, (dmx(value) - range.from) / (range.to - range.from))) : 0.5; return range.up < 0 ? 1 - t : t; };
/** The value in percent for a range: its middle, or for an amount the place from 0 (slow) to 1 (fast). */
export const valueFor = (range, place = 0.5) => percent(Math.round(range.from + (range.to - range.from) * (!range.amount ? 0.5 : range.up < 0 ? 1 - place : place)));

// ---- what 2 wheels have in common
const FAMILY = [["Red", 0], ["Orange", 30], ["Yellow", 58], ["Green", 120], ["Cyan", 182], ["Blue", 235], ["Purple", 275], ["Magenta", 302], ["Pink", 335]];
/** The family of a colour, as a word: Red, Orange, Blue. */
export function familyOf(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), top = Math.max(r, g, b), low = Math.min(r, g, b), d = top - low;
  if (d < 0.18) return "White";
  const h = 60 * (top === r ? ((g - b) / d + 6) % 6 : top === g ? (b - r) / d + 2 : (r - g) / d + 4), way = (x) => Math.min(Math.abs(h - x), 360 - Math.abs(h - x));
  return FAMILY.reduce((a, x) => (way(x[1]) < way(a[1]) ? x : a))[0];
}
const plain = (name) => name.toLowerCase().replace(/ \(\d+\)$/, "").replace(/ filter$|^filter /, "");
/** What a range means, the best word first. 2 ranges with 1 of these words in common do the same. */
export function meanings(r) {
  if (r.kind === "open" || r.kind === "none") return ["open"];
  if (r.kind === "closed") return ["closed"];
  if (r.kind === "turn") return [`turn ${r.turn}${r.amount ? " amount" : ""}`];
  if (r.kind === "strobe" || r.kind === "rainbow" || r.kind === "angle") return [`${r.kind} ${r.wave ?? ""}${r.turn ?? ""}${r.amount}`];
  if (r.kind === "prism") return [`prism ${r.facets ?? ""}`, "prism"];
  if (r.kind === "colour" && r.colours) { const own = r.colours.map(familyOf); return own.length === 1 ? [plain(r.name), `colour ${own[0]}`, ...(r.colours[0] === "#ffffff" ? ["open"] : [])] : [plain(r.name), `split ${own.sort().join(" ")}`]; }
  if (r.kind === "gobo") return [...(r.gobo && !r.half ? [`${r.gobo}${r.shake ? " shake" : ""}`] : []), plain(r.name)];
  return [plain(r.name)];
}
/** The range of `list` that does the same as `range`, or undefined. An amount goes to an amount and a fixed one to a fixed one. */
export function match(range, list) {
  for (const word of meanings(range)) { const hit = list.find((r) => r.amount === range.amount && meanings(r).includes(word)); if (hit) return hit; }
  return undefined;
}
/** What a selection of types has in common: [{ range, each }], where `each` has the range of each list. 1 press gives each type its own value: valueFor(each[i], place). */
export function common(lists) {
  const seen = new Set(), rest = lists.slice(1);
  return choices(lists[0]).flatMap((range) => {
    const each = [range, ...rest.map((l) => match(range, l))], same = `${meanings(range)[0]}${range.amount}${each.slice(1).map((r) => r?.from)}`;
    return rest.length && seen.has(same) || !each.every(Boolean) ? [] : (seen.add(same), [{ range, each }]);
  });
}

// ---- slider or choice
/** The ranges to choose from. Open, closed, stop and no function are there 1 time each, and a place between 2 slots only with `half`. */
export function choices(list, half = false) {
  const seen = new Set();
  return list.filter((r) => { if (!half && r.half) return false; if (!["open", "closed", "none"].includes(r.kind) && r.turn !== 0) return true; const word = `${r.kind}${r.name}`; return !seen.has(word) && seen.add(word); });
}
const PLAIN = new Set("drgbwaulcmyPTvzfhnot"), NOTHING = new Set(["open", "closed", "none", "control"]), STEP = /^[-+]?\d+(?:[.,]\d+)?(?:-\d+(?:[.,]\d+)?)? ?(?:s|ms|m|min|K|%|Hz|°|degrees)?$/i;
/** What a letter needs: "slider" for 1 amount, "choice" for fixed ranges only, "both" for a choice with a slider in the ranges that are an amount. A row of numbers, such as 0.1 s to 25 s, stays a slider. */
export function controlOf(list, letter) {
  if (!list || list.length < 2) return "slider";
  const real = list.filter((r) => !NOTHING.has(r.kind)), amounts = real.filter((r) => r.amount);
  if (!real.length) return list.length > 1 && !PLAIN.has(letter) ? "choice" : "slider";
  if (real.length > 8 && real.filter((r) => STEP.test(r.name)).length > real.length * 0.75) return "slider";
  if (PLAIN.has(letter) && real.length === 1 && amounts.length === 1) return "slider";
  return amounts.length ? "both" : "choice";
}

// ---- the light of 1 head, for beam.js
const RAINBOW = ["#ff0000", "#ffff00", "#00ff00", "#00ffff", "#0000ff", "#ff00ff"];
const grow = (low, high) => (place) => low * (high / low) ** place, TURN = grow(0.03, 1.2), WHEEL = grow(0.3, 8), HZ = grow(0.8, 20), SHAKE = grow(0.7, 7);
/** What the wheels, the prism, the strobe, the zoom, the focus, the iris and the frost do to the light. `value(letter, n)` is the percent of channel `n` of a letter (0 is the best one), or undefined. Only what is in the light is in the answer, and a focus that nobody set is sharp. The iris is 0 open to 1 closed. */
export function lookOf(type, mode, value) {
  const look = {}, at = (l) => channelsOf(type, l, mode).flatMap(({ list }, n) => { const v = value(l, n); return v === undefined ? [] : [{ list, r: rangeAt(list, v), place: placeIn(rangeAt(list, v), v) }]; });
  for (const { list, r, place } of at("G")) {
    if (r.kind === "gobo") Object.assign(look, r.gobo && { gobo: r.gobo }, r.half && { half: true, gobo2: r.gobo2 ?? null, gobo: r.gobo ?? null }, r.shake && { shake: SHAKE(r.amount ? place : 0.5) }, !r.gobo && !r.half && { unknown: r.name });
    else if (["turn", "rainbow"].includes(r.kind) && r.turn !== 0) {
      const slots = list.filter((x) => (x.kind === "gobo" && x.gobo && !x.shake && !x.half) || x.kind === "open").map((x) => x.gobo ?? null), way = r.turn ?? 1;
      if (slots.length > 2) Object.assign(look, { gobos: [...new Set(slots)], gobosTurn: way * WHEEL(r.amount ? place : 0.5) }); else look.goboTurn = way * TURN(r.amount ? place : 0.5);
    } else if (r.kind === "angle") look.goboAngle = degrees(r, place) / 360;
  }
  for (const { list, r, place } of at("C")) {
    if (r.colours) look.colours = r.colours;
    else if (["turn", "rainbow"].includes(r.kind) && r.turn !== 0) { const slots = [...new Set(list.filter((x) => x.colours?.length === 1).map((x) => x.colours[0]))]; Object.assign(look, { wheel: slots.length > 2 ? slots : RAINBOW, wheelTurn: (r.turn ?? 1) * WHEEL(r.amount ? place : 0.5) }); }
  }
  for (const { list, r, place } of at("X")) {
    const facets = () => r.facets ?? list.find((x) => x.facets)?.facets ?? 3;
    if (r.kind === "prism") Object.assign(look, { prism: facets() }, /linear/i.test(r.name) && { linear: true });
    else if (r.kind === "turn") { if (r.prism) look.prism = facets(); if (r.turn) look.prismTurn = r.turn * TURN(r.amount ? place : 0.5); } else if (r.kind === "angle") look.prismAngle = degrees(r, place) / 360;
  }
  for (const { r, place } of at("s")) {
    if (r.kind === "closed") look.closed = true;
    else if (r.kind === "strobe") look.strobe = { hz: r.hz ? r.hz[0] + (r.hz[1] - r.hz[0]) * place : HZ(r.amount ? place : 0.5), wave: r.wave ?? "strobe" };
  }
  // A plain slider has no ranges: its percent is the amount.
  for (const [l, name, open] of [["z", "zoom", 0.5], ["f", "focus"], ["i", "iris", 0], ["F", "frost", 0]]) {
    const list = rangesOf(type, l, mode), v = value(l, 0); if (v === undefined) continue; const r = list && rangeAt(list, v);
    const x = !r || controlOf(list, l) === "slider" && !NOTHING.has(r.kind) ? v / 100 : r.amount && r.kind === "level" ? (l !== "i" ? placeIn(r, v) : list[0].kind === "open" ? (dmx(v) - r.from) / (r.to - r.from) : 1 - placeIn(r, v)) : r.kind === "closed" ? 1 : NOTHING.has(r.kind) ? open : Number(r.name.match(/(\d+) ?%/)?.[1] ?? 50) / 100;
    if (x !== undefined) look[name] = x;
  }
  return look;
}
const degrees = (r, place) => (r.degrees ? r.degrees[0] + (r.degrees[1] - r.degrees[0]) * place : place * 360);
