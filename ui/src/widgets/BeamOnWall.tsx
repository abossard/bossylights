import { createEffect, createMemo, createSignal, onCleanup, onMount, Show } from "solid-js";
import type { Aim, Body } from "../engine-api";
import { useFabric } from "../fabric/store";
import { FILLS, gobosHere, lookOf, spotOf } from "../fabric/spot";

/** The part of the width that the picture can have, and its sizes in px. */
const PART = 0.26;
const SIZE = { least: 90, most: 260 };
/** The width of a beam with no zoom, in degrees. A wider one is larger on the wall. */
const NARROW = 12;

/** The first head of `light` that shines with a gobo or a prism: its beam and its colour. */
function shownOf(body: Body, { heads, rgb }: { heads: readonly Aim[]; rgb: readonly number[] }) {
  for (const [head, aim] of heads.entries()) {
    const own = rgb.slice(head * 3, head * 3 + 3);
    if ((aim.gobo || aim.facets > 0) && own.some((part) => part > 0)) return { body, aim, rgb: own };
  }
  return undefined;
}
type Shown = NonNullable<ReturnType<typeof shownOf>>;

function paint(canvas: HTMLCanvasElement, size: number, { body, aim, rgb }: Shown, now: number) {
  const scale = Math.min(2, devicePixelRatio);
  const side = Math.round(size * scale);
  if (canvas.width !== side) Object.assign(canvas, { width: side, height: side });
  const context = canvas.getContext("2d")!;
  const look = lookOf(body, aim, now);
  const picture = spotOf(look, rgb);
  const radius = Math.min(side * 0.42, (side * 0.3 * Math.max(NARROW, aim.width)) / NARROW) / (aim.facets > 0 ? 1.9 : 1.15);
  const half = radius / FILLS;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalCompositeOperation = "source-over";
  context.fillStyle = "#1b1916";
  context.fillRect(0, 0, side, side);
  // The brightest light counts in each point, as in the picture of the rig.
  context.globalCompositeOperation = "lighten";
  const out = aim.facets > 0 ? radius * 0.9 : 0;
  for (let facet = 0; facet < Math.max(1, aim.facets); facet++) {
    const angle = (facet / Math.max(1, aim.facets)) * 2 * Math.PI;
    context.setTransform(1, 0, 0, 1, side / 2 + Math.sin(angle) * out, side / 2 - Math.cos(angle) * out);
    context.rotate(look.turned);
    context.drawImage(picture, -half, -half, 2 * half, 2 * half);
  }
}

/** The beam of the first selected fixture that shines with a gobo or a prism, as it is on a wall. It stands beside the picture of the rig, and only a wide picture has the room for it. */
export function BeamOnWall() {
  const { get, light, live, selected } = useFabric();
  const { bodies, lights } = light();
  const [room, setRoom] = createSignal({ wide: 0, high: 0 });
  let place: HTMLDivElement | undefined;
  onMount(() => {
    const own = place!.parentElement!;
    const sizes = new ResizeObserver(() => setRoom({ wide: own.clientWidth, high: own.clientHeight }));
    sizes.observe(own);
    onCleanup(() => sizes.disconnect());
  });
  const size = createMemo(() => { const { wide, high } = room(); const own = Math.min(high - 12, wide * PART, SIZE.most); return own >= SIZE.least && wide > 2.6 * high ? own : 0; });
  const shown = createMemo(() => {
    if (size() === 0 || live().blackout) return undefined;
    for (const { id } of selected("Fixture")) {
      const [body, now] = [bodies().find(({ fixture }) => fixture === id), lights().get(id)?.stage];
      const found = body && now && shownOf(body, now);
      if (found) return found;
    }
    return undefined;
  });
  const name = () => get({ kind: "Fixture", id: shown()!.body.fixture })?.name ?? "";
  const listen = (canvas: HTMLCanvasElement) => createEffect(() => {
    const now = shown();
    gobosHere();
    if (!now) return;
    let next = 0;
    const draw = (time: number) => {
      paint(canvas, size(), now, time);
      if (now.aim.gobo && now.aim.spin !== 0) next = requestAnimationFrame(draw);
    };
    draw(performance.now());
    onCleanup(() => cancelAnimationFrame(next));
  });
  return (
    <div class="w-on-wall" ref={(element) => { place = element; }}>
      <Show when={shown() !== undefined}>
        <figure style={{ width: `${size()}px`, height: `${size()}px` }}>
          <canvas ref={listen} role="img" aria-label={`The beam of ${name()} on a wall`} />
          <figcaption>{name()}</figcaption>
        </figure>
      </Show>
    </div>
  );
}
