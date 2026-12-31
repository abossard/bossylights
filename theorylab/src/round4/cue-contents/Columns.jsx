// Version 5, Columns: from left to right, as in the Finder. The cue list of the widget is the column of the cue stack. The first column here has the sets and
// the cue stacks of the cue. Each next column has what is in the marked line: a set has its values, a value has its choices, a cue stack has its cues and how
// it goes on, and a cue has its sets again. The right arrow goes in, the left arrow goes back. Only the columns that fit are shown.
import { createMemo, createSignal, For, Index, Match, onCleanup, onMount, Show, Switch } from "solid-js";
import { frame } from "../keys.js";
import { newGesture, stackOf } from "../store.js";
import { nameOf } from "../model.js";
import { ADVANCE, COLUMNS, contentsOf, ENDS, fxIn, lampsOf, orderSays } from "./model.js";
import { choicesOf } from "./choices.js";
import * as e from "./edits.js";
import { Chip, KeyLine, Who } from "./parts.jsx";
import "./columns.css";

const PROPS = ["who", ...COLUMNS], named = (column) => (column === "who" ? "Fixtures" : column);
const says = (cell) => (!cell ? "no value" : cell.fx ? `${cell.text} FX, ${cell.sub}` : [cell.text, cell.sub].filter(Boolean).join(", "));
const short = (f, all) => { const base = (x) => x.name.replace(/ \d+$/, ""), [, n] = f.name.match(/ (\d+)$/) ?? []; return all.every((x) => base(x) === base(f)) ? n ?? f.name : [base(f).split(" ").at(-1), n].filter(Boolean).join(" "); };
/** The rows that win over 1 value of a row, and the rows that it wins over. */
const fateOf = (contents, row, column) => { const got = contents.fate(row, column), other = (x) => says(x.cell) !== says(row.cells[column]); return { lost: got.lost.find(other), over: got.over.filter(other) }; };
const KEYS = {
  row: [["→ ⏎", "into the set"], ["a-z", "name"], ["⌫", "remove set"], ["⌘C ⌘V", "set"], ["← Esc", "back"]],
  prop: [["→ ⏎", "choices"], ["0-9 a-z", "value, name"], ["⌫", "remove"], ["⌘C ⌘V", "set"], ["← Esc", "back"]],
  choice: [["Arrows", "move"], ["⏎", "set"], ["0-9 a-z", "search"], ["← Esc", "back"]],
  add: [["→ ⏎", "choices"], ["a-z", "name"], ["⌘V", "paste set"], ["← Esc", "back"]],
  stack: [["→ ⏎", "open"], ["⌫", "take out"], ["← Esc", "back"]],
  cue: [["→ ⏎", "open"], ["← Esc", "back"]],
  how: [["→ ⏎", "choices"], ["a-z", "name"], ["← Esc", "back"]],
  take: [["⏎ ⌫", "take out"], ["← Esc", "back"]],
};

// ---- the columns. `L` is the cue of a column: { at, cue, place, contents, depth }
const cueColumn = (L) => ({ kind: "cue", L, title: L.depth ? `Cue: ${L.cue.name}` : "In this cue", items: [...L.contents.rows.map((row) => ({ kind: "row", key: `r${row.id}`, row })), { kind: "add", key: "add" },
  ...L.contents.played.filter((x) => !x.depth).map((x) => ({ kind: "stack", key: `s${x.stack.id}`, x }))] });
const propColumn = (L, row, want) => { const fx = fxIn(row.part)?.[0].slice(1); return { kind: "prop", L, title: row.who, start: PROPS.indexOf(fx === "Script" ? "Colour" : fx ?? want ?? "Intensity"), items: PROPS.map((column) => ({ kind: "prop", key: column, row, column })) }; };
const stackColumn = (L, x) => ({ kind: "stack", L, x, title: x.stack.name, start: x.index, items: [...x.stack.cues.map((c, i) => ({ kind: "cue", key: `c${c.id}`, c, i, x })),
  { kind: "how", key: "Advance", value: x.how.advance ?? ADVANCE[0], x }, { kind: "how", key: "Order", value: orderSays(x.how.order ?? "Loop"), x },
  ...(x.how.order === "One time" ? [{ kind: "how", key: "At the end", value: x.how.end ?? ENDS[0], x }] : []), { kind: "take", key: "take", x }] });
