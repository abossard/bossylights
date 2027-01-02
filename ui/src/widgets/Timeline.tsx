import { createEffect, createMemo, createResource, createSignal, For, Index, on, onCleanup, onMount, Show, untrack } from "solid-js";
import { emptyCanvas } from "../canvas";
import type { Waveform } from "../engine-api";
import { createDrag } from "../fabric/drag";
import { createSongDesk, NO_PHASES, type Part, type Snaps, type Time } from "../fabric/song";
import { useFabric } from "../fabric/store";
import type { LightOfPart, Piece, SongPhase } from "../fabric/today-song";
import { View } from "../fabric/View";
import { counted } from "../counted";
import { createAutoDj } from "../fabric/today-auto-dj";
import { along, Button, calm, Facts, Opens } from "../kit/index";
import { levelsOf, percentText, type Fader, type PointPlace } from "../take";
import { exactTime, songLength, startBeat, timeAt as msOfBar } from "../song-time";
import { barsOf, linesOf, sizeOf, ticksOf, timeAt, xOf, type Scale } from "../time-scale";
import { columnsOf, levelsAt, stemColour, STEMS } from "../Waveform";
import { PhaseTones } from "./PhaseTones";
import { StackPicture } from "./StackPicture";
import "./song.css";

/** The width of a line of the waveform with the gap after it, in px. */
const LINE = 3;
/** The height of the strip with the colours of the light under the waveform, with the space over it, in px. A low waveform has a lower one. */
const STRIP = 9;
/** The least room of a line of a bar, in px. */
const BAR_ROOM = 40;
/** The heights of a row of cues in px. With more rows, each one is lower. */
const ROW = { least: 11, most: 26, picture: 20 };
/** The heights of the waveform over the rows, in px. It has at least `least`, and a row is higher than its least height only when the waveform has `good`.
 *  In a low widget 1 row stays complete and the waveform is lower than `least`: he must be able to take a cue. */
const WAVE = { least: 36, good: 96 };
/** Points of a fader that are closer than this, in px, share 1 handle, and a drag moves all of them. */
const HANDLE = 8;
/** A drag over this height, in px, moves a point from 0 to 100 %, because a row is too low for it. */
const FULL_DRAG = 100;
/** A colour of the light for the waveform. A low light has a darker colour, and it can still be seen. */
function inkOf(colour: readonly [number, number, number]) {
  const high = Math.max(1, ...colour);
  const share = (0.5 + (0.5 * high) / 255) * (255 / high);
  return `rgb(${colour.map((part) => Math.round(part * share)).join(" ")})`;
}

/** The waveform in the colours of the stems, and the bars behind it. Under it, a strip has the colours of the light: the colour of most fixtures, and a thin line for a light of fewer fixtures. */
function Wave(props: { wave: Waveform | undefined; light: LightOfPart | undefined; bars: { first: number; every: number } | undefined; scale: Scale }) {
  let canvas: HTMLCanvasElement | undefined;
  const [high, setHigh] = createSignal(0);
  onMount(() => {
    const resized = new ResizeObserver(() => setHigh(canvas!.clientHeight));
    resized.observe(canvas!);
    onCleanup(() => resized.disconnect());
  });
  createEffect(() => {
    const { wave, light, bars, scale } = props;
    const [wide, tall, sharp] = [scale.width, high(), Math.min(2, devicePixelRatio)];
    if (wide === 0 || tall === 0) return;
    const context = emptyCanvas(canvas!, Math.round(wide * sharp), Math.round(tall * sharp));
    const style = getComputedStyle(canvas!);
    context.setTransform(sharp, 0, 0, sharp, 0, 0);
    context.fillStyle = style.getPropertyValue("--well-line");
    if (bars) for (const { ms } of barsOf(scale, bars, BAR_ROOM)) context.fillRect(Math.round(xOf(scale, ms)), 0, 1, tall);
    const strip = Math.min(STRIP, Math.ceil(tall / 4));
    const above = tall - strip;
    if (wave) context.fillRect(0, above, wide, 1);
    const none = style.getPropertyValue("--wave");
    const stems = STEMS.map((stem) => style.getPropertyValue(stemColour(stem)));
    const lit = (at: number) => { const ms = timeAt(scale, at * LINE); return light && light.at[Math.floor(((ms - light.from) / (light.to - light.from)) * light.at.length)]; };
    const count = Math.ceil(wide / LINE);
    if (wave) columnsOf(wave, scale, count).forEach((column, at) => {
      const half = Math.max(1, ((column?.peak ?? 0) / 255) * (above - 2)) / 2;
      const middle = Math.round(above / 2);
      const all = column?.levels?.reduce((sum, level) => sum + level, 0);
      if (!all) {
        context.fillStyle = none;
        context.fillRect(at * LINE, middle - half, 2, 2 * half);
      } else {
        // Each stem has its part of the line, the same above and below the middle.
        let [sum, from] = [0, 0];
        column!.levels!.forEach((level, stem) => {
          sum += level;
          const to = Math.round((sum / all) * half * sharp) / sharp;
          context.fillStyle = stems[stem]!;
          context.fillRect(at * LINE, middle - to, 2, to - from);
          context.fillRect(at * LINE, middle + from, 2, to - from);
          from = to;
        });
      }
      const most = lit(at)?.most;
      if (!most) return;
      context.fillStyle = inkOf(most);
      context.fillRect(at * LINE, above + (strip === STRIP ? 2 : 1), LINE, Math.floor(strip / 2));
    });
    for (let at = 0; at < count; at++) {
      const few = lit(at)?.few;
      if (!few) continue;
      context.fillStyle = inkOf(few);
      const thin = Math.max(1, Math.floor(strip / 4));
      context.fillRect(at * LINE, tall - thin, LINE, thin);
    }
  });
  return <canvas ref={(element) => { canvas = element; }} role="img" aria-label="Waveform" />;
}

