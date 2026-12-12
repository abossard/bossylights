import { DEMO_BAR_COUNT, DEMO_DURATION_MS, demoPosition } from "../engine/demo-show.js";

export function formatElapsed(timeMs) {
  const totalSeconds = Math.floor(timeMs / 1_000);
  return `${String(Math.floor(totalSeconds / 60)).padStart(2, "0")}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

export function barText(timeMs) {
  if (timeMs === DEMO_DURATION_MS) return `End · ${DEMO_BAR_COUNT} bars`;
  const { bar, beat } = demoPosition(timeMs);
  return `Bar ${bar} · Beat ${beat}`;
}
