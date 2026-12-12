import { createStage } from "../../../research/rig-viz/stage.mjs";

// One animation loop draws the selected source. Each source keeps its own fixture history.
// `fps` caps the frames a second, `light` makes each frame cheaper, `onCost` hears how long one frame took in ms.
// `pause(true)` stops the loop: a stage that does not show costs nothing.
export function mountGarageStage(canvas, rig, { onCamera, fps = 0, light = false, onCost } = {}) {
  const stage = createStage(canvas, rig, { onCamera, light });
  const sources = new Map();
  let selected = null;
  let last = -Infinity;
  const loop = (now) => {
    if (fps && now - last < 1000 / fps - 2) return;
    last = now;
    const start = performance.now();
    stage.draw(now, sources, selected);
    onCost?.(performance.now() - start);
  };
  stage.renderer.setAnimationLoop(loop);
  return {
    cameras: stage.cameras,
    input(source, universes) {
      sources.set(source, universes);
      selected ??= source;
    },
    select(source) {
      selected = source;
    },
    pause(on) {
      stage.renderer.setAnimationLoop(on ? null : loop);
    },
    setHaze: stage.setHaze,
    setWorkLight: stage.setWorkLight,
    dispose: stage.dispose,
  };
}
