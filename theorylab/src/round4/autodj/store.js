// The state of Auto-DJ: on or off, the selected rule, each change of the rules, and what it gives to the light of the mockup.
// The rules are in the show (`show.autoDj`), so each change is 1 step of Undo. The plan of a song is calculated again only when the rules or a song change.
import { createEffect, createMemo, createRoot, createSignal, untrack } from "solid-js";
import { createStore } from "solid-js/store";
import { kindOf, lettersOf } from "../model.js";
import { explain, inPart, placeFor, reason, sameWhere, usual, WHERE } from "../rules/rules.js";
import { openSong, p, pause, phasesFor, play, relight, runOn, seek, setAutoDj, setP, showsOf, songs } from "../song-store.js";
import { change, hear, running, selects, setBelow, show, stackOf, undoesFirst } from "../store.js";
import { stackFor } from "../things.js";
import { barAt, inBars, ready, segments, stretches, timeAt } from "./plan.js";

export const FUNCTIONS = { haze: "Haze machine on" };
export const [dj, setDj] = createStore({ on: false, sel: null, keep: null, draft: null, before: null });
/** The rules in the list. A rule that a press on a phase made is a draft until it gets a cue stack: it is not in the show and not a step of Undo. */
export const rules = () => { const list = show.autoDj.rules; return dj.draft ? list.toSpliced(placeFor(list, dj.draft.where), 0, dj.draft) : list; };
export const functions = () => show.autoDj.functions;
export const isDraft = (id) => dj.draft?.id === id;
export const ruleById = (id) => rules().find((r) => r.id === id) ?? functions().find((r) => r.id === id);
export const selRule = () => ruleById(dj.sel);
/** All rules as 1 text: a drag ends when it changes. */
export const rulesText = () => JSON.stringify([rules(), functions()]);
/** The number of a rule in the list, from 1. */
export const numberOf = (id) => rules().findIndex((r) => r.id === id) + 1;
export const stacksOf = (r) => r.then.stacks?.filter(stackOf) ?? [];
/** Selects a rule. A draft that is not selected any more goes away. */
export const select = (id) => { if (id !== dj.sel) setDj({ sel: id, keep: null, draft: isDraft(id) ? dj.draft : null }); };
selects(() => dj.sel, select);

// ---- the plan of each song
export const plans = createRoot(() => createMemo(() => {
  const list = rules().filter((r) => !r.off).map((r) => ({ ...r, then: { ...r.then, stacks: stacksOf(r) } })), effects = functions().filter((r) => !r.off), turns = new Map();
  return new Map(songs().map((song) => {
    const bars = inBars(song, phasesFor(song)), has = showsOf(song.id), recorded = !!has.cues || has.own;
    // A song with recorded light gets nothing from the rules: it plays as with Auto-DJ off.
    const segs = recorded ? bars.parts.map((q, part) => ({ from: q.from, to: q.to, part, rule: null, under: [], stack: null })) : segments(list, bars, song.id, turns);
    return [song.id, { ...bars, song, recorded, segs, fns: recorded ? [] : stretches(effects, bars), cues: show.songs.by[song.id]?.cues?.filter((c) => stackOf(c.stack)) ?? [] }];
  }));
}));
export const planOf = (id) => plans().get(id);
export const segAt = (got, bar) => got?.segs.find((g) => g.from <= bar && bar < g.to);
/** The bar of a time of a song. A time on the line of a bar is in that bar. */
export const barNow = (got, t) => barAt(got.song, t) + 0.01;
/** The share of the bars of all songs where no rule plays, from 0 to 1. */
export const holes = () => { let none = 0, sum = 0; for (const { segs, recorded } of plans().values()) for (const g of segs) { sum += g.to - g.from; if (!g.rule && !recorded) none += g.to - g.from; } return sum ? none / sum : 0; };
/** How long a phase with this label mostly is, in bars. */
export const barsOfLabel = (label) => { const all = [...plans().values()].flatMap((x) => x.parts.filter((q) => label === "any" || q.is === label).map((q) => q.to - q.from)).sort((a, b) => a - b); return all[all.length >> 1] ?? 16; };
export const mostOfLabel = (label) => Math.max(1, ...[...plans().values()].map((x) => x.parts.filter((q) => label === "any" || q.is === label).length));
export const guess = (label, by) => usual([...plans().values()], label, by);

/** Why a rule plays in no song of the set: { by: the nearest rule above that hides it, so above that one it plays, or null when no song has its shape }, or null when it plays somewhere. */
function whyNever(r) {
  const all = [...plans().values()].filter((x) => !x.recorded);
  if (!all.length || all.some((x) => (r.then.fn ? x.fns : x.segs).some((g) => g.rule === r.id))) return null;
  const hiders = new Set(all.flatMap((x) => x.parts.flatMap((_, i) => { const fit = inPart(r.where, x, i); return fit.why === undefined ? x.segs.filter((g) => g.part === i && g.from < fit.to && g.to > fit.from && g.rule).map((g) => g.rule) : []; })));
  return { by: rules().findLast((y) => hiders.has(y.id))?.id ?? null };
}

