import { createEffect, For, on, onCleanup, onMount, Show } from "solid-js";
import "../../../ui/src/kit/kit.css";
import "../../../ui/src/kit/layout.css";
import "./round4.css";
import "./show.css";
import { actions, addressAt, Edit, press, runLight } from "./parts.jsx";
import { Bench, EditBar, Grid, LayoutMenu } from "./Grid.jsx";
import { grouped } from "./changes.js";
import { Changes } from "./Changes.jsx";
import { Doctor } from "./Doctor.jsx";
import { exportPatch, importPatch, printPatch } from "./plan.js";
import { actionsNow, choose, drop, editLayout, goOn, goTo, keeper, newGesture, onBeat, onScreen, open, over, pending, pressUp, redo, release, renameShow, rows, running, s, seconds, select, set, show, stepRow, stopAll, tap, toSearch, undo, use, waits } from "./store.js";
import { carry, dropThing, useTarget } from "./things.js";
import { Carried } from "./Things.jsx";
import { Notes } from "./Notes.jsx";
import { Design } from "./Design.jsx";
import { Architecture } from "./Architecture.jsx";
import { Marks, Start, startTours, TourBar } from "./Tour.jsx";

function Menu() {
  let file; const none = () => !show.fixtures.length, count = () => grouped(pending()).length, done = (run) => () => { set("menu", null); run(); };
  const list = () => [["New", () => open("new")], ["Open the Garage example", () => open("garage")], null, ["Import a patch from a CSV file…", () => file.click()], ["Export the patch as a CSV file", exportPatch, none()], ["Print the patch", printPatch, none()], null, ["Edit layout", () => editLayout(true)], ["Axiomatic design of the mockup", () => set("menu", "design")], null];
  return (
    <header class="b-menu"><b>Bossylights</b><div class="b-menu-file"><button type="button" aria-expanded={s.menu === "file"} onClick={() => set("menu", s.menu === "file" ? null : "file")}>File</button>
      <Show when={s.menu === "file"}><div class="b-over"><For each={list()}>{(x) => (x ? <button type="button" disabled={x[2]} onClick={done(x[1])}>{x[0]}</button> : <hr />)}</For><For each={["Open…", "Save as…", "Copies", "Quit"]}>{(n) => <button type="button" disabled>{n}<small>not in the mockup</small></button>}</For></div></Show></div>
      <input ref={file} type="file" accept=".csv,.txt" hidden aria-label="CSV file with the patch" onChange={async (e) => { const f = e.currentTarget.files[0]; e.currentTarget.value = ""; if (f) importPatch(await f.text()); }} /><Edit press value={show.name} label="Name of the show" onText={renameShow} /><Show when={count()}><div class="b-menu-file"><button type="button" aria-expanded={s.menu === "changes"} onClick={() => set("menu", s.menu === "changes" ? null : "changes")}>{count()} {count() > 1 ? "changes" : "change"} to accept</button><Show when={s.menu === "changes"}><div class="b-over b-changes-over"><Changes /></div></Show></div></Show><button type="button" class="t-open" onClick={startTours}>Tours</button><Architecture /><Notes /><Show when={s.menu === "design"}><Design /></Show></header>
  );
}

