// What the widgets of the stage share: the view, what he drags, and each change of a place or of the aim. The rules are in room.js.
import { createMemo, createRoot, createSignal } from "solid-js";
import { produce } from "solid-js/store";
import { boardOf, headsOf, kindOf, lettersOf, nameOf, repaint } from "./model.js";
import { arrange, beside, covering, dot, faceFor, frameOf, inRoom, line, overlaps, minus, onOf, panelSize, pivot, plus, pointOf, spotOf, stick, wayTo, between, nameOfSurface } from "./room.js";
import { heldOver } from "./things.js";
import { bodies, change, give, s, set, show, storePalette, thing, whom } from "./store.js";

export const room = () => show.room;
export const [view, setView] = createSignal("Front");
/** What a press in the room does with the selected heads: all look at 1 point, or they look at a line. */
export const [how, setHow] = createSignal("Point");
/** How high over the floor the heads look when he presses the floor, in m: 0, or the face of a person. */
export const [high, setHigh] = createSignal(0), FACE = 1.6;
/** Where the heads look since the last press: 1 or 2 points in the room, with the time of the press. */
export const [aimed, setAimed] = createSignal(null);

// ---- reading
/** The place in the show of each thing that stands on the stage. */
const spots = createRoot(() => createMemo(() => new Map([...show.fixtures, ...show.groups.filter((g) => !g.ids.length)].filter((x) => x.spot).map((x) => [x.id, [...x.spot]]))));
const sizeOf = (f) => (f.panel || f.wall ? panelSize(room(), boardOf(f), (f.group ? show.groups.find((g) => g.id === f.id) : f)?.wide) : [0.3, 0.3]);
const isFlat = (f) => !!f.panel || !!f.wall, flats = (ids) => ids.length > 0 && ids.every((id) => isFlat(thing(id)));
const TRUSS = ["Moving head", "Effect", "Laser", "Strobe"];
const whereOf = (f) => (f.panel || f.wall ? (boardOf(f)[0] / boardOf(f)[1] > 12 ? "front" : "wall") : kindOf(f) === "Haze" ? "haze" : TRUSS.includes(kindOf(f)) || (f.group && f.stand?.kind !== "Wash") ? "truss" : "floor");
const parts = (list) => list.map((f) => ({ id: f.id, where: whereOf(f), size: sizeOf(f) }));
/** Each thing in the room: { f, at, on, size }. All with no fixture has no place in the show: it stands on the truss, so he can prepare positions at home. */
export const placed = createRoot(() => createMemo(() => { const r = room(); return bodies().flatMap((f) => { const spot = spots().get(f.id), at = spot ? pointOf(r, spot) : f.id === "all" ? arrange(r, parts([f]), []).get("all") : null; return at ? [{ f, at, on: onOf(r, at), size: sizeOf(f), face: f.face }] : []; }); }));
export const placeOf = (id) => placed().find((x) => x.f.id === id);
/** The fixtures, and the groups with no fixture, that have no place yet. */
export const waiting = createRoot(() => createMemo(() => bodies().filter((f) => f.id !== "all" && !placeOf(f.id))));
export const moves = (f) => lettersOf(f).includes("P") && lettersOf(f).includes("T");
/** The things that he works on: each fixture, and each group with no fixture. */
export const chosenThings = () => [...new Set(whom().flatMap((f) => (f.id === "all" ? bodies().filter((x) => kindOf(x) !== "Haze").map((x) => x.id) : f.group && f.ids.length ? f.ids : [f.id])))].map(thing).filter(Boolean);
/** The points where the heads of a thing turn. A group with no fixture has some, side by side. */
export const pivots = ({ f, at, on }) => { const n = f.group && !f.wall ? headsOf(f) : 1; return Array.from({ length: n }, (_, i) => pivot(on, plus(at, frameOf(on).across, (i - (n - 1) / 2) * 0.55))); };

