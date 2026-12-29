// The one state of the bench and each change of it. A change of the show goes through `change`, a change of the hand through `handle`, and Undo takes both back.
import { batch, createMemo, createRoot } from "solid-js";
import { createStore, produce, reconcile, unwrap } from "solid-js/store";
import { at, baseOf, boardOf, canFx, channels, kindOf, IDEA, ownerOf, reach, slotsOf, takes, colourName, colourOf, covered, groupOf, hasColour, headsOf, hsv, lettersOf, LETTERS, merge, mixes, modeOf, nameOf, newPanel, pack, place, refusal, rescale, runs, span, stripes, TYPE, typeName, TYPES, uni, valuesFor } from "./model.js";

const copy = (x) => JSON.parse(JSON.stringify(x));
const STANDARD = [["Red", 0, 1], ["Orange", 0.06, 1], ["Amber", 0.1, 0.9], ["Warm white", 0.1, 0.28], ["White", 0, 0], ["Cyan", 0.5, 1], ["Blue", 0.64, 1], ["Violet", 0.75, 0.9], ["Magenta", 0.87, 0.95], ["Green", 0.35, 1]].map(([name, h, sat], i) => ({ id: `c${i}`, kind: "Colour", name, rgb: hsv(h, sat) }));
const empty = () => ({
  name: "New show", next: 1, fixtures: [], groups: [], stacks: [], palettes: copy(STANDARD), tempo: { source: "Tap", bpm: 120 }, learn: {},
  outputs: [{ id: "usb", kind: "DMX USB Pro", name: "DMX USB Pro", address: "EN507978", unis: [] }],
  pages: [{ name: "Page 1", cells: {} }],
});
export const [show, setShow] = createStore(empty());
export const [s, set] = createStore({
  layout: "Patch", own: [], menu: null, size: {}, map: "Map", zoom: "M", filter: "", sort: "at", down: false,
  sel: [], grp: [], from: null, into: null, focus: "none", type: null, mode: null, modes: {}, qty: 1, draft: newPanel(), text: "", kind: "All", recent: [], spot: null,
  held: null, wire: false, lift: null, usel: [], out: null, input: null, cell: null, cueSel: [], page: 0,
  hand: {}, edit: null, px: [], only: "All", last: "d", record: null, name: null, store: null, side: "Palettes", low: "Button", naming: null, find: [], high: false, arrange: false,
  tries: {}, log: [], control: null, leds: false,
  play: {}, blackout: false, master: 100, say: "", asked: null, undo: 0, redo: 0,
});

// ---- Undo: the show, the hand and what plays. 1 press or 1 drag is 1 step
const past = [], next = []; let gesture = 0, order = 1, frozen = null;
export const newGesture = () => { gesture++; };
const keep = (what) => ({ what, gesture, layout: s.layout, show: (frozen ??= copy(unwrap(show))), hand: copy(unwrap(s.hand)), edit: s.edit && { ...s.edit }, play: copy(unwrap(s.play)) });
function remember(what) {
  const last = past.at(-1); if (last && last.what === what && last.gesture === gesture && !next.length) return;
  past.push(keep(what)); if (past.length > 100) past.shift(); next.length = 0; set({ undo: past.length, redo: 0, say: "" });
}
export function change(what, run) { remember(what); frozen = null; setShow(produce(run)); }
export function handle(what, run) { remember(what); set(produce((d) => { run(d.hand); })); }
const fillHand = (values) => set("hand", reconcile(values));
/** Marks that the last step also started or stopped cue stacks, so Undo takes that back too. */
const settle = () => { const last = past.at(-1); if (last) last.after = order; };
const PLACES = ["Patch", "I/O"];
function travel(from, to, word) {
  const last = from.pop(); if (!last) return; const here = new Set(show.stacks.map((x) => x.id)), now = { ...keep(last.what), layout: last.layout }, all = last.after === order;
  to.push(now);
  batch(() => {
    setShow(reconcile(copy(last.show))); frozen = null;
    for (const id of new Set([...Object.keys(last.play), ...Object.keys(s.play)])) { const x = stackOf(Number(id)); if (all || !x || !here.has(x.id) || !x.cues[s.play[id]?.cue ?? 0]) set("play", id, x && last.play[id] ? { ...last.play[id], since: performance.now() } : undefined); }
    fillHand(copy(last.hand)); set({ edit: last.edit, undo: past.length, redo: next.length, say: `${word}: ${last.what}`, sel: s.sel.filter(fixture), grp: s.grp.filter(isGroup), page: Math.min(s.page, show.pages.length - 1), cueSel: [], held: null, record: null, px: [] });
    // Nobody changes a thing that he cannot see: the layout of the change shows.
    if (PLACES.includes(last.layout) || PLACES.includes(s.layout)) set("layout", last.layout);
  });
  now.after = order;
}
export const undoName = () => (s.undo, past.at(-1)?.what);
export const redoName = () => (s.redo, next.at(-1)?.what);
export const undo = () => travel(past, next, "Undo");
export const redo = () => travel(next, past, "Redo");
export function open(kind) {
  const what = kind === "garage" ? "Open Garage" : "New show";
  batch(() => { change(what, (d) => { Object.assign(d, empty()); }); fillHand({}); set({ sel: [], grp: [], into: null, tries: {}, log: [], control: null, edit: null, px: [], held: null, focus: "none", cell: null, menu: null, page: 0, out: null, input: null, usel: [], find: [], layout: kind === "garage" ? "Show" : "Patch" }); set("play", reconcile({})); order++; });
  if (kind === "garage") garage(what);
  settle(); set("say", "Undo brings the old show back");
}

// ---- reading
export const fixture = (id) => show.fixtures.find((f) => f.id === id);
export const selected = () => s.sel.map(fixture).filter(Boolean);
export const others = (ids) => show.fixtures.filter((f) => !ids.includes(f.id));
const byAddress = (ids) => ids.map(fixture).sort((a, b) => a.at - b.at);
/** The layout below an own one. */
export const view = () => s.own.find((o) => o.name === s.layout)?.view ?? s.layout;
export const isGroup = (id) => id === "all" || show.groups.some((g) => g.id === id);
/** All is always there: each lamp that gives light, and each group that has no fixture yet. */
export const groups = () => [{ id: "all", name: "All", ids: show.fixtures.filter((f) => kindOf(f) !== "Haze").map((f) => f.id) }, ...show.groups];
/** The groups as things that take light: each value of an idea, and on the screen only what the fixtures of now have. Also the groups of each fixture with the smallest first, and the groups that stand for fixtures to come. */
const tree = createRoot(() => createMemo(() => {
  const list = groups(), stand = list.slice(1).filter((g) => !g.ids.length).map((g) => g.id), things = new Map(), of = new Map(), bodies = [...list[0].ids, ...stand];
  for (const g of list) {
    const mine = g.id === "all" ? bodies : g.ids, lamps = g.ids.map(fixture).filter(Boolean), idea = !mine.length || (g.id === "all" && stand.length), known = lamps.flatMap(lettersOf), has = new Set([...known.filter((l) => !"cmy".includes(l)), ...(idea ? IDEA : lamps.some(mixes) ? "rgb" : "")]);
    things.set(g.id, { id: g.id, name: g.name, group: true, ids: g.ids, spot: g.spot, letters: [...new Set([...IDEA, ...has])], shows: Object.keys(LETTERS).filter((l) => has.has(l)), slots: Object.fromEntries(["C", "G"].map((l) => [l, lamps.map((f) => slotsOf(f, l)).find(Boolean)])) });
  }
  const ranked = [...list.slice(1).map((g, k) => [g.id, g.ids, k]).sort((a, b) => a[1].length - b[1].length || b[2] - a[2]), ["all", bodies]];
  for (const [id, ids] of ranked) ids.forEach((x, n) => { if (!of.has(x)) of.set(x, []); of.get(x).push([id, n, ids.length]); });
  for (const g of list.slice(1)) if (g.ids.length) of.set(g.id, [["all", 0, 1]]);
  return { things, of, stands: (bodies.length ? stand : ["all"]).map((id) => things.get(id)), bodies };
}));
export const groupsOf = (id) => tree().of.get(id) ?? [];
/** The fixture or the group with this id. */
export const thing = (id) => (typeof id === "number" ? fixture(id) : tree().things.get(id));
/** What gives light in the picture: the fixtures, and a stand-in for each group with no fixture. */
export const bodies = () => [...show.fixtures, ...tree().stands];
export const inside = (group, id) => id !== group && (group === "all" || (typeof id === "number" ? thing(group)?.ids.includes(id) : !!thing(id)?.ids.length && thing(id).ids.every((x) => thing(group)?.ids.includes(x))));
export const outputsOf = (u) => show.outputs.filter((o) => o.unis.includes(u));
const usedBy = (f) => [...new Set(span(f, f.at).map(([a]) => uni(a)))];
export const lastUniverse = () => Math.max(0, ...show.fixtures.flatMap(usedBy));
/** The universes that have fixtures and no output that can send them. With no universe on an output, he plans a rig and nothing is wrong. */
export const deaf = createRoot(() => createMemo(() => !show.outputs.some((o) => o.unis.length) ? [] : [...new Set(show.fixtures.flatMap(usedBy))].filter((u) => !outputsOf(u).some((o) => o.kind !== "DDP" || o.address)).sort((a, b) => a - b)));
export const isDeaf = (f) => usedBy(f).some((u) => deaf().includes(u));
/** The state of the rig in words, and where to repair it. */
export function rig() {
  const lost = show.outputs.find((o) => o.kind === "DDP" && !o.address && o.unis.length), moved = show.fixtures.filter((f) => f.was != null);
  if (!show.fixtures.length) return ["off", "No fixture", () => set("layout", "Patch")];
  if (lost) return ["warn", `${lost.name} needs its address`, () => set({ layout: "I/O", out: lost.id, focus: "output" })];
  if (deaf().length) return ["warn", `Universe ${runs(deaf())}: no output`, () => set({ layout: "I/O", usel: [...deaf()], focus: "universe" })];
  if (moved.length) return ["warn", `${moved.length} new ${moved.length > 1 ? "addresses" : "address"} to set`, () => { set("layout", "Patch"); select(moved.map((f) => f.id)); }];
  if (!show.outputs.some((o) => o.unis.length)) return ["off", "No output in use", () => set("layout", "I/O")];
  return ["ok", "All right", () => set("layout", "I/O")];
}
export const stackOf = (id) => show.stacks.find((x) => x.id === id);
/** The selected button, and its cue stack. The place on the page is the one owner. */
export const chosen = () => show.pages[s.page]?.cells[s.cell];
export const stackNow = () => stackOf(chosen()?.stack);
const cellOf = (id) => { for (const p of show.pages) for (const c of Object.values(p.cells)) if (c.stack === id) return c; };

