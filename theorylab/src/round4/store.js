// The one state of the bench and each change of it. A change of the show goes through `change`, so Undo takes it back.
import { batch, createSignal } from "solid-js";
import { createStore, produce, reconcile, unwrap } from "solid-js/store";
import { channels, colourName, colourOf, hasColour, headsOf, hsv, lettersOf, LETTERS, modeOf, newPanel, pack, place, refusal, span, TYPE, TYPES, uni, valuesFor } from "./model.js";

const copy = (x) => JSON.parse(JSON.stringify(x));
const STANDARD = [["Red", 0, 1], ["Orange", 0.06, 1], ["Amber", 0.1, 0.9], ["Warm white", 0.1, 0.28], ["White", 0, 0], ["Cyan", 0.5, 1], ["Blue", 0.64, 1], ["Violet", 0.75, 0.9], ["Magenta", 0.87, 0.95], ["Green", 0.35, 1]].map(([name, h, sat], i) => ({ id: `c${i}`, kind: "Colour", name, rgb: hsv(h, sat) }));
const empty = () => ({
  name: "New show", next: 1, fixtures: [], groups: [], stacks: [], palettes: copy(STANDARD),
  outputs: [{ id: "usb", kind: "DMX USB Pro", name: "DMX USB Pro", address: "EN507978", unis: [] }],
  pages: [{ name: "Page 1", cells: {} }], pads: {},
});
export const [show, setShow] = createStore(empty());
export const [s, set] = createStore({
  layout: "Patch", own: [], menu: null, size: {}, map: "Map", zoom: "M", filter: "", sort: "at",
  sel: [], from: null, focus: "none", type: null, mode: null, qty: 1, draft: newPanel(), text: "", kind: "All", recent: [], spot: null,
  held: null, usel: [], out: null, input: null, cell: null, stack: null, cueSel: [], page: 0,
  hand: {}, px: [], only: "All", last: "d", record: false, find: [], high: false,
  play: {}, blackout: false, master: 100, say: "", undo: 0,
});

// ---- Undo
const past = [];
export function change(what, run) {
  past.push([what, copy(unwrap(show))]); if (past.length > 100) past.shift();
  setShow(produce(run)); set({ undo: past.length, say: "" });
}
export const undoName = () => (s.undo, past.at(-1)?.[0]);
export function undo() {
  const last = past.pop(); if (!last) return;
  batch(() => { setShow(reconcile(last[1])); set({ undo: past.length, say: `Undo: ${last[0]}`, sel: s.sel.filter((id) => last[1].fixtures.some((f) => f.id === id)), held: null });
    for (const id of Object.keys(s.play)) if (!last[1].stacks.some((x) => String(x.id) === id)) set("play", id, undefined); });
}
export function open(kind) {
  past.length = 0;
  batch(() => { setShow(reconcile(empty())); set({ sel: [], hand: {}, px: [], play: {}, held: null, focus: "none", stack: null, cell: null, undo: 0, menu: null, say: "", page: 0, out: null, input: null, layout: kind === "garage" ? "Show" : "Patch" }); });
  if (kind === "garage") garage();
}

// ---- reading
export const fixture = (id) => show.fixtures.find((f) => f.id === id);
export const selected = () => s.sel.map(fixture).filter(Boolean);
export const others = (ids) => show.fixtures.filter((f) => !ids.includes(f.id));
export const groups = () => {
  const by = new Map(); for (const f of show.fixtures) { const k = f.panel ? "Pixel panels" : TYPE.get(f.type).name; by.set(k, [...(by.get(k) ?? []), f.id]); }
  const auto = [...by].filter(([, ids]) => ids.length > 1).map(([name, ids]) => ({ id: `t-${name}`, name, ids }));
  return [...(show.fixtures.length ? [{ id: "all", name: "All", ids: show.fixtures.map((f) => f.id) }] : []), ...show.groups, ...auto];
};
export const outputsOf = (u) => show.outputs.filter((o) => o.unis.includes(u));
export const lastUniverse = () => Math.max(0, ...show.fixtures.flatMap((f) => span(f, f.at).map(([a, n]) => uni(a + n - 1))));
export const stackOf = (id) => show.stacks.find((x) => x.id === id);