// ---- places
const taken = (ids) => placed().filter((x) => !ids.includes(x.f.id) && !x.f.panel && x.f.id !== "all").map((x) => x.at);
const store = (what, points) => { change(what, (d) => { const r = d.room; for (const x of [...d.fixtures, ...d.groups]) if (points.has(x.id)) { const p = points.get(x.id), f = thing(x.id); x.spot = spotOf(r, f.panel || f.wall ? inRoom(r, onOf(r, p), p, sizeOf(f)[0]) : p); } }); lookAgain(what); };
/** A palette that he stored after Point keeps the point in the room. When the room or a fixture moves, its heads get the pan and tilt for this point again, also in the cues. It is a part of the same step of Undo. */
function lookAgain(what) {
  const list = show.palettes.filter((q) => q.kind === "Position" && q.look); if (!list.length) return;
  const next = list.map((q) => { const all = placed().filter((x) => q.each[x.f.id] && moves(x.f)), way = ways(all.map((x) => ({ x, from: pivots(x)[0], key: x.f.id })), ...q.look).more; return [q.id, { ...q.each, ...Object.fromEntries(Object.entries(way).map(([id, v]) => [id, { ...q.each[id], ...v }])) }]; }).filter(([id, each]) => JSON.stringify(each) !== JSON.stringify(show.palettes.find((q) => q.id === id).each));
  if (next.length) change(what, (d) => { for (const [id, each] of next) { const q = d.palettes.find((y) => y.id === id); q.each = each; for (const x of d.stacks) for (const c of x.cues) repaint(c.values, { ...q, each }, thing); } });
  if (next.length) set(produce((d) => { for (const [id, each] of next) repaint(d.hand, { ...show.palettes.find((q) => q.id === id), each }, thing); }));
}
/** The point that a position palette keeps, or null when the heads do not look at 1 point now. */
export const storeAim = () => { const a = aimed(); storePalette("Position", undefined, a && a.of === JSON.stringify(heads().map((f) => [f.id, ...["P", "T"].map((l) => s.hand[f.id]?.[l])])) ? JSON.parse(JSON.stringify(a.points)) : null); };
const names = (ids) => nameOf(ids.map(thing));
/** Where these things go when he lets go over `target`: in their old order when they come from 1 carrier, else side by side. */
export function landing(ids, target) {
  const old = ids.map(placeOf), same = old.every(Boolean) && old.every((x) => x.on.split(" ")[0] === old[0].on.split(" ")[0]), like = same && frameOf(old[0].on).across.join() === frameOf(target.on).across.join(), first = old[0];
  // Panels stand beside each other, each with its own width.
  if (ids.length > 1 && flats(ids) && !(like && !covering(old[0].on, old.map((x) => [x.at, x.size])))) { const at = beside(room(), target.on, ids.map((id) => sizeOf(thing(id))), target.point); return new Map(ids.map((id, i) => [id, at[i]])); }
  const list = line(room(), target.on, target.point, ids.length, ids.length === 1 && thing(ids[0]).panel ? [] : taken(ids), like ? old.map((x) => minus(x.at, first.at)) : undefined); return new Map(ids.map((id, i) => [id, list[i]]));
}
/** Gives a place to these, or to all that have none. */
export function placeAll(list = waiting()) { if (!list.length) return; const ids = list.map((f) => f.id); store(`Place ${names(ids)}`, arrange(room(), parts(list), taken(ids))); }
export const clearPlace = () => { const ids = chosenThings().map((f) => f.id); change(`Remove ${names(ids)} from the stage`, (d) => { for (const x of [...d.fixtures, ...d.groups]) if (ids.includes(x.id)) delete x.spot; }); };
/** Another carrier: they go there side by side, in their order. */
export const moveTo = (ids, on) => { if (ids.every((id) => placeOf(id)?.on === on)) return; const at = ids.map(placeOf).filter(Boolean).map((x) => x.at), middle = at.length ? at.reduce((a, b) => plus(a, b)).map((x) => x / at.length) : [0, 0, 0], y = on.startsWith("truss") || on === "floor" ? 0 : middle[1] > 0.3 ? middle[1] : room().height * 0.6; const point = stick(room(), on, [middle[0], y, middle[2]]); store(`Place ${names(ids)}`, flats(ids) ? landing(ids, { on, point }) : new Map(line(room(), on, point, ids.length, taken(ids)).map((p, i) => [ids[i], p]))); };
/** 1 number of the place in m, for all of them: 0 across, 1 up, 2 deep, as the room has it. */
export const setPoint = (ids, i, v) => store("Change the place", new Map(ids.map(placeOf).filter(Boolean).map((x) => { const p = [...x.at]; p[i] = v; return [x.f.id, p]; })));
/** The things of the same sort that are where these are: panels with panels, and lamps with lamps. */
export const mates = (ids) => { const on = placeOf(ids[0])?.on, flat = flats(ids); return placed().filter((x) => x.on === on && x.f.id !== "all" && isFlat(x.f) === flat); };
/** The same distance between them, from the first to the last. `full`: all that are there, over the full length. */
export function spaceEvenly(ids, full) {
  const r = room(), flat = flats(ids), list = full ? mates(ids) : ids.map(placeOf).filter((x) => x && isFlat(x.f) === flat); if (list.length < 2) return set("say", "Select 2 or more fixtures of the same sort");
  const on = list[0].on, { across } = frameOf(on), wide = (x) => (flat ? x.size[0] : 0), way = (x) => dot(x.at, across), by = [...list].sort((a, b) => way(a) - way(b)), long = (across[0] ? r.width : r.depth) * (flat ? 0.96 : 0.84), a = full ? -long / 2 : way(by[0]) - wide(by[0]) / 2, b = full ? long / 2 : way(by.at(-1)) + wide(by.at(-1)) / 2;
  const at = flat ? beside(r, on, by.map((x) => x.size), plus(by[0].at, across, (a + b) / 2 - way(by[0])), b - a) : by.map((x, i) => plus(x.at, across, a + ((b - a) * i) / (by.length - 1) - way(x)));
  if (by.every((x, i) => Math.hypot(...minus(at[i], x.at)) < 0.01)) return set("say", "They already have the same distance"); store("Space evenly", new Map(by.map((x, i) => [x.f.id, at[i]])));
}
export const setFace = (ids, part) => change("Change the direction", (d) => { for (const f of d.fixtures) if (ids.includes(f.id)) { f.face = [...(f.face ?? faceFor(placeOf(f.id)?.on ?? "floor"))]; f.face[part[0]] = part[1]; } });
export const setPanel = (ids, i, v) => { const old = new Map(ids.map((id) => [id, [...sizeOf(thing(id))]])); change("Change the size", (d) => { for (const x of [...d.fixtures, ...d.groups]) if (old.has(x.id)) { x.wide = old.get(x.id); x.wide[i] = v; } }); };
/** The room. What hangs on a truss goes with it. */
export function changeRoom(part) { const on = placed().filter((x) => x.f.id !== "all").map((x) => [x.f.id, x.on, x.at]); change("Change the room", (d) => { const r = { ...JSON.parse(JSON.stringify(d.room)), ...part }; for (const t of r.trusses) { t.y = Math.min(t.y, r.height); t.z = Math.max(-r.depth / 2, Math.min(r.depth / 2, t.z)); } d.room = r; for (const x of [...d.fixtures, ...d.groups]) { const old = on.find(([id]) => id === x.id); if (old) x.spot = spotOf(r, old[1] === "floor" ? [side(old[2][0], r.width), old[2][1], side(old[2][2], r.depth)] : stick(r, old[1], old[2])); } }); lookAgain("Change the room"); }
const side = (x, long) => Math.max(-long / 2, Math.min(long / 2, x));
export const addTruss = () => { const r = room(), last = r.trusses.at(-1); changeRoom({ trusses: [...r.trusses, { y: last?.y ?? r.height * 0.85, z: last ? Math.min(r.depth / 2 - 0.3, last.z + 1.5) : 0 }] }); };
export function removeTruss(i) {
  const r = room(), old = new Map(placed().map((x) => [x.f.id, x])), next = { ...JSON.parse(JSON.stringify(r)) }; next.trusses.splice(i, 1);
  change(`Remove truss ${i + 1}`, (d) => { d.room = next; for (const x of [...d.fixtures, ...d.groups]) { const p = old.get(x.id); if (p?.on === `truss ${i}`) delete x.spot; else if (p) x.spot = spotOf(next, p.at); } });
}

