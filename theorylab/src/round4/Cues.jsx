// The cue stack as a table. The layouts Show and Programmer have the same one.
import { createEffect, For, Show } from "solid-js";
import { beat, Edit, First, View } from "./parts.jsx";
import { stripes } from "./model.js";
import { paint } from "./page.jsx";
import { editCues, editStack, go, newCue, plays, s, seconds, set, show, stackNow, thing, waits } from "./store.js";

/** Selects the button of a cue stack. */
export const place = (id) => { show.pages.forEach((p, page) => { for (const [cell, c] of Object.entries(p.cells)) if (c.stack === id) set({ page, cell: Number(cell), cueSel: [] }); }); };
/** The cue stack of the selected button as a table. `low` is what a layout shows below the cues, and `tools` what it shows in the heading. */
export function Cues(p) {
  const x = stackNow, now = () => x() && plays(x().id)?.cue; let table;
  // A press on a time keeps the selected cues, so the new time goes to all of them.
  const pick = (i, e) => !(s.cueSel.includes(i) && e.target.closest("[data-tab]")) && set("cueSel", e.shiftKey && s.cueSel.length ? Array.from({ length: Math.abs(i - s.cueSel[0]) + 1 }, (_, n) => Math.min(i, s.cueSel[0]) + n) : e.metaKey || e.ctrlKey ? (s.cueSel.includes(i) ? s.cueSel.filter((n) => n !== i) : [...s.cueSel, i]) : [i]);
  const number = (t) => (/^\d+(\.\d+)?$/.test(t) ? "" : "Type a number"), unit = (n) => (x().unit !== "Beats" ? `${n} s` : n === 1 ? "1 beat" : `${n} beats`);
  // The list goes to the cue that plays, but not while he works in it.
  createEffect(() => { const n = now(); if (n !== undefined && !s.cueSel.length && !table?.matches(":hover")) queueMicrotask(() => table?.querySelectorAll("tbody tr")[n]?.scrollIntoView({ block: "nearest" })); });
  /** The way of the fade in percent, and the time to the next cue. */
  const since = () => { beat(); return (performance.now() - plays(x().id).since) / 1000; }, faded = (c) => Math.min(100, (since() / Math.max(0.01, seconds(x(), c.fade))) * 100), left = (c) => { beat(); return Math.max(0, Math.ceil(c.time - (performance.now() - waits(plays(x().id))) / 1000 / seconds(x(), 1))); };
  return (
    <View name="Cue stack" flush tools={p.tools} reading={<Show when={x()}><Edit id="stack" value={x().name} label="Name of the button" onText={(name) => editStack({ name })} /></Show>}>
      <Show when={x()} fallback={<div class="b-inset"><Show when={s.cell !== null || p.start} fallback={<p class="b-none">Press a button to play it. A right press selects it and does not play it. Press an empty place to make a cue stack there.</p>}><First name={p.start?.name ?? "New cue stack"} text={s.cell === null ? "On the next free place of the page" : `At place ${s.page + 1}/${s.cell + 1}`} run={() => (p.start?.run ?? newCue)()} /></Show></div>}><div class="b-cue-view" data-light={p.light ? "" : undefined}>
        <div class="b-scroll" ref={table}><table class="b-table b-cues"><colgroup><col width="54" /><col /><col width="94" /><col width="196" /></colgroup><thead><tr><th>Cue</th><th>Name</th><th>Fade in</th><th>Next cue</th></tr></thead><tbody><For each={x().cues}>{(c, i) => <tr data-sel={s.cueSel.includes(i()) ? "" : undefined} data-on={now() === i() ? "" : undefined} style={{ "--way": now() === i() && c.fade ? `${faded(c)}%` : "0%" }} onPointerDown={(e) => e.target.tagName !== "INPUT" && pick(i(), e)}>
          <td onDblClick={() => go(x().id, i())} title="Double press plays this cue">{i() + 1}</td><td><i style={{ background: paint(stripes(c.values, thing)) }} /><Edit id={`cue ${i()}`} value={c.name} label={`Name of cue ${i() + 1}`} onText={(name) => editCues(i(), { name })} /></td>
          <td class="n b-fade" data-tab><Edit press tab value={c.fade} says={unit(c.fade)} label={`Fade in of cue ${i() + 1}`} refuse={number} onText={(t) => editCues(i(), { fade: Number(t) })} /></td>
          <td class="n b-next" data-tab><button type="button" aria-pressed={!c.time} onClick={() => editCues(i(), { time: 0 })}>Go</button><Show when={c.time} fallback={<button type="button" aria-pressed="false" onClick={() => { editCues(i(), { time: 4 }); set("naming", `next ${i()}`); }}>After a time</button>}><span>{now() === i() ? "in" : "after"} <Edit press tab id={`next ${i()}`} value={c.time} says={unit(now() === i() ? left(c) : c.time)} label={`Time to the next cue after cue ${i() + 1}`} refuse={(t) => number(t) || (Number(t) ? "" : "More than 0, or press Go")} onText={(t) => editCues(i(), { time: Number(t) })} /></span></Show></td></tr>}</For></tbody></table></div>
        {p.children}
      </div></Show>
    </View>
  );
}
