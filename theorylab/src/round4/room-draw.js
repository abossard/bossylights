// The picture of the room on a 2D canvas: the room, the trusses, the fixtures and their light. Pure drawing: the caller gives the eye (camera in room.js), the things and their light. The beam itself is that of beam.js.
import { drawPool, drawShaft } from "./beam.js";
import { aimOf, dot, endOf, frameOf, minus, panelBox, plus, reachOf } from "./room.js";

const path = (c, list) => { c.beginPath(); list.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); }, clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
/** Is the inner face of this side to the eye? A wall between the eye and the room does not show. */
export const seen = (cam, side) => dot(minus(cam.eye, side.at), side.n) > 0.05;
const TONE = { floor: ["#1e1b17", "#2b2722"], back: ["#171512", "#211e1a"], left: ["#13110f", "#1c1916"], right: ["#13110f", "#1c1916"] };
/** The empty room, with 1 line for each m on the floor. It changes only with the eye, so the caller keeps this picture. */
export function drawRoom(c, cam, room, all) {
  c.fillStyle = "#0b0a09"; c.fillRect(0, 0, cam.w, cam.h);
  for (const [k, s] of Object.entries(all)) {
    if (!seen(cam, s)) continue; path(c, s.corners.map(cam.see)); c.fillStyle = TONE[k][0]; c.fill(); c.strokeStyle = TONE[k][1]; c.lineWidth = 1.5; c.closePath(); c.stroke(); if (k !== "floor") continue;
    const w = room.width / 2, d = room.depth / 2, rule = (a, b) => { path(c, [a, b].map(cam.see)); c.stroke(); }; c.lineWidth = 1; for (let x = Math.ceil(-w); x < w; x++) rule([x, 0, -d], [x, 0, d]); for (let z = Math.ceil(-d); z < d; z++) rule([-w, 0, z], [w, 0, z]);
  }
}
/** A truss as 2 tubes with braces. `lit`: he is over it with a fixture. */
export function drawTruss(c, cam, room, { y, z }, lit) {
  const w = (room.width / 2) * 0.96, [a, b] = [cam.see([-w, y, z]), cam.see([w, y, z])], n = Math.max(6, Math.round(room.width * 2)), up = cam.see([0, y + 0.24, z]), mid = cam.see([0, y, z]), flat = Math.hypot(up[0] - mid[0], up[1] - mid[1]) < 5, over = (x) => (flat ? cam.see([x, y, z - 0.12]) : cam.see([x, y + 0.24, z])), low = (x) => (flat ? cam.see([x, y, z + 0.12]) : cam.see([x, y, z]));
  c.strokeStyle = lit ? "#f4efe6" : "#4a443b"; c.lineWidth = Math.max(1.5, Math.min(4, a[3] * 0.045)); path(c, [low(-w), low(w)]); c.stroke(); path(c, [over(-w), over(w)]); c.stroke(); c.lineWidth = Math.max(1, c.lineWidth * 0.5); path(c, Array.from({ length: n * 2 + 1 }, (_, i) => (i % 2 ? over : low)(-w + (i / (n * 2)) * 2 * w))); c.stroke(); return [a, b];
}
/** A side that takes the fixture that he carries. */
export function markSide(c, cam, side) { path(c, side.corners.map(cam.see)); c.closePath(); c.fillStyle = "rgb(244 239 230 / 0.05)"; c.fill(); c.strokeStyle = "#f4efe6"; c.lineWidth = 2; c.stroke(); }

