import { createEffect, createSignal, For, onCleanup, type Resource, Show } from "solid-js";
import type { Waveform as Wave } from "./engine-api";
import { type Load, loadPart } from "./picture";
import { barsOfGrid, type BeatGrid } from "./song-time";
import { type Bars, barsOf, type Scale, timeAt, xOf } from "./time-scale";

/** The stems of a song, in the order of the levels of a bar: from the middle of the waveform to its edge. */
export const STEMS = ["Kick", "Bass", "Instruments", "Vocal", "Hihat"] as const;
/** The colour of a stem (`kit.css`). */
export const colourOf = (stem: (typeof STEMS)[number]) => `--stem-${stem.toLowerCase()}`;
/** The least room of a bar line and of a beat line, in px. */
const BAR_ROOM = 4;
const BEAT_ROOM = 8;
/** How many draws the Load keeps the time of. */
const KEPT = 1000;

/** One column of the drawing: the highest peak of its time, from 0 to 255, and the levels of the bar of that peak. */
export interface Column {
  peak: number;
  levels?: Wave["bars"][number]["levels"];
}

/** The `count` columns of the span of `scale`. A column after the last peak is `undefined`. */
export function columnsOf(wave: Wave, scale: Scale, count: number): (Column | undefined)[] {
  const step = 1000 / wave.rate;
  const at = (column: number) => timeAt({ ...scale, width: count }, column);
  // The times of the columns only go up, so one walk over the bars is enough.
  let bar = -1;
  return Array.from({ length: count }, (_, column) => {
    const first = Math.floor(at(column) / step);
    const end = Math.min(wave.peaks.length, Math.max(first + 1, Math.ceil(at(column + 1) / step)));
    if (first >= end) return undefined;
    let highest = first;
    for (let peak = first + 1; peak < end; peak++) if (wave.peaks[peak] > wave.peaks[highest]) highest = peak;
    const ms = Math.max(at(column), highest * step);
    while (bar + 1 < wave.bars.length && wave.bars[bar + 1].start <= ms) bar++;
    return { peak: wave.peaks[highest], levels: wave.bars[bar]?.levels };
  });
}

/** What a drawing of the Timeline gets: its canvas in the pixels of the screen, and the time scale on it. */
export interface Sheet {
  context: CanvasRenderingContext2D;
  scale: Scale;
  width: number;
  height: number;
  ratio: number;
  /** The x of the time `ms` on the canvas, as a whole pixel. */
  x: (ms: number) => number;
  /** Fills with the colour of this token of the desk from now on. */
  paint: (token: string) => void;
}

/** A line at the start of each bar of `bars`, or at some of them, so that 2 lines have `room` px between them. */
export function barLines({ context, scale, height, ratio, x, paint }: Sheet, bars: Bars, room = BAR_ROOM, colour = "--paper") {
  paint(colour);
  for (const { ms } of barsOf(scale, bars, room)) context.fillRect(x(ms), 0, Math.max(1, Math.round(ratio)), height);
}

/**
 * One column for each pixel of the screen. The bar lines and the beat lines are under the waveform. A column goes up and down from the
 * middle. It has one band for each stem, the kick inside, each as thick as its part of the sum of the levels. A column with no level has the grey of the desk.
 */
const waveDrawing = (wave: Wave, grid: BeatGrid | undefined) => (sheet: Sheet) => {
  const { context, scale, width, height, paint } = sheet;
  if (grid) {
    if (xOf(scale, scale.from + grid.period_ms) >= BEAT_ROOM) barLines(sheet, { first: grid.bar_1_ms, every: grid.period_ms }, BEAT_ROOM, "--edge");
    barLines(sheet, barsOfGrid(grid));
  }
  const middle = Math.floor(height / 2);
  const bands = STEMS.map(() => new Path2D());
  const plain = new Path2D();
  columnsOf(wave, scale, width).forEach((column, x) => {
    if (!column) return;
    const band = (path: Path2D, share: number) => {
      const half = Math.round((share * column.peak * middle) / 255);
      if (half > 0) path.rect(x, middle - half, 1, 2 * half);
    };
    const sum = column.levels?.reduce((all, level) => all + level, 0);
    if (!sum) return band(plain, 1);
    let inner = 0;
    column.levels!.forEach((level, stem) => {
      inner += level;
      band(bands[stem], inner / sum);
    });
  });
  paint("--mute");
  context.fill(plain);
  // The outer band first: each band inside it paints over it.
  for (let stem = STEMS.length - 1; stem >= 0; stem--) {
    paint(colourOf(STEMS[stem]));
    context.fill(bands[stem]);
  }
};

