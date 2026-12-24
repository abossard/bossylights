import { createEffect, createMemo, createSignal, For, Index, type JSX, on, onCleanup, onMount, Show } from "solid-js";
import type { Engine } from "./engine";
import { Block, Button } from "./kit/index";
import { transportError } from "./OpenSong";
import { NO_SONG, phasePlaces, PhaseStrip } from "./Phases";
import { openSongOf, type Song } from "./picture";
import { isTyping, Unread } from "./PlaybackControls";
import { cuePlaces } from "./SongCues";
import { barsOfGrid, type BeatGrid, exactTime, gridOf, songLength, startBeat } from "./song-time";
import { boxOf, followed, type Placed, type Scale, scrolled, sizeOf, type Span, spanAt, ticksOf, timeAt, xOf, zoomed } from "./time-scale";
import { drawingLoad, Stems, Waveform } from "./Waveform";

/** A pinch of WebKit: `scale` is the whole change since the start of the gesture. */
type Gesture = MouseEvent & { scale: number };

/** For a memo of a part of the picture: each picture brings new objects, so only other content is a change. */
const BY_CONTENT = { equals: (was: unknown, now: unknown) => JSON.stringify(was) === JSON.stringify(now) };

/** The place of a box as CSS. */
const place = (box: { left: number; width: number }) => ({ left: `${box.left}px`, width: `${box.width}px` });

/**
 * The view Timeline: the open song on one time scale, with the rows Whole song, Time and Bar, Waveform, Phases and Cues and one Playhead (TIMELINE-VIEW).
 * A press on a phase or a cue selects it and sends nothing. A press on the time of the other rows is the one command of the view: Jump moves the Playhead there.
 * Control or Command and the wheel, or a pinch, zoom at the pointer. Two fingers, or Shift and the wheel, scroll. The button Whole song and the key F show the whole
 * song, and then the part from before. Each song starts with the whole song and no selection. The line Load reports the drawing of the waveform.
 */
export function Timeline(props: { engine: Engine }) {
  const song = createMemo(() => openSongOf(props.engine.picture()));
  const drawing = drawingLoad();
  return (
    <section aria-label="Timeline" class="timeline">
      <Unread engine={props.engine} place="Timeline" />
      <Show when={song()} fallback={<small class="label">{NO_SONG}</small>}>
        {(open) => (
          <Show when={open().hash} keyed>
            {(_hash) => <SongLine engine={props.engine} song={open()} drawing={drawing} />}
          </Show>
        )}
      </Show>
    </section>
  );
}

/** One row of the Timeline: its name, and its place on the time scale. `head` takes the place of the name: `null` leaves the cell to the next name. */
function Row(props: { name: string; head?: JSX.Element; ref?: (lane: HTMLDivElement) => void; onPress: (x: number) => void; children: JSX.Element }) {
  // A press is for the row only when it begins and ends beside the blocks. The click alone does not tell: after a slip from one block to the next it comes to the row.
  let beside = false;
  const press = (event: MouseEvent & { currentTarget: HTMLDivElement }) => {
    beside = (beside || event.type === "pointerdown") && !(event.target as Element).closest(".k-block");
    if (beside && event.type === "click") props.onPress(event.clientX - event.currentTarget.getBoundingClientRect().left);
  };
  return (
    <>
      {props.head !== null && <div class="timeline-name">{props.head ?? <small class="label" aria-hidden="true">{props.name}</small>}</div>}
      <div role="group" aria-label={props.name} class="timeline-lane" ref={(lane) => props.ref?.(lane)} onPointerDown={press} onPointerUp={press} onClick={press}>
        {props.children}
      </div>
    </>
  );
}

/** The blocks of a row: one for each thing that the span shows. Index and not For: new data keeps each block, so a press that is down on it still selects it. */
function Blocks(props: { places: Placed[]; scale: Scale; selected: string | undefined; select: (key: string) => void }) {
  return (
    <Index each={props.places}>
      {(each) => (
        <Show when={boxOf(props.scale, each().start, each().end)}>
          {(box) => (
            <div class="timeline-block" data-word={each().word} style={place(box())}>
              <Block kind="bar" label={each().name} colour={each().colour ?? "plain"} standing={props.selected === each().key ? "picked" : "plain"} onPress={() => props.select(each().key)} />
            </div>
          )}
        </Show>
      )}
    </Index>
  );
}

