// What the widgets for inputs and outputs show of a MIDI controller: its drawing from its profile, its details, and the messages. This is no widget, so the widgets can use it.
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { reconcile } from "solid-js/store";
import { beat, Choice, Entry, First, item, lookOf, paint, Pick } from "./parts.jsx";
import { Picture } from "./Picture.jsx";
import { heldOver, lame, stackFor, target } from "./things.js";
import { FIXED } from "./model.js";
import { profileOf, PROFILES } from "./profiles.js";
import { addInputs, cellOfPad, cellText, change, controllerNow, controlsIn, doesNow, editInput, foundMidi, GROUP, groups, inputOf, jobOf, jobs as jobsOf, learn, message, nameOnControl, NOTHING, onScreen, openTogether, pageOf, plays, plugged, readCell, s, set, setProfile, show, showIo, slides, STACK, stackNow, stackOf, unknownControl } from "./store.js";

const TRY = [["Red", "#ff2018"], ["Green", "#18d838"], ["Blue", "#2050ff"], ["White", "#ffffff"]], testNow = () => { beat(); return TRY[Math.floor(performance.now() / 1000) % 4]; };
export const showInput = (id) => set({ ...showIo("input", id), say: "" });
/** The control that he selected on the controller that is selected. */
export const chosenControl = () => s.io === "input" && controlsIn(s.input).find((c) => c.key === s.control);
/** The drawing of the controller and the Library beside each other: he drags from one to the other. */
const MAP = ["things", "controller"]; export const mapping = () => MAP.every(onScreen);
export const map = () => { const open = mapping(); openTogether(MAP); showInput(controllerNow().id); if (!open) set("say", "Drag a thing from the Library to a pad, a button or a fader"); };
const nothing = (c) => doesNow(c).startsWith(NOTHING);

const Line = (p) => <tr data-sel={s.control === p.c.key ? "" : undefined} onClick={() => set("control", p.c.key)}><Show when={p.from}><td>{inputOf(p.c.input).name}</td></Show><td>{p.c.name}</td>{p.children}</tr>;
/** The last messages of the controls, the newest first: of 1 controller, or of all with their names. */
export function Log(p) {
  const list = () => s.log.filter((x) => inputOf(x.c.input) && (!p.of || x.c.input === p.of)), from = () => !p.of && show.inputs.length > 1;
  return <table class="b-table b-log"><thead><tr><Show when={from()}><th>Controller</th></Show><th>Control</th><th>Message</th><th>Value</th><th>{p.of && s.quiet[p.of] ? "Function (off)" : "Function"}</th></tr></thead><tbody><For each={list()} fallback={<tr><td colspan="5"><em>No message yet</em></td></tr>}>{(x) => <Line c={x.c} from={from()}><td>{x.c.sends}</td><td class="n">{slides(x.c) || x.value ? x.value : "127, 0"}</td><td><em data-warn={nothing(x.c) ? "" : undefined}>{doesNow(x.c)}</em></td></Line>}</For></tbody></table>;
}

