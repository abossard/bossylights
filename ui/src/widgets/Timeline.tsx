import { createEffect, createMemo, createResource, createSignal, For, on, onCleanup, onMount, Show, untrack } from "solid-js";
import type { Waveform } from "../engine-api";
import { createDrag } from "../fabric/drag";
import { createSongDesk, type Part, type Time } from "../fabric/song";
import { useFabric } from "../fabric/store";
import type { LightOfPart, Piece, SongPhase } from "../fabric/today-song";
import { View } from "../fabric/View";
import { Button } from "../kit/index";
import { exactTime, songLength, startBeat } from "../song-time";
import { barsOf, lineCount, linesOf, sizeOf, ticksOf, timeAt, xOf, type Scale } from "../time-scale";
import { columnsOf } from "../Waveform";
import { PhaseTones } from "./PhaseTones";
import { StackPicture } from "./StackPicture";
import "./song.css";

/** The width of a line of the waveform with the gap after it, in px. */
const LINE = 3;
/** The least room of a line of a bar, in px. */
const BAR_ROOM = 40;
/** A colour of the light for the waveform. A low light has a darker colour, and it can still be seen. */
function inkOf(colour: readonly [number, number, number]) {
  const high = Math.max(1, ...colour);
  const share = (0.5 + (0.5 * high) / 255) * (255 / high);
  return `rgb(${colour.map((part) => Math.round(part * share)).join(" ")})`;
}

/** The waveform in the colours of the light, and the bars behind it. A line has the colour of most fixtures, and a thin line at the bottom has the colour of a light of fewer fixtures. */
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
    const context = canvas!.getContext("2d")!;
    const style = getComputedStyle(canvas!);
    Object.assign(canvas!, { width: Math.round(wide * sharp), height: Math.round(tall * sharp) });
    context.setTransform(sharp, 0, 0, sharp, 0, 0);
    context.fillStyle = style.getPropertyValue("--well-line");
    if (bars) for (const { ms } of barsOf(scale, bars, BAR_ROOM)) context.fillRect(Math.round(xOf(scale, ms)), 0, 1, tall);
    const none = style.getPropertyValue("--wave");
    const lit = (at: number) => { const ms = timeAt(scale, at * LINE); return light && light.at[Math.floor(((ms - light.from) / (light.to - light.from)) * light.at.length)]; };
    const count = Math.ceil(wide / LINE);
    if (wave) columnsOf(wave, scale, count).forEach((column, at) => {
      const size = Math.max(1, ((column?.peak ?? 0) / 255) * (tall - 4));
      const most = lit(at)?.most;
      context.fillStyle = most ? inkOf(most) : none;
      context.fillRect(at * LINE, (tall - size) / 2, 2, size);
    });
    for (let at = 0; at < count; at++) {
      const few = lit(at)?.few;
      if (!few) continue;
      context.fillStyle = inkOf(few);
      context.fillRect(at * LINE, tall - 3, LINE, 3);
    }
  });
  return <canvas ref={(element) => { canvas = element; }} role="img" aria-label="Waveform" />;
}