// ---- the aim: pan and tilt that he does not type
export const heads = () => chosenThings().filter((f) => moves(f) && placeOf(f.id));
/** Pan and tilt for heads that look at `a`, or at places between `a` and `b`: { more: values for each key, far: how many cannot reach it }. */
function ways(all, a, b) {
  const way = b && minus(b, a), flat = way && (Math.abs(way[0]) >= Math.abs(way[2]) || Math.abs(way[1]) > Math.abs(way[2])), order = way ? [...all].sort((p, q) => (flat ? p.from[0] - q.from[0] : p.from[2] - q.from[2]) || p.from[0] - q.from[0]) : all, flip = way && (flat ? way[0] : way[2]) < 0;
  const more = {}; let far = 0; order.forEach(({ x, from, key }, i) => { const t = order.length > 1 ? i / (order.length - 1) : 0.5, { way: [P, T], reached } = wayTo(x.on, from, b ? between(a, b, flip ? 1 - t : t) : a), one = (v) => Math.round(v * 10) / 10; if (!reached) far++; more[key] = { P: one(P), T: one(T) }; }); return { more, far };
}
/** The selected heads look at `a`. With `b`, they look at places between `a` and `b`, from the left head to the right one, so their beams do not cross. */
export function aim(a, b) {
  const all = heads().map((f) => placeOf(f.id)).flatMap((x) => pivots(x).map((from, i) => ({ x, from, key: x.f.group ? `${x.f.id}/${i}` : x.f.id }))); if (!all.length) return;
  const { more, far } = ways(all, a, b);
  const mean = (f) => { const list = (f.group ? (f.ids.length ? f.ids : headKeys(f, more)) : [f.id]).map((id) => more[id]).filter(Boolean); return list.length ? { P: list.reduce((n, v) => n + v.P, 0) / list.length, T: list.reduce((n, v) => n + v.T, 0) / list.length } : null; };
  give("Position", mean, Object.fromEntries(Object.entries(more).filter(([k]) => k.includes("/") || s.grp.length)));
  setAimed({ points: b ? [a, b] : [a], person: a[1] > 0.02 && a[1] === high() && heads().map((f) => f.id).join(), since: performance.now(), of: JSON.stringify(heads().map((f) => [f.id, ...["P", "T"].map((l) => s.hand[f.id]?.[l])])) }); set("say", far ? `${far} of ${all.length} cannot reach this point` : "");
}
const headKeys = (f, more) => Object.keys(more).filter((k) => k.startsWith(`${f.id}/`));
/** Straight away from what carries them. */
export const home = () => { setAimed(null); give("Position", (f) => (moves(f) ? { P: 50, T: 50 } : null)); };

