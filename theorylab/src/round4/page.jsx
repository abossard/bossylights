// The page of buttons and controls. Each button shows its light: a press on it plays at once, a right press only selects it. A cell takes the things of the Library, see things.js.
import { createMemo, createSignal, For, Match, onCleanup, onMount, Show, Switch } from "solid-js";
import { XY } from "../../../ui/src/kit/index.ts";
import { beat, Edit, First, item, lookOf, paint, Steps, View } from "./parts.jsx";
import { frame } from "./keys.js";
import { Picture, Sign } from "./Picture.jsx";
import { merge } from "./model.js";
import { keyOf } from "./cue-contents/play.js";
import { shownCue } from "./cue-contents/edits.js";
import { removeLine } from "./cue-contents/Contents.jsx";
import { coverOf, fitAt, freeOf, kindOf, least, LIMITS, move, nextFor, rectOf, regrid, resize, sizeOf } from "./pageGrid.js";
import { addPage, cellName, change, choose, chosen, clearCell, clock, cover, dropCues, editCue, fillPage, freeCell, go, goalCue, goNext, handle, inside, keeper, keyNow, letGo, lie, look, moveCue, nameOfCell, newCue, pickGroup, plainPage, playing, pressCell, pressDown, pressOf, removePage, renamePage, s, set, setLevel, setMaster, show, SPEEDS, stackNow, stackOf, editStackOf, stop, tap, thing } from "./store.js";
import { cuesOf, dragThing, forWhom, goesOn, lame, stackFor, target, unlit } from "./things.js";

/** The name of a new cue stack, open at the first press on an empty place. So letters that he types are a name and never keys of the desk. */
function NewName() {
  let box; onMount(() => box.focus());
  return <input ref={box} class="b-new-name" placeholder="Name" aria-label="Name of a new cue stack" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === "Enter") { const name = box.value.trim(); box.blur(); newCue(name); } if (e.key === "Escape") choose(null); if (e.key === " " && !box.value) e.preventDefault(); }} />;
}
/** How many letters the longer line of the name has when it takes 2 lines. The size of the letters follows it. */
const longest = (name) => { const words = name.split(" "), lines = words.map((_, i) => Math.max(words.slice(0, i).join(" ").length, words.slice(i).join(" ").length)); return Math.max(4, Math.min(...lines)); };
const nameOfGroup = (id) => (id === "all" ? "All" : thing(id)?.name ?? "No group");

