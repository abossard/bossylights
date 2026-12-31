// The widgets of the Programmer: the selection, all channels in groups, the values that it keeps, palettes and FX.
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { Fader, XY } from "../../../ui/src/kit/index.ts";
import { beat, brightOf, Choice, Edit, item, light, lightOf, Name, View } from "./parts.jsx";
import { boardOf, choicesOf, colourOf, css, FX, GROUPS, headsOf, hsv, LETTERS, lettersOf, mixes, nameOf } from "./model.js";
import { Choices } from "./Choices.jsx";
import { goboSrc } from "./beam.js";
import { hasOwn, isTime } from "./ranges.js";
import { askGroup, boardOn, canGive, controlOf, controls, cueName, editing, giveColour, holding, isDeaf, look, nameOfHand, onScreen, paletteUse, pick, preview, release, removeGroup, removePalette, renamePalette, s, select, selectNumbers, set, show, slide, step, storeGroup, storePalette, targets, thing, type, update, updateGoal, updateName, usePalette, value, whom } from "./store.js";
import { Shapes } from "./Shapes.jsx";
import { cueValues, removeLine } from "./cue-contents/Contents.jsx";
import { Aim, Groups, held, mixed, now, Pal, raw, Rows, SelectAll } from "./values.jsx";

/** The gobo that is in the light of a fixture now, as a picture. */
const goboOf = (f) => { beat(); return goboSrc(light.get(f.id)?.look?.gobo); };
export function Selection() {
  const count = () => [s.grp.length && `${s.grp.length} ${s.grp.length > 1 ? "groups" : "group"}`, s.sel.length && `${s.sel.length} of ${show.fixtures.length} fixtures`].filter(Boolean).join(", ");
  return (
    <View name="Selection" reading={count()} tools={<Show when={show.fixtures.length || boardOn()}><div class="b-quick">
      <Show when={show.fixtures.length}><input class="b-search" placeholder="Numbers: 1 to 4, 9" aria-label="Select fixtures by their numbers" onKeyDown={(e) => { if (e.key === "Enter") selectNumbers(e.currentTarget.value); if (e.key === "Enter" || e.key === "Escape") { e.currentTarget.value = ""; e.currentTarget.blur(); } }} />
      <button type="button" onClick={() => step(-1)}>Previous</button><button type="button" onClick={() => step(1)}>Next</button></Show><button type="button" disabled={s.sel.length < 2 && !boardOn()} onClick={() => (boardOn() ? set("px", everySecond(boardOn())) : select(s.sel.filter((_, i) => i % 2 === 0)))}>Odd</button><button type="button" disabled={!show.fixtures.length} onClick={() => select(show.fixtures.filter((f) => !s.sel.includes(f.id)).map((f) => f.id))}>Invert</button></div></Show>}>
      <div class="b-whom"><h4>Groups</h4><div><Groups /></div>
        <Show when={show.fixtures.length}><h4>Fixtures</h4><div><For each={show.fixtures}>{(f) => <button type="button" class="b-card" {...item(s.from === f.id && s.sel.includes(f.id) && !s.grp.length, undefined, (e) => pick(f.id, e))} aria-pressed={s.sel.includes(f.id)} data-hand={holding().includes(f) ? "" : undefined} onClick={(e) => pick(f.id, e)}><i {...(goboOf(f) ? { "data-gobo": "" } : {})} style={{ background: goboOf(f) ? `url("${goboOf(f)}") center / cover, ${lightOf(f.id)}` : lightOf(f.id) }} /><b><Name of={f.name} /></b><small>No. {f.no} · {isDeaf(f) ? "no output" : `${brightOf(f.id)}%`}</small></button>}</For></div></Show></div>
    </View>
  );
}

