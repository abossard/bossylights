// The small picture of light: what a cue does, on the fixtures that it controls. Pure drawing on a 2D canvas: the caller gives the light (lightFor in parts.jsx) and the time.
// Lamps stand in a line at the top, with the beam and the light of each one. The points of a panel are behind them. A movement also draws its path, so a picture that stands still shows it too.
import { drawPool, drawShaft, turned } from "./beam.js";
import { css, fxNow, kindOf } from "./model.js";

const top3 = (c) => Math.max(...c), mean = (list) => [0, 1, 2].map((i) => list.reduce((n, c) => n + c[i], 0) / list.length), DARK = "#0d0b0a", QUIET = [0.78, 0.74, 0.66];
/** At most `most` of a list, with the same steps between them. */
const some = (list, most) => (list.length <= most ? list : Array.from({ length: most }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / most)]));
/** Draws `items` into the box [x, y, w, h]. `low`: the part of the height below the picture that the name covers. */
export function drawLight(c, [x0, y0, w, h], items, { beats = 0, time = 0, scale = 1, low = 0, still = false } = {}) {
  c.save(); c.beginPath(); c.rect(x0, y0, w, h); c.clip(); c.translate(x0, y0); c.globalCompositeOperation = "source-over"; c.fillStyle = DARK; c.fillRect(0, 0, w, h);
  const room = h * (1 - low), most = Math.max(1, Math.min(6, Math.floor(w / 18))), walls = some(items.filter((x) => x.cols > 1 && x.rows > 1 || kindOf(x.f) === "Panel"), 3), haze = items.filter((x) => kindOf(x.f) === "Haze"), all = items.filter((x) => !walls.includes(x) && !haze.includes(x)).flatMap((x) => (x.f.group ? some(x.rgb.map((rgb, n) => ({ ...x, points: [rgb], lamp: x.f.controls ? rgb : x.lamp, way: x.ways[n] ?? x.ways[0], h: n })), 4) : [{ ...x, points: x.rgb, way: x.ways[0], h: 0 }]));
  // A cue with only a movement or a gobo has no light of its own. Its picture shows it in a quiet white.
  // With little room, the lamps that have light come first.
  const bright = all.filter((x) => x.points.some((p) => top3(p) > 0.02)); let lamps = some(all.length > most && bright.length ? bright : all, most);
  const dark = ![...lamps.flatMap((x) => x.points), ...walls.flatMap((x) => x.rgb)].some((p) => top3(p) > 0.02), quiet = dark && lamps.some((x) => x.path || Object.keys(x.look).length > 0); if (quiet && lamps.some((x) => x.path)) lamps = lamps.filter((x) => x.path);
  if (haze.some((x) => top3(x.rgb[0]) > 0.05)) { c.globalCompositeOperation = "lighter"; for (const [a, b, r] of [[0.28, 0.5, 0.42], [0.55, 0.36, 0.5], [0.78, 0.56, 0.4]]) { const move = Math.sin(time * 0.5 + a * 9) * w * 0.03, g = c.createRadialGradient(a * w + move, b * room, 0, a * w + move, b * room, r * h); g.addColorStop(0, "rgb(170 180 186 / 0.4)"); g.addColorStop(1, "rgb(170 180 186 / 0)"); c.fillStyle = g; c.fillRect(0, 0, w, h); } c.globalCompositeOperation = "source-over"; }
  const high = lamps.length ? room * 0.34 : room * 0.72, from = lamps.length ? room * 0.13 : room * 0.14;
  walls.forEach((x, n) => { const tall = high / walls.length, dx = (w * 0.86) / x.cols, dy = (tall * 0.92) / x.rows; x.rgb.forEach((p, i) => { const d = Math.min(1, 4 / x.rows), px = w * 0.07 + (i % x.cols) * dx, py = from + n * tall + Math.floor(i / x.cols) * dy; c.fillStyle = top3(p) < 0.02 ? "#1c1916" : css(p); c.fillRect(px + dx * 0.08, py + dy * 0.1 * d, dx * 0.84, dy * 0.8); }); });
  const moves = lamps.some((x) => x.path), shows = lamps.some((x) => x.look.gobo || x.look.gobos || x.look.prism), step = (w * 0.86) / Math.max(1, lamps.length), radius = Math.min(room * (shows ? 0.27 : moves ? 0.15 : 0.2), step * (moves ? 0.34 : 0.46)), flat = shows || moves ? 0.85 : 0.45, middle = room * (shows ? 0.66 : moves ? 0.58 : 0.8);
  const aim = (x, n, [pan, tilt]) => [w * 0.07 + step * (n + 0.5) + ((pan - 50) / 50) * Math.min(w * 0.4, step * 0.95), middle - ((tilt - 50) / 50) * room * 0.36];
  lamps.forEach((x, n) => {
    const at = [w * 0.07 + step * (n + 0.5), room * 0.06], to = aim(x, n, x.path || x.way[0] !== 50 || x.way[1] !== 50 ? x.way : [50, 50]);
    if (x.path) { c.strokeStyle = "rgb(244 239 230 / 0.38)"; c.lineWidth = Math.max(1, h * 0.014); c.beginPath(); for (let k = 0; k <= 32; k++) { const p = aim(x, n, x.path(beats + (k / 32) * x.beats, x.h)); if (k) c.lineTo(...p); else c.moveTo(...p); } c.stroke(); }
    const rgb = quiet ? QUIET : x.points.length > 1 ? mean(x.points) : x.lamp ?? x.points[0], lit = top3(rgb), size = Math.max(1.5, Math.min(h * 0.045, step * 0.12));
    if (lit > 0.02) { const look = { ...x.look, strobe: still ? undefined : x.look.strobe, level: Math.min(1, lit * (x.points.length > 1 ? 1.4 : 1)), rgb: rgb.map((v) => v / lit) }, o = { flat, angles: turned({}, look, time), time, scale, haze: moves ? 0.28 : 0.45, lens: Math.max(1, radius * 0.16) }; drawShaft(c, at, to, radius, look, o); drawPool(c, ...to, radius, look, o); }
    if (x.points.length > 1) { const all = some(x.points, 8), d = Math.min((step * 0.8) / all.length, h * 0.09); all.forEach((p, i) => { c.fillStyle = top3(p) < 0.02 ? "#2b2722" : css(p); c.fillRect(at[0] + (i - all.length / 2) * d, at[1] - d * 0.4, d * 0.8, d * 0.8); }); }
    else { c.fillStyle = lit > 0.02 ? css(quiet ? QUIET : x.points[0]) : "#3a352f"; c.beginPath(); c.arc(at[0], at[1], size, 0, 7); c.fill(); }
  });
  // On few lamps an intensity FX looks like a dimmer, so the curve of its shape is there too.
  const fx = [...lamps, ...walls].find((x) => x.fx)?.fx, few = !walls.length && lamps.length < 4; if (fx && fx.shape !== "Strobe" && (few || fx.shape !== "Sparkle")) { c.strokeStyle = `rgb(244 239 230 / ${few ? 0.7 : 0.55})`; c.lineWidth = Math.max(1.5, h * 0.022); curve(c, [w * 0.07, room * 0.2, w * 0.86, room * 0.5], fx, beats); }
  // A strobe has a flash as its sign, because its picture stands still with the light on.
  if (fx?.shape === "Strobe" || all.some((x) => x.look.strobe)) { const k = Math.min(room * 0.5, w * 0.3), x = w - k * 0.62, y = room * 0.06; c.beginPath(); [[0.34, 0], [0.02, 0.56], [0.22, 0.56], [0.1, 1], [0.5, 0.38], [0.28, 0.38], [0.46, 0]].forEach(([a, b], i) => (i ? c.lineTo(x + a * k, y + b * k) : c.moveTo(x + a * k, y + b * k))); c.closePath(); c.lineWidth = 3; c.lineJoin = "round"; c.strokeStyle = DARK; c.stroke(); c.fillStyle = "#f4efe6"; c.fill(); }
  c.restore();
}
/** The curve of an intensity FX over its heads, from the first at the left to the last at the right. */
export function curve(c, [x, y, w, h], fx, beats) { c.beginPath(); for (let k = 0; k <= 64; k++) { const p = [x + (k / 64) * w, y + h - Math.min(1, fxNow({ ...fx, i: 0, of: 1, one: false }, beats, [k / 64, 0.5], Math.floor(k / 4) * 31, Math.floor(k / 4), 17)) * h]; if (k) c.lineTo(...p); else c.moveTo(...p); } c.stroke(); }
