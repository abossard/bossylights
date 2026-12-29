// The start view and the tours. A tour marks the next control of the real desk, and he presses it himself. It never presses for him, and he can do something else at each moment.
import { createEffect, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { createStore } from "solid-js/store";
import "./tour.css";
import { BARE, look, open, s, set, show } from "./store.js";
import { WAYS, wayOf } from "./tours.js";

const [t, setT] = createStore({ start: BARE, way: null, step: 0, from: null, waits: false, ended: false, lost: false, done: {} }), way = () => wayOf(t.way), step = () => way()?.steps[t.step];
/** What a step compares with: the script and the Programmer values before it. */
const before = () => ({ script: s.fx.layers.at(-1)?.script, hand: JSON.stringify(s.hand) });
export const startTours = () => { set("menu", null); setT("start", true); };
const start = (id) => { set({ menu: null }); setT({ start: false, way: id, step: 0, from: before(), waits: false, ended: false }); };
const leave = () => setT({ way: null, waits: false, ended: false });
const found = (at) => { const e = at?.(); return e?.isConnected && e.getClientRects().length ? e : null; };

/** All ways side by side. None of them needs another one. */
export function Start() {
  let box; createEffect(() => { if (t.start) queueMicrotask(() => box?.focus()); });
  return (<Show when={t.start}><div class="t-start" ref={box} tabindex="-1" role="dialog" aria-label="Start" onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") setT("start", false); }}>
    <header><h1>Where do you want to start?</h1><p>Each way is a short tour on the desk itself. You press the controls, and you can leave it at each moment.</p></header>
    <div class="t-ways"><For each={WAYS}>{(w) => <button type="button" data-way={w.id} onClick={() => start(w.id)}><b>{w.name}</b><span>{w.text}</span><small><i>{t.done[w.id] ? "Done" : `${w.steps.length} steps`}</i>{w.gives}</small></button>}</For>
      <button type="button" class="t-empty" data-way="none" onClick={() => { leave(); setT("start", false); }}><b>{show.fixtures.length || show.stacks.length ? "Back to the desk" : "Show me the empty desk"}</b><span>No tour. The button Tours at the top opens this view again.</span></button></div>
    <Show when={!BARE && (show.fixtures.length || show.stacks.length || show.groups.length)}><p class="t-note">Your show has something in it, so a tour can skip a step. <button type="button" class="b-small" onClick={() => { open("new"); setT("start", true); }}>Start a new show first</button> Undo brings this show back.</p></Show>
  </div></Show>);
}
/** The step of now, always at the same place above the widgets. */
export function TourBar() {
  const shown = () => { const w = step()?.widget; if (w) look(w); else setT("step", (n) => n); setT("waits", false); };
  return (<Show when={way()}><section class="t-bar" aria-label="Tour" data-ended={t.ended ? "" : undefined}><b class="t-name">{way().name}</b>
    <Show when={!t.ended} fallback={<><div class="t-say" role="status"><b>{way().gives}.</b> {way().end()}</div><div class="t-next"><span>These ways use it too:</span><For each={way().next}>{(id) => <button type="button" class="b-small" onClick={() => start(id)}>{wayOf(id).name}</button>}</For></div><button type="button" class="b-small" onClick={startTours}>All ways</button><button type="button" class="t-leave" onClick={leave}>Close</button></>}>
      <ol class="t-dots" aria-label={`Step ${t.step + 1} of ${way().steps.length}`}><For each={way().steps}>{(_, i) => <li data-on={i() <= t.step ? "" : undefined} />}</For></ol><span class="t-count">{t.step + 1} of {way().steps.length}</span>
      <div class="t-say" role="status"><Show when={t.waits}><small>The tour waits for you. To go on: </small></Show>{step().say}</div>
      <Show when={t.lost && step().widget}><button type="button" class="b-small" data-show-me onClick={shown}>Show me</button></Show>
      <button type="button" class="b-small" onClick={startTours}>All ways</button><button type="button" class="t-leave" onClick={leave}>Leave the tour</button></Show></section></Show>);
}
/** The marks round the controls of this step. The mouse goes through them. */
export function Marks() {
  const [marks, setMarks] = createSignal([]); let scrolled = "";
  const tick = () => {
    const x = step(); if (!x || t.ended || t.start) return marks().length && setMarks([]);
    // A step that he took back comes again, for example after Undo.
    const back = way().steps.findIndex((y, i) => i < t.step && y.keep && !y.done(t.from)); if (back >= 0) return setT({ step: back, from: before(), waits: false });
    if (x.done(t.from)) { if (t.step + 1 < way().steps.length) setT({ step: t.step + 1, from: before(), waits: false }); else setT({ ended: true, waits: false, done: { ...t.done, [t.way]: true } }); scrolled = ""; return setMarks([]); }
    const list = x.at.map(found), page = document.body, w = page.clientWidth, h = page.clientHeight, id = `${t.way} ${t.step}`; setT("lost", !list.every(Boolean));
    if (list.every(Boolean) && scrolled !== id) { scrolled = id; for (const e of list) if (!s.held) e.scrollIntoView({ block: "nearest", inline: "nearest" }); }
    setMarks(list.map((e, i) => { if (!e) return null; let b = e.getBoundingClientRect(); const part = x.part?.(i); if (part) b = new DOMRect(b.left + part[0] * b.width, b.top + part[1] * b.height, part[2] * b.width, part[3] * b.height); const low = b.bottom + 34 < h; return { left: `${(b.left / w) * 100}%`, top: `${(b.top / h) * 100}%`, right: `${(1 - b.right / w) * 100}%`, bottom: `${(1 - b.bottom / h) * 100}%`, word: x.mark[i], low, end: b.left > w * 0.8 }; }).filter(Boolean));
  };
  /** A press beside the marks is his own work: the tour waits, and says so. */
  const down = (e) => { if (!step() || t.ended || t.start || e.target.closest?.(".t-bar")) return; const on = step().at.some((at) => found(at)?.contains(e.target)); setTimeout(() => { if (step() && !on) setT("waits", true); }, 400); if (on) setT("waits", false); };
  onMount(() => { const clock = setInterval(tick, 120); addEventListener("pointerdown", down, true); onCleanup(() => { clearInterval(clock); removeEventListener("pointerdown", down, true); }); });
  return <For each={marks()}>{(m) => <div class="t-mark" style={{ left: m.left, top: m.top, right: m.right, bottom: m.bottom }} data-low={m.low ? "" : undefined} data-end={m.end ? "" : undefined}><span>{m.word}</span></div>}</For>;
}
