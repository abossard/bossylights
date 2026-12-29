// The widgets of Song: the list of songs, the timeline, what plays in each phase, and the cues of the song.
import { createEffect, createMemo, createRoot, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import "./song.css";
import { Choice, Edit, First, lookOf, paint, View } from "./parts.jsx";
import { css, stripes } from "./model.js";
import { Picture } from "./Picture.jsx";
import { holdThing, target, useTarget } from "./things.js";
import { onScreen, plays, pressOf, s, set, show, stackNow, stackOf, thing, use } from "./store.js";
import { barOf, barsOf, barStep, borderAt, clockOf, follow, found, LABELS, lines, loud, movedCue, phasesOf, placeOf, readPlace, stepAt, timeOf, WHOLE, withBorder } from "./songs.js";
import { addCue, addTo, asAll, at, bare, before, copyOn, cues, deckSong, dropCue, editCue, fillPhases, isOwn, isWhole, labelPhase, letGo, long, moveBorder, nextFor, now, openSong, p, perform, phaseList, phases, phasesFor, planCue, planLabel, play, record, removePhase, ROWS, seek, selCue, selLabel, selPhase, setP, shiftCue, showsOf, slide, song, splitPhase, stacksOf, takeOut, whole, zoom } from "./song-store.js";

const percent = (x) => `${x * 100}%`;
/** The phases of a song as 1 line of tones: the drop is the brightest. */
const Tones = (q) => <span class="b-tones">{<For each={phasesFor(q.of)}>{(x) => <i data-phase={x.label} style={{ "flex-grow": x.to - x.from }} />}</For>}</span>;

// ---- the list
export function Songs() {
  let list; createEffect(() => { p.open; queueMicrotask(() => list?.querySelector("[aria-pressed='true']")?.scrollIntoView({ block: "nearest" })); });
  const has = (x) => { const got = showsOf(x.id); return [deckSong()?.id === x.id && "Deck 1", got.cues && `${got.cues} ${got.cues > 1 ? "cues" : "cue"}`, got.own && "own phases"].filter(Boolean).join(" · "); };
  return (<View name="Song list" flush reading={found(p.find).length}><div class="b-song-list">
    <input class="b-search" placeholder="Title or artist" aria-label="Search the songs" value={p.find} onInput={(e) => setP("find", e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter" && found(p.find)[0]) { openSong(found(p.find)[0].id); e.currentTarget.blur(); } if (e.key === "Escape") { setP("find", ""); e.currentTarget.blur(); } }} />
    <div class="b-scroll" ref={list}><For each={found(p.find)} fallback={<p class="b-none">No song has “{p.find}”.</p>}>{(x) => <button type="button" class="b-song" aria-pressed={p.open === x.id} data-deck={deckSong()?.id === x.id ? "" : undefined} title={[x.artist, x.title, x.version].filter(Boolean).join(", ")} onClick={() => openSong(x.id)} onDblClick={() => !p.playing && play()}>
      <span><b>{p.open === x.id && p.playing ? "▶ " : ""}{x.title}</b><em>{Math.round(x.bpm)}</em></span><span><small>{x.artist}</small><small class="b-song-has">{has(x)}</small></span><Tones of={x} /></button>}</For></div>
  </div></View>);
}

// ---- the thing in the hand: it comes from the Library, from the page or from a phase
const thingOf = (id) => ({ kind: "stack", id, name: stackOf(id).name });
/** A drag that starts at a press `e` takes the cue stack in the hand. */
function takes(e, id, first) { const move = (m) => { if (Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 8) return; end(); if (s.held) return; first?.(); holdThing(thingOf(id), true, [m.clientX, m.clientY]); }, end = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", end); }; addEventListener("pointermove", move); addEventListener("pointerup", end); }
/** A drag of a button of the page. A press without a drag plays the button, as always. */
addEventListener("pointerdown", (e) => {
  const cell = e.target.closest?.("[data-cell][data-set]"), c = cell && show.pages[s.page].cells[cell.dataset.cell]; if (!c?.stack || c.control || e.button || s.editing || s.record || s.held || s.lift !== null || pressOf(c) === "Fader" || !(onScreen("timeline") || onScreen("phases"))) return;
  const was = s.play[c.stack] && { ...s.play[c.stack] }; takes(e, c.stack, () => letGo(c.stack, was));
}, true);
/** What the hand does over this target now, or null. */
const over = (to) => (s.held?.how === "thing" && s.held.to === to ? s.held : null);
/** The light of a cue stack as a small picture. It moves while the cue stack plays. */
const Small = (q) => { const x = () => stackOf(q.of); return <Picture cues={() => x()?.cues ?? []} cue={() => (q.moves() ? plays(q.of)?.cue : undefined)} moves={q.moves} low={q.low} />; };

// ---- the timeline
/** The sound of the part that shows, in the colours of the light that plays. Grey: no light. */
function Wave(q) {
  let canvas; const [size, setSize] = createSignal([0, 0]); onMount(() => { const seen = new ResizeObserver(() => setSize([canvas.clientWidth, canvas.clientHeight])); seen.observe(canvas); onCleanup(() => seen.disconnect()); });
  const looks = createMemo(() => new Map(show.stacks.map((x) => [x.id, x.cues.map((c) => stripes(c.values, thing).map(css))])));
  createEffect(() => {
    const [w, h] = size(), [a, b] = p.view, x = song(), all = looks(); q.of(); if (!w || !h) return; const d = Math.min(2, devicePixelRatio), c = canvas.getContext("2d"), one = 3, sec = ((b - a) / w) * one; canvas.width = w * d; canvas.height = h * d; c.setTransform(d, 0, 0, d, 0, 0);
    // The bars, as lines behind the sound.
    const step = barStep(x, b - a, 40); c.fillStyle = "#2b2722"; for (let n = Math.ceil((barOf(x, a) - 1) / step) * step + 1; timeOf(x, n) < b; n += step) c.fillRect(Math.round(((timeOf(x, n) - a) / (b - a)) * w), 0, 1, h);
    for (let i = 0; i * one < w; i++) {
      const t = a + i * sec, v = loud(x, t, t + sec); if (v === null) { c.fillStyle = "#46413a"; c.fillRect(i * one, h / 2, 2, 1); continue; }
      let ink = "#6b6255"; for (const y of at(t)) { const list = all.get(y.stack)?.[stepAt(stackOf(y.stack), Math.max(0, t - y.from), long)?.cue]; if (list?.length) { ink = list[Math.floor(t * 1.5) % list.length]; break; } }
      const tall = Math.max(1, v * (h - 4)); c.fillStyle = ink; c.fillRect(i * one, (h - tall) / 2, 2, tall);
    }
  });
  return <canvas ref={canvas} class="b-wave" aria-label="Waveform in the colours of the light" />;
}
const [drag, setDrag] = createSignal(null); // the border or the cue in the hand, with its place now
/** A press that can become a drag. Escape puts it back. */
function pull(e, move, done) {
  let moved = false; const from = e.clientX, go = (m) => { if (!moved && Math.abs(m.clientX - from) < 4) return; moved = true; move(m); }, key = (k) => { if (k.key === "Escape") { k.stopPropagation(); end(); } }, up = () => { const x = drag(); end(); if (moved && x) done(x); };
  const end = () => { removeEventListener("pointermove", go); removeEventListener("pointerup", up); removeEventListener("keydown", key, true); setDrag(null); }; addEventListener("pointermove", go); addEventListener("pointerup", up); addEventListener("keydown", key, true);
}
export function Timeline() {
  let area, strip; const [room, setRoom] = createSignal(14); // how many numbers of the ruler have space
  onMount(() => { const seen = new ResizeObserver(() => setRoom(Math.max(2, area.clientWidth / (5.4 * parseFloat(getComputedStyle(document.documentElement).fontSize))))); seen.observe(area); onCleanup(() => seen.disconnect()); });
  const wide = () => p.view[1] - p.view[0], left = (t) => percent((t - p.view[0]) / wide()), timeAt = (e) => { const b = area.getBoundingClientRect(); return p.view[0] + ((e.clientX - b.left) / b.width) * wide(); }, by = (m, e) => ((m.clientX - e.clientX) / area.clientWidth) * wide();
  // While he holds a border, all follows it.
  const held = (kind) => (drag()?.kind === kind ? drag() : null), border = () => held("border");
  const parts = createMemo(() => (border() ? phasesOf(song(), withBorder(phaseList(), border().i, border().t)) : phases()));
  const mine = createMemo(() => { const b = border(), c = held("cue"), list = b ? follow(song(), cues(), phaseList()[b.i][0], b.t, [...phaseList().map(([x]) => x), song().length]) : cues().map((x) => (c?.id === x.id ? { ...x, ...c.to } : x)); return lines([...list, ...p.take.map((x, i) => ({ ...x, id: `take ${i}`, live: true, to: x.to ?? Math.max(p.t, x.at + song().period) }))]); });
  const seen = (a, b) => b > p.view[0] && a < p.view[1];
  // The blocks stay the same elements while they move.
  const ids = createMemo(() => mine().list.filter(([c]) => seen(c.at, c.to)).map(([c]) => c.id), [], { equals: (x, y) => x.join() === y.join() }), named = (id) => stackOf(id)?.name ?? "";
  /** The part of a block that shows, so its name is always in view. */
  const box = (a, b) => { const from = Math.max(a, p.view[0]), to = Math.min(b, p.view[1]); return { left: left(from), width: percent(Math.max(0, to - from) / wide()) }; };
  const ticks = createMemo(() => { const x = song(), step = barStep(x, wide(), room()), out = []; for (let n = Math.ceil((barOf(x, p.view[0]) - 1) / step) * step + 1; timeOf(x, n) < p.view[1]; n += step) if (n > 0) out.push(n); return out; });
  const scrub = (e) => { if (e.button) return; setP("sel", null); seek(timeAt(e)); if (p.perform) return; const move = (m) => seek(timeAt(m)), up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); }; addEventListener("pointermove", move); addEventListener("pointerup", up); };
  const wheel = (e) => { e.preventDefault(); if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) slide(((e.deltaX || e.deltaY) / area.clientWidth) * wide()); else zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.003)), timeAt(e)); };
  onMount(() => area.addEventListener("wheel", wheel, { passive: false }));
  const window = (e) => { if (e.button) return; const b = strip.getBoundingClientRect(), t = (m) => ((m.clientX - b.left) / b.width) * song().length, mid = () => (p.view[0] + p.view[1]) / 2, inside = t(e) > p.view[0] && t(e) < p.view[1]; let last = t(e); if (!inside) slide(last - mid()); const move = (m) => { const x = t(m); slide(x - last); last = x; }, up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); }; addEventListener("pointermove", move); addEventListener("pointerup", up); };
  const hold = (e, x) => { if (e.button) return; e.stopPropagation(); setP("sel", { kind: "phase", i: x.i }); };
  const edge = (e, x) => { if (e.button) return; e.stopPropagation(); setP("sel", { kind: "phase", i: x.i }); pull(e, (m) => setDrag({ kind: "border", i: x.i, t: borderAt(song(), phaseList(), x.i, timeAt(m)) }), (d) => moveBorder(d.i, d.t)); };
  const grab = (e, c, part) => { if (e.button || c.live) return; e.stopPropagation(); setP("sel", { kind: "cue", id: c.id }); pull(e, (m) => setDrag({ kind: "cue", id: c.id, to: movedCue(song(), c, part, by(m, e), m.shiftKey ? 1 : 4), beats: m.shiftKey ? 1 : 4, by: by(m, e), part }), (d) => shiftCue(c, d.part, d.by, d.beats)); };
  const bar = (t) => placeOf(song(), t).replace(/\.1$/, ""), tip = () => { const d = drag(); if (!d) return null; if (d.kind === "border") return [d.t, `Bar ${bar(d.t)}, was ${bar(phaseList()[d.i][0])}`]; const c = { ...selCue(), ...d.to }; return d.part === "end" ? [c.to, barsOf(song(), c.to - c.at)] : [c.at, `Bar ${bar(c.at)}`]; };
  const phase = () => phases()[now()], ghost = () => { const h = over("timeline"); return h?.spot?.t !== undefined && h.plan?.at !== undefined ? { ...h.plan, name: h.thing.name } : null; };
  onMount(() => onCleanup(target("timeline", { next: () => ({ t: p.t }), plan: (x, to) => (to.label ? planLabel(x, to.label) : planCue(x, to.t)), put: (x, to) => (to.label ? addTo(to.label, x) : addCue(x, to.t)),
    spotAt: (el, x, y) => { const label = document.elementsFromPoint(x, y).map((e) => e.closest?.("[data-to-label]")).find(Boolean)?.dataset.toLabel; return label ? { label } : { t: timeAt({ clientX: x }) }; } })));
  const state = () => (!p.perform ? "" : !p.deck ? "Waiting for VirtualDJ" : deckSong().id === p.open ? `Deck 1 plays this song, +1.5 %` : `Deck 1 plays ${deckSong().title}`);
  return (<View name="Timeline" flush class="b-timeline" reading={song().title} tools={<div class="b-transport">
      <button type="button" class="b-play" aria-pressed={p.playing || p.perform} disabled={p.perform} onClick={play}>{p.perform ? "Automatic" : p.playing ? "❚❚ Pause" : "▶ Play"}</button>
      <b class="b-time" title="Time">{clockOf(p.t, true)}</b><b class="b-time b-bar" title="Bar and beat"><small>Bar</small>{placeOf(song(), p.t)}</b><span class="b-phase-now"><b>{phase().name}</b><small>{barsOf(song(), Math.ceil((phase().to - p.t) / (song().period * 4) - 0.02) * song().period * 4)} left</small></span>
      <Show when={p.perform} fallback={<small class="b-sim">Simulated clock, no sound</small>}><button type="button" class="b-deck" disabled={!p.deck || deckSong().id === p.open} title="Open this song" onClick={() => openSong(p.deck.song)}>{state()}</button></Show>
      <button type="button" class="b-live" aria-pressed={p.live} onClick={record}>{p.live ? (p.playing || p.deck ? "● Recording" : "● Waiting for Play") : "● Record live"}</button><button type="button" class="b-perform" aria-pressed={p.perform} title="VirtualDJ plays, and the show of the song follows it" onClick={perform}>PERFORM</button>
      <span class="b-zoom"><button type="button" aria-label="Zoom out" onClick={() => zoom(1 / 1.6)}>−</button><button type="button" aria-label="Zoom in" onClick={() => zoom(1.6)}>+</button><button type="button" aria-pressed={isWhole()} onClick={whole}>Whole song</button></span></div>}>
    <div class="b-tl" data-live={p.live ? "" : undefined} data-perform={p.perform ? "" : undefined} data-drag={drag() ? "" : undefined}>
      <div class="b-tl-area" ref={area} data-take="timeline" onPointerDown={() => useTarget("timeline")}>
        <div class="b-tl-ruler" onPointerDown={scrub}><For each={ticks()}>{(n) => <span style={{ left: left(timeOf(song(), n)) }}><b>{n}</b><small>{clockOf(timeOf(song(), n))}</small></span>}</For></div>
        <div class="b-tl-phases"><For each={parts().filter((x) => seen(x.from, x.to))}>{(x) => <div class="b-phase" data-phase={x.label} data-to-label={x.label} data-sel={p.sel?.kind === "phase" && p.sel.i === x.i ? "" : undefined} data-on={now() === x.i ? "" : undefined} data-over={over("timeline")?.spot?.label === x.label ? (over("timeline").plan.why ? "bad" : "") : undefined} style={box(x.from, x.to)} title={`${x.name}, bar ${bar(x.from)}, ${barsOf(song(), x.to - x.from)}`} onPointerDown={(e) => hold(e, x)} onDblClick={() => seek(x.from)}><Show when={x.i && x.from >= p.view[0]}><i class="b-edge" aria-label={`Start of ${x.name}`} onPointerDown={(e) => edge(e, x)} /></Show><b>{x.name}</b></div>}</For></div>
        <div class="b-tl-wave" onPointerDown={scrub}><Wave of={() => { cues(); phases(); ROWS.forEach((l) => stacksOf(l, false)); }} /></div>
        <div class="b-tl-cues" style={{ "--lines": mine().count }} onPointerDown={scrub}>
          <Show when={!cues().length && !p.take.length && !ghost()}><p class="b-none">Drag a cue stack here to start it at a bar</p></Show>
          <For each={ids()}>{(id) => { const it = createMemo((old) => mine().list.find(([c]) => c.id === id) ?? old), c = () => it()[0]; return <div class="b-song-cue" data-live={c().live ? "" : undefined} data-sel={p.sel?.id === id ? "" : undefined} style={{ ...box(c().at, c().to), "--line": it()[1], "--own": paint(lookOf(stackOf(c().stack) ?? { cues: [{ values: {} }] })) }} title={`${named(c().stack)}, bar ${bar(c().at)}, ${barsOf(song(), c().to - c().at)}`} onPointerDown={(e) => grab(e, c(), "all")} onDblClick={() => seek(c().at)}><Show when={!c().live}><i class="b-edge" onPointerDown={(e) => grab(e, c(), "start")} /></Show><Small of={c().stack} moves={() => p.lit && c().at <= p.t && p.t < c().to && !!plays(c().stack)} /><b>{named(c().stack)}</b><Show when={!c().live}><i class="b-edge" data-end onPointerDown={(e) => grab(e, c(), "end")} /></Show></div>; }}</For>
          <Show when={ghost()}>{(x) => <div class="b-song-cue" data-ghost={x().why ? "bad" : ""} style={box(x().at, x().to)}><b>{x().name}</b></div>}</Show>
        </div>
        <Show when={p.t >= p.view[0] && p.t <= p.view[1]}><i class="b-tl-head" style={{ left: left(p.t) }} /></Show>
        <Show when={tip()}>{(x) => <em class="b-tl-tip" style={{ left: left(x()[0]) }}>{x()[1]}</em>}</Show>
      </div>
      <Show when={!isWhole()}><div class="b-tl-whole" ref={strip} onPointerDown={window} title="The whole song. The frame is the part above"><Tones of={song()} /><i class="b-tl-frame" style={{ left: percent(p.view[0] / song().length), width: percent(wide() / song().length) }} /><i class="b-tl-spot" style={{ left: percent(p.t / song().length) }} /></div></Show>
    </div></View>);
}

