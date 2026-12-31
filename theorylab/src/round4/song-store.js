// The light follows the song that plays, `run`, and never the song that he looks at, `open`. So he can prepare the next song while this one plays.
// The open song, its clock, the deck, and each change of the show of a song. The clock and the deck are simulated: the mockup plays no sound.
// The show keeps `songs`: `all` has the cue stacks of each phase label for all songs, and `by` has for 1 song its own ones (`of`), its corrected phases and its cues.
import { batch, createEffect, createMemo, createRoot, createSignal, untrack } from "solid-js";
import { createStore, produce } from "solid-js/store";
import { BARE, cellOf, change, clock, fillPage, go, hear, s, selects, set, setBeat, show, SPEEDS, stackOf, stop } from "./store.js";
import { cuesOf as lightOfThing, stackFor } from "./things.js";
import { pickRows } from "./parts.jsx";
import { isChoice } from "./ranges.js";
import { trackOf } from "./music.js";
import { barOf, barsOf, borderAt, clockOf, follow, ideasOf, LABELS, loud, movedCue, phaseAt, phasesOf, placeCue, placeOf, playsAt, slid, snap, songOf, SONGS, split, stepAt, timeOf, WHOLE, withBorder, withLabel, without, zoomed } from "./songs.js";

export const ROWS = [WHOLE, ...LABELS];
export const [p, setP] = createStore({ open: BARE ? "none" : SONGS[0].id, find: "", t: 0, playing: false, run: null, live: false, take: [], perform: false, deck: null, view: [0, SONGS[0].length], sel: null, forAll: false, fast: 1 });
/** The songs that he added in this window, the newest first, and then those of the mockup. */
const [added, setAdded] = createSignal([]), [examples, setExamples] = createSignal(BARE ? 0 : SONGS.length);
export const songs = () => [...added(), ...SONGS.filter((x, i) => i < examples() || show.songs.by[x.id])];
/** What the widgets of a song show while there is no song. */
const NONE = { id: "none", title: "No song yet", artist: "", version: "", bpm: 120, period: 0.5, first: 0, length: 120, phases: [[0, "Intro"]], energy: "", none: true };
/** For somebody with no songs at hand: 3 of the songs of the mockup, with their real analysis. */
export const useExamples = () => { setExamples(3); openSong(SONGS[0].id); };
const songBy = (id) => (id === undefined ? undefined : songs().find((x) => x.id === id) ?? NONE), SOUND = /\.(mp3|m4a|aac|wav|aiff?|flac|ogg|opus)$/i;
/** Adds the files that he selected, or that he dropped on the list. Only their names are read, and nothing leaves this computer. */
export function addSongs(files) {
  const names = [...files].map((f) => f.name), sound = names.filter((n) => SOUND.test(n)), old = new Set(songs().map((x) => x.id)), list = [...new Set(sound)].map(songOf).filter((x) => !old.has(x.id)), rest = names.length - sound.length; if (!names.length) return;
  setAdded((l) => [...list, ...l]); if (list.length) { setP("find", ""); openSong(list[0].id); } const twice = sound.length - list.length;
  say([list.length ? `Added ${list.length} ${list.length > 1 ? "songs" : "song"}. Their analysis is simulated` : "No new song", twice && `${twice} ${twice > 1 ? "are" : "is"} already in the list`, rest && `${rest} ${rest > 1 ? "files are" : "file is"} not audio`].filter(Boolean).join(". "));
}
export const song = createRoot(() => createMemo(() => songBy(p.open)));
// The first song that comes into an empty list opens.
createRoot(() => createEffect(() => { if (song().none && songs().length) untrack(() => openSong(songs()[0].id)); }));
/** The song that gives the light now, and if it is the open one. */
export const runs = () => p.run && songBy(p.run.song), here = () => p.run?.song === p.open, songBusy = () => p.playing || p.live || p.perform;
const say = (text) => set("say", text), own = (id = p.open) => show.songs.by[id];
export const phaseList = () => own()?.phases ?? song().phases;
export const phases = createRoot(() => createMemo(() => phasesOf(song(), phaseList())));
/** The cues whose cue stack is in the show. */
const cuesOf = (id) => (own(id)?.cues ?? []).filter((c) => stackOf(c.stack)).sort((a, b) => a.at - b.at);
export const cues = createRoot(() => createMemo(() => cuesOf(p.open)));
/** Does this song have cue stacks of its own for these phases? */
export const isOwn = (label) => !!own()?.of?.[label];
const some = (list) => (list ?? []).filter(stackOf);
/** The cue stacks of a label, in all songs or in the open one. */
export const stacksOf = (label, all = p.forAll) => some((!all && own()?.of?.[label]) || show.songs.all[label]);
export const showsOf = (id) => ({ cues: some(own(id)?.cues?.map((c) => c.stack)).length, own: Object.keys(own(id)?.of ?? {}).length > 0 });
export const phasesFor = (x) => phasesOf(x, own(x.id)?.phases ?? x.phases);
export const now = createRoot(() => createMemo(() => phaseAt(phases(), p.t).i));
/** The selected cues, and the first of them. */
export const selCues = () => (p.sel?.kind === "cue" ? cues().filter((c) => (p.sel.ids ?? [p.sel.id]).includes(c.id)) : []), selCue = () => (p.sel?.kind === "cue" ? cues().find((c) => c.id === p.sel.id) : undefined);
/** A press on a cue, with Shift and Command as in Cue stack. */
export const pickCue = (id, e = {}) => { const ids = pickRows(cues().map((c) => c.id), p.sel?.kind === "cue" ? p.sel.ids ?? [p.sel.id] : [], id, e); setP("sel", ids.length ? { kind: "cue", id: ids[0], ids } : null); };
export const selPhase = () => (p.sel?.kind === "phase" ? phases()[p.sel.i] : undefined);
export const selLabel = () => (p.sel?.kind === "label" ? p.sel.label : selPhase()?.label);
/** What gives light at a time: the highest first. */
export const at = (t) => playsAt(phases(), (label) => stacksOf(label, false), cues(), t);
export const long = (x, n, of = song()) => (x.unit === "Beats" ? n * of.period : n) / SPEEDS[x.speed ?? "Normal"];
// Auto-DJ: while it is on, its cue stacks take the place of those of all songs. The cues and the own cue stacks of a song stay. See autodj/store.js.
let autoDj = null; export const setAutoDj = (x) => { autoDj = x; };
const atRun = () => {
  const { song: id, t } = p.run, on = autoDj?.replaces(id), list = playsAt(phasesFor(songBy(id)), (label) => some(own(id)?.of?.[label] || (on ? [] : show.songs.all[label])), cuesOf(id), t);
  return on ? [...list, ...autoDj.at(id, t, list)] : list;
};

