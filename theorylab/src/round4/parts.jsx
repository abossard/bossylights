// The parts that the widgets share: the heading, the fields, the actions, the universes and the light.
import { shownCue, tried } from "./cue-contents/edits.js";
import { children, createEffect, createMemo, createSignal, For, Index, onCleanup, onMount, Show } from "solid-js";
import { unwrap } from "solid-js/store";
import { Button } from "../../../ui/src/kit/index.ts";
import { boardOf, channels, controlsOf, css, driven, fxNow, groupOf, headsOf, homeOn, kindOf, lampOf, listOn, mixes, ownerOf, pixelsAt, place, span, stripes, uni, valuesFor } from "./model.js";
import { flash, turned } from "./beam.js";
import { beamLook, hasOwn } from "./ranges.js";
import { accept, actionsNow, answers, boardFor, cellOf, clock, deaf, easing, fixture, fxRuns, goBeat, groupPower, groupsOf, hits, hold, lastUniverse, layers, level, look, mutes, onScreen, outputsOf, over, pick, plan, plays, preview, rawBodies, ready, reject, s, seek, select, set, shared, show, thing, wasOf } from "./store.js";
import { movesOf, runOf, stillOf } from "./fxrun.js";
import { hear, LOOP } from "./music.js";
import { burden, framed, spend, TOO_SLOW } from "./load.js";
import { peek, previewLayers } from "./things.js";

export const View = (p) => { const reading = children(() => p.reading); return (
  <section class={`b-view ${p.class ?? ""}`} aria-label={p.name}>
    <header class="b-head"><h2>{p.name}</h2><Show when={reading()}><span>{reading()}</span></Show><div class="b-head-tools">{p.tools}</div></header>
    <div class="b-body" data-flush={p.flush ? "" : undefined}>{p.children}</div>
  </section>
); };

/** Makes an element a thing for the keys, see keys.js. `now`: it is selected. `pick(e)`: an arrow came to it. `press(e)`: Enter on it, when that is not the Enter of the actions. */
export const item = (now, pick, press) => ({ tabindex: -1, "data-item": now ? "now" : "", "on:frame": (e) => pick?.(e.detail), "on:press": (e) => { if (press) { e.preventDefault(); press(e.detail); } } });
/** Scrolls only this box until the element is in view, below a heading that stays at the top (scroll-padding-top). scrollIntoView also moves each box around it, for example the list of all widgets. */
export function bring(box, el) { if (!box || !el) return; const a = box.getBoundingClientRect(), b = el.getBoundingClientRect(), head = parseFloat(getComputedStyle(box).scrollPaddingTop) || 0, way = (from, to, low, high) => (low < from ? low - from : high > to ? Math.min(high - to, low - from) : 0); box.scrollTop += way(a.top + head, a.bottom, b.top, b.bottom); box.scrollLeft += way(a.left, a.right, b.left, b.right); }
/** A name that gets shorter in front of its number: Intimidator Sp… 7. So he knows which one it is. */
export const Name = (p) => { const cut = () => p.of.match(/^(.*\S)(\s+\d+)$/) ?? [p.of, p.of, ""]; return <span class="b-name-cut" title={p.of}><span>{cut()[1]}</span><span>{cut()[2]}</span></span>; };

// ---- actions: those of the widget that he used last. Each action has its place, also while it is off. Remove is alone at the right end
export const actions = () => actionsNow()?.list().filter(Boolean) ?? [];
/** A press that takes much away asks 1 time: the line at the left says what goes. */
export const press = (a) => { if (a.off) return set("say", `${a.name}: ${a.off}`); if (a.ask && s.asked !== a.ask) return set({ asked: a.ask, say: a.ask }); set({ asked: null, ...(a.ask ? { say: "" } : {}) }); a.run(); };
export function Actions() {
  // The places are fixed, so a button stays the same element while its text and its state change. The function in Show needs its argument: without it, Solid makes all buttons again at each change, and a press gets lost.
  const One = (p) => { const a = p.of, key = () => a().keyName ?? a().key, asks = () => a().ask && s.asked === a().ask, field = a().view, off = createMemo(() => (a().off ? key() ?? " " : undefined)); return <div class="b-act" title={a().off ? `${a().name}: ${a().off}` : a().name} style={{ "--wide": a().wide ?? 1 }}>{field ? field() : <Button kind={a().on === undefined ? "action" : "toggle"} state={a().on ? "on" : "off"} label={a().name} sub={asks() ? "Press again" : [key(), a().sub].filter(Boolean).join(" · ") || " "} filled={(a().main && !a().off) || asks()} colour={a().colour ?? "plain"} off={off()} onPress={() => press(a())} />}</div>; };
  return (
    <div class="b-actions" role="toolbar" aria-label="Actions">
      <div class="b-what"><b>{actionsNow()?.what() ?? s.layout}</b><span class="b-say" role="status" title={s.say}>{s.say}</span><Show when={s.offer?.say === s.say && s.offer}>{(x) => <button type="button" class="b-small b-offered" onClick={() => x().run()}>{x().name}</button>}</Show></div>
      <Show when={actionsNow()} keyed>{(_) => { const list = createMemo(actions); return <Index each={list()}>{(a) => <>{a().last && <i class="b-gap" />}<One of={a} /></>}</Index>; }}</Show>
    </div>
  );
}

