// The parts that the layouts share: panes with lines that move, the action line, the universes and the picture of the rig.
import { children, createEffect, createMemo, createSignal, For, Index, on, onCleanup, onMount, Show } from "solid-js";
import { unwrap } from "solid-js/store";
import { Button } from "../../../ui/src/kit/index.ts";
import { addresses, boardOf, channels, colourOf, css, fxNow, groupOf, headsOf, isNew, kindOf, lettersOf, mixes, modeOf, ownerOf, place, span, uni, valuesFor, wire } from "./model.js";
import { bodies, change, clock, cuesNow, deaf, easing, fixture, fxRuns, groupsOf, hits, hold, isDeaf, lastUniverse, layers, level, outputsOf, over, pick, pickGroup, plan, preview, s, seek, select, sendTo, set, show, stackNow, thing, tried, tryOf } from "./store.js";

export const View = (p) => { const reading = children(() => p.reading); return (
  <section class={`b-view ${p.class ?? ""}`} aria-label={p.name}>
    <header class="b-head"><h2>{p.name}</h2><Show when={reading()}><span>{reading()}</span></Show><div class="b-head-tools">{p.tools}</div></header>
    <div class="b-body" data-flush={p.flush ? "" : undefined}>{p.children}</div>
  </section>
); };

/** Panes beside or below each other. `items`: [{ id, size, view }], with no size it takes the rest. A drag on a line changes the size, a double press gives the first one back. An item with `fold`, its name, can collapse to a narrow strip at the side. */
export function Panes(p) {
  const down = p.dir === "rows"; let box;
  const low = innerHeight < 940, size = (i) => s.size[`${p.name}.${i.id}`] ?? (low && i.low ? i.low : i.size);
  const id = (i) => `${p.name}.${i.id}`, shut = (i) => i.fold && s.closed[id(i)], turn = (i) => set("closed", id(i), !shut(i));
  const track = () => p.items.map((i) => (shut(i) ? "34px" : i.size ? `minmax(${i.least ?? 120}px, ${size(i)}px)` : `minmax(${i.least ?? 200}px, 1fr)`)).join(" 6px ");
  const drag = (n) => (e) => {
    const [before, after] = [p.items[n], p.items[n + 1]], it = before.size ? before : after; if (shut(it)) return; const sign = before.size ? 1 : -1, from = down ? e.clientY : e.clientX, was = box.children[n * 2 + (before.size ? 0 : 2)].getBoundingClientRect()[down ? "height" : "width"];
    e.currentTarget.setPointerCapture(e.pointerId);
    // The other parts always keep their least size.
    const most = (down ? box.clientHeight : box.clientWidth) - p.items.reduce((t, i) => t + (i === it ? 0 : shut(i) ? 40 : (i.least ?? (i.size ? 120 : 200)) + 6), 0);
    const move = (m) => set("size", `${p.name}.${it.id}`, Math.max(it.least ?? 120, Math.min(most, was + sign * ((down ? m.clientY : m.clientX) - from))));
    const el = e.currentTarget, up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up);
  };
  return (
    <div ref={box} class="b-panes" style={{ [down ? "grid-template-rows" : "grid-template-columns"]: track() }}>
      <For each={p.items}>{(i, n) => (<>
        <Show when={n() > 0}><div class="b-line" data-dir={down ? "rows" : "cols"} title="Drag to change the size" onPointerDown={drag(n() - 1)} onDblClick={() => { const it = p.items[n() - 1].size ? p.items[n() - 1] : i; set("size", `${p.name}.${it.id}`, undefined); }} /></Show>
        <div class="b-pane" data-fold={i.fold ? "" : undefined}><Show when={i.fold}><button type="button" class="b-fold" aria-expanded={!shut(i)} aria-label={`${shut(i) ? "Expand" : "Collapse"} ${i.fold}`} title={`${shut(i) ? "Expand" : "Collapse"} ${i.fold}`} onClick={() => turn(i)}><i>{(n() === 0) === !shut(i) ? "‹" : "›"}</i><Show when={shut(i)}><b>{i.fold}</b></Show></button></Show><Show when={!shut(i)}>{i.view()}</Show></div>
      </>)}</For>
    </div>
  );
}