/** The levels of the faders in a block that shows the time from `from` to `to` in `width` px. The points are there while the block is selected. */
function FaderLine(props: { faders: readonly Fader[]; end: number; from: number; to: number; width: number; hasPoints: boolean; picked: PointPlace | undefined; onHold: (event: PointerEvent, place: PointPlace) => void }) {
  const x = (ms: number) => ((ms - props.from) / Math.max(1, props.to - props.from)) * 100;
  const y = (level: number) => 100 - (level * 100) / 255;
  const isPicked = ({ action, first, last }: PointPlace) => props.picked?.action === action && first <= props.picked.first && props.picked.first <= last;
  /** The handles, each with the song time and the level of its first point. */
  const handles = createMemo(() => props.faders.filter(({ isFader }) => isFader).flatMap(({ action, at, points }) => {
    const all: (PointPlace & { ms: number; level: number })[] = [];
    points.forEach(([ms, level], place) => {
      const last = all.at(-1);
      if (last && ((x(at + ms) - x(last.ms)) * props.width) / 100 < HANDLE) last.last = place;
      else all.push({ action, first: place, last: place, ms: at + ms, level });
    });
    return all.filter((each) => each.ms >= props.from && each.ms <= props.to);
  }));
  return (
    <span class="w-levels">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points={levelsOf(props.faders, props.end).map(([ms, level]) => `${x(ms)},${y(level)}`).join(" ")} /></svg>
      <Show when={props.hasPoints}>
        <Index each={handles()}>{(each) => <i class="w-point" role="button" aria-label={`Point, ${percentText(each().level)}`} aria-pressed={isPicked(each())} style={{ left: `${x(each().ms)}%`, top: `${y(each().level)}%` }} onPointerDown={(event) => props.onHold(event, each())} onDblClick={(event) => event.stopPropagation()} />}</Index>
      </Show>
    </span>
  );
}

