// The widgets of the patch: the fixture library, the DMX map or the list, and the details of the fixtures.
import { createEffect, createMemo, createSignal, For, Index, on, onCleanup, onMount, Show } from "solid-js";
import { addressAt, bring, Choice, Decide, Edit, Entry, Field, item, Sent, tint, Universe, universeCount, View } from "./parts.jsx";
import { addresses, baseOf, channels, controlsOf, CORNERS, DOES, groupOf, GROUPS, isLetter, KINDS, lessIn, nameOf, nameOn, ORDERS, place, span, SPLITS, typeBy, typeName, typeOf, TYPES, uni, wire } from "./model.js";
import { addNext, addressFault, askAddress, askClose, askGroup, askRemove, chooseType, closeGaps, drop, editType, fixture, freeAt, groupNames, hold, holdNew, look, makeType, misfits, modeName, namedNumber, nextNo, showSelected, startFault, startAt, tryClose, typeFault, numberFault, pending, pick, pickGroup, placeFault, placesOf, plan, remake, remove, removeGroup, rename, renameGroup, rows, s, select, selected, set, setAddress, setNumbers, show, storeGroup, swapType, toggleGroup, wasOf } from "./store.js";
import { FIELDS, readSheet } from "./plan.js";

const COLUMNS = [["no", "No.", "3.4rem"], ["name", "Name", "22%"], ["at", "Address", "5.5rem"], ["type", "Type"], ["mode", "Mode", "15%"], ["size", "Ch", "3.2rem"], ["groups", "Groups", "15%"], ["out", "Output", "7rem"]];
export function DmxMap() {
  // The selected fixtures are always in view: after another address, and when another widget selects them.
  let box; const where = createMemo(() => s.sel.map((id) => `${id}:${fixture(id)?.at}`).join());
  createEffect(on(() => [where(), s.map, s.zoom], () => { if (s.sel.length && !s.held) requestAnimationFrame(() => { const all = s.sel.map((id) => box?.querySelector(`[data-row="${id}"]`)).filter(Boolean), a = box?.getBoundingClientRect(), seen = (e) => { const b = e.getBoundingClientRect(); return b.top >= a.top - 2 && b.bottom <= a.bottom + 2; }; if (all.length && !all.some(seen)) bring(box, all[0]); }); }));
  const head = (id, name) => <th aria-sort={s.sort === id ? (s.down ? "descending" : "ascending") : undefined}><button type="button" onClick={() => set(s.sort === id ? { down: !s.down } : { sort: id, down: false })}>{name}</button></th>;
  const mine = (f) => (s.sel.includes(f.id) ? [...s.sel] : [f.id]), moved = () => show.fixtures.filter(wasOf).length, all = () => show.fixtures.length;
  const onHead = (n) => (e) => { if (e.button) return; if (s.focus === "type") set("spot", freeAt(n)); else select(show.fixtures.filter((f) => span(f, f.at).some(([a]) => uni(a) === n)).map((f) => f.id)); };
  const says = () => (s.hover != null && s.map === "Map" ? place(s.hover) : `${s.filter ? `${rows().length} of ${all()}` : all()} ${all() === 1 ? "fixture" : "fixtures"}`);
  return (
    <View name="DMX map" flush reading={says()} tools={<>
      <Show when={moved()}><button type="button" class="b-small" data-warn="" aria-pressed={s.filter === "new"} title="The address, mode or type of these fixtures changed in the patch. Set the same address and mode on each fixture" onClick={() => set({ filter: s.filter === "new" ? "" : "new", map: "List" })}>{moved()} {moved() > 1 ? "need" : "needs"} new settings</button></Show>
      <input class="b-search" placeholder="Filter" title="Type a name, a type, a group, an address or the word new" aria-label="Filter the rig" value={s.filter} onInput={(e) => set("filter", e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Escape") set("filter", ""); if (e.key === "Escape" || e.key === "Enter") e.currentTarget.blur(); }} />
      <Show when={s.map === "Map"}><Choice bare label="Size" options={["S", "M", "L"]} picked={s.zoom} onPick={(z) => set("zoom", z)} /></Show>
      <Choice bare label="View" options={["Map", "List"]} picked={s.map} onPick={(m) => { set({ map: m, spot: null }); showSelected(); }} /></>}>
      <Show when={s.map === "Map"} fallback={
        <div class="b-scroll b-list-box" ref={box} onPointerDown={(e) => !e.target.closest("tr") && select([])}><table class="b-table b-list"><colgroup><For each={COLUMNS}>{([, , wide]) => <col style={{ width: wide }} />}</For></colgroup><thead><tr><For each={COLUMNS}>{([id, name]) => head(id, name)}</For></tr></thead>
          <tbody><For each={rows()}>{(f) => (
            <tr {...item(s.from === f.id && s.sel.includes(f.id), (e) => pick(f.id, e, rows().map((x) => x.id)), () => look("details", { naming: "fixture" }))} data-row={f.id} data-sel={s.sel.includes(f.id) ? "" : undefined} onPointerDown={(e) => e.target.tagName !== "INPUT" && !e.button && pick(f.id, e, rows().map((x) => x.id))}>
              <td class="n"><Edit value={f.no} label="Number" refuse={(t) => numberFault([f.id], t)} onText={(t) => setNumbers([f.id], t)} /></td>
              <td title={f.name}><i style={{ background: tint(f) }} /><Edit value={f.name} label="Name" onText={(t) => rename(mine(f), t)} /></td>
              <td class="n" data-was={wasOf(f) ? "" : undefined}><Edit value={place(f.at)} label="Address" refuse={(t) => addressFault([f.id], t)} onText={(t) => setAddress([f.id], t)} /><Show when={wasOf(f)?.at !== f.at && wasOf(f)}>{(old) => <small>was {place(old().at)}</small>}</Show></td>
              <td title={typeName(f)}>{typeName(f)}</td><td title={modeName(f)}><Show when={typeOf(f)?.modes.length > 1} fallback={modeName(f)}><select class="b-mode" aria-label={`Mode of ${f.name}`} onPointerDown={(e) => e.stopPropagation()} onChange={(e) => { const m = e.currentTarget.value; remake("Change the mode", mine(f).filter((id) => show.fixtures.find((x) => x.id === id).type === f.type), (x) => { x.mode = m; }); }}><For each={typeOf(f).modes}>{(m) => <option value={m.name} selected={m.name === f.mode}>{m.name}</option>}</For></select></Show></td><td class="n">{channels(f)}</td><td title={groupNames(f)}>{groupNames(f)}</td><td><Sent u={uni(f.at)} /></td>
            </tr>)}</For></tbody></table></div>}>
        <div class="b-scroll b-unis" ref={box} data-zoom={s.zoom} onPointerMove={(e) => set("hover", addressAt(e.clientX, e.clientY))} onPointerLeave={() => set("hover", null)}><For each={Array.from({ length: universeCount() }, (_, i) => i + 1)}>{(n) => <Universe n={n} zoom={s.zoom} onHead={onHead(n)} />}</For></div>
      </Show>
    </View>
  );
}

export function Library() {
  const words = createMemo(() => s.text.toLowerCase().split(/\s+/).filter(Boolean));
  // A maker or a type that starts with the words comes before one that only has them inside.
  const starts = (text) => words().every((w) => /^\d+ch$/.test(w) || ` ${text.toLowerCase()}`.includes(` ${w}`)), rank = (t) => (words().includes(t.name.toLowerCase()) ? -1 : starts(t.maker) ? 0 : starts(`${t.maker} ${t.name}`) ? 1 : 2);
  const hit = createMemo(() => [...show.types, ...TYPES].filter((t) => words().every((w) => (/^\d+ch$/.test(w) ? t.modes.some((m) => `${m.letters.length}ch` === w) : `${t.maker} ${t.name} ${t.kind}`.toLowerCase().includes(w))))), found = createMemo(() => { const list = hit().filter((t) => s.kind === "All" || t.kind === s.kind); return words().length ? list.map((t) => [rank(t), t]).sort((a, b) => a[0] - b[0]).map(([, t]) => t) : list; });
  // The panel is a type too: these words find it, and also a size as 40x10.
  const wall = () => words().every((w) => /^\d+x\d+$/.test(w) || " pixel panel led strips stripes matrix matrices wall tile video screen".includes(` ${w}`)), panel = () => s.kind === "All" && wall(), more = () => (s.kind === "All" ? 0 : hit().length + (wall() ? 1 : 0));
  const makers = createMemo(() => { const m = new Map(); for (const t of found()) m.set(t.maker, [...(m.get(t.maker) ?? []), t]); return [...m]; });
  const [openMaker, setOpen] = createSignal(null); let box;
  const wide = () => words().length > 0;
  const drag = (key) => (e) => { if (e.button) return; chooseType(key); const from = [e.clientX, e.clientY]; const move = (m) => { if (Math.hypot(m.clientX - from[0], m.clientY - from[1]) > 6) { end(); holdNew(true); } }, end = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", end); }; addEventListener("pointermove", move); addEventListener("pointerup", end); };
  const Type = (p) => <button type="button" class="b-type" {...item(s.type === p.key && s.focus === "type", () => chooseType(p.key), () => { chooseType(p.key); document.querySelector(".b-qty input")?.focus(); })} aria-pressed={s.type === p.key} onPointerDown={drag(p.key)} onDblClick={addNext}><i style={{ background: p.colour }} /><span><b>{p.name}</b><small>{p.text}</small></span></button>;
  const Row = (p) => <Type key={p.t.key} colour={tint({ type: p.t.key })} name={p.t.name} text={`${p.maker ? `${p.t.maker} · ` : ""}${p.t.kind} · ${[...new Set(p.t.modes.map((m) => m.letters.length))].sort((a, b) => a - b).join(", ")} ch`} />;
  // The first Enter takes the type and goes to Quantity, the second Enter adds.
  const enter = () => { const first = words().length && panel() ? { key: "panel" } : found()[0]; if (!first) return; if (first.key === "panel") chooseType("panel"); else if (!found().some((t) => t.key === s.type)) chooseType(first.key); else set("focus", "type"); document.querySelector(".b-qty input")?.focus(); };
  const jump = (l) => box.querySelector(`[data-letter="${l}"]`)?.scrollIntoView({ block: "start" });
  const letters = createMemo(() => [...new Set(makers().map(([m]) => m[0].toUpperCase()))]);
  return (
    <View name="Fixture library" flush reading={words().length || s.kind !== "All" ? `${found().length}` : ""} tools={<button type="button" class="b-small" title="Create a fixture type that is not in the library" onClick={makeType}>New type</button>}>
      <div class="b-lib">
        <div class="b-lib-top"><input class="b-search" data-search placeholder="Name, maker or 6ch  ⌘K" aria-label="Search the library" value={s.text} onInput={(e) => set("text", e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter") enter(); if (e.key === "Escape") { set("text", ""); e.currentTarget.blur(); } }} />
          <Choice bare label="Kind" options={["All", ...KINDS]} picked={s.kind} onPick={(k) => set("kind", k)} /></div>
        <div class="b-lib-list"><div class="b-scroll" ref={box}>
          <Show when={panel()}><Type key="panel" colour="#4d8f5b" name="Pixel panel" text="LED walls, strips and matrices, any size" /></Show>
          <Show when={!words().length && s.kind === "All"}><Show when={s.recent.some((k) => k !== "panel")}><h4>Recently used</h4><For each={s.recent.filter((k) => k !== "panel")}>{(k) => <Row t={typeBy(k)} maker />}</For></Show></Show>
          <For each={makers()} fallback={<Show when={!panel()}><p class="b-none">No type in {s.kind === "All" ? "the library" : s.kind} matches "{s.text}". <Show when={more()} fallback="Press New type to create it."><button type="button" class="b-small" onClick={() => set("kind", "All")}>{more()} {more() > 1 ? "results" : "result"} in All</button></Show></p></Show>}>{([maker, list]) => <section data-letter={maker[0].toUpperCase()}><button type="button" class="b-maker" aria-expanded={wide() || openMaker() === maker || maker === "Custom"} onClick={() => setOpen(openMaker() === maker ? null : maker)}><b>{maker}</b><span>{list.length}</span></button><Show when={wide() || openMaker() === maker || maker === "Custom"}><For each={list.slice(0, 120)}>{(t) => <Row t={t} />}</For></Show></section>}</For>
        </div><div class="b-letters" aria-hidden="true"><For each={letters()}>{(l) => <button type="button" tabindex="-1" onClick={() => jump(l)}>{l}</button>}</For></div></div>
      </div>
    </View>
  );
}

// ---- pixel panel: the same fields before and after the patch
const UNI = ["#d98a2b", "#4b8fd1", "#59a86b", "#b867b0", "#c9b23c", "#d1584b", "#53b3b0", "#8a7ce0"];
/** The most pixels of 1 panel: 64 universes with 4 channels for each pixel. */
const MOST = 8192;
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
  const whole = (most, other) => (t) => (!/^\d+$/.test(t) || Number(t) < 1 || Number(t) > most ? `1 to ${most}` : Number(t) * q()[other] > MOST ? `At most ${MOST} pixels` : "");
  const put = (part) => p.set({ ...JSON.parse(JSON.stringify(q())), ...part });
  return (<>{watch()}
    <div class="b-pair"><Entry keeps={p.fresh} label="Columns" value={q().cols} refuse={whole(1024, "rows")} onText={(t) => put({ cols: Number(t) })} /><Entry keeps={p.fresh} label="Rows" value={q().rows} refuse={whole(1024, "cols")} onText={(t) => put({ rows: Number(t) })} /></div>
    <Choice label="Colour order" options={ORDERS} picked={q().px} onPick={(px) => put({ px })} />
    <canvas ref={canvas} class="b-wire" aria-label="The path of the wire, with 1 colour for each universe" />
    <div class="b-parts"><For each={parts()}>{([u, [a, b, n, cut]], i) => <span><i style={{ background: UNI[i() % UNI.length] }} /><b>Universe {u}</b> {n} pixels, {(a % 512) + 1} to {(b % 512) + 1}{cut ? ". The last pixel continues in the next universe" : ""}</span>}</For></div>
    <Choice label="Split across universes" options={SPLITS} picked={q().split} onPick={(split) => put({ split })} />
    <Choice label="Start corner" options={CORNERS} picked={q().corner} onPick={(corner) => put({ corner })} />
    <div class="b-pair"><Choice label="Wire" options={["Snake", "Zigzag"]} picked={q().wire} onPick={(w) => put({ wire: w })} /><Choice label="Direction" options={["Rows", "Columns"]} picked={q().dir} onPick={(dir) => put({ dir })} /></div>
  </>);
}
/** The groups that the selected fixtures are in: all, some or none of them. A press puts all in, and a press on a full one takes them out. A group with no fixture can go here. */
const InGroups = () => { const inside = (g) => s.sel.filter((id) => g.ids.includes(id)).length, state = (g) => (!inside(g) ? "false" : inside(g) === s.sel.length ? "true" : "mixed"); return <div class="b-choice" role="group" aria-label="Groups"><span>Groups</span><div><For each={show.groups}>{(g) => <><button type="button" aria-pressed={state(g)} onClick={() => toggleGroup(g.id)}><Edit id={g.id} value={g.name} label="Name of the group" onText={(t) => renameGroup(g.id, t)} />{state(g) === "mixed" ? ` ${inside(g)} of ${s.sel.length}` : ""}</button><Show when={!g.ids.length}><DropGroup of={g} glyph="×" /></Show></>}</For><button type="button" onClick={() => storeGroup()}>+ New group</button></div></div>; };
const DropGroup = (p) => { const ask = () => askGroup(p.of.id); return <button type="button" class={p.glyph ? "b-x" : "b-small"} aria-label={`Remove ${p.of.name}`} onClick={() => { if (ask() && s.asked !== ask()) return set({ asked: ask(), say: ask() }); const sel = [...s.sel]; removeGroup(p.of.id); select(sel); }}>{p.glyph ?? "Remove"}</button>; };
/** A table that he imports: which column is what, and each row that did not come in or that changed. A type of the library can take the place of one that the library does not have. */
function Sheet() {
  const x = () => s.sheet, type = () => s.focus === "type" && s.type !== "panel" && typeBy(s.type);
  return <View name="Import a patch" tools={<button type="button" class="b-small" onClick={() => set("sheet", null)}>Close</button>}><div class="b-stack">
    <Show when={x().rows.length} fallback={<p class="b-none">All rows are imported. These rows have changes:</p>}><div class="b-columns"><For each={FIELDS}>{(f) => <label class="b-entry"><span>{f}</span><select aria-label={`Column for ${f}`} onChange={(e) => set("sheet", "at", f, e.currentTarget.value === "" ? undefined : Number(e.currentTarget.value))}><option value="" selected={x().at[f] === undefined}>no column</option><For each={x().head}>{(h, i) => <option value={i()} selected={x().at[f] === i()}>{h}: {x().rows[0]?.row[i()]}</option>}</For></select></label>}</For></div>
      <button type="button" class="b-small b-offer" disabled={x().at.Type === undefined || x().at.Address === undefined} onClick={readSheet}>Import {x().rows.length > 1 ? `${x().rows.length} rows` : "1 row"}</button></Show>
    <table class="b-table b-sheet"><tbody><For each={[...x().rows.filter((r) => r.why), ...x().notes]}>{(r) => <tr><td class="n">{r.n}</td><td><b>{r.what}</b><p data-warn={r.row ? "" : undefined}>{r.row ? "Not imported. " : ""}{r.why}</p><Show when={r.type}><button type="button" class="b-small" disabled={!type()} onClick={() => { set("sheet", "types", r.type, s.type); readSheet(); }}>{type() ? `Use ${type().name}` : "Select a type in the library to use it"}</button></Show></td></tr>}</For></tbody></table></div></View>;
}
/** With nothing selected: what the rig has, and each group with its name, its fixtures and Remove. */
const Facts = () => <div class="b-stack"><div class="b-facts"><p><b>{show.fixtures.length}</b> {show.fixtures.length === 1 ? "fixture" : "fixtures"}</p><p><b>{show.fixtures.reduce((n, f) => n + channels(f), 0)}</b> channels</p><p><b>{new Set(show.fixtures.flatMap((f) => (f.panel ? addresses(f.panel, f.at).map(uni) : [uni(f.at)]))).size}</b> universes in use</p></div>
  <table class="b-table b-groups-list"><colgroup><col /><col /><col /></colgroup><thead><tr><th>Group</th><th>Fixtures</th><th /></tr></thead><tbody><For each={show.groups} fallback={<tr><td colspan="3"><em>No groups yet</em></td></tr>}>{(g) => <tr><td title={g.name}><Edit press id={g.id} value={g.name} label="Name of the group" onText={(t) => renameGroup(g.id, t)} /></td><td class="n"><button type="button" class="b-small" disabled={!g.ids.length} onClick={() => { pickGroup(g.id); showSelected(); }}>{g.ids.length ? `Select ${g.ids.length}` : "no fixtures"}</button></td><td><DropGroup of={g} glyph="×" /></td></tr>}</For></tbody></table>
  <button type="button" class="b-small" onClick={() => storeGroup()}>+ New group</button></div>;
/** The severe changes of the selected fixtures: a new address, mode, type or wire. The real fixture must get them too. Another universe is another cable, so it says it. */
const Moved = () => { const list = () => pending().filter((x) => x.kind === "Fixture" && !x.how && s.sel.includes(x.id)), Cell = (p) => <td><For each={p.of.rows}>{(r) => <Show when={r[0] === "Address"} fallback={<small>{["Type", "Mode"].includes(r[0]) ? "" : `${r[0]}: `}{r[p.at]}</small>}><b>{r[p.at]}</b></Show>}</For>{p.children}</td>, cable = (x) => { const at = x.rows.find((r) => r[0] === "Address"), u = at?.[2].split("/")[0]; return at && u !== at[1].split("/")[0] ? `Universe ${u}` : ""; };
  return <Show when={list().length}><div class="b-was"><Decide of={list()} all /><table><thead><tr><Show when={list().length > 1}><th>Fixture</th></Show><th>Was</th><th>Now</th></tr></thead><tbody><For each={list()}>{(x) => <tr><Show when={list().length > 1}><td>{x.x.name}</td></Show><Cell of={x} at={1} /><Cell of={x} at={2}><small class="b-other">{cable(x)}</small></Cell></tr>}</For></tbody></table></div></Show>; };
/** The channels of a type. He can change those of a type that he made, and each fixture of this type follows. */
function TypeChannels(p) {
  const put = (letters) => editType(p.t.key, { letters: letters.join("") }), now = () => [...(p.t.modes.find((m) => m.name === p.mode)?.letters ?? "")];
  return <Show when={p.t.key.startsWith("own/")} fallback={<Show when={p.t.modes.some((m) => m.name === p.mode)}><ChannelList of={{ type: p.t.key, mode: p.mode }} /></Show>}>
    <Entry id={p.id} label="Name of the type" value={p.t.name} refuse={(t) => typeFault(t, p.t.key)} onText={(name) => editType(p.t.key, { name })} />
    <div class="b-own"><Index each={now()}>{(l, i) => <label><b>{i + 1}</b><select aria-label={`Function of channel ${i + 1}`} onChange={(e) => put(now().map((x, n) => (n === i ? e.currentTarget.value : x)))}><For each={DOES}>{([x, name]) => <option value={x} selected={l() === x}>{name}</option>}</For></select></label>}</Index></div>
    <div class="b-pair"><button type="button" class="b-small" onClick={() => put([...now(), "-"])}>+ Channel</button><button type="button" class="b-small" disabled={now().length < 2} onClick={() => put(now().slice(0, -1))}>Remove the last channel</button></div></Show>;
}
/** The channels of a mode, each with its name when several channels do the same kind of work. */
const ChannelList = (p) => { const by = () => GROUPS.map((g) => [g, controlsOf(p.of).at.map((l, i) => [l, i + 1]).filter(([l]) => isLetter(l) && groupOf(l) === g)]).filter(([, l]) => l.length); return <div class="b-chans"><For each={by()}>{([g, list]) => <div><b>{g}</b><span>{list.length > 14 ? `${list.length} channels, ${list[0][1]} to ${list.at(-1)[1]}` : list.map(([l, n]) => `${n} ${nameOn(p.of, l)}`).join(" · ")}</span></div>}</For></div>; };

/** What the lamp cannot do in this mode, and could do in another one. */
const Less = (p) => <Show when={lessIn(p.t, p.mode)}>{(x) => <p class="b-warn">{x()}</p>}</Show>;
const ModeOf = (p) => <Choice label="Mode" options={p.t.modes.map((m) => m.name)} says={(m) => `${m} (${p.t.modes.find((x) => x.name === m)?.letters.length})`} picked={p.picked} onPick={p.onPick} />;
export function Details() {
  const list = selected, one = () => (list().length === 1 ? list()[0] : null), type = createMemo(() => (s.type && s.type !== "panel" && typeBy(s.type)) || null);
  const same = (get) => { const v = [...new Set(list().map(get))]; return v.length === 1 ? v[0] : null; }, known = createMemo(() => (list().length && !list().some((f) => f.panel) ? same((f) => f.type) : null)), over = createMemo(() => (s.focus === "type" ? "" : askClose())), panels = () => list().length > 0 && list().every((f) => f.panel);
  return (
    <Show when={!s.sheet} fallback={<Sheet />}><View name="Fixture details" class="b-tight" reading={s.focus === "type" ? "Library" : list().length ? `${list().length} selected` : ""}>
      <Show when={s.focus === "type"} fallback={
        <Show when={list().length} fallback={<Facts />}>
          <div class="b-stack">
            <h3>{nameOf(list())}</h3>
            <div class="b-pair"><Entry id="fixture" label={one() ? "Name" : "Names"} value={one()?.name ?? (same(baseOf) ?? "")} needs="PAR 1" onText={(t) => rename([...s.sel], t)} /><Entry digits={!s.held} label={one() ? "Address" : "First address"} value={list().length ? place(Math.min(...list().map((f) => f.at))) : ""} refuse={(t) => addressFault([...s.sel], t)} ask={(t) => askAddress([...s.sel], t)} onText={(t) => setAddress([...s.sel], t)} /><Entry label={one() ? "Number" : "First number"} value={list().length ? Math.min(...list().map((f) => f.no)) : ""} refuse={(t) => numberFault([...s.sel], t)} onText={(t) => setNumbers([...s.sel], t)} /></div>
            <Show when={namedNumber([...s.sel])}>{(n) => <button type="button" class="b-small b-offer" onClick={() => setNumbers([...s.sel], n())}>Also set {list().length > 1 ? `the numbers ${n()} to ${n() + list().length - 1}` : `the number ${n()}`}</button>}</Show>
            <Show when={known()} keyed fallback={<Show when={!panels()}><p class="b-none">{[...new Set(list().map(typeName))].join(", ")}</p></Show>}>{(key) => <><p class="b-maker-name">{typeBy(key).maker} {typeBy(key).name}</p><Show when={typeBy(key)?.modes.length > 1}><ModeOf t={typeBy(key)} picked={same((f) => f.mode)} onPick={(m) => remake("Change the mode", [...s.sel], (f) => { f.mode = m; })} /><Less t={typeBy(key)} mode={same((f) => f.mode)} /></Show></>}</Show>
            <Moved />
            <Show when={over()}><button type="button" class="b-small b-offer" onClick={() => { const q = tryClose(); if (s.asked !== q) return set({ asked: q, say: q }); closeGaps(true); }}>{s.asked && s.trial ? "Press again" : over()}</button></Show>
            <For each={misfits(list())}>{(x) => <p class="b-warn">{x}</p>}</For>
            <InGroups />
            <Show when={known()} keyed>{(key) => <Show when={same((f) => f.mode)}>{(mode) => <TypeChannels t={typeBy(key)} mode={mode()} />}</Show>}</Show>
            <Show when={panels()}><PanelEditor get={() => list()[0]?.panel ?? s.draft} at={() => list()[0]?.at ?? 0} set={(panel) => remake("Change the pixel panel", [...s.sel], (f) => { f.panel = { ...panel }; })} /></Show>
          </div></Show>}>
        <div class="b-stack">
          <h3>{s.type === "panel" ? "Pixel panel" : type()?.name}</h3>
          <Show when={plan().length}><p class="b-maker-name">Press Add to patch at {place(plan()[0].at)}{plan().length > 1 ? ` to ${place(plan().at(-1).at)}` : ""}: {placesOf(plan())}</p></Show>
          <div class="b-pair"><Entry keeps label={s.qty > 1 ? "First address" : "Address"} value={plan().length ? place(plan()[0].at) : ""} refuse={startFault} onText={(t) => set("spot", startAt(t))} /><Entry keeps label={s.qty > 1 ? "First number" : "Number"} value={nextNo()} refuse={(t) => numberFault([], t, s.qty)} onText={(t) => set("no", Number(t))} />
            <Show when={show.groups.length}><label class="b-entry"><span>Group</span><select aria-label="Group for the new fixtures" onChange={(e) => set("into", e.currentTarget.value || null)}><option value="" selected={!s.into}>By name</option><For each={show.groups}>{(g) => <option value={g.id} selected={s.into === g.id}>{g.name}{g.ids.length ? "" : ", no fixtures yet"}</option>}</For></select></label></Show></div>
          <Show when={type()} keyed fallback={<PanelEditor fresh get={() => s.draft} at={() => plan()[0]?.at ?? s.spot ?? 0} set={(d) => set("draft", d)} />}>{(t) => (<>
            <p class="b-maker-name">{t.maker} · {t.kind}</p>
            <Show when={t.modes.length > 1}><ModeOf t={t} picked={s.mode} onPick={(m) => set("mode", m)} /><Less t={t} mode={s.mode} /></Show>
            <TypeChannels id="type" t={t} mode={s.mode} /></>)}</Show>
        </div>
      </Show>
    </View></Show>
  );
}

const lib = () => s.focus === "type";
// While Place, Move or Copy waits, the address is the field that takes the digits.
const Quantity = () => <Show when={!s.held} fallback={<label class="b-type-value"><span>Address</span><Field digits label="New address" value="" needs="3/100" refuse={placeFault} onText={() => drop()} /></label>}><div class="b-qty"><button type="button" aria-label="Less" onClick={() => set("qty", Math.max(1, s.qty - 1))}>−</button><input value={s.qty} aria-label="Quantity" inputmode="numeric" data-digits="only" onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => { if (e.key === "Enter") { e.currentTarget.blur(); if (lib()) addNext(); } if (e.key === "Escape") e.currentTarget.blur(); if (e.key.length === 1 && !/\d/.test(e.key) && !e.metaKey && !e.ctrlKey) e.preventDefault(); }} onInput={(e) => { const v = Number(e.currentTarget.value); if (v >= 1 && v <= 200) set("qty", Math.floor(v)); }} onBlur={(e) => { e.currentTarget.value = s.qty; }} /><button type="button" aria-label="More" onClick={() => set("qty", Math.min(200, s.qty + 1))}>+</button></div></Show>;
export const patchActions = {
  what: () => (s.held ? (s.held.at == null ? (s.map === "Map" ? "Press an address" : "Type an address") : s.held.why || `${place(s.held.at)}${s.held.list.length > 1 ? ` to ${place(s.held.list.at(-1).at)}` : ""}`) : lib() ? (s.type === "panel" ? "Pixel panel" : typeBy(s.type)?.name) : s.sel.length ? nameOf(selected()) : "DMX map"),
  list: () => {
    const n = s.sel.length, typed = s.type ? undefined : "Select a type in the library", some = n ? undefined : "Select a fixture";
    // While a type of the library is selected, only Change type works on the fixtures: the line then never names a different thing.
    const rig = some ?? (lib() ? "Select fixtures in the DMX map first" : undefined), who = lib() || !n ? "" : nameOf(selected());
    const held = (how) => (s.held?.how === how ? true : undefined), take = (how, run) => () => (s.held ? set("held", null) : run(how));
    return [
      { wide: 1.35, view: Quantity },
      { name: "Add", key: "Enter", keyName: "⏎", wide: 1.2, sub: plan().length ? place(plan()[0].at) : s.type === "panel" ? "Pixel panel" : typeBy(s.type)?.name, main: lib(), off: typed, run: addNext },
      { name: "Place", key: "P", wide: 0.8, on: held("new"), off: typed, run: take("new", () => holdNew(false)) },
      { name: "Change type", key: "Y", wide: 1.2, sub: lib() && n ? nameOf(selected()) : "", off: typed ?? some ?? (s.type === "panel" ? "Add a pixel panel as a new fixture" : undefined), run: swapType },
      { name: "Move", key: "M", wide: 0.8, on: held("move"), off: rig, run: take("move", hold) }, { name: "Copy", key: "C", wide: 0.8, sub: !lib() && s.qty > 1 ? `${s.qty} times` : "", on: held("copy"), off: rig, run: take("copy", hold) },
      { name: "Close gaps", key: "G", off: rig ?? (n > 1 ? undefined : "Select 2 or more fixtures"), run: () => closeGaps() },
      { name: "Rename", key: "W", wide: 0.9, off: rig, run: () => look("details", { naming: "fixture" }) },
      { name: "Find", key: "F", wide: 0.8, on: s.find.length > 0, off: s.find.length ? undefined : rig, run: () => set("find", s.find.length ? [] : [...s.sel]) },
      { name: "Programmer", key: "L", wide: 1.1, off: some, run: () => look("channels") },
      { name: "Remove", key: "Backspace", keyName: "⌫", wide: 1.5, sub: who, last: true, colour: "danger", off: rig, ask: askRemove(), run: () => { remove(); set("find", []); } }]; },
};
