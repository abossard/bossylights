// The architecture under the mockup: 1 picture of today and of the time after the changes, and what each function of the mockup uses of it. It is a part of the mockup page and not of the desk.
import { batch, createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { createStore } from "solid-js/store";
import data from "./architecture.json";
import { MapPicture, nextPart } from "./MapPicture.jsx";
import { look, s } from "./store.js";
import "./architecture.css";

const TABS = [["explain", "Explain"], ["mockup", "Mockup"], ["examples", "Examples"], ["decisions", "Decisions"]], GROUPS = [...new Set(data.capabilities.map((c) => c.group))], FUNDS = data.fundamentals;
const fund = (id) => FUNDS.find((f) => f.id === id), side = (mode) => (mode === "after" ? data.future : data.today), partOf = (id, mode = "after") => side(mode).parts.find((p) => p.id === id);

// What cannot change alone today: the place of the number, and the parts that it ties together.
const TIES = { 1: [[20.2, 62], [16, 28], [16, 80], [24.5, 62]], 2: [[29.5, 2.4], [9, 6], [49, 6]], 3: [[40, 60], [47, 30], [16, 90]], 4: [[61.5, 9], [57, 9], [66, 9]], 5: [[69, 48], [69, 30], [69, 67]], 6: [[63.5, 84]], 7: [[76, 48], [76, 30], [76, 67]], 8: [[20.2, 18.5], [16, 18.5], [24.5, 18.5]], 9: [[38.7, 27], [34.5, 27], [43, 27]], 10: [[52, 37], [34.5, 40], [67, 30]] };

const [open, setOpen] = createSignal(false);
const [a, setA] = createStore({ mode: "after", tab: "explain", pick: null, group: GROUPS[0], cap: null, example: null, step: 0, plays: false, decision: null });
const pick = (kind, id) => setA({ tab: "explain", plays: false, pick: a.tab === "explain" && a.pick?.kind === kind && a.pick.id === id ? null : { kind, id }, ...(kind === "tie" ? { mode: "today" } : {}) });
const tab = (name) => setA({ tab: name, plays: false, pick: null, cap: null, example: null, decision: null, ...(name === "explain" ? {} : { mode: "after" }) });
const mode = (to) => setA({ mode: to, plays: false, ...(a.tab !== "explain" ? { tab: "explain", pick: null } : !a.pick || a.pick.kind === "part" || a.pick.kind === "fund" ? {} : { pick: null }) });
const cap = (id) => setA({ tab: "mockup", mode: "after", pick: null, plays: false, group: data.capabilities[id].group, cap: a.tab === "mockup" && a.cap === id ? null : id });
const example = () => data.examples.find((x) => x.id === a.example), play = (id) => setA({ example: id, step: 0, plays: true });
const step = (by) => setA({ plays: false, step: Math.max(0, Math.min(example().steps.length - 1, a.step + by)) });
const decide = (id) => setA({ decision: a.decision === id ? null : id });

// What the picture marks now. null: nothing, so all parts have their full light.
const marks = createMemo(() => {
  const m = (parts, more) => ({ parts, flows: [], ties: [], funds: [], says: {}, steps: {}, ...more }), p = a.pick;
  if (a.tab === "mockup" && a.cap !== null) { const c = data.capabilities[a.cap]; return m(c.parts, { funds: c.uses, flows: data.future.contracts.filter((f) => c.parts.includes(f.from) && c.parts.includes(f.to)).map((f) => f.id) }); }
  if (a.tab === "examples" && example()) { const x = example(), all = x.steps.slice(0, a.step + 1), now = x.steps[a.step].part, steps = {}; all.forEach((y, i) => { (steps[y.part] ??= []).push(i + 1); }); return m(Object.keys(steps), { now, steps, not: x.notTouched, flows: x.steps.slice(1, a.step + 1).flatMap((y, i) => [`${x.steps[i].part}>${y.part}`, `${y.part}>${x.steps[i].part}`]) }); }
  if (a.tab === "decisions" && a.decision) { const f = fund(data.decisions.find((d) => d.id === a.decision).before); return m(Object.keys(f.marks), { funds: [f.id], flows: f.flows }); }
  if (a.tab !== "explain" || !p) return null;
  if (p.kind === "part") { const near = side(a.mode).contracts.filter((f) => f.from === p.id || f.to === p.id); return m([p.id], { near: near.flatMap((f) => [f.from, f.to]), flows: near.map((f) => f.id), ties: data.today.coupled.filter((c) => c.parts.includes(p.id)).map((c) => c.id), funds: FUNDS.filter((f) => f.marks[p.id]).map((f) => f.id), now: p.id }); }
  if (p.kind === "flow") { const [from, to] = p.id.split(">"); return m([from, to], { flows: [p.id] }); }
  if (p.kind === "tie") { const c = data.today.coupled[p.id - 1]; return m(c.parts, { ties: [c.id], funds: [c.removedBy] }); }
  const f = fund(p.id); return m(Object.keys(f.marks), { funds: [f.id], flows: a.mode === "after" ? f.flows : [], ties: data.today.coupled.filter((c) => c.removedBy === f.id).map((c) => c.id), says: a.mode === "after" ? f.marks : {}, needs: f.needs });
});
const state = (list, id) => { const m = marks(); return !m ? undefined : m.now === id ? "now" : m[list].includes(id) ? "on" : list === "parts" && m.near?.includes(id) ? undefined : "off"; };

const rope = (id, w, h) => { const [k, ...ends] = TIES[id], x = (v) => (v * w) / 100, y = (v) => (v * h) / 100; return ends.map((e) => { const wide = Math.abs(x(e[0] - k[0])) > Math.abs(y(e[1] - k[1])); return `M${x(k[0])},${y(k[1])}Q${wide ? [x((e[0] + k[0]) / 2), y(k[1])] : [x(k[0]), y((e[1] + k[1]) / 2)]} ${x(e[0])},${y(e[1])}`; }).join(""); };

function Picture() {
  const at = ([x, y]) => ({ left: `${x}%`, top: `${y}%` });
  const Box = (id) => { const p = () => partOf(id, a.mode), m = () => marks(), says = () => m()?.says[id]; return (<><b>{p().name}</b><Show when={!p().pieces} fallback={<span class="a-pieces"><For each={p().pieces}>{(n) => <i>{n}</i>}</For></span>}><span>{says() ?? p().job}</span></Show><Show when={p().inside}><span class="a-inside"><For each={p().inside}>{(n) => <i>{n}</i>}</For></span></Show>
    <Show when={m()?.not?.includes(id)} fallback={<Show when={p().tag}><small>{p().tag}</small></Show>}><small>No work here</small></Show><Show when={m()?.steps[id]}>{(list) => <em>{list().join(" · ")}</em>}</Show></>); };
  return (<MapPicture mode={a.mode} marked={!!marks()} flows={side(a.mode).contracts} box={Box} look={(id) => ({ "data-tag": partOf(id, a.mode).tag.split(" ")[0] || undefined, "data-is": state("parts", id) })} flow={(id) => (id === "stage" ? { "data-live": "", "data-is": state("parts", "devices") } : { "data-live": id === "output>devices" ? "" : undefined, "data-is": state("flows", id) })} names={(id) => partOf(id, a.mode).name} onPart={(id) => pick("part", id)} onFlow={(id) => pick("flow", id)} onGround={() => setA({ pick: null, cap: null })}>
    {(w, h) => <Show when={a.mode === "today"}><svg class="a-lines a-ropes" viewBox={`0 0 ${w() || 1} ${h() || 1}`} aria-hidden="true"><For each={data.today.coupled}>{(c) => <path d={rope(c.id, w(), h())} data-is={state("ties", c.id)} />}</For></svg>
      <For each={data.today.coupled}>{(c) => <button type="button" class="a-knot" style={at(TIES[c.id][0])} data-is={state("ties", c.id)} aria-label={c.name} title={c.name} onClick={() => pick("tie", c.id)}>{c.id}</button>}</For></Show>}</MapPicture>);
}

// The order of the work. A line shows what must be there before. Rows and columns are places in the graph.
const PLACES = { light: [1, 1], screens: [1, 2], things: [1, 3], values: [2, 2], devices: [2, 3], changes: [3, 2], acts: [4, 2], fabric: [5, 2] };
const NEEDS = [["light", "changes"], ["screens", "changes"], ["things", "values"], ["things", "devices"], ["values", "changes"], ["devices", "changes"], ["changes", "acts"], ["acts", "fabric"]];
function Order() {
  const x = (c) => [(c - 1) * 21, (c - 1) * 21 + 16], y = (r) => (r - 0.5) * 33.33, bend = (from, to) => { const [c, r] = PLACES[from], [d, q] = PLACES[to], l = x(c)[1], n = x(d)[0]; return from === "screens" ? `M${l} ${y(r)}C${l + 3} ${y(r)} ${l + 2} ${y(1)} ${l + 5} ${y(1)}H${n - 5}C${n - 2} ${y(1)} ${n - 3} ${y(q)} ${n} ${y(q)}` : from === "light" ? `M${l} ${y(r)}H${n - 5}C${n - 2} ${y(r)} ${n - 3} ${y(q)} ${n} ${y(q)}` : `M${l} ${y(r)}C${l + 3} ${y(r)} ${n - 3} ${y(q)} ${n} ${y(q)}`; };
  const is = (f) => { const m = marks(); return !m?.funds.length ? undefined : m.funds.includes(f.id) ? "on" : m.needs?.includes(f.id) ? "need" : "off"; };
  return (<section class="a-order" aria-label="The 8 fundamentals"><h2>8 fundamentals to build, in this order</h2><p class="a-key"><i data-state="new" />Not started<i data-state="part" />A part is there</p><div class="a-graph"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><For each={NEEDS}>{([from, to]) => <path d={bend(from, to)} data-is={is(fund(from)) !== "off" && is(fund(to)) === "on" && marks()?.needs ? "on" : marks()?.funds.length ? "off" : undefined} />}</For></svg>
    <For each={FUNDS}>{(f) => <button type="button" class="a-fund" data-id={f.id} data-is={is(f)} aria-pressed={a.pick?.kind === "fund" && a.pick.id === f.id} style={{ left: `${x(PLACES[f.id][0])[0]}%`, top: `${(PLACES[f.id][1] - 1) * 33.33 + 2}%` }} onClick={() => pick("fund", f.id)}><i>{f.order}</i><b>{f.name}</b><small data-state={f.part ? "part" : "new"} title={f.stateText} aria-label={f.stateText} /></button>}</For></div></section>);
}

const LEVEL = { 1: "A test shows it", 2: "Somebody ran it", 3: "It follows from the code. Nobody ran it" };
const Say = (p) => <p class="a-say"><i class="a-level" data-level={p.x.level} title={LEVEL[p.x.level]} aria-label={LEVEL[p.x.level]} />{p.x.text}</p>;
const Files = (p) => { const list = () => p.of.filter((x) => x?.code); return <Show when={list().length}><details class="a-more"><summary>Files and logs</summary><For each={list()}>{(x) => <p><code>{x.code}</code></p>}</For></details></Show>; };
const Chips = (p) => <div class="a-chips"><For each={p.ids}>{(id) => <button type="button" onClick={() => setA({ tab: "explain", plays: false, pick: { kind: "fund", id } })}><i>{fund(id).order}</i>{fund(id).name}</button>}</For></div>;
const List = (p) => <ul class="a-list"><For each={p.of}>{(x) => <li data-no={p.no ? "" : undefined}>{x.text ?? x}</li>}</For></ul>;

function First() {
  return (<><Show when={a.mode === "after"} fallback={<><h2>10 places where a part cannot change alone</h2><ol class="a-ties"><For each={data.today.coupled}>{(c) => <li><button type="button" onClick={() => pick("tie", c.id)}><i>{c.id}</i>{c.name}</button></li>}</For></ol></>}>
    <p class="a-ask">Press a part, an arrow or a fundamental to see more. The arrow keys work too.</p><h2>From a press to the light</h2><ol class="a-read"><For each={data.read}>{(x, i) => <li><i>{i() + 1}</i>{x}</li>}</For></ol><h3>What we found</h3><For each={data.answer}>{(x) => <Say x={x} />}</For>
    <details class="a-more"><summary>5 rules that no part can break</summary><For each={data.future.borders}>{(b) => <Say x={b} />}</For></details></Show>
    <details class="a-more"><summary>How the work runs</summary><For each={data.order}>{(x) => <Say x={x} />}</For></details>
    <details class="a-more"><summary>3 methods, and what each one found</summary><For each={data.methods}>{(m) => <><h3>{m.name}</h3><p class="a-ask">{m.asks}</p><For each={m.results}>{(r) => <Say x={r} />}</For></>}</For></details>
    <details class="a-more"><summary>What we repaired after 3 attacks on the design</summary><Say x={data.attacks.intro} /><For each={data.attacks.results}>{(r) => <Say x={r} />}</For></details>
    <details class="a-more"><summary>Not tested yet</summary><List of={data.notTested} /></details><details class="a-more"><summary>Not now</summary><For each={data.notNow}>{(r) => <Say x={r} />}</For></details></>);
}
function Part(p) {
  const x = () => partOf(p.id), was = () => partOf(p.id, "today");
  return (<><h2>{(a.mode === "after" ? x() : was()).name}</h2><Show when={a.mode === "today"}><Say x={was().does} /></Show><Show when={a.mode === "after"}><Say x={x().does} /><h3>It owns</h3><List of={x().owns} /><h3>It never knows</h3><List of={x().never} no /><h3>Today</h3><Say x={was().does} /></Show>
    <h3>What changes it</h3><Chips ids={FUNDS.filter((f) => f.marks[p.id]).map((f) => f.id)} /><Files of={[{ code: x().files }, x().does, was().does]} /></>);
}
function Flow(p) { const f = () => side(a.mode).contracts.find((c) => c.id === p.id); return <Show when={f()}><h2>{partOf(f().from, a.mode).name} to {partOf(f().to, a.mode).name}</h2><Say x={f().gives} /><Files of={[f().gives]} /></Show>; }
function Tie(p) { const c = () => data.today.coupled[p.id - 1]; return <><h2>{c().name}</h2><Say x={c().says} /><h3>This repairs it</h3><Chips ids={[c().removedBy]} /><Files of={[c().says]} /></>; }
function Fund(p) {
  const f = () => fund(p.id), users = () => data.capabilities.filter((c) => c.uses.includes(p.id));
  return (<><h2 class="a-title"><i>{f().order}</i>{f().name}</h2><p class="a-ask">{f().stateText}</p><Say x={f().changes} /><h3>Then you can have</h3><For each={f().makesPossible}>{(x) => <Say x={x} />}</For><Show when={f().done.length}><h3>There already</h3><For each={f().done}>{(x) => <Say x={x} />}</For></Show><Show when={f().needs.length}><h3>It needs first</h3><Chips ids={f().needs} /></Show>
    <details class="a-more"><summary>{users().length} functions of the mockup use it</summary><For each={users()}>{(c) => <button type="button" class="a-link" onClick={() => cap(c.id)}>{c.name}</button>}</For></details>
    <details class="a-more"><summary>What goes away</summary><For each={f().goesAway}>{(x) => <Say x={x} />}</For></details><details class="a-more"><summary>The test and the risk</summary><Say x={f().proof} /><Say x={f().risk.says} /></details><Files of={[f().changes, ...f().goesAway, f().proof, f().risk.says, ...f().done]} /></>);
}
const Explain = () => <Show when={a.pick} keyed fallback={<First />}>{(p) => ({ part: () => <Part id={p.id} />, flow: () => <Flow id={p.id} />, tie: () => <Tie id={p.id} />, fund: () => <Fund id={p.id} /> })[p.kind]()}</Show>;

function Mockup() {
  return (<><p class="a-ask">Press a function. The picture shows the parts that it uses.</p><div class="a-groups"><For each={GROUPS}>{(g) => <button type="button" aria-pressed={a.group === g} onClick={() => setA({ group: g, cap: null })}>{g}</button>}</For></div>
    <ul class="a-caps"><For each={data.capabilities.filter((c) => c.group === a.group)}>{(c) => <li data-on={a.cap === c.id ? "" : undefined}><button type="button" aria-expanded={a.cap === c.id} onClick={() => cap(c.id)}><i data-state={c.state} />{c.name}</button><Show when={a.cap === c.id}><p>{data.capabilityStates[c.state]} {c.note}</p><Chips ids={c.uses} /></Show></li>}</For></ul>
    <p class="a-key"><i data-state="there" />In the engine<i data-state="part" />A part is there<i data-state="new" />New</p><Say x={data.capabilityResult} /></>);
}
function Examples() {
  return (<Show when={example()} keyed fallback={<><p class="a-ask">Press an example. The parts light up in the order in which they work.</p><For each={data.examples}>{(x) => <button type="button" class="a-example" onClick={() => play(x.id)}><b>{x.title}</b><span>{x.say}</span></button>}</For></>}>{(x) => (<>
    <button type="button" class="a-link a-back" onClick={() => setA({ example: null, plays: false })}>All examples</button><h2>{x.title}</h2><p class="a-ask">{x.say}</p>
    <div class="a-player"><button type="button" disabled={a.step === 0} onClick={() => step(-1)}>Back</button><button type="button" data-main="" onClick={() => (a.plays ? setA("plays", false) : a.step === x.steps.length - 1 ? play(x.id) : setA("plays", true))}>{a.plays ? "Pause" : a.step === x.steps.length - 1 ? "Again" : "Play"}</button><button type="button" disabled={a.step === x.steps.length - 1} onClick={() => step(1)}>Next</button></div>
    <ol class="a-steps"><For each={x.steps}>{(y, i) => <li data-is={i() === a.step ? "now" : i() < a.step ? "on" : "off"}><button type="button" onClick={() => setA({ step: i(), plays: false })}><i>{i() + 1}</i><span><b>{partOf(y.part).name}</b>{y.text}</span></button></li>}</For></ol>
    <h3>What it costs</h3><Say x={x.cost} /><Files of={[...x.steps, x.cost]} /></>)}</Show>);
}
// His answer is a comment on the mockup, so this opens the comment with the question in it.
const answer = (d, option) => { const button = document.querySelector(".b-menu > .b-notes > button"); if (button.getAttribute("aria-expanded") !== "true") button.click(); requestAnimationFrame(() => { const box = document.querySelector(".b-menu > .b-notes textarea"); box.value = `Architecture. ${d.question}\nMy answer: ${option.name}`; box.focus(); }); };
function Decisions() {
  return (<><p class="a-ask">{data.decisions.length} questions for you. An answer goes into “Comment on this mockup”. You can change the text before you save it.</p><ul class="a-caps a-decisions"><For each={data.decisions}>{(d) => <li data-on={a.decision === d.id ? "" : undefined}><button type="button" aria-expanded={a.decision === d.id} onClick={() => decide(d.id)}>{d.question}</button>
    <Show when={a.decision === d.id}><Say x={d.why} /><For each={d.options}>{(o, i) => <div class="a-option"><b>{o.name}</b><Show when={d.recommended === i()}><small>We recommend this</small></Show><p>{o.means}</p><button type="button" onClick={() => answer(d, o)}>Open a comment with this answer</button></div>}</For><h3>Why we recommend it</h3><Say x={d.reason} /><h3>We need the answer before</h3><Chips ids={[d.before]} /><Files of={[d.why]} /></Show></li>}</For></ul></>);
}

function View() {
  let root, panel; const close = () => setOpen(false), live = () => { close(); look("engine", a.pick?.kind === "part" ? { part: a.pick.id } : {}); };
  // The arrows go to the next thing of the kind that is open. In the picture they go to the part on this side.
  const next = (list, id, by) => list[Math.max(0, Math.min(list.length - 1, list.indexOf(id) + by))];
  const arrow = (key) => {
    const by = key === "ArrowRight" || key === "ArrowDown" ? 1 : -1, p = a.pick;
    if (a.tab === "examples") return example() ? step(by) : play(data.examples[0].id);
    if (a.tab === "mockup") return setA("cap", a.cap === null ? data.capabilities.find((c) => c.group === a.group).id : next(data.capabilities.filter((c) => c.group === a.group).map((c) => c.id), a.cap, by));
    if (a.tab === "decisions") return setA("decision", a.decision === null ? data.decisions[0].id : next(data.decisions.map((d) => d.id), a.decision, by));
    if (!p) return setA({ pick: a.mode === "today" ? { kind: "tie", id: 1 } : { kind: "part", id: "widgets" } });
    const id = p.kind === "part" ? nextPart(p.id, key) : p.kind === "fund" ? next(FUNDS.map((f) => f.id), p.id, by) : p.kind === "tie" ? next(data.today.coupled.map((c) => c.id), p.id, by) : next(side(a.mode).contracts.map((f) => f.id), p.id, by); if (id) setA({ pick: { kind: p.kind, id } });
  };
  const back = () => (a.pick || a.cap !== null || a.example || a.decision ? setA({ pick: null, cap: null, example: null, plays: false, decision: null }) : close());
  const key = (e) => {
    if (/INPUT|TEXTAREA/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return; e.stopPropagation();
    if (e.key === "Escape") back(); else if (/^Arrow/.test(e.key)) arrow(e.key); else return; e.preventDefault();
  };
  const away = (e) => { if (e.target.closest(".b-menu") && !e.target.closest(".a-view, .a-open, .b-notes")) close(); };
  onMount(() => { addEventListener("keydown", key, true); addEventListener("pointerdown", away, true); root.focus(); }); onCleanup(() => { removeEventListener("keydown", key, true); removeEventListener("pointerdown", away, true); });
  createEffect(on(() => s.layout, close, { defer: true }));
  createEffect(() => { const x = example(); if (!a.plays || !x) return; if (a.step >= x.steps.length - 1) return setA("plays", false); const clock = setTimeout(() => setA("step", a.step + 1), 1400 + x.steps[a.step].text.length * 45); onCleanup(() => clearTimeout(clock)); });
  createEffect(on(() => [a.tab, a.pick, a.example, a.mode], () => { panel.scrollTop = 0; }));
  createEffect(on(() => [a.step, a.cap, a.decision], () => queueMicrotask(() => panel.querySelector('[data-is="now"], [data-on]')?.scrollIntoView({ block: "nearest" })), { defer: true }));
  return (<section class="a-view" data-opens="" ref={root} tabindex="-1" aria-label="Architecture">
    <header class="a-top"><h1>Architecture</h1><div class="a-switch" role="group" aria-label="Time of the picture"><button type="button" aria-pressed={a.mode === "today"} onClick={() => mode("today")}>Today</button><button type="button" aria-pressed={a.mode === "after"} onClick={() => mode("after")}>After the changes</button></div>
      <p class="a-legend"><Show when={a.mode === "today"} fallback={<><i data-c="new" />New</>}><i data-c="tie" />Cannot change alone</Show><i data-c="live" />Live output</p><div class="a-ways"><button type="button" class="b-small" onClick={live}>See it live</button><button type="button" class="b-small" onClick={close}>Back to the desk</button></div></header>
    <Picture /><Order />
    <aside class="a-side"><nav><For each={TABS}>{([id, name]) => <button type="button" aria-pressed={a.tab === id} onClick={() => tab(id)}>{name}</button>}</For></nav><div class="a-panel" ref={panel}>{({ explain: () => <Explain />, mockup: () => <Mockup />, examples: () => <Examples />, decisions: () => <Decisions /> })[a.tab]()}</div>
      <p class="a-foot"><i class="a-level" data-level="2" />Somebody ran it<i class="a-level" data-level="3" />From the code, nobody ran it</p></aside>
  </section>);
}
/** Opens the page at this part, from the Engine map. */
export const explain = (id) => batch(() => { setA({ mode: "after", tab: "explain", plays: false, cap: null, example: null, decision: null, pick: { kind: "part", id } }); setOpen(true); });
export const Architecture = () => <><button type="button" class="a-open" aria-expanded={open()} onClick={() => setOpen(!open())}>Architecture</button><Show when={open()}><View /></Show></>;
