// All fixtures of the rig in 1 low strip, each as it is in this cue: its colour, moving with its FX, with an amber border for an FX. Empty: it is not in the cue.
import { createMemo, For, Show } from "solid-js";
import { Canvas } from "../Picture.jsx";
import { lightFor } from "../parts.jsx";
import { clock, show, stackOf, thing } from "../store.js";
import { COLUMNS, shownValues, winsOver } from "./model.js";
import { rig, tried } from "./edits.js";

/** The fixtures by their first group, else by their name, in the order of the patch: [{ name, lamps }]. Single fixtures are together at the end. */
export function stripOf() {
  const by = new Map();
  for (const f of show.fixtures) {
    const name = show.groups.find((g) => g.ids.includes(f.id))?.name ?? f.name.replace(/ \d+$/, "");
    if (!by.has(name)) by.set(name, []); by.get(name).push(f);
  }
  const all = [...by].map(([name, lamps]) => ({ name, lamps })), single = all.filter((g) => g.lamps.length === 1);
  return single.length < 2 ? all : [...all.filter((g) => g.lamps.length > 1), { name: "Other", named: true, lamps: single.flatMap((g) => g.lamps) }];
}
/** Where this cue and its cue stacks set a fixture: [{ from, values: [{ column, cell, over }] }]. `from`: "row 2", or the cue stack. */
function sourcesOf(contents, f) {
  const by = new Map();
  for (const column of COLUMNS) {
    const [top, ...rest] = contents.wins(f, column); if (!top?.row.cells[column]) continue;
    const from = top.stack ? top.stack.name : `row ${contents.rows.indexOf(top.row) + 1} of this cue`, cell = top.row.cells[column];
    if (!by.has(from)) by.set(from, []);
    by.get(from).push({ column, cell, over: rest.find((x) => x.row.cells[column] && winsOver(cell, x.row.cells[column])) });
  }
  return [...by].map(([from, values]) => ({ from, values }));
}
/** The sentence for 1 fixture: where its values come from and what they win over. */
export function lampSays(contents, id) {
  const f = thing(id), sources = sourcesOf(contents, f); if (!sources.length) return `${f.name} is not in this cue.`;
  return `${f.name}: ${sources.map(({ from, values }) => `${values.map((v) => (v.cell.fx ? `${v.cell.text} FX` : v.cell.text)).join(", ")} from ${from}`).join(", ")}.${sources.flatMap((s) => s.values).filter((v) => v.over).map((v) => ` ${v.cell.text} wins over ${v.over.row.cells[v.column].text} from ${v.over.stack?.name ?? "another row"}.`).join("")}`;
}

/** `L`: from useLines, the strip is line 0. `marked()`: the fixtures of the line that he points at, or null. */
export function Strip(p) {
  const contents = () => p.view.contents();
  // The preview of a choice shows here too.
  const values = createMemo(() => shownValues(rig, stackOf, tried()?.cue ?? p.view.cue(), p.view.place()));
  const state = createMemo(() => new Map(show.fixtures.map((f) => { const cells = COLUMNS.map((c) => contents().wins(f, c)[0]?.row.cells[c]).filter(Boolean), fx = cells.filter((c) => c.fx); return [f.id, { in: cells.length > 0, fx: fx.length > 0, moves: fx.some((c) => c.column === "Position") }]; })));
  const Lamp = (q) => {
    const s = () => state().get(q.f.id) ?? {};
    const draw = (c, w, h) => {
      const x = lightFor(values(), clock.beats, false).find((y) => y.f.id === q.f.id); c.clearRect(0, 0, w, h); if (!x || !s().in) return;
      x.rgb.forEach((rgb, i) => { c.fillStyle = `rgb(${rgb.map((v) => Math.round(v * 255)).join(" ")})`; c.fillRect((i * w) / x.rgb.length, 0, w / x.rgb.length + 0.5, h); });
      if (s().moves) { const [pan, tilt] = x.ways[0]; c.beginPath(); c.arc(3 + (pan / 100) * (w - 6), h - 3 - (tilt / 100) * (h - 6), 2.5, 0, 7); c.fillStyle = "#fff"; c.fill(); c.strokeStyle = "#000"; c.stroke(); }
    };
    const n = () => (!q.named && q.f.name.match(/ (\d+)$/)?.[1]) || q.f.name, i = () => p.lamps.indexOf(q.f.id);
    return (<div class="st-lamp" data-named={n() === q.f.name ? "" : undefined} {...p.L.spot(0, i())} data-in={s().in ? "" : undefined} data-fx={s().fx ? "" : undefined} data-marked={p.marked()?.includes(q.f.id) ? "" : undefined} data-dim={p.marked() && !p.marked().includes(q.f.id) ? "" : undefined} data-lifted={p.L.lifted(q.f.id) ? "" : undefined}
      title={`${q.f.name}${s().in ? ". Drag it to another row" : ": not in this cue. Drag it to a row"}`} aria-label={lampSays(contents(), q.f.id)} onPointerDown={(ev) => p.L.drag(ev, q.f.id)}>
      <Canvas moves={() => s().in} key={() => [values(), s().in, s().moves]} draw={draw} /><b>{n()}</b></div>);
  };
  return (<div class="st-strip" role="row" data-line="0"><For each={p.groups}>{(g) => <span class="st-group"><small>{g.name}</small><span><For each={g.lamps}>{(f) => <Lamp f={f} named={g.named} />}</For></span></span>}</For>
    <Show when={!p.groups.length}><p class="b-none">No fixtures yet</p></Show></div>);
}
