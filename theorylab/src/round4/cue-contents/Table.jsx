// Version 2, Table: 1 line for each set of fixtures, and a column for Intensity, Colour, Position and Beam. A cell has the value, or the moving picture of the FX.
// Below the own lines: each cue stack that the cue plays, with what its cue does. What an own line wins over is under the value, and what loses is struck through.
import { createMemo, createSignal, For, Index, Show } from "solid-js";
import { frame } from "../keys.js";
import { nameOf } from "../model.js";
import { COLUMNS, lampsOf, orderSays, ADVANCE, ENDS } from "./model.js";
import * as e from "./edits.js";
import { Chip, KeyLine, Who } from "./parts.jsx";

/** The values of 1 cell as words. */
const says = (cell) => (!cell ? "no value" : cell.fx ? `${cell.text} FX, ${cell.sub}` : [cell.text, cell.sub].filter(Boolean).join(", "));
/** The name on the chip of a fixture: its number, or with fixtures of several names its last word too: "Aura 2". */
const short = (f, all) => { const base = (x) => x.name.replace(/ \d+$/, ""), [, n] = f.name.match(/ (\d+)$/) ?? []; return all.every((x) => base(x) === base(f)) ? n ?? f.name : [base(f).split(" ").at(-1), n].filter(Boolean).join(" "); };
const KEYS = {
  cell: [["⏎", "change"], ["0-9 a-z", "value, name"], ["⌫", "remove"], ["⌘C ⌘V", "set"], ["Esc", "back"]],
  who: [["⏎", "fixtures"], ["a-z", "name"], ["⌫", "remove set"], ["⌘C ⌘V", "set"], ["Esc", "back"]],
  add: [["⏎", "add"], ["a-z", "name"], ["⌘V", "paste set"], ["Esc", "back"]],
  stack: [["⏎", "open"], ["→", "how it goes on"], ["⌫", "take out"], ["Esc", "back"]],
  how: [["Arrows", "move"], ["⏎", "change"], ["Esc", "back"]],
  inside: [["⏎", "open the cue stack"], ["Arrows", "move"], ["Esc", "back"]],
};

