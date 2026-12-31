// The cue stack of the selected button: each cue is 1 row with a picture of the stage, and the selected cue opens below its row.
import { createEffect, For, on, onCleanup, onMount, Show } from "solid-js";
import { beat, bring, Edit, First, item, pickRows, View } from "./parts.jsx";
import { cellName, choose, editCues, freeCell, go, holding, keyNow, newCue, playing, recordTo, renameStack, s, seconds, set, show, showStack, stackNow, stackOf, waits } from "./store.js";
import { Picture } from "./Picture.jsx";
import { heldOver } from "./things.js";
import { cameFrom, cueKeys, done, goBack, marked, openCue, takesThings, What } from "./cue-contents/Contents.jsx";
import { nextOf, placeSays, playedBy, waitsForGo } from "./cue-contents/model.js";
import { howOf, placeOf } from "./cue-contents/play.js";

/** "Next cue after 1 round of Colour chase": when the cue goes on by the cue stack that it plays. */
const afterSays = (c) => `Next cue after 1 round of ${playedBy(stackOf, c).map((y) => y.stack.name).join(" and ")}`;
const number = (t) => (/^\d+(\.\d+)?$/.test(t) ? "" : "Type a number");
const unit = () => (stackNow().unit === "Beats" ? "beats" : "s");
/** The times of the open cue: its fade, and how it goes to the next cue. */
function Times(p) {
  const after = () => !!(p.cue.after && p.cue.plays), wait = () => !after() && !!p.cue.time;
  return (<div class="cq-times">
    <span class="cq-time">Fade <Edit press value={p.cue.fade} says={`${p.cue.fade} ${unit()}`} label={`Fade in of cue ${p.i + 1}`} refuse={number} onText={(t) => editCues(p.i, { fade: Number(t) })} /></span>
    <button type="button" aria-pressed={!after() && !wait()} onClick={() => editCues(p.i, { time: 0, after: false })}>Go</button>
    <Show when={wait()} fallback={<button type="button" aria-pressed="false" onClick={() => { editCues(p.i, { time: 4, after: false }); set("naming", `next ${p.i}`); }}>Wait time</button>}>
      <span class="cq-time" data-on>Wait <Edit press id={`next ${p.i}`} value={p.cue.time} says={`${p.cue.time} ${unit()}`} label={`Wait time after cue ${p.i + 1}`} refuse={(t) => number(t) || (Number(t) ? "" : "More than 0, or press Go")} onText={(t) => editCues(p.i, { time: Number(t) })} /></span></Show>
    <Show when={p.cue.plays}><button type="button" aria-pressed={after()} onClick={() => editCues(p.i, { after: true, time: 0 })}>{afterSays(p.cue)}</button></Show>
  </div>);
}