// ---- selection: 1 for the full desk
export function pick(id, e, list) {
  const order = list ?? show.fixtures.map((f) => f.id); let sel;
  if (e?.shiftKey && s.from != null) { const [a, b] = [order.indexOf(s.from), order.indexOf(id)].sort((x, y) => x - y); sel = [...new Set([...s.sel, ...order.slice(a, b + 1)])]; }
  else if (e?.metaKey || e?.ctrlKey) sel = s.sel.includes(id) ? s.sel.filter((x) => x !== id) : [...s.sel, id];
  else sel = [id];
  select(sel, id);
}
export const select = (ids, from) => set({ sel: ids, from: from ?? ids.at(-1) ?? null, focus: ids.length ? "fixtures" : "none", px: [], say: "" });
export const step = (by) => { const all = show.fixtures.map((f) => f.id); if (all.length) select([all[(all.indexOf(s.sel.at(-1)) + by + all.length) % all.length]]); };

// ---- patch
export const chooseType = (key) => { const t = TYPE.get(key); if (key === s.type) return set("focus", "type"); set({ type: key, qty: 1, mode: key === "panel" ? null : t.modes.at(-1).name, focus: "type" }); };
const fresh = (n) => {
  if (s.type === "panel") return Array.from({ length: n }, () => ({ name: "Pixel panel", panel: copy(unwrap(s.draft)) }));
  return Array.from({ length: n }, () => ({ name: TYPE.get(s.type).name, type: s.type, mode: s.mode }));
};
const numbered = (list, name) => { const taken = show.fixtures.map((f) => f.name); let n = 1; return list.map((f) => { if (list.length === 1 && !taken.includes(name)) return { ...f, name }; while (taken.includes(`${name} ${n}`)) n++; taken.push(`${name} ${n}`); return { ...f, name: `${name} ${n}` }; }); };
function put(list, what) {
  const ids = [];
  change(what, (d) => { for (const f of list) { const id = d.next++; ids.push(id); d.fixtures.push({ ...f, id }); } });
  const key = list[0].panel ? "panel" : list[0].type;
  batch(() => { select(ids); set({ recent: [key, ...s.recent.filter((k) => k !== key)].slice(0, 6), spot: null }); });
  return ids;
}
/** Adds with no mouse: at the marked place, or at the next free one. */
export function addNext(n = s.qty) {
  if (!s.type) return;
  const list = pack(numbered(fresh(n), fresh(1)[0].name), show.fixtures, s.spot ?? 0);
  put(list, `Add ${n > 1 ? `${n} fixtures` : list[0].name}`); set("say", `${n > 1 ? `${n} fixtures are` : `${list[0].name} is`} at ${place(list[0].at)}${n > 1 ? ` to ${place(list.at(-1).at)}` : ""}`);
}
// A held thing hangs on the mouse. With a drag it goes down when the hand lets go, else with a press.
export const holdNew = (drag) => set("held", { how: "new", items: fresh(s.qty).map((f) => ({ f })), grab: 0, drag, at: null, why: "", list: [] });
export function hold(how, grab = 0, drag = false) {
  const list = selected().slice().sort((a, b) => a.at - b.at); if (!list.length) return;
  set("held", { how, items: list.map((f) => ({ f: { ...unwrap(f), id: how === "copy" ? undefined : f.id }, off: f.at - list[0].at })), grab, drag, at: null, why: "", list: [] });
}
export function over(at) {
  const h = s.held; if (!h) return;
  if (at == null) return set("held", { ...h, at: null, list: [], why: "" });
  const base = Math.max(0, at - h.grab), stay = h.how === "move" ? others(s.sel) : show.fixtures;
  let list;
  if (h.how === "new") { let next = base; list = h.items.map(({ f }) => { const n = channels(f); if (!f.panel && (next % 512) + n > 512 && next !== base) next = (Math.floor(next / 512) + 1) * 512; const got = { f, at: next }, end = span(f, next).at(-1); next = end[0] + end[1]; return got; }); }
  else list = h.items.map(({ f, off }) => ({ f, at: base + off }));
  set("held", { ...h, at: base, list, why: refusal(list, stay) });
}
export function drop() {
  const h = s.held; if (!h || h.at == null) { if (h?.drag) set("held", null); return; }
  if (h.why) { set("say", h.why); if (h.drag) set("held", null); return; }
  if (h.how === "move") { change(`Move ${h.list.length > 1 ? `${h.list.length} fixtures` : h.list[0].f.name}`, (d) => { for (const { f, at } of h.list) d.fixtures.find((x) => x.id === f.id).at = at; }); }
  else { const list = h.how === "new" ? numbered(h.list.map(({ f }) => f), h.list[0].f.name) : h.list.flatMap(({ f }) => numbered([f], f.name)); put(list.map((f, i) => ({ ...copy(f), at: h.list[i].at })), h.how === "new" ? "Add" : "Copy"); }
  set("held", null);
}
export const remove = () => { const ids = [...s.sel]; change(`Remove ${ids.length > 1 ? `${ids.length} fixtures` : fixture(ids[0])?.name}`, (d) => { d.fixtures = d.fixtures.filter((f) => !ids.includes(f.id)); for (const g of d.groups) g.ids = g.ids.filter((id) => !ids.includes(id)); d.groups = d.groups.filter((g) => g.ids.length); }); select([]); };
/** Changes how fixtures are made (type, mode, panel). One that does not fit any more goes to the next free place. */
export function remake(what, ids, make) {
  let moved = "";
  change(what, (d) => { for (const id of ids) { const f = d.fixtures.find((x) => x.id === id); make(f); const stay = d.fixtures.filter((x) => x.id !== id); if (refusal([{ f, at: f.at }], stay)) { f.at = pack([copy(f)], stay, f.at)[0].at; moved = `${f.name} did not fit any more and is at ${place(f.at)} now`; } } });
  set("say", moved);
}
export const swapType = () => { const t = TYPE.get(s.type), mode = s.mode; remake(`Change to ${t.name}`, [...s.sel], (f) => { const old = f.type && TYPE.get(f.type).name; if (f.panel) delete f.panel; if (old) f.name = f.name.replace(old, t.name); f.type = t.key; f.mode = mode; }); set("focus", "fixtures"); };
export const setAddress = (id, u, a) => change("Address", (d) => { d.fixtures.find((f) => f.id === id).at = (u - 1) * 512 + a - 1; });
export const addressFault = (id, u, a) => (u < 1 || u > 64 || a < 1 || a > 512 ? "Universe 1 to 64, address 1 to 512" : refusal([{ f: fixture(id), at: (u - 1) * 512 + a - 1 }], others([id])));
export const rename = (ids, text) => { const base = text.replace(/\s*\d+$/, ""), first = Number(text.match(/(\d+)$/)?.[1] ?? 1); change("Rename", (d) => ids.forEach((id, i) => { d.fixtures.find((f) => f.id === id).name = ids.length > 1 ? `${base} ${first + i}` : text; })); };
export const packSelected = () => { const list = selected().slice().sort((a, b) => a.at - b.at), done = pack(list.map((f) => copy(unwrap(f))), others(s.sel), list[0].at); change("Close the gaps", (d) => { for (const f of done) d.fixtures.find((x) => x.id === f.id).at = f.at; }); };