// ---- selection: 1 for the full desk
export function pick(id, e, list) {
  const sorted = list ?? show.fixtures.map((f) => f.id); let sel;
  if (e?.shiftKey && s.from != null) { const [a, b] = [sorted.indexOf(s.from), sorted.indexOf(id)].sort((x, y) => x - y); sel = [...new Set([...s.sel, ...sorted.slice(a, b + 1)])]; }
  else if (e?.metaKey || e?.ctrlKey) sel = s.sel.includes(id) ? s.sel.filter((x) => x !== id) : [...s.sel, id];
  else sel = [id];
  select(sel, id, e?.shiftKey || e?.metaKey || e?.ctrlKey ? s.grp.filter((g) => !thing(g).ids.length) : []);
}
/** A new selection also takes the value field back to the dimmer, or to the first channel. `grp`: the groups that he selected as groups. */
export const select = (ids, from, grp = []) => { const has = [...ids, ...grp].flatMap((id) => lettersOf(thing(id))); set({ sel: ids, grp, from: from ?? ids.at(-1) ?? null, focus: ids.length ? "fixtures" : "none", px: [], store: null, last: has.includes("d") || !has.length ? "d" : has[0], ...(ids.length || grp.length ? { say: "" } : {}) }); };
/** A group is selected with its fixtures. A value then goes to the group, so it also works for the fixtures that come later. */
export function pickGroup(id, e) {
  const more = e?.metaKey || e?.ctrlKey || e?.shiftKey, off = more && s.grp.includes(id), grp = more ? (off ? s.grp.filter((x) => x !== id) : [...s.grp, id]) : [id], mine = groups().find((g) => g.id === id).ids;
  select(more ? (off ? s.sel.filter((x) => !mine.includes(x)) : [...new Set([...s.sel, ...mine])]) : [...mine], null, grp);
}
/** The groups and the single fixtures that he works on. */
export const whom = () => { const in1 = new Set(s.grp.flatMap((g) => thing(g)?.ids ?? [])); return [...s.grp.map(thing).filter(Boolean), ...selected().filter((f) => !in1.has(f.id))]; };
export const step = (by) => { const all = show.fixtures.map((f) => f.id); if (all.length) select([all[(all.indexOf(s.sel.at(-1)) + by + all.length) % all.length]]); };

