// The one state of the bench and each change of it. A change of the show goes through `change`, a change of the hand through `handle`, and Undo takes both back.
import { batch, createMemo, createRoot, createSignal } from "solid-js";
import { createStore, produce, reconcile, unwrap } from "solid-js/store";
import { baseOf, boardOf, canDrive, canFx, DRIVES, channels, choiceFor, showsColour, fxStart, choicesOf, kindFor, kindOf, IDEA, isLetter, joined, keep as kept, lacks, lacksChoice, controlsOf, wheelColours, ownerOf, ownTypes, standLetters, standOf, pixelsAt, takes, colourName, colourOf, covered, fitted, fxOn, fxValues, groupControls, groupOf, has, hasColour, paints, FIXED, headsOf, hsv, lettersOf, LETTERS, listOn, merge, mixes, modeOf, nameOf, newPanel, NO_FX, pack, place, plannedControls, usualMode, refusal, repaint, rescale, span, stripes, typeBy, typeName, TYPES, uni, ungroup, universes, valueIn, valuesFor } from "./model.js";
import { choiceOf, find, goboOf, hasOwn, isChoice, rangeAt, typed, valueFor } from "./ranges.js";
import { grouped, resize, restore, severe, useOf, valuesOf } from "./changes.js";
import * as grid from "./grid.js";
import * as pages from "./pageGrid.js";
import { DOCK, LAYOUTS } from "./layouts.js";
import { slow } from "./load.js";
import { ROOM, spotOf } from "./room.js";
import { exampleOf } from "./songs.js";
import { arrange, newFx, newLayer } from "./fxrun.js";
import { duePlace, goPlace, arrive } from "./cue-contents/model.js";
import { howOf, insideLayers, kept as keptPlace, keyOf, placeOf } from "./cue-contents/play.js";
import { byMessage, partner, profileOf, proposed, realControls, withInputs } from "./profiles.js";

const copy = (x) => JSON.parse(JSON.stringify(x));
/** The page "Start from scratch": the same mockup with nothing in it. */
export const BARE = globalThis.document?.documentElement.dataset.start === "empty";
/** The devices that answer in the network of the mockup. `leds`: how many the controller has. */
export const NETWORK = [{ name: "WLED wall", kind: "DDP", address: "192.168.1.50", leds: 320 }, { name: "WLED bar", kind: "DDP", address: "192.168.1.51", leds: 144 }, { name: "WLED", kind: "DDP", address: "192.168.1.52", leds: 60 }, { name: "WLED", kind: "DDP", address: "192.168.1.53", leds: 300 }, { name: "Stage node", kind: "Art-Net", address: "192.168.1.60" }].filter((x, i) => !BARE || i < 3);
const STANDARD = [["Red", 0, 1], ["Orange", 0.06, 1], ["Amber", 0.1, 0.9], ["Warm white", 0.1, 0.28], ["White", 0, 0], ["Cyan", 0.5, 1], ["Blue", 0.64, 1], ["Violet", 0.75, 0.9], ["Magenta", 0.87, 0.95], ["Green", 0.35, 1]].map(([name, h, sat], i) => ({ id: `c${i}`, kind: "Colour", name, rgb: hsv(h, sat) }));
/** The MIDI controllers that he can plug in and out in the mockup. The first 3 are there at the start. */
export const PORTS = ["APC mini mk2 Control", "LPMiniMK3 MIDI", "USB MIDI Device", "APC mini mk2 Control 2", "LPMiniMK3 MIDI 2", "nanoKONTROL2 SLIDER/KNOB"];
/** The show that he accepted. It never changes, so the store keeps it as 1 value. */
class Accepted { constructor(x) { Object.assign(this, x); } }
const whole = ({ base, ...x }) => ({ ...withInputs(copy(x)), base: base.inputs ? base : new Accepted(withInputs(base)) });
const empty = () => ({ base: new Accepted({ fixtures: [], groups: [], palettes: [], stacks: [], outputs: [], inputs: [], pages: [], learn: {}, songs: { all: {}, by: {} } }),
  name: "New show", guide: { seen: false, done: [] }, next: 1, fixtures: [], types: [], groups: [], stacks: [], fx: [], palettes: copy(STANDARD), tempo: { source: "Tap", bpm: 120 }, inputs: [], learn: {},
  outputs: [{ id: "usb", kind: "DMX USB Pro", name: "DMX USB Pro", address: "EN507978", unis: [] }],
  pages: [{ name: "Page 1", cells: {} }], room: copy(ROOM), songs: { all: {}, by: {} }, autoDj: { rules: [] },
});
export const [show, setShow] = createStore(empty()); ownTypes(() => show.types);
export const [s, set] = createStore({
  layout: LAYOUTS[2].name, layouts: copy(LAYOUTS), dock: copy(DOCK), used: "map", editing: false, trying: null, typing: null, wrong: null, menu: null, menuAt: 0, map: "Map", zoom: "M", filter: "", sort: "at", down: false,
  sel: [], grp: [], from: null, into: null, focus: "none", type: null, mode: null, modes: {}, qty: 1, no: null, draft: newPanel(), text: "", kind: "All", recent: [], spot: null, hover: null, reveal: null,
  held: null, trial: null, sheet: null, wire: false, lift: null, usel: [], part: null, io: "none", out: null, input: null, desk: null, cell: null, fresh: null, cueSel: [], page: 0,
  hand: {}, edit: null, px: [], only: "All", last: "d", lately: [], record: null, name: null, store: null, inCue: false, naming: null, find: [], high: false, arrange: false, story: [], lineKeys: [], apart: {},
  // The FX that he builds in the layout for FX, and the layer that he changes.
  fx: newFx("audiofire"), fxLayer: null, fxAdd: false, favourites: ["audiofire", "audiodigitalrain", "audioplasma", "Colour/Rainbow", "Intensity/Wave", "audioequalizer2d"], ownScripts: [], arranging: false, scripts: false,
  gobos: false, searching: false, log: [], pos: {}, arrived: {}, control: null, leds: {}, quiet: {},
  // The controllers: what is plugged in, the message that a new one is there, and the page of each controller that keeps its own.
  ports: PORTS.slice(0, 3), offer: null, own: {}, loaded: [],
  play: {}, played: false, waiting: {}, masters: {}, loose: null, picked: null, picks: [], forWhom: "all", paged: false, blackout: false, master: 100, say: "", asked: null, undo: 0, redo: 0,
});

/** What else must happen when the desk does something. This file imports none of the files that do it. "rest": all stops. "new": another show is open, "new" or "garage". "letGo": a press on a cue stack does not count. */
const heard = {}; export const hear = (what, run) => { (heard[what] ??= []).push(run); }; const tell = (what, ...x) => { for (const run of heard[what] ?? []) run(...x); };
/** The starter guide of this show: `seen` after Skip or after the first thing in the show, and the ways that he finished. It is no step of Undo. */
export const guide = (part) => { frozen = null; setShow("guide", part); };
/** Is there nothing in this show yet? */
export const isFresh = () => !["fixtures", "groups", "stacks", "fx", "types", "inputs"].some((k) => show[k].length) && !Object.keys(show.learn).length && !show.outputs.some((o) => o.unis.length);
/** The session log: what he and the desk did, the newest first. */
export const logged = (text, part = "desk") => set("story", (l) => [{ at: Date.now(), text, part }, ...l].slice(0, 300));
/** A command that is no step of Undo. `way`: how it goes through the parts of the desk, see engine.js. */
const note = (text, way = "live") => { logged(text); tell("act", text, way); };

// ---- Undo: a step has the whole desk as it was before it (`to`): the show, the values, the levels, what plays, what is selected and the layout. Undo gives all of it back. 1 press or 1 drag is 1 step
const past = [], next = [], flat = JSON.stringify; let gesture = 0, order = 1, frozen = null; const [steps, setSteps] = createSignal(0);
const VALUES = ["hand", "edit", "fx", "masters", "master"], DESK = ["layouts", "dock"];
/** What is selected, and where he works. */
const WORK = ["layout", "used", "sel", "grp", "from", "focus", "px", "last", "type", "mode", "qty", "no", "into", "spot", "page", "cell", "loose", "cueSel", "picked", "picks", "io", "out", "input", "desk", "own", "control", "usel", "fxLayer"], pickOf = (keys) => Object.fromEntries(keys.map((k) => [k, unwrap(s)[k]]));
/** Another file has a selection of its own: `get()` gives it, and `put(it)` shows it again. */
const outside = []; export const selects = (get, put) => outside.push([get, put]);
/** What he also changes with no step: what plays, the tempo that he taps, and the faders of the controller. It goes back only while it is as the step left it. Redo goes to the layout in which the step ended. */
const live = () => copy({ play: unwrap(s.play), pos: unwrap(s.pos), tempo: unwrap(show).tempo });
const now = () => ({ show: (frozen ??= whole(unwrap(show))), ...copy(pickOf([...VALUES, ...DESK, ...WORK])), ...live(), others: copy(outside.map(([get]) => get())) });
/** Is this the same press on a button? */
const samePlay = (a, b) => a?.at === b?.at && a?.under === b?.under, plain = ({ base, tempo, ...x }) => flat(x);
/** Did the step change nothing? Then it is no step. */
const nothing = ({ to, left }) => (to.show === frozen || (to.show.base === show.base && plain(to.show) === plain(unwrap(show)))) && [...VALUES, ...DESK].every((k) => flat(to[k]) === flat(unwrap(s)[k])) && flat([to.pos, to.show.tempo]) === flat([left.pos, left.tempo]) && [...Object.keys(to.play), ...Object.keys(left.play)].every((id) => samePlay(to.play[id], left.play[id]));
const count = () => { set({ undo: past.length, redo: next.length }); setSteps((n) => n + 1); };
/** After the press: what the step left, and if it changed something. At the end of a drag it looks again. */
function settle(x, end) { if (past.at(-1) !== x || x.ended) return; if (!end) x.left = { ...live(), ...pickOf(["layout", "used"]) }; if (end || !x.sure) { x.ended = end; if (nothing(x)) { past.pop(); next.push(...x.lost); } else if (!x.sure) { x.sure = true; logged(x.what); } } count(); }
export const newGesture = () => { const x = past.at(-1); if (x?.sure && !x.ended) settle(x, true); gesture++; };
let one = null;
/** Several changes as 1 step of Undo. */
export function together(what, run) { one = what; try { batch(run); } finally { one = null; } }
function remember(name, desk, way = desk ? "layout" : "show") {
  const what = one ?? name; tell("act", what, way); let x = past.at(-1);
  if (x?.what !== what || x.gesture !== gesture || next.length) {
    x = { what, gesture, desk, to: now(), lost: next.splice(0) }; past.push(x); if (past.length > 100) past.shift(); set("say", ""); count();
    // Each change before this one that is not severe is accepted now.
    const { base, ...was } = x.to.show, list = severe(base, was); setShow("base", new Accepted(list.length ? restore(was, base, list, thing).show : was)); x.to.show = frozen = { ...was, base: show.base };
  }
  queueMicrotask(() => settle(x));
}
export function change(what, run, way) { remember(what, undefined, way); frozen = null; setShow(produce(run)); }
export function handle(what, run) { remember(what); set(produce((d) => { run(d.hand); })); }
const fillHand = (values) => set("hand", reconcile(values));
/** What plays after this step goes back: what the step started stops, what it stopped or covered plays, and what he started or stopped after it stays. A cue plays by its id. */
function playAfter({ to, left }) {
  const here = unwrap(s.play), out = {}, is = (id, e) => !!to.show.stacks.find((x) => x.id === parseInt(id))?.cues.some((c) => c.id === e?.cue);
  for (const id of new Set([...Object.keys(here), ...Object.keys(to.play)])) {
    const a = here[id], b = to.play[id]?.song || to.play[id]?.held ? undefined : to.play[id], stays = !!a?.song || !samePlay(a, left.play[id]);
    const e = stays ? (a && !is(id, a) ? b : a) : a && a.at === b?.at && is(id, a) ? { ...a, under: b.under } : b && { ...b, since: performance.now() }; if (e && is(id, e)) out[id] = { ...e };
  }
  for (const e of Object.values(out)) if (e.under && !out[e.under]) delete e.under; return out;
}
/** What gives the light, as 1 text: the values that play, the levels, and the fixtures that take them. */
function lit(d, play, { hand, masters, master }) {
  const on = Object.entries(play).map(([id, e]) => [e, d.stacks.find((x) => x.id === parseInt(id))]).filter(([e, x]) => e && x?.level && !e.under).sort(([a, x], [b, y]) => rank(y) - rank(x) || b.at - a.at).map(([e, x]) => [x.cues.find((c) => c.id === e.cue)?.values ?? {}, x.level, x.speed]), who = new Set([hand, ...on.map(([v]) => v)].flatMap((v) => Object.keys(v).map(ownerOf))), groups = d.groups.filter((g) => who.has(g.id)), mute = mutesIn(d);
  const fixtures = d.fixtures.filter((f) => who.has("all") || who.has(f.id) || groups.some((g) => g.ids.includes(f.id))).map((f) => [f.id, f.type, f.mode, f.panel, mute.has(f.id) && (mute.get(f.id) === true || [...mute.get(f.id)])]);
  return JSON.stringify([on, hand, Object.entries(masters).filter(([g, v]) => v < 100 && (who.has(g) || fixtures.some(([id]) => g === "all" || d.groups.find((x) => x.id === g)?.ids.includes(id)))), who.size && master, fixtures, groups.map((g) => [g.id, g.ids, g.stand, g.grid])], function (k, v) { return k[0] === "@" || (this.layers && ["shape", "of"].includes(k)) ? undefined : v; });
}
function travel(from, to, word) {
  if (from === past && past.length && !past.at(-1).sure) settle(past.at(-1)); if (!nameOfStep(from)) return; const x = from.pop(), here = now(), play = playAfter(x), same = (a, b) => flat(a) === flat(b); note(`${word}: ${x.what}`, "show");
  batch(() => {
    setShow(reconcile({ ...whole(x.to.show), tempo: copy(same(here.tempo, x.left.tempo) ? x.to.show.tempo : here.tempo) })); frozen = null;
    set(produce((d) => { for (const k of [...VALUES, ...WORK, ...(x.desk ? DESK : [])]) d[k] = copy(x.to[k] ?? null); }));
    set("play", reconcile(play, { key: null })); set("pos", reconcile(copy(same(here.pos, x.left.pos) ? x.to.pos : here.pos), { key: null })); outside.forEach(([, put], i) => put(x.to.others[i]));
    set({ say: `${word}: ${x.what}`, fresh: null, held: null, sheet: null, record: null, name: null, wire: false, lift: null, high: s.high && same(here.sel, x.to.sel), find: s.find.filter(fixture) });
  });
  to.push({ ...x, gesture: -1, sure: true, ended: true, lost: [], to: { ...here, layout: x.left.layout, used: x.left.used }, left: { ...live(), ...pickOf(["layout", "used"]) } }); count();
}
/** In Edit layout, Undo and Redo work only for the layouts. */
const nameOfStep = (steps) => { const x = steps.at(-1); return s.editing && !x?.desk ? undefined : x?.what; };
/** What is not a step yet, and Undo takes it away first, for example a draft of a rule. `name()`: what it is, or null when there is none. */
let draft = null; export const undoesFirst = (x) => { draft = x; };
export const undoName = () => (steps(), (!s.editing && draft?.name()) || nameOfStep(past));
export const redoName = () => (steps(), nameOfStep(next));
export const undo = () => (!s.editing && draft?.name() ? draft.undo() : travel(past, next, "Undo"));
export const redo = () => travel(next, past, "Redo");
export function open(kind) {
  const what = kind === "garage" ? "Open Garage" : "New show";
  batch(() => { change(what, (d) => { Object.assign(d, { ...empty(), next: d.next }); }); fillHand({}); set({ sel: [], grp: [], into: null, waiting: {}, masters: {}, loose: null, picked: null, forWhom: "all", paged: false, searching: false, log: [], control: null, quiet: {}, leds: {}, own: {}, desk: null, edit: null, px: [], held: null, sheet: null, focus: "none", ...showIo("none"), cell: null, menu: null, page: 0, find: [], high: false, no: null, type: null, text: "", kind: "All", filter: "", qty: 1, }); if (kind === "garage") look("page"); set("play", reconcile({})); tell("new", kind); });
  if (kind === "garage") garage(what);
  set("say", "Press Undo to go back to the previous show");
}

