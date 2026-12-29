// The light of 1 head on a 2D canvas: its picture on a wall or a floor, and its beam in the haze. Pure drawing: the caller gives the look (beamLook in ranges.js), the angles and the time.
// A look: { level 0..1, rgb [r, g, b] 0..1, colours: 1 or 2 filters, zoom, focus, iris, frost: 0..1, gobo, gobo2 with half, goboAngle, goboTurn, shake, prism: the number of facets, linear, prismAngle, prismTurn, gobos with gobosTurn, wheel with wheelTurn, strobe: { hz, wave }, closed }. All is optional. The focus is sharp at 0.5.
let pictures = null, loading = null;
const raw = new Map(), masks = new Map(), tints = new Map();
/** The gobo pictures of QLC+ (Apache License 2.0, see make_gobos.py), 1 time. Until then a gobo is an open beam. */
export const loadGobos = () => (loading ??= import("./gobos.json", { with: { type: "json" } }).then((m) => { pictures = m.default; }));
/** A gobo with no picture in the fixture file, "?3": its number in a broken ring. So it is not an open beam, and nobody takes it for the real picture. */
const signs = new Map(), signOf = (number) => { if (!signs.has(number)) signs.set(number, `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 64 64"><rect width="64" height="64"/><circle cx="32" cy="32" r="28" fill="none" stroke="#fff" stroke-width="4.5" stroke-dasharray="11.6 6"/><text x="32" y="${number.length > 1 ? 42 : 44}" font-family="Arial, sans-serif" font-weight="800" font-size="${number.length > 1 ? 28 : 34}" text-anchor="middle" fill="#fff">${number || "?"}</text></svg>`)}`); return signs.get(number); };
/** The address of a picture for an <img>, light on black, or undefined. */
export const goboSrc = (name) => (name?.[0] === "?" ? signOf(name.slice(1)) : pictures?.[name] ? `data:image/webp;base64,${pictures[name]}` : undefined);
const SOURCE = 128, board = (size) => Object.assign(document.createElement("canvas"), { width: size, height: size });
/** The points of a picture: 3 numbers each, 0 to 1. Null while it is not here yet. */
function pointsOf(name) {
  if (!raw.has(name) && goboSrc(name)) {
    raw.set(name, null); const img = new Image();
    img.onload = () => { const c = board(SOURCE).getContext("2d", { willReadFrequently: true }); c.drawImage(img, 0, 0, SOURCE, SOURCE); raw.set(name, Float32Array.from(c.getImageData(0, 0, SOURCE, SOURCE).data, (x) => x / 255)); };
    img.src = goboSrc(name);
  }
  return raw.get(name) ?? null;
}
/** Waits until these pictures are ready to draw. */
export const ready = async (names) => { await loadGobos(); while (names.some((n) => goboSrc(n) && !pointsOf(n))) await new Promise((go) => setTimeout(go, 10)); };

const step = (x, n) => Math.round(x * n) / n, clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), keep = (map, key, make, most) => {
  let got = map.get(key); if (got !== undefined) { map.delete(key); map.set(key, got); return got; } // the last used one is at the end
  got = make(map.size >= most ? map.values().next().value : null); if (map.size >= most) map.delete(map.keys().next().value); map.set(key, got); return got;
};
/** A blur in 1 direction, 2 times: near to the round spot of a lens, and as fast for a wide blur as for a narrow one. */
function blur(px, size, radius) {
  const r = Math.round(radius); if (r < 1) return px; const n = 2 * r + 1, line = new Float32Array(size);
  for (const [along, across] of [[1, size], [size, 1], [1, size], [size, 1]]) for (let k = 0; k < size; k++) {
    let sum = 0; const at = k * across; for (let i = 0; i <= r && i < size; i++) sum += px[at + i * along];
    for (let i = 0; i < size; i++) { line[i] = sum / n; if (i + r + 1 < size) sum += px[at + (i + r + 1) * along]; if (i - r >= 0) sum -= px[at + (i - r) * along]; }
    for (let i = 0; i < size; i++) px[at + i * along] = line[i];
  }
  return px;
}
/** The light behind the wheels, the iris, the lens and the frost, white: { canvas, wide: its half side in radii of the open beam, across: the light at 24 places over the beam for each of 24 angles }. */
function mask(size, a, b, slide, soft, frost, iris) {
  const one = a && pointsOf(a), two = b && pointsOf(b), blurred = 0.007 + soft * 0.2 + frost ** 1.5 * 0.34, wide = 1.22 + blurred * 2.2, open = 1 - iris * 0.88, half = size / 2, px = [0, 1, 2].map(() => new Float32Array(size * size)), edge = 1.5 * wide / half;
  const look = (p, x, y, k) => { // the picture between its points, with a crisp edge when it is larger than its source
    const u = clamp((x + 1) * 0.5 * SOURCE - 0.5, 0, SOURCE - 1.001), v = clamp((y + 1) * 0.5 * SOURCE - 0.5, 0, SOURCE - 1.001), i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, at = (j * SOURCE + i) * 4 + k;
    return (p[at] * (1 - s) + p[at + 4] * s) * (1 - t) + (p[at + SOURCE * 4] * (1 - s) + p[at + SOURCE * 4 + 4] * s) * t;
  }, crisp = clamp(half / wide / 64, 1, 2.6);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = ((i + 0.5) / half - 1) * wide, y = ((j + 0.5) / half - 1) * wide, r = Math.hypot(x, y); if (r > 1) continue;
    const lamp = clamp((open - r) / edge) * (1 - 0.38 * r * r); if (!lamp) continue;
    // 2 pictures: the wheel stands between them.
    const second = b !== undefined && x > 1 - 2 * slide, cx = b === undefined ? x : second ? x - 2 + 2 * slide : x + 2 * slide, p = second ? two : one, name = second ? b : a, hole = b === undefined || Math.hypot(cx, y) < 0.985;
    for (let k = 0; k < 3; k++) { let v = !hole ? 0 : p ? look(p, cx, y, k) : 1; if (name && p) v = clamp((v - 0.5) * crisp + 0.5); px[k][j * size + i] = v * lamp; }
  }
  const same = !hasColour(one) && !hasColour(two), done = same ? [blur(px[0], size, blurred * half / wide / 1.6)] : px.map((p) => blur(p, size, blurred * half / wide / 1.6)), gain = 1 + soft * 0.35 + frost * 0.9;
  // The glow round bright light: a wide and weak copy.
  const glow = done.map((p) => blur(p.slice(), size, 0.09 * half / wide));
  const canvas = board(size), c = canvas.getContext("2d"), image = c.createImageData(size, size);
  for (let i = 0; i < size * size; i++) { const x = ((i % size) + 0.5) / half - 1, y = (Math.floor(i / size) + 0.5) / half - 1, end = clamp((1 - Math.hypot(x, y)) * 8); for (let k = 0; k < 3; k++) image.data[i * 4 + k] = (done[same ? 0 : k][i] * gain + glow[same ? 0 : k][i] * 0.16) * end * 255; image.data[i * 4 + 3] = 255; }
  c.putImageData(image, 0, 0);
  const across = Array.from({ length: 24 }, (_, n) => { const turn = (n / 24) * 2 * Math.PI, sums = new Float32Array(24), jump = Math.max(1, Math.floor(size / 64)); for (let j = 0; j < size; j += jump) for (let i = 0; i < size; i += jump) { const x = (i + 0.5) / half - 1, y = (j + 0.5) / half - 1, at = Math.floor(((x * Math.cos(turn) - y * Math.sin(turn)) * 0.5 + 0.5) * 24); if (at >= 0 && at < 24) sums[at] += done[0][j * size + i]; } const top = (Math.PI * size) / jump / 24 / 2 * (size / jump) / 24 * 7; return Array.from(sums, (s) => Math.min(1, Math.sqrt(s / top))); });
  return { canvas, wide, across };
}
const tinted = new WeakMap(), hasColour = (p) => { if (!p) return false; if (!tinted.has(p)) { let far = 0; for (let i = 0; i < p.length; i += 4) far += Math.max(p[i], p[i + 1], p[i + 2]) - Math.min(p[i], p[i + 1], p[i + 2]); tinted.set(p, far / (p.length / 4) > 0.03); } return tinted.get(p); };

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), mod = (x, n) => ((x % n) + n) % n, css = (c, a = 1) => `rgb(${c.map((x) => Math.round(clamp(x) * 255)).join(" ")} / ${a})`;
/** The factor of the shutter now, 0 to 1. */
export function flash({ strobe, closed }, time) {
  if (closed) return 0; if (!strobe) return 1; const t = time * strobe.hz, go = t - Math.floor(t), chance = Math.sin(Math.floor(t) * 127.1) * 43758.5;
  return { pulse: 0.5 - 0.5 * Math.cos(go * 2 * Math.PI), up: go, down: 1 - go, random: chance - Math.floor(chance) > 0.5 && go < 0.4 ? 1 : 0 }[strobe.wave] ?? (go < 0.35 ? 1 : 0);
}
/** The angles after `seconds` more, in turns or slots of a wheel: { gobo, prism, gobos, wheel }. The caller keeps them for each head, so a new speed makes no jump and Stop holds the angle. */
export const turned = (a, look, seconds) => ({ gobo: look.goboAngle !== undefined ? 0 : (a?.gobo ?? 0) + (look.goboTurn ?? 0) * seconds, prism: look.prismAngle !== undefined ? 0 : (a?.prism ?? 0) + (look.prismTurn ?? 0) * seconds, gobos: (a?.gobos ?? 0) + (look.gobosTurn ?? 0) * seconds, wheel: (a?.wheel ?? 0) + (look.wheelTurn ?? 0) * seconds });

/** What is in the light now: the 2 pictures and the 2 colours that stand in the gate, the angle and the facets. */
function now(look, angles, time) {
  const between = (list, at) => { const p = mod(at, list.length), i = Math.floor(p); return [list[i], list[(i + 1) % list.length], step(p - i, 16)]; };
  const [a, b, slide] = look.gobos ? between(look.gobos, angles?.gobos ?? 0) : look.half ? [look.gobo, look.gobo2, 0.5] : [look.gobo ?? null, undefined, 0], [first, second, part] = look.wheel ? between(look.wheel, angles?.wheel ?? 0) : look.colours?.length === 2 ? [...look.colours, 0.5] : [look.colours?.[0], undefined, 0];
  const rgb = look.rgb ?? [1, 0.97, 0.92], filter = (h) => (h ? hex(h).map((x, i) => x * rgb[i]) : rgb), one = filter(first), two = second && part ? filter(second) : null;
  return { a, b: slide ? b : undefined, slide, one: part === 1 ? filter(second) : one, two: part === 1 ? null : two, part, level: clamp(look.level ?? 1) * flash(look, time), turn: ((look.goboAngle ?? 0) + (angles?.gobo ?? 0) + (look.shake ? 0.035 * Math.sin(time * look.shake * 2 * Math.PI) : 0)) * 2 * Math.PI, facets: facetsOf(look, ((look.prismAngle ?? 0) + (angles?.prism ?? 0)) * 2 * Math.PI) };
}
/** Where a prism puts each picture, in radii: up to 5 in a ring, more with 1 in the middle, or all in a line. */
const facetsOf = ({ prism, linear }, turn) => { const n = Math.min(16, prism ?? 0); if (n < 2) return [[0, 0]]; if (linear) return Array.from({ length: n }, (_, i) => { const d = (i / (n - 1) - 0.5) * 2.6; return [d * Math.cos(turn), d * Math.sin(turn)]; }); const ring = n > 5 ? n - 1 : n, far = n > 5 ? 0.95 : 0.62; return [...(n > 5 ? [[0, 0]] : []), ...Array.from({ length: ring }, (_, i) => [far * Math.cos(turn + (i / ring) * 2 * Math.PI - Math.PI / 2), far * Math.sin(turn + (i / ring) * 2 * Math.PI - Math.PI / 2)])]; };
/** How much larger than `radius` the light is: a small zoom makes it narrow and bright. */
const spread = (look) => 0.4 + 1.2 * clamp(look.zoom ?? 0.5), power = (look) => clamp(1.12 - 0.5 * clamp(look.zoom ?? 0.5), 0, 1);
const maskOf = (look, n, size) => { const soft = step(clamp(Math.abs((look.focus ?? 0.5) - 0.5) * 2), 14), frost = step(clamp(look.frost ?? 0), 10), iris = step(clamp(look.iris ?? 0), 16), here = [n.a, n.b].map((x) => (x && pointsOf(x) ? 1 : 0)).join(""); const key = [size, `${n.a}`, `${n.b}`, n.slide, soft, frost, iris, here].join("|"); return [key, keep(masks, key, () => mask(size, n.a, n.b, n.slide, soft, frost, iris), 260)]; };

/** The light of a head on a surface, with its middle at `x`, `y`. `radius` is that of the open beam at the middle of the zoom. `flat` is 1 for a wall and less for a floor. `scale` is the points of the screen for 1 unit of the canvas. */
export function drawPool(c, x, y, radius, look, { flat = 1, angles, time = 0, scale = 1 } = {}) {
  const n = now(look, angles, time); if (n.level < 0.004 || Math.max(...n.one, ...(n.two ?? [0])) < 0.01) return;
  const r = radius * spread(look), size = [96, 192, 384].find((s) => s >= r * 2 * scale) ?? 512, [key, m] = maskOf(look, n, size), shade = (rgb) => rgb.map((v) => step(v, 24));
  const side = n.two ? step(mod(n.turn / 2 / Math.PI, 1), 48) : 0, one = shade(n.one), two = n.two && shade(n.two), picture = keep(tints, `${key}|${one}|${two}|${n.part}|${side}`, (old) => {
    const canvas = old ?? board(size); if (canvas.width !== size) canvas.width = canvas.height = size; const g = canvas.getContext("2d"); g.globalCompositeOperation = "copy"; g.drawImage(m.canvas, 0, 0); g.globalCompositeOperation = "multiply";
    if (two) { const t = -side * 2 * Math.PI, dx = Math.cos(t) * size / 2 / m.wide, dy = Math.sin(t) * size / 2 / m.wide, line = g.createLinearGradient(size / 2 - dx, size / 2 - dy, size / 2 + dx, size / 2 + dy), at = 1 - n.part; line.addColorStop(clamp(at - 0.05), css(one)); line.addColorStop(clamp(at + 0.05), css(two)); g.fillStyle = line; } else g.fillStyle = css(one);
    g.fillRect(0, 0, size, size); return canvas;
  }, 420);
  // The brightest light wins in each point, so orange on orange stays orange. The sum of them would be yellow.
  c.save(); c.translate(x, y); c.scale(1, flat); c.globalCompositeOperation = "lighten"; c.globalAlpha = clamp(n.level * power(look) * (n.facets.length > 1 ? Math.max(0.42, 1.7 / n.facets.length) : 1));
  const w = r * m.wide; for (const [dx, dy] of n.facets) { c.save(); c.translate(dx * r, dy * r); c.rotate(n.turn); c.drawImage(picture, -w, -w, w * 2, w * 2); c.restore(); }
  c.restore();
}
/** The beam in the haze from the lens to the middle of its light. `haze` is 0 to 1, and `lens` is the radius of the lens. The gobo makes bright and dark lines, and a prism makes 1 beam for each facet. */
export function drawShaft(c, from, to, radius, look, { flat = 1, angles, time = 0, haze = 0.5, lens = 3 } = {}) {
  const n = now(look, angles, time); if (n.level * haze < 0.004 || Math.max(...n.one, ...(n.two ?? [0])) < 0.01) return;
  const r = radius * spread(look), [, m] = maskOf(look, n, 96), way = Math.atan2(to[1] - from[1], to[0] - from[0]) + Math.PI / 2, side = [Math.cos(way), Math.sin(way)], lines = m.across[mod(Math.round((n.turn - way) / 2 / Math.PI * 24), 24)], alpha = clamp(n.level * haze * (0.5 + 0.5 * power(look)) / Math.sqrt(n.facets.length));
  const paint = (rgb) => { const g = c.createLinearGradient(...from, ...to); g.addColorStop(0, css(rgb, 1)); g.addColorStop(0.35, css(rgb, 0.42)); g.addColorStop(1, css(rgb, 0.1)); return g; }, one = paint(n.one), two = n.two && paint(n.two), cell = 2 / lines.length;
  c.save(); c.globalCompositeOperation = "lighter";
  for (const [dx, dy] of n.facets) { const end = [to[0] + dx * r, to[1] + dy * r * flat]; lines.forEach((light, i) => {
    if (light < 0.03) return; const a = -1 + i * cell, b = a + cell * 1.04, p = (o, k, w) => [o[0] + side[0] * k * w, o[1] + side[1] * k * w]; c.globalAlpha = alpha * light; c.fillStyle = two && (a + b) / 2 > 1 - 2 * n.part ? two : one;
    c.beginPath(); c.moveTo(...p(from, a, lens)); c.lineTo(...p(from, b, lens)); c.lineTo(...p(end, b, r * m.wide)); c.lineTo(...p(end, a, r * m.wide)); c.fill();
  }); }
  c.restore();
}
