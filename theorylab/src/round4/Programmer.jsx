// Programmer: whom (the cards), what (all channels in groups), what the hand holds, and where it goes (the page). All of it is in view at the same time.
import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Fader, XY } from "../../../ui/src/kit/index.ts";
import { Actions, brightOf, Choice, Edit, Entry, light, lightOf, Panes, Rig, shown, Slide, View } from "./parts.jsx";
import { boardOf, canFx, colourOf, css, FX, GROUPS, groupOf, headsOf, fxOn, hsv, LETTERS, lettersOf, mixes, nameOf, NO_FX, ownerOf, slotsOf, STAND_KINDS, stripes } from "./model.js";
import { Page, paint } from "./page.jsx";
import { Cues, place } from "./Cues.jsx";
import { askGroup, boardOn, canGive, choose, dropCues, editCue, freeCell, moveCue, newCue, plays, recordTo, stackNow, fxOf, give, giveColour, giveFx, groups, holder, holdersOf, holding, inHand, nameOfHand, paletteUse, pick, pickGroup, release, removeGroup, renameGroup, renamePalette, s, select, selectNumbers, set, setStand, show, stackOf, step, storeGroup, storePalette, takeAll, targets, thing, type, update, updateGoal, updateName, usePalette, value, whom, wordsOf } from "./store.js";

/** The groups as cards: a press selects. While he stores a group, a press puts the selected fixtures in it. */
export function Groups(p) {
  const wait = () => s.store === "group", own = (g) => g.id !== "all";
  return (<><For each={groups()}>{(g) => <button type="button" class="b-card" data-idea={own(g) && !g.ids.length ? "" : undefined} data-wait={wait() && own(g) ? "" : undefined} disabled={wait() && !own(g)} aria-pressed={!wait() && s.grp.includes(g.id)} data-hand={!p.plain && holding().some((f) => f.id === g.id) ? "" : undefined} onClick={(e) => (wait() ? storeGroup(g.id) : pickGroup(g.id, e))}><i style={{ background: lightOf(g.ids[0] ?? g.id, p.plain ? shown : light) }} /><b>{own(g) ? <Edit id={g.id} value={g.name} label="Name of the group" onText={(t) => renameGroup(g.id, t)} /> : g.name}</b><small>{wait() && own(g) ? `Add ${s.sel.length} here` : g.ids.length || "no fixtures yet"}</small></button>}</For>
    <button type="button" class="b-card b-more" data-wait={wait() ? "" : undefined} onClick={() => { if (!wait()) select([]); storeGroup(); }}><b>+</b><small>{wait() ? `New group of ${s.sel.length}` : "New group"}</small></button>
    <Show when={!p.plain && s.grp.length === 1 && thing(s.grp[0])?.stand}>{(own) => <StandsFor id={s.grp[0]} of={own()} />}</Show></>);
}
/** What a group with no fixture stands for: its picture, its channels, and the quantity that Patch offers later. */
function StandsFor(p) {
  const whole = (most) => (t) => (/^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= most ? "" : `1 to ${most}`), put = (part) => setStand(s.grp[0], part), Size = (q) => <Entry label={q.label} value={p.of[q.of]} refuse={whole(q.most)} onText={(t) => put({ [q.of]: Number(t) })} />;
  return <div class="b-stands"><Choice label="Planned fixtures" options={STAND_KINDS} says={(k) => (k === "Any" ? "Any fixture" : k)} picked={p.of.kind} onPick={(kind) => put({ kind })} />
    <Show when={p.of.kind === "Pixel panel"} fallback={<Size label="Quantity" of="n" most={64} />}><Size label="Columns" of="cols" most={128} /><Size label="Rows" of="rows" most={64} /></Show></div>;
}
function Whom() {
  const count = () => [s.grp.length && `${s.grp.length} ${s.grp.length > 1 ? "groups" : "group"}`, s.sel.length && `${s.sel.length} of ${show.fixtures.length} fixtures`].filter(Boolean).join(", ");
  return (
    <View name="Selection" reading={count()} tools={<Show when={show.fixtures.length || boardOn()}><div class="b-quick">
      <Show when={show.fixtures.length}><input class="b-search" placeholder="Numbers: 1 to 4, 9" aria-label="Select fixtures by their numbers" onKeyDown={(e) => { if (e.key === "Enter") selectNumbers(e.currentTarget.value); if (e.key === "Enter" || e.key === "Escape") { e.currentTarget.value = ""; e.currentTarget.blur(); } }} />
      <button type="button" onClick={() => step(-1)}>Previous</button><button type="button" onClick={() => step(1)}>Next</button></Show><button type="button" disabled={s.sel.length < 2 && !boardOn()} onClick={() => (boardOn() ? set("px", everySecond(boardOn())) : select(s.sel.filter((_, i) => i % 2 === 0)))}>Odd</button><button type="button" disabled={!show.fixtures.length} onClick={() => select(show.fixtures.filter((f) => !s.sel.includes(f.id)).map((f) => f.id))}>Invert</button></div></Show>}>
      <div class="b-whom"><h4>Groups</h4><div><Groups /></div>
        <Show when={show.fixtures.length}><h4>Fixtures</h4><div><For each={show.fixtures}>{(f) => <button type="button" class="b-card" aria-pressed={s.sel.includes(f.id)} data-hand={holding().includes(f) ? "" : undefined} onClick={(e) => pick(f.id, e)}><i style={{ background: lightOf(f.id) }} /><b>{f.name}</b><small>No. {f.no} · {brightOf(f.id)}%</small></button>}</For></div></Show></div>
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
    <canvas ref={canvas} data-drag={drag() ? "" : undefined} style={{ height: `${Math.max(34, Math.min(170, dims()[1] * 22))}px` }} aria-label="Drag over the pixels to select them" onPointerDown={down} /></div>);
}

