// The edits of a cue. Each one is 1 step of Undo, and takes the cue as `at`: { stack, cue }, the 2 ids.
import { unwrap } from "solid-js/store";
import { change, inside, keepApart, set, show, stackOf, thing } from "../store.js";
import * as m from "./model.js";

const copy = (x) => JSON.parse(JSON.stringify(x));
export const rig = { thing, inside, palette: (id) => show.palettes.find((p) => p.id === id) };
export const cueOf = (at) => stackOf(at.stack)?.cues.find((c) => c.id === at.cue);
/** A cue with the values of its cue stacks, for each picture of it. */
export const shownCue = (c) => (c.plays ? { ...c, values: m.shownValues(rig, stackOf, c) } : c);
/** `run(cue)` changes a plain copy of the cue. The cue gets what is different. */
export function editCue(what, at, run) {
  const cue = cueOf(at); if (!cue) return; const next = run(copy(unwrap(cue)));
  change(`${what} in ${stackOf(at.stack).name}`, (d) => { const c = d.stacks.find((x) => x.id === at.stack).cues.find((x) => x.id === at.cue); c.values = next.values; if (next.plays?.length) c.plays = next.plays; else delete c.plays; if (next.after && next.plays?.length) c.after = true; else delete c.after; });
}
/** `lines`: each one is { kind, keys } of 1 column, or { stack: id } of a cue stack. */
export const removeLines = (at, lines) => editCue(lines.length > 1 ? "Remove lines" : "Remove a line", at, (cue) => { for (const l of lines) if (l.stack) cue.plays = cue.plays?.filter((x) => x.stack !== l.stack); else m.dropColumn(rig, cue, l.keys, l.kind); return cue; });
export function addThings(at, ids) { editCue("Add to the cue", at, (cue) => m.addThings(rig, cue, ids)); keepApart(at.cue, ids.map(String)); }

// ---- the cue stacks that a cue plays
export const refusal = (at, id) => m.refusalOf(stackOf, stackOf(at.stack), cueOf(at), stackOf(id));
export function addPlay(at, id) {
  const why = refusal(at, id); if (why) return set("say", why);
  editCue(`Play ${stackOf(id).name}`, at, (cue) => { cue.plays = [...(cue.plays ?? []), { stack: id }]; return cue; });
}