// ---- what plays in each phase
export function Phases() {
  const count = (label) => { const n = phases().filter((x) => x.label === label).length; return label === WHOLE ? "plays below each phase" : n ? `${n} in this song` : "not in this song"; }, on = (label) => p.lit && (label === WHOLE ? stacksOf(label, false).length > 0 : phases()[now()].label === label);
  const picks = (label) => p.sel?.kind === "label" && p.sel.label === label, hand = (label) => (over("phases")?.spot === label ? over("phases") : null), shared = (label) => !p.forAll && !isOwn(label);
  onMount(() => onCleanup(target("phases", { spotAt: (el, x, y) => document.elementsFromPoint(x, y).map((e) => e.closest?.("[data-row-label]")).find(Boolean)?.dataset.rowLabel ?? null, plan: (x, label) => (label ? planLabel(x, label) : { why: "Select a phase first" }), put: (x, label) => addTo(label, x), selected: () => (p.sel?.kind === "label" ? p.sel.label : null) })));
  return (<View name="Phases" flush tools={<Choice bare label="For which songs" options={["This song", "All songs"]} picked={p.forAll ? "All songs" : "This song"} onPick={(x) => setP("forAll", x === "All songs")} />}>
    <div class="b-rows-phases" data-take="phases" data-low={stacksOf(WHOLE).length ? undefined : ""} onPointerDown={() => useTarget("phases")}><For each={ROWS}>{(label) => <div class="b-phase-row" data-phase={label} data-row-label={label} data-sel={picks(label) ? "" : undefined} data-same={selPhase()?.label === label ? "" : undefined} data-on={on(label) ? "" : undefined} data-off={!p.forAll && label !== WHOLE && !phases().some((x) => x.label === label) ? "" : undefined} data-over={hand(label) ? (hand(label).plan.why ? "bad" : "") : undefined} onClick={() => setP("sel", picks(label) ? null : { kind: "label", label })}>
      <i class="b-tone" data-phase={label} /><header><b>{label}</b><small>{count(label)}</small><Show when={!p.forAll && isOwn(label)}><button type="button" class="b-small" title="Use the cue stacks of all songs again" onClick={(e) => { e.stopPropagation(); asAll(label); }}>Reset</button></Show></header>
      <div class="b-pieces" style={{ "--n": Math.max(3, Math.min(4, stacksOf(label).length)) }}><For each={stacksOf(label)}>{(id) => <span class="b-piece" data-shared={shared(label) ? "" : undefined} title={shared(label) ? `${stackOf(id).name}, in all songs` : stackOf(id).name} onPointerDown={(e) => !e.button && e.target.tagName !== "BUTTON" && takes(e, id)}><Small of={id} moves={() => on(label) && !!plays(id)} low={0.3} /><b>{stackOf(id).name}</b><button type="button" aria-label={`Remove ${stackOf(id).name} from ${label}`} onClick={(e) => { e.stopPropagation(); takeOut(label, id); }}>×</button></span>}</For>
        <Show when={hand(label) && !hand(label).plan.why}><span class="b-piece" data-ghost><b>{hand(label).thing.name}</b></span></Show><Show when={!stacksOf(label).length && !hand(label) && !bare()}><Show when={label !== WHOLE}><small class="b-none">No cue stack</small></Show></Show></div></div>}</For>
      <Show when={bare()}><First name="Fill the phases" text="Gives each phase cue stacks from the page. Or drag one here" run={fillPhases} /></Show></div></View>);
}

