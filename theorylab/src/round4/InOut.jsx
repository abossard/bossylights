// I/O: inputs, universes and outputs beside each other. Lines go from the universes to the outputs.
import { createMemo, createSignal, For, Index, onCleanup, onMount, Show } from "solid-js";
import { Fader } from "../../../ui/src/kit/index.ts";
import { Actions, Bars, beat, Choice, Entry, Goes, Panes, Universe, universeCount, View } from "./parts.jsx";
import { css, hsv, LETTERS, runs, span, uni } from "./model.js";
import { lookOf, paint } from "./page.jsx";
import { addOutput, addressOk, CELLS, clock, connect, control, disconnect, doesNow, editOutput, jobOf, JOBS, learn, makeFixture, message, outputsOf, plays, removeOutput, replaced, s, set, setTempo, setTry, show, SOURCES, spotOf, stackOf, tried, tryOf } from "./store.js";

const INPUTS = [{ id: "apc", name: "APC mini mk2", kind: "MIDI controller" }, { id: "vdj", name: "VirtualDJ", kind: "Beat and song time" }, { id: "audio", name: "Audio input", kind: "Beat from the sound" }];
const controlOf = (id) => { const [kind, n] = id.split(" "); return control(kind, Number(n)); };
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
  const tells = (o) => { const gone = s.wire && replaced(o.id); return gone?.length ? `Takes the place of universe ${runs(gone)}` : s.wire ? "Press here" : tryOf(o.id).how !== "Off" ? `Try of channel ${runs([...new Set([tryOf(o.id).from, tryOf(o.id).to])]).replace(", ", " to ")}` : o.unis.length ? "" : "No universe"; };
  return (
    <div class="b-io" ref={box}>
      <View name="Inputs"><div class="b-cards"><For each={INPUTS}>{(i) => <button type="button" class="b-dev" aria-pressed={s.focus === "input" && s.input === i.id} onClick={() => set({ input: i.id, focus: "input" })}><i data-lamp="ok" /><b>{i.name}</b><small>{i.id === "apc" && s.log[0] ? `${s.log[0].c.name}, value ${s.log[0].value}` : show.tempo.source === i.id ? `Gives the tempo: ${show.tempo.bpm}` : i.kind}</small></button>}</For></div></View>
      <View name="Universes" flush><div class="b-scroll b-unis" data-zoom="S" onScroll={ends}><For each={Array.from({ length: universeCount() }, (_, i) => i + 1)}>{(n) => <div class="b-uni-row" onPointerDown={(e) => !e.target.closest("[data-port]") && chooseUni(n, e)}><Universe n={n} zoom="S" links /><button type="button" class="b-port" data-port={n} data-on={show.outputs.some((o) => o.unis.includes(n)) ? "" : undefined} aria-label={`Connect universe ${n}`} onPointerDown={start(n)} /></div>}</For></div></View>
      <View name="Outputs"><div class="b-cards"><For each={show.outputs}>{(o) => <div class="b-dev b-out" data-out={o.id} data-over={pull()?.over === o.id ? "" : undefined} aria-pressed={s.focus === "output" && s.out === o.id} onClick={() => !s.wire && set({ out: o.id, focus: "output" })}><i data-lamp={!ready(o) ? "warn" : o.unis.length || tryOf(o.id).how !== "Off" ? "ok" : "off"} /><b>{o.name}</b><small>{o.kind === "DDP" ? `DDP · ${o.address || "needs its address"}` : o.address}</small><div class="b-chips"><em>{tells(o)}</em><For each={o.unis}>{(u) => <span>{u}<button type="button" aria-label={`Disconnect universe ${u}`} onClick={(e) => { e.stopPropagation(); disconnect([u], o.id); }}>×</button></span>}</For></div></div>}</For></div></View>
      <svg class="b-wires" aria-hidden="true"><For each={lines()}>{(l) => <path d={path(l)} data-sel={l[4] ? "" : undefined} />}</For><Show when={pull()}><For each={pull().from}>{(f) => <path data-pull d={path([...f, ...pull().to])} />}</For></Show></svg>
    </div>
  );
}
/** The controller as a picture. Here a press or a drag stands for the hand on the real one: each control sends its message. */
function Controller() {
  const pad = (n) => stackOf(show.pages[s.page].cells[n]?.stack), mine = () => controlOf(s.control), job = () => jobOf(mine());
  const look = (n) => { if (s.leds) { beat(); return hsv(((n % 8) + Math.floor(clock.beats * 2)) % 8 / 8, 1); } };
  const down = (c) => (e) => { e.preventDefault(); message(c, 127); addEventListener("pointerup", () => message(c, 0), { once: true }); };
  const slide = (c) => (e) => { const el = e.currentTarget, b = el.getBoundingClientRect(), move = (m) => message(c, Math.round(Math.max(0, Math.min(1, 1 - (m.clientY - b.top) / b.height)) * 127)), up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); }; el.setPointerCapture(e.pointerId); move(e); el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); };
  const Key = (p) => <button type="button" title={`${p.c.name}: ${doesNow(p.c)}`} data-now={s.control === p.c.id ? "" : undefined} class={p.class} data-on={p.on || undefined} data-set={p.set || undefined} style={{ "--own": p.own }} onPointerDown={down(p.c)} />;
  return (<div class="b-stack"><h3>APC mini mk2</h3><p>Press a pad or move a fader. The desk shows each message and what it does.</p>
    <div class="b-apc"><For each={Array.from({ length: CELLS }, (_, i) => i)}>{(n) => <><Key c={control("pad", n)} on={s.leds || (pad(n) && plays(pad(n).id)) ? "" : undefined} set={s.leds || pad(n) ? "" : undefined} own={look(n) ? css(look(n)) : pad(n) ? paint(lookOf(pad(n))) : undefined} /><Show when={n % 8 === 7}><Key class="b-apc-key" c={control("button", (n - 7) / 8)} /></Show></>}</For>
      <For each={Array.from({ length: 9 }, (_, i) => control("fader", i))}>{(c) => <span class="b-apc-fader" data-now={s.control === c.id ? "" : undefined} style={{ "--at": `${((s.log.find((x) => x.c.id === c.id)?.value ?? 0) / 127) * 100}%` }} title={`${c.name}: ${doesNow(c)}`} onPointerDown={slide(c)} />}</For></div>
    <Show when={s.control}><div class="b-learn"><label><b>{mine().name}</b> does <select aria-label={`What ${mine().name} does`} onChange={(e) => { const j = e.currentTarget.value; learn(mine(), j === "1 button" ? { job: j, page: s.page, cell: s.cell ?? mine().n } : { job: j }); }}><For each={JOBS[mine().kind]}>{(j) => <option selected={job().job === j}>{j}</option>}</For></select></label>
      <Show when={job().job === "1 button"}><Entry label="Page and place of the button" value={spotOf(job())} refuse={(t) => (/^\d+\/\d+$/.test(t) && show.pages[t.split("/")[0] - 1] && t.split("/")[1] >= 1 && t.split("/")[1] <= CELLS ? "" : `As 1/12. ${show.pages.length} ${show.pages.length > 1 ? "pages" : "page"}, ${CELLS} places`)} onText={(t) => { const [a, b] = t.split("/").map(Number); learn(mine(), { job: "1 button", page: a - 1, cell: b - 1 }); }} /></Show></div></Show>
    <table class="b-table b-log"><thead><tr><th>Control</th><th>Message</th><th>Value</th><th>Does</th></tr></thead><tbody><For each={s.log} fallback={<tr><td colspan="4"><em>No message yet</em></td></tr>}>{(x) => <tr><td>{x.c.name}</td><td>{x.c.sends}</td><td class="n">{x.c.kind === "fader" || x.value ? x.value : "127, 0"}</td><td><em data-warn={x.does.startsWith("Nothing") ? "" : undefined}>{x.does}</em></td></tr>}</For></tbody></table>
    <Choice label="Lights of the controller" options={["The page", "Try all"]} picked={s.leds ? "Try all" : "The page"} onPick={(v) => set("leds", v === "Try all")} /></div>);
}
/** An input of the beat: what comes in now, and if the desk takes its tempo. */
function BeatInput() {
  const now = () => { beat(); const [, bpm] = SOURCES[s.input], b = Math.floor(performance.now() / 60000 * bpm); return [["Tempo", `${bpm}`], ["Beat", `${(b % 4) + 1} of 4`], s.input === "vdj" ? ["Song time", `${Math.floor(performance.now() / 60000)}:${String(Math.floor(performance.now() / 1000) % 60).padStart(2, "0")}`] : ["Loudness", `${Math.round(40 + 50 * (1 - (performance.now() / 60000 * bpm) % 1))}`]]; };
  return (<div class="b-stack"><h3>{SOURCES[s.input][0]}</h3><table class="b-table"><thead><tr><th>Comes in</th><th>Now</th></tr></thead><tbody><Index each={now()}>{(x) => <tr><td>{x()[0]}</td><td class="n">{x()[1]}</td></tr>}</Index></tbody></table>
    <Choice label="Tempo from this input" options={["On", "Off"]} picked={show.tempo.source === s.input ? "On" : "Off"} onPick={(v) => setTempo(v === "On" ? s.input : "Tap")} /><p>The mockup makes these numbers. {show.tempo.source === s.input ? "FX and cue stacks in beats follow this input." : "On gives this tempo to FX and to cue stacks in beats."}</p></div>);
}
/** Try an output with no fixture and no universe: what do its channels do? */
function Try(p) {
  const x = () => tryOf(p.of.id), most = () => (p.of.kind === "DDP" ? 32768 : 512), list = () => Array.from({ length: Math.min(24, x().to - x().from + 1) }, (_, i) => x().from + i);
  const read = (t) => { const m = t.match(/^(\d+)(?:\s*(?:to|-)\s*(\d+))?$/); return m && [Number(m[1]), Number(m[2] ?? m[1])]; };
  return (<section class="b-try"><h4>Try channels, also with no fixture</h4>
    <Entry label="Channels" value={`${x().from} to ${x().to}`} refuse={(t) => { const m = read(t); return m && m[0] >= 1 && m[1] >= m[0] && m[1] <= most() ? "" : `As 1 to 16, up to ${most()}`; }} onText={(t) => { const [from, to] = read(t); setTry(p.of.id, { from, to }); }} />
    <Choice bare label="Try" options={["Off", "All at full", "1 channel", "By hand"]} picked={x().how} says={(o) => (o === "1 channel" ? `Channel ${x().at}` : o)} onPick={(how) => setTry(p.of.id, { how })} />
    <Show when={x().how !== "Off"}><div class="b-tries"><For each={list()}>{(ch) => <div data-now={x().how === "1 channel" && x().at === ch ? "" : undefined}><Fader label={`${ch}`} most={100} value={tried(p.of.id, ch) ?? 0} says={`${Math.round(tried(p.of.id, ch) ?? 0)}`} onChange={(v) => setTry(p.of.id, { how: "By hand", at: ch, levels: { ...(x().how === "By hand" ? x().levels : {}), [ch]: Math.round(v) } })} />
      <select aria-label={`What channel ${ch} does`} onChange={(e) => setTry(p.of.id, { names: { ...x().names, [ch]: e.currentTarget.value || undefined } })}><option value="">?</option><For each={Object.entries(LETTERS)}>{([l, [name]]) => <option value={l} selected={x().names[ch] === l}>{name}</option>}</For></select></div>}</For></div>
      <p class="b-none">Say below each channel what the fixture did. Then Make a fixture puts it in Patch at these channels.</p></Show></section>);
}
function Details() {
  const o = () => show.outputs.find((x) => x.id === s.out), unis = () => [...s.usel].sort((a, b) => a - b), one = createMemo(() => s.focus === "output" && o()?.id);
  const lamps = (u) => show.fixtures.filter((f) => span(f, f.at).some(([a]) => uni(a) === u)).length;
  const Out = () => <div class="b-stack"><h3>{o().name}</h3><Entry label="Name" value={o().name} onText={(t) => editOutput(o().id, { name: t })} />
    <Show when={o().kind === "DDP"} fallback={<p>DMX USB Pro {o().address}. It sends 1 universe.</p>}><Entry label="Address on the network" value={o().address} needs="Type an address" refuse={(t) => (addressOk(t) ? "" : "4 numbers from 0 to 255, or a name")} onText={(t) => editOutput(o().id, { address: t })} /></Show>
    <div><p class="b-sends"><b>{!ready(o()) ? "Nothing goes out before it has its address" : o().unis.length || tryOf(o().id).how !== "Off" ? "60 times each second" : "Nothing goes out yet"}</b>{ready(o()) ? (o().kind === "DDP" ? " A network controller gives no answer." : " The adapter answers.") : ""}</p>
      <Bars u={o().unis[Math.floor((tryOf(o().id).from - 1) / 512)]} out={o().id} first={Math.floor((tryOf(o().id).from - 1) / 512) * 512 + 1} /></div>
    <Try of={o()} />
    <Show when={o().unis.length}><table class="b-table"><thead><tr><th>Universe</th><th>{o().kind === "DDP" ? "Channels at the controller" : "Channels"}</th></tr></thead><tbody><For each={o().unis}>{(u, i) => <tr><td class="n">{u}</td><td>{i() * 512 + 1} to {(i() + 1) * 512}</td></tr>}</For></tbody></table></Show></div>;
  return (
    <View name="Details">
      <Show when={one()} keyed>{() => <Out />}</Show>
      <Show when={s.focus === "input" && s.input === "apc"}><Controller /></Show>
      <Show when={s.focus === "input" && s.input !== "apc"}><BeatInput /></Show>
      <Show when={s.focus === "universe" && s.usel.length}><div class="b-stack"><h3>Universe {runs(unis())}</h3><table class="b-table"><thead><tr><th>Universe</th><th>Fixtures</th><th>Goes to</th></tr></thead><tbody><For each={unis()}>{(u) => <tr><td class="n">{u}</td><td class="n">{lamps(u)}</td><td><Goes u={u} /></td></tr>}</For></tbody></table><For each={unis().slice(0, 6)}>{(u) => <div><p class="b-sends"><b>Universe {u} now</b></p><Bars u={u} /></div>}</For></div></Show>
      <Show when={!["output", "input", "universe"].includes(s.focus)}><p class="b-none">Select an input to see its messages, an output to try its channels, or a universe.</p></Show>
    </View>
  );
}
export function InOut() {
  const o = () => s.focus === "output" && show.outputs.find((x) => x.id === s.out), unis = () => (s.focus === "universe" ? s.usel : o() ? o().unis : []), sent = () => s.focus === "universe" && s.usel.some((u) => outputsOf(u).length);
  const flash = () => show.fixtures.filter((f) => span(f, f.at).some(([a]) => unis().includes(uni(a)))).map((f) => f.id), next = (by) => () => setTry(o().id, { how: "1 channel", at: tryOf(o().id).how === "1 channel" ? tryOf(o().id).at + by : tryOf(o().id).from }), out = () => (o() ? undefined : "Select an output");
  return (<>
    <Panes name="io" items={[{ id: "work", view: () => <Graph /> }, { id: "details", size: innerWidth < 1400 ? 360 : 420, least: 300, view: () => <Details /> }]} />
    <Actions what={() => (s.wire ? "Press an output" : o() ? o().name : s.focus === "universe" && s.usel.length ? `Universe ${runs(s.usel)}` : s.focus === "input" ? INPUTS.find((i) => i.id === s.input).name : "Inputs and outputs")} list={() => [
      { name: "Connect", key: "Enter", keyName: "⏎", main: s.focus === "universe" && !sent(), on: s.wire || undefined, off: s.usel.length ? undefined : "Select a universe", run: () => set({ wire: !s.wire, focus: "universe" }) },
      { name: "Disconnect", key: "D", off: sent() ? undefined : "Select a universe with an output", run: () => disconnect([...s.usel]) },
      { name: "Find", key: "F", on: s.find.length > 0, off: s.find.length || flash().length ? undefined : "No fixture here", run: () => set("find", s.find.length ? [] : flash()) },
      { name: "Add network output", key: "N", wide: 1.6, run: addOutput },
      { name: "Channel before", key: "ArrowLeft", keyName: "←", wide: 1.1, off: out(), run: next(-1) }, { name: "Channel after", key: "ArrowRight", keyName: "→", wide: 1.1, off: out(), run: next(1) },
      { name: "Make a fixture", key: "A", wide: 1.2, off: out() ?? (tryOf(o().id).how === "Off" ? "Try its channels first" : undefined), run: () => makeFixture(o().id) },
      { name: "Remove output", key: "Backspace", keyName: "⌫", wide: 1.2, last: true, colour: "danger", off: out(), run: () => removeOutput(s.out) }]} />
  </>);
}
