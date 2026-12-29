// The parts that the layouts share: panes with lines that move, the action line, the universes and the picture of the rig.
import { createEffect, createMemo, createSignal, For, Index, on, onCleanup, onMount, Show } from "solid-js";
import { unwrap } from "solid-js/store";
import { Button } from "../../../ui/src/kit/index.ts";
import { boardOf, channels, colourOf, css, fxNow, headsOf, kindOf, lettersOf, place, span, uni } from "./model.js";
import { change, clock, easing, fixture, hold, isDeaf, lastUniverse, layers, outputsOf, over, pick, plan, s, seek, select, set, show, value } from "./store.js";

export const View = (p) => (
  <section class={`b-view ${p.class ?? ""}`} aria-label={p.name}>
    <header class="b-head"><h2>{p.name}</h2><Show when={p.reading}><span>{p.reading}</span></Show><div class="b-head-tools">{p.tools}</div></header>
    <div class="b-body" data-flush={p.flush ? "" : undefined}>{p.children}</div>
  </section>
);

/** Panes beside or below each other. `items`: [{ id, size, view }], with no size it takes the rest. A drag on a line changes the size, a double press gives the first one back. */
export function Panes(p) {
  const down = p.dir === "rows"; let box;
  const low = innerHeight < 940, size = (i) => s.size[`${p.name}.${i.id}`] ?? (low && i.low ? i.low : i.size);
  const track = () => p.items.map((i) => (i.size ? `minmax(${i.least ?? 120}px, ${size(i)}px)` : `minmax(${i.least ?? 200}px, 1fr)`)).join(" 6px ");
  const drag = (n) => (e) => {
    const [before, after] = [p.items[n], p.items[n + 1]], it = before.size ? before : after, sign = before.size ? 1 : -1, from = down ? e.clientY : e.clientX, was = box.children[n * 2 + (before.size ? 0 : 2)].getBoundingClientRect()[down ? "height" : "width"];
    e.currentTarget.setPointerCapture(e.pointerId);
    const move = (m) => set("size", `${p.name}.${it.id}`, Math.max(it.least ?? 120, Math.min((down ? box.clientHeight : box.clientWidth) * 0.75, was + sign * ((down ? m.clientY : m.clientX) - from))));
    const el = e.currentTarget, up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up);
  };
  return (
    <div ref={box} class="b-panes" style={{ [down ? "grid-template-rows" : "grid-template-columns"]: track() }}>
      <For each={p.items}>{(i, n) => (<>
        <Show when={n() > 0}><div class="b-line" data-dir={down ? "rows" : "cols"} title="Drag to change the size" onPointerDown={drag(n() - 1)} onDblClick={() => { const it = p.items[n() - 1].size ? p.items[n() - 1] : i; set("size", `${p.name}.${it.id}`, undefined); }} /></Show>
        <div class="b-pane">{i.view()}</div>
      </>)}</For>
    </div>
  );
}

// ---- actions: 1 line at the bottom of each layout. Each action has its place, also while it is off. Remove is alone at the right end
export const keys = new Map();
export function Actions(p) {
  const list = createMemo(() => { const l = p.list().filter(Boolean); keys.clear(); for (const a of l) if (a.key) keys.set(a.key, () => press(a)); return l; });
  // A press that takes much away asks 1 time, on the button itself.
  const press = (a) => { if (a.off) return set("say", `${a.name}: ${a.off}`); if (a.ask && s.asked !== a.ask) return set("asked", a.ask); set("asked", null); a.run(); };
  createEffect(on(() => [s.sel, s.cell, s.focus, s.undo, s.say], () => set("asked", null), { defer: true }));
  // The places are fixed, so a button stays the same element while its text and its state change.
  const One = (p) => { const a = p.of, key = () => a().keyName ?? a().key, asks = () => a().ask && s.asked === a().ask, field = a().view; return <div class="b-act" title={a().off ? `${a().name}: ${a().off}` : a().name} style={{ "--wide": a().wide ?? 1 }}>{field ? field() : <Button kind={a().on === undefined ? "action" : "toggle"} state={a().on ? "on" : "off"} label={a().name} sub={asks() ? a().ask : [a().sub, key()].filter(Boolean).join(" · ") || " "} filled={(a().main && !a().off) || asks()} colour={a().colour ?? "plain"} off={a().off ? key() ?? " " : undefined} onPress={() => press(a())} />}</div>; };
  return (
    <footer class="b-actions" aria-label="Actions">
      <div class="b-what"><b>{p.what()}</b><span class="b-say" role="status" title={s.say}>{s.say}</span></div>
      <Index each={list()}>{(a) => <>{a().last && <i class="b-gap" />}<One of={a} /></>}</Index>
    </footer>
  );
}

