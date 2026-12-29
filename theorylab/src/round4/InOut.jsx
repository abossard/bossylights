// The widgets for the devices: inputs, universes and outputs with lines between them, the details of 1 device, and the messages of the controller.
import { createMemo, createSignal, For, Index, onCleanup, onMount, Show } from "solid-js";
import { reconcile } from "solid-js/store";
import { Bars, beat, Choice, Entry, Field, lookOf, paint, Slide, Universe, universeCount, View } from "./parts.jsx";
import { DOES, FIXED, span, uni, universes } from "./model.js";
import { addOutput, addressOk, answers, CELLS, colourNow, connect, control, CONTROLS, deaf, disconnect, doesNow, editOutput, FOUND, holdChannel, inNet, jobOf, jobs as jobsOf, learn, look, makeFixture, message, nameChannel, noteChannel, outputsOf, plays, ready, removeOutput, replaced, s, sends, sendTo, set, setChannel, setTempo, setTry, show, SOURCES, spotOf, stackOf, stepTry, tried, tryOf } from "./store.js";

const INPUTS = [{ id: "apc", name: "APC mini mk2", kind: "MIDI controller" }, { id: "vdj", name: "VirtualDJ", kind: "Beat and song time" }, { id: "audio", name: "Audio input", kind: "Beat from audio" }];
/** The output of a universe, to set. */
const Goes = (p) => <select class="b-goes" aria-label={`Output of universe ${p.u}`} data-off={outputsOf(p.u).length ? undefined : deaf().includes(p.u) ? "warn" : ""} onPointerDown={(e) => e.stopPropagation()} onChange={(e) => sendTo(p.u, e.currentTarget.value)}><option value="" selected={!outputsOf(p.u).length}>no output</option><For each={show.outputs}>{(o) => <option value={o.id} selected={outputsOf(p.u)[0]?.id === o.id}>{o.name}</option>}</For></select>;
const controlOf = (id) => { const [kind, n] = id.split(" "); return control(kind, Number(n)); };
/** Green is only for a device that answers. */
const lampOf = (o) => (!ready(o) ? "warn" : !answers(o) ? "sent" : o.unis.length || tryOf(o.id).how !== "Off" ? "ok" : "off");