// The values of the selection as the controls show them.
const raw = (l) => { const t = targets(); return t.length === 1 && t[0][0].group && t[0][1] === null ? holder()[t[0][0].id]?.[l] : undefined; };
const those = (l) => targets().filter(([f]) => lettersOf(f).includes(l)).map(([f, h]) => value(f, h, l) ?? 0);
const now = (l) => Math.round(those(l)[0] ?? 0);
const mixed = (l) => { const t = targets().filter(([f]) => lettersOf(f).includes(l)); if (t.some(([f, h]) => h === null && Object.entries(holder()).some(([k, v]) => k.startsWith(`${f.id}/`) && l in v))) return true; return t.length > 1 && t.length < 400 && new Set(those(l).map(Math.round)).size > 1; };
const held = (l) => targets().some(([f, h]) => inHand(f, h, l));
/** Where the heads look: the pad for pan and tilt, and Fan. The Programmer and the light of a cue use it. */
export function Aim() {
  // The pad moves all heads by the same way, so a fan stays a fan: with different values only the drag counts, and not the place of the press. With Shift it moves 1 axis: the one that went first.
  const pad = { shift: false, axis: null, last: null }, mods = (e) => { if (e.type === "pointerdown") pad.last = null; if (e.type === "pointerdown" || !e.shiftKey) pad.axis = null; pad.shift = e.shiftKey; }; onMount(() => { addEventListener("pointermove", mods, true); addEventListener("pointerdown", mods, true); }); onCleanup(() => { removeEventListener("pointermove", mods, true); removeEventListener("pointerdown", mods, true); });
  const aim = (a, u) => {
    const from = pad.last ?? (mixed("P") || mixed("T") ? [a, u] : [now("P"), now("T")]); let p = a - from[0], t = u - from[1]; pad.last = [a, u]; if (!p && !t) return;
    if (pad.shift) { pad.axis ??= Math.abs(p) > Math.abs(t) ? "P" : "T"; if (pad.axis === "P") t = 0; else p = 0; }
    const go = (f, h, l, by) => { const v = holder()[f.id]?.[l]; return h === null && Array.isArray(v) ? v.map((x) => x + by) : (value(f, h, l) ?? 50) + by; };
    give("Position", (f, i) => { const h = targets()[i][1]; return { P: go(f, h, "P", p), T: go(f, h, "T", t) }; });
  };
  // Fan opens the heads to the left and to the right of where they look now.
  const pans = () => (Array.isArray(raw("P")) ? raw("P") : those("P")), wide = () => Math.round(Math.max(...pans()) - Math.min(...pans())), middle = (v) => v.reduce((a, b) => a + b, 0) / v.length;
  const fan = (x) => give("Fan", (f, i, n) => { const v = holder()[f.id]?.P, own = f.group && targets()[i][1] === null, c = middle(own ? [v ?? value(f, null, "P")].flat() : pans()), half = Math.min(x / 2, c, 100 - c); return { P: own ? [c - half, c + half] : n > 1 ? c - half + (2 * half * i) / (n - 1) : c }; });
  return (<><div class="b-xy"><XY label="Pan and tilt" across={now("P")} up={now("T")} held={held("P")} onChange={aim} /></div><div class="b-fader"><Fader label="Fan" most={100} value={wide()} held={held("P") && wide() > 0} says={`${wide()}`} onChange={fan} /></div></>);
}
function What() {
  const list = whom, has = createMemo(() => { const l = new Set(list().flatMap((f) => f.shows ?? lettersOf(f))); return Object.keys(LETTERS).filter((x) => l.has(x)); });
  const mixing = () => has().some((l) => "rc".includes(l)), kinds = createMemo(() => GROUPS.filter((g) => has().some((l) => LETTERS[l][1] === g)));
  createEffect(() => { if (s.only !== "All" && list().length && !kinds().includes(s.only)) set("only", "All"); });
  const Slots = (p) => { const f = () => list().find((x) => slotsOf(x, p.l)); return <Show when={f()}><div class="b-slots" role="group" aria-label={LETTERS[p.l][0]}><For each={slotsOf(f(), p.l)}>{([name, at, colour]) => <button type="button" aria-pressed={Math.abs(now(p.l) - at) < 0.6} title={name} onClick={() => give(LETTERS[p.l][0], () => ({ [p.l]: at }))}><Show when={colour}><i style={{ background: colour }} /></Show>{name}</button>}</For></div></Show>; };
  const One = (p) => <div class="b-fader" data-last={s.last === p.l ? "" : undefined} onPointerDown={() => set("last", p.l)}><Fader label={LETTERS[p.l][0]} most={100} value={now(p.l)} held={held(p.l)} says={Array.isArray(raw(p.l)) ? raw(p.l).join(" to ") : mixed(p.l) ? "various" : `${now(p.l)}`} onChange={(v) => { set("last", p.l); give(LETTERS[p.l][0], () => ({ [p.l]: v })); }} /></div>;
  // The place on the colour field follows the values, so it is right also after a palette or another selection.
  const [hue, setHue] = createSignal([0, 0]);
  const spot = createMemo(() => { const t = targets().find(([f]) => mixes(f)); if (!t) return [0, 0]; const [r, g, b] = colourOf(t[0], (l) => (l === "d" ? 100 : l === "C" ? undefined : value(t[0], t[1], l))), top = Math.max(r, g, b), low = Math.min(r, g, b); if (top < 0.02 || top === low) return [hue()[0], 0]; const h = (top === r ? ((g - b) / (top - low) + 6) % 6 : top === g ? (b - r) / (top - low) + 2 : (r - g) / (top - low) + 4) / 6; return [Math.round(h * 100) % 100, Math.round(((top - low) / top) * 100)]; });
  const Group = (p) => { const letters = () => has().filter((l) => LETTERS[l][1] === p.name); return (
    <section class="b-group" data-kind={p.name}><h3>{p.name}</h3><div class="b-group-body">
      <Show when={p.name === "Colour" && mixing()}><div class="b-xy"><XY kind="colour" label="Colour" across={spot()[0]} up={spot()[1]} onChange={(a, u) => { setHue([a, u]); giveColour(hsv(a / 100, u / 100)); }} /></div></Show>
      <Show when={p.name === "Position" && has().includes("P") && has().includes("T")}><Aim /></Show>
      <For each={letters()}>{(l) => <One l={l} />}</For><For each={s.only === "All" && mixing() ? [] : letters().filter((l) => "CG".includes(l))}>{(l) => <Slots l={l} />}</For></div></section>); };
  // The heads of a group with no fixture show after Odd, so all channels keep their room.
  const board = () => { const f = boardOn(); return f && (!f.stand || f.wall || s.px.length) ? f.id : null; };
  // All groups stay in view: the faders get as low as 1, 2 or 3 lines need.
  let area; const fit = () => { if (!area) return; for (const n of [1, 2, 3]) { area.style.setProperty("--rows", n); if (area.scrollHeight <= area.clientHeight + 2) break; } };
  onMount(() => { const seen = new ResizeObserver(fit); createEffect(() => { has(); s.only; s.px; queueMicrotask(() => { seen.disconnect(); if (area) { seen.observe(area); fit(); } }); }); onCleanup(() => seen.disconnect()); });
  return (
    <View name="Channels" reading={list().length ? nameOf(list()) : ""} tools={null}>
      <div class="b-what-wrap">
        <div class="b-filter" role="tablist" aria-label="Filter the channels"><For each={["All", ...(list().length ? kinds() : GROUPS)]}>{(g) => <button type="button" role="tab" aria-selected={s.only === g} disabled={!list().length} data-hand={g !== "All" && has().some((l) => LETTERS[l][1] === g && held(l)) ? "" : undefined} onClick={() => set("only", g)}>{g}</button>}</For></div>
        <div class="b-editors"><Show when={list().length} fallback={<p class="b-none">Select a group or a fixture to see its channels. You can also set values for a group with no fixtures.</p>}>
          <Show when={board()} keyed>{(id) => <Board f={thing(id)} />}</Show>
          <div class="b-groups" ref={area} data-only={s.only === "All" ? undefined : ""}><For each={kinds().filter((k) => s.only === "All" || s.only === k)}>{(k) => <Group name={k} />}</For></div></Show></div>
      </div>
    </View>
  );
}

