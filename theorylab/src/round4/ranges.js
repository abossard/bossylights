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

/** Names of the fixture file in the words of an operator: Off, Time, and Gobo 3 index in place of Angle (3). A time moves no wheel and no prism, so it is only an amount. */
function plainWords(list) {
  const prisms = list.some((r) => r.kind === "turn" && r.prism), twice = (word) => list.some((r) => r.name === `${word} (2)`), slots = [];
  list.forEach((r, i) => {
    const [, word, n] = r.name.match(/^(.*?)(?: \((\d+)\))?$/); if (["gobo", "prism"].includes(r.kind) && !r.shake) slots.push(r.name);
    if (/^function is off/i.test(word)) Object.assign(r, { name: "Off", kind: "none" }); else if (/^time of /i.test(word)) Object.assign(r, { name: "Time", kind: "level", amount: true });
    // 1 angle after a gobo is for this gobo. A row of them after all gobos has 1 for each, in the same order.
    else if (word === "Angle" && slots.length) { let a = i, b = i; const angle = (x) => x?.kind === "angle"; while (angle(list[a - 1])) a--; while (angle(list[b + 1])) b++; r.name = `${slots[Math.max(0, slots.length - (b - a + 1)) + i - a] ?? slots.at(-1)} index`; }
    else if (word === "Angle" && prisms) r.name = `Prism ${n ?? (twice(word) ? 1 : "")} index`.replace("  ", " ");
    else if (r.kind === "turn" && /^Prism (counter-)?clockwise$/.test(word) && (n || twice(word))) r.name = word.replace("Prism", `Prism ${n ?? 1}`);
  });
}
/** Is this the channel for the time or the speed of another one, and not for the light? */
export const isTime = (name) => /\btime\b|^auto ?focus/i.test(name ?? "");
/** The picture of a gobo: its name in gobos.json, else the sign for "no picture" with the number of the gobo. */
export const goboOf = (r) => r.gobo ?? `?${r.name.match(/\d+/)?.[0] ?? ""}`;

const unpack = (i) => { // a list as it is in the file: [width, item, number of the name], or [-n, ...] for n ranges that count up
  const x = data.lists[i], out = []; let at = 0;
  for (let p = 0; p < x.length;) {
    const n = x[p] < 0 ? -x[p++] : 1, width = x[p++], [name, kind, m = {}] = data.items[x[p++]], first = name.includes("#") ? x[p++] : 0;
    for (let k = 0; k < n; k++, at += width) out.push({ name: name.replace("#", first + k), kind, from: at, to: at + width - 1, amount: "u" in m, up: m.u ?? 1, ...(m.c && { colours: m.c }), ...("g" in m && { gobo: data.gobos[m.g] }), ...("g2" in m && { gobo2: data.gobos[m.g2] }), ...(m.half && { half: true }), ...(m.k && { shake: true }), ...("t" in m && { turn: m.t }), ...(m.p && { prism: true }), ...(m.f && { facets: m.f }), ...(m.d && { degrees: m.d }), ...(m.h && { hz: m.h }), ...(m.w && { wave: m.w }) });
  }
  plainWords(out); const wheel = out.filter((r) => r.kind === "gobo" || r.kind === "colour").length > 1; if (wheel) for (const r of out) if (r.kind === "turn") r.wheel = true;
  return out;
};
const listOf = (i) => { if (!unpacked.has(i)) unpacked.set(i, unpack(i)); return unpacked.get(i); };

