// What the widgets of the stage share: the view, what he drags, and each change of a place or of the aim. The rules are in room.js.
import { createMemo, createRoot, createSignal } from "solid-js";
import { boardOf, headsOf, kindOf, lettersOf, nameOf } from "./model.js";
import { arrange, dot, frameOf, line, minus, onOf, panelSize, pivot, plus, pointOf, ROOM, spotOf, stick, wayTo, between, nameOfSurface } from "./room.js";
import { bodies, change, give, s, set, show, thing, whom } from "./store.js";

export const room = () => show.room ?? ROOM;
export const [view, setView] = createSignal("Front");
/** What a press in the room does with the selected heads: all look at 1 point, or they look at a line. */
export const [how, setHow] = createSignal("Point");
/** What hangs on the mouse on its way to a place: { ids, from, target: { on, point } or null, points: Map }. */
export const [carried, setCarried] = createSignal(null);
/** Where the heads look since the last press: 1 or 2 points in the room, with the time of the press. */
export const [aimed, setAimed] = createSignal(null);
/** The room on the screen says here what is under the mouse. */
let finder = null; export const roomIs = (find) => { finder = find; }; export const underMouse = (e) => finder?.(e) ?? null;

// ---- reading
/** A copy of a fixture has the place of the first one until he gives it its own. */
const spots = createRoot(() => createMemo(() => { const seen = new Set(), out = new Map(); for (const x of [...show.fixtures, ...show.groups.filter((g) => !g.ids.length)]) { if (!x.spot) continue; const key = `${[...x.spot]}`; if (!seen.has(key)) { seen.add(key); out.set(x.id, [...x.spot]); } } return out; }));
const sizeOf = (f) => (f.panel || f.wall ? panelSize(room(), boardOf(f), (f.group ? show.groups.find((g) => g.id === f.id) : f)?.wide) : [0.3, 0.3]);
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
const store = (what, points, also) => change(what, (d) => { const r = d.room ?? ROOM; also?.(d); for (const x of [...d.fixtures, ...d.groups]) if (points.has(x.id)) x.spot = spotOf(r, points.get(x.id)); });
const names = (ids) => nameOf(ids.map(thing));
/** Where these things go when he lets go over `target`: in their old order when they come from 1 carrier, else side by side. */
export function landing(ids, target) {
  const old = ids.map(placeOf), same = old.every(Boolean) && old.every((x) => x.on.split(" ")[0] === old[0].on.split(" ")[0]), like = same && frameOf(old[0].on).across.join() === frameOf(target.on).across.join(), first = old[0];
  const list = line(room(), target.on, target.point, ids.length, ids.length === 1 && thing(ids[0]).panel ? [] : taken(ids), like ? old.map((x) => minus(x.at, first.at)) : undefined); return new Map(ids.map((id, i) => [id, list[i]]));
}
export function putDown() { const c = carried(); setCarried(null); if (!c?.target) return; store(`Place ${names(c.ids)}`, c.points); set("say", `${names(c.ids)}: ${nameOfSurface(room(), c.target.on)}`); }
/** Gives a place to these, or to all that have none. */
export function placeAll(list = waiting()) { if (!list.length) return; const ids = list.map((f) => f.id); store(`Place ${names(ids)}`, arrange(room(), parts(list), taken(ids))); }
export const clearPlace = () => { const ids = chosenThings().map((f) => f.id); change(`Remove ${names(ids)} from the stage`, (d) => { for (const x of [...d.fixtures, ...d.groups]) if (ids.includes(x.id)) delete x.spot; }); };
/** Another carrier: they go there side by side, in their order. */
export const moveTo = (ids, on) => { const at = ids.map(placeOf).filter(Boolean).map((x) => x.at), middle = at.length ? at.reduce((a, b) => plus(a, b)).map((x) => x / at.length) : [0, 0, 0], y = on.startsWith("truss") || on === "floor" ? 0 : middle[1] > 0.3 ? middle[1] : room().height * 0.6; store(`Place ${names(ids)}`, new Map(line(room(), on, stick(room(), on, [middle[0], y, middle[2]]), ids.length, taken(ids)).map((p, i) => [ids[i], p]))); };
/** 1 number of the place in m, for all of them: 0 across, 1 up, 2 deep, as the room has it. */
export const setPoint = (ids, i, v) => store("Change the place", new Map(ids.map(placeOf).filter(Boolean).map((x) => { const p = [...x.at]; p[i] = v; return [x.f.id, p]; })));
/** The same distance between them, from the first to the last. */
export function spaceEvenly(ids) { const list = ids.map(placeOf).filter(Boolean), { across } = frameOf(list[0].on), by = [...list].sort((a, b) => dot(a.at, across) - dot(b.at, across)), a = dot(by[0].at, across), b = dot(by.at(-1).at, across); store("Space evenly", new Map(by.map((x, i) => [x.f.id, plus(x.at, across, a + ((b - a) * i) / (by.length - 1) - dot(x.at, across))]))); }
export const setFace = (ids, part) => change("Change the direction", (d) => { for (const f of d.fixtures) if (ids.includes(f.id)) { f.face = [...(f.face ?? faceFor(placeOf(f.id)?.on ?? "floor"))]; f.face[part[0]] = part[1]; } });
/** Where a lamp with no pan and tilt looks when nobody says: from the truss a bit to the front, from a wall down into the room, and from the floor up to the back wall. */
export const faceFor = (on) => (on.startsWith("truss") ? [50, 42] : on === "floor" ? [50, 62] : [on === "back" ? 50 : 62, 32]);
export const setPanel = (id, i, v) => change("Change the size", (d) => { const x = [...d.fixtures, ...d.groups].find((y) => y.id === id); x.wide = [...sizeOf(thing(id))]; x.wide[i] = v; });
/** The room. What hangs on a truss goes with it. */
export function changeRoom(part) { const on = placed().filter((x) => x.f.id !== "all").map((x) => [x.f.id, x.on, x.at]); change("Change the room", (d) => { const r = { ...JSON.parse(JSON.stringify(d.room ?? ROOM)), ...part }; for (const t of r.trusses) { t.y = Math.min(t.y, r.height); t.z = Math.max(-r.depth / 2, Math.min(r.depth / 2, t.z)); } d.room = r; for (const x of [...d.fixtures, ...d.groups]) { const old = on.find(([id]) => id === x.id); if (old) x.spot = spotOf(r, old[1] === "floor" ? [side(old[2][0], r.width), old[2][1], side(old[2][2], r.depth)] : stick(r, old[1], old[2])); } }); }
const side = (x, long) => Math.max(-long / 2, Math.min(long / 2, x));
export const addTruss = () => { const r = room(), last = r.trusses.at(-1); changeRoom({ trusses: [...r.trusses, { y: last?.y ?? r.height * 0.85, z: last ? Math.min(r.depth / 2 - 0.3, last.z + 1.5) : 0 }] }); };
export function removeTruss(i) {
  const r = room(), old = new Map(placed().map((x) => [x.f.id, x])), next = { ...JSON.parse(JSON.stringify(r)) }; next.trusses.splice(i, 1);
  change(`Remove truss ${i + 1}`, (d) => { d.room = next; for (const x of [...d.fixtures, ...d.groups]) { const p = old.get(x.id); if (p?.on === `truss ${i}`) delete x.spot; else if (p) x.spot = spotOf(next, p.at); } });
}

