// I/O: inputs, universes and outputs beside each other. Lines go from the universes to the outputs.
import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Actions, Choice, Entry, Panes, Universe, universeCount, View } from "./parts.jsx";
import { runs, span, uni } from "./model.js";
import { lookOf, paint } from "./page.jsx";
import { addOutput, addressOk, CELLS, connect, deaf, disconnect, editOutput, outputsOf, plays, pressDown, removeOutput, replaced, s, set, setTempo, show, stackOf } from "./store.js";

const INPUTS = [{ id: "apc", name: "APC mini mk2", kind: "MIDI controller" }, { id: "vdj", name: "VirtualDJ", kind: "Beat and song time" }, { id: "audio", name: "Audio input", kind: "Beat from the sound" }];
const ready = (o) => o.kind !== "DDP" || o.address;

function Graph() {
  let box; const [lines, setLines] = createSignal([]), [pull, setPull] = createSignal(null);
  const ends = () => { if (!box) return; const b = box.getBoundingClientRect(), out = []; for (const o of show.outputs) for (const u of o.unis) { const a = box.querySelector(`[data-port="${u}"]`)?.getBoundingClientRect(), z = box.querySelector(`[data-out="${o.id}"]`)?.getBoundingClientRect(); if (a && z) out.push([a.right - b.left, a.top + a.height / 2 - b.top, z.left - b.left, z.top + 26 - b.top, s.out === o.id || s.usel.includes(u)]); } setLines(out); };
  onMount(() => { const t = setInterval(ends, 60); onCleanup(() => clearInterval(t)); });
  const path = ([a, b, c, d]) => `M${a} ${b} C${a + (c - a) * 0.5} ${b} ${a + (c - a) * 0.5} ${d} ${c} ${d}`;
  const chooseUni = (n, e) => { if (e.shiftKey && s.usel.length) { const [a, b] = [s.usel.at(-1), n].sort((x, y) => x - y); set("usel", [...new Set([...s.usel, ...Array.from({ length: b - a + 1 }, (_, i) => a + i)])]); } else if (e.metaKey || e.ctrlKey) set("usel", s.usel.includes(n) ? s.usel.filter((x) => x !== n) : [...s.usel, n]); else set("usel", [n]); set("focus", "universe"); };
  // The line hangs on the mouse after a press on a point or after Connect. A drag that ends on an output, or a press on an output, puts it down.
  const start = (n) => (e) => { e.preventDefault(); e.stopPropagation(); if (!s.usel.includes(n)) set("usel", [n]); set({ focus: "universe", wire: true }); follow(e); };
  const find = (m) => document.elementsFromPoint(m.clientX, m.clientY).map((x) => x.closest?.("[data-out]")).find(Boolean)?.dataset.out;
  const follow = (m) => { if (!s.wire) return pull() && setPull(null); const b = box.getBoundingClientRect(), from = s.usel.map((u) => box.querySelector(`[data-port="${u}"]`)?.getBoundingClientRect()).filter(Boolean).map((r) => [r.right - b.left, r.top + r.height / 2 - b.top]); setPull({ from, to: [m.clientX - b.left, m.clientY - b.top], over: find(m) }); };
  const up = (m) => { const id = s.wire && find(m); if (id) { connect(id); setPull(null); } };
  const down = (m) => { if (s.wire && !m.target.closest("[data-port], [data-out]")) { set("wire", false); setPull(null); } };
  onMount(() => { addEventListener("pointermove", follow); addEventListener("pointerup", up); addEventListener("pointerdown", down); onCleanup(() => { removeEventListener("pointermove", follow); removeEventListener("pointerup", up); removeEventListener("pointerdown", down); }); });
  const tells = (o) => { const gone = s.wire && replaced(o.id); return gone?.length ? `Takes the place of universe ${runs(gone)}` : s.wire ? "Press here" : o.unis.length ? "" : "Nothing connected"; };
  return (
    <div class="b-io" ref={box}>
      <View name="Inputs"><div class="b-cards"><For each={INPUTS}>{(i) => <button type="button" class="b-dev" aria-pressed={s.focus === "input" && s.input === i.id} onClick={() => set({ input: i.id, focus: "input" })}><i data-lamp="ok" /><b>{i.name}</b><small>{show.tempo.source === i.id ? `Gives the tempo: ${show.tempo.bpm}` : i.kind}</small></button>}</For></div></View>
      <View name="Universes" flush><div class="b-scroll b-unis" data-zoom="S" onScroll={ends}><For each={Array.from({ length: universeCount() }, (_, i) => i + 1)}>{(n) => <div class="b-uni-row" onPointerDown={(e) => !e.target.closest("[data-port]") && chooseUni(n, e)}><Universe n={n} zoom="S" links /><button type="button" class="b-port" data-port={n} data-on={show.outputs.some((o) => o.unis.includes(n)) ? "" : undefined} aria-label={`Connect universe ${n}`} onPointerDown={start(n)} /></div>}</For></div></View>
      <View name="Outputs"><div class="b-cards"><For each={show.outputs}>{(o) => <div class="b-dev b-out" data-out={o.id} data-over={pull()?.over === o.id ? "" : undefined} aria-pressed={s.focus === "output" && s.out === o.id} onClick={() => !s.wire && set({ out: o.id, focus: "output" })}><i data-lamp={!ready(o) ? "warn" : o.unis.length ? "ok" : "off"} /><b>{o.name}</b><small>{o.kind === "DDP" ? `DDP · ${o.address || "needs its address"}` : o.address}</small><div class="b-chips"><em>{tells(o)}</em><For each={o.unis}>{(u) => <span>{u}<button type="button" aria-label={`Disconnect universe ${u}`} onClick={(e) => { e.stopPropagation(); disconnect([u], o.id); }}>×</button></span>}</For></div></div>}</For></div></View>
      <svg class="b-wires" aria-hidden="true"><For each={lines()}>{(l) => <path d={path(l)} data-sel={l[4] ? "" : undefined} />}</For><Show when={pull()}><For each={pull().from}>{(f) => <path data-pull d={path([...f, ...pull().to])} />}</For></Show></svg>
    </div>
  );
}
function Details() {
  const o = () => show.outputs.find((x) => x.id === s.out), unis = () => [...s.usel].sort((a, b) => a - b);
  const pad = (n) => stackOf(show.pages[s.page].cells[n]?.stack);
  const lamps = (u) => show.fixtures.filter((f) => span(f, f.at).some(([a]) => uni(a) === u)).length;
  return (
    <View name="Details">
      <Show when={s.focus === "output" && o()} keyed>{(x) => <div class="b-stack"><h3>{x.name}</h3><Entry label="Name" value={x.name} onText={(t) => editOutput(x.id, { name: t })} />
        <Show when={x.kind === "DDP"} fallback={<p>DMX USB Pro {x.address}. It sends 1 universe.</p>}><Entry label="Address on the network" value={x.address} needs="Type an address" refuse={(t) => (addressOk(t) ? "" : "4 numbers from 0 to 255, or a name")} onText={(t) => editOutput(x.id, { address: t })} /></Show>
        <Show when={x.unis.length} fallback={<p>Press the point of a universe, then press this output. A drag does it too.</p>}><table class="b-table"><thead><tr><th>Universe</th><th>{x.kind === "DDP" ? "Channels at the controller" : "Channels"}</th></tr></thead><tbody><For each={x.unis}>{(u, i) => <tr><td class="n">{u}</td><td>{i() * 512 + 1} to {(i() + 1) * 512}</td></tr>}</For></tbody></table>
          <p>{ready(x) ? `The desk sends 60 times each second.${x.kind === "DDP" ? " A controller gives no answer, so use Find: its fixtures flash." : ""}` : "Nothing goes out before it has its address."}</p></Show></div>}</Show>
      <Show when={s.focus === "input" && s.input === "apc"}><div class="b-stack"><h3>APC mini mk2</h3><p>The pads are the buttons of the page, at the same places. A pad does what its button does, also Flash and Hybrid.</p>
        <div class="b-apc"><For each={Array.from({ length: CELLS }, (_, i) => i)}>{(n) => <button type="button" title={pad(n)?.name ?? "Empty"} data-on={pad(n) && plays(pad(n).id) ? "" : undefined} style={{ "--own": pad(n) ? paint(lookOf(pad(n))) : undefined }} data-set={pad(n) ? "" : undefined} onPointerDown={() => pad(n) && pressDown(n)} />}</For><For each={Array.from({ length: 8 })}>{() => <span class="b-apc-fader" />}</For></div><p>A fader moves the first button of its column that has the press Fader. Fader 9 is the Grand Master.</p></div></Show>
      <Show when={s.focus === "input" && s.input !== "apc"}><div class="b-stack"><h3>{INPUTS.find((i) => i.id === s.input)?.name}</h3><Choice label="Tempo from this input" options={["On", "Off"]} picked={show.tempo.source === s.input ? "On" : "Off"} onPick={(v) => setTempo(v === "On" ? s.input : "Tap")} /><p>{show.tempo.source === s.input ? `${show.tempo.bpm} beats each minute. The mockup makes this number.` : "The tempo is in the bar. FX and cue stacks in beats follow it."}</p></div></Show>
      <Show when={s.focus === "universe" && s.usel.length}><div class="b-stack"><h3>Universe {runs(unis())}</h3><table class="b-table"><thead><tr><th>Universe</th><th>Fixtures</th><th>Goes to</th></tr></thead><tbody><For each={unis()}>{(u) => <tr><td class="n">{u}</td><td class="n">{lamps(u)}</td><td>{outputsOf(u).map((x) => x.name).join(", ") || <em data-warn={deaf().includes(u) ? "" : undefined}>No output</em>}</td></tr>}</For></tbody></table></div></Show>
      <Show when={!["output", "input", "universe"].includes(s.focus)}><p class="b-none">Select an input, a universe or an output.</p></Show>
    </View>
  );
}
export function InOut() {
  const o = () => s.focus === "output" && show.outputs.find((x) => x.id === s.out), unis = () => (s.focus === "universe" ? s.usel : o() ? o().unis : []), sent = () => s.focus === "universe" && s.usel.some((u) => outputsOf(u).length);
  const flash = () => show.fixtures.filter((f) => span(f, f.at).some(([a]) => unis().includes(uni(a)))).map((f) => f.id);
  return (<>
    <Panes name="io" items={[{ id: "work", view: () => <Graph /> }, { id: "details", size: innerWidth < 1400 ? 330 : 380, least: 280, view: () => <Details /> }]} />
    <Actions what={() => (s.wire ? "Press an output" : o() ? o().name : s.focus === "universe" && s.usel.length ? `Universe ${runs(s.usel)}` : "Inputs and outputs")} list={() => [
      { name: "Connect", key: "Enter", keyName: "⏎", main: s.focus === "universe" && !sent(), on: s.wire || undefined, off: s.usel.length ? undefined : "Select a universe", run: () => set({ wire: !s.wire, focus: "universe" }) },
      { name: "Disconnect", key: "D", off: sent() ? undefined : "Select a universe with an output", run: () => disconnect([...s.usel]) },
      { name: "Find", key: "F", on: s.find.length > 0, off: s.find.length || flash().length ? undefined : "No fixture here", run: () => set("find", s.find.length ? [] : flash()) },
      { name: "Add network output", key: "N", wide: 1.6, run: addOutput },
      { name: "Remove output", key: "Backspace", keyName: "⌫", wide: 1.2, last: true, colour: "danger", off: o() ? undefined : "Select an output", run: () => removeOutput(s.out) }]} />
  </>);
}
