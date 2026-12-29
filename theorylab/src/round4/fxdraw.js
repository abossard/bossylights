// Draws the pictures of an FX with layers on a 2D canvas: the points of a picture, the way of a movement, and the lights that he selected. Pure drawing: the caller gives the data.
import { css, fxNow } from "./model.js";

/** A picture as points, over the full canvas. */
export function drawPoints(c, w, h, pixels, columns, rows) {
  c.fillStyle = "#0d0b0a"; c.fillRect(0, 0, w, h); const dx = w / columns, dy = h / rows, gap = dx > 8 ? Math.min(1, dx * 0.12) : 0;
  for (let i = 0; i < columns * rows; i++) { const o = i * 4; if (pixels[o] + pixels[o + 1] + pixels[o + 2] < 8) continue; c.fillStyle = `rgb(${pixels[o]} ${pixels[o + 1]} ${pixels[o + 2]})`; c.fillRect((i % columns) * dx + gap / 2, Math.floor(i / columns) * dy + gap / 2, dx - gap, dy - gap); }
}
/** The way of a movement, with 4 heads on it. */
export function drawMove(c, w, h, move, beats) {
  c.fillStyle = "#0d0b0a"; c.fillRect(0, 0, w, h); const far = Math.min(h * 0.4, w * 0.2), way = (i, t) => { const [a, b] = fxNow({ ...move, i, of: 4, one: true }, t, [0, 0]); return [w / 2 + (a / 25) * far * (move.shape === "Line" ? Math.max(1, (w / h) * 0.6) : 1), h / 2 - (b / 25) * far]; };
  c.strokeStyle = "rgb(244 239 230 / 0.35)"; c.lineWidth = 1.5; c.beginPath(); for (let k = 0; k <= 48; k++) { const p = way(0, (k / 48) * move.beats); if (k) c.lineTo(...p); else c.moveTo(...p); } c.stroke();
  c.fillStyle = "#f4efe6"; for (let i = 0; i < 4; i++) { c.globalAlpha = i ? 0.6 : 1; c.beginPath(); c.arc(...way(i, beats), Math.max(2, h * 0.07), 0, 7); c.fill(); } c.globalAlpha = 1;
}
/** Where the picture of the lights is in a box of w x h: { x, y, dx, dy }. The points of a panel can be higher than wide, so a panel with few rows is easy to see. */
export function placeLights(w, h, columns, rows, panel) { const dx = Math.min((w * 0.96) / columns, ((h * 0.94) / rows) * (panel ? 1 : 1.6)), dy = Math.min((h * 0.94) / rows, dx * (panel ? 3 : 1)); return { x: (w - dx * columns) / 2, y: (h - dy * rows) / 2, dx, dy }; }
/** The lights of the selection. `cells`: for each cell { rgb, bars: [0 to 1], name } or undefined for an empty one. `arrange`: the empty cells show too, and `held` is the cell in his hand, `over` the cell under it. */
export function drawLights(c, w, h, { columns, rows, panel, cells, arrange, held, over }) {
  c.fillStyle = "#0b0a09"; c.fillRect(0, 0, w, h); const { x, y, dx, dy } = placeLights(w, h, columns, rows, panel), round = !panel && Math.min(dx, dy) > 9, small = Math.min(dx, dy);
  for (let i = 0; i < columns * rows; i++) {
    const cell = cells[i], left = x + (i % columns) * dx, top = y + Math.floor(i / columns) * dy; if (arrange) { c.strokeStyle = i === over ? "#f4efe6" : "#3a352f"; c.lineWidth = i === over ? 2 : 1; c.strokeRect(left + 1, top + 1, dx - 2, dy - 2); } if (!cell) continue;
    const bars = cell.bars?.some((v) => v !== null) ? cell.bars : [], low = bars.length && small > 14 ? Math.min(dy * 0.3, bars.length * dy * 0.12) : 0, name = round && small > 30 && cell.name, high = dy - low - (name ? dy * 0.2 : 0), lit = Math.max(...cell.rgb) > 0.02; c.globalAlpha = i === held ? 0.35 : 1;
    if (round) {
      const r = Math.min(dx, high) * 0.4, a = left + dx / 2, b = top + high / 2; if (lit) { const g = c.createRadialGradient(a, b, r * 0.4, a, b, r * 1.25); g.addColorStop(0, css(cell.rgb)); g.addColorStop(0.72, css(cell.rgb)); g.addColorStop(1, `rgb(${cell.rgb.map((v) => Math.round(v * 255)).join(" ")} / 0)`); c.fillStyle = g; c.beginPath(); c.arc(a, b, r * 1.25, 0, 7); c.fill(); }
      c.strokeStyle = "#6b6255"; c.lineWidth = 1; c.beginPath(); c.arc(a, b, r, 0, 7); c.stroke();
    } else { c.fillStyle = lit ? css(cell.rgb) : "#1a1815"; const gap = Math.min(2, dx * 0.12); c.fillRect(left + gap / 2, top + gap / 2, dx - gap, dy - gap - low); }
    if (low) bars.forEach((v, k) => { if (v === null) return; const t = top + dy - low + (k * low) / bars.length, tall = Math.max(2, (low / bars.length) * 0.6), wide = dx * 0.8; c.fillStyle = "#2b2722"; c.fillRect(left + dx * 0.1, t, wide, tall); c.fillStyle = BARS[k % BARS.length]; c.fillRect(left + dx * 0.1, t, wide * v, tall); });
    if (name) { c.fillStyle = "#c9c0b2"; c.font = `650 ${Math.min(13, dy * 0.15)}px Archivo, sans-serif`; c.textAlign = "center"; let t = name; while (t.length > 2 && c.measureText(t).width > dx * 0.94) t = `${t.slice(0, -2).trimEnd()}…`; c.fillText(t, left + dx / 2, top + high + dy * 0.14); }
    c.globalAlpha = 1;
  }
}
/** A panel with the other lights of the selection in a row below it. */
export function drawWith(c, w, h, look, extra) { if (!extra.length) return drawLights(c, w, h, look); const low = Math.min(h * 0.3, 90), part = (y, high, one) => { c.save(); c.translate(0, y); c.beginPath(); c.rect(0, 0, w, high); c.clip(); drawLights(c, w, high, one); c.restore(); }; part(0, h - low, look); part(h - low, low, { columns: extra.length, rows: 1, cells: extra }); }
/** The colours of the bars, in the order of the channels. */
export const BARS = ["#f4efe6", "#7fc4ff", "#ffb14a", "#b79cff", "#8fe08a"];
/** The number of the cell at a point of the picture, or null. */
export function cellAt(w, h, { columns, rows, panel }, px, py) { const { x, y, dx, dy } = placeLights(w, h, columns, rows, panel), c = Math.floor((px - x) / dx), r = Math.floor((py - y) / dy); return c >= 0 && r >= 0 && c < columns && r < rows ? r * columns + c : null; }
