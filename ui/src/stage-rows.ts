// What the Visualizer shows, in 2D and in 3D: the estimates by name, and the numbers of its drawing (VISUALIZER-LIVE).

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
