// Rules of the bench. Each function is a calculation: no state, no screen.
import library from "./library.json";
import { FX, fxNow, hsv } from "./shapes.js";
import { choiceAt, choiceOf, common, controlOf, controlsIn, find, hasOwn, homeOf, isChoice, PLANNED, rangeAt, valueFor } from "./ranges.js";

export const LETTERS = {
  d: ["Dimmer", "Intensity"], s: ["Strobe", "Intensity"], t: ["Flash time", "Intensity"],
  r: ["Red", "Colour"], g: ["Green", "Colour"], b: ["Blue", "Colour"], w: ["White", "Colour"], a: ["Amber", "Colour"], u: ["UV", "Colour"], l: ["Lime", "Colour"], c: ["Cyan", "Colour"], m: ["Magenta", "Colour"], y: ["Yellow", "Colour"], C: ["Colour wheel", "Colour"],
  P: ["Pan", "Position"], T: ["Tilt", "Position"], v: ["Speed", "Position"],
  G: ["Gobo", "Beam"], X: ["Prism", "Beam"], f: ["Focus", "Beam"], z: ["Zoom", "Beam"], i: ["Iris", "Beam"], F: ["Frost", "Beam"],
  e: ["Program", "Other"], h: ["Mic", "Other"], n: ["Fan", "Other"], o: ["Haze", "Other"], k: ["Control", "Other"], x: ["Unknown", "Other"],
};
/** What he can say that a channel does: also the fine channels and one that does nothing. */
export const DOES = [["-", "Not used"], ...Object.entries(LETTERS).flatMap(([l, [name]]) => [[l, name], ...(l === "P" ? [["p", "Pan fine"]] : l === "T" ? [["q", "Tilt fine"]] : [])])];
export const GROUPS = ["Intensity", "Colour", "Position", "Beam", "Other"];
const KIND = { "Color Changer": "Wash", Flower: "Effect", "LED Bar (Beams)": "Bar", "LED Bar (Pixels)": "Bar", Smoke: "Haze", Hazer: "Haze", Scanner: "Moving head", "Moving Head": "Moving head", Fan: "Effect" };
export const KINDS = ["Moving head", "Wash", "Bar", "Strobe", "Effect", "Laser", "Haze", "Dimmer", "Other"];
export const TYPES = Object.entries(library).flatMap(([maker, list]) => list.map(([name, kind, modes]) => ({
  key: `${maker}/${name}`, maker, name, kind: KIND[kind] ?? kind,
  modes: modes.map(([mode, letters, heads]) => ({ name: mode, letters, heads: heads ?? null })),
}))).sort((a, b) => a.maker.localeCompare(b.maker) || a.name.localeCompare(b.name));
export const TYPE = new Map(TYPES.map((t) => [t.key, t]));
let own = () => [];
/** Where the types that he made are: the show has them. */
export const ownTypes = (get) => { own = get; };
export const typeBy = (key) => TYPE.get(key) ?? own().find((t) => t.key === key);
export const typeOf = (f) => typeBy(f.type);
/** What a type with these channels is, for the filter of the library. */
export const kindFor = (letters) => (/[PT]/.test(letters) ? "Moving head" : /[rcC]/.test(letters) ? "Wash" : letters.includes("o") ? "Haze" : letters.includes("d") ? "Dimmer" : "Other");
export const typeName = (f) => (f.panel ? "Pixel panel" : typeOf(f).name);
export const kindOf = (f) => (f.group ? "Group" : f.panel ? "Panel" : typeOf(f).kind);
/** The name with no number at its end: the fixtures with 1 base name are 1 group. */
export const baseOf = (f) => (f.group || f.name === typeName(f) ? f.name : f.name.replace(/ \d+$/, ""));
/** What a control can do: always the button of 1 cell. */
export const FIXED = "Fixed page and cell";
/** Numbers in short form: 1 to 3, 5. */
export const runs = (list) => { const out = []; for (const n of [...list].sort((a, b) => a - b)) { const last = out.at(-1); if (last && last[1] === n - 1) last[1] = n; else out.push([n, n]); } return out.map(([a, b]) => (a === b ? `${a}` : `${a} to ${b}`)).join(", "); };
/** Universes in words: universe 1, or universes 2 to 4. */
export const universes = (list, first = "u") => { const all = [...list]; return `${first}niverse${all.length > 1 ? "s" : ""} ${runs(all)}`; };
/** 1 short name for a set of fixtures. */
export function nameOf(list) {
  const base = new Set(list.map(baseOf)), ends = list.map((f) => Number(f.name.match(/ (\d+)$/)?.[1] ?? 0));
  if (list.length > 1 && list.length < 4 && (base.size > 1 || list.every((f) => f.group))) return list.map((f) => f.name).join(", ");
  return list.length === 1 ? list[0].name : base.size === 1 ? `${[...base][0]} ${ends.every(Boolean) ? runs(ends) : `(${list.length})`}` : `${list.length} ${list.some((f) => f.group) ? "groups and fixtures" : "fixtures"}`;
}
export const modeOf = (f) => (f.panel ? null : typeOf(f).modes.find((m) => m.name === f.mode));