// ---- actions: 1 line at the bottom of each layout. Each action has its place, also while it is off. Remove is alone at the right end
export const keys = new Map();
export function Actions(p) {
  const list = createMemo(() => { const l = p.list().filter(Boolean); keys.clear(); for (const a of l) if (a.key) keys.set(a.key, () => press(a)); return l; });
  // A press that takes much away asks 1 time: the line at the left says what goes.
  const press = (a) => { if (a.off) return set("say", `${a.name}: ${a.off}`); if (a.ask && s.asked !== a.ask) return set({ asked: a.ask, say: a.ask }); set({ asked: null, ...(a.ask ? { say: "" } : {}) }); a.run(); };
  createEffect(on(() => [s.sel, s.grp, s.cell, s.focus, s.undo], () => { if (s.asked) set({ asked: null, say: "" }); if (s.trial) set("trial", null); }, { defer: true }));
  // The places are fixed, so a button stays the same element while its text and its state change.
  const One = (p) => { const a = p.of, key = () => a().keyName ?? a().key, asks = () => a().ask && s.asked === a().ask, field = a().view; return <div class="b-act" title={a().off ? `${a().name}: ${a().off}` : a().name} style={{ "--wide": a().wide ?? 1 }}>{field ? field() : <Button kind={a().on === undefined ? "action" : "toggle"} state={a().on ? "on" : "off"} label={a().name} sub={asks() ? "Press again" : [key(), a().sub].filter(Boolean).join(" · ") || " "} filled={(a().main && !a().off) || asks()} colour={a().colour ?? "plain"} off={a().off ? key() ?? " " : undefined} onPress={() => press(a())} />}</div>; };
  return (
    <footer class="b-actions" aria-label="Actions">
      <div class="b-what"><b>{p.what()}</b><span class="b-say" role="status" title={s.say}>{s.say}</span></div>
      <Index each={list()}>{(a) => <>{a().last && <i class="b-gap" />}<One of={a} /></>}</Index>
    </footer>
  );
}

/** The input of a value that he changes in place. Enter and a press beside it keep the text, and Esc gives the old one back. After Enter on a wrong text he stays in the field with the text selected. When he leaves a wrong text, the old one comes back. With `ask`, a text that changes much asks 1 time, and a second Enter does it. In a table, Tab goes to the next field, and in the last one he stays. */
export function Field(p) {
  const [bad, setBad] = createSignal(""); let box, off = false, question = null; const open = () => { box.focus(); box.select(); };
  const save = (stay) => {
    if (off) return false; const t = box.value.trim(), same = t === String(p.value ?? ""), why = same ? "" : t ? p.refuse?.(t) ?? "" : "This field cannot be empty", ask = same || why || (stay && question === t) ? "" : p.ask?.(t); question = ask ? t : null;
    if ((why || ask) && stay) { setBad(why || ask); box.select(); return false; }
    setBad(""); if (why || ask) { box.value = p.value ?? ""; if (ask) set("trial", null); else if (t) set("say", `${t}: ${why}`); } else if (!same) p.onText(t);
    off = !!p.onDone; p.onDone?.(); return true;
  };
  const tab = (e) => { const all = [...box.closest("table").querySelectorAll("[data-tab] :is(.b-edit, input)")], next = all[all.indexOf(box) + (e.shiftKey ? -1 : 1)]; e.preventDefault(); if (!next) box.select(); else if (save(true)) next.click(); };
  onMount(() => { if (p.onDone) open(); }); createEffect(() => { if (p.id && s.naming === p.id && !p.onDone) { set("naming", null); queueMicrotask(open); } });
  return (<><input ref={box} type="text" value={p.value} aria-label={p.label} placeholder={p.needs} data-digits={p.digits ? "" : undefined} data-needs={!p.value && p.needs ? "" : undefined} onPointerDown={(e) => e.stopPropagation()} onInput={() => { setBad(""); question = null; }} onKeyDown={(e) => { if (e.key === "Tab" && p.tab) tab(e); if (e.key === "Enter" && save(true)) box.blur(); if (e.key === "Escape") { box.value = p.value; setBad(""); set("trial", null); off = !!p.onDone; box.blur(); p.onDone?.(); } }} onFocus={(e) => e.currentTarget.select()} onBlur={() => save()} />
    <Show when={bad()}><em>{bad()}</em></Show></>);
}
/** A field with its name, always open. */
export const Entry = (p) => <label class="b-entry"><span>{p.label}</span><Field {...p} /></label>;
/** A text in a list or on a button that he changes at its place. A double press opens the field, as Rename does for the thing with this `id`. With `press`, 1 press opens it. */
export function Edit(p) {
  const [open, setOpen] = createSignal(false); createEffect(() => { if (p.id && s.naming === p.id) { set("naming", null); setOpen(true); } }); const go = (e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); };
  return <Show when={open()} fallback={<span class="b-edit" title={p.press ? "Press to change it" : "Double-click, or press Rename, to change it"} data-press={p.press ? "" : undefined} onClick={(e) => p.press && go(e)} onDblClick={go}>{p.says ?? p.value}</span>}><Field {...p} onDone={() => setOpen(false)} /></Show>;
}
export const Choice = (p) => (
  <div class="b-choice" role="group" aria-label={p.label}><Show when={!p.bare}><span>{p.label}</span></Show><div><For each={p.options}>{(o) => <button type="button" aria-pressed={p.picked === o} disabled={p.off?.(o)} onClick={() => p.onPick(o)}>{p.says?.(o) ?? o}</button>}</For></div></div>
);
export const Slide = (p) => <label class="b-level"><span>{p.label}</span><input type="range" min="0" max="100" value={p.value} disabled={p.off} onInput={(e) => p.onChange(Number(e.currentTarget.value))} /><b>{p.value}</b></label>;
/** The offer in an empty place: 1 press makes what is not there yet. */
export const First = (p) => <button type="button" class="b-first" onClick={() => p.run()}><b>{p.name}</b><span>{p.text}</span></button>;
/** Where a universe goes, in each view that shows a universe. */
export const Goes = (p) => <select class="b-goes" aria-label={`Output of universe ${p.u}`} data-off={outputsOf(p.u).length ? undefined : deaf().includes(p.u) ? "warn" : ""} onPointerDown={(e) => e.stopPropagation()} onChange={(e) => sendTo(p.u, e.currentTarget.value)}><option value="" selected={!outputsOf(p.u).length}>no output</option><For each={show.outputs}>{(o) => <option value={o.id} selected={outputsOf(p.u)[0]?.id === o.id}>{o.name}</option>}</For></select>;