/** The input of a value that he changes in place. Enter and a press beside it keep the text, Esc gives the old one back, and a refusal shows at it. */
function Field(p) {
  const [bad, setBad] = createSignal(""); let box, off = false;
  const save = () => { if (off) return; const t = box.value.trim(); if (t === String(p.value)) { setBad(""); return p.onDone?.(); } const why = t ? p.refuse?.(t) ?? "" : "Type a text"; setBad(why); if (why) { if (p.onDone) set("say", why); return p.onDone?.(); } p.onText(t); p.onDone?.(); };
  onMount(() => { if (p.onDone) { box.focus(); box.select(); } });
  return (<><input ref={box} type="text" value={p.value} aria-label={p.label} placeholder={p.needs} data-digits={p.digits ? "" : undefined} data-needs={!p.value && p.needs ? "" : undefined} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === "Enter") { save(); box.blur(); } if (e.key === "Escape") { box.value = p.value; setBad(""); off = !!p.onDone; box.blur(); p.onDone?.(); } }} onFocus={(e) => e.currentTarget.select()} onBlur={save} />
    <Show when={bad()}><em>{bad()}</em></Show></>);
}
/** A field with its name, always open. */
export const Entry = (p) => <label class="b-entry"><span>{p.label}</span><Field {...p} /></label>;
/** A text in a list or on a button that he changes at its place: a double press or a right press opens the field. */
export function Edit(p) {
  const [open, setOpen] = createSignal(false), go = (e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); };
  return <Show when={open()} fallback={<span class="b-edit" title={p.right ? "A right press changes the name" : "Double press to change it"} onDblClick={(e) => !p.right && go(e)} onContextMenu={go}>{p.says ?? p.value}</span>}><Field {...p} onDone={() => setOpen(false)} /></Show>;
}
export const Choice = (p) => (
  <div class="b-choice" role="group" aria-label={p.label}><Show when={!p.bare}><span>{p.label}</span></Show><div><For each={p.options}>{(o) => <button type="button" aria-pressed={p.picked === o} disabled={p.off?.(o)} onClick={() => p.onPick(o)}>{p.says?.(o) ?? o}</button>}</For></div></div>
);
export const Slide = (p) => <label class="b-level"><span>{p.label}</span><input type="range" min="0" max="100" value={p.value} disabled={p.off} onInput={(e) => p.onChange(Number(e.currentTarget.value))} /><b>{p.value}</b></label>;
/** The offer in an empty place. */
export const First = (p) => <button type="button" class="b-first" onClick={() => (p.run ? p.run() : set("layout", "Patch"))}><b>{p.name ?? "No fixture"}</b><span>{p.text ?? "Add fixtures in Patch"}</span></button>;