/** The line of the Playhead at `ms` on `scale`. A Playhead outside the scale has no line. */
function PlayheadLine(props: { class: string; scale: Scale; ms: number }) {
  return (
    <Show when={props.ms >= props.scale.from && props.ms <= props.scale.to}>
      <div class={props.class} aria-hidden="true" style={{ left: `${xOf(props.scale, props.ms)}px` }} />
    </Show>
  );
}

/** What the panel says about the selected item: its time, its Bar . Beat, its length and its own facts. */
function factsOf(item: Placed, grid: BeatGrid | undefined): [string, string][] {
  const at = grid && startBeat(grid, item.start);
  const bars = grid && Math.round(((item.end - item.start) / barsOfGrid(grid).every) * 10) / 10;
  const seconds = `${((item.end - item.start) / 1000).toFixed(1)} s`;
  return [
    ["Time", exactTime(item.start)],
    ...(at ? [["Bar . Beat", at] as [string, string]] : []),
    ["Length", bars === undefined ? seconds : `${seconds}, ${bars} ${bars === 1 ? "bar" : "bars"}`],
    ...item.facts,
  ];
}

/** The rows and the panel of one open song. It owns the span that shows and the selection. */
function SongLine(props: { engine: Engine; song: Song; drawing: ReturnType<typeof drawingLoad> }) {
  const length = () => props.song.length;
  const whole = (): Span => spanAt(0, length(), length());
  const [span, setSpan] = createSignal(whole());
  const [width, setWidth] = createSignal(0);
  const [selected, setSelected] = createSignal<string>();
  const [reason, setReason] = createSignal("");
  const scale = createMemo<Scale>(() => ({ ...span(), width: width() }));
  /** The scale of the row Whole song. */
  const full = createMemo<Scale>(() => ({ ...whole(), width: width() }));
  const playhead = createMemo(() => props.engine.picture()?.open_song.playhead ?? 0);
  const perform = createMemo(() => props.engine.picture()?.open_song.perform ?? false);
  // A frame of the Playhead changes only its line, and the data of another song changes nothing here.
  const data = createMemo(() => props.song.data, undefined, BY_CONTENT);
  const grid = createMemo(() => gridOf(props.song), undefined, BY_CONTENT);
  const show = createMemo(() => props.engine.picture()?.song_cues.find((each) => each.song === props.song.hash));
  const phases = createMemo(() => phasePlaces(data()));
  const cues = createMemo(() => cuePlaces(show()?.cues ?? [], length()));
  const picked = createMemo(() => [...phases(), ...cues()].find((each) => each.key === selected()));
  /** The bars of the beat grid, or `undefined` while the song has none. */
  const bars = () => {
    const found = grid();
    return found && barsOfGrid(found);
  };
  const ticks = createMemo(() => ticksOf(scale(), bars()));

  // The Playhead that leaves the span turns the page. A change of the span by the operator turns nothing.
  createEffect(on(playhead, (now, before) => {
    if (before !== undefined) setSpan((was) => followed(was, before, now, length()));
  }));

  // The engine refuses Jump while PERFORM is on, so the reason goes when PERFORM changes.
  createEffect(on(perform, () => setReason(""), { defer: true }));

  const showsWhole = () => sizeOf(span()) >= length();
  /** The span before the last press on Whole song. */
  let before: Span | undefined;
  function toggleWhole() {
    if (!showsWhole()) {
      before = span();
      setSpan(whole());
      return;
    }
    const every = bars()?.every;
    const size = every ? 32 * every : 60_000;
    setSpan(before ?? spanAt(playhead() - size / 2, size, length()));
  }

  async function jump(x: number) {
    const at = Math.round(Math.max(0, Math.min(length(), timeAt(scale(), x))));
    setReason(transportError(await props.engine.jumpSong(at), "Jump") ?? "");
  }

  let lane!: HTMLDivElement;
  function measure(element: HTMLDivElement) {
    lane = element;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    onCleanup(() => observer.disconnect());
  }

  /** The x of the pointer on the time scale. */
  const pointer = (event: MouseEvent) => Math.max(0, Math.min(width(), event.clientX - lane.getBoundingClientRect().left));
  const zoom = (x: number, factor: number) => setSpan((was) => zoomed(was, timeAt({ ...was, width: width() }, x), factor, length()));
  function wheel(event: WheelEvent) {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      zoom(pointer(event), Math.exp(Math.max(-60, Math.min(60, event.deltaY)) * 0.01));
      return;
    }
    const dx = event.shiftKey ? event.deltaX || event.deltaY : event.deltaX;
    if (!event.shiftKey && Math.abs(dx) <= Math.abs(event.deltaY)) return;
    event.preventDefault();
    setSpan((was) => scrolled(was, (dx / width()) * sizeOf(was), length()));
  }
  // The app window is WebKit: it gives a pinch as a gesture and not as a wheel.
  let pinched = 1;
  function pinchStart(event: Event) {
    event.preventDefault();
    pinched = 1;
  }
  function pinch(event: Event) {
    event.preventDefault();
    const { scale: factor } = event as Gesture;
    zoom(pointer(event as Gesture), pinched / factor);
    pinched = factor;
  }
  function gestures(rows: HTMLDivElement) {
    const listeners = [["wheel", wheel], ["gesturestart", pinchStart], ["gesturechange", pinch]] as [string, EventListener][];
    for (const [type, listener] of listeners) rows.addEventListener(type, listener, { passive: false });
    onCleanup(() => {
      for (const [type, listener] of listeners) rows.removeEventListener(type, listener);
    });
  }

  const key = (event: KeyboardEvent) => {
    const modified = event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
    // A view that does not show has no width, and takes no key.
    if (event.key.toLowerCase() !== "f" || modified || event.repeat || isTyping(event.target) || width() === 0) return;
    event.preventDefault();
    toggleWhole();
  };
  onMount(() => window.addEventListener("keydown", key));
  onCleanup(() => window.removeEventListener("keydown", key));

  return (
    <>
      <div class="timeline-rows" ref={gestures}>
        <Row
          name="Whole song"
          head={<Button kind="toggle" size="small" label="Whole song" sub="Key F" state={showsWhole() ? "on" : "off"} onPress={toggleWhole} />}
          onPress={(x) => setSpan((was) => spanAt(timeAt(full(), x) - sizeOf(was) / 2, sizeOf(was), length()))}
        >
          <PhaseStrip data={data()} />
          <Show when={boxOf(full(), span().from, span().to)}>{(box) => <div class="timeline-frame" style={place(box())} />}</Show>
          <PlayheadLine class="timeline-at" scale={full()} ms={playhead()} />
        </Row>
        <Row name="Time and Bar" head={null} ref={measure} onPress={(x) => void jump(x)}>
          <Index each={ticks()}>
            {(tick) => (
              <Show when={boxOf(scale(), tick().ms, tick().end)}>
                {(box) => (
                  <span class="timeline-tick" style={place(box())}>
                    {songLength(tick().ms)} <small class="label">{tick().bar}</small>
                  </span>
                )}
              </Show>
            )}
          </Index>
        </Row>
        <Row
          name="Waveform"
          head={<Stems />}
          onPress={(x) => void jump(x)}
        >
          <Waveform engine={props.engine} hash={props.song.hash} data={data()} grid={grid()} scale={scale()} onDrawn={props.drawing.count} />
        </Row>
        <Row name="Phases" onPress={(x) => void jump(x)}>
          <Blocks places={phases()} scale={scale()} selected={selected()} select={setSelected} />
        </Row>
        <Row name="Cues" onPress={(x) => void jump(x)}>
          <Blocks places={cues()} scale={scale()} selected={selected()} select={setSelected} />
        </Row>
        <PlayheadLine class="timeline-playhead" scale={scale()} ms={playhead()} />
      </div>
      <div class="timeline-panel">
        <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
        <Show when={picked()} fallback={<small class="label">Press a phase or a cue to see its time.</small>}>
          {(item) => (
            <>
              <strong>{item().name}</strong>
              <For each={factsOf(item(), grid())}>
                {([name, value]) => (
                  <span>
                    <small class="label">{name}</small> {value}
                  </span>
                )}
              </For>
            </>
          )}
        </Show>
        <Show when={props.drawing.line()}>
          {(line) => (
            <span>
              <small class="label" aria-hidden="true">Load</small> <span role="group" aria-label="Load">{line()}</span>
            </span>
          )}
        </Show>
      </div>
    </>
  );
}