/** The function that a thing of the Library gives to a control: a part of the show, or { why }. */
function jobFor(thing, c) {
  const { kind, id, name } = thing, all = jobsOf(c); if (kind === "group") return { job: GROUP, of: id }; if (kind === "function") return all.includes(id) ? { job: id } : { why: `${name} goes on a ${slides(c) ? "pad or a button" : "fader"}` };
  return lame(thing) ? { why: lame(thing) } : { job: STACK };
}
/** A controller as its profile draws it, or its controls by kind when the profile has no drawing. A press or a drag stands for the hand on the real one: each control sends its message. A right press only selects. A thing from the Library gives a control its function. */
export function Drawing() {
  let box; const now = createMemo(() => controllerNow()?.id), i = () => inputOf(now()), profile = createMemo(() => i() && profileOf(i().profile)), list = () => controlsIn(now()), control = (id) => list().find((c) => c.id === id), on = () => !!i() && plugged(i());
  const pad = (c) => stackOf(cellOfPad(c)?.stack), here = () => showInput(now()), test = () => s.leds[now()], each = (c) => c.kind === "pad" || !c.at || profile().rgb;
  // A button with 1 colour is green at the right and red elsewhere, and only while its function is on. A pad, each button of a controller with all colours, and a button whose LED the desk does not know, has the colour of its cue stack.
  const active = (c) => { const { job } = jobOf(c); return job === "Blackout" ? s.blackout : job === `Screen ${s.layout}` || job === `Page ${pageOf(c.input) + 1}` || !!(pad(c) && plays(pad(c).id)); };
  const lit = (c) => (c.kind === "shift" || !on() ? undefined : each(c) ? (test() ? testNow()[1] : pad(c) ? paint(lookOf(pad(c))) : c.kind !== "pad" && !nothing(c) ? (jobOf(c).job === "Blackout" ? TRY[0][1] : TRY[3][1]) : undefined) : test() || active(c) ? TRY[c.at?.[0] === 9 ? 1 : 0][1] : undefined);
  const choose = (c) => { here(); set("control", c.key); }, press = (c) => { message(c, 127); message(c, 0); };
  const down = (c) => (e) => { e.preventDefault(); choose(c); if (e.button) return; message(c, 127); addEventListener("pointerup", () => message(c, 0), { once: true }); };
  const slide = (c) => (e) => { choose(c); if (e.button) return; const el = e.currentTarget, b = el.getBoundingClientRect(), move = (m) => message(c, Math.round(Math.max(0, Math.min(1, 1 - (m.clientY - b.top) / b.height)) * 127)), up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); }; el.setPointerCapture(e.pointerId); move(e); el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); };
  const over = (c) => (heldOver("controller")?.spot === c.id ? (heldOver("controller").plan.why ? "bad" : "") : undefined), place = (c) => (c.at && profile().drawn ? { "grid-area": `${c.at[1] - profile().drawn.top + 1} / ${c.at[0]}` } : {}), own = (c) => (profile().drawn ? "" : c.name);
  const marks = (c) => ({ "data-control": c.id, "data-now": s.control === c.key ? "" : undefined, "data-arrived": s.arrived[c.key] ? "" : undefined, "data-job": show.learn[c.key] ? "" : undefined, "data-over": over(c), title: `${c.name}: ${doesNow(c)}` });
  const Key = (p) => <button type="button" aria-label={p.c.name} {...item(s.control === p.c.key, () => choose(p.c), () => { choose(p.c); press(p.c); })} {...marks(p.c)} class={p.c.kind === "pad" || !p.c.at ? "" : each(p.c) ? "b-apc-side" : "b-apc-key"} data-on={lit(p.c) && (test() || active(p.c)) ? "" : undefined} data-set={lit(p.c) ? "" : undefined} style={{ "--own": lit(p.c), ...place(p.c) }} onPointerDown={down(p.c)}><Show when={on() && !test() && each(p.c) && pad(p.c) && !lookOf(pad(p.c)).length}><Picture cues={() => pad(p.c)?.cues ?? []} moves={() => !!plays(pad(p.c)?.id)} low={0.3} /></Show><Show when={own(p.c)}>{(t) => <small>{t()}</small>}</Show><Show when={p.c.kind === "shift" ? "Shift" : nameOnControl(p.c)}>{(t) => <b>{t()}</b>}</Show></button>;
  const Slider = (p) => <span class="b-apc-fader" data-kind={p.c.kind} {...item(s.control === p.c.key, () => choose(p.c))} data-value="" on:value={(e) => message(p.c, Math.round(e.detail * 1.27))} {...marks(p.c)} style={{ "--at": `${jobOf(p.c).job === "Grand Master" ? s.master : ((s.pos[p.c.key] ?? 0) / 127) * 100}%`, ...place(p.c) }} onPointerDown={slide(p.c)}><Show when={own(p.c)}>{(t) => <small>{t()}</small>}</Show><b>{nameOnControl(p.c)}</b></span>;
  const One = (p) => (slides(p.c) ? <Slider c={p.c} /> : <Key c={p.c} />), kinds = () => [["Buttons", ["pad", "key", "shift"]], ["Faders", ["fader"]], ["Knobs", ["knob"]]].map(([name, of]) => [name, list().filter((c) => of.includes(c.kind))]).filter(([, l]) => l.length);
  const plan = (thing, id) => { if (!i()) return { why: "No controller is in use" }; if (!id) return { why: "No control is free" }; const c = control(id), job = jobFor(thing, c), old = nameOnControl(c); return job.why ? job : { job, says: `${c.name}${old ? `, replaces ${old}` : ""}` }; }, free = (thing, all) => all.find((c) => c.kind !== "shift" && nothing(c) && !jobFor(thing, c).why)?.id ?? null;
  onCleanup(target("controller", { takes: ["stack", "palette", "gobo", "fx", "group", "function"], hint: "Drag it to a pad, a button or a fader", plan, spotAt: (_, x, y) => document.elementsFromPoint(x, y).map((e) => e.closest?.("[data-control]")).find((e) => e && box.contains(e))?.dataset.control ?? null,
    put: (thing, id, { job }) => { const c = control(id); change(`${c.name}: ${thing.name}`, (d) => { d.learn[c.key] = { ...job, ...(job.job === STACK ? { stack: stackFor(d, thing) } : {}) }; }); choose(c); set("say", `${c.name}: ${doesNow(c)}`); },
    selected: () => { const c = list().find((x) => x.key === s.control); return c && nothing(c) ? c.id : null; }, next: (thing) => free(thing, list()), then: (thing, id) => { const from = list().findIndex((c) => c.id === id); return free(thing, [...list().slice(from), ...list().slice(0, from)]); } }));
  const Unknown = (p) => <Show when={unknownControl(i(), !!p.slides)}>{(c) => <button type="button" class="b-small" onClick={() => { const x = c(); choose(x); if (p.slides) message(x, 64); else press(x); }}>{p.slides ? "Move a new fader" : "Press a new button"}</button>}</Show>;
  return (<div class="b-apc-box" ref={box} data-take="controller" data-gone={i() && !on() ? "" : undefined}>
    <Show when={i()} fallback={<div class="b-stack"><p class="b-none">No controller is in use. {foundMidi().length ? "The desk found these:" : "Plug one in, and the desk shows it here."}</p><For each={foundMidi()}>{(x) => <First name={`Add ${x.name}`} text={x.address} run={() => addInputs([x])} />}</For></div>}>
      <Show when={!on()}><p class="b-apc-off"><b>Not connected</b> The mappings stay, and work again when it comes back.</p></Show>
      <Show when={profile().drawn} fallback={<div class="b-apc-list"><Show when={profile().grows}><p class="b-none">{list().length ? "Each control that you press or move shows here." : "Press or move each control of the controller. It shows here, and then you can give it a function."}</p><Show when={on()}><p class="b-cable">Simulated: <Unknown /> <Unknown slides /></p></Show></Show>
        <For each={kinds()}>{([name, of]) => <section><h4>{name}</h4><div>{of.map((c) => <One c={c} />)}</div></section>}</For></div>}>
        <div class="b-apc" style={{ "grid-template": `${profile().drawn.rows} / repeat(${profile().drawn.columns}, minmax(0, 1fr))` }}><For each={list()}>{(c) => <One c={c} />}</For></div>
      </Show>
    </Show></div>);
}