// ---- patch
export const chooseType = (key) => { const t = TYPE.get(key); if (key === s.type) return set("focus", "type"); set({ type: key, qty: 1, mode: key === "panel" ? null : s.modes[key] ?? t.modes.at(-1).name, focus: "type" }); };
const fresh = (n) => Array.from({ length: n }, () => (s.type === "panel" ? { name: "Pixel panel", panel: copy(s.draft) } : { name: TYPE.get(s.type).name, type: s.type, mode: s.mode }));
/** Names that go on from the numbers that exist: Wash 8, then Wash 9. */
function numbered(list) {
  const taken = show.fixtures.map((f) => f.name), alone = list.length === 1;
  return list.map((f) => { const base = baseOf(f); let n = taken.filter((t) => t === base || t.replace(/ \d+$/, "") === base).reduce((m, t) => Math.max(m, t === base ? 1 : Number(t.match(/ (\d+)$/)?.[1] ?? 1)), 0) + 1; const name = alone && n === 1 ? base : `${base} ${n}`; taken.push(name); return { ...f, name }; });
}
/** Where Add puts the type now: the universes show it before the press. */
export const plan = createRoot(() => createMemo(() => (s.layout === "Patch" && s.focus === "type" && s.type && !s.held ? pack(fresh(s.qty), show.fixtures, s.spot ?? undefined) : [])));
export const placesOf = (list) => { const n = new Map(); for (const f of list) for (const u of usedBy(f)) n.set(u, (n.get(u) ?? 0) + 1); return list.length > 1 ? [...n].map(([u, k]) => `${k} in universe ${u}`).join(", ") : `universe ${runs(n.keys())}`; };
/** Fixtures of 1 type with 1 name are a group, and the group gets the name when he changes it for all of them. */
function byName(d, ids) {
  const list = ids.map((id) => d.fixtures.find((f) => f.id === id)), base = baseOf(list[0]), mates = d.fixtures.filter((f) => baseOf(f) === base && f.type === list[0].type).map((f) => f.id); if (list.some((f) => baseOf(f) !== base) || mates.length < 2) return;
  const same = d.groups.find((g) => g.name === base) ?? d.groups.find((g) => g.made && g.ids.length === ids.length && g.ids.every((id) => ids.includes(id)));
  if (same) { same.name = base; same.ids = [...new Set([...same.ids, ...mates])]; } else d.groups.push({ id: `g${d.next++}`, name: base, ids: mates, made: true });
  // The group of the old name goes when nothing uses it.
  d.groups = d.groups.filter((g) => !g.made || g.name === base || !g.ids.every((id) => ids.includes(id)) || inButtons([g.id], d.stacks));
}
/** Adds fixtures. One with `like` is a copy: it is in the same groups and does the same in each cue. */
function put(list, what) {
  const ids = []; let cues = 0;
  change(what, (d) => { let no = Math.max(0, ...d.fixtures.map((f) => f.no)); for (const { like, was, ...f } of list) { const id = d.next++; ids.push(id); d.fixtures.push({ ...f, id, no: ++no }); if (like == null) continue;
    for (const g of d.groups) if (g.ids.includes(like) && !g.ids.includes(id)) g.ids.push(id);
    for (const x of d.stacks) for (const c of x.cues) { let hit = false; for (const [k, v] of Object.entries(c.values)) { const [a, h] = k.split("/"); if (a === String(like)) { c.values[h === undefined ? id : `${id}/${h}`] = copy(v); hit = true; } } if (hit) cues++; } } const into = list[0].like == null && d.groups.find((g) => g.id === s.into); if (into) { into.ids.push(...ids.filter((id) => !into.ids.includes(id))); delete into.made; } else byName(d, ids); });
  const key = list[0].panel ? "panel" : list[0].type;
  batch(() => { select(ids); set({ recent: [key, ...s.recent.filter((k) => k !== key)].filter((k) => k === "panel" || TYPE.has(k)).slice(0, 6), spot: null, say: `${nameOf(ids.map(fixture))}: ${place(list[0].at)}${list.length > 1 ? ` to ${place(list.at(-1).at)}` : ""}${cues ? `. In the ${cues > 1 ? `${cues} cues` : "cue"} of ${nameOf([...new Set(list.map((f) => f.like))].map(fixture))} too` : list[0].like != null && show.groups.some((g) => g.ids.includes(ids[0])) ? `. In ${show.groups.filter((g) => g.ids.includes(ids[0])).map((g) => g.name).join(", ")} too` : ""}` }); if (s.mode) set("modes", s.type, s.mode); });
}
/** Adds with no mouse: at the marked place, or at the next free one. */
export function addNext() { if (!s.type) return; const list = pack(numbered(fresh(s.qty)), show.fixtures, s.spot ?? undefined); put(list, `Add ${nameOf(list)}`); }
// A held thing hangs on the mouse. With a drag it goes down when the hand lets go, else with a press.
export const holdNew = (drag) => set("held", { how: "new", items: fresh(s.qty).map((f) => ({ f })), grab: 0, drag, at: null, why: "", list: [] });
export function hold(how, grab = 0, drag = false) {
  const list = byAddress(s.sel); if (!list.length) return;
  set("held", { how, items: list.map((f) => ({ f: { ...copy(unwrap(f)), ...(how === "copy" ? { id: undefined, like: f.id } : {}) }, off: f.at - list[0].at })), grab, drag, at: null, why: "", list: [] });
}
export function over(at) {
  const h = s.held; if (!h) return;
  if (at == null) return set("held", { ...h, at: null, list: [], why: "" });
  const stay = h.how === "move" ? others(s.sel) : show.fixtures;
  const lay = (base) => { if (h.how !== "new") return h.items.map(({ f, off }) => ({ f, at: base + off })); let to = base; return h.items.map(({ f }) => { const n = channels(f); if (!f.panel && (to % 512) + n > 512 && to !== base) to = (Math.floor(to / 512) + 1) * 512; const got = { f, at: to }, end = span(f, to).at(-1); to = end[0] + end[1]; return got; }); };
  // On a place that does not fit, the nearest place that fits takes it.
  const want = Math.max(0, at - h.grab); let base = want, list = lay(base); const why = refusal(list, stay);
  if (why) for (let d = 1; d <= 64; d++) { const near = [want + d, want - d].find((x) => x >= 0 && !refusal(lay(x), stay)); if (near !== undefined) { base = near; list = lay(base); return set("held", { ...h, at: base, list, why: "" }); } }
  set("held", { ...h, at: base, list, why });
}
export function drop() {
  const h = s.held; if (!h || h.at == null) { if (h?.drag) set("held", null); return; }
  if (h.why) { set("say", h.why); if (h.drag) set("held", null); return; }
  if (h.how === "move") change(`Move ${nameOf(h.list.map(({ f }) => f))}`, (d) => { for (const { f, at } of h.list) { const x = d.fixtures.find((y) => y.id === f.id); x.at = at; delete x.was; } });
  else { const list = numbered(h.list.map(({ f, at }) => ({ ...copy(f), at }))); put(list, `${h.how === "new" ? "Add" : "Copy"} ${nameOf(list)}`); }
  set("held", null);
}
const inButtons = (ids, stacks = show.stacks) => stacks.filter((x) => x.cues.some((c) => Object.keys(c.values).some((k) => ids.includes(ownerOf(k))))).length;
/** Why he must press Remove a second time, or "". */
export const askRemove = () => { const n = inButtons(s.sel); return n ? `In ${n} ${n > 1 ? "buttons" : "button"}. Press again` : s.sel.length > 1 && s.sel.length === show.fixtures.length ? "All fixtures. Press again" : ""; };
export const remove = () => { const ids = [...s.sel]; change(`Remove ${nameOf(selected())}`, (d) => { d.fixtures = d.fixtures.filter((f) => !ids.includes(f.id)); for (const g of d.groups) g.ids = g.ids.filter((id) => !ids.includes(id)); d.groups = d.groups.filter((g) => g.ids.length || !g.made || inButtons([g.id], d.stacks)); }); set("hand", produce((d) => { for (const k of Object.keys(d)) if (ids.includes(ownerOf(k))) delete d[k]; })); select([]); };
/** Changes how fixtures are made (type, mode, panel). The first one keeps its address, and the next ones go up only when they must. A new address has a mark until he accepts it. */
export function remake(what, ids, make) {
  const moved = [], sized = new Set();
  change(what, (d) => {
    const list = ids.map((id) => d.fixtures.find((f) => f.id === id)).sort((a, b) => a.at - b.at), stay = copy(d.fixtures.filter((f) => !ids.includes(f.id))); let end = 0;
    for (const f of list) {
      const was = boardOf(f), at = f.at; make(f); const now = boardOf(f);
      if (was.join() !== now.join()) for (const x of d.stacks) for (const c of x.cues) if (rescale(c.values, f.id, was, now)) sized.add(x.id);
      const got = pack([copy(f)], stay, Math.max(at, end))[0]; stay.push(got); const last = span(got, got.at).at(-1); end = last[0] + last[1];
      if (got.at !== at) { f.was ??= at; f.at = got.at; if (f.was === f.at) delete f.was; moved.push(f.name); }
    }
  });
  set("say", [moved.length && `New address: ${nameOf(ids.map(fixture).filter((f) => moved.includes(f.name)))}. Set it on the fixture`, sized.size && `The picture in ${sized.size} ${sized.size > 1 ? "buttons" : "button"} has the new size`].filter(Boolean).join(". "));
}
export const accept = () => { const ids = [...s.sel]; change("Accept the new address", (d) => { for (const f of d.fixtures) if (ids.includes(f.id)) delete f.was; }); };
export const swapType = () => { const t = TYPE.get(s.type), mode = s.mode; remake(`Change to ${t.name}`, [...s.sel], (f) => { const old = typeName(f); delete f.panel; delete f.made; f.name = f.name.replace(old, t.name); f.type = t.key; f.mode = mode; }); set("focus", "fixtures"); };
/** The address in 1 field: "3/100", or "100" in the same universe. The other selected fixtures follow with no gaps. */
const readAddress = (ids, text) => { const m = text.trim().match(/^(?:(\d+)\s*[/.]\s*)?(\d+)$/); if (!m) return null; const u = Number(m[1] ?? uni(byAddress(ids)[0].at)), a = Number(m[2]); return u < 1 || u > 64 || a < 1 || a > 512 ? null : (u - 1) * 512 + a - 1; };
const inLine = (ids, at) => pack(byAddress(ids).map((f) => copy(unwrap(f))), others(ids), at);
export const addressFault = (ids, text) => { const at = readAddress(ids, text); return at === null ? "Universe 1 to 64, address 1 to 512, as 3/100" : inLine(ids, at)[0].at === at ? "" : refusal([{ f: byAddress(ids)[0], at }], others(ids)) || "There is no space here"; };
export const setAddress = (ids, text) => { const done = inLine(ids, readAddress(ids, text)); change("Address", (d) => { for (const f of done) { const x = d.fixtures.find((y) => y.id === f.id); x.at = f.at; delete x.was; } }); if (done.length > 1) set("say", `${nameOf(done)}: ${place(done[0].at)} to ${place(done.at(-1).at)}`); };
export const numberFault = (id, text) => (!/^\d+$/.test(text) || Number(text) < 1 ? "A number from 1" : show.fixtures.find((f) => f.no === Number(text) && f.id !== id) ? `${show.fixtures.find((f) => f.no === Number(text)).name} has this number` : "");
export const setNumber = (id, text) => { change("Fixture number", (d) => { d.fixtures.find((f) => f.id === id).no = Number(text); d.fixtures.sort((a, b) => a.no - b.no); }); };
export const rename = (ids, text) => { const base = text.replace(/\s*\d+$/, ""), first = Number(text.match(/(\d+)$/)?.[1] ?? 1), list = byAddress(ids).map((f) => f.id); change("Rename", (d) => { list.forEach((id, i) => { d.fixtures.find((f) => f.id === id).name = list.length > 1 ? `${base} ${first + i}` : text; }); if (list.length > 1) byName(d, list); }); };

