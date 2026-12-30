// How fast a view draws the Visualizer: a view shows it, and the session log of the engine gets it.
import { createEffect, createMemo, createSignal, on, onCleanup, untrack, type Accessor } from "solid-js";
import type { Engine } from "./engine";
import type { Draws } from "./layouts";
import { rateOf, type DrawRate } from "./stage-rows";

/** The time over which the view counts its draws, in ms. */
const SPAN_MS = 1000;
const NO_DRAW: DrawRate = { frames_per_second: 0, frame_time: 0 };

/**
 * Counts the draws of the Visualizer while it shows: `drew` hears the time of each one in ms, and `rate` is that of the last second.
 * While the session log is on, the engine gets each rate, and it gets `null` when the view does not show.
 */
export function createDrawRate(engine: Engine, draws: Accessor<Draws>, shows: Accessor<boolean>): { rate: Accessor<DrawRate>; drew: (time: number) => void } {
  const [rate, setRate] = createSignal({ draws: untrack(draws), ...NO_DRAW });
  let times: number[] = [];
  createEffect(() => {
    if (!shows()) return;
    let from = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      setRate((before) => ({ ...before, ...rateOf(times, now - from, before) }));
      [times, from] = [[], now];
    }, SPAN_MS);
    onCleanup(() => {
      clearInterval(timer);
      times = [];
      setRate((before) => ({ ...before, ...rateOf([], SPAN_MS, before) }));
    });
  });
  // The numbers of 2D say nothing about 3D.
  createEffect(on(draws, (now) => {
    times = [];
    setRate({ draws: now, ...NO_DRAW });
  }));
  const logs = createMemo(() => shows() && engine.ready() && (engine.picture()?.session_log.choice ?? "Off") !== "Off");
  createEffect(() => {
    if (!logs()) return;
    createEffect(() => void engine.visualizerDrew(rate()));
    onCleanup(() => void engine.visualizerDrew(null));
  });
  return { rate, drew: (time) => times.push(time) };
}
