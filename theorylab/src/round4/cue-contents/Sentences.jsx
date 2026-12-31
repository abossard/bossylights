// Version 1, Sentences: the cue reads as lines, for example "Sharpys: Sparkle, 1 beat". Each word is a field that he can change in its place.
// A number typed on a number word goes into that word. Each cue stack that the cue plays is a line too, with what its cue does below it.
import { createMemo, createSignal, Index, Show } from "solid-js";
import { frame } from "../keys.js";
import { fxStart, lettersOf, nameOf } from "../model.js";
import { ADVANCE, columnOf, ENDS, fxIn, lampsOf, orderSays } from "./model.js";
import * as e from "./edits.js";
import { FxPicture, KeyLine } from "./parts.jsx";
import "./sentences.css";

const ORDER = ["Colour", "Intensity", "Position", "Beam"];
/** The values of 1 cell as words. */
const says = (cell) => (!cell ? "no value" : cell.fx ? `${cell.text} FX, ${cell.sub}` : [cell.text, cell.sub].filter(Boolean).join(", "));
/** The columns with no value that a fixture of this row can take. */
const missing = (row) => ORDER.filter((c) => !row.cells[c] && lampsOf(e.rig, row.keys).some((f) => lettersOf(f).some((l) => columnOf(l) === c)));
const count = (row) => ORDER.filter((c) => row.cells[c]).length;
/** The words of 1 set, after its name: the FX with its settings, then each fixed value. `w` says which field it is. */
function wordsOf(row, adding) {
  const words = [{ w: "who" }], got = fxIn(row.part), at = got && columnOf(got[0]);
  if (got) {
    const fx = got[1];
    words.push({ w: "fx", column: at }, { w: "speed", column: at });
    if (fx.size !== 100) words.push({ w: "size", column: at });
    if (fx.spread !== fxStart(at, fx.shape).spread) words.push({ w: "spread", column: at });
  }
  for (const c of ORDER) {
    const cell = row.cells[c]; if (!cell || c === at) continue;
    if (c === "Position" && cell.sub) words.push({ w: "pan", column: c }, { w: "tilt", column: c }); else words.push({ w: c, column: c });
  }
  if (adding === undefined) return words;
  const free = missing(row); if (!free.length) return words;
  return [...words, ...(adding ? free.map((c) => ({ w: `new ${c}`, column: c })) : [{ w: "add" }])];
}
const NUMBERS = ["speed", "size", "spread", "pan", "tilt", "Intensity"];
const KEYS = {
  who: [["⏎", "fixtures"], ["a-z", "name"], ["⌫", "remove set"], ["⌘C ⌘V", "set"], ["Esc", "back"]],
  value: [["⏎", "change"], ["0-9 a-z", "value, name"], ["⌫", "remove"], ["⌘C ⌘V", "set"], ["Esc", "back"]],
  fx: [["⏎", "change"], ["0-9", "beats"], ["a-z", "name"], ["⌫", "fixed values"], ["⌘C ⌘V", "set"], ["Esc", "back"]],
  number: [["0-9", "type the number"], ["⏎", "choices"], ["⌘C ⌘V", "set"], ["Esc", "back"]],
  more: [["⏎", "add a value"], ["a-z", "name"], ["⌘C ⌘V", "set"], ["Esc", "back"]],
  add: [["⏎", "add"], ["a-z", "name"], ["⌘V", "paste set"], ["Esc", "back"]],
  stack: [["⏎", "open"], ["→", "how it goes on"], ["⌫", "take out"], ["Esc", "back"]],
  how: [["⏎", "change"], ["a-z", "name"], ["Esc", "back"]],
  inside: [["⏎", "open the cue stack"], ["Arrows", "move"], ["Esc", "back"]],
};

