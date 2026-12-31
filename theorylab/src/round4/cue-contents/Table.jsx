// A, Table: 1 line for each row of the cue, and a column for Intensity, Colour, Position and Beam. A cell has the value, or the moving picture of the FX.
// Below the own rows: each cue stack that the cue plays, with the rows of its cue. In a cell: what it wins over, or what wins over it.
import { createMemo, For, Index, Show } from "solid-js";
import { cellSays, COLUMNS, lampsOf } from "./model.js";
import * as e from "./edits.js";
import { useLines } from "./lines.js";
import { Chip, COPY, CROSS, Fate, fateOf, KeyLine, StackLine, stackWords, Tool, Who } from "./parts.jsx";

/** The name on the chip of a fixture: its number, or with fixtures of several names its last word too: "Aura 2". */
const short = (f, all) => { const base = (x) => x.name.replace(/ \d+$/, ""), [, n] = f.name.match(/ (\d+)$/) ?? []; return all.every((x) => base(x) === base(f)) ? n ?? f.name : [base(f).split(" ").at(-1), n].filter(Boolean).join(" "); };
const WORDS = [{ w: "who" }, ...COLUMNS.map((c) => ({ w: c, column: c }))];

export function Table(p) {
  const view = p.view, contents = view.contents; let root;
  const lines = createMemo(() => {
    const c = contents(), own = c.rows.map((row) => ({ kind: "row", id: row.id, row, words: WORDS }));
    return [...own, { kind: "add", id: "add", words: [{ w: "who" }] }, ...c.played.flatMap((x) => [{ kind: "stack", id: `s${x.stack.id}`, x, words: stackWords(x) },
      ...x.rows.map((row) => ({ kind: "below", id: `b${x.stack.id}.${row.id}`, x, row, words: WORDS }))])];
  });
  const L = useLines(view, lines, () => root);
  /** A column that no line uses is narrow. */
  const columns = () => COLUMNS.map((column) => (lines().some((l) => l.row?.cells[column]) ? "minmax(0, 1fr)" : "3.5rem")).join(" ");
  // What wins over a value has a line of its own below the row, from its column to the right end.
  const Cells = (q) => (<>
    <For each={COLUMNS}>{(column, i) => <div class="cc-word cc-cell" data-column={column} data-lost={fateOf(contents(), q.row, column).lost?.all ? "" : undefined} {...L.spot(q.n, i() + 1)} aria-label={`${column} of ${q.row.who}: ${cellSays(q.row.cells[column])}`}><Chip cell={q.row.cells[column]} row={q.row} /><Fate part="over" contents={contents()} row={q.row} column={column} /></div>}</For>
    <For each={COLUMNS}>{(column, i) => <Fate part="lost" style={{ "grid-column": `${i() + 2} / -1` }} contents={contents()} row={q.row} column={column} />}</For>
  </>);
  const Row = (q) => {
    const lamps = () => lampsOf(e.rig, q.row.keys).filter((f) => !f.group);
    return (<div class="cc-line" role="row" data-line={q.n()} data-row={q.below ? undefined : q.row.id} data-below={q.below ? "" : undefined} data-on={L.at().n === q.n() ? "" : undefined} data-goal={L.goal(q.id) ? "" : undefined}>
      <div class="cc-word cc-first" {...L.spot(q.n, 0)} aria-label={`Fixtures: ${q.row.who}`}><Who row={q.row} />
        <Show when={!q.below && lamps().length > 1 && lamps().length <= 8}><span class="cc-lamps"><For each={lamps()}>{(f) => <i title={`${f.name}: drag it to another row`} data-lifted={L.lifted(f.id) ? "" : undefined} onPointerDown={(ev) => L.drag(ev, f.id)} onClick={(ev) => ev.stopPropagation()}>{short(f, lamps())}</i>}</For></span></Show>
        <Show when={!q.below}><span class="cc-tools"><Tool label={`Copy ${q.row.who}`} title="Copy this row (Command C)" d={COPY} run={() => e.copyRow(view.at(), q.row)} /><Tool label={`Remove ${q.row.who}`} title="Remove this row (Backspace)" d={CROSS} run={() => e.removeRow(view.at(), q.row.keys)} /></span></Show></div>
      <Cells n={q.n} row={q.row} />
    </div>);
  };
  const own = createMemo(() => lines().filter((l) => l.kind === "row")), below = () => contents().played;
  return (
    <div class="cc-table" role="grid" aria-label="Contents of the cue" ref={root} style={{ "--columns": columns() }} on:keydown={L.keys} on:focusin={L.focus}>
      <div class="cc-scroll">
        <div class="cc-line cc-titles" role="row"><span role="columnheader">Fixtures</span><For each={COLUMNS}>{(c) => <span role="columnheader">{c}</span>}</For></div>
        <Index each={own()}>{(l, i) => <Row n={() => i} id={l().id} row={l().row} />}</Index>
        <div class="cc-add" role="row" data-line={own().length} data-goal={L.goal("add") ? "" : undefined}><div class="cc-word" {...L.spot(() => own().length, 0)}>+ Add fixtures or a cue stack</div><Show when={e.clip()}>{(c) => <button type="button" class="b-small" tabindex="-1" onClick={() => e.pasteRow(view.at())}>Paste {c().who}</button>}</Show></div>
        <Index each={below()}>{(x) => <div class="cc-block" style={{ "--depth": x().depth }}>
          <StackLine n={() => L.no(`s${x().stack.id}`)} x={x()} spot={L.spot} remove={() => e.removePlay(view.at(), x().stack.id)} />
          <Index each={x().rows}>{(row) => <Row n={() => L.no(`b${x().stack.id}.${row().id}`)} row={row()} below />}</Index>
        </div>}</Index>
      </div>
      <Show when={L.movingSays()}><p class="cc-why" role="status">{L.movingSays()}</p></Show>
      <KeyLine of={L.hint()} />
    </div>
  );
}
