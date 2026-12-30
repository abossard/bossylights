// Shows the widgets of a layout or of the dock on their grid, and changes the grid with the mouse.
import { createMemo, For, Index, Show } from "solid-js";
import { Dynamic } from "solid-js/web";
import { Button } from "../../../ui/src/kit/index.ts";
import { Choice, Field } from "./parts.jsx";
import * as grid from "./grid.js";
import { DOCK } from "./layouts.js";
import { builtIn, editLayout, firstBorder, gridOf, layoutFault, layoutNow, least, newLayout, onScreen, redo, redoName, refused, removeLayout, renameLayout, resetLayout, s, set, shape, undo, undoName } from "./store.js";
import { WIDGETS } from "./widgets.jsx";

const area = ([c, r, w, h]) => ({ "grid-area": `${r + 1} / ${c + 1} / span ${h} / span ${w}` });
/** Follows the mouse on a grid. `move(layout, cell, first cell)` gives [the result of a function of the grid, the cells that he asks for], and at the end the result is 1 step with the name `what`. */
function drag(e, dock, what, move) {
  if (e.button) return; e.preventDefault(); e.stopPropagation();
  const base = gridOf(dock), box = document.querySelector(dock ? ".b-dock" : ".b-bench").getBoundingClientRect(), from = [e.clientX, e.clientY], line = (m) => [((m.clientX - box.left) / box.width) * base.columns, ((m.clientY - box.top) / box.height) * base.rows], start = line(e), list = s.menu === "widgets"; let got = null;
  const go = (m) => { if (!got && Math.hypot(m.clientX - from[0], m.clientY - from[1]) < 5) return; const [next, at] = move(base, line(m), start); got = next; set({ menu: null, trying: { dock, layout: got.layout ?? base, why: refused(got), at } }); };
  const end = (u) => { removeEventListener("pointermove", go); removeEventListener("pointerup", end); removeEventListener("keydown", stop, true); set({ trying: null, ...(list ? { menu: "widgets" } : {}) }); if (u && got) JSON.stringify(got.layout) === JSON.stringify(base) ? set("say", refused(got)) : shape(what, got, dock); }, stop = (k) => { if (k.key === "Escape") { k.stopPropagation(); end(); } };
  addEventListener("pointermove", go); addEventListener("pointerup", end); addEventListener("keydown", stop, true);
}
/** Moves a widget, or brings a new one from the list. The others make room while he drags. */
const carry = (widget) => (e) => {
  const { name, dock } = WIDGETS[widget];
  drag(e, dock, `${grid.find(gridOf(dock), widget) ? "Move" : "Add"} ${name}`, (base, now, start) => {
    const old = grid.find(base, widget)?.at, min = least(widget, base), size = old ? old.slice(2) : [Math.min(base.columns, min[0] * 2), Math.min(base.rows, min[1] * 2)], grab = old ? start.map((x, i) => Math.floor(x) - old[i]) : size.map((x) => x >> 1);
    const at = [...now.map((x, i) => Math.max(0, Math.min([base.columns, base.rows][i] - size[i], Math.floor(x) - grab[i]))), ...size]; return [grid.place(base, widget, at, least), at];
  });
};
const resize = (widget) => (e) => {
  const { name, dock } = WIDGETS[widget];
  drag(e, dock, `Change the size of ${name}`, (base, now) => {
    const [c, r] = grid.find(base, widget).at, need = least(widget, base), want = [Math.min(base.columns, Math.ceil(now[0])) - c, Math.min(base.rows, Math.ceil(now[1])) - r], at = [c, r, Math.max(need[0], want[0]), Math.max(need[1], want[1])], got = grid.place(base, widget, at, least);
    return [got.why || (want[0] >= need[0] && want[1] >= need[1]) ? got : { ...got, why: "small", widget, need }, at];
  });
};
const pull = (b) => (e) => drag(e, false, "Change the size of widgets", (base, now) => { const got = grid.moveBorder(base, b, Math.max(0, Math.round(now[b.i])), least); return [got, got.why && grid.find(got.layout, got.widget).at]; });