// ---- pixel panels
export const CORNERS = ["Top left", "Top right", "Bottom left", "Bottom right"];
export const SPLITS = ["Full rows", "Full pixels", "Fill each universe"];
export const ORDERS = ["RGB", "GRB", "BGR", "RGBW", "GRBW"];
export const newPanel = () => ({ cols: 80, rows: 4, px: "RGBW", corner: "Top left", wire: "Snake", dir: "Rows", split: "Full pixels" });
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
/** The pixels of a panel with the address of each one: [the pixel, its address]. */
export const pixelsAt = (f) => { const at = addresses(f.panel, f.at); return wire(f.panel).map(([x, y], n) => [y * f.panel.cols + x, at[n]]); };
const join = (starts, size) => {
  const out = [];
  const add = (at, n) => { const last = out.at(-1); if (last && last[0] + last[1] === at && at % 512) last[1] += n; else out.push([at, n]); };
  for (const at of starts) { const here = Math.min(size, 512 - (at % 512)); add(at, here); if (here < size) add(at + here, size - here); }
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
    if (at < 0 || at >= 512 * 64) return "No universe here";
    for (const [a, n] of span(f, at)) {
      if (!f.panel && (a % 512) + n > 512) return `No space in universe ${uni(a)}`;
      if (a + n > 512 * 64) return "The last universe is 64";
      const hit = used.find(([b, m]) => a < b + m && b < a + n) ?? mine.find(([b, m]) => a < b + m && b < a + n);
      if (hit) return `${hit[2]} is already here`;
      mine.push([a, n, f.name]);
    }
  }
  return "";
}
/** Places for `list` one after the other, each at the next free place from `from`. With no `from`, lamps do not go into the universes of a panel. */
export function pack(list, others, from) {
  const done = [], all = [...others], walls = from == null ? new Set(others.filter((o) => o.panel).flatMap((o) => span(o, o.at).map(([a]) => uni(a)))) : new Set(); let at = Math.max(0, from ?? 0);
  const next = () => { at = (Math.floor(at / 512) + 1) * 512; };
  for (const f of list) {
    for (let guard = 0; guard < 5000; guard++) {
      const parts = span(f, at), over = f.panel ? at % 512 && uni(at) !== uni(parts.at(-1)[0]) && at !== from : (at % 512) + parts[0][1] > 512;
      if (over || (!f.panel && walls.has(uni(at)))) { next(); continue; }
      const hit = all.flatMap((o) => span(o, o.at)).filter(([b, m]) => parts.some(([a, k]) => a < b + m && b < a + k)).sort((x, y) => x[0] - y[0])[0];
      if (!hit) break; at = hit[0] + hit[1];
    }
    const got = { ...f, at }; done.push(got); all.push(got);
    const last = span(got, at).at(-1); at = last[0] + last[1];
  }
  return done;
}

// ---- light. A group is as a fixture here: it has letters, and heads that stand for its fixtures while it has none
export const IDEA = [..."dsrgbPTzfGXFi", "G2"];
const STANDS = { Wash: "dsrgb", "Moving head": IDEA, "Pixel panel": "drgb" };
export const STAND_KINDS = ["Any", ...Object.keys(STANDS)];
export const standLetters = (stand) => [...(STANDS[stand.kind] ?? IDEA)];
/** What a group with no fixture stands for: what he chose, else what its name says. */
export function standOf(g) {
  const kind = g.stand?.kind ?? (/wall|panel|matri|strip|pixel|screen/i.test(g.name) ? "Pixel panel" : /mov|head|spot|beam|scan/i.test(g.name) ? "Moving head" : /wash|par\b|pars\b|front|back/i.test(g.name) ? "Wash" : "Any");
  return { n: 4, cols: 20, rows: 8, ...g.stand, kind };
}
const pixelLetters = {};
export const lettersOf = (f) => (f.group ? f.letters : f.panel ? (pixelLetters[f.panel.px] ??= ["d", ...f.panel.px.toLowerCase()]) : (controlsOf(f).letters ??= withDimmer([...new Set(controlsOf(f).at)].filter(isLetter))));
/** A fixture with colours and no dimmer channel also has a dimmer: the desk dims its colours. */
const withDimmer = (l) => (!l.includes("d") && l.some((x) => "rcu".includes(x)) ? ["d", ...l] : l);
export const headsOf = (f) => (f.group ? f.board[0] * f.board[1] : f.panel ? f.panel.cols * f.panel.rows : modeOf(f).heads?.length ?? 1);
export const boardOf = (f) => (f.group ? f.board : f.panel ? [f.panel.cols, f.panel.rows] : [headsOf(f), 1]);

/** What a lamp does for the light, and the channels that do it. A lamp that mixes a colour needs no dimmer: the desk dims its colours. */
const WORK = [["dimmer", (l) => /[drcu]/.test(l)], ["colour", (l) => /[rcC]/.test(l)], ["colour mixing", (l) => /[rc]/.test(l)], ["pan and tilt", (l) => /P.*T|T.*P/.test(l)], ["gobo", (l) => l.includes("G")], ["strobe", (l) => l.includes("s")], ["zoom", (l) => l.includes("z")]];
const does = (mode) => WORK.filter(([, can]) => can(mode.letters)).map(([name]) => name);
/** The mode for a lamp when he did not select one: it can do the most of its work. The first things of WORK count more. */
export const usualMode = (t) => { const worth = (m) => WORK.reduce((n, [, can], i) => n + (can(m.letters) ? 2 ** (WORK.length - i) : 0), 0), most = Math.max(...t.modes.map(worth)); return t.modes.findLast((m) => worth(m) === most); };
/** What this mode has not, in words, when another mode of the type has it: "This mode has no colour. Direct (9) has it." */
export function lessIn(t, name) {
  const mode = t.modes.find((m) => m.name === name), best = usualMode(t); if (!mode) return ""; const has = does(mode), less = does(best).filter((x) => !has.includes(x) && !(x === "colour mixing" && !has.includes("colour")));
  return less.length ? `This mode has no ${less.length > 1 ? `${less.slice(0, -1).join(", ")} and no ${less.at(-1)}` : less[0]}. ${best.name} (${best.letters.length}) has ${less.length > 1 ? "them" : "it"}.` : "";
}