export const Inputs = () => <View name="Inputs"><div class="b-cards"><For each={INPUTS}>{(i) => <button type="button" class="b-dev" aria-pressed={s.io === "input" && s.input === i.id} onClick={() => set({ input: i.id, io: "input" })}><i data-lamp="ok" /><b>{i.name}</b><small>{i.id === "apc" && s.log[0] ? `${s.log[0].c.name}, value ${s.log[0].value}` : show.tempo.source === i.id ? `Tempo source, ${show.tempo.bpm} BPM` : i.kind}</small></button>}</For></div></View>;
/** Universes and outputs are 1 widget, because the lines go across it. */
export function Connections() {
  let box; const [lines, setLines] = createSignal([]), [pull, setPull] = createSignal(null);
  const ends = () => { if (!box) return; const b = box.getBoundingClientRect(), out = []; for (const o of show.outputs) for (const u of o.unis) { const a = box.querySelector(`[data-port="${u}"]`)?.getBoundingClientRect(), z = box.querySelector(`[data-out="${o.id}"]`)?.getBoundingClientRect(); if (a && z) out.push([a.right - b.left, a.top + a.height / 2 - b.top, z.left - b.left, z.top + 26 - b.top, s.out === o.id || s.usel.includes(u)]); } setLines(out); };
  onMount(() => { const t = setInterval(ends, 60); onCleanup(() => clearInterval(t)); });
  const path = ([a, b, c, d]) => `M${a} ${b} C${a + (c - a) * 0.5} ${b} ${a + (c - a) * 0.5} ${d} ${c} ${d}`;
  const chooseUni = (n, e) => { if (e.shiftKey && s.usel.length) { const [a, b] = [s.usel.at(-1), n].sort((x, y) => x - y); set("usel", [...new Set([...s.usel, ...Array.from({ length: b - a + 1 }, (_, i) => a + i)])]); } else if (e.metaKey || e.ctrlKey) set("usel", s.usel.includes(n) ? s.usel.filter((x) => x !== n) : [...s.usel, n]); else set("usel", [n]); set("io", "universe"); };
  // The line hangs on the mouse after a press on a point or after Connect. A drag that ends on an output, or a press on an output, puts it down.
  const start = (n) => (e) => { e.preventDefault(); e.stopPropagation(); if (!s.usel.includes(n)) set("usel", [n]); set({ io: "universe", wire: true }); follow(e); };
  const find = (m) => document.elementsFromPoint(m.clientX, m.clientY).map((x) => x.closest?.("[data-out]")).find(Boolean)?.dataset.out;
  const follow = (m) => { if (!s.wire) return pull() && setPull(null); const b = box.getBoundingClientRect(), from = s.usel.map((u) => box.querySelector(`[data-port="${u}"]`)?.getBoundingClientRect()).filter(Boolean).map((r) => [r.right - b.left, r.top + r.height / 2 - b.top]); setPull({ from, to: [m.clientX - b.left, m.clientY - b.top], over: find(m) }); };
  const up = (m) => { const id = s.wire && find(m); if (id) { connect(id); setPull(null); } };
  const down = (m) => { if (s.wire && !m.target.closest("[data-port], [data-out]")) { set("wire", false); setPull(null); } };
  onMount(() => { addEventListener("pointermove", follow); addEventListener("pointerup", up); addEventListener("pointerdown", down); onCleanup(() => { removeEventListener("pointermove", follow); removeEventListener("pointerup", up); removeEventListener("pointerdown", down); }); });
  const tells = (o) => { const gone = s.wire && replaced(o.id), t = tryOf(o.id); return gone?.length ? `Replaces ${universes(gone)}` : s.wire ? "Press to connect" : t.how !== "Off" ? `Test: ${t.how === "1 channel" ? `channel ${t.at} of ` : "channels "}${t.from} to ${t.to}` : o.unis.length ? "" : "No universe"; };
  return (
    <div class="b-io" ref={box}>
      <View name="Universes" flush><div class="b-scroll b-unis" data-zoom="S" onScroll={ends}><For each={Array.from({ length: universeCount() }, (_, i) => i + 1)}>{(n) => <div class="b-uni-row" onPointerDown={(e) => !e.target.closest("[data-port]") && chooseUni(n, e)}><Universe n={n} zoom="S" links /><button type="button" class="b-port" data-port={n} data-on={show.outputs.some((o) => o.unis.includes(n)) ? "" : undefined} aria-label={`Connect universe ${n}`} onPointerDown={start(n)} /></div>}</For></div></View>
      <View name="Outputs"><div class="b-cards"><For each={show.outputs}>{(o) => <div class="b-dev b-out" data-out={o.id} data-over={pull()?.over === o.id ? "" : undefined} aria-pressed={s.io === "output" && s.out === o.id} onClick={() => !s.wire && set({ out: o.id, io: "output" })}><i data-lamp={lampOf(o)} /><b>{o.name}</b><small>{inNet(o) ? `${o.kind} · ${o.address || "needs an address"}` : o.address}</small><div class="b-chips"><em>{tells(o)}</em><For each={o.unis}>{(u) => <span>{u}<button type="button" aria-label={`Disconnect universe ${u}`} onClick={(e) => { e.stopPropagation(); disconnect([u], o.id); }}>×</button></span>}</For></div></div>}</For>
        <For each={FOUND.filter((x) => !show.outputs.some((o) => o.address === x.address))}>{(x) => <button type="button" class="b-dev b-found" onClick={() => addOutput(x)}><i data-lamp="off" /><b>{x.name}</b><small>{x.kind} · {x.address}</small><small>Found on the network. Press to add it</small></button>}</For></div></View>
      <svg class="b-wires" aria-hidden="true"><For each={lines()}>{(l) => <path d={path(l)} data-sel={l[4] ? "" : undefined} />}</For><Show when={pull()}><For each={pull().from}>{(f) => <path data-pull d={path([...f, ...pull().to])} />}</For></Show></svg>
    </div>
  );
}
const TRY = [["Red", "#ff2018"], ["Green", "#18d838"], ["Blue", "#2050ff"], ["White", "#ffffff"]];
const Line = (p) => <tr data-sel={s.control === p.c.id ? "" : undefined} onClick={() => set("control", p.c.id)}><td>{p.c.name}</td>{p.children}</tr>;
/** The last messages of the controls, the newest first. */
const Log = () => <table class="b-table b-log"><thead><tr><th>Control</th><th>Message</th><th>Value</th><th>{s.quiet ? "Function (off)" : "Function"}</th></tr></thead><tbody><For each={s.log} fallback={<tr><td colspan="4"><em>No message yet</em></td></tr>}>{(x) => <Line c={x.c}><td>{x.c.sends}</td><td class="n">{x.c.kind === "fader" || x.value ? x.value : "127, 0"}</td><td><em data-warn={doesNow(x.c).startsWith("None") ? "" : undefined}>{doesNow(x.c)}</em></td></Line>}</For></tbody></table>;
export const Messages = () => <View name="Messages" flush><div class="b-scroll"><Log /></div></View>;
/** The controller as a picture. Here a press or a drag stands for the hand on the real one: each control sends its message. A right press only selects. */
function Controller() {
  const pad = (c) => stackOf(show.pages[s.page].cells[c.n]?.stack), mine = () => controlOf(s.control), job = () => jobOf(mine()), count = () => CONTROLS.filter((c) => s.arrived[c.id]).length, jobs = () => CONTROLS.filter((c) => show.learn[c.id]);
  const colour = () => { beat(); return TRY[Math.floor(performance.now() / 1000) % 4]; };
  // A round button has 1 lamp: green at the right, red below. It is on while its job is on.
  const lit = (c) => { if (c.kind === "shift") return; if (c.kind !== "pad") return s.leds || (jobOf(c).job === "Blackout" && s.blackout) || `Layout ${s.layout}` === jobOf(c).job ? (c.kind === "right" ? TRY[1][1] : TRY[0][1]) : undefined; return s.leds ? colour()[1] : pad(c) && paint(lookOf(pad(c))); };
  const down = (c) => (e) => { e.preventDefault(); if (e.button) return set("control", c.id); message(c, 127); addEventListener("pointerup", () => message(c, 0), { once: true }); };
  const slide = (c) => (e) => { if (e.button) return set("control", c.id); const el = e.currentTarget, b = el.getBoundingClientRect(), move = (m) => message(c, Math.round(Math.max(0, Math.min(1, 1 - (m.clientY - b.top) / b.height)) * 127)), up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); }; el.setPointerCapture(e.pointerId); move(e); el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); };
  const marks = (c) => ({ "data-now": s.control === c.id ? "" : undefined, "data-arrived": s.arrived[c.id] ? "" : undefined, "data-job": show.learn[c.id] ? "" : undefined, title: `${c.name}: ${doesNow(c)}` });
  const Key = (p) => <button type="button" aria-label={p.c.name} {...marks(p.c)} class={p.c.kind === "pad" ? "" : "b-apc-key"} data-on={s.leds || p.c.kind !== "pad" || (pad(p.c) && plays(pad(p.c).id)) ? (lit(p.c) ? "" : undefined) : undefined} data-set={lit(p.c) ? "" : undefined} style={{ "--own": lit(p.c) }} onPointerDown={down(p.c)} />;
  return (<div class="b-stack"><h3>APC mini mk2</h3><p>Press each control. A dot shows that the desk received its message. To select a control and not use it, right-click it or press its row.</p>
    <div class="b-pair"><Choice label="Functions" options={["On", "Off"]} picked={s.quiet ? "Off" : "On"} onPick={(v) => set("quiet", v === "Off")} /><Choice label="Controller LEDs" options={["Page", "Test"]} picked={s.leds ? "Test" : "Page"} onPick={(v) => set("leds", v === "Test")} /></div>
    <div class="b-apc"><For each={Array.from({ length: 8 }, (_, r) => r)}>{(r) => <><For each={Array.from({ length: 8 }, (_, i) => control("pad", r * 8 + i))}>{(c) => <Key c={c} />}</For><Key c={control("right", r)} /></>}</For>
      <For each={CONTROLS.filter((c) => ["below", "shift"].includes(c.kind))}>{(c) => <Key c={c} />}</For>
      <For each={CONTROLS.filter((c) => c.kind === "fader")}>{(c) => <span class="b-apc-fader" {...marks(c)} style={{ "--at": `${((s.pos[c.id] ?? 0) / 127) * 100}%` }} onPointerDown={slide(c)} />}</For></div>
    <p class="b-sends"><b>Received from {count()} of {CONTROLS.length} controls</b> <button type="button" class="b-small" disabled={!count()} onClick={() => set("arrived", reconcile({}))}>Clear the dots</button>{s.leds ? <> Each pad is <b>{colour()[0].toLowerCase()}</b> now. Each round button has 1 colour. Shift has no LED.</> : ""}</p>
    <Show when={s.control}><div class="b-learn"><label>Function of <b>{mine().name}</b> <select aria-label={`Function of ${mine().name}`} onChange={(e) => { const j = e.currentTarget.value; learn(mine(), j === FIXED ? { job: j, page: s.page, cell: s.cell ?? mine().n } : { job: j }); }}><For each={jobsOf(mine().kind)}>{(j) => <option selected={job().job === j}>{j}</option>}</For></select></label>
      <Show when={job().job === FIXED}><Entry label="Page and cell" value={spotOf(job())} refuse={(t) => (/^\d+\/\d+$/.test(t) && show.pages[t.split("/")[0] - 1] && t.split("/")[1] >= 1 && t.split("/")[1] <= CELLS ? "" : `For example 1/12. ${show.pages.length} ${show.pages.length > 1 ? "pages" : "page"}, ${CELLS} cells`)} onText={(t) => { const [a, b] = t.split("/").map(Number); learn(mine(), { job: FIXED, page: a - 1, cell: b - 1 }); }} /></Show></div></Show>
    <Show when={jobs().length}><table class="b-table b-log"><thead><tr><th>Your mappings</th><th>Function</th><th /></tr></thead><tbody><For each={jobs()}>{(c) => <Line c={c}><td>{doesNow(c)}</td><td><button type="button" class="b-small" aria-label={`Remove the mapping of ${c.name}`} onClick={(e) => { e.stopPropagation(); learn(c, null); }}>Remove</button></td></Line>}</For></tbody></table></Show>
    <Log /></div>);
}
/** An input of the beat: what comes in now, and if the desk takes its tempo. */
function BeatInput() {
  const now = () => { beat(); const [, bpm] = SOURCES[s.input], b = Math.floor(performance.now() / 60000 * bpm); return [["Tempo", `${bpm}`], ["Beat", `${(b % 4) + 1} of 4`], s.input === "vdj" ? ["Song time", `${Math.floor(performance.now() / 60000)}:${String(Math.floor(performance.now() / 1000) % 60).padStart(2, "0")}`] : ["Sound level", `${Math.round(40 + 50 * (1 - (performance.now() / 60000 * bpm) % 1))}`]]; };
  return (<div class="b-stack"><h3>{SOURCES[s.input][0]}</h3><table class="b-table"><thead><tr><th>Received</th><th>Now</th></tr></thead><tbody><Index each={now()}>{(x) => <tr><td>{x()[0]}</td><td class="n">{x()[1]}</td></tr>}</Index></tbody></table>
    <Choice label="Use as tempo source" options={["On", "Off"]} picked={show.tempo.source === s.input ? "On" : "Off"} onPick={(v) => setTempo(v === "On" ? s.input : "Tap")} /><p>These numbers are simulated. {show.tempo.source === s.input ? "FX and cue stacks with the time unit Beats follow this input." : "Select On: FX and cue stacks with the time unit Beats then follow this input."}</p></div>);
}
/** A test of an output with no fixture and no universe: what do its channels do? The values are those of DMX, 0 to 255. */
function Try(p) {
  const x = () => tryOf(p.of.id), most = () => (inNet(p.of) ? 32768 : 512), list = () => Array.from({ length: Math.min(64, x().to - x().from + 1) }, (_, i) => x().from + i), value = (ch) => Math.round(tried(p.of.id, ch) ?? 0);
  const read = (t) => { const m = t.match(/^(\d+)(?:\s*(?:to|-)\s*(\d+))?$/); return m && [Number(m[1]), Number(m[2] ?? m[1])]; };
  return (<section class="b-try"><h4>Test channels (no fixture needed)</h4>
    <Entry label="Channels" value={`${x().from} to ${x().to}`} refuse={(t) => { const m = read(t); return m && m[0] >= 1 && m[1] >= m[0] && m[1] <= most() ? "" : `For example 1 to 16, up to ${most()}`; }} onText={(t) => { const [from, to] = read(t); setTry(p.of.id, { from, to }); }} />
    <Choice bare label="Test" options={["Off", "1 channel", "By hand", "All at full", "Colours"]} picked={x().how} says={(o) => (o === "1 channel" ? `Channel ${x().at}` : o)} onPick={(how) => (how === "1 channel" ? stepTry(p.of.id, 0) : setTry(p.of.id, { how }))} />
    <Show when={x().how === "Colours"}><div class="b-pair"><Choice label="Channels per pixel" options={[3, 4]} picked={x().size} onPick={(size) => setTry(p.of.id, { size })} /><Slide label="Level" value={x().dim} onChange={(dim) => setTry(p.of.id, { dim })} /></div></Show>
    <Show when={x().how !== "Off"}><p class="b-none b-try-says">{s.blackout ? "Blackout is on, so each channel is at 0." : "The Grand Master does not change a test. Blackout sets each channel to 0."}{x().how === "1 channel" ? " Press a channel number to keep that channel on while you test the others, for example the dimmer." : x().how === "Colours" ? <> Now channel <b>{(beat(), colourNow(x()) + 1)}</b> of each pixel is on. With the order RGB, 1 is red, 2 is green, 3 is blue{x().size === 4 ? " and 4 is white" : ""}.</> : ""}</p>
      <Entry label={`Value ranges of channel ${x().at}`} value={p.of.notes?.[x().at] ?? ""} needs="0 to 9 open, 20 red" onText={(t) => noteChannel(p.of.id, x().at, t)} />
      <div class="b-tries"><For each={list()}>{(ch) => <div data-ch={ch} data-now={x().how === "1 channel" && x().at === ch ? "" : undefined}><button type="button" aria-label={`Hold channel ${ch}`} aria-pressed={x().how === "1 channel" && x().hold.includes(ch)} disabled={x().how !== "1 channel"} onClick={() => holdChannel(p.of.id, ch)}>{ch}</button>
        <input type="range" min="0" max="255" aria-label={`Channel ${ch}`} value={value(ch)} onInput={(e) => setChannel(p.of.id, ch, Number(e.currentTarget.value))} /><Field label={`Value of channel ${ch}`} value={value(ch)} refuse={(t) => (/^\d+$/.test(t) && Number(t) <= 255 ? "" : "0 to 255")} onText={(t) => setChannel(p.of.id, ch, Number(t))} />
        <select aria-label={`Function of channel ${ch}`} onChange={(e) => nameChannel(p.of.id, ch, e.currentTarget.value)}><option value="">Function?</option><For each={DOES}>{([l, name]) => <option value={l} selected={p.of.names?.[ch] === l}>{name}</option>}</For></select></div>}</For></div>
      <p class="b-none">Create fixture adds a fixture with these channels to Patch.</p></Show></section>);
}
export function Device() {
  const unis = () => [...s.usel].sort((a, b) => a - b), one = createMemo(() => s.io === "output" && show.outputs.find((x) => x.id === s.out)?.id);
  const lamps = (u) => show.fixtures.filter((f) => span(f, f.at).some(([a]) => uni(a) === u)).length;
  // The details keep the last output that was there, so they never read one that is gone.
  const Out = (p) => { let last; const o = () => (last = show.outputs.find((x) => x.id === p.id) ?? last), out = () => o().unis.length || tryOf(o().id).how !== "Off", row = () => sends(o()).find((r) => tryOf(p.id).from >= r.from && tryOf(p.id).from < r.from + r.n), part = () => Math.floor((tryOf(p.id).from - 1) / 512) * 512 + 1;
    return <div class="b-stack"><h3>{o().name}</h3><Entry id="output" label="Name" value={o().name} onText={(t) => editOutput(o().id, { name: t })} />
    <Show when={inNet(o())} fallback={<p>DMX USB Pro {o().address} sends 1 universe. It shows in the list while it is connected to the computer.</p>}>
      <Entry id="address" label="IP address" value={o().address} needs="192.168.1.50" refuse={(t) => (addressOk(t) ? "" : "For example 192.168.1.50, or a host name")} onText={(t) => editOutput(o().id, { address: t })} />
      <div class="b-choice" role="group" aria-label="Found on the network"><span>Found on the network</span><div><For each={FOUND}>{(x) => <button type="button" aria-pressed={o().address === x.address && o().kind === x.kind} onClick={() => editOutput(o().id, { address: x.address, kind: x.kind, ...(/^LED controller/.test(o().name) ? { name: x.name } : {}) })}>{x.name}, {x.kind}, {x.address}</button>}</For></div></div>
      <Choice label="Type" options={["DDP", "Art-Net"]} picked={o().kind} onPick={(kind) => editOutput(o().id, { kind })} />
      <Show when={o().kind === "Art-Net"}><Entry label="First Art-Net universe" value={o().first ?? 0} refuse={(t) => (/^\d+$/.test(t) && Number(t) < 32768 ? "" : "0 to 32767")} onText={(t) => editOutput(o().id, { first: Number(t) })} /></Show></Show>
    <div><p class="b-sends"><b>{!ready(o()) ? "It sends nothing until it has an address" : out() ? "Sends 60 frames per second" : "It sends nothing yet"}</b></p>{ready(o()) ? <p class="b-answer"><b data-lamp={answers(o()) ? "ok" : "sent"}>{answers(o()) ? "Connected" : `No answer from ${o().address}`}</b>{answers(o()) ? "" : `${out() ? ` The desk sends ${o().kind}, but nothing confirms that it arrives.` : ""} Check the address, the type and the cable.`}</p> : ""}
      <Bars u={row()?.u} out={p.id} first={row()?.from ?? part()} /></div>
    <Try of={o()} />
    <Show when={o().unis.length}><table class="b-table"><thead><tr><th>Universe</th><th>{o().kind === "DDP" ? "Channels at the controller" : o().kind === "Art-Net" ? "Art-Net universe" : "Channels"}</th></tr></thead><tbody><For each={sends(o())}>{(r, i) => <tr><td class="n">{r.u}</td><td>{o().kind === "Art-Net" ? (o().first ?? 0) + i() : `${r.from} to ${r.from + r.n - 1}`}</td></tr>}</For></tbody></table><Show when={o().kind === "DDP" && sends(o()).some((r) => r.n < 512)}><p class="b-none">The output does not send the free channels at the end of a universe, so there is no gap between the pixels.</p></Show></Show></div>; };
  return (
    <View name="I/O details" class="b-tight">
      <Show when={one()} keyed>{(id) => <Out id={id} />}</Show>
      <Show when={s.io === "input" && s.input === "apc"}><Controller /></Show>
      <Show when={s.io === "input" && s.input !== "apc"}><BeatInput /></Show>
      <Show when={s.io === "universe" && s.usel.length}><div class="b-stack"><h3>{universes(unis(), "U")}</h3><table class="b-table"><thead><tr><th>Universe</th><th>Fixtures</th><th>Output</th></tr></thead><tbody><For each={unis()}>{(u) => <tr><td class="n">{u}</td><td class="n">{lamps(u)}</td><td><Goes u={u} /></td></tr>}</For></tbody></table><For each={unis().slice(0, 6)}>{(u) => <div><p class="b-sends"><b>Live values of universe {u}</b></p><Bars u={u} /></div>}</For></div></Show>
      <Show when={!["output", "input", "universe"].includes(s.io)}><div class="b-stack"><p class="b-none">Select an input to see its messages, an output to test its channels, or a universe to see its values.</p><div class="b-cards-line"><For each={INPUTS}>{(i) => <button type="button" class="b-small" onClick={() => set({ input: i.id, io: "input" })}>{i.name}</button>}</For><For each={show.outputs}>{(x) => <button type="button" class="b-small" onClick={() => set({ out: x.id, io: "output" })}>{x.name}</button>}</For></div></div></Show>
    </View>
  );
}
const o = () => s.io === "output" && show.outputs.find((x) => x.id === s.out), unis = () => (s.io === "universe" ? s.usel : o() ? o().unis : []), sent = () => s.io === "universe" && s.usel.some((u) => outputsOf(u).length);
const flash = () => show.fixtures.filter((f) => span(f, f.at).some(([a]) => unis().includes(uni(a)))).map((f) => f.id), next = (by) => () => stepTry(o().id, by), out = () => (o() ? undefined : "Select an output");
export const deviceActions = {
  what: () => (s.wire ? "Press an output" : o() ? o().name : s.io === "universe" && s.usel.length ? universes(s.usel, "U") : s.io === "input" ? INPUTS.find((i) => i.id === s.input).name : "Inputs and outputs"),
  list: () => [
      { name: "Connect", key: "Enter", keyName: "⏎", main: s.io === "universe" && !sent(), on: s.wire || undefined, off: s.usel.length ? undefined : "Select a universe", run: () => set({ wire: !s.wire, io: "universe" }) },
      { name: "Disconnect", key: "D", off: sent() || o()?.unis?.length ? undefined : "Select a connected output or universe", run: () => (o() ? disconnect([...o().unis], o().id) : disconnect([...s.usel])) },
      { name: "Find", key: "F", on: s.find.length > 0, off: s.find.length || flash().length ? undefined : "No fixtures here", run: () => set("find", s.find.length ? [] : flash()) },
      { name: "Add network output", key: "N", wide: 1.6, run: () => addOutput() },
      { name: "Rename", key: "W", wide: 0.9, off: out(), run: () => look("device", { naming: "output" }) },
      { name: "Previous channel", key: "ArrowLeft", keyName: "←", wide: 1.35, off: out(), run: next(-1) }, { name: "Next channel", key: "ArrowRight", keyName: "→", wide: 1.3, off: out(), run: next(1) },
      { name: "Create fixture", key: "A", wide: 1.2, off: out() ?? (tryOf(o().id).how === "Off" ? "Test its channels first" : undefined), run: () => makeFixture(o().id) },
      { name: "Remove output", key: "Backspace", keyName: "⌫", wide: 1.2, last: true, colour: "danger", off: out() ?? (inNet(o()) ? undefined : "You cannot remove a connected USB output"), run: () => removeOutput(s.out) }],
};