// ---- the controls of a type
/** The letters with a control for each channel: wheels, prisms, rotations, shutters, programs and so on. */
const OWN = "CGXeksvzfFihnot", ready = new Map();
export const hasOwn = (l) => OWN.includes(l[0]) && /^.\d*$/.test(l);
/** A name of the file as a name on the screen: 1 capital at the start, and each short form as it is. */
const title = (name) => { const t = name.replace(/stroboscope/gi, "strobe").replace(/\b(rotating )?gobo (indexing (and|&|\/) rotation|rotation (and|&|\/) indexing)\b/i, "gobo rotation").replace(/\bprism (indexing (and|&|\/) rotation|rotation (and|&|\/) indexing)\b/i, "prism rotation").replace(/\b[A-Z][a-z]+/g, (w) => w.toLowerCase()); return t.slice(0, 1).toUpperCase() + t.slice(1); };
/** The controls of a mode: { all: [{ key, name, list }], at: the key of each channel }. The best channel of a letter has the key G, and the next ones have G2 and G3. The heads of 1 fixture share a control. `mode` is the place of the mode in the library. A type that is not in the library has no names and no ranges. */
export function controlsIn(type, mode, letters, heads = 1) {
  const id = `${type}|${mode}|${letters}|${heads}`; if (ready.has(id)) return ready.get(id);
  const [, names, lists, modes] = data?.types[type] ?? [], mine = modes?.[mode], all = [], keys = new Map(), chans = [...letters].map((l, i) => [l, i]).filter(([l]) => OWN.includes(l)).map(([l, i], n) => ({ l, i, row: mine ? mine[n] : i }));
  for (const { l, row } of [...chans].sort((a, b) => a.row - b.row)) {
    if (keys.has(row)) continue; const list = mine && lists[row] >= 0 ? listOf(lists[row]) : null, same = all.filter((c) => c.key[0] === l), twin = heads > 1 && same.find((c) => c.list === list);
    const c = twin || { key: same.length ? `${l}${same.length + 1}` : l, name: mine && title(data.names[names[row]]), list }; if (!twin) all.push(c); keys.set(row, c.key);
  }
  const at = [...letters]; for (const { i, row } of chans) at[i] = keys.get(row);
  const got = { all, at }; if (data) ready.set(id, got); return got;
}
const plan = (...parts) => parts.map(([name, kind, more], i) => ({ name, kind, from: Math.floor((i * 256) / parts.length), to: Math.floor(((i + 1) * 256) / parts.length) - 1, amount: false, up: 1, ...more })), turns = (word, more) => [["clockwise", 1], ["counter-clockwise", -1]].map(([name, turn]) => { const t = `${word}${name}`; return [t[0].toUpperCase() + t.slice(1), "turn", { turn, amount: true, ...more }]; });
/** What a group with no fixtures has: the names that most fixtures use. */
export const PLANNED = [
  { key: "s", list: plan(["Open", "open"], ["Strobe", "strobe", { amount: true }], ["Closed", "closed"]) },
  { key: "G", list: plan(["Open", "open"], ...Array.from({ length: 8 }, (_, i) => [`Gobo ${i + 1}`, "gobo"])) },
  { key: "G2", name: "Gobo rotation", list: plan(["Stop", "turn", { turn: 0 }], ...turns("")) },
  { key: "X", list: plan(["No prism", "open"], ["Prism", "prism"], ...turns("prism ", { prism: true })) },
];

