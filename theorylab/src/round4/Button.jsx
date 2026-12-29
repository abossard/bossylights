// The settings of the selected button or control, in quiet groups: the value of now stands out, and the others are there.
import { createSignal, For, Show } from "solid-js";
import { Choice, Entry, Pick, Slide, Steps, View } from "./parts.jsx";
import { css } from "./model.js";
import { kindOf, least, LIMITS, rectOf, resize, sizeOf } from "./pageGrid.js";
import { cellAt, chosen, editCell, editStack, fadeOut, groups, HELD, lie, nameOfCell, newCue, ORDER, plainPage, PRESS, pressOf, PRIORITY, s, setLevel, setMaster, show, SOLO, SPEEDS, stackNow, START } from "./store.js";

const number = (t) => (/^\d+(\.\d+)?$/.test(t) ? "" : "Type a number, 0 or higher");
function Colour() {
  const [open, setOpen] = createSignal(false), c = chosen;
  return <div class="b-choice b-tints" role="group" aria-label="Button colour"><span>Colour</span><div><button type="button" aria-pressed={!c().tint} onClick={() => { editCell({ tint: undefined }); setOpen(false); }}>From the cue</button><button type="button" aria-pressed={!!c().tint} aria-expanded={open()} style={c().tint ? { background: css(c().tint) } : {}} onClick={() => setOpen(!open())}>Other</button><Show when={open()}><For each={show.palettes.filter((p) => p.rgb).slice(0, 10)}>{(p) => <button type="button" title={p.name} aria-label={p.name} aria-pressed={css(c().tint ?? [-1, 0, 0]) === css(p.rgb)} style={{ background: css(p.rgb) }} onClick={() => editCell({ tint: [...p.rgb] })} />}</For></Show></div></div>;
}
function Size() {
  const page = () => show.pages[s.page], at = () => rectOf(page(), s.cell), need = () => least(chosen()), put = (w, h) => lie("Change the size of a button", resize(plainPage(), s.cell, [w, h]));
  return <div class="b-set-size"><Steps label="Width" value={at()[2]} low={need()[0]} high={Math.min(LIMITS[1], sizeOf(page())[0] - at()[0])} onChange={(n) => put(n, at()[3])} /><Steps label="Height" value={at()[3]} low={need()[1]} high={Math.min(LIMITS[1], sizeOf(page())[1] - at()[1])} onChange={(n) => put(at()[2], n)} /></div>;
}
const Part = (p) => <section data-part={p.of}><h4>{p.name}</h4>{p.children}</section>, [tab, setTab] = createSignal("Button"), TABS = ["Button", "Cue stack", "Priority", "Note"];

/** How the button and its cue stack work. */
export function ButtonSettings() {
  const x = stackNow, c = () => (cellAt(s.cell ?? -1) === s.cell ? chosen() : undefined), kind = () => c() && kindOf(c()), press = () => pressOf(c()), tabs = () => TABS.filter((t) => (t === "Button" ? c() : x())), stacks = () => [["", "None"], ...show.stacks.map((y) => [y.id, y.name])];
  return (<View name="Button settings" reading={c() ? nameOfCell(c()) : x()?.name}><Show when={c() || x()} fallback={<div class="b-stack"><p class="b-none">Select a button of the page to change what a press on it does.</p><button type="button" class="b-small b-offer" onClick={() => newCue()}>New cue stack</button></div>}><div class="b-set" data-tab={tabs().includes(tab()) ? tab() : tabs()[0]}>
    <div class="b-set-tabs" role="tablist" aria-label="Settings"><For each={tabs()}>{(t) => <button type="button" role="tab" aria-selected={(tabs().includes(tab()) ? tab() : tabs()[0]) === t} onClick={() => setTab(t)}>{t === "Button" && kind() !== "button" ? "Control" : t}</button>}</For></div>
    <Show when={c()}><Part of="Button" name={kind() === "button" ? "Button" : "Control"}>
      <Show when={kind() === "button" || (kind() === "fader" && x())}><Choice short label="Press" options={PRESS} picked={press()} onPick={(v) => editCell({ press: v })} /></Show>
      <Show when={["fader", "go", "speed"].includes(kind())}><Pick label="Cue stack" of={stacks()} picked={c().stack ?? ""} onPick={(id) => editCell({ stack: id ? Number(id) : undefined })} /></Show>
      <Show when={c().of}><Pick label="Group" of={groups().map((g) => [g.id, g.name])} picked={c().of} onPick={(of) => editCell({ of })} /></Show>
      <Show when={kind() === "master"}><Slide label="Level" value={s.masters[c().of] ?? 100} onChange={(v) => setMaster(c().of, v)} /></Show>
      <Show when={kind() === "button" && ["Hybrid", "Flash"].includes(press())}><Choice short label="Held press" options={HELD} picked={c().held ?? HELD[0]} onPick={(held) => editCell({ held })} /></Show>
      <Show when={kind() === "button" && press() !== "Go"}><Choice short label="Start" options={START} picked={c().start ?? START[0]} onPick={(start) => editCell({ start })} /></Show>
      <Show when={kind() === "button"}><Colour /></Show><Size /></Part></Show>
    <Show when={x()}><Part of="Cue stack" name="Cue stack"><Slide label="Level" value={x().level} onChange={(v) => setLevel(x().id, v)} />
      <Choice short label="Speed" options={Object.keys(SPEEDS)} picked={x().speed ?? "Normal"} onPick={(speed) => editStack({ speed })} />
      <Show when={x().cues.length > 1}><Choice short label="Order" options={ORDER} picked={x().order ?? ORDER[0]} onPick={(order) => editStack({ order })} /></Show>
      <Choice short label="Time unit" options={["Seconds", "Beats"]} picked={x().unit} onPick={(unit) => editStack({ unit })} />
      <Entry label="Fade out" value={fadeOut(x())} refuse={number} onText={(t) => editStack({ fadeOut: Number(t) })} /></Part>
      <Part of="Priority" name="With other cue stacks"><Choice short label="Priority level" options={PRIORITY} picked={x().priority ?? "Normal"} onPick={(priority) => editStack({ priority })} />
        <Choice short label="Solo group" options={SOLO} picked={x().solo ?? SOLO[0]} onPick={(v) => editStack({ solo: v === SOLO[0] ? undefined : v })} /></Part>
      <Part of="Note" name="Note"><textarea aria-label="Note" placeholder="For example: only in the break" value={x().note ?? ""} onChange={(e) => editStack({ note: e.currentTarget.value.trim() || undefined })} onKeyDown={(e) => { if (e.key === "Escape") e.currentTarget.blur(); }} /></Part></Show>
  </div></Show></View>);
}
