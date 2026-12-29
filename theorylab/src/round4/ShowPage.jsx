// Show: the page on the left, the rig and the cues of the selected button on the right.
import { createEffect, createMemo, createSignal, For, on, Show } from "solid-js";
import { Actions, Choice, Edit, Panes, Rig, Slide, View } from "./parts.jsx";
import { css, lettersOf, nameOf, runs } from "./model.js";
import { lookOf, Page, paint } from "./page.jsx";
import { Cues, place } from "./Cues.jsx";
import { Aim, Groups, Movement, Pal, Rows } from "./Programmer.jsx";
import { canGive, chosen, clearCell, cuesNow, dropCues, dropLight, editCell, editCue, editStack, fillPage, give, go, holder, holdersOf, moveCue, newCue, plays, PRESS, pressOf, running, s, select, set, setLevel, show, stackNow, stop, takeAll, targets, usePalette, value, whom, CELLS } from "./store.js";

/** The light of the cues that he changes: whom, what colour, how bright, where to and which FX. The rest is in the Programmer. */
function Light() {
  // Another cue selects what it has light for, so a colour never goes to a group that it does not have.
  createEffect(on(createMemo(() => `${stackNow()?.id} ${cuesNow()[0]}`), () => { const list = holdersOf(holder()); if (!list.length) select([]); else if (!whom().some((f) => list.includes(f))) takeAll([list[0]]); }));
  const level = () => { const [f] = targets()[0] ?? []; return f ? Math.round(value(f, null, "d") ?? 0) : 0; };
  const Line = (p) => <div class="b-pals-line"><For each={show.palettes.filter((x) => p.kinds.includes(x.kind) && targets().some(([f]) => f && canGive(f, x.kind)))}>{(x) => <Pal of={x} run={() => usePalette(x)} />}</For></div>;
  return (<div class="b-cue-light"><p class="b-sends">Values in cue {runs(cuesNow().map((n) => n + 1))} for <b>{whom().length ? nameOf(whom()) : "All"}</b></p><div class="b-cards-line"><Groups plain /></div>
    <Line kinds={["Colour"]} />
    <Slide label="Dimmer" value={level()} onChange={(d) => give("Dimmer", () => ({ d }))} /><Line kinds={["Position", "Beam"]} /><Show when={targets().some(([f]) => f && (f.shows ?? lettersOf(f)).includes("P"))}><div class="b-aim"><Aim /></div></Show><Movement />
    <Rows values={holder} verb="Remove" onDrop={dropLight} none={`Cue ${cuesNow()[0] + 1} has no values yet. Press a colour to set it for All, or select a group first.`} /></div>);
}
const Running = () => (<View name="Running" reading={running().length || ""}><Show when={running().length} fallback={<p class="b-none">No cue stack is running.</p>}><ul class="b-held"><For each={running().map((r) => r.x)}>{(x) => <li><button type="button" class="b-held-name" onClick={() => place(x.id)}><i style={{ background: paint(lookOf(x)) }} /><b>{x.name}</b><small>{x.cues.length > 1 && plays(x.id) ? `Cue ${plays(x.id).cue + 1} of ${x.cues.length}` : ""}</small></button><button type="button" class="b-small" onClick={() => stop(x.id)}>Stop</button></li>}</For></ul></Show></View>);