// ---- layouts: widgets on a grid. `table` has for each widget its name, its minimum and its actions
let table = {}; export const widgetsAre = (all) => { table = all; };
export const layoutNow = () => s.layouts.find((l) => l.name === s.layout) ?? s.layouts[0];
/** The layout, or the dock. While he drags, it is the one that he gets when he lets go. */
export const gridOf = (dock) => (s.trying && !!s.trying.dock === !!dock ? s.trying.layout : dock ? s.dock : layoutNow());
export const least = (widget, layout) => (table[widget].dock ? table[widget].least : grid.minimum(table[widget].least, layout));
export const nameOfWidget = (widget) => table[widget].name;
export const onScreen = (widget) => layoutNow().widgets.some((x) => x.widget === widget && !x.closed);
/** The actions of the widget that he used last. */
export const actionsNow = () => table[s.used]?.actions;
export const actionsOf = (widget) => table[widget]?.actions;
/** The first action of this layout with this key, also of a widget that he does not use now: Go for Space. */
export const actionsWith = (key) => grid.opened(layoutNow()).map((x) => table[x.widget].actions).filter(Boolean).flatMap((x) => x.list()).find((a) => a && a.key === key);
/** The widget of this layout that has the key Space at all times, because it plays: its row in the table has `space`. While it is `busy`, a press on a button of a page also leaves the line of actions as it is. */
export const keeper = () => { const w = layoutNow().widgets.find((x) => table[x.widget].space && !x.closed)?.widget; return w && { widget: w, ...table[w] }; };
export function use(widget) { if (table[widget]?.actions) set("used", widget); }
/** Another layout: its largest widget that has actions is then the one in use. What the line said about the last one goes. */
export function goTo(name, more) { const l = s.layouts.find((x) => x.name === name); if (!l) return; batch(() => { set({ menu: null, say: "", layout: name, used: null, paged: false }); use(grid.largest(grid.opened(l).filter((x) => table[x.widget].actions))?.widget); set({ ...more }); }); }
/** Shows a widget: in this layout, else in the first one that has it. */
export function look(widget, more) {
  const to = [layoutNow(), ...s.layouts].find((l) => l.widgets.some((x) => x.widget === widget)); if (!to) return set({ ...more, say: `No layout has the widget ${table[widget].name}. Add it with Edit layout` });
  batch(() => { if (to.name !== s.layout) goTo(to.name); if (!onScreen(widget)) shape("", grid.expand(layoutNow(), widget, least), false, true); use(widget); set({ ...more }); });
}
/** Opens these widgets of this layout together, or collapses all of them when they are open. */
export function openTogether(list) { const open = list.every(onScreen); for (const w of list) if (open) shape("", { layout: grid.collapse(layoutNow(), w) }, false, true); else look(w); }
/** Command K: shows the widget of this layout with a search, and gives its name. It is the one in use, else the first one. */
export function toSearch() { const has = layoutNow().widgets.map((x) => x.widget).filter((w) => table[w].search), w = has.includes(s.used) ? s.used : has[0]; if (!w) return set("say", "This layout has no widget with a search"); look(w); return w; }
/** 1 step of Undo for the layouts and the dock. */
export function lay(what, part) { batch(() => { remember(what, true); set({ say: "", ...part }); }); }
export const refused = ({ why, widget }) => (why ? (why === "full" ? `There is not enough space for ${table[widget].name}` : `${table[widget].name} cannot be smaller`) : "");
/** Takes the result of a function of the grid, or says why it cannot. `quiet`: a panel that he opens or collapses is no step of Undo. */
export function shape(what, got, dock, quiet) { if (!got.layout) return set("say", refused(got)); (quiet ? (_, part) => set({ say: "", ...part }) : lay)(what, dock ? { dock: got.layout } : { layouts: s.layouts.map((l) => (l.name === s.layout ? got.layout : l)) }); if (!dock && !onScreen(s.used)) use(grid.largest(grid.opened(layoutNow()).filter((x) => table[x.widget].actions))?.widget); if (got.why) set("say", refused(got)); }
export function newLayout(name, empty) { let n = name.trim() || `${s.layout} 2`; while (s.layouts.some((l) => l.name === n)) n += " 2"; const l = { ...copy(layoutNow()), name: n }; if (empty) l.widgets = []; lay(`New layout ${n}`, { layouts: [...s.layouts, l] }); goTo(n, { editing: true, inCue: false }); firsts[n] = copy(l); }
export const layoutFault = (name, was) => (name !== was && s.layouts.some((l) => l.name === name) ? `There is already a layout ${name}` : "");
export function renameLayout(was, name) { lay("Rename the layout", { layouts: s.layouts.map((l) => (l.name === was ? { ...l, name } : l)), layout: s.layout === was ? name : s.layout }); firsts[name] = firsts[was]; setShow("learn", produce((d) => { for (const j of Object.values(d)) if (j.job === `Layout ${was}`) j.job = `Layout ${name}`; })); frozen = null; }
export function removeLayout(name) { lay(`Remove the layout ${name}`, { layouts: s.layouts.filter((l) => l.name !== name) }); if (s.layout === name) goTo(s.layouts[0].name); }
export const builtIn = (name) => LAYOUTS.find((l) => l.name === name);
export const resetLayout = (name) => lay(`Reset ${name}`, name === DOCK.name ? { dock: copy(DOCK) } : { layouts: s.layouts.map((l) => (l.name === name ? copy(builtIn(name)) : l)) });
/** The first size of each layout, for a double press on a border: as it came, or as he left Edit layout. */
const firsts = Object.fromEntries(copy(LAYOUTS).map((l) => [l.name, l]));
export function editLayout(on) { if (!on) firsts[s.layout] = copy(layoutNow()); set({ editing: on, trying: null, menu: null, say: "", held: null, wire: false, lift: null, record: null, store: null, asked: null, trial: null }); }
export function firstBorder(b) { const l = layoutNow(), old = firsts[l.name], x = old && grid.find(old, b.before[0]); if (x) shape("Change the size of widgets", grid.moveBorder(l, b, Math.round(((x.at[b.i] + x.at[b.i + 2]) * (b.i ? l.rows : l.columns)) / (b.i ? old.rows : old.columns)), least)); }

// ---- reading
export const fixture = (id) => show.fixtures.find((f) => f.id === id);
export const selected = () => s.sel.map(fixture).filter(Boolean);
export const others = (ids) => show.fixtures.filter((f) => !ids.includes(f.id));
const byAddress = (ids) => ids.map(fixture).sort((a, b) => a.at - b.at);
export const isGroup = (id) => id === "all" || show.groups.some((g) => g.id === id);
/** All is always there: each lamp that gives light, and each group that has no fixture yet. */
export const groups = () => [{ id: "all", name: "All", ids: show.fixtures.filter((f) => kindOf(f) !== "Haze").map((f) => f.id) }, ...show.groups];
/** The groups as things that take light: each value of an idea, and on the screen only what the fixtures of now have. Also the groups of each fixture with the smallest first, and the groups that stand for fixtures to come. */
const tree = createRoot(() => createMemo(() => {
  const list = groups(), stand = list.slice(1).filter((g) => !g.ids.length).map((g) => g.id), idea = new Map(list.slice(1).filter((g) => !g.ids.length).map((g) => [g.id, standOf(g)])), things = new Map(), of = new Map(), bodies = [...list[0].ids, ...stand];
  for (const g of list) {
    const mine = g.id === "all" ? bodies : g.ids, planned = (id) => ({ group: true, controls: plannedControls(standLetters(idea.get(id))) }), lamps = g.ids.map(fixture).filter(Boolean), has0 = idea.has(g.id) ? standLetters(idea.get(g.id)) : g.id === "all" ? (stand.length ? stand.flatMap((id) => standLetters(idea.get(id))) : mine.length ? [] : IDEA) : [], own = idea.get(g.id), wall = own?.kind === "Pixel panel", parts = [...lamps, ...(idea.has(g.id) ? [g.id] : g.id === "all" ? stand : []).map(planned)], controls = parts.length ? groupControls(parts) : plannedControls(IDEA), known = lamps.length ? [...lamps.flatMap(lettersOf).filter((l) => !hasOwn(l)), ...joined(lamps).map((c) => c.key)] : [], has = new Set([...known.filter((l) => !"cmy".includes(l)), ...has0, ...(lamps.some(mixes) ? "rgb" : "")]);
    things.set(g.id, { id: g.id, name: g.name, group: true, ids: g.ids, spot: g.spot, grid: g.grid, stand: own, wall, board: wall ? [own.cols, own.rows] : [own?.n ?? 4, 1], letters: [...new Set([...IDEA, ...has])], shows: Object.keys(LETTERS).flatMap((l) => [...has].filter((k) => k[0] === l).sort()), controls });
  }
  const ranked = [...list.slice(1).map((g, k) => [g.id, g.ids, k]).sort((a, b) => a[1].length - b[1].length || b[2] - a[2]), ["all", bodies]];
  for (const [id, ids] of ranked) ids.forEach((x, n) => { if (!of.has(x)) of.set(x, []); of.get(x).push([id, n, ids.length]); });
  for (const g of list.slice(1)) if (g.ids.length) of.set(g.id, [["all", 0, 1]]);
  return { things, of, stands: (bodies.length ? stand : ["all"]).map((id) => things.get(id)), bodies };
}));
export const groupsOf = (id) => tree().of.get(id) ?? [];
/** The fixture or the group with this id. */
export const thing = (id) => (typeof id === "number" ? fixture(id) : tree().things.get(id));
/** What gives light in the picture: the fixtures, and a stand-in for each group with no fixture. `rawBodies` is for a picture: it is quicker, and nothing follows it. */
export const bodies = () => [...show.fixtures, ...tree().stands], rawBodies = () => [...unwrap(show.fixtures), ...tree().stands];
export const inside = (group, id) => id !== group && (group === "all" || (typeof id === "number" ? thing(group)?.ids.includes(id) : !!thing(id)?.ids.length && thing(id).ids.every((x) => thing(group)?.ids.includes(x))));
export const outputsOf = (u) => show.outputs.filter((o) => o.unis.includes(u));
/** Everything but the DMX USB Pro is in the network, and needs an address. */
export const inNet = (o) => o.kind !== "DMX USB Pro";
export const ready = (o) => !inNet(o) || !!o.address;
const usedBy = (f) => [...new Set(span(f, f.at).map(([a]) => uni(a)))];
export const lastUniverse = () => Math.max(0, ...show.fixtures.flatMap(usedBy));
/** The universes that have fixtures and no output that can send them. With no universe on an output, he plans a rig and nothing is wrong. */
const deafIn = (d) => (!d.outputs.some((o) => o.unis.length) ? [] : [...new Set(d.fixtures.flatMap(usedBy))].filter((u) => !d.outputs.some((o) => o.unis.includes(u) && ready(o))).sort((a, b) => a - b));
export const deaf = createRoot(() => createMemo(() => deafIn(show)));
/** What stays dark, because it gets no DMX: for each fixture true, or the pixels of a panel. */
const mutesIn = (d) => { const none = new Set(deafIn(d)); return new Map(none.size ? d.fixtures.filter((f) => usedBy(f).some((u) => none.has(u))).map((f) => [f.id, f.panel ? new Set(pixelsAt(f).filter(([, at]) => none.has(uni(at))).map(([px]) => px)) : true]) : []); };
export const mutes = createRoot(() => createMemo(() => mutesIn(show)));
export const isDeaf = (f) => usedBy(f).some((u) => deaf().includes(u));
/** What is wrong with the rig, the worst first: { lamp, name, why, place: the text of the button, show: it opens the place, at: the part of the desk that has it, see architecture.json, soft: he did it himself, or a part is near its limit }. Severe things only: each one keeps fixtures dark or wrong, or a controller without a hand. */
export function faults() {
  const out = [], lit = show.fixtures.length || running().length, closed = Object.entries(s.masters).filter(([id, v]) => v < 10 && isGroup(id)), used = show.outputs.filter((o) => o.unis.length), dumb = used.filter((o) => !ready(o)), alone = deaf().filter((u) => !dumb.some((o) => o.unis.includes(u))), moved = show.fixtures.filter(wasOf);
  if (s.blackout) out.push({ at: "output", soft: true, lamp: "warn", name: "Blackout is on", why: "All fixtures are dark. The cue stacks go on.", place: "End Blackout", show: () => set("blackout", false) });
  if (lit && s.master < 10) out.push({ at: "output", soft: true, lamp: "warn", name: `Grand Master is at ${s.master}`, why: s.master ? "All fixtures are almost dark." : "All fixtures are dark.", place: "Set it to 100", show: () => setGrand(100) });
  for (const [id, v] of lit ? closed : []) out.push({ at: "output", soft: true, lamp: "warn", name: `Group master ${id === "all" ? "All" : thing(id).name} is at ${v}`, why: "The fixtures of this group are almost dark.", place: "Set it to 100", show: () => setMaster(id, 100) });
  for (const o of dumb) out.push({ at: "devices", lamp: "warn", name: `${o.name} needs an address`, why: `Without an IP address, the desk cannot send ${universes(o.unis)}.`, place: "Show the output", show: () => look("connections", showIo("output", o.id)) });
  if (alone.length) out.push({ at: "devices", lamp: "warn", name: `${universes(alone, "U")}: no output`, why: ((list) => `${nameOf(list)} ${list.length > 1 ? "get" : "gets"} no DMX.`)(show.fixtures.filter((f) => usedBy(f).some((u) => alone.includes(u)))), place: `Show ${universes(alone)}`, show: () => look("connections", showIo("universe", alone)) });
  for (const o of used) if (!answers(o)) out.push({ at: "devices", lamp: "sent", name: `${o.name}: no answer`, why: `The desk sends ${o.kind} to ${o.address}, but no device answers there. Check the power, the cable and the address.`, place: "Show the output", show: () => look("connections", showIo("output", o.id)) });
  for (const i of show.inputs) if (!plugged(i)) out.push({ at: "controls", lamp: "sent", name: `${i.name} is not connected`, why: "Its mappings stay, and work again when it comes back. Check the USB cable.", place: "Show the controller", show: () => look("inputs", showIo("input", i.id)) });
  if (moved.length && used.length) out.push({ at: "show", soft: true, lamp: "warn", name: `Set the ${moved.every((f) => wasOf(f).at !== f.at) ? "address" : "mode"} on ${moved.length} ${moved.length > 1 ? "fixtures" : "fixture"}`, why: `${nameOf(moved)}: the desk has a new address, type or mode. Set it on the fixture itself. Then accept the change.`, place: moved.length > 1 ? "Show the fixtures" : "Show the fixture", show: () => { look("map"); select(moved.map((f) => f.id)); } });
  for (const x of slow()) out.push({ at: "light", lamp: "warn", ...x, place: "Show it", show: () => look("engine", { part: "light" }) });
  return out;
}
/** The state of the rig: [its lamp, the words, what a press does, the small text]. */
export function rig() {
  // A test hides the show, so it comes first in each layout.
  if (tests().length) return ["test", tests().join(". "), endTests, "Press to end"];
  const all = faults(), doctor = () => set("menu", s.menu === "doctor" ? null : "doctor");
  if (all.length) return [all[0].lamp, all[0].name, doctor, all.length > 1 ? `Rig: 1 of ${all.length}` : "Rig"];
  return [show.fixtures.length && show.outputs.some((o) => o.unis.length) ? "ok" : "off", !show.fixtures.length ? "No fixtures" : show.outputs.some((o) => o.unis.length) ? "OK" : "No output in use", doctor, "Rig"];
}
/** How many times in a second an output sends. The mockup sends nothing, so this is the usual rate of the device. */
export const rateOf = (o) => (!ready(o) || !o.unis.length ? 0 : inNet(o) ? 60 : 44);
export const stackOf = (id) => show.stacks.find((x) => x.id === id);
/** The selected button, and its cue stack. A cue stack that is on no page is selected with no button. */
export const chosen = () => show.pages[s.page]?.cells[s.cell];
export const stackNow = () => stackOf(chosen() ? chosen().stack : s.loose);
export const cellOf = (id) => { for (const p of show.pages) for (const c of Object.values(p.cells)) if (c.stack === id) return c; };

// ---- selection: 1 for the full desk
export function pick(id, e, list) {
  const sorted = list ?? show.fixtures.map((f) => f.id); let sel;
  if (e?.shiftKey && s.from != null) { const [a, b] = [sorted.indexOf(s.from), sorted.indexOf(id)].sort((x, y) => x - y); sel = [...new Set([...s.sel, ...sorted.slice(a, b + 1)])]; }
  else if (e?.metaKey || e?.ctrlKey) sel = s.sel.includes(id) ? s.sel.filter((x) => x !== id) : [...s.sel, id];
  else sel = [id];
  select(sel, id, e?.shiftKey || e?.metaKey || e?.ctrlKey ? s.grp.filter((g) => !thing(g).ids.length) : []);
}
/** A new selection also takes the value field back to the dimmer, or to the first channel. `grp`: the groups that he selected as groups. */
export const select = (ids, from, grp = []) => { const has = [...ids, ...grp].flatMap((id) => lettersOf(thing(id))); set({ sel: ids, grp, from: from ?? ids.at(-1) ?? null, focus: ids.length ? "fixtures" : "none", px: [], store: null, high: false, ...(ids.length ? { spot: null } : {}), last: has.includes("d") || !has.length ? "d" : has[0], ...(ids.length || grp.length ? { say: "" } : {}) }); };
/** A group is selected with its fixtures. A value then goes to the group, so it also works for the fixtures that come later. */
export function pickGroup(id, e) {
  const more = e?.metaKey || e?.ctrlKey || e?.shiftKey, off = more && s.grp.includes(id), grp = more ? (off ? s.grp.filter((x) => x !== id) : [...s.grp, id]) : [id], mine = groups().find((g) => g.id === id).ids;
  select(more ? (off ? s.sel.filter((x) => !mine.includes(x)) : [...new Set([...s.sel, ...mine])]) : [...mine], null, grp);
}
/** The groups and the single fixtures that he works on. */
export const whom = () => { const in1 = new Set(s.grp.flatMap((g) => thing(g)?.ids ?? [])); return [...s.grp.map(thing).filter(Boolean), ...selected().filter((f) => !in1.has(f.id))]; };
/** The fixtures with these numbers: "101 to 112, 401". */
export function selectNumbers(text) {
  const parts = [...text.matchAll(/(\d+)(?:\s*(?:to|-)\s*(\d+))?/g)].map(([, a, b]) => [Number(a), Number(b ?? a)]), ids = show.fixtures.filter((f) => parts.some(([a, b]) => f.no >= a && f.no <= b)).map((f) => f.id);
  select(ids); if (!ids.length) set("say", `No fixture has the number ${text}`);
}
/** One fixture on. Highlight stays on for this, and goes off with each other selection. */
export const step = (by) => { const all = show.fixtures.map((f) => f.id), high = s.high; if (all.length) select([all[(all.indexOf(s.sel.at(-1)) + by + all.length) % all.length]]); set("high", high); };
/** The fixtures in the order of the list or the map, after the filter. */
const SORT = { at: (f) => f.at, name: (f) => f.name, type: typeName, mode: (f) => modeName(f), size: channels, no: (f) => f.no, groups: (f) => groupNames(f), out: (f) => outputsOf(uni(f.at)).map((o) => o.name).join(", ") };
export const modeName = (f) => (f.panel ? `${f.panel.cols} x ${f.panel.rows} ${f.panel.px}` : f.mode);
export const groupNames = (f) => show.groups.filter((g) => g.ids.includes(f.id)).map((g) => g.name).join(", ");
export const hits = (f, text) => !text || (/^new$/i.test(text.trim()) && wasOf(f)) || `${f.no} ${f.name} ${f.panel ? "pixel panel" : `${f.type} ${kindOf(f)}`} ${place(f.at)} ${groupNames(f)}`.toLowerCase().includes(text.toLowerCase());
export const rows = createRoot(() => createMemo(() => { const by = SORT[s.map === "Map" ? "at" : s.sort], down = s.map === "List" && s.down ? -1 : 1; return show.fixtures.filter((f) => hits(f, s.filter)).sort((a, b) => { const [x, y] = [by(a), by(b)]; return down * (typeof x === "number" ? x - y : x.localeCompare(y, undefined, { numeric: true })); }); }));
/** Shows the first selected fixture in the map or in the list. */
export const showSelected = () => { const f = rows().find((x) => s.sel.includes(x.id)); if (f) set("reveal", [`[data-row="${f.id}"]`]); };

