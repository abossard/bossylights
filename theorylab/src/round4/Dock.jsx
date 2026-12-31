// The widgets of the dock.
import { createEffect, For } from "solid-js";
import { beat, bring, byDrag } from "./parts.jsx";
import { clock, editLayout, goTo, holding, redo, redoName, release, rig, running, s, set, setGrand, show, SOURCES, stopAll, tap, undo, undoLive, undoName } from "./store.js";

export const Blackout = () => <button type="button" class="b-black" aria-pressed={s.blackout} onClick={() => set("blackout", !s.blackout)}><b>Blackout</b><small>⌘B</small></button>;
/** Where a button of the dock is, in percent of the width: what it opens stands over it. */
const under = (e) => (e.currentTarget.getBoundingClientRect().left / document.body.clientWidth) * 100;
/** All layouts, the menu for them, and Edit layout. The menu opens above the +. */
export function Layouts() {
  let list; const menu = (e) => set({ menu: s.menu === "layouts" ? null : "layouts", menuAt: under(e) });
  createEffect(() => { s.layout; s.layouts.length; queueMicrotask(() => bring(list, list?.querySelector("[aria-pressed='true']"))); });
  return (<div class="b-layouts" style={{ "--long": s.layouts.reduce((t, l) => t + l.name.length, 5), "--count": s.layouts.length + 2 }}><div ref={list}><For each={s.layouts}>{(l, i) => <button type="button" aria-pressed={s.layout === l.name} onClick={() => goTo(l.name)}><b>{l.name}</b><small>{i() < 9 ? `⌘${i() + 1}` : ""}</small></button>}</For></div>
    <button type="button" class="b-plus" aria-label="Screens" aria-expanded={s.menu === "layouts"} onClick={menu}><b>+</b></button><button type="button" aria-label="Edit screen" title="Move, add and remove the widgets of this screen and of the dock" onClick={() => editLayout(true)}><b>Edit</b><small>screen</small></button></div>);
}
export function Tempo() {
  const four = () => { beat(); return Math.floor(clock.beats) % 4; };
  return <button type="button" class="b-slot b-tempo" onClick={tap} title="Press on each beat"><small>{SOURCES[show.tempo.source]?.[0] ?? "Tap T"}</small><b>{show.tempo.bpm}</b><span><For each={[0, 1, 2, 3]}>{(n) => <i data-on={four() === n ? "" : undefined} />}</For></span></button>;
}
export const UndoRedo = () => <div class="b-undo"><button type="button" class="b-slot" disabled={!undoName()} onClick={undo} title={undoLive() ? `${undoName()}. This changes the DMX output now` : undoName()} data-live={undoLive() ? "" : undefined}><small>{undoLive() ? "Undo live ⌘Z" : "Undo ⌘Z"}</small><b>{undoName() ?? "Nothing"}</b></button><button type="button" class="b-slot" disabled={!redoName()} onClick={redo} title={redoName() ?? "Nothing to redo"}><small>Redo</small><b>⇧⌘Z</b></button></div>;
export const RigState = () => <button type="button" class="b-slot" data-opens="" data-test={rig()[0] === "test" ? "" : undefined} aria-expanded={rig()[0] === "test" ? undefined : s.menu === "doctor"} onClick={(e) => { set("menuAt", under(e)); rig()[2](); }} title={rig()[1]}><small>{rig()[3] ?? "Rig"}</small><b data-lamp={rig()[0]}>{rig()[1]}</b></button>;
export const StopAll = () => <button type="button" class="b-slot" disabled={!running().length && rig()[0] !== "test"} onClick={stopAll}><small>⌘.</small><b>Stop all</b></button>;
export const Release = () => <button type="button" class="b-slot b-hold" data-on={holding().length ? "" : undefined} disabled={!holding().length} onClick={() => release()}><small>⌘⌫</small><b>{holding().length ? `Release ${holding().length}` : "Release"}</b></button>;
/** Only a drag moves it, and a press alone does nothing: a press by mistake must not make the stage dark. With the keyboard, the arrow keys move it. */
export const GrandMaster = () => <label class="b-grand" title="Drag to the left or the right" data-low={s.master < 10 ? "" : undefined} style={{ "--level": `${s.master}%` }} onPointerDown={(e) => byDrag(e, s.master, (v) => setGrand(v))}><small>Grand Master</small><b>{s.master}</b><input type="range" min="0" max="100" aria-label="Grand Master" value={s.master} onInput={(e) => setGrand(Number(e.currentTarget.value))} /></label>;
