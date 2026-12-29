import { batch, createEffect, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Button } from "../../../ui/src/kit/index.ts";
import "../../../ui/src/kit/kit.css";
import "../../../ui/src/kit/layout.css";
import "./round4.css";
import { addressAt, beat, Edit, keys, runLight } from "./parts.jsx";
import { Patch } from "./Patch.jsx";
import { InOut } from "./InOut.jsx";
import { Programmer } from "./Programmer.jsx";
import { ShowPage } from "./ShowPage.jsx";
import { exportPatch, importPatch, printPatch } from "./plan.js";
import { choose, clock, drop, goOn, goTo, holding, newGesture, open, over, pressUp, redo, redoName, release, renameShow, rig, rows, running, s, seconds, select, set, show, SOURCES, stepRow, stopAll, tap, undo, undoName, view, waits } from "./store.js";
import { Notes } from "./Notes.jsx";
import { Design } from "./Design.jsx";

const BENCH = { Show: ShowPage, Programmer, Patch, "I/O": InOut };
const NAMES = Object.keys(BENCH);

function Bar() {
  const four = () => { beat(); return Math.floor(clock.beats) % 4; };
  const [name, setName] = createSignal("");
  const add = () => { const base = view(); let n = name().trim() || `${base} 2`; while (NAMES.includes(n) || s.own.some((o) => o.name === n)) n += " 2"; const size = Object.fromEntries(Object.entries(s.size)); set("own", (l) => [...l, { name: n, view: base, size }]); set({ layout: n, menu: null }); setName(""); };
  return (
    <nav class="b-bar" aria-label="Desk bar">
      <button type="button" class="b-black" aria-pressed={s.blackout} onClick={() => set("blackout", !s.blackout)}><b>Blackout</b><small>⌘B</small></button>
      <div class="b-layouts"><For each={[...NAMES, ...s.own.map((o) => o.name)]}>{(n, i) => <button type="button" aria-pressed={s.layout === n} onClick={() => goTo(n)}><b>{n}</b><small>{i() < 9 ? `⌘${i() + 1}` : ""}</small></button>}</For>
        <button type="button" class="b-plus" aria-label="Layouts" aria-expanded={s.menu === "layouts"} onClick={() => set("menu", s.menu === "layouts" ? null : "layouts")}><b>+</b></button>
        <Show when={s.menu === "layouts"}><div class="b-over b-manage"><h3>Layouts</h3>
          <For each={NAMES}>{(n) => <div class="b-manage-row"><b>{n}</b><span>Built-in</span></div>}</For>
          <For each={s.own}>{(o, i) => <div class="b-manage-row"><input value={o.name} aria-label="Name of the layout" onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") e.currentTarget.blur(); }} onChange={(e) => { const was = o.name, n = e.currentTarget.value.trim(); if (!n) return; batch(() => { set("own", i(), "name", n); if (s.layout === was) set("layout", n); }); }} /><span>Copy of {o.view}</span><Button colour="danger" label="Remove" onPress={() => { if (s.layout === o.name) set("layout", o.view); set("own", (l) => l.filter((x) => x !== o && x.name !== o.name)); }} /></div>}</For>
          <div class="b-manage-row b-new"><input value={name()} placeholder={`${s.layout} 2`} aria-label="Name of the new layout" onInput={(e) => setName(e.currentTarget.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") add(); }} /><Button filled label="Add layout" onPress={add} /></div>
          <p>A new layout is a copy of the current layout. Drag the lines between its parts to change their size.</p></div></Show>
      </div>
      <button type="button" class="b-slot b-tempo" onClick={tap} title="Press on each beat"><small>{SOURCES[show.tempo.source]?.[0] ?? "Tap T"}</small><b>{show.tempo.bpm}</b><span><For each={[0, 1, 2, 3]}>{(n) => <i data-on={four() === n ? "" : undefined} />}</For></span></button>
      <div class="b-undo"><button type="button" class="b-slot" disabled={!undoName()} onClick={undo} title={undoName()}><small>Undo ⌘Z</small><b>{undoName() ?? "Nothing"}</b></button><button type="button" class="b-slot" disabled={!redoName()} onClick={redo} title={redoName() ?? "Nothing to redo"}><small>Redo</small><b>⇧⌘Z</b></button></div>
      <button type="button" class="b-slot" data-test={rig()[0] === "test" ? "" : undefined} onClick={() => rig()[2]()} title={rig()[1]}><small>{rig()[3] ?? "Rig"}</small><b data-lamp={rig()[0]}>{rig()[1]}</b></button>
      <button type="button" class="b-slot" disabled={!running().length && rig()[0] !== "test"} onClick={stopAll}><small>⌘.</small><b>Stop all</b></button>
      <button type="button" class="b-slot b-hold" data-on={holding().length ? "" : undefined} disabled={!holding().length} onClick={() => release()}><small>⌘⌫</small><b>{holding().length ? `Release ${holding().length}` : "Release"}</b></button>
      <label class="b-grand" style={{ "--level": `${s.master}%` }}><small>Grand Master</small><b>{s.master}</b><input type="range" min="0" max="100" aria-label="Grand Master" value={s.master} onInput={(e) => set("master", Number(e.currentTarget.value))} /></label>
    </nav>
  );
}
function Menu() {
  let file; const none = () => !show.fixtures.length, done = (run) => () => { set("menu", null); run(); };
  const list = () => [["New", () => open("new")], ["Open the Garage example", () => open("garage")], null, ["Import a patch from a CSV file…", () => file.click()], ["Export the patch as a CSV file", exportPatch, none()], ["Print the patch", printPatch, none()], null];
  return (
    <header class="b-menu"><b>Bossylights</b><div class="b-menu-file"><button type="button" aria-expanded={s.menu === "file"} onClick={() => set("menu", s.menu === "file" ? null : "file")}>File</button>
      <Show when={s.menu === "file"}><div class="b-over"><For each={list()}>{(x) => (x ? <button type="button" disabled={x[2]} onClick={done(x[1])}>{x[0]}</button> : <hr />)}</For><For each={["Save as…", "Copies", "Quit"]}>{(n) => <button type="button" disabled>{n}<small>not in the mockup</small></button>}</For></div></Show></div>
      <input ref={file} type="file" accept=".csv,.txt" hidden aria-label="CSV file with the patch" onChange={async (e) => { const f = e.currentTarget.files[0]; e.currentTarget.value = ""; if (f) importPatch(await f.text()); }} /><Edit press value={show.name} label="Name of the show" onText={renameShow} /><Design /><Notes /></header>
  );
}

export function Desk() {
  // A cue with a time goes on by itself.
  runLight((now) => { for (const r of running()) { const t = r.x.cues[r.cue].time; if (t && r.x.id !== s.edit?.stack && now - waits(r) > seconds(r.x, t) * 1000) goOn(r); } });
  const move = (e) => s.held && over(addressAt(e.clientX, e.clientY)), up = () => { if (s.held?.drag) drop(); pressUp(); };
  const down = (e) => { typed = false; newGesture(); if (s.held && !s.held.drag && e.target.closest("[data-u]")) { e.preventDefault(); e.stopPropagation(); over(addressAt(e.clientX, e.clientY)); drop(); } if (s.menu && !e.target.closest(".b-over, .b-plus, .b-menu-file")) set("menu", null); };
  // A press on a button does not take the keyboard, so Space is always Go. The search field also keeps its keyboard while he presses a filter beside it.
  const mouse = (e) => { if (!e.target.closest("button, .b-cell, tr") || e.target.closest("input, select")) return; e.preventDefault(); if (!e.target.closest(".b-cell")?.contains(document.activeElement) && !(document.activeElement.matches("[data-search]") && e.target.closest(".b-lib-top"))) document.activeElement.blur(); };
  // After a choice in a list with the mouse, the keys work for the desk again. While he types in a list, it keeps the keys until Enter, Escape, Tab or a press beside it.
  let typed = false; const chose = (e) => e.target.tagName === "SELECT" && !typed && e.target.blur();
  const menu = (e) => { if (!/INPUT|TEXTAREA/.test(e.target.tagName)) e.preventDefault(); };
  const key = (e) => {
    const cmd = e.metaKey || e.ctrlKey, k = e.key.length === 1 ? e.key.toUpperCase() : e.key, list = e.target.tagName === "SELECT"; typed = list; if (!list) newGesture(); else if (k === "Enter" || k === "Escape") { e.preventDefault(); return e.target.blur(); }
    // While Record waits for a place, each letter goes in the name.
    if (s.record && !cmd && e.key.length === 1 && e.target.tagName !== "INPUT") return document.querySelector(".b-name input")?.focus(); if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== "range" && !(cmd && /^[1-9KB.]$/.test(k))) { if (e.target.dataset.digits !== "only" || cmd || !/^[A-Z]$/.test(k)) return; e.target.blur(); }
    const all = [...NAMES, ...s.own.map((o) => o.name)]; let done = true;
    if (cmd && k === "Z") (e.shiftKey ? redo : undo)(); else if (cmd && k === "A") select((view() === "Patch" ? rows() : show.fixtures).map((f) => f.id)); else if (cmd && k === "B") set("blackout", !s.blackout); else if (cmd && k === ".") stopAll(); else if (cmd && k === "Backspace") release(); else if (cmd && keys.has(`⌘${k}`)) keys.get(`⌘${k}`)(); else if (cmd && /^[1-9]$/.test(k) && all[k - 1]) goTo(all[k - 1]);
    // A number goes to the field that takes numbers here: the value, the quantity or the address.
    else if (!cmd && /^\d$/.test(k)) { document.querySelector("[data-digits]")?.focus(); done = false; }
    else if (cmd && k === "K") { if (view() === "Patch") set("closed", "patch.library", false); const box = document.querySelector("[data-search]"); box?.focus(); box?.select(); }
    else if (cmd) done = false;
    else if (k === "Escape") { if (!(s.held || s.wire || s.lift !== null || s.record || s.store || s.asked || s.menu)) select([]); set({ trial: null, held: null, wire: false, lift: null, record: null, name: null, store: null, asked: null, menu: null }); } else if (k === "T") tap(); else if (view() === "Patch" && /^Arrow(Up|Down)$/.test(k)) stepRow(k === "ArrowUp" ? -1 : 1, e.shiftKey); else if (!keys.has(k) && /^Arrow(Left|Right)$/.test(k) && show.pages[s.page + (k === "ArrowLeft" ? -1 : 1)]) choose(null, s.page + (k === "ArrowLeft" ? -1 : 1));
    else if (keys.has(e.shiftKey ? `⇧${k}` : k)) keys.get(e.shiftKey ? `⇧${k}` : k)(); else if (k === "Delete" && keys.has("Backspace")) keys.get("Backspace")(); else done = false;
    if (done) e.preventDefault();
  };
  onMount(() => { addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointerdown", down, true); addEventListener("mousedown", mouse); addEventListener("contextmenu", menu); addEventListener("keydown", key); addEventListener("change", chose); });
  onCleanup(() => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointerdown", down, true); removeEventListener("mousedown", mouse); removeEventListener("contextmenu", menu); removeEventListener("keydown", key); removeEventListener("change", chose); });
  createEffect(() => { s.layout; set({ held: null, wire: false, lift: null, record: null, store: null, asked: null, high: false }); });
  // A new thing comes into view: the rows after Add, an output, the channel of a test.
  createEffect(() => { const list = s.reveal; if (list) requestAnimationFrame(() => { for (const q of list) document.querySelector(q)?.scrollIntoView({ block: "nearest" }); }); });
  const bench = () => BENCH[view()];
  return (
    <div class="bench" data-black={s.blackout ? "" : undefined} data-record={s.record ? "" : undefined} data-held={s.held || s.wire || s.lift !== null ? "" : undefined}>
      <Menu /><main class="b-main"><Show when={bench()} keyed>{(V) => <V />}</Show></main><Bar />
    </div>
  );
}
