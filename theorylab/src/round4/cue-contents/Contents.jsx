// The contents of a cue in the widget Cue stack: the switch between Table and Sentences, the cue, a cue stack inside it that he opened, and the list of choices.
// A version gets `view`, see below. It draws the lines, and useLines has the mark and the keys, which call `view`.
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { Choice } from "../parts.jsx";
import { frame } from "../keys.js";
import { keyNow, newGesture, playing, s, set, stackNow, stackOf } from "../store.js";
import { heldOver, target } from "../things.js";
import { contentsOf } from "./model.js";
import { placeOf } from "./play.js";
import * as e from "./edits.js";
import { Finder } from "./parts.jsx";
import { Sentences } from "./Sentences.jsx";
import { Table } from "./Table.jsx";
import "./cue-contents.css";
import "./sample.js";

const VERSIONS = ["Table", "Sentences"];
const [version, setVersion] = createSignal(VERSIONS[0]);
// The cue stacks that he opened inside the cue, the last one is shown: [{ stack, cue, from: the cue stack inside the cue before it }]
const [path, setPath] = createSignal([]);

/** The cue of the widget: the selected one, else the one that plays, else the first. */
const base = () => { const x = stackNow(); if (!x) return null; const i = Math.min(s.cueSel[0] ?? playing(keyNow())?.cue ?? 0, x.cues.length - 1); return { x, i }; };
/** Puts the keys on the row of the cue in the list, or on the mark of the contents. */
export const toCueList = () => (document.querySelector(".b-cues tbody tr[data-sel]") ?? document.querySelector(".b-cues tbody tr"))?.focus();
export const toContents = () => queueMicrotask(() => document.querySelector(".cc-box [data-cur]")?.focus());
/** Where the list of choices stands: below the value or above it, and inside the widget, so it does not cover another one such as Preview. */
function besideOf(value, widget) {
  // The list ends above the dock, so it never covers Stop all, Release or the Grand Master.
  const a = value.getBoundingClientRect(), w = widget.getBoundingClientRect(), width = Math.min(344, Math.max(w.width, 272)), below = (document.querySelector(".bench footer")?.getBoundingClientRect().top ?? innerHeight) - a.bottom - 8, above = a.top - 8;
  const at = { left: `${Math.max(8, Math.min(a.left, w.right - width, innerWidth - width - 8))}px`, width: `${width}px` };
  return below >= Math.min(320, above) ? { ...at, top: `${a.bottom + 3}px`, "max-height": `${Math.min(below, 440)}px` } : { ...at, bottom: `${innerHeight - a.top + 3}px`, "max-height": `${Math.min(above, 440)}px` };
}

