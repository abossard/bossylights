// What the Visualizer shows, in 2D and in 3D: the estimates by name, and the numbers of its drawing (VISUALIZER-LIVE).
import type { Body, Estimate, Patched } from "./engine-api";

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