// ---- the universes: 1 view for Patch and I/O
const COLS = { S: 512, M: 64, L: 32 };
const pieces = (at, n, cols) => { const out = []; let a = at % 512, left = n; while (left > 0 && a < 512) { const col = a % cols, w = Math.min(left, cols - col); out.push([Math.floor(a / cols), col, w]); a += w; left -= w; } return out; };
const TINT = { "Moving head": "#5b87b8", Wash: "#b8863a", Bar: "#4f9c8a", Strobe: "#a8a296", Effect: "#9a6bb0", Laser: "#c25a4e", Haze: "#7b8790", Dimmer: "#8f8a55", Panel: "#4d8f5b" };
export const tint = (f) => TINT[kindOf(f)] ?? "#77716a";
export const hits = (f, text) => !text || `${f.no} ${f.name} ${f.panel ? "pixel panel" : `${f.type} ${kindOf(f)}`} ${place(f.at)}`.toLowerCase().includes(text.toLowerCase());
export function Universe(p) {
  const cols = () => COLS[p.zoom], rows = () => 512 / cols();
  const mine = createMemo(() => show.fixtures.flatMap((f) => span(f, f.at).filter(([a]) => uni(a) === p.n).map(([a, n], k) => ({ f, first: k === 0, parts: pieces(a, n, cols()) }))));
  const ghost = createMemo(() => (s.held?.list ?? (p.links ? [] : plan().map((f) => ({ f, at: f.at })))).flatMap(({ f, at }) => span(f, at).filter(([a]) => uni(a) === p.n).flatMap(([a, n]) => pieces(a, n, cols()))));
  const used = createMemo(() => show.fixtures.reduce((t, f) => t + span(f, f.at).filter(([a]) => uni(a) === p.n).reduce((x, [, n]) => x + n, 0), 0));
  const box = (r, c, w) => ({ left: `${(c / cols()) * 100}%`, width: `${(w / cols()) * 100}%`, top: `${(r / rows()) * 100}%`, height: `${100 / rows()}%` });
  const down = (e, f) => {
    if (e.button || s.held) return; e.stopPropagation();
    const more = e.shiftKey || e.metaKey || e.ctrlKey; if (!s.sel.includes(f.id) || more) pick(f.id, e, show.fixtures.slice().sort((a, b) => a.at - b.at).map((x) => x.id)); else set("focus", "fixtures");
    const from = [e.clientX, e.clientY], at = addressAt(e.clientX, e.clientY), first = Math.min(...s.sel.map((id) => fixture(id).at));
    const move = (m) => { if (Math.hypot(m.clientX - from[0], m.clientY - from[1]) < 5) return; end(); hold("move", at - first, true); over(addressAt(m.clientX, m.clientY)); };
    const end = (u) => { removeEventListener("pointermove", move); removeEventListener("pointerup", end); if (u && !more && s.sel.length > 1) select([f.id]); };
    addEventListener("pointermove", move); addEventListener("pointerup", end);
  };
  const ground = (e) => {
    if (e.button || s.held || p.links) return;
    const from = addressAt(e.clientX, e.clientY), was = e.shiftKey || e.metaKey ? [...s.sel] : []; let moved = false;
    const move = (m) => { const to = addressAt(m.clientX, m.clientY); if (to == null || Math.abs(to - from) < 2) return; moved = true; const [a, b] = [from, to].sort((x, y) => x - y); select([...new Set([...was, ...show.fixtures.filter((f) => span(f, f.at).some(([x, n]) => x <= b && a < x + n)).map((f) => f.id)])]); };
    const end = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", end); if (!moved) { const type = s.focus === "type"; if (!type) select([]); set("spot", from); if (type) set("focus", "type"); } };
    addEventListener("pointermove", move); addEventListener("pointerup", end);
  };
  return (
    <div class="b-uni" data-zoom={p.zoom} data-picked={s.usel.includes(p.n) && p.links ? "" : undefined}>
      <header onPointerDown={p.onHead}><b>{p.n}</b><span>{used() ? `${used()} of 512` : "free"}</span><Show when={p.zoom !== "S"}><small data-off={outputsOf(p.n).length ? undefined : used() ? "warn" : ""}>{outputsOf(p.n).map((o) => o.name).join(", ") || "no output"}</small></Show></header>
      <div class="b-map" data-u={p.n} data-cols={cols()} style={{ "--cols": cols(), "--rows": rows() }} onPointerDown={ground}>
        <For each={mine()}>{(m) => <For each={m.parts}>{([r, c, w], k) => (
          <div class="b-block" data-sel={s.sel.includes(m.f.id) ? "" : undefined} data-dim={hits(m.f, s.filter) ? undefined : ""} data-was={m.f.was != null ? "" : undefined} data-gone={s.held?.how === "move" && s.sel.includes(m.f.id) ? "" : undefined} style={{ ...box(r, c, w), "--tint": tint(m.f) }} onPointerDown={(e) => down(e, m.f)} title={`${m.f.name}, ${place(m.f.at)}, ${channels(m.f)} channels${m.f.was != null ? `, was ${place(m.f.was)}` : ""}`}>
            <Show when={k() === 0 && (p.zoom !== "S" || w > 14)}><span>{m.f.name}</span></Show>
          </div>)}</For>}</For>
        <Show when={s.spot != null && uni(s.spot) === p.n && !s.held && !plan().length && !p.links}>{(() => { const [r, c] = pieces(s.spot, 1, cols())[0]; return <i class="b-spot" style={box(r, c, 1)} />; })()}</Show>
        <For each={ghost()}>{([r, c, w]) => <div class="b-ghost" data-plan={s.held ? undefined : ""} data-bad={s.held?.why ? "" : undefined} style={box(r, c, w)} />}</For>
      </div>
      {p.children}
    </div>
  );
}
/** The address under a place of the screen, counted over all universes from 0. */
export function addressAt(x, y) {
  const el = document.elementsFromPoint(x, y).map((e) => e.closest?.("[data-u]")).find(Boolean); if (!el) return null;
  const b = el.getBoundingClientRect(), cols = Number(el.dataset.cols), rows = 512 / cols, c = Math.max(0, Math.min(cols - 1, Math.floor(((x - b.left) / b.width) * cols))), r = Math.max(0, Math.min(rows - 1, Math.floor(((y - b.top) / b.height) * rows)));
  return (Number(el.dataset.u) - 1) * 512 + r * cols + c;
}
export const universeCount = () => Math.min(64, Math.max(8, lastUniverse() + 2));