// ---- controls: each wheel, prism, rotation, shutter and program channel has 1 of its own, with the key G, G2 and so on. The other letters have 1 control for all channels
/** Is this key of the values a channel, and not an FX or the mark of a palette? */
export const isLetter = (l) => l[0] in LETTERS;
const NONE = { all: [], at: [] };
/** The controls of a fixture or a group: { all: [{ key, name, list }], at: the key of each channel }. */
export const controlsOf = (f) => (f.group ? f.controls ?? NONE : f.panel ? NONE : ((m) => controlsIn(f.type, typeOf(f).modes.indexOf(m), m.letters, m.heads?.length))(modeOf(f)));
const controlOn = (f, l) => (hasOwn(l) ? controlsOf(f).all.find((c) => c.key === l) : undefined);
export const listOn = (f, l) => controlOn(f, l)?.list ?? null;
/** "slider", "choice" or "both", see controlOf. */
const howOf = (c) => (c?.list ? (c.how ??= controlOf(c.list, c.key[0])) : "slider"), picks = (f, l) => howOf(controlOn(f, l)) !== "slider";
const letterName = (l) => `${LETTERS[l[0]][0]}${l.length > 1 ? ` ${l.slice(1)}` : ""}`;
/** The name of a control: that of the letter when it is the only one, else that of the channel in the fixture file. */
export const nameOn = (f, l) => { const c = f && controlOn(f, l); return c?.name && ("ek".includes(l[0]) || controlsOf(f).all.some((x) => x !== c && x.key[0] === l[0])) ? c.name : letterName(l); };
const SLOTS = { G: "gobo", C: "colour", X: "prism" }, roleOf = ({ key, list }) => (!SLOTS[key[0]] || !list ? "" : list.filter((r) => r.kind === SLOTS[key[0]]).length > (key[0] === "X" ? 0 : 1) || list.some((r) => r.prism) ? "slots" : list.some((r) => ["turn", "angle"].includes(r.kind)) ? "turn" : "other");
/** The controls of several fixtures and groups together: a wheel with a wheel, and a rotation with a rotation. Each one is { key, name, lists, how, keyOf(f): its key on a fixture, or undefined }. */
export function joined(things) {
  const out = [], sets = new Map(things.map((f) => [controlsOf(f), f]));
  for (const [set, f] of sets) {
    const count = {};
    for (const c of set.all) {
      const role = c.key[0] + roleOf(c), n = (count[role] = (count[role] ?? 0) + 1); let j = out.filter((x) => x.role === role)[n - 1];
      if (!j) { let key = c.key; for (let k = 2; out.some((x) => x.key === key); k++) key = `${c.key[0]}${k}`; out.push((j = { key, role, names: new Set(), lists: [], hows: new Set(), of: new Map() })); }
      j.of.set(set, c.key); j.names.add(nameOn(f, c.key)); j.hows.add(howOf(c)); for (const list of c.lists ?? (c.list ? [c.list] : [])) if (!j.lists.includes(list)) j.lists.push(list);
    }
  }
  return out.map(({ key, names, lists, hows, of }) => ({ key, name: names.size === 1 ? [...names][0] : letterName(key), list: lists[0] ?? null, lists, how: hows.has("both") ? "both" : hows.has("choice") ? "choice" : "slider", keyOf: (f) => of.get(controlsOf(f)) }));
}
/** The controls that a group has: those of its fixtures, and by name those that other fixtures have. */
export const groupControls = (things) => { const all = joined(things); return { all: [...all, ...PLANNED.filter((p) => !all.some((c) => c.key === p.key))], at: [] }; };
export const plannedControls = (letters) => ({ all: PLANNED.filter((p) => letters.includes(p.key)), at: [] });
/** The choices that all of these lists have. */
export const choicesOf = (c, half) => common(c.lists ?? [c.list], half);
/** Open, closed and stop: a choice that each type has in its own way, so it never goes to another channel. */
const loose = (v) => /^(open|closed|turn 0)/.test(v.is);
const read = (f, l, v) => { if (!isChoice(v)) return v; const r = find(v, listOn(f, l)); return r && valueFor(r, v.place); };
/** The value of a channel in percent from these values, or undefined. A choice goes to the same choice of this type, also when that is on another channel: a gobo on the other wheel. */
export function valueIn(f, part, l) {
  const own = part[l]; if (!hasOwn(l)) return own; const got = own === undefined ? undefined : read(f, l, own); if (got !== undefined) return got;
  for (const k of Object.keys(part)) { const v = part[k]; if (k === l || k[0] !== l[0] || !isChoice(v) || loose(v) || find(v, listOn(f, k))) continue; if (controlsOf(f).all.find((c) => c.key[0] === l[0] && find(v, c.list))?.key === l) return read(f, l, v); }
  return undefined;
}
/** Is this a choice that the fixture does not have? */
export const lacksChoice = (f, l, v) => isChoice(v) && !loose(v) && !controlsOf(f).all.some((c) => c.key[0] === l[0] && find(v, c.list));
/** A percent as the value to keep: a choice by what it means, and else the number. */
export const keep = (f, l, v) => (typeof v !== "number" ? v : picks(f, l) ? choiceAt(listOn(f, l), v) : Math.round(v * 10) / 10);
/** These values for another fixture or group: only what it has. */
export function fitted(f, part) { const out = {}; for (const l of lettersOf(f)) { const v = keep(f, l, valueIn(f, part, l)) ?? (f.group ? part[l] : undefined); if (v !== undefined) out[l] = v; } return out; }
/** The percent of a channel that nobody set. */
export const homeOn = (f, l) => homeOf(listOn(f, l));
/** A value in words: 50, 0 to 100, Gobo 3, or Strobe 40%. */
export const says = (v) => (isChoice(v) ? `${v.name}${v.place === undefined ? "" : ` ${Math.round(v.place * 100)}%`}` : [v].flat().map((x) => Math.round(x * 10) / 10).join(" to "));
/** The first range of this kind as a value, for example Open or Strobe. */
export const choiceFor = (f, l, kind, place) => { const r = listOn(f, l)?.find((x) => x.kind === kind); return r && picks(f, l) ? choiceOf(r, place) : undefined; };

