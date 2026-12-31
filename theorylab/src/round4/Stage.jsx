// The widgets of the stage: the fixtures, the room, and the details of a place.
import { createEffect, createMemo, createRoot, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import "./stage.css";
import { beat, brightOf, Choice, Edit, item, Name, Entry, light, lightOf, shown, Slide, View } from "./parts.jsx";
import { drawPool } from "./beam.js";
import { spend } from "./load.js";
import { boardOf, headsOf, isDual, kindOf, nameOf, typeName } from "./model.js";
import { camera, faceFor, LIMITS, nameOfSurface, pivot, pointAt, REACH, sides, surfaces, VIEWS, minus } from "./room.js";
import { beamOf, drawAim, drawHaze, drawPerson, drawHead, drawLamp, drawNames, drawPanel, drawRoom, drawSpot, drawStand, drawTruss, markSide, WIDTH } from "./room-draw.js";
import { addTruss, aim, aimed, carried, changeRoom, chosenThing, chosenThings, clearPlace, FACE, heads, high, home, how, mates, moves, moveTo, pivots, placeAll, placed, placeOf, planStage, putStage, removeTruss, room, setFace, setHigh, setHow, setPanel, setPoint, setView, spaceEvenly, storeAim, view, waiting } from "./stage-store.js";
import { dragThing, holdThing, target } from "./things.js";
import { Groups, Pal } from "./values.jsx";
import { cuesNow, hits, holding, isDeaf, nameOfHand, pick, pickGroup, preview, renamePalette, s, select, set, show, stackNow, thing, usePalette } from "./store.js";

const LED = (rgb, i) => { const c = [0, 1, 2].map((k) => rgb[i * 3 + k]); return Math.max(...c) > 0.02 ? `rgb(${c.map((x) => (x * 255) | 0).join(" ")})` : null; };
/** Does it send its beams to all sides? The library has no word for it, so the name says it. */
const round = (f) => !f.group && !f.panel && /ball|flower|derby|butterfly|sphere/i.test(typeName(f));
const chosen = (f) => (f.group ? s.grp.includes(f.id) : s.sel.includes(f.id)), take = (f, e, list) => (f.group ? pickGroup(f.id, e) : pick(f.id, e, list));

/** Is this place in a form with 4 corners, or some points beside it? */
const onForm = (form, x, y) => { let side = 0, near = false; form.forEach(([a, b], i) => { const [c, d] = form[(i + 1) % 4], dx = c - a, dy = d - b, k = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1))); side += Math.sign(dx * (y - b) - dy * (x - a)); near ||= Math.hypot(a + dx * k - x, b + dy * k - y) < 5; }); return near || Math.abs(side) === 4; };