// ---- the cues as a table, as in Cue stack
export function SongCues() {
  const lit = (c) => p.lit && c.at <= p.t && p.t < c.to; let table;
  createEffect(() => { const id = selCue()?.id; if (id !== undefined) queueMicrotask(() => table?.querySelector("[data-sel]")?.scrollIntoView({ block: "nearest" })); });
  const placeFault = (c) => (t) => { const at = readPlace(song(), t); return at === null ? `A bar up to ${Math.floor(barOf(song(), song().length))}, or a time as 1:16` : ""; }, number = (t) => (/^\d+(\.\d+)?$/.test(t) ? "" : "Type a number"), more = (t) => number(t) || (Number(t) ? "" : "More than 0"), bar = (t) => placeOf(song(), t).replace(/\.1$/, ""), inBars = (c) => Math.round(((c.to - c.at) / (song().period * 4)) * 4) / 4;
  return (<View name="Cues of the song" flush reading={cues().length || ""}><Show when={cues().length} fallback={<div class="b-inset"><First name="Add a cue" text={stackNow() ? `${stackNow().name} at bar ${bar(p.t)}` : "Drag a cue stack onto the timeline"} run={() => (stackNow() ? addCue(thingOf(stackNow().id)) : set("say", "Select a button of the page first"))} /><p class="b-none">Or press Record live, then Play, and press the buttons of the page.</p></div>}>
    <div class="b-scroll" ref={table}><table class="b-table b-cues b-song-cues"><colgroup><col /><col /><col /><col /></colgroup><thead><tr><th>Bar</th><th>Name</th><th>Fade in</th><th>Length</th></tr></thead><tbody><For each={cues()}>{(c) => <tr data-sel={p.sel?.id === c.id ? "" : undefined} data-on={lit(c) ? "" : undefined} style={{ "--way": lit(c) ? percent((p.t - c.at) / (c.to - c.at)) : "0%" }} onPointerDown={(e) => e.target.tagName !== "INPUT" && setP("sel", { kind: "cue", id: c.id })}>
      <td class="n" data-tab><Edit press tab value={bar(c.at)} label={`Bar of the cue ${stackOf(c.stack).name}`} refuse={placeFault(c)} onText={(t) => { const at = Math.min(readPlace(song(), t), song().length - (c.to - c.at)); editCue(c.id, { at, to: at + c.to - c.at }); }} /></td>
      <td title={stackOf(c.stack).name} onDblClick={() => seek(c.at)}><i style={{ background: paint(lookOf(stackOf(c.stack))) }} />{stackOf(c.stack).name}</td>
      <td class="n" data-tab><Edit press tab value={c.fade} says={`${c.fade} s`} label={`Fade in of the cue ${stackOf(c.stack).name}`} refuse={number} onText={(t) => editCue(c.id, { fade: Number(t) })} /></td>
      <td class="n" data-tab><Edit press tab value={inBars(c)} says={barsOf(song(), c.to - c.at)} label={`Length of the cue ${stackOf(c.stack).name} in bars`} refuse={more} onText={(t) => editCue(c.id, { to: Math.min(song().length, c.at + Number(t) * song().period * 4) })} /></td></tr>}</For></tbody></table></div></Show></View>);
}