/** The open song on its time: the ruler, the phases, the waveform, and the cues with what he recorded. */
export function Timeline() {
  const fabric = useFabric();
  const song = fabric.part(createSongDesk);
  let area: HTMLDivElement | undefined;
  let strip: HTMLDivElement | undefined;
  const [width, setWidth] = createSignal(0);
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
    const resized = new ResizeObserver(() => setWidth(area!.clientWidth));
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
  const lines = createMemo(() => { const at = linesOf([...pieces()].sort((a, b) => a.start - b.start)); const sorted = [...pieces()].sort((a, b) => a.start - b.start); return { count: pieces().length > 0 ? lineCount(at) : 1, of: new Map(sorted.map(({ id }, place) => [id, at[place]!])) }; });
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
    if (event.shiftKey || event.metaKey || !song.picked().some(({ id }) => id === piece.id)) song.pick(piece.id, event);
    if (piece.live) return;
    const from = event.clientX;
    let [by, exact] = [0, false];
    /** The first one of the selected pieces goes to a bar, and the others keep their distance. An end goes alone. */
    const first = part === "all" ? song.picked()[0] ?? piece : piece;
    const ids = part === "all" ? song.picked().map(({ id }) => id) : [piece.id];
    drag.start(event, {
      within: area,
      onMove: ({ clientX, shiftKey }) => {
        [by, exact] = [((clientX - from) / width()) * sizeOf(song.span()), shiftKey];
        setMoving({ id: first.id, ids, part, way: song.wayOf(first, part, by, exact) });
      },
      onDrop: () => { void song.shift(part, by, exact, first).finally(() => setMoving(undefined)); },
      onCancel: () => setMoving(undefined),
    });
  };
  /** The frame on the whole song is the part that shows. */
  const holdWhole = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const { left: start, width: wide } = strip!.getBoundingClientRect();
    const at = (x: number) => ((x - start) / wide) * song.length();
    let last = at(event.clientX);
    const { from, to } = song.span();
    if (last < from || last > to) song.slide(last - (from + to) / 2);
    drag.start(event, { onMove: ({ clientX }) => { const now = at(clientX); song.slide(now - last); last = now; }, onDrop: () => {}, onCancel: () => {} });
  };

  /** Where the hand is with a border or a cue, in words. */
  const tip = () => {
    const now = border();
    if (now) return { at: song.starts().first + now.to * song.starts().every, says: song.bars() ? `Bar ${now.to + 1}, was ${now.from + 1}` : `${song.barText(now.to)}, was ${song.barText(now.from)}` };
    const held = moving();
    const to = held && pieceOf(held.id);
    if (!to) return undefined;
    return held.part === "end" ? { at: to.end, says: `${song.lengthText(to.end - to.start)}, to ${song.placeText(to.end)}` } : { at: to.start, says: song.placeText(to.start) };
  };
  /** The new cue of the cue stack that he drags. */
  const ghost = () => { const now = song.held(); return now?.at === undefined ? undefined : { name: now.name, time: song.timeFor(now.at) }; };

  const phaseLeft = () => { const now = song.phaseNow(); return now ? `${song.lengthText(Math.ceil((now.end - song.playhead()) / (song.bars()?.every ?? 1000) - 0.02) * (song.bars()?.every ?? 1000))} left` : ""; };
  const beat = () => { const now = song.grid(); return now && startBeat(now, song.playhead()); };
  /** The deck of the open song and its pitch. */
  const deckNow = () => {
    const deck = song.follows();
    if (!deck) return "";
    const pitch = (deck.pitch - 1_000_000) / 10_000;
    return deck.linked ? `Deck ${deck.deck}, ${pitch < 0 ? "−" : "+"}${Math.abs(pitch).toFixed(1)} %` : "No link to VirtualDJ";
  };
  const State = () => {
    const beside = () => { const { song: of } = song.says(); return of && of.hash !== song.open()?.hash ? of : undefined; };
    return (
      <Show when={beside()} fallback={<small class="w-deck" role="status" title={[song.says().text, deckNow()].filter(Boolean).join("\n")}>{song.says().text}</small>}>
        {(of) => <span class="w-away"><Button ellipsis label={song.says().text} title={`Open ${of().title}`} onPress={() => song.openSong(of().place)} /></span>}
      </Show>
    );
  };
  const Live = () => <span class="w-live" data-waits={song.isRecording() && !song.leads() ? "" : undefined}><Button kind="toggle" colour="danger" label={song.isRecording() ? (song.leads() ? "● Recording" : "● Waiting") : "● Record live"} says="Record live" title="Records each cue stack that you start or stop while the song plays" state={song.isRecording() ? "on" : "off"} onPress={() => { const why = song.off.record(); if (why) fabric.say(why); else song.toggleRecord(); }} /></span>;
  const Perform = () => <span class="w-perform"><Button kind="toggle" colour="autopilot" label="PERFORM" title="The shows of the songs follow the decks in VirtualDJ" state={song.perform() ? "on" : "off"} onPress={song.togglePerform} /></span>;
  const Transport = () => (
    <div class="w-transport" data-perform={song.perform() ? "" : undefined}>
      <span class="w-play"><Button kind="toggle" label={!song.runs() ? "▶ Play" : song.perform() ? "VirtualDJ" : "❚❚ Pause"} says={song.runs() && !song.perform() ? "Pause" : "Play"} state={song.runs() ? "on" : "off"} onPress={() => { const why = song.off.play(); if (why) fabric.say(why); else void song.play(); }} /></span>
      <b class="w-time" role="timer" aria-label="Time">{exactTime(song.playhead()).slice(0, -1)}</b>
      <Show when={beat()}><b class="w-time w-bar" role="timer" aria-label="Bar and beat"><small>Bar</small>{beat()}</b></Show>
      <span class="w-phase-now"><b>{song.phaseNow()?.name}</b><small>{phaseLeft()}</small></span>
      <State />
      <Live />
      <Perform />
      <span class="w-zoom">
        <Button label="Zoom out" glyph="−" onPress={() => song.zoom(1.6)} />
        <Button label="Zoom in" glyph="+" onPress={() => song.zoom(1 / 1.6)} />
        <Button kind="toggle" label="Whole song" state={song.isWhole() ? "on" : "off"} onPress={song.toggleWhole} />
      </span>
    </div>
  );
  return (
    <View name="Timeline" reading={song.open()?.title ?? ""} tools={<Show when={song.open()} fallback={<div class="w-transport" data-perform={song.perform() ? "" : undefined}><State /><Live /><Perform /></div>}><Transport /></Show>}>
      <div class="w-timeline" data-live={song.isRecording() && (song.leads()?.song.hash ?? song.open()?.hash) === song.open()?.hash ? "" : undefined} data-perform={song.perform() ? "" : undefined} data-away={song.light() ? "" : undefined} data-drag={border() || moving() ? "" : undefined}>
        <div class="w-tl-area" ref={(element) => { area = element; }} role="group" aria-label="Song" tabindex={-1} data-own="" data-drop-time="">
          <div class="w-tl-ruler" onPointerDown={scrub}><For each={ticks()}>{({ ms, bar }) => <span style={{ left: left(ms) }}><Show when={bar !== undefined}><b>{bar}</b></Show><small>{songLength(ms)}</small></span>}</For></div>
          <div class="w-tl-phases">
            <Show when={phases().length === 0 && song.open()}>
              <Show when={song.hasNoAnalysis()} fallback={<p>{song.off.phases() ?? "This song has no phases. To add the first one, select a name in the list Phase, for example Intro"}</p>}>
                <p class="w-tl-none">This song has no analysis<Button local label="Settings…" onPress={() => fabric.settings.setOpen(true)} /></p>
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
          <div class="w-tl-wave" onPointerDown={scrub}><Wave wave={song.waveOf() && wave.latest} light={light()?.hash === song.open()?.hash ? light() : undefined} bars={song.bars()} scale={scale()} /></div>
          <div class="w-tl-cues" style={{ "--lines": lines().count }} onPointerDown={scrub}>
            <Show when={pieces().length === 0 && !ghost()}><p>{song.open() ? "Select a button on the page and click Add as cue" : "Select a song in the Song list"}</p></Show>
            <For each={ids()}>
              {(id) => {
                const piece = createMemo<Piece>((was) => pieceOf(id) ?? was, untrack(() => pieceOf(id)!));
                const name = () => `${piece().name}, ${song.placeText(piece().start)}, ${song.lengthText(piece().end - piece().start)}`;
                return (
                  <div class="w-cue" role="button" aria-label={name()} aria-pressed={song.picked().some((each) => each.id === id)} data-live={piece().live ? "" : undefined} data-take={piece().cue === undefined ? "" : undefined} title={name()} style={{ ...box(piece()), "--line": lines().of.get(id), "--own": song.colourOf(piece().stack) }} onPointerDown={(event) => holdPiece(event, piece(), "all")} onDblClick={() => void song.jump(piece().start)}>
                    <Show when={!piece().live}><i class="w-edge" onPointerDown={(event) => holdPiece(event, piece(), "start")} /></Show>
                    <Show when={piece().stack}>{(stack) => <StackPicture stack={stack()} />}</Show>
                    <b>{piece().name}</b>
                    <Show when={!piece().live}><i class="w-edge" data-end="" onPointerDown={(event) => holdPiece(event, piece(), "end")} /></Show>
                  </div>
                );
              }}
            </For>
            <Show when={ghost()}>{(now) => <div class="w-cue" data-ghost="" style={box(now().time)}><b>{now().name}</b></div>}</Show>
          </div>
          <Show when={song.open() && song.playhead() >= song.span().from && song.playhead() <= song.span().to}><i class="w-tl-head" style={{ left: left(song.playhead()) }} /></Show>
          <Show when={tip()}>{(now) => <em class="w-tl-tip" style={{ left: left(now().at) }}>{now().says}</em>}</Show>
        </div>
        <Show when={song.open() && !song.isWhole()}>
          <div class="w-tl-whole" ref={(element) => { strip = element; }} title="Overview of the song. Drag the frame to move the view." onPointerDown={holdWhole}>
            <PhaseTones phases={song.phases()} />
            <i class="w-tl-frame" style={{ left: `${(song.span().from / song.length()) * 100}%`, width: `${(sizeOf(song.span()) / song.length()) * 100}%` }} />
            <i class="w-tl-spot" style={{ left: `${(song.playhead() / song.length()) * 100}%` }} />
          </div>
        </Show>
      </div>
    </View>
  );
}