// ---- the severe changes: they wait in a list until he accepts or rejects them
export const pending = createRoot(() => createMemo(() => severe(show.base, show)));
const accepted = createRoot(() => createMemo(() => new Map(show.base.fixtures.map((f) => [f.id, f]))));
/** The settings that the real fixture still has, when he must set a new address, type or mode by hand. */
export const wasOf = (f) => { const old = accepted().get(f.id); return old && (old.at !== f.at || old.type !== f.type || old.mode !== f.mode) ? old : undefined; };
const called = (list) => { const all = grouped(list); return all.length > 1 ? `${all.length} changes` : all[0].name; };
export function accept(list) { const { base, ...now } = unwrap(show), rest = pending().filter((x) => !list.includes(x)), next = new Accepted(restore(now, base, rest, thing).show); change(`Accept ${called(list)}`, (d) => { d.base = next; }); }
/** Takes these changes back, and keeps all other work. When 1 of them cannot go back, nothing changes. */
export function reject(list) { const { base, ...now } = unwrap(show), { show: old, why } = restore(now, base, list, thing); if (why) return set("say", why); batch(() => { remember(`Reject ${called(list)}`); frozen = null; setShow(reconcile({ ...old, base: show.base })); set("px", []); }); }

// ---- patch
/** The group that waits for this type: one with no fixture that stands for it, or one with its name. */
function groupFor(key) {
  const t = typeBy(key), kind = key === "panel" ? "Pixel panel" : t.kind, name = key === "panel" ? "Pixel panel" : t.name;
  return show.groups.find((g) => !g.ids.length && (standOf(g).kind === kind || g.name.toLowerCase().includes(kind.toLowerCase().slice(0, 5)))) ?? show.groups.find((g) => g.name === name);
}
export function chooseType(key) {
  if (key === s.type) return set({ focus: "type", say: "" });
  const t = typeBy(key), g = groupFor(key), stand = g && !g.ids.length && standOf(g), ch = s.text.match(/\b(\d+)ch\b/)?.[1], fits = ch && t?.modes.find((m) => m.letters.length === Number(ch));
  // The group that waits also gives the quantity or the size of the wall.
  set({ type: key, qty: stand && key !== "panel" && g.stand ? stand.n : 1, no: null, into: g?.id ?? null, say: "", mode: key === "panel" ? null : (fits?.name ?? s.modes[key] ?? usualMode(t).name), focus: "type" }); const size = s.text.match(/\b(\d+) ?x ?(\d+)\b/);
  if (key === "panel" && (size || stand)) set("draft", (d) => ({ ...d, cols: size ? Number(size[1]) : stand.cols, rows: size ? Number(size[2]) : stand.rows }));
}
const fresh = (n) => Array.from({ length: n }, () => (s.type === "panel" ? { name: "Pixel panel", panel: copy(s.draft) } : { name: typeBy(s.type).name, type: s.type, mode: s.mode }));
/** Names that go on from the numbers that exist: Wash 8, then Wash 9. */
function numbered(list) {
  const taken = show.fixtures.map((f) => f.name), alone = list.length === 1;
  return list.map((f) => { const base = baseOf(f); let n = taken.filter((t) => t === base || t.replace(/ \d+$/, "") === base).reduce((m, t) => Math.max(m, t === base ? 1 : Number(t.match(/ (\d+)$/)?.[1] ?? 1)), 0) + 1; const name = alone && n === 1 ? base : `${base} ${n}`; taken.push(name); return { ...f, name }; });
}
/** Where Add puts the type now: the universes show it before the press. */
export const plan = createRoot(() => createMemo(() => (s.focus === "type" && s.type && !s.held ? pack(fresh(s.qty), show.fixtures, s.spot ?? undefined) : [])));
export const placesOf = (list) => { const n = new Map(); for (const f of list) for (const u of usedBy(f)) n.set(u, (n.get(u) ?? 0) + 1); return list.some((f) => f.panel) ? list.map((f, i) => `${list.length > 1 ? `panel ${i + 1} in ` : ""}${universes(usedBy(f))}`).join(", ") : list.length > 1 ? [...n].map(([u, k]) => `${k} in universe ${u}`).join(", ") : universes(n.keys()); };
/** Fixtures of 1 type with 1 name are a group, and the group gets the name when he changes it for all of them. Fixtures in a group that he made or named himself get no other one, and fixtures that he did not touch stay in their groups. */
function byName(d, ids) {
  const list = ids.map((id) => d.fixtures.find((f) => f.id === id)), base = baseOf(list[0]), mates = d.fixtures.filter((f) => baseOf(f) === base && f.type === list[0].type).map((f) => f.id); if (list.some((f) => baseOf(f) !== base) || mates.length < 2) return;
  const own = (id) => d.groups.some((g) => !g.made && g.ids.includes(id)), before = mates.filter((id) => !ids.includes(id)), all = (g, list) => list.every((id) => g.ids.includes(id));
  const same = d.groups.find((g) => g.name === base) ?? d.groups.find((g) => g.made && g.ids.length === ids.length && all(g, ids)) ?? d.groups.find((g) => before.length && g.ids.length === before.length && all(g, before));
  if (same) { if (same.made) same.name = base; same.ids = [...new Set([...same.ids, ...ids])]; } else if (ids.every(own)) return; else d.groups.push({ id: `g${d.next++}`, name: base, ids: mates.filter((id) => ids.includes(id) || !own(id)), made: true });
  // The group of the old name goes when nothing uses it.
  d.groups = d.groups.filter((g) => !g.made || g.name === base || !g.ids.every((id) => ids.includes(id)) || inButtons([g.id], d.stacks));
}
/** Adds fixtures. One with `like` is a copy: it is in the same groups and does the same in each cue. */
function put(list, what) {
  const ids = []; let cues = 0;
  change(what, (d) => { let no = nextNo() - 1; const busy = new Set(d.fixtures.map((f) => f.no)); for (const { like, spot, ...f } of list) { const id = d.next++; ids.push(id); if (like != null) no = d.fixtures.find((x) => x.id === like).no; do no++; while (busy.has(no)); busy.add(no); d.fixtures.push({ ...f, id, no }); if (like == null) continue;
    for (const g of d.groups) if (g.ids.includes(like) && !g.ids.includes(id)) g.ids.push(id);
    for (const x of d.stacks) for (const c of x.cues) { let hit = false; for (const [k, v] of Object.entries(c.values)) { const [a, h] = k.split("/"); if (a === String(like)) { c.values[h === undefined ? id : `${id}/${h}`] = copy(v); hit = true; } } if (hit) cues++; } } const into = list[0].like == null && d.groups.find((g) => g.id === s.into); if (into) { into.ids.push(...ids.filter((id) => !into.ids.includes(id))); delete into.made; } else if (list[0].like == null) byName(d, ids); byNumber(d); });
  const key = list[0].panel ? "panel" : list[0].type;
  batch(() => { select(ids); set({ recent: [key, ...s.recent.filter((k) => k !== key)].filter((k) => k === "panel" || !k.startsWith("own/")).slice(0, 6), spot: null, no: null, qty: 1, reveal: [ids.at(-1), ids[0]].map((id) => `[data-row="${id}"]`), say: `${nameOf(ids.map(fixture))}: ${place(list[0].at)}${list.length > 1 ? ` to ${place(list.at(-1).at)}` : ""}${cues ? `. Also in the ${cues > 1 ? `${cues} cues` : "cue"} of ${nameOf([...new Set(list.map((f) => f.like))].map(fixture))}` : list[0].like != null && show.groups.some((g) => g.ids.includes(ids[0])) ? `. Also in ${show.groups.filter((g) => g.ids.includes(ids[0])).map((g) => g.name).join(", ")}` : ""}${worst(ids.map(fixture), ". ")}` }); if (s.mode) set("modes", s.type, s.mode); });
}
const byNumber = (d) => { d.fixtures.sort((a, b) => a.no - b.no); };
/** The first number for the next fixtures. */
export const nextNo = () => s.no ?? Math.max(0, ...show.fixtures.map((f) => f.no)) + 1;
/** What these fixtures cannot show in the cues of their groups. */
export function misfits(list) {
  const by = new Map();
  for (const g of show.groups) for (const f of list) if (g.ids.includes(f.id)) for (const x of show.stacks) x.cues.forEach((c, n) => { if (c.values[g.id]) for (const why of lacks(f, c.values[g.id], (rgb) => show.palettes.find((p) => p.id === c.values[g.id]["@Colour"])?.name ?? colourName(rgb))) { const got = by.get(why) ?? by.set(why, [new Set(), new Set()]).get(why); got[0].add(f); got[1].add(x.cues.length > 1 ? `${x.name} cue ${n + 1}` : x.name); } });
  return [...by].map(([why, [fs, cues]]) => `${nameOf([...fs])} in ${[...cues].slice(0, 3).join(", ")}${cues.size > 3 ? ` and ${cues.size - 3} more` : ""}: ${why}`);
}
/** The first of them for the line, and how many more Details has. */
const worst = (list, before = "") => { const all = misfits(list); return all.length ? `${before}${all[0]}${all.length > 1 ? `. ${all.length - 1} more in Details` : ""}` : ""; };
/** The fixtures of a table, with their groups. Those with no name get the name of their type. */
export function addPlan(list) {
  const ids = [], bare = list.filter(({ f }) => !f.name); numbered(bare.map(({ f }) => ({ ...f, name: typeName(f) }))).forEach((f, i) => { bare[i].f.name = f.name; }); change("Import a patch", (d) => { let no = nextNo() - 1; for (const { f, groups } of list) { const id = d.next++; ids.push(id); d.fixtures.push({ ...f, id, no: f.no ?? 0 }); for (const name of groups) { const g = d.groups.find((x) => x.name === name) ?? d.groups[d.groups.push({ id: `g${d.next++}`, name, ids: [] }) - 1]; g.ids.push(id); } } for (const f of d.fixtures) if (!f.no) { do no++; while (d.fixtures.some((x) => x.no === no)); f.no = no; } byNumber(d); });
  look("map", { map: "List" }); select(ids); return ids.map(fixture);
}
/** Where Add starts: at an address that he types, or at the first free channel of a universe. */
export const startAt = (text) => readAddress([], text), startFault = (text) => { const at = startAt(text); return at === null ? NO_ADDRESS : pack(fresh(s.qty), show.fixtures, at)[0].at === at ? "" : refusal([{ f: fresh(1)[0], at }], show.fixtures) || "There is not enough space here"; };
export const freeAt = (n) => { const start = (n - 1) * 512, [f] = pack(fresh(1), show.fixtures, start); return uni(f.at) === n ? f.at : start; };
/** Adds with no mouse: at the marked place, or at the next free one. */
export function addNext() { if (!s.type) return; if (s.wrong) return set("say", s.wrong); const list = pack(numbered(fresh(s.qty)), show.fixtures, s.spot ?? undefined); put(list, `Add ${nameOf(list)}`); }
// A held thing hangs on the mouse. With a drag it goes down when the hand lets go, else with a press.
export const holdNew = (drag) => s.wrong ? set("say", s.wrong) : set("held", { how: "new", items: fresh(s.qty).map((f) => ({ f })), grab: 0, drag, at: null, why: "", list: [] });
export function hold(how, grab = 0, drag = false) {
  const list = byAddress(s.sel); if (!list.length) return; const times = how === "copy" ? s.qty : 1;
  set("held", { how, chain: times > 1, items: Array.from({ length: times }, () => list.map((f) => ({ f: { ...copy(unwrap(f)), ...(how === "copy" ? { id: undefined, like: f.id } : {}) }, off: f.at - list[0].at }))).flat(), grab, drag, at: null, why: "", list: [] });
}
export function over(at) {
  const h = s.held; if (!h) return;
  if (at == null) return set("held", { ...h, at: null, list: [], why: "" });
  const stay = h.how === "move" ? others(s.sel) : show.fixtures;
  const lay = (base) => { if (h.how !== "new" && !h.chain) return h.items.map(({ f, off }) => ({ f, at: base + off })); let to = base; return h.items.map(({ f }) => { const n = channels(f); if (!f.panel && (to % 512) + n > 512 && to !== base) to = (Math.floor(to / 512) + 1) * 512; const got = { f, at: to }, end = span(f, to).at(-1); to = end[0] + end[1]; return got; }); };
  // On a place that does not fit, the nearest place that fits takes it.
  const want = Math.max(0, at - h.grab); let base = want, list = lay(base); const why = refusal(list, stay);
  if (why) for (let d = 1; d <= 64; d++) { const near = [want + d, want - d].find((x) => x >= 0 && !refusal(lay(x), stay)); if (near !== undefined) { base = near; list = lay(base); return set("held", { ...h, at: base, list, why: "" }); } }
  set("held", { ...h, at: base, list, why });
}
/** An address that he types is the place too, while Place, Move or Copy waits. This says why it cannot be the place, or "". */
export function placeFault(text) { if (!s.held) return ""; const at = readAddress(s.sel, text); if (at === null) return NO_ADDRESS; over(at); return s.held.at === at ? s.held.why : "There is not enough space here"; }
export function drop() {
  const h = s.held; if (!h || h.at == null) { if (h?.drag) set("held", null); return; }
  if (h.why) { set("say", h.why); if (h.drag) set("held", null); return; }
  if (h.how === "move") change(`Move ${nameOf(h.list.map(({ f }) => f))}`, (d) => { for (const { f, at } of h.list) d.fixtures.find((y) => y.id === f.id).at = at; });
  else { const list = numbered(h.list.map(({ f, at }) => ({ ...copy(f), at }))); put(list, `${h.how === "new" ? "Add" : "Copy"} ${nameOf(list)}`); }
  set("held", null);
}
const inButtons = (ids, stacks = show.stacks) => stacks.filter((x) => x.cues.some((c) => Object.keys(c.values).some((k) => ids.includes(ownerOf(k))))).length;
/** Why he must press Remove a second time, or "". */
export const askRemove = () => { const n = inButtons(s.sel); return n ? `${nameOf(selected())}: used in ${n} ${n > 1 ? "cue stacks" : "cue stack"}. Press Remove again` : s.sel.length > 1 && s.sel.length === show.fixtures.length ? "This removes all fixtures. Press Remove again" : ""; };
export const remove = () => batch(() => { const ids = [...s.sel]; change(`Remove ${nameOf(selected())}`, (d) => { d.fixtures = d.fixtures.filter((f) => !ids.includes(f.id)); for (const g of d.groups) g.ids = g.ids.filter((id) => !ids.includes(id)); d.groups = d.groups.filter((g) => g.ids.length || !g.made || inButtons([g.id], d.stacks)); }); set("hand", produce((d) => { for (const k of Object.keys(d)) if (ids.includes(ownerOf(k))) delete d[k]; })); select([]); });
/** Changes how fixtures are made (type, mode, panel). The first one keeps its address, and the next ones go up only when they must. */
export function remake(what, ids, make, also) {
  const moved = [], sized = new Set();
  change(what, (d) => { also?.(d); const old = valuesOf(show.base);
    const list = ids.map((id) => d.fixtures.find((f) => f.id === id)).sort((a, b) => a.at - b.at), stay = copy(d.fixtures.filter((f) => !ids.includes(f.id))); let end = 0;
    for (const f of list) {
      const was = boardOf(f), at = f.at, first = accepted().get(f.id); make(f); const now = boardOf(f);
      if (was.join() !== now.join()) for (const x of d.stacks) for (const c of x.cues) if (resize(c.values, f.id, old.get(c.id), first ? boardOf(first) : was, was, now)) sized.add(x.id);
      const got = pack([copy(f)], stay, Math.max(at, end))[0]; stay.push(got); const last = span(got, got.at).at(-1); end = last[0] + last[1];
      if (got.at !== at) { f.at = got.at; moved.push(f); }
    }
  });
  const due = ids.filter((id) => wasOf(fixture(id))).length;
  set("say", [due ? `${due} ${due > 1 ? "fixtures need" : "fixture needs"} new settings. See Details` : moved.length && `${moved.length > 1 ? `${moved.length} fixtures are` : "1 fixture is"} back at the previous address`, sized.size && `The pixel values in ${sized.size} ${sized.size > 1 ? "cue stacks" : "cue stack"} have the new size`].filter(Boolean).join(". "));
}
export const swapType = () => { const t = typeBy(s.type), mode = s.mode; remake(`Change to ${t.name}`, [...s.sel], (f) => { const old = typeName(f); delete f.panel; f.name = f.name.replace(old, t.name); f.type = t.key; f.mode = mode; }); set("focus", "fixtures"); if (worst(selected())) set("say", worst(selected())); };
/** The address in 1 field: "3/100", or "100" in the same universe. The other selected fixtures follow with no gaps. */
const NO_ADDRESS = "Universe 1 to 64, address 1 to 512, for example 3/100", readAddress = (ids, text) => { const m = text.trim().match(/^(?:(\d+)\s*[/.]\s*)?(\d+)$/); if (!m) return null; const u = Number(m[1] ?? uni(byAddress(ids)[0]?.at ?? 0)), a = Number(m[2]); return u < 1 || u > 64 || a < 1 || a > 512 ? null : (u - 1) * 512 + a - 1; };
/** Before many fixtures move, the map shows where they go and the line asks 1 time. */
const goes = (list) => { set({ trial: list.map((f) => ({ f, at: f.at })), reveal: [`[data-u="${uni(list[0].at)}"]`] }); return `${nameOf(list)}: ${place(list[0].at)} to ${place(list.at(-1).at)}`; };
export const askAddress = (ids, text) => (ids.length > 1 ? `${goes(inLine(ids, readAddress(ids, text)))}. Press Enter again` : "");
/** Closes the gaps inside each universe, because a universe is a cable to 1 place. With `over`, all go in 1 line over the universes. */
function close(ids, over) {
  const done = [], line = byAddress(ids), part = (f) => (over ? 0 : uni(f.at)); let rest = line;
  while (rest.length) { const now = rest.filter((f) => part(f) === part(rest[0])); rest = rest.filter((f) => !now.includes(f)); done.push(...pack(now.map((f) => copy(unwrap(f))), [...others(ids), ...done, ...rest], now[0].at)); }
  return done;
}
const moveAll = (what, done) => { change(what, (d) => { for (const f of done) d.fixtures.find((y) => y.id === f.id).at = f.at; }); };
export const closeGaps = (over) => { const done = close(s.sel, over), n = done.filter((f) => f.at !== fixture(f.id).at).length; if (n) moveAll("Close gaps", done); set("say", n ? `${n} ${n > 1 ? "fixtures have" : "fixture has"} a new address` : "There are no gaps"); };
/** The question before the gaps over the universes close, or "" when that changes nothing more. */
export const askClose = () => (s.sel.length > 1 && close(s.sel, true).some((f) => uni(f.at) !== uni(fixture(f.id).at)) ? "Also close the gaps between universes" : "");
export const tryClose = () => `${goes(close(s.sel, true))}. Press again`;
const inLine = (ids, at) => pack(byAddress(ids).map((f) => copy(unwrap(f))), others(ids), at);
export const addressFault = (ids, text) => { const at = readAddress(ids, text); return at === null ? NO_ADDRESS : inLine(ids, at)[0].at === at ? "" : refusal([{ f: byAddress(ids)[0], at }], others(ids)) || "There is not enough space here"; };
export const setAddress = (ids, text) => { const done = inLine(ids, readAddress(ids, text)); moveAll("Address", done); if (done.length > 1) set("say", `${nameOf(done)}: ${place(done[0].at)} to ${place(done.at(-1).at)}`); };
/** Why `count` fixtures cannot have the numbers from `text` on. `ids`: the fixtures that get them. */
export const numberFault = (ids, text, count = ids.length) => { if (!/^\d+$/.test(text) || Number(text) < 1) return "Type a number, 1 or higher"; const hit = show.fixtures.find((f) => !ids.includes(f.id) && f.no >= Number(text) && f.no < Number(text) + count); return hit ? `${hit.name} already has the number ${hit.no}` : ""; };
export const setNumbers = (ids, first) => { const list = byAddress(ids).map((f) => f.id); change("Fixture numbers", (d) => { list.forEach((id, i) => { d.fixtures.find((f) => f.id === id).no = Number(first) + i; }); byNumber(d); }); };
/** The first number when the names end in numbers that the fixtures do not have, and that are free: Wash 101 to 112. */
export function namedNumber(ids) { const list = byAddress(ids), n = list.map((f) => Number(f.name.match(/ (\d+)$/)?.[1])); return n[0] > 1 && n.every((x, i) => x === n[0] + i) && list.some((f, i) => f.no !== n[i]) && !numberFault(ids, `${n[0]}`) ? n[0] : null; }
/** Two types never have 1 name. */
export const typeFault = (name, key) => ([...show.types, ...TYPES].some((t) => t.key !== key && t.name.toLowerCase() === name.toLowerCase()) ? `There is already a type ${name}` : "");
const freeName = (name) => { let n = 1, full = name; while (typeFault(full)) full = `${name} ${++n}`; return full; };
const ownMode = (letters) => [{ name: "Channels", letters, heads: null }];
// A type that he made: it is in the library, and a change of its channels goes to each fixture that has it.
export function makeType() { const key = `own/${show.next}`, name = freeName("New type"); change("New type", (d) => { d.next++; d.types.push({ key, maker: "Custom", name,  kind: "Dimmer", modes: ownMode("d") }); }); set({ text: "", kind: "All" }); chooseType(key); set("naming", "type"); }
export function editType(key, part) {
  const ids = show.fixtures.filter((f) => f.type === key).map((f) => f.id);
  remake(part.name ? "Rename a type" : "Change the channels of a type", ids, () => {}, (d) => { const t = d.types.find((x) => x.key === key); if (part.name) t.name = part.name; if (part.letters) Object.assign(t, { kind: kindFor(part.letters), modes: ownMode(part.letters) }); });
}
export const rename = (ids, text) => { const base = text.replace(/\s*\d+$/, ""), first = Number(text.match(/(\d+)$/)?.[1] ?? 1), list = byAddress(ids).map((f) => f.id); change("Rename", (d) => { list.forEach((id, i) => { d.fixtures.find((f) => f.id === id).name = list.length > 1 ? `${base} ${first + i}` : text; }); if (list.length > 1) byName(d, list); }); };

