// The things that the operator puts somewhere: cue stacks, palettes, FX, groups, controls, functions and fixtures. The widget Library shows them, and a target takes them: the page, the timeline of a song, the controller, the stage.
// A target says itself what it takes. It needs 2 things and nothing in this file:
//   1. An element with data-take="its name".
//   2. target("its name", { takes, hint, spotAt(element, x, y), plan(thing, spot), put(thing, spot, plan), next(thing), selected() }), which gives a function to take the target away (onCleanup).
//      takes: the kinds of things. hint: what the operator does with a thing in his hand. spotAt: the place under the mouse. plan: { says } for what a drop there does, or { why } when it is refused, and what the target needs to draw it.
//      put: does it. next: the place for a double press or Enter, or null. selected: the free place that he selected, or null. The last 2 are optional.
// While he holds a thing, s.held is { how: "thing", thing, drag, to: the name of the target, spot, plan }.
import { createMemo, createRoot, createSignal } from "solid-js";
import { FX, fxValues, groupOf, lettersOf, ownerOf, valuesFor } from "./model.js";
import { canGive, chosen, cuesNow, FUNCTIONS, groups, newGesture, preview, s, set, show, SPEEDS, stackNow, stackOf, thing as body, use } from "./store.js";

// ---- what there is
export const KINDS = { stack: "Cue stacks", palette: "Palettes", fx: "FX", group: "Groups", control: "Controls", function: "Functions" };
/** Where a thing goes that this target does not take. */
const GOES = { control: "A control goes on a page", function: "A function goes on a control of the controller", fixture: "A fixture goes on the stage" };
const CONTROLS = [["fader", "Fader", "Level of a cue stack"], ["go", "Go and Back", "The cues of a cue stack"], ["speed", "Speed", "Half, Normal or Double"], ["master", "Group master", "Intensity of a group"], ["position", "XY pad", "Pan and tilt of a group"], ["tempo", "Tap tempo", "Beats per minute"]];
/** The group that a palette, an FX and a control of a group are for. */
export const forWhom = () => body(s.forWhom) ?? body("all");
/** A thing is { kind, id, name, text }. For a cue stack `id` is its number, for an FX it is "Intensity/Wave", and for a control its name in the cell of a page. */
export const things = () => [
  ...show.stacks.map((x) => ({ kind: "stack", id: x.id, name: x.name, text: x.cues.length > 1 ? `${x.cues.length} cues` : "1 cue" })),
  ...show.palettes.map((p) => ({ kind: "palette", id: p.id, name: p.name, text: p.kind })),
  ...Object.entries(FX).flatMap(([g, all]) => all.map((shape) => ({ kind: "fx", id: `${g}/${shape}`, name: shape, text: g }))),
  ...groups().map((g) => ({ kind: "group", id: g.id, name: g.name, text: g.ids.length ? `${g.ids.length} ${g.ids.length > 1 ? "fixtures" : "fixture"}` : "no fixtures yet" })),
  ...CONTROLS.map(([id, name, text]) => ({ kind: "control", id, name, text })),
  ...Object.entries(FUNCTIONS).map(([id, text]) => ({ kind: "function", id, name: id, text })),
  ...s.layouts.map((l) => ({ kind: "function", id: `Layout ${l.name}`, name: `Layout ${l.name}`, text: "Opens this layout" })),
];
export const same = (a, b) => !!a && !!b && a.kind === b.kind && a.id === b.id;
/** The things that have all of these words. */
export const found = (text, kind) => { const words = text.toLowerCase().split(/\s+/).filter(Boolean); const kinds = kindsNow(); return things().filter((x) => (kind === "all" || !kinds.includes(kind) ? kinds.includes(x.kind) : x.kind === kind) && words.every((w) => `${x.name} ${x.text} ${KINDS[x.kind]}`.toLowerCase().includes(w))); };
/** Why a palette or an FX does nothing on its group, or "". */
export function lame({ kind, id }) {
  const g = forWhom(), can = (attribute) => (attribute === "Colour" ? canGive(g, "Colour") : (g.shows ?? lettersOf(g)).some((l) => (attribute === "Position" ? "PT" : attribute === "Beam" ? "zfGXFi" : "d").includes(l[0])));
  const on = kind === "palette" ? show.palettes.find((p) => p.id === id)?.kind : kind === "fx" ? id.split("/")[0] : ["position"].includes(id) ? "Position" : null;
  return on && !can(on) ? `${g.name} has no ${{ Colour: "colour", Position: "pan and tilt", Beam: "beam channels", Intensity: "dimmer" }[on]}` : "";
}
/** The cues of a thing, to show them or to record them: [{ name, fade, time, values }]. A control has none. */
export function cuesOf({ kind, id, name }) {
  const g = forWhom(), cue = (values) => [{ name, fade: 0, time: 0, values }];
  if (kind === "stack") return stackOf(id)?.cues ?? [];
  if (kind === "group") return body(id) ? cue({ [id]: { ...valuesFor(body(id), [1, 0.93, 0.8]), d: 100 } }) : [];
  if (kind === "fx") return cue({ [g.id]: fxValues(...id.split("/")) });
  const p = kind === "palette" && show.palettes.find((x) => x.id === id); if (!p) return [];
  return cue(p.rgb ? { [g.id]: { ...valuesFor(g, p.rgb), d: 100, "@Colour": p.id } } : { [g.id]: { ...p.v, d: 100, [`@${p.kind}`]: p.id }, ...Object.fromEntries(Object.entries(p.each).filter(([x]) => g.ids.includes(Number(x))).map(([x, v]) => [x, { ...v, [`@${p.kind}`]: p.id }])) });
}
/** The number of a cue stack for a thing: the thing itself, one that already has the same values, or a new one in `d`. */
export function stackFor(d, thing) {
  if (thing.kind === "stack") return thing.id; const cues = JSON.parse(JSON.stringify(cuesOf(thing))), look = (list) => JSON.stringify(list.map((c) => c.values)), old = d.stacks.find((x) => look(x.cues) === look(cues)); if (old) return old.id;
  const g = forWhom(), base = g.id === "all" ? thing.name : `${thing.name} ${g.name}`; let n = 1, name = base; while (d.stacks.some((x) => x.name === name)) name = `${base} ${++n}`;
  const id = d.next++; d.stacks.push({ id, name, level: 100, unit: "Seconds", cues: cues.map((c) => ({ id: d.next++, ...c, name })) }); return id;
}