/** The value of DMX that a percent gives. 1 place after the point is enough for each of the 256 values. */
export const dmx = (percent) => Math.max(0, Math.min(255, Math.round(percent * 2.55)));
export const percent = (value) => Math.round(value / 0.255) / 10;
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
  if (r.kind === "turn") return [`${r.turn && r.wheel ? "wheel " : r.prism ? "prism " : ""}turn ${r.turn}${r.amount ? " amount" : ""}`, ...(r.prism ? ["prism"] : [])];
  if (r.kind === "strobe" || r.kind === "rainbow" || r.kind === "angle") return [`${r.kind} ${r.wave ?? ""}${r.turn ?? ""}${r.amount}`];
  if (r.kind === "prism") return [`prism ${r.facets ?? ""}`, "prism"];
  if (r.kind === "colour" && r.colours) { const own = r.colours.map(familyOf); return own.length === 1 ? [plain(r.name), `colour ${own[0]}`, ...(r.colours[0] === "#ffffff" ? ["open"] : [])] : [plain(r.name), `split ${own.sort().join(" ")}`]; }
  if (r.kind === "gobo") return [...(r.gobo && !r.half ? [`${r.gobo}${r.shake ? " shake" : ""}`] : []), plain(r.name)];
  return [plain(r.name)];
}
/** A choice as a value: what it means, its name, and for an amount the place from 0 (slow) to 1 (fast). So it works on each type that has the same one. */
export const choiceOf = (r, place = 0.5) => ({ is: meanings(r).join("|"), name: r.name, ...(r.amount ? { place: Math.round(place * 1000) / 1000 } : {}) });
export const isChoice = (v) => v !== null && typeof v === "object" && "is" in v;
/** The choice that a percent stands for in this list. */
export const choiceAt = (list, value) => { const r = rangeAt(list, value); return choiceOf(r, placeIn(r, value)); };
const known = new WeakMap();
/** The range of `list` that does the same as the choice, or undefined. With 2 of them, the one with the same name. */
export function find(choice, list) {
  if (!list) return undefined; if (!known.has(list)) known.set(list, new Map()); const by = known.get(list), id = `${choice.is}|${choice.name}|${"place" in choice}`; if (by.has(id)) return by.get(id);
  const words = choice.is.split("|"), same = (word, amount) => { const all = list.filter((r) => (amount === undefined || r.amount === amount) && meanings(r).includes(word)); return all.find((r) => r.name === choice.name) ?? all[0]; };
  const hit = words.reduce((got, w) => got ?? same(w, "place" in choice), undefined) ?? words.reduce((got, w) => got ?? same(w), undefined); by.set(id, hit); return hit;
}
/** What a selection of types has in common: the ranges of the first list that each other list also has. */
export function common(lists, half) {
  const seen = new Set(), [first, ...rest] = lists; if (!first) return [];
  return choices(first, half).filter((range) => {
    const c = choiceOf(range), each = rest.map((l) => find(c, l)); if (!each.every(Boolean)) return false;
    const same = `${meanings(range)[0]}${range.amount}${each.map((r) => r.from)}`; return !rest.length || (!seen.has(same) && !!seen.add(same));
  });
}
/** The range that he types: its name, the start of its name, or its number. */
export function typed(list, text) {
  const t = text.trim().toLowerCase(), all = choices(list, true); return all.find((r) => r.name.toLowerCase() === t) ?? (/^\d+$/.test(t) ? all.find((r) => r.name.match(/\d+/)?.[0] === t) ?? all[t - 1] : t && all.find((r) => r.name.toLowerCase().startsWith(t)));
}
/** The value of a channel that nobody set: a shutter that is closed at 0 is open. */
export const homeOf = (list) => (list?.[0].kind === "closed" ? valueFor(list.find((r) => r.kind === "open") ?? list[0]) : 0);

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
/** What the wheels, the prism, the strobe, the zoom, the focus, the iris and the frost do to the light. `all`: the controls of the fixture, `value(key)`: the percent, or undefined. Only what is in the light is in the answer, and a focus that nobody set is sharp. The iris is 0 open to 1 closed. */
export function beamLook(all, value) {
  const look = {}, at = (l) => all.flatMap(({ key, list }) => { if (key[0] !== l || !list) return []; const v = value(key); if (v === undefined) return []; const r = rangeAt(list, v); return [{ list, r, place: placeIn(r, v) }]; }), plainOf = (l) => { const c = all.find((x) => x.key === l && !x.list); return c && value(l); };
  for (const { list, r, place } of at("G")) {
    if (r.kind === "gobo") Object.assign(look, { gobo: goboOf(r) }, r.half && { half: true, gobo2: r.gobo2 ?? null, gobo: r.gobo ?? null }, r.shake && { shake: SHAKE(r.amount ? place : 0.5) }, !r.gobo && !r.half && { unknown: r.name });
    else if (["turn", "rainbow"].includes(r.kind) && r.turn !== 0) {
      const slots = list.filter((x) => (x.kind === "gobo" && !x.shake && !x.half) || x.kind === "open").map((x) => (x.kind === "open" ? null : goboOf(x))), way = r.turn ?? 1;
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
  if (plainOf("s") > 0) look.strobe = { hz: 2 + plainOf("s") / 8, wave: "strobe" }; if (plainOf("X") > 5) look.prism ??= 3;
  for (const [l, name, open] of [["z", "zoom", 0.5], ["f", "focus"], ["i", "iris", 0], ["F", "frost", 0]]) {
    const c = all.find((x) => x.key === l), list = c?.list, v = c && value(l); if (v === undefined) continue; const r = list && rangeAt(list, v);
    const x = !r || controlOf(list, l) === "slider" && !NOTHING.has(r.kind) ? v / 100 : r.amount && r.kind === "level" ? (l !== "i" ? placeIn(r, v) : list[0].kind === "open" ? (dmx(v) - r.from) / (r.to - r.from) : 1 - placeIn(r, v)) : r.kind === "closed" ? 1 : NOTHING.has(r.kind) ? open : Number(r.name.match(/(\d+) ?%/)?.[1] ?? 50) / 100;
    if (x !== undefined) look[name] = x;
  }
  return look;
}
const degrees = (r, place) => (r.degrees ? r.degrees[0] + (r.degrees[1] - r.degrees[0]) * place : place * 360);
