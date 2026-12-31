// The contents of a cue, and how a cue stack goes on. Each function is a calculation on plain data: no state, no screen.
// The cue: { values, plays, time, after }. `values` are the values of the cue itself, as each cue has them.
// `plays`: the cue stacks that it plays, each one as { stack: id, advance, order, end }.
// `rig`: { thing(id), inside(group, id), palette(id) }. `get(id)`: the cue stack.
import { colourName, colourOf, css, fxOn, groupOf, isLetter, lettersOf, LETTERS, mixes, ownerOf, runs, says, ungroup, valueIn, valuesFor } from "../model.js";
import { isChoice } from "../ranges.js";

const copy = (x) => JSON.parse(JSON.stringify(x));
export const COLUMNS = ["Intensity", "Colour", "Position", "Beam"];
/** The column of a letter or an FX of the values, or null for the mark of a palette. */
export const columnOf = (l) => (l[0] === "@" ? null : l === "!Script" ? "Colour" : l[0] === "!" ? l.slice(1) : l[0] === "o" ? "Intensity" : groupOf(l) === "Other" ? "Beam" : groupOf(l));
/** The 1 FX of these values: [letter, fx], or undefined. */
export const fxIn = (part) => Object.entries(part ?? {}).find(([l, v]) => l[0] === "!" && fxOn(v));
export const speedText = (fx) => (fx.shape === "Strobe" ? `${1 / fx.beats} in 1 beat` : `${fx.beats} ${fx.beats === 1 ? "beat" : "beats"}`);

// ---- what a line says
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
/** The values of 1 cell as words. */
export const cellSays = (cell) => (!cell ? "no value" : cell.fx ? `${cell.text} FX, ${cell.sub}` : [cell.text, cell.sub].filter(Boolean).join(", "));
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
/** Who, short enough for 1 line: with more than 3 keys only the numbers: "40 groups". */
function whoShort(rig, keys) {
  if (keys.length <= 3) return whoOf(rig, keys);
  const groups = keys.filter((k) => rig.thing(ownerOf(k))?.group).length, count = (n, one) => n && `${n} ${one}${n > 1 ? "s" : ""}`;
  return [count(groups, "group"), count(keys.length - groups, "fixture")].filter(Boolean).join(", ");
}
/** The lines of a cue: equal values of 1 column are 1 line: { id, kind, keys, who, text, cell, thing, part }.
 *  `apart(key)`: keys with another mark are other lines. `only`: the fixtures and groups that it shows, or null for all. A group that is only partly in `only` becomes those fixtures. */
export function linesOf(rig, values, only, apart) {
  const by = new Map();
  for (const [key, part] of Object.entries(values)) {
    const thing = rig.thing(ownerOf(key)); if (!thing) continue;
    const all = only && lampsOf(rig, [key]), mine = all?.filter((f) => only.has(f.id));
    if (mine && !mine.length) continue;
    for (const kind of COLUMNS) {
      const cell = cellOf(rig, thing, part, kind); if (!cell) continue;
      const keys = !mine || mine.length === all.length ? [key] : mine.map((f) => String(f.id)).filter((k) => !values[k] || !cellOf(rig, rig.thing(ownerOf(k)), values[k], kind)); if (!keys.length) continue;
      const same = `${kind} ${cellSays(cell)} ${apart?.(key) ?? ""}`; if (!by.has(same)) by.set(same, { kind, keys: [], cell, thing, part }); by.get(same).keys.push(...keys);
    }
  }
  const lines = [...by.values()].sort((a, b) => COLUMNS.indexOf(a.kind) - COLUMNS.indexOf(b.kind));
  const word = (l) => `${l.kind} ${l.cell.text}`, count = new Map(); for (const l of lines) count.set(word(l), (count.get(word(l)) ?? 0) + 1);
  return lines.map((l) => ({ ...l, id: `${l.kind} ${l.keys[0]}`, who: whoShort(rig, l.keys), text: count.get(word(l)) > 1 || (l.kind === "Position" && !l.cell.fx) ? [l.cell.text, l.cell.sub].filter(Boolean).join(", ") : l.cell.text }));
}

// ---- the edits. Each one changes this cue (a plain copy)
/** Takes the values of 1 column away from these keys. A key with no values of its own has them from its group, so the group becomes its fixtures first. */
export function dropColumn(rig, cue, keys, column) {
  const values = cue.values;
  for (const k of keys) {
    if (!values[k]) for (const g of Object.keys(values)) { const t = rig.thing(ownerOf(g)); if (t?.group && t.ids.includes(Number(k))) { ungroup(values, t.id, t.ids.map(rig.thing)); delete values[t.id]; } }
    for (const l of Object.keys(values[k] ?? {})) if (columnOf(l) === column || l === `@${column}`) delete values[k][l];
    if (values[k] && !Object.keys(values[k]).length) delete values[k];
  }
  return cue;
}
/** White light at full for fixtures and groups that are not in the cue. */
export function addThings(rig, cue, ids) {
  for (const id of ids) { const t = rig.thing(id); cue.values[id] ??= { ...(mixes(t) ? valuesFor(t, [1, 1, 1]) : {}), ...Object.fromEntries(["d", "o"].filter((l) => lettersOf(t).includes(l)).map((l) => [l, 100])) }; }
  return cue;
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
