// The contents of a cue, and how a cue stack goes on. Each function is a calculation on plain data: no state, no screen.
// The cue: { values, sets, plays, time, after }. `values` are the values of its own rows, as each cue has them.
// `sets`: the keys of `values` that he keeps together as 1 row, in the order of the rows.
// `plays`: the cue stacks that it plays, each one as { stack: id, advance, order, end }.
// `rig`: { thing(id), groupsOf(id), inside(group, id), palette(id) }. `get(id)`: the cue stack.
import { canFx, colourName, colourOf, css, fitted, fxOn, fxStart, groupOf, isLetter, lettersOf, LETTERS, mixes, ownerOf, runs, says, takes, ungroup, valueIn, valuesFor } from "../model.js";
import { FX } from "../shapes.js";
import { isChoice } from "../ranges.js";

const copy = (x) => JSON.parse(JSON.stringify(x));
export const COLUMNS = ["Intensity", "Colour", "Position", "Beam"];
/** The column of a letter or an FX of the values, or null for the mark of a palette. */
export const columnOf = (l) => (l[0] === "@" ? null : l === "!Script" ? "Colour" : l[0] === "!" ? l.slice(1) : l[0] === "o" ? "Intensity" : groupOf(l) === "Other" ? "Beam" : groupOf(l));
/** The column of an FX shape: Wave is for Intensity. */
export const columnOfShape = (shape) => Object.keys(FX).find((g) => FX[g].includes(shape));
/** The 1 FX of these values: [letter, fx], or undefined. */
export const fxIn = (part) => Object.entries(part ?? {}).find(([l, v]) => l[0] === "!" && fxOn(v));
export const speedText = (fx) => (fx.shape === "Strobe" ? `${1 / fx.beats} in 1 beat` : `${fx.beats} ${fx.beats === 1 ? "beat" : "beats"}`);

