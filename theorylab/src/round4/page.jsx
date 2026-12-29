// The page of buttons, as large as the pads of the controller, the settings of the selected button, and what runs. A press on a button plays at once, a right press only selects it.
import { createSignal, For, onMount, Show } from "solid-js";
import { Choice, Edit, First, lookOf, paint, Slide, View } from "./parts.jsx";
import { css, inkOn } from "./model.js";
import { addPage, CELLS, choose, chosen, clearCell, cover, dropCues, editCell, editCue, editStack, fillPage, go, goalCue, look, moveCue, newCue, plays, PRESS, pressDown, pressOf, renamePage, running, s, set, setLevel, show, showStack, stackNow, stackOf, stop } from "./store.js";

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
/** While Record waits, the page says what a press does. */
export function Page() {
  return (<View name={s.record === "replace" ? "Press the button to replace" : s.record ? "Press a cell to record to" : "Page"}><div class="b-page-wrap">
    <div class="b-pages"><For each={show.pages}>{(x, i) => <button type="button" aria-pressed={s.page === i()} onClick={() => choose(null, i())}><Edit id={`page ${i()}`} value={x.name} label="Name of the page" onText={(t) => renamePage(i(), t)} /></button>}</For><button type="button" aria-label="Add page" onClick={addPage}>+</button><Show when={show.pages.length > 1}><span class="b-none">Keys ← →</span></Show>
      <Show when={s.record}><RecordName /></Show></div>
    <div class="b-page"><For each={Array.from({ length: CELLS }, (_, i) => i)}>{(n) => <Cell n={n} />}</For>
      <Show when={!s.record && !Object.keys(show.pages[s.page]?.cells ?? {}).length}><First name="Fill the page" text="Adds buttons with colours, FX and movement for All and for each group. Or press a cell and type a name" run={() => fillPage()} /></Show></div></div></View>);
}
/** How the button of the cue stack works. */
export function ButtonSettings() {
  const x = stackNow, [tint, setTint] = createSignal(false);
  return (<View name="Button settings" reading={x()?.name}><Show when={x()} fallback={<div class="b-stack"><p class="b-none">Select a button of the page to change what a press on it does.</p><button type="button" class="b-small b-offer" onClick={() => newCue()}>New cue stack</button></div>}><div class="b-stack-set"><Choice label="Press" options={PRESS} picked={pressOf(chosen())} onPick={(press) => editCell({ press })} /><Choice label="Time unit" options={["Seconds", "Beats"]} picked={x().unit} onPick={(unit) => editStack({ unit })} /><Slide label="Level" value={x().level} onChange={(v) => setLevel(x().id, v)} /><div class="b-choice b-tints" role="group" aria-label="Button colour"><span>Button colour</span><div><button type="button" aria-pressed={!chosen().tint} onClick={() => { editCell({ tint: undefined }); setTint(false); }}>From the cue</button><button type="button" aria-pressed={!!chosen().tint} aria-expanded={tint()} style={chosen().tint ? { background: css(chosen().tint) } : {}} onClick={() => setTint(!tint())}>Other colour</button><Show when={tint()}><For each={show.palettes.filter((p) => p.rgb).slice(0, 10)}>{(p) => <button type="button" title={p.name} aria-label={p.name} aria-pressed={css(chosen().tint ?? [-1, 0, 0]) === css(p.rgb)} style={{ background: css(p.rgb) }} onClick={() => editCell({ tint: [...p.rgb] })} />}</For></Show></div></div></div></Show></View>);
}
export const Running = () => (<View name="Running" reading={running().length || ""}><Show when={running().length} fallback={<p class="b-none">No cue stack is running.</p>}><ul class="b-held"><For each={running().map((r) => r.x)}>{(x) => <li><button type="button" class="b-held-name" onClick={() => showStack(x.id)}><i style={{ background: paint(lookOf(x)) }} /><b>{x.name}</b><small>{x.cues.length > 1 && plays(x.id) ? `Cue ${plays(x.id).cue + 1} of ${x.cues.length}` : ""}</small></button><button type="button" class="b-small" onClick={() => stop(x.id)}>Stop</button></li>}</For></ul></Show></View>);

const none = "Select a button", x = stackNow, r = () => x() && plays(x().id), many = () => x()?.cues.length > 1, cue = () => s.cueSel.length > 0, one = () => (s.cueSel.length === 1 && many() ? undefined : "Select 1 cue");
const removeOff = () => (!x() ? none : cue() && many() ? (s.cueSel.length === x().cues.length ? "A cue stack must have at least 1 cue" : s.cueSel.includes(r()?.cue) ? "This is the active cue" : undefined) : r() ? "It is running. Stop it first" : undefined);
// What he plays he sees: the picture goes from the preview of a cue to the stage.
const play = (cue) => { set("inCue", false); go(x().id, cue); };
export const playActions = {
  what: () => (s.lift !== null ? "Press the new cell" : cue() && x() ? `${x().name}, ${s.cueSel.length > 1 ? `${s.cueSel.length} cues` : `cue ${s.cueSel[0] + 1}`}` : x()?.name ?? (s.cell !== null ? `Cell ${s.page + 1}/${s.cell + 1}` : "Page")),
  list: () => [
      { name: "Go", key: " ", keyName: "Space", wide: 1.3, main: true, off: x() ? undefined : none, run: () => play(r() ? r().cue + 1 : 0) },
      { name: "Back", key: "Z", wide: 0.8, off: many() ? undefined : "It has only 1 cue", run: () => play((r()?.cue ?? 1) - 1) },
      { name: "Stop", key: "X", wide: 0.8, off: r() ? undefined : "It is not running", run: () => stop(x().id) },
      { name: "Go to cue", key: "Enter", keyName: "⏎", off: one(), run: () => play(s.cueSel[0]) },
      { name: x() ? "New cue" : "New cue stack", key: "N", wide: 1.3, run: () => newCue() },
      { name: "Rename", key: "W", wide: 0.9, sub: cue() && x() ? `Cue ${s.cueSel[0] + 1}` : x() ? "" : show.pages[s.page].name, run: () => look(x() ? "cues" : "page", { naming: cue() && x() ? `cue ${s.cueSel[0]}` : x() ? "stack" : `page ${s.page}` }) },
      { name: "Edit cue", key: "E", off: x() ? undefined : none, run: editCue },
      { name: "Move up", wide: 0.8, key: "ArrowUp", keyName: "↑", off: one(), run: () => moveCue(-1) }, { name: "Move down", wide: 1.05, key: "ArrowDown", keyName: "↓", off: one(), run: () => moveCue(1) },
      { name: "Move", key: "M", wide: 0.8, on: s.lift !== null || undefined, off: x() ? undefined : none, run: () => set("lift", s.lift === null ? s.cell : null) },
      { name: "Fill the page", key: "⌘F", wide: 1.1, off: Object.keys(show.pages[s.page].cells).length >= CELLS ? "The page is full" : undefined, run: () => fillPage() },
      { name: cue() && many() ? "Remove cue" : "Remove", wide: 1.1, key: "Backspace", keyName: "⌫", last: true, colour: "danger", off: removeOff(), run: () => (cue() && many() ? dropCues() : clearCell()) }],
};
