import { createMemo, For, Index, Show } from "solid-js";
import { createEngineDesk } from "../fabric/engine";
import { ABOUT } from "../fabric/engine-map";
import { useFabric } from "../fabric/store";
import { View } from "../fabric/View";
import { STAGES, timeText } from "../incidents";
import { Faults } from "./Doctor";

const WIDTH = 300;
const HEIGHT = 60;
/** The values of the last 2 minutes, with a line at their middle value. */
function Curve(props: { name: string; values: readonly (readonly [number, number])[]; usual: number | null; text: (value: number | null) => string }) {
  const most = () => Math.max(...props.values.map(([, value]) => value), props.usual ?? 0, Number.MIN_VALUE);
  const y = (value: number) => (HEIGHT - 2 - (value / most()) * (HEIGHT - 8)).toFixed(1);
  const path = () => {
    const [[first] = [0]] = props.values;
    const [last] = props.values.at(-1) ?? [1];
    return props.values.map(([time, value], at) => `${at === 0 ? "M" : "L"}${(((time - first) / Math.max(1, last - first)) * WIDTH).toFixed(1)} ${y(value)}`).join("");
  };
  return (
    <figure class="e-curve">
      <figcaption>{props.name}<b>{props.text(props.values.at(-1)?.[1] ?? null)}</b></figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={`${props.name}, the last 2 minutes`}>
        <Show when={props.usual !== null}><path class="e-usual" d={`M0 ${y(props.usual!)}H${WIDTH}`} /></Show>
        <path d={path()} />
      </svg>
      <small><span>Usual {props.text(props.usual)}</span><span>Highest {props.values.length > 0 ? props.text(Math.max(...props.values.map(([, value]) => value))) : "none"}</span></small>
    </figure>
  );
}

/** The time of each step of the last press, from the input to the light. */
export function PressWay() {
  const { part } = useFabric();
  const { last } = part(createEngineDesk);
  return (
    <Show when={last()} fallback={<p class="e-line">No press yet. The next press shows here with the time of each step to the DMX output.</p>}>
      {(now) => (
        <div class="e-way" role="group" aria-label="Last press">
          <p>{now().target} ({now().sender})<b>{now().took}</b></p>
          <ol><Index each={now().stages}>{(time, at) => <li style={{ "flex-grow": Math.max(time(), 0.01) }} data-step={at}><span>{STAGES[at]}</span><b>{timeText(time())}</b></li>}</Index></ol>
        </div>
      )}
    </Show>
  );
}

const frames = (count: number | undefined) => (count === undefined ? "Not known" : `${count} ${count === 1 ? "frame" : "frames"}`);

/** All numbers of 1 part of the Engine map: what is wrong, what the engine measures there, and its load. */
export function PartDetails() {
  const { inView, io, live, part } = useFabric();
  const engine = part(createEngineDesk);
  engine.look();
  const at = engine.part;
  const wrong = () => engine.at(at());
  const members = createMemo(() => new Map(engine.members(at()).map((one) => [`${one.kind} ${one.number}`, one])));
  const scripts = () => engine.scripts().filter(({ preview }) => at() === (preview ? "preview" : "light"));
  const isDevices = () => at() === "devices";
  const outputs = () => io.outputs().filter(({ universes }) => universes.length > 0);
  return (
    <div class="e-details" data-part={at()}>
      <h3 data-lamp={engine.stateOf(at()).lamp}>{ABOUT[at()].name}<Show when={wrong().length === 0}><small>{engine.stateOf(at()).words}</small></Show></h3>
      <p>{ABOUT[at()].does}</p>
      <Show when={wrong().length > 0}><Faults of={wrong()} here /></Show>
      <Show when={engine.curve()}>{(curve) => <Curve {...curve()} />}</Show>
      <Show when={members().size > 0}>
        <ul class="e-members" aria-label="Its parts">
          <For each={[...members().keys()]}>
            {(key) => (
              <Show when={members().get(key)}>
                {(one) => <li><button type="button" aria-pressed={engine.isPart(engine.curved(), one())} onClick={() => engine.pick(one())}><span>{engine.nameOf(one())}</span><b>{engine.does(one())}</b></button></li>}
              </Show>
            )}
          </For>
        </ul>
      </Show>
      <Show when={isDevices()}>
        <table class="f-table" aria-label="Outputs">
          <thead><tr><th>Output</th><th>Sent in the last second</th></tr></thead>
          <tbody><Index each={outputs()} fallback={<tr role="presentation"><td colspan="2">No output is in use</td></tr>}>{(output) => <tr><td>{output().name}</td><td>{frames(engine.framesOf(output().number))}<small>set to {output().rate ?? "no rate"}</small></td></tr>}</Index></tbody>
        </table>
      </Show>
      <Show when={at() === "desk" || at() === "output"}><h4>Last press</h4><PressWay /></Show>
      <Show when={at() === "show" ? engine.counts() : undefined}>{(counts) => <dl><div><dt>Fixtures</dt><dd>{counts().fixtures}</dd></div><div><dt>Groups</dt><dd>{counts().groups}</dd></div><div><dt>Cue stacks</dt><dd>{counts().stacks}</dd></div><div><dt>Pages</dt><dd>{counts().pages}</dd></div><div><dt>Show file</dt><dd>{engine.stored()}</dd></div></dl>}</Show>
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
          <tbody><Index each={engine.workAt(at())}>{(work) => <tr><td>{work().name}<small>{work().count.toLocaleString("en")} {work().count === 1 ? "measurement" : "measurements"}.{work().slow === undefined ? "" : ` 95% took ${work().slow} or less.`}</small></td><td>{work().usual}</td><td>{work().longest}</td></tr>}</Index></tbody>
        </table>
      </Show>
      <Show when={engine.readingsAt(at()).length > 0}><dl><Index each={engine.readingsAt(at())}>{(reading) => <div><dt>{reading().name}</dt><dd>{reading().value}</dd></div>}</Index></dl></Show>
    </div>
  );
}

export function EngineDetails() {
  return <View name="Engine details" reading=""><PartDetails /></View>;
}