const everySecond = (f) => { const c = boardOf(f)[0], all = s.px.length ? s.px : Array.from({ length: headsOf(f) }, (_, i) => i); return all.filter((i, n) => (s.px.length ? n % 2 === 0 : (i % c) % 2 === 0)); };
/** The pixels of a panel or the heads of 1 fixture as a board: a drag selects, then each control works on these pixels only. */
function Board(p) {
  let canvas, last; const f = () => (last = p.f ?? last), dims = () => boardOf(f());
  const [drag, setDrag] = createSignal(null);
  const cell = (e) => { const b = canvas.getBoundingClientRect(), [c, r] = dims(); return [Math.max(0, Math.min(c - 1, Math.floor(((e.clientX - b.left) / b.width) * c))), Math.max(0, Math.min(r - 1, Math.floor(((e.clientY - b.top) / b.height) * r)))]; };
  const down = (e) => { canvas.setPointerCapture(e.pointerId); const from = cell(e), was = e.shiftKey || e.metaKey ? [...s.px] : []; const make = (to) => { const [c] = dims(), out = []; for (let y = Math.min(from[1], to[1]); y <= Math.max(from[1], to[1]); y++) for (let x = Math.min(from[0], to[0]); x <= Math.max(from[0], to[0]); x++) out.push(y * c + x); return out; };
    const move = (m) => { setDrag(true); set("px", [...new Set([...was, ...make(cell(m))])]); }, up = () => { canvas.removeEventListener("pointermove", move); canvas.removeEventListener("pointerup", up); setDrag(null); }; canvas.addEventListener("pointermove", move); canvas.addEventListener("pointerup", up); move(e); };
  onMount(() => { let raf; const loop = () => { const l = light.get(f().id), [c, r] = dims(), w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(2, devicePixelRatio); if (l?.rgb.length === c * r * 3 && w) { if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = w * d; canvas.height = h * d; } const g = canvas.getContext("2d"); g.setTransform(d, 0, 0, d, 0, 0); g.fillStyle = "#0b0a09"; g.fillRect(0, 0, w, h); const dx = w / c, dy = h / r, mark = new Set(s.px);
        for (let i = 0; i < c * r; i++) { const x = (i % c) * dx, y = Math.floor(i / c) * dy, v = [0, 1, 2].map((k) => l.rgb[i * 3 + k]); g.fillStyle = Math.max(...v) < 0.02 ? "#1d1a17" : css(v); g.fillRect(x + 0.5, y + 0.5, dx - 1, dy - 1); if (mark.has(i)) { g.strokeStyle = "#f4efe6"; g.lineWidth = 1.5; g.strokeRect(x + 1, y + 1, dx - 2, dy - 2); } } } raf = requestAnimationFrame(loop); }; loop(); onCleanup(() => cancelAnimationFrame(raf)); });
  const all = () => Array.from({ length: headsOf(f()) }, (_, i) => i), c = () => dims()[0];
  const TOOLS = [["All", () => []], ["Left half", () => all().filter((i) => i % c() < c() / 2)], ["Right half", () => all().filter((i) => i % c() >= c() / 2)], ["Odd", () => everySecond(f())], ...(dims()[1] > 1 ? [["Odd rows", () => all().filter((i) => Math.floor(i / c()) % 2 === 0)]] : []), ["Invert", () => { const x = new Set(s.px); return all().filter((i) => !x.has(i)); }]];
  return (<div class="b-board" data-line={dims()[1] === 1 && dims()[0] <= 24 ? "" : undefined}><div class="b-board-tools"><b>{f().panel || f().wall ? "Pixels" : "Heads"}</b><For each={TOOLS}>{([n, run]) => <button type="button" onClick={() => set("px", run())}>{n}</button>}</For>
    <span>{s.px.length ? `${s.px.length} of ${headsOf(f())}` : `all ${headsOf(f())}`}</span></div>
    <canvas ref={canvas} data-drag={drag() ? "" : undefined} style={{ "--dots": dims()[1] }} aria-label="Drag over the pixels to select them" onPointerDown={down} /></div>);
}

