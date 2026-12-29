// Programmer: whom (the cards), what (all channels in groups), what the hand holds, and where it goes (the page). All of it is in view at the same time.
import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Fader, XY } from "../../../ui/src/kit/index.ts";
import { Actions, light, lightOf, Panes, Rig, View } from "./parts.jsx";
import { boardOf, colourOf, css, GROUPS, hasColour, headsOf, hsv, LETTERS, lettersOf } from "./model.js";
import { Page } from "./page.jsx";
import { change, fixture, give, giveColour, groups, holding, inHand, pick, release, s, select, selected, set, show, stackOf, step, storeGroup, storePalette, targets, type, update, usePalette, value } from "./store.js";

function Whom() {
  const on = (g) => g.ids.length && g.ids.every((id) => s.sel.includes(id));
  return (
    <View name="Selection" reading={s.sel.length ? `${s.sel.length} of ${show.fixtures.length}` : ""} tools={<div class="b-quick">
      <button type="button" onClick={() => step(-1)}>Previous</button><button type="button" onClick={() => step(1)}>Next</button><button type="button" disabled={s.sel.length < 2} onClick={() => select(s.sel.filter((_, i) => i % 2 === 0))}>Each second</button><button type="button" onClick={() => select(show.fixtures.filter((f) => !s.sel.includes(f.id)).map((f) => f.id))}>Invert</button></div>}>
      <Show when={show.fixtures.length} fallback={<button type="button" class="b-first" onClick={() => set("layout", "Patch")}><b>No fixture</b><span>Add fixtures in Patch</span></button>}>
        <div class="b-whom"><h4>Groups</h4><div><For each={groups()}>{(g) => <button type="button" class="b-card" aria-pressed={on(g)} onClick={(e) => (e.metaKey || e.shiftKey ? select([...new Set([...s.sel, ...g.ids])]) : select([...g.ids]))}><i style={{ background: lightOf(g.ids[0]) }} /><b>{g.name}</b><small>{g.ids.length}</small></button>}</For></div>
          <h4>Fixtures</h4><div><For each={show.fixtures}>{(f) => <button type="button" class="b-card" aria-pressed={s.sel.includes(f.id)} data-hand={holding().includes(f) ? "" : undefined} onClick={(e) => pick(f.id, e)}><i style={{ background: lightOf(f.id) }} /><b>{f.name}</b><small>{Math.round(value(f, null, lettersOf(f).includes("d") ? "d" : lettersOf(f)[0]) ?? 0)}%</small></button>}</For></div></div>
      </Show>
    </View>
  );
}

/** The pixels of a panel or the heads of 1 fixture as a board: a drag selects, then each control works on these pixels only. */
function Board(p) {
  let canvas; const f = () => p.f, dims = () => boardOf(f());
  const [drag, setDrag] = createSignal(null);
  const cell = (e) => { const b = canvas.getBoundingClientRect(), [c, r] = dims(); return [Math.max(0, Math.min(c - 1, Math.floor(((e.clientX - b.left) / b.width) * c))), Math.max(0, Math.min(r - 1, Math.floor(((e.clientY - b.top) / b.height) * r)))]; };
  const down = (e) => { canvas.setPointerCapture(e.pointerId); const from = cell(e), was = e.shiftKey || e.metaKey ? [...s.px] : []; const make = (to) => { const [c] = dims(), out = []; for (let y = Math.min(from[1], to[1]); y <= Math.max(from[1], to[1]); y++) for (let x = Math.min(from[0], to[0]); x <= Math.max(from[0], to[0]); x++) out.push(y * c + x); return out; };
    const move = (m) => { setDrag(true); set("px", [...new Set([...was, ...make(cell(m))])]); }, up = () => { canvas.removeEventListener("pointermove", move); canvas.removeEventListener("pointerup", up); setDrag(null); }; canvas.addEventListener("pointermove", move); canvas.addEventListener("pointerup", up); move(e); };
  onMount(() => { let raf; const loop = () => { const l = light.get(f().id), [c, r] = dims(), w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(2, devicePixelRatio); if (l && w) { if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = w * d; canvas.height = h * d; } const g = canvas.getContext("2d"); g.setTransform(d, 0, 0, d, 0, 0); g.fillStyle = "#0b0a09"; g.fillRect(0, 0, w, h); const dx = w / c, dy = h / r, mark = new Set(s.px);
        for (let i = 0; i < c * r; i++) { const x = (i % c) * dx, y = Math.floor(i / c) * dy, v = [0, 1, 2].map((k) => l.rgb[i * 3 + k]); g.fillStyle = Math.max(...v) < 0.02 ? "#1d1a17" : css(v); g.fillRect(x + 0.5, y + 0.5, dx - 1, dy - 1); if (mark.has(i)) { g.strokeStyle = "#f4efe6"; g.lineWidth = 1.5; g.strokeRect(x + 1, y + 1, dx - 2, dy - 2); } } } raf = requestAnimationFrame(loop); }; loop(); onCleanup(() => cancelAnimationFrame(raf)); });
  const all = () => Array.from({ length: headsOf(f()) }, (_, i) => i), c = () => dims()[0];
  const TOOLS = [["All", () => []], ["Left half", () => all().filter((i) => i % c() < c() / 2)], ["Right half", () => all().filter((i) => i % c() >= c() / 2)], ["Each second", () => (s.px.length ? s.px : all()).filter((i, n) => (s.px.length ? n % 2 === 0 : (i % c()) % 2 === 0))], ["Every second row", () => all().filter((i) => Math.floor(i / c()) % 2 === 0)], ["Invert", () => { const x = new Set(s.px); return all().filter((i) => !x.has(i)); }]];
  return (<div class="b-board"><div class="b-board-tools"><b>{f().panel ? "Pixels" : "Heads"}</b><span>{s.px.length ? `${s.px.length} of ${headsOf(f())} selected` : `all ${headsOf(f())}`}</span><For each={TOOLS}>{([n, run]) => <button type="button" onClick={() => set("px", run())}>{n}</button>}</For>
    <button type="button" class="b-rainbow" title="Spreads all colours over the selected pixels" onClick={() => { const list = s.px.length ? [...s.px] : all(), was = [...s.px]; set("px", list); give((_, i, n) => { const [r, g, b] = hsv(i / n, 1); return { r: r * 100, g: g * 100, b: b * 100, w: 0 }; }); set("px", was); }}>Rainbow</button></div>
    <canvas ref={canvas} data-drag={drag() ? "" : undefined} style={{ height: `${Math.max(34, Math.min(170, dims()[1] * 22))}px` }} aria-label="Drag over the pixels to select them" onPointerDown={down} /></div>);
}