// ---- the thing in the hand of the mouse, and the targets
const targets = new Map(), [names, setNames] = createSignal([]); let last = null, done = null;
export function target(name, how) { const tell = () => setNames([...targets.keys()]); targets.set(name, how); tell(); return () => { if (targets.get(name) === how) targets.delete(name); tell(); }; }
/** The kinds that a target on the screen takes. With no target, all of them. */
export const kindsNow = createRoot(() => createMemo(() => { names(); const all = [...targets.values()].flatMap((x) => x.takes), list = Object.keys(KINDS).filter((k) => all.includes(k)); return list.length ? list : Object.keys(KINDS); }));
const planOf = (to, thing, spot) => (targets.get(to).takes.includes(thing.kind) ? targets.get(to).plan(thing, spot) : { why: GOES[thing.kind] ?? "It does not go here" });
/** The target for a press, a double press and Enter: the one that he used last when it takes the thing, else the first one on the screen that does. `not`: leave this one out. */
const goal = ({ kind } = {}, not) => [last, ...targets.keys()].find((x) => x !== not && targets.get(x)?.takes.includes(kind));
/** Can he drag this thing from the widget `name` to another one? */
export const goesOn = (thing, name) => !!goal(thing, name);
export const useTarget = (name) => { if (targets.has(name)) last = name; };
/** Where the mouse is, for the picture that hangs on it. */
export const [mouse, setMouse] = createSignal([0, 0]);
export const holdThing = (thing, drag, at) => { if (at) setMouse(at); set({ ...(KINDS[thing.kind] ? { picked: thing } : {}), held: { how: "thing", thing, drag, to: null, spot: null, plan: null } }); };
/** A press that can become a drag: after some way, or when the pointer is `out(e)`, `thing()` is in the hand. `first`: just before that. `press`: when it was no drag. */
export function dragThing(e, thing, { out, first, press } = {}) {
  const from = [e.clientX, e.clientY], end = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); }, up = (u) => { end(); press?.(u); };
  const move = (m) => { if (out ? !out(m) : Math.hypot(m.clientX - from[0], m.clientY - from[1]) < 6) return; end(); if (s.held) return; const x = thing(); first?.(); holdThing(x, true, [m.clientX, m.clientY]); carry(m.clientX, m.clientY); };
  addEventListener("pointermove", move); addEventListener("pointerup", up);
}
/** What a thing in the hand does over this target now: { thing, spot, plan }, or null. */
export const heldOver = (name) => (s.held?.how === "thing" && s.held.to === name ? s.held : null);
/** The words beside the pointer while he holds a thing. */
export const heldSays = () => s.held.plan?.why ?? s.held.plan?.says ?? targets.get(goal(s.held.thing))?.hint ?? "No widget in this layout takes it";
export function carry(x, y) {
  setMouse([x, y]); const el = document.elementsFromPoint(x, y).map((e) => e.closest?.("[data-take]")).find((e) => e && targets.has(e.dataset.take)), to = el?.dataset.take, h = s.held;
  if (!to) return h.to && set("held", { ...h, to: null, spot: null, plan: null }); const spot = targets.get(to).spotAt(el, x, y), plan = spot === null ? null : planOf(to, h.thing, spot); set("held", { ...h, to, spot, plan });
}
function put(to, thing, spot, plan) { newGesture(); targets.get(to).put(thing, spot, plan); last = to; done = { thing, at: performance.now() }; use(document.querySelector(`[data-take="${to}"]`)?.closest("[data-widget]")?.dataset.widget); }
export function dropThing() {
  const { thing, drag, to, spot, plan } = s.held; if (!to || !plan) { if (drag) set("held", null); return; }
  if (plan.why) { set("say", plan.why); if (drag) set("held", null); return; } set("held", null); put(to, thing, spot, plan);
}
/** A press on a thing in the Library: it is selected, and it goes to the free place that he selected. */
export function pickThing(thing) { const to = goal(thing), spot = to && (targets.get(to).selected?.() ?? null); set({ picked: thing, say: "" }); if (spot !== null && spot !== undefined) tryPut(to, thing, spot); }
const tryPut = (to, thing, spot) => { const plan = planOf(to, thing, spot); if (plan.why) set("say", plan.why); else put(to, thing, spot, plan); };
/** With no mouse, or with a double press: the thing goes to the next place. The second press of a double press on a thing that is already there does nothing. */
export function addThing(twice) {
  if (!s.picked || (twice && same(done?.thing, s.picked) && performance.now() - done.at < 700)) return; const to = goal(s.picked); if (!to) return set("say", "No widget in this layout takes it"); const how = targets.get(to), chosen = how.selected?.(), spot = chosen ?? how.next?.(s.picked) ?? null;
  if (spot === null) return set("say", planOf(to, s.picked, null)?.why ?? "There is no free place"); tryPut(to, s.picked, spot);
}
export const canAdd = () => (names(), !!s.picked && !!goal(s.picked));

