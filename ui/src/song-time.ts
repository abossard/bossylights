// The rules of the time of a song: its beat grid, and how the desk writes a time. A calculation.
import type { Reply } from "./engine-api";

type Song = Extract<Reply, { Picture: unknown }>["Picture"]["songs"][number];

/** The length of a song, or the place of the Playhead, as `m:ss`, in whole seconds. `ms` is the time in ms. */
export function songLength(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** How much time the Timeline shows of `song`, in ms: the length of its audio. A recording has no audio, so it shows full minutes, at least 1, up to `last`: the last time that it has something at. */
export const shownLength = (song: Pick<Song, "path" | "length">, last: number): number => (song.path === null ? Math.max(1, Math.ceil(last / 60_000)) * 60_000 : song.length);

/** A time as `m:ss.cc`, in whole hundredths of a second. `ms` is the time in ms. */
export function exactTime(ms: number): string {
  const hundredths = Math.round(ms / 10);
  const two = (part: number) => String(part).padStart(2, "0");
  return `${Math.floor(hundredths / 6000)}:${two(Math.floor(hundredths / 100) % 60)}.${two(hundredths % 100)}`;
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
 * The bar and the beat that a phase or a cue starts on, as `barBeat` writes them. The engine rounds its start `ms` to whole ms, so a beat that is half a ms later is its beat.
 * The other 0.01 ms is for the beat grid, which has rounded numbers too.
 */
export function startBeat(grid: BeatGrid, ms: number): string | undefined {
  const nearest = Math.round((ms - grid.bar_1_ms) / grid.period_ms);
  const late = grid.bar_1_ms + nearest * grid.period_ms - ms;
  return nearest >= 0 && Math.abs(late) <= 0.51 ? beatText(nearest) : barBeat(grid, ms);
}

/** The bars of a beat grid on the time of the song: the time of bar 1 and the length of each bar, both in ms. */
export const barsOfGrid = (grid: BeatGrid) => ({ first: grid.bar_1_ms, every: BEATS_IN_BAR * grid.period_ms });