/** 1 cell. `cell()`: what is on it while he drags a corner, `at()`: its place. */
function Cell(p) {
  const c = () => p.cell(), kind = () => c() && kindOf(c()), x = () => c() && stackOf(c().stack), key = () => keyOf(show.pages, c()), on = () => x() && playing(key()), wait = () => x() && s.waiting[key()], waits = () => x() && s.play[key()]?.under, low = () => kind() === "button" && x()?.level < 100, [over, setOver] = createSignal(false);
  // How the button plays its cue stack, when it is not the normal way.
  const plays = () => kind() === "button" && x() && (c().order && c().order !== "Loop" ? c().order : c().advance === "Automatic" && "Automatic");
  const slides = () => ["fader", "master"].includes(kind()), tall = () => p.at()[3] > p.at()[2], level = () => (kind() === "master" ? s.masters[c().of] ?? 100 : on() ? x().level : 0), title = () => (kind() === "master" || kind() === "group" ? nameOfGroup(c().of) : x()?.name ?? "Fader");
  const says = () => (s.lift === p.n || p.moves ? "Moving" : s.record && !(c().control && !c().stack) ? (x() ? (s.record === "replace" ? `Replace cue ${goalCue(x()) + 1}` : `Add cue ${x().cues.length + 1}`) : "Record here") : wait() ? `Starts on the ${c().start === "Bar" ? "bar" : "beat"}` : waits() ? "Waiting" : kind() === "master" ? `Master ${level()}` : slides() ? (x() ? (on() ? `${x().level}` : "Off") : "Drag a cue stack here") : kind() === "group" ? "Select" : [x()?.cues.length > 1 && (on() ? `Cue ${on().cue + 1} of ${x().cues.length}` : `${x().cues.length} cues`), pressOf(c()) === "Flash" && "Flash", x() && x().level < 100 && `Level ${x().level}`].filter(Boolean).join(" · "));
  const down = (e) => {
    // A drag with the right button moves the button. While he edits the page, no press plays, and each drag moves.
    if (e.button === 2 || (!e.button && s.paged && c() && !s.record)) { if (s.record) return; choose(p.n); return c() && p.onMove(e, p.n); } if (e.button) return; e.currentTarget.releasePointerCapture?.(e.pointerId); const lift = s.lift !== null, mine = x() && key(), before = mine && s.play[mine] && { ...s.play[mine] }; pressDown(p.n); if (s.record || lift) return;
    if (kind() === "tempo") return tap(); if (kind() === "group") return pickGroup(c().of); 
    // Another widget here takes cue stacks: a drag to it carries this one, and the press does not count.
    if (kind() === "button" && x()) { const y = { kind: "stack", id: x().id, name: x().name }, box = e.currentTarget.getBoundingClientRect(), out = (m) => m.clientX < box.left || m.clientX > box.right || m.clientY < box.top || m.clientY > box.bottom; if (goesOn(y, "page")) dragThing(e, () => y, { out, first: () => letGo(mine, before) }); else { const hint = (m) => { if (out(m)) { end(); set("say", "To move a button, press Edit page, or drag it with the right mouse button"); } }, end = () => { removeEventListener("pointermove", hint); removeEventListener("pointerup", end); }; addEventListener("pointermove", hint); addEventListener("pointerup", end); } }
    if (!slides() || (kind() === "fader" && !x())) return;
    // The full button is the fader: a drag moves the level by its way, up on a high one and to the right on a wide one.
    const box = e.currentTarget, up = tall(), from = up ? -e.clientY : e.clientX, was = level(), put = kind() === "master" ? ((id) => (v) => setMaster(id, v))(c().of) : ((id) => (v) => setLevel(id, v))(x().id); box.setPointerCapture(e.pointerId);
    const move = (m) => put(Math.round(Math.max(0, Math.min(100, was + (((up ? -m.clientY : m.clientX) - from) / (up ? box.clientHeight : box.clientWidth)) * 100)))), end = () => { box.removeEventListener("pointermove", move); box.removeEventListener("pointerup", end); };
    box.addEventListener("pointermove", move); box.addEventListener("pointerup", end);
  };
  const Name = () => <><b>{title()}</b><small data-wait={s.record || s.lift === p.n || wait() ? "" : waits() || low() ? "quiet" : undefined}>{says()}</small></>;
  const covers = () => ({ "grid-area": `${p.at()[1] + 1} / ${p.at()[0] + 1} / span ${p.at()[3]} / span ${p.at()[2]}` });
  return (
    <div class="b-cell" {...item(s.cell === p.n, () => !s.record && s.lift === null && !s.held && choose(p.n), () => !(s.paged && !s.record) && pressCell(p.n))} data-value={kind() === "master" || (kind() === "fader" && x()) ? "" : undefined} on:value={(e) => (kind() === "master" ? setMaster(c().of, e.detail) : setLevel(x().id, e.detail))} data-cell={p.n} data-kind={kind()} data-set={c() ? "" : undefined} data-on={on() ? (cover().get(key()) ? "part" : "all") : undefined} data-under={waits() ? "" : undefined} data-tall={slides() && tall() ? "" : undefined} data-picked={s.cell === p.n ? "" : undefined} style={{ ...covers(), ...(c() ? { "--own": c().tint ? paint([c().tint]) : x() ? paint(lookOf(x())) : "var(--edge)", "--long": longest(title()), "--full": Math.max(4, title().length), "--level": `${level()}%` } : {}) }} title={c() ? nameOfCell(c()) : undefined} onPointerDown={down} onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)}>
      <Show when={c()} fallback={<Show when={s.record} fallback={<Show when={s.fresh === p.n}><NewName /></Show>}><em>Record here</em></Show>}>
        <Switch fallback={<><Show when={x() || c().of}><Picture cues={() => x()?.cues ?? cuesOf({ kind: "group", id: c().of, name: "" })} cue={() => on()?.cue} moves={() => !!on() || over()} speed={() => SPEEDS[x()?.speed ?? "Normal"]} level={() => x()?.level ?? 100} low={0.3} /></Show><Show when={slides()}><i class="b-cell-level" /></Show><Show when={kind() !== "button"}><Sign of={kind()} /></Show><Show when={plays()}><Sign of={plays()} title={[c().advance === "Automatic" && "Automatic", c().order !== "Loop" && c().order].filter(Boolean).join(", ")} /></Show><Show when={kind() === "button" && x() && unlit(shownCue(x().cues[0]).values)}><i class="b-cell-dark" title="It has no fixtures of its own. It changes what the other buttons play" /></Show><div class="b-cell-name"><Name /></div></>}>
          <Match when={kind() === "tempo"}><div class="b-cell-tempo"><strong>{show.tempo.bpm}</strong><span>{[0, 1, 2, 3].map((n) => <i data-on={(beat(), Math.floor(clock.beats) % 4 === n) ? "" : undefined} />)}</span></div><div class="b-cell-name"><b>Tap</b><small>BPM</small></div></Match>
          <Match when={kind() === "go"}><div class="b-cell-keys" data-go=""><button type="button" disabled={!x()} onClick={() => go(key(), (on()?.cue ?? 1) - 1)}>Back</button><button type="button" disabled={!x()} data-main="" onClick={() => goNext(key())}>Go</button></div><div class="b-cell-name"><b>{x()?.name ?? "Go and Back"}</b><small>{x() ? (on() ? `Cue ${on().cue + 1} of ${x().cues.length}` : `${x().cues.length} ${x().cues.length > 1 ? "cues" : "cue"}`) : "Drag a cue stack here"}</small></div></Match>
          <Match when={kind() === "speed"}><div class="b-cell-keys">{Object.keys(SPEEDS).map((v) => <button type="button" disabled={!x()} aria-pressed={!!x() && (x().speed ?? "Normal") === v} onClick={() => editStackOf(x().id, { speed: v })}>{v}</button>)}</div><div class="b-cell-name"><b>{x() ? `Speed of ${x().name}` : "Speed"}</b><Show when={!x()}><small>Drag a cue stack here</small></Show></div></Match>
          <Match when={kind() === "position"}><div class="b-cell-pad"><Pad of={c().of} /></div><div class="b-cell-name"><b>{nameOfGroup(c().of)}</b><small>Pan and tilt</small></div></Match>
        </Switch>
        <Show when={!s.record && s.lift === null}><i class="b-cell-size" title="Drag to change the size" onPointerDown={(e) => p.onSize(e, p.n)} /></Show>
      </Show>
    </div>);
}
/** Pan and tilt of a group. It gives values to the Programmer, so Release takes them back. */
function Pad(p) { const now = (l) => { const v = s.hand[p.of]?.[l]; return Math.round(typeof v === "number" ? v : 50); }; return <div onPointerDown={(e) => { if (!e.button) { choose(Number(e.currentTarget.closest("[data-cell]").dataset.cell)); e.stopPropagation(); } }}><XY label={`Pan and tilt of ${nameOfGroup(p.of)}`} across={now("P")} up={now("T")} held={s.hand[p.of]?.P !== undefined} onChange={(P, T) => handle("Position", (hand) => merge(hand, { [p.of]: { P, T } }, inside))} /></div>; }
/** The name of the new button. It takes the letters at once, with the name of the desk selected. */
function RecordName() {
  let box; onMount(() => { box.focus(); box.select(); });
  return <label class="b-name"><span>Name</span><input ref={box} value={s.name ?? ""} aria-label="Name of the new cue" onFocus={(e) => e.currentTarget.select()} onInput={(e) => set("name", e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter") frame(document.querySelector(`[data-cell="${freeCell()}"]`)); if (e.key === "Escape") set({ record: null, name: null }); }} /></label>;
}

// ---- what the page takes from the Library
const FOR_STACK = ["fader", "go", "speed"], FOR_GROUP = ["master", "position", "group"], CALLS = { fader: "Level", go: "Go and Back", speed: "Speed", master: "Group master", position: "XY pad", group: "Button" };
/** The cell that a thing makes. A control of a cue stack starts empty: he drags the cue stack to it, or selects it in Button settings. */
const cellFor = ({ kind, id }) => (kind === "group" ? { control: "group", of: id } : kind !== "control" ? {} : { ...(id === "fader" ? { press: "Fader" } : { control: id }), ...(FOR_GROUP.includes(id) ? { of: forWhom().id } : {}) });
function planOn(thing, spot) {
  const page = plainPage(), why = lame(thing), of = nameOfCell(cellFor(thing)); if (why) return { why }; if (spot === null) return { why: "The page is full" };
  const over = coverOf(page, spot), old = over !== undefined && page.cells[over], at = old && rectOf(page, over);
  if (old && FOR_STACK.includes(kindOf(old)) && !["group", "control"].includes(thing.kind)) return { at, over, says: `${CALLS[kindOf(old)]} of ${thing.name}` };
  if (old && FOR_GROUP.includes(kindOf(old)) && thing.kind === "group") return { at, over, says: `${CALLS[kindOf(old)]} of ${thing.name}` };
  if (old) return { at, why: `${nameOfCell(old)} is in this place` };
  const cell = cellFor(thing), size = fitAt(page, spot, cell), [columns] = sizeOf(page), from = [spot % columns, Math.floor(spot / columns)]; if (!size) return { at: [...from, 1, 1], why: `It needs ${least(cell).join(" x ")} free cells` };
  return { at: [...from, ...size], size, says: thing.kind === "control" || thing.kind === "group" ? of : `Button ${thing.name}` };
}
function putOn(thing, spot, { over, size }) {
  const page = s.page, to = over ?? spot; change(`Add ${thing.name} to the page`, (d) => { const cells = d.pages[page].cells, wide = size && size[0] * size[1] > 1 ? { size } : {}; if (over !== undefined) Object.assign(cells[over], thing.kind === "group" ? { of: thing.id } : { stack: stackFor(d, thing) }); else cells[spot] = { ...cellFor(thing), ...(["group", "control"].includes(thing.kind) ? {} : { stack: stackFor(d, thing) }), ...wide }; });
  choose(to, page); set("say", `${nameOfCell(chosen())}: ${cellName(to, page)}`);
}

/** While Record waits, the page says what a press does. */
export function Page() {
  const page = () => show.pages[s.page], size = () => sizeOf(page() ?? {}), [trial, setTrial] = createSignal(null), now = () => trial() ?? page() ?? { cells: {} }; let box;
  const numbers = createMemo(() => [...Object.keys(now().cells).map(Number), ...freeOf({ ...now(), columns: size()[0], rows: size()[1] })].sort((a, b) => a - b), [], { equals: (a, b) => a.join() === b.join() });
  const cellAt = (x, y) => { const b = box.getBoundingClientRect(), [columns, rows] = size(); return [Math.max(0, Math.min(columns - 1, Math.floor(((x - b.left) / b.width) * columns))), Math.max(0, Math.min(rows - 1, Math.floor(((y - b.top) / b.height) * rows)))]; };
  onCleanup(target("page", { takes: ["stack", "palette", "gobo", "fx", "group", "control"], hint: "Drag it to a free cell", spotAt: (_, x, y) => { const [c, r] = cellAt(x, y); return r * size()[0] + c; }, plan: planOn, put: putOn, selected: () => (s.cell !== null && !chosen() && coverOf(page(), s.cell) === undefined ? s.cell : null), next: (thing) => nextFor(plainPage(), cellFor(thing)) ?? null, then: (thing, from) => nextFor(plainPage(), cellFor(thing), from) ?? null }));
  // A drag at the corner of a button: the others make room while he drags.
  const onSize = (e, n) => {
    if (e.button) return; e.preventDefault(); e.stopPropagation(); if (s.cell !== n) choose(n); const base = plainPage(), [c, r] = rectOf(base, n); let got = null;
    const move = (m) => { const [x, y] = cellAt(m.clientX, m.clientY), min = least(base.cells[n]), next = resize(base, n, [Math.max(min[0], x - c + 1), Math.max(min[1], y - r + 1)]); if (next.why) return set("say", next.why); got = next; set("say", ""); setTrial({ ...base, cells: next.cells }); };
    const end = (u) => { removeEventListener("pointermove", move); removeEventListener("pointerup", end); removeEventListener("keydown", stop, true); setTrial(null); if (u && got) lie("Change the size of a button", got); }, stop = (k) => { if (k.key === "Escape") { k.stopPropagation(); end(); } };
    addEventListener("pointermove", move); addEventListener("pointerup", end); addEventListener("keydown", stop, true);
  };
  // A drag of a button to another cell: the others make room while he drags.
  const onMove = (e, n) => {
    const base = plainPage(), from = [e.clientX, e.clientY], [c, r] = rectOf(base, n), start = cellAt(...from); let got = null, moved = false;
    const go = (m) => { if (!moved && Math.hypot(m.clientX - from[0], m.clientY - from[1]) < 6) return; moved = true; const [x, y] = cellAt(m.clientX, m.clientY), [columns, rows] = size(), to = Math.max(0, Math.min(rows - 1, y - start[1] + r)) * columns + Math.max(0, Math.min(columns - 1, x - start[0] + c)), next = to === n ? { cells: base.cells, to: (k) => k } : move(base, n, to); if (next.why) return set("say", next.why); got = next; setTrial({ ...base, cells: next.cells, moves: next.to(n) }); };
    const end = (u) => { removeEventListener("pointermove", go); removeEventListener("pointerup", end); removeEventListener("keydown", stop, true); setTrial(null); if (u && got && got.to(n) !== n) lie("Move a button", got); }, stop = (k) => { if (k.key === "Escape") { k.stopPropagation(); end(); } };
    addEventListener("pointermove", go); addEventListener("pointerup", end); addEventListener("keydown", stop, true);
  };
  const grid = (columns, rows) => { const got = regrid(plainPage(), columns, rows); if (lie(`Page of ${columns} x ${rows}`, got) && got.moved) set("say", `${got.moved} ${got.moved > 1 ? "buttons are" : "button is"} in another place now`); };
  const plan = () => s.held?.to === "page" && s.held.plan;
  return (<View name={s.record === "replace" ? "Press the button to replace" : s.record ? "Press a cell to record to" : s.paged ? "Edit page" : "Page"} reading={s.paged && !s.record ? "A press selects and does not play. Drag a button to move it" : ""} tools={<button type="button" class="b-small" aria-pressed={s.paged} onClick={() => set("paged", !s.paged)}>{s.paged ? "Done" : "Edit page"}</button>}><div class="b-page-wrap">
    <div class="b-pages"><For each={show.pages}>{(x, i) => <button type="button" aria-pressed={s.page === i()} title={`${x.name}. Page Up and Page Down change the page`} onClick={() => choose(null, i())}><Edit id={`page ${i()}`} value={x.name} label="Name of the page" onText={(t) => renamePage(i(), t)} /></button>}</For><button type="button" aria-label="Add page" onClick={addPage}>+</button>
      <Show when={s.record}><RecordName /></Show>
      <Show when={s.paged && !s.record}><div class="b-page-set"><Steps label="Columns" value={size()[0]} low={LIMITS[0]} high={LIMITS[1]} onChange={(n) => grid(n, size()[1])} /><Steps label="Rows" value={size()[1]} low={LIMITS[0]} high={LIMITS[1]} onChange={(n) => grid(size()[0], n)} /><button type="button" class="b-small" disabled={show.pages.length < 2} onClick={() => removePage(s.page)}>Remove page</button><Show when={size().join() !== "8,8"}><span class="b-none">The controller has 8 x 8 pads</span></Show></div></Show></div>
    <div class="b-page" ref={box} data-take="page" data-edit={s.paged && !s.record ? "" : undefined} style={{ "--columns": size()[0], "--rows": size()[1] }}><For each={numbers()}>{(n) => { let last = [n % size()[0], Math.floor(n / size()[0]), 1, 1]; return <Cell n={n} cell={() => now().cells[n]} at={() => (last = page() ? rectOf({ ...now(), columns: size()[0] }, n) : last)} onSize={onSize} onMove={onMove} moves={now().moves === n} />; }}</For>
      <Show when={plan()}>{(x) => <div class="b-drop" data-bad={x().why ? "" : undefined} style={{ "grid-area": `${x().at[1] + 1} / ${x().at[0] + 1} / span ${x().at[3]} / span ${x().at[2]}` }} />}</Show>
      <Show when={!s.record && !s.held && s.cell === null && !Object.keys(page()?.cells ?? {}).length}><First name="Fill the page" text="Adds buttons with the colours, FX, movements and gobos of your fixtures. Or drag a thing from the Library to a cell" run={() => fillPage()} /></Show></div></div></View>);
}

const none = "Select a button", x = stackNow, r = () => x() && playing(keyNow()), many = () => x()?.cues.length > 1, cue = () => s.cueSel.length > 0, one = () => (s.cueSel.length === 1 && many() ? undefined : "Select 1 cue");
const removeOff = () => (cue() && many() ? (s.cueSel.length === x().cues.length ? "A cue stack must have at least 1 cue" : s.cueSel.includes(r()?.cue) ? "This is the active cue" : undefined) : !chosen() ? none : s.played ? "You played this button. Right-click it first" : undefined);
// What he plays he sees: the picture goes from the preview of a cue to the stage.
const play = (cue) => { set("inCue", false); go(keyNow(), cue); };
export const playActions = {
  what: () => (s.lift !== null ? "Press the new cell" : cue() && x() ? `${x().name}, ${s.cueSel.length > 1 ? `${s.cueSel.length} cues` : `cue ${s.cueSel[0] + 1}`}` : x()?.name ?? (s.cell !== null ? chosen() ? nameOfCell(chosen()) : cellName(s.cell).replace(/^./, (x) => x.toUpperCase()) : "Page")),
  list: () => [
      { name: "Go", ...(keeper() ? { key: "G" } : { key: " ", keyName: "Space" }), wide: 1.3, main: true, off: x() ? undefined : none, run: () => { set("inCue", false); goNext(keyNow()); } },
      { name: "Back", key: "Z", wide: 0.8, off: many() ? undefined : "It has only 1 cue", run: () => play((r()?.cue ?? 1) - 1) },
      { name: "Stop", key: "X", wide: 0.8, off: r() ? undefined : "It is not running", run: () => stop(keyNow()) },
      { name: "Go to cue", key: "Enter", keyName: "⏎", off: one(), run: () => play(s.cueSel[0]) },
      { name: x() ? "New cue" : "New cue stack", key: "N", wide: 1.3, run: () => newCue() },
      { name: "Rename", key: "W", wide: 0.9, sub: cue() && x() ? `Cue ${s.cueSel[0] + 1}` : x() ? "" : show.pages[s.page].name, run: () => look(x() ? "cues" : "page", { naming: cue() && x() ? `cue ${s.cueSel[0]}` : x() ? "stack" : `page ${s.page}` }) },
      { name: "Edit cue", key: "E", off: x() ? undefined : none, run: editCue },
      { name: "Move up", wide: 0.8, key: "⌥ArrowUp", keyName: "⌥↑", off: one(), run: () => moveCue(-1) }, { name: "Move down", wide: 1.05, key: "⌥ArrowDown", keyName: "⌥↓", off: one(), run: () => moveCue(1) },
      { name: "Move", key: "M", wide: 0.8, on: s.lift !== null || undefined, off: chosen() ? undefined : none, run: () => set("lift", s.lift === null ? s.cell : null) },
      { name: "Fill the page", key: "⌘F", wide: 1.1, off: freeOf(show.pages[s.page]).length ? undefined : "The page is full", run: () => fillPage() },
      removeLine() ?? { name: "Remove line", wide: 1.2, colour: "danger", off: "Select a line of the cue" },
      { name: cue() && many() ? "Remove cue" : "Remove", wide: 1.1, ...(removeLine() ? {} : { key: "Backspace", keyName: "⌫" }), last: true, colour: "danger", off: removeOff(), run: () => (cue() && many() ? dropCues() : clearCell()) }],
};
