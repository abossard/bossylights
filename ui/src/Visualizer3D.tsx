import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show, untrack, type Accessor } from "solid-js";
import type { Body } from "./engine-api";
import { LiveRoom, Note, Stack } from "./kit/index";
import type { FixtureLight } from "./lights";
import type { Stage } from "./stage-3d";
import type { StageRow } from "./stage-rows";
import { FIRST_LOOK, nearerBy, standsOf, turnedBy, type Look } from "./stage-scene";

/** The least time between two draws, in ms: at most 30 frames in 1 second. */
const FRAME_MS = 34;

/**
 * The rig in 3D: each fixture as a general body with its beams, in rows by group. A drag turns the picture and the wheel makes it larger. Nothing keeps that.
 * It draws only while `shows` is true, and only when the light, the look or the size changed, or while a light flashes or a gobo turns. `drew` hears the time of each draw in ms.
 */
export function Visualizer3D(props: { rows: Accessor<readonly StageRow[]>; bodies: Accessor<readonly Body[]>; lights: Accessor<ReadonlyMap<number, FixtureLight>>; shows: Accessor<boolean>; drew: (time: number) => void }) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", { antialias: true });
  const [works, setWorks] = createSignal(context !== null);
  const [stage, setStage] = createSignal<Stage>();
  const [look, setLook] = createSignal<Look>(FIRST_LOOK);
  /** The look at the start of the drag. */
  let held = FIRST_LOOK;
  const [resized, resize] = createSignal(undefined, { equals: false });
  const stands = createMemo(() => standsOf(props.rows(), props.bodies()));

  let gone = false;
  const load = async (gl: WebGL2RenderingContext) => {
    try {
      const { createStage } = await import("./stage-3d");
      if (!gone) setStage(createStage(canvas, gl));
    } catch (fault) {
      console.error(fault);
      setWorks(false);
    }
  };
  // three.js builds its parts again when the computer gives the lost 3D back.
  const lost = () => setWorks(false);
  const back = () => setWorks(true);
  onMount(() => {
    canvas.addEventListener("webglcontextlost", lost);
    canvas.addEventListener("webglcontextrestored", back);
    const sizes = new ResizeObserver(() => resize(undefined));
    sizes.observe(canvas);
    onCleanup(() => sizes.disconnect());
    if (context) void load(context);
  });
  onCleanup(() => {
    gone = true;
    canvas.removeEventListener("webglcontextlost", lost);
    canvas.removeEventListener("webglcontextrestored", back);
    stage()?.dispose();
  });

  let last = -FRAME_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const plan = () => {
    timer = setTimeout(draw, Math.max(0, last + FRAME_MS - performance.now()));
  };
  const draw = () => {
    last = performance.now();
    const moves = untrack(() => stage()?.draw(stands(), props.lights(), look(), last));
    props.drew(performance.now() - last);
    if (moves) plan();
  };
  createEffect(
    on([stage, works, props.shows, stands, props.lights, look, resized], ([shown, can, shows]) => {
      if (!shown || !can || !shows) return;
      plan();
      onCleanup(() => clearTimeout(timer));
    }),
  );

  return (
    <Show when={works()} fallback={<Stack><Note role="status">3D does not work on this computer. Select 2D.</Note></Stack>}>
      <Show when={stage()}>
        <LiveRoom label="3D" canvas={canvas} onHold={() => (held = look())} onTurn={(dx, dy) => setLook(turnedBy(held, dx, dy))} onWheel={(dy) => setLook((now) => nearerBy(now, dy))} />
      </Show>
    </Show>
  );
}
