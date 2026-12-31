// The widgets of Song: the list of songs, the timeline, what plays in each phase, and the cues of the song.
import { createEffect, createMemo, createRoot, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import "./song.css";
import { bring, Choice, Edit, Field, First, item, lookOf, paint, View } from "./parts.jsx";
import { css, ownerOf, stripes } from "./model.js";
import { shownCue } from "./cue-contents/edits.js";
import { Picture } from "./Picture.jsx";
import { dragThing, heldOver as over, target, useTarget } from "./things.js";
import { bodies, groupsOf, look, onScreen, plays, s, set, show, showIo, stackNow, stackOf, thing, use } from "./store.js";
import { barOf, barsOf, barStep, borderAt, clockOf, follow, found, LABELS, lines, loud, movedCue, phasesOf, placeOf, readPlace, startNear, stepAt, timeOf, WHOLE, withBorder } from "./songs.js";
import { addCue, addSongs, addTo, asAll, at, bare, barName, before, copyOn, cues, deckSong, dropCue, editCue, fillPhases, here, isOwn, isWhole, labelPhase, long, moveBorder, nextFor, now, nudge, openSong, p, perform, phaseList, phases, phasesFor, pickCue, planCue, planLabel, play, record, removePhase, ROWS, runs, seek, selCue, selCues, selLabel, selPhase, setP, shiftCue, showsOf, slide, song, songs, splitPhase, stacksOf, takeOut, whole, zoom, useExamples } from "./song-store.js";

const percent = (x) => `${x * 100}%`;
/** The phases of a song as 1 line of tones: the drop is the brightest. */
const Tones = (q) => <span class="b-tones">{<For each={phasesFor(q.of)}>{(x) => <i data-phase={x.label} style={{ "flex-grow": x.to - x.from }} />}</For>}</span>;

// ---- the list
export function Songs() {
  const [adds, setAdds] = createSignal(false), [over, setOver] = createSignal(false); let list, files, folder;
  /** What he drops from the Finder: files, and all files in a folder. */
  const all = (entry) => (entry.isFile ? new Promise((go) => entry.file((f) => go([f]), () => go([]))) : new Promise((go) => { const read = entry.createReader(), out = [], more = () => read.readEntries(async (l) => { if (!l.length) return go(out); for (const x of l) out.push(...(await all(x))); more(); }, () => go(out)); more(); }));
  const drop = async (e) => { e.preventDefault(); setOver(false); const items = [...e.dataTransfer.items].map((x) => x.webkitGetAsEntry?.()).filter(Boolean), plain = [...e.dataTransfer.files]; addSongs(items.length ? (await Promise.all(items.map(all))).flat() : plain); };
  const chose = (e) => { addSongs(e.currentTarget.files); e.currentTarget.value = ""; setAdds(false); }; createEffect(() => { p.open; queueMicrotask(() => bring(list, list?.querySelector("[aria-pressed='true']"))); });
  const has = (x) => { const got = showsOf(x.id); return [deckSong()?.id === x.id && "Deck 1", got.cues && `${got.cues} ${got.cues > 1 ? "cues" : "cue"}`, got.own && "own phases", x.simulated && "simulated analysis"].filter(Boolean).join(" · "); };
  return (<View name="Song list" flush reading={found(p.find, songs()).length} tools={<button type="button" class="b-small" aria-expanded={adds()} aria-pressed={adds()} onClick={() => setAdds(!adds())}>Add songs</button>}><div class="b-song-list" data-over={over() ? "" : undefined} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
    <Show when={adds()}><div class="b-song-add"><button type="button" class="b-small" onClick={() => files.click()}>Select files…</button><button type="button" class="b-small" onClick={() => folder.click()}>Select a folder…</button><p class="b-none">Or drop them here from the Finder. The mockup reads only the names of the files.</p></div></Show>
    <input ref={files} type="file" multiple accept="audio/*" hidden aria-label="Song files" onChange={chose} /><input ref={folder} type="file" webkitdirectory hidden aria-label="Folder with songs" onChange={chose} />
    <input class="b-search" placeholder="Title or artist  ⌘K" aria-label="Search the songs" value={p.find} onInput={(e) => setP("find", e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter" && found(p.find, songs())[0]) { openSong(found(p.find, songs())[0].id); e.currentTarget.blur(); } if (e.key === "Escape") { setP("find", ""); e.currentTarget.blur(); } }} />
    <div class="b-scroll" ref={list}><For each={found(p.find, songs())} fallback={<Show when={!songs().length} fallback={<p class="b-none">No song has “{p.find}”.</p>}><div class="b-inset"><p class="b-none">No songs yet. Press Add songs, or drop files here.</p><button type="button" class="b-small" data-examples onClick={useExamples}>Use 3 example songs</button></div></Show>}>{(x) => <button type="button" class="b-song" {...item(p.open === x.id, undefined, () => openSong(x.id))} aria-pressed={p.open === x.id} data-deck={deckSong()?.id === x.id ? "" : undefined} title={[x.artist, x.title, x.version].filter(Boolean).join(", ")} onClick={() => openSong(x.id)} onDblClick={() => !(p.playing && here()) && play()}>
      <span><b>{p.run?.song === x.id && (p.playing || p.deck) ? "▶ " : ""}{x.title}</b><em>{Math.round(x.bpm)}</em></span><span><small>{x.artist}</small><small class="b-song-has">{has(x)}</small></span><Tones of={x} /></button>}</For></div>
  </div></View>);
}

// ---- the thing in the hand: it comes from the Library, from the page or from a phase
const thingOf = (id) => ({ kind: "stack", id, name: stackOf(id).name });
const KINDS = ["stack", "palette", "gobo", "fx", "group"]; // what the timeline and the phases take
/** The light of a cue stack as a small picture. It moves while the cue stack plays. */
const Small = (q) => { const x = () => stackOf(q.of); return <Picture cues={() => x()?.cues ?? []} cue={() => (q.moves() ? plays(q.of)?.cue : undefined)} moves={q.moves} level={() => x()?.level} low={q.low} />; };

// ---- the timeline
/** The sound of the part that shows, in the colours of the light of most fixtures. A light of some fixtures only is a thin line at the bottom. Grey: no light. */
function Wave(q) {
  let canvas; const [size, setSize] = createSignal([0, 0]); onMount(() => { const seen = new ResizeObserver(() => setSize([canvas.clientWidth, canvas.clientHeight])); seen.observe(canvas); onCleanup(() => seen.disconnect()); });
  const looks = createMemo(() => new Map(show.stacks.map((x) => [x.id, x.cues.map(shownCue).map((c) => { const who = new Set(Object.keys(c.values).map(ownerOf)), all = bodies(); return { inks: stripes(c.values, thing).map(css), part: all.filter((f) => who.has(f.id) || groupsOf(f.id).some(([g]) => who.has(g))).length / Math.max(1, all.length) }; })])));
  createEffect(() => {
    const [w, h] = size(), [a, b] = p.view, x = song(), all = looks(); q.of(); if (!w || !h) return; const d = Math.min(2, devicePixelRatio), c = canvas.getContext("2d"), one = 3, sec = ((b - a) / w) * one; canvas.width = w * d; canvas.height = h * d; c.setTransform(d, 0, 0, d, 0, 0);
    // The bars, as lines behind the sound.
    const step = barStep(x, b - a, 40); c.fillStyle = "#2b2722"; for (let n = Math.ceil((barOf(x, a) - 1) / step) * step + 1; timeOf(x, n) < b; n += step) c.fillRect(Math.round(((timeOf(x, n) - a) / (b - a)) * w), 0, 1, h);
    for (let i = 0; i * one < w; i++) {
      const t = a + i * sec, v = loud(x, t, t + sec); if (v === null) { c.fillStyle = "#46413a"; c.fillRect(i * one, h / 2, 2, 1); continue; }
      let ink = "#6b6255", thin = null; for (const y of at(t)) { const got = all.get(y.stack)?.[stepAt(stackOf(y.stack), Math.max(0, t - y.from), long)?.cue]; if (!got?.inks.length) continue; const own = got.inks[Math.floor(t * 1.5) % got.inks.length]; if (got.part < 0.5) { thin ??= own; continue; } ink = own; break; }
      const tall = Math.max(1, v * (h - 4)); c.fillStyle = ink; c.fillRect(i * one, (h - tall) / 2, 2, tall); if (thin) { c.fillStyle = thin; c.fillRect(i * one, h - 3, one, 3); }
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
  // Near the start of a phase, the hand means this start.
  const near = (t) => startNear(phases(), t, (12 / Math.max(1, area.clientWidth)) * wide()) ?? t, stuck = (c, part, move) => { const edge = part === "end" ? c.to : c.at; return near(edge + move) - edge; };
  const seen = (a, b) => b > p.view[0] && a < p.view[1];
  // The blocks stay the same elements while they move.
  const ids = createMemo(() => mine().list.filter(([c]) => seen(c.at, c.to)).map(([c]) => c.id), [], { equals: (x, y) => x.join() === y.join() }), called = (c) => `${stackOf(c.stack)?.name ?? ""}${c.off ? " off" : ""}`;
  /** A short cue has its name beside it, when the line has the room up to the next cue. */
  const beside = ([c, line]) => { const em = area.clientWidth / wide(), end = Math.min(p.view[1], ...mine().list.filter(([x, n]) => n === line && x.at > c.at).map(([x]) => x.at)), text = called(c).length * 7.5 + 16; return (c.to - c.at) * em < text && (end - c.to) * em > text; };
  /** The part of a block that shows, so its name is always in view. */
  const box = (a, b) => { const from = Math.max(a, p.view[0]), to = Math.min(b, p.view[1]); return { left: left(from), width: percent(Math.max(0, to - from) / wide()) }; };
  const ticks = createMemo(() => { const x = song(), step = barStep(x, wide(), room()), out = []; for (let n = Math.ceil((barOf(x, p.view[0]) - 1) / step) * step + 1; timeOf(x, n) < p.view[1]; n += step) if (n > 0) out.push(n); return out; });
  const scrub = (e) => { if (e.button) return; setP("sel", null); seek(timeAt(e)); if (p.perform) return; const move = (m) => seek(timeAt(m)), up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); }; addEventListener("pointermove", move); addEventListener("pointerup", up); };
  const wheel = (e) => { e.preventDefault(); if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) slide(((e.deltaX || e.deltaY) / area.clientWidth) * wide()); else zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.003)), timeAt(e)); };
  onMount(() => area.addEventListener("wheel", wheel, { passive: false }));
  const window = (e) => { if (e.button) return; const b = strip.getBoundingClientRect(), t = (m) => ((m.clientX - b.left) / b.width) * song().length, mid = () => (p.view[0] + p.view[1]) / 2, inside = t(e) > p.view[0] && t(e) < p.view[1]; let last = t(e); if (!inside) slide(last - mid()); const move = (m) => { const x = t(m); slide(x - last); last = x; }, up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); }; addEventListener("pointermove", move); addEventListener("pointerup", up); };
  const hold = (e, x) => { if (e.button) return; e.stopPropagation(); setP("sel", { kind: "phase", i: x.i }); };
  const edge = (e, x) => { if (e.button) return; e.stopPropagation(); setP("sel", { kind: "phase", i: x.i }); pull(e, (m) => setDrag({ kind: "border", i: x.i, t: borderAt(song(), phaseList(), x.i, timeAt(m)) }), (d) => moveBorder(d.i, d.t)); };
  const grab = (e, c, part) => { if (e.button || c.live) return; e.stopPropagation(); if (!selCues().some((x) => x.id === c.id) || e.shiftKey || e.metaKey) pickCue(c.id, e); pull(e, (m) => { const go = m.shiftKey ? by(m, e) : stuck(c, part, by(m, e)); setDrag({ kind: "cue", id: c.id, to: movedCue(song(), c, part, go, m.shiftKey ? 1 : 4), beats: m.shiftKey ? 1 : 4, by: go, part }); }, (d) => shiftCue(c, d.part, d.by, d.beats)); };
  const bar = (t) => placeOf(song(), t).replace(/\.1$/, ""), tip = () => { const d = drag(); if (!d) return null; if (d.kind === "border") return [d.t, `Bar ${bar(d.t)}, was ${bar(phaseList()[d.i][0])}`]; const c = { ...selCue(), ...d.to }; return d.part === "end" ? [c.to, `${barsOf(song(), c.to - c.at)}, to ${barName(c.to).toLowerCase()}`] : [c.at, barName(c.at)]; };
  const phase = () => phases()[now()], ghost = () => { const h = over("timeline"); return h?.spot?.t !== undefined && h.plan?.at !== undefined ? { ...h.plan, name: h.thing.name } : null; };
  onMount(() => onCleanup(target("timeline", { takes: KINDS, hint: "Drag it to a bar or to a phase", next: () => ({ t: p.t }), plan: (x, to) => (to.label ? planLabel(x, to.label) : planCue(x, to.t)), put: (x, to) => (to.label ? addTo(to.label, x) : addCue(x, to.t)),
    spotAt: (el, x, y) => { const label = document.elementsFromPoint(x, y).map((e) => e.closest?.("[data-to-label]")).find(Boolean)?.dataset.toLabel; return label ? { label } : { t: near(timeAt({ clientX: x })) }; } })));
  // What gives the light, when it is not this song. A press shows it again.
  const state = () => (p.perform && !p.deck ? "Waiting for VirtualDJ" : here() ? (p.deck ? "Deck 1 plays this song, +1.5 %" : "Simulated clock, no sound") : !runs() ? "Simulated clock, no sound" : `Light: ${runs().title}`), call = () => (p.perform && !p.deck ? look("device", showIo("input", "vdj")) : openSong(p.run.song));
  return (<View name="Timeline" flush class="b-timeline" reading={song().title} tools={<div class="b-transport">
      <button type="button" class="b-play" aria-pressed={(p.playing && here()) || p.perform} disabled={p.perform} title={p.perform ? "The deck plays the song" : "Space"} onClick={play}>{p.perform ? "By the deck" : p.playing && here() ? "❚❚ Pause" : "▶ Play"}</button>
      <b class="b-time" title="Time">{clockOf(p.t, true)}</b><b class="b-time b-bar" title="Bar and beat"><small>Bar</small>{placeOf(song(), p.t)}</b><span class="b-phase-now"><b>{phase().name}</b><small>{barsOf(song(), Math.ceil((phase().to - p.t) / (song().period * 4) - 0.02) * song().period * 4)} left</small></span>
      <Show when={(p.run && !here()) || p.perform} fallback={<small class="b-sim">{state()}</small>}><button type="button" class="b-deck" data-away={p.run && !here() ? "" : undefined} disabled={!!p.deck && here()} title={p.perform && !p.deck ? "Show the settings of the deck" : "Show the song that gives the light"} onClick={call}>{state()}</button></Show>
      <button type="button" class="b-live" aria-pressed={p.live} title="What you press or stop while the song plays becomes a cue" onClick={record}>{p.live ? (p.playing || p.deck ? "● Recording" : "● Waiting") : "● Record live"}</button><button type="button" class="b-perform" aria-pressed={p.perform} title="VirtualDJ plays, and the show of the song follows it" onClick={perform}>PERFORM</button>
      <span class="b-zoom"><button type="button" aria-label="Zoom out" onClick={() => zoom(1 / 1.6)}>−</button><button type="button" aria-label="Zoom in" onClick={() => zoom(1.6)}>+</button><button type="button" aria-pressed={isWhole()} onClick={whole}>Whole song</button></span></div>}>
    <div class="b-tl" data-live={p.live ? "" : undefined} data-perform={p.perform ? "" : undefined} data-away={p.run && !here() ? "" : undefined} data-drag={drag() ? "" : undefined}>
      <div class="b-tl-area" {...item(true)} data-own ref={area} data-take="timeline" onPointerDown={() => useTarget("timeline")}>
        <div class="b-tl-ruler" onPointerDown={scrub}><For each={ticks()}>{(n) => <span style={{ left: left(timeOf(song(), n)) }}><b>{n}</b><small>{clockOf(timeOf(song(), n))}</small></span>}</For></div>
        <div class="b-tl-phases"><For each={parts().filter((x) => seen(x.from, x.to))}>{(x) => <div class="b-phase" data-phase={x.label} data-to-label={x.label} data-sel={p.sel?.kind === "phase" && p.sel.i === x.i ? "" : undefined} data-on={now() === x.i ? "" : undefined} data-over={over("timeline")?.spot?.label === x.label ? (over("timeline").plan.why ? "bad" : "") : undefined} style={box(x.from, x.to)} title={`${x.name}, bar ${bar(x.from)}, ${barsOf(song(), x.to - x.from)}`} onPointerDown={(e) => hold(e, x)} onDblClick={() => seek(x.from)}><Show when={x.i && x.from >= p.view[0]}><i class="b-edge" aria-label={`Start of ${x.name}`} onPointerDown={(e) => edge(e, x)} /></Show><b>{x.name}</b></div>}</For></div>
        <div class="b-tl-wave" onPointerDown={scrub}><Wave of={() => { cues(); phases(); ROWS.forEach((l) => stacksOf(l, false)); }} /></div>
        <div class="b-tl-cues" style={{ "--lines": mine().count }} onPointerDown={scrub}>
          <Show when={!cues().length && !p.take.length && !ghost()}><p class="b-none">Drag a cue stack here to start it at a bar</p></Show>
          <For each={ids()}>{(id) => { const it = createMemo((old) => mine().list.find(([c]) => c.id === id) ?? old), c = () => it()[0]; return <div class="b-song-cue" data-live={c().live ? "" : undefined} data-stops={c().off ? "" : undefined} data-beside={beside(it()) ? "" : undefined} data-sel={selCues().some((x) => x.id === id) ? "" : undefined} style={{ ...box(c().at, c().to), "--line": it()[1], "--own": paint(lookOf(stackOf(c().stack) ?? { cues: [{ values: {} }] })) }} title={`${called(c())}, bar ${bar(c().at)}, ${barsOf(song(), c().to - c().at)}`} onPointerDown={(e) => grab(e, c(), "all")} onDblClick={() => seek(c().at)}><Show when={!c().live}><i class="b-edge" onPointerDown={(e) => grab(e, c(), "start")} /></Show><Show when={!c().off}><Small of={c().stack} moves={() => here() && c().at <= p.t && p.t < c().to && !!plays(c().stack)} /></Show><b>{called(c())}</b><Show when={!c().live}><i class="b-edge" data-end onPointerDown={(e) => grab(e, c(), "end")} /></Show></div>; }}</For>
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
  const count = (label) => { const n = phases().filter((x) => x.label === label).length; return label === WHOLE ? "under all phases" : [n ? `${n} in this song` : "not in this song", shared(label) && stacksOf(label).length && "from All songs"].filter(Boolean).join(" · "); }, on = (label) => here() && (label === WHOLE ? stacksOf(label, false).length > 0 : phases()[now()].label === label);
  const picks = (label) => p.sel?.kind === "label" && p.sel.label === label, hand = (label) => (over("phases")?.spot === label ? over("phases") : null), shared = (label) => !p.forAll && !isOwn(label);
  onMount(() => onCleanup(target("phases", { takes: KINDS, hint: "Drag it to a phase", spotAt: (el, x, y) => document.elementsFromPoint(x, y).map((e) => e.closest?.("[data-row-label]")).find(Boolean)?.dataset.rowLabel ?? null, plan: (x, label) => (label ? planLabel(x, label) : { why: "Select a phase first" }), put: (x, label) => addTo(label, x), selected: () => (p.sel?.kind === "label" ? p.sel.label : null) })));
  return (<View name="Phases" flush tools={<Choice bare label="For which songs" options={["This song", "All songs"]} picked={p.forAll ? "All songs" : "This song"} onPick={(x) => setP("forAll", x === "All songs")} />}>
    <div class="b-phases-box"><Show when={bare()}><div class="b-phases-fill"><b>Fill the phases</b><button type="button" class="b-small" onClick={() => fillPhases(false)}>This song</button><button type="button" class="b-small" onClick={() => fillPhases(true)}>All songs</button><small>With cue stacks from the page. Or drag one to a phase.</small></div></Show>
    <div class="b-rows-phases" data-take="phases" data-low={stacksOf(WHOLE).length ? undefined : ""} onPointerDown={() => useTarget("phases")}><For each={ROWS}>{(label) => <div class="b-phase-row" {...item(picks(label), () => setP("sel", { kind: "label", label }))} data-phase={label} data-row-label={label} data-sel={picks(label) ? "" : undefined} data-same={selPhase()?.label === label ? "" : undefined} data-on={on(label) ? "" : undefined} data-off={!p.forAll && label !== WHOLE && !phases().some((x) => x.label === label) ? "" : undefined} data-over={hand(label) ? (hand(label).plan.why ? "bad" : "") : undefined} onClick={() => setP("sel", picks(label) ? null : { kind: "label", label })}>
      <i class="b-tone" data-phase={label} /><header><b>{label}</b><small>{count(label)}</small><Show when={!p.forAll && isOwn(label)}><button type="button" class="b-small" title="Use the cue stacks of all songs again" onClick={(e) => { e.stopPropagation(); asAll(label); }}>Reset</button></Show></header>
      <div class="b-pieces" style={{ "--n": Math.max(3, Math.min(4, stacksOf(label).length)) }}><For each={stacksOf(label)}>{(id) => <span class="b-piece" data-shared={shared(label) ? "" : undefined} title={shared(label) ? `${stackOf(id).name}, in all songs` : stackOf(id).name} onPointerDown={(e) => !e.button && e.target.tagName !== "BUTTON" && dragThing(e, () => thingOf(id))}><Small of={id} moves={() => on(label) && !!plays(id)} low={0.3} /><b>{stackOf(id).name}</b><button type="button" aria-label={`Remove ${stackOf(id).name} from ${label}`} onClick={(e) => { e.stopPropagation(); takeOut(label, id); }}>×</button></span>}</For>
        <Show when={hand(label) && !hand(label).plan.why}><span class="b-piece" data-ghost><b>{hand(label).thing.name}</b></span></Show><Show when={!stacksOf(label).length && !hand(label) && !bare()}><Show when={label !== WHOLE}><small class="b-none">No cue stack</small></Show></Show></div></div>}</For>
      </div></div></View>);
}

