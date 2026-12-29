// Patch: the universes or the list on the left, the library beside them, the details on the right, the actions at the bottom.
import { createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Button } from "../../../ui/src/kit/index.ts";
import { Actions, Choice, Entry, hits, Panes, tint, Universe, universeCount, View } from "./parts.jsx";
import { addresses, channels, CORNERS, GROUPS, KINDS, LETTERS, newPanel, place, SPLITS, TYPE, TYPES, uni, wire } from "./model.js";
import { addNext, addressFault, chooseType, fixture, hold, holdNew, outputsOf, packSelected, pick, remake, remove, rename, s, select, selected, set, setAddress, setShow, show, swapType } from "./store.js";

function Work() {
  const head = (id, name) => <th aria-sort={s.sort === id ? "ascending" : undefined}><button type="button" onClick={() => set("sort", id)}>{name}</button></th>;
  const by = { at: (f) => f.at, name: (f) => f.name, type: (f) => (f.panel ? "Pixel panel" : f.type), size: channels, id: (f) => f.id };
  const list = createMemo(() => show.fixtures.filter((f) => hits(f, s.filter)).slice().sort((a, b) => { const [x, y] = [by[s.sort](a), by[s.sort](b)]; return typeof x === "number" ? x - y : x.localeCompare(y, undefined, { numeric: true }); }));
  const [edit, setEdit] = createSignal(null);
  return (
    <View name="Rig" flush reading={`${show.fixtures.length} ${show.fixtures.length === 1 ? "fixture" : "fixtures"}`} tools={<>
      <input class="b-search" placeholder="Filter" aria-label="Filter the rig" value={s.filter} onInput={(e) => set("filter", e.currentTarget.value)} />
      <Show when={s.map === "Map"}><Choice bare label="Size" options={["S", "M", "L"]} picked={s.zoom} onPick={(z) => set("zoom", z)} /></Show>
      <Choice bare label="View" options={["Map", "List"]} picked={s.map} onPick={(m) => set("map", m)} /></>}>
      <Show when={s.map === "Map"} fallback={
        <div class="b-scroll"><table class="b-table"><thead><tr>{head("id", "No.")}{head("name", "Name")}{head("type", "Type")}<th>Mode</th>{head("size", "Channels")}{head("at", "Address")}<th>Output</th></tr></thead>
          <tbody><For each={list()}>{(f, i) => (
            <tr data-sel={s.sel.includes(f.id) ? "" : undefined} onPointerDown={(e) => e.target.tagName !== "INPUT" && pick(f.id, e, list().map((x) => x.id))}>
              <td>{i() + 1}</td>
              <td onDblClick={() => setEdit([f.id, "name"])}><i style={{ background: tint(f) }} /><Show when={edit()?.[0] === f.id && edit()[1] === "name"} fallback={f.name}><input ref={(el) => queueMicrotask(() => { el.focus(); el.select(); })} value={f.name} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = f.name; e.currentTarget.blur(); } }} onBlur={(e) => { const n = e.currentTarget.value.trim(); setEdit(null); if (n && n !== f.name) rename(s.sel.includes(f.id) && s.sel.length > 1 ? [...s.sel] : [f.id], n); }} /></Show></td>
              <td>{f.panel ? "Pixel panel" : `${TYPE.get(f.type).maker} ${TYPE.get(f.type).name}`}</td><td>{f.panel ? `${f.panel.cols} x ${f.panel.rows} ${f.panel.px}` : f.mode}</td><td class="n">{channels(f)}</td><td class="n">{place(f.at)}</td><td>{outputsOf(uni(f.at)).map((o) => o.name).join(", ") || "–"}</td>
            </tr>)}</For></tbody></table></div>}>
        <div class="b-scroll b-unis" data-zoom={s.zoom}><For each={Array.from({ length: universeCount() }, (_, i) => i + 1)}>{(n) => <Universe n={n} zoom={s.zoom} />}</For></div>
      </Show>
    </View>
  );
}