// In a layout with a timeline, the line of actions starts with those of the song.
createRoot(() => createEffect(on(() => s.layout, () => onScreen("timeline") && use("timeline"))));
// The keys of the controls that are always in view, beside those of the actions.
const KEYS = { R: record, F: whole, "+": () => zoom(1.6), "=": () => zoom(1.6), "-": () => zoom(1 / 1.6) };
addEventListener("keydown", (e) => { const run = KEYS[e.key.toUpperCase()]; if (!run || !["songs", "timeline", "phases", "songCues"].includes(s.used) || s.editing || e.metaKey || e.ctrlKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; e.preventDefault(); run(); });
/** The name of the selected phase, in the line of actions. */
const LabelField = () => <label class="b-type-value b-label-field"><span>Phase</span><select aria-label="Name of the phase" disabled={!selPhase()} onChange={(e) => labelPhase(e.currentTarget.value)}><Show when={!selPhase()}><option>none</option></Show><For each={LABELS}>{(l) => <option value={l} selected={selPhase()?.label === l}>{l}</option>}</For></select></label>;
const oneBar = (n) => () => { const c = selCue(), x = selPhase(), bar = song().period * 4; if (c) shiftCue(c, "all", n * bar); else if (x) moveBorder(x.i, x.from + n * bar); else seek(timeOf(song(), n > 0 ? Math.floor(barOf(song(), p.t) + 0.02) + 1 : Math.ceil(barOf(song(), p.t) - 0.02) - 1)); };
const moves = () => (selCue() ? "Cue" : selPhase() ? selPhase().name : "Playhead");
export const songActions = {
  what: () => (selCue() ? stackOf(selCue().stack).name : selPhase()?.name ?? selLabel() ?? song().title),
  list: () => { const x = stackNow(), label = p.sel?.kind === "label" && p.sel.label; return [
    { name: p.playing ? "Pause" : "Play", key: " ", keyName: "Space", main: true, off: p.perform ? "VirtualDJ plays the song" : undefined, run: play },
    { name: "To the start", key: "Home", wide: 1.05, off: p.perform ? "VirtualDJ moves the playhead" : undefined, run: () => seek(0) },
    { name: "Play from 1 bar before", key: "P", wide: 1.7, off: p.perform ? "VirtualDJ moves the playhead" : undefined, run: before },
    { name: "1 bar earlier", key: "ArrowLeft", keyName: "←", sub: moves(), wide: 1.1, off: selPhase()?.i === 0 ? "The first phase starts with the song" : undefined, run: oneBar(-1) }, { name: "1 bar later", key: "ArrowRight", keyName: "→", sub: moves(), wide: 1.1, off: selPhase()?.i === 0 ? "The first phase starts with the song" : undefined, run: oneBar(1) },
    label ? { name: x ? `Add to ${label}` : "Add", key: "Enter", keyName: "⏎", sub: x?.name, wide: 1.5, off: x ? undefined : "Select a button of the page first", run: () => addTo(label, thingOf(x.id)) } : { name: "Add as cue", key: "A", sub: x?.name, wide: 1.5, off: x ? undefined : "Select a button of the page first", run: () => addCue(thingOf(x.id)) },
    { name: "Copy to the next phase", key: "D", wide: 1.6, off: selCue() ? (nextFor(selCue()) ? undefined : "No later phase has this name") : "Select a cue", run: copyOn },
    { view: LabelField, name: "Phase", wide: 1.5 }, { name: "Split phase", key: "S", run: splitPhase },
    { name: selPhase() ? "Remove phase" : "Remove cue", wide: 1.2, key: "Backspace", keyName: "⌫", last: true, colour: "danger", off: selCue() ? undefined : !selPhase() ? "Select a cue or a phase" : phases().length < 2 ? "A song has at least 1 phase" : undefined, run: () => (selCue() ? dropCue() : removePhase()) }]; },
};
