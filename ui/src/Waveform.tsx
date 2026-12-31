import type { Waveform as Wave } from "./engine-api";
import { type Scale, timeAt } from "./time-scale";

/** The stems of the analysis, in the order of the levels of a bar. A line has them in this order from its middle to its ends. */
export const STEMS = ["Kick", "Bass", "Instruments", "Vocal", "Hihat"] as const;

/** The colour of a stem, as the name of its property in the style. */
export const stemColour = (stem: (typeof STEMS)[number]) => `--stem-${stem.toLowerCase()}`;

/** The levels of the bar at the time `ms`. Before the first bar there are none. */
export const levelsAt = (wave: Wave, ms: number) => wave.bars.filter((bar) => bar.start <= ms).at(-1)?.levels;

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
