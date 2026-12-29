// The open song, its clock, the deck, and each change of the show of a song. The clock and the deck are simulated: the mockup plays no sound.
// The show keeps `songs`: `all` has the cue stacks of each phase label for all songs, and `by` has for 1 song its own ones (`of`), its corrected phases and its cues.
import { batch, createEffect, createMemo, createRoot, untrack } from "solid-js";
import { createStore, produce } from "solid-js/store";
import { change, clock, fillPage, go, pressUp, s, set, setShow, show, SPEEDS, stackOf, stop, undoName } from "./store.js";
import { stackFor } from "./things.js";
import { barsOf, borderAt, follow, LABELS, movedCue, phaseAt, phasesOf, placeCue, placeOf, playsAt, slid, snap, SONGS, split, stepAt, WHOLE, withBorder, withLabel, without, zoomed } from "./songs.js";

export const ROWS = [WHOLE, ...LABELS];
export const [p, setP] = createStore({ open: SONGS[0].id, find: "", t: 0, playing: false, lit: false, live: false, take: [], perform: false, deck: null, view: [0, SONGS[0].length], sel: null, forAll: false });
export const song = createRoot(() => createMemo(() => SONGS.find((x) => x.id === p.open)));
const say = (text) => set("say", text), own = (id = p.open) => show.songs?.by?.[id];
export const phaseList = () => own()?.phases ?? song().phases;
export const phases = createRoot(() => createMemo(() => phasesOf(song(), phaseList())));
/** The cues whose cue stack is in the show. */
export const cues = createRoot(() => createMemo(() => (own()?.cues ?? []).filter((c) => stackOf(c.stack)).sort((a, b) => a.at - b.at)));
/** Does this song have cue stacks of its own for these phases? */
export const isOwn = (label) => !!own()?.of?.[label];
const some = (list) => (list ?? []).filter(stackOf);
/** The cue stacks of a label, in all songs or in the open one. */
export const stacksOf = (label, all = p.forAll) => some((!all && own()?.of?.[label]) || show.songs?.all?.[label]);
export const showsOf = (id) => ({ cues: some(own(id)?.cues?.map((c) => c.stack)).length, own: Object.keys(own(id)?.of ?? {}).length > 0 });
export const phasesFor = (x) => phasesOf(x, own(x.id)?.phases ?? x.phases);
export const now = createRoot(() => createMemo(() => phaseAt(phases(), p.t).i));
export const selCue = () => (p.sel?.kind === "cue" ? cues().find((c) => c.id === p.sel.id) : undefined);
export const selPhase = () => (p.sel?.kind === "phase" ? phases()[p.sel.i] : undefined);
export const selLabel = () => (p.sel?.kind === "label" ? p.sel.label : selPhase()?.label);
/** What gives light at a time: the highest first. */
export const at = (t) => playsAt(phases(), (label) => stacksOf(label, false), cues(), t);
export const long = (x, n) => (x.unit === "Beats" ? n * song().period : n) / SPEEDS[x.speed ?? "Normal"];

// ---- the light: a cue stack of the song plays below each one that he starts by hand. `at` is below 1, and `held` keeps it when another one covers it.
const bySong = (e) => e?.song && e.at < 1, byHand = () => Object.entries(s.play).filter(([, e]) => e && !bySong(e)).map(([id]) => Number(id)); let seen = new Set();
/** Starts what starts now and stops what ends. What he stopped by hand stays off to its next start. `jump`: the playhead went to another place, so all of it starts at its right cue. */
function shine(jump) {
  const list = p.lit ? at(p.t) : [], off = Object.entries(s.play).filter(([id, e]) => bySong(e) && !list.some((x) => x.stack === Number(id))).map(([id]) => Number(id)), hand = byHand(), up = list.filter((x) => (jump || !seen.has(x.key)) && !hand.includes(x.stack));
  seen = new Set(list.map((x) => x.key)); if (!off.length && !up.length) return;
  batch(() => {
    for (const id of off) if (up.length) set("play", id, undefined); else stop(id);
    for (const x of [...up].reverse()) { const got = stepAt(stackOf(x.stack), Math.max(0, p.t - x.from), long); if (!got) continue; const { cue, rest } = got; go(x.stack, cue, { held: true, ...(jump ? { fade: 0 } : x.fade !== null ? { fade: x.fade } : {}) }); set("play", x.stack, { song: true, since: performance.now() - rest * 1000 }); }
    list.forEach((x, i) => { if (!hand.includes(x.stack) && s.play[x.stack]) set("play", x.stack, "at", (list.length - i) / (list.length + 1)); });
  });
}
// A change of the song that plays shows on the stage at once.
createRoot(() => createEffect(() => { cues(); phases(); ROWS.forEach((l) => stacksOf(l, false)); if (p.lit) untrack(() => shine()); }));

