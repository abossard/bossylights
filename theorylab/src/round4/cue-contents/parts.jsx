// The small parts that the 5 versions share: the value or FX of a cell, who it is for, the line of keys, the list of choices and the settings of a place.
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { Canvas } from "../Picture.jsx";
import { draw } from "../Shapes.jsx";
import { bring, Choice } from "../parts.jsx";
import { clock } from "../store.js";
import { colourOf, valueIn } from "../model.js";
import { ADVANCE, ENDS, lampsOf, ORDERS, orderSays } from "./model.js";
import { rig } from "./edits.js";
import { choicesOf, titleOf } from "./choices.js";

/** The colour of each fixture of a row, for the picture of its FX. At most 12. */
function headsIn(row) {
  const all = lampsOf(rig, row.keys).map((f) => { const c = colourOf(row.thing, (l) => (l === "d" ? 100 : valueIn(row.thing, row.part, l))), top = Math.max(...c); return top > 0.05 ? c.map((v) => v / top) : null; });
  const list = all.length > 1 ? all : Array.from({ length: 4 }, () => all[0] ?? null); return list.length <= 12 ? list : list.slice(0, 12);
}
/** The moving picture of the FX of a row. */
export const FxPicture = (p) => { const heads = createMemo(() => headsIn(p.row)); return <Canvas class="cc-fx" moves={() => true} draw={(c, w, h) => draw(c, w, h, p.cell.column, p.cell.fx[1], clock.beats, false, heads())} />; };
/** What a row does in 1 column: a fixed value with its picture, or the FX with its moving picture. */
export function Chip(p) {
  const c = () => p.cell;
  return (<Show when={c()} fallback={<span class="cc-none" aria-label="No value">·</span>}><span class="cc-chip" data-fx={c().fx ? "" : undefined} data-column={c().column}>
    <Show when={c().fx} fallback={<i class="cc-pic" style={{ "--own": c().rgb, "--level": `${c().level ?? 0}%`, "--x": `${c().at?.[0] ?? 0}%`, "--y": `${100 - (c().at?.[1] ?? 0)}%` }} />}><FxPicture row={p.row} cell={c()} /></Show>
    <b><Show when={c().fx}><em>FX</em> </Show>{c().text}</b><Show when={c().sub}><small>{c().sub}</small></Show></span></Show>);
}
/** Who a row is for: the names, and how many fixtures. */
export const Who = (p) => { const n = () => lampsOf(rig, p.row.keys).filter((f) => !f.group).length; return <span class="cc-who"><b>{p.row.who}</b><small>{n() === 0 ? "no fixtures yet" : n() === 1 ? "1 fixture" : `${n()} fixtures`}</small></span>; };
/** The keys that work at this place: [[key, what it does]]. */
export const KeyLine = (p) => <p class="cc-keys" aria-label="Keys here"><For each={p.of}>{([key, what]) => <span><kbd>{key}</kbd> {what}</span>}</For></p>;
/** How a button, or a cue, plays a cue stack. `of`: { advance, order, end }, `set(part)`. */
export const How = (p) => (<>
  <Choice short label="Advance" options={ADVANCE} picked={p.of.advance ?? ADVANCE[0]} onPick={(advance) => p.set({ advance })} />
  <Choice short label="Order" options={ORDERS} says={orderSays} picked={p.of.order ?? ORDERS[0]} onPick={(order) => p.set({ order })} />
  <Show when={p.of.order === "One time"}><Choice short label="At the end" options={ENDS} picked={p.of.end ?? ENDS[0]} onPick={(end) => p.set({ end })} /></Show>
</>);

/** The list of choices at the bottom of the contents. The arrows move, Enter takes the marked one, Escape closes. Typing narrows the list. */
export function Finder(p) {
  let box, input; const [text, setText] = createSignal(p.request.text ?? ""), [mark, setMark] = createSignal(0);
  const list = createMemo(() => choicesOf(p.view, p.request, text())), title = () => titleOf(p.view, p.request);
  const sections = createMemo(() => { const by = new Map(); list().forEach((o, i) => { if (!by.has(o.section)) by.set(o.section, []); by.get(o.section).push([o, i]); }); return [...by]; });
  // Without a typed text, the mark is on the value of now.
  createEffect(() => { const now = text() ? 0 : list().findIndex((o) => o.on); setMark(Math.max(0, now)); });
  createEffect(() => { p.request; setText(p.request.text ?? ""); queueMicrotask(() => { input.focus(); input.setSelectionRange(99, 99); }); });
  /** A choice closes the list. A list that he opened with no typing stays open for a choice that he can make again, such as 1 more fixture. */
  const pick = (o) => { if (!o) return; const typed = !!text(); o.run(); if (!o.keep || typed) return p.onClose(); input.focus(); };
  const show1 = () => bring(box?.querySelector(".cc-options"), box?.querySelector("[data-mark]"));
  /** Left and right go through the list, up and down to the nearest choice of the line above or below. */
  const move = (key) => {
    const all = [...box.querySelectorAll("button[data-i]")], here = all.find((x) => x.hasAttribute("data-mark")); if (!here) return;
    if (key === "ArrowLeft" || key === "ArrowRight") setMark((i) => Math.max(0, Math.min(list().length - 1, i + (key === "ArrowLeft" ? -1 : 1))));
    else { const from = here.getBoundingClientRect(), way = key === "ArrowUp" ? -1 : 1, far = (x) => { const to = x.getBoundingClientRect(), down = (to.top - from.top) * way; return down > 4 ? down * 100 + Math.abs(to.left - from.left) : Infinity; }, best = all.map((x) => [far(x), x]).filter(([n]) => n < Infinity).sort((a, b) => a[0] - b[0])[0]; if (best) setMark(Number(best[1].dataset.i)); }
    queueMicrotask(show1);
  };
  const key = (e) => {
    e.stopPropagation();
    if (/^Arrow/.test(e.key)) move(e.key); else if (e.key === "Enter") pick(list()[mark()]); else if (e.key === "Escape" || (e.key === "Backspace" && !text() && !p.request.text)) p.onClose(); else if (e.key === "Tab") setMark((i) => (i + (e.shiftKey ? list().length - 1 : 1)) % list().length); else return;
    e.preventDefault();
  };
  createEffect(() => { if (!title()) p.onClose(); });
  return (<div class="cc-finder" role="dialog" aria-label={title()} ref={box} on:keydown={key}>
    <header><b>{title()}</b><input ref={input} type="text" value={text()} placeholder="Type a name or a number" aria-label="Search" onInput={(e) => setText(e.currentTarget.value)} /><button type="button" class="b-small" tabindex="-1" onClick={() => p.onClose()}>Close</button></header>
    <div class="cc-options"><For each={sections()}>{([name, options]) => <section><h5>{name}</h5><div><For each={options}>{([o, i]) => <button type="button" tabindex="-1" data-i={i} data-mark={mark() === i ? "" : undefined} aria-pressed={!!o.on} aria-disabled={o.off ? "true" : undefined} title={o.sub} style={o.swatch ? { "--own": o.swatch } : undefined} data-swatch={o.swatch ? "" : undefined} onClick={() => pick(o)}><b>{o.label}</b><Show when={o.sub && o.sub !== "FX"}><small>{o.sub}</small></Show></button>}</For></div></section>}</For>
      <Show when={!list().length}><p class="b-none">Nothing has "{text()}".</p></Show></div>
  </div>);
}
