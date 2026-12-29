// The cue stacks that run: the picture, the cue, the time to the next cue, the level, the fixtures, and what another one overrides now.
import { createMemo, For, Show } from "solid-js";
import { unwrap } from "solid-js/store";
import { beat, View } from "./parts.jsx";
import { Picture } from "./Picture.jsx";
import { covered, nameOf } from "./model.js";
import { bodies, cellOf, groupsOf, holdersOf, holding, plays, running, s, seconds, setLevel, showStack, SPEEDS, stackOf, stop, waits } from "./store.js";

export function Running() {
  // A row stays the same element while its cue changes, so the slider stays in his hand.
  const ids = createMemo(() => [...Object.keys(s.waiting).filter((id) => s.waiting[id] && !plays(Number(id)) && stackOf(Number(id))).map(Number), ...running().map((r) => r.x.id)], [], { equals: (a, b) => a.join() === b.join() });
  /** What the newer ones and the Programmer take from each cue stack: its number -> a sentence. */
  const taken = createMemo(() => { const all = running(), hand = holding().length ? [{ name: "The Programmer", values: s.hand }] : []; return new Map(all.map((r, i) => { const by = [...hand, ...all.slice(0, i).map((q) => ({ name: q.x.name, values: q.values }))].map((q) => [q.name, covered(unwrap(r.values), [unwrap(q.values)], bodies(), groupsOf)]).filter(([, how]) => how); const names = by.map(([name]) => name); return [r.x.id, by.length ? `${by.some(([, how]) => how === "all") ? "Overridden" : "Partly overridden"} by ${names.slice(0, 2).join(names.length > 2 ? ", " : " and ")}${names.length > 2 ? ` and ${names.length - 2} more` : ""}` : ""]; })); });
  const Row = (p) => {
    const x = () => stackOf(p.id), r = () => plays(p.id), cue = () => x().cues[r()?.cue ?? 0], unit = (n) => (x().unit !== "Beats" ? `${n} s` : n === 1 ? "1 beat" : `${n} beats`);
    const next = () => { beat(); if (!r()) return cellOf(p.id)?.start === "Bar" ? "Starts on the next bar" : "Starts on the next beat"; const t = cue()?.time; return [x().cues.length > 1 && `Cue ${r().cue + 1} of ${x().cues.length}`, t && `next cue in ${unit(Math.max(0, Math.ceil(t - (performance.now() - waits(r())) / 1000 / seconds(x(), 1))))}`].filter(Boolean).join(", "); };
    const on = () => { const list = holdersOf(cue()?.values ?? {}); return list.length ? nameOf(list) : "No values"; };
    return <Show when={x()}><li><button type="button" class="b-run-name" title="Select this cue stack" onClick={() => showStack(p.id)}><Picture cues={() => x().cues} cue={() => r()?.cue ?? 0} moves={() => !!r()} speed={() => SPEEDS[x().speed ?? "Normal"]} /><span><b>{x().name}</b><i>{next()}</i></span><small title={`${on()}. ${taken().get(p.id) ?? ""}`}><i>{on()}</i><Show when={taken().get(p.id)}><em>{taken().get(p.id)}</em></Show></small></button>
      <label class="b-run-level"><input type="range" min="0" max="100" aria-label={`Level of ${x().name}`} value={x().level} onInput={(e) => setLevel(p.id, Math.max(1, Number(e.currentTarget.value)))} /><b>{x().level}</b></label><button type="button" class="b-small" aria-label={`Stop ${x().name}`} onClick={() => stop(p.id)}>Stop</button></li></Show>;
  };
  return (<View name="Running" reading={ids().length || ""}><Show when={ids().length} fallback={<p class="b-none">No cue stack is running.</p>}><ul class="b-running"><For each={ids()}>{(id) => <Row id={id} />}</For></ul></Show></View>);
}
