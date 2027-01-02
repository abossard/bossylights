// The rules of the time of a song: its beat grid, and how the desk writes a time. A calculation.
import type { Reply } from "./engine-api";
import { lineOf } from "./time-scale.ts";

type Song = Extract<Reply, { Picture: unknown }>["Picture"]["songs"][number];

/** The length of a song, or the place of the Playhead, as `m:ss`, in whole seconds. `ms` is the time in ms. */
export function songLength(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** How much time the Timeline shows of `song`, in ms: the length of its audio. A recording has no audio, so it shows full minutes, at least 1, up to `last`: the last time that it has something at. */
export const shownLength = (song: Pick<Song, "path" | "length">, last: number): number => (song.path === null ? Math.max(1, Math.ceil(last / 60_000)) * 60_000 : song.length);

/** A length of `bars` bars as he reads it: to a quarter of a bar. One that is shorter than that does not show as 0. */
export const shownBars = (bars: number): number => Math.round(bars * 4) / 4 || Math.ceil(bars * 100) / 100;

/** A time as `m:ss.cc`, in whole hundredths of a second, or with 3 places in whole ms. `ms` is the time in ms. */
export function exactTime(ms: number, places: 2 | 3 = 2): string {
  const second = 10 ** places;
  const parts = Math.round(ms / (1000 / second));
  const pad = (part: number, wide: number) => String(part).padStart(wide, "0");
  return `${Math.floor(parts / (60 * second))}:${pad(Math.floor(parts / second) % 60, 2)}.${pad(parts % second, places)}`;
}

/** A beat grid: the time of bar 1 and the length of a beat, both in ms. */
export interface BeatGrid {
  bar_1_ms: number;
  period_ms: number;
}

/** The beats in a bar of the beat grid. */
export const BEATS_IN_BAR = 4;

/** The decimal time from the picture as an integer and the number of its units per ms. */
function decimalTime(ms: number) {
  if (Number.isInteger(ms)) return { units: BigInt(ms), scale: 1n };
  const [digits, exponent = "0"] = ms.toString().split("e");
  const [whole, fraction = ""] = digits.split(".");
  return { units: BigInt(whole + fraction), scale: 10n ** BigInt(fraction.length - Number(exponent)) };
}

/** The last beat at or before the Playhead, counted from zero. The Playhead gives whole ms. */
function beatIndex(start: number, period: number, ms: number): number {
  const elapsed = ms - start;
  const position = elapsed / period;
  const nearest = Math.round(position) * period;
  // Only use the size of the rounding error to decide when to calculate with exact decimals, not to accept a later beat.
  const roundoff = Number.EPSILON * (Math.abs(start) + elapsed + nearest);
  if (Math.abs(nearest - elapsed) > roundoff) return Math.floor(position);

  const bar = decimalTime(start);
  const beat = decimalTime(period);
  const elapsedUnits = BigInt(ms) * bar.scale - bar.units;
  return Number((elapsedUnits * beat.scale) / (bar.scale * beat.units));
}

/** The beat `beat`, counted from zero, as `bar.beat`. */
const beatText = (beat: number): string => `${Math.floor(beat / BEATS_IN_BAR) + 1}.${(beat % BEATS_IN_BAR) + 1}`;

/**
 * The bar and the beat of the beat grid `grid` at the Playhead `ms`, as `bar.beat`: the beat that began last, at or before `ms`. Bar 1 begins at `bar_1_ms`, and a beat comes each `period_ms` after it.
 * `undefined` while the Playhead is before bar 1.
 */
export function barBeat(grid: BeatGrid, ms: number): string | undefined {
  return ms < grid.bar_1_ms ? undefined : beatText(beatIndex(grid.bar_1_ms, grid.period_ms, ms));
}

/**
 * The bar and the beat that a phase or a cue starts on, as `barBeat` writes them. The engine takes a bar from the analysis, which has whole ms, and cuts its start `ms` to whole ms,
 * so a beat of the grid that is up to 2 ms later is its beat.
 */
export function startBeat(grid: BeatGrid, ms: number): string | undefined {
  const nearest = Math.round((ms - grid.bar_1_ms) / grid.period_ms);
  const late = grid.bar_1_ms + nearest * grid.period_ms - ms;
  return nearest >= 0 && Math.abs(late) <= 2 ? beatText(nearest) : barBeat(grid, ms);
}

/** The bars of a beat grid on the time of the song: the time of bar 1 and the length of each bar, both in ms. */
export const barsOfGrid = (grid: BeatGrid) => ({ first: grid.bar_1_ms, every: BEATS_IN_BAR * grid.period_ms });

/** The bars of a song as the engine counts them for Auto-DJ: `bars` is their number, and each piece has its first bar and the first bar after it, counted from 0, with their times in ms. */
export interface BarsOfSong {
  grid: BeatGrid | undefined;
  bars: number;
  pieces: readonly { start_bar: number; end_bar: number; start: number; end: number }[];
}

/** The length of a bar in a song with no beat grid, in ms. */
const BAR_WITH_NO_GRID = 4000;

/** The start of the bar `bar` of `song`, counted from 0, in whole ms as the engine has it. The first bar starts with the song and the last one ends with it, so they can be longer or shorter than the others. */
function barStart({ grid, bars, pieces }: BarsOfSong, bar: number): number {
  if (bar <= 0) return 0;
  if (bar >= bars) return pieces.at(-1)?.end ?? 0;
  if (grid) return lineOf(barsOfGrid(grid), bar);
  const at = pieces.find(({ end_bar }) => bar < end_bar)!;
  return at.start + (bar - at.start_bar) * BAR_WITH_NO_GRID;
}

/** The bar at the time `ms` of `song`, counted from 0, with the part of it that is over. */
export function barAt(song: BarsOfSong, ms: number): number {
  const at = song.pieces.find(({ end }) => ms < end);
  if (!at) return song.bars;
  let bar = at.start_bar;
  while (bar + 1 < at.end_bar && barStart(song, bar + 1) <= ms) bar++;
  const start = barStart(song, bar);
  return bar + Math.max(0, (ms - start) / (barStart(song, bar + 1) - start));
}

/** The time of a place in the bars of `song`, as `barAt` counts them. */
export function timeAt(song: BarsOfSong, place: number): number {
  const bar = Math.floor(place);
  const start = barStart(song, bar);
  return start + (place - bar) * (barStart(song, bar + 1) - start);
}