// ---- inputs and outputs
/** What the output sends no more when these universes go to it. The DMX USB Pro has 1 universe. */
export const replaced = (id, unis = s.usel) => { const o = show.outputs.find((x) => x.id === id); return o.kind === "DDP" ? [] : o.unis.filter((u) => u !== unis[0]); };
export function connect(id) {
  const unis = [...s.usel].sort((a, b) => a - b), gone = replaced(id, unis); set("wire", false); if (!unis.length) return;
  change(`Universe ${runs(unis)} to ${show.outputs.find((o) => o.id === id).name}`, (d) => { const o = d.outputs.find((x) => x.id === id); o.unis = o.kind === "DDP" ? [...new Set([...o.unis, ...unis])].sort((a, b) => a - b) : [unis[0]]; });
  const quiet = [...new Set([...gone, ...unis])].filter((u) => !outputsOf(u).length); if (quiet.length) set("say", `Universe ${runs(quiet)}: no output`);
}
export const disconnect = (unis, id) => change(`Disconnect universe ${runs(unis)}`, (d) => { for (const o of d.outputs) if (!id || o.id === id) o.unis = o.unis.filter((u) => !unis.includes(u)); });
export const addOutput = () => { const id = `net${show.next}`; change("Add network output", (d) => { d.next++; const n = d.outputs.filter((o) => o.kind === "DDP").length; d.outputs.push({ id, kind: "DDP", name: n ? `LED controller ${n + 1}` : "LED controller", address: "", unis: [] }); }); set({ out: id, focus: "output" }); };
export const editOutput = (id, part) => change("Change output", (d) => Object.assign(d.outputs.find((o) => o.id === id), part));
export const removeOutput = (id) => { change("Remove output", (d) => { d.outputs = d.outputs.filter((o) => o.id !== id); }); set({ out: null, focus: "none" }); };
export const addressOk = (t) => (/^\d{1,3}(\.\d{1,3}){3}$/.test(t) ? t.split(".").every((x) => Number(x) < 256) : /^[a-z][\w-]*(\.[\w-]+)*$/i.test(t));

/** From Patch: this universe goes to this output, or to none. */
export function sendTo(u, id) { set("usel", [u]); if (id) connect(id); else if (outputsOf(u).length) disconnect([u]); }

// ---- try an output: channels with no fixture and no universe. It is of the moment and not of the show
export const tryOf = (id) => s.tries[id] ?? { from: 1, to: 16, how: "Off", at: 1, levels: {}, names: {} };
export const setTry = (id, part) => { const old = tryOf(id), now = { ...old, ...part }; set("tries", id, { ...now, at: Math.max(now.from, Math.min(now.to, now.at)) }); };
/** What a channel of this output gets from a try, or undefined. */
export const tried = (id, ch) => { const x = tryOf(id); return x.how === "Off" || ch < x.from || ch > x.to ? undefined : x.how === "All at full" ? 100 : x.how === "1 channel" ? (ch === x.at ? 100 : 0) : x.levels[ch] ?? 0; };
/** Makes a fixture of the channels that he tried, with the names that he gave them. An output with too few universes for these channels gets the next free ones. */
export function makeFixture(id) {
  const x = tryOf(id), o = show.outputs.find((y) => y.id === id), busy = new Set([...show.fixtures.flatMap(usedBy), ...show.outputs.flatMap((y) => y.unis)]), nth = Math.floor((x.from - 1) / 512), more = Array.from({ length: 64 }, (_, i) => i + 1).filter((n) => !busy.has(n) && n > Math.max(0, ...o.unis)).slice(0, Math.max(0, nth + 1 - o.unis.length)), unis = [...o.unis, ...more], u = unis[nth], n = x.to - x.from + 1;
  const letters = Array.from({ length: n }, (_, i) => x.names[x.from + i] ?? "k").join(""), f = { name: `Fixture with ${n} channels`, type: `own/${show.next}`, made: { maker: "Made here", name: `Fixture with ${n} channels`, kind: "Other", slots: {}, modes: [{ name: `${n} channels`, letters, heads: null }] }, mode: `${n} channels` }, at = (u - 1) * 512 + ((x.from - 1) % 512), why = refusal([{ f, at }], show.fixtures);
  if (!u || why) return set("say", why || "No universe is free");
  batch(() => { put([{ ...f, at }], "Make a fixture"); setShow("outputs", (y) => y.id === id, "unis", unis); frozen = null; setTry(id, { how: "Off" }); set({ layout: "Patch", say: `${place(at)}. Give it a name, or change its type` }); });
}

// ---- the controller: each control sends a message, and does 1 thing. He sets it with nothing in the show
const BUTTON = {
  Blackout: () => set("blackout", !s.blackout), "Stop all": () => stopAll(), Go: () => { const x = stackNow(); if (x) go(x.id, plays(x.id) ? plays(x.id).cue + 1 : 0); }, Tap: () => tap(),
  "Next page": () => show.pages[s.page + 1] && choose(null, s.page + 1), "Previous page": () => s.page && choose(null, s.page - 1),
  "Layout Show": () => set("layout", "Show"), "Layout Programmer": () => set("layout", "Programmer"), "Layout Patch": () => set("layout", "Patch"), "Layout I/O": () => set("layout", "I/O"),
};
export const JOBS = { pad: ["Place on the page", "1 button", ...Object.keys(BUTTON), "Nothing"], button: ["1 button", ...Object.keys(BUTTON), "Nothing"], fader: ["Fader of the page", "Grand Master", "Nothing"] };
export const control = (kind, n) => ({ id: `${kind} ${n}`, kind, n, name: `${{ pad: "Pad", button: "Button", fader: "Fader" }[kind]} ${n + 1}`, sends: kind === "pad" ? `Note ${(7 - Math.floor(n / 8)) * 8 + (n % 8)}` : kind === "button" ? `Note ${112 + n}` : `CC ${48 + n}` });
export const jobOf = (c) => show.learn[c.id] ?? { job: c.kind === "pad" ? "Place on the page" : c.kind === "button" ? "Nothing" : c.n === 8 ? "Grand Master" : "Fader of the page" };
export const learn = (c, part) => change(`${c.name}: ${part.job}`, (d) => { d.learn[c.id] = part; });
export const spotOf = (j) => `${j.page + 1}/${j.cell + 1}`;
const padCell = (c, j) => (j.job === "1 button" ? show.pages[j.page]?.cells[j.cell] : show.pages[s.page].cells[c.n]);
const faderCell = (c) => Array.from({ length: CELLS / 8 }, (_, r) => show.pages[s.page].cells[r * 8 + c.n]).find((x) => x && pressOf(x) === "Fader");
/** What a control does now, in words. */
export function doesNow(c) {
  const j = jobOf(c); if (j.job === "Fader of the page") { const x = faderCell(c); return x ? `Level of ${stackOf(x.stack).name}` : `Nothing: no button with the press Fader in column ${c.n + 1}`; }
  if (!["Place on the page", "1 button"].includes(j.job)) return j.job;
  const x = padCell(c, j), where = j.job === "1 button" ? `place ${spotOf(j)}` : `place ${s.page + 1}/${c.n + 1}`; return x ? `${stackOf(x.stack).name}, ${where}` : `Nothing yet: ${where} is empty`;
}
/** A message of the controller comes in: it shows, and it does its work. */
export function message(c, value) {
  const j = jobOf(c), line = { c, value, does: doesNow(c) };
  set({ control: c.id, log: s.log[0]?.c.id === c.id ? [line, ...s.log.slice(1)] : [line, ...s.log].slice(0, 40) });
  if (c.kind === "fader") { const v = Math.round((value / 127) * 100), x = faderCell(c); if (j.job === "Grand Master") set("master", v); else if (j.job === "Fader of the page" && x) setLevel(x.stack, v); return; }
  if (!value) return; const x = padCell(c, j);
  if (j.job === "Place on the page") pressDown(c.n); else if (j.job === "1 button") { if (x) pressButton(x); } else BUTTON[j.job]?.();
}

