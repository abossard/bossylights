// Version 3, Layers: each set of fixtures is a layer. The sets of the cue are on top, the cue stacks that it plays are below. What is higher wins.
// Each layer has 1 box for each fixture of the cue, at the same place in each layer, so he sees which layers have the same fixtures.
// The line "Result" at the top has what each fixture does, and for the marked fixture: which layer wins and what is below it.
import { createMemo, createSignal, For, Index, Show } from "solid-js";
import { frame } from "../keys.js";
import { COLUMNS, lampsOf, orderSays, ADVANCE, ENDS } from "./model.js";
import * as e from "./edits.js";
import { Chip, KeyLine } from "./parts.jsx";
import "./layers.css";

/** The values of 1 cell as words. */
const says = (cell) => (!cell ? "no value" : cell.fx ? `${cell.text} FX, ${cell.sub}` : [cell.text, cell.sub].filter(Boolean).join(", "));
const RAINBOW = "linear-gradient(90deg, red, yellow, lime, cyan, blue, magenta)";
/** The colour of a box, as a CSS picture: the colour of its cell, darker with less intensity. */
const paint = (colour, intensity) => {
  if (colour?.fx) return RAINBOW;
  const c = `color-mix(in srgb, ${colour?.rgb ?? "var(--paper)"} ${intensity?.fx ? 100 : 25 + 0.75 * (intensity?.level ?? 100)}%, #1c1917)`;
  return `linear-gradient(${c}, ${c})`;
};
const KEYS = {
  stage: [["← →", "fixture"], ["⏎", "go to the set that wins"], ["Esc", "back"]],
  cell: [["⏎", "change"], ["0-9 a-z", "value, name"], ["⌫", "remove"], ["⌘C ⌘V", "set"], ["Esc", "back"]],
  who: [["⏎", "fixtures"], ["a-z", "name"], ["⌫", "remove set"], ["⌘C ⌘V", "set"], ["Esc", "back"]],
  add: [["⏎", "add"], ["a-z", "name"], ["⌘V", "paste set"], ["Esc", "back"]],
  stack: [["⏎", "open"], ["→", "how it goes on"], ["⌫", "take out"], ["Esc", "back"]],
  how: [["Arrows", "move"], ["⏎", "change"], ["Esc", "back"]],
  inside: [["⏎", "open the cue stack"], ["Arrows", "move"], ["Esc", "back"]],
};

