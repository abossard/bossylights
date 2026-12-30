import { createMemo, createResource, createSignal, onCleanup, onMount, Show } from "solid-js";
import { fileOf, moveOf, type Layer, type MoveShape } from "../fabric/fx";
import { useFabric } from "../fabric/store";
import { createFx, type Film } from "../fabric/today-fx";

/** Draws all films in view together, each one at the time that it needs. */
const drawers = new Set<(now: number) => void>();
let next = 0;
const tick = (now: number) => {
  drawers.forEach((draw) => draw(now));
  next = drawers.size > 0 ? requestAnimationFrame(tick) : 0;
};
function animate(draw: (now: number) => void) {
  drawers.add(draw);
  next ||= requestAnimationFrame(tick);
  onCleanup(() => drawers.delete(draw));
}

const SIZE = { columns: 24, rows: 6 };
/** 1 layer of a film: the film of its script, or 1 colour. */
interface Part { film: Film | undefined; isWhite: boolean; colour: readonly number[]; join: Layer["join"]; level: number }
/** Joins the value of a layer with the value below it, as the engine does. */
const joined = (join: Layer["join"], below: number, value: number, level: number) => (join === "Mask" ? below * (1 - level + (level * value) / 255) : join === "Add" ? Math.min(255, below + level * value) : join === "Subtract" ? Math.max(0, below - level * value) : level * value);

function FilmPicture(props: { parts: readonly Part[]; isSeen: boolean }) {
  let canvas: HTMLCanvasElement | undefined;
  onMount(() => {
    const context = canvas!.getContext("2d")!;
    const image = context.createImageData(SIZE.columns, SIZE.rows);
    image.data.fill(255);
    let shown = "";
    animate((now) => {
      if (!props.isSeen) return;
      const frames = props.parts.map(({ film }) => (film ? Math.floor((now / 1000) * film.rate) % (film.pictures.length / (film.columns * film.rows * 3)) : 0));
      const key = frames.join();
      if (key === shown && frames.some((_, at) => props.parts[at]!.film)) return;
      shown = key;
      for (let cell = 0; cell < SIZE.columns * SIZE.rows; cell++) for (let part = 0; part < 3; part++) {
        image.data[cell * 4 + part] = props.parts.reduce((below, { film, isWhite, colour, join, level }, at) => {
          const first = (frames[at]! * SIZE.columns * SIZE.rows + cell) * 3;
          // The engine draws each film in the first colours. In white, it shows how bright each cell is.
          const value = !film ? colour[part]! : isWhite ? Math.max(film.pictures[first]!, film.pictures[first + 1]!, film.pictures[first + 2]!) : film.pictures[first + part]!;
          return joined(at === 0 ? "Normal" : join, below, value, level / 100);
        }, 0);
      }
      context.putImageData(image, 0, 0);
    });
  });
  return <canvas ref={(element) => { canvas = element; }} width={SIZE.columns} height={SIZE.rows} />;
}

/** The way of the head for each movement, in a box of 100 x 40. */
const WAYS: Record<MoveShape, string> = {
  Circle: "M50 6a14 14 0 1 1-.01 0z", Eight: "M50 20c10-14 26-14 26 0s-16 14-26 0-26-14-26 0 16 14 26 0z", Line: "M24 20h52h-52z", Line2: "M34 32l32-24l-32 24z",
  Diamond: "M50 5l22 15-22 15-22-15z", Square: "M34 7h32v26h-32z", SquareChoppy: "M34 7h32v26h-32z", SquareTrue: "M34 7h32v26h-32z", Leaf: "M28 32c0-18 18-26 44-24c0 18-18 26-44 24z",
};
const HEADS = [0, 1, 2];
function Way(props: { shape: MoveShape }) {
  const way = () => WAYS[props.shape];
  return (
    <svg viewBox="0 0 100 40" aria-hidden="true">
      <path d={way()} />
      {HEADS.map((head) => <circle r="2.5"><animateMotion dur="4s" begin={`${-head * 1.3}s`} repeatCount="indefinite" path={way()} calcMode={props.shape === "SquareChoppy" ? "discrete" : "linear"} /></circle>)}
    </svg>
  );
}

/** The moving picture of layers, the lowest one first. A script draws to an example of music, and only while the picture is in view. */
export function FxFilm(props: { layers: readonly Pick<Layer, "draws" | "colours" | "join" | "level" | "on">[] }) {
  const { film } = useFabric().part(createFx);
  let box: HTMLElement | undefined;
  const [isSeen, setSeen] = createSignal(false);
  const [wasSeen, setWasSeen] = createSignal(false);
  onMount(() => {
    const seen = new IntersectionObserver((entries) => { const is = entries.at(-1)!.isIntersecting; setSeen(is); if (is) setWasSeen(true); });
    seen.observe(box!);
    onCleanup(() => seen.disconnect());
  });
  const pictures = createMemo(() => props.layers.filter((layer) => layer.on && !moveOf(layer)));
  const files = createMemo(() => pictures().map(fileOf), undefined, { equals: (was, now) => was.join() === now.join() });
  const [films] = createResource(() => (wasSeen() ? files() : undefined), (all) => Promise.all(all.map((file) => (file ? film(file) : Promise.resolve(undefined)))));
  const parts = (): Part[] => pictures().map(({ colours: [first], join, level }, at) => ({ film: films()?.[at], isWhite: first !== undefined && first.red === 100 && first.green === 100 && first.blue === 100, colour: first ? [first.red, first.green, first.blue].map((part) => part * 2.55) : [0, 0, 0], join, level }));
  const way = () => { const [move] = props.layers.flatMap((layer) => moveOf(layer) ?? []); return pictures().length === 0 ? move?.shape : undefined; };
  return (
    <i class="x-film" ref={(element) => { box = element; }} data-drawn={films() ? "" : undefined}>
      <Show when={way()}>{(shape) => <Way shape={shape()} />}</Show>
      <Show when={pictures().length > 0 && films()}><FilmPicture parts={parts()} isSeen={isSeen()} /></Show>
    </i>
  );
}