// ---- the cues as a table, as in Cue stack: the same picture, and the same way to select several
const number = (t) => (/^\d+(\.\d+)?$/.test(t) ? "" : "Type a number"), more = (t) => number(t) || (Number(t) ? "" : "More than 0"), inBars = (c) => Math.round(((c.to - c.at) / (song().period * 4)) * 4) / 4;
const setLength = (c, t) => editCue(c.id, (y) => ({ to: Math.min(song().length, y.at + Number(t) * song().period * 4) }), "Change the length of");
export function SongCues() {
  const lit = (c) => here() && c.at <= p.t && p.t < c.to; let table;
  createEffect(() => { const id = selCue()?.id; if (id !== undefined) queueMicrotask(() => bring(table, table?.querySelector("[data-sel]"))); });
  const placeFault = (c) => (t) => { const at = readPlace(song(), t); return at === null ? `A bar up to ${Math.floor(barOf(song(), song().length))}, or a time as 1:16` : ""; }, bar = (t) => placeOf(song(), t).replace(/\.1$/, "");
  return (<View name="Cues of the song" flush reading={cues().length || ""}><Show when={cues().length} fallback={<div class="b-inset"><First name="Add a cue" text={stackNow() ? `${stackNow().name} at bar ${bar(p.t)}` : "Drag a cue stack onto the timeline"} run={() => (stackNow() ? addCue(thingOf(stackNow().id)) : set("say", "Select a button of the page first"))} /><p class="b-none">Or press Record live, then Play, and press the buttons of the page.</p></div>}>
    <div class="b-scroll" ref={table}><table class="b-table b-cues b-song-cues"><colgroup><col /><col /><col /><col /></colgroup><thead><tr><th>Bar</th><th>Name</th><th>Fade in, s</th><th>Length, bars</th></tr></thead><tbody><For each={cues()}>{(c) => <tr {...item(selCue()?.id === c.id, (e) => pickCue(c.id, e), () => seek(c.at))} data-sel={selCues().some((x) => x.id === c.id) ? "" : undefined} data-on={lit(c) ? "" : undefined} style={{ "--way": lit(c) ? percent((p.t - c.at) / (c.to - c.at)) : "0%" }} onPointerDown={(e) => e.target.tagName !== "INPUT" && !(selCues().some((x) => x.id === c.id) && e.target.closest("[data-tab]")) && pickCue(c.id, e)}>
      <td class="n" data-tab><Edit press tab value={bar(c.at)} label={`Bar of the cue ${stackOf(c.stack).name}`} refuse={placeFault(c)} onText={(t) => { const at = Math.min(readPlace(song(), t), song().length - (c.to - c.at)); shiftCue(c, "all", at - c.at, 1); }} /></td>
      <td title={stackOf(c.stack).name} onDblClick={() => seek(c.at)}><Small of={c.stack} moves={() => lit(c) && !!plays(c.stack)} />{stackOf(c.stack).name}{c.off ? " off" : ""}</td>
      <td class="n" data-tab><Edit press tab value={c.fade} label={`Fade in of the cue ${stackOf(c.stack).name}`} refuse={number} onText={(t) => editCue(c.id, () => ({ fade: Number(t) }), "Fade in of")} /></td>
      <td class="n" data-tab><Edit press tab value={inBars(c)} label={`Length of the cue ${stackOf(c.stack).name} in bars`} refuse={more} onText={(t) => setLength(c, t)} /></td></tr>}</For></tbody></table></div></Show></View>);
}