/** A value is a number, or for a group a spread over its fixtures: [first, last]. `t` is the place in the group, from 0 to 1. */
export const at = (v, t = 0.5) => (Array.isArray(v) ? v[0] + (v[1] - v[0]) * t : v);
const near = (list, far) => list.reduce((a, b) => (far(b) < far(a) ? b : a));
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
export const mixes = (f) => lettersOf(f).some((l) => "rc".includes(l));
export const hasColour = (f) => mixes(f) || lettersOf(f).some((l) => l[0] === "C");
/** The colour wheel, or a channel that has fixed colours. */
const wheelOn = (f) => { const c = controlsOf(f); return (c.wheel ??= c.all.find((x) => x.key[0] === "C" && howOf(x) !== "slider" && x.list.some((r) => r.colours)) ?? null); };
/** A head with 2 lamps: a spot with its wheels, and a wash that mixes its colours. */
export const isDual = (f) => { if (f.group || f.panel) return false; const c = controlsOf(f); return (c.dual ??= !!wheelOn(f) && lettersOf(f).includes("r") && lettersOf(f).includes("G") && [...modeOf(f).letters].filter((l) => l === "d").length > 1); };
/** A lamp that gives only UV: the picture shows it in violet. */
const UV = [0.5, 0.15, 1], isUv = (f) => /uv/i.test(f.type ?? "") || (lettersOf(f).includes("u") && !mixes(f));
const WHITE = [1, 0.95, 0.86], shine = (c) => Math.max(...c) > 0.02;
/** The light of 1 head from its values in percent: [the colour with the wheel, the colour before the wheel], each as [r, g, b] from 0 to 1. `get(key)` gives a percent or undefined, and `own` is the colour of an FX. */
export function lampOf(f, get, own) {
  const has = lettersOf(f), v = (l) => (has.includes(l) ? at(get(l) ?? 0) / 100 : 0), wheel = wheelOn(f), set = wheel && get(wheel.key), slot = set === undefined || set === null ? null : rangeAt(wheel.list, set), tint = slot?.kind === "colour" && slot.colours ? slot.colours.map(hex).reduce((a, b) => a.map((x, i) => (x + b[i]) / 2)) : null, dual = isDual(f);
  let c, lamp;
  if (own) c = lamp = own;
  else if (f.stand?.kind === "Moving head" && ["r", "g", "b"].every((l) => get(l) === undefined)) c = WHITE;
  else if (has.includes("r")) c = [v("r") + v("w") + v("a") + v("l") * 0.7 + v("u") * 0.35, v("g") + v("w") * 0.95 + v("a") * 0.6 + v("l"), v("b") + v("w") * 0.85 + v("u")];
  else if (has.includes("c")) c = [1 - v("c"), 1 - v("m"), 1 - v("y")];
  else if (has.includes("u")) c = [0.5 * v("u"), 0.15 * v("u"), v("u")];
  else c = tint ? [1, 1, 1] : isUv(f) ? UV : WHITE;
  if (dual) { lamp = tint ? [1, 1, 1] : WHITE; if (!own && !shine(c)) c = tint ?? WHITE; }
  else if (!own) { if (tint && has.includes("r")) c = [1, 1, 1]; lamp = c; if (tint) c = c.map((x, i) => x * tint[i]); }
  // With no dimmer, the shutter opens the lamp.
  const s = listOn(f, "s"), level = has.includes("d") ? v("d") : has.includes("s") ? (s && get("s") !== undefined ? (["closed", "none"].includes(rangeAt(s, get("s")).kind) ? 0 : 1) : v("s")) : has.includes("o") ? v("o") : 0;
  return [c, lamp].map((l) => l.map((x) => Math.min(1, x) * level));
}
export const colourOf = (f, get, own) => lampOf(f, get, own)[0];
const far = (r, rgb) => hex(r.colours?.[0] ?? "#ffffff").reduce((t, x, i) => t + (x - rgb[i]) ** 2, 0);
/** The range of the colour wheel that is the nearest to this colour, or undefined. A wheel with colours that nobody knows stays open: white light, and never black. */
const slots = new WeakMap(); // for the first slot of a wheel: a colour -> its nearest slot
/** The colours that a wheel really has, 1 for each slot: [name, rgb]. */
export const COLOURS_OF = (f) => (wheelOn(f)?.list ?? []).filter((r) => !r.amount && !r.half && r.colours?.length === 1).map((r) => [r.name, hex(r.colours[0])]);
/** Up to 8 colours for buttons of fixtures with a wheel: the palettes that a slot really shows, 1 for each slot, then the other slots by their own names. */
export function wheelColours(list, palettes) {
  const slots = [...new Map(list.flatMap(COLOURS_OF).map((x) => [x[0], x])).values()], used = new Set(), out = [], dist = (a, b) => a.reduce((t, x, i) => t + (x - b[i]) ** 2, 0), pairs = palettes.flatMap((p, i) => slots.map((x) => [dist(p.rgb, x[1]), i, p, x])).filter(([d]) => d < 0.12).sort((a, b) => a[0] - b[0]);
  for (const [, i, p, x] of pairs) if (!used.has(x[0]) && !out.some((o) => o.i === i)) { used.add(x[0]); out.push({ ...p, i }); } out.sort((a, b) => a.i - b.i);
  // With more than 8, the one goes that is the most like another one: Amber beside Orange, and not Green.
  while (out.length > 8) { let at = 1, least = Infinity; out.forEach((x, i) => out.slice(0, i).forEach((y) => { if (dist(x.rgb, y.rgb) < least) { least = dist(x.rgb, y.rgb); at = i; } })); out.splice(at, 1); }
  return [...out, ...slots.filter(([name]) => !used.has(name)).map(([name, rgb]) => ({ name, rgb }))].slice(0, 8);
}
/** Can this fixture show this colour, or one that looks like it? */
export const showsColour = (f, rgb) => mixes(f) || (hasColour(f) && !!slotOf(f, rgb) && far(slotOf(f, rgb), rgb) < 0.12);
const slotOf = (f, rgb) => { const all = wheelOn(f)?.list.filter((r) => !r.amount && !r.half && (r.kind === "open" || r.colours?.length === 1)); if (!all?.length) return; const seen = slots.get(all[0]) ?? slots.set(all[0], new Map()).get(all[0]), key = rgb.join(); if (!seen.has(key)) { if (seen.size > 500) seen.clear(); seen.set(key, near(all, (r) => far(r, rgb))); } return seen.get(key); };
const wheelTo = (f, rgb) => { const w = wheelOn(f), r = slotOf(f, rgb), l = w?.key ?? "C"; return { [l]: r ? choiceOf(r) : keep(f, l, 0) }; };
/** What the fixtures of `f` cannot show from the light of their group, in words. `nameOfColour(rgb)` is the name of a colour of this light. */
export function lacks(f, part, nameOfColour) {
  const rgb = COLOURS.map((l) => at(part[l] ?? 0) / 100), out = [];
  if (Math.max(...rgb) - Math.min(...rgb) > 0.3 && !mixes(f)) {
    if (!hasColour(f)) out.push("no colour, so the fixture is dark"); else if (!wheelOn(f)) out.push("the library has no colours for its wheel, so it stays white");
    else if (!showsColour(f, rgb)) out.push(`${nameOfColour(rgb)} becomes ${slotOf(f, rgb).name}`);
  }
  for (const [l, v] of Object.entries(part)) if (lacksChoice(f, l, v)) out.push(`no ${v.name}`);
  if (fxOn(part["!Script"]) && !canFx(f, "Script")) out.push(`nothing for ${part["!Script"].shape}`);
  if (fxOn(part["!Colour"]) && !mixes(f)) out.push(`no ${part["!Colour"].shape} FX`);
  if ((fxOn(part["!Position"]) || part.P !== undefined) && !lettersOf(f).includes("P")) out.push("no pan and tilt");
  return out;
}
/** The values that give the colour `rgb` (0 to 1 each) on a fixture. A wheel takes its nearest slot. */
export function valuesFor(f, [r, g, b]) {
  const has = lettersOf(f), low = Math.min(r, g, b), out = {}, p = (x) => Math.round(x * 100);
  if (f.group) return { r: p(r), g: p(g), b: p(b) };
  if (has.includes("r")) {
    const white = has.includes("w") && low > 0.25 ? low : 0;
    Object.assign(out, { r: p(r - white), g: p(g - white), b: p(b - white) }); if (has.includes("w")) out.w = p(white);
  } else if (has.includes("c")) Object.assign(out, { c: p(1 - r), m: p(1 - g), y: p(1 - b) });
  if (isDual(f) || (!mixes(f) && hasColour(f))) Object.assign(out, wheelTo(f, [r, g, b]));
  return out;
}

