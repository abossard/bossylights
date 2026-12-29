// The widgets for a technician: how long the parts take, how often each output sends, and what happened since the start.
import { createMemo, createSignal, For, Index, Show } from "solid-js";
import { beat, lampOfOutput, LoadLine, View } from "./parts.jsx";
import { runs } from "./model.js";
import { rateOf, s, show } from "./store.js";
import { loadNow } from "./load.js";

const ms = (x) => (x < 0.1 ? "< 0.1" : x.toFixed(1));
/** Enough power or not, in 1 line. Details has the time of each part of this page. */
export function Load() {
  const [open, setOpen] = createSignal(false), now = createMemo(() => { const n = beat(); return n % 32 || !open() ? undefined : loadNow(); }, undefined, { equals: (a, b) => b === undefined }), list = () => now() ?? [];
  return (<View name="Load" flush tools={<button type="button" class="b-small" aria-pressed={open()} onClick={() => setOpen(!open())}>Details</button>}><div class="b-scroll"><LoadLine /><Show when={open()}><table class="b-table b-log b-load"><thead><tr><th>Work</th><th class="n">Usual ms</th><th class="n">Slow ms</th><th class="n">Longest ms</th><th class="n">Times in 1 s</th></tr></thead>
    <tbody><Index each={list()} fallback={<tr><td colspan="5"><em>Nothing to show yet</em></td></tr>}>{(x) => <tr style={{ "--way": `${Math.min(100, (x().median / 16.7) * 100)}%` }}><td>{x().name}</td><td class="n">{ms(x().median)}</td><td class="n">{ms(x().most)}</td><td class="n">{ms(x().worst)}</td><td class="n">{x().runs}</td></tr>}</Index></tbody></table><p class="b-none">The engine of the real desk reports its own times.</p></Show></div></View>);
}
export const OutputRates = () => <View name="Output rates" flush reading="Simulated"><div class="b-scroll"><table class="b-table b-log b-rates"><thead><tr><th>Output</th><th>Universes</th><th class="n">Frames/s</th></tr></thead><tbody><For each={show.outputs} fallback={<tr><td colspan="3"><em>No outputs yet</em></td></tr>}>{(o) => <tr><td><i data-lamp={lampOfOutput(o)} />{o.name}</td><td>{runs(o.unis) || "none"}</td><td class="n">{rateOf(o)}</td></tr>}</For></tbody></table></div></View>;
const two = (n) => `${n}`.padStart(2, "0"), clockAt = (at) => { const d = new Date(at); return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`; };
/** What he and the desk did, the newest first. */
export const SessionLog = () => <View name="Session log" flush reading={s.story.length || ""}><div class="b-scroll"><table class="b-table b-log b-story"><thead><tr><th>Time</th><th>What happened</th></tr></thead><tbody><For each={s.story} fallback={<tr><td colspan="2"><em>Nothing happened yet</em></td></tr>}>{(x) => <tr><td class="n">{clockAt(x.at)}</td><td>{x.text}</td></tr>}</For></tbody></table></div></View>;