function What() {
  const list = selected, has = createMemo(() => { const l = new Set(list().flatMap(lettersOf)); return Object.keys(LETTERS).filter((x) => l.has(x)); });
  const kinds = createMemo(() => GROUPS.filter((g) => has().some((l) => LETTERS[l][1] === g)));
  createEffect(() => { if (s.only !== "All" && list().length && !kinds().includes(s.only)) set("only", "All"); });
  const now = (l) => { const t = targets().find(([f]) => lettersOf(f).includes(l)); return t ? Math.round(value(t[0], t[1], l) ?? 0) : 0; };
  const mixed = (l) => { const t = targets().filter(([f]) => lettersOf(f).includes(l)); if (t.some(([f, h]) => h === null && Object.entries(s.hand).some(([k, v]) => k.startsWith(`${f.id}/`) && l in v))) return true; return t.length > 1 && t.length < 400 && new Set(t.map(([f, h]) => Math.round(value(f, h, l) ?? 0))).size > 1; };
  const held = (l) => targets().some(([f, h]) => inHand(f, h, l));
  const One = (p) => <div class="b-fader" data-last={s.last === p.l ? "" : undefined} onPointerDown={() => set("last", p.l)}><Fader label={LETTERS[p.l][0]} most={100} value={now(p.l)} held={held(p.l)} says={mixed(p.l) ? "various" : `${now(p.l)}`} onChange={(v) => { set("last", p.l); give(() => ({ [p.l]: v })); }} /></div>;
  // The place on the colour field follows the values, so it is right also after a palette or another selection.
  const [hue, setHue] = createSignal([0, 0]);
  const spot = createMemo(() => { const t = targets().find(([f]) => hasColour(f)); if (!t) return [0, 0]; const [r, g, b] = colourOf(t[0], (l) => (l === "d" ? 100 : value(t[0], t[1], l))), top = Math.max(r, g, b), low = Math.min(r, g, b); if (top < 0.02 || top === low) return [hue()[0], 0]; const h = (top === r ? ((g - b) / (top - low) + 6) % 6 : top === g ? (b - r) / (top - low) + 2 : (r - g) / (top - low) + 4) / 6; return [Math.round(h * 100) % 100, Math.round(((top - low) / top) * 100)]; });
  const Group = (p) => { const letters = () => has().filter((l) => LETTERS[l][1] === p.name); return (
    <section class="b-group" data-kind={p.name}><h3>{p.name}</h3><div class="b-group-body">
      <Show when={p.name === "Colour" && list().some(hasColour)}><div class="b-xy"><XY kind="colour" label="Colour" across={spot()[0]} up={spot()[1]} onChange={(a, u) => { setHue([a, u]); giveColour(hsv(a / 100, u / 100)); }} /></div></Show>
      <Show when={p.name === "Position" && has().includes("P") && has().includes("T")}><div class="b-xy"><XY label="Pan and tilt" across={now("P")} up={now("T")} held={held("P")} onChange={(a, u) => { set("last", "P"); give(() => ({ P: a, T: u })); }} /></div></Show>
      <For each={letters()}>{(l) => <One l={l} />}</For></div></section>); };
  const board = () => (list().length === 1 && headsOf(list()[0]) > 1 ? list()[0] : null);
  return (
    <View name="Channels" reading={list().length === 1 ? list()[0].name : list().length ? `${list().length} fixtures` : ""} tools={null}>
      <div class="b-what-wrap">
        <div class="b-filter" role="tablist" aria-label="Filter the channels"><For each={["All", ...(list().length ? kinds() : GROUPS)]}>{(g) => <button type="button" role="tab" aria-selected={s.only === g} disabled={!list().length} data-hand={g !== "All" && has().some((l) => LETTERS[l][1] === g && held(l)) ? "" : undefined} onClick={() => set("only", g)}>{g}</button>}</For></div>
        <div class="b-editors"><Show when={list().length} fallback={<p class="b-none">Select a group or a fixture. All its channels show here.</p>}>
          <Show when={board()} keyed>{(f) => <Board f={f} />}</Show>
          <div class="b-groups"><For each={kinds().filter((k) => s.only === "All" || s.only === k)}>{(k) => <Group name={k} />}</For></div></Show></div>
      </div>
    </View>
  );
}