// ---- FX: a value as each other one, with a sign before the name of its attribute
export { FX, fxNow, hsv };
/** The channels that a fixture has. A group keeps values for all kinds of fixtures, and has what its fixtures of now have. */
export const has = (f) => f.shows ?? lettersOf(f), paints = (f) => has(f).some((l) => "rcC".includes(l[0]));
/** The FX that stops the FX of the buttons below it. It is a value, so a cue can have it. */
export const NO_FX = "No FX", fxOn = (fx) => !!fx && fx.shape !== NO_FX;
export const canFx = (f, g) => (g === "Script" ? Object.keys(DRIVES).some((d) => canDrive(f, d)) || has(f).includes("P") : g === "Position" ? has(f).includes("P") : g === "Colour" ? has(f).some((l) => "rc".includes(l)) : has(f).includes("d") || paints(f));
/** An FX as it starts. A strobe flashes 4 times in each beat, all heads together. */
export const fxStart = (g, shape) => ({ shape, beats: shape === "Strobe" ? 0.25 : g === "Intensity" ? 4 : 8, size: 100, spread: shape === "Strobe" ? 0 : 100, i: 0, of: 1 });
/** What an FX with layers can move, and the letter of the channel. It is the value "!Script". Colour goes to each fixture in its own way: red, green and blue, cyan, magenta and yellow, or the nearest slot of a wheel. */
export const DRIVES = { Colour: "", White: "w", Amber: "a", UV: "u", Lime: "l", Dimmer: "d", Strobe: "s", Zoom: "z", Focus: "f", Iris: "i" };
/** The channels that give a colour of their own to the picture. The others show as a bar. */
export const TINTS = { White: [1, 0.95, 0.85], Amber: [1, 0.6, 0], UV: [0.35, 0.15, 1], Lime: [0.7, 1, 0] };
export const canDrive = (f, name) => (name === "Colour" ? paints(f) : has(f).includes(DRIVES[name]) || (name === "UV" && isUv(f)));
/** Does this FX with layers do something on this fixture? */
export const fits = (f, { drives, layers }) => drives.some((d) => canDrive(f, d)) || (lettersOf(f).includes("P") && layers.some((x) => x.on && x.script.startsWith("Position/")));
/** What the point `rgb` (0 to 1) of the picture gives to a fixture: { colour, get(letter): a percent or undefined, white(letter): the channels of the colour for the output }. */
export function driven(f, { drives, way }, rgb) {
  const top = Math.max(...rgb), has = drives.filter((d) => canDrive(f, d)), on = new Map(has.filter((d) => d !== "Colour").map((d) => [d === "UV" && !lettersOf(f).includes("u") ? "d" : DRIVES[d], top * 100])), colour = has.includes("Colour"); let own, white = 0;
  if (on.has("s")) on.set("s", strobeAt(f, top)); if (!colour) return { get: (l) => on.get(l) };
  // A wheel has no dark colour, so there the picture also dims the light.
  if (mixes(f)) { white = lettersOf(f).includes("w") && !on.has("w") && way !== "RGB" ? Math.min(...rgb) : 0; own = [...rgb]; if (way === "RGBW brighter") own = own.map((x, i) => x + white * TINTS.White[i]); } else { const r = top > 0.02 && slotOf(f, rgb.map((x) => x / top)); own = r ? hex(r.colours?.[0] ?? "#ffffff").map((x) => x * top) : [0, 0, 0]; }
  for (const d of has) if (TINTS[d]) own = own.map((x, i) => x + top * TINTS[d][i]);
  // The wheel goes to the nearest slot, also on a head that mixes its colours and has a wheel for its spot. With no light in the picture it stays.
  const wheel = wheelOn(f), slot = wheel && top > 0.02 && slotOf(f, rgb.map((x) => x / top)); if (slot) on.set(wheel.key, valueFor(slot));
  const less = way === "RGBW exact" ? white : 0, parts = lettersOf(f).includes("r") ? { r: (rgb[0] - less) * 100, g: (rgb[1] - less) * 100, b: (rgb[2] - less) * 100, w: white * 100 } : { c: (1 - rgb[0]) * 100, m: (1 - rgb[1]) * 100, y: (1 - rgb[2]) * 100 };
  return { colour: own.map((x) => Math.min(1, x)), get: (l) => on.get(l), out: (l) => on.get(l) ?? (mixes(f) ? parts[l] ?? 0 : undefined) };
}
/** The shutter: open below 5 %, and above it the strobe from slow to fast. */
function strobeAt(f, v) { const list = listOn(f, "s"), strobe = list?.find((r) => r.kind === "strobe"), open = list?.find((r) => r.kind === "open"); return !list ? v * 100 : v < 0.05 || !strobe ? (open ? valueFor(open) : 0) : valueFor(strobe, v); }
/** The values that a new FX needs to show on a group: a colour FX has the light on, a movement goes round the middle, and an intensity FX alone gives white. */
export const fxValues = (g, shape) => { const fx = { ...fxStart(g, shape), one: false }; return { ...(g === "Colour" ? { d: 100 } : g === "Position" ? { P: 50, T: 60 } : {}), [`!${g}`]: fx }; };