// ---- what a row does
/** The cell of 1 column: { column, text, sub, rgb, fx: [letter, fx] }, or null when the values set nothing there. */
export function cellOf(rig, thing, part, column) {
  const fx = fxIn(part), mine = Object.keys(part).filter((l) => isLetter(l) && columnOf(l) === column);
  if (fx && columnOf(fx[0]) === column) return { column, fx, text: fx[1].shape, sub: speedText(fx[1]) };
  if (!mine.length) return null;
  const mark = rig.palette(part[`@${column}`])?.name, one = (l) => (isChoice(part[l]) ? part[l].name : `${LETTERS[l[0]][0]} ${says(part[l])}`);
  if (column === "Colour") { const c = colourOf(thing, (l) => (l === "d" ? 100 : valueIn(thing, part, l))), rgb = Math.max(...c) > 0.02 ? c : [0, 0, 0]; return { column, rgb: css(rgb), text: mark ?? colourName(rgb) }; }
  if (column === "Intensity") { const d = part.d ?? part.o; return { column, level: [d ?? 0].flat()[0], text: d === undefined ? one(mine[0]) : `${says(d)}%`, sub: part.s !== undefined ? "Strobe" : part.o !== undefined ? "Haze" : "" }; }
  if (column === "Position") return { column, at: [part.P ?? 50, part.T ?? 50].map((v) => [v].flat()[0]), text: mark ?? `Pan ${says(part.P ?? 50)}`, sub: mark ? "" : `Tilt ${says(part.T ?? 50)}` };
  return { column, text: mark ?? one(mine[0]), sub: mark || mine.length < 2 ? "" : mine.length > 2 ? `+ ${mine.length - 1} more` : one(mine[1]) };
}
export const cellsOf = (rig, thing, part) => Object.fromEntries(COLUMNS.map((c) => [c, cellOf(rig, thing, part, c)]));
/** The values of 1 cell as words. */
export const cellSays = (cell) => (!cell ? "no value" : cell.fx ? `${cell.text} FX, ${cell.sub}` : [cell.text, cell.sub].filter(Boolean).join(", "));
/** Is it worth a note that `cell` wins over `under`? Not when both say the same, and not for an intensity FX over a fixed level. */
export const winsOver = (cell, under) => cellSays(cell) !== cellSays(under) && !(cell.column === "Intensity" && cell.fx && !under.fx);
const looks = (rig, thing, part) => JSON.stringify([COLUMNS.map((c) => { const x = cellOf(rig, thing, part, c); return x && [x.text, x.sub]; }), ((f) => f && [f[1].shape, f[1].beats, f[1].size, f[1].spread])(fxIn(part))]);
/** The fixtures of these keys: of a group its fixtures, or the group while it has none. */
export const lampsOf = (rig, keys) => [...new Map(keys.flatMap((k) => { const t = rig.thing(ownerOf(k)); return !t ? [] : t.group && t.ids.length ? t.ids.map(rig.thing) : [t]; }).map((f) => [f.id, f])).values()];
/** Who: the names of the groups, then the fixtures by their name: "Sharpys" or "Sharpy 1 to 2, Ball". */
export function whoOf(rig, keys) {
  const groups = [], names = new Map(); let heads = 0;
  for (const k of keys) {
    const t = rig.thing(ownerOf(k)); if (!t) continue; if (k.includes("/")) heads++;
    if (t.group) { groups.push(t.name); continue; }
    const [, base, n] = t.name.match(/^(.*?)(?: (\d+))?$/); if (!names.has(base)) names.set(base, new Set()); names.get(base).add(n && Number(n));
  }
  const fixtures = [...names].map(([base, ns]) => (ns.has(undefined) ? base : `${base} ${runs(ns)}`));
  return [...groups, ...fixtures].join(", ") + (heads ? `, ${heads} ${heads > 1 ? "heads" : "head"}` : "");
}
/** The rows of the values: { id, keys, who, thing, part, cells }. Keys of 1 set with another look are 2 rows. Keys in no set are a row for each look. */
export function rowsOf(rig, values, sets = []) {
  const used = new Set(), out = [];
  const add = (keys) => { const by = new Map(); for (const k of keys) { if (used.has(k) || !values[k]) continue; const t = rig.thing(ownerOf(k)); if (!t || !Object.keys(values[k]).length) continue; used.add(k); const how = looks(rig, t, values[k]); if (!by.has(how)) by.set(how, []); by.get(how).push(k); }
    for (const list of by.values()) { const thing = rig.thing(ownerOf(list[0])), part = values[list[0]]; out.push({ id: list[0], keys: list, who: whoOf(rig, list), thing, part, cells: cellsOf(rig, thing, part) }); } };
  for (const set of sets) add(set);
  add(Object.keys(values));
  return out;
}

// ---- cue stacks inside a cue
/** The cue stacks that a cue plays: [{ how: { advance, order, end }, stack }]. */
export const playedBy = (get, cue) => (cue?.plays ?? []).map((how) => ({ how, stack: get(how.stack) })).filter((x) => x.stack?.cues.length);
const reaches = (get, x, id, seen = new Set()) => x.id === id || (!seen.has(x.id) && !!seen.add(x.id) && x.cues.some((c) => playedBy(get, c).some((y) => reaches(get, y.stack, id, seen))));
/** Why a cue of `host` cannot play `add`, or "". */
export const refusalOf = (get, host, cue, add) => (add.id === host.id ? `${add.name} cannot play itself` : reaches(get, add, host.id) ? `${add.name} already plays ${host.name}. A circle would never end` : cue.plays?.some((x) => x.stack === add.id) ? `This cue already plays ${add.name}` : "");
/** The cue of each cue stack inside a cue, from the top down: [{ stack, how, index, cue, depth, level }]. `at`: the place, see below. */
export function insideOf(get, cue, at, depth = 0, level = 100) {
  return playedBy(get, cue).flatMap(({ how, stack }) => { const here = at?.inner?.[stack.id]; if (here === null) return []; const index = Math.min(here?.cue ?? 0, stack.cues.length - 1), c = stack.cues[index], l = (level * stack.level) / 100; return [{ stack, how, index, cue: c, depth, level: l }, ...insideOf(get, c, here, depth + 1, l)]; });
}
/** The values that a cue gives together with its cue stacks, for a picture. Its own values win, also a value of a group over the value of a fixture from below. */
export function shownValues(rig, get, cue, at) {
  const layers = [cue.values, ...insideOf(get, cue, at).map((x) => x.cue.values)]; if (layers.length === 1) return cue.values;
  const out = {};
  for (const values of layers.reverse()) for (const [k, part] of Object.entries(values)) {
    const set = new Set(Object.keys(part).map(columnOf)), id = ownerOf(k), below = typeof id === "string" ? Object.keys(out).filter((o) => o !== k && rig.inside(id, ownerOf(o))) : [];
    for (const o of [k, ...below]) for (const l of Object.keys(out[o] ?? {})) if (set.has(columnOf(l))) delete out[o][l];
    out[k] = { ...out[k], ...copy(part) };
  }
  return out;
}

