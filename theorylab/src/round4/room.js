// The room of the stage: where a fixture is, where its light goes, and how the room looks from a place. Only calculations: no state, no screen.
// Lengths are in m: x goes to the right from the middle, y up from the floor, and z to the front from the middle. The show keeps the place of a fixture as `spot`: [across, down, depth], each 0 to 1. The first 2 are its place in the picture of Rig, so Rig and Stage have 1 place.
export const ROOM = { width: 8, depth: 6, height: 4, trusses: [{ y: 3.4, z: -1 }] };
export const LIMITS = { width: [2, 40], depth: [2, 40], height: [2, 15] };

const plus = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], minus = (a, b) => plus(a, b, -1), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const n = Math.hypot(...a) || 1; return a.map((x) => x / n); }, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export { plus, minus, dot };
export const between = (a, b, t) => plus(a, minus(b, a), t);

// ---- places
const TOP = 0.17, GROUND = 0.86, WIDE = 0.92; // in the picture of Rig: the height of the lamps on the truss, the floor, and the length of the truss
const high = (room) => Math.max(1, ...room.trusses.map((t) => t.y));
const side = { floor: "Floor", back: "Back wall", left: "Left wall", right: "Right wall" };
/** All that can carry a fixture: "truss 0", "floor", "back", "left" and "right", with their names. */
export const surfaces = (room) => [...room.trusses.map((_, i) => [`truss ${i}`, room.trusses.length > 1 ? `Truss ${i + 1}` : "Truss"]), ...Object.entries(side)];
export const nameOfSurface = (room, on) => surfaces(room).find(([k]) => k === on)?.[1] ?? "";
const trussOf = (room, on) => (on.startsWith("truss") ? room.trusses[Number(on.slice(6))] : undefined);
/** The place in the show of a point in the room, and back. A place from Rig has no depth: it goes to the truss, the floor or the back wall. */
export const spotOf = (room, [x, y, z]) => [(x / room.width) * WIDE + 0.5, GROUND - ((GROUND - TOP) * y) / high(room), z / room.depth + 0.5].map((v) => Math.round(v * 1e4) / 1e4);
export function pointOf(room, [a, b, c]) {
  const h = room.height, y = clamp(((GROUND - b) / (GROUND - TOP)) * high(room), 0, h), x = clamp(((a - 0.5) / WIDE) * room.width, -room.width / 2, room.width / 2);
  if (c !== undefined) return [x, y, clamp((c - 0.5) * room.depth, -room.depth / 2, room.depth / 2)];
  const t = room.trusses.reduce((p, q) => (Math.abs(q.y - y) < Math.abs((p?.y ?? 99) - y) ? q : p), undefined); if (t && y > t.y * 0.75) return [x, t.y, t.z]; return y < h * 0.3 ? [x, 0, 0] : [x, y, -room.depth / 2];
}
/** A point in the picture of Rig: as `spotOf`, and the floor is a strip that shows its depth. */
export const flatOf = (room, p) => { const [a, b, c] = spotOf(room, p); return [a, p[1] < 0.05 ? GROUND + (1 - GROUND) * (0.1 + 0.8 * c) : b]; };
/** What carries a fixture at this point. */
export function onOf(room, [x, y, z]) {
  const i = room.trusses.findIndex((t) => Math.abs(t.y - y) < 0.3 && Math.abs(t.z - z) < 0.3); if (i >= 0) return `truss ${i}`; if (y < 0.05) return "floor";
  return z < 0.05 - room.depth / 2 ? "back" : x < 0.05 - room.width / 2 ? "left" : x > room.width / 2 - 0.05 ? "right" : "floor";
}
/** This point, moved to what carries it. */
export function stick(room, on, [x, y, z]) {
  const w = room.width / 2, d = room.depth / 2, t = trussOf(room, on), up = clamp(y, 0.1, room.height); x = clamp(x, -w, w); z = clamp(z, -d, d);
  return t ? [clamp(x, -w * WIDE, w * WIDE), t.y, t.z] : on === "back" ? [x, up, -d] : on === "left" ? [-w, up, z] : on === "right" ? [w, up, z] : [x, 0, z];
}
/** How a fixture stands there: `n` goes away from what carries it, `across` is its pan and `up` its tilt. */
const FRAME = { floor: { n: [0, 1, 0], across: [1, 0, 0], up: [0, 0, -1] }, back: { n: [0, 0, 1], across: [1, 0, 0], up: [0, 1, 0] }, left: { n: [1, 0, 0], across: [0, 0, 1], up: [0, 1, 0] }, right: { n: [-1, 0, 0], across: [0, 0, 1], up: [0, 1, 0] }, truss: { n: [0, -1, 0], across: [1, 0, 0], up: [0, 0, -1] } };
export const frameOf = (on) => FRAME[on.split(" ")[0]];