/** The Load of the drawing of the waveform: how many times this page drew it, and the times of the last 1000 draws. */
export function drawingLoad() {
  const times: number[] = [];
  let count = 0;
  const [line, setLine] = createSignal<string>();
  const span = (ms: number) => ({ secs: 0, nanos: Math.round(ms * 1e6) });
  return {
    line,
    /** Counts one draw that took `ms`. The app window is WebKit: its clock has steps of 1 ms, so most of its draws take 0 or 1 ms. */
    count: (ms: number) => {
      count++;
      times.push(ms);
      if (times.length > KEPT) times.shift();
      const sorted = [...times].sort((a, b) => a - b);
      const nearest = (percent: number) => span(sorted[Math.ceil((percent * sorted.length) / 100) - 1]);
      const report: Load["playhead"] = { count, mean: span(sorted.reduce((all, each) => all + each, 0) / sorted.length), median: nearest(50), p95: nearest(95), p99: nearest(99), worst: nearest(100) };
      setLine(loadPart("Drawing", report));
    },
  };
}

/** The names of the stems with their colours. */
export function Stems() {
  return (
    <ul class="timeline-stems">
      <For each={STEMS}>
        {(stem) => (
          <li>
            <i style={{ background: `var(${colourOf(stem)})` }} />
            {stem}
          </li>
        )}
      </For>
    </ul>
  );
}

interface Props {
  /** The waveform of the open song. `undefined` when the song has none. */
  wave: Resource<Wave | undefined>;
  grid: BeatGrid | undefined;
  scale: Scale;
  /** Gets the time in ms of each draw. */
  onDrawn: (ms: number) => void;
}

/** The waveform of the open song in the colours of its stems, on the span of `scale`, or "No waveform". */
export function Waveform(props: Props) {
  const read = () => props.wave.state === "ready" || props.wave.state === "refreshing";
  return (
    <Show when={read()}>
      <Show when={props.wave.latest} fallback={<small class="label">No waveform</small>}>
        {(found) => <Drawing name="Waveform" scale={props.scale} draw={waveDrawing(found(), props.grid)} onDrawn={props.onDrawn} />}
      </Show>
    </Show>
  );
}

/** One canvas of the Timeline with the name `name`. It draws one time in the next animation frame after a change, and not while the view does not show. */
export function Drawing(props: { name: string; draw: (sheet: Sheet) => void } & Pick<Props, "scale" | "onDrawn">) {
  let canvas!: HTMLCanvasElement;
  const [height, setHeight] = createSignal(0);
  function measure(element: HTMLCanvasElement) {
    canvas = element;
    const observer = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height));
    observer.observe(element);
    onCleanup(() => observer.disconnect());
  }
  /** The empty canvas in the size that it shows. */
  function sheetOf(scale: Scale): Sheet {
    const ratio = window.devicePixelRatio;
    const width = Math.round(scale.width * ratio);
    canvas.width = width;
    canvas.height = Math.round(canvas.clientHeight * ratio);
    const context = canvas.getContext("2d")!;
    const style = getComputedStyle(canvas);
    return { context, scale, width, ratio, height: canvas.height, x: (ms) => Math.round(xOf(scale, ms) * ratio), paint: (token) => (context.fillStyle = style.getPropertyValue(token)) };
  }
  createEffect(() => {
    const { draw, scale } = props;
    if (scale.width === 0 || height() === 0) return;
    const frame = requestAnimationFrame(() => {
      const begun = performance.now();
      draw(sheetOf(scale));
      props.onDrawn(performance.now() - begun);
    });
    onCleanup(() => cancelAnimationFrame(frame));
  });
  return <canvas ref={measure} role="img" aria-label={props.name} />;
}