// ---- who wins
/** Does this row set this column on this fixture? */
const sets = (f, key, part, column) => Object.keys(part).some((l) => columnOf(l) === column && (ownerOf(key) === f.id || takes(f, part, l, 0.5) !== undefined));
/** The contents of a cue: its own rows, the cue stacks inside with their rows, and who wins.
 *  `wins(fixture, column)`: each row that sets it, the winner first: [{ row, stack }], `stack` is null for an own row. */
export function contentsOf(rig, get, cue, at) {
  const rows = rowsOf(rig, cue.values, cue.sets), played = insideOf(get, cue, at).map((x) => ({ ...x, rows: rowsOf(rig, x.cue.values, x.cue.sets) }));
  const layers = [{ stack: null, rows }, ...played];
  const wins = (f, column) => layers.flatMap(({ stack, rows }) => [f.id, ...rig.groupsOf(f.id).map(([g]) => g)].flatMap((id) => rows.flatMap((row) => row.keys.filter((k) => k === String(id) && sets(f, k, row.part, column)).map(() => ({ row, stack })))));
  /** What happens to 1 cell of a row: `lost` has the rows that win over it on some of its fixtures, `over` the rows below that it wins over. */
  const fate = (row, column) => {
    const lost = new Map(), over = new Map(); let mine = 0;
    for (const f of lampsOf(rig, row.keys)) { const list = wins(f, column), here = list.findIndex((x) => x.row === row); if (here < 0) continue; mine++; if (here) lost.set(list[0].row, { x: list[0], fixtures: [...(lost.get(list[0].row)?.fixtures ?? []), f] }); else for (const x of list.slice(1)) over.set(x.row, x); }
    const name = (x) => (x.stack ? x.stack.name : x.row.who);
    return { lost: [...lost.values()].map(({ x, fixtures }) => ({ name: name(x), cell: x.row.cells[column], fixtures, all: fixtures.length === mine })), over: [...over.values()].map((x) => ({ name: name(x), cell: x.row.cells[column] })) };
  };
  return { rows, played, wins, fate };
}