/** The input of a value that he changes in place. Enter and a press beside it keep the text, and Esc gives the old one back. After Enter on a wrong text he stays in the field with the text selected. When he leaves a wrong text, the old one comes back. With `ask`, a text that changes much asks 1 time, and a second Enter does it. In a table, Tab goes to the next field, and in the last one he stays. With `keeps`, a wrong text and its reason stay, and nothing is added until it is right (`s.wrong`). */
export function Field(p) {
  const [bad, setBad] = createSignal(""); let box, off = false, typed = false, question = null; onCleanup(() => { off = true; if (p.keeps && s.wrong) set("wrong", null); });
  // A text with a condition is a computation in Solid. Read in an event, it has no owner: it stays after the field is gone, and stops the desk when its thing is gone too. So the events read these.
  const value = createMemo(() => p.value), name = createMemo(() => p.label); const open = () => { box.focus(); box.select(); };
  const save = (stay) => {
    if (off) return false; const t = box.value.trim(), same = !typed || t === String(value() ?? ""), why = same ? "" : t ? p.refuse?.(t) ?? "" : "This field cannot be empty", ask = same || why || (stay && question === t) ? "" : p.ask?.(t); question = ask ? t : null;
    if (p.keeps) set("wrong", why ? `${name()}: ${why}` : null); if ((why || ask) && (stay || p.keeps)) { setBad(why || ask); if (stay) box.select(); return false; }
    setBad(""); if (why || ask) { box.value = value() ?? ""; typed = false; if (ask) set("trial", null); else if (t) set("say", `${t}: ${why}`); } else if (!same) { typed = false; p.onText(t); }
    off = !!p.onDone; p.onDone?.(); return true;
  };
  const tab = (e) => { const all = [...box.closest("table").querySelectorAll("[data-tab] :is(.b-edit, input)")], next = all[all.indexOf(box) + (e.shiftKey ? -1 : 1)]; e.preventDefault(); if (!next) box.select(); else if (save(true)) next.click(); };
  onMount(() => { if (p.onDone) open(); }); createEffect(() => { if (p.id && s.naming === p.id && !p.onDone) { set("naming", null); queueMicrotask(open); } });
  return (<><input ref={box} type="text" value={p.value} aria-label={p.label} placeholder={p.needs} data-digits={p.digits ? "" : undefined} data-needs={!p.value && p.needs ? "" : undefined} onPointerDown={(e) => e.stopPropagation()} onInput={() => { typed = true; setBad(""); question = null; }} onKeyDown={(e) => { if (e.key === "Tab" && p.tab) tab(e); if (e.key === "Enter" && save(true)) box.blur(); if (e.key === "Escape") { box.value = value(); typed = false; setBad(""); if (p.keeps) set("wrong", null); set("trial", null); off = !!p.onDone; box.blur(); p.onDone?.(); } }} onFocus={(e) => e.currentTarget.select()} onBlur={() => save()} />
    <Show when={bad()}><em>{bad()}</em></Show></>);
}
/** A field with its name, always open. */
export const Entry = (p) => <label class="b-entry"><span>{p.label}</span><Field {...p} /></label>;
/** A text in a list or on a button that he changes at its place. A double press opens the field, as Rename does for the thing with this `id`. With `press`, 1 press opens it. */
export function Edit(p) {
  const [open, setOpen] = createSignal(false); createEffect(() => { if (p.id && s.naming === p.id) { set("naming", null); setOpen(true); } }); const go = (e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); };
  return <Show when={open()} fallback={<span class="b-edit" title={p.press ? "Press to change it" : "Double-click, or press Rename, to change it"} data-press={p.press ? "" : undefined} onClick={(e) => p.press && go(e)} onDblClick={go} {...(p.press ? { role: "button", tabindex: 0 } : {})}>{p.says ?? p.value}</span>}><Field {...p} onDone={() => setOpen(false)} /></Show>;
}
/** The rows that are selected after a press on `x`, in each table of cues: with Shift from the first selected one to here, with Command one more or one less. */
export const pickRows = (list, sel, x, e) => { if (e.shiftKey && sel.length) { const [a, b] = [list.indexOf(sel[0]), list.indexOf(x)]; return a <= b ? list.slice(a, b + 1) : list.slice(b, a + 1).reverse(); } return e.metaKey || e.ctrlKey ? (sel.includes(x) ? sel.filter((y) => y !== x) : [...sel, x]) : [x]; };
export const Choice = (p) => (
  <div class="b-choice" role="group" aria-label={p.label} data-short={p.short ? "" : undefined}><Show when={!p.bare}><span>{p.label}</span></Show><div><For each={p.options}>{(o) => <button type="button" aria-pressed={p.picked === o} disabled={p.off?.(o)} onClick={() => p.onPick(o)}>{p.says?.(o) ?? o}</button>}</For></div>
    {/* `short`: in a narrow widget it is 1 line, the name and the value of now. A press shows all values. */}
    <Show when={p.short}><select aria-label={`${p.label}, short`} onChange={(e) => p.onPick(p.options.find((o) => `${o}` === e.currentTarget.value))}><For each={p.options}>{(o) => <option value={o} selected={p.picked === o}>{p.says?.(o) ?? o}</option>}</For></select></Show></div>
);
/** A choice from a long list: [[id, name]]. */
export const Pick = (p) => <label class="b-for"><span>{p.label}</span><select aria-label={p.name ?? p.label} onChange={(e) => p.onPick(e.currentTarget.value)}><For each={p.of}>{([id, name]) => <option value={id} selected={p.picked === id}>{name}</option>}</For></select></label>;
export const Slide = (p) => <label class="b-level"><span>{p.label}</span><input type="range" min="0" max="100" value={p.value} disabled={p.off} onInput={(e) => p.onChange(Number(e.currentTarget.value))} /><b>{p.says ?? p.value}</b></label>;
/** A drag that changes a value from 0 to 100 by its way, so a press alone changes nothing. `long`: the way for 100, in widths of the element. */
export function byDrag(e, value, onChange, long = 1) { if (e.button) return; const box = e.currentTarget, from = e.clientX, far = Math.max(1, box.clientWidth * long), move = (m) => onChange(Math.round(Math.max(0, Math.min(100, value + ((m.clientX - from) / far) * 100)))), end = () => { box.removeEventListener("pointermove", move); box.removeEventListener("pointerup", end); }; box.setPointerCapture(e.pointerId); box.addEventListener("pointermove", move); box.addEventListener("pointerup", end); }
/** Accept and Reject for severe changes. */
export const Decide = (p) => { const n = () => (p.all && p.of.length > 1 ? " all" : ""); return <span class="b-decide"><button type="button" class="b-small" onClick={() => accept(p.of)}>Accept{n()}</button><button type="button" class="b-small" onClick={() => reject(p.of)}>Reject{n()}</button></span>; };
/** A small whole number with - and +, from `low` to `high`. */
export const Steps = (p) => <div class="b-steps" role="group" aria-label={p.label}><span>{p.label}</span><button type="button" aria-label={`${p.label} less`} disabled={p.value <= p.low} onClick={() => p.onChange(p.value - 1)}>−</button><b>{p.value}</b><button type="button" aria-label={`${p.label} more`} disabled={p.value >= p.high} onClick={() => p.onChange(p.value + 1)}>+</button></div>;
/** The offer in an empty place: 1 press makes what is not there yet. */
export const First = (p) => <button type="button" class="b-first" onClick={() => p.run()}><b>{p.name}</b><span>{p.text}</span></button>;
/** The lamp of an output. Green is only for a device that answers. */
export const lampOfOutput = (o) => (!ready(o) ? "warn" : !answers(o) ? "sent" : o.unis.length ? "ok" : "off");
/** The outputs of a universe, only to read. The widgets for the devices set them. */
export const Sent = (p) => { const to = () => outputsOf(p.u).map((o) => o.name).join(", "); return <small class="b-sent" title={to()} data-off={to() ? undefined : deaf().includes(p.u) ? "warn" : ""}>{to() || "no output"}</small>; };