function Widget(p) {
  const row = WIDGETS[p.of]; let last; const at = () => (last = grid.find(gridOf(p.dock), p.of)?.at ?? last), side = () => !p.dock && !s.editing && (grid.sideOf(gridOf(), at()) ?? row.side);
  return (<div class="b-widget" data-widget={p.of} data-side={side()} style={area(at())}>
    <div class="b-inside" inert={s.editing}><Dynamic component={row.view} />
      <Show when={side()}><button type="button" class="b-fold" aria-label={`Collapse ${row.name}`} title={`Collapse ${row.name}`} onClick={() => shape("", { layout: grid.collapse(layoutNow(), p.of) }, false, true)}>{side() === "left" ? "‹" : "›"}</button></Show></div>
    <Show when={s.editing}><div class="b-cover" onPointerDown={carry(p.of)}><b>{row.name}</b><Show when={!row.stays}><button type="button" class="b-remove" aria-label={`Remove ${row.name}`} onPointerDown={(e) => e.stopPropagation()} onClick={() => shape(`Remove ${row.name}`, { layout: grid.remove(gridOf(p.dock), p.of) }, p.dock)}>×</button></Show><i class="b-size" title="Drag to change the size" onPointerDown={resize(p.of)} /></div></Show>
  </div>);
}
/** The collapsed widgets of 1 side. A press expands one. */
const Strip = (p) => { const list = () => layoutNow().widgets.filter((x) => x.closed && (x.at[0] ? "right" : "left") === p.side); return <Show when={list().length}><div class="b-strip"><For each={list()}>{({ widget }) => <button type="button" aria-label={`Expand ${WIDGETS[widget].name}`} onClick={() => shape("", grid.expand(layoutNow(), widget, least), false, true)}><i>{p.side === "left" ? "›" : "‹"}</i><b>{WIDGETS[widget].name}</b></button>}</For></div></Show>; };

export function Grid(p) {
  const here = () => gridOf(p.dock), ids = createMemo(() => grid.opened(here()).map((x) => x.widget), [], { equals: (a, b) => a.join() === b.join() }), lines = createMemo(() => (p.dock || s.editing ? [] : grid.borders(here())));
  // While Record waits in a layout with no page, the page covers its largest widget and what is below it.
  const cover = () => { const [c, r, w] = grid.largest(grid.opened(here()))?.at ?? [0, 0, here().columns]; return [c, r, w, here().rows - r]; };
  const why = () => s.trying?.why && !!s.trying.dock === !!p.dock && s.trying;
  return (<div class={p.dock ? "b-dock" : "b-bench"} data-editing={s.editing ? "" : undefined} style={{ "--columns": here().columns, "--rows": here().rows }}>
    <For each={ids()}>{(widget) => <Widget of={widget} dock={p.dock} />}</For>
    <Index each={lines()}>{(b) => <i class="b-line" data-dir={b().i ? "rows" : "columns"} title="Drag to change the size" style={area(b().i ? [b().from, b().line, b().to - b().from, 1] : [b().line, b().from, 1, b().to - b().from])} onPointerDown={(e) => pull(b())(e)} onDblClick={() => firstBorder(b())} />}</Index>
    <Show when={!p.dock && s.record && !onScreen("page")}><div class="b-widget b-over-all" style={area(cover())}><Dynamic component={WIDGETS.page.view} /></div></Show>
    <Show when={!p.dock && s.editing && !ids().length}><p class="b-empty">This layout is empty. Press Add widget.</p></Show>
    <Show when={why()}>{(x) => <div class="b-why" style={area(x().at)}><b>{x().why}</b></div>}</Show>
  </div>);
}
/** `off`: the start view is over it. */
export const Bench = (p) => <main class="b-main" inert={p.off}><Strip side="left" /><Grid /><Strip side="right" /></main>;