export function Sentences(p) {
  const view = p.view, contents = view.contents; let root, want = { w: "who" };
  // Each cue keeps its own mark, so he comes back to the same place.
  const [marks, setMarks] = createSignal({}), cur = () => marks()[view.cue().id] ?? { id: null, n: 0, w: "who" };
  /** The row whose "+" he opened, and how many values it had then. */
  const [adding, setAdding] = createSignal(""), [edit, setEdit] = createSignal(null);
  /** The lines from the top: the own sets, the line to add, then each cue stack with its sets. */
  const lines = createMemo(() => {
    const c = contents(), own = c.rows.map((row) => ({ kind: "row", id: row.id, row, words: wordsOf(row, adding() === `${row.id}:${count(row)}`) }));
    return [...own, { kind: "add", id: "add", words: [{ w: "who" }] }, ...c.played.flatMap((x) => [{ kind: "stack", id: `s${x.stack.id}`, x, words: [{ w: "who" }, { w: "advance" }, { w: "order" }, ...(x.how.order === "One time" ? [{ w: "end" }] : [])] },
      ...x.rows.map((row) => ({ kind: "below", id: `b${x.stack.id}.${row.id}`, x, row, words: wordsOf(row) }))])];
  });
  const wordAt = (line, like) => { let i = line.words.findIndex((x) => x.w === like.w); if (i < 0 && like.column) i = line.words.findIndex((x) => x.column === like.column); return Math.max(0, i); };
  /** The mark: its line, also after the sets changed, and its word, or the word of the same column. */
  const at = createMemo(() => {
    const list = lines(), was = cur(); let n = list.findIndex((l) => l.id === was.id); if (n < 0) n = list.findIndex((l) => l.kind === "row" && l.row.keys.includes(was.id)); if (n < 0) n = Math.min(was.n, list.length - 1);
    return { n, i: wordAt(list[n], was) };
  });
  const target = (n = at().n, i = at().i) => { const l = lines()[n], word = l.words[i];
    if (l.kind === "row") return word.column ? { row: l.row, column: word.column } : { row: l.row };
    if (l.kind === "add") return { add: true };
    return l.kind === "below" ? { inside: l.x.stack.id } : word.w === "who" ? { stack: l.x.stack.id } : { stack: l.x.stack.id, how: true }; };
  const put = (n, i) => { const word = lines()[n].words[i]; setMarks({ ...marks(), [view.cue().id]: { id: lines()[n].id, n, w: word.w, column: word.column } }); };
  const go = (n, i) => { put(n, i); frame(root.querySelector("[data-cur]")); };
  const move = (way) => {
    const { n, i } = at();
    if (way === "Up" || way === "Down") { const to = n + (way === "Up" ? -1 : 1); if (to < 0) return view.up(); if (to >= lines().length) return false; setAdding(""); return go(to, wordAt(lines()[to], want)); }
    const to = i + (way === "Left" ? -1 : 1); if (to < 0) return view.back(); if (to >= lines()[n].words.length) return false; go(n, to); want = lines()[n].words[to];
  };
  /** Enter or a press on the word under the mark. "+" shows the columns that have no value. */
  const act = (n, i) => {
    const l = lines()[n], word = l.words[i];
    if (word.w !== "add") return view.enter(target(n, i));
    const free = missing(l.row); if (free.length === 1) return view.ask({ kind: "cell", row: l.row.id, column: free[0] });
    setAdding(`${l.row.id}:${count(l.row)}`); put(n, i); root.querySelector("[data-cur]").focus();
  };
  const back = () => queueMicrotask(() => root.querySelector("[data-cur]")?.focus());
  /** The number that he typed goes into its word. */
  const commit = () => {
    const got = edit(); if (!got) return; setEdit(null);
    const { row, w, text } = got, v = Number(text); if (!text.trim() || Number.isNaN(v)) return;
    const pct = Math.max(0, Math.min(100, v)), here = view.at();
    if (w === "speed") { if (v > 0) e.tune(here, row.keys, { beats: fxIn(row.part)[1].shape === "Strobe" ? 1 / v : v }); }
    else if (w === "size" || w === "spread") e.tune(here, row.keys, { [w]: pct });
    else if (w === "Intensity") e.setIntensity(here, row.keys, pct);
    else e.setPosition(here, row.keys, w === "pan" ? pct : undefined, w === "tilt" ? pct : undefined);
  };
  const keys = (ev) => {
    const { n, i } = at(), l = lines()[n], word = l.words[i], plain = !ev.metaKey && !ev.ctrlKey && !ev.altKey;
    if (l.kind === "row" && NUMBERS.includes(word.w) && plain && /^[\d.]$/.test(ev.key)) setEdit({ k: `${n}:${i}`, row: l.row, w: word.w, text: ev.key });
    else if (ev.key === "Enter") act(n, i);
    // Backspace removes a value or a set. On a setting of an FX and on "+" it has nothing to remove.
    else if ((ev.key === "Backspace" || ev.key === "Delete") && ["speed", "size", "spread", "add"].includes(word.w)) return ev.preventDefault();
    else return view.keys(ev, target(), move);
    ev.preventDefault(); ev.stopPropagation();
  };
  const spot = (n, i) => { const mine = () => at().n === n && at().i === i; return { role: "gridcell", tabindex: -1, "data-k": `${n}:${i}`, get "data-cur"() { return mine() ? "" : undefined; }, get "data-item"() { return mine() ? "now" : ""; },
    onClick: () => { go(n, i); want = lines()[n].words[i]; if (lines()[n].kind !== "below") act(n, i); } }; };
  const focus = (ev) => { const k = ev.target.closest("[data-k]")?.dataset.k; if (!k) return; const [n, i] = k.split(":"); put(Number(n), Number(i)); };
  /** At a value: what wins over it, or what it wins over. */
  const fate = (row, column) => { const got = contents().fate(row, column), other = (x) => says(x.cell) !== says(row.cells[column]); return { lost: got.lost.find(other), over: got.over.filter(other) }; };
  const why = createMemo(() => {
    const l = lines()[at().n], column = l.words[at().i].column; if (!l.row || !column) return "";
    const f = contents().fate(l.row, column), from = l.x ? l.x.stack.name : "this cue";
    if (!l.row.cells[column] && !f.over.length) return `${l.row.who}, ${column}: ${from} sets no value.`;
    return [`${l.row.who}, ${column}: ${says(l.row.cells[column])} from ${from}.`, ...f.lost.map((x) => `${x.name} wins with ${says(x.cell)}${x.all ? "" : ` on ${nameOf(x.fixtures)}`}.`), ...f.over.map((x) => `It wins over ${x.name} (${says(x.cell)}).`)].join(" ");
  });
  /** The text of 1 word. */
  const Word = (q) => {
    const cell = () => q.row.cells[q.word.column], fx = () => fxIn(q.row.part)[1];
    const text = () => { const w = q.word.w; return w === "who" ? q.row.who : w === "add" ? "+" : w.startsWith("new ") ? `+ ${q.word.column}` : w === "fx" || w === "pan" ? cell().text : w === "speed" || w === "tilt" ? cell().sub : w === "size" || w === "spread" ? `${w} ${fx()[w]}` : [cell().text, cell().sub].filter(Boolean).join(", "); };
    // The fate of a column is at its first word: the FX, the value, or Pan.
    const f = createMemo(() => (q.word.column && !q.word.w.startsWith("new ") && !["speed", "size", "spread", "tilt"].includes(q.word.w) ? fate(q.row, q.word.column) : null));
    return (<>
      <Show when={q.word.w === "fx"}><em>FX</em><FxPicture row={q.row} cell={cell()} /></Show>
      <Show when={q.word.w === "Colour"}><i style={{ "--own": cell()?.rgb }} /></Show>
      <b>{text()}</b>
      <Show when={f()?.lost}>{(x) => <small class="st-lost" data-all={x().all ? "" : undefined} title={`${x().name} wins: ${says(x().cell)}`}>{x().cell.text} wins{x().all ? "" : " on some"}</small>}</Show>
      <Show when={!f()?.lost && f()?.over[0]}>{(x) => <small title={f().over.map((o) => `Wins over ${o.name}: ${says(o.cell)}`).join(". ")}>over <s>{x().cell.text}</s></small>}</Show>
    </>);
  };
  const label = (row, word) => (word.w === "who" ? `Fixtures: ${row.who}` : `${word.w === "add" ? "Add a value" : word.w} of ${row.who}`);
  const Sentence = (q) => <div class="st-text"><Index each={q.line().words}>{(word, i) => <span class="st-part">
    <div class="st-word" {...spot(q.n, i)} data-w={word().w} data-fx={word().column && q.line().row.cells[word().column]?.fx && !word().w.startsWith("new ") ? "" : undefined} data-more={word().w === "add" || word().w.startsWith("new ") ? "" : undefined} aria-label={label(q.line().row, word())}>
      <Show when={edit()?.k === `${q.n}:${i}`} fallback={<Word row={q.line().row} word={word()} />}>
        <input aria-label={`${word().w} of ${q.line().row.who}`} inputmode="decimal" value={edit().text} ref={(el) => queueMicrotask(() => { el.focus(); el.setSelectionRange(99, 99); })} onClick={(ev) => ev.stopPropagation()}
          onInput={(ev) => setEdit({ ...edit(), text: ev.currentTarget.value })} onBlur={commit} on:keydown={(ev) => { ev.stopPropagation(); if (ev.key === "Enter" || ev.key === "Tab") commit(); else if (ev.key === "Escape") setEdit(null); else return; ev.preventDefault(); back(); }} />
      </Show>
    </div>{i === 0 ? ":" : word().w === "add" || word().w.startsWith("new ") || i >= q.line().words.length - 1 || q.line().words[i + 1].w === "add" || q.line().words[i + 1].w.startsWith("new ") ? "" : ","}</span>}</Index></div>;
  const Tool = (q) => <button type="button" tabindex="-1" aria-label={q.label} title={q.title} onClick={() => q.run()}><svg viewBox="0 0 16 16" aria-hidden="true"><path d={q.d} /></svg></button>;
  const Row = (q) => <div class="st-row" role="row" data-row={q.line().kind === "row" ? q.line().row.id : undefined} data-below={q.line().kind === "below" ? "" : undefined} data-on={at().n === q.n ? "" : undefined}>
    <Sentence line={q.line} n={q.n} />
    <Show when={q.line().kind === "row"}><span class="st-tools"><Tool label={`Copy ${q.line().row.who}`} title="Copy this set (Command C)" d="M5 5h8v9H5zM3 11V2h8" run={() => e.copyRow(view.at(), q.line().row)} /><Tool label={`Remove ${q.line().row.who}`} title="Remove this set (Backspace)" d="M4 4l8 8M12 4l-8 8" run={() => e.removeRow(view.at(), q.line().row.keys)} /></span></Show>
  </div>;
  const own = createMemo(() => lines().filter((l) => l.kind === "row")), below = () => contents().played;
  /** The number of the first line of the block of each cue stack. */
  const first = (i) => own().length + 1 + below().slice(0, i).reduce((n, x) => n + 1 + x.rows.length, 0);
  const howSays = (x, w) => (w === "advance" ? x.how.advance ?? ADVANCE[0] : w === "order" ? orderSays(x.how.order ?? "Loop") : `at the end: ${x.how.end ?? ENDS[0]}`);
  const Stack = (q) => <div class="st-row st-stack" role="row"><div class="st-text">
    <span class="st-part"><div class="st-word" {...spot(q.n, 0)} data-w="stack" aria-label={`Plays the cue stack ${q.x.stack.name}. Press to open it`}><b>Plays {q.x.stack.name} ›</b></div>:</span>
    <Index each={lines()[q.n]?.words.slice(1)}>{(word, i) => <span class="st-part"><div class="st-word" {...spot(q.n, i + 1)} data-w={word().w} aria-label={`${word().w} of ${q.x.stack.name} in this cue`}><b>{howSays(q.x, word().w)}</b></div>{i < lines()[q.n].words.length - 2 ? "," : ""}</span>}</Index>
  </div><span class="st-tools"><Tool label={`Take ${q.x.stack.name} out`} title="Take it out of this cue (Backspace)" d="M4 4l8 8M12 4l-8 8" run={() => e.removePlay(view.at(), q.x.stack.id)} /></span></div>;
  const hint = () => { const l = lines()[at().n], w = l.words[at().i].w;
    return l.kind === "below" ? "inside" : l.kind === "add" ? "add" : l.kind === "stack" ? (w === "who" ? "stack" : "how") : w === "who" ? "who" : w === "fx" ? "fx" : w === "add" || w.startsWith("new ") ? "more" : NUMBERS.includes(w) ? "number" : "value"; };
  return (
    <div class="st-root" role="grid" aria-label="Contents of the cue" ref={root} on:keydown={keys} on:focusin={focus}>
      <div class="st-scroll">
        <Index each={own()}>{(l, n) => <Row line={l} n={n} />}</Index>
        <div class="st-row st-add" role="row"><div class="st-word" {...spot(own().length, 0)} data-w="who">+ Add fixtures or a cue stack</div><Show when={e.clip()}>{(c) => <button type="button" class="b-small" tabindex="-1" onClick={() => e.pasteRow(view.at())}>Paste {c().who}</button>}</Show></div>
        <Index each={below()}>{(x, i) => <div class="st-block" style={{ "--depth": x().depth }}>
          <Stack x={x()} n={first(i)} />
          <p class="st-now">Cue {x().index + 1} of {x().stack.cues.length}, {x().cue.name}</p>
          <Index each={lines().slice(first(i) + 1, first(i) + 1 + x().rows.length)}>{(l, j) => <Row line={l} n={first(i) + 1 + j} />}</Index>
        </div>}</Index>
      </div>
      <Show when={why()}><p class="cc-why">{why()}</p></Show>
      <KeyLine of={KEYS[hint()]} />
    </div>
  );
}
