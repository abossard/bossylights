// Show: the page on the left, the rig and the cues of the selected button on the right.
import { createEffect, For, Show } from "solid-js";
import { Actions, Choice, Edit, First, Panes, Rig, Slide, View } from "./parts.jsx";
import { nameOf, runs, stripes } from "./model.js";
import { lookOf, Page, paint } from "./page.jsx";
import { Groups, Pal, Rows } from "./Programmer.jsx";
import { chosen, clearCell, cuesNow, dropCues, dropLight, editCell, editCue, editCues, editStack, fillPage, give, go, holder, moveCue, newCue, plays, PRESS, pressOf, running, s, set, setLevel, show, stackNow, stop, targets, thing, usePalette, value, whom, CELLS } from "./store.js";

/** The light of the cues that he changes: whom, what colour and how bright. The rest is in the Programmer. */
function Light() {
  const level = () => { const [f] = targets()[0] ?? []; return f ? Math.round(value(f, null, "d") ?? 0) : 0; };
  return (<div class="b-cue-light"><p class="b-sends">Light in cue {runs(cuesNow().map((n) => n + 1))} for <b>{whom().length ? nameOf(whom()) : "All"}</b></p><div class="b-cards-line"><Groups plain /></div>
    <div class="b-pals-line"><For each={show.palettes.filter((p) => p.rgb)}>{(p) => <Pal of={p} run={() => usePalette(p)} />}</For></div>
    <Slide label="Dimmer" value={level()} onChange={(d) => give("Dimmer", () => ({ d }))} />
    <Rows values={holder} verb="Take out" onDrop={dropLight} none={`Cue ${cuesNow()[0] + 1} has no light yet. Press a colour: it is for All, or for the group that you select.`} /></div>);
}
function Cues() {
  const x = stackNow, on = () => x() && plays(x().id)?.cue; let table;
  const pick = (i, e) => set("cueSel", e.shiftKey && s.cueSel.length ? Array.from({ length: Math.abs(i - s.cueSel[0]) + 1 }, (_, n) => Math.min(i, s.cueSel[0]) + n) : e.metaKey || e.ctrlKey ? (s.cueSel.includes(i) ? s.cueSel.filter((n) => n !== i) : [...s.cueSel, i]) : [i]);
  const number = (t) => (/^\d+(\.\d+)?$/.test(t) ? "" : "Type a number"), unit = (n) => (x().unit !== "Beats" ? `${n} s` : n === 1 ? "1 beat" : `${n} beats`);
  createEffect(() => { const n = on(); if (n !== undefined) queueMicrotask(() => table?.querySelectorAll("tbody tr")[n]?.scrollIntoView({ block: "nearest" })); });
  return (
    <View name="Cue stack" flush tools={<Show when={x()}><Choice bare label="Below the cues" options={["Button", "Light"]} picked={s.low} onPick={(low) => set("low", low)} /></Show>} reading={<Show when={x()}><Edit id="stack" value={x().name} label="Name of the button" onText={(name) => editStack({ name })} /></Show>}>
      <Show when={x()} fallback={<div class="b-inset"><Show when={s.cell !== null} fallback={<p class="b-none">Press a button to play it. A right press selects it and does not play it. Press an empty place to make a cue stack there.</p>}><First name="New cue stack" text={`At place ${s.page + 1}/${s.cell + 1}. Key N`} run={newCue} /></Show></div>}><div class="b-cue-view">
        <div class="b-scroll" ref={table}><table class="b-table b-cues"><thead><tr><th>Cue</th><th>Name</th><th>Fade in</th><th>Next</th></tr></thead><tbody><For each={x().cues}>{(c, i) => <tr data-sel={s.cueSel.includes(i()) ? "" : undefined} data-on={on() === i() ? "" : undefined} onPointerDown={(e) => e.target.tagName !== "INPUT" && pick(i(), e)}>
          <td onDblClick={() => go(x().id, i())} title="Double press plays this cue">{i() + 1}</td><td><i style={{ background: paint(stripes(c.values, thing)) }} /><Edit id={`cue ${i()}`} value={c.name} label={`Name of cue ${i() + 1}`} onText={(name) => editCues(i(), { name })} /></td>
          <td class="n"><Edit value={c.fade} says={unit(c.fade)} label={`Fade in of cue ${i() + 1}`} refuse={number} onText={(t) => editCues(i(), { fade: Number(t) })} /></td>
          <td class="n"><Edit value={c.time || "Go"} says={c.time ? `after ${unit(c.time)}` : "Go"} label={`Next after cue ${i() + 1}`} refuse={(t) => (/^go$/i.test(t) ? "" : number(t))} onText={(t) => editCues(i(), { time: Number(t) || 0 })} /></td></tr>}</For></tbody></table></div>
        <Show when={s.low === "Light"}><Light /></Show>
        <Show when={s.low === "Button"}><div class="b-stack-set"><Choice label="Press" options={PRESS} picked={pressOf(chosen())} onPick={(press) => editCell({ press })} /><Choice label="Time unit" options={["Seconds", "Beats"]} picked={x().unit} onPick={(unit) => editStack({ unit })} /><Slide label="Level" value={x().level} onChange={(v) => setLevel(x().id, v)} /></div></Show>
      </div></Show>
    </View>
  );
}
const place = (id) => { show.pages.forEach((p, page) => { for (const [cell, c] of Object.entries(p.cells)) if (c.stack === id) set({ page, cell: Number(cell), cueSel: [] }); }); };
const Running = () => (<View name="Running" reading={running().length || ""}><Show when={running().length} fallback={<p class="b-none">Nothing plays.</p>}><ul class="b-held"><For each={running().map((r) => r.x)}>{(x) => <li><button type="button" class="b-held-name" onClick={() => place(x.id)}><i style={{ background: paint(lookOf(x)) }} /><b>{x.name}</b><small>{x.cues.length > 1 && plays(x.id) ? `Cue ${plays(x.id).cue + 1} of ${x.cues.length}` : ""}</small></button><button type="button" class="b-small" onClick={() => stop(x.id)}>Stop</button></li>}</For></ul></Show></View>);