const GRIDS = { Coarse: [12, 8], Normal: [24, 16], Fine: [48, 32] };
/** Takes the place of the menu while Edit layout is on. */
export function EditBar() {
  const to = (columns, rows) => shape(`Grid ${columns} x ${rows}`, grid.regrid(layoutNow(), columns, rows, least)), number = (most) => (t) => (/^\d+$/.test(t) && Number(t) >= 4 && Number(t) <= most ? "" : `4 to ${most}`);
  return (<header class="b-menu b-edit-bar"><b>Edit layout: {s.layout}</b><button type="button" class="b-plus" aria-expanded={s.menu === "widgets"} onClick={() => set("menu", s.menu === "widgets" ? null : "widgets")}>+ Add widget</button>
    <Choice bare label="Grid" options={Object.keys(GRIDS)} picked={Object.keys(GRIDS).find((n) => GRIDS[n].join() === [layoutNow().columns, layoutNow().rows].join())} onPick={(n) => to(...GRIDS[n])} />
    <div class="b-own-grid"><Field label="Columns of the grid" value={layoutNow().columns} refuse={number(96)} onText={(t) => to(Number(t), layoutNow().rows)} /> x <Field label="Rows of the grid" value={layoutNow().rows} refuse={number(64)} onText={(t) => to(layoutNow().columns, Number(t))} /></div>
    <button type="button" disabled={!undoName()} title={undoName()} onClick={undo}>Undo</button><button type="button" disabled={!redoName()} title={redoName()} onClick={redo}>Redo</button>
    <span class="b-say" role="status">{s.say || "Drag a widget to move it. Drag its corner to change its size."}</span><button type="button" class="b-done" onClick={() => editLayout(false)}>Done</button>
    <Show when={s.menu === "widgets"}><WidgetList /></Show></header>);
}
/** Each widget with a small live picture. A press adds it, and a drag also gives it its place. */
function WidgetList() {
  const Item = (p) => { const { name, view, dock } = WIDGETS[p.of], here = () => grid.find(gridOf(dock), p.of); return <button type="button" disabled={!!here()} onPointerDown={carry(p.of)} onClick={() => { shape(`Add ${name}`, grid.add(gridOf(dock), p.of, least), dock); if (!s.say) set("say", `Added ${name}`); }}><div class="b-preview" inert><div class="b-inside"><Dynamic component={view} /></div></div><b>{name}</b><small>{here() ? (dock ? "In the dock" : "In this layout") : "Press or drag to add"}</small></button>; };
  return <div class="b-over b-widget-list"><header><b role="status">{s.say || "Press a widget to add it. Drag it to give it a place."}</b><button type="button" onClick={() => set("menu", null)}>Close</button></header><For each={[false, true]}>{(dock) => <><h3>{dock ? "Widgets for the dock" : "Widgets for this layout"}</h3><div data-dock={dock ? "" : undefined}><For each={Object.keys(WIDGETS).filter((w) => !!WIDGETS[w].dock === dock)}>{(w) => <Item of={w} />}</For></div></>}</For></div>;
}
/** New, rename, remove and reset. */
export function LayoutMenu() {
  let name; const Reset = (p) => <button type="button" class="b-small" onClick={() => { set("menu", null); resetLayout(p.of); }}>{p.of === DOCK.name ? "Reset the dock" : "Reset layout"}</button>, make = (empty) => newLayout(name.value, empty);
  return (<div class="b-over b-manage" style={{ "--at": `${s.menuAt}%` }}><h3>Layouts</h3>
    <For each={s.layouts}>{(l) => <div class="b-manage-row"><Show when={builtIn(l.name)} fallback={<><Field value={l.name} label="Name of the layout" refuse={(t) => layoutFault(t, l.name)} onText={(t) => renameLayout(l.name, t)} /><Button colour="danger" label="Remove" onPress={() => removeLayout(l.name)} /></>}><b>{l.name}</b><Reset of={l.name} /></Show></div>}</For>
    <div class="b-manage-row"><b>Dock</b><Reset of={DOCK.name} /></div>
    <div class="b-manage-row b-new"><input ref={name} placeholder={`${s.layout} 2`} aria-label="Name of the new layout" onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") make(false); }} /><div class="b-pair"><Button filled label={`Copy ${s.layout}`} onPress={() => make(false)} /><Button label="Empty layout" onPress={() => make(true)} /></div></div></div>);
}