// ---- the preview
/** Values that only move the heads or shape the beam have no light of their own. */
const unlit = (values) => { const all = Object.values(values).flatMap(Object.keys); return all.length > 0 && !all.some((l) => ["Intensity", "Colour", "Other"].includes(groupOf(l))); };
/** The layers of the preview. Without light of their own, the fixtures are white, so he sees the movement and the gobo. */
export function previewLayers({ values, speed }) { if (!unlit(values)) return [{ values, speed }]; const white = Object.fromEntries([...new Set(Object.keys(values).map(ownerOf))].filter(body).map((id) => [id, { d: 80, ...valuesFor(body(id), [1, 0.95, 0.86]) }])); return [{ values, speed }, { values: white }]; }
/** What the preview shows: { name, cue, values, speed, unlit }, or null. It is the selected thing of the Library, else the selected cue, else the cue of the selected button. It never goes to the output. */
export function peek() { const now = shows(); return now && { ...now, speed: SPEEDS[now.x?.speed ?? "Normal"], unlit: unlit(now.values) }; }
function shows() {
  if (s.picked) { const list = cuesOf(s.picked); return list.length ? { name: s.picked.name, cue: list.length > 1 ? 1 : 0, values: list[0].values, x: stackOf(s.picked.kind === "stack" ? s.picked.id : null) } : null; }
  const c = chosen(), g = c?.of && body(c.of); if (g) return { name: g.name, cue: 0, values: cuesOf({ kind: "group", id: g.id, name: g.name })[0].values };
  const x = stackNow(); if (!x) return null; const n = Math.min(cuesNow()[0], x.cues.length - 1); return { name: x.name, cue: x.cues.length > 1 ? n + 1 : 0, values: preview()?.[0].values ?? x.cues[n].values, x };
}