export function Layers(p) {
  const view = p.view, contents = view.contents; let root, want = "Intensity";
  // Each cue keeps its own mark, so he comes back to the same place.
  const [marks, setMarks] = createSignal({}), cur = () => marks()[view.cue().id] ?? { id: null, n: 0 };
  /** Each fixture of the cue, with its place in the strip. The fixtures of 1 name are together, with a small space between 2 names. */
  const strip = createMemo(() => {
    const c = contents(), all = [...c.rows, ...c.played.flatMap((x) => x.rows)].flatMap((row) => lampsOf(e.rig, row.keys).filter((f) => !f.group)), names = new Map();
    // The order of the rig, so a fixture has about the same place in each cue.
    for (const f of [...new Map(all.map((f) => [f.id, f])).values()].sort((a, b) => a.id - b.id)) { const [, base, n] = f.name.match(/^(.*?)(?: (\d+))?$/); if (!names.has(base)) names.set(base, []); names.get(base).push({ f, n: Number(n ?? 0), text: n ?? base[0] }); }
    const lamps = [], runs = [], tracks = [];
    for (const [base, list] of names) {
      if (tracks.length) tracks.push("0.25rem");
      const label = base.split(" ").at(-1); runs.push({ label: label.length <= list.length * 2.8 ? label : "", from: tracks.length + 1, to: tracks.length + 1 + list.length });
      for (const lamp of list.sort((a, b) => a.n - b.n)) { tracks.push("minmax(0, 1.0625rem)"); lamps.push({ ...lamp, col: tracks.length }); }
    }
    return { lamps, runs, tracks: tracks.join(" ") };
  });
  /** The lines from the top: the result, the own sets, the line to add, then each cue stack with its sets. */
  const lines = createMemo(() => {
    const c = contents(), lamps = strip().lamps, own = c.rows.map((row) => ({ kind: "row", id: row.id, row, cols: ["who", ...COLUMNS] }));
    return [...(lamps.length ? [{ kind: "stage", id: "stage", cols: lamps.map((l) => String(l.f.id)) }] : []), ...own, { kind: "add", id: "add", cols: ["who"] },
      ...c.played.flatMap((x) => [{ kind: "stack", id: `s${x.stack.id}`, x, cols: ["who", "advance", "order", ...(x.how.order === "One time" ? ["end"] : [])] },
        ...x.rows.map((row) => ({ kind: "below", id: `b${x.stack.id}.${row.id}`, x, row, cols: ["who", ...COLUMNS] }))])];
  });
  /** The number of lines above the own sets. */
  const top = () => (lines()[0].kind === "stage" ? 1 : 0);
  /** The mark: its line, also after the sets changed, and its column. */
  const at = createMemo(() => {
    const list = lines(), was = cur(); let n = was.id === null ? top() : list.findIndex((l) => l.id === was.id);
    if (n < 0) n = list.findIndex((l) => l.kind === "row" && l.row.keys.includes(was.id)); if (n < 0) n = Math.min(was.n, list.length - 1);
    const cols = list[n].cols; return { n, col: cols.includes(was.col ?? "who") ? was.col ?? "who" : cols[0] };
  });
  const target = (n = at().n, col = at().col) => { const l = lines()[n];
    if (l.kind === "stage") return {};
    if (l.kind === "row") return col === "who" ? { row: l.row } : { row: l.row, column: col };
    if (l.kind === "add") return { add: true };
    return l.kind === "below" ? { inside: l.x.stack.id } : col === "who" ? { stack: l.x.stack.id } : { stack: l.x.stack.id, how: true }; };
  const put = (n, col) => setMarks({ ...marks(), [view.cue().id]: { id: lines()[n].id, n, col } });
  const go = (n, col) => { put(n, col); frame(root.querySelector("[data-cur]")); };
  const move = (way) => {
    const { n, col } = at(), l = lines()[n];
    if (way === "Up" || way === "Down") {
      const to = n + (way === "Up" ? -1 : 1); if (to < 0) return view.up(); if (to >= lines().length) return false;
      const next = lines()[to];
      // Up from a set goes to its first fixture in the result.
      if (next.kind === "stage") return go(to, String((l.row && lampsOf(e.rig, l.row.keys).find((f) => !f.group)?.id) || next.cols[0]));
      return go(to, next.cols.includes(want) ? want : "who");
    }
    const i = l.cols.indexOf(col) + (way === "Left" ? -1 : 1); if (i < 0) return view.back(); if (i >= l.cols.length) return false; if (l.kind !== "stage") want = l.cols[i]; go(n, l.cols[i]);
  };
  // ---- who wins
  /** Each setting of a fixture: the layers that set it, the one that wins first. */
  const layersOf = (f) => COLUMNS.map((column) => ({ column, list: contents().wins(f, column) })).filter((x) => x.list.length);
  const nameIn = (x) => (x.stack ? x.stack.name : "this cue");
  /** The words for 1 fixture of the result. */
  const whyFixture = (f) => [`${f.name}:`, ...layersOf(f).map(({ column, list: [first, ...rest] }) =>
    `${column} ${says(first.row.cells[column])} from ${nameIn(first)}${rest.length ? `. Below it: ${rest.map((x) => `${says(x.row.cells[column])} from ${nameIn(x)}`).join(", ")}` : ""}.`)].join("\n");
  /** How a layer does on 1 fixture: it wins all that it sets, it wins nothing, or a part. */
  const stateOf = (row, f) => {
    let mine = 0, lost = 0;
    for (const { column, list } of layersOf(f)) { const i = list.findIndex((x) => x.row === row); if (i < 0 || !row.cells[column]) continue; mine++; if (i) lost++; }
    return !lost ? "wins" : lost === mine ? "covered" : "part";
  };
  const toWinner = () => {
    const f = strip().lamps.find((l) => String(l.f.id) === at().col)?.f; if (!f) return;
    const got = layersOf(f), { column, list } = got.find((x) => x.column === "Colour") ?? got[0] ?? {}; if (!list) return;
    const n = lines().findIndex((l) => l.row === list[0].row); if (n >= 0) { want = column; go(n, column); }
  };
  const key = (ev) => {
    // In the result there is nothing to change: Enter goes to the set that wins.
    if (lines()[at().n].kind === "stage" && !ev.metaKey && !ev.ctrlKey && !ev.altKey && (["Enter", "Backspace", "Delete"].includes(ev.key) || (ev.key.length === 1 && ev.key !== " "))) {
      ev.preventDefault(); ev.stopPropagation(); if (ev.key === "Enter") toWinner(); return;
    }
    view.keys(ev, target(), move);
  };
  const spot = (n, col) => { const mine = () => at().n === n() && at().col === col; return { role: "gridcell", tabindex: -1, get "data-k"() { return `${n()}:${col}`; }, get "data-cur"() { return mine() ? "" : undefined; }, get "data-item"() { return mine() ? "now" : ""; },
    onClick: () => { if (lines()[n()].kind !== "stage") want = col; go(n(), col); if (!["below", "stage"].includes(lines()[n()].kind)) view.enter(target(n(), col)); } }; };
  const focus = (ev) => { const k = ev.target.closest("[data-k]")?.dataset.k; if (!k) return; const [n, col] = k.split(":"); put(Number(n), col); };
  /** A fixture that he drags from its set to another one, or to the line that adds a set. */
  const drag = (ev, f, from) => { ev.preventDefault(); ev.stopPropagation(); const start = [ev.clientX, ev.clientY];
    addEventListener("pointerup", (u) => { if (Math.hypot(u.clientX - start[0], u.clientY - start[1]) < 8) return; const el = document.elementFromPoint(u.clientX, u.clientY), to = contents().rows.find((r) => r.id === el?.closest("[data-row]")?.dataset.row);
      if (to && to.id !== from.id) e.putIn(view.at(), to.keys, f.id); else if (el?.closest(".cc-add")) e.addRow(view.at(), f.id); }, { once: true }); };
  /** 1 box for each fixture of the cue: filled where this layer has the fixture, striped where a higher layer wins. A press shows why. */
  const Strip = (q) => { const mine = createMemo(() => new Set(lampsOf(e.rig, q.row.keys).map((f) => f.id))); return (
    <span class="cl-strip" style={{ "grid-template-columns": strip().tracks }}><For each={strip().lamps}>{(l) => {
      const state = () => (mine().has(l.f.id) ? stateOf(q.row, l.f) : "out"), fx = () => COLUMNS.some((c) => q.row.cells[c]?.fx);
      const title = () => (state() === "out" ? `${l.f.name} is not in this set` : `${l.f.name}${state() === "covered" ? ": a higher layer wins" : state() === "part" ? ": a higher layer wins a part" : ""}${q.drags ? ". Drag it to another set" : ""}`);
      return <i class="cl-lamp" data-state={state()} data-fx={state() !== "out" && fx() ? "" : undefined} data-drags={q.drags && state() !== "out" ? "" : undefined} title={title()}
        style={{ "grid-column": l.col, "--own": paint(q.row.cells.Colour, q.row.cells.Intensity) }}
        onPointerDown={(ev) => { if (q.drags && state() !== "out") drag(ev, l.f, q.row); }} onClick={(ev) => { if (state() === "out") return; ev.stopPropagation(); go(0, String(l.f.id)); }}>{l.text}</i>; }}</For></span>); };
  const Result = () => (
    <div class="cl-layer cl-result" role="row">
      <div class="cl-head">
        <span class="cl-name"><b>Result</b><small>press a fixture: why</small></span>
        <span class="cl-tools" />
        <span class="cl-strip" style={{ "grid-template-columns": strip().tracks }}>
          <For each={strip().runs}>{(r) => <small style={{ "grid-column": `${r.from} / ${r.to}`, "grid-row": 1 }}>{r.label}</small>}</For>
          <For each={strip().lamps}>{(l) => { const got = createMemo(() => Object.fromEntries(layersOf(l.f).map((x) => [x.column, x.list[0].row.cells[x.column]])));
            return <i class="cc-cell cl-lamp" data-state="wins" data-fx={Object.values(got()).some((c) => c?.fx) ? "" : undefined} {...spot(() => 0, String(l.f.id))} title={whyFixture(l.f)} aria-label={whyFixture(l.f)}
              style={{ "grid-column": l.col, "grid-row": 2, "--own": paint(got().Colour, got().Intensity) }}>{l.text}</i>; }}</For>
        </span>
      </div>
    </div>);
  /** Under a value: what wins over it, or what it wins over. */
  const Fate = (q) => { const f = createMemo(() => { const got = contents().fate(q.row, q.col), other = (x) => says(x.cell) !== says(q.row.cells[q.col]); return { lost: got.lost.find(other), over: got.over.filter(other) }; }); return (<>
    <Show when={f().lost}>{(x) => <small class="cc-lost" data-all={x().all ? "" : undefined} title={`${x().name} wins: ${says(x().cell)}`}>{x().cell.text} wins{x().all ? "" : " on some"}</small>}</Show>
    <Show when={!f().lost && f().over[0]}>{(x) => <small class="cc-over" title={f().over.map((o) => `Wins over ${o.name}: ${says(o.cell)}`).join(". ")}>over <s>{x().cell.text}</s></small>}</Show></>); };
  const Layer = (q) => (
    <div class="cl-layer" role="row" data-row={q.below ? undefined : q.row.id} data-below={q.below ? "" : undefined} data-on={at().n === q.n() ? "" : undefined}>
      <div class="cc-cell cl-head" {...spot(q.n, "who")} aria-label={`Fixtures: ${q.row.who}`}>
        <span class="cl-name"><b>{q.row.who}</b></span>
        <span class="cl-tools"><Show when={!q.below}><button type="button" tabindex="-1" aria-label={`Copy ${q.row.who}`} title="Copy this set (Command C)" onClick={(ev) => { ev.stopPropagation(); e.copyRow(view.at(), q.row); }}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 5h8v9H5zM3 11V2h8" /></svg></button><button type="button" tabindex="-1" aria-label={`Remove ${q.row.who}`} title="Remove this set (Backspace)" onClick={(ev) => { ev.stopPropagation(); e.removeRow(view.at(), q.row.keys); }}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg></button></Show></span>
        <Strip row={q.row} drags={!q.below} />
      </div>
      <div class="cl-fields"><For each={COLUMNS}>{(col) => <div class="cc-cell" data-col={col} {...spot(q.n, col)} aria-label={`${col} of ${q.row.who}: ${says(q.row.cells[col])}`} title={col}>
        <Show when={q.row.cells[col]} fallback={<small class="cl-unset">{q.below ? col : `+ ${col}`}</small>}><Chip cell={q.row.cells[col]} row={q.row} /></Show><Fate row={q.row} col={col} /></div>}</For></div>
    </div>);
  const own = () => lines().filter((l) => l.kind === "row"), below = () => contents().played;
  /** The number of the first line of the block of each cue stack. */
  const first = (i) => top() + own().length + 1 + below().slice(0, i).reduce((n, x) => n + 1 + x.rows.length, 0);
  const How = (q) => <div class="cc-cell cc-how" {...spot(q.n, q.col)} title={`${q.label} of ${q.name} in this cue`}><small>{q.label}</small><b>{q.value}</b></div>;
  /** The words for the place of the mark. */
  const why = createMemo(() => {
    const l = lines()[at().n], col = at().col;
    if (l.kind === "stage") { const f = strip().lamps.find((x) => String(x.f.id) === col)?.f; return f ? whyFixture(f) : ""; }
    if (!l.row || col === "who") return "";
    const f = contents().fate(l.row, col), from = l.x ? l.x.stack.name : "this cue";
    if (!l.row.cells[col] && !f.over.length) return `${l.row.who}, ${col}: ${from} sets no value.`;
    return [`${l.row.who}, ${col}: ${says(l.row.cells[col])} from ${from}.`, ...f.lost.map((x) => `${x.name} wins with ${says(x.cell)}${x.all ? "" : " on some of them"}.`), ...f.over.map((x) => `It wins over ${x.name} (${says(x.cell)}).`)].join(" ");
  });
  return (
    <div class="cc-table cl-layers" role="grid" aria-label="Contents of the cue" ref={root} on:keydown={key} on:focusin={focus}>
      <div class="cc-scroll">
        <Show when={strip().lamps.length}><Result /></Show>
        <Show when={below().length && own().length}><p class="cl-level">This cue: it wins over what is below</p></Show>
        <Index each={own()}>{(l, i) => <Layer n={() => top() + i} row={l().row} />}</Index>
        <div class="cc-line cc-add" role="row"><div class="cc-cell" {...spot(() => top() + own().length, "who")}>+ Add fixtures or a cue stack</div><Show when={e.clip()}>{(c) => <button type="button" class="b-small" tabindex="-1" onClick={() => e.pasteRow(view.at())}>Paste {c().who}</button>}</Show></div>
        <Show when={below().length}><p class="cl-level">Below: cue stacks</p></Show>
        <Index each={below()}>{(x, i) => <div class="cc-block cl-block" style={{ "--depth": x().depth }}>
          <div class="cc-line cc-stack" role="row">
            <div class="cc-cell cc-first" {...spot(() => first(i), "who")} aria-label={`Plays the cue stack ${x().stack.name}. Press to open it`}><span class="cc-who"><b>Plays {x().stack.name}</b><small>cue {x().index + 1} of {x().stack.cues.length}: {x().cue.name}</small></span><span class="cc-open">Open ›</span></div>
            <How n={() => first(i)} col="advance" name={x().stack.name} label="Advance" value={x().how.advance ?? ADVANCE[0]} />
            <How n={() => first(i)} col="order" name={x().stack.name} label="Order" value={orderSays(x().how.order ?? "Loop")} />
            <Show when={x().how.order === "One time"}><How n={() => first(i)} col="end" name={x().stack.name} label="At the end" value={x().how.end ?? ENDS[0]} /></Show>
            <button type="button" class="cc-take" tabindex="-1" aria-label={`Take ${x().stack.name} out`} title="Take it out of this cue" onClick={() => e.removePlay(view.at(), x().stack.id)}>×</button>
          </div>
          <Index each={x().rows}>{(row, j) => <Layer n={() => first(i) + 1 + j} row={row()} below />}</Index>
        </div>}</Index>
      </div>
      <Show when={why()}><p class="cc-why cl-why">{why()}</p></Show>
      <KeyLine of={KEYS[lines()[at().n].kind === "stage" ? "stage" : target().inside ? "inside" : target().add ? "add" : target().stack ? (target().how ? "how" : "stack") : target().column ? "cell" : "who"]} />
    </div>
  );
}
