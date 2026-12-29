// The page of buttons, as large as the pads of the controller. A press plays at once, a right press selects and plays nothing.
import { For, onMount, Show } from "solid-js";
import { Edit, First } from "./parts.jsx";
import { css, inkOn, stripes } from "./model.js";
import { addPage, cellOf, CELLS, choose, cover, fillPage, goalCue, newCue, plays, pressDown, pressOf, renamePage, s, set, setLevel, show, stackOf, thing } from "./store.js";

/** The colour that he gave the button, else the colours of the cue that plays, or of the first cue. */
export const lookOf = (x) => { const own = cellOf(x.id)?.tint; if (own) return [own]; const c = x.cues[plays(x.id)?.cue ?? 0]; return stripes(c.values, thing); };
export const paint = (list) => (list.length > 1 ? `linear-gradient(90deg, ${list.map((c, i) => `${css(c)} ${(i / list.length) * 100}% ${((i + 1) / list.length) * 100}%`).join(", ")})` : list.length ? css(list[0]) : "#6d7f92");
/** The name of a new cue stack, open at the first press on an empty place. So letters that he types are a name and never keys of the desk. */
function NewName() {
  let box; onMount(() => box.focus());
  return <input ref={box} class="b-new-name" placeholder="Name" aria-label="Name of a new cue stack" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === "Enter") { const name = box.value.trim(); box.blur(); newCue(name); } if (e.key === "Escape") choose(null); if (e.key === " " && !box.value) e.preventDefault(); }} />;
}
function Cell(p) {
  const c = () => show.pages[s.page]?.cells[p.n], x = () => c() && stackOf(c().stack), on = () => x() && plays(x().id), fader = () => x() && pressOf(c()) === "Fader", look = () => lookOf(x());
  const says = () => (s.lift === p.n ? "Moving" : s.record ? (s.record === "replace" ? `Replace cue ${goalCue(x()) + 1}` : `Add cue ${x().cues.length + 1}`) : fader() ? `${x().level}` : [x().cues.length > 1 && `${on() ? on().cue + 1 : "–"} of ${x().cues.length}`, pressOf(c()) === "Flash" && "Flash"].filter(Boolean).join(" · "));
  const down = (e) => {
    if (e.button === 2) return s.record || choose(p.n); if (e.button) return; e.currentTarget.releasePointerCapture?.(e.pointerId); pressDown(p.n); if (!fader() || s.record) return;
    // The full button is the fader: a drag moves the level by its way.
    const box = e.currentTarget, from = e.clientX, id = x().id, was = plays(id) ? x().level : 0; box.setPointerCapture(e.pointerId);
    const move = (m) => setLevel(id, Math.round(Math.max(0, Math.min(100, was + ((m.clientX - from) / box.clientWidth) * 100)))), up = () => { box.removeEventListener("pointermove", move); box.removeEventListener("pointerup", up); };
    box.addEventListener("pointermove", move); box.addEventListener("pointerup", up);
  };
  return (
    <div class="b-cell" data-cell={p.n} data-set={x() ? "" : undefined} data-on={on() ? (cover().get(x().id) ? "part" : "all") : undefined} data-fader={fader() ? "" : undefined} data-mixed={x() && look().length > 1 ? "" : undefined} data-picked={s.cell === p.n ? "" : undefined} style={x() ? { "--own": paint(look()), "--text": inkOn(look().length ? look() : [[0.43, 0.5, 0.57]]), "--long": longest(x().name), "--level": `${on() ? x().level : 0}%` } : {}} title={x()?.name} onPointerDown={down}>
      <Show when={x()} fallback={<Show when={s.record} fallback={<Show when={s.fresh === p.n}><NewName /></Show>}><em>Record here</em></Show>}><b>{x().name}</b><small data-wait={s.record || s.lift === p.n ? "" : undefined}>{says()}</small></Show>
    </div>);
}
/** The name of the new button. It takes the letters at once, with the name of the desk selected. */
function RecordName() {
  let box; onMount(() => { box.focus(); box.select(); });
  return <label class="b-name"><span>Name</span><input ref={box} value={s.name ?? ""} aria-label="Name of the new cue" onFocus={(e) => e.currentTarget.select()} onInput={(e) => set("name", e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") set({ record: null, name: null }); }} /></label>;
}
/** How many letters 1 line of the name needs, when it can have 2 lines. The size of the letters follows it. */
const longest = (name) => { const words = name.split(" "), lines = words.map((_, i) => Math.max(words.slice(0, i).join(" ").length, words.slice(i).join(" ").length)); return Math.max(4, Math.min(...lines)); };
export function Page() {
  return (<div class="b-page-wrap">
    <div class="b-pages"><For each={show.pages}>{(x, i) => <button type="button" aria-pressed={s.page === i()} onClick={() => choose(null, i())}><Edit id={`page ${i()}`} value={x.name} label="Name of the page" onText={(t) => renamePage(i(), t)} /></button>}</For><button type="button" aria-label="Add page" onClick={addPage}>+</button><Show when={show.pages.length > 1}><span class="b-none">Keys ← →</span></Show>
      <Show when={s.record}><RecordName /></Show></div>
    <div class="b-page"><For each={Array.from({ length: CELLS }, (_, i) => i)}>{(n) => <Cell n={n} />}</For>
      <Show when={!s.record && !Object.keys(show.pages[s.page]?.cells ?? {}).length}><First name="Fill the page" text="Adds buttons with colours, FX and movement for All and for each group. Or press a cell and type a name" run={() => fillPage()} /></Show></div></div>);
}
