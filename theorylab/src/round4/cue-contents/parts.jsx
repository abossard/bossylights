// The small parts of the contents of a cue: a value or FX, who a row is for, a cue stack inside, the line of keys, the list of choices and the settings of a place.
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { Canvas } from "../Picture.jsx";
import { draw } from "../Shapes.jsx";
import { bring, Choice } from "../parts.jsx";
import { clock } from "../store.js";
import { colourOf, nameOf, valueIn } from "../model.js";
import { ADVANCE, cellSays, ENDS, lampsOf, ORDERS, winsOver } from "./model.js";
import { rig, setTried, trial } from "./edits.js";
import { choicesOf, titleOf } from "./choices.js";

/** The colour of each fixture of a row, for the picture of its FX. At most 12. */
function headsIn(row) {
  const all = lampsOf(rig, row.keys).map((f) => { const c = colourOf(row.thing, (l) => (l === "d" ? 100 : valueIn(row.thing, row.part, l))), top = Math.max(...c); return top > 0.05 ? c.map((v) => v / top) : null; });
  const list = all.length > 1 ? all : Array.from({ length: 4 }, () => all[0] ?? null); return list.length <= 12 ? list : list.slice(0, 12);
}
/** The moving picture of the FX of a row. */
export const FxPicture = (p) => { const heads = createMemo(() => headsIn(p.row)); return <Canvas class="cc-fx" moves={() => true} draw={(c, w, h) => draw(c, w, h, p.cell.column, p.cell.fx[1], clock.beats, false, heads())} />; };
/** What a row does in 1 column: a fixed value with its picture, or the FX with its moving picture and its speed. */
export function Chip(p) {
  const c = () => p.cell;
  return (<Show when={c()} fallback={<span class="cc-none" aria-label="No value">·</span>}><span class="cc-chip" data-fx={c().fx ? "" : undefined} data-column={c().column}>
    <Show when={c().fx} fallback={<i class="cc-pic" style={{ "--own": c().rgb, "--level": `${c().level ?? 0}%`, "--x": `${c().at?.[0] ?? 0}%`, "--y": `${100 - (c().at?.[1] ?? 0)}%` }} />}><FxPicture row={p.row} cell={c()} /></Show>
    <b>{c().text}</b><Show when={c().sub}><small>{c().sub}</small></Show></span></Show>);
}
/** At a value: that it wins over a row below, or that a row above wins over it, and on which fixtures. */
export const fateOf = (contents, row, column) => { const got = contents.fate(row, column), mine = row.cells[column]; return { lost: got.lost.filter((x) => cellSays(x.cell) !== cellSays(mine)), over: got.over.filter((x) => winsOver(mine, x.cell)) }; };
/** `part`: "lost" or "over" shows only that one. */
export function Fate(p) {
  const f = createMemo(() => fateOf(p.contents, p.row, p.column));
  return (<>
    <Show when={p.part !== "over"}><For each={f().lost}>{(x) => <small class="cc-lost" style={p.style} data-all={x.all ? "" : undefined} title={`${x.name} wins: ${cellSays(x.cell)}`}>{x.cell.text} wins on {nameOf(x.fixtures)}</small>}</For></Show>
    <Show when={p.part !== "lost" && !f().lost.length && f().over[0]}>{(x) => <small class="cc-over" title={f().over.map((o) => `Wins over ${o.name}: ${cellSays(o.cell)}`).join(". ")}>over {x().cell.text}</small>}</Show>
  </>);
}
/** How many fixtures a row is for. */
export const Who = (p) => { const n = () => lampsOf(rig, p.row.keys).filter((f) => !f.group).length; return <span class="cc-who"><b>{p.row.who}</b><Show when={!n()}><small>no fixtures yet</small></Show></span>; };
/** A button with a sign for the mouse. The keys do the same on the line. */
export const Tool = (p) => <button type="button" class="cc-tool" tabindex="-1" aria-label={p.label} title={p.title} onClick={(ev) => { ev.stopPropagation(); p.run(); }}><svg viewBox="0 0 16 16" aria-hidden="true"><path d={p.d} /></svg></button>;
export const COPY = "M5 5h8v9H5zM3 11V2h8", CROSS = "M4 4l8 8M12 4l-8 8";
/** The keys that work at this place: [[key, what it does]]. */
export const KeyLine = (p) => <p class="cc-keys" aria-label="Keys here"><span class="cc-enter"><kbd>→</kbd> from the cue list to here</span><For each={p.of}>{([key, what]) => <span><kbd>{key}</kbd> {what}</span>}</For></p>;
/** How a button, or a cue, plays a cue stack. `of`: { advance, order, end }, `set(part)`. */
export const How = (p) => (<>
  <Choice short label="Advance" options={ADVANCE} picked={p.of.advance ?? ADVANCE[0]} onPick={(advance) => p.set({ advance })} />
  <Choice short label="Order" options={ORDERS} picked={p.of.order ?? ORDERS[0]} onPick={(order) => p.set({ order })} />
  <Show when={p.of.order === "Once"}><Choice short label="At the end" options={ENDS} picked={p.of.end ?? ENDS[0]} onPick={(end) => p.set({ end })} /></Show>
</>);
/** The words of the line of a cue stack that the cue plays. */
export const stackWords = (x) => [{ w: "who" }, { w: "advance" }, { w: "order" }, ...(x.how.order === "Once" ? [{ w: "end" }] : [])];
const HOW = { advance: ["Advance", (how) => how.advance ?? ADVANCE[0]], order: ["Order", (how) => how.order ?? ORDERS[0]], end: ["At the end", (how) => how.end ?? ENDS[0]] };
/** The 1 line of a cue stack that the cue plays: its cue of now, how it goes on in this cue, Open and take out. `n()`: its line, `spot(n, i)`: from useLines. */
export const StackLine = (p) => (
  <div class="cc-stack" role="row" data-line={p.n()} data-on={p.on ? "" : undefined}>
    <div class="cc-word cc-plays" {...p.spot(p.n, 0)} title={`Cue ${p.x.index + 1} is ${p.x.cue.name}`} aria-label={`Plays the cue stack ${p.x.stack.name}. Press to open it`}><b>Plays {p.x.stack.name}, cue {p.x.index + 1} of {p.x.stack.cues.length}</b><span class="cc-open">Open ›</span></div>
    <For each={stackWords(p.x).slice(1).map((x) => x.w)}>{(w, i) => <div class="cc-word cc-how" {...p.spot(p.n, i() + 1)} aria-label={`${HOW[w][0]} of ${p.x.stack.name} in this cue: ${HOW[w][1](p.x.how)}`}><small>{HOW[w][0]}</small><b>{HOW[w][1](p.x.how)}</b></div>}</For>
    <Tool label={`Take ${p.x.stack.name} out`} title="Take it out of this cue (Backspace)" d={CROSS} run={p.remove} />
  </div>);

