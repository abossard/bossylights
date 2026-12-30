// The widgets for a technician: the picture of the parts with what each one does now, the details of 1 part, and what happened since the start. The numbers come from engine.js.
import { batch, createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import data from "./architecture.json";
import { explain } from "./Architecture.jsx";
import { CURVES, last, now, outputs, past, run, stateOf, ticks, watch } from "./engine.js";
import { MapPicture } from "./MapPicture.jsx";
import { css } from "./model.js";
import { beat, Faults, item, light, LoadLine, View } from "./parts.jsx";
import { faults, onScreen, s, set } from "./store.js";
import "./engine.css";

const partOf = (id) => data.future.parts.find((p) => p.id === id), WORDS = { good: "Good", near: "Look here", fault: "Fault", off: "Not in use" };
const two = (n) => `${n}`.padStart(2, "0"), clockAt = (at) => { const d = new Date(at); return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`; };
/** The part that the details show: the one that he selected, else the first one with a fault, else the output loop. */
const partNow = (all) => s.part ?? (all.find((x) => !x.soft) ?? all[0])?.at ?? "output";
const look = () => onMount(() => onCleanup(watch()));

/** The colours of the 3 beams: the light of each third of the fixtures, as it goes to the stage. */
function beams() {
  const list = [...light.values()], third = Math.ceil(list.length / 3);
  return [0, 1, 2].map((i) => { const mine = third ? list.slice(i * third, (i + 1) * third) : []; let sum = [0, 0, 0]; for (const l of mine) for (let c = 0; c < 3; c++) sum[c] += l.rgb[c]; const top = Math.max(...sum), power = Math.max(0, ...mine.map((l) => l.top)); return top > 0.01 ? css(sum.map((x) => (x / top) * power)) : "transparent"; });
}
export function EngineMap() {
  look(); const all = createMemo(faults), shown = () => partNow(all()), [runs, setRuns] = createSignal([]), hard = () => all().filter((x) => !x.soft), colours = createMemo((old) => (beat() % 8 && old ? old : beams()), undefined, { equals: (a, b) => a?.join() === b.join() });
  // A press runs through the picture 1 time. A drag sends many commands, so the next one waits a moment.
  let before = ["", 0]; createEffect(() => { const x = run(), way = x?.way.join(); if (!x || (way === before[0] && performance.now() - before[1] < 250)) return; before = [way, performance.now()]; setRuns((l) => [...l.slice(-2), x]); setTimeout(() => setRuns((l) => l.filter((y) => y !== x)), 1500); });
  const state = (id) => (ticks(), stateOf(id, all())), sends = () => outputs().some((o) => o.rate), on = { "output>light": () => true, "preview>light": () => now.preview?.main !== "0", "values>preview": () => now.preview?.main !== "0", "preview>desk": () => now.preview?.main !== "0" };
  const flow = (id) => (id === "stage" || id === "output>devices" ? { "data-live": sends() ? "" : undefined, "data-flow": sends() ? "on" : state("devices")[0] === "fault" ? "fault" : "off" } : { "data-flow": on[id]?.() ? "on" : undefined });
  const Box = (id) => { const x = () => now[id], bad = () => state(id)[1]; return (<><b data-state={state(id)[0]}>{partOf(id).name}</b>
    <Show when={id !== "devices" || !outputs().some((o) => o.unis && o.name && (o.rate || o.fault))} fallback={<span class="e-outputs"><For each={outputs().filter((o) => o.rate || o.fault).slice(0, 4)}>{(o) => <i data-fault={o.fault ? "" : undefined}><span>{o.name}</span><strong>{o.rate}</strong></i>}</For><small>{outputs().filter((o) => o.rate || o.fault).length > 4 ? `${outputs().filter((o) => o.rate || o.fault).length - 4} more` : "frames/s"}</small></span>}><strong>{x()?.main}<small>{x()?.unit}</small></strong></Show>
    <span class="e-more" data-bad={bad() ? "" : undefined}>{bad() || (id === "desk" ? last()?.text ?? "No command yet" : x()?.more)}</span><Show when={id === "desk" && last()}><small class="e-by">by {last().by}</small></Show></>); };
  return (<View name="Engine map" flush reading={hard().length ? `${hard().length} ${hard().length > 1 ? "faults" : "fault"}` : ""} tools={<small class="e-note">Simulated in the mockup: outputs, controllers, storage</small>}>
    <div class="e-map" data-alone={!onScreen("engineDetails") && s.part ? "" : undefined}><MapPicture mode="now" flows={data.future.contracts} runs={runs()} colours={colours()} box={Box} flow={flow} onPart={(id) => set("part", s.part === id ? null : id)} onGround={() => set("part", null)}
      look={(id) => ({ ...item(shown() === id), "data-now": shown() === id ? "" : undefined, "data-state": state(id)[0], "aria-label": `${partOf(id).name}: ${state(id)[1] || WORDS[state(id)[0]]}` })} />
      <Show when={!onScreen("engineDetails") && s.part}><div class="e-over"><button type="button" class="b-small" onClick={() => set("part", null)}>Close</button><Part /></div></Show></div></View>);
}

/** The numbers of the last 5 minutes. The mouse on it shows 1 second. */
function Curve(p) {
  const list = createMemo(() => (ticks(), past[p.of].slice())), top = () => Math.max(...list(), 1e-6), [at, setAt] = createSignal(null), x = (i) => 300 - (list().length - 1 - i), y = (v) => 58 - (v / top()) * 52, digits = (v) => v.toLocaleString("en", { maximumFractionDigits: v < 10 ? 1 : 0 });
  const here = () => (at() === null || !list().length ? null : Math.max(0, Math.min(list().length - 1, at()))), move = (e) => { const b = e.currentTarget.getBoundingClientRect(); setAt(Math.round(((e.clientX - b.left) / b.width) * 300) - 301 + list().length); };
  return (<figure class="e-curve"><figcaption>{CURVES[p.of]}<b>{here() === null ? `highest ${digits(list().length ? top() : 0)}` : `${digits(list()[here()])}, ${list().length - 1 - here()} s ago`}</b></figcaption>
    <svg viewBox="0 0 300 60" preserveAspectRatio="none" role="img" aria-label={`${CURVES[p.of]}, the last 5 minutes`} onPointerMove={move} onPointerLeave={() => setAt(null)}><path class="e-base" d="M0 58H300" /><path d={`M${list().map((v, i) => `${x(i)} ${y(v).toFixed(1)}`).join("L") || "0 58"}`} /><Show when={here() !== null}><path class="e-at" d={`M${x(here())} 0V58`} /></Show></svg><small><span>5 minutes ago</span><span>now</span></small></figure>);
}
/** All that a technician needs of 1 part. */
function Part() {
  look(); const all = createMemo(faults), id = createMemo(() => partNow(all())), mine = () => all().filter((x) => x.at === id()), x = () => now[id()], state = () => (ticks(), stateOf(id(), all())), story = createMemo(() => s.story.filter((y) => y.part === id()).slice(0, 12));
  return (<div class="e-part b-scroll"><h3 data-state={state()[0]}>{partOf(id()).name}<small>{mine().length ? "" : state()[1] || WORDS[state()[0]]}</small></h3><p>{partOf(id()).does.text}</p>
    <Show when={mine().length}><div class="b-doctor"><Faults of={mine()} here="light Show it" /></div></Show>
    <Curve of={id()} />
    <Show when={id() === "devices"}><table class="b-table b-log"><thead><tr><th>Output</th><th class="n">Frames/s</th></tr></thead><tbody><For each={outputs()} fallback={<tr><td colspan="2">No outputs yet</td></tr>}>{(o) => <tr data-fault={o.fault ? "" : undefined}><td>{o.name}<small>{o.unis.trim() || "no universe"}</small></td><td class="n">{o.rate}</td></tr>}</For></tbody></table></Show>
    <Show when={x()?.rows.length}><dl><For each={x().rows}>{(r) => <div><dt>{r.name}</dt><dd>{r.value}</dd></div>}</For></dl></Show>
    <Show when={x()?.work.length}><table class="b-table b-log"><thead><tr><th>Work</th><th class="n">Usual ms</th><th class="n">Longest</th></tr></thead><tbody><For each={x().work}>{(w) => <tr data-fault={w.missed > 2 ? "" : undefined}><td>{w.name}<Show when={w.missed !== null}><small>{w.missed} missed frames</small></Show></td><td class="n">{w.time}</td><td class="n">{w.worst}</td></tr>}</For></tbody></table></Show>
    <Show when={id() === "output"}><LoadLine /></Show>
    <Show when={story().length}><h4>Its messages</h4><ol><For each={story()}>{(y) => <li><time>{clockAt(y.at)}</time>{y.text}</li>}</For></ol></Show>
    <button type="button" class="b-small" onClick={() => explain(id())}>Why it is built this way</button></div>);
}
export const EngineDetails = () => <View name="Engine details" flush><Part /></View>;
export const engineActions = {
  what: () => partOf(partNow(faults())).name,
  list: () => { const x = faults()[0]; return [{ name: "Show the fault", key: "F", main: true, wide: 1.4, sub: x?.name, off: x ? undefined : "Nothing is wrong", run: () => batch(() => { set("part", x.at); x.show(); }) }, { name: "Why it is built this way", key: "W", wide: 1.8, run: () => explain(partNow(faults())) }]; },
};

/** What he and the desk did, the newest first. */
export const SessionLog = () => <View name="Session log" flush reading={s.story.length || ""}><div class="b-scroll"><table class="b-table b-log b-story"><thead><tr><th>Time</th><th>What happened</th></tr></thead><tbody><For each={s.story} fallback={<tr><td colspan="2"><em>Nothing happened yet</em></td></tr>}>{(x) => <tr><td class="n">{clockAt(x.at)}</td><td>{x.text}</td></tr>}</For></tbody></table></div></View>;
