import { createStage } from "../../../research/rig-viz/stage.mjs";

// One animation loop draws the selected source. Each source keeps its own fixture history.
export function mountGarageStage(canvas, rig, { onCamera } = {}) {
  const stage = createStage(canvas, rig, { onCamera });
  const sources = new Map();
  let selected = null;
  stage.renderer.setAnimationLoop((now) => {
    stage.draw(now, sources, selected);
  });
  return {
    cameras: stage.cameras,
    input(source, universes) {
      sources.set(source, universes);
      selected ??= source;
    },
    select(source) {
      selected = source;
    },
    setHaze: stage.setHaze,
    setWorkLight: stage.setWorkLight,
    dispose: stage.dispose,
  };
}
