// The widgets for the devices: inputs, universes and outputs with lines between them, the details of 1 device, and the messages of the controller.
import { createMemo, createSignal, For, Index, onCleanup, onMount, Show } from "solid-js";
import "./devices.css";
import { reconcile } from "solid-js/store";
import { Bars, beat, Choice, Entry, item, lampOfOutput, lookOf, paint, Pick, Universe, universeCount, View } from "./parts.jsx";
import { frame } from "./keys.js";
import { Picture } from "./Picture.jsx";
import { heldOver, lame, stackFor, target } from "./things.js";
import { deckNow } from "./song-store.js";
import { FIXED, runs, span, uni, universes } from "./model.js";
import { addOutput, addressOk, answers, cellOfPad, change, connect, control, CONTROLS, deaf, device, disconnect, doesNow, editOutput, free, GROUP, groups, inNet, jobOf, jobs as jobsOf, learn, look, message, nameOnControl, NOTHING, onScreen, openTogether, outputsOf, plays, rateOf, ready, removeOutput, replaced, s, search, sends, readCell, sendTo, set, setTempo, show, showIo, SOURCES, cellText, STACK, stackNow, stackOf } from "./store.js";

const INPUTS = [{ id: "apc", name: "APC mini mk2", kind: "MIDI controller" }, { id: "vdj", name: "VirtualDJ", kind: "Beat and song time" }, { id: "audio", name: "Audio input", kind: "Beat from audio" }];
const showInput = (input) => set({ ...showIo("input", input), say: "" }), showOut = (id) => id !== s.out && set({ ...showIo("output", id), say: "" });
/** Connects the selected universes to this output, which is then the selected one. The line says what the output cannot send. */
const link = (id) => { connect(id); set(showIo("output", id)); };
/** The output of a universe, to set. */
const Goes = (p) => <select class="b-goes" aria-label={`Output of universe ${p.u}`} data-off={outputsOf(p.u).length ? undefined : deaf().includes(p.u) ? "warn" : ""} onPointerDown={(e) => e.stopPropagation()} onChange={(e) => sendTo(p.u, e.currentTarget.value)}><option value="" selected={!outputsOf(p.u).length}>no output</option><For each={show.outputs}>{(o) => <option value={o.id} selected={outputsOf(p.u)[0]?.id === o.id}>{o.name}</option>}</For></select>;
const controlOf = (id) => { const [kind, n] = id.split(" "); return control(kind, Number(n)); };

