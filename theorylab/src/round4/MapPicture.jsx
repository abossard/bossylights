// The picture of the parts of the desk and of the ways between them. The page Architecture explains with it, and the Engine map shows with it what happens now. The parts and the ways are in architecture.json, and their places are here.
import { createSignal, For, onCleanup, onMount } from "solid-js";
import data from "./architecture.json";
import "./map.css";

// Each place is in percent of the picture: [left, top, width, height]. `stage`: the light.
const AFTER = { widgets: [0.8, 6, 15.2, 24], fabric: [0.8, 39.5, 15.2, 21.5], controls: [0.8, 72, 15.2, 21.5], desk: [24.5, 6, 10, 87.5], show: [43, 6, 14, 24], values: [66, 6, 14, 24], preview: [43, 40.5, 14, 22], light: [66, 40.5, 14, 22], output: [43, 72, 37, 21.5], devices: [87.5, 72, 11.7, 21.5], stage: [87.5, 6, 11.7, 51] };
const PLACES = { after: AFTER, today: { ...AFTER, output: [43, 64, 37, 29], light: [63.5, 67, 15, 23], devices: [87.5, 64, 11.7, 29] }, now: { ...AFTER, devices: [87.5, 48, 11.7, 45.5], stage: [87.5, 6, 11.7, 30] } };
const ZONES = [["The window", 0, 3, 16.8, 63], ["The engine", 21.7, 3, 62.3, 95], ["Outside", 0, 70, 16.8, 28], ["Outside", 86.7, 3, 13.3, 95]];
// A way is a list of points and the place of its word.
const LINES = {
  "widgets>fabric": [[[8.4, 30], [8.4, 39.5]], [8.4, 34.7]], "fabric>desk": [[[16, 46], [24.5, 46]], [20.2, 46]], "desk>fabric": [[[24.5, 57], [16, 57]], [20.2, 57]], "controls>desk": [[[16, 83], [24.5, 83]], [20.2, 83]],
  "desk>show": [[[34.5, 18], [43, 18]], [38.7, 18]], "show>values": [[[57, 18], [66, 18]], [61.5, 18]], "values>output": [[[80, 18], [82, 18], [82, 78], [80, 78]], [82, 35.5]], "values>preview": [[[73, 30], [73, 35.5], [50, 35.5], [50, 40.5]], [61.5, 35.5]],
  "desk>output": [[[34.5, 83], [43, 83]], [38.7, 83]], "output>light": [[[73, 72], [73, 62.5]], [73, 67.4]], "preview>light": [[[57, 51.5], [66, 51.5]], [61.5, 51.5]], "preview>desk": [[[43, 51.5], [34.5, 51.5]], [38.7, 51.5]], "output>devices": [[[80, 87], [87.5, 87]], [83.8, 87]],
};
const LINES_TODAY = { ...LINES, "widgets>desk": [[[16, 11], [24.5, 11]], [20.2, 11]], "desk>widgets": [[[24.5, 26], [16, 26]], [20.2, 26]], "values>output": [[[80, 18], [82, 18], [82, 78], [80, 78]], [82, 47]] };