// ---- the clock
let raf = 0, last = 0;
const run = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };
const deckHere = () => p.perform && p.deck?.song === p.open;
function tick(time) {
  const dt = Math.min(0.5, Math.max(0, time - last) / 1000), x = song(); last = time; raf = 0;
  batch(() => {
    if (p.deck) setP("deck", "t", (t) => Math.min(SONGS.find((y) => y.id === p.deck.song).length, t + dt * p.deck.rate));
    if (!p.playing && !deckHere()) return; const t = Math.min(x.length, deckHere() ? p.deck.t : p.t + dt); setP("t", t); clock.beats = (t - x.first) / x.period; shine(); if (p.live) listen(t);
    // The playhead that leaves the part that shows turns the page.
    const [a, b] = p.view; if (t > b || t < a) setP("view", slid([a, b], t - a - (b - a) * 0.05, x.length));
    if (t >= x.length) { pause(); if (p.deck) setP("perform", false), setP("deck", null); }
  });
  if (p.playing || p.deck) raf = requestAnimationFrame(tick);
}
/** FX and cue stacks in beats follow the song. */
const follows = () => setShow("tempo", "bpm", song().bpm);
export function play() {
  if (p.perform) return say("VirtualDJ plays the song. Set PERFORM off to use Play"); if (p.playing) return pause();
  batch(() => { if (p.t >= song().length - 0.1) setP("t", 0); follows(); setP({ playing: true, lit: true }); shine(true); }); run();
}
export function pause() { if (p.live && p.playing) endLive(); setP("playing", false); }
export function seek(t) { if (p.perform) return say("VirtualDJ moves the playhead. Set PERFORM off to move it here"); batch(() => { setP({ t: Math.max(0, Math.min(song().length - 0.05, t)), lit: true }); clock.beats = (p.t - song().first) / song().period; shine(true); }); }
/** From 1 bar before the selected phase or cue. */
export const before = () => { const from = selPhase()?.from ?? selCue()?.at ?? phases()[now()].from; seek(from - song().period * 4); if (!p.perform && !p.playing) play(); };
export function openSong(id) {
  if (id === p.open) return; if (p.live) endLive();
  batch(() => { setP({ open: id, playing: false, lit: false, t: 0, sel: null }); shine(); setP("view", [0, song().length]); if (deckHere()) { follows(); setP({ t: p.deck.t, lit: true }); shine(true); } });
}
/** PERFORM: the playhead follows the deck of VirtualDJ that has the open song. */
export function perform() {
  if (p.live) endLive(); if (p.perform) return setP({ perform: false, deck: null, playing: false }); const id = p.open; setP({ perform: true, playing: false });
  setTimeout(() => { if (!p.perform || p.deck) return; batch(() => { setP("deck", { song: id, t: SONGS.find((x) => x.id === id) === song() ? p.t : 0, rate: 1.015 }); if (deckHere()) { follows(); setP("lit", true); shine(true); } }); run(); }, 1500);
}
export const deckSong = () => p.deck && SONGS.find((x) => x.id === p.deck.song);

// ---- what shows of the song
export const zoom = (by, t = p.t) => setP("view", (v) => zoomed(song(), v, by, t < v[0] || t > v[1] ? (v[0] + v[1]) / 2 : t));
export const slide = (by) => setP("view", (v) => slid(v, by, song().length));
let part = null; export const isWhole = () => p.view[1] - p.view[0] > song().length - 0.1;
export function whole() { if (!isWhole()) { part = { song: p.open, view: [...p.view] }; setP("view", [0, song().length]); } else if (part?.song === p.open) setP("view", part.view); else { const x = selPhase() ?? phases()[now()], bar = song().period * 4; setP("view", [Math.max(0, x.from - bar * 2), Math.min(song().length, x.to + bar * 2)]); } }

