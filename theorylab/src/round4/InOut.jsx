// I/O: inputs, universes and outputs beside each other. Lines go from the universes to the outputs.
import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Actions, Choice, Entry, Panes, Universe, universeCount, View } from "./parts.jsx";
import { css } from "./model.js";
import { addOutput, connect, disconnect, editOutput, press, removeOutput, s, set, show, stackOf } from "./store.js";

const INPUTS = [{ id: "apc", name: "APC mini mk2", kind: "MIDI controller" }, { id: "vdj", name: "VirtualDJ", kind: "Beat and song time" }, { id: "audio", name: "Audio input", kind: "Beat from the sound" }];

function Graph() {
  let box; const [lines, setLines] = createSignal([]), [pull, setPull] = createSignal(null);
  const ends = () => { if (!box) return; const b = box.getBoundingClientRect(), out = []; for (const o of show.outputs) for (const u of o.unis) { const a = box.querySelector(`[data-port="${u}"]`)?.getBoundingClientRect(), z = box.querySelector(`[data-out="${o.id}"]`)?.getBoundingClientRect(); if (a && z) out.push([a.right - b.left, a.top + a.height / 2 - b.top, z.left - b.left, z.top + 26 - b.top, s.out === o.id || s.usel.includes(u)]); } setLines(out); };
  onMount(() => { const t = setInterval(ends, 60); onCleanup(() => clearInterval(t)); });
  const path = ([a, b, c, d]) => `M${a} ${b} C${a + (c - a) * 0.5} ${b} ${a + (c - a) * 0.5} ${d} ${c} ${d}`;
  const chooseUni = (n, e) => { if (e.shiftKey && s.usel.length) { const [a, b] = [s.usel.at(-1), n].sort((x, y) => x - y); set("usel", [...new Set([...s.usel, ...Array.from({ length: b - a + 1 }, (_, i) => a + i)])]); } else if (e.metaKey || e.ctrlKey) set("usel", s.usel.includes(n) ? s.usel.filter((x) => x !== n) : [...s.usel, n]); else set("usel", [n]); set("focus", "universe"); };
  const start = (n) => (e) => { e.preventDefault(); e.stopPropagation(); if (!s.usel.includes(n)) set("usel", [n]); const b = box.getBoundingClientRect(), from = s.usel.map((u) => box.querySelector(`[data-port="${u}"]`)?.getBoundingClientRect()).filter(Boolean).map((r) => [r.right - b.left, r.top + r.height / 2 - b.top]);
    const find = (m) => document.elementsFromPoint(m.clientX, m.clientY).map((x) => x.closest?.("[data-out]")).find(Boolean)?.dataset.out;
    const move = (m) => setPull({ from, to: [m.clientX - b.left, m.clientY - b.top], over: find(m) }), up = (m) => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); const id = find(m); setPull(null); if (id) { connect([...s.usel], id); set({ out: id, focus: "output" }); } };
    addEventListener("pointermove", move); addEventListener("pointerup", up); move(e); };
  return (
    <div class="b-io" ref={box}>
      <View name="Inputs"><div class="b-cards"><For each={INPUTS}>{(i) => <button type="button" class="b-dev" aria-pressed={s.focus === "input" && s.input === i.id} onClick={() => set({ input: i.id, focus: "input" })}><i data-lamp="ok" /><b>{i.name}</b><small>{i.kind}</small></button>}</For></div></View>
      <View name="Universes" flush><div class="b-scroll b-unis" data-zoom="S" onScroll={ends}><For each={Array.from({ length: universeCount() }, (_, i) => i + 1)}>{(n) => <div class="b-uni-row" onPointerDown={(e) => !e.target.closest("[data-port]") && chooseUni(n, e)}><Universe n={n} zoom="S" links /><button type="button" class="b-port" data-port={n} data-on={show.outputs.some((o) => o.unis.includes(n)) ? "" : undefined} aria-label={`Drag universe ${n} to an output`} onPointerDown={start(n)} /></div>}</For></div></View>
      <View name="Outputs"><div class="b-cards"><For each={show.outputs}>{(o) => <div class="b-dev b-out" data-out={o.id} data-over={pull()?.over === o.id ? "" : undefined} aria-pressed={s.focus === "output" && s.out === o.id} onClick={() => set({ out: o.id, focus: "output" })}><i data-lamp={o.kind === "DDP" && !o.address ? "warn" : o.unis.length ? "ok" : "off"} /><b>{o.name}</b><small>{o.kind === "DDP" ? o.address || "Needs its address" : o.address}</small><div class="b-chips"><For each={o.unis} fallback={<em>{pull() ? "Drop here" : "Nothing connected"}</em>}>{(u) => <span>{u}<button type="button" aria-label={`Disconnect universe ${u}`} onClick={(e) => { e.stopPropagation(); disconnect(u, o.id); }}>×</button></span>}</For></div></div>}</For></div></View>
      <svg class="b-wires" aria-hidden="true"><For each={lines()}>{(l) => <path d={path(l)} data-sel={l[4] ? "" : undefined} />}</For><Show when={pull()}><For each={pull().from}>{(f) => <path data-pull d={path([...f, ...pull().to])} />}</For></Show></svg>
    </div>
  );
}
function Details() {
  const o = () => show.outputs.find((x) => x.id === s.out);
  const pad = (n) => { const row = Math.floor(n / 8), col = n % 8, cell = row * 8 + col, c = show.pages[s.page].cells[cell]; return c && stackOf(c.stack); };
  return (
    <View name="Details">
      <Show when={s.focus === "output" && o()} keyed>{(x) => <div class="b-stack"><h3>{x.name}</h3><Entry wide label="Name" value={x.name} refuse={(t) => (t.trim() ? "" : "Type a name")} onText={(t) => editOutput(x.id, { name: t.trim() })} />
        <Show when={x.kind === "DDP"} fallback={<p>DMX USB Pro {x.address}. It sends 1 universe.</p>}><Entry wide label="Address on the network" value={x.address} needs="Type an address" refuse={(t) => (/^[\w.-]+(:\d+)?$/.test(t) ? "" : "An address or a name, with no space")} onText={(t) => editOutput(x.id, { address: t })} /></Show>
        <p>{x.unis.length ? `Sends ${x.unis.length} ${x.unis.length > 1 ? "universes" : "universe"}: ${x.unis.join(", ")}` : "Drag a line from a universe to this output."}</p></div>}</Show>
      <Show when={s.focus === "input" && s.input === "apc"}><div class="b-stack"><h3>APC mini mk2</h3><p>The pads are the cells of the page. A press plays the cell.</p>
        <div class="b-apc"><For each={Array.from({ length: 64 }, (_, i) => i)}>{(n) => <button type="button" title={pad(n)?.name ?? "Empty"} data-on={pad(n) && s.play[pad(n).id] ? "" : undefined} style={{ "--own": pad(n) ? css(pad(n).colour) : undefined }} data-set={pad(n) ? "" : undefined} onClick={() => pad(n) && press(n)} />}</For><For each={Array.from({ length: 8 })}>{() => <span class="b-apc-fader" />}</For></div><p>Faders 1 to 8: the levels of the cue stacks in row 1 of the page. Fader 9: Grand Master.</p></div></Show>
      <Show when={s.focus === "input" && s.input !== "apc"}><div class="b-stack"><h3>{INPUTS.find((i) => i.id === s.input)?.name}</h3><Choice label="Tempo from this input" options={["On", "Off"]} picked={s.tempo === s.input ? "On" : "Off"} onPick={(v) => set("tempo", v === "On" ? s.input : null)} /></div></Show>
      <Show when={s.focus === "universe" && s.usel.length}><div class="b-stack"><h3>{s.usel.length > 1 ? `Universes ${[...s.usel].sort((a, b) => a - b).join(", ")}` : `Universe ${s.usel[0]}`}</h3><p>Drag its point to an output, or use the actions.</p></div></Show>
      <Show when={!["output", "input", "universe"].includes(s.focus)}><p class="b-none">Select an input, a universe or an output.</p></Show>
    </View>
  );
}
export function InOut() {
  const o = () => show.outputs.find((x) => x.id === s.out);
  return (<>
    <Panes name="io" items={[{ id: "work", view: () => <Graph /> }, { id: "details", size: 380, least: 280, view: () => <Details /> }]} />
    <Actions what={() => (s.focus === "output" && o() ? o().name : s.focus === "universe" && s.usel.length ? `${s.usel.length} ${s.usel.length > 1 ? "universes" : "universe"}` : "Inputs and outputs")} list={() => [
      ...(s.focus === "universe" && s.usel.length ? show.outputs.map((x, i) => ({ name: `Send to ${x.name}`, key: i === 0 ? "Enter" : undefined, main: i === 0, run: () => connect([...s.usel], x.id) })) : []),
      { name: "Add network output", key: "N", run: addOutput }, s.focus === "output" && o() && { name: "Remove output", key: "Backspace", keyName: "⌫", colour: "danger", run: () => removeOutput(s.out) }]} />
  </>);
}