const nevers = createRoot(() => createMemo(() => new Map([...rules(), ...functions()].map((r) => [r.id, whyNever(r)]))));

/** What a rule does at `bar` of a song, in words: { is: "plays" | "here" | "soon" | "not" | "never" | "off" | "empty", text, k: the block that says it, by: the rule that hides it }.
 * "Plays now" and "In N bars" come only from the plan, where each bar has the rule that wins. */
export function stateOf(r, got, bar) {
  const k = r.where.at, says = (is, text, more) => ({ is, text, k, ...more });
  if (r.off) return says("off", "Off");
  if (!r.then.fn && !stacksOf(r).length) return says("empty", "Add a cue stack");
  const never = nevers().get(r.id);
  if (never) return says("never", never.by ? `Never plays: rule ${numberOf(never.by)} above hides it` : "Never plays: no song has this shape", { by: never.by });
  if (!dj.on) return says("off", "Auto-DJ is off");
  if (!got) return says("not", "");
  if (got.recorded) return says("not", "The desk plays the recording of this song");
  const pieces = r.then.fn ? got.fns.filter((f) => f.rule === r.id).map((f) => ({ ...f, under: [] })) : got.segs;
  const x = explain(r, pieces, got, bar), count = (n) => `${Math.ceil(n)} ${Math.ceil(n) === 1 ? "bar" : "bars"}`;
  if (x.is === "plays") {
    const runs = p.run?.song === got.song.id && (r.then.fn ? hazing() : gives(segAt(got, bar)?.stack));
    return runs && p.playing ? says("plays", "Plays now") : says("here", runs ? "Paused here" : "Starts with Play");
  }
  if (x.is === "under") return says("not", `Rule ${numberOf(x.by)} above wins`);
  if (x.is === "later") return says("soon", `In ${count(x.inBars)}`);
  if (!got.parts.some((_, i) => inPart(r.where, got, i).why === undefined)) return says("not", "Not in this song");
  const no = reason(r.where, got, bar);
  if (no) return says("not", no.text, { k: no.k });
  // It fits this phase, and the plan has it nowhere from here on: its bars are over, or a rule above has them.
  const i = got.parts.findIndex((q) => q.from <= bar && bar < q.to), fit = inPart(r.where, got, i), winner = segAt(got, fit.from)?.rule;
  return says("not", bar >= fit.to ? "Its bars are over" : winner && winner !== r.id ? `Rule ${numberOf(winner)} above wins` : "Not again in this song");
}