/** The list of choices beside a value. The arrows move, Enter takes the marked one, Escape closes. Typing narrows the list.
 *  While he goes through them, Preview shows the cue with the marked one, and the show does not change. */
export function Finder(p) {
  let box, input; const [text, setText] = createSignal(p.request.text ?? ""), [mark, setMark] = createSignal(0), [looks, setLooks] = createSignal(!!p.request.text);
  const list = createMemo(() => choicesOf(p.view, p.request, text())), title = () => titleOf(p.view, p.request);
  const sections = createMemo(() => { const by = new Map(); list().forEach((o, i) => { if (!by.has(o.section)) by.set(o.section, []); by.get(o.section).push([o, i]); }); return [...by]; });
  // Without a typed text, the mark is on the value of now.
  createEffect(() => { const now = text() ? 0 : list().findIndex((o) => o.on); setMark(Math.max(0, now)); });
  createEffect(() => { const o = list()[mark()]; setTried(looks() && o && !o.off && !o.goes ? trial(o.run) : null); });
  onCleanup(() => setTried(null));
  createEffect(() => { p.request; setText(p.request.text ?? ""); queueMicrotask(() => { input.focus(); input.setSelectionRange(99, 99); }); });
  /** A choice closes the list. A list that he opened with no typing stays open for a choice that he can make again, such as 1 more fixture. */
  const pick = (o) => { if (!o) return; const typed = !!text(); setTried(null); setLooks(false); o.run(); if (!o.keep || typed) return p.onClose(!!o.used || p.request.kind === "add"); input.focus(); };
  const show1 = () => bring(box?.querySelector(".cc-options"), box?.querySelector("[data-mark]"));
  /** Left and right go through the list, up and down to the nearest choice of the line above or below. */
  const move = (key) => {
    const all = [...box.querySelectorAll("button[data-i]")], here = all.find((x) => x.hasAttribute("data-mark")); if (!here) return;
    setLooks(true);
    if (key === "ArrowLeft" || key === "ArrowRight") setMark((i) => Math.max(0, Math.min(list().length - 1, i + (key === "ArrowLeft" ? -1 : 1))));
    else { const from = here.getBoundingClientRect(), way = key === "ArrowUp" ? -1 : 1, far = (x) => { const to = x.getBoundingClientRect(), down = (to.top - from.top) * way; return down > 4 ? down * 100 + Math.abs(to.left - from.left) : Infinity; }, best = all.map((x) => [far(x), x]).filter(([n]) => n < Infinity).sort((a, b) => a[0] - b[0])[0]; if (best) setMark(Number(best[1].dataset.i)); }
    queueMicrotask(show1);
  };
  const key = (e) => {
    e.stopPropagation();
    if (/^Arrow/.test(e.key)) move(e.key); else if (e.key === "Enter") pick(list()[mark()]); else if (e.key === "Escape" || (e.key === "Backspace" && !text() && !p.request.text)) p.onClose(); else if (e.key === "Tab") { setLooks(true); setMark((i) => (i + (e.shiftKey ? list().length - 1 : 1)) % list().length); } else return;
    e.preventDefault();
  };
  createEffect(() => { if (!title()) p.onClose(); });
  return (<div class="cc-finder" role="dialog" aria-label={title()} ref={box} on:keydown={key}>
    <header><b>{title()}</b><input ref={input} type="text" value={text()} placeholder="Type a name or a number" aria-label="Search" onInput={(e) => { setLooks(true); setText(e.currentTarget.value); }} /><button type="button" class="b-small" tabindex="-1" onClick={() => p.onClose()}>Close</button></header>
    <div class="cc-options"><For each={sections()}>{([name, options]) => <section><h5>{name}</h5><div><For each={options}>{([o, i]) => <button type="button" tabindex="-1" data-i={i} data-mark={mark() === i ? "" : undefined} aria-pressed={!!o.on} aria-disabled={o.off ? "true" : undefined} title={o.sub} style={o.swatch ? { "--own": o.swatch } : undefined} data-swatch={o.swatch ? "" : undefined} onPointerEnter={() => { setLooks(true); setMark(i); }} onClick={() => pick(o)}><b>{o.label}</b><Show when={o.sub && o.sub !== "FX"}><small>{o.sub}</small></Show></button>}</For></div></section>}</For>
      <Show when={!list().length}><p class="b-none">Nothing has "{text()}".</p></Show></div>
  </div>);
}