/** Room for `n` fixtures side by side at `point`: the nearest free places, `gap` apart. `taken`: the points of the other fixtures. `offsets`: how far each one is from the first, when they keep their order. */
export function line(room, on, point, n, taken, offsets) {
  const { across } = frameOf(on), t = trussOf(room, on), long = across[0] ? room.width * (t ? WIDE : 0.96) : room.depth * 0.96, gap = Math.min(0.5, long / Math.max(1, n)), off = offsets ?? Array.from({ length: n }, (_, i) => [0, 0, 0].map((_, k) => across[k] * gap * (i - (n - 1) / 2)));
  const ends = off.map((o) => dot(o, across)), low = -long / 2 - Math.min(...ends), top = long / 2 - Math.max(...ends), want = clamp(dot(point, across), Math.min(low, top), Math.max(low, top));
  const at = (to) => off.map((o) => stick(room, on, plus(plus(point, across, to - dot(point, across)), o))), clash = (list) => list.some((p) => taken.some((q) => Math.hypot(...minus(p, q)) < 0.24));
  for (let d = 0; d < 3; d += 0.05) for (const to of [want + d, want - d]) if (to >= low - 0.001 && to <= top + 0.001) { const list = at(to); if (!clash(list)) return list; }
  // No room for all of them side by side: each one takes a free place between the others, the nearest ones first.
  const middle = dot(point, across), near = (step) => Array.from({ length: Math.floor((long * 0.98) / step) + 1 }, (_, i) => -long * 0.49 + i * step).map((x) => stick(room, on, plus(point, across, x - middle))).filter((p) => !clash([p])).sort((a, b) => Math.abs(dot(a, across) - middle) - Math.abs(dot(b, across) - middle)).slice(0, n);
  for (const step of [0.5, 0.4, 0.32, 0.25]) { const list = near(step); if (list.length === n) return list.sort((a, b) => dot(a, across) - dot(b, across)); }
  return at(want);
}
/** The places of panels of these sizes [width, height] beside each other, round `point`. `long`: the line is so wide when that has room. When 1 line has no room for all of them, they stand in several lines, one behind or above the other. */
export function beside(room, on, sizes, point, long = 0) {
  const { across, up } = frameOf(on), most = across[0] ? room.width : room.depth, lines = [[]]; let x = 0;
  sizes.forEach(([w], i) => { if (x + w > most + 0.01 && x && !on.startsWith("truss")) { lines.push([]); x = 0; } lines.at(-1).push(i); x += w; });
  const deep = on === "floor" ? 0.5 : Math.max(...sizes.map(([, h]) => h)) + 0.1, off = []; lines.forEach((l, n) => { const sum = l.reduce((t, i) => t + sizes[i][0], 0), gap = l.length > 1 ? (Math.min(most, Math.max(sum + 0.1 * (l.length - 1), long)) - sum) / (l.length - 1) : 0; let a = -(sum + gap * (l.length - 1)) / 2; for (const i of l) { off[i] = plus(plus([0, 0, 0], across, a + sizes[i][0] / 2), up, ((lines.length - 1) / 2 - n) * deep); a += sizes[i][0] + gap; } });
  // All of them stay in the room together, so none of them moves over another one.
  const fit = (axis, half, low, top) => { const ends = off.map((o, i) => [dot(o, axis) - half(i), dot(o, axis) + half(i)]), at = dot(point, axis); return clamp(at, low - Math.min(...ends.map((e) => e[0])), Math.max(low - Math.min(...ends.map((e) => e[0])), top - Math.max(...ends.map((e) => e[1])))) - at; };
  const tall = on === "floor" ? [-room.depth / 2, room.depth / 2] : [0, room.height], mid = plus(plus(point, across, fit(across, (i) => sizes[i][0] / 2, -most / 2, most / 2)), up, on.startsWith("truss") ? 0 : fit(up, (i) => (on === "floor" ? 0 : sizes[i][1] / 2), ...tall));
  return off.map((o) => stick(room, on, plus(mid, o)));
}
/** Do 2 of these panels cover each other? `list`: [the place, the size]. */
export const covering = (on, list) => { const { across, up } = frameOf(on); return list.some(([p, [w, h]], i) => list.slice(0, i).some(([q, [v, k]]) => { const d = minus(p, q); return Math.abs(dot(d, across)) < (w + v) / 2 - 0.02 && Math.abs(dot(d, up)) < (on === "floor" ? 0.2 : (h + k) / 2 - 0.02); })); };
/** How many of these points are on a fixture that is already there. */
export const overlaps = (list, taken) => list.filter((p) => taken.some((q) => Math.hypot(...minus(p, q)) < 0.24)).length;
/** A panel of this width, moved so far that its sides stay inside the room. */
export const inRoom = (room, on, p, wide) => { const { across } = frameOf(on), half = Math.max(0, (across[0] ? room.width : room.depth) / 2 - wide / 2), x = dot(p, across); return plus(p, across, clamp(x, -half, half) - x); };
/** The first place for each fixture, when he does not say where: lamps that move, FX and strobes on the trusses, a wall of pixels on the back wall, a long strip and the haze at the front, and the others on the floor at the back. */
export function arrange(room, list, taken) {
  const all = [...taken], out = new Map(), w = room.width / 2, d = room.depth / 2, put = (f, p) => { out.set(f.id, p); all.push(p); };
  const rows = (items, starts) => { let rest = items; for (const [on, p] of starts) { const most = Math.max(1, Math.floor((room.width * WIDE) / 0.42)), now = rest.slice(0, most); rest = rest.slice(most); const full = Math.min(room.width * 0.8, now.length * 1.4), step = now.length > 1 ? full / (now.length - 1) : 0; line(room, on, p, now.length, all, now.map((_, i) => [i * step - full / 2 + (now.length > 1 ? 0 : full / 2), 0, 0])).forEach((q, i) => put(now[i], q)); if (!rest.length) return; } line(room, "floor", [0, 0, 0], rest.length, all).forEach((q, i) => put(rest[i], q)); };
  const floors = Array.from({ length: Math.max(1, Math.floor(room.depth / 0.8)) }, (_, i) => ["floor", [0, 0, -d + 0.5 + i * 0.8]]), of = (kind) => list.filter((f) => f.where === kind);
  rows(of("truss"), [...room.trusses.map((t, i) => [`truss ${i}`, [0, t.y, t.z]]), ...floors]); rows(of("floor"), floors);
  of("wall").forEach((f, i, a) => put(f, [((i + 0.5) / a.length - 0.5) * room.width * 0.9, Math.min(room.height * 0.55, room.height - f.size[1] / 2), -d])); const front = of("front"); if (front.length) beside(room, "floor", front.map((f) => f.size), [0, 0, d * 0.8]).forEach((p, i) => put(front[i], p)); of("haze").forEach((f, i) => put(f, [-w + 0.4 + i * 0.7, 0, d * 0.55]));
  return out;
}