// ---- the room
export function Stage() {
  const [bar, setBar] = createSignal(false); let canvas, box = null, over = null, spots = [], eye = null, now = null, back = null, backKey = "", slow = 0, last = 0, sharp = 2; const free = { ...VIEWS.Free };
  const goal = () => (view() === "Free" ? free : VIEWS[view()]), all = createMemo(() => sides(room()));
  /** The eye goes to a new view in a moment, so he sees how the views belong together. */
  const step = (dt) => { const to = goal(); if (!now) return (now = { near: 1, ...to }); const k = 1 - Math.exp(-dt * 9); for (const x of ["around", "up", "open", "near"]) { const d = (to[x] ?? 1) - now[x]; now[x] = Math.abs(d) < 0.01 ? (to[x] ?? 1) : now[x] + d * k; } };
  /** What the light of a fixture does now: a list of [beam, look, how wide, the size of its lens]. */
  const beamsOf = (x, l, r, wall) => {
    const { f, on } = x, n = headsOf(f), out = [], look = (rgb, plain) => { const top = Math.max(...rgb); return top <= 0.02 ? null : { ...(plain ? { frost: 0.6 } : l.look), strobe: undefined, closed: undefined, level: Math.min(1, top) * (plain ? 0.5 : 0.9), rgb: rgb.map((v) => v / top) }; }, add = (from, way, rgb, plain, wide, lens) => { const k = look(rgb, plain); if (k) out.push([beamOf(r, wall, on, from, way), k, wide, lens]); }, rgb = (i) => [0, 1, 2].map((k) => l.rgb[i * 3 + k]), mean = () => [0, 1, 2].map((k) => { let t = 0; for (let i = 0; i < n; i++) t += l.rgb[i * 3 + k]; return t / n; });
    if (f.panel || f.wall || kindOf(f) === "Haze") return out; if (f.group) { pivots(x).forEach((from, i) => add(from, l.way[i] ?? [50, 50], rgb(i))); return out; }
    const [from] = pivots(x), way = moves(f) ? l.way[0] : x.face ?? faceFor(on);
    // A ball or a flower sends 1 narrow beam from each of its lamps to all sides.
    if (n > 1 && n <= 24 && round(f)) { for (let i = 0; i < n; i++) { const a = i * 2.4 + (l.angles?.gobo ?? 0), k = 8 + 26 * Math.sqrt((i + 0.5) / n); add(from, [way[0] + Math.cos(a) * k, way[1] + Math.sin(a) * k], rgb(i).map((v) => v * 0.8), false, 0.06, 0.03); } return out; }
    if (n > 1 || isDual(f) || !moves(f)) add(from, way, mean(), true, moves(f) ? 0.22 : 0.42); if (n === 1 && moves(f)) add(from, way, l.lamp); return out;
  };
  const draw = (time) => {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; const dt = Math.min(0.1, (time - last) / 1000); last = time;
    // When the pictures come too late for some time, each one has fewer points.
    slow = dt > 0.024 ? slow + 1 : Math.max(0, slow - 2); if (slow > 40 && sharp > 1) { sharp = Math.max(1, sharp - 0.5); slow = 0; }
    const dpr = Math.min(sharp, devicePixelRatio), W = Math.round(w * dpr), H = Math.round(h * dpr); if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; } step(dt);
    const r = room(), wall = all(), cam = (eye = camera(r, now, w, h)), c = canvas.getContext("2d"), of = preview() ? shown : light, list = placed(), move = carried(), key = JSON.stringify([W, H, now, r]);
    if (key !== backKey) { backKey = key; back ??= document.createElement("canvas"); back.width = W; back.height = H; const b = back.getContext("2d"); b.setTransform(dpr, 0, 0, dpr, 0, 0); drawRoom(b, cam, r, wall); }
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = "source-over"; c.drawImage(back, 0, 0); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const items = list.map((x) => ({ ...x, l: of.get(x.f.id) })).filter((x) => x.l).map((x) => ({ ...x, far: cam.see(x.at)[2], beams: beamsOf(x, x.l, r, wall) })).sort((a, b) => b.far - a.far), count = items.reduce((n, x) => n + x.beams.length, 0), smoke = items.some((x) => kindOf(x.f) === "Haze" && Math.max(...x.l.rgb) > 0.05) ? 1.5 : 1, seconds = time / 1000, lit = items.filter((x) => x.beams.length).length, haze = 0.3 * smoke * Math.min(1, 0.5 + 6 / Math.max(1, count)), bright = Math.min(1, 0.3 + 5 / Math.max(1, lit)), names = [], found = [];
    if (move?.target && wall[move.target.on]) markSide(c, cam, wall[move.target.on]);
    for (const x of items) { const o = { angles: x.l.angles, time: seconds, scale: dpr }; for (const [beam, look, wide = WIDTH] of x.beams) drawSpot(c, cam, wall, beam, { ...look, level: look.level * bright }, o, wide); if (x.f.panel || x.f.wall) { const n = x.l.rgb.length / 3, sum = [0, 0, 0]; for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) sum[k] += x.l.rgb[i * 3 + k] / n; const top = Math.max(...sum); if (top > 0.02) for (const at of [-0.4, -0.2, 0, 0.2, 0.4]) { const from = [x.at[0] + at * x.size[0], Math.max(0.5, x.at[1]), x.at[2] + 0.1]; drawSpot(c, cam, wall, { ...beamOf(r, wall, "floor", from, [50, -8]) }, { frost: 1, level: Math.min(1, top) * 0.24, rgb: sum.map((v) => v / top) }, o, 0.5); } } }
    r.trusses.forEach((t, i) => drawTruss(c, cam, r, t, move?.target?.on === `truss ${i}`));
    for (const x of items) {
      const { f, at, on, l } = x, lifted = move?.ids.includes(f.id); c.globalAlpha = lifted ? 0.35 : 1; let hit;
      if (f.panel || f.wall) { const e = drawPanel(c, cam, f.id, on, at, x.size, boardOf(f), l.rgb), xs = e.map((p) => p[0]), ys = e.map((p) => p[1]), a = Math.min(...xs), b = Math.min(...ys); hit = [a, b, Math.max(...xs) - a, Math.max(...ys) - b, e]; }
      else if (kindOf(f) === "Haze") { const p = cam.see([at[0], at[1] + 0.15, at[2]]), k = Math.max(7, p[3] * 0.16), on = Math.max(...l.rgb) > 0.05; if (on) for (let i = 0; i < 4; i++) { const t = (seconds * 0.25 + i / 4) % 1, q = cam.see([at[0] + t * 0.8, 0.3 + t * 1.2, at[2]]), g = c.createRadialGradient(q[0], q[1], 0, q[0], q[1], k * (1 + t * 4)); g.addColorStop(0, `rgb(190 198 204 / ${0.22 * (1 - t)})`); g.addColorStop(1, "rgb(190 198 204 / 0)"); c.fillStyle = g; c.beginPath(); c.arc(q[0], q[1], k * (1 + t * 4), 0, 7); c.fill(); } c.fillStyle = on ? "#9aa3a8" : "#38332c"; c.strokeStyle = "#6b6255"; c.lineWidth = 1; c.fillRect(p[0] - k, p[1] - k * 0.6, k * 2, k * 1.2); c.strokeRect(p[0] - k, p[1] - k * 0.6, k * 2, k * 1.2); hit = [p[0] - k, p[1] - k * 0.6, k * 2, k * 1.2]; }
      else { if (on === "floor" && at[1] > 0.1) drawStand(c, cam, at); const got = pivots(x).map((from, i) => (f.group || (moves(f) && !round(f)) ? drawHead(c, cam, [from[0] - (pivot(on, at)[0] - at[0]), from[1] - (pivot(on, at)[1] - at[1]), from[2] - (pivot(on, at)[2] - at[2])], from, beamOf(r, wall, on, from, l.way[i] ?? l.way[0]).d, LED(l.rgb, f.group ? i : 0), chosen(f)) : drawLamp(c, cam, pivot(on, at, 0.14), Array.from({ length: Math.min(48, headsOf(f)) }, (_, k) => LED(l.rgb, k)), round(f), chosen(f)))), a = Math.min(...got.map((p) => p[0] - p[2])), b = Math.min(...got.map((p) => p[1] - p[2])); hit = [a, b, Math.max(...got.map((p) => p[0] + p[2])) - a, Math.max(...got.map((p) => p[1] + p[2])) - b]; }
      const picked = chosen(f), box = f.group || f.panel || kindOf(f) === "Haze", rank = over === f.id ? 2 : picked ? 1 : 0; if (box && (picked || f.group)) { c.strokeStyle = picked ? "#f4efe6" : "#6b6255"; c.lineWidth = 2; c.setLineDash(f.group ? [5, 4] : []); if (hit[4]) { c.beginPath(); hit[4].forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.stroke(); } else c.strokeRect(hit[0] - 4, hit[1] - 4, hit[2] + 8, hit[3] + 8); c.setLineDash([]); }
      c.globalAlpha = 1; found.push([f.id, ...hit]); const low = hit[1] + hit[3] + 17; if (!f.group && isDeaf(f)) { c.fillStyle = "#ff9233"; c.strokeStyle = "#0b0a09"; c.lineWidth = 2; c.beginPath(); c.arc(hit[0] + hit[2] / 2, hit[1] - 7, 5.5, 0, 7); c.fill(); c.stroke(); } names.push({ text: f.group ? `${f.name}, no fixtures yet` : isDeaf(f) ? `${f.name}, no output` : f.name, short: `${f.no ?? ""}`, x: hit[0] + hit[2] / 2, y: low > h - 4 ? hit[1] - 9 : low, rank });
    }
    spots = found; for (const x of items) for (const [beam, look, wide, lens] of x.beams) drawHaze(c, cam, beam, look, { angles: x.l.angles, time: seconds, haze: haze * (wide > 0.2 ? 0.6 : 1) }, wide, lens);
    // A dark head that he works on shows its direction as a thin line, so he can also aim with no light.
    c.strokeStyle = "#a89f91"; c.lineWidth = 1; c.setLineDash([3, 5]); for (const x of items) if (!x.beams.length && moves(x.f) && chosen(x.f) && !x.f.wall) pivots(x).forEach((from, i) => { const b = beamOf(r, wall, x.on, from, x.l.way[i] ?? x.l.way[0]), p = cam.see(b.from), q = cam.see(b.point); c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.stroke(); c.beginPath(); c.arc(q[0], q[1], 3, 0, 7); c.stroke(); }); c.setLineDash([]);
    const target = aimed(); if (target?.person && target.person === heads().map((f) => f.id).join()) drawPerson(c, cam, target.points[0]); if (target) { const old = (time - target.since) / 1000; if (old < 2.5) drawAim(c, cam, target.points, Math.min(1, 2.5 - old)); }
    if (move?.target) for (const [id, p] of move.points) { const q = cam.see(p), k = Math.max(8, q[3] * 0.2); c.strokeStyle = "#f4efe6"; c.fillStyle = "rgb(244 239 230 / 0.2)"; c.lineWidth = 2; c.beginPath(); c.arc(q[0], q[1], k, 0, 7); c.fill(); c.stroke(); if (move.points.size < 9) names.push({ text: thing(id).name, short: "", x: q[0], y: q[1] - k - 7, rank: 2 }); }
    drawNames(c, w, names); if (box) { c.strokeStyle = "#f4efe6"; c.fillStyle = "rgb(244 239 230 / 0.08)"; c.lineWidth = 1.5; const [a, b, d, e] = box, v = [Math.min(a, d), Math.min(b, e), Math.abs(d - a), Math.abs(e - b)]; c.fillRect(...v); c.strokeRect(...v); }
    if (s.blackout) { c.font = "800 26px 'Big Shoulders Display', sans-serif"; c.textAlign = "center"; c.fillStyle = "#ff4a3d"; c.fillText("Blackout", w / 2, h * 0.55); }
  };
  onMount(() => { let raf = requestAnimationFrame(function loop(time) { spend("Stage", () => draw(time)); raf = requestAnimationFrame(loop); }); onCleanup(() => { cancelAnimationFrame(raf); });
    onCleanup(target("stage", { takes: ["fixture", "group"], hint: "Drag it onto a truss, a wall or the floor", spotAt: (_, clientX, clientY) => { const [x, y, inside] = local({ clientX, clientY }); return inside && eye ? pointAt(room(), all(), eye, x, y, Math.max(16, eye.h * 0.045)) : null; }, plan: planStage, put: putStage })); });
  const local = (e) => { const b = canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; return [x, y, x >= 0 && y >= 0 && x <= b.width && y <= b.height]; };
  const hitAt = (e) => { const [x, y] = local(e), near = spots.filter(([, a, b, w, h, form]) => x > a - 5 && x < a + w + 5 && y > b - 5 && y < b + h + 5 && (!form || onForm(form, x, y))); return near.sort((a, b) => a[3] * a[4] - b[3] * b[4])[0]?.[0]; };
  const overTruss = (e) => { const [x, y] = local(e), hit = pointAt(room(), all(), eye, x, y, 9); return hit?.on.startsWith("truss") ? Number(hit.on.slice(6)) : -1; };
  /** The point of light under the mouse: also while the mouse is over a truss. */
  const under = (e) => { const [x, y] = local(e); const at = eye && pointAt(room(), all(), eye, x, y)?.point; return at && at[1] < 0.02 && high() ? [at[0], high(), at[2]] : at; };
  const drag = (move, end) => { const up = (u) => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); end?.(u); }; addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up); };
  const turn = (e, press) => { let [x, y] = [e.clientX, e.clientY], far = 0; drag((m) => { const dx = m.clientX - x, dy = m.clientY - y; far += Math.hypot(dx, dy); if (far < 5) return; if (view() !== "Free") { Object.assign(free, VIEWS.Free, { around: now.around, up: Math.min(88, now.up) }); setView("Free"); } [x, y] = [m.clientX, m.clientY]; free.around -= dx * 0.35; free.up = Math.max(2, Math.min(88, free.up + dy * 0.3)); }, () => far < 5 && press?.()); };
  const down = (e) => {
    if (e.button === 2) return turn(e); if (e.button) return; const id = hitAt(e), more = e.shiftKey || e.metaKey || e.ctrlKey;
    // A panel covers much of the room, so while heads are selected a press on it aims them. The list, or Shift, selects the panel.
    const wide = id !== undefined && heads().length > 0 && !more && !chosen(thing(id)) && (thing(id).panel || thing(id).wall);
    if (id !== undefined && !wide) { const f = thing(id), was = chosen(f); if (!was || more) take(f, e); if (more || id === "all") return; return dragThing(e, chosenThing, { press: () => was && chosenThings().length > 1 && take(f) }); }
    // The truss moves with all that hangs on it: up and down from the front, and to the front and the back from above.
    const bar = !heads().length && !more && eye ? overTruss(e) : -1; if (bar >= 0) { setRoomOn(true); const [, y0] = local(e), plane = (m) => { const [x, y] = local(m), d = eye.ray(x, y), t = room().trusses[bar], front = view() === "Front", k = front ? (t.z - eye.eye[2]) / d[2] : (t.y - eye.eye[1]) / d[1]; return front ? { y: Math.round(Math.max(0.5, Math.min(room().height, eye.eye[1] + d[1] * k)) * 20) / 20 } : { z: Math.round(Math.max(-room().depth / 2, Math.min(room().depth / 2, eye.eye[2] + d[2] * k)) * 20) / 20 }; }; let far = false; return drag((m) => { if (!far && Math.abs(local(m)[1] - y0) < 5) return; far = true; changeRoom({ trusses: room().trusses.map((t, i) => (i === bar ? { ...t, ...plane(m) } : t)) }); }); }
    const at = under(e), ready = at && heads().length > 0 && !more;
    if (!at && view() === "Free" && !more) return turn(e, () => select([]));
    if (ready && how() === "Fan") { let b = null; drag((m) => { const p = under(m); if (p && Math.hypot(...minus(p, at)) > 0.3) aim(at, (b = p)); }, () => { if (b) return; const wide = room().width * 0.3; aim([at[0] - wide, at[1], at[2]], [at[0] + wide, at[1], at[2]]); }); return; }
    if (view() === "Free" && !more) return turn(e, () => (heads().length ? aim(at) : select([])));
    if (ready) { aim(at); return drag((m) => { const p = under(m); if (p) aim(p); }); }
    // With no head to aim, or from a place beside the room, a drag selects all in a frame.
    const [x, y] = local(e), old = more ? [...s.sel] : []; let far = false; drag((m) => { const [a, b] = local(m); if (!far && Math.hypot(a - x, b - y) < 5) return; far = true; box = [x, y, a, b]; const [l, r] = [x, a].sort((p, q) => p - q), [t, u] = [y, b].sort((p, q) => p - q); select([...new Set([...old, ...spots.filter(([id, p, q, w, h]) => typeof id === "number" && p + w / 2 > l && p + w / 2 < r && q + h / 2 > t && q + h / 2 < u).map(([id]) => id)])]); }, () => { box = null; if (!far && !more) select([]); });
  };
  const wheel = (e) => { if (view() !== "Free") return; e.preventDefault(); free.near = Math.max(0.35, Math.min(1.5, (free.near ?? 1) * Math.exp(e.deltaY * 0.0012))); };
  const hint = () => { const n = heads().reduce((t, f) => t + pivots(placeOf(f.id)).length, 0), who = n > 1 ? `${n} heads look` : `${nameOf(heads())} looks`; return preview() ? `Preview of ${stackNow().name}, cue ${cuesNow()[0] + 1}` : n ? (how() === "Point" ? `Press a point in the room, and ${who} at it` : n > 1 ? `Drag a line in the room, and ${n} heads look along it` : `Press a point in the room, and ${who} at it`) : placed().length ? "Drag a fixture or the truss to move it. Select heads to aim them" : "Drag a fixture onto a truss, a wall or the floor"; };
  return (
    <View name="Stage" flush reading={hint()} tools={<Choice bare label="View" options={Object.keys(VIEWS)} picked={view()} onPick={(v) => { if (v === "Free") Object.assign(free, { near: 1 }, VIEWS.Free); setView(v); }} />}>
      <div class="b-room" data-take="stage" onWheel={wheel}><canvas ref={canvas} data-aim={heads().length ? "" : undefined} data-carry={carried() ? "" : undefined} aria-label="The stage" title={view() === "Free" ? "Drag to turn the view, scroll to zoom" : ""} onPointerDown={down} data-truss={bar() ? "" : undefined} onPointerMove={(e) => { over = hitAt(e) ?? null; setBar(!!eye && over === null && !heads().length && overTruss(e) >= 0); }} onPointerLeave={() => { over = null; }} /></div>
    </View>
  );
}