export function Desk() {
  // A cue with a time goes on by itself.
  runLight((now) => { onBeat(); for (const r of running()) { const t = r.x.cues[r.cue].time; if (t && r.x.id !== s.edit?.stack && now - waits(r) > seconds(r.x, t) * 1000) goOn(r); } });
  const thing = () => s.held?.how === "thing", move = (e) => s.held && (thing() ? carry(e.clientX, e.clientY) : over(addressAt(e.clientX, e.clientY))), put = () => (thing() ? dropThing() : drop()), up = () => { if (s.held?.drag) put(); pressUp(); setTimeout(newGesture); };
  const used = (e) => { const w = e.target.closest?.("[data-widget]")?.dataset.widget, main = keeper(); if (!s.editing && !(main?.busy() && !e.button && main.spares.includes(w))) use(w); }, down = (e) => { typed = false; newGesture(); used(e); useTarget(e.target.closest?.("[data-take]")?.dataset.take); if (s.held && !s.held.drag && e.target.closest(thing() ? "[data-take]" : "[data-u]")) { e.preventDefault(); e.stopPropagation(); move(e); put(); } if (s.menu && !e.target.closest(".b-over, .t-bar, .b-plus, .b-menu-file, [data-opens]")) set("menu", null); };
  // A press on a button does not take the keyboard, so Space is always Go. The search field also keeps its keyboard while he presses a filter beside it.
  const mouse = (e) => { if (!e.target.closest("button, .b-cell, .b-thing, tr") || e.target.closest("input, select")) return; e.preventDefault(); if (!e.target.closest(".b-cell")?.contains(document.activeElement) && !(document.activeElement.matches(".b-search") && e.target.closest(".b-lib-top"))) document.activeElement.blur(); };
  // After a choice in a list with the mouse, the keys work for the desk again. While he types in a list, it keeps the keys until Enter, Escape, Tab or a press beside it.
  let typed = false; const chose = (e) => e.target.tagName === "SELECT" && !typed && e.target.blur();
  const menu = (e) => { if (!/INPUT|TEXTAREA/.test(e.target.tagName)) e.preventDefault(); };
  const key = (e) => {
    const cmd = e.metaKey || e.ctrlKey, k = e.key.length === 1 ? e.key.toUpperCase() : e.key, list = e.target.tagName === "SELECT"; typed = list; if (!list) newGesture(); else if (k === "Enter" || k === "Escape") { e.preventDefault(); return e.target.blur(); }
    if (s.editing) { if (e.target.tagName === "INPUT" && k !== "Escape") return; if (cmd && k === "Z") (e.shiftKey ? redo : undo)(); else if (cmd && k === "B") set("blackout", !s.blackout); else if (k !== "Escape") return; else if (s.menu) set("menu", null); else editLayout(false); return e.preventDefault(); }
    // While Record waits for a place, each letter goes in the name.
    if (s.record && !cmd && e.key.length === 1 && e.target.tagName !== "INPUT") return document.querySelector(".b-name input")?.focus(); if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== "range" && !(cmd && /^[1-9KB.]$/.test(k))) { if (e.target.dataset.digits !== "only" || cmd || !/^[A-Z]$/.test(k)) return; e.target.blur(); }
    const run = (name) => { const a = actions().find((x) => x.key === name), own = actionsNow()?.keys?.[name]; if (a) press(a); else own?.(); return !!(a || own); }; let done = true;
    if (cmd && k === "Z") (e.shiftKey ? redo : undo)(); else if (cmd && k === "A") select((onScreen("map") ? rows() : show.fixtures).map((f) => f.id)); else if (cmd && k === "B") set("blackout", !s.blackout); else if (cmd && k === ".") stopAll(); else if (cmd && k === "Backspace") release(); else if (cmd && run(`⌘${k}`)); else if (cmd && /^[1-9]$/.test(k) && s.layouts[k - 1]) goTo(s.layouts[k - 1].name);
    // A number goes to the field that takes numbers here: the value, the quantity or the address.
    else if (!cmd && /^\d$/.test(k)) { document.querySelector("[data-digits]")?.focus(); done = false; }
    else if (cmd && k === "K") { const w = toSearch(), box = w && document.querySelector(`[data-widget="${w}"] .b-search`); box?.focus(); box?.select(); }
    else if (k === " " && !cmd && keeper()) keeper().space();
    else if (cmd) done = false;
    else if (k === "Escape") { if (!(s.held || s.wire || s.lift !== null || s.record || s.store || s.asked || s.menu)) select([]); set({ trial: null, held: null, wire: false, lift: null, record: null, name: null, store: null, asked: null, menu: null }); } else if (k === "T") tap(); else if (run(e.shiftKey ? `⇧${k}` : k) || (k === "Delete" && run("Backspace"))); else if (onScreen("map") && /^Arrow(Up|Down)$/.test(k)) stepRow(k === "ArrowUp" ? -1 : 1, e.shiftKey); else if (/^Arrow(Left|Right)$/.test(k) && show.pages[s.page + (k === "ArrowLeft" ? -1 : 1)]) choose(null, s.page + (k === "ArrowLeft" ? -1 : 1));
    else done = false;
    if (done) e.preventDefault();
  };
  onMount(() => { addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointerdown", down, true); addEventListener("mousedown", mouse); addEventListener("contextmenu", menu); addEventListener("keydown", key); addEventListener("change", chose); addEventListener("focusin", used); });
  onCleanup(() => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointerdown", down, true); removeEventListener("mousedown", mouse); removeEventListener("contextmenu", menu); removeEventListener("keydown", key); removeEventListener("change", chose); removeEventListener("focusin", used); });
  // Another selection takes back a question and the places that it showed.
  createEffect(on(() => [s.sel, s.grp, s.cell, s.focus, s.undo], () => { if (s.asked) set({ asked: null, say: "" }); if (s.trial) set("trial", null); }, { defer: true }));
  createEffect(() => { s.layout; set({ held: null, wire: false, lift: null, record: null, store: null, asked: null, high: false }); });
  // A new thing comes into view: the rows after Add, an output, the channel of a test.
  createEffect(() => { const list = s.reveal; if (list) requestAnimationFrame(() => { for (const q of list) document.querySelector(q)?.scrollIntoView({ block: "nearest" }); }); });
  return (
    <div class="bench" data-black={s.blackout ? "" : undefined} data-record={s.record ? "" : undefined} data-held={s.held || s.wire || s.lift !== null ? "" : undefined}>
      <Show when={s.editing} fallback={<Menu />}><EditBar /></Show><TourBar /><Bench /><footer><Grid dock /><Show when={s.menu === "layouts"}><LayoutMenu /></Show><Show when={s.menu === "doctor"}><div class="b-over b-doctor-over" style={{ "--at": `${s.menuAt}%` }}><Doctor /></div></Show></footer><Carried /><Start /><Marks />
    </div>
  );
}