// ---- inputs and outputs
/** 1 thing is selected in the inputs and outputs: an output, an input, or universes. */
export const showIo = (io, v) => ({ io, out: io === "output" ? v : null, input: io === "input" ? v : null, usel: io === "universe" ? v : [], wire: false, ...(io === "input" && inputOf(v) ? { desk: v } : {}) });
/** What the output sends no more when these universes go to it. The DMX USB Pro has 1 universe. */
export const replaced = (id, unis = s.usel) => { const o = show.outputs.find((x) => x.id === id); return inNet(o) ? [] : o.unis.filter((u) => u !== unis[0]); };
export function connect(id, list = s.usel) {
  const unis = [...list].sort((a, b) => a - b), gone = replaced(id, unis); set("wire", false); if (!unis.length) return;
  const o = show.outputs.find((x) => x.id === id), rest = inNet(o) ? [] : unis.slice(1);
  change(`Connect ${universes(inNet(o) ? unis : [unis[0]])}`, (d) => { const o = d.outputs.find((x) => x.id === id); o.unis = inNet(o) ? [...new Set([...o.unis, ...unis])].sort((a, b) => a - b) : [unis[0]]; });
  const quiet = [...new Set([...gone, ...unis])].filter((u) => !outputsOf(u).length); if (rest.length) set("say", `${o.name} sends 1 universe. ${universes(rest, "U")} ${rest.length > 1 ? "need" : "needs"} a different output`); else if (quiet.length) set("say", `${universes(quiet, "U")}: no output`);
}
export const disconnect = (unis, id) => change(`Disconnect ${universes(unis)}`, (d) => { for (const o of d.outputs) if (!id || o.id === id) o.unis = o.unis.filter((u) => !unis.includes(u)); });
/** This name, or with a number when the list has it. */
const spare = (base, list) => { let n = 1, name = base; while (list.some((x) => x.name === name)) name = `${base} ${++n}`; return name; };
/** A new output, or 1 for each of the devices that he adds. */
export function addOutput(found) {
  const ids = []; change("Add network output", (d) => { for (const { leds, ...x } of found ?? [{}]) { const id = `net${d.next++}`; ids.push(id); d.outputs.push({ id, kind: "DDP", address: "", unis: [], ...x, name: spare(x.name ?? "LED controller", d.outputs) }); } });
  if (found?.length > 1) set("say", `Added ${ids.map((id) => show.outputs.find((o) => o.id === id).name).join(", ")}`); look("device", { ...showIo("output", ids[0]), naming: found ? null : "address", reveal: [`[data-out="${ids.at(-1)}"]`] });
}
export const editOutput = (id, part) => change("Change output", (d) => Object.assign(d.outputs.find((o) => o.id === id), part));
export const removeOutput = (id) => batch(() => { change("Remove output", (d) => { d.outputs = d.outputs.filter((o) => o.id !== id); }); set(showIo("none")); });
export const device = (o) => NETWORK.find((x) => x.address === o.address && x.kind === o.kind);
export const answers = (o) => !inNet(o) || !!device(o);
/** The devices in the network that no output uses. While he searches, there are none. */
export const free = () => NETWORK.filter((x) => s.searching !== "network" && !show.outputs.some((o) => o.address === x.address));
/** Searches again, in the "network" or for "midi". The mockup waits as a real search does. */
export function search(where) { set("searching", where); setTimeout(() => set("searching", false), 1500); }
/** Which channels an output sends for each universe. DDP has no gaps: a universe goes out up to its last channel in use, so the pixels follow each other. */
export function sends(o) { let from = 1; return o.unis.map((u) => { const used = Math.max(0, ...show.fixtures.flatMap((f) => span(f, f.at).filter(([a]) => uni(a) === u).map(([a, n]) => (a % 512) + n))), n = o.kind === "DDP" ? used || 512 : 512, row = { u, n, from }; from += n; return row; }); }
export const addressOk = (t) => (/^\d{1,3}(\.\d{1,3}){3}$/.test(t) ? t.split(".").every((x) => Number(x) < 256) : /^[a-z][\w-]*(\.[\w-]+)*$/i.test(t));

/** This universe goes to this output, or to none. */
export function sendTo(u, id) { set("usel", [u]); if (id) connect(id); else if (outputsOf(u).length) disconnect([u]); }

/** What hides the show or stops a control, in words. It shows in each layout, and 1 press ends all of it. */
export const tests = () => { const lamps = s.find.map(fixture).filter(Boolean), tried = show.inputs.filter((i) => s.quiet[i.id] || s.leds[i.id]); return [tried.length && `Test on ${tried.map((i) => i.name).join(", ")}`, lamps.length && `Find on ${nameOf(lamps)}`].filter(Boolean); };
export const endTests = () => set({ quiet: {}, leds: {}, find: [] });

// ---- the controllers: found when they are plugged in, and in use after he adds them. A controller that is not connected keeps its mappings
export const inputOf = (id) => show.inputs.find((i) => i.id === id), plugged = (i) => s.ports.includes(i.port);
/** The controller that the drawing shows: the last one that he selected. */
export const controllerNow = () => inputOf(s.desk) ?? show.inputs[0];
/** The controllers that are plugged in and that the show does not use, in the form of the devices in the network. */
export const foundMidi = () => (s.searching === "midi" ? [] : s.ports.filter((port) => !show.inputs.some((i) => i.port === port)).map(foundAt));
const foundAt = (port) => { const p = proposed(port); return { name: p.grows ? port : p.name, kind: p.grows ? "No profile fits" : "MIDI", address: port }; };
export function addInputs(found) {
  const ids = []; change(found.length > 1 ? "Add controllers" : `Add ${found[0].name}`, (d) => { for (const { name, address: port } of found) { const id = `in${d.next++}`; ids.push(id); d.inputs.push({ id, name: spare(name, d.inputs), port, profile: proposed(port).id }); } });
  set("offer", null); look("inputs", { ...showIo("input", ids[0]), reveal: [`[data-input="${ids.at(-1)}"]`], say: `${found.length > 1 ? "Added" : "In use:"} ${ids.map((id) => inputOf(id).name).join(", ")}` });
}
/** Plugs a controller in or out. The desk says it in the place where he is, and 1 press adds a new one. */
export function plug(port) {
  const i = show.inputs.find((x) => x.port === port), out = s.ports.includes(port), x = foundAt(port); set("ports", out ? s.ports.filter((p) => p !== port) : [...s.ports, port]);
  const say = i ? `${i.name} is ${out ? "not connected" : "connected again"}` : out ? "" : `${x.name} found`; set({ say, offer: say && !i ? { say, name: "Add", run: () => addInputs([x]) } : null }); if (say) logged(say, "controls");
}
export const editInput = (id, part) => change("Change controller", (d) => Object.assign(d.inputs.find((i) => i.id === id), part));
/** Another profile: a mapping stays when the new profile has the same control, and the line says how many have no control now. */
export function setProfile(id, to) {
  const i = inputOf(id), from = profileOf(i.profile), p = profileOf(to), had = controlsIn(id).filter((c) => show.learn[c.key]), kept = had.map((c) => [c.key, partner(c, from, p)]).filter(([key, x]) => x && jobs(x).includes(show.learn[key].job)), lost = had.length - kept.length;
  if (from.id !== p.id) change(`Profile ${p.name}`, (d) => { const jobs = kept.map(([key, x]) => [`${id}/${x.id}`, d.learn[key]]), x = d.inputs.find((y) => y.id === id); for (const c of had) delete d.learn[c.key]; Object.assign(d.learn, Object.fromEntries(jobs)); x.profile = to; if (!p.grows && [i.port, from.name].includes(i.name.replace(/ \d+$/, ""))) x.name = spare(p.name, d.inputs.filter((y) => y !== x)); });
  set({ control: null, say: had.length ? `Kept ${kept.length} of ${had.length} mappings${lost ? `. ${p.name} does not have the other ${lost > 1 ? "controls" : "control"}` : ""}` : "" });
}
export const removeInput = (id) => batch(() => { change(`Remove ${inputOf(id).name}`, (d) => { d.inputs = d.inputs.filter((i) => i.id !== id); for (const key of Object.keys(d.learn)) if (key.startsWith(`${id}/`)) delete d.learn[key]; }); set({ ...showIo("none"), control: null }); });
/** A control of a controller in use. `key` is its name in the show: the controller and the control. It stays the same object, so its button on the screen stays too. */
const bound = new Map(), bind = (i, c) => { const id = `${i.id}/${c.id}`, at = `${i.profile} ${id}`; if (!bound.has(at)) bound.set(at, { ...c, key: id, input: i.id }); return bound.get(at); };
const allControls = createRoot(() => createMemo(() => { const known = [...new Set([...Object.keys(show.learn), ...Object.keys(s.arrived).filter((k) => s.arrived[k])])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })); return new Map(show.inputs.map((i) => { const p = profileOf(i.profile); return [i.id, (p.grows ? known.filter((k) => k.startsWith(`${i.id}/`)).map((k) => byMessage(k.slice(i.id.length + 1))) : p.controls).map((c) => bind(i, c))]; })); }));
export const controlsIn = (id) => allControls().get(id) ?? [], controlAt = (key) => key && controlsIn(key.split("/")[0]).find((c) => c.key === key);
/** The next control of the real device that the desk does not know yet, for a profile whose list grows. */
export const unknownControl = (i, sliding) => { const c = realControls(i.port).find((x) => slides(x) === sliding && !controlsIn(i.id).some((y) => y.sends === x.sends)); return c && bind(i, byMessage(c.sends)); };
/** The page of a controller: the open page, or its own one. */
export const pageOf = (id) => (show.pages[s.own[id]] ? s.own[id] : s.page);
/** Another page from a controller: its own page, or the open page. */
const turn = (c, to) => { if (!show.pages[to]) return; if (show.pages[s.own[c.input]]) set("own", c.input, to); else choose(null, to); };
const BUTTON = {
  Blackout: () => set("blackout", !s.blackout), "Stop all": () => stopAll(), Go: () => { if (stackNow()) goNext(keyNow()); }, Tap: () => tap(),
  Play: () => tell("play"), "Record live": () => tell("record"), PERFORM: () => tell("perform"), Release: () => release(),
  "Next page": (c) => turn(c, pageOf(c.input) + 1), "Previous page": (c) => turn(c, pageOf(c.input) - 1),
};
/** The functions of a control that need a cue stack or a group: { job, stack } and { job, of }. */
export const STACK = "Cue stack", GROUP = "Group";
const OPEN = "Cell of the current page", LEVEL = "Fader of the current page";
/** The functions that he can put on a control, with what each one does. */
export const FUNCTIONS = { Blackout: "All light off", "Stop all": "Stops all cue stacks", Release: "Empties the Programmer", Go: "Next cue of the selected cue stack", Tap: "Tempo", Play: "Plays or pauses the song", "Record live": "Records what you press while the song plays", PERFORM: "The show of the song follows the deck", "Next page": "For the page of buttons", "Previous page": "For the page of buttons", "Grand Master": "Intensity of all, on a fader" };
export const slides = (c) => c.kind === "fader" || c.kind === "knob";
/** What this control can do. Only a drawing says which column of the page a fader has. */
export const jobs = (c) => (slides(c) ? [...(c.at ? [LEVEL] : []), "Grand Master", STACK, GROUP, "None"] : [...(c.kind === "pad" ? [OPEN] : []), FIXED, STACK, GROUP, ...Object.keys(BUTTON), ...show.pages.map((_, i) => `Page ${i + 1}`), ...s.layouts.map((l) => `Layout ${l.name}`), "None"]);
export const jobOf = (c) => show.learn[c.key] ?? { job: c.start ?? (c.kind === "pad" ? OPEN : c.kind === "fader" && c.at ? LEVEL : "None") };
export const learn = (c, part) => change(`${c.name}: ${part?.job ?? "default function"}`, (d) => { if (part) d.learn[c.key] = part; else delete d.learn[c.key]; });
/** A place on a page in words: row 1, button 3. With several pages, the page comes first. */
export const cellName = (n, page = s.page) => { const [columns] = pages.sizeOf(show.pages[page] ?? {}), at = `row ${Math.floor(n / columns) + 1}, button ${(n % columns) + 1}`; return show.pages.length > 1 ? `page ${page + 1}, ${at}` : at; };
export const cellText = (j) => { const [columns] = pages.sizeOf(show.pages[j.page] ?? {}); return `${j.page + 1}, ${Math.floor(j.cell / columns) + 1}, ${(j.cell % columns) + 1}`; };
/** The place in a text such as "1, 2, 4": page, row and button. Null when there is no such place. */
export const readCell = (text) => { const [p, r, b] = text.split(/[^\d]+/).filter(Boolean).map(Number), page = show.pages[p - 1], [columns, rows] = page ? pages.sizeOf(page) : []; return page && r >= 1 && r <= rows && b >= 1 && b <= columns ? { page: p - 1, cell: (r - 1) * columns + b - 1 } : null; };
/** The number of the cell at the place of a pad, on the page of its controller, or undefined when the page is smaller. A drawing has 8 x 8 pads. */
const padSpot = (c) => { const page = pageOf(c.input), [columns, rows] = pages.sizeOf(show.pages[page]), x = c.n % 8, y = Math.floor(c.n / 8), n = y * columns + x; return x < columns && y < rows ? cellAt(n, page) ?? n : undefined; };
export const cellOfPad = (c, j = jobOf(c)) => (j.job === STACK ? cellOf(j.stack) ?? { stack: j.stack } : j.job === GROUP ? { control: "group", of: j.of } : j.job === FIXED ? show.pages[j.page]?.cells[cellAt(j.cell, j.page)] : j.job === OPEN ? show.pages[pageOf(c.input)].cells[padSpot(c)] : undefined);
/** What a fader of the controller moves, as the cell of a page. */
const faderCell = (c, j = jobOf(c)) => { if (j.job === STACK) return stackOf(j.stack) && { stack: j.stack }; if (j.job === GROUP) return isGroup(j.of) ? { control: "master", of: j.of } : undefined; if (j.job !== LEVEL) return; const p = show.pages[pageOf(c.input)]; return Object.keys(p.cells).map(Number).sort((a, b) => a - b).filter((n) => { const [x, , w] = pages.rectOf(p, n); return c.n >= x && c.n < x + w; }).map((n) => p.cells[n]).find((x) => ["fader", "master"].includes(pages.kindOf(x))); };
/** What is on a cell of a page, in words. */
export const nameOfCell = (c) => { const x = stackOf(c.stack)?.name, g = c.of && (c.of === "all" ? "All" : thing(c.of)?.name); return { master: `Group master ${g}`, position: `XY pad ${g}`, tempo: "Tap tempo", go: `Go and Back ${x ?? ""}`, speed: `Speed ${x ?? ""}`, group: `Group ${g}` }[c.control]?.trim() ?? x ?? "Fader"; };
/** What a fader of the page moves: the level of its cue stack, or its group master. */
const slideCell = (c, v) => (c.control === "master" ? setMaster(c.of, v) : c.stack && setLevel(c.stack, v));
/** The name of what a control works on, short, to stand on it. "" for nothing. */
export function nameOnControl(c) {
  const j = jobOf(c); if (slides(c) && j.job !== "Grand Master") { const x = faderCell(c); return x ? stackOf(x.stack)?.name ?? thing(x.of)?.name ?? "" : ""; }
  if (j.job === STACK) return stackOf(j.stack)?.name ?? ""; if (j.job === GROUP) return thing(j.of)?.name ?? ""; if (j.job === OPEN || j.job === FIXED) { const x = cellOfPad(c, j); return x ? nameOfCell(x) : ""; } return doesNow(c).startsWith(NOTHING) ? "" : j.job.replace(/^Layout /, "");
}
/** What a control does now, in words. NOTHING is the start of each text for a control that does nothing. */
export const NOTHING = "No function";
/** The number of the page that a function opens, from 0, or undefined. */
const numberOf = (job) => job.startsWith("Page ") ? Number(job.slice(5)) - 1 : undefined;
export function doesNow(c) {
  const j = jobOf(c), gone = j.job === STACK ? !stackOf(j.stack) : j.job === GROUP && !isGroup(j.of); if (gone) return `${NOTHING}, the ${j.job.toLowerCase()} is not in the show`;
  if (slides(c) && j.job !== "None" && j.job !== "Grand Master") { const x = faderCell(c); return x ? (x.control ? nameOfCell(x) : `Level of ${stackOf(x.stack)?.name ?? "no cue stack"}`) : `${NOTHING}, the page has no fader in column ${c.n + 1}`; }
  if (j.job === STACK) return stackOf(j.stack).name; if (j.job === GROUP) return `Group ${thing(j.of).name}`;
  if (j.job === "None") return NOTHING; if (numberOf(j.job) >= show.pages.length) return `${NOTHING}, the show has no ${j.job.toLowerCase()}`; if (![OPEN, FIXED].includes(j.job)) return j.job;
  const x = cellOfPad(c, j), n = padSpot(c); if (j.job === OPEN && n === undefined) return `${NOTHING}, the page is smaller`; const where = j.job === FIXED ? cellName(j.cell, j.page) : cellName(n, pageOf(c.input)); return x ? `${nameOfCell(x)}, ${where}` : `${NOTHING}, ${where} is free`;
}
/** A message of a controller comes in: it shows, and it does its work. Nothing comes from a controller that is not connected. */
export function message(c, value) {
  if (!plugged(inputOf(c.input))) return; tell("message", c, value); const j = jobOf(c), quiet = s.quiet[c.input], line = { c, value }, came = () => { set({ control: c.key, log: s.log[0]?.c.key === c.key ? [line, ...s.log.slice(1)] : [line, ...s.log].slice(0, 40) }); set("pos", c.key, value); set("arrived", c.key, true); };
  // The level is a step of Undo, so it comes before all else that changes.
  if (slides(c) && !quiet) { const v = Math.round((value / 127) * 100), x = faderCell(c); if (j.job === "Grand Master") setGrand(v); else if (x) slideCell(x, v); return came(); }
  came(); if (quiet) return;
  if (!value) return; const x = cellOfPad(c, j), n = padSpot(c);
  if (j.job === OPEN && pageOf(c.input) === s.page) { if (n !== undefined && (x || s.record || s.lift !== null)) pressCell(n); } else if (j.job === FIXED || j.job === OPEN) { if (x?.stack) pressButton(x); } else if (j.job === STACK) { if (stackOf(j.stack)) pressButton(x.press === "Fader" ? { stack: j.stack } : x); } else if (j.job === GROUP) { if (isGroup(j.of)) pickGroup(j.of); } else if (j.job.startsWith("Layout ")) goTo(j.job.slice(7)); else if (numberOf(j.job) !== undefined) turn(c, numberOf(j.job)); else BUTTON[j.job]?.(c);
}