// ---- changes of the show of a song: each is 1 step of Undo
const edit = (what, make) => change(what, (d) => { d.songs ??= { all: {}, by: {} }; make((d.songs.by[p.open] ??= {}), d); });
const setPhases = (what, list, more) => edit(what, (x) => { x.phases = list; more?.(x); });
/** The start of a phase goes to the bar at `t`. The cues of the phase go with it. */
export function moveBorder(i, t) {
  const old = phaseList(), to = borderAt(song(), old, i, t), was = old[i][0]; if (Math.abs(to - was) < 0.02) return;
  setPhases(`Move the start of ${phases()[i].name}`, withBorder(old, i, to), (x) => { if (x.cues) x.cues = follow(song(), x.cues, was, to, [...old.map(([a]) => a), song().length]); });
}
export const labelPhase = (label) => { const x = selPhase(); if (x && x.label !== label) setPhases(`Change ${x.name} to ${label}`, withLabel(phaseList(), x.i, label)); };
export function splitPhase() { const got = split(song(), phaseList(), p.t); if (got.why) return say(got.why); setPhases("Split a phase", got.list); setP("sel", { kind: "phase", i: got.i }); say(`A new phase starts at bar ${placeOf(song(), got.list[got.i][0]).split(".")[0]}. Select its name`); }
export function removePhase() { const x = selPhase(); setPhases(`Remove ${x.name}`, without(phaseList(), x.i)); setP("sel", null); }
const nameOf = (id) => stackOf(id).name;
const idOf = (thing) => (thing.kind === "stack" ? thing.id : null), CONTROL = "A control goes on a page";
/** What happens when he puts a thing of the Library on a phase: { says }, or { why } when it cannot go there. */
export const planLabel = (thing, label) => (thing.kind === "control" ? { why: CONTROL } : stacksOf(label).includes(idOf(thing)) ? { why: `${label} already has ${thing.name}` } : { says: p.forAll ? `${label}, in all songs` : `${label}, in this song` });
/** Puts a thing in all phases with this label. The list of this song starts as the list of all songs, so he sees what plays. */
export function addTo(label, thing) {
  const { why } = planLabel(thing, label), all = p.forAll, list = stacksOf(label); if (why) return say(why);
  edit(`Add ${thing.name} to ${label}`, (x, d) => { const id = stackFor(d, thing); ((all ? d.songs.all : (x.of ??= {})))[label] = [...list.filter((n) => n !== id), id]; });
}
export function takeOut(label, id) { const all = p.forAll, list = stacksOf(label).filter((x) => x !== id); edit(`Remove ${nameOf(id)} from ${label}`, (x, d) => { ((all ? d.songs.all : (x.of ??= {})))[label] = list; }); }
export const asAll = (label) => edit(`Reset ${label}`, (x) => { delete x.of[label]; });
/** The place of a new cue: { at, to, says } or { at, to, why }. */
export function planCue(thing, t) {
  if (thing.kind === "control") return { why: CONTROL }; const got = placeCue(song(), phases(), cues(), idOf(thing), t);
  return got.why ? { ...got, why: `${thing.name} ${got.why}` } : { ...got, says: `Bar ${placeOf(song(), got.at).replace(/\.1$/, "")}, ${barsOf(song(), got.to - got.at)}` };
}
export function addCue(thing, t = p.t) {
  const got = planCue(thing, t); if (got.why) return say(got.why); let made;
  edit(`Add ${thing.name} at bar ${placeOf(song(), got.at).split(".")[0]}`, (x, d) => { const id = stackFor(d, thing); made = d.next++; (x.cues ??= []).push({ id: made, stack: id, at: got.at, to: got.to, fade: d.stacks.find((y) => y.id === id).cues[0].fade }); }); setP("sel", { kind: "cue", id: made });
}
export const editCue = (id, part, what = "Change a cue of the song") => edit(what, (x) => { Object.assign(x.cues.find((c) => c.id === id), part); });
export const shiftCue = (c, part, by, beats) => { const to = movedCue(song(), c, part, by, beats); if (Object.entries(to).some(([k, v]) => Math.abs(v - c[k]) > 0.005)) editCue(c.id, to, `Move ${nameOf(c.stack)}`); };
export const dropCue = () => { const c = selCue(); edit(`Remove the cue ${nameOf(c.stack)}`, (x) => { x.cues = x.cues.filter((y) => y.id !== c.id); }); setP("sel", null); };
/** The next phase with the same label that has not this cue yet. */
export const nextFor = (c) => { const from = c && phaseAt(phases(), c.at), to = from && phases().find((x) => x.i > from.i && x.label === from.label); return to && { at: to.from + c.at - from.from, to: Math.min(to.to, to.from + c.to - from.from) }; };
export function copyOn() { const c = selCue(), to = nextFor(c); if (to.at >= to.to) return say("The next phase is too short"); let made; edit(`Copy ${nameOf(c.stack)}`, (x, d) => { made = d.next++; x.cues.push({ ...c, ...to, id: made }); }); setP("sel", { kind: "cue", id: made }); }

