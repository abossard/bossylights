import { createEffect, createSignal, onCleanup, onMount, Show } from "solid-js";
import { Picker } from "../../../ui/src/kit/index.ts";
import { garageRig } from "../data/garage.js";
import { mountGarageStage } from "./garage-stage.js";
import { LAB_SOURCE } from "./sources.js";

// The garage in 3D, drawn from the bytes of the selected source.
export function StageView(props) {
  let canvas;
  const [lens, setLens] = createSignal(garageRig.cameras[0]);
  const [stage, setStage] = createSignal(null);
  const [failure, setFailure] = createSignal("");

  onMount(() => {
    try {
      setStage(mountGarageStage(canvas, garageRig, { onCamera: setLens }));
    } catch (error) {
      setFailure(`The 3D stage cannot start: ${error.message}`);
    }
  });
  onCleanup(() => stage()?.dispose());

  createEffect(() => stage()?.input(LAB_SOURCE, props.sources.lab()));
  // LED Matrix line 1, pixel 1 of what the stage draws: the bytes, not the pixels, are what a test reads.
  createEffect(() => {
    const row = props.sources.of(props.source)?.get(2);
    canvas.dataset.sampleChannel = "512";
    canvas.dataset.sampleRgbw = row ? [...row.subarray(0, 4)].join(",") : "";
  });
  createEffect(() => {
    for (const [source, universes] of props.sources.desks()) stage()?.input(source, universes);
  });
  createEffect(() => stage()?.setHaze(props.haze / 100));
  // A stage that does not show draws nothing.
  createEffect(() => stage()?.pause(props.paused === true));
  createEffect(() => stage()?.setWorkLight(props.roomLight / 100));
  createEffect(() => {
    stage()?.select(props.source);
    canvas.dataset.source = props.source;
  });
  createEffect(() => {
    const fixture = garageRig.fixtures.find((f) => f.id === props.inspect);
    if (fixture) stage()?.cameras.inspect(fixture, garageRig.room);
  });

  return (
    <figure class="stage" aria-label="Garage stage">
      <canvas
        ref={canvas}
        data-testid="garage-canvas"
        aria-label="3D view of the garage, drawn from the DMX bytes of the selected source"
      />
      <Show when={failure()}>
        <p class="stage-failure" role="alert">{failure()}</p>
      </Show>
      <div class="stage-cameras">
        <Picker
          kind="segments"
          size="small"
          label="Camera"
          options={garageRig.cameras.map((camera) => ({ name: camera.name }))}
          picked={lens().name}
          onPick={(name) => stage()?.cameras.set(garageRig.cameras.find((c) => c.name === name))}
        />
      </div>
      <figcaption class="stage-lens">
        {lens().focalLength} mm · ƒ/{lens().aperture} · {lens().focusDistance.toFixed(1)} m
      </figcaption>
    </figure>
  );
}