// ---- the aim: pan and tilt that he does not type
export const heads = () => chosenThings().filter((f) => moves(f) && placeOf(f.id));
/** The selected heads look at `a`. With `b`, they look at places between `a` and `b`, from the left head to the right one, so their beams do not cross. */
export function aim(a, b) {
  const all = heads().map((f) => placeOf(f.id)).flatMap((x) => pivots(x).map((from, i) => ({ x, from, key: x.f.group ? `${x.f.id}/${i}` : x.f.id }))); if (!all.length) return;
  const way = b && minus(b, a), order = way ? [...all].sort((p, q) => (Math.abs(way[0]) >= Math.abs(way[2]) || Math.abs(way[1]) > Math.abs(way[2]) ? p.from[0] - q.from[0] : p.from[2] - q.from[2]) || p.from[0] - q.from[0]) : all, flip = way && (Math.abs(way[0]) >= Math.abs(way[2]) || Math.abs(way[1]) > Math.abs(way[2]) ? way[0] : way[2]) < 0;
  const more = {}; let far = 0; order.forEach(({ x, from, key }, i) => { const t = order.length > 1 ? i / (order.length - 1) : 0.5, { way: [P, T], reached } = wayTo(x.on, from, b ? between(a, b, flip ? 1 - t : t) : a), one = (v) => Math.round(v * 10) / 10; if (!reached) far++; more[key] = { P: one(P), T: one(T) }; });
  const mean = (f) => { const list = (f.group ? (f.ids.length ? f.ids : headKeys(f, more)) : [f.id]).map((id) => more[id]).filter(Boolean); return list.length ? { P: list.reduce((n, v) => n + v.P, 0) / list.length, T: list.reduce((n, v) => n + v.T, 0) / list.length } : null; };
  give("Position", mean, Object.fromEntries(Object.entries(more).filter(([k]) => k.includes("/") || s.grp.length)));
  setAimed({ points: b ? [a, b] : [a], since: performance.now() }); set("say", far ? `${far} of ${all.length} cannot reach this point` : "");
}
const headKeys = (f, more) => Object.keys(more).filter((k) => k.startsWith(`${f.id}/`));
/** Straight away from what carries them. */
export const home = () => { setAimed(null); give("Position", (f) => (moves(f) ? { P: 50, T: 50 } : null)); };

// ---- a drag from the list or in the room
/** Starts when the mouse moves more than a little. `begin` runs at the start, and `press` when it does not move. */
export function carry(e, ids, press) {
  if (e.button) return; const from = [e.clientX, e.clientY]; let on = false;
  const move = (m) => { if (!on && Math.hypot(m.clientX - from[0], m.clientY - from[1]) < 6) return; on = true; const list = ids(), target = underMouse(m); setCarried({ ids: list, x: m.clientX, y: m.clientY, target, points: target ? landing(list, target) : new Map() }); };
  const end = (u) => { removeEventListener("pointermove", move); removeEventListener("pointerup", end); removeEventListener("keydown", stop, true); if (!on) return press?.(u); if (u.type === "pointerup") putDown(); };
  const stop = (k) => { if (k.key !== "Escape") return; k.preventDefault(); k.stopPropagation(); setCarried(null); on = true; end(k); };
  addEventListener("pointermove", move); addEventListener("pointerup", end); addEventListener("keydown", stop, true);
}
