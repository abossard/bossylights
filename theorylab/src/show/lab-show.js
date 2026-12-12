import { createSignal, onCleanup } from "solid-js";
import {
  createDemoState,
  DEMO_DURATION_MS,
  dispatchDemo,
  seekDemo,
} from "../engine/demo-show.js";

// The garage show in time: one state, a 30 Hz clock while it plays, and commands.
export function createLabShow(patch) {
  let live = createDemoState(patch);
  const [state, setState] = createSignal(live);
  const [playing, setPlaying] = createSignal(false);
  const [refusal, setRefusal] = createSignal(null);
  let timer = null;

  function update(next) {
    live = next;
    setState(next);
  }

  function pause() {
    window.clearInterval(timer);
    timer = null;
    setPlaying(false);
  }

  function play() {
    if (live.performance.timeMs === DEMO_DURATION_MS) update(seekDemo(live, 0));
    const position = live.performance.timeMs;
    const startedAt = window.performance.now();
    setPlaying(true);
    timer = window.setInterval(() => {
      const timeMs = Math.min(
        DEMO_DURATION_MS,
        position + Math.floor(window.performance.now() - startedAt),
      );
      update(seekDemo(live, timeMs));
      if (timeMs === DEMO_DURATION_MS) pause();
    }, 1000 / 30);
  }

  onCleanup(pause);

  return {
    state,
    playing,
    refusal,
    current: () => live,
    dispatch(command) {
      const result = dispatchDemo(live, command);
      if (!result.refused) update(result.state);
      setRefusal(result.refused);
      return result;
    },
    seek(timeMs) {
      pause();
      update(seekDemo(live, timeMs));
    },
    toggle() {
      if (playing()) pause();
      else play();
    },
  };
}