export function ShowPage() {
  const x = stackNow, r = () => x() && plays(x().id), many = () => x()?.cues.length > 1, cue = () => s.cueSel.length > 0, none = "Select a button", one = () => (s.cueSel.length === 1 && many() ? undefined : "Select 1 cue");
  const removeOff = () => (!x() ? none : cue() && many() ? (s.cueSel.length === x().cues.length ? "1 cue must stay" : s.cueSel.includes(r()?.cue) ? "This cue plays" : undefined) : r() ? "It plays. Stop it first" : undefined);
  return (<>
    <Panes name="show" items={[{ id: "page", least: 480, view: () => <View name="Page"><Page /></View> },
      { id: "side", size: innerWidth < 1400 ? 500 : 600, least: 320, view: () => <Panes name="show-side" dir="rows" items={[{ id: "rig", size: 330, low: 190, least: 120, view: () => <Rig /> }, { id: "cues", least: 200, view: () => <Cues /> }, { id: "run", size: 150, low: 96, least: 80, view: () => <Running /> }]} /> }]} />
    <Actions what={() => (s.lift !== null ? "Press the new place" : cue() && x() ? `${x().name}, ${s.cueSel.length > 1 ? `${s.cueSel.length} cues` : `cue ${s.cueSel[0] + 1}`}` : x()?.name ?? (s.cell !== null ? `Place ${s.page + 1}/${s.cell + 1}` : "Show"))} list={() => [
      { name: "Go", key: " ", keyName: "Space", wide: 1.3, main: true, off: x() ? undefined : none, run: () => go(x().id, r() ? r().cue + 1 : 0) },
      { name: "Back", key: "Z", wide: 0.8, off: many() ? undefined : "It has 1 cue", run: () => go(x().id, (r()?.cue ?? 1) - 1) },
      { name: "Stop", key: "X", wide: 0.8, off: r() ? undefined : "It does not play", run: () => stop(x().id) },
      { name: "Go to cue", key: "Enter", keyName: "⏎", off: one(), run: () => go(x().id, s.cueSel[0]) },
      { name: x() ? "New cue" : "New cue stack", key: "N", wide: 1.3, run: newCue },
      { name: "Edit cue", key: "E", off: x() ? undefined : none, run: editCue },
      { name: "Cue up", wide: 0.8, key: "ArrowUp", keyName: "↑", off: one(), run: () => moveCue(-1) }, { name: "Cue down", wide: 0.95, key: "ArrowDown", keyName: "↓", off: one(), run: () => moveCue(1) },
      { name: "Move", key: "M", wide: 0.8, on: s.lift !== null || undefined, off: x() ? undefined : none, run: () => set("lift", s.lift === null ? s.cell : null) },
      { name: "Fill the page", key: "P", wide: 1.1, off: Object.keys(show.pages[s.page].cells).length >= CELLS ? "The page is full" : undefined, run: () => fillPage() },
      { name: cue() && many() ? "Remove cue" : "Remove", wide: 1.1, key: "Backspace", keyName: "⌫", last: true, colour: "danger", off: removeOff(), run: () => (cue() && many() ? dropCues() : clearCell()) }]} />
  </>);
}