/** The open song on its time: the ruler, the phases, the waveform, and the cues with what he recorded. */
export function Timeline() {
  const fabric = useFabric();
  const song = fabric.part(createSongDesk);
  let area: HTMLDivElement | undefined;
  let strip: HTMLDivElement | undefined;
  let sound: HTMLDivElement | undefined;
  const [width, setWidth] = createSignal(0);
  /** The height for the rows of cues, in px. */
  const [room, setRoom] = createSignal(0);
  const drag = createDrag((handle) => handle);
  /** What the hand moves, and where it is now. */
  const [border, setBorder] = createSignal<{ from: number; to: number }>();
  const [moving, setMoving] = createSignal<{ id: string; ids: readonly string[]; part: Part; way: number }>();

  const scale = createMemo<Scale>(() => ({ ...song.span(), width: width() }));
  const left = (ms: number) => `${((ms - song.span().from) / sizeOf(song.span())) * 100}%`;
  /** The part of a block that shows, so its name is always in view. */
  const box = ({ start, end }: Time) => {
    const { from, to } = song.span();
    const first = Math.max(from, start);
    return { left: left(first), width: `${(Math.max(0, Math.min(to, end) - first) / sizeOf(song.span())) * 100}%` };
  };
  const shows = ({ start, end }: Time) => end >= song.span().from && start < song.span().to;
  const atX = (x: number) => timeAt(scale(), x - area!.getBoundingClientRect().left);

  onMount(() => {
    const resized = new ResizeObserver(() => { setWidth(area!.clientWidth); setRoom(Math.max(ROW.least + 1, area!.clientHeight - sound!.offsetTop - WAVE.least - 1)); });
    resized.observe(area!);
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const across = event.shiftKey ? event.deltaX || event.deltaY : event.deltaX;
      if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) song.slide((across / width()) * sizeOf(song.span()));
      else song.zoom(Math.exp(event.deltaY * (event.ctrlKey ? 0.012 : 0.003)), atX(event.clientX));
    };
    // The app window is WebKit: it gives a pinch as a gesture and not as a wheel.
    let pinched = 1;
    const begin = (event: Event) => { event.preventDefault(); pinched = 1; };
    const pinch = (event: Event) => {
      event.preventDefault();
      const { scale: now, clientX } = event as MouseEvent & { scale: number };
      song.zoom(pinched / now, atX(clientX));
      pinched = now;
    };
    area!.addEventListener("wheel", wheel, { passive: false });
    area!.addEventListener("gesturestart", begin);
    area!.addEventListener("gesturechange", pinch);
    song.setTimeAt(atX);
    onCleanup(() => { resized.disconnect(); song.setTimeAt(undefined); });
  });

  const ticks = createMemo(() => ticksOf(scale(), song.bars()));
  const phases = createMemo(() => {
    const now = border();
    if (!now) return song.phases();
    const at = song.starts().first + now.to * song.starts().every;
    return song.phases().map((phase): SongPhase => (phase.bar === now.from ? { ...phase, start: at } : phase.endBar === now.from ? { ...phase, end: at } : phase));
  });
  const pieces = createMemo(() => { const now = moving(); return song.pieces().map((piece) => (now?.ids.includes(piece.id) ? { ...piece, start: piece.start + (now.part === "end" ? 0 : now.way), end: piece.end + (now.part === "start" ? 0 : now.way) } : piece)); });
  /** The row of each piece. A row with nothing in the part that shows has no place. */
  const lines = createMemo(() => {
    const sorted = [...pieces()].sort((a, b) => a.start - b.start);
    const at = linesOf(sorted);
    const used = [...new Set(at.filter((_, place) => shows(sorted[place]!)))].sort((a, b) => a - b);
    return { count: Math.max(1, used.length), of: new Map(sorted.map(({ id }, place) => [id, used.indexOf(at[place]!)])) };
  });
  const tall = () => Math.max(ROW.least, Math.min(ROW.most, Math.floor((room() - (WAVE.good - WAVE.least)) / lines().count) - 1));
  // A block stays the same element while it moves.
  const ids = createMemo(() => pieces().filter(shows).map(({ id }) => id), [], { equals: (was, now) => was.join() === now.join() });
  const pieceOf = (id: string) => pieces().find((piece) => piece.id === id);

  const [wave] = createResource(song.waveOf, song.waveform);
  // The light of the part that shows. 1 request is on its way at a time, and the next one asks for the newest part.
  const [light, setLight] = createSignal<LightOfPart>();
  const part = createMemo(() => { const { from, to } = song.span(); const open = song.open(); return open && width() > 0 && to > from ? { hash: open.hash, from: Math.floor(from), to: Math.ceil(to), count: Math.ceil(width() / LINE), of: song.lightComesFrom() } : undefined; });
  let isAsking = false;
  createEffect(on(part, async (now) => {
    if (isAsking) return;
    isAsking = true;
    for (let asked: typeof now; now && asked !== now; now = untrack(part)) {
      asked = now;
      setLight(await song.lightOf(now.hash, now.from, now.to, now.count));
    }
    isAsking = false;
  }));

  /** The time under the pointer on the waveform. */
  const [over, setOver] = createSignal<number>();
  /** The bar under the pointer and the level of each of its stems. */
  const stemsUnder = () => {
    const [now, ms] = [song.waveOf() && wave.latest, over()];
    const levels = now && ms !== undefined ? levelsAt(now, ms) : undefined;
    if (!levels?.some(Boolean)) return undefined;
    return [song.bars() ? `Bar ${song.barText(ms!).split(".")[0]}` : song.barText(ms!), ...STEMS.map((stem, at) => `${stem} ${percentText(levels[at]!)}`)].join("\n");
  };

  /** A press moves the Playhead, and a drag takes it along. */
  const scrub = (event: PointerEvent) => {
    if (event.button !== 0) return;
    song.setSelected(undefined);
    void song.jump(atX(event.clientX));
    drag.start(event, { onMove: ({ clientX }) => void song.jump(atX(clientX)), onDrop: () => {}, onCancel: () => {} });
  };
  const holdPhase = (event: PointerEvent, at: number) => { if (event.button !== 0) return; event.stopPropagation(); song.setSelected({ phase: at }); };
  const holdBorder = (event: PointerEvent, at: number, { bar }: SongPhase) => {
    holdPhase(event, at);
    drag.start(event, {
      within: area,
      onMove: ({ clientX }) => setBorder({ from: bar, to: song.borderAt(bar, atX(clientX)) }),
      onDrop: () => { const now = border(); void song.movePhase(bar, now?.to ?? bar).finally(() => setBorder(undefined)); },
      onCancel: () => setBorder(undefined),
    });
  };
  const holdPiece = (event: PointerEvent, piece: Piece, part: Part) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    if (event.shiftKey || event.metaKey || song.pickedPoint() || !song.picked().some(({ id }) => id === piece.id)) song.pick(piece.id, event);
    if (piece.live) return;
    const from = event.clientX;
    let [by, snaps]: [number, Snaps] = [0, "bar"];
    /** The first one of the selected pieces goes to a bar, and the others keep their distance. An end goes alone. */
    const first = part === "all" ? song.picked()[0] ?? piece : piece;
    const ids = part === "all" ? song.picked().map(({ id }) => id) : [piece.id];
    drag.start(event, {
      within: area,
      onMove: ({ clientX, shiftKey }) => {
        [by, snaps] = [((clientX - from) / width()) * sizeOf(song.span()), shiftKey ? "beat" : "bar"];
        setMoving({ id: first.id, ids, part, way: song.wayOf(first, part, by, snaps) });
      },
      onDrop: () => { void song.shift(part, by, snaps, first).finally(() => setMoving(undefined)); },
      onCancel: () => setMoving(undefined),
    });
  };
  const holdPoint = (event: PointerEvent, piece: Piece, point: PointPlace) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    song.setSelected({ pieces: [piece.id], point });
    const { clientX: x, clientY: y } = event;
    drag.start(event, {
      onMove: (now) => { song.pullPoint(((now.clientX - x) / width()) * sizeOf(song.span()), ((y - now.clientY) * 255) / FULL_DRAG); },
      onDrop: () => void song.dropPoint(),
      onCancel: song.letPoint,
    });
  };
  /** A double press on the line of a fader adds a point, and on another block it moves the Playhead. */
  const pressTwice = async (event: MouseEvent, piece: Piece) => { if (!(await song.addPoint(piece, atX(event.clientX)))) await song.jump(piece.start); };
  /** The frame on the full song is the part that shows. */
  const holdWhole = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const { left: start, width: wide } = strip!.getBoundingClientRect();
    const at = (x: number) => ((x - start) / wide) * song.length();
    let last = at(event.clientX);
    const { from, to } = song.span();
    if (last < from || last > to) song.slide(last - (from + to) / 2);
    drag.start(event, { onMove: ({ clientX }) => { const now = at(clientX); song.slide(now - last); last = now; }, onDrop: () => {}, onCancel: () => {} });
  };

  /** Where the hand is with a border, a cue or a new cue stack, in words. */
  const tip = () => {
    const now = border();
    if (now) return { at: song.starts().first + now.to * song.starts().every, says: song.bars() ? `Bar ${now.to + 1}, was ${now.from + 1}` : `${song.barText(now.to)}, was ${song.barText(now.from)}` };
    const point = song.isPulling() ? song.pickedPoint() : undefined;
    if (point) return { at: point.at, says: `${percentText(point.level)}, ${song.placeText(point.at)}` };
    const held = moving();
    const to = held && pieceOf(held.id);
    const added = ghost();
    if (added) return { at: added.time.start, says: `${song.placeText(added.time.start)}, ${song.lengthText(added.time.end - added.time.start)}` };
    if (!to) return undefined;
    return held.part === "end" ? { at: to.end, says: `${song.lengthText(to.end - to.start)}, to ${song.placeText(to.end)}` } : { at: to.start, says: song.placeText(to.start) };
  };
  /** The new cue of the cue stack that he drags. */
  const ghost = () => { const now = song.held(); return now?.at === undefined ? undefined : { name: now.name, time: song.timeFor(now.at, now.stack) }; };

  const phaseName = calm(createMemo(() => song.phaseNow()?.name));
  const phaseLeft = calm(createMemo(() => { const now = song.phaseNow(); return now ? `${song.lengthText(Math.ceil((now.end - song.playhead()) / (song.bars()?.every ?? 1000) - 0.02) * (song.bars()?.every ?? 1000))} left` : ""; }));
  const time = calm(createMemo(() => exactTime(song.playhead()).slice(0, -1)));
  const beat = calm(createMemo(() => { const now = song.grid(); return now && startBeat(now, Math.max(now.bar_1_ms, song.playhead())); }));
  /** The deck of the open song and its pitch. */
  const deckNow = () => {
    const deck = song.follows();
    if (!deck) return "";
    const pitch = (deck.pitch - 1_000_000) / 10_000;
    return deck.linked ? `Deck ${deck.deck}, ${pitch < 0 ? "−" : "+"}${Math.abs(pitch).toFixed(1)} %` : "No link to VirtualDJ";
  };
  const State = () => {
    /** The view goes with the master song. */
    const follows = () => (song.isFollowing() ? "Follows the master" : undefined);
    const beside = () => { const { song: of } = song.says(); return of && of.hash !== song.open()?.hash ? of : undefined; };
    return (
      <Show when={beside()} fallback={<small class="w-deck" role="status" title={[follows(), song.says().text, deckNow()].filter(Boolean).join("\n")}>{follows()}<Show when={follows()} fallback={song.says().text}><span>{song.says().text}</span></Show></small>}>
        {(of) => <span class="w-away"><small>{song.says().beside}</small><Button ellipsis label={of().title} says={song.says().text} title={song.says().text} onPress={() => song.openSong(of().place)} /></span>}
      </Show>
    );
  };
  /** The names of the stems, each with its colour. They show only when the line has room for all of them: the tooltip of the waveform has them too. */
  const Stems = () => (
    <span class="w-stems">
      <Show when={song.waveOf() && wave.latest?.bars.some(({ levels }) => levels.some(Boolean))}>
        <ul aria-label="Stems">
          <For each={STEMS}>{(stem) => <li style={{ "--stem": `var(${stemColour(stem)})` }}>{stem}</li>}</For>
        </ul>
      </Show>
    </span>
  );
  const Live = () => <span class="w-live" data-waits={song.isRecording() && song.notStored() ? "" : undefined}><Button kind="toggle" colour="danger" label={song.isRecording() ? (song.notStored() ? "● Waiting" : "● Recording") : "● Record live"} says="Record live" state={song.isRecording() ? "on" : "off"} onPress={() => { const why = song.off.record(); if (why) fabric.say(why); else song.toggleRecord(); }} /></span>;
  const Perform = () => <span class="w-perform"><Button kind="toggle" colour="autopilot" label="PERFORM" title="Shows follow: VirtualDJ decks" state={song.perform() ? "on" : "off"} onPress={song.togglePerform} /></span>;
  /** While Auto-DJ is on: its rules play in the open song, or its own cues at the Playhead, and the number of bars in which nothing plays. A press on this opens the first one. */
  const AutoRules = () => {
    const auto = fabric.part(createAutoDj);
    const plan = () => (auto.on() ? auto.shown() : undefined);
    const bars = () => plan()?.empty.reduce((sum, { start, end }) => sum + end - start, 0) ?? 0;
    const words = () => [auto.ownCues() ?? "Rules play", bars() > 0 && counted(bars(), "empty bar")].filter(Boolean).join(", ");
    const open = () => { const now = plan()!; const { start } = now.empty[0]!; song.reveal(msOfBar(now, start)); void auto.look(now, start); };
    return (
      <Show when={plan()}>
        <span class="w-rules"><small>Auto-DJ</small>
          <Show when={bars() > 0} fallback={<b>{words()}</b>}><Button ellipsis label={words()} says={words()} onPress={open} /></Show>
        </span>
      </Show>
    );
  };
  const Transport = () => (
    <div class="w-transport" data-perform={song.perform() ? "" : undefined}>
      <span class="w-play"><Button kind="toggle" label={!song.runs() ? "▶ Play" : song.deckLeads() ? "VirtualDJ" : "❚❚ Pause"} says={song.runs() && !song.deckLeads() ? "Pause" : "Play"} state={song.runs() ? "on" : "off"} onPress={() => { const why = song.off.play(); if (why) fabric.say(why); else void song.play(); }} /></span>
      <b class="w-time" role="timer" aria-label="Time">{time()}</b>
      <Show when={song.grids().length > 0 || !song.reads()}>
        <span class="w-bar-now">
          <Show when={beat()}><b class="w-time w-bar" role="timer" aria-label="Bar and beat"><small>Bar</small>{beat()}</b></Show>
          <Opens name="Beat grid" label={song.gridFrom()}><Facts of={song.gridFacts()} used={0} /><Facts of={song.phaseFacts()} /></Opens>
        </span>
      </Show>
      <span class="w-phase-now"><b>{phaseName()}</b><small>{phaseLeft()}</small></span>
      <Stems />
      <State />
      <AutoRules />
      <Live />
      <Perform />
      <span class="w-zoom">
        <Button label="Zoom out" glyph="−" onPress={() => song.zoom(1.6)} />
        <Button label="Zoom in" glyph="+" onPress={() => song.zoom(1 / 1.6)} />
        <Button kind="toggle" label="Full song" state={song.isWhole() ? "on" : "off"} onPress={song.toggleWhole} />
      </span>
    </div>
  );
  return (
    <View name="Timeline" reading={song.open()?.title ?? ""} tools={<Show when={song.open()} fallback={<div class="w-transport" data-perform={song.perform() ? "" : undefined}><Stems /><State /><Live /><Perform /></div>}><Transport /></Show>}>
      <div class="w-timeline" data-live={song.isRecording() && !song.other() ? "" : undefined} data-perform={song.perform() ? "" : undefined} data-away={song.other() ? "" : undefined} data-drag={border() || moving() || song.isPulling() ? "" : undefined}>
        <div class="w-tl-area" ref={(element) => { area = element; }} role="group" aria-label="Song" tabindex={-1} data-own="" data-drop-time="">
          <div class="w-tl-ruler" onPointerDown={scrub}><For each={ticks()}>{({ ms, bar }) => <span style={{ left: left(ms) }}><Show when={bar !== undefined}><b>{bar}</b></Show><small>{songLength(ms)}</small></span>}</For></div>
          <div class="w-tl-phases">
            <Show when={phases().length === 0 && song.open()}>
              <Show when={song.hasNoAnalysis()} fallback={<p>{song.off.phases() ?? NO_PHASES}</p>}>
                <p class="w-tl-none">Analysis: none<Button local label="Settings…" onPress={() => fabric.settings.setOpen(true)} /></p>
              </Show>
            </Show>
            <For each={phases().map((phase, at) => ({ phase, at })).filter(({ phase }) => shows(phase))}>
              {({ phase, at }) => (
                <div class="w-phase" role="button" aria-label={phase.name} aria-pressed={song.pickedPhase()?.bar === (border()?.to === phase.bar ? border()!.from : phase.bar)} data-phase={phase.label} data-drop-row={phase.label} data-over={song.held()?.row === phase.label ? "" : undefined} data-on={song.phaseNow()?.name === phase.name ? "" : undefined} title={`${phase.name}, ${song.placeText(phase.start)}, ${song.lengthText(phase.end - phase.start)}`} style={box(phase)} onPointerDown={(event) => holdPhase(event, at)} onDblClick={() => void song.jump(phase.start)}>
                  <Show when={at > 0 && phase.start >= song.span().from}><i class="w-edge" title={`Start of ${phase.name}`} onPointerDown={(event) => holdBorder(event, at, phase)} /></Show>
                  <b>{phase.name}</b>
                </div>
              )}
            </For>
          </div>
          <div class="w-tl-wave" ref={(element) => { sound = element; }} title={stemsUnder()} onPointerMove={(event) => setOver(atX(event.clientX))} onPointerDown={scrub}><Wave wave={song.waveOf() && wave.latest} light={light()?.hash === song.open()?.hash ? light() : undefined} bars={song.bars()} scale={scale()} /></div>
          <div class="w-tl-cues" data-low={tall() < ROW.picture ? "" : undefined} style={{ "--lines": lines().count, "--tall": `${tall()}px`, "max-height": `${room()}px` }} onPointerDown={scrub}>
            <Show when={pieces().length === 0 && !ghost()}><p>{song.open() ? "Right-click a button, then Add as cue" : "Select a song"}</p></Show>
            <For each={ids()}>
              {(id) => {
                const piece = createMemo<Piece>((was) => pieceOf(id) ?? was, untrack(() => pieceOf(id)!));
                const name = () => `${piece().name}, ${song.placeText(piece().start)}, ${song.lengthText(piece().end - piece().start)}`;
                const faders = createMemo(() => song.fadersIn(piece()));
                /** The time of the block that shows, and its width in px. */
                const seen = () => { const [from, to] = [Math.max(song.span().from, piece().start), Math.min(song.span().to, piece().end)]; return { from, to, width: xOf(scale(), to) - xOf(scale(), from) }; };
                /** A move of a master has no end of its own: its last point is its end. */
                const isMaster = () => piece().stack === undefined && faders().some(({ isFader }) => isFader);
                const hasPoints = () => song.picked().length === 1 && song.picked()[0]!.id === id && faders().some(({ isFader }) => isFader);
                const hasEdges = () => !piece().live && !isMaster();
                return (
                  <div class="w-cue" role="button" aria-label={name()} aria-pressed={song.picked().some((each) => each.id === id)} data-live={piece().live ? "" : undefined} data-take={piece().cue === undefined ? "" : undefined} data-points={hasPoints() ? "" : undefined} title={name()} style={{ ...box(piece()), "--line": lines().of.get(id), "--own": song.colourOf(piece().stack) }} onPointerDown={(event) => holdPiece(event, piece(), "all")} onDblClick={(event) => void pressTwice(event, piece())}>
                    <Show when={hasEdges()}><i class="w-edge" onPointerDown={(event) => holdPiece(event, piece(), "start")} /></Show>
                    <Show when={piece().stack}>{(stack) => <StackPicture stack={stack()} />}</Show>
                    <b>{piece().name}</b>
                    <Show when={faders().length > 0}><FaderLine faders={faders()} end={piece().end} {...seen()} hasPoints={hasPoints()} picked={song.pickedPoint()} onHold={(event, point) => holdPoint(event, piece(), point)} /></Show>
                    <Show when={hasEdges()}><i class="w-edge" data-end="" onPointerDown={(event) => holdPiece(event, piece(), "end")} /></Show>
                  </div>
                );
              }}
            </For>
            <Show when={ghost()}>{(now) => <div class="w-cue" data-ghost="" style={box(now().time)}><b>{now().name}</b></div>}</Show>
          </div>
          <Show when={song.open() && song.playhead() >= song.span().from && song.playhead() <= song.span().to}><span class="k-way"><i class="w-tl-head" style={along((song.playhead() - song.span().from) / sizeOf(song.span()))} /></span></Show>
          <Show when={tip()}>{(now) => <em class="w-tl-tip" style={{ left: left(now().at) }}>{now().says}</em>}</Show>
        </div>
        <Show when={song.open() && !song.isWhole()}>
          <div class="w-tl-whole" ref={(element) => { strip = element; }} title="Drag to move the view" onPointerDown={holdWhole}>
            <PhaseTones phases={song.phases()} />
            <i class="w-tl-frame" style={{ left: `${(song.span().from / song.length()) * 100}%`, width: `${(sizeOf(song.span()) / song.length()) * 100}%` }} />
            <span class="k-way"><i class="w-tl-spot" style={along(song.playhead() / song.length())} /></span>
          </div>
        </Show>
      </div>
    </View>
  );
}