// ---- the light: a cue stack of the song plays below each one that he starts by hand. `at` is below 1, and `held` keeps it when another one covers it.
const bySong = (e) => e?.song && e.at < 1, byHand = () => Object.entries(s.play).filter(([, e]) => e && !e.under && !bySong(e)).map(([id]) => Number(id)); let seen = new Set();
/** Starts what starts now and stops what ends. What he stopped by hand stays off to its next start. `jump`: the playhead went to another place, so all of it starts at its right cue. */
function shine(jump) {
  const list = p.run ? atRun() : [], x0 = runs(), wait = (x, n) => long(x, n, x0), off = Object.entries(s.play).filter(([id, e]) => bySong(e) && !list.some((x) => x.stack === Number(id))).map(([id]) => Number(id)), hand = byHand(), up = list.filter((x) => (jump || !seen.has(x.key)) && !hand.includes(x.stack));
  seen = new Set(list.map((x) => x.key)); if (!off.length && !up.length) return;
  batch(() => {
    for (const id of off) if (up.length) set("play", id, undefined); else stop(id);
    for (const x of [...up].reverse()) { const got = stepAt(stackOf(x.stack), Math.max(0, p.run.t - x.from), wait); if (!got) continue; const { cue, rest } = got; go(x.stack, cue, { held: true, ...(jump ? { fade: 0 } : x.fade !== null ? { fade: x.fade } : {}) }); set("play", x.stack, { song: true, since: performance.now() - rest * 1000 }); }
    list.forEach((x, i) => { if (!hand.includes(x.stack) && s.play[x.stack]) set("play", x.stack, "at", (list.length - i) / (list.length + 1)); });
  });
}
export const relight = () => { if (p.run) shine(); };
// A change of the song that plays shows on the stage at once.
createRoot(() => createEffect(() => { const id = p.run?.song; if (!id) return; JSON.stringify([show.songs.by[id], show.songs.all, show.stacks.map((x) => x.id)]); untrack(() => shine()); }));

