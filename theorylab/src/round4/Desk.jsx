import { batch, createEffect, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Button } from "../../../ui/src/kit/index.ts";
import "../../../ui/src/kit/kit.css";
import "../../../ui/src/kit/layout.css";
import "./round4.css";
import { addressAt, keys, runLight } from "./parts.jsx";
import { Patch } from "./Patch.jsx";
import { InOut } from "./InOut.jsx";
import { Programmer } from "./Programmer.jsx";
import { ShowPage } from "./ShowPage.jsx";
import { drop, go, holding, open, over, release, s, select, set, show, stackOf, undo, undoName } from "./store.js";
import { Notes } from "./Notes.jsx";
import { Design } from "./Design.jsx";

const BENCH = { Show: ShowPage, Programmer, Patch, "I/O": InOut };
const NAMES = Object.keys(BENCH);

function Bar() {
  const trouble = () => { const lost = show.outputs.find((o) => o.kind === "DDP" && !o.address && o.unis.length); return lost ? `${lost.name} needs its address` : ""; };
  const [name, setName] = createSignal("");
  const add = () => { const base = s.own.find((o) => o.name === s.layout)?.view ?? s.layout; let n = name().trim() || `${base} 2`; while (NAMES.includes(n) || s.own.some((o) => o.name === n)) n += " 2"; const size = Object.fromEntries(Object.entries(s.size)); set("own", (l) => [...l, { name: n, view: base, size }]); set({ layout: n, menu: null }); setName(""); };
  return (
    <nav class="b-bar" aria-label="Bar">
      <button type="button" class="b-black" aria-pressed={s.blackout} onClick={() => set("blackout", !s.blackout)}><b>Blackout</b><small>B</small></button>
      <div class="b-layouts"><For each={[...NAMES, ...s.own.map((o) => o.name)]}>{(n, i) => <button type="button" aria-pressed={s.layout === n} onClick={() => set({ layout: n, menu: null })}><b>{n}</b><small>{i() < 9 ? `${i() + 1}` : ""}</small></button>}</For>
        <button type="button" class="b-plus" aria-label="Layouts" aria-expanded={s.menu === "layouts"} onClick={() => set("menu", s.menu === "layouts" ? null : "layouts")}><b>+</b></button>
        <Show when={s.menu === "layouts"}><div class="b-over b-manage"><h3>Layouts</h3>
          <For each={NAMES}>{(n) => <div class="b-manage-row"><b>{n}</b><span>Layout of the desk</span></div>}</For>
          <For each={s.own}>{(o, i) => <div class="b-manage-row"><input value={o.name} aria-label="Name of the layout" onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") e.currentTarget.blur(); }} onChange={(e) => { const was = o.name, n = e.currentTarget.value.trim(); if (!n) return; batch(() => { set("own", i(), "name", n); if (s.layout === was) set("layout", n); }); }} /><span>from {o.view}</span><Button colour="danger" label="Remove" onPress={() => { if (s.layout === o.name) set("layout", o.view); set("own", (l) => l.filter((x) => x !== o && x.name !== o.name)); }} /></div>}</For>
          <div class="b-manage-row b-new"><input value={name()} placeholder={`${s.layout} 2`} aria-label="Name of the new layout" onInput={(e) => setName(e.currentTarget.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") add(); }} /><Button filled label="Add layout" onPress={add} /></div>
          <p>A new layout is a copy of the one that shows. Drag its lines to change it.</p></div></Show>
      </div>
      <button type="button" class="b-slot" disabled={!undoName()} onClick={undo}><small>Undo ⌘Z</small><b>{undoName() ?? "Nothing"}</b></button>
      <button type="button" class="b-slot" onClick={() => set("layout", "I/O")}><small>Rig</small><b data-lamp={trouble() ? "warn" : show.outputs.some((o) => o.unis.length) ? "ok" : "off"}>{trouble() || (show.outputs.some((o) => o.unis.length) ? "All right" : "Not connected")}</b></button>
      <button type="button" class="b-slot b-hold" data-on={holding().length ? "" : undefined} disabled={!holding().length} onClick={() => release()}><small>Release</small><b>{holding().length ? `${holding().length} held` : "Nothing held"}</b></button>
      <label class="b-grand"><small>Grand Master</small><input type="range" min="0" max="100" value={s.master} onInput={(e) => set("master", Number(e.currentTarget.value))} /><b>{s.master}</b></label>
    </nav>
  );
}
function Menu() {
  const file = [["New", () => open("new")], ["Open the example Garage", () => open("garage")]];
  return (
    <header class="b-menu"><b>Bossylights</b><div class="b-menu-file"><button type="button" aria-expanded={s.menu === "file"} onClick={() => set("menu", s.menu === "file" ? null : "file")}>File</button>
      <Show when={s.menu === "file"}><div class="b-over"><For each={file}>{([n, run]) => <button type="button" onClick={run}>{n}</button>}</For><hr /><For each={["Save as…", "Copies", "Quit"]}>{(n) => <button type="button" disabled>{n}<small>not in the mockup</small></button>}</For></div></Show></div>
      <span>{show.name}</span><Design /><Notes /></header>
  );
}

export function Desk() {
  // A cue with a time goes on by itself.
  runLight((now) => { for (const [id, p] of Object.entries(s.play)) { const x = p && stackOf(Number(id)), t = x?.cues[p.cue]?.time; if (t && now - p.since > t * 1000) go(Number(id), p.cue + 1); } });
  const move = (e) => s.held && over(addressAt(e.clientX, e.clientY)), up = () => s.held?.drag && drop();
  const down = (e) => { if (s.held && !s.held.drag && e.target.closest("[data-u]")) { e.preventDefault(); e.stopPropagation(); over(addressAt(e.clientX, e.clientY)); drop(); } if (s.menu && !e.target.closest(".b-over, .b-plus, .b-menu-file")) set("menu", null); };
  const key = (e) => {
    if (/INPUT|TEXTAREA/.test(e.target.tagName) && e.target.type !== "range") return;
    const cmd = e.metaKey || e.ctrlKey, k = e.key.length === 1 ? e.key.toUpperCase() : e.key, all = [...NAMES, ...s.own.map((o) => o.name)]; let done = true;
    if (cmd && k === "Z") undo(); else if (cmd && k === "A") select(show.fixtures.map((f) => f.id)); else if (!cmd && /^[1-9]$/.test(k) && all[k - 1]) set("layout", all[k - 1]);
    else if (cmd && k === "K") document.querySelector("[data-search]")?.focus();
    else if (cmd) done = false;
    else if (k === "Escape") set({ held: null, record: false, menu: null }); else if (k === "B") set("blackout", !s.blackout);
    else if (keys.has(k)) keys.get(k)(); else done = false;
    if (done) e.preventDefault();
  };
  onMount(() => { addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointerdown", down, true); addEventListener("keydown", key); });
  onCleanup(() => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointerdown", down, true); removeEventListener("keydown", key); });
  createEffect(() => { s.layout; set({ held: null, record: false }); });
  const view = () => BENCH[s.own.find((o) => o.name === s.layout)?.view ?? s.layout];
  return (
    <div class="bench" data-black={s.blackout ? "" : undefined} data-record={s.record ? "" : undefined} data-held={s.held ? "" : undefined}>
      <Menu /><main class="b-main"><Show when={view()} keyed>{(V) => <V />}</Show></main><Bar />
    </div>
  );
}
