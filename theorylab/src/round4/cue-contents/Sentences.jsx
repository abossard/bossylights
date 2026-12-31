// B, Sentences: the cue reads as lines, for example "Sharpys: Sparkle, 1 beat". Each word is a field that he changes in its place.
// Above the lines is the strip with all fixtures. A narrow widget of the Table shows these lines too, with no strip.
import { createMemo, createSignal, Index, Show } from "solid-js";
import { fxStart, lettersOf } from "../model.js";
import { cellSays, columnOf, fxIn, lampsOf } from "./model.js";
import * as e from "./edits.js";
import { idsOf, useLines } from "./lines.js";
import { COPY, CROSS, Fate, FxPicture, KeyLine, StackLine, stackWords, Tool } from "./parts.jsx";
import { lampSays, Strip, stripOf } from "./Strip.jsx";
import "./sentences.css";

const ORDER = ["Colour", "Intensity", "Position", "Beam"];
/** The columns with no value that a fixture of this row can take. */
const missing = (row) => ORDER.filter((c) => !row.cells[c] && lampsOf(e.rig, row.keys).some((f) => lettersOf(f).some((l) => columnOf(l) === c)));
const count = (row) => ORDER.filter((c) => row.cells[c]).length;
/** The words of 1 row, after its fixtures: the FX with its settings, then each fixed value. `w` says which field it is. */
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
/** Is this a word that adds a value? */
const more = (word) => word.w === "add" || word.w.startsWith("new ");