// ---- the clock
const deckHere = () => p.perform && p.deck?.song === p.open;
/** What the FX hear while a song plays: simulated music from its phases and its waveform. */
const runId = createRoot(() => createMemo(() => p.run?.song)), track = createRoot(() => createMemo(() => { const x = songBy(runId()); return x ? { ...trackOf(x, phasesFor(x), (a, b) => loud(x, a, b)), name: x.title } : null; }));
clock.track = () => (p.playing || p.deck ? track() : null);
/** 1 step of the clock of the desk: the song or the deck gives the beats while it plays. */
clock.from = (dt) => {
  if (!p.playing && !p.deck) return;
  return batch(() => {
    if (p.deck) setP("deck", "t", (t) => Math.min(songBy(p.deck.song).length, t + dt * p.deck.rate));
    const id = p.deck?.song ?? p.run.song, x = songBy(id), t = Math.min(x.length, p.deck ? p.deck.t : p.run.t + dt * p.fast); setP("run", { song: id, t }); shine();
    if (id === p.open) {
      setP("t", t); if (p.live) listen(t);
      // The playhead that leaves the part that shows turns the page.
      const [a, b] = p.view; if (t > b || t < a) setP("view", slid([a, b], t - a - (b - a) * 0.05, x.length));
    }
    if (t >= x.length) { pause(); if (p.deck) endPerform(); else if (autoDj?.on()) queueMicrotask(() => autoDj.next(id)); }
    return (t - x.first) / x.period;
  });
};
/** FX and cue stacks in beats follow the song that plays. */
const follows = () => setBeat({ bpm: Math.round(runs().bpm * (p.deck?.rate ?? 1)) });
/** The light goes to the playhead of the open song. */
const lead = () => { setP("run", { song: p.open, t: p.t }); shine(true); };
export function play() {
  if (song().none) return say("Add a song first. The Song list is at the left");
  if (p.perform) return say("VirtualDJ plays the song. Set PERFORM off to use Play"); if (p.playing && here()) return pause();
  batch(() => { if (p.t >= song().length - 0.1) setP("t", 0); lead(); follows(); setP("playing", true); });
}
/** The set goes on with another song from its start. The view follows only when it shows the song that played. */
export function runOn(id) {
  if (p.open === p.run?.song) { openSong(id); return play(); }
  batch(() => { setP({ run: { song: id, t: 0 }, playing: true }); clock.beats = -songBy(id).first / songBy(id).period; follows(); shine(true); });
}
export function pause() { if (p.live && p.playing) endLive(); setP("playing", false); }
/** The playhead goes to another place. While another song plays, or a deck, the light stays with that one. */
export function seek(t) {
  if (deckHere()) return say("VirtualDJ moves the playhead. Set PERFORM off to move it here");
  batch(() => { setP("t", Math.max(0, Math.min(song().length - 0.05, t))); if (p.deck || (p.playing && !here())) return; clock.beats = (p.t - song().first) / song().period; lead(); });
}
/** From 1 bar before the selected phase or cue. */
export const before = () => { const from = selPhase()?.from ?? selCue()?.at ?? phases()[now()].from; seek(from - song().period * 4); if (!p.perform && !(p.playing && here())) play(); };
/** Shows another song. What plays goes on, with its light. */
export function openSong(id) {
  if (id === p.open) return; if (p.live) endLive();
  batch(() => { setP({ open: id, sel: null, t: p.run?.song === id ? p.run.t : 0 }); setP("view", [0, song().length]); });
}
/** PERFORM: the light and the playhead follow the deck of VirtualDJ, which is then the tempo source. */
export function perform() {
  if (p.live) endLive(); if (p.perform) return endPerform(); const id = p.open; setP({ perform: true, playing: false });
  setTimeout(() => { if (!p.perform || p.deck) return; batch(() => { source = show.tempo.source; setP("deck", { song: id, t: p.run?.song === id ? p.run.t : p.open === id ? p.t : 0, rate: 1.015 }); setP("run", { song: id, t: p.deck.t }); if (deckHere()) setP("t", p.deck.t); setBeat({ source: "vdj" }); follows(); shine(true); }); }, 1500);
}
let source = null; const endPerform = () => { if (source !== null) setBeat({ source }); source = null; setP({ perform: false, deck: null, playing: false }); };
/** What the deck sends now, for the widgets of the inputs. */
export const deckNow = () => { const x = deckSong(); return x && { title: x.title, time: clockOf(p.deck.t), bpm: Math.round(x.bpm * p.deck.rate), beat: placeOf(x, p.deck.t).split(".")[1] }; };
export const deckSong = () => p.deck && songBy(p.deck.song);