// In a layout with a timeline, the line of actions starts with those of the song.
createRoot(() => createEffect(on(() => s.layout, () => onScreen("timeline") && use("timeline"))));
/** The length of the selected cues, else the name of the selected phase, in the line of actions. */
const LabelField = () => <Show when={selCue()} fallback={<PhaseField />}>{(c) => <label class="b-type-value"><span>Bars</span><Field value={inBars(c())} label="Length of the selected cue in bars" refuse={more} onText={(t) => setLength(c(), t)} /></label>}</Show>;
const PhaseField = () => <label class="b-type-value b-label-field"><span>Phase</span><select aria-label="Name of the phase" disabled={!selPhase()} onChange={(e) => labelPhase(e.currentTarget.value)}><Show when={!selPhase()}><option>none</option></Show><For each={LABELS}>{(l) => <option value={l} selected={selPhase()?.label === l}>{l}</option>}</For></select></label>;
const oneBar = (n) => () => { const c = selCue(), x = selPhase(), bar = song().period * 4; if (c) nudge(n); else if (x) moveBorder(x.i, x.from + n * bar); else seek(timeOf(song(), n > 0 ? Math.floor(barOf(song(), p.t) + 0.02) + 1 : Math.ceil(barOf(song(), p.t) - 0.02) - 1)); };
const moves = () => (selCue() ? "Cue" : selPhase() ? selPhase().name : "Playhead");
const oneBeat = (n) => () => { if (selCue()) nudge(n, true); else if (!selPhase()) seek(p.t + n * song().period); };
export const songActions = {
  // The keys of the controls that are always in view, beside those of the actions.
  keys: { R: record, F: whole, "+": () => zoom(1.6), "⇧+": () => zoom(1.6), "=": () => zoom(1.6), "-": () => zoom(1 / 1.6), "⇧ArrowLeft": oneBeat(-1), "⇧ArrowRight": oneBeat(1) },
  what: () => (selCue() ? (selCues().length > 1 ? `${selCues().length} cues` : stackOf(selCue().stack).name) : selPhase()?.name ?? selLabel() ?? song().title),
  list: () => { const x = stackNow(), label = p.sel?.kind === "label" && p.sel.label; return [
    { name: p.playing && here() ? "Pause" : "Play", key: " ", keyName: "Space", main: true, off: p.perform ? "VirtualDJ plays the song" : undefined, run: play },
    { name: "To the start", key: "Home", wide: 1.05, off: p.perform ? "VirtualDJ moves the playhead" : undefined, run: () => seek(0) },
    { name: "Play before", key: "P", sub: "by 1 bar", wide: 1.15, off: p.perform ? "VirtualDJ moves the playhead" : undefined, run: before },
    { name: "1 bar earlier", key: "ArrowLeft", keyName: "←", sub: `${moves()} · ⇧ beat`, wide: 1.45, off: selPhase()?.i === 0 ? "The first phase starts with the song" : undefined, run: oneBar(-1) }, { name: "1 bar later", key: "ArrowRight", keyName: "→", sub: `${moves()} · ⇧ beat`, wide: 1.45, off: selPhase()?.i === 0 ? "The first phase starts with the song" : undefined, run: oneBar(1) },
    label ? { name: x ? `Add to ${label}` : "Add", key: "Enter", keyName: "⏎", sub: x?.name, wide: 1.5, off: x ? undefined : "Select a button of the page first", run: () => addTo(label, thingOf(x.id)) } : { name: "Add as cue", key: "A", sub: x?.name, wide: 1.5, off: x ? undefined : "Select a button of the page first", run: () => addCue(thingOf(x.id)) },
    { name: selCue() && nextFor(selCue()) ? `Copy to ${phases().find((x) => x.from <= nextFor(selCue()).at + 0.02 && nextFor(selCue()).at < x.to - 0.02)?.name ?? "next"}` : "Copy to next", key: "D", wide: 1.6, off: selCue() ? (nextFor(selCue()) ? undefined : "No later phase has this name") : "Select a cue", run: copyOn },
    { view: LabelField, name: "Phase", wide: 1.5 }, { name: "Split phase", key: "S", run: splitPhase },
    { name: "Remove", sub: selPhase() ? "phase" : selCue() ? "cue" : "", wide: 1, key: "Backspace", keyName: "⌫", last: true, colour: "danger", off: selCue() ? undefined : !selPhase() ? "Select a cue or a phase" : phases().length < 2 ? "A song has at least 1 phase" : undefined, run: () => (selCue() ? dropCue() : removePhase()) }]; },
};