// ---- Record live: what he starts and stops by hand while the song plays
const listen = (t) => { const hand = byHand(), x = song(), one = snap(x, t, 1); setP("take", produce((list) => {
  for (const c of list) if (c.to === null && !hand.includes(c.stack)) c.to = Math.max(one, c.at + x.period);
  for (const id of hand) if (!list.some((c) => c.stack === id && c.to === null)) list.push({ stack: id, at: Math.min(one, x.length - x.period), to: null });
})); };
export function record() { if (p.live) return endLive(); setP({ live: true, take: [] }); say(p.playing || deckHere() ? "Each button that you press becomes a cue" : "Recording starts when the song plays"); }
function endLive() {
  const x = song(), got = p.take.map((c) => ({ ...c, to: Math.min(x.length, c.to ?? Math.max(snap(x, p.t, 1), c.at + x.period)) })).filter((c) => stackOf(c.stack)), open = p.take.filter((c) => c.to === null).map((c) => c.stack);
  batch(() => { setP({ live: false, take: [] }); if (!got.length) return say("Nothing recorded"); edit("Record live", (y, d) => { (y.cues ??= []).push(...got.map((c) => ({ id: d.next++, ...c, fade: stackOf(c.stack).cues[0].fade }))); }); for (const id of open) if (s.play[id]) stop(id); say(`Recorded ${got.length} ${got.length > 1 ? "cues" : "cue"}. Press Undo to remove ${got.length > 1 ? "them" : "it"}`); });
}
/** A press on a button that became a drag is no press: what played before plays again. */
export function letGo(id, was) { setP("take", (list) => list.filter((c) => !(c.stack === id && c.to === null))); pressUp(); set("play", id, was); }

// ---- the show that is there at once
const IDEAS = { Intro: ["Blue", "Wave"], Buildup: ["Violet", "Chase"], Drop: ["Colour chase", "Circle", "Haze"], Breakdown: ["Cyan", "Line"], Outro: ["Blue", "Sparkle"] };
const ideas = () => Object.fromEntries(LABELS.map((l) => [l, IDEAS[l].map((n) => show.stacks.find((x) => x.name === n)?.id).filter(Boolean)]));
export const bare = () => !LABELS.some((l) => stacksOf(l).length);
/** Gives each phase of all songs cue stacks from the page, and makes them when the page has none. */
export function fillPhases() { const what = "Fill the phases"; if (!LABELS.some((l) => ideas()[l].length)) fillPage(what); edit(what, (x, d) => { const got = ideas(); d.songs.all = { ...d.songs.all, ...got }; }); say("Each song now has light in each phase"); }
/** The example has a show for each song, and cues in the first song. */
function example() {
  const x = SONGS[0], all = phasesOf(x), id = (name) => show.stacks.find((y) => y.name === name)?.id, bar = x.period * 4; let n = -1; const cue = (name, at, to, fade = 0) => ({ id: n--, stack: id(name), at, to, fade });
  setShow("songs", { all: ideas(), by: { [x.id]: { cues: [cue("Sparkle", all[1].to - bar * 4, all[1].to), cue("Rainbow", all[2].from + bar * 16, all[2].to, 1), cue("White", all[4].to - bar * 2, all[4].to, 2)].filter((c) => c.stack) } } });
}
// A new show has no songs, and the example has its own. TO JOIN: `empty()` and `garage()` of store.js do this.
createRoot(() => createEffect(() => { const what = undoName(); queueMicrotask(() => { if (s.say === "Press Undo to go back to the previous show") batch(() => { setP({ playing: false, lit: false, live: false, take: [], perform: false, deck: null, t: 0, sel: null, forAll: false }); setShow("songs", undefined); if (what === "Open Garage") example(); }); }); }));