// ---- light: the values ease to their goal, then each picture reads them
export const light = new Map(); // fixture id -> { rgb: Float32Array(heads * 3), pan, tilt }
export const [beat, setBeat] = createSignal(0);
let last = performance.now(), count = 0;
/** The light of 1 head now. A newer colour takes the place of a colour FX. The FX of intensity and position work on what is below them. */
function headNow(f, h, [cols, rows]) {
  const fx = (g) => { const got = seek(f, h, `!${g}`); return got && [fxNow({ ...got[0], size: (got[0].size * got[2]) / 100 }, clock.beats, [((h % cols) + 0.5) / cols, (Math.floor(h / cols) + 0.5) / rows], f.id * 997 + h), got[1]]; };
  const run = fx("Colour"), plain = seek(f, h, "r") ?? seek(f, h, "c"), size = fx("Intensity");
  const c = colourOf(f, (l) => value(f, h, l), run && !(plain && plain[1] < run[1]) ? run[0] : undefined);
  return size ? c.map((x) => x * size[0]) : c;
}
export function runLight(tick) {
  const frame = (now) => {
    const dt = Math.min(0.1, (now - last) / 1000); last = now; clock.beats += (dt * show.tempo.bpm) / 60; tick(now);
    const ease = easing(), k = ease <= 0.02 ? 1 : 1 - Math.exp((-dt * 3.2) / ease), all = layers().map((l) => unwrap(l.values)), split = new Set(all.flatMap((v) => Object.keys(v).filter((key) => key.includes("/") || v[key]["!Colour"] || v[key]["!Intensity"]).map((key) => key.split("/")[0])));
    for (const id of light.keys()) if (!fixture(id)) light.delete(id);
    for (const f of show.fixtures) {
      const n = headsOf(f), board = boardOf(f); let l = light.get(f.id); if (!l || l.rgb.length !== n * 3) light.set(f.id, (l = { rgb: new Float32Array(n * 3), pan: 50, tilt: 50 }));
      const parts = split.has(String(f.id)), q = s.hand[f.id] || parts ? Math.max(k, 0.55) : k; let same;
      const strobe = lettersOf(f).includes("s") ? value(f, null, "s") ?? 0 : 0, dark = s.blackout || (strobe && ((now / 1000) * (2 + strobe / 8)) % 1 >= 0.45), find = s.find.includes(f.id) || (s.high && s.sel.includes(f.id));
      for (let h = 0; h < n; h++) {
        const c = find || dark || (!parts && h) ? same : headNow(f, h, board); same ??= c;
        const goal = find ? (s.high || now % 500 < 300 ? [1, 1, 1] : [0.05, 0.05, 0.05]) : dark ? [0, 0, 0] : c.map((x) => (x * s.master) / 100), quick = dark || strobe || find ? 1 : q;
        for (let i = 0; i < 3; i++) l.rgb[h * 3 + i] += (goal[i] - l.rgb[h * 3 + i]) * quick;
      }
      const way = seek(f, 0, "!Position"), [dp, up] = way ? fxNow({ ...way[0], size: (way[0].size * way[2]) / 100 }, clock.beats, [0.5, 0.5], 0) : [0, 0];
      l.pan += ((value(f, null, "P") ?? 50) + dp - l.pan) * Math.min(Math.max(q, way ? 0.4 : 0), way ? 1 : 0.25); l.tilt += ((value(f, null, "T") ?? 50) + up - l.tilt) * Math.min(Math.max(q, way ? 0.4 : 0), way ? 1 : 0.25);
    }
    if (++count % 4 === 0) setBeat(count);
    raf = requestAnimationFrame(frame);
  };
  let raf = requestAnimationFrame(frame); onCleanup(() => cancelAnimationFrame(raf));
}
export const lightOf = (id) => { beat(); const l = light.get(id); if (!l) return "#0a0908"; let r = 0, g = 0, b = 0; const n = l.rgb.length / 3; for (let i = 0; i < n; i++) { r += l.rgb[i * 3]; g += l.rgb[i * 3 + 1]; b += l.rgb[i * 3 + 2]; } return css([r / n, g / n, b / n]); };
/** How bright a fixture is now in percent, also one with no dimmer. */
export const brightOf = (id) => { beat(); return Math.round(Math.max(0, ...(light.get(id)?.rgb ?? [])) * 100); };