// ---- tempo: the beat of a tap or of an input
export const SOURCES = { vdj: ["VirtualDJ", 128], audio: ["Audio input", 124] };
export const clock = { beats: 0 }; let taps = [];
export const setTempo = (source) => change("Tempo source", (d) => { d.tempo = { source, bpm: SOURCES[source]?.[1] ?? d.tempo.bpm }; });
export function tap() {
  if (show.tempo.source !== "Tap") return set({ layout: "I/O", focus: "input", input: show.tempo.source, say: "The tempo comes from this input. Off gives it back to Tap" });
  const now = performance.now(); if (now - (taps.at(-1) ?? 0) > 2000) taps = []; taps = [...taps, now].slice(-8); clock.beats = Math.round(clock.beats); frozen = null;
  if (taps.length > 1) setShow("tempo", "bpm", Math.round((60000 * (taps.length - 1)) / (now - taps[0])));
}

// ---- light: the hand first, then the cue stacks, the newest first
export const running = createRoot(() => createMemo(() => Object.entries(s.play).map(([id, p]) => ({ ...p, x: p && stackOf(Number(id)) })).filter((r) => r.x?.cues[r.cue]).sort((a, b) => b.at - a.at).map((r) => ({ ...r, values: r.x.cues[r.cue].values }))));
export const layers = createRoot(() => createMemo(() => [{ values: s.hand, hand: true }, ...running()]));
/** The value of a letter and the number of its layer: 0 is the hand. In 1 layer the head wins, then the fixture, then its smallest group. */
export function seek(f, head, l) {
  const all = layers(), mine = groupsOf(f.id), heads = f.group ? (head ?? 1.5) / 3 : 0;
  for (let i = 0; i < all.length; i++) {
    const v = unwrap(all[i].values); let got = v[`${f.id}/${head}`]?.[l] ?? (f.group ? v[f.id] && takes(f, v[f.id], l, heads) : v[f.id]?.[l]);
    for (let k = 0; got === undefined && k < mine.length; k++) { const [g, n, of] = mine[k]; if (!v[g]) continue; got = takes(f, v[g], l, of > 1 ? n / (of - 1) : heads); if (got && l[0] === "!") got = { ...got, i: n, of }; }
    if (got !== undefined) return [got, i, all[i].x?.level ?? 100];
  }
}
/** The value for the light. */
export function level(f, head, l) {
  const got = seek(f, head, l); if (!got) return l === "P" || l === "T" ? 50 : undefined;
  return l === "d" ? (got[0] * got[2]) / 100 : got[0];
}
/** The value for the screen: it follows the hand. In Show it is the value of the cue that he changes. */
export function value(f, head, l) {
  const own = holder(); own[f.id]?.[l]; own[`${f.id}/${head}`]?.[l]; for (const [g] of groupsOf(f.id)) own[g]?.[l];
  if (own !== s.hand) return at(own[f.id]?.[l]); return level(f, head, l);
}

