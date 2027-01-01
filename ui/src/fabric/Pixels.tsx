import { createEffect, createMemo, createSignal, For, onCleanup, onMount, type JSX } from "solid-js";
import { Button } from "../kit/index";
import { useFabric, type Board } from "./store";
import { pixelAt } from "./things";

const DARK = 6;

/** The pixels of a panel. A drag selects them, and then each value goes only to these. */
export function Pixels(props: { of: Board }): JSX.Element {
  const { light, pixels: { picked, pick } } = useFabric();
  const { lights } = light();
  const [size, setSize] = createSignal({ wide: 0, high: 0 });
  let canvas: HTMLCanvasElement | undefined;
  const count = () => props.of.columns * props.of.rows;
  const all = createMemo(() => Array.from({ length: count() }, (_, at) => { const [column, row] = [at % props.of.columns, Math.floor(at / props.of.columns)]; return { column, row, pixel: pixelAt(column, row) }; }));
  const those = (isIn: (at: { column: number; row: number; pixel: number }) => boolean) => all().filter(isIn).map(({ pixel }) => pixel);
  const half = () => props.of.columns / 2;
  /** The 1st, 3rd, 5th … of the rows that have selected pixels, or of all rows when no pixel is selected. */
  const oddRows = () => {
    const marked = new Set(picked());
    const of = all().filter(({ pixel }) => marked.size === 0 || marked.has(pixel));
    const kept = new Set([...new Set(of.map(({ row }) => row))].filter((_, at) => at % 2 === 0));
    return of.filter(({ row }) => kept.has(row)).map(({ pixel }) => pixel);
  };
  const tools = (): readonly (readonly [string, () => readonly number[]])[] => [
    ["All", () => []],
    ["Left half", () => those(({ column }) => column < half())],
    ["Right half", () => those(({ column }) => column >= half())],
    ["Odd", () => (picked().length > 0 ? picked().filter((_, at) => at % 2 === 0) : those(({ column }) => column % 2 === 0))],
    ...(props.of.rows > 1 ? [["Odd rows", oddRows] as const] : []),
    ["Invert", () => { const was = new Set(picked()); return those(({ pixel }) => !was.has(pixel)); }],
  ];

  onMount(() => {
    const sizes = new ResizeObserver(() => setSize({ wide: canvas!.clientWidth, high: canvas!.clientHeight }));
    sizes.observe(canvas!);
    onCleanup(() => sizes.disconnect());
  });
  createEffect(() => {
    const [{ wide, high }, { columns, rows }, rgb] = [size(), props.of, lights().get(props.of.fixture)?.stage.rgb];
    const marked = new Set(picked());
    const scale = Math.min(2, devicePixelRatio);
    Object.assign(canvas!, { width: Math.round(wide * scale), height: Math.round(high * scale) });
    const [context, style] = [canvas!.getContext("2d")!, getComputedStyle(canvas!)];
    context.scale(scale, scale);
    const [across, down] = [wide / columns, high / rows];
    context.strokeStyle = style.color;
    context.lineWidth = 1.5;
    for (const [at, { column, row, pixel }] of all().entries()) {
      const [x, y] = [column * across, row * down];
      const own = rgb?.length === count() * 3 ? rgb.slice(at * 3, at * 3 + 3) : [];
      context.fillStyle = Math.max(0, ...own) < DARK ? style.getPropertyValue("--s1") : `rgb(${own.join(" ")})`;
      context.fillRect(x + 0.5, y + 0.5, across - 1, down - 1);
      if (marked.has(pixel)) context.strokeRect(x + 1.25, y + 1.25, across - 2.5, down - 2.5);
    }
  });

  /** Selects the rectangle of a drag. With Shift or Command it comes to the pixels from before. */
  const start = (event: PointerEvent) => {
    const { columns, rows } = props.of;
    const cellAt = ({ clientX, clientY }: PointerEvent) => {
      const box = canvas!.getBoundingClientRect();
      const within = (part: number, most: number) => Math.max(0, Math.min(most - 1, Math.floor(part * most)));
      return { column: within((clientX - box.left) / box.width, columns), row: within((clientY - box.top) / box.height, rows) };
    };
    const [from, was] = [cellAt(event), event.shiftKey || event.metaKey ? picked() : []];
    const move = (now: PointerEvent) => {
      const to = cellAt(now);
      const isBetween = (at: number, one: number, other: number) => at >= Math.min(one, other) && at <= Math.max(one, other);
      pick([...new Set([...was, ...those(({ column, row }) => isBetween(column, from.column, to.column) && isBetween(row, from.row, to.row))])].sort((a, b) => a - b));
    };
    canvas!.setPointerCapture(event.pointerId);
    const ends = new AbortController();
    canvas!.addEventListener("pointermove", move, ends);
    for (const end of ["pointerup", "pointercancel"] as const) canvas!.addEventListener(end, () => ends.abort(), ends);
    move(event);
  };
  return (
    <section class="f-pixels" aria-label="Pixels">
      <header>
        <h3>Pixels</h3>
        <For each={tools()}>{([label, parts]) => <Button local label={label} onPress={() => pick(parts())} />}</For>
        <output>{picked().length > 0 ? `${picked().length} of ${count()}` : `All ${count()}`}</output>
      </header>
      <canvas ref={(element) => { canvas = element; }} role="img" aria-label="Drag over the pixels to select them" style={{ "--dots": props.of.rows }} onPointerDown={start} />
    </section>
  );
}
