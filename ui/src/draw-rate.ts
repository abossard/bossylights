// How fast a window draws the Visualizer or the pictures of the rig: a view shows it, and the load of the engine has it.
import { createEffect, createMemo, createSignal, on, onCleanup, type Accessor } from "solid-js";
import type { Engine } from "./engine";
import type { Draws } from "./layouts";
import { rateOf, type DrawRate } from "./stage-rows";

/** The time over which the view counts its draws, in ms. */
const SPAN_MS = 1000;
const NO_DRAW: DrawRate = { frames_per_second: 0, frame_time: 0 };

/**
 * Counts the draws of the Visualizer while it shows: `drew` hears the time of each one in ms, and `rate` is that of the last second.
 * While it shows, the engine gets each new rate, at most 1 in a second: while nothing is drawn, the rate stays 0 and the page sends nothing. When it does not show, the engine gets `null`.
 */
export function createDrawRate(engine: Engine, draws: Accessor<Draws>, shows: Accessor<boolean>): { rate: Accessor<DrawRate>; drew: (time: number) => void } {
  const [rate, setRate] = createSignal(NO_DRAW, { equals: (one, other) => one.frames_per_second === other.frames_per_second && one.frame_time === other.frame_time });
  let times: number[] = [];
  createEffect(() => {
    if (!shows()) return;
    let from = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      setRate((before) => rateOf(times, now - from, before));
      [times, from] = [[], now];
    }, SPAN_MS);
    onCleanup(() => {
      clearInterval(timer);
      times = [];
      setRate((before) => rateOf([], SPAN_MS, before));
    });
  });
  // The numbers of 2D say nothing about 3D.
  createEffect(on(draws, () => {
    times = [];
    setRate(NO_DRAW);
  }));
  const reports = createMemo(() => shows() && engine.ready());
  createEffect(() => {
    if (!reports()) return;
    const way = draws();
    createEffect(() => void engine.visualizerDrew({ draws: way, rate: rate() }));
    onCleanup(() => void engine.visualizerDrew({ draws: way, rate: null }));
  });
  return { rate, drew: (time) => times.push(time) };
}
