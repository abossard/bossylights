// The picture of the rig.
import { createMemo, onCleanup, onMount, Show } from "solid-js";
import { light, shown, View } from "./parts.jsx";
import { drawPool, drawShaft } from "./beam.js";
import { spend } from "./load.js";
import { boardOf, headsOf, isDual, kindOf, lettersOf } from "./model.js";
import { tried } from "./cue-contents/edits.js";
import { bodies, change, cuesNow, isDeaf, onScreen, pick, pickGroup, preview, s, select, selected, set, show, stackNow, thing } from "./store.js";
import { peek } from "./things.js";
import { aimOf, endOf, faceFor, flatOf, onOf, panelSize, pivot, pointOf, sides } from "./room.js";

/** The rig as a picture: heads on the truss with their beams, lamps, bars and panels. A press selects, as everywhere. */
const stageLight = light;
function Picture(p) {
  let canvas, point = null, wide = 0; const spots = [], names = [];
  const draw = () => {
    const full = canvas.clientWidth, h = canvas.clientHeight, light = p.own || ((preview() || tried()) && !onScreen("preview")) ? shown : stageLight, one = closeOf(light, full, h), w = (wide = full - (one ? one.size + 12 : 0)); if (!full || !h) return; const dpr = Math.min(2, devicePixelRatio);
    if (canvas.width !== Math.round(full * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(full * dpr); canvas.height = Math.round(h * dpr); }
    const c = canvas.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalCompositeOperation = "source-over";
    c.fillStyle = "#0b0a09"; c.fillRect(0, 0, full, h); const floor = h * 0.86; c.fillStyle = "#151310"; c.fillRect(0, floor, w, h - floor); c.fillStyle = "#24211d"; c.fillRect(w * 0.04, h * 0.1, w * 0.92, 5);
    spots.length = 0; names.length = 0; const kind = kindOf, at = (f, x, y) => (f.spot ? [f.spot[0] * w, f.spot[1] * h] : [x, y]), top = show.fixtures.filter((f) => ["Moving head", "Effect", "Laser", "Strobe"].includes(kind(f))), ideas = bodies().filter((f) => f.group), washes = ideas.filter((f) => f.stand?.kind === "Wash"), stands = ideas.filter((f) => !f.wall && !washes.includes(f)), panels = [...show.fixtures.filter((f) => f.panel), ...ideas.filter((f) => f.wall)], haze = show.fixtures.filter((f) => kind(f) === "Haze"), low = show.fixtures.filter((f) => !top.includes(f) && !f.panel && !haze.includes(f));
    const rgb = (l, i, a = 1) => `rgb(${(l.rgb[i * 3] * 255) | 0} ${(l.rgb[i * 3 + 1] * 255) | 0} ${(l.rgb[i * 3 + 2] * 255) | 0} / ${a})`, sum = (l, i) => Math.max(l.rgb[i * 3], l.rgb[i * 3 + 1], l.rgb[i * 3 + 2]);
    // A name shows when it has room: first the one under the mouse, then the selected ones.
    const label = (f, x, y) => { names.push([f, x, y]); }, write = () => { const done = [], text = (f) => (f.group ? `${f.name}, no fixtures yet` : rank(f) === 2 && isDeaf(f) ? `${f.name}, no output` : f.name); c.font = "700 11px Archivo, sans-serif"; c.textAlign = "center"; for (const [f, x, low] of names.sort((a, b) => rank(b[0]) - rank(a[0]))) { const y = Math.min(h - 4, low); // With no room for the name, the number.
      let wide, px; const t = [text(f), f.no].find((t) => { if (!t) return false; wide = c.measureText(t).width / 2 + 5; px = Math.max(wide, Math.min(w - wide, x)); return rank(f) === 2 || !(walls.some(([a, b, e, g]) => px + wide > a && px - wide < a + e && y > b && y - 9 < b + g) || done.some(([a, b, n]) => Math.abs(a - px) < n + wide && Math.abs(b - y) < 13)); }); if (!t) continue; done.push([px, y, wide]); if (rank(f) === 2) { c.fillStyle = "#0b0a09"; c.fillRect(px - wide, y - 11, wide * 2, 15); } c.fillStyle = rank(f) ? "#f4efe6" : "#a89f91"; c.strokeStyle = "#0b0a09"; c.lineWidth = 3; c.lineJoin = "round"; c.strokeText(t, px, y); c.fillText(t, px, y); } };
    const picked = new Set([...s.sel, ...s.grp]), rank = (f) => (point === f.id ? 2 : picked.has(f.id) ? 1 : 0);
    const ring = (f, x, y, a, b) => { spots.push([f.id, x, y, a, b]); if (f.group || s.sel.includes(f.id)) { c.strokeStyle = picked.has(f.id) ? "#f4efe6" : "#6b6255"; c.lineWidth = 2; c.setLineDash(f.group ? [5, 4] : []); c.strokeRect(x - 4, y - 4, a + 8, b + 8); c.setLineDash([]); } if (!f.group && isDeaf(f)) { c.fillStyle = "#ff9233"; c.beginPath(); c.arc(x + a + 2, y - 2, 4.5, 0, 7); c.fill(); } };
    // The panels have the room between the lamps on the truss and those on the floor.
    const high = Math.max(h * 0.17, 24), walls = [], hall = show.room, wall4 = sides(hall), tall = (h * 0.69) / Math.max(1, ...hall.trusses.map((t) => t.y)), from = Math.max(h * 0.3, top.length + stands.length ? high + 42 : 0), free = Math.min(h * 0.36, h - from - (low.length + washes.length ? 72 : 24)); let under = 0;
    panels.forEach((f, n) => { // a panel with the shape of its pixels
      const l = light.get(f.id); if (!l) return; const [cols, rows] = boardOf(f), room = [(w * 0.72) / Math.min(2, panels.length), Math.max(12, free / Math.ceil(panels.length / 2))], long = cols / rows > 12, pw = room[0] * 0.95, ph0 = Math.min(room[1], long ? Math.max(rows * 9, 26) : (pw * rows) / cols), wide0 = long ? pw : Math.min(pw, (ph0 * cols) / rows);
      // With a place on the stage it has its real size there: the place is the middle of its lower side on the floor, of its top side on a truss, and its middle on a wall.
      const put = f.spot && ((p) => { const on = onOf(hall, p), size = panelSize(hall, [cols, rows], f.wide), a = (size[0] / hall.width) * 0.92 * w, b = Math.max(rows * 1.5, size[1] * tall); return [f.spot[0] * w - a / 2, f.spot[1] * h - b * (on === "floor" ? 1 : on.startsWith("truss") ? 0 : 0.5), a, b]; })(pointOf(hall, f.spot));
      const [x0, y0, wide, ph] = put || [w * 0.14 + (n % 2) * room[0] + (room[0] - wide0) / 2, from + Math.floor(n / 2) * (room[1] + 14), wide0, ph0], dx = wide / cols, dy = ph / rows;
      c.fillStyle = "#050504"; c.fillRect(x0 - 3, y0 - 3, wide + 6, ph + 6);
      for (let i = 0; i < cols * rows; i++) { c.fillStyle = sum(l, i) < 0.02 ? "#161412" : rgb(l, i); c.fillRect(x0 + (i % cols) * dx + dx * 0.1, y0 + Math.floor(i / cols) * dy + dy * 0.18, dx * 0.8, dy * 0.64); }
      walls.push([x0, y0, wide, ph]); if (!put) under = Math.max(under, y0 + ph); ring(f, x0, y0, wide, ph); label(f, x0 + wide / 2, y0 + ph + 17);
    });
    const smoke = haze.some((f) => sum(light.get(f.id) ?? { rgb: [0, 0, 0] }, 0) > 0.05) ? 1.5 : 1;
    // The beam of 1 lamp in the haze (narrower when many heads share the width), and its light on the floor, or on the wall when it looks up.
    // The wheel gives the colour here, so the light comes from the lamp before the wheel: each colour counts 1 time.
    const time = performance.now() / 1000, beamOf = (l, rgb, plain) => { const top = Math.max(...rgb); return { ...(plain ? {} : l.look), ...(plain ? { frost: 0.6 } : {}), strobe: undefined, closed: undefined, level: Math.min(1, top), rgb: rgb.map((v) => v / top) }; };
    // The end of a beam is where it is on the stage: on the floor, on a wall or in the air.
    const count = bodies().filter((f) => { const l = light.get(f.id); return l && !f.panel && Math.max(...l.rgb) > 0.02; }).length, power = Math.min(1, 0.3 + 5 / Math.max(1, count)); // many beams on 1 place are weaker, so their colours stay
    const goal = (f, x, y, way) => { const p = pointOf(hall, f.spot ?? [x / w, y / h]), on = onOf(hall, p), { hit, point } = endOf(hall, wall4, pivot(on, p), aimOf(on, way)), [a, b] = flatOf(hall, point); return [x + (a - (p[0] / hall.width) * 0.92 - 0.5) * w, b * h, hit]; };
    const cone = (f, x, y, l, rgb, way, plain, room = w) => { if (Math.max(...rgb) <= 0.02) return; const beam = lettersOf(f).includes("P"), look = beamOf(l, rgb, plain), [aim, end, hit] = goal(f, x, y, beam ? way : f.face ?? faceFor(onOf(hall, pointOf(hall, f.spot ?? [x / w, y / h])))), flat = hit === "floor" ? 0.3 : 1, wide = Math.min(beam ? w * 0.05 : w * 0.06, h * 0.14, Math.max(room, 12)), o = { flat, angles: l.angles, time, scale: dpr, haze: 0.3 * smoke * Math.min(1, 0.2 + room / (w * 0.06)), lens: Math.min(3, room / 8) };
      drawShaft(c, [x, y], [aim, end], wide, look, o); if (hit) drawPool(c, aim, end, wide, { ...look, level: look.level * power }, o); };
    const three = (l, i) => [l.rgb[i * 3], l.rgb[i * 3 + 1], l.rgb[i * 3 + 2]];
    const row = (list, y0) => { list.forEach((f, n) => {
      const l = light.get(f.id); if (!l) return; const room = (w * 0.84) / list.length, [x, y] = at(f, w * 0.08 + room * (n + 0.5), y0), size = Math.max(9, Math.min(20, h * 0.05, (w * 0.7) / list.length / 2)), heads = headsOf(f);
      if (f.group) { const step = Math.min(size * 2.6, (room * 0.8) / heads), left = x - (step * (heads - 1)) / 2; for (let i = 0; i < heads; i++) { cone(f, left + i * step, y, l, three(l, i), l.way[i] ?? [50, 50], false, step); c.beginPath(); c.arc(left + i * step, y - size * 0.25, size * 0.5, 0, 7); c.fillStyle = sum(l, i) < 0.02 ? "#1a1815" : rgb(l, i); c.fill(); c.strokeStyle = "#6b6255"; c.lineWidth = 1; c.stroke(); } ring(f, left - size, y - size, step * (heads - 1) + size * 2, size * 1.5); label(f, x, y + size + 14); return; }
      const bright = Math.max(...Array.from({ length: heads }, (_, i) => sum(l, i)));
      if (bright > 0.02) { const all = [0, 1, 2].map((i) => Array.from({ length: heads }, (_, k) => l.rgb[k * 3 + i]).reduce((a, b) => a + b, 0) / heads); if (heads > 1 || isDual(f)) cone(f, x, y, l, all, l.way[0], true, room); if (heads === 1) cone(f, x, y, l, l.lamp, l.way[0], false, room); }
      c.fillStyle = "#2f2b26"; c.fillRect(x - size * 0.8, y - size, size * 1.6, size * 1.5);
      if (heads > 1) { const across = Math.ceil(Math.sqrt(heads * 1.4)), d = (size * 1.4) / across; for (let i = 0; i < heads; i++) { c.fillStyle = sum(l, i) < 0.02 ? "#1a1815" : rgb(l, i); c.fillRect(x - size * 0.7 + (i % across) * d, y - size * 0.85 + Math.floor(i / across) * d, d * 0.8, d * 0.8); } }
      else { c.beginPath(); c.arc(x, y - size * 0.25, size * 0.5, 0, 7); c.fillStyle = bright < 0.02 ? "#1a1815" : rgb(l, 0); c.fill(); }
      ring(f, x - size * 0.8, y - size, size * 1.6, size * 1.5); label(f, x, y - size - 9 < 12 ? y + size + 14 : y - size - 9);
    }); };
    row([...top, ...stands], high); row([...low, ...washes], Math.max(h * 0.74, Math.min(h - 30, under + 40)));
    haze.forEach((f, n) => { const [x, y] = at(f, 26 + n * 110, floor + (h - floor) / 2 - 5); c.fillStyle = sum(light.get(f.id) ?? { rgb: [0, 0, 0] }, 0) > 0.05 ? "#9aa3a8" : "#2f2b26"; c.fillRect(x, y - 6, 30, 14); ring(f, x, y - 6, 30, 14); label(f, x + 15, y + 20 > h ? y - 10 : y + 20); });
    write(); if (one) near(c, full, h, dpr, one, time);
    if (s.blackout && !p.own) { c.font = "800 26px 'Big Shoulders Display', sans-serif"; c.textAlign = "center"; c.fillStyle = "#ff4a3d"; c.fillText("Blackout", w / 2, h * 0.62); }
  };
  // The beam of a selected fixture as he sees it on a wall, when it has light with a gobo or a prism. It stands beside the picture, so it covers nothing, and only a wide picture has the room for it.
  const closeOf = (light, full, h) => { const size = Math.min(h - 12, full * 0.26, 260), f = size >= 90 && full > h * 2.6 && full > size * 4.5 && !(s.blackout && !p.own) && selected().find((x) => { const l = light.get(x.id), look = l?.look; return look && headsOf(x) === 1 && Math.max(...l.lamp) > 0.01 && (look.gobo || look.gobos || look.prism || look.half || look.unknown); }); return f ? { f, l: light.get(f.id), size } : null; };
  const near = (c, full, h, dpr, { f, l, size }, time) => {
    const x = full - size - 6, y = (h - size) / 2, lit = Math.max(...l.lamp), far = Math.min(4, l.look.prism ? 1.9 : 1.15) * Math.max(1, 0.4 + 1.2 * (l.look.zoom ?? 0.5));
    c.globalCompositeOperation = "source-over"; c.fillStyle = "#1b1916"; c.fillRect(x, y, size, size); c.save(); c.beginPath(); c.rect(x, y, size, size); c.clip(); drawPool(c, x + size / 2, y + size / 2 + 8, (size * 0.42) / far, { ...l.look, strobe: undefined, closed: undefined, level: Math.min(1, lit * 1.15), rgb: l.lamp.map((v) => v / lit) }, { angles: l.angles, time, scale: dpr }); c.restore();
    c.strokeStyle = "#6b6255"; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1); c.font = "700 11px Archivo, sans-serif"; c.textAlign = "left"; const write = (text, dy, ink) => { let t = text; if (c.measureText(t).width > size - 14) { while (t && c.measureText(`${t}…`).width > size - 14) t = t.slice(0, -1); t += "…"; } c.fillStyle = ink; c.fillText(t, x + 7, y + dy); };
    write(f.name, 16, "#f4efe6"); if (l.look.unknown) write(`${l.look.unknown}, no picture`, size - 8, "#a89f91");
  };
  onMount(() => { let raf = requestAnimationFrame(function loop() { spend(p.own ? "Preview" : "Rig", draw); raf = requestAnimationFrame(loop); }); onCleanup(() => cancelAnimationFrame(raf)); });
  const hitAt = (e) => { const b = canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; return spots.findLast(([, a, t, w, h]) => x > a - 6 && x < a + w + 6 && y > t - 6 && y < t + h + 6); };
  const down = (e) => {
    const hit = hitAt(e); if (!hit) { if (!e.shiftKey && !e.metaKey) select([]); return; }
    if (thing(hit[0]).group) pickGroup(hit[0], e); else pick(hit[0], e); if (!s.arrange || p.own || hit[0] === "all") return;
    // Arrange: the fixture goes to its real place in the picture.
    const b = canvas.getBoundingClientRect(), f = thing(hit[0]), lamp = !f.panel && !f.wall && kindOf(f) !== "Haze", panel = f.panel || f.wall, down = (on) => (on === "floor" ? 1 : on.startsWith("truss") ? 0 : 0.5), off = [e.clientX - b.left - hit[1] - (lamp || panel ? hit[3] / 2 : 0), e.clientY - b.top - hit[2] - (lamp ? hit[4] / 1.5 : panel ? hit[4] * (f.spot ? down(onOf(show.room, pointOf(show.room, f.spot))) : 0.5) : 6)]; canvas.setPointerCapture(e.pointerId);
    const move = (m) => change("Arrange the rig", (d) => { [...d.fixtures, ...d.groups].find((x) => x.id === f.id).spot = [...[(m.clientX - off[0] - b.left) / wide, (m.clientY - off[1] - b.top) / b.height].map((x) => Math.max(0.02, Math.min(0.96, x))), ...(f.spot?.slice(2) ?? [])]; }), up = () => { canvas.removeEventListener("pointermove", move); canvas.removeEventListener("pointerup", up); };
    canvas.addEventListener("pointermove", move); canvas.addEventListener("pointerup", up);
  };
  return <canvas ref={canvas} data-arrange={s.arrange && !p.own ? "" : undefined} aria-label={p.name} onPointerDown={down} onPointerMove={(e) => { point = hitAt(e)?.[0] ?? null; }} onPointerLeave={() => { point = null; }} />;
}
export const Rig = () => (
    <View name="Rig" flush reading={(preview() || tried()) && !onScreen("preview") ? `Preview of ${stackNow().name}, cue ${cuesNow()[0] + 1}` : ""} tools={<button type="button" class="b-small" aria-pressed={s.arrange} onClick={() => set("arrange", !s.arrange)} title="Drag each fixture in the picture to its position on the stage">Arrange fixtures</button>}>
      <div class="b-rig"><Picture name="The rig" /></div></View>
);
/** The light of the button, the cue or the thing that he selected, before the press. It never goes to the output. */
export const Preview = () => { const now = createMemo(peek); return (
  <View name="Preview" flush reading={now() ? `${now().name}${now().cue ? `, cue ${now().cue}` : ""}${now().unlit ? ", shown in white" : ""}${now().x?.level < 100 ? `, level ${now().x.level}` : ""}` : ""}>
    <Show when={now()} fallback={<p class="b-none b-inset">Right-click a button, or select a cue or a thing in the Library, to see its light here. It does not go to the output.</p>}><div class="b-rig b-preview-rig"><Picture own name="Preview" /></div></Show></View>
); };