// ---- pan and tilt. The library has no angles, so the mockup gives each head the same: 50 is straight away from what carries it, and 0 or 100 is this many degrees to a side
export const REACH = 100;
export function aimOf(on, [pan, tilt]) {
  const { n, across, up } = frameOf(on), a = ((pan - 50) / 50) * REACH, b = ((tilt - 50) / 50) * REACH, turn = Math.hypot(a, b), k = (turn * Math.PI) / 180, s = turn ? Math.sin(k) / turn : 0;
  return [0, 1, 2].map((i) => n[i] * Math.cos(k) + (across[i] * a + up[i] * b) * s);
}
/** Where a lamp with no pan and tilt looks when nobody says: from the truss a bit to the front, from a wall down into the room, and from the floor up to the back wall. */
export const faceFor = (on) => (on.startsWith("truss") ? [50, 42] : on === "floor" ? [50, 62] : [on === "back" ? 50 : 62, 32]);
/** Pan and tilt for a head at `from` that looks at `to`, and if it can reach that. */
export function wayTo(on, from, to) {
  const { n, across, up } = frameOf(on), d = unit(minus(to, from)), a = dot(d, across), b = dot(d, up), flat = Math.hypot(a, b), turn = (Math.acos(clamp(dot(d, n), -1, 1)) * 180) / Math.PI / REACH * 50, x = flat > 1e-6 ? (a / flat) * turn : 0, y = flat > 1e-6 ? (b / flat) * turn : 0, over = Math.max(1, Math.abs(x) / 50, Math.abs(y) / 50);
  return { way: [50 + x / over, 50 + y / over], reached: over < 1.001 };
}
/** The point where a head turns, in front of what carries it. */
export const pivot = (on, p, far = 0.3) => plus(p, frameOf(on).n, far);

