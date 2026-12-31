// What the open cue does, in the widget Cue stack: blocks by kind, and lines. A press on a line selects its fixtures,
// and then the controls of the Programmer change this cue. With a selection from elsewhere, it shows only what these fixtures do.
import { batch, createEffect, createMemo, createRoot, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { clock, cuesNow, giveFx, giveScript, holder, look, onScreen, s, select, set, show, showStack, stackNow, stackOf, takeAll, thing, together, usePalette, whom } from "../store.js";
import { colourOf, nameOf, ownerOf, valueIn } from "../model.js";
import { item } from "../parts.jsx";
import { Canvas, Picture } from "../Picture.jsx";
import { draw } from "../Shapes.jsx";
import { forWhom, fxOfThing, target } from "../things.js";
import { COLUMNS, lampsOf, linesOf, playedBy } from "./model.js";
import * as e from "./edits.js";
import "./cue.css";
import "./sample.js";

const KINDS = [...COLUMNS, "Cue stacks"];
/** With more lines than this, a kind is 1 block until he opens it. */
const MOST = 8;

const sig = () => JSON.stringify([s.grp, s.sel]);
// The lines that he selected, as { kind, keys } or { stack }, and the selection that they made. Another selection is a filter.
const [marks, setMarks] = createSignal([]), [mine, setMine] = createSignal(""), [opened, setOpened] = createSignal([]), [query, setQuery] = createSignal("");
/** The cue that is open: the selected one, else the one that plays, else the first. */
export const openCue = () => Math.min(cuesNow()[0], stackNow().cues.length - 1);
const cue = () => stackNow()?.cues[openCue()], at = () => ({ stack: stackNow().id, cue: cue().id });
/** The cue that he changes now. */
let changing;
/** The fixtures and groups that he selected in the Rig, or null. */
const only = createRoot(() => createMemo(() => (sig() !== mine() && (s.sel.length || s.grp.length) ? new Set([...s.sel, ...s.grp]) : null)));
const keysOfStack = (id) => stackOf(id)?.cues.flatMap((c) => Object.keys(c.values)) ?? [];
const touches = (keys) => !only() || lampsOf(e.rig, keys).some((f) => only().has(f.id));
const all = createRoot(() => createMemo(() => (cue() ? [...linesOf(e.rig, cue().values, only(), (k) => s.apart[`${cue().id}/${k}`]), ...playedBy(stackOf, cue()).filter(({ stack }) => touches(keysOfStack(stack.id)))
  .map(({ stack }) => ({ id: `Cue stacks ${stack.id}`, kind: "Cue stacks", stack: stack.id, text: stack.name, who: `${stack.cues.length} ${stack.cues.length > 1 ? "cues" : "cue"}` }))] : [])));
const lines = createRoot(() => createMemo(() => all().filter((l) => !query() || `${l.kind} ${l.text} ${l.who}`.toLowerCase().includes(query().toLowerCase()))));
const byId = createRoot(() => createMemo(() => new Map(lines().map((l) => [l.id, l]))));
const few = () => all().length <= MOST;
const isOpen = (kind) => few() || !!query() || opened().includes(kind);
const same = (a, b) => (a.stack ? a.stack === b.stack : a.kind === b.kind && !!b.keys && a.keys.some((k) => b.keys.includes(k)));
const isMarked = (line) => s.inCue && marks().some((m) => same(m, line));
/** The selected lines, for Delete. */
export const marked = () => (stackNow() && s.inCue ? all().filter(isMarked) : []);

/** The controls change the open cue, for these fixtures and groups. */
function aim(keys) {
  batch(() => { changing = cue().id; takeAll([...new Set(keys.map(ownerOf))].map(thing).filter(Boolean)); setMine(sig()); set({ inCue: true, cueSel: [openCue()], lineKeys: keys.map(String) }); });
}
/** Selects these lines. With a selection from the Rig, that selection stays. */
function choose(list) {
  batch(() => {
    setMarks(list.map(({ kind, keys, stack }) => ({ kind, keys, stack })));
    if (!list.length) return done();
    const keys = list.flatMap((l) => (l.stack ? keysOfStack(l.stack) : l.keys));
    changing = cue().id;
    if (only()) return set({ inCue: true, cueSel: [openCue()], lineKeys: keys });
    aim(keys);
  });
}
/** The values of the open cue for the selection, for the widget Programmer values. */
export function cueValues() {
  const lampIds = (keys) => lampsOf(e.rig, keys).map((f) => f.id), mine = new Set(lampIds(whom().map((f) => String(f.id))));
  return Object.fromEntries(Object.entries(holder()).filter(([k]) => lampIds([k]).some((id) => mine.has(id))));
}
/** Ends the changes of the cue. */
export function done() {
  batch(() => { setMarks([]); if (mine() === sig()) select([]); setMine(""); set("inCue", false); });
}
const [from, setFrom] = createSignal(null);
export const cameFrom = () => from() && from().to === stackNow()?.id && stackOf(from().stack);
export const goBack = () => { const id = from().stack; setFrom(null); showStack(id); };
function press(line, ev) {
  const more = ev.shiftKey || ev.metaKey || ev.ctrlKey, was = s.inCue ? marks() : [];
  if (line.stack && !more && was.length === 1 && same(was[0], line)) return batch(() => { setFrom({ stack: stackNow().id, to: line.stack }); showStack(line.stack); });
  if (!more && was.length === 1 && same(was[0], line)) return done();
  choose(!more ? [line] : was.some((m) => same(m, line)) ? all().filter((l) => was.some((m) => same(m, l)) && !same(line, l)) : [...all().filter((l) => was.some((m) => same(m, l))), line]);
}
// The next line is then selected, so a second press removes a line and not the cue. After the last line, nothing is selected.
function removeMarked() {
  batch(() => {
    const gone = marked(), list = lines(), from = list.findIndex(isMarked), after = from < 0 ? [] : list.slice(from + 1).filter((l) => !gone.some((g) => same(g, l)));
    // With no selection before the change, Undo shows all lines again.
    done(); e.removeLines(at(), gone);
    let next; after.some((a) => (next = all().find((l) => same(a, l)))); if (!next) return;
    if (!isOpen(next.kind)) setOpened([...opened(), next.kind]); choose([next]);
  });
}
/** The action for the line of actions while a line is selected, else null. */
export const removeLine = () => (marked().length ? { name: marked().length > 1 ? "Remove lines" : "Remove line", wide: 1.2, key: "Backspace", keyName: "⌫", colour: "danger", run: removeMarked } : null);
/** White light at full for the selected things that the cue does not have, and their lines are selected. */
function add(ids) {
  batch(() => { e.addThings(at(), ids); setOpened(COLUMNS); choose(all().filter((l) => l.keys?.some((k) => ids.map(String).includes(k)))); });
}
/** The keys of the widget that work also when no line has the frame. */
export function cueKeys(ev) {
  if (ev.target.matches?.("input, textarea, select") || s.menu || s.editing || !stackNow()) return;
  const cmd = ev.metaKey || ev.ctrlKey, k = ev.key.toLowerCase();
  if (!cmd && (k === "backspace" || k === "delete") && marked().length) removeMarked();
  else if (cmd && k === "a" && s.used === "cues") choose(lines().filter((l) => isOpen(l.kind) || !lines().some((o) => isOpen(o.kind))));
  else if (cmd && k === "k" && s.used === "cues" && document.querySelector(".cq-search")) document.querySelector(".cq-search").focus();
  else return;
  ev.preventDefault(); ev.stopImmediatePropagation();
}

/** A cue stack or a group goes into cue `n`. A palette or an FX goes on the line `id`, else on the selection, else on the group of the Library. */
export function takesThings() {
  const spot = (text) => { const [n, id] = text.split("|"); return { n: Number(n), line: id && all().find((l) => l.id === id) }; };
  const keysFor = (line) => (line?.keys ? line.keys : whom().length ? whom().map((f) => String(f.id)) : [String(forWhom().id)]);
  onCleanup(target("cue", {
    takes: ["stack", "group", "palette", "fx"], hint: "Drop it on a cue",
    spotAt: (el, x, y) => { const under = document.elementFromPoint(x, y), n = under?.closest("[data-cue]")?.dataset.cue; return n === undefined ? null : `${n}|${under.closest("[data-line]")?.dataset.line ?? ""}`; },
    plan: (t, text) => { const { n, line } = spot(text), c = stackNow().cues[n]; if (t.kind === "stack") { const why = e.refusal({ stack: stackNow().id, cue: c.id }, t.id); return why ? { why } : { says: `${c.name} plays ${t.name}` }; }
      return { says: t.kind === "group" ? `Add ${t.name} to ${c.name}` : `${t.name} on ${nameOf(keysFor(line).map((k) => thing(ownerOf(k))))} in ${c.name}` }; },
    put: (t, text) => together(`Add ${t.name} to a cue`, () => {
      const { n, line } = spot(text), keys = keysFor(line); if (n !== openCue()) { done(); set("cueSel", [n]); }
      if (t.kind === "stack") { e.addPlay(at(), t.id); setOpened(KINDS); return; }
      if (t.kind === "group") { const has = linesOf(e.rig, cue().values, null).some((l) => l.keys.includes(t.id)); if (!has) e.addThings(at(), [t.id]); aim([t.id]); setOpened(COLUMNS); return setMarks(all().filter((l) => l.keys?.includes(t.id))); }
      aim(keys); setMarks(line ? [line] : []);
      if (t.kind === "palette") return usePalette(show.palettes.find((p) => p.id === t.id));
      if (/^(Stored|Script)\//.test(t.id)) return giveScript(fxOfThing(t.id));
      const [g, shape] = t.id.split("/"); giveFx(g, { shape });
    }),
    next: () => `${openCue()}|`,
  }));
}

/** The colour of each fixture of a line, for the picture of its FX. At most 12. */
function headsIn(line) {
  const heads = lampsOf(e.rig, line.keys).map((f) => { const c = colourOf(line.thing, (l) => (l === "d" ? 100 : valueIn(line.thing, line.part, l))), top = Math.max(...c); return top > 0.05 ? c.map((v) => v / top) : null; });
  const list = heads.length > 1 ? heads : Array.from({ length: 4 }, () => heads[0] ?? null); return list.slice(0, 12);
}
/** The picture of a line: a colour, a level, a position, or the moving FX. */
function Look(p) {
  const l = () => p.line, c = () => l().cell, script = () => c()?.fx?.[0] === "!Script";
  return (<Show when={!l().stack} fallback={<Picture class="cq-look" cues={() => stackOf(l().stack)?.cues ?? []} moves={() => true} />}>
    <Show when={c().fx} fallback={<i class="cq-look" data-kind={l().kind} style={{ "--own": c().rgb, "--level": `${c().level ?? 0}%`, "--x": `${c().at?.[0] ?? 50}%`, "--y": `${100 - (c().at?.[1] ?? 50)}%` }} />}>
      <span class="cq-look" data-fx><Show when={script()} fallback={<Canvas moves={() => true} draw={(g, w, h) => draw(g, w, h, l().kind, c().fx[1], clock.beats, false, headsIn(l()))} />}><Picture cues={() => [{ values: Object.fromEntries(l().keys.map((k) => [k, l().part])) }]} moves={() => true} /></Show></span></Show></Show>);
}
function Line(p) {
  let last; const line = createMemo(() => (last = byId().get(p.id) ?? last));
  return (<button type="button" class="cq-line" data-line={line().id} aria-pressed={isMarked(line())} {...item(isMarked(line()), (ev) => ev?.shiftKey && !isMarked(line()) && press(line(), ev))} onClick={(ev) => press(line(), ev)}>
    <Look line={line()} /><span><b>{line().text}</b><small>{line().who}</small></span></button>);
}

// Another open cue ends the change. This is outside of What, because What goes away with its cue.
createRoot(() => createEffect(on(createMemo(() => stackNow() && cue()?.id), (id) => { if (id !== changing) { setOpened([]); setQuery(""); done(); } }, { defer: true })));

export function What() {
  const missing = () => { if (!only()) return []; const has = new Set(all().flatMap((l) => lampsOf(e.rig, l.stack ? keysOfStack(l.stack) : l.keys).map((f) => f.id))), own = cue().values;
    // A group can get lines of its own while a fixture of it has its values from another line.
    return whom().filter((f) => (f.group ? !own[f.id] && lampsOf(e.rig, [String(f.id)]).some((x) => !own[x.id]) : !has.has(f.id))); };
  // Another selection ends the change of the cue.
  createEffect(on(sig, (now) => { if (now !== mine()) batch(() => { setMarks([]); set("inCue", false); }); }, { defer: true }));
  const toggle = (kind) => setOpened(opened().includes(kind) ? opened().filter((k) => k !== kind) : [...opened(), kind]);
  const Kind = (p) => {
    const of = () => lines().filter((l) => l.kind === p.kind), count = () => of().reduce((n, l) => n + (l.keys?.length ?? 1), 0), pictured = () => of().find((l) => l.cell?.fx) ?? of()[0];
    return (<section class="cq-kind">
      <Show when={!few()} fallback={<h4>{p.kind}<span>{count()}</span></h4>}>
        <button type="button" class="cq-block" data-open={isOpen(p.kind) ? "" : undefined} aria-expanded={isOpen(p.kind)} {...item(false)} onClick={() => toggle(p.kind)}><Show when={!isOpen(p.kind) && pictured()}>{(l) => <Look line={l()} />}</Show><b>{p.kind}</b><span>{count()}</span></button></Show>
      <Show when={isOpen(p.kind)}><For each={of().map((l) => l.id)}>{(id) => <Line id={id} />}</For></Show>
    </section>);
  };
  return (
    <div class="cq-what">
      <Show when={s.inCue && !["channels", "palettes", "fx"].some(onScreen)}><div class="cq-bar"><button type="button" onClick={() => look("channels")}>Open Programmer</button></div></Show>
      <Show when={!few()}><input class="b-search cq-search" placeholder="Search  ⌘K" aria-label="Search the cue" value={query()} onInput={(ev) => setQuery(ev.currentTarget.value)} onKeyDown={(ev) => { if (ev.key === "Escape") { setQuery(""); ev.currentTarget.blur(); } }} /></Show>
      <For each={KINDS.filter((k) => lines().some((l) => l.kind === k))}>{(kind) => <Kind kind={kind} />}</For>
      <Show when={missing().length}><button type="button" class="cq-line cq-add" {...item(false)} onClick={() => add(missing().map((f) => f.id))}>+ Add {nameOf(missing())}</button></Show>
      <Show when={!all().length && !only()}><p class="cq-empty">Drag a group here</p></Show>
    </div>
  );
}