export function Table(p) {
  const view = p.view, contents = view.contents; let root, want = "Intensity";
  // Each cue keeps its own mark, so he comes back to the same place.
  const [marks, setMarks] = createSignal({}), cur = () => marks()[view.cue().id] ?? { id: null, n: 0 };
  /** The lines from the top: the own sets, the line to add, then each cue stack with its sets. */
  const lines = createMemo(() => {
    const c = contents(), own = c.rows.map((row) => ({ kind: "row", id: row.id, row, cols: ["who", ...COLUMNS] }));
    return [...own, { kind: "add", id: "add", cols: ["who"] }, ...c.played.flatMap((x) => [{ kind: "stack", id: `s${x.stack.id}`, x, cols: ["who", "advance", "order", ...(x.how.order === "One time" ? ["end"] : [])] },
      ...x.rows.map((row) => ({ kind: "below", id: `b${x.stack.id}.${row.id}`, x, row, cols: ["who", ...COLUMNS] }))])];
  });
  /** The mark: its line, also after the sets changed, and its column. */
  const at = createMemo(() => {
    const list = lines(), was = cur(); let n = list.findIndex((l) => l.id === was.id); if (n < 0) n = list.findIndex((l) => l.kind === "row" && l.row.keys.includes(was.id)); if (n < 0) n = Math.min(was.n, list.length - 1);
    const cols = list[n].cols; return { n, col: cols.includes(was.col ?? "who") ? was.col ?? "who" : "who" };
  });
  const target = (n = at().n, col = at().col) => { const l = lines()[n];
    if (l.kind === "row") return col === "who" ? { row: l.row } : { row: l.row, column: col };
    if (l.kind === "add") return { add: true };
    return l.kind === "below" ? { inside: l.x.stack.id } : col === "who" ? { stack: l.x.stack.id } : { stack: l.x.stack.id, how: true }; };
  const put = (n, col) => setMarks({ ...marks(), [view.cue().id]: { id: lines()[n].id, n, col } });
  const go = (n, col) => { put(n, col); frame(root.querySelector("[data-cur]")); };
  const move = (way) => {
    const { n, col } = at(), l = lines()[n];
    if (way === "Up" || way === "Down") { const to = n + (way === "Up" ? -1 : 1); if (to < 0) return view.up(); if (to >= lines().length) return false; return go(to, lines()[to].cols.includes(want) ? want : "who"); }
    const i = l.cols.indexOf(col) + (way === "Left" ? -1 : 1); if (i < 0) return view.back(); if (i >= l.cols.length) return false; want = l.cols[i]; go(n, want);
  };
  const spot = (n, col) => { const mine = () => at().n === n() && at().col === col; return { role: "gridcell", tabindex: -1, get "data-k"() { return `${n()}:${col}`; }, get "data-cur"() { return mine() ? "" : undefined; }, get "data-item"() { return mine() ? "now" : ""; },
    onClick: () => { want = col; go(n(), col); if (lines()[n()].kind !== "below") view.enter(target(n(), col)); } }; };
  const focus = (ev) => { const k = ev.target.closest("[data-k]")?.dataset.k; if (!k) return; const [n, col] = k.split(":"); put(Number(n), col); };
  /** A fixture that he drags from its set to another one, or to the line that adds a set. */
  const drag = (ev, f, from) => { ev.preventDefault(); ev.stopPropagation(); const start = [ev.clientX, ev.clientY];
    addEventListener("pointerup", (u) => { if (Math.hypot(u.clientX - start[0], u.clientY - start[1]) < 8) return; const el = document.elementFromPoint(u.clientX, u.clientY), to = contents().rows.find((r) => r.id === el?.closest("[data-row]")?.dataset.row);
      if (to && to.id !== from.id) e.putIn(view.at(), to.keys, f.id); else if (el?.closest(".cc-add")) e.addRow(view.at(), f.id); }, { once: true }); };
  /** Under a value: what wins over it, or what it wins over. */
  const Fate = (q) => { const f = createMemo(() => { const got = contents().fate(q.row, q.col), other = (x) => says(x.cell) !== says(q.row.cells[q.col]); return { lost: got.lost.find(other), over: got.over.filter(other) }; }); return (<>
    <Show when={f().lost}>{(x) => <small class="cc-lost" data-all={x().all ? "" : undefined} title={`${x().name} wins: ${says(x().cell)}`}>{x().cell.text} wins{x().all ? "" : " on some"}</small>}</Show>
    <Show when={!f().lost && f().over[0]}>{(x) => <small class="cc-over" title={f().over.map((o) => `Wins over ${o.name}: ${says(o.cell)}`).join(". ")}>over <s>{x().cell.text}</s></small>}</Show></>); };
  /** The words for the place of the mark: who gives what, and who wins. */
  const why = createMemo(() => {
    const l = lines()[at().n], col = at().col; if (!l.row || col === "who") return "";
    const f = contents().fate(l.row, col), from = l.x ? l.x.stack.name : "this cue";
    if (!l.row.cells[col] && !f.over.length) return `${l.row.who}, ${col}: ${from} sets no value.`;
    return [`${l.row.who}, ${col}: ${says(l.row.cells[col])} from ${from}.`, ...f.lost.map((x) => `${x.name} wins with ${says(x.cell)}${x.all ? "" : ` on ${nameOf(x.fixtures)}`}.`), ...f.over.map((x) => `It wins over ${x.name} (${says(x.cell)}).`)].join(" ");
  });
  const Cells = (q) => <For each={COLUMNS}>{(col) => <div class="cc-cell" data-col={col} {...spot(q.n, col)} aria-label={`${col} of ${q.row.who}: ${says(q.row.cells[col])}`}><Chip cell={q.row.cells[col]} row={q.row} /><Fate row={q.row} col={col} /></div>}</For>;
  const Line = (q) => { const lamps = () => lampsOf(e.rig, q.row.keys).filter((f) => !f.group); return (
    <div class="cc-line" role="row" data-row={q.row.id} data-on={at().n === q.n() ? "" : undefined}>
      <div class="cc-cell cc-first" {...spot(q.n, "who")} aria-label={`Fixtures: ${q.row.who}`}><Who row={q.row} />
        <Show when={lamps().length > 1 && lamps().length <= 8}><span class="cc-lamps"><For each={lamps()}>{(f) => <i title={`${f.name}: drag it to another set`} onPointerDown={(ev) => drag(ev, f, q.row)} onClick={(ev) => ev.stopPropagation()}>{short(f, lamps())}</i>}</For></span></Show>
        <span class="cc-tools"><button type="button" tabindex="-1" aria-label={`Copy ${q.row.who}`} title="Copy this set (Command C)" onClick={(ev) => { ev.stopPropagation(); e.copyRow(view.at(), q.row); }}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 5h8v9H5zM3 11V2h8" /></svg></button><button type="button" tabindex="-1" aria-label={`Remove ${q.row.who}`} title="Remove this set (Backspace)" onClick={(ev) => { ev.stopPropagation(); e.removeRow(view.at(), q.row.keys); }}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg></button></span></div>
      <Cells n={q.n} row={q.row} />
    </div>); };
  const own = () => lines().filter((l) => l.kind === "row"), below = () => contents().played;
  /** The number of the first line of the block of each cue stack. */
  const first = (i) => own().length + 1 + below().slice(0, i).reduce((n, x) => n + 1 + x.rows.length, 0);
  const How = (q) => <div class="cc-cell cc-how" {...spot(q.n, q.col)} title={`${q.label} of ${q.name} in this cue`}><small>{q.label}</small><b>{q.value}</b></div>;
  return (
    <div class="cc-table" role="grid" aria-label="Contents of the cue" ref={root} on:keydown={(ev) => view.keys(ev, target(), move)} on:focusin={focus}>
      <div class="cc-scroll">
        <div class="cc-line cc-titles" role="row"><span role="columnheader">Fixtures</span><For each={COLUMNS}>{(c) => <span role="columnheader">{c}</span>}</For></div>
        <Index each={own()}>{(l, i) => <Line n={() => i} row={l().row} />}</Index>
        <div class="cc-line cc-add" role="row"><div class="cc-cell" {...spot(() => own().length, "who")}>+ Add fixtures or a cue stack</div><Show when={e.clip()}>{(c) => <button type="button" class="b-small" tabindex="-1" onClick={() => e.pasteRow(view.at())}>Paste {c().who}</button>}</Show></div>
        <Index each={below()}>{(x, i) => <div class="cc-block" style={{ "--depth": x().depth }}>
          <div class="cc-line cc-stack" role="row">
            <div class="cc-cell cc-first" {...spot(() => first(i), "who")} aria-label={`Plays the cue stack ${x().stack.name}. Press to open it`}><span class="cc-who"><b>Plays {x().stack.name}</b><small>cue {x().index + 1} of {x().stack.cues.length}: {x().cue.name}</small></span><span class="cc-open">Open ›</span></div>
            <How n={() => first(i)} col="advance" name={x().stack.name} label="Advance" value={x().how.advance ?? ADVANCE[0]} />
            <How n={() => first(i)} col="order" name={x().stack.name} label="Order" value={orderSays(x().how.order ?? "Loop")} />
            <Show when={x().how.order === "One time"}><How n={() => first(i)} col="end" name={x().stack.name} label="At the end" value={x().how.end ?? ENDS[0]} /></Show>
            <button type="button" class="cc-take" tabindex="-1" aria-label={`Take ${x().stack.name} out`} title="Take it out of this cue" onClick={() => e.removePlay(view.at(), x().stack.id)}>×</button>
          </div>
          <Index each={x().rows}>{(row, j) => <div class="cc-line" role="row" data-below>
            <div class="cc-cell cc-first" {...spot(() => first(i) + 1 + j, "who")}><Who row={row()} /></div>
            <Cells n={() => first(i) + 1 + j} row={row()} />
          </div>}</Index>
        </div>}</Index>
      </div>
      <Show when={why()}><p class="cc-why">{why()}</p></Show>
      <KeyLine of={KEYS[target().inside ? "inside" : target().add ? "add" : target().stack ? (target().how ? "how" : "stack") : target().column ? "cell" : "who"]} />
    </div>
  );
}
