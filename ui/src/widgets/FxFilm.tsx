import { createResource, createSignal, onCleanup, onMount, Show } from "solid-js";
import { useFabric } from "../fabric/store";
import { createFx, type Film, type Move, type Pattern } from "../fabric/today-fx";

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

function FilmPicture(props: { film: Film; isSeen: boolean }) {
  let canvas: HTMLCanvasElement | undefined;
  onMount(() => {
    const context = canvas!.getContext("2d")!;
    const { columns, rows, rate, pictures } = props.film;
    const image = context.createImageData(columns, rows);
    image.data.fill(255);
    const size = columns * rows * 3;
    let shown = -1;
    animate((now) => {
      const at = Math.floor((now / 1000) * rate) % (pictures.length / size);
      if (!props.isSeen || at === shown) return;
      shown = at;
      for (let from = at * size, to = 0; to < image.data.length; to += 4) for (let part = 0; part < 3; part++) image.data[to + part] = pictures[from++]!;
      context.putImageData(image, 0, 0);
    });
  });
  return <canvas ref={(element) => { canvas = element; }} width={props.film.columns} height={props.film.rows} />;
}

/** The way of the head for each movement, in a box of 100 x 40. */
const WAYS: Record<Move["shape"], string> = {
  Circle: "M50 6a14 14 0 1 1-.01 0z", Eight: "M50 20c10-14 26-14 26 0s-16 14-26 0-26-14-26 0 16 14 26 0z", Line: "M24 20h52h-52z", Line2: "M34 32l32-24l-32 24z",
  Diamond: "M50 5l22 15-22 15-22-15z", Square: "M34 7h32v26h-32z", SquareChoppy: "M34 7h32v26h-32z", SquareTrue: "M34 7h32v26h-32z", Leaf: "M28 32c0-18 18-26 44-24c0 18-18 26-44 24z",
};
const HEADS = [0, 1, 2];
function Way(props: { shape: Move["shape"] }) {
  const way = () => WAYS[props.shape];
  return (
    <svg viewBox="0 0 100 40" aria-hidden="true">
      <path d={way()} />
      {HEADS.map((head) => <circle r="2.5"><animateMotion dur="4s" begin={`${-head * 1.3}s`} repeatCount="indefinite" path={way()} calcMode={props.shape === "SquareChoppy" ? "discrete" : "linear"} /></circle>)}
    </svg>
  );
}

/** The moving picture of a pattern. A script draws to an example of music, and only while the picture is in view. */
export function FxFilm(props: { pattern: Pattern; colour?: string }) {
  const { film } = useFabric().part(createFx);
  let box: HTMLElement | undefined;
  const [isSeen, setSeen] = createSignal(false);
  const [wasSeen, setWasSeen] = createSignal(false);
  onMount(() => {
    const seen = new IntersectionObserver((entries) => { const is = entries.at(-1)!.isIntersecting; setSeen(is); if (is) setWasSeen(true); });
    seen.observe(box!);
    onCleanup(() => seen.disconnect());
  });
  const script = () => { const { pattern } = props; return typeof pattern === "object" && "script" in pattern ? pattern.script : undefined; };
  const [drawn] = createResource(() => (wasSeen() ? script()?.file : undefined), film);
  const shape = () => { const { pattern } = props; return typeof pattern === "object" && "shape" in pattern ? pattern.shape : undefined; };
  return (
    <i class="x-film" ref={(element) => { box = element; }} data-drawn={drawn() ? "" : undefined} style={props.pattern === "One colour" ? { background: props.colour ?? "#f00" } : undefined}>
      <Show when={shape()}>{(way) => <Way shape={way()} />}</Show>
      <Show keyed when={script() && drawn()}>{(now) => <FilmPicture film={now} isSeen={isSeen()} />}</Show>
    </i>
  );
}