// ---- the way of the light
/** The 4 sides that take light: a point on each, its normal into the room, and its corners. */
export function sides({ width, depth, height: h }) {
  const w = width / 2, d = depth / 2;
  return { floor: { at: [0, 0, 0], n: [0, 1, 0], corners: [[-w, 0, -d], [w, 0, -d], [w, 0, d], [-w, 0, d]] }, back: { at: [0, 0, -d], n: [0, 0, 1], corners: [[-w, 0, -d], [w, 0, -d], [w, h, -d], [-w, h, -d]] }, left: { at: [-w, 0, 0], n: [1, 0, 0], corners: [[-w, 0, -d], [-w, 0, d], [-w, h, d], [-w, h, -d]] }, right: { at: [w, 0, 0], n: [-1, 0, 0], corners: [[w, 0, -d], [w, 0, d], [w, h, d], [w, h, -d]] } };
}
/** How far it is from `from` in the direction `d` to the plane of a side, or Infinity. */
export const reachOf = (side, from, d) => { const v = dot(d, side.n); return v > -1e-4 ? Infinity : dot(minus(side.at, from), side.n) / v; };
/** The end of a beam: on a side, or in the air over the room and in front of it. */
export function endOf(room, all, from, d) {
  let t = d[1] > 1e-4 ? (room.height + 0.6 - from[1]) / d[1] : Infinity, hit = null; if (d[2] > 1e-4) t = Math.min(t, (room.depth / 2 + 1.2 - from[2]) / d[2]);
  for (const [k, x] of Object.entries(all)) { const far = reachOf(x, from, d); if (far > 0 && far < t) { t = far; hit = k; } }
  return { hit, far: t, point: plus(from, d, t) };
}