function Library() {
  const words = createMemo(() => s.text.toLowerCase().split(/\s+/).filter(Boolean));
  const found = createMemo(() => TYPES.filter((t) => (s.kind === "All" || t.kind === s.kind) && words().every((w) => `${t.maker} ${t.name} ${t.kind}`.toLowerCase().includes(w))));
  const makers = createMemo(() => { const m = new Map(); for (const t of found()) m.set(t.maker, [...(m.get(t.maker) ?? []), t]); return [...m]; });
  const [openMaker, setOpen] = createSignal(null); let box;
  const wide = () => words().length > 0;
  const drag = (key) => (e) => { if (e.button) return; chooseType(key); const from = [e.clientX, e.clientY]; const move = (m) => { if (Math.hypot(m.clientX - from[0], m.clientY - from[1]) > 6) { end(); holdNew(true); } }, end = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", end); }; addEventListener("pointermove", move); addEventListener("pointerup", end); };
  const Row = (p) => <button type="button" class="b-type" aria-pressed={s.type === p.t.key} data-key={p.t.key} onPointerDown={drag(p.t.key)} onDblClick={() => addNext()}><i style={{ background: tint({ type: p.t.key }) }} /><span><b>{p.t.name}</b><small>{p.maker ? `${p.t.maker} · ` : ""}{p.t.kind} · {[...new Set(p.t.modes.map((m) => m.letters.length))].sort((a, b) => a - b).join(", ")} ch</small></span></button>;
  const jump = (l) => box.querySelector(`[data-letter="${l}"]`)?.scrollIntoView({ block: "start" });
  const letters = createMemo(() => [...new Set(makers().map(([m]) => m[0].toUpperCase()))]);
  return (
    <View name="Fixture library" flush reading={`${found().length}`} tools={null}>
      <div class="b-lib">
        <div class="b-lib-top"><input class="b-search" data-search placeholder="Search all makers  ⌘K" aria-label="Search the library" value={s.text} onInput={(e) => set("text", e.currentTarget.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter" && found()[0]) { if (!found().some((t) => t.key === s.type)) chooseType(found()[0].key); addNext(); } if (e.key === "Escape") { set("text", ""); e.currentTarget.blur(); } }} />
          <Choice bare label="Kind" options={["All", ...KINDS]} picked={s.kind} onPick={(k) => set("kind", k)} /></div>
        <div class="b-lib-list"><div class="b-scroll" ref={box}>
          <Show when={!words().length && s.kind === "All"}><button type="button" class="b-type b-panel-type" aria-pressed={s.type === "panel"} onPointerDown={(e) => { if (e.button) return; const f = [e.clientX, e.clientY]; chooseType("panel"); const move = (m) => { if (Math.hypot(m.clientX - f[0], m.clientY - f[1]) > 6) { end(); holdNew(true); } }, end = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", end); }; addEventListener("pointermove", move); addEventListener("pointerup", end); }} onDblClick={() => addNext()}><i style={{ background: "#4d8f5b" }} /><span><b>Pixel panel</b><small>LED strips and matrices, any size</small></span></button>
            <Show when={s.recent.some((k) => k !== "panel")}><h4>Last used</h4><For each={s.recent.filter((k) => k !== "panel")}>{(k) => <Row t={TYPE.get(k)} maker />}</For></Show></Show>
          <For each={makers()} fallback={<p class="b-none">No type has "{s.text}" in {s.kind === "All" ? "the library" : s.kind}.</p>}>{([maker, list]) => <section data-letter={maker[0].toUpperCase()}><button type="button" class="b-maker" aria-expanded={wide() || openMaker() === maker} onClick={() => setOpen(openMaker() === maker ? null : maker)}><b>{maker}</b><span>{list.length}</span></button><Show when={wide() || openMaker() === maker}><For each={list.slice(0, 120)}>{(t) => <Row t={t} />}</For></Show></section>}</For>
        </div><div class="b-letters" aria-hidden="true"><For each={letters()}>{(l) => <button type="button" tabindex="-1" onClick={() => jump(l)}>{l}</button>}</For></div></div>
      </div>
    </View>
  );
}

// ---- pixel panel: the same fields before and after the patch
const UNI = ["#d98a2b", "#4b8fd1", "#59a86b", "#b867b0", "#c9b23c", "#d1584b", "#53b3b0", "#8a7ce0"];
function PanelEditor(p) {
  let canvas; const q = () => p.get();
  const starts = createMemo(() => addresses(q(), p.at()));
  const parts = createMemo(() => { const m = new Map(); for (const a of starts()) { const u = uni(a), v = m.get(u) ?? [a, a, 0]; m.set(u, [v[0], a, v[2] + 1]); } return [...m]; });
  const draw = () => { if (!canvas?.isConnected || !q()) return; const { cols, rows, px } = q(), w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(2, devicePixelRatio), order = wire(q()), a = starts(), first = uni(a[0]); canvas.width = w * d; canvas.height = h * d; const c = canvas.getContext("2d"); c.scale(d, d); const dx = (w - 16) / cols, dy = (h - 16) / rows, at = ([x, y]) => [8 + (x + 0.5) * dx, 8 + (y + 0.5) * dy];
    order.forEach(([x, y], n) => { c.fillStyle = UNI[(uni(a[n]) - first) % UNI.length]; c.globalAlpha = 0.85; c.fillRect(8 + x * dx + dx * 0.08, 8 + y * dy + dy * 0.08, dx * 0.84, dy * 0.84); });
    c.globalAlpha = 1; c.strokeStyle = "#0f0e0c"; c.lineWidth = Math.max(1.5, Math.min(3, dy * 0.12)); c.beginPath(); order.forEach((o, n) => { const [x, y] = at(o); if (n) c.lineTo(x, y); else c.moveTo(x, y); }); c.stroke();
    const [x, y] = at(order[0]); c.fillStyle = "#f4efe6"; c.beginPath(); c.arc(x, y, Math.max(4, Math.min(8, dy * 0.3)), 0, 7); c.fill(); };
  onMount(() => { const seen = new ResizeObserver(draw); seen.observe(canvas); onCleanup(() => seen.disconnect()); });
  const watch = createMemo(() => { JSON.stringify(q()); p.at(); queueMicrotask(draw); });
  const whole = (most) => (t) => (/^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= most ? "" : `1 to ${most}`);
  const put = (part) => p.set({ ...JSON.parse(JSON.stringify(q())), ...part });
  return (<>{watch()}
    <div class="b-pair"><Entry label="Columns" value={q().cols} refuse={whole(256)} onText={(t) => put({ cols: Number(t) })} /><Entry label="Rows" value={q().rows} refuse={whole(128)} onText={(t) => put({ rows: Number(t) })} /><Choice label="Pixels" options={["RGB", "RGBW"]} picked={q().px} onPick={(px) => put({ px })} /></div>
    <canvas ref={canvas} class="b-wire" aria-label="The way of the wire, 1 colour for each universe" />
    <div class="b-parts"><For each={parts()}>{([u, [a, b, n]], i) => <span><i style={{ background: UNI[i() % UNI.length] }} /><b>Universe {u}</b> {n} pixels, {(a % 512) + 1} to {(b % 512) + q().px.length}</span>}</For></div>
    <Choice label="Split over the universes" options={SPLITS} picked={q().split} onPick={(split) => put({ split })} />
    <Choice label="Start corner" options={CORNERS} picked={q().corner} onPick={(corner) => put({ corner })} />
    <div class="b-pair"><Choice label="Wire" options={["Snake", "Zigzag"]} picked={q().wire} onPick={(w) => put({ wire: w })} /><Choice label="Direction" options={["Rows", "Columns"]} picked={q().dir} onPick={(dir) => put({ dir })} /></div>
  </>);
}
const ChannelList = (p) => { const by = () => GROUPS.map((g) => [g, [...p.letters].map((l, i) => [l, i + 1]).filter(([l]) => LETTERS[l]?.[1] === g)]).filter(([, l]) => l.length); return <div class="b-chans"><For each={by()}>{([g, list]) => <div><b>{g}</b><span>{list.length > 14 ? `${list.length} channels, ${list[0][1]} to ${list.at(-1)[1]}` : list.map(([l, n]) => `${n} ${LETTERS[l][0]}`).join(" · ")}</span></div>}</For></div>; };

function Details() {
  const list = selected, one = () => (list().length === 1 ? list()[0] : null), type = () => s.type && s.type !== "panel" && TYPE.get(s.type);
  const same = (get) => { const v = [...new Set(list().map(get))]; return v.length === 1 ? v[0] : null; };
  return (
    <View name="Details" reading={s.focus === "type" ? "Library" : list().length ? `${list().length} selected` : ""}>
      <Show when={s.focus === "type"} fallback={
        <Show when={list().length} fallback={<div class="b-facts"><p><b>{show.fixtures.length}</b> fixtures</p><p><b>{show.fixtures.reduce((n, f) => n + channels(f), 0)}</b> channels</p><p><b>{new Set(show.fixtures.flatMap((f) => (f.panel ? addresses(f.panel, f.at).map(uni) : [uni(f.at)]))).size}</b> universes in use</p></div>}>
          <div class="b-stack">
            <h3>{one() ? one().name : `${list().length} fixtures`}</h3>
            <Entry wide label={one() ? "Name" : "Name, with a number for each"} value={one()?.name ?? (same((f) => f.name.replace(/\s*\d+$/, "")) ?? "")} needs="PAR 1" refuse={(t) => (t.trim() ? "" : "Type a name")} onText={(t) => rename([...s.sel], t.trim())} />
            <Show when={one()} keyed>{(f) => <div class="b-pair"><Entry label="Universe" value={uni(f.at)} refuse={(t) => addressFault(f.id, Number(t), (f.at % 512) + 1)} onText={(t) => setAddress(f.id, Number(t), (f.at % 512) + 1)} /><Entry label="Address" value={(f.at % 512) + 1} refuse={(t) => addressFault(f.id, uni(f.at), Number(t))} onText={(t) => setAddress(f.id, uni(f.at), Number(t))} /></div>}</Show>
            <Show when={list().every((f) => f.panel)} fallback={
              <Show when={same((f) => f.type)} keyed fallback={<p class="b-none">{[...new Set(list().map((f) => (f.panel ? "Pixel panel" : TYPE.get(f.type).name)))].join(", ")}</p>}>{(k) => (<>
                <p class="b-maker-name">{TYPE.get(k).maker} {TYPE.get(k).name}</p>
                <Choice label="Mode" options={TYPE.get(k).modes.map((m) => m.name)} says={(m) => `${m} (${TYPE.get(k).modes.find((x) => x.name === m).letters.length})`} picked={same((f) => f.mode)} onPick={(m) => remake("Change the mode", [...s.sel], (f) => { f.mode = m; })} />
                <Show when={same((f) => f.mode)}><ChannelList letters={TYPE.get(k).modes.find((m) => m.name === same((f) => f.mode)).letters} /></Show></>)}</Show>}>
              <PanelEditor get={() => list()[0].panel} at={() => list()[0].at} set={(panel) => remake("Change the pixel panel", [...s.sel], (f) => { f.panel = { ...panel }; })} />
            </Show>
          </div></Show>}>
        <div class="b-stack">
          <h3>{s.type === "panel" ? "Pixel panel" : type()?.name}</h3>
          <Show when={type()} keyed fallback={<PanelEditor get={() => s.draft} at={() => s.spot ?? 0} set={(d) => set("draft", d)} />}>{(t) => (<>
            <p class="b-maker-name">{t.maker} · {t.kind}</p>
            <Choice label="Mode" options={t.modes.map((m) => m.name)} says={(m) => `${m} (${t.modes.find((x) => x.name === m).letters.length})`} picked={s.mode} onPick={(m) => set("mode", m)} />
            <ChannelList letters={t.modes.find((m) => m.name === s.mode)?.letters ?? ""} /></>)}</Show>
        </div>
      </Show>
    </View>
  );
}

export function Patch() {
  const n = () => s.sel.length, name = () => (s.type === "panel" ? "Pixel panel" : TYPE.get(s.type)?.name);
  const quantity = () => <div class="b-qty"><span>Quantity</span><button type="button" onClick={() => set("qty", Math.max(1, s.qty - 1))}>−</button><input value={s.qty} aria-label="Quantity" onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") { e.currentTarget.blur(); addNext(); } }} onInput={(e) => { const v = Number(e.currentTarget.value); if (v >= 1 && v <= 200) set("qty", Math.floor(v)); }} onBlur={(e) => { e.currentTarget.value = s.qty; }} /><button type="button" onClick={() => set("qty", Math.min(200, s.qty + 1))}>+</button></div>;
  const held = () => s.held && [{ name: "Cancel", keyName: "Esc", run: () => set("held", null) }];
  const forType = () => [{ view: quantity }, { name: s.spot != null ? `Add at ${place(s.spot)}` : "Add at the next free place", key: "Enter", main: true, run: () => addNext() }, { name: "Place with the mouse", key: "P", run: () => holdNew(false) }, n() > 0 && s.type !== "panel" && { name: `Change ${n()} selected to this type`, key: "T", run: swapType }];
  const forFixtures = () => [{ name: "Move", key: "M", run: () => hold("move") }, { name: "Copy", key: "C", run: () => hold("copy") }, n() > 1 && { name: "Close the gaps", key: "G", run: packSelected }, { name: "Find", key: "F", on: s.find.length > 0, run: () => set("find", s.find.length ? [] : [...s.sel]) }, { name: "To the Programmer", key: "L", run: () => set("layout", "Programmer") }, { name: "Remove", key: "Backspace", keyName: "⌫", colour: "danger", run: () => { set("find", []); remove(); } }];
  const what = () => (s.held ? (s.held.at == null ? "Press a place in a universe" : s.held.why || `${place(s.held.at)}${s.held.list.length > 1 ? ` to ${place(s.held.list.at(-1).at)}` : ""}`) : s.focus === "type" ? name() : n() ? (n() > 1 ? `${n()} fixtures` : fixture(s.sel[0])?.name) : "Rig");
  return (<>
    <Panes name="patch" items={[{ id: "work", view: () => <Work /> }, { id: "library", size: 330, least: 240, view: () => <Library /> }, { id: "details", size: 400, least: 300, view: () => <Details /> }]} />
    <Actions what={what} list={() => held() || (s.focus === "type" ? forType() : n() ? forFixtures() : [{ name: "Select all", key: "A", keyName: "⌘A", run: () => select(show.fixtures.map((f) => f.id)), off: show.fixtures.length ? undefined : "No fixture yet" }])} />
  </>);
}
export { newPanel, setShow };