// ---- the universes: 1 view for Patch and I/O
const COLS = { S: 512, M: 64, L: 32 };
const pieces = (at, n, cols) => { const out = []; let a = at % 512, left = n; while (left > 0 && a < 512) { const col = a % cols, w = Math.min(left, cols - col); out.push([Math.floor(a / cols), col, w]); a += w; left -= w; } return out; };
const TINT = { "Moving head": "#5b87b8", Wash: "#b8863a", Bar: "#4f9c8a", Strobe: "#a8a296", Effect: "#9a6bb0", Laser: "#c25a4e", Haze: "#7b8790", Dimmer: "#8f8a55", Panel: "#4d8f5b" };
export const tint = (f) => TINT[kindOf(f)] ?? "#77716a";
export function Universe(p) {
  let map; const [wide, setWide] = createSignal(0); onMount(() => { const seen = new ResizeObserver(() => setWide(map.clientWidth)); seen.observe(map); onCleanup(() => seen.disconnect()); });
  const cols = () => COLS[p.zoom], rows = () => 512 / cols();
  // The name when it fits, else the number of the fixture.
  const text = (f, w) => { const room = (w / cols()) * wide() - 12; return f.name.length * 7 < room || p.zoom !== "S" ? f.name : `${f.no}`.length * 7 + 2 < room ? f.no : ""; };
  const mine = createMemo(() => show.fixtures.flatMap((f) => span(f, f.at).filter(([a]) => uni(a) === p.n).map(([a, n], k) => ({ f, first: k === 0, parts: pieces(a, n, cols()) }))));
  const ghost = createMemo(() => (s.held?.list ?? s.trial ?? (p.links ? [] : plan().map((f) => ({ f, at: f.at })))).flatMap(({ f, at }) => span(f, at).filter(([a]) => uni(a) === p.n).flatMap(([a, n]) => pieces(a, n, cols()))));
  const used = createMemo(() => show.fixtures.reduce((t, f) => t + span(f, f.at).filter(([a]) => uni(a) === p.n).reduce((x, [, n]) => x + n, 0), 0));
  const box = (r, c, w) => ({ left: `${(c / cols()) * 100}%`, width: `${(w / cols()) * 100}%`, top: `${(r / rows()) * 100}%`, height: `${100 / rows()}%` });
  const down = (e, f) => {
    if (e.button || s.held) return; e.stopPropagation();
    const more = e.shiftKey || e.metaKey || e.ctrlKey, back = s.focus !== "fixtures"; if (!s.sel.includes(f.id) || more) pick(f.id, e, show.fixtures.slice().sort((a, b) => a.at - b.at).map((x) => x.id)); else set("focus", "fixtures");
    const from = [e.clientX, e.clientY], at = addressAt(e.clientX, e.clientY), first = Math.min(...s.sel.map((id) => fixture(id).at));
    const move = (m) => { if (Math.hypot(m.clientX - from[0], m.clientY - from[1]) < 5) return; end(); hold("move", at - first, true); over(addressAt(m.clientX, m.clientY)); };
    const end = (u) => { removeEventListener("pointermove", move); removeEventListener("pointerup", end); if (u && !more && !back && s.sel.length > 1) select([f.id]); };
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
      <header onPointerDown={p.onHead}><b>{p.n}</b><span>{used() ? `${used()} of 512` : "free"}</span><Show when={p.zoom !== "S"}><Goes u={p.n} /></Show></header>
      <Show when={p.zoom !== "S"}><div class="b-rows" aria-hidden="true"><For each={Array.from({ length: rows() }, (_, r) => r * cols() + 1)}>{(n) => <span>{n}</span>}</For></div></Show>
      <div ref={map} class="b-map" data-u={p.n} data-cols={cols()} style={{ "--cols": cols(), "--rows": rows() }} onPointerDown={ground}>
        <For each={mine()}>{(m) => <For each={m.parts}>{([r, c, w], k) => (
          <div class="b-block" data-row={m.first && k() === 0 ? m.f.id : undefined} data-sel={s.sel.includes(m.f.id) ? "" : undefined} data-dim={hits(m.f, s.filter) ? undefined : ""} data-was={isNew(m.f) ? "" : undefined} data-gone={s.held?.how === "move" && s.sel.includes(m.f.id) ? "" : undefined} style={{ ...box(r, c, w), "--tint": tint(m.f) }} onPointerDown={(e) => down(e, m.f)} title={`${m.f.name}, ${place(m.f.at)}, ${channels(m.f)} channels${m.f.was != null ? `, was ${place(m.f.was)}` : ""}`}>
            <Show when={k() === 0 && text(m.f, w)}>{(t) => <span>{t()}</span>}</Show>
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
export const universeCount = () => Math.min(64, Math.max(8, lastUniverse() + 2, ...(s.trial ?? []).map(({ at }) => uni(at) + 1)));

// ---- light: the values ease to their goal, then each picture reads them
export const shown = new Map(); // as `light`, for the preview of a cue
export const light = new Map(); // id of a fixture or of a group that stands for its fixtures -> { rgb: Float32Array(heads * 3), way: [pan, tilt] for each lamp }
export const [beat, setBeat] = createSignal(0);
let last = performance.now(), count = 0;
const seedOf = (id) => (typeof id === "number" ? id : [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7)) * 997;
/** What gives 1 head its light now, from the layers `all`: [the colour of its FX, its values, the part of the intensity FX from 0 to 1]. A newer colour takes the place of a colour FX. The FX of intensity and position work on what is below them. An intensity FX with no light below it gives white light, so its button is never dark. */
function lookNow(f, h, [cols, rows], all) {
  const fx = (g) => { const got = fxRuns(f, h, g, all); if (!got) return; const [v, i, most] = got, n = cols * rows; return [fxNow({ ...v, size: (v.size * most) / 100 }, clock.beats, [((h % cols) + 0.5) / cols, (Math.floor(h / cols) + 0.5) / rows], seedOf(f.id) + h, v.one ? v.i : v.i * n + h, v.one ? v.of : v.of * n), i]; };
  const run = fx("Colour"), plain = seek(f, h, "r", all) ?? seek(f, h, "c", all) ?? seek(f, h, "C", all), size = fx("Intensity"), bare = size && !run && !plain && !seek(f, h, "d", all);
  return [bare && mixes(f) ? [1, 1, 1] : run && !(plain && plain[1] < run[1]) ? run[0] : undefined, (l) => (l === "d" && bare ? 100 : level(f, h, l, all)), size ? size[0] : 1];
}
const headNow = (f, h, board, all) => { const [own, get, part] = lookNow(f, h, board, all); return colourOf(f, get, own).map((x) => x * part); };
/** The light of Find and Highlight on this fixture: 1, or less while Find flashes, or 0 when they are off. */
const finds = (f, now) => (s.high && (s.sel.includes(f.id) || s.grp.includes(f.id)) ? 1 : !s.find.includes(f.id) ? 0 : now % 500 < 300 ? 1 : 0.05);
/** The light of all fixtures into `light`. On the stage, Blackout wins over all: also over Highlight and Find. `ease`: the time of the fade that runs. */
function shine(light, all, now, dt, ease, stage) {
    const k = ease <= 0.02 ? 1 : 1 - Math.exp((-dt * 3.2) / ease), list = bodies(), ids = new Set(list.map((f) => f.id)), split = new Set(all.flatMap(({ values }) => { const v = unwrap(values); return Object.keys(v).filter((key) => key.includes("/") || v[key]["!Colour"] || v[key]["!Intensity"]).map(ownerOf); }));
    for (const id of light.keys()) if (!ids.has(id)) light.delete(id);
    for (const f of list) {
      const n = headsOf(f), board = boardOf(f), mine = groupsOf(f.id); let l = light.get(f.id); if (!l || l.rgb.length !== n * 3) light.set(f.id, (l = { rgb: new Float32Array(n * 3), way: Array.from({ length: f.group ? n : 1 }, () => [50, 50]) }));
      const parts = f.group || split.has(f.id) || mine.some(([g]) => split.has(g)), q = !stage ? 1 : s.hand[f.id] || parts || mine.some(([g]) => s.hand[g]) ? Math.max(k, 0.55) : k; let same;
      const strobe = lettersOf(f).includes("s") ? level(f, null, "s", all) ?? 0 : 0, black = stage && s.blackout, dark = black || (strobe && ((now / 1000) * (2 + strobe / 8)) % 1 >= 0.45), find = stage && !black && finds(f, now);
      for (let h = 0; h < n; h++) {
        const c = find || dark || (!parts && h) ? same : headNow(f, h, board, all); same ??= c;
        const goal = find ? [find, find, find] : dark ? [0, 0, 0] : c.map((x) => (stage ? (x * s.master) / 100 : x)), quick = dark || strobe || find ? 1 : q;
        for (let i = 0; i < 3; i++) l.rgb[h * 3 + i] += (goal[i] - l.rgb[h * 3 + i]) * quick;
      }
      l.way.forEach((aim, h) => { const way = fxRuns(f, h, "Position", all), d = way ? fxNow({ ...way[0], size: (way[0].size * way[2]) / 100 }, clock.beats, [f.group ? (h + 0.5) / n : 0.5, 0.5], 0) : [0, 0], speed = Math.min(Math.max(q, way ? 0.4 : 0), way ? 1 : 0.25); ["P", "T"].forEach((x, i) => { aim[i] += (level(f, f.group ? h : null, x, all) + d[i] - aim[i]) * speed; }); });
    }
}
export function runLight(tick) {
  const frame = (now) => {
    const dt = Math.min(0.1, (now - last) / 1000), look = preview(); last = now; clock.beats += (dt * show.tempo.bpm) / 60; tick(now);
    shine(light, layers(), now, dt, easing(), true); if (look) shine(shown, look, now, dt, 0, false);
    if (++count % 4 === 0) setBeat(count);
    raf = requestAnimationFrame(frame);
  };
  let raf = requestAnimationFrame(frame); onCleanup(() => cancelAnimationFrame(raf));
}
export const lightOf = (id, of = light) => { beat(); const l = of.get(id); if (!l) return "#0a0908"; let r = 0, g = 0, b = 0; const n = l.rgb.length / 3; for (let i = 0; i < n; i++) { r += l.rgb[i * 3]; g += l.rgb[i * 3 + 1]; b += l.rgb[i * 3 + 2]; } return css([r / n, g / n, b / n]); };
/** How bright a fixture is now in percent, also one with no dimmer. */
export const brightOf = (id) => { beat(); return Math.round(Math.max(0, ...(light.get(id)?.rgb ?? [])) * 100); };

/** What goes out on 512 channels in percent. `parts`: [first address of the universe, the output, its first channel]. A test takes the place of the light, and Blackout of both. */
export function outNow(u, o, first = 1) {
  const out = new Float32Array(512); for (const f of u ? show.fixtures : []) {
    if (f.panel) { const l = light.get(f.id); if (l) wireOf(f).forEach(([px, at]) => { if (uni(at) === u) for (let i = 0; i < 3; i++) out[(at % 512) + i] = l.rgb[px * 3 + i] * 100; }); }
    else if (uni(f.at) === u) outOf(f).forEach((x, i) => { out[(f.at % 512) + i] = x; }); }
  if (o) for (let i = 0; i < 512; i++) { const v = tried(o, first + i); if (v !== undefined) out[i] = s.blackout ? 0 : v / 2.55; }
  return out;
}
/** The values of a fixture in percent as they go out, with FX, Find and Highlight. The n-th red is that of the n-th head. */
function outOf(f) {
  const all = [...modeOf(f).letters], heads = headsOf(f), find = finds(f, performance.now()), dimmer = all.includes("d"), looks = [], seen = {}, way = light.get(f.id)?.way[0] ?? [50, 50];
  const look = (h) => (looks[h] ??= find ? [[1, 1, 1], (l) => (l === "d" || (l === "u" && !mixes(f)) ? 100 : 0), find] : lookNow(f, h, boardOf(f), layers()));
  return all.map((x) => {
    const h = Math.min(heads - 1, (seen[x] = (seen[x] ?? -1) + 1)), [own, get, part] = look(h), power = s.blackout ? 0 : part * (find ? 1 : s.master / 100), colour = groupOf(x) === "Colour" && x !== "C";
    const v = x === "P" ? way[0] : x === "T" ? way[1] : (own && colour ? valuesFor(f, own)[x] : undefined) ?? get(x) ?? 0;
    return v * (x === "d" || (!dimmer && "so".includes(x)) ? power : colour && !dimmer ? ((get("d") ?? 0) / 100) * power : 1);
  });
}
const wireOf = (f) => { const at = addresses(f.panel, f.at); return wire(f.panel).map(([x, y], n) => [y * f.panel.cols + x, at[n]]); };
/** The 512 channels of a universe as bars, live. */
export function Bars(p) {
  let canvas; createEffect(() => { beat(); const u = p.u, o = p.out, first = p.first ?? 1; if (!canvas?.clientWidth) return; const w = (canvas.width = canvas.clientWidth * 2), h = (canvas.height = canvas.clientHeight * 2), c = canvas.getContext("2d"), v = outNow(u, o, first), d = w / 512; c.fillStyle = "#151310"; c.fillRect(0, 0, w, h); c.fillStyle = "#2b2722"; for (let i = 0; i < 512; i += 32) c.fillRect(i * d, 0, 1, h);
    if (o && tryOf(o).how !== "Off") { const x = tryOf(o), a = Math.max(0, x.from - first), b = Math.min(511, x.to - first); if (b >= a) { c.fillStyle = "#3a2430"; c.fillRect(a * d, 0, (b - a + 1) * d, h); } }
    c.fillStyle = "#f4efe6"; v.forEach((x, i) => { if (x) c.fillRect(i * d, h - (x / 100) * h, Math.max(1.5, d - 0.5), (x / 100) * h); }); });
  return <canvas class="b-bars" ref={canvas} aria-label="Output values of the 512 channels" />;
}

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
    <View name="Rig" flush reading={preview() ? `Preview of ${stackNow().name}, cue ${cuesNow()[0] + 1}` : ""} tools={<button type="button" class="b-small" aria-pressed={s.arrange} onClick={() => set("arrange", !s.arrange)} title="Drag each fixture to its position on the stage">Arrange</button>}>
      <div class="b-rig"><canvas ref={canvas} data-arrange={s.arrange ? "" : undefined} aria-label="The rig" onPointerDown={down} onPointerMove={(e) => { point = hitAt(e)?.[0] ?? null; }} onPointerLeave={() => { point = null; }} /></div></View>
  );
}