export function Sentences(p) {
  const view = p.view, contents = view.contents; let root;
  /** The row whose "+" he opened, and how many values it had then. */
  const [adding, setAdding] = createSignal("");
  const groups = createMemo(() => (p.strip ? stripOf() : [])), lamps = createMemo(() => groups().flatMap((g) => g.lamps.map((f) => f.id)));
  const lines = createMemo(() => {
    const c = contents(), strip = lamps().length ? [{ kind: "strip", id: "strip", words: lamps().map((id) => ({ w: String(id) })) }] : [];
    const own = c.rows.map((row) => ({ kind: "row", id: row.id, row, words: wordsOf(row, adding() === `${row.id}:${count(row)}`) }));
    return [...strip, ...own, { kind: "add", id: "add", words: [{ w: "who" }] }, ...c.played.flatMap((x) => [{ kind: "stack", id: `s${x.stack.id}`, x, words: stackWords(x) },
      ...x.rows.map((row) => ({ kind: "below", id: `b${x.stack.id}.${row.id}`, x, row, words: wordsOf(row) }))])];
  });
  /** Enter or a press on a word. "+" shows the columns that have no value. */
  const act = (n, i, target) => {
    const l = lines()[n], word = l.words[i];
    if (word.w !== "add") return view.enter(target);
    const free = missing(l.row); if (free.length === 1) return view.ask({ kind: "cell", row: l.row.id, column: free[0] });
    setAdding(`${l.row.id}:${count(l.row)}`); queueMicrotask(() => root.querySelector("[data-cur]")?.focus());
  };
  const L = useLines(view, lines, () => root, act);
  const line = () => lines()[L.at().n], lamp = () => (line().kind === "strip" ? Number(line().words[L.at().i].w) : undefined);
  // The strip marks the fixtures of the line that he points at, else of the line of the keys.
  const [over, setOver] = createSignal(null), [inside, setInside] = createSignal(false);
  const marked = () => { const l = lines()[over() ?? (inside() ? L.at().n : -1)]; return l?.row ? idsOf(l.row) : null; };
  const has = (row) => lamp() !== undefined && idsOf(row).includes(lamp());

  /** The text of 1 word. */
  const Word = (q) => {
    const cell = () => q.row.cells[q.word.column], fx = () => fxIn(q.row.part)[1];
    const text = () => { const w = q.word.w; return w === "who" ? q.row.who : w === "add" ? "+" : w.startsWith("new ") ? `+ ${q.word.column}` : w === "fx" || w === "pan" ? cell().text : w === "speed" || w === "tilt" ? cell().sub : w === "size" || w === "spread" ? `${w} ${fx()[w]}` : [cell().text, cell().sub].filter(Boolean).join(", "); };
    // What wins is said at the first word of a column: the FX, the value, or Pan.
    const first = () => q.word.column && !more(q.word) && !["speed", "size", "spread", "tilt"].includes(q.word.w);
    return (<>
      <Show when={q.word.w === "fx"}><em>FX</em><FxPicture row={q.row} cell={cell()} /></Show>
      <Show when={q.word.w === "Colour"}><i style={{ "--own": cell()?.rgb }} /></Show>
      <b>{text()}</b>
      <Show when={first()}><Fate contents={contents()} row={q.row} column={q.word.column} /></Show>
    </>);
  };
  const label = (row, word) => (word.w === "who" ? `Fixtures: ${row.who}` : more(word) ? `Add a value to ${row.who}` : `${word.column === word.w ? word.w : `${word.w} of the ${word.column}`} of ${row.who}: ${cellSays(row.cells[word.column])}`);
  const Row = (q) => {
    const words = () => q.line().words, comma = (i) => !more(words()[i]) && i < words().length - 1 && !more(words()[i + 1]);
    return (<div class="st-row" role="row" data-line={q.n()} data-row={q.line().kind === "row" ? q.line().row.id : undefined} data-below={q.line().kind === "below" ? "" : undefined} data-on={L.at().n === q.n() || has(q.line().row) ? "" : undefined} data-goal={L.goal(q.line().id) ? "" : undefined} onPointerEnter={() => setOver(q.n())} onPointerLeave={() => setOver(null)}>
      <div class="st-text"><Index each={words()}>{(word, i) => <span class="st-part">
        <div class="st-word" {...L.spot(q.n, i)} data-w={word().w} data-fx={word().column && q.line().row.cells[word().column]?.fx && !more(word()) ? "" : undefined} data-more={more(word()) ? "" : undefined} aria-label={label(q.line().row, word())}><Word row={q.line().row} word={word()} /></div>
        {i === 0 ? ":" : comma(i) ? "," : ""}</span>}</Index></div>
      <Show when={q.line().kind === "row"}><span class="st-tools"><Tool label={`Copy ${q.line().row.who}`} title="Copy this row (Command C)" d={COPY} run={() => e.copyRow(view.at(), q.line().row)} /><Tool label={`Remove ${q.line().row.who}`} title="Remove this row (Backspace)" d={CROSS} run={() => e.removeRow(view.at(), q.line().row.keys)} /></span></Show>
    </div>);
  };
  const own = createMemo(() => lines().filter((l) => l.kind === "row")), below = () => contents().played;
  const says = () => L.movingSays() || (lamp() === undefined ? "" : lampSays(contents(), lamp()));
  return (
    <div class="st-root" role="grid" aria-label="Contents of the cue" ref={root} on:keydown={L.keys} on:focusin={(ev) => { setInside(true); L.focus(ev); }} on:focusout={(ev) => { if (!root.contains(ev.relatedTarget)) setInside(false); }}>
      <Show when={p.strip}><Strip view={view} L={L} groups={groups()} lamps={lamps()} marked={marked} /></Show>
      <div class="st-scroll">
        <Index each={own()}>{(l, i) => <Row line={l} n={() => L.no(l().id)} />}</Index>
        <div class="st-row st-add" role="row" data-line={L.no("add")} data-goal={L.goal("add") ? "" : undefined}><div class="st-word" {...L.spot(() => L.no("add"), 0)} data-w="who">+ Add fixtures or a cue stack</div><Show when={e.clip()}>{(c) => <button type="button" class="b-small" tabindex="-1" onClick={() => e.pasteRow(view.at())}>Paste {c().who}</button>}</Show></div>
        <Index each={below()}>{(x) => { const first = () => L.no(`s${x().stack.id}`); return (<div class="st-block" style={{ "--depth": x().depth }}>
          <StackLine n={first} x={x()} on={L.at().n === first()} spot={L.spot} remove={() => e.removePlay(view.at(), x().stack.id)} />
          <Index each={x().rows}>{(row, j) => <Row line={() => lines()[first() + 1 + j]} n={() => first() + 1 + j} />}</Index>
        </div>); }}</Index>
      </div>
      <Show when={says()}><p class="cc-why" role="status">{says()}</p></Show>
      <KeyLine of={L.hint()} />
    </div>
  );
}