// ---- programmer
/** The cues that he changes in Show: the selected ones, else the one that plays, else the first. */
export const cuesNow = () => (s.cueSel.length ? s.cueSel : [plays(stackNow()?.id)?.cue ?? 0]);
/** The values that a control changes: the hand, and in Show the cue. */
export const holder = () => (view() === "Show" ? stackNow()?.cues[cuesNow()[0]]?.values ?? {} : s.hand);
export const targets = () => (s.px.length && s.sel.length === 1 && !s.grp.length ? s.px.map((h) => [fixture(s.sel[0]), h]) : whom().length || view() !== "Show" ? whom().map((f) => [f, null]) : [[thing("all"), null]]);
export const inHand = (f, head, l) => (s.hand[`${f.id}/${head}`]?.[l] ?? s.hand[f.id]?.[l] ?? (f.group && l === "C" ? s.hand[f.id]?.r : undefined)) !== undefined;
/** The fixtures behind a thing: of a group its fixtures, or itself while it stands for them. */
const behind = (f) => (f.group && f.ids.length ? f.ids.map(fixture) : [f]);
/** Gives values to the selection. `make(thing, i, n)` gives { letter: percent }. A colour also takes the dimmer, so each button gives its own light. `more`: values for single fixtures on top. */
export function give(what, make, more = {}) {
  const list = targets(), from = {}, own = holder(), fit = (v) => Math.max(0, Math.min(100, Math.round(v)));
  list.forEach(([f, head], i) => {
    const has = lettersOf(f), part = {}; for (const [l, v] of Object.entries(make(f, i, list.length) ?? {})) if (!LETTERS[l]) part[l] = v; else if (has.includes(l)) part[l] = Array.isArray(v) ? v.map(fit) : fit(v);
    const real = Object.keys(part).filter((l) => l[0] !== "@"); if (!real.length) return;
    const key = head === null ? f.id : `${f.id}/${head}`; from[key] = { ...from[key], ...part };
    if (has.includes("d") && real.some((l) => groupOf(l) === "Colour")) (from[f.id] ??= {}).d ??= copy(own[f.id]?.d ?? (Math.round(value(f, null, "d") ?? 0) || 100));
  });
  if (!Object.keys(from).length) return set("say", list.length ? "The selected fixtures do not have this" : "Select a group or a fixture first");
  const put = (values) => merge(merge(values, from, inside), more, inside);
  if (view() !== "Show") return handle(what, put); const x = stackNow(), cues = [...cuesNow()]; if (!x) return;
  change(`${what} in ${x.name}`, (d) => { const y = d.stacks.find((z) => z.id === x.id); for (const n of cues) put(y.cues[n].values); });
}
/** Can this fixture or group take a value of this attribute? */
export const canGive = (f, kind) => (kind === "Colour" ? hasColour(f) : lettersOf(f).some((l) => groupOf(l) === kind));
export const giveColour = (rgb, mark) => give("Colour", (f) => (canGive(f, "Colour") ? { ...valuesFor(f, rgb), ...(mark ? { "@Colour": mark } : {}) } : null));
export const usePalette = (p) => (p.rgb ? giveColour(p.rgb, p.id) : give(p.kind, (f) => (Object.keys(p.v).some((l) => lettersOf(f).includes(l)) ? { ...(p.each[f.id] ?? p.v), [`@${p.kind}`]: p.id } : null), Object.fromEntries(s.grp.flatMap((g) => thing(g).ids).filter((id) => p.each[id]).map((id) => [id, { ...p.each[id], [`@${p.kind}`]: p.id }]))));
/** "50" for all, "0 to 100" or "0 > 100" as a spread over the selection. A group keeps the spread, also for the fixtures that come later. */
export function type(text) {
  const n = text.match(/-?\d+/g)?.map(Number); if (!n?.length) return set("say", "Type a number, or 2 as 0 to 100");
  give(LETTERS[s.last][0], (f, i, all) => ({ [s.last]: n.length > 1 && f.group ? n.slice(0, 2) : n.length > 1 && all > 1 ? n[0] + ((n[1] - n[0]) * i) / (all - 1) : n[0] }));
}
export const fxOf = (g) => { for (const [f, h] of targets()) { const fx = s.hand[`${f.id}/${h}`]?.[`!${g}`] ?? s.hand[f.id]?.[`!${g}`]; if (fx) return fx; } };
/** Puts an FX on the selection, changes it, or with `null` takes it out of the hand. */
export function giveFx(g, part) {
  if (!part) return handle("FX off", (hand) => { for (const [f, h] of targets()) for (const k of [f.id, `${f.id}/${h}`]) if (hand[k]) { delete hand[k][`!${g}`]; if (!Object.keys(hand[k]).length) delete hand[k]; } });
  give("FX", (f, i, of) => {
    if (!canFx(f, g)) return null; const fx = { beats: 4, size: 100, spread: 100, ...fxOf(g), ...part, i: f.group ? 0 : i, of: f.group ? 1 : of, one: s.px.length > 0 };
    // On a dark lamp the FX also opens the light.
    const dark = g !== "Position" && behind(f).every((b) => Math.max(...colourOf(b, (l) => level(b, 0, l))) < 0.02), white = dark && g === "Intensity" && mixes(f);
    return { [`!${g}`]: fx, ...(dark && lettersOf(f).includes("d") ? { d: 100 } : {}), ...(white ? valuesFor(f, [1, 1, 1]) : {}) };
  });
}
export const release = (ids) => { handle("Release", (hand) => { for (const k of Object.keys(hand)) if (!ids || ids.includes(ownerOf(k))) delete hand[k]; }); if (!Object.keys(s.hand).length) set("edit", null); };
/** The groups and the fixtures that have values here. */
export const holdersOf = (values) => [...new Set(Object.keys(values).filter((k) => Object.keys(values[k] ?? {}).length).map(ownerOf))].map(thing).filter(Boolean);
export const holding = createRoot(() => createMemo(() => holdersOf(s.hand)));
/** What values do, in 1 to 3 words: the palettes and the FX by their names. */
export function wordsOf(values) {
  const parts = Object.values(values), has = (g) => parts.some((p) => Object.keys(p).some((l) => LETTERS[l] && groupOf(l) === g)), names = (g) => [...new Set(parts.map((p) => p[`@${g}`]).filter(Boolean))].map((id) => show.palettes.find((p) => p.id === id)?.name).filter(Boolean);
  const out = [], look = stripes(values, thing);
  if (has("Colour") && (names("Colour").length || !parts.some((p) => p["!Colour"]))) out.push(names("Colour").length > 2 ? "Colours" : names("Colour").join(" ") || (look.length > 1 ? "Picture" : look.length ? colourName(look[0]) : "Dark"));
  out.push(...new Set(parts.flatMap((p) => Object.keys(p).filter((l) => l[0] === "!").map((l) => p[l].shape))));
  for (const g of ["Position", "Beam", "Other"]) if (has(g)) out.push(names(g)[0] ?? g);
  return out.length ? out.slice(0, 3).join(" ") : parts.some((p) => p.s > 0) ? "Strobe" : "Dimmer";
}
const handName = () => {
  const all = holding(), list = all.filter((f) => f.group || !all.some((g) => g.group && g.ids.includes(f.id))); if (!list.length) return ""; const g = list.length === 1 && list[0].group ? list[0] : groups().find((x) => x.ids.length === list.length && list.every((f) => x.ids.includes(f.id))), one = new Set(list.map(baseOf)).size === 1;
  return [wordsOf(s.hand), g?.id === "all" ? "" : g?.name ?? (one ? nameOf(list) : "")].filter(Boolean).join(" ");
};
/** The name that Record offers: a new one on the page. */
export const nameOfHand = () => { const name = handName(); let n = 1, full = name; while (show.stacks.some((x) => x.name === full)) full = `${name} ${++n}`; return full; };
const dark = (values) => !Object.keys(values).some((k) => { const [id, h] = k.split("/"), f = thing(ownerOf(id)); return f && Math.max(...colourOf(f, (l) => values[k][l] ?? values[id]?.[l], values[k]["!Colour"] && [1, 1, 1])) > 0.02; });
/** The cue that Replace changes: the one that plays, or the last one. */
export const goalCue = (x) => running().find((r) => r.x.id === x.id)?.cue ?? x.cues.length - 1;
/** Record. An empty cell gets a new cue stack. On a used cell, "add" adds a cue that starts as the cue before it, so the light stays as it is, and "replace" makes 1 cue new. */
export function recordTo(cell) {
  const how = s.record, values = copy(unwrap(s.hand)), name = s.name?.trim() || nameOfHand(), cue = name === nameOfHand() ? handName() : name, old = stackOf(show.pages[s.page].cells[cell]?.stack); let id = old?.id, at = 0;
  batch(() => {
    change(old ? `${how === "replace" ? "Replace a cue" : "Add a cue"} in ${old.name}` : `Record ${name}`, (d) => {
      if (!old) { id = d.next++; d.stacks.push({ id, name, level: 100, unit: "Seconds", cues: [{ name: cue, fade: 0, time: 0, values }] }); d.pages[s.page].cells[cell] = { stack: id }; return; }
      const x = d.stacks.find((y) => y.id === id); at = goalCue(old);
      if (how === "replace") { Object.assign(x.cues[at], { name: cue, values }); if (x.cues.length === 1) x.name = name; }
      else { x.cues.push({ name: cue, fade: 1, time: 0, values: merge(copy(x.cues[at].values), values, inside) }); at = x.cues.length - 1; }
    });
    fillHand({}); set({ record: null, name: null, cell, cueSel: [], edit: null }); go(id, at, { fade: 0 }); settle();
    set("say", dark(stackOf(id).cues[at].values) ? `${cue} gives no light of its own. It works over other buttons` : old ? `Cue ${at + 1} of ${stackOf(id).name}` : `${name} is on ${show.pages[s.page].name}`);
  });
}
/** Where Update puts the hand: the cue that he edits, else for each value the newest cue that has it. What no cue has stays in the hand. */
export const updateGoal = createRoot(() => createMemo(() => {
  if (s.edit && stackOf(s.edit.stack)) return { list: [{ id: s.edit.stack, cue: s.edit.cue, values: s.hand }], rest: {} };
  const by = new Map(), rest = {};
  for (const [k, own] of Object.entries(s.hand)) { const [id] = k.split("/"), marks = Object.entries(own).filter(([l]) => l[0] === "@");
    for (const [l, v] of Object.entries(own)) { if (l[0] === "@") continue; const f = thing(ownerOf(k)), r = running().find((y) => (y.values[k] ?? y.values[id])?.[l] !== undefined || groupsOf(f?.id).some(([g]) => y.values[g] && takes(f, y.values[g], l) !== undefined)), to = r ? (by.get(r.x.id) ?? by.set(r.x.id, { id: r.x.id, cue: r.cue, values: {} }).get(r.x.id)).values : rest; Object.assign((to[k] ??= {}), { [l]: v }, Object.fromEntries(marks.filter(([m]) => m.slice(1) === groupOf(l)))); } }
  return { list: [...by.values()], rest };
}));
export const updateName = () => { const { list } = updateGoal(); return list.length === 1 ? `${stackOf(list[0].id).name}, cue ${list[0].cue + 1}` : list.length ? `${list.length} buttons` : ""; };
export function update() {
  const name = updateName(), { list, rest } = copy(updateGoal()), whole = !!s.edit; if (!list.length) return;
  batch(() => {
    change(`Update ${name}`, (d) => { for (const g of list) { const c = d.stacks.find((x) => x.id === g.id).cues[g.cue]; if (whole) c.values = g.values; else merge(c.values, g.values, inside); } });
    fillHand(rest); set({ edit: null, say: Object.keys(rest).length ? `${name} has the new values. ${wordsOf(rest)} stays in the hand: no cue has it` : `${name} has the new values` });
  });
}
/** Selects groups and fixtures that are in a list together. */
export const takeAll = (list) => { const grp = list.filter((f) => f.group); select([...new Set([...grp.flatMap((g) => g.ids), ...list.filter((f) => !f.group).map((f) => f.id)])], null, grp.map((g) => g.id)); };
/** Takes a cue in the hand. Its cue stack holds, and Update puts the hand back in this cue. */
export function editCue() {
  const x = stackNow(), cue = s.cueSel[0] ?? running().find((r) => r.x.id === x.id)?.cue ?? 0;
  batch(() => { remember(`Edit ${x.name}, cue ${cue + 1}`); const values = copy(unwrap(x.cues[cue].values)); takeAll(holdersOf(values)); fillHand(values); set({ edit: { stack: x.id, cue }, layout: "Programmer" }); });
}
const cuesWith = (id) => show.stacks.flatMap((x) => x.cues).filter((c) => Object.values(c.values).some((p) => Object.entries(p).some(([l, v]) => l[0] === "@" && v === id))).length;
export const paletteUse = (p) => { const n = cuesWith(p.id); return n ? `in ${n} ${n > 1 ? "cues" : "cue"}` : "in no cue"; };
/** Store in a new palette, or in `old`: then each cue that has it follows. */
export function storePalette(kind, old) {
  const [f, h] = targets().find(([x]) => canGive(x, kind)) ?? []; if (!f) return;
  let part; if (kind === "Colour") { const c = colourOf(f, (l) => (l === "d" ? 100 : value(f, h ?? 0, l))), top = Math.max(...c, 0.01); part = { rgb: c.map((x) => Math.min(1, x / top)) }; }
  // A position is not the same for each fixture, so the palette keeps the values of each one. A fixture that it does not know takes those of the first. What the group gives is not kept a second time.
  else { const of = ([x, y]) => Object.fromEntries(lettersOf(x).filter((l) => groupOf(l) === kind && value(x, y, l) !== undefined).map((l) => [l, Array.isArray(s.hand[x.id]?.[l]) ? copy(s.hand[x.id][l]) : Math.round(value(x, y, l))])); const v = of([f, h]), n = f.group ? f.ids.length - 1 : 0, own = (x) => { const mine = of([x, h]); return f.group && f.ids.includes(x.id) && Object.entries(mine).every(([l, y]) => Math.round(takes(x, v, l, n ? f.ids.indexOf(x.id) / n : 0.5)) === y) ? [] : [[x.id, mine]]; }; part = { v, each: Object.fromEntries(selected().flatMap(own)) }; }
  const n = show.palettes.filter((p) => p.kind === kind).length + 1, name = old?.name ?? (kind === "Colour" ? colourName(part.rgb) : `${kind} ${n}`), id = old?.id ?? `p${show.next}`;
  change(old ? `Replace ${name}` : `Store ${name}`, (d) => {
    if (!old) { d.next++; d.palettes.push({ id, kind, name, ...part }); return; }
    Object.assign(d.palettes.find((p) => p.id === id), part);
    for (const x of d.stacks) for (const c of x.cues) for (const [k, p] of Object.entries(c.values)) if (p[`@${kind}`] === id) { const g = thing(ownerOf(k)); if (g) for (const [l, v] of Object.entries(part.rgb ? valuesFor(g, part.rgb) : part.each[g.id] ?? part.v)) if (lettersOf(g).includes(l)) p[l] = copy(v); }
  });
  set({ store: null, say: old ? `${name} is new, ${paletteUse(old)}` : `${name} is stored. A right press changes its name` });
}
export const renamePalette = (id, name) => change("Rename a palette", (d) => { d.palettes.find((p) => p.id === id).name = name; });
/** A new group, or the selected fixtures go in `old`. A group with no fixture is an idea: it takes light, and gives it to the fixtures that come. */
export function storeGroup(old) {
  const ids = [...s.sel]; let id = old;
  change(old ? `Put ${nameOf(selected())} in ${thing(old).name}` : "New group", (d) => { if (old) { const g = d.groups.find((x) => x.id === old); g.ids = [...new Set([...g.ids, ...ids])]; delete g.made; } else { id = `g${d.next++}`; d.groups.push({ id, name: `Group ${d.groups.length + 1}`, ids }); } });
  pickGroup(id); if (!old) set("naming", id);
}
/** Puts the selected fixtures in a group or takes them out. */
export const toggleGroup = (id) => { const ids = [...s.sel], out = ids.every((x) => thing(id).ids.includes(x)); change(`${out ? "Take" : "Put"} ${nameOf(selected())} ${out ? "out of" : "in"} ${thing(id).name}`, (d) => { const g = d.groups.find((x) => x.id === id); g.ids = out ? g.ids.filter((x) => !ids.includes(x)) : [...new Set([...g.ids, ...ids])]; delete g.made; }); };
/** Removes a group. Its light in the cues stays on its fixtures. */
export function removeGroup(id) {
  const g = thing(id), lamps = g.ids.map(fixture), to = (values) => { const part = values[id]; if (!part) return; delete values[id]; lamps.forEach((f, i) => { const t = lamps.length > 1 ? i / (lamps.length - 1) : 0.5; values[f.id] = { ...Object.fromEntries(reach(f, part).map((l) => [l, l[0] === "!" ? { ...part[l], i, of: lamps.length } : Math.round(takes(f, part, l, t))])), ...values[f.id] }; }); };
  change(`Remove ${g.name}`, (d) => { d.groups = d.groups.filter((x) => x.id !== id); for (const x of d.stacks) for (const c of x.cues) to(c.values); }); set(produce((d) => { to(d.hand); })); select([...g.ids]);
}
export const askGroup = (id) => { const n = inButtons([id]); return n && !thing(id).ids.length ? `Its light in ${n} ${n > 1 ? "buttons" : "button"} goes. Press again` : ""; };
export const renameGroup = (id, name) => change("Rename a group", (d) => { d.groups.find((g) => g.id === id).name = name; });

