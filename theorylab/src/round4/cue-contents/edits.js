// The edits of a cue for each version. Each one is 1 step of Undo, and takes the cue as `at`: { stack, cue }, the 2 ids.
import { createSignal } from "solid-js";
import { unwrap } from "solid-js/store";
import { change, groupsOf, inside, set, show, stackOf, thing } from "../store.js";
import { fitted, hasColour, lettersOf, nameOf, valuesFor } from "../model.js";
import * as m from "./model.js";

const copy = (x) => JSON.parse(JSON.stringify(x));
export const rig = { thing, groupsOf, inside, palette: (id) => show.palettes.find((p) => p.id === id) };
export const cueOf = (at) => stackOf(at.stack)?.cues.find((c) => c.id === at.cue);
/** `run(cue)` changes a plain copy of the cue. The cue gets what is different. */
export function editCue(what, at, run) {
  const cue = cueOf(at); if (!cue) return; const next = run(copy(unwrap(cue)));
  change(`${what} in ${stackOf(at.stack).name}`, (d) => { const c = d.stacks.find((x) => x.id === at.stack).cues.find((x) => x.id === at.cue); c.values = next.values; c.sets = next.sets; if (next.plays?.length) c.plays = next.plays; else delete c.plays; if (next.after && next.plays?.length) c.after = true; else delete c.after; c.time = next.time; });
}
const rows = (what, edit) => (at, ...x) => editCue(what, at, (cue) => edit(rig, cue, ...x));
export const clearCell = (at, keys, column) => editCue("Remove a value", at, (cue) => m.setValue(rig, cue, keys, column));
export const toFixed = rows("Fixed values", m.fixed);
export const giveFx = rows("FX", m.setFx);
export const tune = rows("Change the FX", m.tune);
export const addRow = rows("Add a set of fixtures", m.addRow);
export const removeRow = rows("Remove a set of fixtures", m.removeRow);
export const putIn = rows("Move a fixture", m.putIn);
export const takeOut = rows("Take a fixture out", m.takeOut);

/** Fixed values of 1 column. A fixture that cannot take them keeps what it has, and the line says so. */
function give(at, keys, column, what, of) {
  const not = [];
  editCue(what, at, (cue) => m.setValue(rig, cue, keys, column, (t) => { const got = of(t); if (!got) not.push(t); return got; }));
  if (not.length) set("say", `${nameOf(not)}: no ${column.toLowerCase()}`);
}
export const setColour = (at, keys, p) => give(at, keys, "Colour", "Colour", (t) => (hasColour(t) || t.group ? { ...valuesFor(t, p.rgb), ...(p.id ? { "@Colour": p.id } : {}) } : null));
export const setIntensity = (at, keys, v) => give(at, keys, "Intensity", "Intensity", (t) => (lettersOf(t).includes("d") ? { d: v } : null));
export const setPosition = (at, keys, pan, tilt) => editCue("Position", at, (cue) => { const old = copy(cue.values); return m.setValue(rig, cue, keys, "Position", (t) => (lettersOf(t).includes("P") ? { P: pan ?? [old[t.id]?.P ?? 50].flat()[0], T: tilt ?? [old[t.id]?.T ?? 50].flat()[0] } : null)); });
/** A position or a beam palette, or a gobo: `v` are its values. */
export const setPalette = (at, keys, column, p) => give(at, keys, column, column, (t) => { const v = fitted(t, p.each?.[t.id] ?? p.v); return Object.keys(v).length ? { ...v, ...(p.kind ? { [`@${p.kind}`]: p.id } : {}) } : null; });

// ---- the cue stacks that a cue plays
export const refusal = (at, id) => m.refusalOf(stackOf, stackOf(at.stack), cueOf(at), stackOf(id));
export function addPlay(at, id) {
  const why = refusal(at, id); if (why) return set("say", why);
  editCue(`Play ${stackOf(id).name}`, at, (cue) => { cue.plays = [...(cue.plays ?? []), { stack: id }]; return cue; });
}
export const removePlay = (at, id) => editCue(`Take out ${stackOf(id).name}`, at, (cue) => { cue.plays = cue.plays.filter((x) => x.stack !== id); return cue; });
/** The settings of 1 cue stack inside this cue: { advance, order, end }. */
export const setHow = (at, id, more) => editCue("Change how it goes on", at, (cue) => { cue.plays = cue.plays.map((x) => (x.stack === id ? { ...x, ...more } : x)); return cue; });
export const NEXT = ["Go", "Wait time", "After the cue stack"];
export const nextCueOf = (cue) => (cue.after && cue.plays?.length ? NEXT[2] : cue.time ? NEXT[1] : NEXT[0]);
export const setNextCue = (at, how) => editCue("Next cue", at, (cue) => { cue.after = how === NEXT[2]; cue.time = how === NEXT[1] ? cue.time || 4 : 0; return cue; });

// ---- copy a row. The copy is there in each cue and in each version
export const [clip, setClip] = createSignal(null);
export function copyRow(at, row) { setClip(m.clipOf(row, cueOf(at).values)); set("say", `Copied ${row.who}. Command V puts it into a cue`); }
export function pasteRow(at) {
  const c = clip(); if (!c) return set("say", "Copy a row first");
  editCue(`Paste ${c.who}`, at, (cue) => m.paste(rig, cue, c)); set("say", `Pasted ${c.who} into ${cueOf(at).name}`);
}
