// Playback for each button: the same cue stack on 2 buttons plays in 2 ways, each with its own place. Each function is a calculation.
// The first button of a cue stack has the key of the cue stack, so all that knows only the cue stack still finds it. Each other button has a key of its own.
import { insideOf } from "./model.js";

const buttons = (pages, stack) => pages.flatMap((p, page) => Object.entries(p.cells).filter(([, c]) => c.stack === stack && !c.control).map(([cell, c]) => ({ c, key: `${stack}:${page}.${cell}` })));
/** The key of the playback of a button. A control, for example a fader, works on the first button. */
export function keyOf(pages, c) {
  if (!c?.stack || c.control) return c?.stack;
  const all = buttons(pages, c.stack), at = all.findIndex((x) => x.c === c);
  return at > 0 ? all[at].key : c.stack;
}
/** Where the button of this key is, when its cue stack is on several buttons: { page, cell }. */
export function buttonAt(pages, key) {
  const all = buttons(pages, parseInt(key)), found = typeof key === "number" ? all[0] : all.find((x) => x.key === key);
  if (all.length < 2 || !found) return;
  const [, page, cell] = found.key.match(/^\d+:(\d+)\.(\d+)$/); return { page: Number(page), cell: Number(cell) };
}
/** The settings of the button of this key: { advance, order, end }. A cue stack on no button plays as its cues say, with Loop. */
export function howOf(pages, key) {
  if (typeof key === "number") return buttons(pages, key)[0]?.c ?? {};
  const [, page, cell] = key.match(/^\d+:(\d+)\.(\d+)$/); return pages[page]?.cells[cell] ?? {};
}
/** The place of a cue stack that plays, as the rules of model.js take it. */
export const placeOf = (r) => ({ cue: r.cue, back: !!r.back, done: r.done ?? 1, rounds: r.rounds ?? 0, next: r.next, since: r.wait ?? r.since, stay: !!r.stay, inner: r.inner ?? {} });
/** What the playback keeps of a place, beside the cue and its time. */
export const kept = ({ back, done, rounds, next, stay, inner }) => ({ back, done, rounds, next, stay, inner });
/** The layers of the cue stacks inside the cue of `r`, below its own values. */
export const insideLayers = (get, r) => insideOf(get, r.x.cues[r.cue], placeOf(r)).map((x) => ({ values: x.cue.values, x: { ...x.stack, level: (x.level * r.x.level) / 100 }, speed: r.speed }));