// ---- playing
let fade = 0, until = 0; export const easing = () => (performance.now() < until ? fade : 0);
const setEase = (seconds) => { fade = seconds; until = performance.now() + seconds * 1000; };
export const seconds = (x, t) => (x.unit === "Beats" ? (t * 60) / show.tempo.bpm : t);
/** What a press on a button does. With no choice of his: Go for a cue stack that waits for Go, else Hybrid. */
export const PRESS = ["Hybrid", "Toggle", "Flash", "Go", "Fader"];
export const pressOf = (c) => c.press ?? (stackOf(c.stack)?.cues.length > 1 && stackOf(c.stack).cues.some((q) => !q.time) ? "Go" : "Hybrid");
const solid = (r) => { const c = cellOf(r.x.id); return !r.held && c && pressOf(c) !== "Fader"; };
/** How much newer buttons cover each cue stack that plays: "", "part" or "all". */
export const cover = createRoot(() => createMemo(() => new Map(running().map((r, i, all) => [r.x.id, covered(unwrap(r.values), all.slice(0, i).filter((q) => !q.held).map((q) => unwrap(q.values)), [...show.fixtures, ...tree().stands], groupsOf)]))));
/** A button with no light left on the stage stops. A held button and a fader cover the others only while they are up. */
function clear() {
  running().forEach((r, i, all) => { if (solid(r) && covered(unwrap(r.values), all.slice(0, i).filter(solid).map((q) => unwrap(q.values)), bodies(), groupsOf) === "all") set("play", r.x.id, undefined); });
}
export function go(id, cue, { fade: f, held = false } = {}) { const x = stackOf(id); if (!x) return; const at = ((cue % x.cues.length) + x.cues.length) % x.cues.length; setEase(f ?? seconds(x, x.cues[at].fade)); batch(() => { set("play", id, { cue: at, at: order++, since: performance.now(), held }); }); if (!held) clear(); }
/** Goes on by itself, and keeps its place under the newer buttons. */
export function goOn(r) { const cue = (r.cue + 1) % r.x.cues.length; setEase(seconds(r.x, r.x.cues[cue].fade)); set("play", r.x.id, (p) => ({ ...p, cue, since: performance.now() })); }
export const stop = (id) => { order++; setEase(0.4); set("play", id, undefined); };
export const stopAll = () => { order++; setEase(0.4); set("play", reconcile({})); };
export const plays = (id) => running().find((r) => r.x.id === id);
export const choose = (cell, page = s.page) => set({ page, cell, cueSel: [], say: "" });
let press = null;
/** The hand goes down on a button of the page. */
export function pressDown(cell) {
  if (s.record) return recordTo(cell);
  if (s.lift !== null) return moveCell(cell);
  choose(cell); if (chosen()) pressButton(chosen());
}
export function pressButton(c) {
  const how = pressOf(c), r = plays(c.stack);
  if (how === "Fader") return; if (how === "Go") return go(c.stack, r ? r.cue + 1 : 0);
  // All of its light is on the stage: the press stops it. Else it comes to the front.
  if (how !== "Flash" && r && !cover().get(c.stack)) return stop(c.stack);
  press = { id: c.stack, how, at: performance.now() }; go(c.stack, r?.cue ?? 0, { held: true });
}
/** And up again: Flash stops, and Hybrid stops after a long press. */
export function pressUp() {
  const p = press; press = null; if (!p || !s.play[p.id]) return;
  if (p.how === "Flash" || (p.how === "Hybrid" && performance.now() - p.at >= 350)) return stop(p.id);
  set("play", p.id, "held", false); clear();
}
export function moveCell(to) { const from = s.lift; set("lift", null); if (from === to) return; change("Move a button", (d) => { const c = d.pages[s.page].cells, a = c[from], b = c[to]; c[to] = a; if (b) c[from] = b; else delete c[from]; }); choose(to); }
export const setLevel = (id, v) => { frozen = null; setShow("stacks", (x) => x.id === id, "level", v); if (v && !s.play[id]) go(id, 0); if (!v && s.play[id]) stop(id); };
export const editCell = (part) => change("Change the button", (d) => Object.assign(d.pages[s.page].cells[s.cell], part));
export const editStack = (part) => { const id = stackNow().id; change("Change the cue stack", (d) => Object.assign(d.stacks.find((x) => x.id === id), part)); };
export const clearCell = () => { const x = stackNow(); change(`Remove ${x.name}`, (d) => { delete d.pages[s.page].cells[s.cell]; d.stacks = d.stacks.filter((y) => y.id !== x.id); }); };
/** Changes cue `i`, and with it the other selected cues when it is one of them. */
export const editCues = (i, part) => { const id = stackNow().id, at = s.cueSel.includes(i) ? [...s.cueSel] : [i]; change("Change cues", (d) => { const x = d.stacks.find((y) => y.id === id); for (const n of at) Object.assign(x.cues[n], part); }); };
/** Puts the cues in a new order, and the cue that plays goes on: `list` has the old numbers. */
function sortCues(what, list) { const id = stackNow().id, r = plays(id); change(what, (d) => { const x = d.stacks.find((y) => y.id === id); x.cues = list.map((i) => x.cues[i]); }); if (r) set("play", id, "cue", list.indexOf(r.cue)); }
export const dropCues = () => { const at = s.cueSel, list = stackNow().cues.map((_, i) => i).filter((i) => !at.includes(i)); sortCues(at.length > 1 ? "Remove cues" : "Remove a cue", list); set("cueSel", []); };
export const moveCue = (by) => { const i = s.cueSel[0], list = stackNow().cues.map((_, n) => n); if (i + by < 0 || i + by >= list.length) return; list.splice(i + by, 0, ...list.splice(i, 1)); sortCues("Move a cue", list); set("cueSel", [i + by]); };
/** A new cue at its place, with its name open. In an empty cell it is the first cue of a new cue stack. It starts as the cue before it. */
export function newCue() {
  const old = stackNow(), cells = show.pages[s.page].cells, cell = s.cell ?? Array.from({ length: CELLS }, (_, i) => i).find((i) => !cells[i]); if (cell === undefined) return set("say", "The page is full"); const after = old && (s.cueSel.length ? Math.max(...s.cueSel) : old.cues.length - 1), r = old && plays(old.id); let id = old?.id;
  batch(() => {
    change(old ? "Add a cue" : "New cue stack", (d) => { if (!old) { id = d.next++; d.stacks.push({ id, name: `Cue stack ${d.stacks.length + 1}`, level: 100, unit: "Seconds", cues: [{ name: "Cue 1", fade: 0, time: 0, values: {} }] }); d.pages[s.page].cells[cell] = { stack: id }; } else { const x = d.stacks.find((y) => y.id === id); x.cues.splice(after + 1, 0, { name: `Cue ${x.cues.length + 1}`, fade: 1, time: 0, values: copy(x.cues[after].values) }); } });
    if (r?.cue > after) set("play", id, "cue", r.cue + 1);
    choose(cell); set({ cueSel: [old ? after + 1 : 0], naming: old ? `cue ${after + 1}` : "stack" });
  });
}
/** Takes the light of 1 group or fixture out of the cues that he changes. */
export const dropLight = (ids) => { const x = stackNow().id, cues = [...cuesNow()]; change("Take light out of a cue", (d) => { const y = d.stacks.find((z) => z.id === x); for (const n of cues) for (const k of Object.keys(y.cues[n].values)) if (ids.includes(ownerOf(k))) delete y.cues[n].values[k]; }); };
export const addPage = () => { change("Add page", (d) => { d.pages.push({ name: `Page ${d.pages.length + 1}`, cells: {} }); }); choose(null, show.pages.length - 1); };
export const renamePage = (i, name) => change("Rename a page", (d) => { d.pages[i].name = name; });
export const CELLS = 64;
/** 1 command fills the page: colours, movement and FX for All, a flash, and 1 button for each lamp that has no colour. All also takes the fixtures that come later, so it works with an empty rig. */
export function fillPage(what = "Fill the page") {
  const all = thing("all"), lamps = show.fixtures, can = (l) => all.shows.includes(l), rest = lamps.filter((f) => !hasColour(f) && lettersOf(f).some((l) => "dsuo".includes(l)));
  const fx = (shape, beats) => ({ shape, beats, size: 100, spread: 100, i: 0, of: 1, one: false }), colour = (p) => ({ all: { ...valuesFor(all, p.rgb), d: 100, "@Colour": p.id } });
  const flash = (f) => kindOf(f) === "Strobe" && !/uv/i.test(f.type), free = CELLS - Object.keys(show.pages[s.page].cells).length;
  change(what, (d) => {
    const page = d.pages[s.page], list = [], add = (name, cues, press) => list.push([name, cues, press]), one = (name, values, fade = 0) => [{ name, fade, time: 0, values }], pals = show.palettes.filter((p) => p.rgb);
    if (can("r") || can("C")) {
      for (const p of pals.slice(0, 8)) add(p.name, one(p.name, colour(p), 0.5)); add("Colour run", pals.slice(0, 4).map((p) => ({ name: p.name, fade: 0.5, time: 2, values: colour(p) })));
      if (can("r")) add("Rainbow", one("Rainbow", { all: { d: 100, "!Colour": fx("Rainbow", 8) } })); for (const shape of ["Wave", "Chase", "Sparkle"]) add(shape, one(shape, { all: { "!Intensity": fx(shape, 4) } }));
    }
    if (can("P")) for (const shape of ["Circle", "Line"]) add(shape, one(shape, { all: { P: 50, T: 60, "!Position": fx(shape, 8) } }));
    if (!lamps.length) add("Strobe", one("Strobe", { all: { ...valuesFor(all, [1, 1, 1]), d: 100, s: 80 } }), "Flash");
    const kinds = new Map(); for (const f of rest) kinds.set(baseOf(f), [...(kinds.get(baseOf(f)) ?? []), f]);
    for (const [name, those] of kinds) add(name, one(name, Object.fromEntries(those.map((f) => [f.id, Object.fromEntries(lettersOf(f).filter((l) => "dsuo".includes(l)).map((l) => [l, l === "s" ? (lettersOf(f).includes("d") ? (flash(f) ? 80 : 0) : 100) : 100]))]))), those.some(flash) ? "Flash" : undefined);
    let at = 0; for (const [name, cues, press] of list.slice(0, free)) { while (page.cells[at]) at++; const id = d.next++; d.stacks.push({ id, name, level: 100, unit: name === "Colour run" ? "Beats" : "Seconds", cues }); page.cells[at] = { stack: id, ...(press ? { press } : {}) }; }
  });
}

// ---- the example: the garage of round 3
function garage(what) {
  const find = (maker, name) => TYPES.find((t) => t.maker === maker && t.name.includes(name));
  const rig = [["Varytec", "Hero Spot Wash 140", "Mover"], ["Stairville", "Beam Ball 100", "Ball"], ["Cameo", "Thunderwash 600 UV", "UV wash"], ["Eurolite", "LED IP PIX Strobe Frost", "Strobe"], ["Stairville", "Hz-200", "Haze"]].map(([m, n, name]) => { const t = find(m, n); return { name, type: t.key, mode: t.modes.at(-1).name }; });
  const placed = pack(rig, [], 0), wall = pack([{ name: "LED Matrix", panel: newPanel() }], placed, 512);
  change(what, (d) => { d.name = "Garage"; for (const f of [...placed, ...wall]) { const id = d.next++; d.fixtures.push({ ...f, id, no: id }); } d.outputs[0].unis = [1]; d.outputs.push({ id: "net", kind: "DDP", name: "LED controller", address: "192.168.1.50", unis: [2, 3, 4] }); });
  fillPage(what);
}
export { modeOf, headsOf };