/** Each fault with its reason, and 1 button that shows the place. `here`: the place that he looks at. */
export const Faults = (p) => <ul><For each={p.of}>{(x) => <li><i data-lamp={x.lamp} /><b>{x.name}</b><p>{x.why}</p><Show when={p.here !== `${x.at} ${x.place}`}><button type="button" class="b-small" onClick={() => { set("menu", null); x.show(); }}>{x.place}</button></Show></li>}</For></ul>;
/** 1 line for the load: enough power or not, with a bar. */
export function LoadLine() {
  const part = createMemo((old) => (beat() % 32 && old !== undefined ? old : Math.min(1, burden()))), slow = () => part() > TOO_SLOW;
  return <p class="b-power" data-slow={slow() ? "" : undefined} style={{ "--part": `${Math.max(2, part() * 100)}%` }}><b>{slow() ? "This computer is too slow" : "This computer has enough power"}</b><i /><small>{Math.round(part() * 100)} % in use, measured in this mockup</small></p>;
}

// ---- the universes: 1 view for Patch and I/O
const COLS = { S: 512, M: 64, L: 32 };
const pieces = (at, n, cols) => { const out = []; let a = at % 512, left = n; while (left > 0 && a < 512) { const col = a % cols, w = Math.min(left, cols - col); out.push([Math.floor(a / cols), col, w]); a += w; left -= w; } return out; };
const TINT = { "Moving head": "#5b87b8", Wash: "#b8863a", Bar: "#4f9c8a", Strobe: "#a8a296", Effect: "#9a6bb0", Laser: "#c25a4e", Haze: "#7b8790", Dimmer: "#8f8a55", Panel: "#4d8f5b" };
export const tint = (f) => TINT[kindOf(f)] ?? "#77716a";
export function Universe(p) {
  let map; const [wide, setWide] = createSignal(0); onMount(() => { const seen = new ResizeObserver(() => setWide(map.clientWidth)); seen.observe(map); onCleanup(() => seen.disconnect()); });
  const cols = () => COLS[p.zoom], rows = () => 512 / cols();
  // The name when 3 letters of it have room.
  const text = (f, w) => ((w / cols()) * wide() - 12 > 18 ? f.name : ""), longest = (parts) => parts.reduce((best, [, , w], i) => (w > parts[best][2] ? i : best), 0);
  const mine = createMemo(() => show.fixtures.flatMap((f) => span(f, f.at).filter(([a]) => uni(a) === p.n).map(([a, n], k) => ({ f, first: k === 0, parts: pieces(a, n, cols()) }))));
  const ghost = createMemo(() => (s.held?.list ?? s.trial ?? (p.links ? [] : plan().map((f) => ({ f, at: f.at })))).flatMap(({ f, at }) => span(f, at).filter(([a]) => uni(a) === p.n).flatMap(([a, n]) => pieces(a, n, cols()))));
  const used = createMemo(() => show.fixtures.reduce((t, f) => t + span(f, f.at).filter(([a]) => uni(a) === p.n).reduce((x, [, n]) => x + n, 0), 0));
  const moved = (f) => { const old = wasOf(f); return old && old.at !== f.at ? `, was ${place(old.at)}` : ""; };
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
      <header onPointerDown={p.onHead}><b>{p.n}</b><span>{used() ? `${used()} of 512` : "free"}</span><Show when={p.zoom !== "S"}><Sent u={p.n} /></Show></header>
      <Show when={p.zoom !== "S"}><div class="b-rows" aria-hidden="true"><For each={Array.from({ length: rows() }, (_, r) => r * cols() + 1)}>{(n) => <span>{n}</span>}</For></div></Show>
      <div ref={map} class="b-map" data-u={p.n} data-cols={cols()} style={{ "--cols": cols(), "--rows": rows() }} onPointerDown={ground}>
        <For each={mine()}>{(m) => <For each={m.parts}>{([r, c, w], k) => (
          <div class="b-block" {...(m.first && k() === 0 && !p.links ? item(s.from === m.f.id && s.sel.includes(m.f.id), (e) => pick(m.f.id, e, show.fixtures.slice().sort((a, b) => a.at - b.at).map((y) => y.id)), () => look("details", { naming: "fixture" })) : {})} data-row={m.first && k() === 0 ? m.f.id : undefined} data-sel={s.sel.includes(m.f.id) ? "" : undefined} data-dim={hits(m.f, s.filter) ? undefined : ""} data-was={wasOf(m.f) ? "" : undefined} data-gone={s.held?.how === "move" && s.sel.includes(m.f.id) ? "" : undefined} style={{ ...box(r, c, w), "--tint": tint(m.f) }} onPointerDown={(e) => down(e, m.f)} title={`${m.f.name}, ${place(m.f.at)}, ${channels(m.f)} channels${moved(m.f)}`}>
            <Show when={k() === longest(m.parts) && text(m.f, w)}>{(t) => <span><Name of={t()} /></span>}</Show>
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
export const light = new Map(); // id of a fixture or of a group that stands for its fixtures -> { rgb: Float32Array(heads * 3), way: [pan, tilt] for each lamp, lamp: the colour of the first head before its wheel, look: what its wheels and its lens do (see beam.js), angles: of what turns }
export const [beat, setBeat] = createSignal(0);
/** What the FX hear now: the song that plays, else music that has no end. Both are simulated. */
export const soundNow = () => hear(clock.track?.() ?? LOOP, clock.beats, show.tempo.bpm, clock.time);
let last = performance.now(), count = 0;
const seedOf = (id) => (typeof id === "number" ? id : [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7)) * 997;
/** What an FX with layers gives to 1 head now, or undefined: { colour, get, out, i: its layer in `all`, most: the level of it }, see `driven`. `all.where` keeps the pictures of the stage, of the preview and of the small pictures apart, and `all.still` stands still. */
function scriptAt(f, h, all) {
  const got = fxRuns(f, h, "Script", all); if (!got) return; const [v, i, most] = got, id = v.g ?? f.id, board = boardFor(v, id), cells = board.at.get(`${f.id}/${h}`) ?? board.at.get(f.id), cell = cells?.[cells.length > 1 ? h ?? 0 : 0]; if (cell === undefined) return;
  const p = all.still ? stillOf(v, board.columns, board.rows) : runOf(`${all.where ?? "stage"} ${all[i].x?.id ?? (all[i].hand ? "hand" : i)} ${v.on?.join() ?? id}`).picture(v, board.columns, board.rows, soundNow()), o = cell * 4;
  return { ...driven(f, v, [p[o] / 255, p[o + 1] / 255, p[o + 2] / 255]), i, most };
}
/** The value of a channel now, with what an FX with layers gives to it. */
const driveLevel = (f, h, all, run = scriptAt(f, h, all)) => (l) => { const v = run?.get(l); if (v === undefined || (seek(f, h, l, all)?.[1] ?? 99) < run.i) return level(f, h, l, all); return l === "d" ? (v * run.most) / 100 : v; };
/** What gives 1 head its light now, from the layers `all`: [the colour of its FX, its values, the part of the intensity FX from 0 to 1]. A newer colour takes the place of a colour FX. The FX of intensity and position work on what is below them. An intensity FX with no light below it gives white light, so its button is never dark. */
function lookNow(f, h, [cols, rows], all, beats = clock.beats) {
  const fx = (g) => { const got = fxRuns(f, h, g, all); if (!got) return; const [v, i, most] = got, n = cols * rows; return [fxNow({ ...v, size: (v.size * most) / 100 }, beats * (all[i].speed ?? 1), [((h % cols) + 0.5) / cols, (Math.floor(h / cols) + 0.5) / rows], seedOf(f.id) + h, v.one ? v.i : v.i * n + h, v.one ? v.of : v.of * n), i]; };
  const drive = scriptAt(f, h, all), at = driveLevel(f, h, all, drive), run = fx("Colour"), plain = seek(f, h, "r", all) ?? seek(f, h, "c", all) ?? seek(f, h, "C", all), size = fx("Intensity"), bare = size && !run && !plain && !seek(f, h, "d", all) && !drive;
  const layered = drive?.colour && !(plain && plain[1] < drive.i) && !(run && run[1] < drive.i);
  return [layered ? drive.colour : bare && mixes(f) ? [1, 1, 1] : run && !(plain && plain[1] < run[1]) ? run[0] : undefined, (l) => (l === "d" && bare ? 100 : at(l)), size ? size[0] : 1, layered ? drive.out : null];
}
const headNow = (f, h, board, all, beats) => { const [own, get, part] = lookNow(f, h, board, all, beats); return lampOf(f, get, own).map((c) => c.map((x) => x * part)); };
/** The light with these values over all that is on the stage, for a preview: gives (thing, head) -> { rgb, get: the value of a channel in percent }. */
export function draftLight(values) { const all = Object.assign(shared([{ values, hand: true }, ...layers()], rawBodies()), { where: "draft" }); return (f, h) => { const [own, get, part] = lookNow(f, h, boardOf(f), all); return { rgb: lampOf(f, get, own)[0].map((x) => x * part), get }; }; }
/** Where the head `h` looks now: [pan, tilt] in percent, with its movement FX. */
const wayNow = (f, h, n, all, beats = clock.beats) => { const way = fxRuns(f, h, "Position", all), got = !way && fxRuns(f, h, "Script", all), moves = got ? movesOf(got[0]) : [], d = moves.length ? moves.map((m) => fxNow({ ...m, i: got[0].i ?? 0, of: got[0].of ?? 1, one: false, size: (m.size * got[2]) / 100 }, beats * m.way * (all[got[1]].speed ?? 1), [f.group ? (h + 0.5) / n : 0.5, 0.5], 0)).reduce((a, b) => [a[0] + b[0], a[1] + b[1]]) : way ? fxNow({ ...way[0], size: (way[0].size * way[2]) / 100 }, beats * (all[way[1]].speed ?? 1), [f.group ? (h + 0.5) / n : 0.5, 0.5], 0) : [0, 0]; return ["P", "T"].map((x, i) => level(f, f.group ? h : null, x, all) + d[i]); };
/** Has each head a light of its own with these values? */
const perHead = (part) => part["!Colour"] || part["!Intensity"] || part["!Script"];
/** The light of these values alone at this level, for a small picture: 1 entry for each fixture of the rig, and for each group that has no fixture yet. One that the values do not control is `off`, so the picture shows which fixtures get light. A panel has at most 16 x 4 points here. No fade, and nothing of the stage.
 * { f, cols, rows, rgb: the points, lamp, look, ways: where each head looks, path(beats, h): the same at another time when it moves, fx: its intensity FX } */
const small = new WeakMap(); let smalls = 0;
export function lightFor(values, beats, still, level = 100) {
  const v = unwrap(values), old = drawn.get(v); if (old?.beats === beats && old.still === still && old.count === count && old.level === level) return old.list; const here = rawBodies(), all = Object.assign(shared([{ values, x: { level } }], here), { still, where: small.get(v) ?? small.set(v, `small ${smalls++}`).get(v) }), keys = new Set(Object.keys(v).map(ownerOf)), each = Object.keys(v).some((k) => k.includes("/") || perHead(v[k]));
  const list = here.map((f) => {
    const [c0, r0] = boardOf(f), n = headsOf(f), cols = Math.min(c0, 16), rows = Math.min(r0, 4), rgb = []; let lamp; if (!keys.has(f.id) && !groupsOf(f.id).some(([g]) => keys.has(g))) return { f, cols, rows, off: true, rgb: Array(cols * rows).fill([0, 0, 0]), look: {}, ways: [[50, 50]] };
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { if (!each && !f.group && rgb.length) { rgb.push(rgb[0]); continue; } const [c, l] = headNow(f, Math.floor(((y + 0.5) / rows) * r0) * c0 + Math.floor(((x + 0.5) / cols) * c0), [c0, r0], all, beats); lamp ??= l; rgb.push(c); }
    const moves = fxRuns(f, 0, "Position", all) ?? (movesOf(fxRuns(f, 0, "Script", all)?.[0] ?? { layers: [] }).length ? [{ beats: 8 }] : null), size = fxRuns(f, 0, "Intensity", all);
    return { f, cols, rows, rgb, lamp, look: beamLook(controlsOf(f).all, driveLevel(f, 0, all)), ways: Array.from({ length: f.group ? n : 1 }, (_, h) => wayNow(f, h, n, all, beats)), path: moves && ((to, h) => wayNow(f, h, n, all, to)), beats: moves?.[0].beats, fx: size?.[0] };
  });
  drawn.set(v, { beats, still, count, level, list }); return list;
}
/** The light of the last picture of these values: the page, the Library and Running show the same cue at the same time. */
const drawn = new WeakMap();
/** The parts of a look that fade. A wheel, a prism and a shutter change at the start of the fade. */
const FADES = { zoom: 0.5, focus: 0.5, iris: 0, frost: 0 };
/** The light of Find and Highlight on this fixture: 1, or less while Find flashes, or 0 when they are off. */
const finds = (f, now) => (s.high && (s.sel.includes(f.id) || s.grp.includes(f.id)) ? 1 : !s.find.includes(f.id) ? 0 : now % 500 < 300 ? 1 : 0.05);
/** The light of all fixtures into `light`. On the stage, Blackout wins over all: also over Highlight and Find. `ease`: the time of the fade that runs. */
function shine(light, all, now, dt, ease, stage) {
    const k = ease <= 0.02 ? 1 : 1 - Math.exp((-dt * 3.2) / ease), list = rawBodies(), ids = new Set(list.map((f) => f.id)), split = new Set(all.flatMap(({ values }) => { const v = unwrap(values); return Object.keys(v).filter((key) => key.includes("/") || perHead(v[key])).map(ownerOf); }));
    all = Object.assign(shared(all, list), { where: stage ? "stage" : "shown" }); for (const id of light.keys()) if (!ids.has(id)) light.delete(id);
    for (const f of list) {
      const n = headsOf(f), board = boardOf(f), mine = groupsOf(f.id); let l = light.get(f.id); if (!l || l.rgb.length !== n * 3) light.set(f.id, (l = { rgb: new Float32Array(n * 3), top: 0, lamp: [0, 0, 0], look: {}, way: Array.from({ length: f.group ? n : 1 }, () => [50, 50]) }));
      const parts = f.group || split.has(f.id) || mine.some(([g]) => split.has(g)), q = !stage ? 1 : s.hand[f.id] || parts || mine.some(([g]) => s.hand[g]) ? Math.max(k, 0.55) : k, black = stage && s.blackout, mute = stage ? mutes().get(f.id) : undefined, find = stage && !black && finds(f, now); let same;
      const goal = find ? {} : beamLook(controlsOf(f).all, driveLevel(f, 0, all)), open = black ? 0 : find ? 1 : flash(goal, now / 1000), quick = goal.strobe || open < 0.02 || find;
      for (const [x, home] of Object.entries(FADES)) if (goal[x] !== undefined || l.look[x] !== undefined) { const to = goal[x] ?? home, from = l.look[x] ?? home; goal[x] = Math.abs(to - from) < 0.004 ? to : from + (to - from) * q; }
      l.angles = turned(l.angles, goal, dt); l.look = goal;
      const move = (at, i, to) => { at[i] += (to - at[i]) * (quick ? 1 : q); };
      for (let h = 0; h < n; h++) {
        const c = find ? [[find, find, find], [find, find, find]] : (!parts && h ? same : headNow(f, h, board, all)); same ??= c; const power = mute === true || mute?.has(h) ? 0 : find ? 1 : open * (stage ? (s.master / 100) * groupPower(f.id) : 1);
        for (let i = 0; i < 3; i++) { move(l.rgb, h * 3 + i, c[0][i] * power); if (!h) move(l.lamp, i, c[1][i] * power); }
      }
      // The meter falls slowly, so a lamp that flashes does not look dark in a list.
      l.top = Math.max(...l.rgb, l.top - dt * 2);
      l.way.forEach((aim, h) => { const way = fxRuns(f, h, "Position", all), speed = Math.min(Math.max(q, way ? 0.4 : 0), way ? 1 : 0.25); wayNow(f, h, n, all).forEach((to, i) => { aim[i] += (to - aim[i]) * speed; }); });
    }
}
export function runLight(tick) {
  const frame = (now) => {
    const long = (now - last) / 1000, dt = Math.min(0.1, long), seen = !preview() && (onScreen("preview") || tried()) && peek(), look = preview() ?? (seen ? previewLayers(seen) : null); last = now; framed(long * 1000); goBeat(Math.min(0.5, long)); tick(now);
    spend("Light", () => shine(light, layers(), now, dt, easing(), true)); if (look && count % 2) spend("Light of the preview", () => shine(shown, look, now, dt * 2, 0, false));
    if (++count % 4 === 0) setBeat(count);
    raf = requestAnimationFrame(frame);
  };
  let raf = requestAnimationFrame(frame); onCleanup(() => cancelAnimationFrame(raf));
}
export const lightOf = (id, of = light) => { beat(); const l = of.get(id); if (!l) return "#0a0908"; let r = 0, g = 0, b = 0; const n = l.rgb.length / 3; for (let i = 0; i < n; i++) { r += l.rgb[i * 3]; g += l.rgb[i * 3 + 1]; b += l.rgb[i * 3 + 2]; } return css([r / n, g / n, b / n]); };
/** How bright a fixture is now in percent, also one with no dimmer. */
export const brightOf = (id) => { beat(); return Math.round((light.get(id)?.top ?? 0) * 100); };

/** What goes out on the 512 channels of a universe in percent. */
export function outNow(u) {
  const out = new Float32Array(512); for (const f of show.fixtures) {
    if (f.panel) { const l = light.get(f.id); if (l) pixelsAt(f).forEach(([px, at]) => { if (uni(at) === u) for (let i = 0; i < 3; i++) out[(at % 512) + i] = l.rgb[px * 3 + i] * 100; }); whiteOut(f, u, out); }
    else if (uni(f.at) === u) outOf(f).forEach((x, i) => { out[(f.at % 512) + i] = x; }); }
  return out;
}
/** The values of a fixture in percent as they go out, with FX, Find and Highlight. The n-th red is that of the n-th head. */
function outOf(f) {
  const all = controlsOf(f).at, heads = headsOf(f), find = finds(f, performance.now()), dimmer = all.includes("d"), looks = [], seen = {}, way = light.get(f.id)?.way[0] ?? [50, 50];
  const look = (h) => (looks[h] ??= find ? [[1, 1, 1], (l) => (hasOwn(l) ? homeOn(f, l) : l === "d" || (l === "u" && !mixes(f)) ? 100 : 0), find] : lookNow(f, h, boardOf(f), layers()));
  return all.map((x) => {
    const h = Math.min(heads - 1, (seen[x] = (seen[x] ?? -1) + 1)), [own, get, part, split] = look(h), power = s.blackout ? 0 : part * (find ? 1 : (s.master / 100) * groupPower(f.id)), colour = groupOf(x) === "Colour" && x[0] !== "C";
    const v = x === "P" ? way[0] : x === "T" ? way[1] : (own && colour ? (split ?? ((l) => valuesFor(f, own)[l]))(x) : undefined) ?? get(x) ?? homeOn(f, x);
    // With no dimmer, the shutter opens the lamp: its choice stays, and it closes with no power.
    return v * (x === "d" || (!dimmer && "so".includes(x)) ? (listOn(f, x) ? Number(power > 0.01) : power) : colour && !dimmer ? ((get("d") ?? 0) / 100) * power : 1);
  });
}
/** The white LEDs of a panel, while an FX uses them. */
function whiteOut(f, u, out) { if (!f.panel.px.includes("W") || !fxRuns(f, 0, "Script", layers())) return; pixelsAt(f).forEach(([px, at]) => { if (uni(at) !== u) return; const l = light.get(f.id), rgb = [0, 1, 2].map((i) => l.rgb[px * 3 + i]), x = scriptAt(f, px, layers())?.out; if (!x) return; const top = Math.max(...rgb), full = Math.max(x("r") + x("w"), x("g") + x("w"), x("b") + x("w"), 1); [..."rgbw"].forEach((c, i) => { out[(at % 512) + i] = (x(c) / full) * top * 100; }); }); }
/** The 512 channels of a universe as bars, live. */
export function Bars(p) {
  let canvas; createEffect(() => { beat(); const u = p.u; if (!canvas?.clientWidth) return; const w = (canvas.width = canvas.clientWidth * 2), h = (canvas.height = canvas.clientHeight * 2), c = canvas.getContext("2d"), d = w / 512; c.fillStyle = "#151310"; c.fillRect(0, 0, w, h); c.fillStyle = "#2b2722"; for (let i = 0; i < 512; i += 32) c.fillRect(i * d, 0, 1, h);
    c.fillStyle = "#f4efe6"; outNow(u).forEach((x, i) => { if (x) c.fillRect(i * d, h - (x / 100) * h, Math.max(1.5, d - 0.5), (x / 100) * h); }); });
  return <canvas class="b-bars" ref={canvas} aria-label="Output values of the 512 channels" />;
}
/** The colour that he gave the button, else the colours of the cue that plays, or of the first cue. */
export const lookOf = (x) => { const own = cellOf(x.id)?.tint; if (own) return [own]; const c = x.cues[plays(x.id)?.cue ?? 0]; return stripes(shownCue(c).values, thing); };
export const paint = (list) => (list.length > 1 ? `linear-gradient(90deg, ${list.map((c, i) => `${css(c)} ${(i / list.length) * 100}% ${((i + 1) / list.length) * 100}%`).join(", ")})` : list.length ? css(list[0]) : "#6d7f92");
