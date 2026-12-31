// Version 4, Picture: each fixture of the rig is drawn as it looks in the cue, with a mark for fixed values or FX. He chooses fixtures in the picture,
// and the line below says what they do, and there he changes it. A press on a fixture chooses its set, a double press only this fixture, and Shift adds or removes 1.
import { createMemo, createSignal, For, Index, onCleanup, Show } from "solid-js";
import { Canvas } from "../Picture.jsx";
import { lightFor } from "../parts.jsx";
import { drawLight } from "../drawLight.js";
import { frame } from "../keys.js";
import { bodies, clock, set, stackOf } from "../store.js";
import { kindOf, ownerOf, ungroup } from "../model.js";
import * as m from "./model.js";
import { ADVANCE, COLUMNS, ENDS, lampsOf, orderSays, shownValues, whoOf } from "./model.js";
import * as e from "./edits.js";
import { Chip, KeyLine, Who } from "./parts.jsx";
import "./picture.css";

const onTruss = (f) => (f.group ? !f.wall && f.stand?.kind !== "Wash" : ["Moving head", "Effect", "Laser", "Strobe"].includes(kindOf(f)));
const says = (cell) => (!cell ? "no value" : cell.fx ? `${cell.text} FX, ${cell.sub}` : [cell.text, cell.sub].filter(Boolean).join(", "));
const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
/** Does this column lose something that he should see? An FX for the intensity goes over a fixed level: that says nothing. */
const hides = (x) => x.under && !(x.column === "Intensity" && x.cell.fx);
/** What a fixture does, as short lines under its picture: the FX first. Full intensity is not a line when there is something else, and a position has its numbers only below the picture. */
const lines = (cols) => cols.filter((x) => x.column !== "Intensity" || x.cell.fx || x.cell.text !== "100%" || cols.length === 1).sort((a, b) => !!b.cell.fx - !!a.cell.fx)
  .map((x) => (x.cell.fx ? { fx: true, text: x.cell.text, sub: x.cell.sub } : { text: x.column === "Position" && x.cell.text.startsWith("Pan ") ? "Position" : x.cell.text, sub: x.column === "Intensity" ? x.cell.sub : "" }));
const PANEL = ["who", ...COLUMNS];
const KEYS = {
  tile: [["⏎", "change"], ["0-9 a-z", "value, name"], ["⇧⏎", "only this"], ["⇧ Arrows", "more"], ["⌫", "take out"], ["⌘C ⌘V", "set"], ["Esc", "back"]],
  off: [["⏎", "add to the cue"], ["a-z", "value, name"], ["⇧ Arrows", "more"], ["⌘V", "paste set"], ["Esc", "back"]],
  who: [["⏎", "fixtures"], ["a-z", "name"], ["⌫", "take out"], ["⌘C ⌘V", "set"], ["Esc", "back"]],
  cell: [["⏎", "change"], ["0-9 a-z", "value, name"], ["⌫", "remove"], ["⌘C ⌘V", "set"], ["Esc", "back"]],
  add: [["⏎", "add"], ["a-z", "name"], ["⌘V", "paste set"], ["Esc", "back"]],
  stack: [["⏎", "open"], ["→", "how it goes on"], ["⌫", "take out"], ["Esc", "back"]],
  how: [["Arrows", "move"], ["⏎", "change"], ["Esc", "back"]],
};

/** 1 fixture with its light in the cue. */
const Light = (p) => <Canvas class="cp-light" moves={() => p.moves} key={() => p.key} draw={(c, w, h, moves, scale) => {
  const beats = moves ? clock.beats : 2, x = lightFor(p.values, beats, !moves).find((x) => x.f.id === p.id);
  if (x) drawLight(c, [0, 0, w, h], [{ ...x, fx: undefined }], { beats, time: moves ? performance.now() / 1000 : 0, scale, still: !moves });
}} />;