// Undo also shows the song and the selection of the step again.
selects(() => ({ open: p.open, sel: p.sel }), (x) => { if (p.live) return; openSong(x.open); setP("sel", x.sel); });

// ---- what shows of the song
export const zoom = (by, t = p.t) => setP("view", (v) => zoomed(song(), v, by, t < v[0] || t > v[1] ? (v[0] + v[1]) / 2 : t));
export const slide = (by) => setP("view", (v) => slid(v, by, song().length));
let part = null; export const isWhole = () => p.view[1] - p.view[0] > song().length - 0.1;
export function whole() { if (!isWhole()) { part = { song: p.open, view: [...p.view] }; setP("view", [0, song().length]); } else if (part?.song === p.open) setP("view", part.view); else { const x = selPhase() ?? phases()[now()], bar = song().period * 4; setP("view", [Math.max(0, x.from - bar * 2), Math.min(song().length, x.to + bar * 2)]); } }

// ---- changes of the show of a song: each is 1 step of Undo
const edit = (what, make) => change(what, (d) => { make((d.songs.by[p.open] ??= {}), d); });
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
const idOf = (thing) => (thing.kind === "stack" ? thing.id : null);
/** What happens when he puts a thing of the Library on a phase: { says }, or { why } when it cannot go there. */
export const planLabel = (thing, label) => (stacksOf(label).includes(idOf(thing)) ? { why: `${label} already has ${thing.name}` } : { says: p.forAll ? `${label}, in all songs` : `${label}, in this song` });
/** Puts a thing in all phases with this label. The list of this song starts as the list of all songs, so he sees what plays. */
export function addTo(label, thing) {
  const { why } = planLabel(thing, label), all = p.forAll, list = stacksOf(label); if (why) return say(why);
  edit(`Add ${thing.name} to ${label}`, (x, d) => { const id = stackFor(d, thing); ((all ? d.songs.all : (x.of ??= {})))[label] = [...list.filter((n) => n !== id), id]; });
}
export function takeOut(label, id) { const all = p.forAll, list = stacksOf(label).filter((x) => x !== id); edit(`Remove ${nameOf(id)} from ${label}`, (x, d) => { ((all ? d.songs.all : (x.of ??= {})))[label] = list; }); }
export const asAll = (label) => edit(`Reset ${label}`, (x) => { delete x.of[label]; });
/** Does this thing flash? Then its cue starts with 2 bars, because nobody wants 80 bars of strobe. */
const flashes = (thing) => (thing.kind === "stack" && cellOf(thing.id)?.press === "Flash") || lightOfThing(thing).every((c) => Object.values(c.values).some((v) => v["!Intensity"]?.shape === "Strobe" || (isChoice(v.s) ? v.s.is.startsWith("strobe") : v.s > 0)));
/** A place in words: the start of a phase by its name, else the bar. */
export const barName = (t) => { const x = phases().find((y) => Math.abs(y.from - t) < 0.02); return x ? `Start of ${x.name}` : `Bar ${placeOf(song(), t).replace(/\.1$/, "")}`; };
/** The place of a new cue: { at, to, says } or { at, to, why }. */
export function planCue(thing, t) {
  const got = placeCue(song(), phases(), cues(), idOf(thing), t, flashes(thing) ? 2 : undefined);
  return got.why ? { ...got, why: `${thing.name} ${got.why}` } : { ...got, says: `${barName(got.at)}, ${barsOf(song(), got.to - got.at)}` };
}
export function addCue(thing, t = p.t) {
  const got = planCue(thing, t); if (got.why) return say(got.why); let made;
  edit(`Add ${thing.name} at bar ${placeOf(song(), got.at).split(".")[0]}`, (x, d) => { const id = stackFor(d, thing); made = d.next++; (x.cues ??= []).push({ id: made, stack: id, at: got.at, to: got.to, fade: d.stacks.find((y) => y.id === id).cues[0].fade }); }); setP("sel", { kind: "cue", id: made });
}
const several = (list) => (list.length > 1 ? `${list.length} cues` : nameOf(list[0].stack));
/** Changes a cue, and with it the other selected cues when it is 1 of them. `make(cue)` gives the new values of each one. */
export const editCue = (id, make, what) => { const list = selCues().some((c) => c.id === id) ? selCues() : cues().filter((c) => c.id === id); edit(`${what} ${several(list)}`, (x) => { for (const c of x.cues) if (list.some((y) => y.id === c.id)) Object.assign(c, make({ ...c })); }); };
export const shiftCue = (c, part, by, beats) => { const to = movedCue(song(), c, part, by, beats); if (Object.entries(to).some(([k, v]) => Math.abs(v - c[k]) > 0.005)) editCue(c.id, (y) => (y.id === c.id ? to : movedCue(song(), y, part, by, beats)), part === "all" ? "Move" : "Change the length of"); };
/** 1 bar or 1 beat earlier or later. A cue between 2 bars goes to the next line of a bar first. */
export const nudge = (n, beat) => { const c = selCue(), to = beat ? c.at + n * song().period : timeOf(song(), n > 0 ? Math.floor(barOf(song(), c.at) + 0.02) + 1 : Math.ceil(barOf(song(), c.at) - 0.02) - 1); shiftCue(c, "all", to - c.at, 1); };
export const dropCue = () => { const list = selCues(); edit(`Remove ${several(list)}`, (x) => { x.cues = x.cues.filter((y) => !list.some((c) => c.id === y.id)); }); setP("sel", null); };
/** The next phase with the same label that has not this cue yet. */
export const nextFor = (c) => { const from = c && phaseAt(phases(), c.at), to = from && phases().find((x) => x.i > from.i && x.label === from.label); return to && { at: to.from + c.at - from.from, to: Math.min(to.to, to.from + c.to - from.from) }; };
export function copyOn() { const c = selCue(), to = nextFor(c); if (to.at >= to.to) return say("The next phase is too short"); let made; edit(`Copy ${nameOf(c.stack)}`, (x, d) => { made = d.next++; x.cues.push({ ...c, ...to, id: made }); }); setP("sel", { kind: "cue", id: made }); }