// ---- inputs and outputs
export const connect = (unis, id) => change(`Send universe ${unis.join(", ")}`, (d) => { const o = d.outputs.find((x) => x.id === id); o.unis = o.kind === "DMX USB Pro" ? [unis[0]] : [...new Set([...o.unis, ...unis])].sort((a, b) => a - b); });
export const disconnect = (u, id) => change(`Universe ${u} off`, (d) => { const o = d.outputs.find((x) => x.id === id); o.unis = o.unis.filter((x) => x !== u); });
export const addOutput = () => { const id = `net${show.next}`; change("Add network output", (d) => { d.next++; d.outputs.push({ id, kind: "DDP", name: "LED controller", address: "", unis: [] }); }); set({ out: id, focus: "output" }); };
export const editOutput = (id, part) => change("Change output", (d) => Object.assign(d.outputs.find((o) => o.id === id), part));
export const removeOutput = (id) => { change("Remove output", (d) => { d.outputs = d.outputs.filter((o) => o.id !== id); }); set({ out: null, focus: "none" }); };

// ---- programmer
export const targets = () => (s.px.length && s.sel.length === 1 ? s.px.map((h) => [fixture(s.sel[0]), h]) : selected().map((f) => [f, null]));
const layer = (values, id, head, l) => values?.[`${id}/${head}`]?.[l] ?? values?.[id]?.[l];
export const cueOf = (id) => { const x = stackOf(id), at = s.play[id]?.cue; return x?.cues[at]; };
/** The value of a letter now: the hand first, then the stack that started last. */
export function value(f, head, l) {
  const own = layer(s.hand, f.id, head, l); if (own !== undefined) return own;
  const run = Object.entries(s.play).filter(([, p]) => p).sort((a, b) => b[1].at - a[1].at);
  for (const [id, p] of run) { const got = layer(cueOf(Number(id))?.values, f.id, head, l); if (got !== undefined) { const level = stackOf(Number(id))?.level ?? 100, dims = l === "d" || (!lettersOf(f).includes("d") && "rgbwaul".includes(l)); return dims ? (got * level) / 100 : got; } }
  return l === "P" || l === "T" ? 50 : undefined;
}
export const inHand = (f, head, l) => layer(s.hand, f.id, head, l) !== undefined;
/** Gives values to the selection. `make(fixture, i, n)` gives { letter: percent }. */
export function give(make) {
  const list = targets();
  set(produce((d) => { list.forEach(([f, head], i) => {
    const has = lettersOf(f), got = make(f, i, list.length); if (!got) return;
    const key = head === null ? f.id : `${f.id}/${head}`; const into = (d.hand[key] ??= {});
    for (const [l, v] of Object.entries(got)) if (has.includes(l)) { into[l] = Math.max(0, Math.min(100, Math.round(v))); if (head === null) for (const k of Object.keys(d.hand)) if (k.startsWith(`${f.id}/`)) delete d.hand[k][l]; }
    // A colour on a lamp with no intensity gives no light, so the first colour also opens the lamp.
    if (has.includes("d") && Object.keys(got).some((l) => "rgbwaulcmy".includes(l)) && !(value(f, null, "d") > 0)) (d.hand[f.id] ??= {}).d = 100;
  }); }));
}
export const giveColour = (rgb) => { set("last", "r"); give((f) => (hasColour(f) ? valuesFor(f, rgb) : null)); };
/** "50" for all, "0 to 100" or "0 > 100" as a spread over the selection. */
export function type(text) {
  const n = text.match(/-?\d+/g)?.map(Number); if (!n?.length) return;
  give((_, i, all) => ({ [s.last]: n.length > 1 && all > 1 ? n[0] + ((n[1] - n[0]) * i) / (all - 1) : n[0] }));
}
export const release = (id) => set(produce((d) => { if (id === undefined) d.hand = {}; else for (const k of Object.keys(d.hand)) if (k === String(id) || k.startsWith(`${id}/`)) delete d.hand[k]; }));
export const holding = () => [...new Set(Object.keys(s.hand).filter((k) => Object.keys(s.hand[k] ?? {}).length).map((k) => Number(k.split("/")[0])))].map(fixture).filter(Boolean);
const rgbNow = (f) => colourOf(f, (l) => value(f, s.px[0] ?? 0, l));
function nameOfHand() {
  const list = holding(), g = groups().find((x) => x.ids.length === list.length && x.ids.every((id) => list.some((f) => f.id === id)));
  const lit = list.find(hasColour), part = Object.keys(s.hand).some((k) => k.includes("/"));
  return `${lit ? (part ? "Picture" : colourName(rgbNow(lit))) : LETTERS[Object.keys(s.hand[list[0].id] ?? { d: 1 })[0]][0]} ${g?.name ?? (list.length > 1 ? `${list.length} fixtures` : list[0].name)}`;
}
function handColour() { const f = holding().find(hasColour) ?? holding()[0]; let c = rgbNow(f); if (Math.max(...c) < 0.05) { const h = Object.keys(s.hand).find((k) => k.includes("/")); if (h) { const [id, n] = h.split("/").map(Number); c = colourOf(fixture(id), (l) => value(fixture(id), n, l)); } } const top = Math.max(...c, 0.01); return c.map((x) => 0.12 + (0.8 * x) / top); }
/** Record: an empty cell gets a new cue stack, a cell with a stack gets the next cue. */
export function recordTo(page, cell) {
  if (!holding().length) return set("say", "The programmer holds nothing to record");
  const values = copy(unwrap(s.hand)), name = nameOfHand(), colour = handColour(), old = show.pages[page].cells[cell]; let id = old?.stack;
  change(old ? "Record the next cue" : `Record ${name}`, (d) => {
    if (old) { const x = d.stacks.find((y) => y.id === id); x.cues.push({ name, fade: 1, time: 0, values }); }
    else { id = d.next++; d.stacks.push({ id, name, colour, level: 100, cues: [{ name, fade: 0, time: 0, values }] }); d.pages[page].cells[cell] = { stack: id, face: "button" }; }
  });
  batch(() => { set({ record: false, stack: id, cell, focus: "cell", hand: {}, say: old ? `Cue ${stackOf(id).cues.length} of ${stackOf(id).name}` : `${name} is on the page` }); go(id, stackOf(id).cues.length - 1, 0); });
}
export function update() {
  const top = Object.entries(s.play).filter(([, p]) => p).sort((a, b) => b[1].at - a[1].at)[0]; if (!top || !holding().length) return;
  const id = Number(top[0]), hand = copy(unwrap(s.hand)), at = top[1].cue;
  change(`Update ${stackOf(id).name}`, (d) => { const v = d.stacks.find((x) => x.id === id).cues[at].values; for (const [k, part] of Object.entries(hand)) v[k] = { ...(v[k] ?? {}), ...part }; });
  set({ hand: {}, say: `${stackOf(id).name}, cue ${at + 1} has the new values` });
}
export const storePalette = (kind) => {
  const f = targets().map(([x]) => x).find((x) => (kind === "Colour" ? hasColour(x) : lettersOf(x).some((l) => LETTERS[l][1] === kind))); if (!f) return;
  const v = {}; for (const l of lettersOf(f)) if (LETTERS[l][1] === kind && value(f, s.px[0] ?? null, l) !== undefined) v[l] = value(f, s.px[0] ?? null, l);
  let rgb; if (kind === "Colour") { const c = colourOf(f, (l) => (l === "d" ? 100 : value(f, s.px[0] ?? 0, l))), top = Math.max(...c, 0.01); rgb = c.map((x) => x / top); }
  const n = show.palettes.filter((p) => p.kind === kind).length + 1;
  change("Store palette", (d) => { d.palettes.push({ id: `p${d.next++}`, kind, name: kind === "Colour" ? colourName(rgb) : `${kind} ${n}`, ...(rgb ? { rgb } : { v }) }); });
};
export const usePalette = (p) => (p.rgb ? giveColour(p.rgb) : give(() => p.v));
export const storeGroup = () => { const ids = [...s.sel]; change("Store group", (d) => { const n = d.groups.length + 1; d.groups.push({ id: `g${d.next++}`, name: `Group ${n}`, ids }); }); };