function Hold() {
  const text = (f) => { const own = s.hand[f.id] ?? {}, px = Object.keys(s.hand).filter((k) => k.startsWith(`${f.id}/`) && Object.keys(s.hand[k]).length).length; return [...Object.entries(own).map(([l, v]) => `${LETTERS[l][0]} ${v}`), px && `${px} ${f.panel ? "pixels" : "heads"}`].filter(Boolean).join(", "); };
  const kinds = () => { const l = new Set(selected().flatMap(lettersOf)); return ["Colour", "Position", "Beam"].filter((g) => [...l].some((x) => LETTERS[x][1] === g)); };
  return (<>
    <View name="In the hand" reading={holding().length ? `${holding().length}` : ""}>
      <Show when={holding().length} fallback={<p class="b-none">Nothing. Each value that you change is here until you record or release it.</p>}><ul class="b-held"><For each={holding()}>{(f) => <li><button type="button" class="b-held-name" onClick={(e) => pick(f.id, e)}><i style={{ background: lightOf(f.id) }} /><b>{f.name}</b><small>{text(f)}</small></button><button type="button" class="b-x" aria-label={`Release ${f.name}`} onClick={() => release(f.id)}>Release</button></li>}</For></ul></Show>
    </View></>);
  void kinds;
}
function Palettes() {
  const kinds = ["Colour", "Position", "Beam"], can = (k) => selected().some((f) => (k === "Colour" ? hasColour(f) : lettersOf(f).some((l) => LETTERS[l][1] === k)));
  return (<View name="Palettes"><div class="b-pals"><For each={kinds}>{(k) => <section><header><h4>{k}</h4><button type="button" disabled={!can(k)} onClick={() => storePalette(k)}>Store</button></header><div><For each={show.palettes.filter((p) => p.kind === k)}>{(p) => <button type="button" class="b-pal" disabled={!can(k)} style={{ "--own": p.rgb ? css(p.rgb) : "var(--edge)" }} onClick={() => usePalette(p)}>{p.name}</button>}</For></div></section>}</For></div></View>);
}

export function Programmer() {
  let box; const n = () => holding().length, top = () => Object.entries(s.play).filter(([, p]) => p).sort((a, b) => b[1].at - a[1].at)[0];
  const enter = () => <label class="b-type-value"><span>{LETTERS[s.last]?.[0] ?? "Value"}</span><input ref={box} placeholder="50 or 0 to 100" aria-label="Type a value or a range" onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") { type(e.currentTarget.value); e.currentTarget.value = ""; } if (e.key === "Escape") e.currentTarget.blur(); }} /></label>;
  return (<>
    <Panes name="prog" items={[
      { id: "work", least: 520, view: () => <Panes name="prog-work" dir="rows" items={[{ id: "rig", size: 186, low: 104, least: 70, view: () => <View name="Rig" flush><Rig /></View> }, { id: "what", least: 200, view: () => <What /> }, { id: "whom", size: 178, low: 164, least: 110, view: () => <Whom /> }]} /> },
      { id: "side", size: 430, least: 300, view: () => <Panes name="prog-side" dir="rows" items={[{ id: "hold", size: 190, low: 130, least: 90, view: () => <Hold /> }, { id: "pal", least: 160, view: () => <Palettes /> }, { id: "page", size: 330, low: 250, least: 160, view: () => <View name={s.record ? "Press the cell for Record" : "Page"}><Page small /></View> }]} /> }]} />
    <Actions what={() => (s.record ? "Record: press a cell" : s.sel.length ? (s.sel.length > 1 ? `${s.sel.length} fixtures` : fixture(s.sel[0])?.name) : "Programmer")} list={() => [
      { name: "Record", key: "R", colour: "manual", main: n() > 0, on: s.record || undefined, off: n() ? undefined : "Nothing in the hand", run: () => set("record", !s.record) },
      { name: top() ? `Update ${stackOf(Number(top()[0]))?.name}` : "Update", key: "U", off: n() && top() ? undefined : "Nothing to update", run: update },
      { name: "Release all", key: "Backspace", keyName: "⌫", off: n() ? undefined : "Nothing in the hand", run: () => release() },
      s.sel.length > 0 && { view: enter },
      s.sel.length > 0 && { name: "Highlight", key: "H", on: s.high, run: () => set("high", !s.high) },
      s.sel.length > 1 && { name: "Store group", key: "G", run: storeGroup }]} />
  </>);
}
export { change };
