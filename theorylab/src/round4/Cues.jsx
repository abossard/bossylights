// The cue stack of the selected button as a table. Below it: Record while the Programmer keeps values, or the values of the cue.
import { createEffect, createMemo, For, on, Show } from "solid-js";
import { beat, bring, Edit, First, item, pickRows, Slide, View } from "./parts.jsx";
import { lettersOf, nameOf, runs } from "./model.js";
import { canGive, cellName, choose, cuesNow, dropLight, editCues, freeCell, give, go, holder, holdersOf, holding, newCue, plays, recordTo, renameStack, s, seconds, select, set, show, showStack, stackNow, takeAll, targets, usePalette, value, waits, whom } from "./store.js";
import { Picture } from "./Picture.jsx";
import { Shapes } from "./Shapes.jsx";
import { Aim, Groups, Pal, Rows } from "./values.jsx";

/** The values of the cues that he changes: for whom, the colour, the intensity, the position and the FX. The rest is in the Programmer. */
function Values() {
  // Another cue selects what it has light for, so a colour never goes to a group that it does not have.
  createEffect(on(createMemo(() => `${stackNow()?.id} ${cuesNow()[0]}`), () => { const list = holdersOf(holder()); if (!list.length) select([]); else if (!whom().some((f) => list.includes(f))) takeAll([list[0]]); }));
  const level = () => { const [f] = targets()[0] ?? []; return f ? Math.round(value(f, null, "d") ?? 0) : 0; };
  const Line = (p) => <div class="b-pals-line"><For each={show.palettes.filter((x) => p.kinds.includes(x.kind) && targets().some(([f]) => f && canGive(f, x.kind)))}>{(x) => <Pal of={x} run={() => usePalette(x)} />}</For></div>;
  return (<div class="b-cue-light"><p class="b-sends">Values in cue {runs(cuesNow().map((n) => n + 1))} for <b>{whom().length ? nameOf(whom()) : "All"}</b></p><div class="b-cards-line"><Groups plain /></div>
    <Line kinds={["Colour"]} />
    <Slide label="Dimmer" value={level()} onChange={(d) => give("Dimmer", () => ({ d }))} /><Line kinds={["Position", "Beam"]} /><Show when={targets().some(([f]) => f && (f.shows ?? lettersOf(f)).includes("P"))}><div class="b-aim"><Aim /></div></Show><Shapes />
    <Rows values={holder} verb="Remove" onDrop={dropLight} none={`Cue ${cuesNow()[0] + 1} has no values yet. Press a colour to set it for All, or select a group first.`} /></div>);
}
export function CueStack() {
  const x = stackNow, now = () => x() && plays(x().id)?.cue; let table;
  // A press on a time keeps the selected cues, so the new time goes to all of them.
  const pick = (i, e) => !(s.cueSel.includes(i) && e.target.closest("[data-tab]")) && set("cueSel", pickRows(x().cues.map((_, n) => n), s.cueSel, i, e));
  const number = (t) => (/^\d+(\.\d+)?$/.test(t) ? "" : "Type a number"), unit = () => (x().unit === "Beats" ? "beats" : "s");
  // The list goes to the cue that he starts, but not while he works in it. When a cue stack goes on by itself, the list stands still, so a field does not move away from the mouse.
  createEffect(on(() => x() && plays(x().id)?.at, (at, old) => { if (at && at !== old && !s.cueSel.length && !table?.matches(":hover")) queueMicrotask(() => bring(table, table?.querySelectorAll("tbody tr")[now()])); }));
  /** The way of the fade in percent, and the time to the next cue. */
  const since = () => { beat(); return (performance.now() - plays(x().id).since) / 1000; }, faded = (c) => Math.min(100, (since() / Math.max(0.01, seconds(x(), c.fade))) * 100), left = (c) => { beat(); return Math.max(0, Math.ceil(c.time - (performance.now() - waits(plays(x().id))) / 1000 / seconds(x(), 1))); };
  return (
    <View name="Cue stack" flush reading={<Show when={x()}><Edit id="stack" value={x().name} label="Name of the cue stack" onText={(name) => renameStack(x().id, name)} /></Show>} tools={<><Show when={show.stacks.length}><select class="b-stacks" aria-label="Select a cue stack" onChange={(e) => (e.currentTarget.value ? showStack(Number(e.currentTarget.value)) : choose(null))}><option value="" selected={!x()}>New cue stack</option><For each={show.stacks}>{(y) => <option value={y.id} selected={x()?.id === y.id}>{y.name}</option>}</For></select></Show>
      <Show when={x()}><button type="button" class="b-small" aria-pressed={s.inCue} title="Change the values of the cue here" onClick={() => set("inCue", !s.inCue)}>Values</button></Show></>}>
      <Show when={x()} fallback={<div class="b-inset"><First name={holding().length ? "Record a new cue stack" : "New cue stack"} text={s.cell === null ? "In the next free cell of the page" : `On ${cellName(s.cell)}`} run={() => (holding().length ? recordTo(freeCell()) : newCue())} /><Show when={show.stacks.length}><p class="b-none">To select a button of the page and not play it, right-click it.</p></Show></div>}><div class="b-cue-view" data-light={s.inCue ? "" : undefined}>
        <div class="b-scroll" ref={table}><table class="b-table b-cues"><colgroup><col /><col /><col /><col /></colgroup><thead><tr><th>Cue</th><th>Name</th><th>Fade in, {unit()}</th><th>Next cue, {unit()}</th></tr></thead><tbody><For each={x().cues}>{(c, i) => <tr {...item(s.cueSel[0] === i(), (e) => set("cueSel", pickRows(x().cues.map((_, n) => n), s.cueSel, i(), e)))} data-sel={s.cueSel.includes(i()) ? "" : undefined} data-on={now() === i() ? "" : undefined} style={{ "--way": now() === i() && c.fade ? `${faded(c)}%` : "0%" }} onPointerDown={(e) => e.target.tagName !== "INPUT" && pick(i(), e)}>
          <td onDblClick={() => go(x().id, i())} title="Double-click to play this cue">{i() + 1}</td><td><Picture cues={() => [c]} moves={() => now() === i()} /><Edit id={`cue ${i()}`} value={c.name} label={`Name of cue ${i() + 1}`} onText={(name) => editCues(i(), { name })} /></td>
          <td class="n b-fade" data-tab><Edit press tab value={c.fade} label={`Fade in of cue ${i() + 1}`} refuse={number} onText={(t) => editCues(i(), { fade: Number(t) })} /></td>
          <td class="n b-next" data-tab><button type="button" aria-pressed={!c.time} onClick={() => editCues(i(), { time: 0 })}>Go</button><Show when={c.time} fallback={<button type="button" aria-pressed="false" onClick={() => { editCues(i(), { time: 4 }); set("naming", `next ${i()}`); }}>Wait time</button>}><span><span class="b-wide">{now() === i() ? "in" : "after"} </span><Edit press tab id={`next ${i()}`} value={c.time} says={now() === i() ? left(c) : c.time} label={`Wait time after cue ${i() + 1}`} refuse={(t) => number(t) || (Number(t) ? "" : "More than 0, or press Go")} onText={(t) => editCues(i(), { time: Number(t) })} /></span></Show></td></tr>}</For></tbody></table></div>
        <Show when={s.inCue} fallback={<Show when={holding().length}><button type="button" class="b-next-cue" onClick={() => recordTo(s.cell)}>Record as cue {x().cues.length + 1}</button></Show>}><Values /></Show>
      </div></Show>
    </View>
  );
}