// ---- light. The open beam at the middle of the zoom is 17 degrees wide
export const WIDTH = 0.15;
/** The way of 1 beam: where it starts, its direction and its end. `way`: pan and tilt. */
export function beamOf(room, all, on, from, way) { const d = aimOf(on, way); return { on, from, way, d, ...endOf(room, all, from, d) }; }
/** The 2 directions across a beam: they turn with the head, so a gobo turns with it too. */
function across({ on, way, d }) {
  const e = minus(aimOf(on, [way[0] + 0.5, way[1]]), d), u = plus(e, d, -dot(e, d)), n = Math.hypot(...u) || 1, a = u.map((x) => x / n);
  return [a, [d[1] * a[2] - d[2] * a[1], d[2] * a[0] - d[0] * a[2], d[0] * a[1] - d[1] * a[0]]];
}
/** The light of a beam on each side that it meets, in the perspective of the picture and cut at the edge of the side. */
export function drawSpot(c, cam, all, beam, look, o, wide = WIDTH) {
  const [u, v] = across(beam), size = beam.far * wide;
  for (const [k, side] of Object.entries(all)) {
    if (!seen(cam, side)) continue; const far = reachOf(side, beam.from, beam.d); if (far > beam.far * 3 + 1) continue;
    const mid = plus(beam.from, beam.d, far); if (k !== beam.hit && Math.hypot(...minus(mid, beam.point)) > size * 4) continue;
    // Where the light beside the middle meets this side: 2 directions give the form on the screen.
    const small = 0.2, hit = (w, way) => { const d = plus(beam.d, w, wide * small * way), t = reachOf(side, beam.from, d); return t < far * 3 ? minus(plus(beam.from, d, t), mid).map((x) => x * way) : null; }, meet = (w) => plus(mid, hit(w, 1) ?? hit(w, -1) ?? w.map((x) => x * size * small));
    const p = cam.see(mid), a = cam.see(meet(u)), b = cam.see(meet(v)), m = [a[0] - p[0], a[1] - p[1], b[0] - p[0], b[1] - p[1]].map((x) => x / small), r = clamp(Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])), 4, 700);
    c.save(); path(c, side.corners.map(cam.see)); c.clip(); c.transform(m[0] / r, m[1] / r, m[2] / r, m[3] / r, p[0], p[1]); drawPool(c, 0, 0, r, look, o); c.restore();
  }
}
/** The beam in the haze. */
export function drawHaze(c, cam, beam, look, o, wide = WIDTH, lens = 0.07) {
  const a = cam.see(beam.from); let far = beam.far; while (far > 0.5 && cam.see(plus(beam.from, beam.d, far))[2] < 0.5) far *= 0.8;
  const b = cam.see(plus(beam.from, beam.d, far)); drawShaft(c, [a[0], a[1]], [b[0], b[1]], far * wide * b[3], look, { ...o, lens: Math.max(1.5, lens * a[3]) });
}

