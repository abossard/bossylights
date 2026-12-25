// What the Visualizer shows, in 2D and in 3D: its rows, the estimates by name, and the numbers of its drawing (VISUALIZER-LIVE).
import type { Body, Estimate, Patched } from "./engine-api";

/** The fixtures of one row, beside each other. */
export interface StageRow {
  /** The name of the group. The last row has none: its fixtures are in no group. */
  group?: string;
  fixtures: Patched[];
}

/** A row for each group, in the order of the groups, then a row with the fixtures that are in no group. A fixture stands in the row of the first group that has it, and a row has one fixture at least. */
export function rowsOf(groups: readonly { name: string; fixtures: readonly number[] }[], patch: readonly Patched[]): StageRow[] {
  const free = new Map(patch.map((each) => [each.fixture, each]));
  const take = (fixture: number): Patched[] => {
    const each = free.get(fixture);
    free.delete(fixture);
    return each ? [each] : [];
  };
  const rows: StageRow[] = groups.map(({ name, fixtures }) => ({ group: name, fixtures: fixtures.flatMap(take) }));
  return [...rows, { fixtures: [...free.values()] }].filter(({ fixtures }) => fixtures.length > 0);
}

/** The names of the fixtures with the estimate `estimate`. */
export function estimatedIn(estimate: Estimate, bodies: readonly Body[], patch: readonly Patched[]): string[] {
  const estimated = new Set(bodies.filter(({ estimates }) => estimates.includes(estimate)).map(({ fixture }) => fixture));
  return patch.filter(({ fixture }) => estimated.has(fixture)).map(({ name }) => name);
}

/** How fast a view draws. */
export interface DrawRate {
  frames_per_second: number;
  /** The mean time of one draw, in ns. */
  frame_time: number;
}

/** The rate of `draws`, the time of each draw in the last `span`, both in ms. With no draw the frame time stays that of the last draws. */
export function rateOf(draws: readonly number[], span: number, before: DrawRate): DrawRate {
  if (draws.length === 0) return { ...before, frames_per_second: 0 };
  return { frames_per_second: Math.round((draws.length * 1000) / span), frame_time: Math.round((draws.reduce((sum, each) => sum + each, 0) / draws.length) * 1e6) };
}

/** The rate as the head of the view says it. */
export const rateText = ({ frames_per_second, frame_time }: DrawRate): string => `${frames_per_second} frames/s, ${(frame_time / 1e6).toFixed(1)} ms`;