/** How the button of the cue stack works. */
function ButtonSet() {
  const x = stackNow, [tint, setTint] = createSignal(false);
  return (<div class="b-stack-set"><Choice label="Press" options={PRESS} picked={pressOf(chosen())} onPick={(press) => editCell({ press })} /><Choice label="Time unit" options={["Seconds", "Beats"]} picked={x().unit} onPick={(unit) => editStack({ unit })} /><Slide label="Level" value={x().level} onChange={(v) => setLevel(x().id, v)} /><div class="b-choice b-tints" role="group" aria-label="Button colour"><span>Button colour</span><div><button type="button" aria-pressed={!chosen().tint} onClick={() => { editCell({ tint: undefined }); setTint(false); }}>From the cue</button><button type="button" aria-pressed={!!chosen().tint} aria-expanded={tint()} style={chosen().tint ? { background: css(chosen().tint) } : {}} onClick={() => setTint(!tint())}>Other colour</button><Show when={tint()}><For each={show.palettes.filter((p) => p.rgb).slice(0, 10)}>{(p) => <button type="button" title={p.name} aria-label={p.name} aria-pressed={css(chosen().tint ?? [-1, 0, 0]) === css(p.rgb)} style={{ background: css(p.rgb) }} onClick={() => editCell({ tint: [...p.rgb] })} />}</For></Show></div></div></div>);
}
export function ShowPage() {
  const x = stackNow, r = () => x() && plays(x().id), many = () => x()?.cues.length > 1, cue = () => s.cueSel.length > 0, none = "Select a button", one = () => (s.cueSel.length === 1 && many() ? undefined : "Select 1 cue");
  const removeOff = () => (!x() ? none : cue() && many() ? (s.cueSel.length === x().cues.length ? "A cue stack must have at least 1 cue" : s.cueSel.includes(r()?.cue) ? "This is the active cue" : undefined) : r() ? "It is running. Stop it first" : undefined);
  // What he plays he sees: the picture goes from the preview of a cue to the stage.
  const play = (cue) => { set("low", "Button"); go(x().id, cue); };
  return (<>
    <Panes name="show" items={[{ id: "page", least: 480, view: () => <View name="Page"><Page /></View> },
      { id: "side", size: innerWidth < 1400 ? 500 : 600, least: 320, view: () => <Panes name="show-side" dir="rows" items={[{ id: "rig", size: 330, low: 230, least: 120, view: () => <Rig /> }, { id: "cues", least: 200, view: () => <Cues light={s.low === "Values"} tools={<Show when={x()}><Choice bare label="Below the cues" options={["Button", "Values"]} picked={s.low} onPick={(low) => set("low", low)} /></Show>}><Show when={s.low === "Values"} fallback={<ButtonSet />}><Light /></Show></Cues> }, { id: "run", size: 150, low: 92, least: 80, view: () => <Running /> }]} /> }]} />
    <Actions what={() => (s.lift !== null ? "Press the new cell" : cue() && x() ? `${x().name}, ${s.cueSel.length > 1 ? `${s.cueSel.length} cues` : `cue ${s.cueSel[0] + 1}`}` : x()?.name ?? (s.cell !== null ? `Cell ${s.page + 1}/${s.cell + 1}` : "Show"))} list={() => [
      { name: "Go", key: " ", keyName: "Space", wide: 1.3, main: true, off: x() ? undefined : none, run: () => play(r() ? r().cue + 1 : 0) },
      { name: "Back", key: "Z", wide: 0.8, off: many() ? undefined : "It has only 1 cue", run: () => play((r()?.cue ?? 1) - 1) },
      { name: "Stop", key: "X", wide: 0.8, off: r() ? undefined : "It is not running", run: () => stop(x().id) },
      { name: "Go to cue", key: "Enter", keyName: "⏎", off: one(), run: () => play(s.cueSel[0]) },
      { name: x() ? "New cue" : "New cue stack", key: "N", wide: 1.3, run: () => newCue() },
      { name: "Rename", key: "W", wide: 0.9, sub: cue() && x() ? `Cue ${s.cueSel[0] + 1}` : x() ? "" : show.pages[s.page].name, run: () => set("naming", cue() && x() ? `cue ${s.cueSel[0]}` : x() ? "stack" : `page ${s.page}`) },
      { name: "Edit cue", key: "E", off: x() ? undefined : none, run: editCue },
      { name: "Move up", wide: 0.8, key: "ArrowUp", keyName: "↑", off: one(), run: () => moveCue(-1) }, { name: "Move down", wide: 1.05, key: "ArrowDown", keyName: "↓", off: one(), run: () => moveCue(1) },
      { name: "Move", key: "M", wide: 0.8, on: s.lift !== null || undefined, off: x() ? undefined : none, run: () => set("lift", s.lift === null ? s.cell : null) },
      { name: "Fill the page", key: "⌘F", wide: 1.1, off: Object.keys(show.pages[s.page].cells).length >= CELLS ? "The page is full" : undefined, run: () => fillPage() },
      { name: cue() && many() ? "Remove cue" : "Remove", wide: 1.1, key: "Backspace", keyName: "⌫", last: true, colour: "danger", off: removeOff(), run: () => (cue() && many() ? dropCues() : clearCell()) }]} />
  </>);
}
