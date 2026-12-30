import { createEffect, createMemo, createSignal, onCleanup, onMount, type Accessor, type JSX } from "solid-js";
import type { Body, StageLight } from "../engine-api";
import { drawn, placesOf, standAt, type Beam, type Drawn, type Place, type Stand, type Stands } from "./drawn";
import { FILLS, gobosHere, spotOf } from "./spot";
import { useFabric } from "./store";
import { createStage } from "./today-stage";

/** The greys of the picture: a head with no light, and the things that give none. */
const DARK = [28, 25, 22] as const;
const GREY = { wall: "#0b0a09", floor: "#151310", truss: "#24211d", body: "#2f2b26", edge: "#3a352f", panel: "#050504", smoke: "#9aa3a8", path: "rgb(244 239 230 / 0.45)" };
const css = (rgb: readonly number[], alpha = 1) => `rgb(${rgb[0]} ${rgb[1]} ${rgb[2]} / ${alpha})`;

/** How many parts make the soft side of a beam. */
const SOFT = 5;
/** The beam in the haze. Its middle is brighter than its edge, and its light gets weaker to its end. */
function paintShaft(context: CanvasRenderingContext2D, { from, to, lens, radius, look, rgb, shaft, lands }: Beam) {
  const light = context.createLinearGradient(...from, ...to);
  light.addColorStop(0, css(rgb));
  light.addColorStop(0.35, css(rgb, 0.5));
  light.addColorStop(1, css(rgb, lands ? 0.12 : 0));
  context.fillStyle = light;
  context.globalAlpha = shaft * 0.28;
  const way = Math.atan2(to[1] - from[1], to[0] - from[0]) + Math.PI / 2;
  const [across, down] = [Math.cos(way), Math.sin(way)];
  for (let part = 1; part <= SOFT; part++) {
    const [near, far] = [(lens * part) / SOFT, (radius * look.open * part) / SOFT];
    context.beginPath();
    context.moveTo(from[0] - across * near, from[1] - down * near);
    context.lineTo(from[0] + across * near, from[1] + down * near);
    context.lineTo(to[0] + across * far, to[1] + down * far);
    context.lineTo(to[0] - across * far, to[1] - down * far);
    context.fill();
  }
}

/** The light at the end of a beam: the picture of its gobo, or an open beam. */
function paintSpot(context: CanvasRenderingContext2D, { to, radius, rgb, spot, look, flat }: Beam) {
  const half = radius / FILLS;
  context.save();
  context.translate(...to);
  context.scale(1, flat);
  context.rotate(look.turned);
  context.imageSmoothingEnabled = true;
  context.globalAlpha = spot;
  context.drawImage(spotOf(look, rgb), -half, -half, 2 * half, 2 * half);
  context.restore();
}

/** The heads of a fixture as the points of an image, which the picture then shows larger: 1 pixel or 8192 are 1 drawing. */
function paintHeads(context: CanvasRenderingContext2D, image: CanvasRenderingContext2D, { x, y, wide, high, columns, rows, body, rgb }: Drawn["bodies"][number]) {
  const { canvas } = image;
  if (canvas.width !== columns || canvas.height !== rows) Object.assign(canvas, { width: columns, height: rows });
  const points = image.createImageData(columns, rows);
  for (let head = 0; head < body.heads; head++) {
    const isLit = rgb[head * 3]! > 0 || rgb[head * 3 + 1]! > 0 || rgb[head * 3 + 2]! > 0;
    for (let part = 0; part < 3; part++) points.data[head * 4 + part] = isLit ? rgb[head * 3 + part]! : DARK[part]!;
    points.data[head * 4 + 3] = 255;
  }
  image.putImageData(points, 0, 0);
  context.drawImage(canvas, x, y, wide, high);
  // The dark lines between the heads, where a head has room for them.
  const [across, down] = [wide / columns, high / rows];
  context.beginPath();
  if (across >= 4) for (let column = 1; column < columns; column++) context.rect(x + column * across - across * 0.1, y, across * 0.2, high);
  if (down >= 4) for (let row = 1; row < rows; row++) context.rect(x, y + row * down - down * 0.15, wide, down * 0.3);
  context.fill();
}

function paintBody(context: CanvasRenderingContext2D, image: CanvasRenderingContext2D, body: Drawn["bodies"][number]) {
  const { x, y, wide, high, rgb, smoke, body: { form, heads } } = body;
  const edge = form === "Panel" ? 2 : 0;
  context.fillStyle = form === "Panel" ? GREY.panel : smoke ? GREY.smoke : GREY.body;
  context.fillRect(x - edge, y - edge, wide + 2 * edge, high + 2 * edge);
  if (heads > 1) return paintHeads(context, image, body);
  if (heads === 0) return;
  context.beginPath();
  context.arc(x + wide / 2, y + high / 2, Math.min(wide, high) * 0.34, 0, 2 * Math.PI);
  context.fillStyle = css(rgb.some((part) => part > 0) ? rgb : DARK);
  context.fill();
  context.strokeStyle = GREY.edge;
  context.lineWidth = 1;
  context.stroke();
}

