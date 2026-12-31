// The cue stacks that run, each in 2 lines: its picture, its name and its fixtures, then the cue, the time to the next cue, what another one overrides now, and what comes back after it.
import { createMemo, For, Show } from "solid-js";
import { unwrap } from "solid-js/store";
import { beat, byDrag, View } from "./parts.jsx";
import { unlit } from "./things.js";
import { waitsForGo } from "./cue-contents/model.js";
import { buttonAt, howOf } from "./cue-contents/play.js";
import { Picture } from "./Picture.jsx";
import { baseOf, covered, nameOf } from "./model.js";
import { bodies, cellName, cellOf, giving, groupsOf, holdersOf, holding, playing, running, s, seconds, setLevel, show, showStack, SPEEDS, stackOf, stop, waits, waitUnder } from "./store.js";

const nameOf2 = (list) => list.map((x) => x.name).join(" and ");

export function Running() {
  // A row stays the same element while its cue changes, so the slider stays in his hand.
  const ids = createMemo(() => [...Object.keys(s.waiting).filter((id) => s.waiting[id] && !playing(Number(id) || id) && stackOf(parseInt(id))).map((id) => Number(id) || id), ...running().map((r) => r.key)], [], { equals: (a, b) => a.join() === b.join() });
  /** What the newer ones and the Programmer take from each cue stack: its number -> a sentence. */
  const taken = createMemo(() => { const all = running(), hand = holding().length ? [{ name: "The Programmer", values: s.hand }] : []; return new Map(all.map((r, i) => { const by = [...hand, ...all.slice(0, i).filter(giving).map((q) => ({ name: q.x.name, values: q.values }))].map((q) => [q.name, covered(unwrap(r.values), [unwrap(q.values)], bodies(), groupsOf)]).filter(([, how]) => how); const names = by.map(([name]) => name); return [r.key, by.length ? `${by.some(([, how]) => how === "all") ? "Overridden" : "Partly overridden"} by ${names.slice(0, 2).join(names.length > 2 ? ", " : " and ")}${names.length > 2 ? ` and ${names.length - 2} more` : ""}` : ""]; })); });
  /** For whom: up to 3 names, then how many more. */
  const names = (list) => (new Set(list.map(baseOf)).size === 1 || list.length < 4 ? nameOf(list) : `${list.slice(0, 2).map((f) => f.name).join(", ")} and ${list.length - 2} more`);
  const Row = (p) => {
    const x = () => stackOf(parseInt(p.id)), r = () => playing(p.id), cue = () => x().cues[r()?.cue ?? 0], unit = (n) => (x().unit !== "Beats" ? `${n} s` : n === 1 ? "1 beat" : `${n} beats`);
    const next = () => { beat(); if (!r()) return cellOf(x().id)?.start === "Bar" ? "Starts on the next bar" : "Starts on the next beat"; const t = waitsForGo(cue(), howOf(show.pages, p.id)) ? 0 : cue()?.time; return [x().cues.length > 1 && `Cue ${r().cue + 1} of ${x().cues.length}`, t && `next in ${unit(Math.max(0, Math.ceil(t - (performance.now() - waits(r())) / 1000 / seconds(x(), 1))))}`].filter(Boolean).join(", "); };
    const on = () => { const list = holdersOf(cue()?.values ?? {}); return list.length ? names(list) : "No values"; };
    const taken1 = () => taken().get(p.id), later = () => { const list = waitUnder(p.id); return list.length ? `Then ${nameOf2(list)}` : ""; }, dark = () => cue() && unlit(cue().values) && "Has no fixtures of its own", at = () => buttonAt(show.pages, p.id), button = () => at() && `On ${cellName(at().cell, at().page)}`, more = () => [button(), next(), dark(), taken1(), later()].filter(Boolean);
    return <Show when={x()}><li><button type="button" class="b-run-name" title="Select this cue stack" onClick={() => showStack(x().id)}><Picture cues={() => x().cues} cue={() => r()?.cue ?? 0} moves={() => !!r()} speed={() => SPEEDS[x().speed ?? "Normal"]} level={() => x().level} /><span><b>{x().name}</b><i>{on()}</i></span><small title={[on(), ...more()].join(". ")} data-warn={taken1() ? "" : undefined}>{more().join(" · ")}</small></button>
      <label class="b-run-level" title="Drag to change the level" style={{ "--level": `${x().level}%` }} onPointerDown={(e) => byDrag(e, x().level, (v) => setLevel(x().id, Math.max(1, v)))}><b>{x().level}</b><input type="range" min="1" max="100" aria-label={`Level of ${x().name}`} value={x().level} onInput={(e) => setLevel(x().id, Math.max(1, Number(e.currentTarget.value)))} /></label><button type="button" class="b-small" aria-label={`Stop ${x().name}`} onClick={() => stop(p.id)}>Stop</button></li></Show>;
  };
  return (<View name="Running" reading={ids().length || ""}><Show when={ids().length} fallback={<p class="b-none">No cue stack is running.</p>}><ul class="b-running"><For each={ids()}>{(id) => <Row id={id} />}</For></ul></Show></View>);
}
