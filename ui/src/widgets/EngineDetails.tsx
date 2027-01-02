import { createMemo, createSignal, Index, Show } from "solid-js";
import { createEngineDesk, type Graph } from "../fabric/engine";
import { ABOUT, type EnginePart } from "../fabric/engine-map";
import { Rows } from "../fabric/Rows";
import { useFabric } from "../fabric/store";
import type { Reading } from "../fabric/today-engine";
import { View } from "../fabric/View";
import { STAGES, timeText } from "../incidents";
import { Button, Facts } from "../kit/index";
import { Errors, LoadLine } from "./Doctor";
import { counted } from "../counted.ts";

const WIDTH = 300;
const HEIGHT = 60;
/** The values of the last minutes, with a line at their middle value. The newest value is at the right edge. The mouse on it shows 1 value with its time. */
function Curve(props: Graph) {
  const [mouse, setMouse] = createSignal<number>();
  const numbers = createMemo(() => props.values.map(([, value]) => value));
  const last = () => props.values.at(-1)?.[0] ?? 0;
  const usual = createMemo(() => { const all = [...numbers()].sort((a, b) => a - b); return all[Math.floor(all.length / 2)] ?? null; });
  const highest = createMemo(() => numbers().reduce<number | null>((most, value) => Math.max(most ?? value, value), null));
  const x = (time: number) => WIDTH - ((last() - time) / props.span) * WIDTH;
  const y = (value: number) => (HEIGHT - 2 - (value / Math.max(highest() ?? 0, Number.MIN_VALUE)) * (HEIGHT - 8)).toFixed(1);
  const path = () => props.values.map(([time, value], at) => `${at === 0 ? "M" : "L"}${x(time).toFixed(1)} ${y(value)}`).join("");
  /** The value under the mouse. */
  const here = () => { const at = mouse(); return at === undefined ? undefined : props.values.reduce<Graph["values"][number] | undefined>((near, each) => (near && Math.abs(x(near[0]) - at) <= Math.abs(x(each[0]) - at) ? near : each), undefined); };
  const minutes = () => props.span / 60_000;
  return (
    <figure class="e-curve">
      <figcaption>{props.name}<b><Show when={here()} fallback={props.text(numbers().at(-1) ?? null)}>{(at) => `${props.text(at()[1])}, ${Math.round((last() - at()[0]) / 1000)} s ago`}</Show></b></figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={`${props.name}, the last ${minutes()} minutes`} onPointerMove={(event) => { const box = event.currentTarget.getBoundingClientRect(); setMouse(((event.clientX - box.left) / box.width) * WIDTH); }} onPointerLeave={() => setMouse(undefined)}>
        <Show when={usual() !== null}><path class="e-usual" d={`M0 ${y(usual()!)}H${WIDTH}`} /></Show>
        <path d={path()} />
      </svg>
      <small><span>{minutes()} minutes ago</span><span>Usual {props.text(usual())}, highest {props.text(highest())}</span><span>Now</span></small>
    </figure>
  );
}

/** The time of each step of the last press, from the input to the light. */
export function PressWay() {
  const { part } = useFabric();
  const { last } = part(createEngineDesk);
  return (
    <Show when={last()} fallback={<p class="e-line">Presses: none</p>}>
      {(now) => (
        <div class="e-way" role="group" aria-label="Last press">
          <p>{now().target} ({now().sender})<b>{now().took}</b></p>
          <ol><Index each={now().stages}>{(time, at) => <li style={{ "flex-grow": Math.max(time(), 0.01) }} data-step={at}><span>{STAGES[at]}</span><b>{timeText(time())}</b></li>}</Index></ol>
        </div>
      )}
    </Show>
  );
}

const frames = (count: number | undefined) => (count === undefined ? "Not known" : counted(count, "frame"));

