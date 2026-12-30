// The state of Auto-DJ: on or off, the selected rule, each change of the rules, and what it gives to the light of the mockup.
// The rules are in the show (`show.autoDj`), so each change is 1 step of Undo. The plan of a song is calculated again only when the rules or a song change.
import { createEffect, createMemo, createRoot, untrack } from "solid-js";
import { createStore } from "solid-js/store";
import { kindOf, lettersOf } from "../model.js";
import { along, explain, inPart, placeFor, sameWhere, usual, WHERE } from "../rules/rules.js";
import { openSong, p, pause, phasesFor, play, relight, runOn, seek, setAutoDj, songs } from "../song-store.js";
import { change, hear, running, selects, setBelow, show, stackOf } from "../store.js";
import { stackFor } from "../things.js";
import { barAt, inBars, ready, segments, stretches, timeAt } from "./plan.js";

export const FUNCTIONS = { haze: "Haze machine on" };
export const [dj, setDj] = createStore({ on: false, sel: null, keep: null });
export const rules = () => show.autoDj.rules, functions = () => show.autoDj.functions;
export const ruleById = (id) => rules().find((r) => r.id === id) ?? functions().find((r) => r.id === id);
export const selRule = () => ruleById(dj.sel);
/** The number of a rule in the list, from 1. */
export const numberOf = (id) => rules().findIndex((r) => r.id === id) + 1;
export const stacksOf = (r) => r.then.stacks?.filter(stackOf) ?? [];
export const select = (id) => { if (id !== dj.sel) setDj({ sel: id, keep: null }); };
selects(() => dj.sel, (id) => setDj({ sel: id, keep: null }));

// ---- the plan of each song
export const plans = createRoot(() => createMemo(() => {
  const list = rules().filter((r) => !r.off).map((r) => ({ ...r, then: { ...r.then, stacks: stacksOf(r) } })), effects = functions().filter((r) => !r.off);
  return new Map(songs().map((song) => {
    const bars = inBars(song, phasesFor(song)), own = show.songs.by[song.id];
    const segs = segments(list, bars, song.id).map((g) => (own?.of?.[bars.parts[g.part].is] ? { ...g, own: true } : g));
    return [song.id, { ...bars, song, segs, fns: stretches(effects, bars), cues: own?.cues?.filter((c) => stackOf(c.stack)) ?? [] }];
  }));
}));
export const planOf = (id) => plans().get(id);
export const segAt = (got, bar) => got?.segs.find((g) => g.from <= bar && bar < g.to);
/** The bar of a time of a song. A time on the line of a bar is in that bar. */
export const barNow = (got, t) => barAt(got.song, t) + 0.01;
/** The share of the bars of all songs where no rule plays, from 0 to 1. */
export const holes = () => { let none = 0, sum = 0; for (const { segs } of plans().values()) for (const g of segs) { sum += g.to - g.from; if (!g.rule && !g.own) none += g.to - g.from; } return sum ? none / sum : 0; };
/** How long a phase with this label mostly is, in bars. */
export const barsOfLabel = (label) => { const all = [...plans().values()].flatMap((x) => x.parts.filter((q) => label === "any" || q.is === label).map((q) => q.to - q.from)).sort((a, b) => a - b); return all[all.length >> 1] ?? 16; };
export const mostOfLabel = (label) => Math.max(1, ...[...plans().values()].map((x) => x.parts.filter((q) => label === "any" || q.is === label).length));
export const guess = (label, by) => usual([...plans().values()], label, by);

/** What a rule does at `bar` of a song, in words: { is: "plays" | "soon" | "not" | "off" | "empty", text }. */
export function stateOf(r, got, bar) {
  if (r.off) return { is: "off", text: "Off" };
  if (!r.then.fn && !stacksOf(r).length) return { is: "empty", text: "Add a cue stack" };
  if (!dj.on) return { is: "off", text: "Auto-DJ is off" };
  if (!got) return { is: "not", text: "" };
  const pieces = r.then.fn ? got.fns.filter((f) => f.rule === r.id).map((f) => ({ ...f, under: [] })) : got.segs;
  const x = explain(r, pieces, got, bar), count = (n) => `${Math.ceil(n)} ${Math.ceil(n) === 1 ? "bar" : "bars"}`;
  if (x.is === "plays") {
    const g = segAt(got, bar), runs = p.run?.song === got.song.id && (r.then.fn ? hazing() : gives(g?.stack));
    if (g?.own && !r.then.fn) return { is: "not", text: "Recorded light plays here" };
    return runs && p.playing ? { is: "plays", text: "Plays now" } : { is: "here", text: runs ? "Paused here" : "Starts with Play" };
  }
  if (x.is === "under") return { is: "not", text: `Rule ${numberOf(x.by)} above wins` };
  if (x.is === "later") return { is: "soon", text: `In ${count(x.inBars)}` };
  if (!got.parts.some((_, i) => inPart(r.where, got, i).why === undefined)) return { is: "not", text: "Not in this song" };
  return { is: "not", text: along(r.where, got, bar).stop?.text ?? "Not again in this song" };
}

