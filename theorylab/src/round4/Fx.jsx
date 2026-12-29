// The widgets for FX with layers: all scripts and shapes, the preview on the lights that he selected, the channels that the FX moves, its layers, and the settings of 1 layer.
import { batch, createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { unwrap } from "solid-js/store";
import "./fx.css";
import { bring, Choice, draftLight, Edit, Entry, item, paint, Pick, soundNow, View } from "./parts.jsx";
import { Canvas, Sign } from "./Picture.jsx";
import { BARS, cellAt, drawLights, drawMove, drawPoints, drawWith } from "./fxdraw.js";
import { canDrive, canFx, css, DRIVES, NO_FX, TINTS } from "./model.js";
import { DIRECTIONS, GIVES, LAYER, LAYERS, nameOfLayer, ORDERS, RATES, ROUNDS, runner, runOf, stillOf, UNITS, WAYS } from "./fxrun.js";
import { about, ALONG, BLENDS, COLOURS, foundScripts, MIRRORS, notices, ON_BEAT, PARTS, SAMPLE, scriptsReady, TURNS } from "./scripts.js";
import { moveOf, SHAPES } from "./shapes.js";
import { arrangeFx, changeFx, changeLayer, clock, drivesOf, favour, fxBoard, fxLive, fxOf, fxUse, fxWhom, groups, holding, layerNow, look, nameOfHand, newGesture, openFx, pickGroup, pickPattern, removeFx, renameFx, s, select, set, setLive, show, storedFx, storeFx, thing, valuesOfFx, whom } from "./store.js";
import { newFx } from "./fxrun.js";
import { addThing, dragThing, heldOver, pickThing, target } from "./things.js";
import { ownerOf } from "./model.js";

const copy = (x) => JSON.parse(JSON.stringify(x)), sample = (id) => { const fx = newFx(id); Object.assign(fx.layers[0].settings, SAMPLE[id]); return fx; };
/** The moving picture of an FX. It stands still until `moves()`. */
export function FxPicture(p) {
  const run = runner(), def = createMemo(() => (JSON.stringify(p.of()), unwrap(p.of()))), move = () => { const all = def().layers.map(moveOf); return all.length === all.filter(Boolean).length && all[0]; };
  const draw = (c, w, h, moves) => { if (move()) return drawMove(c, w, h, move(), moves ? clock.beats : 2); const [columns, rows] = p.size ?? [24, 6]; drawPoints(c, w, h, moves ? run.picture(def(), columns, rows, soundNow()) : stillOf(copy(def()), columns, rows), columns, rows); };
  return <Canvas class={p.class} moves={p.moves} key={() => [def(), s.scripts]} draw={draw} />;
}

// ---- all scripts and shapes
const KINDS = ["All", "With music", "Without music"];
const [text, setText] = createSignal(""), [kind, setKind] = createSignal("All");
const Star = (p) => <button type="button" class="f-star" aria-pressed={s.favourites.includes(p.id)} aria-label={`Favourite ${p.name}`} title="Favourites are also in the widget FX and in the Library" onPointerDown={(e) => e.stopPropagation()} onClick={() => favour(p.id)}>★</button>;
export function FxLibrary() {
  // The first pictures stand still. A moment later, those in view move.
  let file; const [moves, setMoves] = createSignal(false), wait = setTimeout(() => setMoves(true), 1500); onCleanup(() => clearTimeout(wait));
  const list = createMemo(() => foundScripts(text(), kind() === "All" ? undefined : kind() === "With music")), words = () => text().toLowerCase().split(/\s+/).filter(Boolean), stored = () => show.fx.filter((x) => words().every((w) => x.name.toLowerCase().includes(w))), stars = () => list().filter((x) => s.favourites.includes(x.id));
  const Tile = (p) => { const x = p.of, on = () => layerNow()?.script === x.id; return <div class="f-tile" role="button" {...item(on(), undefined, () => pickPattern(x.id))} aria-label={x.name} aria-pressed={on()} data-pattern={x.id} title={`${x.name}: press to use it, or drag it to the layers`} onPointerDown={(e) => { if (!e.button) dragThing(e, () => ({ kind: "fx", id: x.shape ? x.id : `Script/${x.id}`, name: x.name, text: "" }), { press: () => pickPattern(x.id) }); }}><FxPicture of={() => sample(x.id)} moves={moves} /><b>{x.name}</b><Star id={x.id} name={x.name} /><button type="button" class="f-plus" aria-label={`Add ${x.name} as a layer`} title="Add it as a new layer on top" onPointerDown={(e) => e.stopPropagation()} onClick={() => pickPattern(x.id, true)}>+</button></div>; };
  const Part = (p) => <Show when={p.of.length}><section><h4>{p.name}</h4><div class="f-tiles"><For each={p.of}>{(x) => <Tile of={x} />}</For></div></section></Show>;
  const add = (files) => { const names = [...files].map((f) => f.name), js = names.filter((n) => /\.js$/i.test(n)); if (!names.length) return; set("ownScripts", (l) => [...new Set([...l, ...js])]); set("say", js.length ? `Added ${js.join(", ")}. The mockup shows only its name and does not run it` : "A script is a file with the name ending .js"); };
  return (
    <View name="FX library" flush reading={text() || kind() !== "All" ? `${list().length + stored().length}` : ""}><div class="b-lib">
      <div class="b-lib-top"><input class="b-search" placeholder="Search  ⌘K" aria-label="Search the scripts and shapes" value={text()} onInput={(e) => setText(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter" && list()[0]) pickPattern(list()[0].id); if (e.key === "Escape") { setText(""); e.currentTarget.blur(); } }} />
        <Choice bare label="Music" options={KINDS} picked={kind()} onPick={setKind} />
        <button type="button" class="b-small" title="Adds a script file of your own" onClick={() => file.click()}>Add script…</button><input ref={file} type="file" accept=".js" multiple hidden aria-label="Script files" onChange={(e) => { add(e.currentTarget.files); e.currentTarget.value = ""; }} /></div>
      <div class="b-scroll f-library">
        <Show when={stored().length}><section><h4>Stored</h4><div class="f-tiles"><For each={stored().map((x) => x.id)}>{(id) => { const x = () => storedFx(id); return <Show when={x()}><div class="f-tile" role="button" {...item(s.fx.of === id, undefined, () => openFx(x().def, id))} aria-label={x().name} aria-pressed={s.fx.of === id} data-stored={id} title={`${x().name}: press to open it`} onClick={() => openFx(x().def, id)}><FxPicture of={() => x().def} moves={moves} /><b>{x().name}</b><button type="button" class="f-plus" aria-label={`Remove ${x().name}`} title={fxUse(id) ? `Used in ${fxUse(id)} cues. They keep it` : "Remove it from the show"} onClick={(e) => { e.stopPropagation(); removeFx(id); }}>×</button></div></Show>; }}</For></div></section></Show>
        <Part name="Favourites" of={text() ? [] : stars()} /><Part name="Shapes" of={list().filter((x) => x.shape && x.group !== "Position")} /><Part name="Movement" of={list().filter((x) => x.group === "Position")} /><Part name="Scripts with music" of={list().filter((x) => x.music)} /><Part name="Scripts without music" of={list().filter((x) => !x.music && !x.shape)} />
        <Show when={s.ownScripts.length}><section><h4>Added</h4><For each={s.ownScripts}>{(n) => <p class="b-none">{n}: only its name is here. The mockup does not run it.</p>}</For></section></Show>
        <Show when={!list().length && !stored().length}><p class="b-none">No result for “{text()}”.</p></Show>
        <details class="f-notes"><summary>Authors and licences</summary><pre>{s.scripts ? notices() : ""}</pre></details>
      </div></div></View>
  );
}

// ---- the preview
/** Without any light in the show, the preview has an example. */
const EXAMPLE = { columns: 24, rows: 8 };
export function FxPreview() {
  let box; const values = createMemo(() => (JSON.stringify(s.fx), valuesOfFx(s.fx))), board = createMemo(() => { const text = JSON.stringify([s.fx.on, s.fx.grid, s.sel, s.grp, s.px]); return text && fxBoard(); }), empty = () => !show.fixtures.length && !show.groups.length, [held, setHeld] = createSignal(null), [over, setOver] = createSignal(null);
  const size = () => (empty() ? EXAMPLE : board()), count = () => [...board().at.values()].reduce((n, x) => n + x.length, 0), panel = () => empty() || !!board().wall, bars = () => s.fx.drives.filter((d) => d !== "Colour" && !TINTS[d]), keys = () => [...board().at].flatMap(([id, list]) => [...list].map((cell, h) => [cell, id, h]));
  const lights = createMemo(() => { const names = new Map(); for (const [cell, id, h] of keys()) { if (board().wall && id !== board().wall) continue; const [n, head] = `${id}`.split("/"), f = thing(ownerOf(n)); if (f) names.set(cell, [f, head === undefined ? h : Number(head), board().at.get(id).length > 1 || head !== undefined ? `${f.name} · ${(head === undefined ? h : Number(head)) + 1}` : f.name]); } return names; });
  /** The lights beside a panel take the place of their number in its picture. */
  const beside = createMemo(() => (board().wall ? keys().filter(([, id]) => id !== board().wall) : []).slice(0, 60).map(([, id, h]) => [thing(id), h]).filter(([f]) => f));
  const draw = (c, w, h) => {
    if (empty()) { const run = runOf("example"), def = unwrap(s.fx), p = run.picture(def, EXAMPLE.columns, EXAMPLE.rows, soundNow()); return drawLights(c, w, h, { ...EXAMPLE, panel: true, cells: Array.from({ length: EXAMPLE.columns * EXAMPLE.rows }, (_, i) => ({ rgb: [p[i * 4] / 255, p[i * 4 + 1] / 255, p[i * 4 + 2] / 255] })) }); }
    const look = draftLight(values()), { columns, rows } = board(), cells = [], one = (f, head, name) => { const { rgb, get } = look(f, head); return { rgb, name, bars: bars().map((d) => (f.panel ? null : canDrive(f, d) ? Math.min(1, (get(DRIVES[d]) ?? 0) / 100) : null)) }; }; for (const [cell, [f, head, name]] of lights()) cells[cell] = one(f, head, name);
    const extra = beside().map(([f, h]) => one(f, h, f.name)); drawWith(c, w, h, { columns, rows, panel: panel(), cells, arrange: s.arranging && !panel(), held: held(), over: over() }, extra);
  };
  /** In Arrange, a drag takes a light to another cell. The light that was there takes its place. */
  const at = (e) => { const b = box.getBoundingClientRect(); return cellAt(b.width, b.height, { ...size(), panel: panel() }, e.clientX - b.left, e.clientY - b.top); };
  const down = (e) => { if (e.button || !s.arranging || panel()) return; const from = at(e); if (from === null || !lights().has(from)) return; newGesture(); setHeld(from); const move = (m) => setOver(at(m)), up = (u) => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); const to = at(u); batch(() => { setHeld(null); setOver(null); }); if (to === null || to === from) return; arrangeFx("Arrange the lights", (g) => { const key = (n) => Object.keys(g.cells).find((k) => g.cells[k] === n), a = key(from), b = key(to); g.cells[a] = to; if (b) g.cells[b] = from; return g; }); }; addEventListener("pointermove", move); addEventListener("pointerup", up); };
  /** Other rows and columns: the lights keep their order and fill the rows. */
  const lines = (part) => { newGesture(); arrangeFx("Rows and columns", (g) => { const n = Object.keys(g.cells).length, columns = part.columns ?? Math.ceil(n / part.rows), rows = Math.max(part.rows ?? 1, Math.ceil(n / columns)); return { columns, rows, cells: Object.fromEntries(Object.entries(g.cells).sort((a, b) => a[1] - b[1]).map(([k], i) => [k, i])) }; }); };
  const whole = (t) => (/^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= 128 ? "" : "1 to 128"), own = () => { const w = whom(); return w.length === 1 && !s.px.length ? w[0].id : w.length ? "own" : "all"; }, other = () => { const x = fxOf("Script")[0]; return x && x.shape !== NO_FX && JSON.stringify([x.layers, x.drives]) !== JSON.stringify([s.fx.layers, s.fx.drives]) ? x : null; };
  return (
    <View name="FX preview" flush reading={empty() ? `Example, ${EXAMPLE.columns} x ${EXAMPLE.rows}` : `${board().columns} x ${board().rows}, ${count()} ${count() === 1 ? "light" : "lights"}`} tools={<>
      <Pick label="For" name="The lights of the FX" picked={own()} onPick={(id) => id !== "own" && (/^\d+$/.test(id) ? select([Number(id)]) : pickGroup(id))} of={[...(own() === "own" ? [["own", `Selection (${whom().length})`]] : []), ...groups().map((g) => [g.id, g.name]), ...show.fixtures.filter((f) => canFx(f, "Script")).map((f) => [f.id, f.name])]} />
      <button type="button" class="b-small" aria-pressed={s.arranging} disabled={empty() || panel()} title={panel() ? "A panel has its own rows and columns" : "Put the lights into rows and columns"} onClick={() => set("arranging", !s.arranging)}>Arrange</button>
      <button type="button" class="b-small f-live" aria-pressed={fxLive()} title="Gives the FX to the Programmer, so it is on the stage" onClick={() => { newGesture(); setLive(!fxLive()); }}>On stage</button></>}>
      <div class="f-preview">
        <div class="f-name"><Edit id={`fx ${s.fx.of}`} press value={s.fx.shape} label="Name of the FX" onText={(t) => (s.fx.of ? renameFx(s.fx.of, t) : changeFx("Rename the FX", (fx) => { fx.shape = t; }))} /><small>{s.fx.of ? "Stored" : "Not stored"}</small><Show when={other()}>{(x) => <button type="button" class="b-small" title="These lights have another FX now" onClick={() => openFx(x(), x().of)}>Open {x().shape}</button>}</Show>
          <Show when={bars().length}><span class="f-bars"><For each={bars()}>{(d, i) => <span><i style={{ background: BARS[i() % BARS.length] }} />{d}</span>}</For></span></Show><small class="f-music">Simulated music{clock.track?.() ? `: ${clock.track().name}` : ""}</small></div>
        <Show when={s.arranging && !panel()}><div class="f-arrange"><Entry label="Columns" value={size().columns} refuse={whole} onText={(t) => lines({ columns: Number(t) })} /><Entry label="Rows" value={size().rows} refuse={whole} onText={(t) => lines({ rows: Number(t) })} /><span>Drag a light to its place.</span><button type="button" class="b-small" onClick={() => { newGesture(); arrangeFx("1 line", () => null); }}>Reset</button><button type="button" class="b-small" onClick={() => set("arranging", false)}>Done</button></div></Show>
        <div class="f-stage" ref={box} data-arrange={s.arranging && !panel() ? "" : undefined} onPointerDown={down}><Canvas moves={() => true} draw={draw} /></div>
      </div>
    </View>
  );
}

// ---- the channels
export function Drives() {
  const can = createMemo(drivesOf), has = (d) => s.fx.drives.includes(d), other = () => s.fx.drives.filter((d) => !can().includes(d));
  const press = (d) => { newGesture(); changeFx(`${has(d) ? "Leave" : "Drive"} ${d}`, (fx) => { fx.drives = has(d) ? fx.drives.filter((x) => x !== d) : Object.keys(DRIVES).filter((x) => x === d || has(x)); }); };
  return (<View name="Drives"><div class="f-drives"><div class="b-choice" role="group" aria-label="The channels that the FX moves"><div><For each={[...can(), ...other()]}>{(d) => <button type="button" aria-pressed={has(d)} title={can().includes(d) ? (has(d) ? `The FX moves ${d}` : `${d} keeps its value`) : `The selection has no ${d}`} data-lacks={can().includes(d) ? undefined : ""} onClick={() => press(d)}>{d}</button>}</For></div></div>
    <Show when={has("Colour") && can().includes("White")}><Choice short label="Colour with" options={WAYS} picked={s.fx.way} onPick={(way) => { newGesture(); changeFx("Colour with", (fx) => { fx.way = way; }); }} /></Show>
    <p class="b-none">{!s.fx.drives.length ? "Select 1 or more channels." : other().length ? `The selection has no ${other().join(", ")}.` : "The other channels keep their values."}</p></div></View>);
}

// ---- the layers
/** An amount with its own range. A double press gives the first value back. */
function Amount(p) { const fine = () => p.step ?? (p.whole ? 1 : (p.to - p.from) / 200), says = () => (p.whole ? Math.round(p.value) : Number(Number(p.value).toFixed(p.to - p.from > 20 ? 1 : 2))); return <label class="b-level" title={`${p.label}. Double-click: back to ${p.first}`} onDblClick={() => p.onChange(p.first)}><span>{p.label}</span><input type="range" min={p.from} max={p.to} step={fine()} value={p.value} onPointerDown={newGesture} onInput={(e) => p.onChange(Number(e.currentTarget.value))} /><b>{p.says ?? says()}</b></label>; }
export function FxLayers() {
  const ids = createMemo(() => [...s.fx.layers].reverse().map((x) => x.id), [], { equals: (a, b) => a.join() === b.join() }), [move, setMove] = createSignal(null); let list;
  /** A thing from a library becomes a layer, and a stored FX brings all of its layers. */
  const spotAt = (_, x, y) => { const rows = [...list.querySelectorAll("li")], i = rows.findIndex((r) => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; }); return s.fx.layers.length - (i < 0 ? rows.length : i); };
  onMount(() => onCleanup(target("layers", { takes: ["fx"], hint: "Drag it to the layers", spotAt, next: () => s.fx.layers.length, plan: () => ({ says: "Add it as a layer" }), put: (x, spot) => { const of = x.id.startsWith("Stored/") && storedFx(x.id.slice(7)); if (!of) return pickPattern(x.id.replace(/^Script\//, ""), true, spot); changeFx("Add layers", (fx) => { fx.layers.splice(spot, 0, ...copy(unwrap(of.def.layers)).map((l, i) => ({ ...l, id: `${Date.now().toString(36)}s${i}` }))); }); } })));
  const drag = (id) => (e) => { if (e.button) return; e.preventDefault(); newGesture(); const go = (m) => setMove({ id, to: spotAt(null, 0, m.clientY) }), up = () => { removeEventListener("pointermove", go); removeEventListener("pointerup", up); const got = move(); setMove(null); if (!got) return; changeFx("Move a layer", (fx) => { const from = fx.layers.findIndex((x) => x.id === id), [x] = fx.layers.splice(from, 1); fx.layers.splice(got.to > from ? got.to - 1 : got.to, 0, x); }); }; addEventListener("pointermove", go); addEventListener("pointerup", up); };
  const Row = (p) => {
    const x = () => s.fx.layers.find((l) => l.id === p.id) ?? { script: "Intensity/Wave", layers: [], colours: [] }, at = () => s.fx.layers.findIndex((l) => l.id === p.id), low = () => at() === 0, still = () => moveOf(x()), put = (what, part) => changeLayer(what, part, p.id);
    return (<li {...item(layerNow()?.id === p.id, () => set({ fxLayer: p.id, fxAdd: false }))} data-layer={p.id} data-off={x().on ? undefined : ""} data-line={move() && move().to === at() + 1 ? "above" : move() && !at() && move().to === 0 ? "below" : undefined} aria-selected={layerNow()?.id === p.id} onPointerDown={() => set({ fxLayer: p.id, fxAdd: false })}>
      <i class="f-grip" title="Drag to change the order" onPointerDown={drag(p.id)}>⠿</i><FxPicture of={() => ({ layers: [{ ...x(), on: true, level: 100, layer: "Normal" }] })} moves={() => x().on} /><b>{nameOfLayer(x())}</b>
      <select aria-label="How it mixes with the layers below" title={low() ? "The lowest layer has nothing below it" : "How it mixes with the layers below"} disabled={low() || still()} onChange={(e) => { newGesture(); put("Mix of a layer", { layer: e.currentTarget.value }); }}><For each={LAYERS}>{(l) => <option selected={(low() ? "Normal" : x().layer) === l}>{l}</option>}</For></select>
      <Amount label="Level" whole from={0} to={100} first={100} value={x().level} onChange={(level) => put("Level of a layer", { level })} />
      <button type="button" class="b-small" aria-pressed={x().on} aria-label={`${nameOfLayer(x())} on`} onClick={() => { newGesture(); put(x().on ? "Layer off" : "Layer on", { on: !x().on }); }}>{x().on ? "On" : "Off"}</button>
      <button type="button" class="b-small" aria-label={`Remove the layer ${nameOfLayer(x())}`} disabled={s.fx.layers.length < 2} title={s.fx.layers.length < 2 ? "An FX has 1 layer or more" : "Remove this layer"} onClick={() => removeLayer(p.id)}>×</button></li>);
  };
  return (<View name="Layers" reading={`${ids().length}, the highest first`} tools={<button type="button" class="b-small" aria-pressed={s.fxAdd} title="The next press on a script or a shape adds it as a new layer" onClick={() => { const on = !s.fxAdd; if (on) look("fxLibrary"); set({ fxAdd: on, say: on ? "Press a script or a shape" : "" }); }}>Add layer</button>}><ul class="f-layers" data-take="layers" data-over={heldOver("layers") ? "" : undefined} ref={list}><For each={ids()}>{(id) => <Row id={id} />}</For></ul></View>);
}
const removeLayer = (id) => { newGesture(); changeFx("Remove a layer", (fx) => { fx.layers = fx.layers.filter((x) => x.id !== id); }); };

// ---- the settings of 1 layer
const Group = (p) => <details class="f-group" open={p.open}><summary>{p.name}<small>{p.says}</small></summary><div>{p.children}</div></details>;
/** 1 colour: from the palettes, or his own. */
function Swatches(p) { return <div class="f-swatches"><Show when={p.none}><button type="button" aria-pressed={!p.value} title={p.none} onClick={() => p.onPick(null)}>{p.none}</button></Show><For each={show.palettes.filter((x) => x.kind === "Colour")}>{(x) => <button type="button" style={{ background: css(x.rgb) }} aria-label={x.name} title={x.name} aria-pressed={!!p.value && css(p.value) === css(x.rgb)} onClick={() => p.onPick([...x.rgb])} />}</For><button type="button" style={{ background: "#000" }} aria-label="Black" title="Black" aria-pressed={!!p.value && css(p.value) === css([0, 0, 0])} onClick={() => p.onPick([0, 0, 0])} /><input type="color" aria-label="Another colour" title="Another colour" value={hex(p.value ?? [1, 1, 1])} onInput={(e) => p.onPick(rgbOf(e.currentTarget.value))} /></div>; }
const hex = (c) => `#${c.map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("")}`, rgbOf = (t) => [1, 3, 5].map((i) => parseInt(t.slice(i, i + 2), 16) / 255), many = (n, unit) => (n ? `${Math.round(n * 100) / 100} ${unit === "Seconds" ? "s" : n === 1 ? "beat" : "beats"}` : "Off");
export function FxSettings() {
  const x = () => layerNow() ?? LAYER, [slot, setSlot] = createSignal(0), can = createMemo(() => (s.scripts || x().script?.includes("/")) && scriptsReady(x().script) ? about(x().script) : { colours: 0, settings: [] }), move = () => !!moveOf(x()), put = (what, part) => changeLayer(what, part), one = (what, part) => { newGesture(); put(what, part); };
  const value = (q) => x().settings[q.id] ?? q.first, setting = (q, v) => put(q.name, { settings: { ...x().settings, [q.id]: v } }), those = createMemo(() => can().settings.filter((q) => !q.when || q.when.choices.includes(`${value(can().settings.find((y) => y.id === q.when.id))}`)).map((q) => q.id), [], { equals: (a, b) => a.join() === b.join() }), at = () => Math.min(slot(), Math.max(0, can().colours - 1));
  const colour = (rgb) => put("Colour", { colours: Array.from({ length: Math.max(can().colours, x().colours.length) }, (_, i) => (i === at() ? rgb : x().colours[i] ?? x().colours[0])) }), first = (k) => LAYER[k], changed = (...keys) => (keys.some((k) => JSON.stringify(x()[k]) !== JSON.stringify(first(k))) ? "changed" : "");
  const Pickk = (p) => <Choice short label={p.label} options={p.of} says={p.says} picked={x()[p.key1]} onPick={(v) => one(p.label, { [p.key1]: v })} />, unit = () => x().per;
  const One = (p) => { const q = () => can().settings.find((y) => y.id === p.id); return <Show when={q()}><Show when={q().kind === "amount"} fallback={<Show when={q().kind === "choice"} fallback={<Show when={q().kind === "colour"} fallback={<Entry label={q().name} value={`${value(q())}`} refuse={() => ""} onText={(t) => setting(q(), t)} />}><label class="f-colour"><span>{q().name}</span><input type="color" value={value(q())} onInput={(e) => setting(q(), e.currentTarget.value)} /></label></Show>}><Choice short label={q().name} options={q().choices} picked={`${value(q())}`} onPick={(v) => { newGesture(); setting(q(), v); }} /></Show>}><Amount label={q().name} whole={q().whole} from={q().from} to={q().to} first={q().first} value={Number(value(q()))} onChange={(v) => setting(q(), v)} /></Show></Show>; };
  return (<View name="FX settings" reading={nameOfLayer(x())}><div class="f-settings">
    <Show when={!move()}><Group open name="Colours" says={changed("colours", "invert", "background")}>
      <Show when={can().colours} fallback={<p class="b-none">{nameOfLayer(x())} has its own colours.</p>}>
        <div class="f-slots"><For each={Array.from({ length: can().colours }, (_, i) => i)}>{(i) => <button type="button" aria-label={`Colour ${i + 1}`} aria-pressed={at() === i} style={{ background: css((x().colours[i] ?? x().colours[0]).map((v) => (x().invert ? 1 - v : v))) }} onClick={() => setSlot(i)}>{i + 1}</button>}</For>
          <button type="button" class="b-small" title="This colour as the script starts" onClick={() => { newGesture(); colour(COLOURS[at()]); }}>Reset</button><button type="button" class="b-small" title="All colours as the script starts" onClick={() => one("Reset the colours", { colours: copy(COLOURS), invert: false })}>Reset all</button><button type="button" class="b-small" aria-pressed={x().invert} onClick={() => one("Invert the colours", { invert: !x().invert })}>Invert</button></div>
        <Swatches value={x().colours[at()] ?? x().colours[0]} onPick={colour} /></Show>
      <span class="f-label">Background</span><Swatches none="Off" value={x().background} onPick={(background) => put("Background", { background })} /></Group></Show>
    <Show when={those().length}><Group open name={x().script?.includes("/") ? "Shape" : "Script"} says={Object.keys(x().settings).length ? "changed" : ""}><For each={those()}>{(id) => <One id={id} />}</For><Show when={Object.keys(x().settings).length}><button type="button" class="b-small" onClick={() => one("Reset the settings", { settings: {} })}>Reset</button></Show></Group></Show>
    <Group open name="Speed and order" says={changed("speed", "per", "order", "back", "fadeIn", "hold", "fadeOut")}>
      <Pickk label="Speed" key1="speed" of={RATES} says={(v) => ({ 0.25: "¼", 0.5: "½" })[v] ?? `${v} x`} /><Choice label="Direction" options={DIRECTIONS} picked={DIRECTIONS[Number(x().back)]} onPick={(d) => one("Direction", { back: d === "Backward" })} />
      <Show when={!move()}><Pickk label="Follows" key1="per" of={UNITS} says={(u) => (u === "Beats" ? "Tempo" : "Seconds")} /><Pickk label="Order" key1="order" of={ORDERS} /><Show when={x().order !== "Loop" || x().back}><Pickk label="Length of 1 round" key1="round" of={ROUNDS} says={(n) => `${n} ${unit() === "Beats" ? "beats" : "s"}`} /></Show>
        <Amount label="Fade in" from={0} to={4} step={0.05} first={0} value={x().fadeIn} says={many(x().fadeIn, unit())} onChange={(fadeIn) => put("Fade in", { fadeIn })} /><Amount label="Hold" from={0} to={4} step={0.25} first={0} value={x().hold} says={many(x().hold, unit())} onChange={(hold) => put("Hold", { hold })} /><Amount label="Fade out" from={0} to={4} step={0.05} first={0} value={x().fadeOut} says={many(x().fadeOut, unit())} onChange={(fadeOut) => put("Fade out", { fadeOut })} /></Show></Group>
    <Show when={!move()}><Group open name="Place" says={changed("turn", "mirror", "blend", "x", "y")}>
      <Pickk label="Turn" key1="turn" of={TURNS} says={(d) => `${d}°`} /><Pickk label="Mirror" key1="mirror" of={MIRRORS} /><Show when={x().mirror !== "Off"}><Pickk label="Blend of the mirror" key1="blend" of={BLENDS} /></Show>
      <Amount label="Offset X" whole from={-fxBoard().columns} to={fxBoard().columns} first={0} value={x().x} onChange={(v) => put("Offset X", { x: v })} /><Amount label="Offset Y" whole from={-fxBoard().rows} to={fxBoard().rows} first={0} value={x().y} onChange={(v) => put("Offset Y", { y: v })} /></Group>
      <Group open name="On the beat" says={changed("beat")}><Pickk label="Each beat" key1="beat" of={ON_BEAT} /><Show when={x().beat !== "Off"}><Pickk label="Beat parts" key1="parts" of={PARTS} /><Pickk label="Along" key1="along" of={ALONG} /></Show></Group>
      <Show when={s.fx.layers[0]?.id !== x().id}><Group open name="In the layers" says={changed("gives")}><Pickk label="Gives" key1="gives" of={GIVES} /></Group></Show></Show>
  </div></View>);
}
const own = () => s.fx.of && storedFx(s.fx.of);
export const fxActions = {
  what: () => s.fx.shape,
  list: () => [
    { name: "Store", key: "S", main: true, sub: "New FX", off: s.fx.drives.length ? undefined : "The FX drives no channel", run: () => { newGesture(); storeFx(); } },
    { name: "Replace", key: "⇧S", wide: 1.4, sub: own()?.name, off: own() ? undefined : "This FX is not stored", run: () => { newGesture(); storeFx(own()); } },
    { name: "Rename", key: "W", off: undefined, run: () => { look("fxPreview"); set("naming", `fx ${s.fx.of}`); } },
    { name: "On stage", key: "O", on: fxLive(), off: undefined, run: () => { newGesture(); setLive(!fxLive()); } },
    { name: "Record", key: "R", colour: "manual", on: s.record === "add" || undefined, off: holding().length ? undefined : "Press On stage first", run: () => set({ record: s.record ? null : "add", name: s.record ? null : nameOfHand() }) },
    { name: "Add layer", key: "L", on: s.fxAdd || undefined, run: () => { look("fxLibrary"); set({ fxAdd: !s.fxAdd, say: s.fxAdd ? "" : "Press a script or a shape" }); } },
    { name: "New", key: "N", run: () => { newGesture(); openFx(newFx("Intensity/Wave")); } },
    { name: "Remove layer", key: "Backspace", keyName: "⌫", wide: 1.3, last: true, colour: "danger", off: s.fx.layers.length > 1 ? undefined : "An FX has 1 layer or more", run: () => removeLayer(layerNow().id) }],
};