// ---- the edits. Each one changes this cue (a plain copy), and keeps the order of its rows
/** Runs `run(values, sets)` and keeps the sets that have keys. */
function edit(rig, cue, run) {
  const sets = rowsOf(rig, cue.values, cue.sets).map((r) => [...r.keys]); run(cue.values, sets);
  for (const k of Object.keys(cue.values)) if (!Object.keys(cue.values[k]).length) delete cue.values[k];
  cue.sets = sets.map((set) => set.filter((k) => cue.values[k])).filter((set) => set.length); return cue;
}
const clear = (part, column) => { for (const l of Object.keys(part)) if (columnOf(l) === column || l === `@${column}`) delete part[l]; };
const colourIn = (part) => Object.keys(part).some((l) => isLetter(l) && groupOf(l) === "Colour") || !!part["!Colour"];
/** A fixed value for 1 column. `give(thing)`: the letters for this fixture or group, or null when it cannot take it. With no `give`, the column is empty. */
export const setValue = (rig, cue, keys, column, give) => edit(rig, cue, (values) => {
  for (const k of keys) { const t = rig.thing(ownerOf(k)), got = give?.(t); if (give && !got) continue; clear(values[k], column); if (got) { Object.assign(values[k], copy(got)); if (column === "Colour" && lettersOf(t).includes("d")) values[k].d ??= 100; } }
});
/** The FX of the values goes, and fixed values take its place. */
const unFx = (t, part) => { const got = fxIn(part); for (const l of Object.keys(part)) if (l[0] === "!") delete part[l]; if (!got) return; const column = columnOf(got[0]); if (column === "Intensity" && lettersOf(t).includes("d")) part.d ??= 100; if (column === "Colour" && !colourIn(part) && mixes(t)) Object.assign(part, valuesFor(t, [1, 1, 1])); };
export const fixed = (rig, cue, keys) => edit(rig, cue, (values) => { for (const k of keys) unFx(rig.thing(ownerOf(k)), values[k]); });
/** The 1 FX of a row. It runs over the fixtures of the row in their order. The values below it are set so that the fixtures give light. */
export const setFx = (rig, cue, keys, shape) => edit(rig, cue, (values) => {
  const column = columnOfShape(shape), can = keys.filter((k) => canFx(rig.thing(ownerOf(k)), column)), alone = can.filter((k) => !rig.thing(ownerOf(k)).group);
  for (const k of can) {
    const t = rig.thing(ownerOf(k)), part = values[k], old = fxIn(part), dark = !old && part.d === undefined && !colourIn(part), was = old && columnOf(old[0]) === column && old[1].shape !== "Strobe" && shape !== "Strobe" ? old[1] : null;
    unFx(t, part);
    if (column === "Colour") clear(part, "Colour");
    part[`!${column}`] = { ...fxStart(column, shape), ...(was ? { beats: was.beats, size: was.size, spread: was.spread } : {}), i: t.group ? 0 : alone.indexOf(k), of: t.group ? 1 : alone.length, one: false };
    if (column === "Position") { part.P ??= 50; part.T ??= 60; } else if (lettersOf(t).includes("d")) part.d ??= 100;
    if (column === "Intensity" && dark && mixes(t)) Object.assign(part, valuesFor(t, [1, 1, 1]));
  }
});
/** The beats, the size or the spread of the FX of a row. */
export const tune = (rig, cue, keys, more) => edit(rig, cue, (values) => { for (const k of keys) { const got = fxIn(values[k]); if (got) Object.assign(got[1], more); } });
/** The values of a row for 1 more fixture: what it can do of them, and the same colour. */
function like(row, t) {
  const out = fitted(t, row.part);
  if (Object.keys(row.part).some((l) => isLetter(l) && groupOf(l) === "Colour")) Object.assign(out, valuesFor(t, colourOf(row.thing, (l) => (l === "d" ? 100 : valueIn(row.thing, row.part, l)))));
  for (const [l, v] of Object.entries(row.part)) if (!isLetter(l)) out[l] = copy(v);
  return out;
}
/** Takes a fixture or a group out of 1 set. A group with this fixture becomes its other fixtures. */
function leave(rig, values, set, id) {
  const at = set.indexOf(String(id)); if (at >= 0) { delete values[id]; set.splice(at, 1); return; }
  for (const k of [...set]) { const g = rig.thing(ownerOf(k)); if (!g?.group || !g.ids.includes(id)) continue; ungroup(values, g.id, g.ids.map(rig.thing)); delete values[id]; set.splice(set.indexOf(k), 1, ...g.ids.filter((x) => x !== id).map(String)); }
}
export const takeOut = (rig, cue, keys, id) => edit(rig, cue, (values, sets) => { const set = sets.find((x) => x.includes(keys[0])); if (set) leave(rig, values, set, id); });
/** Puts a fixture or a group in a row. It leaves the row that it was in: it moves. */
export const putIn = (rig, cue, keys, id) => edit(rig, cue, (values, sets) => {
  const set = sets.find((x) => x.includes(keys[0])); if (!set || set.includes(String(id))) return;
  const row = rowsOf(rig, values, [set])[0], t = rig.thing(id), mine = like(row, t);
  for (const other of sets) if (other !== set) leave(rig, values, other, id);
  values[id] = mine; set.push(String(id));
});
/** A new row for 1 or more fixtures or groups, with white light at full. */
export const addRow = (rig, cue, ids) => edit(rig, cue, (values, sets) => {
  const list = [ids].flat();
  for (const id of list) { const t = rig.thing(id); for (const set of sets) leave(rig, values, set, id); values[id] = { ...(mixes(t) ? valuesFor(t, [1, 1, 1]) : {}), ...Object.fromEntries(["d", "o"].filter((l) => lettersOf(t).includes(l)).map((l) => [l, 100])) }; }
  sets.push(list.map(String));
});
export const removeRow = (rig, cue, keys) => edit(rig, cue, (values, sets) => { for (const k of keys) delete values[k]; });
/** A copy of a row for another cue: { who, values }. */
export const clipOf = (row, values) => ({ who: row.who, values: copy(Object.fromEntries(row.keys.map((k) => [k, values[k]]))) });
export const paste = (rig, cue, clip) => edit(rig, cue, (values, sets) => { const keys = Object.keys(clip.values); for (const set of sets) for (const k of keys) { const at = set.indexOf(k); if (at >= 0) set.splice(at, 1); } for (const k of keys) values[k] = copy(clip.values[k]); sets.push(keys); });

