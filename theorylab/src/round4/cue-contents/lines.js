// The lines of a cue: the mark, the keys and the move of a fixture to another row. Table and Sentences use it, so both work in the same way.
// A line: { id, kind, row, x, words: [{ w, column }] }. `kind`: "strip" (all fixtures), "row", "add", "stack" (a cue stack that the cue plays), "below" (a row of it).
import { createMemo, createSignal, onCleanup } from "solid-js";
import { frame } from "../keys.js";
import { lampsOf } from "./model.js";
import * as e from "./edits.js";

/** The fixtures of a row. */
export const idsOf = (row) => lampsOf(e.rig, row.keys).filter((f) => !f.group).map((f) => f.id);
/** The row of the cue that has this fixture or group. */
const has = (line, id) => line.kind === "row" && (line.row.keys.includes(String(id)) || idsOf(line.row).includes(id));

const KEYS = {
  lamp: [["← →", "fixture"], ["⏎", "its row"], ["M", "move"], ["Esc", "back"]],
  who: [["⏎", "fixtures"], ["M", "move"], ["⌫", "remove row"], ["⌘C ⌘V", "copy row"], ["Esc", "back"]],
  value: [["⏎", "choices"], ["0-9 a-z", "value, name"], ["⌫", "remove"], ["⌘C ⌘V", "copy row"], ["Esc", "back"]],
  add: [["⏎", "add"], ["a-z", "name"], ["⌘V", "paste row"], ["Esc", "back"]],
  stack: [["⏎", "open"], ["→", "how it goes on"], ["⌫", "take out"], ["Esc", "back"]],
  how: [["⏎", "choices"], ["Arrows", "move"], ["Esc", "back"]],
  inside: [["⏎", "open the cue stack"], ["Arrows", "move"], ["Esc", "back"]],
  moving: [["← →", "fixture"], ["↑ ↓", "row"], ["⏎", "move it there"], ["Esc", "stop"]],
};

// Each cue keeps its own mark, so he comes back to the same place, also in the other version.
const [marks, setMarks] = createSignal({});