export const Inputs = () => <View name="Inputs"><div class="b-cards"><For each={INPUTS}>{(i) => <button type="button" class="b-dev" aria-pressed={s.io === "input" && s.input === i.id} onClick={() => showInput(i.id)}><i data-lamp="ok" /><b>{i.name}</b><small>{i.id === "apc" && s.log[0] ? `${s.log[0].c.name}, value ${s.log[0].value}` : show.tempo.source === i.id ? `Tempo source, ${show.tempo.bpm} BPM` : i.kind}</small></button>}</For></div></View>;
const about = (x) => [x.kind, x.address, x.leds && `${x.leds} LEDs`].filter(Boolean).join(" · ");
/** The devices on the network that no output uses. He adds 1 of them, or several at once. */
function Found() {
  const [marked, mark] = createSignal([]), list = createMemo(free), mine = () => list().filter((x) => marked().includes(x.address)), add = (all) => { mark([]); addOutput(all); };
  return (<section class="b-net" aria-label="Found on the network"><header><h4>Found on the network</h4><Show when={mine().length}><button type="button" class="b-small" onClick={() => add(mine())}>Add {mine().length} selected</button></Show><button type="button" class="b-small" disabled={s.searching} onClick={search}>{s.searching ? "Searching" : "Search again"}</button></header>
    <For each={list()} fallback={<p class="b-none">{s.searching ? "Searching for devices" : "No other device answers"}</p>}>{(x) => <div class="b-net-row"><label><input type="checkbox" checked={marked().includes(x.address)} aria-label={`Select ${x.name}, ${x.address}`} onChange={() => mark((l) => (l.includes(x.address) ? l.filter((a) => a !== x.address) : [...l, x.address]))} /><span><b>{x.name}</b><small>{about(x)}</small></span></label><button type="button" class="b-small" aria-label={`Add ${x.name}, ${x.address}`} onClick={() => add([x])}>Add</button></div>}</For></section>);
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
        <Found /></div></View>
      <svg class="b-wires" aria-hidden="true"><For each={lines()}>{(l) => <path d={path(l)} data-sel={l[4] ? "" : undefined} />}</For><Show when={pull()}><For each={pull().from}>{(f) => <path data-pull d={path([...f, ...pull().to])} />}</For></Show></svg>
    </div>
  );
}
const TRY = [["Red", "#ff2018"], ["Green", "#18d838"], ["Blue", "#2050ff"], ["White", "#ffffff"]];
const Line = (p) => <tr data-sel={s.control === p.c.id ? "" : undefined} onClick={() => set("control", p.c.id)}><td>{p.c.name}</td>{p.children}</tr>;
/** The last messages of the controls, the newest first. */
const Log = () => <table class="b-table b-log"><thead><tr><th>Control</th><th>Message</th><th>Value</th><th>{s.quiet ? "Function (off)" : "Function"}</th></tr></thead><tbody><For each={s.log} fallback={<tr><td colspan="4"><em>No message yet</em></td></tr>}>{(x) => <Line c={x.c}><td>{x.c.sends}</td><td class="n">{x.c.kind === "fader" || x.value ? x.value : "127, 0"}</td><td><em data-warn={doesNow(x.c).startsWith(NOTHING) ? "" : undefined}>{doesNow(x.c)}</em></td></Line>}</For></tbody></table>;
export const Messages = () => <View name="Messages" flush><div class="b-scroll"><Log /></div></View>;
/** The drawing of the controller and the Library beside each other: he drags from one to the other. */
const MAP = ["things", "controller"], mapping = () => MAP.every(onScreen), map = () => { const open = mapping(); openTogether(MAP); showInput(APC); if (!open) set("say", "Drag a thing from the Library to a pad, a button or a fader"); };
const APC = "apc", chosenControl = () => s.io === "input" && s.input === APC && s.control && controlOf(s.control);
/** The function that a thing of the Library gives to a control: a part of the show, or { why }. */
function jobFor(thing, c) {
  const { kind, id, name } = thing, slides = c.kind === "fader", all = jobsOf(c.kind); if (kind === "group") return { job: GROUP, of: id }; if (kind === "function") return all.includes(id) ? { job: id } : { why: `${name} goes on a ${slides ? "pad or a button" : "fader"}` };
  return lame(thing) ? { why: lame(thing) } : { job: STACK };
}
/** The controller as it is on the table, with what each control does. A press or a drag stands for the hand on the real one: each control sends its message. A right press only selects. A thing from the Library gives a control its function. */
function Drawing() {
  let box; const pad = (c) => stackOf(cellOfPad(c)?.stack), here = () => showInput(APC);
  const colour = () => { beat(); return TRY[Math.floor(performance.now() / 1000) % 4]; };
  // A round button has 1 lamp: green at the right, red below. It is on while its job is on.
  const lit = (c) => { if (c.kind === "shift") return; if (s.leds) return c.kind === "pad" ? colour()[1] : c.kind === "right" ? TRY[1][1] : TRY[0][1]; if (c.kind === "pad") return pad(c) && paint(lookOf(pad(c))); return (jobOf(c).job === "Blackout" && s.blackout) || `Layout ${s.layout}` === jobOf(c).job || (pad(c) && plays(pad(c).id)) ? (c.kind === "right" ? TRY[1][1] : TRY[0][1]) : undefined; };
  const down = (c) => (e) => { e.preventDefault(); here(); if (e.button) return set("control", c.id); message(c, 127); addEventListener("pointerup", () => message(c, 0), { once: true }); };
  const slide = (c) => (e) => { here(); if (e.button) return set("control", c.id); const el = e.currentTarget, b = el.getBoundingClientRect(), move = (m) => message(c, Math.round(Math.max(0, Math.min(1, 1 - (m.clientY - b.top) / b.height)) * 127)), up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); }; el.setPointerCapture(e.pointerId); move(e); el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); };
  const over = (c) => (heldOver("controller")?.spot === c.id ? (heldOver("controller").plan.why ? "bad" : "") : undefined), marks = (c) => ({ "data-control": c.id, "data-now": s.control === c.id ? "" : undefined, "data-arrived": s.arrived[c.id] ? "" : undefined, "data-job": show.learn[c.id] ? "" : undefined, "data-over": over(c), title: `${c.name}: ${doesNow(c)}` });
  const Key = (p) => <button type="button" aria-label={p.c.name} {...item(s.control === p.c.id, () => { here(); set("control", p.c.id); }, () => { message(p.c, 127); message(p.c, 0); })} {...marks(p.c)} class={p.c.kind === "pad" ? "" : "b-apc-key"} data-on={s.leds || p.c.kind !== "pad" || (pad(p.c) && plays(pad(p.c).id)) ? (lit(p.c) ? "" : undefined) : undefined} data-set={lit(p.c) ? "" : undefined} style={{ "--own": lit(p.c) }} onPointerDown={down(p.c)}><Show when={!s.leds && p.c.kind === "pad" && pad(p.c) && !lookOf(pad(p.c)).length}><Picture cues={() => pad(p.c)?.cues ?? []} moves={() => !!plays(pad(p.c)?.id)} low={0.3} /></Show><Show when={p.c.kind === "shift" ? "Shift" : nameOnControl(p.c)}>{(t) => <b>{t()}</b>}</Show></button>;
  const nothing = (c) => doesNow(c).startsWith(NOTHING), plan = (thing, id) => { if (!id) return { why: "No control is free" }; const c = controlOf(id), job = jobFor(thing, c), old = nameOnControl(c); return job.why ? job : { job, says: `${c.name}${old ? `, replaces ${old}` : ""}` }; };
  onCleanup(target("controller", { takes: ["stack", "palette", "gobo", "fx", "group", "function"], hint: "Drag it to a pad, a button or a fader", plan, spotAt: (_, x, y) => document.elementsFromPoint(x, y).map((e) => e.closest?.("[data-control]")).find((e) => e && box.contains(e))?.dataset.control ?? null,
    put: (thing, id, { job }) => { change(`${controlOf(id).name}: ${thing.name}`, (d) => { d.learn[id] = { ...job, ...(job.job === STACK ? { stack: stackFor(d, thing) } : {}) }; }); here(); set({ control: id, say: `${controlOf(id).name}: ${doesNow(controlOf(id))}` }); },
    selected: () => (s.control && nothing(controlOf(s.control)) ? s.control : null), next: (thing) => CONTROLS.find((c) => c.kind !== "shift" && nothing(c) && !jobFor(thing, c).why)?.id ?? null, then: (thing, id) => { const from = CONTROLS.findIndex((c) => c.id === id), all = [...CONTROLS.slice(from), ...CONTROLS.slice(0, from)]; return all.find((c) => c.kind !== "shift" && nothing(c) && !jobFor(thing, c).why)?.id ?? null; } }));
  return (<div class="b-apc" ref={box} data-take="controller"><For each={Array.from({ length: 8 }, (_, r) => r)}>{(r) => <><For each={Array.from({ length: 8 }, (_, i) => control("pad", r * 8 + i))}>{(c) => <Key c={c} />}</For><Key c={control("right", r)} /></>}</For>
    <For each={CONTROLS.filter((c) => ["below", "shift"].includes(c.kind))}>{(c) => <Key c={c} />}</For>
    <For each={CONTROLS.filter((c) => c.kind === "fader")}>{(c) => <span class="b-apc-fader" {...item(s.control === c.id, () => { here(); set("control", c.id); })} data-value="" on:value={(e) => message(c, Math.round(e.detail * 1.27))} {...marks(c)} style={{ "--at": `${jobOf(c).job === "Grand Master" ? s.master : ((s.pos[c.id] ?? 0) / 127) * 100}%` }} onPointerDown={slide(c)}><b>{nameOnControl(c)}</b></span>}</For></div>);
}
export const Controller = () => <View name="Controller" flush reading={chosenControl() ? <><b>{chosenControl().name}</b> {doesNow(chosenControl())}</> : "APC mini mk2"}><Drawing /></View>;
/** The settings of the controller and of its selected control. */
function ControllerDetails() {
  const mine = () => controlOf(s.control), job = () => jobOf(mine()), count = () => CONTROLS.filter((c) => s.arrived[c.id]).length, jobs = () => CONTROLS.filter((c) => show.learn[c.id]);
  const start = (j) => (j === FIXED ? { job: j, page: s.page, cell: s.cell ?? mine().n } : j === STACK ? { job: j, stack: stackNow()?.id ?? show.stacks[0]?.id } : j === GROUP ? { job: j, of: "all" } : { job: j });
  return (<div class="b-stack"><h3>APC mini mk2</h3>
    <Show when={s.control} fallback={<p>Press each control. A dot shows that the desk received its message. To set the function of a control, open the drawing with Map controls.</p>}><div class="b-learn"><h4>{mine().name}</h4><Pick label="Function" name={`Function of ${mine().name}`} of={jobsOf(mine().kind).map((j) => [j, j])} picked={job().job} onPick={(j) => learn(mine(), start(j))} />
      <Show when={job().job === STACK}><Pick label="Cue stack" of={show.stacks.map((x) => [x.id, x.name])} picked={job().stack} onPick={(id) => learn(mine(), { job: STACK, stack: Number(id) })} /></Show>
      <Show when={job().job === GROUP}><Pick label="Group" of={groups().map((g) => [g.id, g.name])} picked={job().of} onPick={(of) => learn(mine(), { job: GROUP, of })} /></Show>
      <Show when={job().job === FIXED}><Entry label="Page, row, button" value={cellText(job())} refuse={(t) => (readCell(t) ? "" : "For example 1, 2, 4 for page 1, row 2, button 4")} onText={(t) => learn(mine(), { job: FIXED, ...readCell(t) })} /></Show>
      <p class="b-none">Now: {doesNow(mine())}. It sends {mine().sends}.</p></div></Show>
    <button type="button" class="b-small b-offer" aria-pressed={mapping()} onClick={map}>Map controls</button>
    <div class="b-pair"><Choice label="Functions" options={["On", "Off"]} picked={s.quiet ? "Off" : "On"} onPick={(v) => set("quiet", v === "Off")} /><Choice label="Controller LEDs" options={["Page", "Test"]} picked={s.leds ? "Test" : "Page"} onPick={(v) => set("leds", v === "Test")} /></div>
    <p class="b-sends"><b>Received from {count()} of {CONTROLS.length} controls</b> <button type="button" class="b-small" disabled={!count()} onClick={() => set("arrived", reconcile({}))}>Start again</button>{s.leds ? <> Each pad is <b>{(beat(), TRY[Math.floor(performance.now() / 1000) % 4][0].toLowerCase())}</b> now. Each round button has 1 colour. Shift has no LED.</> : ""}</p>
    <Show when={jobs().length}><table class="b-table b-log"><thead><tr><th>Your mappings</th><th>Function</th><th /></tr></thead><tbody><For each={jobs()}>{(c) => <Line c={c}><td>{doesNow(c)}</td><td><button type="button" class="b-small" title="Remove the mapping" aria-label={`Remove the mapping of ${c.name}`} onClick={(e) => { e.stopPropagation(); learn(c, null); }}>×</button></td></Line>}</For></tbody></table></Show>
    <Log /></div>);
}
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
      <Show when={s.io === "input" && s.input === "apc"}><ControllerDetails /></Show>
      <Show when={s.io === "input" && s.input !== "apc"}><BeatInput /></Show>
      <Show when={s.io === "universe" && s.usel.length}><div class="b-stack"><h3>{universes(unis(), "U")}</h3><table class="b-table b-unis-list"><colgroup><col /><col /><col /></colgroup><thead><tr><th>Universe</th><th>Fixtures</th><th>Output</th></tr></thead><tbody><For each={unis()}>{(u) => <tr><td class="n">{u}</td><td class="n">{lamps(u)}</td><td><Goes u={u} /></td></tr>}</For></tbody></table><For each={unis().slice(0, 6)}>{(u) => <div><p class="b-sends"><b>Live values of universe {u}</b></p><Bars u={u} /></div>}</For></div></Show>
      <Show when={!["output", "input", "universe"].includes(s.io)}><div class="b-stack"><p class="b-none">Select an input to set it up, an output to see its state, or a universe to see its values.</p><div class="b-cards-line"><For each={INPUTS}>{(i) => <button type="button" class="b-small" onClick={() => showInput(i.id)}>{i.name}</button>}</For><For each={show.outputs}>{(x) => <button type="button" class="b-small" onClick={() => showOut(x.id)}>{x.name}</button>}</For></div></div></Show>
    </View>
  );
}
const o = () => s.io === "output" && show.outputs.find((x) => x.id === s.out), unis = () => (s.io === "universe" ? s.usel : o() ? o().unis : []), sent = () => s.io === "universe" && s.usel.some((u) => outputsOf(u).length);
const flash = () => show.fixtures.filter((f) => span(f, f.at).some(([a]) => unis().includes(uni(a)))).map((f) => f.id), out = () => (o() ? undefined : "Select an output");
export const deviceActions = {
  what: () => (s.wire === "universe" ? "Press a universe" : s.wire ? "Press an output" : o() ? o().name : s.io === "universe" && s.usel.length ? universes(s.usel, "U") : s.io === "input" ? (chosenControl() ? chosenControl().name : INPUTS.find((i) => i.id === s.input).name) : "Inputs and outputs"),
  list: () => [
      { name: "Connect", key: "Enter", keyName: "⏎", main: s.io === "universe" && !sent(), on: s.wire || undefined, off: s.usel.length || o() ? undefined : "Select a universe or an output", run: () => set("wire", !s.wire && (o() ? "universe" : "output")) },
      { name: "Disconnect", key: "D", off: sent() || o()?.unis?.length ? undefined : "Select a connected output or universe", run: () => (o() ? disconnect([...o().unis], o().id) : disconnect([...s.usel])) },
      { name: "Map controls", key: "M", wide: 1.3, on: mapping() || undefined, off: s.io === "input" && s.input === APC ? undefined : "Select the controller", run: map },
      { name: "Find", key: "F", on: s.find.length > 0, off: s.find.length || flash().length ? undefined : "No fixtures here", run: () => set("find", s.find.length ? [] : flash()) },
      { name: "Add network output", key: "N", wide: 1.6, run: () => addOutput() },
      { name: "Rename", key: "W", wide: 0.9, off: out(), run: () => look("device", { naming: "output" }) },
      chosenControl() && show.learn[s.control] ? { name: "Remove", sub: "mapping", key: "Backspace", keyName: "⌫", wide: 1.2, last: true, colour: "danger", run: () => learn(chosenControl(), null) } : { name: "Remove output", key: "Backspace", keyName: "⌫", wide: 1.2, last: true, colour: "danger", off: out() ?? (inNet(o()) ? undefined : "You cannot remove a connected USB output"), run: () => removeOutput(s.out) }],
};