// ---- tempo: the beat of a tap or of an input
export const SOURCES = { vdj: ["VirtualDJ", 128], audio: ["Audio input", 124] };
/** The 1 clock of the desk, in beats. A song that plays moves it: `from(dt)` then gives the beats, else undefined and the tempo moves it. */
export const clock = { beats: 0, time: 0, from: null, track: null }; let taps = [];
export const goBeat = (dt) => { clock.time += dt; clock.beats = clock.from?.(dt) ?? clock.beats + (Math.min(0.1, dt) * show.tempo.bpm) / 60; };
/** A new tempo from a tap, a song or a deck. It is live, and no step of Undo. */
export const setBeat = (part) => { frozen = null; setShow("tempo", part); };
export const setTempo = (source) => change("Tempo source", (d) => { d.tempo = { source, bpm: SOURCES[source]?.[1] ?? d.tempo.bpm }; });
export function tap() {
  if (show.tempo.source !== "Tap") return look("device", { ...showIo("input", show.tempo.source), say: "This input is the tempo source. Select Off to use Tap" });
  const now = performance.now(); if (now - (taps.at(-1) ?? 0) > 2000) taps = []; taps = [...taps, now].slice(-8); clock.beats = Math.round(clock.beats);
  if (taps.length > 2) setBeat({ bpm: Math.round((60000 * (taps.length - 1)) / (now - taps[0])) });
}

// ---- light: the hand first, then the cue stacks: those with a higher priority level first, then the newest
export const PRIORITY = ["Low", "Normal", "High"], SPEEDS = { Half: 0.5, Normal: 1, Double: 2 }, START = ["Now", "Beat", "Bar"], HELD = ["No fade", "Fade times"], SOLO = ["None", "A", "B", "C", "D"];
const rank = (x) => PRIORITY.indexOf(x.priority ?? "Normal"), rate = (x) => SPEEDS[x.speed ?? "Normal"];
/** The place of a cue in its cue stack. A cue that plays, or that he edits, is known by its id, so it is the same cue after others move. */
const cueAt = (x, id) => x.cues.findIndex((c) => c.id === id);
/** The part of the intensity that the group masters leave on a fixture or a group, from 0 to 1. */
export const groupPower = (id) => { const all = unwrap(s.masters); let part = 1; for (const g in all) if (g === id || groupsOf(id).some(([x]) => x === g)) part *= all[g] / 100; return part; };
export const running = createRoot(() => createMemo(() => Object.entries(s.play).map(([id, p]) => { const x = p && stackOf(parseInt(id)); return { ...p, key: Number(id) || id, x, cue: x ? cueAt(x, p.cue) : -1 }; }).filter((r) => r.cue >= 0 && !r.under).sort((a, b) => rank(b.x) - rank(a.x) || b.at - a.at).map((r) => ({ ...r, speed: rate(r.x), values: r.x.cues[r.cue].values }))));
/** A cue stack at level 0 gives nothing and takes nothing from the others. */
export const giving = (r) => r.x.level > 0;
// `below`: values that a function of a rule gives, under all cue stacks, for example the haze of Auto-DJ.
const [below, setBelow] = createSignal([]); export { setBelow };
export const layers = createRoot(() => createMemo(() => [{ values: s.hand, hand: true }, ...running().filter(giving).flatMap((r) => [r, ...insideLayers(stackOf, r)]), ...below()]));
/** Does Undo change the light of the stage now? The button says it before the press. */
export const undoLive = createRoot(() => createMemo(() => { steps(); running(); const x = past.at(-1), d = unwrap(show); return !!nameOfStep(past) && !draft?.name() && !!x.sure && !s.blackout && lit(d, unwrap(s.play), unwrap(s)) !== lit(x.to.show, playAfter(x), x.to); }));
/** These layers for 1 picture. A fixture whose heads have no values of their own has the same values on each head, so `seek` finds each letter 1 time for it. */
export function shared(all, list) {
  const single = new Set(all.flatMap(({ values }) => Object.keys(unwrap(values)).filter((k) => k.includes("/")).map(ownerOf))), out = [...all];
  out.kept = new Map(list.filter((f) => !f.group && headsOf(f) > 1 && !single.has(f.id) && !groupsOf(f.id).some(([g]) => single.has(g))).map((f) => [f.id, new Map()])); return out;
}
/** The value of a letter and the number of its layer: 0 is the hand. In 1 layer the head wins, then the fixture, then its smallest group. */
export function seek(f, head, l, all = layers()) {
  const own = all.kept?.get(f.id); if (!own) return seekIn(f, head, l, all); if (!own.has(l)) own.set(l, seekIn(f, head, l, all)); return own.get(l);
}
function seekIn(f, head, l, all) {
  const mine = groupsOf(f.id), last = f.group ? headsOf(f) - 1 : 0, heads = last ? (head ?? last / 2) / last : 0.5;
  for (let i = 0; i < all.length; i++) {
    const v = unwrap(all[i].values), one = (part) => part && valueIn(f, part, l); let got = one(v[`${f.id}/${head}`]) ?? (f.group ? v[f.id] && takes(f, v[f.id], l, heads) : one(v[f.id]));
    for (let k = 0; got === undefined && k < mine.length; k++) {
      // A head of a group that had no fixture yet is now its fixture at this place, or the pixel of its 1 panel.
      const [g, n, of] = mine[k], own = v[`${g}/${of === 1 && f.panel ? head ?? 0 : n}`]; got = own && takes(f, own, l); if (got !== undefined || !v[g]) continue;
      got = takes(f, v[g], l, of > 1 ? n / (of - 1) : heads); if (got && l[0] === "!") got = { ...got, i: n, of, g };
    }
    if (got !== undefined) return [got, i, all[i].x?.level ?? 100];
  }
}
/** The FX that runs on a head, as `seek`, or undefined. */
export const fxRuns = (f, head, g, all) => { const got = seek(f, head, `!${g}`, all); return got && fxOn(got[0]) ? got : undefined; };
/** The value for the light. */
export function level(f, head, l, all) {
  const got = seek(f, head, l, all); if (!got && /^s\d/.test(l)) { const s = level(f, head, "s", all), list = listOn(f, "s"), to = s !== undefined && list && find(choiceOf(rangeAt(list, s), 0.5), listOn(f, l)); return to ? valueFor(to) : undefined; }
  if (!got) return l === "P" || l === "T" ? 50 : undefined;
  return l === "d" ? (got[0] * got[2]) / 100 : got[0];
}
/** The value for the screen: it follows the hand. In Values of the cue stack it is the value of the cue that he changes. */
export function value(f, head, l) {
  watch(f, head, [l, "r", "g", "b"]); return level(f, head, l, here());
}
/** Reads these letters of the values that he changes, so the screen follows them. A wheel follows the colour. */
const watch = (f, head, letters) => { const own = holder(); for (const k of [f.id, `${f.id}/${head}`, ...groupsOf(f.id).map(([g]) => g)]) for (const l of letters) { const v = own[k]?.[l]; if (isChoice(v)) [v.is, v.name, v.place]; if (hasOwn(l) && own[k]) Object.keys(own[k]); } };
/** The values go to the cue while he has a line of the cue selected, and else to the Programmer. */
const inCue = () => s.inCue && !!stackNow() && onScreen("cues"), here = () => (inCue() ? [{ values: holder() }] : layers());
/** A value for a group replaces the values of its fixtures. In a cue it does this only on the lines that he selected, so the other lines stay. */
const replaces = (g, id) => inside(g, id) && (!inCue() || s.lineKeys.some((k) => String(ownerOf(k)) === String(id)));
/** The keys that he added to a cue together. Their lines do not join the lines of other things. */
export const keepApart = (cue, keys) => { for (const k of keys) set("apart", `${cue}/${k}`, keys.join()); };
/** What the picture shows in place of the stage: the cue that he changes. */
export const preview = () => (inCue() ? [{ values: holder() }] : null);
/** "cue 2" while the controls change a cue, else "". The controls show it, so he knows where a value goes. */
export const cueName = () => (inCue() ? `cue ${cuesNow()[0] + 1}` : "");

// ---- programmer
/** The cues that he changes: the selected ones, else the one that plays, else the first. */
export const cuesNow = () => (s.cueSel.length ? s.cueSel : [plays(stackNow()?.id)?.cue ?? 0]);
/** The values that a control changes: the hand, or the cue. */
export const holder = () => (inCue() ? stackNow()?.cues[cuesNow()[0]]?.values ?? {} : s.hand);
/** The 1 selected thing whose heads or pixels he can select, also of a group with no fixture yet. */
export const boardOn = () => { const [f, more] = whom(); return f && !more && (!f.group || f.stand) && headsOf(f) > 1 ? f : null; };
export const targets = () => (s.px.length && boardOn() ? s.px.map((h) => [boardOn(), h]) : whom().map((f) => [f, null]));
export const inHand = (f, head, l) => (holder()[`${f.id}/${head}`]?.[l] ?? holder()[f.id]?.[l] ?? (f.group && l[0] === "C" ? holder()[f.id]?.r : undefined)) !== undefined;
/** The fixtures behind a thing: of a group its fixtures, or itself while it stands for them. */
const behind = (f) => (f.group && f.ids.length ? f.ids.map(fixture) : [f]);
/** Gives values to the selection. `make(thing, i, n)` gives { letter: percent }. A colour also takes the dimmer, so each button gives its own light. `more`: values for single fixtures on top. */
export function give(what, make, more = {}) {
  const list = targets(), from = {}, own = holder(), fit = (v) => (typeof v === "number" ? Math.max(0, Math.min(100, Math.round(v * 10) / 10)) : v);
  list.forEach(([f, head], i) => {
    const has = lettersOf(f), part = {}; for (const [l, v] of Object.entries(make(f, i, list.length) ?? {})) if (!isLetter(l)) part[l] = v; else if (has.includes(l)) part[l] = Array.isArray(v) ? v.map(fit) : fit(v);
    const real = Object.keys(part).filter((l) => l[0] !== "@"); if (!real.length) return;
    const key = head === null ? f.id : `${f.id}/${head}`; from[key] = { ...from[key], ...part };
    if (has.includes("d") && real.some((l) => groupOf(l) === "Colour")) (from[f.id] ??= {}).d ??= copy(own[f.id]?.d ?? ((value(f, null, "d") || 100)));
  });
  if (!Object.keys(from).length) return set("say", list.length ? "The selected fixtures do not have this attribute" : "Select a group or a fixture first");
  alter(what, (values) => merge(merge(values, from, replaces), more, replaces)); const ids = Object.keys(from).map(ownerOf); set("lately", (l) => [...ids, ...l.filter((id) => !ids.includes(id))].slice(0, 200));
}
/** Changes the values that he works on: the hand, or the selected cues. */
function alter(what, run) {
  if (!inCue()) return handle(what, run); const x = stackNow(), cues = [...cuesNow()]; if (!x) return;
  const added = [];
  change(`${what} in ${x.name}`, (d) => { const y = d.stacks.find((z) => z.id === x.id); for (const n of cues) { const c = y.cues[n], had = Object.keys(c.values); run(c.values); added.push([c.id, Object.keys(c.values).filter((k) => !had.includes(k))]); } });
  for (const [cue, keys] of added) keepApart(cue, keys);
}
/** Can this fixture or group take a value of this attribute? */
export const canGive = (f, kind) => (kind === "Colour" ? paints(f) : has(f).some((l) => groupOf(l) === kind));
export const giveColour = (rgb, mark) => give("Colour", (f) => (canGive(f, "Colour") ? { ...valuesFor(f, rgb), ...(mark ? { "@Colour": mark } : {}) } : null));
export const usePalette = (p) => {
  if (p.rgb) { giveColour(p.rgb, p.id); const not = targets().flatMap(([f]) => behind(f)).filter((f) => !f.group && hasColour(f) && !showsColour(f, p.rgb)); if (not.length) set("say", `${nameOf(not)}: ${lacks(not[0], { r: p.rgb[0] * 100, g: p.rgb[1] * 100, b: p.rgb[2] * 100 }, () => p.name).join(", ") || `no ${p.name}`}`); return; } const mark = { [`@${p.kind}`]: p.id }, of = (f) => { const v = fitted(f, p.each[f.id] ?? p.v); return Object.keys(v).length ? { ...v, ...mark } : null; }, lost = [...new Set(targets().filter(([f]) => canGive(f, p.kind)).flatMap(([f]) => lacks(f, p.each[f.id] ?? p.v, String)))];
  give(p.kind, of, Object.fromEntries(s.grp.flatMap((g) => thing(g).ids).filter((id) => p.each[id]).map((id) => [id, of(fixture(id))]))); if (lost.length) set("say", `${nameOf(targets().map(([f]) => f))}: ${lost.join(", ")}`);
};
/** The controls of the selection: each wheel, prism and program channel, for fixtures of 1 or more types. */
export const controls = createRoot(() => createMemo(() => joined(whom())));
export const controlOf = (l) => controls().find((c) => c.key === l);
/** Gives a choice to the selection: each fixture gets it on its own channel. `place`: from 0 (slow) to 1 (fast) for an amount. */
export const giveChoice = (c, range, place) => { set("last", c.key); give(c.name, (f) => { const l = c.keyOf(f); return l && find(choiceOf(range), listOn(f, l)) ? { [l]: choiceOf(range, place) } : null; }); };
/** A plain value for a control: a percent. */
export const slide = (l, v, what) => { const c = controlOf(l); set("last", l); give(c?.name ?? what, (f, i, n) => ({ [c ? c.keyOf(f) ?? "none" : l]: typeof v === "function" ? v(f, i, n) : v })); };
/** "50" for all, "0 to 100" or "0 > 100" as a spread over the selection. A group keeps the spread, also for the fixtures that come later. A choice takes its name or its number. */
export function type(text) {
  const c = controlOf(s.last); if (c && c.how !== "slider") { const all = choicesOf(c, true), r = typed(all, text); return r ? giveChoice(c, r) : set("say", `${c.name}: type a name or a number, for example ${all.find((x) => /\d/.test(x.name))?.name ?? all[0]?.name}`); }
  const n = text.match(/-?\d+(?:\.\d+)?/g)?.map(Number); if (!n?.length) return set("say", "Type a number or a range, for example 0 to 100");
  slide(s.last, (f, i, all) => (n.length > 1 && f.group ? n.slice(0, 2) : n.length > 1 && all > 1 ? n[0] + ((n[1] - n[0]) * i) / (all - 1) : n[0]), LETTERS[s.last[0]][0]);
}
/** The FX of the selection now: [the FX, its layer]. Layer 0 is what he changes, and the others are the buttons that play. */
export const fxOf = (g) => { for (const [f, h] of targets()) for (const b of behind(f)) { watch(b, h, [`!${g}`]); const got = seek(b, h ?? 0, `!${g}`, here()); if (got) return got; } return []; };
/** Puts an FX on the selection, changes it, or with `null` stops it. When a button below still gives this FX, the value No FX stops it, and Record keeps that. */
export function giveFx(g, part) {
  if (!part) { const [old] = fxOf(g); alter("FX off", (hand) => { for (const [f, h] of targets()) for (const k of [f.id, `${f.id}/${h}`]) if (hand[k]) { delete hand[k][`!${g}`]; if (!Object.keys(hand[k]).length) delete hand[k]; } }); if (fxOn(old) && fxOn(fxOf(g)[0])) giveFx(g, { shape: NO_FX }); return; }
  give(part.shape === NO_FX ? "FX off" : "FX", (f, i, of) => {
    if (!canFx(f, g)) return null; const old = fxOf(g)[0], other = part.shape && (part.shape === "Strobe") !== (old?.shape === "Strobe"), fx = { ...fxStart(g, part.shape ?? old?.shape), ...(other ? {} : old), ...part, i: f.group ? 0 : i, of: f.group ? 1 : of, one: s.px.length > 0 };
    // On a dark lamp the FX also opens the light. A colour or a colour FX that is there stays.
    const now = here(), dark = fxOn(fx) && g !== "Position" && behind(f).every((b) => !fxRuns(b, 0, "Colour", now) && Math.max(...colourOf(b, (l) => level(b, 0, l, now))) < 0.02), white = dark && g === "Intensity" && mixes(f);
    return { [`!${g}`]: fx, ...(dark && lettersOf(f).includes("d") ? { d: 100 } : {}), ...(white ? valuesFor(f, [1, 1, 1]) : {}) };
  });
}