// ---- the light
/** Does this cue stack give light now, because the song started it? */
export const gives = (stack) => running().some((r) => r.song && r.x.id === stack);
setAutoDj({
  on: () => dj.on,
  replaces: (id) => dj.on && !planOf(id)?.recorded,
  at: (id, t, list) => {
    const got = planOf(id), g = got && segAt(got, barNow(got, t));
    if (!g?.stack || list.some((x) => x.stack === g.stack)) return [];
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
/** To a bar of a song. What played goes on playing, from there. While nothing runs, for example after Stop all, only the playhead moves. `start`: it plays from there. */
export function djGo(id, bar, start) {
  const got = planOf(id), playing = start || p.playing; if (!got) return;
  if (!p.run && !playing) { openSong(id); return setP("t", timeAt(got.song, bar)); }
  if (id !== p.open) { pause(); openSong(id); }
  seek(timeAt(got.song, bar)); if (playing && !p.playing) play();
}
/** Play and Pause, also Space. While a song plays it pauses that one, also when he looks at another one. */
export const djPlay = () => (p.playing && p.run?.song !== p.open ? pause() : play());

// ---- changes of the rules: each is 1 step of Undo, and its name says which rule
const copy = (x) => JSON.parse(JSON.stringify(x));
const edit = (what, make) => change(what, (d) => make(d.autoDj, d));
const find = (a, id) => a.rules.find((r) => r.id === id) ?? a.functions.find((r) => r.id === id);
const called = (id) => (numberOf(id) ? `rule ${numberOf(id)}` : "function");
/** Puts a new rule at its place. Only here a rule gets its place by what it says: an edit never moves it. */
const insert = (list, r) => list.splice(placeFor(list, r.where), 0, r);
let drafts = 0;
/** A new rule with this place, as a draft. */
export function newRule(where) {
  const id = -++drafts, before = dj.draft ? dj.before : dj.sel; setDj({ draft: { id, where: copy(where), then: { stacks: [], pick: "chance", every: 0 } }, sel: id, keep: null, before }); return id;
}
const dropDraft = () => setDj({ draft: null, sel: dj.before });
undoesFirst({ name: () => (dj.draft ? "New rule" : null), undo: dropDraft });
/** The rule with this place, or a new draft. */
export function pickPlace(where) {
  const old = rules().find((r) => sameWhere(r.where, where)); if (!old) return newRule(where);
  select(old.id); return old.id;
}
export function reshape(id, where) {
  const r = ruleById(id); if (!r || sameWhere(r.where, where)) return;
  if (isDraft(id)) return setDj("draft", "where", copy(where));
  const was = dj.keep ?? (!r.then.fn && stacksOf(r).length ? copy(r) : null);
  edit(`Change ${called(id)}`, (a) => { find(a, id).where = copy(where); });
  setDj("keep", was && !sameWhere(was.where, where) ? copy(was) : null);
}
/** Puts the rule as it was before he changed its place below it again. */
export function keepOld() {
  const was = copy(dj.keep);
  edit(`Keep old ${called(dj.sel)}`, (a, d) => { const i = a.rules.findIndex((r) => r.id === dj.sel); a.rules.splice(Math.max(i + 1, placeFor(a.rules, was.where)), 0, { ...was, id: d.next++ }); });
  setDj("keep", null);
}
export const setThen = (id, part) => edit(`Change ${called(id)}`, (a) => Object.assign(find(a, id).then, part));
/** Adds a cue stack to a rule, and gives the id that the rule has then. */
export function addStack(id, thing) {
  const name = `Add ${thing.name}, ${called(id)}`;
  if (!isDraft(id)) { edit(name, (a, d) => { const stack = stackFor(d, thing), r = find(a, id); r.then.stacks = [...r.then.stacks.filter((x) => x !== stack), stack]; }); return id; }
  // The first cue stack makes the draft a rule of the show. The rule is 1 step of Undo, and its cue stack the next one.
  const rule = copy(dj.draft), number = called(id); let made;
  dropDraft();
  edit(`Add ${number}`, (a, d) => { made = rule.id = d.next++; insert(a.rules, rule); });
  setDj("sel", made);
  return addStack(made, thing);
}
export const dropStack = (id, stack) => edit(`Remove ${stackOf(stack).name}, ${called(id)}`, (a) => { const r = find(a, id); r.then.stacks = r.then.stacks.filter((x) => x !== stack); });
/** Moves a rule to the place `to` of the list, from 0. */
export const moveRule = (id, to) => { if (!isDraft(id)) edit(`Move ${called(id)}`, (a) => { const i = a.rules.findIndex((r) => r.id === id), [x] = a.rules.splice(i, 1); a.rules.splice(Math.max(0, Math.min(a.rules.length, to)), 0, x); }); };
export const toggleRule = (id) => { if (!isDraft(id)) edit(`${ruleById(id).off ? "Turn on" : "Turn off"} ${called(id)}`, (a) => { const r = find(a, id); r.off = !r.off; }); };
export function removeRule(id) {
  const list = ruleById(id).then.fn ? functions() : rules(), i = list.findIndex((r) => r.id === id), next = list[i + 1] ?? list[i - 1];
  if (isDraft(id)) return dropDraft();
  edit(`Remove ${called(id)}`, (a) => { a.rules = a.rules.filter((r) => r.id !== id); a.functions = a.functions.filter((r) => r.id !== id); });
  if (dj.sel === id) select(next?.id ?? rules()[0]?.id ?? null);
}
export function copyRule(id) {
  let made; edit(`Copy ${called(id)}`, (a, d) => { const list = find(a, id).then.fn ? a.functions : a.rules, i = list.findIndex((r) => r.id === id); made = d.next++; list.splice(i + 1, 0, { ...copy(list[i]), id: made }); });
  select(made);
}
export function addFunction() {
  let id; edit("Add function", (a, d) => { id = d.next++; a.functions.push({ id, where: { ...copy(WHERE), span: { edge: "start", bars: 4 } }, then: { fn: "haze" } }); });
  select(id);
}
const selectFirst = () => select((rules().find((r) => sameWhere(r.where, WHERE)) ?? rules()[0])?.id ?? null);
export const addReady = () => { setDj("draft", null); change("Add ready rules", (d) => { d.autoDj = ready(d.stacks, () => d.next++); }); selectFirst(); };
hear("garage", (what) => { change(what, (d) => { d.autoDj = ready(d.stacks, () => d.next++); }); selectFirst(); setWantsFree(true); });
/** After the Garage example, Auto-DJ first shows a song that the rules can light: one with no recorded light. */
export const [wantsFree, setWantsFree] = createSignal(false);
export function showFreeSong() {
  setWantsFree(false); if (p.run || !planOf(p.open)?.recorded) return;
  const free = songs().find((x) => !planOf(x.id).recorded); if (free) openSong(free.id);
}
hear("new", () => setDj({ sel: null, keep: null, draft: null }));