/** The rig as a picture: heads on the truss with their beams, lamps, bars and panels. A press selects, as everywhere. */
export function Rig() {
  let canvas, point = null; const spots = [], names = [];
  const draw = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; const dpr = Math.min(2, devicePixelRatio);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = w * dpr; canvas.height = h * dpr; }
    const c = canvas.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalCompositeOperation = "source-over";
    c.fillStyle = "#0b0a09"; c.fillRect(0, 0, w, h); const floor = h * 0.86; c.fillStyle = "#151310"; c.fillRect(0, floor, w, h - floor); c.fillStyle = "#24211d"; c.fillRect(w * 0.04, h * 0.1, w * 0.92, 5);
    spots.length = 0; names.length = 0; const kind = kindOf, at = (f, x, y) => (f.spot ? [f.spot[0] * w, f.spot[1] * h] : [x, y]), top = show.fixtures.filter((f) => ["Moving head", "Effect", "Laser", "Strobe"].includes(kind(f))), panels = show.fixtures.filter((f) => f.panel), haze = show.fixtures.filter((f) => kind(f) === "Haze"), low = show.fixtures.filter((f) => !top.includes(f) && !f.panel && !haze.includes(f));
    const rgb = (l, i, a = 1) => `rgb(${(l.rgb[i * 3] * 255) | 0} ${(l.rgb[i * 3 + 1] * 255) | 0} ${(l.rgb[i * 3 + 2] * 255) | 0} / ${a})`, sum = (l, i) => Math.max(l.rgb[i * 3], l.rgb[i * 3 + 1], l.rgb[i * 3 + 2]);
    // A name shows when it has room: first the one under the mouse, then the selected ones.
    const label = (f, x, y) => { names.push([f, x, y]); }, write = () => { const done = [], text = (f) => (rank(f) === 2 && isDeaf(f) ? `${f.name}, no output` : f.name); c.font = "700 11px Archivo, sans-serif"; c.textAlign = "center"; for (const [f, x, y] of names.sort((a, b) => rank(b[0]) - rank(a[0]))) { const wide = c.measureText(text(f)).width / 2 + 5, px = Math.max(wide, Math.min(w - wide, x)); if (rank(f) < 2 && (walls.some(([a, b, e, g]) => px + wide > a && px - wide < a + e && y > b && y - 9 < b + g) || done.some(([a, b, n]) => Math.abs(a - px) < n + wide && Math.abs(b - y) < 13))) continue; done.push([px, y, wide]); if (rank(f) === 2) { c.fillStyle = "#0b0a09"; c.fillRect(px - wide, y - 11, wide * 2, 15); } c.fillStyle = rank(f) ? "#f4efe6" : "#a89f91"; c.fillText(text(f), px, y); } };
    const rank = (f) => (point === f.id ? 2 : s.sel.includes(f.id) ? 1 : 0);
    const ring = (f, x, y, a, b) => { spots.push([f.id, x, y, a, b]); if (s.sel.includes(f.id)) { c.strokeStyle = "#f4efe6"; c.lineWidth = 2; c.strokeRect(x - 4, y - 4, a + 8, b + 8); } if (isDeaf(f)) { c.fillStyle = "#ff9233"; c.beginPath(); c.arc(x + a + 2, y - 2, 4.5, 0, 7); c.fill(); } };
    const high = Math.max(h * 0.17, 24), walls = []; let under = 0;
    panels.forEach((f, n) => { // a panel with the shape of its pixels
      const l = light.get(f.id); if (!l) return; const [cols, rows] = boardOf(f), room = [(w * 0.72) / Math.min(2, panels.length), (h * 0.36) / Math.ceil(panels.length / 2)], long = cols / rows > 12, pw = room[0] * 0.95, ph = Math.min(room[1], long ? Math.max(rows * 9, 26) : (pw * rows) / cols), wide = long ? pw : Math.min(pw, (ph * cols) / rows);
      const [x0, y0] = at(f, w * 0.14 + (n % 2) * room[0] + (room[0] - wide) / 2, Math.max(h * 0.3, top.length ? high + 30 : 0) + Math.floor(n / 2) * (room[1] + 14)), dx = wide / cols, dy = ph / rows;
      c.fillStyle = "#050504"; c.fillRect(x0 - 3, y0 - 3, wide + 6, ph + 6);
      for (let i = 0; i < cols * rows; i++) { c.fillStyle = sum(l, i) < 0.02 ? "#161412" : rgb(l, i); c.fillRect(x0 + (i % cols) * dx + dx * 0.1, y0 + Math.floor(i / cols) * dy + dy * 0.18, dx * 0.8, dy * 0.64); }
      walls.push([x0, y0, wide, ph]); under = Math.max(under, y0 + ph); ring(f, x0, y0, wide, ph); label(f, x0 + wide / 2, y0 + ph + 17);
    });
    const smoke = haze.some((f) => sum(light.get(f.id) ?? { rgb: [0, 0, 0] }, 0) > 0.05) ? 1.5 : 1;
    const row = (list, y0, beam) => { list.forEach((f, n) => {
      const l = light.get(f.id); if (!l) return; const [x, y] = at(f, w * (0.08 + (0.84 * (n + 0.5)) / list.length), y0), size = Math.max(9, Math.min(20, h * 0.05, (w * 0.7) / list.length / 2)), heads = headsOf(f), bright = Math.max(...Array.from({ length: heads }, (_, i) => sum(l, i)));
      if (bright > 0.02) { c.globalCompositeOperation = "lighter";
        const head = [0, 1, 2].map((i) => Array.from({ length: heads }, (_, k) => l.rgb[k * 3 + i]).reduce((a, b) => a + b, 0) / heads), col = (a) => `rgb(${head.map((v) => (v * 255) | 0).join(" ")} / ${a})`;
        const aim = beam ? x + ((l.pan - 50) / 50) * w * 0.42 : x, end = beam ? floor - ((l.tilt - 50) / 50) * h * 0.3 : y + h * 0.3, wide = beam ? w * 0.035 : w * 0.07, g = c.createLinearGradient(x, y, aim, end); g.addColorStop(0, col(Math.min(1, 0.55 * smoke))); g.addColorStop(1, col(0.03));
        c.fillStyle = g; c.beginPath(); c.moveTo(x - 3, y); c.lineTo(x + 3, y); c.lineTo(aim + wide, end); c.lineTo(aim - wide, end); c.fill();
        const pool = c.createRadialGradient(aim, end, 0, aim, end, wide * 1.7); pool.addColorStop(0, col(0.5)); pool.addColorStop(1, col(0)); c.fillStyle = pool; c.fillRect(aim - wide * 2, end - wide, wide * 4, wide * 2); c.globalCompositeOperation = "source-over"; }
      c.fillStyle = "#2f2b26"; c.fillRect(x - size * 0.8, y - size, size * 1.6, size * 1.5);
      if (heads > 1) { const across = Math.ceil(Math.sqrt(heads * 1.4)), d = (size * 1.4) / across; for (let i = 0; i < heads; i++) { c.fillStyle = sum(l, i) < 0.02 ? "#1a1815" : rgb(l, i); c.fillRect(x - size * 0.7 + (i % across) * d, y - size * 0.85 + Math.floor(i / across) * d, d * 0.8, d * 0.8); } }
      else { c.beginPath(); c.arc(x, y - size * 0.25, size * 0.5, 0, 7); c.fillStyle = bright < 0.02 ? "#1a1815" : rgb(l, 0); c.fill(); }
      ring(f, x - size * 0.8, y - size, size * 1.6, size * 1.5); label(f, x, y - size - 9 < 12 ? y + size + 14 : y - size - 9);
    }); };
    row(top, high, true); row(low, Math.max(h * 0.74, Math.min(h - 18, under + 40)), false);
    haze.forEach((f, n) => { const [x, y] = at(f, 26 + n * 110, floor + (h - floor) / 2 - 5); c.fillStyle = sum(light.get(f.id) ?? { rgb: [0, 0, 0] }, 0) > 0.05 ? "#9aa3a8" : "#2f2b26"; c.fillRect(x, y - 6, 30, 14); ring(f, x, y - 6, 30, 14); label(f, x + 15, y + 20 > h ? y - 10 : y + 20); });
    write();
    if (s.blackout) { c.font = "800 26px 'Big Shoulders Display', sans-serif"; c.textAlign = "center"; c.fillStyle = "#ff4a3d"; c.fillText("Blackout", w / 2, h * 0.62); }
  };
  onMount(() => { let raf = requestAnimationFrame(function loop() { draw(); raf = requestAnimationFrame(loop); }); onCleanup(() => cancelAnimationFrame(raf)); });
  const hitAt = (e) => { const b = canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; return spots.findLast(([, a, t, w, h]) => x > a - 6 && x < a + w + 6 && y > t - 6 && y < t + h + 6); };
  const down = (e) => {
    const hit = hitAt(e); if (!hit) { if (!e.shiftKey && !e.metaKey) select([]); return; }
    pick(hit[0], e); if (!s.arrange) return;
    // Arrange: the fixture goes to its real place in the picture.
    const b = canvas.getBoundingClientRect(), f = fixture(hit[0]), lamp = !f.panel && kindOf(f) !== "Haze", off = [e.clientX - hit[1] - (lamp ? hit[3] / 2 : 0), e.clientY - hit[2] - (lamp ? hit[4] / 1.5 : kindOf(f) === "Haze" ? 6 : 0)]; canvas.setPointerCapture(e.pointerId);
    const move = (m) => change("Arrange the picture", (d) => { d.fixtures.find((x) => x.id === f.id).spot = [(m.clientX - off[0] - b.left) / b.width, (m.clientY - off[1] - b.top) / b.height].map((x) => Math.max(0.02, Math.min(0.96, x))); }), up = () => { canvas.removeEventListener("pointermove", move); canvas.removeEventListener("pointerup", up); };
    canvas.addEventListener("pointermove", move); canvas.addEventListener("pointerup", up);
  };
  return (
    <View name="Rig" flush tools={<button type="button" class="b-small" aria-pressed={s.arrange} onClick={() => set("arrange", !s.arrange)} title="Drag each fixture to its real place">Arrange</button>}>
      <div class="b-rig"><canvas ref={canvas} data-arrange={s.arrange ? "" : undefined} aria-label="The rig" onPointerDown={down} onPointerMove={(e) => { point = hitAt(e)?.[0] ?? null; }} onPointerLeave={() => { point = null; }} />
        <Show when={!show.fixtures.length}><First /></Show></div></View>
  );
}