// ---- an FX with layers: the same on 1 fixture, on several, and on a group
/** For whom an FX is: a group, so it also works for the fixtures that come later, or the single things that he selected: { group } or { on: [ids, or "id/head"] }. */
export function fxWhom() {
  const list = targets(); if (!list.length) return { group: thing("all") }; const [[f, h]] = list; if (list.length === 1 && h === null && f.group) return { group: f };
  return { on: [...new Set(list.flatMap(([x, head]) => (head !== null ? [`${x.id}/${head}`] : x.group && x.ids.length ? x.ids : [x.id])))] };
}
const shapeOfRig = createRoot(() => createMemo(() => { const text = JSON.stringify([show.fixtures.map((f) => [f.id, f.type, f.mode, f.panel?.cols, f.panel?.rows]), show.groups.map((g) => [g.id, g.ids, g.stand, g.name, g.grid])]); return { text, boards: new Map() }; }));
/** The lights of an FX as rows and columns, see `arrange`. `v`: { on, grid }, else the group `id`. */
export function boardFor(v, id) {
  const { boards } = shapeOfRig(), key = v?.on ? `${v.on.join()} ${v.grid ? JSON.stringify(v.grid) : ""}` : `${id}`; if (boards.has(key)) return boards.get(key);
  const g = !v?.on && thing(id), light = (x) => { const [n, h] = `${x}`.split("/"), f = thing(ownerOf(n)); if (!f || (kindOf(f) === "Haze" && !v?.on)) return null; if (h !== undefined) return { id: `${x}`, columns: 1, rows: 1 }; const [columns, rows] = boardOf(f); return { id: f.id, columns, rows, panel: !!f.panel || !!f.wall }; };
  const own = v?.on ?? (!g?.group || (!g.ids.length && g.id !== "all") ? [id] : g.id === "all" ? bodies().filter((x) => x.id !== "all" || !show.fixtures.length).map((x) => x.id) : g.ids), got = arrange(own.map(light).filter(Boolean), v?.on ? v.grid : g?.grid); boards.set(key, got); return got;
}
/** Has the selection something that this FX can drive? */
export const drivesOf = () => { const list = targets().length ? targets().flatMap(([f]) => behind(f)) : behind(thing("all")); return Object.keys(DRIVES).filter((d) => list.some((f) => canDrive(f, d))); };
/** The values of an FX for whom he selected, or for the group `g`. With no dimmer in its drives, it opens the light. */
export function valuesOfFx(fx, whom = fxWhom()) {
  const { on, group } = whom, { on: his, grid, ...def } = copy(unwrap(fx)), own = grid && (group ? group.id === "all" : his?.join() === on.join()) ? { on: his, grid } : {}, lights = def.drives.some((d) => d === "Colour" || "waul".includes(DRIVES[d] || "-")) && !def.drives.includes("Dimmer"), part = (f, more) => { const lit = lights && lettersOf(f).includes("d"); return { "!Script": { ...def, ...own, ...more, ...(lit ? { lit } : {}) }, ...(lit ? { d: 100 } : {}) }; };
  if (group) return { [group.id]: part(group) }; return Object.fromEntries(on.map((id, i) => [id, thing(ownerOf(`${id}`)), i]).filter(([, f]) => f && canFx(f, "Script")).map(([id, f, i]) => [id, part(f, { on, i, of: on.length })]));
}
/** Puts an FX with layers on the selection, or with `null` stops it. */
export function giveScript(fx, what = "FX") {
  if (!fx) { const on = fxOf("Script")[0]; alter("FX off", (hand) => { for (const k of Object.keys(hand)) if (hand[k]["!Script"] && targets().some(([f]) => f.id === ownerOf(k) || f.ids?.includes(ownerOf(k)))) { if (hand[k]["!Script"].lit) delete hand[k].d; delete hand[k]["!Script"]; if (!Object.keys(hand[k]).length) delete hand[k]; } }); if (fxOn(on) && fxOn(fxOf("Script")[0])) alter("FX off", (hand) => merge(hand, Object.fromEntries(targets().map(([f]) => [f.id, { "!Script": { shape: NO_FX } }])), inside)); return; }
  const values = valuesOfFx(fx); if (!Object.keys(values).length) return set("say", "The selected fixtures have nothing that this FX can drive"); alter(what, (hand) => merge(hand, values, replaces));
}
/** Is an FX with layers in the Programmer for this selection? */
export const fxLive = () => { const { on, group } = fxWhom(); return (group ? [group.id] : on).some((k) => fxOn(s.hand[k]?.["!Script"])); };
/** Changes the FX that he builds. While it is on the stage, the Programmer gets the same change. */
export function changeFx(what, run) { together(what, () => { const live = fxLive(); remember(what); set("fx", produce(run)); if (live) giveScript(s.fx, what); }); }
export const layerNow = () => s.fx.layers.find((x) => x.id === s.fxLayer) ?? s.fx.layers.at(-1);
export const changeLayer = (what, part, id = layerNow()?.id) => id && changeFx(what, (fx) => Object.assign(fx.layers.find((x) => x.id === id), part));
/** A script or a shape for the selected layer, or with `add` as a new layer on top, or at the place `at`. */
export function pickPattern(id, add = s.fxAdd, at) {
  const old = layerNow(); if (!add && old) { changeFx("Change the script", (fx) => { const x = fx.layers.find((y) => y.id === old.id), was = nameLayer(x); x.script = id; x.settings = {}; if (fx.shape === was && !fx.of) fx.shape = nameLayer(x); }); return; }
  const x = newLayer(id, old ? { layer: "Add" } : {}); changeFx("Add a layer", (fx) => { fx.layers.splice(at ?? fx.layers.length, 0, x); if (fx.layers.length === 1) fx.shape = nameLayer(x); }); set({ fxLayer: x.id, fxAdd: false });
}
const nameLayer = (x) => newFx(x.script).shape;
export const setLive = (on) => together(on ? "FX on the stage" : "FX off", () => { remember(""); if (on) giveScript(s.fx); else giveScript(null); });
/** The FX of the show, by its number. */
export const storedFx = (id) => show.fx.find((x) => x.id === id);
const plainFx = ({ shape, layers, drives, way }) => copy({ shape, layers: unwrap(layers), drives, way });
/** Each place of the show with this stored FX gets its new values. */
const refresh = (d, id, def) => { for (const x of d.stacks) for (const c of x.cues) for (const part of Object.values(c.values)) if (part["!Script"]?.of === id) Object.assign(part["!Script"], copy(def)); };
export function storeFx(old) {
  const name = old ? old.name : spare(s.fx.shape, show.fx), id = old?.id ?? `f${show.next}`; change(old ? `Replace ${name}` : `Store ${name}`, (d) => { const def = { ...plainFx(s.fx), shape: name, of: id }; if (!old) { d.next++; d.fx.push({ id, name, def }); } else { d.fx.find((x) => x.id === id).def = def; refresh(d, id, def); } });
  const live = fxLive(); set("fx", (x) => ({ ...x, shape: name, of: id })); if (live) giveScript(s.fx); set({ naming: old ? null : `fx ${id}`, say: old ? `${name} has new values, also in each cue that uses it` : `${name} is stored. It is in the Library now` });
}
export const openFx = (def, of) => { together("Open an FX", () => { const live = fxLive(); remember(""); const next = copy(unwrap(def)); set("fx", reconcile({ ...next, layers: next.layers.map((x) => ({ ...newLayer(x.script), ...x })), of }, { key: null })); set({ fxLayer: next.layers.at(-1)?.id ?? null, fxAdd: false }); if (live) giveScript(s.fx); }); };
export const renameFx = (id, name) => { change("Rename an FX", (d) => { const x = d.fx.find((y) => y.id === id); x.name = x.def.shape = name; refresh(d, id, { shape: name }); }); if (s.fx.of === id) set("fx", "shape", name); set("hand", produce((hand) => { for (const part of Object.values(hand)) if (part["!Script"]?.of === id) part["!Script"].shape = name; })); };
/** The cues keep the FX that they have. */
export const removeFx = (id) => { change(`Remove ${storedFx(id).name}`, (d) => { d.fx = d.fx.filter((x) => x.id !== id); }); if (s.fx.of === id) set("fx", "of", undefined); };
export const fxUse = (id) => show.stacks.flatMap((x) => x.cues).filter((c) => Object.values(c.values).some((p) => p["!Script"]?.of === id)).length;
export const favour = (id) => set("favourites", (l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
/** The rows and columns of the lights that he selected. */
export const fxBoard = () => { const v = Object.values(valuesOfFx(s.fx))[0]?.["!Script"], { on, group } = fxWhom(); return boardFor(v?.on ? v : on ? { on } : null, group?.id); };
/** The rows and columns that he gives to the lights: kept in the group, or in the FX for lights that are in no group. `make(grid)` changes { columns, rows, cells }. */
export function arrangeFx(what, make) {
  const { on, group } = fxWhom(), b = fxBoard(), grid = { columns: b.columns, rows: b.rows, cells: Object.fromEntries([...b.at].flatMap(([id, list]) => [...list].map((cell, h) => [`${id}/${h}`, cell]))) }, next = make(grid);
  if (group && group.id !== "all" && group.ids.length) change(what, (d) => { const g = d.groups.find((x) => x.id === group.id); if (next) g.grid = next; else delete g.grid; }); else changeFx(what, (fx) => { fx.grid = next ?? undefined; fx.on = next ? on ?? bodies().map((x) => x.id) : undefined; });
}
export const release = (ids) => { handle("Release", (hand) => { for (const k of Object.keys(hand)) if (!ids || ids.includes(ownerOf(k))) delete hand[k]; }); if (!Object.keys(s.hand).length) set("edit", null); };
/** The groups and the fixtures that have values here. */
export const holdersOf = (values) => [...new Set(Object.keys(values).filter((k) => Object.keys(values[k] ?? {}).length).map(ownerOf))].map(thing).filter(Boolean);
export const holding = createRoot(() => createMemo(() => holdersOf(s.hand)));
/** The names of the choices in these values that change the light: Gobo 3, Prism. */
const picksIn = (parts, g) => [...new Set(parts.flatMap((p) => Object.entries(p).filter(([l, v]) => isLetter(l) && groupOf(l) === g && isChoice(v) && !/^(open|closed|(wheel |prism )?turn)/.test(v.is)).map(([, v]) => v.name)))];
/** What values do, in 1 to 3 words: the palettes and the FX by their names, and with `short` nothing about other values. */
export function wordsOf(values, short) {
  const parts = Object.values(values), has = (g) => parts.some((p) => Object.keys(p).some((l) => isLetter(l) && groupOf(l) === g)), names = (g) => [...new Set(parts.map((p) => p[`@${g}`]).filter(Boolean))].map((id) => show.palettes.find((p) => p.id === id)?.name).filter(Boolean);
  const out = [], look = stripes(values, thing);
  if (has("Colour") && (names("Colour").length || !parts.some((p) => p["!Colour"]))) out.push(names("Colour").length > 2 ? "Colours" : names("Colour").join(" ") || (look.length > 1 ? "Picture" : look.length ? colourName(look[0]) : "Dark"));
  const fx = parts.flatMap((p) => Object.entries(p).filter(([l]) => l[0] === "!")), off = [...new Set(fx.filter(([, v]) => !fxOn(v)).map(([l]) => `${l === "!Script" ? NO_FX : `No ${l.slice(1).toLowerCase()} FX`}`))];
  out.push(...new Set(fx.filter(([, v]) => fxOn(v)).map(([, v]) => v.shape)), ...(off.length > 1 ? [NO_FX] : off));
  for (const g of ["Position", "Beam", "Other"]) if (has(g)) out.push(...(names(g).length ? names(g).slice(0, 1) : short ? [] : picksIn(parts, g).slice(0, 2)), ...(short || names(g).length || picksIn(parts, g).length ? [] : [g]));
  return out.length ? out.slice(0, 3).join(" ") : parts.some((p) => p.s > 0 || p.s?.is?.startsWith("strobe")) ? "Strobe" : "Dimmer";
}
const handName = () => {
  const all = holding(), list = all.filter((f) => f.group || !all.some((g) => g.group && g.ids.includes(f.id))); if (!list.length) return ""; const g = list.length === 1 && list[0].group ? list[0] : groups().find((x) => x.ids.length === list.length && list.every((f) => x.ids.includes(f.id))), one = new Set(list.map(baseOf)).size === 1;
  const words = wordsOf(s.hand), who = g?.id === "all" ? "" : g?.name ?? (one ? nameOf(list) : ""); return (who.startsWith(words) ? [who] : [words, who]).filter(Boolean).join(" ");
};
/** The name that Record offers: a new one on the page. */
export const nameOfHand = () => { const name = handName(); let n = 1, full = name; while (show.stacks.some((x) => x.name === full)) full = `${name} ${++n}`; return full; };
const dark = (values) => !Object.keys(values).some((k) => { const [id, h] = k.split("/"), f = thing(ownerOf(id)); return f && Math.max(...colourOf(f, (l) => valueIn(f, values[k], l) ?? valueIn(f, values[id] ?? {}, l), (fxOn(values[k]["!Colour"]) || values[k]["!Script"]?.drives?.length) && [1, 1, 1])) > 0.02; });
/** The cue that Replace changes: the one that plays, or the last one. */
export const goalCue = (x) => running().find((r) => r.x.id === x.id)?.cue ?? x.cues.length - 1;
/** Record. An empty cell gets a new cue stack. On a used cell, "add" adds a cue that starts as the cue before it, so the light stays as it is, and "replace" makes 1 cue new. */
export function recordTo(cell) {
  if (cell === undefined) return set("say", "The page is full"); const c = show.pages[s.page].cells[cell]; if (c?.control && !c.stack) return set("say", "This control has no cues. Press a cue stack or a free cell");
  const how = s.record, values = copy(unwrap(s.hand)), name = s.name?.trim() || nameOfHand(), cue = name === nameOfHand() ? handName() : name, old = cell === null ? stackNow() : stackOf(c?.stack); let id = old?.id, at = 0;
  batch(() => {
    change(old ? `${how === "replace" ? "Replace a cue" : "Add a cue"} ${how === "replace" ? "in" : "to"} ${old.name}` : `Record ${name}`, (d) => {
      if (!old) { id = d.next++; d.stacks.push({ id, name, level: 100, unit: "Seconds", cues: [{ id: d.next++, name: cue, fade: 0, time: 0, values }] }); d.pages[s.page].cells[cell] = { ...d.pages[s.page].cells[cell], stack: id }; return; }
      const x = d.stacks.find((y) => y.id === id); at = goalCue(old);
      if (how === "replace") { Object.assign(x.cues[at], { name: cue, values }); if (x.cues.length === 1) x.name = name; }
      else { x.cues.push({ id: d.next++, name: cue, fade: 1, time: 0, values: merge(copy(x.cues[at].values), values, inside) }); at = x.cues.length - 1; }
    });
    fillHand({}); set({ record: null, name: null, cell, cueSel: [], edit: null }); go(id, at, { fade: 0 });
    set("say", dark(stackOf(id).cues[at].values) ? `${cue} is dark when it runs alone` : old ? `Recorded cue ${at + 1} of ${stackOf(id).name}` : `Recorded ${name} on ${show.pages[s.page].name}`);
  });
}
/** The cue that he edits in the Programmer: { x, cue }, or null. */
export const editing = () => { const x = s.edit && stackOf(s.edit.stack), cue = x ? cueAt(x, s.edit.cue) : -1; return cue < 0 ? null : { x, cue }; };
/** Where Update puts the hand: the cue that he edits, else for each value the newest cue that has it. What no cue has stays in the hand. */
export const updateGoal = createRoot(() => createMemo(() => {
  if (editing()) return { list: [{ id: s.edit.stack, cue: editing().cue, values: s.hand }], rest: {} };
  const by = new Map(), rest = {};
  for (const [k, own] of Object.entries(s.hand)) { const [id] = k.split("/"), marks = Object.entries(own).filter(([l]) => l[0] === "@");
    for (const [l, v] of Object.entries(own)) { if (l[0] === "@") continue; const f = thing(ownerOf(k)), r = running().find((y) => (y.values[k] ?? y.values[id])?.[l] !== undefined || groupsOf(f?.id).some(([g]) => y.values[g] && takes(f, y.values[g], l) !== undefined)), to = r ? (by.get(r.x.id) ?? by.set(r.x.id, { id: r.x.id, cue: r.cue, values: {} }).get(r.x.id)).values : rest; Object.assign((to[k] ??= {}), { [l]: v }, Object.fromEntries(marks.filter(([m]) => m.slice(1) === groupOf(l)))); } }
  return { list: [...by.values()], rest };
}));
export const updateName = () => { const { list } = updateGoal(); return list.length === 1 ? `${stackOf(list[0].id).name}, cue ${list[0].cue + 1}` : list.length ? `${list.length} cues` : ""; };
export function update() {
  const name = updateName(), { list, rest } = copy(updateGoal()), whole = !!editing(); if (!list.length) return;
  batch(() => {
    change(`Update ${name}`, (d) => { for (const g of list) { const c = d.stacks.find((x) => x.id === g.id).cues[g.cue]; if (whole) c.values = g.values; else merge(c.values, g.values, inside); } });
    fillHand(rest); set({ edit: null, say: Object.keys(rest).length ? `Updated ${name}. ${wordsOf(rest)} is not in an active cue` : `Updated ${name}` });
  });
}
/** Selects groups and fixtures that are in a list together. */
export const takeAll = (list) => { const grp = list.filter((f) => f.group); select([...new Set([...grp.flatMap((g) => g.ids), ...list.filter((f) => !f.group).map((f) => f.id)])], null, grp.map((g) => g.id)); };
/** Takes a cue in the hand. Its cue stack holds, and Update puts the hand back in this cue. */
export function editCue() {
  const x = stackNow(), cue = s.cueSel[0] ?? running().find((r) => r.x.id === x.id)?.cue ?? 0;
  batch(() => { remember(`Edit ${x.name}, cue ${cue + 1}`); const values = copy(unwrap(x.cues[cue].values)); takeAll(holdersOf(values)); fillHand(values); set({ edit: { stack: x.id, cue: x.cues[cue].id } }); look("channels"); });
}
const cuesWith = (id) => show.stacks.flatMap((x) => x.cues).filter((c) => Object.values(c.values).some((p) => Object.entries(p).some(([l, v]) => l[0] === "@" && v === id))).length;
export const paletteUse = (p) => { const n = cuesWith(p.id); return n ? `in ${n} ${n > 1 ? "cues" : "cue"}` : "not used"; };
const freePalette = (base) => { let n = 1, name = base; while (show.palettes.some((p) => p.name === name)) name = `${base} ${++n}`; return name; };
/** Store in a new palette, or in `old`: then each cue that has it follows. `at`: the point in the room that the heads of this position look at. */
export function storePalette(kind, old, at) {
  const [f, h] = targets().find(([x]) => canGive(x, kind)) ?? []; if (!f) return;
  let part; if (kind === "Colour") { const c = colourOf(f, (l) => (l === "d" ? 100 : value(f, h ?? 0, l))), top = Math.max(...c, 0.01); part = { rgb: c.map((x) => Math.min(1, x / top)) }; }
  // A position is not the same for each fixture, so the palette keeps the values of each one. A fixture that it does not know takes those of the first. What the group gives is not kept a second time.
  else { const of = ([x, y]) => Object.fromEntries(lettersOf(x).filter((l) => groupOf(l) === kind && value(x, y, l) !== undefined).map((l) => [l, Array.isArray(s.hand[x.id]?.[l]) ? copy(s.hand[x.id][l]) : kept(x, l, value(x, y, l))])); const v = of([f, h]), n = f.group ? f.ids.length - 1 : 0, own = (x) => { const mine = of([x, h]); return f.group && f.ids.includes(x.id) && Object.entries(mine).every(([l, y]) => JSON.stringify(kept(x, l, takes(x, v, l, n ? f.ids.indexOf(x.id) / n : 0.5))) === JSON.stringify(y)) ? [] : [[x.id, mine]]; }; part = { v, each: Object.fromEntries(selected().flatMap(own)), look: at ?? null }; }
  const n = show.palettes.filter((p) => p.kind === kind).length + 1, own = kind === "Colour" ? colourName(part.rgb) : picksIn([part.v], kind).slice(0, 2).join(" "), name = old?.name ?? freePalette(own || `${kind} ${n}`), id = old?.id ?? `p${show.next}`;
  change(old ? `Replace ${name}` : `Store ${name}`, (d) => {
    if (!old) { d.next++; d.palettes.push({ id, kind, name, ...part }); return; }
    Object.assign(d.palettes.find((p) => p.id === id), part);
    for (const x of d.stacks) for (const c of x.cues) repaint(c.values, { id, kind, ...part }, thing);
  });
  // The hand has the palette now, so its cues follow it too.
  set("hand", produce((hand) => { for (const [x, y] of targets()) for (const k of [x.id, `${x.id}/${y}`]) if (hand[k] && Object.keys(hand[k]).some((l) => isLetter(l) && groupOf(l) === kind)) hand[k][`@${kind}`] = id; }));
  set({ store: null, naming: old || own ? null : id, reveal: [`[data-pal="${id}"]`], say: old ? `${name} has new values. It is ${paletteUse(old)}` : `${name} is stored` });
}
/** The cues keep the values that they have from it. */
export const removePalette = (p) => { const { id, name } = p; change(`Remove ${name}`, (d) => { d.palettes = d.palettes.filter((x) => x.id !== id); }); };
export const renamePalette = (id, name) => change("Rename a palette", (d) => { d.palettes.find((p) => p.id === id).name = name; });
/** A new group, or the selected fixtures go in `old`. A group with no fixture is an idea: it keeps values, and gives them to the fixtures that come. */
export function storeGroup(old) {
  const ids = [...s.sel]; let id = old; const fits = () => { const bad = worst(ids.map(fixture)); if (bad) set("say", bad); };
  change(old ? `Add ${nameOf(selected())} to ${thing(old).name}` : "New group", (d) => { if (old) { const g = d.groups.find((x) => x.id === old); g.ids = [...new Set([...g.ids, ...ids])]; delete g.made; } else { id = `g${d.next++}`; d.groups.push({ id, name: `Group ${d.groups.length + 1}`, ids }); } });
  pickGroup(id); if (!old) set("naming", id); fits();
}
/** What a group with no fixture stands for: the picture and the channels follow. */
export const setStand = (id, part) => change("Change the planned fixtures", (d) => { const g = d.groups.find((x) => x.id === id), was = standOf(g), now = { ...was, ...part }; g.stand = now;
  // The picture on the pixels takes the new size.
  if (now.kind === "Pixel panel") for (const x of d.stacks) for (const c of x.cues) rescale(c.values, id, [was.cols, was.rows], [now.cols, now.rows]); });
/** Puts the selected fixtures in a group or takes them out. */
export const toggleGroup = (id) => { const ids = [...s.sel], out = ids.every((x) => thing(id).ids.includes(x)); change(`${out ? "Remove" : "Add"} ${nameOf(selected())} ${out ? "from" : "to"} ${thing(id).name}`, (d) => { const g = d.groups.find((x) => x.id === id); g.ids = out ? g.ids.filter((x) => !ids.includes(x)) : [...new Set([...g.ids, ...ids])]; delete g.made; }); set("say", thing(id).ids.length ? worst(selected()) : `${thing(id).name} has no fixtures now. Press × to remove the group`); };
/** Removes a group. Its light in the cues stays on its fixtures. */
export function removeGroup(id) {
  const g = thing(id), lamps = g.ids.map(fixture), to = (values) => ungroup(values, id, lamps);
  change(`Remove ${g.name}`, (d) => { d.groups = d.groups.filter((x) => x.id !== id); for (const x of d.stacks) for (const c of x.cues) to(c.values); }); set(produce((d) => { to(d.hand); })); select([...g.ids]);
}
export const askGroup = (id) => { const n = inButtons([id]); return n && !thing(id).ids.length ? `This removes its values from ${n} ${n > 1 ? "cue stacks" : "cue stack"}. Press again` : ""; };
export const renameGroup = (id, name) => change("Rename a group", (d) => { const g = d.groups.find((x) => x.id === id); g.name = name; delete g.made; });

// ---- playing
let fade = 0, until = 0; export const easing = () => (performance.now() < until ? fade : 0);
const setEase = (seconds) => { fade = seconds; until = performance.now() + seconds * 1000; };
export const seconds = (x, t) => (x.unit === "Beats" ? (t * 60) / show.tempo.bpm : t) / rate(x);
/** What a press on a button does. With no choice of his: Go for a cue stack that waits for Go, else Hybrid. */
export const PRESS = ["Hybrid", "Toggle", "Flash", "Go", "Fader"];
export const pressOf = (c) => c.press ?? (stackOf(c.stack)?.cues.length > 1 && (c.advance === "Go" || (c.advance !== "Automatic" && stackOf(c.stack).cues.some((q) => !q.time && !(q.after && q.plays?.length)))) ? "Go" : "Hybrid");
/** How long a cue stack takes to go away. */
export const fadeOut = (x) => x.fadeOut ?? 0.4;
const solid = (r) => { const c = cellOf(r.x.id); return !r.held && giving(r) && c && pressOf(c) !== "Fader"; };
/** How much newer buttons cover each cue stack that plays: "", "part" or "all". */
export const cover = createRoot(() => createMemo(() => new Map(running().map((r, i, all) => [r.key, covered(unwrap(r.values), all.slice(0, i).filter((q) => !q.held && giving(q)).map((q) => unwrap(q.values)), [...show.fixtures, ...tree().stands], groupsOf)]))));
/** A button with no light left on the stage waits under the newest one that covers it, `under`: it is off, and it comes back when that one stops. So the stage is not dark after the end of a drop. A held button and a fader cover the others only while they are up. */
function clear() {
  running().forEach((r, i, all) => { if (solid(r) && covered(unwrap(r.values), all.slice(0, i).filter((q) => solid(q) && q.at > r.at && q.x.id !== r.x.id).map((q) => unwrap(q.values)), bodies(), groupsOf) === "all") set("play", r.key, "under", all.find((q) => solid(q) && q.at > r.at && q.x.id !== r.x.id).key); });
}
/** The cue stacks that come back when this one stops. */
export const waitUnder = (id) => Object.entries(s.play).filter(([, p]) => p?.under === id).map(([k]) => stackOf(parseInt(k)) && { ...stackOf(parseInt(k)), key: Number(k) || k }).filter(Boolean);
/** What waited under a cue stack that stops now: it plays again, or it waits under another one that covers it. */
function comeBack(id, above) { const list = waitUnder(id); for (const x of list) set("play", x.key, (p) => ({ ...p, under: above, since: performance.now(), wait: undefined })); if (list.length) clear(); }
export function go(id, cue, { fade: f, held = false, place } = {}) { const x = stackOf(parseInt(id)); if (!x) return; if (x.solo) for (const y of show.stacks) if (y.id !== x.id && y.solo === x.solo && s.play[y.id]) { const above = s.play[y.id].under; set("play", y.id, undefined); comeBack(y.id, above); } const at = ((cue % x.cues.length) + x.cues.length) % x.cues.length; note(x.cues.length > 1 ? `Go ${x.name}, cue ${at + 1}` : `Start ${x.name}`); setEase(f ?? seconds(x, x.cues[at].fade)); batch(() => { set("play", id, { cue: x.cues[at].id, at: order++, since: performance.now(), wait: undefined, under: undefined, held, ...keptPlace(place ?? arrive(stackOf, x, at, Math.random, performance.now())) }); set("waiting", id, undefined); }); if (!held) clear(); }
/** The cue stacks that wait for their beat or their bar start here. */
export function onBeat() { for (const [id, w] of Object.entries(s.waiting)) if (w && clock.beats >= w.beat) go(Number(id) || id, w.cue, w); }
/** When the time to the next cue starts: with the cue, or with a new time that he gives while it plays. */
export const waits = (r) => r.wait ?? r.since;
/** The playback of 1 button, or of a cue stack on no button. */
export const playing = (key) => running().find((r) => r.key === key);
/** The key of the playback that the widget Cue stack shows: that of the selected button, else of the selected cue stack. */
export const keyNow = () => (chosen()?.stack ? keyOf(show.pages, chosen()) : stackNow()?.id);
/** A press on Go: the next cue as the Order of the button says, or the next cue of a cue stack inside the cue. */
export function goNext(key) {
  const r = playing(key); if (!r) return go(key, 0);
  const at = placeOf(r), got = goPlace(stackOf, r.x, howOf(show.pages, key), at, Math.random, performance.now()); if (got === "Stop") return stop(key); if (got === "Stay") return;
  if (got.since !== at.since) return go(key, got.cue, { place: got });
  note(`Go ${r.x.name}, cue ${r.cue + 1}`); set("play", key, "inner", got.inner);
}
/** Time passes: the cue stack goes on by itself, and keeps its place under the newer buttons. */
export function goOn(r, now) {
  const at = placeOf(r), got = duePlace(stackOf, r.x, howOf(show.pages, r.key), at, seconds, Math.random, now); if (!got) return; if (got === "Stop") return stop(r.key); if (got === "Stay") return set("play", r.key, "stay", true);
  if (got.since === at.since) return set("play", r.key, "inner", got.inner);
  setEase(seconds(r.x, r.x.cues[got.cue].fade)); set("play", r.key, (p) => ({ ...p, ...keptPlace(got), cue: r.x.cues[got.cue].id, since: now, wait: undefined }));
}
export const stop = (id) => { const x = stackOf(parseInt(id)); if (x && s.play[id]) note(`Stop ${x.name}`); order++; setEase(x ? seconds(x, fadeOut(x)) : 0.4); batch(() => { const above = s.play[id]?.under; set("play", id, undefined); set("waiting", id, undefined); comeBack(id, above); }); };
export const stopAll = () => { note("Stop all"); tell("rest"); endTests(); order++; setEase(0.4); set("play", reconcile({})); set("waiting", reconcile({})); };
export const plays = (id) => running().find((r) => r.x.id === id);
/** Selects the button of a cue stack, or the cue stack alone when it is on no page. */
export const showStack = (id) => { if (!cellOf(id)) return set({ cell: null, loose: id, cueSel: [], fresh: null, picked: null, say: "" }); set("picked", null); show.pages.forEach((p, page) => { for (const [cell, c] of Object.entries(p.cells)) if (c.stack === id) set({ page, cell: Number(cell), cueSel: [] }); }); };
export const choose = (cell, page = s.page) => set({ page, cell, played: false, fresh: null, loose: null, picked: null, cueSel: [], say: "" });
let press = null;
/** A press on a cell with a key or with a pad: the same as with the mouse, also on a control. */
export function pressCell(cell) { const x = show.pages[s.page].cells[cell], other = s.record || s.lift !== null; pressDown(cell); if (other || !x?.control) return; if (x.control === "tempo") tap(); if (x.control === "group") pickGroup(x.of); if (x.control === "go" && x.stack) goNext(x.stack); }
/** The hand goes down on a button of the page. A flash never takes the selection: not with Flash, and not after a long press on Hybrid. */
export function pressDown(cell) {
  if (s.record) return recordTo(cell);
  if (s.lift !== null) return moveCell(cell);
  const c = show.pages[s.page].cells[cell], stack = c?.stack && !c.control, flash = stack && pressOf(c) === "Flash", was = pickOf(["cell", "loose", "picked", "cueSel", "played"]);
  if (!flash) choose(cell); if (!c) return set("fresh", cell); set("inCue", false); if (stack) { if (!flash) set("played", true); pressButton(c); if (press) press.was = was; }
}
export function pressButton(c) {
  const how = pressOf(c), key = keyOf(show.pages, c), r = playing(key);
  if (how === "Fader") return; if (how === "Go") return goNext(key);
  // All of its light is on the stage, or no press can bring more of it: the press stops it. Else it comes to the front.
  if (s.waiting[key]) return set("waiting", key, undefined); const front = r && running().find((q) => rank(q.x) === rank(r.x)).key === key;
  if (how !== "Flash" && r && (front || !cover().get(key))) return stop(key);
  const quick = (c.held ?? HELD[0]) === HELD[0], fade = quick && how === "Flash" ? 0 : undefined; press = { id: key, how, at: performance.now() };
  if (c.start && c.start !== "Now" && !r) { const n = c.start === "Bar" ? 4 : 1; return set("waiting", key, { cue: 0, held: true, fade, beat: (Math.floor(clock.beats / n) + 1) * n }); }
  go(key, r?.cue ?? 0, { held: true, fade });
  // Held press "No fade": a long press has the full values with no fade.
  if (quick && how === "Hybrid") { const mine = press; setTimeout(() => { if (press === mine && s.play[mine.id]) setEase(0); }, LONG); }
}
const LONG = 350;
/** And up again: Flash stops, and Hybrid stops after a long press. */
export function pressUp() {
  const p = press; press = null; if (!p) return; const long = p.how === "Flash" || (p.how === "Hybrid" && performance.now() - p.at >= LONG); if (long && p.was && p.how !== "Flash") set(p.was);
  if (s.waiting[p.id]) return set("waiting", p.id, long ? undefined : { ...s.waiting[p.id], held: false }); if (!playing(p.id)) return;
  if (long) return stop(p.id);
  set("play", p.id, "held", false); clear();
}
/** A press on a button that became a drag is no press: what played before plays again. */
export function letGo(id, was) { tell("letGo", id); pressUp(); set("play", id, was); }
/** The cells of the current page after a function of pageGrid.js, as 1 step. */
export function lie(what, got, page = s.page) {
  if (got.why) return set("say", got.why); const n = s.cell;
  change(what, (d) => { const p = d.pages[page], [was] = pages.sizeOf(p); p.cells = copy(got.cells); const wide = got.columns ?? was; if (got.columns) Object.assign(p, { columns: got.columns, rows: got.rows }); for (const j of Object.values(d.learn)) if (j.job === FIXED && j.page === page) j.cell = got.to(j.cell) ?? Math.floor(j.cell / was) * wide + (j.cell % was); });
  if (page === s.page && n !== null) set("cell", got.to(n) ?? null); return true;
}
/** A page as plain data, for the functions of pageGrid.js. */
export const plainPage = (page = s.page) => copy(unwrap(show.pages[page]));
export const cellAt = (n, page = s.page) => { const p = show.pages[page], hit = p && pages.coverOf(p, n); return hit === undefined ? undefined : hit; };
export function moveCell(to) { const from = s.lift; set("lift", null); if (from !== to) lie("Move a button", pages.move(plainPage(), from, to)); }
export const setLevel = (id, v) => { change(`Level of ${stackOf(id).name}`, (d) => { d.stacks.find((x) => x.id === id).level = v; }, "live"); if (v && !plays(id)) go(id, 0); if (!v && s.play[id]) stop(id); };
export const setMaster = (id, v) => { remember(`Master of ${id === "all" ? "All" : thing(id)?.name}`, false, "live"); set("masters", id, v); };
export const setGrand = (v) => { remember("Grand Master", false, "live"); set("master", v); };
export const editCell = (part) => change("Change the button", (d) => Object.assign(d.pages[s.page].cells[s.cell], part));
/** A new name for a cue stack. Its only cue goes with it when it had the same name. */
export const renameStack = (id, name) => change("Rename a cue stack", (d) => { const x = d.stacks.find((y) => y.id === id), [c, more] = x.cues; if (!more && x.name.startsWith(c.name)) c.name = name; x.name = name; });
export const editStackOf = (id, part) => change("Change the cue stack", (d) => Object.assign(d.stacks.find((x) => x.id === id), part));
export const editStack = (part) => editStackOf(stackNow().id, part);
/** Takes the button off the page. Its cue stack stays in the show. */
export const clearCell = () => { const x = stackNow(), c = chosen(); if (!c) return; change("Remove a button", (d) => { delete d.pages[s.page].cells[s.cell]; }); if (x && !c.control) set("say", `${x.name} is still in the Library`); };
/** Removes a cue stack from the show and from each page. */
export const removeStack = (id) => { const x = stackOf(id); remember(`Remove ${x.name}`); stop(id); change(`Remove ${x.name}`, (d) => { d.stacks = d.stacks.filter((y) => y.id !== id); for (const p of d.pages) for (const [n, c] of Object.entries(p.cells)) if (c.stack === id) { if (c.control || c.press === "Fader") delete c.stack; else delete p.cells[n]; } }); };
export const askStack = (id) => { const n = show.pages.reduce((t, p) => t + Object.values(p.cells).filter((c) => c.stack === id).length, 0); const used = [n && `on ${n} ${n > 1 ? "buttons" : "button"} of the pages`, useOf(show, id)].filter(Boolean).join(", "); return used ? `${stackOf(id).name} is ${used}. Press Remove again` : ""; };
/** Changes cue `i`, and with it the other selected cues when it is one of them. */
export const editCues = (i, part) => { const id = stackNow().id, at = s.cueSel.includes(i) ? [...s.cueSel] : [i]; change("Change cues", (d) => { const x = d.stacks.find((y) => y.id === id); for (const n of at) Object.assign(x.cues[n], part); }); if (part.time && at.includes(plays(id)?.cue)) set("play", id, "wait", performance.now()); };
/** Puts the cues in a new order, and the cue that plays goes on: `list` has the old numbers. */
function sortCues(what, list) { const id = stackNow().id; change(what, (d) => { const x = d.stacks.find((y) => y.id === id); x.cues = list.map((i) => x.cues[i]); }); }
export const dropCues = () => { const at = s.cueSel, list = stackNow().cues.map((_, i) => i).filter((i) => !at.includes(i)); sortCues(at.length > 1 ? "Remove cues" : "Remove a cue", list); set("cueSel", []); };
export const moveCue = (by) => { const i = s.cueSel[0], list = stackNow().cues.map((_, n) => n); if (i + by < 0 || i + by >= list.length) return; list.splice(i + by, 0, ...list.splice(i, 1)); sortCues("Move a cue", list); set("cueSel", [i + by]); };
/** The place for a new cue stack: the selected cell when it is free, else the next free one. */
export const freeCell = () => { const free = pages.freeOf(show.pages[s.page]); return free.includes(s.cell) ? s.cell : free[0]; };
/** A new cue at its place, with its name open. In an empty cell it is the first cue of a new cue stack. It starts as the cue before it. With values in the Programmer, it is Record. */
export function newCue(name) {
  const old = stackNow(), cell = old ? s.cell : freeCell(); if (cell === undefined) return set("say", "The page is full"); if (holding().length) { if (name) set("name", name); return recordTo(cell); } const after = old && (s.cueSel.length ? Math.max(...s.cueSel) : old.cues.length - 1); let id = old?.id;
  batch(() => {
    change(old ? "Add a cue" : "New cue stack", (d) => { if (!old) { id = d.next++; d.stacks.push({ id, name: name || `Cue stack ${d.stacks.length + 1}`, level: 100, unit: "Seconds", cues: [{ id: d.next++, name: "Cue 1", fade: 0, time: 0, values: {} }] }); d.pages[s.page].cells[cell] = { stack: id }; } else { const x = d.stacks.find((y) => y.id === id); x.cues.splice(after + 1, 0, { id: d.next++, name: `Cue ${x.cues.length + 1}`, fade: 1, time: 0, ...copy((({ values, sets, plays, after }) => ({ values, sets, plays, after }))(x.cues[after])) }); } });
    if (!old) choose(cell); set({ cueSel: [old ? after + 1 : 0], naming: old ? `cue ${after + 1}` : name ? null : "stack" });
  });
}
/** Takes the light of 1 group or fixture out of the cues that he changes. */
export const dropLight = (ids) => { const x = stackNow().id, cues = [...cuesNow()]; change("Remove values from a cue", (d) => { const y = d.stacks.find((z) => z.id === x); for (const n of cues) for (const k of Object.keys(y.cues[n].values)) if (ids.includes(ownerOf(k))) delete y.cues[n].values[k]; }); };
export const addPage = () => { change("Add page", (d) => { d.pages.push({ name: `Page ${d.pages.length + 1}`, cells: {} }); }); choose(null, show.pages.length - 1); set("naming", `page ${s.page}`); };
export const renameShow = (name) => change("Rename the show", (d) => { d.name = name; });
export const renamePage = (i, name) => change("Rename a page", (d) => { d.pages[i].name = name; });
export const removePage = (i) => { change("Remove a page", (d) => { d.pages.splice(i, 1); }); choose(null, Math.min(s.page, show.pages.length - 1)); };
/** The gobos that the fixtures of a group have, from the patch: [{ id, name, picture, v }]. Nobody has to store them. A group with no fixtures has the usual ones. */
export function gobosOf(g) {
  const out = new Map(), fixtures = g.ids.map(fixture).filter(Boolean), sets = fixtures.length ? [...new Set(fixtures.map(controlsOf))] : [g.controls];
  for (const set of sets) set.all.filter((c) => c.key[0] === "G").map((c) => [c, (c.list ?? c.lists?.[0] ?? []).filter((r) => r.kind === "gobo" && !r.shake && !r.half && /\d/.test(r.name))]).filter(([, l]) => l.length > 1).forEach(([c, l], wheel) => l.forEach((r) => { const v = choiceOf(r), id = `${wheel}/${v.is}`; if (!out.has(id)) out.set(id, { id, wheel, name: wheel ? `Wheel ${wheel + 1}, ${r.name.toLowerCase()}` : r.name, picture: goboOf(r), v: { [c.key]: v } }); }));
  return [...out.values()].sort((a, b) => a.wheel - b.wheel);
}
/** Values for the fixtures of a group that can take them, with the light on: for the group when all of them can, else for each one. */
export function litFor(g, v, mark = {}) {
  const parts = g.id === "all" ? bodies().filter((f) => f.id !== "all" && kindOf(f) !== "Haze") : g.ids.map(fixture).filter(Boolean), can = parts.filter((f) => Object.keys(v).some((l) => (isChoice(v[l]) ? !lacksChoice(f, l, v[l]) : lettersOf(f).includes(l)))), part = { ...v, d: 100, ...mark };
  return can.length && can.length < parts.length ? Object.fromEntries(can.map((f) => [f.id, copy(part)])) : { [g.id]: part };
}
/** The name of some fixtures on a button, so short that he reads it from 1 m: a name that he gave stays, and the name of a type becomes 1 word of the trade. When others have the same word, the word of the type that they do not have is there too. */
const WORDS = [[/\bpars?(\b|\d)/i, "Pars"], [/spot/i, "Spots"], [/beam/i, "Beams"], [/fresnel/i, "Fresnels"], [/strip|batten/i, "Strips"]], KINDS_OF = { "Moving head": "Movers", Wash: "Washes", Bar: "Bars", Strobe: "Strobes", Effect: "Effects", Laser: "Lasers", Haze: "Haze", Dimmer: "Dimmers", Panel: "Panels", Other: "Lamps" };
const wordFor = (f) => WORDS.find(([w]) => !f.panel && w.test(f.type))?.[1] ?? KINDS_OF[kindOf(f)], byType = (name, f) => !!f && name.length > 8 && name === typeName(f);
function brief(name, ids) {
  const [f] = ids.map(fixture); if (!byType(name, f)) return name; const word = wordFor(f), others = [...new Set(show.fixtures.filter((x) => x.type !== f.type && byType(baseOf(x), x) && wordFor(x) === word).map(typeName))];
  const own = others.length && name.split(/\s+/).find((w) => /^[A-Z][A-Za-z]{2}/.test(w) && !others.some((x) => x.includes(w))); return own ? `${own} ${word}` : word;
}
/** 1 command fills the page: a row of colours and a row of movement and FX for All, then 1 row for each group with other fixtures than All, 1 button for each lamp that has no colour, and a row of gobos. Each colour is one that the fixtures really have. It leaves out each button that the page has. All also takes the fixtures that come later, so it works with an empty rig. */
export function fillPage(what = "Fill the page") {
  const lamps = show.fixtures, tints = show.palettes.filter((p) => p.rgb), palsOf = (g) => { const all = g.ids.map(fixture).filter((f) => f && hasColour(f)); return !all.length || all.some(mixes) ? tints : wheelColours(all, tints); }, flash = (f) => kindOf(f) === "Strobe" && !/uv/i.test(f.type);
  const one = (name, values, press) => ({ name, press, cues: [{ name, fade: 0, time: 0, values }] });
  const colour = (g, p) => ({ [g.id]: { ...valuesFor(g, p.rgb), d: 100, ...(p.id ? { "@Colour": p.id } : {}) } }), can = (g, l) => g.shows.includes(l), paints = (g) => can(g, "r") || can(g, "C"), shutter = (f, on) => (on ? choiceFor(f, "s", "strobe", 0.7) ?? 80 : choiceFor(f, "s", "open") ?? 0);
  const moves = (g, name) => [
    ...(can(g, "r") ? ["Rainbow", ...(g.wall || (g.ids.length && g.ids.every((id) => fixture(id)?.panel)) ? ["Plasma"] : [])].map((shape) => one(name(shape), { [g.id]: fxValues("Colour", shape) })) : []),
    ...(can(g, "P") ? ["Circle", "Line"].map((shape) => one(name(shape), { [g.id]: fxValues("Position", shape) })) : []),
    ...(paints(g) ? ["Wave", "Chase", "Sparkle"].map((shape) => one(name(shape), { [g.id]: fxValues("Intensity", shape) })) : [])];
  const all = thing("all"), pals = palsOf(all), kinds = new Map(); for (const f of lamps) if (!hasColour(f) && lettersOf(f).some((l) => "dsuo".includes(l))) kinds.set(baseOf(f), [...(kinds.get(baseOf(f)) ?? []), f]);
  const lines = [
    paints(all) ? pals.slice(0, 8).map((p) => ({ ...one(p.name, colour(all, p)), fade: 0.5 })) : [],
    [...(paints(all) ? [{ name: "Colour chase", unit: "Beats", cues: pals.slice(0, 4).map((p) => ({ name: p.name, fade: 0.5, time: 2, values: colour(all, p) })) }] : []), ...moves(all, (x) => x), ...(paints(all) || lamps.some((f) => lettersOf(f).includes("d")) ? [one("Strobe", { all: { ...valuesFor(all, [1, 1, 1]), d: 100, "!Intensity": { ...fxStart("Intensity", "Strobe"), one: false } } }, "Flash")] : [])].slice(0, 8),
    ...show.groups.map((g) => thing(g.id)).filter((g) => paints(g) && !(g.ids.length && g.ids.length === all.ids.length && !tree().stands.some((x) => x.id !== "all"))).map((g) => [...[0, 4, 6, 8].map((i) => palsOf(g)[i]).filter(Boolean).map((p) => one(`${p.name} ${brief(g.name, g.ids)}`, colour(g, p))), ...moves(g, (x) => `${x} ${brief(g.name, g.ids)}`)].slice(0, 8)),
    [...kinds].map(([name, those]) => one(name === "Strobe" ? "Strobe light" : brief(name, those.map((f) => f.id)), Object.fromEntries(those.map((f) => [f.id, Object.fromEntries(lettersOf(f).filter((l) => "dsuo".includes(l)).map((l) => [l, l === "s" ? (lettersOf(f).includes("d") ? shutter(f, flash(f)) : choiceFor(f, "s", "open") ?? choiceFor(f, "s", "strobe", 0.7) ?? 100) : 100]))])), those.some(flash) ? "Flash" : undefined)),
    (lamps.length ? gobosOf(all) : []).slice(0, 8).map((x) => one(x.name, litFor(all, x.v))),
  ];
  const cells = show.pages[s.page].cells, look = (cues) => JSON.stringify(cues.map((c) => c.values)), here = new Set(Object.values(cells).flatMap((c) => (stackOf(c.stack) ? [look(stackOf(c.stack).cues)] : []))), fresh = lines.map((l) => l.filter((x) => !here.has(look(x.cues)))).filter((l) => l.length);
  if (!fresh.length) return set("say", "The page already has all these buttons");
  change(what, (d) => {
    const page = d.pages[s.page].cells, [columns, rows] = pages.sizeOf(d.pages[s.page]), free = new Set(pages.freeOf(d.pages[s.page]));
    for (const line of fresh) {
      // A row of its own while there is one, else the next free places.
      const row = Array.from({ length: rows }, (_, r) => r * columns).find((r) => Array.from({ length: columns }, (_, i) => r + i).every((n) => free.has(n))); let at = line.length > 1 && row !== undefined ? row : 0;
      for (const { name, press, unit, fade, cues } of line) { while (at < columns * rows && !free.has(at)) at++; if (at >= columns * rows) return; free.delete(at); const id = d.next++; d.stacks.push({ id, name, level: 100, unit: unit ?? "Seconds", cues: cues.map((c) => ({ id: d.next++, ...c, ...(fade ? { fade } : {}) })) }); page[at] = { stack: id, ...(press ? { press } : {}) }; }
    }
  });
}

// ---- the example: the garage of round 3
function garage(what) {
  const find = (maker, name) => TYPES.find((t) => t.maker === maker && t.name.includes(name));
  const rig = [["Varytec", "Hero Spot Wash 140", "Mover"], ["Stairville", "Beam Ball 100", "Ball"], ["Cameo", "Thunderwash 600 UV", "UV wash"], ["Eurolite", "LED IP PIX Strobe Frost", "Strobe"], ["Stairville", "Hz-200", "Haze"]].map(([m, n, name]) => { const t = find(m, n); return { name, type: t.key, mode: t.modes.at(-1).name }; });
  const placed = pack(rig, [], 0), wall = pack([{ name: "LED Matrix", panel: newPanel() }], placed, 512);
  change(what, (d) => { d.name = "Garage"; d.inputs.push({ id: `in${d.next++}`, name: proposed(PORTS[0]).name, port: PORTS[0], profile: proposed(PORTS[0]).id }); for (const f of [...placed, ...wall]) { const id = d.next++; d.fixtures.push({ ...f, id, no: d.fixtures.length + 1 }); } d.outputs[0].unis = [1]; d.outputs.push({ id: "net", kind: "DDP", name: "LED controller", address: "192.168.1.50", unis: [2, 3, 4] });
    // The real garage, from visualizer/scene.json: where each fixture is, in m.
    d.room = { width: 5, depth: 6, height: 2.6, trusses: [{ y: 2.5, z: -1.5 }] }; for (const [name, at, wide] of [["Mover", [-0.94, 2.5, -1.5]], ["Ball", [0.98, 2.5, -1.5]], ["UV wash", [-2.5, 1.96, -1.1]], ["Strobe", [2.5, 1.96, -1.1]], ["Haze", [-1.85, 0, 1.8]], ["LED Matrix", [0, 0, 2.4], [4.6, 0.4]]]) Object.assign(d.fixtures.find((f) => f.name === name), { spot: spotOf(d.room, at), ...(wide ? { wide } : {}) }); });
  fillPage(what); change(what, (d) => { d.songs = exampleOf(d.stacks); }); tell("garage", what);
}
/** The page of the artifact starts with a finished show: nothing to undo. */
export const forgetSteps = () => { past.length = next.length = 0; set("say", ""); count(); };
export { modeOf, headsOf };
