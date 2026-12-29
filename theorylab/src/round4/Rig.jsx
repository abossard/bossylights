// The picture of the rig.
import { onCleanup, onMount } from "solid-js";
import { light, shown, View } from "./parts.jsx";
import { boardOf, headsOf, kindOf } from "./model.js";
import { bodies, change, cuesNow, isDeaf, pick, pickGroup, preview, s, select, set, show, stackNow, thing } from "./store.js";

/** The rig as a picture: heads on the truss with their beams, lamps, bars and panels. A press selects, as everywhere. */
const stageLight = light;
export function Rig() {
  let canvas, point = null; const spots = [], names = [];
  const draw = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; const dpr = Math.min(2, devicePixelRatio);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = w * dpr; canvas.height = h * dpr; }
    const c = canvas.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalCompositeOperation = "source-over";
    c.fillStyle = "#0b0a09"; c.fillRect(0, 0, w, h); const floor = h * 0.86; c.fillStyle = "#151310"; c.fillRect(0, floor, w, h - floor); c.fillStyle = "#24211d"; c.fillRect(w * 0.04, h * 0.1, w * 0.92, 5);
    spots.length = 0; names.length = 0; const light = preview() ? shown : stageLight, kind = kindOf, at = (f, x, y) => (f.spot ? [f.spot[0] * w, f.spot[1] * h] : [x, y]), top = show.fixtures.filter((f) => ["Moving head", "Effect", "Laser", "Strobe"].includes(kind(f))), ideas = bodies().filter((f) => f.group), washes = ideas.filter((f) => f.stand?.kind === "Wash"), stands = ideas.filter((f) => !f.wall && !washes.includes(f)), panels = [...show.fixtures.filter((f) => f.panel), ...ideas.filter((f) => f.wall)], haze = show.fixtures.filter((f) => kind(f) === "Haze"), low = show.fixtures.filter((f) => !top.includes(f) && !f.panel && !haze.includes(f));
    const rgb = (l, i, a = 1) => `rgb(${(l.rgb[i * 3] * 255) | 0} ${(l.rgb[i * 3 + 1] * 255) | 0} ${(l.rgb[i * 3 + 2] * 255) | 0} / ${a})`, sum = (l, i) => Math.max(l.rgb[i * 3], l.rgb[i * 3 + 1], l.rgb[i * 3 + 2]);
    // A name shows when it has room: first the one under the mouse, then the selected ones.
    const label = (f, x, y) => { names.push([f, x, y]); }, write = () => { const done = [], text = (f) => (f.group ? `${f.name}, no fixtures yet` : rank(f) === 2 && isDeaf(f) ? `${f.name}, no output` : f.name); c.font = "700 11px Archivo, sans-serif"; c.textAlign = "center"; for (const [f, x, y] of names.sort((a, b) => rank(b[0]) - rank(a[0]))) { // With no room for the name, the number.
      let wide, px; const t = [text(f), f.no].find((t) => { if (!t) return false; wide = c.measureText(t).width / 2 + 5; px = Math.max(wide, Math.min(w - wide, x)); return rank(f) === 2 || !(walls.some(([a, b, e, g]) => px + wide > a && px - wide < a + e && y > b && y - 9 < b + g) || done.some(([a, b, n]) => Math.abs(a - px) < n + wide && Math.abs(b - y) < 13)); }); if (!t) continue; done.push([px, y, wide]); if (rank(f) === 2) { c.fillStyle = "#0b0a09"; c.fillRect(px - wide, y - 11, wide * 2, 15); } c.fillStyle = rank(f) ? "#f4efe6" : "#a89f91"; c.fillText(t, px, y); } };
    const rank = (f) => (point === f.id ? 2 : s.sel.includes(f.id) || s.grp.includes(f.id) ? 1 : 0);
    const ring = (f, x, y, a, b) => { spots.push([f.id, x, y, a, b]); if (f.group || s.sel.includes(f.id)) { c.strokeStyle = s.sel.includes(f.id) || s.grp.includes(f.id) ? "#f4efe6" : "#6b6255"; c.lineWidth = 2; c.setLineDash(f.group ? [5, 4] : []); c.strokeRect(x - 4, y - 4, a + 8, b + 8); c.setLineDash([]); } if (!f.group && isDeaf(f)) { c.fillStyle = "#ff9233"; c.beginPath(); c.arc(x + a + 2, y - 2, 4.5, 0, 7); c.fill(); } };
    // The panels have the room between the lamps on the truss and those on the floor.
    const high = Math.max(h * 0.17, 24), walls = [], from = Math.max(h * 0.3, top.length + stands.length ? high + 42 : 0), free = Math.min(h * 0.36, h - from - (low.length + washes.length ? 72 : 24)); let under = 0;
    panels.forEach((f, n) => { // a panel with the shape of its pixels
      const l = light.get(f.id); if (!l) return; const [cols, rows] = boardOf(f), room = [(w * 0.72) / Math.min(2, panels.length), Math.max(12, free / Math.ceil(panels.length / 2))], long = cols / rows > 12, pw = room[0] * 0.95, ph = Math.min(room[1], long ? Math.max(rows * 9, 26) : (pw * rows) / cols), wide = long ? pw : Math.min(pw, (ph * cols) / rows);
      const [x0, y0] = at(f, w * 0.14 + (n % 2) * room[0] + (room[0] - wide) / 2, from + Math.floor(n / 2) * (room[1] + 14)), dx = wide / cols, dy = ph / rows;
      c.fillStyle = "#050504"; c.fillRect(x0 - 3, y0 - 3, wide + 6, ph + 6);
      for (let i = 0; i < cols * rows; i++) { c.fillStyle = sum(l, i) < 0.02 ? "#161412" : rgb(l, i); c.fillRect(x0 + (i % cols) * dx + dx * 0.1, y0 + Math.floor(i / cols) * dy + dy * 0.18, dx * 0.8, dy * 0.64); }
      walls.push([x0, y0, wide, ph]); under = Math.max(under, y0 + ph); ring(f, x0, y0, wide, ph); label(f, x0 + wide / 2, y0 + ph + 17);
    });
    const smoke = haze.some((f) => sum(light.get(f.id) ?? { rgb: [0, 0, 0] }, 0) > 0.05) ? 1.5 : 1;
    // The beam and the pool of light of 1 lamp.
    const cone = (x, y, head, way, beam) => { if (Math.max(...head) <= 0.02) return; c.globalCompositeOperation = "lighter"; const col = (a) => `rgb(${head.map((v) => (v * 255) | 0).join(" ")} / ${a})`;
      const aim = beam ? x + ((way[0] - 50) / 50) * w * 0.42 : x, end = beam ? floor - ((way[1] - 50) / 50) * h * 0.3 : y + h * 0.3, wide = beam ? w * 0.035 : w * 0.07, g = c.createLinearGradient(x, y, aim, end); g.addColorStop(0, col(Math.min(1, 0.55 * smoke))); g.addColorStop(1, col(0.03));
      c.fillStyle = g; c.beginPath(); c.moveTo(x - 3, y); c.lineTo(x + 3, y); c.lineTo(aim + wide, end); c.lineTo(aim - wide, end); c.fill();
      const pool = c.createRadialGradient(aim, end, 0, aim, end, wide * 1.7); pool.addColorStop(0, col(0.5)); pool.addColorStop(1, col(0)); c.fillStyle = pool; c.fillRect(aim - wide * 2, end - wide, wide * 4, wide * 2); c.globalCompositeOperation = "source-over"; };
    const three = (l, i) => [l.rgb[i * 3], l.rgb[i * 3 + 1], l.rgb[i * 3 + 2]];
    const row = (list, y0, beam) => { list.forEach((f, n) => {
      const l = light.get(f.id); if (!l) return; const room = (w * 0.84) / list.length, [x, y] = at(f, w * 0.08 + room * (n + 0.5), y0), size = Math.max(9, Math.min(20, h * 0.05, (w * 0.7) / list.length / 2)), heads = headsOf(f);
      if (f.group) { const step = Math.min(size * 2.6, (room * 0.8) / heads), left = x - (step * (heads - 1)) / 2; for (let i = 0; i < heads; i++) { cone(left + i * step, y, three(l, i), l.way[i] ?? [50, 50], beam); c.beginPath(); c.arc(left + i * step, y - size * 0.25, size * 0.5, 0, 7); c.fillStyle = sum(l, i) < 0.02 ? "#1a1815" : rgb(l, i); c.fill(); c.strokeStyle = "#6b6255"; c.lineWidth = 1; c.stroke(); } ring(f, left - size, y - size, step * (heads - 1) + size * 2, size * 1.5); label(f, x, y + size + 14); return; }
      const bright = Math.max(...Array.from({ length: heads }, (_, i) => sum(l, i)));
      if (bright > 0.02) cone(x, y, [0, 1, 2].map((i) => Array.from({ length: heads }, (_, k) => l.rgb[k * 3 + i]).reduce((a, b) => a + b, 0) / heads), l.way[0], beam);
      c.fillStyle = "#2f2b26"; c.fillRect(x - size * 0.8, y - size, size * 1.6, size * 1.5);
      if (heads > 1) { const across = Math.ceil(Math.sqrt(heads * 1.4)), d = (size * 1.4) / across; for (let i = 0; i < heads; i++) { c.fillStyle = sum(l, i) < 0.02 ? "#1a1815" : rgb(l, i); c.fillRect(x - size * 0.7 + (i % across) * d, y - size * 0.85 + Math.floor(i / across) * d, d * 0.8, d * 0.8); } }
      else { c.beginPath(); c.arc(x, y - size * 0.25, size * 0.5, 0, 7); c.fillStyle = bright < 0.02 ? "#1a1815" : rgb(l, 0); c.fill(); }
      ring(f, x - size * 0.8, y - size, size * 1.6, size * 1.5); label(f, x, y - size - 9 < 12 ? y + size + 14 : y - size - 9);
    }); };
    row([...top, ...stands], high, true); row([...low, ...washes], Math.max(h * 0.74, Math.min(h - 30, under + 40)), false);
    haze.forEach((f, n) => { const [x, y] = at(f, 26 + n * 110, floor + (h - floor) / 2 - 5); c.fillStyle = sum(light.get(f.id) ?? { rgb: [0, 0, 0] }, 0) > 0.05 ? "#9aa3a8" : "#2f2b26"; c.fillRect(x, y - 6, 30, 14); ring(f, x, y - 6, 30, 14); label(f, x + 15, y + 20 > h ? y - 10 : y + 20); });
    write();
    if (s.blackout) { c.font = "800 26px 'Big Shoulders Display', sans-serif"; c.textAlign = "center"; c.fillStyle = "#ff4a3d"; c.fillText("Blackout", w / 2, h * 0.62); }
  };
  onMount(() => { let raf = requestAnimationFrame(function loop() { draw(); raf = requestAnimationFrame(loop); }); onCleanup(() => cancelAnimationFrame(raf)); });
  const hitAt = (e) => { const b = canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; return spots.findLast(([, a, t, w, h]) => x > a - 6 && x < a + w + 6 && y > t - 6 && y < t + h + 6); };
  const down = (e) => {
    const hit = hitAt(e); if (!hit) { if (!e.shiftKey && !e.metaKey) select([]); return; }
    if (thing(hit[0]).group) pickGroup(hit[0], e); else pick(hit[0], e); if (!s.arrange || hit[0] === "all") return;
    // Arrange: the fixture goes to its real place in the picture.
    const b = canvas.getBoundingClientRect(), f = thing(hit[0]), lamp = !f.panel && !f.wall && kindOf(f) !== "Haze", off = [e.clientX - b.left - hit[1] - (lamp ? hit[3] / 2 : 0), e.clientY - b.top - hit[2] - (lamp ? hit[4] / 1.5 : kindOf(f) === "Haze" ? 6 : 0)]; canvas.setPointerCapture(e.pointerId);
    const move = (m) => change("Arrange the rig", (d) => { [...d.fixtures, ...d.groups].find((x) => x.id === f.id).spot = [(m.clientX - off[0] - b.left) / b.width, (m.clientY - off[1] - b.top) / b.height].map((x) => Math.max(0.02, Math.min(0.96, x))); }), up = () => { canvas.removeEventListener("pointermove", move); canvas.removeEventListener("pointerup", up); };
    canvas.addEventListener("pointermove", move); canvas.addEventListener("pointerup", up);
  };
  return (
    <View name="Rig" flush reading={preview() ? `Preview of ${stackNow().name}, cue ${cuesNow()[0] + 1}` : ""} tools={<button type="button" class="b-small" aria-pressed={s.arrange} onClick={() => set("arrange", !s.arrange)} title="Drag each fixture in the picture to its position on the stage">Arrange fixtures</button>}>
      <div class="b-rig"><canvas ref={canvas} data-arrange={s.arrange ? "" : undefined} aria-label="The rig" onPointerDown={down} onPointerMove={(e) => { point = hitAt(e)?.[0] ?? null; }} onPointerLeave={() => { point = null; }} /></div></View>
  );
}
