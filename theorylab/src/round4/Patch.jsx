// Patch: the universes or the list on the left, the library beside them, the details on the right, the actions at the bottom.
import { createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Actions, Choice, Edit, Entry, Goes, hits, Panes, tint, Universe, universeCount, View } from "./parts.jsx";
import { addresses, baseOf, channels, CORNERS, GROUPS, KINDS, LETTERS, nameOf, ORDERS, place, span, SPLITS, TYPE, typeName, typeOf, TYPES, uni, wire } from "./model.js";
import { accept, addNext, addressFault, askRemove, chooseType, hold, holdNew, numberFault, outputsOf, pick, placesOf, plan, remake, remove, rename, renameGroup, s, selected, set, setAddress, setNumber, show, storeGroup, swapType, toggleGroup } from "./store.js";

function Work() {
  const head = (id, name) => <th aria-sort={s.sort === id ? (s.down ? "descending" : "ascending") : undefined}><button type="button" onClick={() => set(s.sort === id ? { down: !s.down } : { sort: id, down: false })}>{name}</button></th>;
  const by = { at: (f) => f.at, name: (f) => f.name, type: typeName, mode: (f) => (f.panel ? `${f.panel.cols} x ${f.panel.rows} ${f.panel.px}` : f.mode), size: channels, no: (f) => f.no, out: (f) => outputsOf(uni(f.at)).map((o) => o.name).join(", ") };
  const list = createMemo(() => show.fixtures.filter((f) => hits(f, s.filter)).slice().sort((a, b) => { const [x, y] = [by[s.sort](a), by[s.sort](b)]; return (s.down ? -1 : 1) * (typeof x === "number" ? x - y : x.localeCompare(y, undefined, { numeric: true })); }));
  const mine = (f) => (s.sel.includes(f.id) ? [...s.sel] : [f.id]);
  return (
    <View name="Rig" flush reading={`${show.fixtures.length} ${show.fixtures.length === 1 ? "fixture" : "fixtures"}`} tools={<>
      <input class="b-search" placeholder="Filter" aria-label="Filter the rig" value={s.filter} onInput={(e) => set("filter", e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Escape") { set("filter", ""); e.currentTarget.blur(); } }} />
      <Show when={s.map === "Map"}><Choice bare label="Size" options={["S", "M", "L"]} picked={s.zoom} onPick={(z) => set("zoom", z)} /></Show>
      <Choice bare label="View" options={["Map", "List"]} picked={s.map} onPick={(m) => set("map", m)} /></>}>
      <Show when={s.map === "Map"} fallback={
        <div class="b-scroll"><table class="b-table b-list"><thead><tr>{head("no", "No.")}{head("name", "Name")}{head("at", "Address")}{head("type", "Type")}{head("mode", "Mode")}{head("size", "Ch")}{head("out", "Output")}</tr></thead>
          <tbody><For each={list()}>{(f) => (
            <tr data-sel={s.sel.includes(f.id) ? "" : undefined} onPointerDown={(e) => e.target.tagName !== "INPUT" && !e.button && pick(f.id, e, list().map((x) => x.id))}>
              <td class="n"><Edit value={f.no} label="Number" refuse={(t) => numberFault(f.id, t)} onText={(t) => setNumber(f.id, t)} /></td>
              <td><i style={{ background: tint(f) }} /><Edit value={f.name} label="Name" onText={(t) => rename(mine(f), t)} /></td>
              <td class="n" data-was={f.was != null ? "" : undefined}><Edit value={place(f.at)} says={f.was != null ? `${place(f.at)}, was ${place(f.was)}` : place(f.at)} label="Address" refuse={(t) => addressFault([f.id], t)} onText={(t) => setAddress([f.id], t)} /></td>
              <td title={typeName(f)}>{typeName(f)}</td><td title={by.mode(f)}>{by.mode(f)}</td><td class="n">{channels(f)}</td><td><Goes u={uni(f.at)} /></td>
            </tr>)}</For></tbody></table></div>}>
        <div class="b-scroll b-unis" data-zoom={s.zoom}><For each={Array.from({ length: universeCount() }, (_, i) => i + 1)}>{(n) => <Universe n={n} zoom={s.zoom} />}</For></div>
      </Show>
    </View>
  );
}

function Library() {
  const words = createMemo(() => s.text.toLowerCase().split(/\s+/).filter(Boolean));
  // A maker or a type that starts with the words comes before one that only has them inside.
  const starts = (text) => words().every((w) => ` ${text.toLowerCase()}`.includes(` ${w}`)), rank = (t) => (starts(t.maker) ? 0 : starts(`${t.maker} ${t.name}`) ? 1 : 2);
  const found = createMemo(() => { const list = TYPES.filter((t) => (s.kind === "All" || t.kind === s.kind) && words().every((w) => (/^\d+ch$/.test(w) ? t.modes.some((m) => `${m.letters.length}ch` === w) : `${t.maker} ${t.name} ${t.kind}`.toLowerCase().includes(w)))); return words().length ? list.map((t) => [rank(t), t]).sort((a, b) => a[0] - b[0]).map(([, t]) => t) : list; });
  const makers = createMemo(() => { const m = new Map(); for (const t of found()) m.set(t.maker, [...(m.get(t.maker) ?? []), t]); return [...m]; });
  const [openMaker, setOpen] = createSignal(null); let box;
  const wide = () => words().length > 0;
  const drag = (key) => (e) => { if (e.button) return; chooseType(key); const from = [e.clientX, e.clientY]; const move = (m) => { if (Math.hypot(m.clientX - from[0], m.clientY - from[1]) > 6) { end(); holdNew(true); } }, end = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", end); }; addEventListener("pointermove", move); addEventListener("pointerup", end); };
  const Type = (p) => <button type="button" class="b-type" aria-pressed={s.type === p.key} onPointerDown={drag(p.key)} onDblClick={addNext}><i style={{ background: p.colour }} /><span><b>{p.name}</b><small>{p.text}</small></span></button>;
  const Row = (p) => <Type key={p.t.key} colour={tint({ type: p.t.key })} name={p.t.name} text={`${p.maker ? `${p.t.maker} · ` : ""}${p.t.kind} · ${[...new Set(p.t.modes.map((m) => m.letters.length))].sort((a, b) => a - b).join(", ")} ch`} />;
  // The first Enter takes the type and goes to Quantity, the second Enter adds.
  const enter = () => { const first = found()[0]; if (!first) return; if (!found().some((t) => t.key === s.type)) chooseType(first.key); else set("focus", "type"); document.querySelector(".b-qty input")?.focus(); };
  const jump = (l) => box.querySelector(`[data-letter="${l}"]`)?.scrollIntoView({ block: "start" });
  const letters = createMemo(() => [...new Set(makers().map(([m]) => m[0].toUpperCase()))]);
  return (
    <View name="Fixture library" flush reading={`${found().length}`} tools={null}>
      <div class="b-lib">
        <div class="b-lib-top"><input class="b-search" data-search placeholder="Name, maker or 6ch  ⌘K" aria-label="Search the library" value={s.text} onInput={(e) => set("text", e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter") enter(); if (e.key === "Escape") { set("text", ""); e.currentTarget.blur(); } }} />
          <Choice bare label="Kind" options={["All", ...KINDS]} picked={s.kind} onPick={(k) => set("kind", k)} /></div>
        <div class="b-lib-list"><div class="b-scroll" ref={box}>
          <Show when={!words().length && s.kind === "All"}><Type key="panel" colour="#4d8f5b" name="Pixel panel" text="LED strips and matrices, any size" />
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
  const parts = createMemo(() => { const m = new Map(); for (const [a, n] of span({ panel: q() }, p.at())) { const u = uni(a), v = m.get(u) ?? [a, a, 0, 0]; m.set(u, [Math.min(v[0], a), Math.max(v[1], a + n - 1), 0, 0]); } for (const a of starts()) { const v = m.get(uni(a)); v[2]++; if (uni(a + q().px.length - 1) !== uni(a)) v[3] = 1; } return [...m]; });
  const draw = () => { if (!canvas?.isConnected || !q()) return; const { cols, rows } = q(), w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(2, devicePixelRatio), order = wire(q()), a = starts(), first = uni(a[0]); canvas.width = w * d; canvas.height = h * d; const c = canvas.getContext("2d"); c.scale(d, d); const left = rows <= 16 ? 24 : 8, dx = (w - left - 8) / cols, dy = (h - 16) / rows, at = ([x, y]) => [left + (x + 0.5) * dx, 8 + (y + 0.86) * dy];
    if (rows <= 16) { c.font = `700 ${Math.min(12, dy)}px Archivo, sans-serif`; c.fillStyle = "#c4bbad"; c.textAlign = "right"; for (let y = 0; y < rows; y++) c.fillText(y + 1, left - 6, 8 + (y + 0.5) * dy + 4); }
    order.forEach(([x, y], n) => { c.fillStyle = UNI[(uni(a[n]) - first) % UNI.length]; c.globalAlpha = 0.85; c.fillRect(left + x * dx + dx * 0.08, 8 + y * dy + dy * 0.05, dx * 0.84, dy * 0.7); });
    c.globalAlpha = 1; c.strokeStyle = "#f4efe6"; c.lineWidth = Math.max(1, Math.min(2, dy * 0.1)); c.beginPath(); order.forEach((o, n) => { const [x, y] = at(o); if (n) c.lineTo(x, y); else c.moveTo(x, y); }); c.stroke();
    const [x, y] = at(order[0]); c.fillStyle = "#f4efe6"; c.beginPath(); c.arc(x, y, Math.max(4, Math.min(8, dy * 0.3)), 0, 7); c.fill(); };
  onMount(() => { const seen = new ResizeObserver(draw); seen.observe(canvas); onCleanup(() => seen.disconnect()); });
  const watch = createMemo(() => { JSON.stringify(q()); p.at(); queueMicrotask(draw); });
  const whole = (most) => (t) => (/^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= most ? "" : `1 to ${most}`);
  const put = (part) => p.set({ ...JSON.parse(JSON.stringify(q())), ...part });
  return (<>{watch()}
    <div class="b-pair"><Entry label="Columns" value={q().cols} refuse={whole(256)} onText={(t) => put({ cols: Number(t) })} /><Entry label="Rows" value={q().rows} refuse={whole(128)} onText={(t) => put({ rows: Number(t) })} /></div>
    <Choice label="Order of the colours" options={ORDERS} picked={q().px} onPick={(px) => put({ px })} />
    <canvas ref={canvas} class="b-wire" aria-label="The way of the wire, 1 colour for each universe" />
    <div class="b-parts"><For each={parts()}>{([u, [a, b, n, cut]], i) => <span><i style={{ background: UNI[i() % UNI.length] }} /><b>Universe {u}</b> {n} pixels, {(a % 512) + 1} to {(b % 512) + 1}{cut ? ". The last pixel goes on in the next universe" : ""}</span>}</For></div>
    <Choice label="Split over the universes" options={SPLITS} picked={q().split} onPick={(split) => put({ split })} />
    <Choice label="Start corner" options={CORNERS} picked={q().corner} onPick={(corner) => put({ corner })} />
    <div class="b-pair"><Choice label="Wire" options={["Snake", "Zigzag"]} picked={q().wire} onPick={(w) => put({ wire: w })} /><Choice label="Direction" options={["Rows", "Columns"]} picked={q().dir} onPick={(dir) => put({ dir })} /></div>
  </>);
}
/** The groups that the selected fixtures are in. A press puts them in or takes them out. */
const InGroups = () => { const all = (g) => s.sel.every((id) => g.ids.includes(id)); return <div class="b-choice" role="group" aria-label="Groups"><span>Groups</span><div><For each={show.groups}>{(g) => <button type="button" aria-pressed={all(g)} onClick={() => toggleGroup(g.id)}><Edit right id={g.id} value={g.name} label="Name of the group" onText={(t) => renameGroup(g.id, t)} /></button>}</For><button type="button" onClick={() => storeGroup()}>+ New group</button></div></div>; };
const ChannelList = (p) => { const by = () => GROUPS.map((g) => [g, [...p.letters].map((l, i) => [l, i + 1]).filter(([l]) => LETTERS[l]?.[1] === g)]).filter(([, l]) => l.length); return <div class="b-chans"><For each={by()}>{([g, list]) => <div><b>{g}</b><span>{list.length > 14 ? `${list.length} channels, ${list[0][1]} to ${list.at(-1)[1]}` : list.map(([l, n]) => `${n} ${LETTERS[l][0]}`).join(" · ")}</span></div>}</For></div>; };

function Details() {
  const list = selected, one = () => (list().length === 1 ? list()[0] : null), type = () => s.type && s.type !== "panel" && TYPE.get(s.type);
  const same = (get) => { const v = [...new Set(list().map(get))]; return v.length === 1 ? v[0] : null; };
  return (
    <View name="Details" reading={s.focus === "type" ? "Library" : list().length ? `${list().length} selected` : ""}>
      <Show when={s.focus === "type"} fallback={
        <Show when={list().length} fallback={<div class="b-facts"><p><b>{show.fixtures.length}</b> fixtures</p><p><b>{show.groups.length}</b> groups{show.groups.some((g) => !g.ids.length) ? `, ${show.groups.filter((g) => !g.ids.length).map((g) => g.name).join(", ")} with no fixture yet` : ""}</p><p><b>{show.fixtures.reduce((n, f) => n + channels(f), 0)}</b> channels</p><p><b>{new Set(show.fixtures.flatMap((f) => (f.panel ? addresses(f.panel, f.at).map(uni) : [uni(f.at)]))).size}</b> universes in use</p></div>}>
          <div class="b-stack">
            <h3>{nameOf(list())}</h3>
            <Show when={list().some((f) => f.was != null)}><div class="b-was"><p>{list().filter((f) => f.was != null).slice(0, 6).map((f) => `${f.name}: ${place(f.was)} is now ${place(f.at)}`).join(". ")}. Set the new address on the fixture.</p><button type="button" class="b-small" onClick={accept}>Accept</button></div></Show>
            <div class="b-pair"><Entry label={one() ? "Name" : "Name, with numbers"} value={one()?.name ?? (same(baseOf) ?? "")} needs="PAR 1" onText={(t) => rename([...s.sel], t)} /><Entry digits label={one() ? "Address" : "First address"} value={place(Math.min(...list().map((f) => f.at)))} refuse={(t) => addressFault([...s.sel], t)} onText={(t) => setAddress([...s.sel], t)} /><Show when={one()}><Entry label="Number" value={one().no} refuse={(t) => numberFault(one().id, t)} onText={(t) => setNumber(one().id, t)} /></Show></div>
            <InGroups />
            <Show when={list().every((f) => f.panel)} fallback={
              <Show when={same((f) => f.type)} keyed fallback={<p class="b-none">{[...new Set(list().map(typeName))].join(", ")}</p>}>{() => { const t = typeOf(list()[0]); return (<>
                <p class="b-maker-name">{t.maker} {t.name}</p>
                <Choice label="Mode" options={t.modes.map((m) => m.name)} says={(m) => `${m} (${t.modes.find((x) => x.name === m).letters.length})`} picked={same((f) => f.mode)} onPick={(m) => remake("Change the mode", [...s.sel], (f) => { f.mode = m; })} />
                <Show when={same((f) => f.mode)}><ChannelList letters={t.modes.find((m) => m.name === same((f) => f.mode)).letters} /></Show></>); }}</Show>}>
              <PanelEditor get={() => list()[0].panel} at={() => list()[0].at} set={(panel) => remake("Change the pixel panel", [...s.sel], (f) => { f.panel = { ...panel }; })} />
            </Show>
          </div></Show>}>
        <div class="b-stack">
          <h3>{s.type === "panel" ? "Pixel panel" : type()?.name}</h3>
          <Show when={plan().length}><p class="b-maker-name">Add puts it at {place(plan()[0].at)}{plan().length > 1 ? ` to ${place(plan().at(-1).at)}` : ""}: {placesOf(plan())}</p></Show>
          <Show when={show.groups.length}><Choice label="Group for the new fixtures" options={[null, ...show.groups.map((g) => g.id)]} says={(id) => show.groups.find((g) => g.id === id)?.name ?? "By name"} picked={s.into} onPick={(into) => set("into", into)} /></Show>
          <Show when={type()} keyed fallback={<PanelEditor get={() => s.draft} at={() => plan()[0]?.at ?? s.spot ?? 0} set={(d) => set("draft", d)} />}>{(t) => (<>
            <p class="b-maker-name">{t.maker} · {t.kind}</p>
            <Choice label="Mode" options={t.modes.map((m) => m.name)} says={(m) => `${m} (${t.modes.find((x) => x.name === m).letters.length})`} picked={s.mode} onPick={(m) => set("mode", m)} />
            <ChannelList letters={t.modes.find((m) => m.name === s.mode)?.letters ?? ""} /></>)}</Show>
        </div>
      </Show>
    </View>
  );
}

export function Patch() {
  const n = () => s.sel.length, typed = () => (s.type ? undefined : "Select a type in the library"), some = () => (n() ? undefined : "Select a fixture");
  const quantity = () => <div class="b-qty"><button type="button" aria-label="Less" disabled={!s.type} onClick={() => set("qty", Math.max(1, s.qty - 1))}>−</button><input value={s.qty} disabled={!s.type} aria-label="Quantity" data-digits={s.focus === "type" ? "" : undefined} onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => { if (e.key === "Enter") { e.currentTarget.blur(); addNext(); } if (e.key === "Escape") e.currentTarget.blur(); }} onInput={(e) => { const v = Number(e.currentTarget.value); if (v >= 1 && v <= 200) set("qty", Math.floor(v)); }} onBlur={(e) => { e.currentTarget.value = s.qty; }} /><button type="button" aria-label="More" disabled={!s.type} onClick={() => set("qty", Math.min(200, s.qty + 1))}>+</button></div>;
  const what = () => (s.held ? (s.held.at == null ? "Press a place" : s.held.why || `${place(s.held.at)}${s.held.list.length > 1 ? ` to ${place(s.held.list.at(-1).at)}` : ""}`) : s.focus === "type" ? (s.type === "panel" ? "Pixel panel" : TYPE.get(s.type)?.name) : n() ? nameOf(selected()) : "Rig");
  const held = (how) => (s.held?.how === how ? true : undefined), take = (how, run) => () => (s.held ? set("held", null) : run(how));
  return (<>
    <Panes name="patch" items={[{ id: "work", view: () => <Work /> }, { id: "library", size: innerWidth < 1400 ? 270 : 330, least: 240, view: () => <Library /> }, { id: "details", size: innerWidth < 1400 ? 340 : 400, least: 300, view: () => <Details /> }]} />
    <Actions what={what} list={() => [
      { wide: 1.35, view: quantity },
      { name: "Add", key: "Enter", keyName: "⏎", wide: 1.2, sub: plan().length ? place(plan()[0].at) : "", main: s.focus === "type", off: typed(), run: addNext },
      { name: "Place", key: "P", on: held("new"), off: typed(), run: take("new", () => holdNew(false)) },
      { name: "Change type", key: "Y", wide: 1.2, off: typed() ?? some() ?? (s.type === "panel" ? "A panel is a new fixture" : undefined), run: swapType },
      { name: "Move", key: "M", on: held("move"), off: some(), run: take("move", hold) }, { name: "Copy", key: "C", on: held("copy"), off: some(), run: take("copy", hold) },
      { name: "Close gaps", key: "G", wide: 1.1, off: n() > 1 ? undefined : "Select 2 or more fixtures", run: () => setAddress([...s.sel], place(Math.min(...selected().map((f) => f.at)))) },
      { name: "Find", key: "F", on: s.find.length > 0, off: s.find.length ? undefined : some(), run: () => set("find", s.find.length ? [] : [...s.sel]) },
      { name: "Programmer", key: "L", wide: 1.2, off: some(), run: () => set("layout", "Programmer") },
      { name: "Remove", key: "Backspace", keyName: "⌫", last: true, colour: "danger", off: some(), ask: askRemove(), run: () => { set("find", []); remove(); } }]} />
  </>);
}