/** What values do, for each group and fixture. Those with the same values are 1 row. */
export function Rows(p) {
  // The last change is at the top.
  const late = (f) => { const i = s.lately.indexOf(f.id); return i < 0 ? 999 : i; };
  const rows = createMemo(() => { const by = new Map(), all = p.values(); for (const f of holdersOf(all).sort((a, b) => late(a) - late(b))) { const mine = Object.fromEntries(Object.entries(all).filter(([k]) => ownerOf(k) === f.id)), px = Object.keys(mine).filter((k) => k.includes("/")).length; const text = [wordsOf(mine), ...Object.entries(mine[f.id] ?? {}).filter(([l]) => LETTERS[l] && groupOf(l) !== "Colour").map(([l, v]) => `${LETTERS[l][0]} ${Array.isArray(v) ? v.join(" to ") : v}`), px && `${px} ${f.panel ? "pixels" : "heads"}`].filter((t, i) => t && !(i === 0 && t === "Dimmer")).join(", "); by.set(text, [...(by.get(text) ?? []), f]); } return [...by]; });
  return <Show when={rows().length} fallback={<p class="b-none">{p.none}</p>}><ul class="b-held"><For each={rows()}>{([text, list]) => <li><button type="button" class="b-held-name" onClick={() => takeAll(list)}><i style={{ background: paint(stripes(Object.fromEntries(Object.entries(p.values()).filter(([k]) => ownerOf(k) === list[0].id)), thing)) }} /><b>{nameOf(list)}</b><small>{text}</small></button><button type="button" class="b-small" aria-label={`${p.verb} ${nameOf(list)}`} onClick={() => p.onDrop(list.map((f) => f.id))}>{p.verb}</button></li>}</For></ul></Show>;
}
const Hold = () => <View name="Programmer values" reading={s.edit ? `Editing ${stackOf(s.edit.stack)?.name}, cue ${s.edit.cue + 1}` : holding().length || ""}><Rows values={() => s.hand} verb="Release" onDrop={release} none="The Programmer is empty. Each value that you set stays here until you record or release it." /></View>;
/** 1 palette as a button. */
export const Pal = (p) => <button type="button" class="b-pal" aria-disabled={p.off} style={{ "--own": p.of.rgb ? css(p.of.rgb) : "var(--edge)" }} data-wait={p.wait ? "" : undefined} onClick={() => p.run()}>{p.children ?? p.of.name}</button>;
function Palettes() {
  const can = (k) => whom().some((f) => canGive(f, k));
  return (<div class="b-pals"><For each={["Colour", "Position", "Beam"]}>{(k) => <section data-now={k === s.only ? "" : undefined}><header><h4>{k}</h4><button type="button" class="b-small" aria-pressed={s.store === k} disabled={!can(k)} onClick={() => set("store", s.store === k ? null : k)}>Store</button></header>
    <div><For each={show.palettes.filter((p) => p.kind === k)}>{(p) => <Pal of={p} wait={s.store === k} off={!can(k)} run={() => (s.store === k ? storePalette(k, p) : usePalette(p))}><Edit id={p.id} value={p.name} label="Name of the palette" onText={(t) => renamePalette(p.id, t)} /><Show when={s.store === k}><small>Replace, {paletteUse(p)}</small></Show></Pal>}</For>
      <Show when={s.store === k}><button type="button" class="b-pal" data-wait="" style={{ "--own": "transparent" }} onClick={() => storePalette(k)}>New palette</button></Show></div></section>}</For></div>);
}
/** FX: values that move with the beat. A press puts one on the selection, and a second press stops it, also when a button gives it. No FX is a value too: a cue with it stops the FX below. */
export function Movement() {
  const can = (g) => whom().some((f) => canFx(f, g));
  return (<div class="b-pals"><For each={Object.keys(FX)}>{(g) => { const fx = () => fxOf(g)[0], runs = () => (fxOn(fx()) ? fx() : null); return <section><header><h4>{g}</h4></header>
    <div><For each={[...FX[g], NO_FX]}>{(shape) => <button type="button" class="b-pal b-fx" aria-pressed={fx()?.shape === shape} data-below={fxOf(g)[1] ? "" : undefined} aria-disabled={!can(g)} onClick={() => can(g) && giveFx(g, fx()?.shape === shape ? null : { shape })}>{shape}</button>}</For></div>
    <Show when={runs()}><div class="b-fx-set"><Choice label="Beats for 1 cycle" options={[1, 2, 4, 8, 16]} picked={runs().beats} onPick={(beats) => giveFx(g, { beats })} /><Slide label="Size" value={runs().size} onChange={(size) => giveFx(g, { size })} /><Slide label="Spread" value={runs().spread} onChange={(spread) => giveFx(g, { spread })} /></div></Show></section>; }}</For></div>);
}