/** The profile of a controller: a search by maker and model over all profiles, or a file. */
function Profile(p) {
  let file; const [open, setOpen] = createSignal(false), [text, setText] = createSignal(""), all = () => [...PROFILES, ...s.loaded.map(profileOf)], full = (x) => `${x.maker} ${x.name}`.trim(), hits = () => all().filter((x) => text().toLowerCase().split(/\s+/).every((w) => full(x).toLowerCase().includes(w))), pick = (id) => { setOpen(false); setText(""); setProfile(p.of.id, id); };
  const load = (e) => { const f = e.currentTarget.files[0]; e.currentTarget.value = ""; if (!f) return; const id = `file ${f.name}`; set("loaded", (l) => [...new Set([...l, id])]); pick(id); set("say", `${f.name} is loaded. The mockup reads only its name`); };
  return (<div class="b-profile" onKeyDown={(e) => { if (e.key === "Escape" && open()) { e.stopPropagation(); setOpen(false); } }}><div class="b-for"><span>Profile</span><button type="button" class="b-small" aria-expanded={open()} aria-label="Profile" onClick={() => setOpen(!open())}>{full(profileOf(p.of.profile))}</button></div>
    <Show when={open()}><input class="b-search" ref={(el) => queueMicrotask(() => el.focus())} placeholder="Search a maker or a model" aria-label="Search a profile" value={text()} onInput={(e) => setText(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter" && hits().length) pick(hits()[0].id); }} />
      <div class="b-profiles" role="group" aria-label="Profiles"><For each={hits()} fallback={<p class="b-none">No profile has this name. Generic MIDI works with each controller.</p>}>{(x) => <button type="button" aria-pressed={x.id === p.of.profile} onClick={() => pick(x.id)}><b>{x.name}</b><small>{[x.maker, x.grows ? "the controls that you press" : `${x.controls.length} controls`, x.drawn && "with a drawing"].filter(Boolean).join(" · ")}</small></button>}</For></div>
      <p class="b-cable"><button type="button" class="b-small" onClick={() => file.click()}>Load a profile…</button><input ref={file} type="file" accept=".json,.qxi" hidden aria-label="Profile file" onChange={load} /></p>
      <details class="f-notes"><summary>Authors and licences</summary><p class="b-none">The names and the controls of {PROFILES.filter((x) => !x.drawn && !x.grows).length} profiles come from the input profiles of Q Light Controller Plus, https://github.com/mcallegari/qlcplus, Copyright (c) the QLC+ authors, Apache License 2.0. The file is changed: only names, kinds and channels are in it.</p></details></Show></div>);
}
/** The settings of a controller and of its selected control. */
export function ControllerDetails(p) {
  const i = () => inputOf(p.id), list = () => controlsIn(p.id), mine = () => chosenControl(), job = () => jobOf(mine()), count = () => list().filter((c) => s.arrived[c.key]).length, jobs = () => list().filter((c) => show.learn[c.key]);
  const start = (j) => (j === FIXED ? { job: j, page: s.page, cell: s.cell ?? mine().n } : j === STACK ? { job: j, stack: stackNow()?.id ?? show.stacks[0]?.id } : j === GROUP ? { job: j, of: "all" } : { job: j }), only = (map, on) => set(map, p.id, on || undefined);
  const ports = () => [...new Set([i().port, ...foundMidi().map((x) => x.address)])].map((x) => [x, s.ports.includes(x) ? x : `${x}, not connected`]), turned = () => !!show.pages[s.own[p.id]];
  return (<Show when={i()}><div class="b-stack"><h3>{i().name}</h3>
    <Entry id="input" label="Name" value={i().name} onText={(t) => editInput(p.id, { name: t })} /><Pick label="Port" of={ports()} picked={i().port} onPick={(port) => editInput(p.id, { port })} /><Profile of={i()} />
    <Show when={mine()} fallback={<p>Press each control. A dot shows that the desk received its message. To set the function of a control, open the drawing with Map controls.</p>}><div class="b-learn"><h4>{mine().name}</h4><Pick label="Function" name={`Function of ${mine().name}`} of={jobsOf(mine()).map((j) => [j, j])} picked={job().job} onPick={(j) => learn(mine(), start(j))} />
      <Show when={job().job === STACK}><Pick label="Cue stack" of={show.stacks.map((x) => [x.id, x.name])} picked={job().stack} onPick={(id) => learn(mine(), { job: STACK, stack: Number(id) })} /></Show>
      <Show when={job().job === GROUP}><Pick label="Group" of={groups().map((g) => [g.id, g.name])} picked={job().of} onPick={(of) => learn(mine(), { job: GROUP, of })} /></Show>
      <Show when={job().job === FIXED}><Entry label="Page, row, button" value={cellText(job())} refuse={(t) => (readCell(t) ? "" : "For example 1, 2, 4 for page 1, row 2, button 4")} onText={(t) => learn(mine(), { job: FIXED, ...readCell(t) })} /></Show>
      <p class="b-none">Now: {doesNow(mine())}. It sends {mine().sends}.</p></div></Show>
    <button type="button" class="b-small b-offer" aria-pressed={mapping()} onClick={map}>Map controls</button>
    <Pick label="Page" name={`Page of ${i().name}`} of={[["", "The open page"], ...show.pages.map((x, n) => [n, `Always ${x.name}`])]} picked={turned() ? s.own[p.id] : ""} onPick={(n) => set("own", p.id, n === "" ? undefined : Number(n))} />
    <div class="b-pair"><Choice label="Functions" options={["On", "Off"]} picked={s.quiet[p.id] ? "Off" : "On"} onPick={(v) => only("quiet", v === "Off")} /><Choice label="Controller LEDs" options={["Page", "Test"]} picked={s.leds[p.id] ? "Test" : "Page"} onPick={(v) => only("leds", v === "Test")} /></div>
    <p class="b-sends"><b>Received from {count()}{profileOf(i().profile).grows ? "" : ` of ${list().length}`} controls</b> <button type="button" class="b-small" disabled={!count()} onClick={() => set("arrived", reconcile(Object.fromEntries(Object.entries(s.arrived).filter(([k]) => !k.startsWith(`${p.id}/`)))))}>Start again</button>{s.leds[p.id] ? <> Each LED with all colours is <b>{testNow()[0].toLowerCase()}</b> now. An LED with 1 colour is on.</> : ""}</p>
    <Show when={jobs().length}><table class="b-table b-log"><thead><tr><th>Your mappings</th><th>Function</th><th /></tr></thead><tbody><For each={jobs()}>{(c) => <Line c={c}><td>{doesNow(c)}</td><td><button type="button" class="b-small" title="Remove the mapping" aria-label={`Remove the mapping of ${c.name}`} onClick={(e) => { e.stopPropagation(); learn(c, null); }}>×</button></td></Line>}</For></tbody></table></Show>
    <Log of={p.id} /></div></Show>);
}