/** Haze is thick in the middle of the stage, and thin at the edges. */
function paintHaze(context: CanvasRenderingContext2D, wide: number, high: number, haze: number) {
  context.save();
  context.scale(wide, high);
  const cloud = context.createRadialGradient(0.5, 0.55, 0, 0.5, 0.55, 0.6);
  cloud.addColorStop(0, GREY.smoke);
  cloud.addColorStop(1, "transparent");
  context.globalAlpha = haze * 0.45;
  context.fillStyle = cloud;
  context.fillRect(0, 0, 1, 1);
  context.restore();
}

/** The way of the light of 1 head, as points of the picture. */
type Path = ReadonlyArray<Beam["to"]>;

function paint(context: CanvasRenderingContext2D, image: CanvasRenderingContext2D, { wide, high, floor, beams, bodies, haze }: Drawn, paths: readonly Path[]) {
  const { canvas } = context;
  const scale = Math.min(2, devicePixelRatio);
  const [width, height] = [Math.round(wide * scale), Math.round(high * scale)];
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.imageSmoothingEnabled = false;
  context.fillStyle = GREY.wall;
  context.fillRect(0, 0, wide, high);
  context.fillStyle = GREY.floor;
  context.fillRect(0, floor, wide, high - floor);
  context.fillStyle = GREY.truss;
  context.fillRect(wide * 0.03, Math.max(4, high * 0.05) + 2, wide * 0.94, 4);
  const paintBeams = (isOver: boolean) => {
    // The brightest light counts in each point, so red on red stays red.
    context.globalCompositeOperation = "lighten";
    for (const beam of beams) if (beam.isOver === isOver) {
      paintShaft(context, beam);
      if (beam.lands) paintSpot(context, beam);
    }
    context.globalCompositeOperation = "source-over";
    context.globalAlpha = 1;
  };
  paintBeams(false);
  // The bodies stand before the light, so a dark one stays dark.
  for (const body of bodies) paintBody(context, image, body);
  if (haze > 0) paintHaze(context, wide, high, haze);
  context.strokeStyle = GREY.path;
  context.lineWidth = Math.max(1, high * 0.014);
  for (const path of paths) {
    context.beginPath();
    for (const point of path) context.lineTo(...point);
    context.stroke();
  }
  paintBeams(true);
}

/**
 * The rig with the light of each fixture: the light of the output, or any other. A fixture that `lights` does not have is dark.
 * `drew` hears the time of each picture in ms: the calculation and the painting. `children` gets the place of each fixture in the picture and draws over it, and it can ask which place on the stage a point of the picture is.
 * `path`: the light at times one after the other. The picture then shows the way of each head as a line.
 * `stands`: the places while the operator drags a fixture, else those of the show.
 */
export function RigPicture(props: { label: string; bodies: readonly Body[]; lights: ReadonlyMap<number, { stage: StageLight }>; drew?: (time: number) => void; stands?: Stands; path?: ReadonlyArray<ReadonlyMap<number, { stage: StageLight }>> | undefined; children?: (placeOf: (fixture: number) => Place | undefined, standAt: (x: number, y: number) => Stand) => JSX.Element }) {
  let box: HTMLDivElement | undefined;
  let canvas: HTMLCanvasElement | undefined;
  const [size, setSize] = createSignal({ wide: 0, high: 0 });
  const stage = useFabric().part(createStage);
  const places = createMemo(() => placesOf(size().wide > 0 && size().high > 0 ? props.bodies : [], size(), props.stands ?? stage.stands()));
  /** The time of the picture in ms. It goes on only while something in it moves. */
  const [now, setNow] = createSignal(performance.now());
  const picture: Accessor<{ shown: Drawn; work: number }> = createMemo(() => {
    const [at, lights, time] = [places(), props.lights, now()];
    // The picture of a gobo can come later than the light.
    gobosHere();
    const from = performance.now();
    return { shown: drawn(at, lights, time, props.path !== undefined), work: performance.now() - from };
  });
  const paths = createMemo((): Path[] => {
    const steps = places().isSmall ? (props.path ?? []).map((lights) => drawn(places(), lights, 0, true).beams) : [];
    return (steps[0] ?? []).map((_, head) => steps.flatMap((beams) => (beams[head] ? [beams[head].to] : [])));
  });
  onMount(() => {
    const [context, image] = [canvas!.getContext("2d")!, document.createElement("canvas").getContext("2d")!];
    const resized = new ResizeObserver(() => setSize({ wide: box!.clientWidth, high: box!.clientHeight }));
    resized.observe(box!);
    onCleanup(() => resized.disconnect());
    createEffect(() => {
      const { shown, work } = picture();
      const from = performance.now();
      paint(context, image, shown, paths());
      props.drew?.(work + performance.now() - from);
    });
    createEffect(() => {
      if (!picture().shown.moves) return;
      const next = requestAnimationFrame(setNow);
      onCleanup(() => cancelAnimationFrame(next));
    });
  });
  return (
    <div class="f-rig" ref={(element) => { box = element; }}>
      <canvas ref={(element) => { canvas = element; }} role="img" aria-label={props.label} />
      {props.children?.((fixture) => places().of.get(fixture), (x, y) => standAt(places(), [x, y]))}
    </div>
  );
}
