// The Library: all that he can put somewhere. A press selects a thing, or puts it into the free place that he selected. A drag takes it, a double press or Enter puts it into the next free place. What takes it is a target, see things.js.
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { Choice, Field, paint, View } from "./parts.jsx";
import { Picture, Sign } from "./Picture.jsx";
import { askGroup, askStack, groups, plays, removeGroup, removePalette, removeStack, renameGroup, renamePalette, renameStack, s, set, show, stackOf, storeGroup } from "./store.js";
import { addThing, canAdd, cuesOf, found, holdThing, KINDS, lame, mouse, pickThing, same } from "./things.js";

/** What a thing looks like. */
function Look(p) {
  const colour = () => p.of.kind === "palette" && show.palettes.find((x) => x.id === p.of.id)?.rgb;
  return <Show when={p.of.kind !== "control"} fallback={<Sign of={p.of.id} />}><Show when={!colour()} fallback={<i class="b-picture" style={{ background: paint([colour()]) }} />}><Picture cues={() => cuesOf(p.of)} cue={() => (p.of.kind === "stack" ? plays(p.of.id)?.cue : undefined)} moves={() => p.moves} /></Show></Show>;
}
/** The thing in the hand of the mouse, and what happens when he lets go. */
export const Carried = () => <Show when={s.held?.how === "thing"}><div class="b-carried" data-bad={s.held.plan?.why ? "" : undefined} style={{ left: `${mouse()[0]}px`, top: `${mouse()[1]}px` }}><Look of={s.held.thing} moves /><b>{s.held.thing.name}</b><small>{s.held.plan?.why ?? s.held.plan?.says ?? "Drag it to a free cell"}</small></div></Show>;

const [text, setText] = createSignal(""), [kind, setKind] = createSignal("all");
export function Things() {
  let box; const list = createMemo(() => found(text(), kind())), of = (k) => list().filter((x) => x.kind === k), ids = (k) => of(k).map((x) => x.id), sections = () => Object.keys(KINDS).filter((k) => kind() === k || (kind() === "all" && (of(k).length || !text())));
  const Row = (p) => {
    const of = () => list().find((x) => x.kind === p.kind && x.id === p.id) ?? { kind: p.kind, id: p.id, name: "", text: "" }, why = () => lame(of()), [over, setOver] = createSignal(false), [naming, setNaming] = createSignal(false);
    createEffect(() => { if (s.naming === `thing ${p.kind} ${p.id}` || (p.kind !== "stack" && s.naming === p.id)) { set("naming", null); setNaming(true); } });
    const down = (e) => { if (e.button || naming()) return; if (why()) return set("say", why()); const thing = { ...of() }, from = [e.clientX, e.clientY], end = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); }, move = (m) => { if (Math.hypot(m.clientX - from[0], m.clientY - from[1]) > 6) { end(); holdThing(thing, true, [m.clientX, m.clientY]); } }, up = () => { end(); pickThing(thing); }; addEventListener("pointermove", move); addEventListener("pointerup", up); };
    return (<div class="b-thing" role="button" tabindex="-1" aria-label={of().name} aria-pressed={same(s.picked, of())} aria-disabled={why() ? "true" : undefined} data-thing={`${p.kind} ${p.id}`} data-on={p.kind === "stack" && plays(p.id) ? "" : undefined} title={why() || `${of().name}: drag it to a cell, or double-click it`} onPointerDown={down} onDblClick={() => !why() && !naming() && addThing(true)} onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)}>
      <Look of={of()} moves={over() || (p.kind === "stack" && !!plays(p.id))} /><span><Show when={naming()} fallback={<b>{of().name}</b>}><Field value={of().name} label="Name" onText={(t) => NAMES[p.kind](p.id, t)} onDone={() => setNaming(false)} /></Show><small>{why() || of().text}</small></span></div>);
  };
  const enter = () => { const first = list().find((x) => !lame(x)); if (!first) return; if (list().some((x) => same(x, s.picked)) && !lame(s.picked)) addThing(); else set({ picked: { ...first }, say: "" }); };
  return (
    <View name="Library" flush reading={text() || kind() !== "all" ? `${list().length}` : ""}>
      <div class="b-lib">
        <div class="b-lib-top"><input ref={box} class="b-search" data-search-things placeholder="Search" aria-label="Search the Library" value={text()} onInput={(e) => setText(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter") enter(); if (e.key === "Escape") { setText(""); e.currentTarget.blur(); } }} />
          <Choice bare label="Kind" options={["all", ...Object.keys(KINDS)]} says={(k) => KINDS[k] ?? "All"} picked={kind()} onPick={setKind} />
          <label class="b-for"><span title="A palette, an FX, a group master and an XY pad are for this group">For the group</span><select aria-label="The group for palettes, FX and controls" onChange={(e) => set({ forWhom: e.currentTarget.value })}><For each={groups()}>{(g) => <option value={g.id} selected={s.forWhom === g.id}>{g.name}</option>}</For></select></label></div>
        <div class="b-scroll b-things"><For each={sections()}>{(k) => <section><header><h4>{KINDS[k]}</h4><Show when={k === "group" && !text()}><button type="button" class="b-small" title="With the selected fixtures, or with no fixtures yet" onClick={() => { storeGroup(); set("picked", null); }}>New group{s.sel.length ? ` of ${s.sel.length}` : ""}</button></Show></header>
          <Show when={ids(k).length} fallback={<p class="b-none">{text() ? `No result for "${text()}".` : k === "stack" ? "No cue stacks yet. Drag a palette or an FX to the page, or record one." : ""}</p>}><div class="b-things-list"><For each={ids(k)}>{(id) => <Row kind={k} id={id} />}</For></div></Show></section>}</For></div>
      </div>
    </View>
  );
}
const NAMES = { stack: renameStack, palette: renamePalette, group: renameGroup };
const off = "Select a thing in the Library", own = () => s.picked && (s.picked.kind === "stack" || s.picked.kind === "palette" || (s.picked.kind === "group" && s.picked.id !== "all"));
const REMOVE = { stack: removeStack, palette: (id) => removePalette(show.palettes.find((p) => p.id === id)), group: removeGroup };
export const thingActions = {
  what: () => s.picked?.name ?? "Library",
  list: () => { const x = s.picked, none = !x ? off : lame(x) || undefined; return [
    { name: "Add", key: "Enter", keyName: "⏎", wide: 1.4, main: true, off: none ?? (canAdd() ? undefined : "No widget in this layout takes it"), run: () => addThing() },
    { name: "Place", key: "P", on: s.held?.how === "thing" || undefined, off: none ?? (canAdd() ? undefined : "No widget in this layout takes it"), run: () => (s.held ? set("held", null) : holdThing({ ...x }, false)) },
    { name: "Rename", key: "W", wide: 0.9, off: own() ? undefined : x ? "Its name does not change" : off, run: () => set("naming", `thing ${x.kind} ${x.id}`) },
    { name: "Remove", key: "Backspace", keyName: "⌫", wide: 1.1, last: true, colour: "danger", off: own() ? undefined : x ? "It is always in the Library" : off, ask: own() ? (x.kind === "stack" ? askStack(x.id) : x.kind === "group" ? askGroup(x.id) : "") : "", run: () => { set("picked", null); REMOVE[x.kind](x.id); } }]; },
};