// ---- the stage takes fixtures and groups, from the list, from the room and from the Library
/** The selected things as 1 thing for the hand. */
export const chosenThing = () => { const ids = chosenThings().map((f) => f.id); return { kind: "fixture", id: ids.join(), ids, name: names(ids) }; };
const idsOf = (x) => (x.kind === "fixture" ? x.ids : x.id === "all" ? bodies().filter((f) => f.id !== "all").map((f) => f.id) : thing(x.id).ids.length ? thing(x.id).ids : [x.id]);
/** What hangs on the pointer over the room: { ids, target: { on, point }, points: Map }, or null. */
export const carried = () => { const h = heldOver("stage"); return h?.plan?.points ? { ids: h.plan.ids, target: h.spot, points: h.plan.points } : null; };
export const planStage = (x, target) => { const ids = idsOf(x); if (!ids.length) return { why: "There are no fixtures yet" }; const points = landing(ids, target), over = ids.length === 1 && thing(ids[0]).panel ? 0 : overlaps([...points.values()], taken(ids)); return { ids, points, says: `${nameOfSurface(room(), target.on)}${over ? `, but ${over} of them overlap other fixtures` : ""}` }; };
export function putStage(x, target, { ids, points, says }) { store(`Place ${names(ids)}`, points); set("say", `${names(ids)}: ${says}`); }
