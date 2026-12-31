// What he can choose at a place of a cue: the values and FX of a cell, the fixtures of a set, and the cue stacks to play.
// Enter opens the list for the place. A typed number or name is the first choice, so Enter takes it. All versions use it.
// A request: { kind: "cell", row: id, column } | { kind: "who", row: id } | { kind: "add" } | { kind: "how", stack: id }.
import { gobosOf, show, stackOf, thing } from "../store.js";
import { css } from "../model.js";
import { FX } from "../shapes.js";
import { ADVANCE, ENDS, fxIn, lampsOf, ORDERS, orderSays } from "./model.js";
import * as e from "./edits.js";

const PLACES = [["Middle", 50, 50], ["To the floor", 50, 75], ["To the ceiling", 50, 25], ["To the left", 25, 60], ["To the right", 75, 60]];
/** The row of a request: the row with this key. */
export const rowOf = (view, id) => view.picked?.(id) ?? view.contents().rows.find((r) => r.keys.includes(id));

/** The values and FX that a column takes. */
function values(view, row, column) {
  const at = view.at(), set = (option) => ({ section: column, ...option }), now = row.cells[column];
  const list = column === "Intensity" ? [100, 75, 50, 25, 0].map((v) => set({ label: `${v}%`, on: !now?.fx && now?.text === `${v}%`, run: () => e.setIntensity(at, row.keys, v) }))
    : column === "Colour" ? show.palettes.filter((p) => p.rgb).map((p) => set({ label: p.name, swatch: css(p.rgb), on: !now?.fx && now?.text === p.name, run: () => e.setColour(at, row.keys, p) }))
    : column === "Position" ? [...show.palettes.filter((p) => p.kind === "Position").map((p) => set({ label: p.name, run: () => e.setPalette(at, row.keys, column, p) })), ...PLACES.map(([label, pan, tilt]) => set({ label, sub: `Pan ${pan}, Tilt ${tilt}`, run: () => e.setPosition(at, row.keys, pan, tilt) }))]
    : [...show.palettes.filter((p) => p.kind === "Beam").map((p) => set({ label: p.name, run: () => e.setPalette(at, row.keys, column, p) })), ...gobosOf({ ids: lampsOf(e.rig, row.keys).filter((f) => !f.group).map((f) => f.id), controls: { all: [] } }).slice(0, 12).map((g) => set({ label: g.name, run: () => e.setPalette(at, row.keys, column, { v: g.v }) }))];
  return list;
}
const shapes = (view, row, column) => (FX[column] ?? []).map((shape) => ({ section: `${column} FX`, label: shape, sub: "FX", fx: { column, shape }, on: fxIn(row.part)?.[1].shape === shape, run: () => e.giveFx(view.at(), row.keys, shape) }));
/** The speed, the size and the spread of the FX of a row, and the way back to fixed values. */
function settings(view, row, [, fx]) {
  const at = view.at(), tune = (section, key, value, label) => ({ section, label, on: fx[key] === value, keep: true, run: () => e.tune(at, row.keys, { [key]: value }) });
  return [...(fx.shape === "Strobe" ? [1, 2, 4, 8].map((n) => tune("Flashes in 1 beat", "beats", 1 / n, `${n}`)) : [1, 2, 4, 8, 16].map((n) => tune("Beats for 1 cycle", "beats", n, `${n}`))),
    ...[25, 50, 75, 100].map((n) => tune("Size", "size", n, `${n}`)), ...[0, 50, 100].map((n) => tune("Spread", "spread", n, `${n}`)),
    { section: "No FX", label: "Fixed value", sub: "The FX stops", run: () => e.toFixed(at, row.keys) }];
}
/** What a typed number is at this cell. */
function numbers(view, row, column, text) {
  const at = view.at(), n = text.match(/\d+(\.\d+)?/g)?.map(Number); if (!n) return [];
  const got = row.cells[column]?.fx, pct = (x) => Math.min(100, x), set = (label, run) => ({ section: "Number", label, run });
  if (got) return [n[0] > 0 && set(`${n[0]} ${n[0] === 1 ? "beat" : "beats"} for 1 cycle`, () => e.tune(at, row.keys, { beats: got[1].shape === "Strobe" ? 1 / n[0] : n[0] })), set(`Size ${pct(n[0])}`, () => e.tune(at, row.keys, { size: pct(n[0]) })), set(`Spread ${pct(n[0])}`, () => e.tune(at, row.keys, { spread: pct(n[0]) }))].filter(Boolean);
  if (column === "Position") return n.length > 1 ? [set(`Pan ${pct(n[0])}, Tilt ${pct(n[1])}`, () => e.setPosition(at, row.keys, pct(n[0]), pct(n[1])))] : [set(`Pan ${pct(n[0])}`, () => e.setPosition(at, row.keys, pct(n[0]))), set(`Tilt ${pct(n[0])}`, () => e.setPosition(at, row.keys, undefined, pct(n[0])))];
  return [set(`Intensity ${pct(n[0])}%`, () => e.setIntensity(at, row.keys, pct(n[0])))];
}
/** The groups and the fixtures. `row`: a press takes them out of this set or moves them into it. Without it, a press adds a set. */
function fixtures(view, row) {
  const at = view.at(), rows = view.contents().rows, here = new Set(row ? lampsOf(e.rig, row.keys).map((f) => f.id) : []);
  const other = (ids) => { const i = rows.findIndex((r) => r !== row && lampsOf(e.rig, r.keys).some((f) => ids.includes(f.id))); return i < 0 ? "" : `in row ${i + 1}`; };
  const one = (section, t, ids, label) => { const mine = row && (row.keys.includes(String(t.id)) || (ids.length > 0 && ids.every((id) => here.has(id)))), from = other(ids);
    return { section, label, sub: mine ? "in this set" : from ? (row ? `${from}, moves here` : from) : ids.length > 1 ? `${ids.length} fixtures` : "", on: mine, keep: !!row,
      run: () => (!row ? e.addRow(at, t.id) : !mine ? e.putIn(at, row.keys, t.id) : row.keys.includes(String(t.id)) ? (row.keys.length > 1 ? e.takeOut(at, row.keys, t.id) : e.removeRow(at, row.keys)) : ids.forEach((id) => e.takeOut(at, rowOf(view, row.id)?.keys ?? row.keys, id))) }; };
  return [...show.groups.map((g) => one("Groups", thing(g.id), g.ids, g.name)), ...show.fixtures.map((f) => ({ ...one("Fixtures", f, [f.id], f.name), no: f.no }))];
}
/** The cue stacks that the cue can play. */
const stacks = (view) => show.stacks.map((x) => { const why = e.refusal(view.at(), x.id); return { section: "Play a cue stack", label: x.name, sub: why || (x.cues.length > 1 ? `${x.cues.length} cues` : "1 cue"), off: why, run: () => e.addPlay(view.at(), x.id) }; });
/** The settings of a cue stack inside the cue. */
function how(view, id) {
  const now = view.cue().plays?.find((x) => x.stack === id) ?? {}, one = (section, key, value, label, first) => ({ section, label, on: (now[key] ?? first) === value, keep: true, run: () => e.setHow(view.at(), id, { [key]: value }) });
  return [...ADVANCE.map((v) => one("Advance", "advance", v, v, ADVANCE[0])), ...ORDERS.map((v) => one("Order", "order", v, orderSays(v), "Loop")), ...(now.order === "One time" ? ENDS.map((v) => one("At the end", "end", v, v, ENDS[0])) : [])];
}