/** Builds a cue stack from the values that he set: Record adds the next cue, and the table has the name, the fade and the order. */
function Build() {
  const x = stackNow, at = () => s.cueSel.length === 1 && x()?.cues.length > 1 ? s.cueSel[0] : null, plain = (name, sign, off, run) => <button type="button" class="b-small" aria-label={name} title={name} disabled={off} onClick={run}>{sign}</button>;
  return (<Cues start={holding().length ? { name: "Record a new cue stack", run: () => recordTo(freeCell()) } : { name: "New cue stack", run: () => newCue() }} tools={<Show when={show.stacks.length}><div class="b-quick"><select aria-label="Select a cue stack" onChange={(e) => (e.currentTarget.value ? place(Number(e.currentTarget.value)) : choose(null))}><option value="" selected={!x()}>New cue stack</option><For each={show.stacks}>{(y) => <option value={y.id} selected={x()?.id === y.id}>{y.name}</option>}</For></select></div></Show>}>
    <div class="b-next-line"><button type="button" class="b-next-cue" disabled={!holding().length} onClick={() => recordTo(s.cell)}>{holding().length ? `Record as cue ${x().cues.length + 1}` : "Set values for the next cue"}</button>
      {plain("Edit the values of the cue", "Edit", !x(), editCue)}{plain("Move the cue earlier", "↑", at() === null || at() === 0, () => moveCue(-1))}{plain("Move the cue later", "↓", at() === null || at() === x().cues.length - 1, () => moveCue(1))}{plain("Remove cue", "Remove", at() === null || plays(x()?.id)?.cue === at(), dropCues)}</div></Cues>);
}

