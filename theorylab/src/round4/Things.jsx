// The Library: all that he can put somewhere. A press selects a thing, or puts it into the free place that he selected. A drag takes it, a double press or Enter puts it into the next free place. What takes it is a target, see things.js.
import { batch, createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { Choice, Field, item, paint, View } from "./parts.jsx";
import { frame } from "./keys.js";
import { Picture, Sign } from "./Picture.jsx";
import { askGroup, askStack, goNext, groups, keeper, look, plays, removeFx, removeGroup, removePalette, renameFx, removeStack, renameGroup, renamePalette, renameStack, s, set, show, stackNow, stackOf, storeGroup } from "./store.js";
import { addThing, canAdd, cuesOf, dragThing, found, heldSays, holdThing, KINDS, kindsNow, lame, mouse, partOf, pickMany, pickThing, same, heldWith, pressInto } from "./things.js";
import { goboSrc } from "./beam.js";

/** What a thing looks like. */
function Look(p) {
  const colour = () => p.of.kind === "palette" && show.palettes.find((x) => x.id === p.of.id)?.rgb;
  return <Show when={p.of.kind !== "gobo"} fallback={<i class="b-picture b-gobo" title={p.of.picture?.[0] === "?" ? "No picture in the fixture file" : undefined} style={{ "background-image": s.gobos || p.of.picture?.[0] === "?" ? `url('${goboSrc(p.of.picture)}')` : "none" }} />}><Show when={!["control", "function", "fixture"].includes(p.of.kind)} fallback={<Sign of={p.of.kind === "fixture" ? "fixture" : p.of.id.startsWith("Screen ") ? "layout" : p.of.id} />}><Show when={!colour()} fallback={<i class="b-picture" style={{ background: paint([colour()]) }} />}><Picture cues={() => cuesOf(p.of)} cue={() => (p.of.kind === "stack" ? plays(p.of.id)?.cue : undefined)} moves={() => p.moves} level={() => (p.of.kind === "stack" ? stackOf(p.of.id)?.level : 100)} /></Show></Show></Show>;
}
/** The thing in the hand of the mouse, and what happens when he lets go. */
export const Carried = () => <Show when={s.held?.how === "thing"}><div class="b-carried" data-bad={s.held.plan?.why ? "" : undefined} style={{ left: `${mouse()[0]}px`, top: `${mouse()[1]}px` }}><Look of={s.held.thing} moves /><b>{s.held.thing.name}{heldWith(s.held.thing).length > 1 ? ` and ${heldWith(s.held.thing).length - 1} more` : ""}</b><small>{heldSays()}</small></div></Show>;

const [text, setText] = createSignal(""), [kind, setKind] = createSignal("all");
export function Things() {
  let box; const list = createMemo(() => found(text(), kind())), of = (k) => list().filter((x) => partOf(x.kind) === k), ids = (k) => of(k).map((x) => `${x.kind} ${x.id}`), one = () => (kindsNow().includes(kind()) ? kind() : "all"), sections = () => kindsNow().filter((k) => (one() === k || one() === "all") && (of(k).length || (!text() && k !== "gobo")));
  const Row = (p) => {
    const of = () => list().find((x) => x.kind === p.kind && `${x.id}` === p.id) ?? { kind: p.kind, id: p.id, name: "", text: "" }, why = () => lame(of()), [over, setOver] = createSignal(false), [naming, setNaming] = createSignal(false);
    createEffect(() => { if (s.naming === `thing ${p.kind} ${p.id}` || (p.kind !== "stack" && s.naming === p.id)) { set("naming", null); setNaming(true); } });
    const down = (e) => { if (e.button || naming()) return; if (why()) return set("say", why()); const thing = { ...of() }, more = e.shiftKey || e.metaKey || e.ctrlKey; dragThing(e, () => thing, { press: () => (more ? pickMany(thing, e, list()) : pickThing(thing)) }); };
    return (<div class="b-thing" role="button" {...item(same(s.picked, of()), (e) => (why() ? set({ picked: null, picks: [], say: why() }) : e.shiftKey ? pickMany({ ...of() }, e, list()) : set({ picked: { ...of() }, picks: [{ ...of() }], say: "" })))} aria-label={of().name} aria-pressed={same(s.picked, of()) || (s.picked && s.picks.some((x) => same(x, of())))} aria-disabled={why() ? "true" : undefined} data-thing={`${p.kind} ${p.id}`} data-on={p.kind === "stack" && plays(of().id) ? "" : undefined} title={why() || `${of().name}: drag it to its place, or double-click it`} onPointerDown={down} onDblClick={() => !why() && !naming() && addThing(true)} onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)}>
      <Show when={!why() && pressInto()?.mark(of())}>{(mark) => <em class="b-mark" data-in={mark() === "✓" ? "" : undefined}>{mark()}</em>}</Show><Look of={of()} moves={over() || (p.kind === "stack" && !!plays(of().id))} /><span><Show when={naming()} fallback={<b>{of().name}</b>}><Field value={of().name} label="Name" onText={(t) => NAMES[p.kind](of().id, t)} onDone={() => setNaming(false)} /></Show><small>{why() || of().text}</small></span></div>);
  };
  /** Enter in the search selects the first thing that he can use, and the frame goes to it. The next Enter adds it. */
  const enter = (e) => { const x = list().find((y) => !lame(y)); if (x) frame(document.querySelector(`[data-thing="${CSS.escape(`${x.kind} ${x.id}`)}"]`), e); };
  return (
    <View name="Library" flush reading={text() || one() !== "all" ? `${list().length}` : ""}>
      <div class="b-lib">
        <div class="b-lib-top"><Show when={pressInto()?.head()}>{(words) => <p class="b-into">{words()}</p>}</Show><input ref={box} class="b-search" data-search-things placeholder="Search  ⌘K" aria-label="Search the Library" value={text()} onInput={(e) => setText(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter") enter(e); if (e.key === "Escape") { setText(""); e.currentTarget.blur(); } }} />
          <Choice bare label="Kind" options={["all", ...kindsNow()]} says={(k) => KINDS[k] ?? "All"} picked={one()} onPick={setKind} />
          <label class="b-for"><span title="A palette, an FX, a group master and an XY pad are for this group">For the group</span><select aria-label="The group for palettes, FX and controls" onChange={(e) => set({ forWhom: e.currentTarget.value })}><For each={groups()}>{(g) => <option value={g.id} selected={s.forWhom === g.id}>{g.name}</option>}</For></select></label></div>
        <div class="b-scroll b-things"><For each={sections()}>{(k) => <section><header><h4>{KINDS[k]}</h4><Show when={k === "group" && !text()}><button type="button" class="b-small" title="With the selected fixtures, or with no fixtures yet" onClick={() => { storeGroup(); set("picked", null); }}>New group{s.sel.length > 1 ? ` of ${s.sel.length}` : ""}</button></Show></header>
          <Show when={ids(k).length} fallback={<p class="b-none">{text() ? `No result for "${text()}".` : k === "stack" ? "No cue stacks yet. Drag a palette or an FX to the page, or record one." : ""}</p>}><div class="b-things-list"><For each={ids(k)}>{(id) => <Row kind={id.slice(0, id.indexOf(" "))} id={id.slice(id.indexOf(" ") + 1)} />}</For></div></Show></section>}</For>
          <Show when={!sections().length}><div class="b-inset"><p class="b-none">Nothing in the Library has “{text()}”.</p><Show when={one() !== "all"}><button type="button" class="b-small" onClick={() => setKind("all")}>Search in all</button></Show><p class="b-none">To make it, set the values in the Programmer and press Record.</p><button type="button" class="b-small" onClick={() => look("channels")}>Open the Programmer</button></div></Show></div>
      </div>
    </View>
  );
}
const NAMES = { fx: (id, name) => renameFx(id.slice(7), name), stack: renameStack, palette: renamePalette, group: renameGroup };
const off = "Select a thing in the Library", own = () => s.picked && (s.picked.kind === "stack" || (s.picked.kind === "fx" && s.picked.id.startsWith("Stored/")) || s.picked.kind === "palette" || (s.picked.kind === "group" && s.picked.id !== "all"));
const REMOVE = { fx: (id) => removeFx(id.slice(7)), stack: removeStack, palette: (id) => removePalette(show.palettes.find((p) => p.id === id)), group: removeGroup };
export const thingActions = {
  what: () => (s.picked && s.picks.length > 1 ? `${s.picks.length} things` : s.picked?.name ?? "Library"),
  // Go is for the cue stack that he selected here, else for that of the page.
  list: () => { const x = s.picked, none = !x ? off : lame(x) || undefined, y = x?.kind === "stack" ? stackOf(x.id) : stackNow(); return [
    { name: "Go", ...(keeper() ? { key: "G" } : { key: " ", keyName: "Space" }), sub: y?.name, wide: 1.3, off: y ? undefined : "Select a cue stack", run: () => goNext(y.id) },
    { name: "Add", key: "Enter", keyName: "⏎", wide: 1.4, main: true, off: none ?? (canAdd() ? undefined : "No widget on this screen takes it"), run: () => addThing(false, true) },
    { name: "Place", key: "P", on: s.held?.how === "thing" || undefined, off: none ?? (canAdd() ? undefined : "No widget on this screen takes it"), run: () => (s.held ? set("held", null) : holdThing({ ...x }, false)) },
    { name: "Rename", key: "W", wide: 0.9, off: own() ? undefined : x ? "Its name does not change here" : off, run: () => set("naming", `thing ${x.kind} ${x.id}`) },
    { name: "Remove", key: "Backspace", keyName: "⌫", wide: 1.1, last: true, colour: "danger", off: own() ? undefined : x ? "It is always in the Library" : off, ask: own() ? (x.kind === "stack" ? askStack(x.id) : x.kind === "group" ? askGroup(x.id) : "") : "", run: () => batch(() => { REMOVE[x.kind](x.id); set("picked", null); }) }]; },
};