/** All numbers of 1 part of the Engine map: what is wrong, what the engine measures there, and its load. */
export function PartDetails() {
  const { inView, io, live, part } = useFabric();
  const engine = part(createEngineDesk);
  engine.look();
  const at = engine.part;
  const wrong = () => engine.at(at());
  const members = createMemo(() => new Map(engine.members(at()).map((one) => [`${one.kind} ${one.number}`, one])));
  const keys = createMemo(() => [...members().keys()], [], { equals: (was, now) => was.length === now.length && was.every((key, at) => key === now[at]) });
  const Member = (props: { of: () => EnginePart | undefined }) => {
    // A row that goes away shows its last values.
    const one = createMemo<EnginePart>((was) => props.of() ?? was!);
    const isCurved = createMemo(() => engine.isPart(engine.curved(), one()));
    return <li><button type="button" aria-pressed={isCurved()} onClick={() => engine.pick(one())}><span>{engine.nameOf(one())}</span><b>{engine.does(one())}</b></button></li>;
  };
  const scripts = () => engine.scripts().filter(({ preview }) => at() === (preview ? "preview" : "light"));
  const isDevices = () => at() === "devices";
  /** A number that the engine does not have yet says nothing to the operator. */
  const readings = () => engine.readingsAt(at()).filter(({ value }) => value !== "none");
  const Readings = (props: { of: Reading[] }) => <Show when={props.of.length > 0}><dl><Index each={props.of}>{(reading) => <div><dt>{reading().name}</dt><dd>{reading().value}</dd></div>}</Index></dl></Show>;
  const outputs = () => io.outputs().filter(({ universes }) => universes.length > 0);
  return (
    <div class="e-details" data-part={at()}>
      <h3 data-lamp={engine.stateOf(at()).lamp}>{ABOUT[at()].name}<Show when={wrong().length === 0}><small>{engine.stateOf(at()).words}</small></Show></h3>
      <Facts of={[ABOUT[at()].does]} />
      <Show when={wrong().length > 0}><Errors of={wrong()} here /></Show>
      <Button kind="toggle" state={engine.isWhy() ? "on" : "off"} label="Why it is built this way" onPress={() => engine.setWhy(!engine.isWhy())} />
      <Show when={engine.isWhy()}><div class="e-why"><Facts of={[ABOUT[at()].why]} /></div></Show>
      <Curve {...engine.graph()} />
      <Readings of={readings().filter(({ isOfAll }) => isOfAll)} />
      <Show when={at() === "output"}><LoadLine /></Show>
      <Show when={members().size > 0}>
        <ul class="e-members" aria-label="Its parts">
          <Rows of={keys()} as="li">{(key) => <Member of={() => members().get(key)} />}</Rows>
        </ul>
        <Show when={engine.curve()}>{(curve) => <Curve {...curve()} />}</Show>
      </Show>
      <Show when={isDevices()}>
        <table class="f-table" aria-label="Outputs">
          <thead><tr><th>Output</th><th>Sent in the last second</th></tr></thead>
          <tbody><Index each={outputs()} fallback={<tr role="presentation"><td colspan="2">Outputs in use: none</td></tr>}>{(output) => <tr><td>{output().name}</td><td>{frames(engine.framesOf(output().number))}<Show when={output().rate}>{(rate) => <small>set to {rate()}</small>}</Show></td></tr>}</Index></tbody>
        </table>
      </Show>
      <Show when={at() === "desk" || at() === "output"}><h4>Last press</h4><PressWay /></Show>
      <Show when={at() === "show" ? engine.counts() : undefined}>{(counts) => <dl><div><dt>Fixtures</dt><dd>{counts().fixtures}</dd></div><div><dt>Groups</dt><dd>{counts().groups}</dd></div><div><dt>Cue stacks</dt><dd>{counts().stacks.toLocaleString("en")}</dd></div><div><dt>Pages</dt><dd>{counts().pages}</dd></div><div><dt>Show file</dt><dd>{engine.stored()}</dd></div></dl>}</Show>
      <Show when={at() === "widgets"}><dl><div><dt>In view</dt><dd>{inView().join(", ")}</dd></div></dl></Show>
      <Show when={at() === "values"}><dl><div><dt>Universes</dt><dd>{live().universes}</dd></div></dl></Show>
      <Show when={scripts().length > 0}>
        <table class="f-table" aria-label="Scripts">
          <thead><tr><th>Script</th><th>Missed frames in 1 second</th></tr></thead>
          <tbody><Index each={scripts()}>{(script) => <tr><td>{script().name}</td><td>{script().answers ? script().missed : "no answer"}</td></tr>}</Index></tbody>
        </table>
      </Show>
      <Show when={engine.workAt(at()).length > 0}>
        <table class="f-table" aria-label="Load">
          <thead><tr><th>Load</th><th>Usual</th><th>Longest</th></tr></thead>
          <tbody><Index each={engine.workAt(at())}>{(work) => <tr><td>{work().name}<small>Count: {work().count.toLocaleString("en")}{work().slow === undefined ? "" : ` · 95%: ${work().slow}`}</small></td><td>{work().usual}</td><td>{work().longest}</td></tr>}</Index></tbody>
        </table>
      </Show>
      <Readings of={readings().filter(({ isOfAll }) => !isOfAll)} />
    </div>
  );
}

export function EngineDetails() {
  return <View name="Engine details" reading=""><PartDetails /></View>;
}