function choiceColumn(L, q, title, text = "", section) {
  const view = { at: () => L.at, contents: () => L.contents, cue: () => L.cue };
  const items = choicesOf(view, q, text).filter((o) => !section || o.section === section).map((o) => ({ kind: "choice", key: `${o.section}|${o.label}`, o }));
  return { kind: "choice", L, title: text ? `Search "${text}"` : title, start: text ? 0 : Math.max(0, items.findIndex((x) => x.o.on)), items };
}
/** The cue `cue` of a cue stack inside `up`. The sets of the cue that runs inside are those of `up`, so what wins over them shows too. */
function inside(up, x, cue) {
  const at = { stack: x.stack.id, cue: cue.id }, place = up.place?.inner?.[x.stack.id] ?? undefined, own = contentsOf(e.rig, stackOf, cue, place);
  return { at, cue, place, depth: up.depth + 1, contents: cue.id === x.cue.id ? { ...own, rows: x.rows, fate: up.contents.fate } : own };
}
/** The column of what is in this line, or null. */
function childOf(col, item, want, text) {
  const L = col.L;
  if (item.kind === "row") return propColumn(L, item.row, want);
  if (item.kind === "add") return choiceColumn(L, { kind: "add" }, "Add", text);
  if (item.kind === "stack") return stackColumn(L, item.x);
  if (item.kind === "prop") return choiceColumn(L, item.column === "who" ? { kind: "who", row: item.row.id } : { kind: "cell", row: item.row.id, column: item.column }, named(item.column), text);
  if (item.kind === "cue") return cueColumn(inside(L, item.x, item.c));
  if (item.kind === "how") return choiceColumn(L, { kind: "how", stack: item.x.stack.id }, item.key, text, item.key);
  return null;
}
/** The line of a column that is marked: the same line, also after the sets changed, else the same place. */
function lineOf(col, was) {
  if (!was) return Math.max(0, col.start ?? 0);
  let n = col.items.findIndex((x) => x.key === was.key); if (n < 0) n = col.items.findIndex((x) => x.row && x.row.keys.includes(String(was.key).slice(1)));
  return n < 0 ? Math.max(0, Math.min(was.n, col.items.length - 1)) : n;
}