export function Picture(p) {
  const view = p.view, contents = view.contents; let root, want = "Colour";
  // Each cue keeps its own mark and its chosen fixtures.
  const [marks, setMarks] = createSignal({}), cur = () => marks()[view.cue().id] ?? {}, mark = (more) => setMarks({ ...marks(), [view.cue().id]: { ...cur(), ...more } });
  const lamps = createMemo(() => { const all = bodies(); return [all.filter(onTruss), all.filter((f) => !onTruss(f))]; }), all = () => lamps().flat();
  /** For each fixture: the winner of each column, the row that it belongs to and the cue stack that the row is from. */
  const info = createMemo(() => { const c = contents(); return new Map(all().map((f) => {
    const cols = COLUMNS.flatMap((column) => { const [top, ...rest] = c.wins(f, column), cell = top?.row.cells[column]; return cell ? [{ column, cell, ...top, under: rest.find((x) => says(x.row.cells[column]) !== says(cell)) }] : []; });
    const own = cols.find((x) => !x.stack), top = own ?? cols[0];
    return [f.id, { f, cols, own: own?.row, row: top?.row, from: cols.find((x) => x.stack)?.stack, fx: cols.some((x) => x.cell.fx) }];
  })); });
  const values = createMemo(() => shownValues(e.rig, stackOf, view.cue(), view.place())), text = createMemo(() => JSON.stringify(values()));
  /** The mark: its zone (tile, panel, stack or add), and the fixture that the line below is about. */
  const at = createMemo(() => { const c = cur(), f = info().has(c.f) ? c.f : (all().find((x) => info().get(x.id).own) ?? all().find((x) => info().get(x.id).row) ?? all()[0])?.id, zone = c.zone === "stack" && !contents().played[c.i] ? "tile" : c.zone ?? "tile"; return { ...c, zone, f, col: c.col ?? "who" }; });
  const setOf = (id) => { const row = info().get(id)?.row; return row ? all().filter((f) => info().get(f.id).row === row).map((f) => f.id) : [id]; };
  const chosen = createMemo(() => { const picked = at().sel?.filter((id) => info().has(id)); return picked?.length ? picked : setOf(at().f); });
  const lampIds = (keys) => lampsOf(e.rig, keys).map((f) => f.id);
  /** The row of the chosen fixtures: a set of the cue, or a `loose` one when he chose other fixtures than 1 set. */
  const row = createMemo(() => {
    const ids = chosen(), c = contents(), whole = c.rows.find((r) => same(ids, all().filter((f) => info().get(f.id).own === r).map((f) => f.id))); if (whole) return whole;
    const keys = [], cut = [];
    for (const r of c.rows) for (const k of r.keys) { const got = lampIds([k]); if (got.every((id) => ids.includes(id))) keys.push(k); else if (got.some((id) => ids.includes(id))) cut.push(k); }
    const have = new Set(lampIds(keys)), missing = ids.filter((id) => !have.has(id)), list = [...new Set([...keys, ...missing.map(String)])], first = info().get(ids[0]);
    const cells = Object.fromEntries(COLUMNS.map((column) => { const got = ids.map((id) => info().get(id).cols.find((x) => x.column === column)?.cell); return [column, got.every((x) => says(x) === says(got[0])) ? got[0] ?? null : { column, text: "Mixed" }]; }));
    return { id: list[0], keys: list, who: whoOf(e.rig, list), thing: first?.row?.thing ?? first?.f, part: first?.row?.part ?? {}, cells, cut, missing, loose: true };
  });
  // The list of choices reads the row by its key: a loose row is not in the contents.
  view.picked = (id) => { const r = row(); return r.loose && r.keys.includes(id) ? r : undefined; };
  onCleanup(() => delete view.picked);
  const inCue = (keys) => keys.filter((k) => e.cueOf(view.at()).values[k]);
  const nowhere = () => chosen().every((id) => !info().get(id).row);
  /** Before an edit: each chosen fixture gets its own values. A group that he chose a part of becomes its fixtures.
   *  `add`: a fixture that is not in the cue comes into it, one from a cue stack with the values that it has there. */
  function prepare(add = true) {
    const r = row(); if (!r.loose || (!r.cut.length && !(add && inCue(r.keys).length < r.keys.length))) return r;
    const ids = chosen(), now = info(), sets = contents().rows.map((x) => [...x.keys]);
    e.editCue("Choose fixtures", view.at(), (cue) => {
      for (const k of r.cut) { const g = e.rig.thing(ownerOf(k)), list = sets.find((x) => x.includes(k)); if (!g?.group || !list) continue; ungroup(cue.values, g.id, g.ids.map(e.rig.thing)); list.splice(list.indexOf(k), 1, ...g.ids.map(String).filter((id) => !sets.some((x) => x.includes(id)))); }
      cue.sets = sets;
      const add1 = add ? ids.filter((id) => !cue.values[id]) : [];
      const touched = sets.filter((x) => x.some((k) => lampIds([k]).some((id) => ids.includes(id))));
      let into = touched.length === 1 ? touched[0] : null;
      for (const id of add1) { if (into) m.putIn(e.rig, cue, into, id); else { m.addRow(e.rig, cue, id); into = [String(id)]; } }
      for (const id of add1) { const i = now.get(id); if (i.row && !i.own && cue.values[id]) cue.values[id] = JSON.parse(JSON.stringify(i.row.part)); }
      return cue;
    });
    return row();
  }
  const main = (r) => fxColumn() ?? (r.cells.Colour ? "Colour" : "Intensity");
  /** The list for 1 column of the chosen fixtures. */
  const change = (column, typed) => { const r = prepare(), col = column ?? main(r); want = col; view.ask({ kind: "cell", row: r.id, column: col, text: typed }); };
  const who = (typed) => { const r = prepare(); view.ask({ kind: "who", row: r.id, text: typed }); };
  const add = () => { const r = prepare(); set("say", `${r.who}: in the cue now, with white light`); };
  const takeOut = () => { if (!inCue(row().keys).length && !row().cut?.length) return set("say", nowhere() ? `${row().who} is not in this cue` : `${row().who} is from a cue stack. Open it to take it out`); const r = prepare(false); e.removeRow(view.at(), r.keys); };
  const clear = (column) => { const r = prepare(false), keys = inCue(r.keys); if (!keys.length) return; if (r.cells[column]?.fx) e.toFixed(view.at(), keys); else e.clearCell(view.at(), keys, column); };
  const copy = () => { const r = prepare(false), keys = inCue(r.keys); if (!keys.length) return set("say", "Choose fixtures that have values in this cue"); e.copyRow(view.at(), { ...r, keys }); };

  // ---- the mouse
  const focusMark = () => frame(root.querySelector("[data-cur]"));
  const go = (more) => { mark(more); focusMark(); };
  const toggle = (id) => { const now = chosen(); return !now.includes(id) ? [...now, id] : now.length > 1 ? now.filter((x) => x !== id) : now; };
  const press = (ev, id) => {
    if (view.asking()) view.ask({ kind: "cell" }); // a list with no row closes itself
    go({ zone: "tile", f: id, sel: ev.shiftKey || ev.metaKey ? toggle(id) : ev.detail > 1 ? [id] : undefined });
  };
  /** A fixture that he drags to a fixture of another set moves into it, with all chosen ones. To the button for more fixtures it gets its own set. */
  const drag = (ev, id) => { if (ev.button) return; ev.preventDefault(); const start = [ev.clientX, ev.clientY];
    addEventListener("pointerup", (u) => { if (Math.hypot(u.clientX - start[0], u.clientY - start[1]) < 8) return;
      const el = document.elementFromPoint(u.clientX, u.clientY), tile = el?.closest("[data-tile]"), ids = at().sel?.includes(id) ? at().sel : [id];
      if (el?.closest(".cp-add")) { for (const [n, x] of ids.entries()) { if (!n) e.addRow(view.at(), x); else e.putIn(view.at(), [String(ids[0])], x); } return; }
      const to = tile && [...info().values()].find((x) => String(x.f.id) === tile.dataset.tile)?.own;
      if (to) for (const x of ids) e.putIn(view.at(), contents().rows.find((r) => r.keys.some((k) => to.keys.includes(k)))?.keys ?? to.keys, x); }, { once: true }); };

  // ---- the keys
  const stacks = () => contents().played;
  const fxColumn = () => COLUMNS.find((x) => row().cells[x]?.fx);
  const stackCols = (x) => ["who", "advance", "order", ...(x.how.order === "One time" ? ["end"] : [])];
  const toStack = (i, col = "who") => go({ zone: "stack", i, col: stackCols(stacks()[i]).includes(col) ? col : "who" });
  const move = (way) => {
    const c = at(), across = way === "Left" || way === "Right", by = way === "Left" || way === "Up" ? -1 : 1;
    if (c.zone === "add") return way === "Up" ? go({ zone: "panel", col: want }) : way === "Left" ? view.back() : false;
    if (c.zone === "panel") { if (!across) return go(by < 0 ? { zone: "tile" } : { zone: "add" }); const i = PANEL.indexOf(c.col) + by; if (i < 0) return view.back(); if (i >= PANEL.length) return false; want = PANEL[i]; return go({ col: PANEL[i] }); }
    if (c.zone === "stack") { const cols = stackCols(stacks()[c.i]); if (across) { const i = cols.indexOf(c.col) + by; if (i < 0) return view.back(); return i < cols.length && go({ col: cols[i] }); } const to = c.i + by; return to < 0 ? view.up() : to >= stacks().length ? go({ zone: "tile" }) : toStack(to, c.col); }
    const list = [...root.querySelectorAll("[data-tile]")], here = list.find((x) => x.hasAttribute("data-cur")), a = here.getBoundingClientRect();
    const far = (x) => { const b = x.getBoundingClientRect(), down = (b.top - a.top) * by; return down > 8 ? down * 100 + Math.abs(b.left - a.left) : Infinity; };
    const to = across ? list[list.indexOf(here) + by] : list.filter((x) => far(x) < Infinity).sort((x, y) => far(x) - far(y))[0];
    if (to) return go({ zone: "tile", f: all().find((f) => String(f.id) === to.dataset.tile).id });
    if (way === "Down") return go({ zone: "panel", col: fxColumn() ?? want });
    if (way === "Up") return stacks().length ? toStack(stacks().length - 1) : view.up();
    return way === "Left" ? view.back() : false;
  };
  const key = (ev) => {
    const c = at(), k = ev.key, cmd = ev.metaKey || ev.ctrlKey;
    if (c.zone === "stack") { const x = stacks()[c.i]; return view.keys(ev, c.col === "who" ? { stack: x.stack.id } : { stack: x.stack.id, how: true }, move); }
    if (k === "Escape" && c.sel) mark({ sel: undefined });
    else if (c.zone === "add") return view.keys(ev, { add: true }, move);
    else if (k === "Enter" && ev.shiftKey) { mark({ zone: "tile", sel: c.sel ? toggle(c.f) : [c.f] }); queueMicrotask(focusMark); }
    else if (ev.shiftKey && /^Arrow/.test(k) && c.zone === "tile") { const from = c.sel ?? [c.f]; move(k.slice(5)); if (at().zone === "tile") mark({ sel: [...new Set([...from, at().f])] }); else mark({ sel: from }); }
    else if (cmd && k.toLowerCase() === "c") copy();
    else if (cmd || ev.altKey) return view.keys(ev, { add: true }, move);
    else if (k === "Enter") c.col !== "who" && c.zone === "panel" ? change(c.col) : c.zone === "panel" ? who() : nowhere() ? add() : change();
    else if (k === "Backspace" || k === "Delete") c.zone === "panel" && c.col !== "who" ? clear(c.col) : takeOut();
    else if (k.length === 1 && k !== " ") c.zone === "panel" && c.col !== "who" ? change(c.col, k) : /\d/.test(k) && c.zone === "tile" && !nowhere() ? change(fxColumn() ?? "Intensity", k) : who(k);
    else return view.keys(ev, { add: true }, move);
    ev.preventDefault(); ev.stopPropagation();
  };
  /** Tab and the arrows of the desk give a thing the frame: the mark goes there. */
  const focus = (ev) => { const k = ev.target.closest("[data-k]")?.dataset.k; if (!k) return; const [zone, a, b] = k.split(":"); mark(zone === "tile" ? { zone, f: all().find((f) => String(f.id) === a).id } : zone === "panel" ? { zone, col: a } : zone === "stack" ? { zone, i: Number(a), col: b } : { zone }); };
  const spot = (k, here) => ({ role: "gridcell", tabindex: -1, "data-k": k, get "data-cur"() { return here() ? "" : undefined; }, get "data-item"() { return here() ? "now" : ""; } });

  /** Why the marked fixture looks so: which row wins. */
  const why = createMemo(() => {
    const i = info().get(at().f); if (!i || at().zone === "stack") return ""; const name = i.f.name, from = (x) => (x.stack ? x.stack.name : "this cue");
    if (!i.cols.length) return `${name} is not in this cue.`;
    const won = i.cols.filter(hides);
    return won.length ? `${name}: ${won.map((x) => `${says(x.cell)} from ${from(x)} wins over ${says(x.under.row.cells[x.column])} from ${x.under.stack ? x.under.stack.name : x.under.row.who}.`).join(" ")}` : `${name}: from ${[...new Set(i.cols.map(from))].join(" and ")}.`;
  });

  const Tile = (q) => { const i = () => info().get(q.f.id), over = () => i().cols.find((x) => hides(x) && x.under.stack), mine = () => at().zone === "tile" && at().f === q.f.id; return (
    <div class="cp-tile" {...spot(`tile:${q.f.id}`, mine)} data-tile={q.f.id} data-row={i().own?.id} data-kind={!i().cols.length ? "off" : i().fx ? "fx" : "fixed"} data-sel={chosen().includes(q.f.id) ? "" : undefined}
      aria-selected={chosen().includes(q.f.id)} aria-label={`${q.f.name}: ${i().cols.length ? i().cols.map((x) => `${x.column} ${says(x.cell)}`).join(", ") : "not in this cue"}`} onPointerDown={(ev) => drag(ev, q.f.id)} onClick={(ev) => press(ev, q.f.id)}>
      <Show when={i().cols.length}><Light id={q.f.id} values={values()} key={text()} moves={i().fx} /></Show>
      <b>{q.f.name}</b>
      <Show when={i().cols.length} fallback={<small>not in cue</small>}>
        <span class="cp-does"><Show when={!i().fx}><em>Fixed</em></Show><For each={lines(i().cols)}>{(l) => <span data-fx={l.fx ? "" : undefined}><Show when={l.fx}><em>FX</em> </Show>{l.text}<Show when={l.sub}><br />{l.sub}</Show></span>}</For></span>
        <Show when={i().from && !i().own}><small class="cp-from" title={`From the cue stack ${i().from.name}`}>From stack</small></Show>
        <Show when={over()}>{(x) => <small class="cp-over">over <s>{x().under.row.cells[x().column].text}</s></small>}</Show>
      </Show>
    </div>); };
  const How = (q) => <div class="cc-cell cc-how" {...spot(`stack:${q.i}:${q.col}`, () => at().zone === "stack" && at().i === q.i && at().col === q.col)} title={`${q.label} of ${q.name} in this cue`} onClick={() => { go({ zone: "stack", i: q.i, col: q.col }); view.ask({ kind: "how", stack: q.stack }); }}><small>{q.label}</small><b>{q.value}</b></div>;
  const tools = (ev, run) => { ev.stopPropagation(); run(); };
  return (
    <div class="cp" role="grid" aria-label="Contents of the cue" ref={root} on:keydown={key} on:focusin={focus}>
      <div class="cp-stage">
        <Index each={stacks()}>{(x, i) => <div class="cc-line cc-stack cp-stack" role="row">
          <div class="cc-cell cc-first" {...spot(`stack:${i}:who`, () => at().zone === "stack" && at().i === i && at().col === "who")} aria-label={`Plays the cue stack ${x().stack.name}. Press to open it`} onClick={() => view.open(x().stack.id)}><span class="cc-who"><b>Plays {x().stack.name}</b><small>cue {x().index + 1} of {x().stack.cues.length}: {x().cue.name}</small></span><span class="cc-open">Open ›</span></div>
          <How i={i} col="advance" stack={x().stack.id} name={x().stack.name} label="Advance" value={x().how.advance ?? ADVANCE[0]} />
          <How i={i} col="order" stack={x().stack.id} name={x().stack.name} label="Order" value={orderSays(x().how.order ?? "Loop")} />
          <Show when={x().how.order === "One time"}><How i={i} col="end" stack={x().stack.id} name={x().stack.name} label="At the end" value={x().how.end ?? ENDS[0]} /></Show>
          <button type="button" class="cc-take" tabindex="-1" aria-label={`Take ${x().stack.name} out`} title="Take it out of this cue" onClick={() => e.removePlay(view.at(), x().stack.id)}>×</button>
        </div>}</Index>
        <Index each={lamps()}>{(line, n) => <div class="cp-line" data-truss={n === 0 ? "" : undefined}><For each={line()}>{(f) => <Tile f={f} />}</For></div>}</Index>
      </div>
      <div class="cp-panel">
        <div class="cc-line cc-titles" role="row"><span role="columnheader">Chosen</span><For each={COLUMNS}>{(c) => <span role="columnheader">{c}</span>}</For></div>
        <div class="cc-line" role="row" data-row={row().loose ? undefined : row().id}>
          <div class="cc-cell cc-first" {...spot("panel:who", () => at().zone === "panel" && at().col === "who")} aria-label={`Fixtures: ${row().who}`} onClick={() => { go({ zone: "panel", col: "who" }); who(); }}><Who row={row()} />
            <span class="cc-tools"><button type="button" tabindex="-1" aria-label={`Copy ${row().who}`} title="Copy (Command C)" onClick={(ev) => tools(ev, copy)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 5h8v9H5zM3 11V2h8" /></svg></button><button type="button" tabindex="-1" aria-label={`Take ${row().who} out`} title="Take out of this cue (Backspace)" onClick={(ev) => tools(ev, takeOut)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg></button></span></div>
          <For each={COLUMNS}>{(col) => <div class="cc-cell" data-col={col} {...spot(`panel:${col}`, () => at().zone === "panel" && at().col === col)} aria-label={`${col} of ${row().who}: ${says(row().cells[col])}`} onClick={() => { go({ zone: "panel", col }); change(col); }}><Chip cell={row().cells[col]} row={row()} /></div>}</For>
        </div>
      </div>
      <div class="cp-foot"><p class="cc-why">{why()}</p><div class="cp-add" {...spot("add", () => at().zone === "add")} onClick={() => { go({ zone: "add" }); view.ask({ kind: "add" }); }}>+ Cue stack or fixtures</div>
        <Show when={e.clip()}>{(c) => <button type="button" class="b-small" tabindex="-1" onClick={() => e.pasteRow(view.at())}>Paste {c().who}</button>}</Show></div>
      <KeyLine of={KEYS[at().zone === "add" ? "add" : at().zone === "stack" ? (at().col === "who" ? "stack" : "how") : at().zone === "panel" ? (at().col === "who" ? "who" : "cell") : nowhere() ? "off" : "tile"]} />
    </div>
  );
}