export function Channels() {
  const list = whom, both = (k) => { const c = controlOf(k); return c.how === "slider" || c.lists.length < 2 || choicesOf(c).length > 1; }, wide = () => s.only !== "All", has = createMemo(() => { const own = controls().map((c) => c.key), l = new Set(list().flatMap((f) => (f.shows ?? lettersOf(f)).filter((k) => !hasOwn(k)))), shown = list().every((f) => f.group) ? new Set(list().flatMap((f) => f.shows)) : null; return Object.keys(LETTERS).flatMap((x) => (hasOwn(x) ? own.filter((k) => k[0] === x && (!shown || shown.has(k)) && both(k)) : l.has(x) ? [x] : [])); });
  // Fixtures of several types show a channel with choices only when they have 2 or more of them in common.
  const kindOf = (l) => (isTime(controlOf(l)?.name) ? "Other" : LETTERS[l[0]][1]), picks = (l) => (controlOf(l)?.how ?? "slider") !== "slider", nameOfKey = (l) => controlOf(l)?.name ?? LETTERS[l[0]][0];
  const mixing = () => has().some((l) => "rc".includes(l)), kinds = createMemo(() => GROUPS.filter((g) => has().some((l) => kindOf(l) === g)));
  createEffect(() => { if (s.only !== "All" && list().length && !kinds().includes(s.only)) set("only", "All"); });
  const One = (p) => <div class="b-fader" data-last={s.last === p.l ? "" : undefined} onFocusIn={() => set("last", p.l)} onPointerDown={() => set("last", p.l)}><Fader label={nameOfKey(p.l)} most={100} value={now(p.l)} held={held(p.l)} says={Array.isArray(raw(p.l)) ? raw(p.l).join(" to ") : mixed(p.l) ? "mixed" : `${now(p.l)}`} onChange={(v) => slide(p.l, v)} /></div>;
  // The place on the colour field follows the values, so it is right also after a palette or another selection.
  const [hue, setHue] = createSignal([0, 0]);
  const spot = createMemo(() => { const t = targets().find(([f]) => mixes(f)); if (!t) return [0, 0]; const [r, g, b] = colourOf(t[0], (l) => (l === "d" ? 100 : l[0] === "C" ? undefined : value(t[0], t[1], l))), top = Math.max(r, g, b), low = Math.min(r, g, b); if (top < 0.02 || top === low) return [hue()[0], 0]; const h = (top === r ? ((g - b) / (top - low) + 6) % 6 : top === g ? (b - r) / (top - low) + 2 : (r - g) / (top - low) + 4) / 6; return [Math.round(h * 100) % 100, Math.round(((top - low) / top) * 100)]; });
  const Group = (p) => { const letters = () => has().filter((l) => kindOf(l) === p.name); return (
    <section class="b-group" data-kind={p.name}><h3>{p.name}</h3><div class="b-group-body">
      <Show when={p.name === "Colour" && mixing()}><div class="b-xy"><XY kind="colour" label="Colour" across={spot()[0]} up={spot()[1]} onChange={(a, u) => { setHue([a, u]); giveColour(hsv(a / 100, u / 100)); }} /></div></Show>
      <Show when={p.name === "Position" && has().includes("P") && has().includes("T")}><Aim /></Show>
      <For each={letters()}>{(l) => (picks(l) ? <Choices of={l} large={wide()} onOpen={() => set({ only: p.name, reveal: [`[data-pick="${l}"]`] })} /> : <One l={l} />)}</For></div></section>); };
  // The heads of a group with no fixture show after Odd, so all channels keep their room.
  const board = () => { const f = boardOn(); return f && (!f.stand || f.wall || s.px.length) ? f.id : null; };
  // All groups stay in view: the faders get as low as 1, 2 or 3 lines need. With more lines than that he scrolls, and each line that he sees is a full one.
  let area; const fit = () => { if (!area) return; const most = Math.max(1, Math.floor(area.clientHeight / (7.05 * parseFloat(getComputedStyle(document.documentElement).fontSize)))); for (let n = 1; n <= most; n++) { area.style.setProperty("--rows", n); if (area.scrollHeight <= area.clientHeight + 2) break; } };
  // Another selection or another tab starts at the top, so a press never meets a list that moved.
  createEffect(on(() => [s.only, list().map((f) => f.id).join()], () => { if (area?.isConnected) area.scrollTop = area.parentElement.scrollTop = 0; }, { defer: true }));
  onMount(() => { const seen = new ResizeObserver(fit); createEffect(() => { has(); s.only; s.px; queueMicrotask(() => { seen.disconnect(); if (area) { seen.observe(area); fit(); } }); }); onCleanup(() => seen.disconnect()); });
  return (
    <View name="Channels" reading={[list().length ? nameOf(list()) : "", cueName()].filter(Boolean).join(", ")} tools={<SelectAll />}>
      <div class="b-what-wrap">
        <div class="b-filter" role="tablist" aria-label="Filter the channels"><For each={["All", ...(list().length ? kinds() : GROUPS)]}>{(g) => <button type="button" role="tab" aria-selected={s.only === g} disabled={!list().length} data-hand={g !== "All" && has().some((l) => kindOf(l) === g && held(l)) ? "" : undefined} onClick={() => set("only", g)}>{g}</button>}</For></div>
        <div class="b-editors"><Show when={list().length} fallback={<p class="b-none">Select a group or a fixture to see its channels. You can also set values for a group with no fixtures.</p>}>
          <Show when={board()} keyed>{(id) => <Board f={thing(id)} />}</Show>
          <div class="b-groups" ref={area} data-only={s.only === "All" ? undefined : ""}><For each={kinds().filter((k) => s.only === "All" || s.only === k)}>{(k) => <Group name={k} />}</For></div></Show></div>
      </div>
    </View>
  );
}