export function CueStack() {
  const x = stackNow, run = () => x() && playing(keyNow()), now = () => run()?.cue; let list;
  /** What the next Go, or the next time, brings: the cue, also inside a cue, or the end. With no playback, Go starts cue 1. */
  const coming = () => { const r = run(); return r ? nextOf(stackOf, r.x, howOf(show.pages, keyNow()), placeOf(r)) : { cue: 0 }; };
  const says = () => { const n = coming(), r = run(); return `${placeSays(stackOf, r.x, placeOf(r))}. ${n === "Stop" ? "Then it stops" : n === "Stay" ? "It stays on this cue" : n.stack ? `Next: cue ${n.cue + 1} of ${n.stack.name}` : `Next: cue ${n.cue + 1}`}`; };
  const isNext = (i) => run() && coming().cue === i && !coming().stack;
  const times = (c) => `${c.fade} ${unit()}, ${c.after && c.plays ? afterSays(c).replace("Next", "next") : c.time ? `then ${c.time} ${unit()}` : "Go"}`;
  /** The way of the fade in percent. */
  const faded = (c) => { beat(); return Math.min(100, ((performance.now() - run().since) / 1000 / Math.max(0.01, seconds(x(), c.fade))) * 100); };
  /** The time to the next cue. */
  const left = (c) => { beat(); return waitsForGo(c, howOf(show.pages, keyNow())) ? "" : `${Math.max(0, Math.ceil(c.time - (performance.now() - waits(run())) / 1000 / seconds(x(), 1)))} ${unit()}`; };
  const pick = (i, e) => { if (e.target.closest("input")) return; if (i === openCue() && !e.shiftKey && !e.metaKey && !e.ctrlKey) done(); if (!s.held) set("picked", null); set("cueSel", pickRows(x().cues.map((_, n) => n), s.cueSel, i, e)); e.currentTarget.focus({ preventScroll: true }); };
  // The list goes to the cue that opens, and to the cue that he starts, but not while he works in it.
  const show1 = (i) => queueMicrotask(() => list?.isConnected && bring(list, list.querySelector(`[data-cue="${i}"] > .cq-row`)));
  createEffect(on(() => x() && openCue(), (i) => i !== undefined && !list?.matches(":hover") && show1(i), { defer: true }));
  createEffect(on(() => run()?.at, (at, old) => { if (at && at !== old && !s.cueSel.length && !list?.matches(":hover")) show1(now()); }));
  onMount(() => { takesThings(); addEventListener("keydown", cueKeys, true); onCleanup(() => removeEventListener("keydown", cueKeys, true)); });
  return (
    <View name="Cue stack" flush reading={<Show when={x()}><Edit id="stack" value={x().name} label="Name of the cue stack" onText={(name) => renameStack(x().id, name)} /></Show>} tools={<Show when={show.stacks.length}><select class="b-stacks" aria-label="Select a cue stack" onChange={(e) => (e.currentTarget.value ? showStack(Number(e.currentTarget.value)) : choose(null))}><option value="" selected={!x()}>New cue stack</option><For each={show.stacks}>{(y) => <option value={y.id} selected={x()?.id === y.id}>{y.name}</option>}</For></select></Show>}>
      <Show when={x()} fallback={<div class="b-inset"><First name={holding().length ? "Record a new cue stack" : "New cue stack"} text={s.cell === null ? "In the next free cell of the page" : `On ${cellName(s.cell)}`} run={() => (holding().length ? recordTo(freeCell()) : newCue())} /><Show when={show.stacks.length}><p class="b-none">To select a button of the page and not play it, right-click it.</p></Show></div>}>
        <div class="cq" data-take="cue" data-drop={heldOver("cue") ? (heldOver("cue").plan?.why ? "bad" : "good") : undefined}>
          <Show when={cameFrom()}>{(from) => <button type="button" class="cq-back" onClick={goBack}>‹ {from().name}</button>}</Show>
          <ol class="cq-list" ref={list}><For each={x().cues}>{(c, i) => <li class="cq-cue" data-cue={i()} data-open={openCue() === i() ? "" : undefined} data-sel={s.cueSel.includes(i()) ? "" : undefined} data-on={now() === i() ? "" : undefined} data-next={isNext(i()) ? "" : undefined} style={{ "--way": now() === i() && c.fade ? `${faded(c)}%` : "0%" }}>
            <div class="cq-row" data-press {...item(openCue() === i() && !marked().length)} title="Double-click to play this cue" onClick={(e) => pick(i(), e)} onDblClick={() => go(keyNow(), i())}>
              <Picture class="cq-stage" cues={() => [c]} moves={() => openCue() === i() || now() === i()} />
              <span><b>{i() + 1} <Edit id={`cue ${i()}`} value={c.name} label={`Name of cue ${i() + 1}`} onText={(name) => editCues(i(), { name })} /></b>
                <small>{now() === i() && left(c) ? `Next in ${left(c)}` : isNext(i()) ? "Next" : openCue() === i() ? "" : times(c)}</small></span>
            </div>
            <Show when={openCue() === i()}><Times cue={c} i={i()} /><What /></Show></li>}</For></ol>
          <Show when={run()}><p class="cq-place" role="status">{says()}</p></Show>
          <Show when={holding().length}><button type="button" class="cq-record" onClick={() => recordTo(s.cell)}>Record as cue {x().cues.length + 1}</button></Show>
        </div></Show>
    </View>
  );
}