// ---- the fixtures: those with no place yet, then those that have one
export function StageFixtures() {
  const [text, setText] = createSignal(""), found = (f) => (f.group ? f.name.toLowerCase().includes(text().toLowerCase()) : hits(f, text())), fresh = createMemo(() => waiting().filter(found)), by = createMemo(() => surfaces(room()).map(([on, name]) => [on, name, placed().filter((x) => x.on === on && x.f.id !== "all" && found(x.f)).sort((a, b) => a.at[0] - b.at[0]).map((x) => x.f)]).filter(([, , l]) => l.length)), order = () => [...fresh(), ...by().flatMap(([, , l]) => l)].filter((f) => !f.group).map((f) => f.id);
  const Row = (p) => { const down = (e) => { if (e.button) return; const was = chosen(p.f), more = e.shiftKey || e.metaKey || e.ctrlKey; if (!was || more) take(p.f, e, order()); if (!more) dragThing(e, chosenThing, { press: () => was && chosenThings().length > 1 && take(p.f) }); }; return <button type="button" class="b-placed" {...item(chosen(p.f), undefined, (e) => take(p.f, e, order()))} data-new={p.fresh ? "" : undefined} aria-pressed={chosen(p.f)} onPointerDown={down} onClick={(e) => { if (!e.detail) take(p.f, e, order()); }} onDblClick={() => p.fresh && placeAll([p.f])}><i style={{ background: lightOf(p.f.id) }} /><b><Name of={p.f.name} /></b><small data-warn={!p.f.group && isDeaf(p.f) ? "" : undefined}>{p.f.group ? "no fixtures yet" : isDeaf(p.f) ? "no output" : `No. ${p.f.no}`}</small></button>; };
  return (
    <View name="Stage fixtures" reading={placed().filter((x) => x.f.id !== "all").length + waiting().length || ""}>
      <div class="b-scroll"><div class="b-stack b-places"><input class="b-search" placeholder="Name or number  ⌘K" aria-label="Search the stage fixtures" value={text()} onInput={(e) => setText(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter") { select(order()); e.currentTarget.blur(); } if (e.key === "Escape") { setText(""); e.currentTarget.blur(); } }} />
        <Show when={fresh().length}><section><header><h4>No place yet</h4><b>{fresh().length}</b><button type="button" class="b-small" onClick={() => placeAll(fresh())}>Place all</button></header><div><For each={fresh()}>{(f) => <Row f={f} fresh />}</For></div></section></Show>
        <section><header><h4>Groups</h4></header><div><Groups /></div></section>
        <Show when={text() && !fresh().length && !by().length}><p class="b-none">No fixture has “{text()}”.</p></Show>
        <Show when={text() || waiting().length || by().length} fallback={<p class="b-none">There are no fixtures yet. The stage shows All on the truss, so you can already set positions.</p>}>
          <For each={by()}>{([, name, list]) => <section><header><h4>{name}</h4><b>{list.length}</b><Show when={list.length > 1}><button type="button" class="b-small" onClick={() => select(list.filter((f) => !f.group).map((f) => f.id), null, list.filter((f) => f.group).map((f) => f.id))}>Select</button></Show></header><div><For each={list}>{(f) => <Row f={f} />}</For></div></section>}</For>
        </Show></div></div>
    </View>
  );
}

// ---- the details: the place of the selected fixtures, or the room
const metres = (v) => `${Math.round(v * 100) / 100} m`, read = (t) => { const m = t.trim().replace(",", ".").match(/^(-?\d+(?:\.\d+)?)\s*(mm|cm|m)?$/i); return m ? Number(m[1]) / { mm: 1000, cm: 100, m: 1 }[(m[2] ?? "m").toLowerCase()] : null; };
const Metre = (p) => <Entry label={p.label} value={p.value === null ? "" : metres(p.value)} needs={p.value === null ? "different" : undefined} refuse={(t) => { const v = read(t); return v === null ? "Type a length, for example 2.5 m or 80 cm" : v < p.low || v > p.top ? `${metres(p.low)} to ${metres(p.top)}` : ""; }} onText={(t) => p.onSet(read(t))} />;
/** Pan or tilt in degrees: 0° is straight away from what carries the head. */
const degrees = (v) => `${Math.round(((v - 50) / 50) * REACH)}°`;
/** The beam of the first selected head as it is on a wall. */
function OnWall(p) {
  let canvas; createEffect(() => { beat(); const f = p.f, l = light.get(f.id), w = canvas.clientWidth; if (!w || !l) return; const dpr = Math.min(2, devicePixelRatio), h = canvas.clientHeight; canvas.width = w * dpr; canvas.height = h * dpr; const c = canvas.getContext("2d"); c.scale(dpr, dpr); c.fillStyle = "#1b1916"; c.fillRect(0, 0, w, h); const lit = Math.max(...l.lamp); if (lit < 0.01) return; const wide = Math.min(4, l.look.prism ? 1.9 : 1.15) * Math.max(1, 0.4 + 1.2 * (l.look.zoom ?? 0.5)); drawPool(c, w / 2, h / 2, (Math.min(w, h) * 0.47) / wide, { ...l.look, strobe: undefined, closed: undefined, level: Math.min(1, lit * 1.15), rgb: l.lamp.map((v) => v / lit) }, { angles: l.angles, time: performance.now() / 1000, scale: dpr }); });
  return <canvas class="b-onwall" ref={canvas} aria-label={`The beam of ${p.f.name} on a wall`} />;
}
export function StageDetails() {
  const list = createMemo(() => chosenThings()), here = createMemo(() => list().map((f) => placeOf(f.id)).filter((x) => x && x.f.id !== "all")), ids = () => here().map((x) => x.f.id), one = () => (here().length === 1 ? here()[0] : null), at1 = () => { const all = new Set(here().map((x) => x.on)); return all.size === 1 ? [...all][0] : null; }, same = (get) => { const all = here().map(get); return all.length && all.every((v) => Math.abs(v - all[0]) < 0.006) ? all[0] : null; }, flat = () => here().length > 0 && here().every((x) => x.f.panel || x.f.wall);
  const lamps = () => here().filter((x) => !x.f.group && !x.f.panel && !moves(x.f) && kindOf(x.f) !== "Haze"), face = (i) => Math.round(lamps()[0].face?.[i] ?? faceFor(lamps()[0].on)[i]), head = () => list().find((f) => !f.group && moves(f) && headsOf(f) === 1), way = () => { beat(); return light.get(one()?.f.id)?.way[0]; };
  // Along a truss or a wall the fixtures keep their distances, so this number is only for 1 fixture.
  const fields = () => { const r = room(), at = at1(); return [[one()?.f.panel || one()?.f.wall ? "Middle, from the left wall" : "From the left wall", 0, r.width / 2, r.width], ["Height", 1, 0, r.height], ["From the back wall", 2, r.depth / 2, r.depth]].filter(([, i]) => (one() || !at || (i === 0 ? ["left", "right"].includes(at) : i !== 2 || !["left", "right"].includes(at))) && !(at?.startsWith("truss") && i) && !(at === "back" && i === 2) && !(["left", "right"].includes(at) && i === 0) && (one() || i)); };
  return (
    <View name="Stage details" tools={<Show when={list().length}><button type="button" class="b-small" aria-pressed={roomOn()} title="The room and its trusses" onClick={() => setRoomOn(!roomOn())}>Room</button></Show>}>
      <div class="b-scroll"><div class="b-stack b-place"><Show when={list().length && !roomOn()} fallback={<RoomFields />}>
        <header class="b-place-head"><h3>{nameOf(list())}</h3><button type="button" class="b-small" onClick={() => select([])}>Clear selection</button></header>
        <Show when={heads().length}><Choice label="A press on the floor points at" options={[0, FACE]} says={(v) => (v ? "A person" : "The floor")} picked={high() ? FACE : 0} onPick={setHigh} /><Show when={high()}><Metre label="Height of the point" value={high()} low={0.1} top={room().height} onSet={setHigh} /></Show></Show>
        <Show when={here().length} fallback={<Show when={list()[0].id !== "all"} fallback={<p class="b-none">All stands for the fixtures that you add later.</p>}><p class="b-none">No place yet. Drag it onto a truss, a wall or the floor.</p><button type="button" class="b-small" onClick={() => placeAll(list())}>Place</button></Show>}>
          <Choice label="Place" options={surfaces(room()).map(([k]) => k)} says={(k) => nameOfSurface(room(), k)} picked={at1()} onPick={(k) => moveTo(ids(), k)} />
          <div class="b-pair"><For each={fields()}>{([label, i, from, top]) => <Metre label={label} value={same((x) => x.at[i] + from)} low={0} top={top} onSet={(v) => setPoint(ids(), i, v - from)} />}</For></div>
          <Show when={at1()}><div class="b-cards-line"><Show when={here().length > (flat() ? 1 : 2)}><button type="button" class="b-small" onClick={() => spaceEvenly(ids())}>Space evenly</button></Show><Show when={mates(ids()).length > 1}><button type="button" class="b-small" title={flat() ? "All panels that are there, over the full length" : "All fixtures that are there, over the full length"} onClick={() => spaceEvenly(ids(), true)}>Space all on the {nameOfSurface(room(), at1()).toLowerCase()}</button></Show></div></Show>
          <Show when={flat()}><div class="b-pair"><For each={["Width", "Height of the panel"]}>{(label, i) => <Metre label={here().length > 1 ? `${label}, each` : label} value={same((x) => x.size[i()])} low={0.05} top={i() ? room().height : room().width} onSet={(v) => setPanel(ids(), i(), v)} />}</For></div></Show>
          <Show when={lamps().length}><h4>Direction of the lamp</h4><For each={["Left and right", "Down and up"]}>{(label, i) => <Slide label={label} value={face(i())} says={degrees(face(i()))} onChange={(v) => setFace(lamps().map((x) => x.f.id), [i(), v])} />}</For></Show>
        </Show>
        <Show when={list().some(moves)}><section class="b-marks"><header><h4>Position palettes</h4><button type="button" class="b-small" disabled={!heads().length} onClick={storeAim}>Store</button></header><div><For each={show.palettes.filter((p) => p.kind === "Position")}>{(p) => <span data-pal={p.id} title={p.look ? "It keeps the point in the room, also when the truss moves" : undefined}><Pal of={p} run={() => usePalette(p)}><Edit id={p.id} value={p.name} label="Name of the palette" onText={(t) => renamePalette(p.id, t)} /></Pal></span>}</For></div></section></Show>
        <Show when={head()} keyed>{(f) => <><h4>Beam of {f.name}</h4><Show when={brightOf(f.id) > 0} fallback={<p class="b-none">All fixtures are dark now.</p>}><OnWall f={f} /></Show></>}</Show>
        <Show when={one() && moves(one().f) && way()}><p class="b-way">Pan <b>{degrees(way()[0])}</b> Tilt <b>{degrees(way()[1])}</b></p><p class="b-none">Simulated: the mockup gives each head the same range, {REACH}° to each side.</p></Show>
      </Show></div></div>
    </View>
  );
}
/** He looks at the room while fixtures are selected. Another selection shows its own details again. */
const [roomOn, setRoomOn] = createSignal(false); createRoot(() => createEffect(on(() => [s.sel, s.grp], () => setRoomOn(false), { defer: true })));
function RoomFields() {
  const r = room, set1 = (i, part) => changeRoom({ trusses: r().trusses.map((t, k) => ({ ...t, ...(k === i ? part : {}) })) });
  return (<><h3>Room</h3><div class="b-pair"><For each={[["Width", "width"], ["Depth", "depth"], ["Height", "height"]]}>{([label, key]) => <Metre label={label} value={r()[key]} low={LIMITS[key][0]} top={LIMITS[key][1]} onSet={(v) => changeRoom({ [key]: v })} />}</For></div>
    <For each={r().trusses.map((_, i) => i)}>{(i) => <section class="b-truss"><header><h4>{nameOfSurface(r(), `truss ${i}`)}</h4><button type="button" class="b-x" aria-label={`Remove ${nameOfSurface(r(), `truss ${i}`)}`} onClick={() => removeTruss(i)}>×</button></header><div class="b-pair"><Metre label="Height" value={r().trusses[i]?.y ?? 0} low={0.5} top={r().height} onSet={(y) => set1(i, { y })} /><Metre label="From the back wall" value={(r().trusses[i]?.z ?? 0) + r().depth / 2} low={0} top={r().depth} onSet={(v) => set1(i, { z: v - r().depth / 2 })} /></div></section>}</For>
    <button type="button" class="b-small" onClick={addTruss}>Add truss</button></>);
}

const record = () => set({ record: s.record ? null : "add", name: s.record ? null : s.name ?? nameOfHand() });
export const stageActions = {
  what: () => (s.record ? "Press a cell" : s.held?.how === "thing" ? "Press a truss, a wall or the floor" : chosenThings().length ? nameOf(chosenThings()) : "Stage"),
  list: () => { const n = heads().length, list = chosenThings(), none = list.length ? undefined : "Select fixtures", still = n ? undefined : list.some(moves) ? "The selected heads have no place yet" : "Select moving heads", here = list.filter((f) => f.id !== "all" && placeOf(f.id)), fresh = list.filter((f) => waiting().includes(f)); return [
    { name: "Record", key: "R", colour: "manual", main: holding().length > 0, on: s.record === "add" || undefined, off: holding().length ? undefined : "The Programmer is empty", run: record },
    { name: "Highlight", key: "H", on: list.length > 0 && s.high, off: none, run: () => set("high", !s.high) },
    { name: "Point", key: "A", sub: "all to 1 point", wide: 1.5, on: how() === "Point", run: () => setHow("Point") },
    { name: "Fan", key: "F", sub: "along a line", wide: 1.5, on: how() === "Fan", run: () => setHow("Fan") },
    { name: "Home", key: "O", off: still, run: home },
    { name: "Place", key: "P", on: s.held?.how === "thing" || undefined, off: list.some((f) => f.id !== "all") ? undefined : "Select fixtures", run: () => (s.held ? set("held", null) : holdThing(chosenThing(), false)) },
    { name: "Add to the stage", key: "Enter", keyName: "⏎", wide: 1.4, off: fresh.length ? undefined : list.length ? `${list.length > 1 ? "These fixtures are" : "This fixture is"} already on the stage` : "Select a fixture with no place", run: () => placeAll(fresh) },
    { name: "Space evenly", key: "E", wide: 1.3, off: here.length > (here.every((f) => f.panel || f.wall) ? 1 : 2) && new Set(here.map((f) => placeOf(f.id).on)).size === 1 ? undefined : "Select 3 or more fixtures, or 2 panels, on 1 truss, wall or floor", run: () => spaceEvenly(here.map((f) => f.id)) },
    { name: "Remove from the stage", key: "Backspace", keyName: "⌫", wide: 1.8, last: true, off: here.length ? undefined : "Select a fixture that has a place", run: clearPlace }]; },
};