// ---- a group and its fixtures
const FXS = ["!Intensity", "!Colour", "!Position", "!Script"], COLOURS = [..."rgb"];
/** What a fixture takes from the light of its group for 1 letter, or undefined. It takes only what it can do: a white lamp stays dark in Red, and a haze machine takes no intensity. */
export function takes(f, part, l, t) {
  if (l === "!Script") return part[l] && (!fxOn(part[l]) || fits(f, part[l])) ? part[l] : undefined;
  if (l[0] === "!") return part[l] && canFx(f, l.slice(1)) ? part[l] : undefined;
  const own = at(valueIn(f, part, l), t), mix = COLOURS.some((x) => part[x] !== undefined), rgb = mix && COLOURS.map((x) => at(part[x] ?? 0, t) / 100);
  if (f.group) return own ?? (l === wheelOn(f)?.key && mix ? read(f, l, wheelTo(f, rgb)[l]) : undefined);
  const has = lettersOf(f); if (!has.includes(l)) return undefined;
  // The light that comes with an FX is only for the fixtures that the FX drives.
  if (l === "d" && fxOn(part["!Script"]) && !fits(f, part["!Script"])) return undefined;
  if (l === "d") return kindOf(f) === "Haze" || (mix && !hasColour(f) && Math.max(...rgb) - Math.min(...rgb) > 0.3) ? undefined : own;
  if (groupOf(l) !== "Colour" || !mix || (own !== undefined && !COLOURS.includes(l))) return own;
  return own !== undefined && [..."waul"].some((x) => part[x] !== undefined) ? own : read(f, l, valuesFor(f, rgb)[l]);
}
/** The letters and the FX that a fixture takes from the light of its group. */
export const reach = (f, part) => [...lettersOf(f), ...FXS].filter((l) => takes(f, part, l, 0) !== undefined);