// ---- the light
/** Does this cue stack give light now, because the song started it? */
export const gives = (stack) => running().some((r) => r.song && r.x.id === stack);
setAutoDj({
  on: () => dj.on,
  at: (id, t, list) => {
    const got = planOf(id), g = got && segAt(got, barNow(got, t));
    if (!g?.stack || g.own || list.some((x) => x.stack === g.stack)) return [];
    return [{ key: `auto ${g.rule} ${g.turn} ${g.stack}`, stack: g.stack, from: timeAt(got.song, g.from), fade: null }];
  },
  next: (id) => runOn(songBeside(id, 1).id),
});
createRoot(() => createEffect(() => { dj.on; plans(); untrack(relight); }));
const hazeValues = () => Object.fromEntries(show.fixtures.filter((f) => kindOf(f) === "Haze").map((f) => [f.id, Object.fromEntries(lettersOf(f).filter((l) => "dsuo".includes(l)).map((l) => [l, 100]))]));
/** Does a function play now, where the song that runs is? */
export const hazing = createRoot(() => createMemo(() => { const got = dj.on && p.run && planOf(p.run.song); if (!got) return false; const bar = barNow(got, p.run.t); return got.fns.some((f) => f.from <= bar && bar < f.to); }));
createRoot(() => createEffect(() => setBelow(hazing() ? [{ values: hazeValues() }] : [])));

// ---- the songs of the set
export const songBeside = (id, by) => { const list = songs(), i = list.findIndex((x) => x.id === id); return list[(i + by + list.length) % list.length]; };
/** To a bar of a song. What played goes on playing, from there. */
export function djGo(id, bar) {
  const got = planOf(id), playing = p.playing; if (!got) return;
  if (id !== p.open) { pause(); openSong(id); }
  seek(timeAt(got.song, bar)); if (playing && !p.playing) play();
}

// ---- changes of the rules: each is 1 step of Undo
const copy = (x) => JSON.parse(JSON.stringify(x));
const edit = (what, make) => change(what, (d) => make(d.autoDj, d));
const find = (a, id) => a.rules.find((r) => r.id === id) ?? a.functions.find((r) => r.id === id);
export function addRule(where) {
  let id; edit("Add rule", (a, d) => { id = d.next++; a.rules.splice(placeFor(a.rules, where), 0, { id, where: copy(where), then: { stacks: [], pick: "chance", every: 0 } }); });
  select(id); return id;
}
/** The rule with this place, or a new one. */
export const pickPlace = (where) => { const old = rules().find((r) => sameWhere(r.where, where)); if (old) { select(old.id); return old.id; } return addRule(where); };
/** A new place for a rule. A rule that now says more than a rule above it moves up, so that it still plays. */
export function reshape(id, where) {
  const r = ruleById(id); if (!r || sameWhere(r.where, where)) return;
  const effect = !!r.then.fn, was = dj.keep ?? (!effect && stacksOf(r).length ? copy(r) : null);
  edit("Change rule", (a) => {
    const list = effect ? a.functions : a.rules, i = list.findIndex((x) => x.id === id); list[i].where = copy(where);
    if (effect) return;
    const to = Math.min(i, placeFor(list.filter((x) => x.id !== id), where));
    if (to !== i) { const [x] = list.splice(i, 1); list.splice(to, 0, x); }
  });
  setDj("keep", was && !sameWhere(was.where, where) ? copy(was) : null);
}
/** Puts the rule as it was before he changed its place below it again. */
export function keepOld() {
  const was = copy(dj.keep);
  edit("Keep rule", (a, d) => { const i = a.rules.findIndex((r) => r.id === dj.sel); a.rules.splice(Math.max(i + 1, placeFor(a.rules, was.where)), 0, { ...was, id: d.next++ }); });
  setDj("keep", null);
}
export const setThen = (id, part) => edit("Change rule", (a) => Object.assign(find(a, id).then, part));
export const addStack = (id, thing) => edit(`Add ${thing.name}`, (a, d) => { const stack = stackFor(d, thing), r = find(a, id); r.then.stacks = [...r.then.stacks.filter((x) => x !== stack), stack]; });
export const dropStack = (id, stack) => edit(`Remove ${stackOf(stack).name}`, (a) => { const r = find(a, id); r.then.stacks = r.then.stacks.filter((x) => x !== stack); });
/** Moves a rule to the place `to` of the list, from 0. */
export const moveRule = (id, to) => edit("Move rule", (a) => { const i = a.rules.findIndex((r) => r.id === id), [x] = a.rules.splice(i, 1); a.rules.splice(Math.max(0, Math.min(a.rules.length, to)), 0, x); });
export const toggleRule = (id) => edit(ruleById(id).off ? "Rule on" : "Rule off", (a) => { const r = find(a, id); r.off = !r.off; });
export function removeRule(id) {
  const list = ruleById(id).then.fn ? functions() : rules(), i = list.findIndex((r) => r.id === id), next = list[i + 1] ?? list[i - 1];
  edit("Remove rule", (a) => { a.rules = a.rules.filter((r) => r.id !== id); a.functions = a.functions.filter((r) => r.id !== id); });
  if (dj.sel === id) select(next?.id ?? rules()[0]?.id ?? null);
}
export function copyRule(id) {
  let made; edit("Copy rule", (a, d) => { const list = find(a, id).then.fn ? a.functions : a.rules, i = list.findIndex((r) => r.id === id); made = d.next++; list.splice(i + 1, 0, { ...copy(list[i]), id: made }); });
  select(made);
}
export function addFunction() {
  let id; edit("Add function rule", (a, d) => { id = d.next++; a.functions.push({ id, where: { ...copy(WHERE), span: { edge: "start", bars: 4 } }, then: { fn: "haze" } }); });
  select(id);
}
const selectFirst = () => select((rules().find((r) => sameWhere(r.where, WHERE)) ?? rules()[0])?.id ?? null);
export const addReady = () => { change("Add ready rules", (d) => { d.autoDj = ready(d.stacks, () => d.next++); }); selectFirst(); };
hear("garage", (what) => { change(what, (d) => { d.autoDj = ready(d.stacks, () => d.next++); }); selectFirst(); });
hear("new", () => setDj({ sel: null, keep: null }));
