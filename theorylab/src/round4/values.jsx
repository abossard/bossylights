// The controls for values that more than 1 widget has: the groups, position, palettes, FX and the list of values.
import { createMemo, For, onCleanup, onMount, Show } from "solid-js";
import { Fader, XY } from "../../../ui/src/kit/index.ts";
import { Choice, Edit, Entry, item, light, lightOf, paint, shown } from "./parts.jsx";
import { controlsOf, css, groupOf, homeOn, isLetter, lettersOf, listOn, nameOf, nameOn, ownerOf, says, STAND_KINDS, stripes } from "./model.js";
import { choiceOf, find, goboOf, isChoice, placeIn, rangeAt } from "./ranges.js";
import { goboSrc } from "./beam.js";
import { controlOf, give, groups, holder, holdersOf, holding, inHand, pickGroup, renameGroup, s, select, setStand, show, storeGroup, takeAll, targets, thing, value, whom, wordsOf } from "./store.js";

/** The groups as cards: a press selects. While he stores a group, a press puts the selected fixtures in it. */
export function Groups(p) {
  const wait = () => s.store === "group", own = (g) => g.id !== "all";
  return (<><For each={groups()}>{(g) => <button type="button" class="b-card" {...item(s.grp.includes(g.id), undefined, (e) => (wait() ? storeGroup(g.id) : pickGroup(g.id, e)))} data-idea={own(g) && !g.ids.length ? "" : undefined} data-wait={wait() && own(g) ? "" : undefined} disabled={wait() && !own(g)} aria-pressed={!wait() && s.grp.includes(g.id)} data-hand={!p.plain && holding().some((f) => f.id === g.id) ? "" : undefined} onClick={(e) => (wait() ? storeGroup(g.id) : pickGroup(g.id, e))}><i style={{ background: lightOf(g.ids[0] ?? g.id, p.plain ? shown : light) }} /><b>{own(g) ? <Edit id={g.id} value={g.name} label="Name of the group" onText={(t) => renameGroup(g.id, t)} /> : g.name}</b><small>{wait() && own(g) ? `Add ${s.sel.length} here` : g.ids.length ? `${g.ids.length}${own(g) || g.ids.length === show.fixtures.length ? "" : ", not Haze"}` : "no fixtures yet"}</small></button>}</For>
    <button type="button" class="b-card b-more" data-wait={wait() ? "" : undefined} onClick={() => { if (!wait()) select([]); storeGroup(); }}><b>+</b><small>{wait() && s.sel.length > 1 ? `New group of ${s.sel.length}` : "New group"}</small></button>
    <Show when={!p.plain && s.grp.length === 1 && thing(s.grp[0])?.stand}>{(own) => <StandsFor id={s.grp[0]} of={own()} />}</Show></>);
}
/** What a group with no fixture stands for: its picture, its channels, and the quantity that Patch offers later. */
function StandsFor(p) {
  const whole = (most) => (t) => (/^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= most ? "" : `1 to ${most}`), put = (part) => setStand(s.grp[0], part), Size = (q) => <Entry label={q.label} value={p.of[q.of]} refuse={whole(q.most)} onText={(t) => put({ [q.of]: Number(t) })} />;
  return <div class="b-stands"><Choice label="Planned fixtures" options={STAND_KINDS} says={(k) => (k === "Any" ? "Any fixture" : k)} picked={p.of.kind} onPick={(kind) => put({ kind })} />
    <Show when={p.of.kind === "Pixel panel"} fallback={<Size label="Quantity" of="n" most={64} />}><Size label="Columns" of="cols" most={128} /><Size label="Rows" of="rows" most={64} /></Show></div>;
}
/** The offer while nothing is selected, so a widget for values also works with no other widget. */
export const SelectAll = () => <Show when={!whom().length}><button type="button" class="b-small" onClick={() => pickGroup("all")}>Select All</button></Show>;
// The values of the selection as the controls show them.
/** The key of a control on 1 fixture of the selection, or undefined when it does not have it. */
const keyOn = (f, l) => { const c = controlOf(l); return c ? c.keyOf(f) : lettersOf(f).includes(l) ? l : undefined; };
/** Each target that has this control: [fixture or group, head, key]. */
const on = (l) => targets().map(([f, h]) => [f, h, keyOn(f, l)]).filter(([, , k]) => k);
export const raw = (l) => { const t = targets(); return t.length === 1 && t[0][0].group && t[0][1] === null ? holder()[t[0][0].id]?.[l] : undefined; };
export const those = (l) => on(l).map(([f, h, k]) => value(f, h, k) ?? homeOn(f, k));
export const now = (l) => Math.round(those(l)[0] ?? 0);
export const mixed = (l) => { const t = on(l); if (t.some(([f, h, k]) => h === null && Object.entries(holder()).some(([x, v]) => x.startsWith(`${f.id}/`) && k in v))) return true; return t.length > 1 && t.length < 400 && new Set(those(l).map(Math.round)).size > 1; };
export const held = (l) => on(l).some(([f, h, k]) => inHand(f, h, k));
/** The range that a control has now: { range, place, mixed }. With several fixtures it is mixed when 1 of them has another range or another place in it. */
export function pickedOn(c) {
  // A group shows what its fixtures have, so a fixture with a choice of its own makes it mixed.
  const each = on(c.key).flatMap(([f, h, k]) => { const own = f.group && f.ids.length ? controlsOf(f).all.find((x) => x.key === k) : null; return own?.keyOf ? f.ids.map(thing).map((x) => [x, null, own.keyOf(x)]).filter(([, , key]) => key) : [[f, h, k]]; });
  const all = each.slice(0, 400).flatMap(([f, h, k]) => { const list = listOn(f, k); if (!list) return []; const v = value(f, h, k) ?? homeOn(f, k), range = rangeAt(list, v); return [{ list, range, place: placeIn(range, v) }]; }), [first, ...rest] = all; if (!first) return { mixed: true };
  const range = first.list === c.lists[0] ? first.range : find(choiceOf(first.range), c.lists[0]), same = (x) => (x.list === first.list ? x.range === first.range : find(choiceOf(first.range), x.list) === x.range) && (!first.range.amount || Math.abs(x.place - first.place) < 0.05);
  return { range, place: first.place, mixed: !range || !rest.every(same) };
}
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
/** What values do, for each group and fixture. Those with the same values are 1 row. */
export function Rows(p) {
  // The last change is at the top.
  const late = (f) => { const i = s.lately.indexOf(f.id); return i < 0 ? 999 : i; };
  const owned = createMemo(() => { const got = new Map(); for (const [k, v] of Object.entries(p.values())) { const id = ownerOf(k); if (!got.has(id)) got.set(id, []); got.get(id).push([k, v]); } return got; });
  const rows = createMemo(() => { const by = new Map(), all = p.values(); for (const f of holdersOf(all).sort((a, b) => late(a) - late(b))) { const mine = Object.fromEntries(owned().get(f.id) ?? []), px = Object.keys(mine).filter((k) => k.includes("/")).length; const text = [wordsOf(mine, true), ...Object.entries(mine[f.id] ?? {}).filter(([l]) => isLetter(l) && (groupOf(l) !== "Colour" || l[0] === "C")).map(([l, v]) => (isChoice(v) ? (v.name.startsWith(nameOn(f, l)) ? says(v) : `${nameOn(f, l)}: ${says(v)}`) : `${nameOn(f, l)} ${says(v)}`)), px && `${px} ${f.panel ? "pixels" : "heads"}`].filter((t, i) => t && !(i === 0 && t === "Dimmer")).join(", "); const key = `${f.group ? "group" : ""}|${text}`; by.set(key, [text, [...(by.get(key)?.[1] ?? []), f]]); } return [...by.values()]; }), called = (list) => (list[0].group && list[0].id !== "all" ? `${list.length > 1 ? "Groups" : "Group"} ${nameOf(list)}` : nameOf(list));
  return <Show when={rows().length} fallback={<p class="b-none">{p.none}</p>}><ul class="b-held"><For each={rows()}>{([text, list]) => <li><button type="button" class="b-held-name" onClick={() => takeAll(list)}><i style={{ background: paint(stripes(Object.fromEntries(owned().get(list[0].id) ?? []), thing)) }} /><b>{called(list)}</b><small>{text}</small></button><Show when={p.onDrop}><button type="button" class="b-small" aria-label={`${p.verb} ${called(list)}`} onClick={() => p.onDrop(list.map((f) => f.id))}>{p.verb}</button></Show></li>}</For></ul></Show>;
}
/** What stands at the left of a palette: its colour, its gobo, or where the heads look. */
const picture = (p) => { if (p.rgb) return css(p.rgb); if (p.kind === "Beam") { const r = Object.entries(p.v).find(([l, v]) => l[0] === "G" && isChoice(v) && /gobo/i.test(v.name)); if (r) { const known = r[1].is.split("|")[0].replace(/ shake$/, ""), src = (s.gobos && goboSrc(known)) || goboSrc(goboOf(r[1])); return `#000 url("${src}") center / contain no-repeat`; } }
  if (p.kind === "Position") { const [x, y] = ["P", "T"].map((l) => { const v = [p.v[l] ?? 50].flat(); return v.reduce((a, b) => a + b, 0) / v.length; }); return `radial-gradient(circle at ${x}% ${100 - y}%, var(--paper) 0 0.1875rem, transparent 0.25rem), #0d0b0a`; } return "var(--edge)"; };
/** 1 palette as a button. */
export const Pal = (p) => <button type="button" class="b-pal" data-item="" data-picture={p.of.rgb ? undefined : ""} aria-disabled={p.off} style={{ "--own": picture(p.of) }} data-wait={p.wait ? "" : undefined} onClick={() => p.run()}>{p.children ?? p.of.name}</button>;