// ---- values: { "fixture", "fixture/head" or "group": { letter: percent, "!attribute": FX, "@attribute": the palette } }
export const groupOf = (l) => LETTERS[l[0]]?.[1] ?? l.slice(1);
const copy = (x) => JSON.parse(JSON.stringify(x));
/** Whom a key of the values is for: the number of a fixture or the id of a group. */
export const ownerOf = (key) => { const id = key.split("/")[0]; return /^\d+$/.test(id) ? Number(id) : id; };
/** Puts `from` over `into`. A value of a full fixture takes the place of the values of its heads, and a value of a group that of its fixtures. `inside(group, id)` says who is in it. */
export function merge(into, from, inside) {
  for (const [key, part] of Object.entries(from)) {
    into[key] ??= {}; const [id, head] = key.split("/"), own = into[key], group = typeof ownerOf(key) === "string", heads = head === undefined ? Object.keys(into).filter((k) => k !== key && (k.startsWith(`${id}/`) || (group && inside(id, ownerOf(k))))) : [];
    // A full colour of a group is 1 colour: the letters of the colour before it go.
    if (group && "r" in part && "g" in part && "b" in part) for (const k of [key, ...heads]) for (const l of Object.keys(into[k])) if (isLetter(l) && groupOf(l) === "Colour") delete into[k][l];
    if (group && Object.keys(part).some((l) => l[0] === "C")) for (const l of COLOURS) delete own[l];
    for (const g of new Set(Object.keys(part).filter(isLetter).map(groupOf))) for (const k of [key, ...heads]) { delete into[k][`@${g}`]; if (g === "Colour") delete into[k]["!Colour"]; }
    // A new colour takes the place of the FX that gives the colour, and an FX with layers that of the shapes below it.
    const layered = part["!Script"], colours = Object.keys(part).some((l) => l === "!Colour" || (isLetter(l) && groupOf(l) === "Colour")); if (colours && !layered) for (const k of [key, ...heads]) if (into[k]["!Script"]?.drives?.includes("Colour")) delete into[k]["!Script"]; if (fxOn(layered)) for (const k of [key, ...heads]) { delete into[k]["!Colour"]; delete into[k]["!Intensity"]; }
    for (const [l, v] of Object.entries(part)) { own[l] = copy(v); for (const k of heads) delete into[k][l]; }
  }
  for (const k of Object.keys(into)) if (!Object.keys(into[k]).length) delete into[k];
  return into;
}
/** The values of a fixture in the new size of its board: each new pixel takes the nearest old one. */
export function rescale(values, id, [c0, r0], [c1, r1]) {
  const old = Object.fromEntries(Object.entries(values).filter(([k]) => k.startsWith(`${id}/`))); if (!Object.keys(old).length) return false;
  for (const k of Object.keys(old)) delete values[k];
  for (let i = 0; i < c1 * r1; i++) { const x = Math.floor((((i % c1) + 0.5) / c1) * c0), y = Math.floor(((Math.floor(i / c1) + 0.5) / r1) * r0), v = old[`${id}/${y * c0 + x}`]; if (v) values[`${id}/${i}`] = { ...v }; }
  return true;
}
/** Takes a group out of the values: its values go to its fixtures `lamps`. With no fixture, they go away. */
export function ungroup(values, id, lamps) {
  const mine = Object.keys(values).filter((k) => ownerOf(k) === id), full = values[id] ?? {}; if (!mine.length) return;
  lamps.forEach((f, i) => { const t = lamps.length > 1 ? i / (lamps.length - 1) : 0.5, own = (part = {}) => Object.fromEntries(reach(f, part).map((l) => [l, l[0] === "!" ? { ...part[l], i, of: lamps.length, ...(l === "!Script" ? { on: lamps.map((x) => x.id) } : {}) } : keep(f, l, takes(f, part, l, t))])); values[f.id] = { ...own(full), ...own(values[`${id}/${i}`]), ...values[f.id] }; }); for (const k of mine) delete values[k];
}
/** The new values of a palette, in each place of the values that uses it. */
export function repaint(values, p, thing) { for (const [k, part] of Object.entries(values)) if (part[`@${p.kind}`] === p.id) { const g = thing(ownerOf(k)); if (g) for (const [l, v] of Object.entries(p.rgb ? valuesFor(g, p.rgb) : fitted(g, p.each[g.id] ?? p.v))) if (lettersOf(g).includes(l)) part[l] = copy(v); } }
/** How much of `values` the newer ones in `above` take away on these fixtures: "", "part" or "all". `groupsOf(id)`: the groups of a fixture. */
export function covered(values, above, bodies, groupsOf) {
  let some = false, all = true; const kind = (l) => (l === "!Colour" || "rgbcmyC".includes(l[0]) ? "colour" : l), kinds = (part) => [...new Set(Object.keys(part ?? {}).filter((l) => l[0] !== "@" && (!["!Colour", "!Script"].includes(l) || fxOn(part[l]))).flatMap((l) => (l === "!Script" ? part[l].drives.map((d) => DRIVES[d] || "colour") : [kind(l)])))];
  const whole = (v, f) => new Set([...kinds(v[f.id]), ...groupsOf(f.id).flatMap(([g, n]) => [v[g], v[`${g}/${n}`]].flatMap((part) => (part ? kinds(Object.fromEntries(reach(f, part).map((l) => [l, part[l]]))) : [])))]);
  for (const f of bodies) {
    const mine = whole(values, f), heads = Object.keys(values).filter((k) => k.startsWith(`${f.id}/`)); if (!mine.size && !heads.length) continue;
    // A colour FX is the full colour, also of the white and the amber LEDs.
    const over = above.map((v) => { const w = whole(v, f); if ([f.id, ...groupsOf(f.id).map(([g]) => g)].some((k) => fxOn(v[k]?.["!Colour"]) || v[k]?.["!Script"]?.drives?.includes("Colour"))) for (const l of "waul") w.add(l); return [v, w]; }), each = Array.from({ length: headsOf(f) }, (_, h) => `${f.id}/${h}`);
    const note = (hit) => { if (hit) some = true; else all = false; };
    for (const l of mine) note(over.some(([v, w]) => w.has(l) || (v[each[0]] && each.every((k) => kinds(v[k]).includes(l)))));
    for (const k of heads) for (const l of new Set(kinds(values[k]))) note(over.some(([v, w]) => w.has(l) || kinds(v[k]).includes(l)));
  }
  return some ? (all ? "all" : "part") : "";
}
/** The colours of a cue as 8 or fewer stripes: the look of its button. */
export function stripes(values, fixture) {
  const lit = Object.entries(values).map(([k, v]) => [k.split("/"), v]), rgb = ([[id, head], v]) => { const f = fixture(ownerOf(id)); const wheel = Object.keys(v).some((l) => l[0] === "C"); if (f && !f.group && !hasColour(f) && isUv(f) && (at(v.d) > 0 || at(v.u) > 0)) return [f, -1, UV]; if (!f || (!mixes(f) && !wheel) || !(Object.keys(v).some((l) => "rgbwalcmyu".includes(l[0])) || wheel)) return null; const c = colourOf(f, (l) => (l === "d" ? 100 : valueIn(f, v, l) ?? valueIn(f, values[id] ?? {}, l))), top = Math.max(...c); return top < 0.03 ? null : [f, Number(head ?? -1), c]; };
  const layered = lit.map(([, v]) => v["!Script"]).find(fxOn); if (layered) { const tints = Object.keys(TINTS).filter((d) => layered.drives.includes(d)).map((d) => TINTS[d]), all = layered.layers.filter((x) => x.on).flatMap((x) => (x.invert ? x.colours.map((c) => c.map((v) => 1 - v)) : x.colours).slice(0, 5)).filter((c) => Math.max(...c) > 0.1); return layered.drives.includes("Colour") && all.length ? all.slice(0, 5) : tints.length ? tints : [[0.9, 0.9, 0.9]]; }
  if (lit.some(([, v]) => fxOn(v["!Colour"]))) return Array.from({ length: 8 }, (_, i) => hsv(i / 8, 0.9));
  const list = lit.map(rgb).filter(Boolean); if (!list.length) return [];
  const wide = list.filter(([f, h]) => h >= 0 && f.id === list.find(([, n]) => n >= 0)[0].id); if (!wide.length) return list[0][0].group ? list.filter(([f, , c], i) => f.group && list.findIndex((x) => css(x[2]) === css(c)) === i).slice(0, 8).map(([, , c]) => c) : [list[0][2]];
  const [cols] = boardOf(wide[0][0]), rest = list.find(([f, h]) => h < 0 && f.id === wide[0][0].id)?.[2] ?? [0.05, 0.05, 0.05], n = Math.min(8, cols), sum = Array.from({ length: n }, () => [0, 0, 0, 0]);
  for (const [, h, c] of wide) { const s = sum[Math.floor(((h % cols) / cols) * n)]; c.forEach((x, i) => { s[i] += x; }); s[3]++; }
  return sum.map(([r, g, b, k]) => (k ? [r / k, g / k, b / k] : rest));
}
export const css = ([r, g, b]) => `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;
export function colourName([r, g, b]) {
  const top = Math.max(r, g, b), low = Math.min(r, g, b); if (top < 0.03) return "Dark"; if ((top - low) / top < 0.18) return "White";
  let h = top === r ? ((g - b) / (top - low) + 6) % 6 : top === g ? (b - r) / (top - low) + 2 : (r - g) / (top - low) + 4; h *= 60;
  return [[14, "Red"], [38, "Orange"], [66, "Yellow"], [95, "Lime"], [150, "Green"], [178, "Turquoise"], [200, "Cyan"], [225, "Steel"], [256, "Blue"], [290, "Violet"], [326, "Magenta"], [346, "Pink"], [361, "Red"]].find(([to]) => h < to)[1];
}