// ---- fixtures
const BODY = "#38332c", LINE = "#6b6255", PICKED = "#f4efe6";
/** A head that moves: its foot, its arms and its head in the direction of the beam. It gives the place of its lens. */
export function drawHead(c, cam, at, from, d, colour, picked) {
  const f = cam.see(at), p = cam.see(from), k = Math.max(5, p[3] * 0.13), back = cam.see(plus(from, d, -0.12)), front = cam.see(plus(from, d, 0.15)), away = dot(minus(cam.eye, from), d) < 0, stroke = (a, b, wide, tone) => { c.strokeStyle = tone; c.lineWidth = wide; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); };
  const EDGE = picked ? PICKED : LINE, thick = picked ? 4 : 2; c.lineCap = "round"; stroke(f, p, k * 0.9, LINE); stroke(f, p, k * 0.9 - 2, "#26221d"); c.fillStyle = BODY; c.fillRect(f[0] - k, f[1] - k * 0.45, k * 2, k * 0.9); c.strokeStyle = LINE; c.lineWidth = 1; c.strokeRect(f[0] - k, f[1] - k * 0.45, k * 2, k * 0.9);
  const lens = () => { c.beginPath(); c.arc(front[0], front[1], k * 0.62, 0, 7); c.fillStyle = colour ?? "#171512"; c.fill(); c.strokeStyle = colour ? "#f4efe6" : EDGE; c.lineWidth = 1; c.stroke(); };
  if (away) lens(); stroke(back, front, k * 1.75 + thick - 2, EDGE); stroke(back, front, k * 1.75 - 2, BODY); if (!away) lens(); c.lineCap = "butt"; return [p[0], p[1], k * 1.3];
}
/** Another lamp: a box, or a ball, with its light sources. `colours`: 1 for each, or null for a dark one. */
export function drawLamp(c, cam, from, colours, round, picked) {
  const p = cam.see(from), k = Math.max(5, p[3] * 0.16), n = colours.length, cols = Math.ceil(Math.sqrt(n * 1.4)), step = (k * 1.6) / cols; c.fillStyle = BODY; c.strokeStyle = picked ? PICKED : LINE; c.lineWidth = picked ? 3 : 1; c.beginPath(); if (round) c.arc(p[0], p[1], k, 0, 7); else c.rect(p[0] - k, p[1] - k * 0.8, k * 2, k * 1.6); c.fill(); c.stroke();
  if (n === 1) { c.beginPath(); c.arc(p[0], p[1], k * 0.55, 0, 7); c.fillStyle = colours[0] ?? "#171512"; c.fill(); } else colours.forEach((x, i) => { const rows = Math.ceil(n / cols); c.fillStyle = x ?? "#171512"; c.fillRect(p[0] + ((i % cols) - cols / 2 + 0.1) * step, p[1] + (Math.floor(i / cols) - rows / 2 + 0.1) * step, step * 0.8, step * 0.8); });
  return [p[0], p[1], k * 1.1];
}
/** A tripod for a lamp that is over the floor. */
export function drawStand(c, cam, [x, y, z]) { c.strokeStyle = "#4a443b"; c.lineWidth = 2; path(c, [[x, y, z], [x, 0.25, z]].map(cam.see)); c.stroke(); for (const [a, b] of [[-0.3, 0.1], [0.3, 0.1], [0, -0.3]]) { path(c, [[x, 0.35, z], [x + a, 0, z + b]].map(cam.see)); c.stroke(); } }
const boards = new Map();
/** A panel with the light of each pixel. */
export function drawPanel(c, cam, id, on, at, size, [cols, rows], rgb) {
  let b = boards.get(id); if (!b || b.width !== cols || b.height !== rows) { b = Object.assign(document.createElement("canvas"), { width: cols, height: rows }); b.image = b.getContext("2d").createImageData(cols, rows); boards.set(id, b); }
  const px = b.image.data; for (let i = 0; i < cols * rows; i++) { for (let k = 0; k < 3; k++) px[i * 4 + k] = Math.max([26, 24, 21][k], rgb[i * 3 + k] * 255); px[i * 4 + 3] = 255; } b.getContext("2d").putImageData(b.image, 0, 0);
  const { at: o, along, down } = panelBox(on, at, size), corner = (u, v) => cam.see(plus(plus(o, along, u), down, v)), edge = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => corner(u, v)), parts = Math.min(8, cols);
  path(c, edge); c.closePath(); c.fillStyle = "#050504"; c.fill(); c.strokeStyle = "#050504"; c.lineWidth = 5; c.stroke(); c.save(); c.imageSmoothingEnabled = false;
  // The canvas knows no perspective, so the panel is some narrow parts beside each other.
  for (let i = 0; i < parts; i++) { const u0 = Math.round((i / parts) * cols), u1 = Math.round(((i + 1) / parts) * cols), n = u1 - u0; if (!n) continue; const p = corner(u0 / cols, 0), q = corner(u1 / cols, 0), r = corner(u0 / cols, 1); c.save(); c.transform((q[0] - p[0]) / n, (q[1] - p[1]) / n, (r[0] - p[0]) / rows, (r[1] - p[1]) / rows, p[0], p[1]); c.drawImage(b, u0, 0, n, rows, 0, 0, n + 0.02, rows); c.restore(); }
  c.restore(); const wide = Math.hypot(edge[1][0] - edge[0][0], edge[1][1] - edge[0][1]) / cols, high = Math.hypot(edge[3][0] - edge[0][0], edge[3][1] - edge[0][1]) / rows; c.strokeStyle = "#050504";
  if (wide > 3) { c.lineWidth = Math.min(3, wide * 0.24); c.beginPath(); for (let i = 1; i < cols; i++) { const a = corner(i / cols, 0), z = corner(i / cols, 1); c.moveTo(a[0], a[1]); c.lineTo(z[0], z[1]); } c.stroke(); } if (high > 3) { c.lineWidth = Math.min(4, high * 0.3); c.beginPath(); for (let i = 1; i < rows; i++) { const a = corner(0, i / rows), z = corner(1, i / rows); c.moveTo(a[0], a[1]); c.lineTo(z[0], z[1]); } c.stroke(); }
  return edge;
}
/** The names: the one under the mouse first, then those of the selected ones, and the others where there is room. When not all names have room, each one but that under the mouse is a number. `list`: { text, short, x, y, rank }. */
export function drawNames(c, w, list) {
  const done = []; c.font = "700 12px Archivo, sans-serif"; c.textAlign = "center";
  const long = list.reduce((n, l) => n + c.measureText(l.text).width, 0) > w * 1.2; list.sort((a, b) => b.rank - a.rank);
  for (const l of list) for (const text of long && l.rank < 2 && l.short ? [l.short] : [l.text, l.short]) { if (!text) continue; const half = c.measureText(text).width / 2 + 5, x = clamp(l.x, half, w - half); if (l.rank < 2 && done.some(([a, b, n]) => Math.abs(a - x) < n + half && Math.abs(b - l.y) < 14)) continue; done.push([x, l.y, half]); if (l.rank === 2) { c.fillStyle = "#0b0a09"; c.fillRect(x - half, l.y - 12, half * 2, 16); } c.strokeStyle = "#0b0a09cc"; c.lineWidth = 3; c.lineJoin = "round"; c.strokeText(text, x, l.y); c.fillStyle = l.rank ? "#f4efe6" : "#c4baab"; c.fillText(text, x, l.y); break; }
}
/** A person who stands under the point, so he sees how deep in the room it is. */
export function drawPerson(c, cam, [x, y, z]) {
  const foot = cam.see([x, 0, z]), k = foot[3], tall = (v) => cam.see([x, v * y, z]); c.save(); c.fillStyle = "#5a5246"; c.strokeStyle = "#8d8475"; c.lineWidth = 1; c.beginPath(); c.ellipse(foot[0], foot[1], k * 0.26, k * 0.08, 0, 0, 7); c.stroke();
  const [head, neck, hip] = [1, 0.86, 0.5].map(tall); c.beginPath(); c.moveTo(neck[0] - k * 0.2, neck[1]); c.lineTo(neck[0] + k * 0.2, neck[1]); c.lineTo(hip[0] + k * 0.13, hip[1]); c.lineTo(foot[0] + k * 0.12, foot[1]); c.lineTo(foot[0] - k * 0.12, foot[1]); c.lineTo(hip[0] - k * 0.13, hip[1]); c.closePath(); c.fill(); c.stroke(); c.beginPath(); c.arc(head[0], head[1], k * 0.11, 0, 7); c.fill(); c.stroke(); c.restore();
}
/** Where the heads look: a ring on the side, and with 2 points the line between them. */
export function drawAim(c, cam, points, fade) {
  c.save(); c.globalAlpha = fade; c.shadowColor = "#000"; c.shadowBlur = 5; c.strokeStyle = "#f4efe6"; c.lineWidth = 2; const at = points.map(cam.see); if (at[1]) { c.setLineDash([6, 5]); path(c, at); c.stroke(); c.setLineDash([]); }
  for (const [x, y] of at) { c.beginPath(); c.arc(x, y, 9, 0, 7); c.stroke(); c.beginPath(); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { c.moveTo(x + a * 5, y + b * 5); c.lineTo(x + a * 14, y + b * 14); } c.stroke(); } c.restore();
}