// ---- playing
export const [ease, setEase] = createSignal(0);
let order = 1;
export function go(id, cue, fade) { const x = stackOf(id); if (!x) return; const at = ((cue % x.cues.length) + x.cues.length) % x.cues.length; setEase(fade ?? x.cues[at].fade); set("play", id, { cue: at, at: order++, since: performance.now() }); }
export const stop = (id) => { setEase(0.4); set("play", id, undefined); };
export function press(cell, page = s.page) {
  const c = show.pages[page].cells[cell];
  if (s.record) return recordTo(page, cell);
  set({ cell, focus: "cell", stack: c?.stack ?? null, cueSel: [], say: "" });
  if (!c) return;
  if (s.play[c.stack] && stackOf(c.stack).cues.length === 1) stop(c.stack); else go(c.stack, s.play[c.stack] ? s.play[c.stack].cue + 1 : 0);
}
export const stopAll = () => { setEase(0.4); set("play", reconcile({})); };
export const moveCell = (from, to) => { if (from === to) return; change("Move a cell", (d) => { const c = d.pages[s.page].cells, a = c[from], b = c[to]; c[to] = a; if (b) c[from] = b; else delete c[from]; }); set({ cell: to, focus: "cell", stack: show.pages[s.page].cells[to]?.stack ?? null }); };
export const clearCell = () => { const at = s.cell; change("Remove from the page", (d) => { const id = d.pages[s.page].cells[at]?.stack; delete d.pages[s.page].cells[at]; if (!d.pages.some((p) => Object.values(p.cells).some((c) => c.stack === id))) d.stacks = d.stacks.filter((x) => x.id !== id); }); if (s.stack) set("play", s.stack, undefined); set({ stack: null }); };
export const editCues = (part) => { const at = s.cueSel.length ? s.cueSel : [s.play[s.stack]?.cue ?? 0]; change("Change cues", (d) => { const x = d.stacks.find((y) => y.id === s.stack); for (const i of at) Object.assign(x.cues[i], part); }); };
export const dropCues = () => { const at = [...s.cueSel]; change("Remove cues", (d) => { const x = d.stacks.find((y) => y.id === s.stack); x.cues = x.cues.filter((_, i) => !at.includes(i)); }); stop(s.stack); set("cueSel", []); };
export const moveCue = (by) => { const i = s.cueSel[0], x = stackOf(s.stack); if (i === undefined || i + by < 0 || i + by >= x.cues.length) return; change("Move a cue", (d) => { const c = d.stacks.find((y) => y.id === s.stack).cues; c.splice(i + by, 0, ...c.splice(i, 1)); }); set("cueSel", [i + by]); };
/** 1 command makes a first page from the rig: colours for all lamps and a chase. Undo takes it back. */
export function pageFromRig() {
  const lamps = show.fixtures.filter((f) => hasColour(f) || lettersOf(f).includes("d") || lettersOf(f).includes("s")); if (!lamps.length) return;
  const colours = show.fixtures.filter(hasColour), heads = show.fixtures.filter((f) => lettersOf(f).includes("P"));
  const all = (rgb) => Object.fromEntries(colours.map((f) => [f.id, { ...valuesFor(f, rgb), ...(lettersOf(f).includes("d") ? { d: 100 } : {}) }]));
  change("Page from the rig", (d) => {
    const page = d.pages[s.page], add = (name, colour, cues) => { let at = 0; while (page.cells[at]) at++; const id = d.next++; d.stacks.push({ id, name, colour, level: 100, cues }); page.cells[at] = { stack: id, face: "button" }; };
    if (colours.length) for (const p of d.palettes.filter((x) => x.rgb).slice(0, 8)) add(p.name, p.rgb.map((x) => 0.12 + 0.8 * x), [{ name: p.name, fade: 1, time: 0, values: all(p.rgb) }]);
    if (colours.length) add("Colour run", [0.9, 0.5, 0.1], d.palettes.filter((x) => x.rgb).slice(0, 4).map((p) => ({ name: p.name, fade: 0.5, time: 1, values: all(p.rgb) })));
    if (heads.length) add("Sweep", [0.3, 0.6, 0.9], [20, 80].map((x, i) => ({ name: i ? "Right" : "Left", fade: 2, time: 2, values: Object.fromEntries(heads.map((f, n) => [f.id, { P: n % 2 ? 100 - x : x, T: 60 }])) })));
    const flash = lamps.filter((f) => TYPE.get(f.type)?.kind === "Strobe"); if (flash.length) add("Strobe", [0.9, 0.9, 0.9], [{ name: "Strobe", fade: 0, time: 0, values: Object.fromEntries(flash.map((f) => [f.id, { d: 100, s: 80 }])) }]);
  });
}

// ---- the example: the garage of round 3
function garage() {
  const find = (maker, name) => TYPES.find((t) => t.maker === maker && t.name.includes(name));
  const rig = [["Varytec", "Hero Spot Wash 140", "Mover"], ["Stairville", "Beam Ball 100", "Ball"], ["Cameo", "Thunderwash 600 UV", "UV wash"], ["Eurolite", "LED IP PIX Strobe Frost", "Strobe"], ["Stairville", "Hz-200", "Haze"]].map(([m, n, name]) => { const t = find(m, n); return { name, type: t.key, mode: t.modes.at(-1).name }; });
  const placed = pack(rig, [], 0), wall = pack([{ name: "LED Matrix", panel: newPanel() }], placed, 512);
  change("Open", (d) => { d.name = "Garage"; for (const f of [...placed, ...wall]) d.fixtures.push({ ...f, id: d.next++ }); d.outputs[0].unis = [1]; d.outputs.push({ id: "net", kind: "DDP", name: "LED controller", address: "192.168.1.50", unis: [2, 3, 4] }); });
  pageFromRig(); past.length = 0; set({ undo: 0, say: "" });
}
export { modeOf, headsOf };
