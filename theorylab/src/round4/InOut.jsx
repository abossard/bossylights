// The widgets for the devices: inputs, universes and outputs with lines between them, the details of 1 device, and the messages of the controller.
import { createMemo, createSignal, For, Index, onCleanup, onMount, Show } from "solid-js";
import "./devices.css";
import { Bars, beat, Choice, Entry, item, lampOfOutput, Universe, universeCount, View } from "./parts.jsx";
import { frame } from "./keys.js";
import { chosenControl, ControllerDetails, Drawing, Log, map, mapping, showInput } from "./Midi.jsx";
import { deckNow } from "./song-store.js";
import { runs, span, uni, universes } from "./model.js";
import { addInputs, addOutput, addressOk, answers, connect, controllerNow, deaf, device, disconnect, doesNow, editOutput, foundMidi, free, inNet, inputOf, learn, look, outputsOf, plug, plugged, PORTS, rateOf, ready, removeInput, removeOutput, replaced, s, search, sends, sendTo, set, setTempo, show, showIo, SOURCES } from "./store.js";

/** The inputs of the beat. They are always there: programs and sound of this computer. */
const BEATS = [{ id: "vdj", name: "VirtualDJ", kind: "Beat and song time" }, { id: "audio", name: "Audio input", kind: "Beat from audio" }];
const showOut = (id) => id !== s.out && set({ ...showIo("output", id), say: "" });
/** Connects the selected universes to this output, which is then the selected one. The line says what the output cannot send. */
const link = (id) => { connect(id); set(showIo("output", id)); };
/** The output of a universe, to set. */
const Goes = (p) => <select class="b-goes" aria-label={`Output of universe ${p.u}`} data-off={outputsOf(p.u).length ? undefined : deaf().includes(p.u) ? "warn" : ""} onPointerDown={(e) => e.stopPropagation()} onChange={(e) => sendTo(p.u, e.currentTarget.value)}><option value="" selected={!outputsOf(p.u).length}>no output</option><For each={show.outputs}>{(o) => <option value={o.id} selected={outputsOf(p.u)[0]?.id === o.id}>{o.name}</option>}</For></select>;

const Input = (p) => <button type="button" class="b-dev" data-input={p.of.id} aria-pressed={s.io === "input" && s.input === p.of.id} onClick={() => { showInput(p.of.id); set("control", null); }}><i data-lamp={p.lamp} /><b>{p.of.name}</b><small>{p.children}</small></button>;
const heardFrom = (i) => { const x = s.log.find((y) => y.c.input === i.id); return x ? `${x.c.name}, value ${x.value}` : "MIDI controller"; };
export const Inputs = () => <View name="Inputs"><div class="b-cards"><For each={show.inputs}>{(i) => <Input of={i} lamp={plugged(i) ? "ok" : "warn"}>{plugged(i) ? heardFrom(i) : "Not connected"}</Input>}</For><For each={BEATS}>{(i) => <Input of={i} lamp={show.tempo.source === i.id ? "ok" : "off"}>{show.tempo.source === i.id ? `Tempo source, ${show.tempo.bpm} BPM` : i.kind}</Input>}</For>
  <Found title="Found" where="midi" of={foundMidi()} none="No other controller is plugged in" add={addInputs}><details class="b-cable"><summary>Plug in and out (simulated)</summary><For each={PORTS}>{(port) => <label><input type="checkbox" checked={s.ports.includes(port)} onChange={() => plug(port)} />{port}</label>}</For></details></Found></div></View>;