// ---- Record live: what he starts and stops by hand while the song plays
const listen = (t) => { const hand = byHand(), x = song(), one = snap(x, t, 1), wants = atRun().filter((y) => stepAt(stackOf(y.stack), Math.max(0, t - y.from), long)).map((y) => y.stack), end = (c) => phaseAt(phases(), c.at).to; setP("take", produce((list) => {
  for (const c of list) if (c.to === null) { if (c.off ? s.play[c.stack] || t >= end(c) : !hand.includes(c.stack)) c.to = c.off ? Math.max(c.at + x.period, Math.min(end(c), one)) : Math.max(one, c.at + x.period); }
  for (const id of hand) if (!list.some((c) => c.stack === id && !c.off && c.to === null)) list.push({ stack: id, at: Math.min(one, x.length - x.period), to: null });
  // The song gives this light now, and it is off: he stopped it. It stays off to the end of the phase, or until he starts it again.
  for (const id of wants) if (!s.play[id] && !list.some((c) => c.stack === id && c.off && c.to === null)) list.push({ stack: id, at: Math.min(one, x.length - x.period), to: null, off: true });
})); };
export function record() { if (p.live) return endLive(); if (p.deck && !deckHere()) return say(`${deckSong().title} plays. Show it first, then press Record live`); setP({ live: true, take: [] }); say((p.playing && here()) || deckHere() ? "Each button that you press or stop becomes a cue" : "Recording starts when the song plays"); }
function endLive() {
  const x = song(), got = p.take.map((c) => ({ ...c, to: Math.min(x.length, c.to ?? (c.off ? phaseAt(phases(), c.at).to : Math.max(snap(x, p.t, 1), c.at + x.period))) })).filter((c) => stackOf(c.stack) && c.to - c.at > x.period * 0.5), open = p.take.filter((c) => c.to === null && !c.off).map((c) => c.stack);
  batch(() => { setP({ live: false, take: [] }); if (!got.length) return say("Nothing recorded"); edit("Record live", (y, d) => { (y.cues ??= []).push(...got.map((c) => ({ id: d.next++, ...c, fade: c.off ? 0 : stackOf(c.stack).cues[0].fade }))); }); for (const id of open) if (s.play[id]) stop(id); say(`Recorded ${got.length} ${got.length > 1 ? "cues" : "cue"}. Press Undo to remove ${got.length > 1 ? "them" : "it"}`); });
}
hear("letGo", (id) => setP("take", (list) => list.filter((c) => !(c.stack === id && c.to === null))));
// Stop all also stops the song and PERFORM, else the next phase gives light again.
hear("rest", () => { if (p.live && p.playing) endLive(); endPerform(); setP({ run: null, live: false, take: [] }); });
hear("new", () => { source = null; setP({ playing: false, run: null, live: false, take: [], perform: false, deck: null, t: 0, sel: null, forAll: false }); });
// The functions of the controller.
hear("play", play); hear("record", record); hear("perform", perform);

// ---- the show that is there at once
const ideas = () => ideasOf(show.stacks);
export const bare = () => !LABELS.some((l) => stacksOf(l).length);
/** Gives the phases cue stacks from the page, and makes them when the page has none: for the open song, or for `all` songs. */
export function fillPhases(all) {
  const what = "Fill the phases"; if (!LABELS.some((l) => ideas()[l].length)) fillPage(what); const got = ideas(), full = LABELS.filter((l) => got[l].length), none = LABELS.filter((l) => !got[l].length); if (!full.length) return say("The page has no cue stacks for the phases yet");
  edit(what, (x, d) => { if (all) d.songs.all = { ...d.songs.all, ...got }; else x.of = { ...x.of, ...got }; }); setP("forAll", !!all); say(`Added cue stacks to ${full.length} phases, ${all ? "in all songs" : "in this song"}${none.length ? `. ${none.join(" and ")} ${none.length > 1 ? "have" : "has"} none` : ""}`);
}
