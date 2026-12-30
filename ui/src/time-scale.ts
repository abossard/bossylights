// The time scale of the Timeline: the part of a song that shows, its width, and ms to px and back. A calculation.
// Only this file changes a time to a place and a place to a time.

/** The part of a song that shows, in ms from the start of the song. */
export interface Span {
  from: number;
  to: number;
}

/** A span on `width` px. */
export interface Scale extends Span {
  width: number;
}

/** The bars on the time of a song: the start of bar 1 and the length of each bar, both in ms. */
export interface Bars {
  first: number;
  every: number;
}

/** A thing with a place on the time of a song, as a row shows it and as the panel describes it. */
export interface Placed {
  key: string;
  name: string;
  start: number;
  end: number;
  colour?: "paper";
  /** The label of a phase: it gives the shade. */
  word?: string;
  /** The block has a mark: its facts say why. */
  changed?: boolean;
  facts: [string, string][];
}

/** The shortest span, in ms. */
const SHORTEST = 2000;
/** The least room of a tick with its time and its bar, in px. */
const TICK = 66;
/** The steps of the ticks of a song with no beat grid, in s. A longer step doubles from the last one. */
const SECONDS = [1, 2, 5, 10, 15, 30, 60];

export const sizeOf = (span: Span): number => span.to - span.from;

/** The span of `size` ms from `from` that a song of `length` ms has: not shorter than 2 s, not longer than the song, and inside the song. */
export function spanAt(from: number, size: number, length: number): Span {
  const within = Math.min(length, Math.max(SHORTEST, size));
  const start = Math.max(0, Math.min(length - within, from));
  return { from: start, to: start + within };
}

/** The span `factor` times as long. The time `at` keeps its place. */
export function zoomed(span: Span, at: number, factor: number, length: number): Span {
  const size = sizeOf(spanAt(0, sizeOf(span) * factor, length));
  return spanAt(at - (at - span.from) * (size / sizeOf(span)), size, length);
}

/** The span `by` ms later. */
export const scrolled = (span: Span, by: number, length: number): Span => spanAt(span.from + by, sizeOf(span), length);

/** The span after the Playhead went from `before` to `now`: the next page when the Playhead left the span, else the same span. */
export function followed(span: Span, before: number, now: number, length: number): Span {
  const inside = (ms: number) => ms >= span.from && ms <= span.to;
  return inside(before) && !inside(now) ? spanAt(now - sizeOf(span) / 10, sizeOf(span), length) : span;
}

export const timeAt = (scale: Scale, x: number): number => scale.from + (x / scale.width) * sizeOf(scale);

export const xOf = (scale: Scale, ms: number): number => ((ms - scale.from) / sizeOf(scale)) * scale.width;

/** The place of the time from `start` to `end`, cut to the span and 1 px wide at least. `undefined` outside the span, and while the scale has no width. */
export function boxOf(scale: Scale, start: number, end: number): { left: number; width: number } | undefined {
  if (scale.width === 0 || end <= scale.from || start >= scale.to) return undefined;
  const left = Math.max(0, xOf(scale, start));
  return { left, width: Math.max(1, Math.min(scale.width, xOf(scale, end)) - left) };
}

/** The line of each place of `places`, which go in the order of their start: the first line that is free at its start, counted from 0. */
export function linesOf(places: readonly Pick<Placed, "start" | "end">[]): number[] {
  const ends: number[] = [];
  return places.map(({ start, end }) => {
    const free = ends.findIndex((each) => each <= start);
    const line = free < 0 ? ends.length : free;
    ends[line] = end;
    return line;
  });
}

/** The number of lines of a row whose places are on `lines`: 1 at least. */
export const lineCount = (lines: number[]): number => Math.max(0, ...lines) + 1;

/** The whole number of bars nearest to `dx` px. */
export const barsIn = (scale: Scale, bars: Bars, dx: number): number => Math.round(((dx / scale.width) * sizeOf(scale)) / bars.every);

/** The bar that starts nearest to `ms`, counted from 0: the later one when `ms` is between two, as the engine takes it. */
export const barAt = (bars: Bars, ms: number): number => Math.max(0, Math.round((ms - bars.first) / bars.every));

/** Where Snap puts `ms`: the start of the nearest bar, in whole ms as a command has it. With no bars it stays. */
export const toBar = (bars: Bars | undefined, ms: number): number => Math.max(0, Math.round(bars ? bars.first + barAt(bars, ms) * bars.every : ms));

/** What Snap does with a hand: where it puts a time, and the least length that a thing keeps, in ms. That is a bar. With `exact` or with no bars each place is right, and a thing keeps 10 ms. */
export const snapOf = (bars: Bars | undefined, exact: boolean): { snap: (ms: number) => number; least: number } =>
  bars && !exact ? { snap: (ms) => toBar(bars, ms), least: Math.ceil(bars.every) } : { snap: (ms) => toBar(undefined, ms), least: 10 };

/** The bars that start in the span: each bar, or each 2nd, 4th and so on, so that 2 of them are `least` px apart or more. `bar` counts from 1. */
export function barsOf(scale: Scale, bars: Bars, least: number): { bar: number; ms: number; end: number }[] {
  if (scale.width === 0 || bars.every <= 0) return [];
  let step = 1;
  while (xOf(scale, scale.from + step * bars.every) < least) step *= 2;
  const every = step * bars.every;
  const first = Math.max(0, Math.ceil((scale.from - bars.first) / every));
  const count = Math.max(0, Math.ceil((scale.to - bars.first) / every) - first);
  return Array.from({ length: count }, (_, at) => {
    const ms = bars.first + (first + at) * every;
    return { bar: (first + at) * step + 1, ms, end: ms + every };
  });
}

/** The ticks of the time: at the bars of the beat grid, and at whole seconds with no `bar` when the song has no beat grid. */
export function ticksOf(scale: Scale, bars: Bars | undefined): { ms: number; end: number; bar?: number }[] {
  if (bars) return barsOf(scale, bars, TICK);
  const seconds = SECONDS.find((each) => xOf(scale, scale.from + each * 1000) >= TICK) ?? 60;
  return barsOf(scale, { first: 0, every: seconds * 1000 }, TICK).map(({ ms, end }) => ({ ms, end }));
}