const find = (list, text) => { const words = text.toLowerCase().split(/\s+/).filter(Boolean), all = (o) => `${o.label} ${o.sub ?? ""} ${o.section}`.toLowerCase(), first = (o) => (o.label.toLowerCase().startsWith(words[0]) ? 0 : o.label.toLowerCase().includes(words[0]) ? 1 : 2);
  return list.filter((o) => words.every((w) => all(o).includes(w))).map((o, i) => [first(o), i, o]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , o]) => o); };
/** The title of a request, or "" when its row or cue stack is gone. */
export function titleOf(view, q) {
  if (q.kind === "add") return "Add fixtures or a cue stack";
  if (q.kind === "how") return view.cue()?.plays?.some((x) => x.stack === q.stack) ? `How ${stackOf(q.stack).name} goes on in this cue` : "";
  const row = rowOf(view, q.row); return !row ? "" : q.kind === "who" ? `Fixtures of ${row.who}` : `${q.column} of ${row.who}`;
}
/** The choices of a request. `text`: what he typed. A number gives values, and a name searches all. */
export function choicesOf(view, q, text) {
  const typed = text.trim(), number = /^\d[\d .]*$/.test(typed);
  if (q.kind === "how") return find(how(view, q.stack), typed);
  /** Each value and FX of the columns but `not`, for a set of fixtures. */
  const rest = (row, not) => ["Intensity", "Colour", "Position"].filter((c) => c !== not).flatMap((c) => [...(c === "Colour" ? values(view, row, c) : []), ...shapes(view, row, c)]);
  if (q.kind === "add" || q.kind === "who") {
    const row = q.kind === "who" ? rowOf(view, q.row) : null; if (q.kind === "who" && !row) return [];
    const all = [...fixtures(view, row), ...(row ? [{ section: "Set", label: "Remove this set", run: () => e.removeRow(view.at(), row.keys) }] : stacks(view))];
    if (number) { const [a, b = a] = typed.match(/\d+/g).map(Number), got = all.filter((o) => o.no >= a && o.no <= b && !o.on); return got.length > 1 ? [{ section: "Numbers", label: `Fixtures ${a} to ${b}`, sub: `${got.length} fixtures`, run: () => got.forEach((o) => o.run()) }, ...got] : got; }
    return find(typed && row ? [...all, ...rest(row), ...stacks(view)] : all, typed);
  }
  const row = rowOf(view, q.row); if (!row) return [];
  const fx = fxIn(row.part), mine = row.cells[q.column], here = [...(mine?.fx ? settings(view, row, fx) : []), ...values(view, row, q.column), ...shapes(view, row, q.column), ...(mine && !mine.fx ? [{ section: "No value", label: "Remove the value", run: () => e.clearCell(view.at(), row.keys, q.column) }] : [])];
  if (!typed) return here;
  if (number) return numbers(view, row, q.column, typed);
  return find([...here.filter((o) => !["Beats for 1 cycle", "Flashes in 1 beat", "Size", "Spread"].includes(o.section)), ...rest(row, q.column), ...stacks(view), ...fixtures(view, row)], typed);
}