// ---- how a cue stack goes on. `how`: the settings of the place that plays it, a button or a cue: { advance, order, end }.
// A place: { cue, back, done, rounds, next, since, stay, inner: { id of a cue stack inside: its place } }
export const ADVANCE = ["As the cues say", "Automatic", "Go"], ORDERS = ["Loop", "Once", "Ping-pong", "Random"], ENDS = ["Stop", "Stay on the last cue"];
/** The time of a cue with no Wait time, when the place makes it go on by itself. */
const WAIT = 4;
/** Does this cue wait for Go at this place? */
export const waitsForGo = (cue, how) => (how?.advance === "Go" ? true : how?.advance === "Automatic" ? false : !cue.time && !(cue.after && cue.plays?.length));
/** The place when he, or the time, comes to the cue `cue`. With Random the next cue is selected now, and each cue stack inside starts at its first cue. */
export function arrive(get, x, cue, rand, now, was = {}) {
  const n = x.cues.length;
  return { cue, back: !!was.back, done: was.done ?? 1, rounds: was.rounds ?? 0, next: n > 1 ? (cue + 1 + Math.floor(rand() * (n - 1))) % n : 0, since: now, stay: false,
    inner: Object.fromEntries(playedBy(get, x.cues[cue]).map((y) => [y.stack.id, arrive(get, y.stack, 0, rand, now)])) };
}
/** The cue that comes: { cue, back }, or "Stop" or "Stay" at the end of a cue stack with Once. */
export function comingOf(x, how, at) {
  const n = x.cues.length, order = how?.order ?? "Loop";
  if (order === "Once") return at.cue + 1 < n ? { cue: at.cue + 1 } : how.end === ENDS[1] ? "Stay" : "Stop";
  if (order === "Random") return { cue: n > 1 ? Math.min(at.next ?? 0, n - 1) : 0 };
  if (order === "Ping-pong" && n > 1) { const to = at.cue + (at.back ? -1 : 1); return to < 0 || to >= n ? { cue: at.back ? 1 : n - 2, back: !at.back } : { cue: to, back: !!at.back }; }
  return { cue: (at.cue + 1) % n };
}
/** Is this the last cue of 1 round? Ping-pong goes up and back, Random plays as many cues as the cue stack has. */
export function endsRound(x, how, at) {
  const to = comingOf(x, how, at); if (typeof to === "string" || x.cues.length < 2) return true;
  return how?.order === "Random" ? at.done >= x.cues.length : to.cue === 0;
}
/** 1 step of the cue stack itself: the new place, or "Stop" or "Stay". */
export function stepOf(get, x, how, at, rand, now) {
  const to = comingOf(x, how, at); if (typeof to === "string") return to;
  const over = endsRound(x, how, at);
  return arrive(get, x, to.cue, rand, now, { back: to.back, done: over ? 1 : at.done + 1, rounds: at.rounds + (over ? 1 : 0) });
}
/** The cue stack inside that Go steps through now: its cue waits for Go, and its round has more cues. */
const insideNext = (get, x, at) => playedBy(get, x.cues[at.cue]).find((y) => { const here = at.inner?.[y.stack.id]; return here && waitsForGo(y.stack.cues[here.cue], y.how) && !endsRound(y.stack, y.how, here); });
/** A press on Go: the new place, or "Stop" or "Stay". */
export function goPlace(get, x, how, at, rand, now) {
  const y = insideNext(get, x, at); if (!y) return stepOf(get, x, how, at, rand, now);
  return { ...at, inner: { ...at.inner, [y.stack.id]: goPlace(get, y.stack, y.how, at.inner[y.stack.id], rand, now) } };
}
/** What the next press on Go, or the next time, brings: { cue } of this cue stack, { stack, cue } of a cue stack inside, "Stop" or "Stay". */
export function nextOf(get, x, how, at) {
  const y = insideNext(get, x, at); if (!y) return comingOf(x, how, at);
  const got = nextOf(get, y.stack, y.how, at.inner[y.stack.id]); return typeof got === "string" || got.stack ? got : { stack: y.stack, cue: got.cue };
}
/** Time passes: the new place, "Stop" or "Stay", or null when nothing is due. `long(x, t)`: the seconds of a time of this cue stack. */
export function duePlace(get, x, how, at, long, rand, now) {
  if (at.stay) return null;
  const cue = x.cues[at.cue], inside = playedBy(get, cue); let inner = at.inner ?? {}, moved = false;
  for (const y of inside) {
    const here = inner[y.stack.id];
    // A cue stack that he put in while the cue plays starts now.
    if (here === undefined) { inner = { ...inner, [y.stack.id]: arrive(get, y.stack, 0, rand, now) }; moved = true; continue; }
    if (!here) continue;
    const got = duePlace(get, y.stack, y.how, here, long, rand, now); if (!got) continue;
    // The cue around it goes on after 1 round, so the first cue does not start again.
    const last = cue.after && endsRound(y.stack, y.how, here);
    inner = { ...inner, [y.stack.id]: last ? { ...here, rounds: here.rounds + 1, stay: true } : got === "Stop" ? null : got === "Stay" ? { ...here, stay: true } : got }; moved = true;
  }
  const after = cue.after && inside.length && how?.advance !== "Go";
  if (after && moved && inside.every((y) => !inner[y.stack.id] || inner[y.stack.id].rounds > 0)) return stepOf(get, x, how, at, rand, now);
  const time = waitsForGo(cue, how) || after ? 0 : cue.time || WAIT;
  if (time && now - at.since > long(x, time) * 1000) return stepOf(get, x, how, at, rand, now);
  return moved ? { ...at, inner } : null;
}
/** "Cue 3, inside it cue 2 of 4". */
export function placeSays(get, x, at) {
  const inner = playedBy(get, x.cues[at.cue]).filter((y) => at.inner?.[y.stack.id] && y.stack.cues.length > 1).map((y) => `cue ${at.inner[y.stack.id].cue + 1} of ${y.stack.cues.length}`);
  return `Cue ${at.cue + 1}${inner.length ? `, inside it ${inner.join(" and ")}` : ""}`;
}