// ---- how the room looks
/** The views: how far around the room and how high he stands, in degrees. */
export const VIEWS = { Front: { around: 0, up: 9, open: 34 }, Above: { around: 0, up: 90, open: 20 }, Free: { around: 34, up: 24, open: 34 } };
const rad = (x) => (x * Math.PI) / 180;
/** The eye for a view in a picture of `w` x `h`, so far away that the room fits. `near` under 1 goes closer. */
export function camera(room, { around, up, open, near = 1 }, w, h) {
  const a = rad(around), u = rad(up), back = [Math.sin(a) * Math.cos(u), Math.sin(u), Math.cos(a) * Math.cos(u)], ahead = back.map((x) => -x), right = [Math.cos(a), 0, -Math.sin(a)], top = cross(right, ahead), f = h / 2 / Math.tan(rad(open) / 2), middle = [0, room.height / 2, 0];
  let far = 0; for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) { const q = [x * room.width, y * room.height, z * room.depth]; far = Math.max(far, (Math.abs(dot(q, right)) * f) / (w * 0.475) - dot(q, ahead), (Math.abs(dot(q, top)) * f) / (h * 0.465) - dot(q, ahead)); }
  const eye = plus(middle, back, far * near);
  return { eye, ahead, w, h,
    /** A point on the screen: [x, y, how far away, the points of the screen for 1 m there]. */
    see: (p) => { const q = minus(p, eye), z = Math.max(0.15, dot(q, ahead)); return [w / 2 + (dot(q, right) * f) / z, h / 2 - (dot(q, top) * f) / z, z, f / z]; },
    /** The direction from the eye through a place on the screen. */
    ray: (x, y) => unit(plus(plus(ahead, right, (x - w / 2) / f), top, (h / 2 - y) / f)) };
}
/** What is under a place on the screen: { on, point }, or null beside the room. A truss is near enough within `near` points of the screen. With `light`, only the sides that take light. */
export function pointAt(room, all, cam, x, y, near = 0) {
  if (near) for (const [i, t] of room.trusses.entries()) {
    const w = (room.width / 2) * WIDE, a = cam.see([-w, t.y, t.z]), b = cam.see([w, t.y, t.z]), dx = b[0] - a[0], dy = b[1] - a[1], k = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1); if (Math.hypot(a[0] + dx * k - x, a[1] + dy * k - y) > near) continue;
    // The place along the truss, with the perspective of the picture.
    const m = k / a[3] / ((1 - k) / b[3] + k / a[3]); return { on: `truss ${i}`, point: [-w + 2 * w * m, t.y, t.z] };
  }
  const d = cam.ray(x, y), w = room.width / 2 + 0.01, h = room.height + 0.01, z = room.depth / 2 + 0.01; let best = null;
  for (const [on, s] of Object.entries(all)) { const t = reachOf(s, cam.eye, d); if (!(t > 0) || t === Infinity || (best && t >= best.t)) continue; const p = plus(cam.eye, d, t); if (Math.abs(p[0]) < w && p[1] > -0.01 && p[1] < h && Math.abs(p[2]) < z) best = { on, point: p, t }; }
  return best && { on: best.on, point: best.point };
}

/** The size of a panel in m: what he gave it, else 1 LED each 6 cm, and never wider than the room. */
export const panelSize = (room, [cols, rows], own = []) => { const w = own?.[0] ?? Math.min(room.width * 0.84, cols * 0.0625); return [w, own?.[1] ?? Math.min(room.height * 0.8, Math.max(0.3, (w * rows) / cols))].map((x) => Math.round(x * 100) / 100); };
/** The corner at the top left of a panel, the way along its top, and the way down. */
export function panelBox(on, [x, y, z], [w, h]) {
  const { across } = frameOf(on), way = on === "right" ? [0, 0, 1] : on === "left" ? [0, 0, -1] : across, top = on.startsWith("truss") ? y - 0.1 : on === "floor" ? y + h : y + h / 2;
  return { at: plus([x, top, z], way, -w / 2), along: way.map((v) => v * w), down: [0, -h, 0] };
}