export function Contents() {
  let box, keysHere = false; const [ask, setAsk] = createSignal(null), [beside, setBeside] = createSignal(null), [narrow, setNarrow] = createSignal(false);
  const mine = (t) => box.contains(t) || !!t.closest?.(".cc-finder");
  const top = createMemo(() => base(), undefined, { equals: (a, b) => a?.x.id === b?.x.id && a?.i === b?.i });
  // Another cue closes what he opened in the last one.
  createEffect(on(() => `${top()?.x.id} ${top()?.i}`, () => { setPath([]); setAsk(null); }, { defer: true }));
  const open = () => path().at(-1);
  const x = () => (open() ? stackOf(open().stack) : top()?.x), index = () => (open() ? x().cues.findIndex((c) => c.id === open().cue) : top()?.i), cue = () => x()?.cues[index()];
  /** The place of the playback at the cue that he looks at, or undefined. */
  const place = () => { const r = playing(keyNow()); if (!r) return; let at = placeOf(r), y = r.x; for (const step of path()) { if (y.cues[at.cue]?.id !== step.from) return; at = at.inner?.[step.stack]; y = stackOf(step.stack); if (!at) return; } return y.cues[at.cue]?.id === cue()?.id ? at : undefined; };
  const contents = createMemo(() => (cue() ? contentsOf(e.rig, stackOf, cue(), place()) : { rows: [], played: [] }));
  // Preview shows the opened cue of a cue stack inside.
  createEffect(() => e.setOpened(open() && cue() ? { stack: x().id, cue: cue() } : null));
  onCleanup(() => { e.setOpened(null); e.setTried(null); });
  /** The keys stay in the contents: after an edit, a removal or an Undo the mark gets them again. */
  const keep = () => queueMicrotask(() => { const a = document.activeElement; if (keysHere && !ask() && (!a || a === document.body || (box?.contains(a) && a.matches("[data-k]:not([data-cur])")))) box?.querySelector("[data-cur]")?.focus({ preventScroll: true }); });
  const view = {
    x, cue, at: () => ({ stack: x().id, cue: cue().id }), contents, place,
    /** Puts the copied row into the cue, and the mark goes to it, so it is in view. */
    paste: () => { const c = e.clip(); newGesture(); e.pasteRow(view.at()); if (c) queueMicrotask(() => view.goTo({ fixture: Object.keys(c.values)[0] })); },
    /** Shows the cue stack `id` that this cue plays. */
    open: (id) => { const y = stackOf(id), inside = contents().played.find((p) => p.stack.id === id); setAsk(null); setPath([...path(), { stack: id, cue: y.cues[inside?.index ?? 0].id, from: cue().id }]); toContents(); },
    /** 1 step back: out of the opened cue stack, to the line that plays it, else to the list of cues. */
    back: () => { const from = open()?.stack; if (from === undefined) { keysHere = false; return toCueList(); } setPath(path().slice(0, -1)); queueMicrotask(() => view.goTo({ stack: from })); },
    ask: (q) => { newGesture(); setBeside(besideOf(box.querySelector("[data-cur]"), box.closest("[data-widget]") ?? box)); setAsk({ ...q }); },
    /** The keys of a line. `t`: what the mark is on: { row, column, w }, { add: true }, { stack: id }, { stack: id, how: true }, { inside: id }.
     *  `move(direction)` moves the mark, and gives false at an edge, so the desk goes on to the next thing. */
    keys: (ev, t, move) => {
      const cmd = ev.metaKey || ev.ctrlKey, k = ev.key;
      if (cmd && k.toLowerCase() === "c" && t.row) e.copyRow(view.at(), t.row);
      else if (cmd && k.toLowerCase() === "v") view.paste();
      else if (cmd || ev.altKey) return;
      else if (/^Arrow/.test(k)) { if (move(k.slice(5)) === false) return; }
      else if (k === "Escape") view.back();
      else if (k === "Backspace" || k === "Delete") { newGesture(); view.remove(t); }
      else if (k.length === 1 && k !== " ") view.type(t, k);
      else return;
      ev.preventDefault(); ev.stopPropagation();
    },
    enter: (t) => (t.inside ? view.open(t.inside) : t.add ? view.ask({ kind: "add" }) : t.how ? view.ask({ kind: "how", stack: t.stack }) : t.stack ? view.open(t.stack) : view.ask(t.column ? { kind: "cell", row: t.row.id, column: t.column, w: t.w } : { kind: "who", row: t.row.id })),
    type: (t, text) => view.ask(t.add || t.inside || (t.stack && !t.how) ? { kind: "add", text } : t.how ? { kind: "how", stack: t.stack, text } : t.column ? { kind: "cell", row: t.row.id, column: t.column, w: t.w, text } : { kind: "who", row: t.row.id, text }),
    remove: (t) => { if (t.stack) e.removePlay(view.at(), t.stack); else if (!t.row) return; else if (!t.column) e.removeRow(view.at(), t.row.keys); else if (t.row.cells[t.column]?.fx) e.toFixed(view.at(), t.row.keys); else e.clearCell(view.at(), t.row.keys, t.column); },
  };
  const close = () => { setAsk(null); toContents(); };
  /** Up from the first line: to the settings of the cue, or out of an opened cue stack. */
  view.up = () => { const to = box.querySelector('.cc-inner button[aria-pressed="true"], .cc-cue button[aria-pressed="true"]'); if (!to) return false; frame(to); };
  // ---- a cue stack or a group from the Library
  onMount(() => {
    const row = (spot) => contents().rows.find((r) => r.id === spot);
    onCleanup(target("cue", {
      takes: ["stack", "group"], hint: "Drop it on the contents of the cue",
      spotAt: (el, px, py) => document.elementFromPoint(px, py)?.closest("[data-row]")?.dataset.row ?? "cue",
      plan: (thing, spot) => { if (thing.kind === "stack") { const why = e.refusal(view.at(), thing.id); return why ? { why } : { says: `${cue().name} plays ${thing.name}` }; } return { says: row(spot) ? `${thing.name} joins the row ${row(spot).who}` : `A new row in ${cue().name}` }; },
      put: (thing, spot) => {
        if (thing.kind === "stack") e.addPlay(view.at(), thing.id); else if (row(spot)) e.putIn(view.at(), row(spot).keys, thing.id); else e.addRow(view.at(), thing.id);
        // Preview shows the cue again, and not the thing from the Library. The keys go to the new line.
        queueMicrotask(() => { keysHere = true; set("picked", null); view.goTo(thing.kind === "stack" ? { stack: thing.id } : { fixture: thing.id }); });
      },
      next: () => "cue",
    }));
    // The keys belong to the contents until he presses somewhere else, or goes to another thing with the keys.
    const press = (ev) => { keysHere = mine(ev.target); if (!keysHere) setAsk(null); }, focus = (ev) => { keysHere = mine(ev.target); };
    const size = new ResizeObserver(() => setNarrow(box.clientWidth < 368)); size.observe(box);
    addEventListener("pointerdown", press, true); addEventListener("focusin", focus); onCleanup(() => { size.disconnect(); removeEventListener("pointerdown", press, true); removeEventListener("focusin", focus); });
  });
  createEffect(() => { JSON.stringify(cue()); s.undo; s.redo; keep(); });
  // What he changes is the cue that he looks at, also when the cue stack goes on. Preview shows this cue, and not a thing of the Library.
  const pin = () => { if (!s.cueSel.length && top()) set("cueSel", [top().i]); if (s.picked && !s.held) set("picked", null); };
  const outer = () => (path().length > 1 ? stackOf(path().at(-2).stack) : top()?.x);
  return (
    <div class="cc-box" ref={box} data-take="cue" data-drop={heldOver("cue") ? (heldOver("cue").plan?.why ? "bad" : "good") : undefined} on:focusin={pin} on:pointerdown={pin}>
      <div class="cc-top"><div class="cc-switch" role="group" aria-label="Cue contents"><span>Cue contents:</span><For each={VERSIONS}>{(v) => <button type="button" aria-pressed={version() === v} onClick={() => setVersion(v)}>{v}</button>}</For></div></div>
      <Show when={cue()}>
        <div class="cc-cue">
          <Show when={path().length}><button type="button" class="b-small cc-back" onClick={() => view.back()}>‹ {outer().name}</button></Show>
          <b class="cc-title">{path().length ? x().name : `Cue ${index() + 1}: ${cue().name}`}</b>
          <Show when={!path().length}><Choice short label="Next cue" options={cue().plays?.length ? e.NEXT : e.NEXT.slice(0, 2)} says={(n) => (n === "Wait time" && cue().time ? `Wait ${cue().time}` : n)} picked={e.nextCueOf(cue())} onPick={(how) => e.setNextCue(view.at(), how)} /></Show>
        </div>
        <Show when={path().length}><div class="cc-inner"><div role="group" aria-label={`Cues of ${x().name}`}><For each={x().cues}>{(c, i) => <button type="button" aria-pressed={c.id === cue().id} onClick={() => setPath([...path().slice(0, -1), { ...open(), cue: c.id }])}>{i() + 1} {c.name}</button>}</For></div><small>A change here changes each cue that plays {x().name}.</small></div></Show>
        <Show when={version() === "Table" && !narrow()} fallback={<Sentences view={view} strip={version() === "Sentences"} />}><Table view={view} /></Show>
        <Show when={ask()} keyed>{(q) => <Portal mount={document.querySelector(".bench")}><div class="cc-beside" style={beside()}><Finder view={view} request={q} onClose={close} /></div></Portal>}</Show>
      </Show>
    </div>
  );
}