export function Programmer() {
  let box; const n = () => holding().length, none = () => (n() ? undefined : "The Programmer is empty"), some = () => whom().length > 0, own = () => (s.grp.length === 1 && s.grp[0] !== "all" ? s.grp[0] : null);
  const enter = () => <label class="b-type-value"><span>{LETTERS[s.last]?.[0] ?? "Value"}</span><input ref={box} data-digits disabled={!some()} placeholder={some() ? "50 or 0 to 100" : ""} aria-label="Type a value or a range" onKeyDown={(e) => { if (e.key === "Enter") { type(e.currentTarget.value); e.currentTarget.value = ""; e.currentTarget.blur(); } if (e.key === "Escape") { e.currentTarget.value = ""; e.currentTarget.blur(); } }} /></label>;
  const record = (how) => () => set({ record: s.record === how ? null : how, name: s.record === how ? null : s.name ?? nameOfHand() });
  // While Record waits, the page takes the place of the channels, so each button can be read.
  const work = () => [{ id: "what", least: 210, view: () => <What /> }, { id: "whom", size: 178, low: 158, least: 110, view: () => <Whom /> }];
  return (<>
    <Panes name="prog" items={[
      { id: "work", least: 520, view: () => <Panes name="prog-work" dir="rows" items={[{ id: "rig", size: 270, low: 150, least: 70, view: () => <Rig /> }, { id: "low", least: 330, view: () => <Show when={s.record} fallback={<Panes name="prog-low" dir="rows" items={work()} />}><View name={s.record === "replace" ? "Press the button to replace" : "Press a cell to record to"}><Page /></View></Show> }]} /> },
      { id: "side", size: innerWidth < 1400 ? 360 : 430, least: 300, view: () => <Panes name="prog-side" dir="rows" items={[{ id: "hold", size: 150, low: 104, least: 70, view: () => <Hold /> }, { id: "cues", size: 310, low: 214, least: 120, view: () => <Build /> }, { id: "pal", least: 160, view: () => <View name={s.side} tools={<Choice bare label="Palettes or FX" options={["Palettes", "FX"]} picked={s.side} onPick={(v) => set("side", v)} />}><Show when={s.side === "FX"} fallback={<Palettes />}><Movement /></Show></View> }]} /> }]} />
    <Actions what={() => (s.record ? "Press a cell" : some() ? nameOf(whom()) : "Programmer")} list={() => [
      { name: "Record", key: "R", colour: "manual", main: n() > 0, on: s.record === "add" || undefined, off: none(), run: record("add") },
      { name: "Replace", key: "⇧R", colour: "manual", on: s.record === "replace" || undefined, off: none(), run: record("replace") },
      { name: "Update", key: "⌘U", wide: 1.8, sub: updateName(), off: none() ?? (updateGoal().list.length ? undefined : "No active cue has these values"), run: update },
      { wide: 2.1, view: enter },
      { name: "Highlight", key: "H", on: some() && s.high, off: some() ? undefined : "Select fixtures", run: () => set("high", !s.high) },
      { name: s.sel.length ? "Store group" : "New group", key: "G", on: s.store === "group" || undefined, run: () => (s.store === "group" ? set("store", null) : s.sel.length && show.groups.length ? set("store", "group") : storeGroup()) },
      { name: "Rename", key: "W", wide: 0.9, off: own() ? undefined : "Select 1 group", run: () => set("naming", own()) },
      { name: "Remove group", key: "Backspace", keyName: "⌫", wide: 1.2, last: true, colour: "danger", off: own() ? undefined : "Select 1 group", ask: own() ? askGroup(own()) : "", run: () => removeGroup(own()) }]} />
  </>);
}