/** `lines()`: the lines from the top. `root()`: their element. `act(n, i)`: Enter or a press on a word, when it is more than view.enter. */
export function useLines(view, lines, root, act) {
  const cur = () => marks()[view.cue().id] ?? { id: null, n: 0, w: "who" };
  let want = { w: "who" };
  /** The word of a line that is like this one: the same, else of the same column. */
  const wordAt = (line, like) => { let i = line.words.findIndex((x) => x.w === like.w); if (i < 0 && like.column) i = line.words.findIndex((x) => x.column === like.column); return Math.max(0, i); };
  /** The mark: its line, also after the rows changed, and its word. */
  const at = createMemo(() => {
    const list = lines(), was = cur(); let n = was.id === null ? list.findIndex((l) => l.kind !== "strip") : list.findIndex((l) => l.id === was.id);
    if (n < 0) n = list.findIndex((l) => l.kind === "row" && l.row.keys.includes(was.id)); if (n < 0) n = Math.min(was.n, list.length - 1);
    return { n, i: wordAt(list[n], was) };
  });
  const no = (id) => lines().findIndex((l) => l.id === id);
  const target = (n = at().n, i = at().i) => { const l = lines()[n], word = l.words[i];
    if (l.kind === "strip") return { lamp: Number(word.w) };
    if (l.kind === "row") return word.column ? { row: l.row, column: word.column, w: word.w } : { row: l.row };
    if (l.kind === "add") return { add: true };
    return l.kind === "below" ? { inside: l.x.stack.id } : word.w === "who" ? { stack: l.x.stack.id } : { stack: l.x.stack.id, how: true }; };
  const put = (n, i) => { const word = lines()[n].words[i]; setMarks({ ...marks(), [view.cue().id]: { id: lines()[n].id, n, w: word.w, column: word.column } }); };
  const show1 = () => { const el = root().querySelector("[data-cur]"); if (el) frame(el); };
  const go = (n, i) => { put(n, i); show1(); };
  /** The mark goes to a fixture, a group or a cue stack, also after an edit. */
  view.goTo = ({ fixture, stack }) => { const n = lines().findIndex((l) => (stack === undefined ? has(l, fixture) : l.kind === "stack" && l.x.stack.id === stack)); if (n >= 0) { put(n, 0); want = { w: "who" }; queueMicrotask(show1); } };
  const move = (way) => {
    const { n, i } = at(), l = lines()[n];
    if (way === "Up" || way === "Down") {
      const to = n + (way === "Up" ? -1 : 1); if (to < 0) return view.up(); if (to >= lines().length) return false;
      const next = lines()[to];
      // Up into the fixtures: to the first fixture of the row that he comes from.
      if (next.kind === "strip") return go(to, Math.max(0, next.words.findIndex((x) => l.row && idsOf(l.row).includes(Number(x.w)))));
      return go(to, wordAt(next, want));
    }
    const to = i + (way === "Left" ? -1 : 1); if (to < 0) return view.back(); if (to >= l.words.length) return false; if (l.kind !== "strip") want = l.words[to]; go(n, to);
  };

  // ---- a fixture that he moves to another row, with M or with a drag: { ids, i, from, to }, `from` and `to` are line ids
  const [moving, setMoving] = createSignal(null);
  const places = () => lines().filter((l) => l.kind === "row" || l.kind === "add");
  const lift = (ids, from) => { if (ids.length) setMoving({ ids, i: 0, from, to: from ?? "add" }); };
  const commit = () => {
    const m = moving(); setMoving(null); if (!m) return;
    const id = m.ids[m.i], line = lines().find((l) => l.id === m.to); if (!line || has(line, id)) return;
    if (line.kind === "add") e.addRow(view.at(), id); else e.putIn(view.at(), line.row.keys, id);
    queueMicrotask(() => view.goTo({ fixture: id }));
  };
  const step = (key) => {
    const m = moving(), list = places(), here = list.findIndex((l) => l.id === m.to);
    if (key === "ArrowLeft" || key === "ArrowRight") setMoving({ ...m, i: (m.i + (key === "ArrowLeft" ? m.ids.length - 1 : 1)) % m.ids.length });
    else if (key === "ArrowUp" || key === "ArrowDown") setMoving({ ...m, to: list[Math.max(0, Math.min(list.length - 1, here + (key === "ArrowUp" ? -1 : 1)))].id });
    else if (key === "Enter") commit(); else if (key === "Escape" || key.toLowerCase() === "m") setMoving(null);
  };
  /** A fixture that he drags to another row, or to the line that adds a row. */
  const drag = (ev, id) => {
    if (ev.button) return; ev.preventDefault(); ev.stopPropagation(); const start = [ev.clientX, ev.clientY];
    const from = () => lines().find((l) => has(l, id))?.id;
    const under = (m) => lines()[Number(document.elementFromPoint(m.clientX, m.clientY)?.closest("[data-line]")?.dataset.line)];
    const over = (m) => { if (Math.hypot(m.clientX - start[0], m.clientY - start[1]) < 8) return; const l = under(m); setMoving({ ids: [id], i: 0, from: from(), to: l && (l.kind === "row" || l.kind === "add") ? l.id : null, drag: true }); };
    const up = (m) => { end(); if (moving()?.drag) commit(); };
    const end = () => { removeEventListener("pointermove", over); removeEventListener("pointerup", up); };
    addEventListener("pointermove", over); addEventListener("pointerup", up); onCleanup(end);
  };
  const movingSays = () => {
    const m = moving(); if (!m) return ""; const list = places(), n = list.findIndex((l) => l.id === m.to), to = list[n];
    return `Move ${e.rig.thing(m.ids[m.i]).name}${!to || m.to === m.from ? ". Select a row" : to.kind === "add" ? " to a new row" : ` to row ${n + 1}, ${to.row.who}`}`;
  };

  // ---- the keys and the mouse
  const enter = (n, i) => {
    const t = target(n, i);
    if (t.lamp !== undefined) return view.goTo({ fixture: t.lamp });
    return act ? act(n, i, t) : view.enter(t);
  };
  const keys = (ev) => {
    const { n, i } = at(), l = lines()[n], word = l.words[i], t = target(), plain = !ev.metaKey && !ev.ctrlKey && !ev.altKey, stop = () => { ev.preventDefault(); ev.stopPropagation(); };
    if (moving()) { stop(); return step(ev.key); }
    if (plain && ev.key.toLowerCase() === "m" && (t.lamp !== undefined || (t.row && !t.column))) { stop(); return t.row ? lift(idsOf(t.row), l.id) : lift([t.lamp], lines().find((x) => has(x, t.lamp))?.id); }
    if (ev.key === "Enter") { stop(); return enter(n, i); }
    // A fixture of the strip has nothing to remove or to type, and so have the speed, the size, the spread and "+".
    if (plain && (((ev.key === "Backspace" || ev.key === "Delete") && (t.lamp !== undefined || ["speed", "size", "spread", "add"].includes(word.w))) || (t.lamp !== undefined && ev.key.length === 1 && ev.key !== " "))) return stop();
    view.keys(ev, t, move);
  };
  /** The attributes of 1 word, or cell, of a line. */
  const spot = (n, i) => {
    const num = typeof n === "function" ? n : () => n, mine = () => at().n === num() && at().i === i;
    return { role: "gridcell", tabindex: -1, get "data-k"() { return `${num()}:${i}`; }, get "data-cur"() { return mine() ? "" : undefined; }, get "data-item"() { return mine() ? "now" : ""; },
      onClick: () => { const k = num(), l = lines()[k]; if (l.kind !== "strip") want = l.words[i]; go(k, i); if (l.kind !== "strip" && l.kind !== "below") enter(k, i); } };
  };
  const focus = (ev) => { const k = ev.target.closest("[data-k]")?.dataset.k; if (!k) return; const [n, i] = k.split(":"); put(Number(n), Number(i)); };
  const hint = () => {
    if (moving()) return KEYS.moving; const t = target();
    return KEYS[t.lamp !== undefined ? "lamp" : t.inside ? "inside" : t.add ? "add" : t.stack ? (t.how ? "how" : "stack") : t.column ? "value" : "who"];
  };
  /** Is this line the one where the fixture in the hand goes? */
  const goal = (id) => !!moving() && moving().to === id && moving().to !== moving().from;
  const lifted = (id) => { const m = moving(); return !!m && m.ids[m.i] === id; };
  return { at, no, target, spot, focus, keys, drag, hint, goal, lifted, movingSays };
}