/** The part on this side of a part, for an arrow key. */
export function nextPart(id, key) {
  const mid = ([l, t, w, h]) => [l + w / 2, t + h / 2], from = mid(AFTER[id]), [i, way] = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [1, -1], ArrowDown: [1, 1] }[key];
  return data.future.parts.map((x) => { const to = mid(AFTER[x.id]), far = (to[i] - from[i]) * way; return [x.id, far > 4 ? far + 1.6 * Math.abs(to[1 - i] - from[1 - i]) : Infinity]; }).sort((x, y) => x[1] - y[1]).find((x) => x[1] < Infinity)?.[0];
}
/** 1 path with round corners, and the point of the arrow. */
function route(points, w, h) {
  const p = points.map(([x, y]) => [(x * w) / 100, (y * h) / 100]), n = p.length, r = 9, toward = (q, z, d) => { const l = Math.hypot(z[0] - q[0], z[1] - q[1]) || 1; return [q[0] + ((z[0] - q[0]) * d) / l, q[1] + ((z[1] - q[1]) * d) / l]; };
  let d = `M${p[0]}`; for (let i = 1; i < n - 1; i++) d += `L${toward(p[i], p[i - 1], r)}Q${p[i]} ${toward(p[i], p[i + 1], r)}`;
  const end = p[n - 1], back = toward(end, p[n - 2], 11), dx = (end[0] - back[0]) * 0.5, dy = (end[1] - back[1]) * 0.5; return { d: `${d}L${toward(end, p[n - 2], 9)}`, head: `M${end}L${[back[0] - dy, back[1] + dx]}L${[back[0] + dy, back[1] - dx]}Z` };
}
/** `colours`: of the 3 beams. */
function Stage(p) {
  return (<svg class="a-stage" viewBox="0 0 120 300" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
    <For each={["M22 44 4 262H58z", "M60 44 30 262H90z", "M98 44 62 262H116z"]}>{(d, i) => <path class="a-beam" fill={p.colours[i()]} d={d} />}</For>
    <path class="a-truss" d="M4 12H116M4 26H116M4 12 18 26 32 12 46 26 60 12 74 26 88 12 102 26 116 12" /><For each={[22, 60, 98]}>{(x) => <path class="a-lamp" d={`M${x - 6} 26h12v8l3 12h-18l3-12z`} />}</For><path class="a-truss" d="M2 262H118" />
  </svg>);
}
/** `mode`: "today", "after" or "now". `flows`: the ways. `box(id)`: what stands in a part. `look(id)`, `flow(id)`: the attributes of a part and of a way, and `flow("stage")` is the way of the light. `runs`: the presses that go through the picture now, each { id, way: ids of ways }. */
export function MapPicture(p) {
  const [size, setSize] = createSignal([0, 0]); let box; const w = () => size()[0], h = () => size()[1];
  onMount(() => { const eye = new ResizeObserver(() => setSize([box.clientWidth, box.clientHeight])); eye.observe(box); onCleanup(() => eye.disconnect()); });
  const places = () => PLACES[p.mode], place = ([l, t, wide, high]) => ({ left: `${l}%`, top: `${t}%`, width: `${wide}%`, height: `${high}%` }), lines = () => (p.mode === "today" ? LINES_TODAY : LINES), flat = (id) => { const q = lines()[id][0]; return q.length === 2 && q[0][1] === q[1][1]; };
  const up = () => { const [, top, , high] = places().stage; return [[93.4, places().devices[1]], [93.4, top + high + 1]]; }, way = (id) => route(id === "stage" ? up() : lines()[id][0], w(), h());
  const Arrow = (q) => <g {...p.flow(q.of)}><path class="a-way" d={way(q.of).d} /><path class="a-head" d={way(q.of).head} /></g>;
  return (<div class="a-picture" ref={box} data-mode={p.mode} data-marked={p.marked ? "" : undefined} onClick={(e) => e.target === box && p.onGround?.()}>
    <For each={ZONES}>{([name, ...where]) => <div class="a-zone" style={place(where)}><span>{name}</span></div>}</For>
    <svg class="a-lines" viewBox={`0 0 ${w() || 1} ${h() || 1}`} aria-hidden="true">
      <For each={p.flows}>{(f) => <Arrow of={f.id} />}</For><Arrow of="stage" />
      <For each={p.runs}>{(run) => <For each={run.way}>{(id, i) => <path class="a-run" pathLength="1" style={{ "--i": i() }} d={way(id).d} />}</For>}</For>
    </svg>
    <div class="a-light" style={place(places().stage)}><Stage colours={p.colours ?? ["#f2b705", "#ef3e7b", "#20b2c9"]} /><b>The light on the stage</b></div>
    <For each={data.future.parts}>{(x) => <button type="button" class="a-part" data-id={x.id} {...p.look(x.id)} style={place(places()[x.id])} onClick={() => p.onPart(x.id)}>{p.box(x.id)}</button>}</For>
    <For each={p.flows}>{(f) => <button type="button" class="a-word" {...p.flow(f.id)} data-flat={flat(f.id) ? "" : undefined} style={{ left: `${lines()[f.id][1][0]}%`, top: `${lines()[f.id][1][1]}%` }} disabled={!p.onFlow} aria-label={p.names ? `${p.names(f.from)} to ${p.names(f.to)}: ${f.word}` : undefined} onClick={() => p.onFlow?.(f.id)}>{f.word}</button>}</For>
    {p.children?.(w, h)}
  </div>);
}