export function Columns(p) {
  const view = p.view; let root;
  // Each cue keeps its own mark: { col, sel: [{ key, n }], search: { col, from, text }, want }
  const [marks, setMarks] = createSignal({}), [fit, setFit] = createSignal(3);
  const state = () => marks()[view.cue().id] ?? { col: 0, sel: [] };
  const save = (more) => setMarks({ ...marks(), [view.cue().id]: { ...state(), ...more } });
  const cols = createMemo(() => {
    if (!view.cue()) return [];
    const m = state(), out = [cueColumn({ at: view.at(), cue: view.cue(), place: view.place(), contents: view.contents(), depth: 0 })];
    for (let i = 0; i <= m.col && out[i]; i++) {
      const col = out[i]; col.n = lineOf(col, m.sel[i]); const item = col.items[col.n]; if (!item) break;
      const next = childOf(col, item, m.want, m.search?.col === i + 1 ? m.search.text : ""); if (next) out.push(next);
    }
    return out;
  });
  const active = () => { const i = Math.min(state().col, cols().length - 1); return i > 0 && cols()[i].n === undefined ? i - 1 : i; };
  const start = () => Math.max(0, Math.min(cols().length - 1, active() + (fit() > 1 ? 1 : 0)) - fit() + 1);
  const focus = () => { const el = root.querySelector("[data-cur]"); if (el) frame(el); };
  /** The mark for column `i`, line `n`. The lines left of it stay. */
  const mark = (i, n, more) => { const left = cols().slice(0, i).map((c) => ({ key: c.items[c.n].key, n: c.n })), item = cols()[i].items[n]; save({ col: i, sel: [...left, { key: item?.key, n }], ...(item?.kind === "prop" && item.column !== "who" ? { want: item.column } : {}), ...more }); };
  const go = (i, n, more) => { mark(i, n, more); focus(); };
  const into = (i) => { const next = cols()[i + 1]; if (!next?.items.length) return false; go(i + 1, Math.max(0, next.start ?? 0)); };
  const left = (i) => { const s = state().search; if (s) { save({ col: s.from, search: null }); return focus(); } if (i > 0) return go(i - 1, cols()[i - 1].n); return view.back(); };
  const pick = (item) => { const s = state().search; newGesture(); item.o.run(); if (s) save({ col: s.from, search: null }); queueMicrotask(focus); };
  const takeOut = (L, x) => { newGesture(); e.removePlay(L.at, x.stack.id); };
  const press = (i, n) => { const item = cols()[i].items[n]; go(i, n, { search: null }); if (item.kind === "choice") pick(item); else if (item.kind === "stack") into(i); else if (item.kind === "take") takeOut(cols()[i].L, item.x); };

  /** The arrows in a column of choices go by the place on the screen. Left of the first choice of a line is the column before. */
  const inChoices = (way, i) => {
    const all = [...root.querySelectorAll(`[data-column="${i}"] [data-k]`)], here = all[cols()[i].n]; if (!here) return way === "Left" ? left(i) : false;
    const line = all.filter((x) => Math.abs(x.offsetTop - here.offsetTop) < 4), at = line.indexOf(here), to = (x) => go(i, all.indexOf(x));
    if (way === "Left") return at > 0 ? to(line[at - 1]) : left(i);
    if (way === "Right") return at + 1 < line.length ? to(line[at + 1]) : false;
    const down = way === "Up" ? -1 : 1, far = (x) => { const d = (x.offsetTop - here.offsetTop) * down; return d > 4 ? d * 100 + Math.abs(x.offsetLeft - here.offsetLeft) : Infinity; };
    const best = all.map((x) => [far(x), x]).filter(([d]) => d < Infinity).sort((a, b) => a[0] - b[0])[0]; if (best) to(best[1]);
  };
  const move = (way) => {
    const i = active(), col = cols()[i];
    if (col.kind === "choice") return inChoices(way, i);
    if (way === "Left") return left(i);
    if (way === "Right") return into(i);
    const to = col.n + (way === "Up" ? -1 : 1);
    if (to < 0) return i ? undefined : view.up();
    if (to >= col.items.length) return i ? undefined : false;
    go(i, to, { search: null });
  };
  const remove = () => {
    const i = active(), col = cols()[i], item = col.items[col.n], at = col.L.at, s = state().search;
    if (s) { const text = s.text.slice(0, -1); if (!text) return left(i); save({ search: { ...s, text }, sel: state().sel.slice(0, i) }); return queueMicrotask(focus); }
    if (col.kind === "choice") return left(i);
    if (item.kind === "row") e.removeRow(at, item.row.keys);
    else if (item.kind === "prop") { if (item.column === "who") e.removeRow(at, item.row.keys); else if (item.row.cells[item.column]?.fx) e.toFixed(at, item.row.keys); else e.clearCell(at, item.row.keys, item.column); }
    else if (item.kind === "stack" || item.kind === "take") takeOut(col.L, item.x);
  };
  /** A typed letter or number searches in the choices of the marked line. */
  const type = (text) => {
    let i = active(); const s = state().search, col = cols()[i], item = col.items[col.n];
    if (s) save({ search: { ...s, text: s.text + text }, sel: state().sel.slice(0, i) });
    else if (col.kind === "choice") save({ search: { col: i, from: i - 1, text }, sel: state().sel.slice(0, i) });
    else {
      if (item.kind === "cue" || item.kind === "take") return;
      let n = col.n; if (item.kind === "stack") n = col.items.findIndex((x) => x.kind === "add");
      mark(i, n);
      const from = i; if (item.kind === "row") { mark(i + 1, 0); i++; }
      save({ col: i + 1, search: { col: i + 1, from, text }, sel: cols().slice(0, i + 1).map((c) => ({ key: c.items[c.n].key, n: c.n })) });
    }
    queueMicrotask(focus);
  };
  const keys = (ev) => {
    const cmd = ev.metaKey || ev.ctrlKey, k = ev.key, col = cols()[active()], item = col.items[col.n];
    if (cmd && k.toLowerCase() === "c" && item?.row) e.copyRow(col.L.at, item.row);
    else if (cmd && k.toLowerCase() === "v") { newGesture(); e.pasteRow(col.L.at); }
    else if (cmd || ev.altKey) return;
    else if (/^Arrow/.test(k)) { if (move(k.slice(5)) === false) return; }
    else if (k === "Enter") { if (item?.kind === "choice") pick(item); else if (item?.kind === "take") takeOut(col.L, item.x); else into(active()); }
    else if (k === "Escape") left(active());
    else if (k === "Backspace" || k === "Delete") { newGesture(); remove(); }
    else if (k.length === 1 && (k !== " " || state().search)) type(k);
    else return;
    ev.preventDefault(); ev.stopPropagation();
  };
  // Keys that come from outside, for example from "Next cue", go to the marked line. The desk can also move them to another line: the mark goes there.
  const focused = (ev) => {
    const k = ev.target.dataset.k; if (!k) return; const [i, n] = k.split(":").map(Number); if (i === active() && n === cols()[i].n) return;
    if (root.contains(ev.relatedTarget)) mark(i, n); else queueMicrotask(focus);
  };
  onMount(() => { const seen = new ResizeObserver(([x]) => setFit(Math.max(1, Math.floor(x.contentRect.width / 150)))); seen.observe(root); onCleanup(() => seen.disconnect()); });
  /** A fixture that he drags from its set to another one, or to the line that adds a set. */
  const drag = (ev, f, from, L) => { ev.preventDefault(); ev.stopPropagation(); const begin = [ev.clientX, ev.clientY];
    addEventListener("pointerup", (u) => { if (Math.hypot(u.clientX - begin[0], u.clientY - begin[1]) < 8) return; const el = document.elementFromPoint(u.clientX, u.clientY), to = L.contents.rows.find((r) => r.id === el?.closest("[data-set-row]")?.dataset.setRow);
      if (to && to.id !== from.id) e.putIn(L.at, to.keys, f.id); else if (el?.closest("[data-add]")) e.addRow(L.at, f.id); }, { once: true }); };
  const still = (ev) => ev.preventDefault(), act = (run) => (ev) => { ev.stopPropagation(); newGesture(); run(); };

  const Fate = (q) => { const f = createMemo(() => fateOf(q.L.contents, q.row, q.column)); return (<>
    <Show when={f().lost}>{(x) => <small class="ccm-lost" title={`${x().name} wins: ${says(x().cell)}`}>{x().cell.text} wins{x().all ? "" : " on some"}</small>}</Show>
    <Show when={!f().lost && f().over[0]}>{(x) => <small class="ccm-over" title={f().over.map((o) => `Wins over ${o.name}: ${says(o.cell)}`).join(". ")}>over <s>{x().cell.text}</s></small>}</Show></>); };
  /** The values of a set, side by side. `open`: a press on 1 value goes to its choices. */
  const Values = (q) => <span class="ccm-values"><For each={COLUMNS.filter((c) => q.row.cells[c])}>{(column) => <span class="ccm-value" data-value-of={column} title={`${column}: ${says(q.row.cells[column])}`}
    onClick={q.open && ((ev) => { ev.stopPropagation(); q.open(column); })}><Chip cell={q.row.cells[column]} row={q.row} /><Fate L={q.L} row={q.row} column={column} /></span>}</For></span>;

  // A line keeps 1 kind for its life, so its parts never read a line of another kind.
  const Line = (q) => {
    const it = createMemo((was) => (q.item().kind === q.kind ? q.item() : was), q.item()), col = q.col, i = q.i;
    const mine = () => active() === i() && col().n === q.n, picked = () => i() <= active() && col().n === q.n;
    const spot = { tabindex: -1, get "data-k"() { return `${i()}:${q.n}`; }, get "data-cur"() { return mine() ? "" : undefined; }, get "data-item"() { return mine() ? "now" : ""; }, get "data-picked"() { return picked() ? "" : undefined; }, onMouseDown: still, onClick: () => press(i(), q.n) };
    return (
      <Switch>
        <Match when={it().kind === "choice"}>
          <Show when={it().o.section !== col().items[q.n - 1]?.o?.section}><h5>{it().o.section}</h5></Show>
          <button type="button" {...spot} data-mark={mine() ? "" : undefined} data-fx={it().o.section.endsWith(" FX") ? "" : undefined} aria-pressed={!!it().o.on} aria-disabled={it().o.off ? "true" : undefined}
            data-swatch={it().o.swatch ? "" : undefined} style={it().o.swatch ? { "--own": it().o.swatch } : undefined}><b>{it().o.label}</b><Show when={it().o.sub && it().o.sub !== "FX"}><small>{it().o.sub}</small></Show></button>
        </Match>
        <Match when={it().kind === "row"}>
          <div class="ccm-line" {...spot} data-row={col().L.depth ? undefined : it().row.id} data-set-row={it().row.id}>
            <span class="ccm-head"><Who row={it().row} />
  <span class="ccm-tools"><button type="button" tabindex="-1" aria-label={`Copy ${it().row.who}`} title="Copy this set (Command C)" onMouseDown={still} onClick={act(() => e.copyRow(col().L.at, it().row))}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 5h8v9H5zM3 11V2h8" /></svg></button><button type="button" tabindex="-1" aria-label={`Remove ${it().row.who}`} title="Remove this set (Backspace)" onMouseDown={still} onClick={act(() => e.removeRow(col().L.at, it().row.keys))}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg></button></span><i>›</i></span>
            <Show when={lampsOf(e.rig, it().row.keys).filter((f) => !f.group)}>{(lamps) => <Show when={lamps().length > 1 && lamps().length <= 8}><span class="ccm-lamps"><For each={lamps()}>{(f) => <em title={`${f.name}: drag it to another set`} onPointerDown={(ev) => drag(ev, f, it().row, col().L)} onClick={(ev) => ev.stopPropagation()}>{short(f, lamps())}</em>}</For></span></Show>}</Show>
            <Values L={col().L} row={it().row} open={(column) => { go(i(), q.n, { search: null }); go(i() + 1, PROPS.indexOf(column)); }} />
          </div>
        </Match>
        <Match when={it().kind === "add"}>
          <div class="ccm-line ccm-add" {...spot} data-add><span class="ccm-head"><b>+ Add fixtures or a cue stack</b><i>›</i></span>
            <Show when={e.clip()}>{(c) => <button type="button" class="b-small" tabindex="-1" onMouseDown={still} onClick={act(() => e.pasteRow(col().L.at))}>Paste {c().who}</button>}</Show></div>
        </Match>
        <Match when={it().kind === "stack"}>
          <div class="ccm-line ccm-stack" {...spot} aria-label={`Plays the cue stack ${it().x.stack.name}. Press to open it`}>
            <span class="ccm-head"><b>Plays {it().x.stack.name}</b>
              <span class="ccm-tools"><button type="button" tabindex="-1" aria-label={`Take ${it().x.stack.name} out`} title="Take it out of this cue (Backspace)" onMouseDown={still} onClick={act(() => e.removePlay(col().L.at, it().x.stack.id))}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg></button></span><i>›</i></span>
            <small>cue {it().x.index + 1} of {it().x.stack.cues.length}: {it().x.cue.name}</small>
            <For each={it().x.rows}>{(row) => <span class="ccm-below"><b>{row.who}</b><Values L={col().L} row={row} /></span>}</For>
            <small>{it().x.how.advance ?? ADVANCE[0]}, {orderSays(it().x.how.order ?? "Loop")}</small>
          </div>
        </Match>
        <Match when={it().kind === "prop"}>
          <div class="ccm-line ccm-prop" {...spot}><span class="ccm-head"><small>{named(it().column)}</small><i>›</i></span>
            <Show when={it().column !== "who"} fallback={<Who row={it().row} />}>
              <Show when={it().row.cells[it().column]} fallback={<span class="ccm-none">no value</span>}><Chip cell={it().row.cells[it().column]} row={it().row} /></Show>
              <Fate L={col().L} row={it().row} column={it().column} />
            </Show></div>
        </Match>
        <Match when={it().kind === "cue"}>
          <div class="ccm-line" {...spot}><span class="ccm-head"><b>{it().i + 1} {it().c.name}</b><i>›</i></span><Show when={it().i === it().x.index}><small>{col().L.place ? "plays now" : "comes first"}</small></Show></div>
        </Match>
        <Match when={it().kind === "how"}>
          <div class="ccm-line ccm-how" {...spot}><span class="ccm-head"><small>{it().key}</small><i>›</i></span><b>{it().value}</b></div>
        </Match>
        <Match when={it().kind === "take"}>
          <div class="ccm-line ccm-add" {...spot}><b>Take it out of this cue</b></div>
        </Match>
      </Switch>
    );
  };
  /** The words for the place of the mark: who gives what, and who wins. */
  const why = createMemo(() => {
    let i = active(); if (cols()[i]?.kind === "choice") i--; const col = cols()[i], item = col?.items[col.n];
    if (item?.kind !== "prop" || item.column === "who") return "";
    const f = col.L.contents.fate(item.row, item.column), cell = item.row.cells[item.column], from = col.L.depth ? stackOf(col.L.at.stack).name : "this cue";
    if (!cell && !f.over.length) return `${item.row.who}, ${item.column}: ${from} sets no value.`;
    return [`${item.row.who}, ${item.column}: ${says(cell)} from ${from}.`, ...f.lost.map((x) => `${x.name} wins with ${says(x.cell)}${x.all ? "" : ` on ${nameOf(x.fixtures)}`}.`), ...f.over.map((x) => `It wins over ${x.name} (${says(x.cell)}).`)].join(" ");
  });
  const kindNow = () => { const col = cols()[active()]; return col?.kind === "choice" ? "choice" : col?.items[col.n]?.kind ?? "row"; };
  return (
    <div class="ccm" ref={root} style={{ "--fit": fit() }} on:keydown={keys} on:focusin={focused}>
      <Show when={start() > 0}><nav class="ccm-path" aria-label="Columns to the left"><For each={cols().slice(0, start())}>{(c, i) => <button type="button" tabindex="-1" onMouseDown={still} onClick={() => go(i(), c.n, { search: null })}>‹ {c.title}</button>}</For></nav></Show>
      <div class="ccm-cols">
        <Index each={cols()}>{(col, i) => <section class="ccm-col" data-column={i} data-kind={col().kind} aria-label={col().title} style={{ display: i >= start() && i < start() + fit() ? undefined : "none" }}>
          <header><b>{col().title}</b><Show when={col().kind === "stack"}><small>A change here changes each cue that plays it.</small></Show></header>
          <div class={col().kind === "choice" ? "cc-options ccm-list" : "ccm-list"}>
            <Index each={col().items}>{(item, n) => <Show when={item().kind} keyed>{(kind) => <Line kind={kind} item={item} col={col} i={() => i} n={n} />}</Show>}</Index>
            <Show when={!col().items.length}><p class="ccm-none" tabindex="-1" data-cur={active() === i ? "" : undefined}>Nothing to choose here.</p></Show>
          </div>
        </section>}</Index>
      </div>
      <Show when={why()}><p class="cc-why">{why()}</p></Show>
      <KeyLine of={KEYS[kindNow()]} />
    </div>
  );
}