export function Hand() {
  // The values of the cue are computed 1 time for all rows.
  const inCue = () => !!preview(), values = createMemo(() => (inCue() ? cueValues() : s.hand));
  return <View name="Programmer values" reading={cueName() || (editing() ? `Editing ${editing().x.name}, cue ${editing().cue + 1}` : holding().length || "")}><Rows values={values} verb="Release" onDrop={inCue() ? undefined : release} none={inCue() ? `No values in ${cueName()} for this selection` : "The Programmer is empty. Each value that you set stays here until you record or release it."} /></View>;
}
/** 1 attribute at a time, or all of them. In a layout with the room, it starts with Position, because he aims the heads there. */
const OnePart = (all) => { const [picked, pick] = createSignal(null), now = () => picked() ?? (onScreen("stage") ? "Position" : "All"); return { now, list: () => (now() === "All" ? all : all.filter((k) => k === now())), Choice: () => <Choice short bare label="Attribute" options={["All", ...all]} picked={now()} onPick={pick} /> }; };
export function Palettes() {
  const can = (k) => whom().some((f) => canGive(f, k));
  const Part = OnePart(["Colour", "Position", "Beam"]);
  return (<View name="Palettes" reading={cueName()} tools={<><Part.Choice /><SelectAll /></>}><div class="b-pals"><For each={Part.list()}>{(k) => <section data-now={k === s.only ? "" : undefined}><header><h4>{k}</h4><button type="button" class="b-small" title="Remove palettes, or give them new values" aria-label={`Edit the palettes of ${k}`} aria-pressed={s.store === k} disabled={!show.palettes.some((p) => p.kind === k)} onClick={() => set("store", s.store === k ? null : k)}>{s.store === k ? "Done" : "Edit"}</button><button type="button" class="b-small" title="A new palette with the values of the selection" disabled={!can(k)} onClick={() => storePalette(k)}>Store</button></header>
    <div><For each={show.palettes.filter((p) => p.kind === k)}>{(p) => <span class="b-pal-box" data-pal={p.id}><Pal of={p} wait={s.store === k} off={!can(k)} run={() => (s.store === k ? can(k) && storePalette(k, p) : usePalette(p))}><Edit id={p.id} value={p.name} label="Name of the palette" onText={(t) => renamePalette(p.id, t)} /><Show when={s.store === k}><small>{can(k) ? "Replace" : "Rename"}, {paletteUse(p)}</small></Show></Pal><Show when={s.store === k}><button type="button" class="b-x" aria-label={`Remove ${p.name}`} onClick={() => removePalette(p)}>×</button></Show></span>}</For>
      <Show when={!show.palettes.some((p) => p.kind === k)}><p class="b-none">None yet. Set the values, then press Store.</p></Show></div></section>}</For></div></View>);
}
export const Fx = () => { const Part = OnePart(Object.keys(FX)); return <View name="FX" reading={cueName()} tools={<><Part.Choice /><SelectAll /></>}><Shapes only={Part.now()} /></View>; };
/** The value that he types, for the channel that he used last. */
function Enter() {
  let box; return <label class="b-type-value"><span>{controlOf(s.last)?.name ?? LETTERS[s.last[0]]?.[0] ?? "Value"}</span><input ref={box} data-digits disabled={!whom().length} placeholder={whom().length ? ((controlOf(s.last)?.how ?? "slider") === "slider" ? "50 or 0 to 100" : "name or number") : ""} aria-label="Type a value, a range or the name of a choice" onKeyDown={(e) => { if (e.key === "Enter") { type(e.currentTarget.value); e.currentTarget.value = ""; e.currentTarget.blur(); } if (e.key === "Escape") { e.currentTarget.value = ""; e.currentTarget.blur(); } }} /></label>;
}
const own = () => (s.grp.length === 1 && s.grp[0] !== "all" ? s.grp[0] : null);
const record = (how) => () => set({ record: s.record === how ? null : how, name: s.record === how ? null : s.name ?? nameOfHand() });
export const valueActions = {
  what: () => (s.record ? "Press a cell" : [whom().length ? nameOf(whom()) : "Programmer", cueName()].filter(Boolean).join(", ")),
  list: () => { const none = holding().length ? undefined : "The Programmer is empty", some = whom().length > 0; return [
      { name: "Record", key: "R", colour: "manual", main: !none, on: s.record === "add" || undefined, off: none, run: record("add") },
      { name: "Replace", key: "⇧R", colour: "manual", on: s.record === "replace" || undefined, off: none, run: record("replace") },
      { name: "Update", key: "⌘U", wide: 1.8, sub: updateName(), off: none ?? (updateGoal().list.length ? undefined : "No active cue has these values"), run: update },
      { wide: 2.1, view: Enter },
      { name: "Highlight", key: "H", on: some && s.high, off: some ? undefined : "Select fixtures", run: () => set("high", !s.high) },
      { name: s.sel.length ? "Store group" : "New group", key: "G", on: s.store === "group" || undefined, run: () => (s.store === "group" ? set("store", null) : s.sel.length && show.groups.length ? set("store", "group") : storeGroup()) },
      { name: "Rename", key: "W", wide: 0.9, off: own() ? undefined : "Select 1 group", run: () => look("selection", { naming: own() }) },
      removeLine() ? { ...removeLine(), last: true } : { name: "Remove group", key: "Backspace", keyName: "⌫", wide: 1.2, last: true, colour: "danger", off: own() ? undefined : "Select 1 group", ask: own() ? askGroup(own()) : "", run: () => removeGroup(own()) }]; },
};