const about = (x) => [x.kind, x.address !== x.name && x.address, x.leds && `${x.leds} LEDs`].filter(Boolean).join(" · ");
/** The devices that are there and that the show does not use: on the network, or plugged in. He adds 1 of them, or several at once. */
function Found(p) {
  const [marked, mark] = createSignal([]), busy = () => s.searching === p.where, mine = () => p.of.filter((x) => marked().includes(x.address)), add = (all) => { mark([]); p.add(all); };
  return (<section class="b-net" aria-label={p.title}><header><h4>{p.title}</h4><Show when={mine().length}><button type="button" class="b-small" onClick={() => add(mine())}>Add {mine().length} selected</button></Show><button type="button" class="b-small" disabled={busy()} onClick={() => search(p.where)}>{busy() ? "Searching" : "Search again"}</button></header>
    <For each={p.of} fallback={<p class="b-none">{busy() ? "Searching for devices" : p.none}</p>}>{(x) => <div class="b-net-row"><label><input type="checkbox" checked={marked().includes(x.address)} aria-label={`Select ${x.name}, ${x.address}`} onChange={() => mark((l) => (l.includes(x.address) ? l.filter((a) => a !== x.address) : [...l, x.address]))} /><span><b>{x.name}</b><small>{about(x)}</small></span></label><button type="button" class="b-small" aria-label={`Add ${x.name}, ${x.address}`} onClick={() => add([x])}>Add</button></div>}</For>{p.children}</section>);
}
/** Universes and outputs are 1 widget, because the lines go across it. */
export function Connections() {
  let box; const [lines, setLines] = createSignal([]), [pull, setPull] = createSignal(null);
  const ends = () => { if (!box) return; const b = box.getBoundingClientRect(), out = []; for (const o of show.outputs) for (const u of o.unis) { const a = box.querySelector(`[data-port="${u}"]`)?.getBoundingClientRect(), z = box.querySelector(`[data-out="${o.id}"]`)?.getBoundingClientRect(); if (a && z) out.push([a.right - b.left, a.top + a.height / 2 - b.top, z.left - b.left, z.top + 26 - b.top, s.out === o.id || s.usel.includes(u)]); } setLines(out); };
  onMount(() => { const t = setInterval(ends, 60); onCleanup(() => clearInterval(t)); });
  const path = ([a, b, c, d]) => `M${a} ${b} C${a + (c - a) * 0.5} ${b} ${a + (c - a) * 0.5} ${d} ${c} ${d}`;
  const chooseUni = (n, e) => { if (e.shiftKey && s.usel.length) { const [a, b] = [s.usel.at(-1), n].sort((x, y) => x - y); set("usel", [...new Set([...s.usel, ...Array.from({ length: b - a + 1 }, (_, i) => a + i)])]); } else if (e.metaKey || e.ctrlKey) set("usel", s.usel.includes(n) ? s.usel.filter((x) => x !== n) : [...s.usel, n]); else set("usel", [n]); set({ io: "universe", out: null, input: null, say: "" }); };
  // The line hangs on the mouse after a press on a point or after Connect. A drag that ends on an output, or a press on an output, puts it down.
  const start = (n) => (e) => { e.preventDefault(); e.stopPropagation(); if (s.wire === "universe") return; if (!s.usel.includes(n)) set(showIo("universe", [n])); set({ wire: "output", say: "" }); follow(e); };
  // The line waits for the other end, and the frame goes there.
  const first = (q) => frame(box.querySelector(q)), fromUni = (n) => () => { if (s.wire === "universe") { connect(s.out, [n]); return first(`[data-out="${s.out}"]`); } if (!s.usel.includes(n)) set(showIo("universe", [n])); set({ wire: "output", say: "" }); first("[data-out]"); }, fromOut = (id) => () => { if (s.wire === "output") return link(id); showOut(id); set("wire", "universe"); first(".b-uni-row"); };
  const find = (m) => document.elementsFromPoint(m.clientX, m.clientY).map((x) => x.closest?.("[data-out]")).find(Boolean)?.dataset.out;
  const follow = (m) => { if (s.wire !== "output") return pull() && setPull(null); const b = box.getBoundingClientRect(), from = s.usel.map((u) => box.querySelector(`[data-port="${u}"]`)?.getBoundingClientRect()).filter(Boolean).map((r) => [r.right - b.left, r.top + r.height / 2 - b.top]); setPull({ from, to: [m.clientX - b.left, m.clientY - b.top], over: find(m) }); };
  const up = (m) => { const id = s.wire === "output" && find(m); if (id) { link(id); setPull(null); } };
  const down = (m) => { if (s.wire && !m.target.closest("[data-port], [data-out], .b-uni-row, .b-act")) { set("wire", false); setPull(null); } };
  onMount(() => { addEventListener("pointermove", follow); addEventListener("pointerup", up); addEventListener("pointerdown", down); onCleanup(() => { removeEventListener("pointermove", follow); removeEventListener("pointerup", up); removeEventListener("pointerdown", down); }); });
  const tells = (o) => { const gone = s.wire === "output" && replaced(o.id), none = !o.unis.length; return s.wire === "universe" ? (s.out === o.id ? "Press a universe" : none ? "No universe" : "") : gone?.length ? `Replaces ${universes(gone)}` : s.wire ? "Press to connect" : none ? "No universe" : ""; };
  return (
    <div class="b-io" ref={box}>
      <View name="Universes" flush><div class="b-scroll b-unis" data-zoom="S" onScroll={ends}><For each={Array.from({ length: universeCount() }, (_, i) => i + 1)}>{(n) => <div class="b-uni-row" {...item(s.io === "universe" && s.usel.at(-1) === n, (e) => !s.wire && chooseUni(n, e), fromUni(n))} onPointerDown={(e) => (s.wire === "universe" ? connect(s.out, [n]) : !e.target.closest("[data-port]") && chooseUni(n, e))}><Universe n={n} zoom="S" links /><button type="button" class="b-port" data-port={n} data-on={show.outputs.some((o) => o.unis.includes(n)) ? "" : undefined} aria-label={`Connect universe ${n}`} onClick={(e) => !e.detail && fromUni(n)()} onPointerDown={start(n)} /></div>}</For></div></View>
      <View name="Outputs"><div class="b-cards"><For each={show.outputs}>{(o) => <div class="b-dev b-out" {...item(s.io === "output" && s.out === o.id, () => !s.wire && showOut(o.id), fromOut(o.id))} data-out={o.id} data-over={pull()?.over === o.id ? "" : undefined} aria-pressed={s.io === "output" && s.out === o.id} onClick={() => !s.wire && showOut(o.id)}><i data-lamp={lampOfOutput(o)} /><b>{o.name}</b><small>{inNet(o) ? `${o.kind} · ${o.address || "needs an address"}` : o.address}</small><div class="b-chips"><em>{tells(o)}</em><For each={o.unis}>{(u) => <span>{u}<button type="button" aria-label={`Disconnect universe ${u}`} onClick={(e) => { e.stopPropagation(); disconnect([u], o.id); }}>×</button></span>}</For></div></div>}</For>
        <Found title="Found on the network" where="network" of={free()} none="No other device answers" add={addOutput} /></div></View>
      <svg class="b-wires" aria-hidden="true"><For each={lines()}>{(l) => <path d={path(l)} data-sel={l[4] ? "" : undefined} />}</For><Show when={pull()}><For each={pull().from}>{(f) => <path data-pull d={path([...f, ...pull().to])} />}</For></Show></svg>
    </div>
  );
}
export const Messages = () => <View name="Messages" flush><div class="b-scroll"><Log /></div></View>;
/** The controller that he selected last. With several of them, the heading has the choice. */
export const Controller = () => <View name="Controller" flush reading={chosenControl() ? <><b>{chosenControl().name}</b> {doesNow(chosenControl())}</> : show.inputs.length === 1 && controllerNow().name} tools={<Show when={show.inputs.length > 1}><select aria-label="Controller in the drawing" onChange={(e) => showInput(e.currentTarget.value)}><For each={show.inputs}>{(i) => <option value={i.id} selected={controllerNow() === i}>{i.name}</option>}</For></select></Show>}><Drawing /></View>;
/** The programs and players that can send the song on a deck. The desk has only the first one. */
const DECKS = ["VirtualDJ", "Rekordbox", "Players on the network"];
/** An input of the beat: what comes in now, and if the desk takes its tempo. */
function BeatInput() {
  const now = () => { beat(); if (s.input === "vdj") { const d = deckNow(); return d ? [["Song on deck 1", d.title], ["Song time", d.time], ["Tempo", `${d.bpm}`], ["Beat", `${d.beat} of 4`]] : [["Deck 1", "no song plays"]]; } const [, bpm] = SOURCES[s.input], b = Math.floor(performance.now() / 60000 * bpm); return [["Tempo", `${bpm}`], ["Beat", `${(b % 4) + 1} of 4`], ["Sound level", `${Math.round(40 + 50 * (1 - (performance.now() / 60000 * bpm) % 1))}`]]; };
  return (<div class="b-stack"><h3>{SOURCES[s.input][0]}</h3><table class="b-table"><thead><tr><th>Received</th><th>Now</th></tr></thead><tbody><Index each={now()}>{(x) => <tr><td>{x()[0]}</td><td class="n">{x()[1]}</td></tr>}</Index></tbody></table>
    <Show when={s.input === "vdj"}><Choice label="Deck program" options={DECKS} picked={DECKS[0]} off={(x) => x !== DECKS[0]} onPick={() => {}} /><p class="b-none">The show of the song can follow only VirtualDJ now. {deckNow() ? "PERFORM is on." : "To start it, press PERFORM in the Timeline."}</p></Show><Choice label="Use as tempo source" options={["On", "Off"]} picked={show.tempo.source === s.input ? "On" : "Off"} onPick={(v) => setTempo(v === "On" ? s.input : "Tap")} /><p>These numbers are simulated. {show.tempo.source === s.input ? "FX and cue stacks with the time unit Beats follow this input." : "Select On: FX and cue stacks with the time unit Beats then follow this input."}</p></div>);
}
export function Device() {
  const unis = () => [...s.usel].sort((a, b) => a - b), one = createMemo(() => s.io === "output" && show.outputs.find((x) => x.id === s.out)?.id);
  const lamps = (u) => show.fixtures.filter((f) => span(f, f.at).some(([a]) => uni(a) === u)).length;
  // The details keep the last output that was there, so they never read one that is gone.
  const Out = (p) => { let last; const o = () => (last = show.outputs.find((x) => x.id === p.id) ?? last), state = () => (!ready(o()) ? "Needs an address" : answers(o()) ? "Connected" : `No answer from ${o().address}`), pixels = () => show.fixtures.filter((f) => f.panel && span(f, f.at).some(([a]) => o().unis.includes(uni(a)))).reduce((n, f) => n + f.panel.cols * f.panel.rows, 0);
    const facts = () => [["State", state()], ["Universes", runs(o().unis) || "none"], ...(o().kind === "DDP" ? [["Pixels", `${pixels()}${device(o())?.leds ? ` of ${device(o()).leds} LEDs` : ""}`]] : []), ["Frames per second", rateOf(o()) ? `${rateOf(o())}, simulated` : "0, sends nothing yet"]];
    return <div class="b-stack"><h3>{o().name}</h3><Entry id="output" label="Name" value={o().name} onText={(t) => editOutput(o().id, { name: t })} />
    <Show when={inNet(o())} fallback={<p>DMX USB Pro {o().address} sends 1 universe. It shows in the list while it is connected to the computer.</p>}>
      <Entry id="address" label="IP address" value={o().address} needs="192.168.1.50" refuse={(t) => (addressOk(t) ? "" : "For example 192.168.1.50, or a host name")} onText={(t) => editOutput(o().id, { address: t })} />
      <Show when={!answers(o()) && free().length}><div class="b-choice" role="group" aria-label="Found on the network"><span>Found on the network</span><div><For each={free()}>{(x) => <button type="button" onClick={() => editOutput(o().id, { address: x.address, kind: x.kind, ...(/^LED controller/.test(o().name) ? { name: x.name } : {}) })}>{x.name}, {x.kind}, {x.address}</button>}</For></div></div></Show>
      <Choice label="Type" options={["DDP", "Art-Net"]} picked={o().kind} onPick={(kind) => editOutput(o().id, { kind })} />
      <Show when={o().kind === "Art-Net"}><Entry label="First Art-Net universe" value={o().first ?? 0} refuse={(t) => (/^\d+$/.test(t) && Number(t) < 32768 ? "" : "0 to 32767")} onText={(t) => editOutput(o().id, { first: Number(t) })} /></Show></Show>
    <table class="b-table b-facts"><tbody><For each={facts()}>{([what, now]) => <tr><td>{what}</td><td><b>{now}</b></td></tr>}</For></tbody></table>
    <Show when={ready(o()) && !answers(o())}><p class="b-answer">{o().unis.length ? `The desk sends ${o().kind}, but nothing confirms that it arrives. ` : ""}Check the address, the type and the cable.</p></Show>
    <Show when={o().unis.length}><table class="b-table"><thead><tr><th>Universe</th><th>{o().kind === "DDP" ? "Channels at the controller" : o().kind === "Art-Net" ? "Art-Net universe" : "Channels"}</th></tr></thead><tbody><For each={sends(o())}>{(r, i) => <tr><td class="n">{r.u}</td><td>{o().kind === "Art-Net" ? (o().first ?? 0) + i() : `${r.from} to ${r.from + r.n - 1}`}</td></tr>}</For></tbody></table><Show when={o().kind === "DDP" && sends(o()).some((r) => r.n < 512)}><p class="b-none">The output does not send the free channels at the end of a universe, so there is no gap between the pixels.</p></Show></Show></div>; };
  return (
    <View name="I/O details" class="b-tight">
      <Show when={one()} keyed>{(id) => <Out id={id} />}</Show>
      <Show when={s.io === "input" && inputOf(s.input)?.id} keyed>{(id) => <ControllerDetails id={id} />}</Show>
      <Show when={s.io === "input" && SOURCES[s.input]}><BeatInput /></Show>
      <Show when={s.io === "universe" && s.usel.length}><div class="b-stack"><h3>{universes(unis(), "U")}</h3><table class="b-table b-unis-list"><colgroup><col /><col /><col /></colgroup><thead><tr><th>Universe</th><th>Fixtures</th><th>Output</th></tr></thead><tbody><For each={unis()}>{(u) => <tr><td class="n">{u}</td><td class="n">{lamps(u)}</td><td><Goes u={u} /></td></tr>}</For></tbody></table><For each={unis().slice(0, 6)}>{(u) => <div><p class="b-sends"><b>Live values of universe {u}</b></p><Bars u={u} /></div>}</For></div></Show>
      <Show when={!["output", "input", "universe"].includes(s.io)}><div class="b-stack"><p class="b-none">Select an input to set it up, an output to see its state, or a universe to see its values.</p><div class="b-cards-line"><For each={[...show.inputs, ...BEATS]}>{(i) => <button type="button" class="b-small" onClick={() => showInput(i.id)}>{i.name}</button>}</For><For each={show.outputs}>{(x) => <button type="button" class="b-small" onClick={() => showOut(x.id)}>{x.name}</button>}</For></div></div></Show>
    </View>
  );
}
const o = () => s.io === "output" && show.outputs.find((x) => x.id === s.out), unis = () => (s.io === "universe" ? s.usel : o() ? o().unis : []), sent = () => s.io === "universe" && s.usel.some((u) => outputsOf(u).length);
const flash = () => show.fixtures.filter((f) => span(f, f.at).some(([a]) => unis().includes(uni(a)))).map((f) => f.id), out = () => (o() ? undefined : "Select an output"), input = () => s.io === "input" && inputOf(s.input);
export const deviceActions = {
  what: () => (s.wire === "universe" ? "Press a universe" : s.wire ? "Press an output" : o() ? o().name : s.io === "universe" && s.usel.length ? universes(s.usel, "U") : s.io === "input" ? (chosenControl() ? chosenControl().name : input()?.name ?? BEATS.find((i) => i.id === s.input)?.name) : "Inputs and outputs"),
  list: () => [
      { name: "Connect", key: "Enter", keyName: "⏎", main: s.io === "universe" && !sent(), on: s.wire || undefined, off: s.usel.length || o() ? undefined : "Select a universe or an output", run: () => set("wire", !s.wire && (o() ? "universe" : "output")) },
      { name: "Disconnect", key: "D", off: sent() || o()?.unis?.length ? undefined : "Select a connected output or universe", run: () => (o() ? disconnect([...o().unis], o().id) : disconnect([...s.usel])) },
      { name: "Map controls", key: "M", wide: 1.3, on: mapping() || undefined, off: input() ? undefined : "Select a controller", run: map },
      { name: "Find", key: "F", on: s.find.length > 0, off: s.find.length || flash().length ? undefined : "No fixtures here", run: () => set("find", s.find.length ? [] : flash()) },
      { name: "Add network output", key: "N", wide: 1.6, run: () => addOutput() },
      { name: "Rename", key: "W", wide: 0.9, off: o() || input() ? undefined : "Select an output or a controller", run: () => look("device", { naming: o() ? "output" : "input" }) },
      chosenControl() ? { name: "Remove", sub: "mapping", key: "Backspace", keyName: "⌫", wide: 1.2, last: true, colour: "danger", off: show.learn[s.control] ? undefined : "This control has no mapping", run: () => learn(chosenControl(), null) } : input() ? { name: "Remove", sub: "controller", key: "Backspace", keyName: "⌫", wide: 1.2, last: true, colour: "danger", run: () => removeInput(s.input) } : { name: "Remove output", key: "Backspace", keyName: "⌫", wide: 1.2, last: true, colour: "danger", off: out() ?? (inNet(o()) ? undefined : "You cannot remove a connected USB output"), run: () => removeOutput(s.out) }],
};
