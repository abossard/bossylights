import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { emptyCanvas } from "../canvas";
import type { Body, StageLight } from "../engine-api";
import { refsOf } from "../fabric/cue-lines";
import { createDrag } from "../fabric/drag";
import { cellsOf, fileOf, type Light } from "../fabric/fx";
import { useFabric, useInside } from "../fabric/store";
import { ALL } from "../fabric/things";
import { createFx } from "../fabric/today-fx";
import { View } from "../fabric/View";
import { Button, Empty, Field, InPlace, named, Picker } from "../kit/index";
import { nameFault } from "../refusals";
import { FxFilm } from "./FxFilm";
import "./fx.css";
import { counted } from "../counted.ts";

/** 1 lamp of the picture: its colour, its name, the number that stands for a name with no room, and where its head points when it can turn. */
interface Lamp { name: string; number: string; light: Light; rgb: readonly number[]; aim: readonly [pan: number, tilt: number] | undefined }
interface Panel { columns: number; rows: number; rgb: readonly number[]; isMatrix: boolean }
const DARK = "#1c1916";
/** A fixture with more lights is a panel in the picture, and the lights of the others are lamps. */
const WALL = 32;
/** The height of the names in the picture, and of the least row of lamps that has a name. */
const LETTERS = 11, ROW = 2 * LETTERS + 2;
const css = (rgb: readonly number[]) => `rgb(${rgb.join()})`;
const isLit = (rgb: readonly number[]) => rgb.some((part) => part > 0);
/** The degrees from the middle to the edge of the box in which the heads move. */
const PAN = 270, TILT = 135;

/** A matrix keeps its form, as in the Rig. The cells of bars can be up to 3 times as long as they are wide, so that a thin bar shows. */
function paintPanel(context: CanvasRenderingContext2D, { columns, rows, rgb, isMatrix }: Panel, [x, y, wide, high]: readonly number[]) {
  const fit = Math.min(wide! / columns, high! / rows);
  const side = isMatrix ? fit : Math.min(wide! / columns, Math.max(high! / rows / 3, fit));
  const [across, down] = isMatrix ? [side, side] : [Math.min(wide! / columns, side * 3), Math.min(high! / rows, side * 3)];
  const [left, top] = [x! + (wide! - across * columns) / 2, y! + (high! - down * rows) / 2];
  const gap = Math.min(across, down) > 4 ? 1 : 0;
  for (let cell = 0; cell < columns * rows; cell++) {
    const colour = rgb.slice(cell * 3, cell * 3 + 3);
    context.fillStyle = isLit(colour) ? css(colour) : DARK;
    context.fillRect(left + (cell % columns) * across, top + Math.floor(cell / columns) * down, across - gap, down - gap);
  }
}
/** The rows and columns of the lamps, and the cell of each one. `over`: the cell under the light that he drags. */
interface Board { columns: number; rows: number; cells: readonly number[]; arranges: boolean; over: number | undefined }
/** The space around the picture, in px. */
const EDGE = { x: 20, y: 12 };
function paintLamps(context: CanvasRenderingContext2D, lamps: readonly Lamp[], { columns, rows, cells, arranges, over }: Board, [x, y, wide, high]: readonly number[]) {
  const [across, down] = [wide! / columns, high! / rows];
  if (arranges) for (let cell = 0; cell < columns * rows; cell++) {
    context.strokeStyle = cell === over ? "#f4efe6" : "#3a352f";
    context.lineWidth = cell === over ? 2 : 1;
    context.strokeRect(x! + (cell % columns) * across + 1, y! + Math.floor(cell / columns) * down + 1, across - 2, down - 2);
  }
  context.lineWidth = 1;
  /** The line that a name needs below its lamp. A row with no room for both has no names. */
  const line = LETTERS + 3;
  const isHigh = down >= ROW;
  const radius = Math.max(2, Math.min(across * 0.36, down * 0.32, 60, isHigh ? (down - line) / 2 : down));
  context.textAlign = "center";
  context.font = `600 ${LETTERS}px Archivo, sans-serif`;
  const fits = (text: string) => context.measureText(text).width <= across - 4;
  lamps.forEach(({ name, number, rgb, aim }, index) => {
    const at = cells[index]!;
    const top = y! + Math.floor(at / columns) * down;
    const [cx, cy] = [x! + ((at % columns) + 0.5) * across, top + Math.min(0.45 * down, isHigh ? down - line - radius : down)];
    context.beginPath();
    context.arc(cx, cy, radius, 0, 2 * Math.PI);
    context.fillStyle = isLit(rgb) ? css(rgb) : DARK;
    context.strokeStyle = "#756e62";
    context.shadowColor = css(rgb);
    context.shadowBlur = isLit(rgb) ? 12 : 0;
    context.fill();
    context.shadowBlur = 0;
    context.stroke();
    if (aim) {
      const [pan, tilt] = [Math.max(-1, Math.min(1, aim[0] / PAN)), Math.max(-1, Math.min(1, aim[1] / TILT))];
      context.beginPath();
      context.arc(cx + pan * radius, cy - tilt * radius, Math.max(2, radius / 9), 0, 2 * Math.PI);
      context.fillStyle = "#f4efe6";
      context.fill();
    }
    const text = [name, number].find(fits);
    if (isHigh && text !== undefined) { context.fillStyle = "#c4bbad"; context.fillText(text, cx, Math.min(cy + radius + line, top + down - 2)); }
  });
}

/** The light of the FX on the selected fixtures. While the FX plays live on them, it is their light in the output. Else the engine calculates it as if nothing else plays. */
export function FxPreview() {
  const { all, fixturesOf, goTo, guarded, part, watch } = useInside();
  const { choose, elsewhere, fx, grid, isLive, isNaming, isStored, name, placeLight, rename, scripts, select, setGrid, setLive, setNaming, stopOn, topic, typedName, whom } = part(createFx);
  const { bodies, lights: output } = useFabric().light();
  const answer = watch(topic, "fx");
  const light = createMemo(() => { const now = answer(); return now && "Light" in now ? now.Light.at[0] : undefined; });
  const fixtures = createMemo(() => new Map(all("Fixture").map((fixture) => [fixture.id, fixture])));
  const lights = createMemo((): ReadonlyMap<number, StageLight> => (isLive()
    ? new Map([...output()].map(([id, { stage }]) => [id, stage]))
    : new Map(light()?.fixtures.map((each) => [each.fixture, each]))));
  /** Each fixture of these, 1 time. */
  const fixturesIn = (refs: readonly { kind: string; id: number }[]) => [...new Set(refs.flatMap(({ kind, id }) => (kind === "Group" ? fixturesOf(id) : [id])))];
  /** The fixtures in their order, and the columns of their grid. */
  const [isArranging, setArranging] = createSignal(false);
  const shape = createMemo(() => {
    const now = grid();
    return { ids: fixturesIn(whom()), columns: now && now.rows > 1 ? now.columns : undefined };
  });
  const shown = createMemo(() => {
    const of = new Map<number, Body>(bodies().map((body) => [body.fixture, body]));
    const panels: Panel[] = [];
    const lamps: Lamp[] = [];
    for (const id of shape().ids) {
      const body = of.get(id);
      const now: StageLight | undefined = lights().get(id);
      const heads = body?.heads ?? 1;
      const rgb = now?.rgb ?? Array<number>(heads * 3).fill(0);
      if (body?.columns && (heads > WALL || (heads > 1 && body.columns === heads))) {
        const rows = Math.ceil(heads / body.columns);
        const last = panels.at(-1);
        // Bars with 1 length lie below each other, with no gap.
        if (last && rows === 1 && last.columns === body.columns) panels.splice(-1, 1, { ...last, rows: last.rows + 1, rgb: [...last.rgb, ...rgb] });
        else panels.push({ columns: body.columns, rows, rgb, isMatrix: rows > 1 });
      }
      else for (let head = 0; head < Math.max(1, rgb.length / 3); head++) {
        const aim = now?.heads[head];
        const { name = "", number = id } = fixtures().get(id) ?? {};
        lamps.push({ light: heads > 1 ? { kind: "Fixture", id, part: head + 1 } : { kind: "Fixture", id }, name: heads > 1 ? `${name} ${head + 1}` : name, number: heads > 1 ? `${number}.${head + 1}` : `${number}`, rgb: rgb.slice(head * 3, head * 3 + 3), aim: body?.form === "Mover" && aim ? [aim.pan, aim.tilt] : undefined });
      }
    }
    return { panels, lamps, columns: panels.length === 0 && shape().columns ? shape().columns! : Math.max(1, Math.min(lamps.length, 24)) };
  });
  /** A panel has its own rows and columns. A memo, because the buttons read it: a new light does not draw them again. */
  const canArrange = createMemo(() => shown().panels.length === 0 && shown().lamps.length > 0);
  const reading = () => {
    if (shape().ids.length === 0) return "Example";
    const { lamps, panels: [first, ...more] } = shown();
    const count = lamps.length + [first, ...more].reduce((sum, panel) => sum + (panel ? panel.columns * panel.rows : 0), 0);
    return `${first ? `${first.columns} x ${first.rows}, ` : ""}${counted(count, "light")}`;
  };
  const [over, setOver] = createSignal<number>();
  const board = createMemo((): Board => {
    const { lamps, columns } = shown();
    const cells = cellsOf(lamps.map(({ light: each }) => each), fx().grid);
    return { columns, cells, rows: Math.max(fx().grid?.rows ?? 1, Math.floor(Math.max(0, ...cells) / columns) + 1), arranges: isArranging() && canArrange(), over: over() };
  });
  const drag = createDrag(guarded);
  onCleanup(drag.cancel);
  /** In Arrange, a drag takes a light to another cell. */
  const down = (event: PointerEvent) => {
    const { arranges, columns, rows, cells } = board();
    if (!arranges || event.button !== 0) return;
    const at = canvas!.getBoundingClientRect();
    const cellAt = ({ clientX, clientY }: PointerEvent) => {
      const [column, row] = [Math.floor(((clientX - at.left - EDGE.x) / (at.width - 2 * EDGE.x)) * columns), Math.floor(((clientY - at.top - EDGE.y) / (at.height - 2 * EDGE.y)) * rows)];
      return column >= 0 && column < columns && row >= 0 && row < rows ? row * columns + column : undefined;
    };
    const from = cells.indexOf(cellAt(event) ?? -1);
    if (from < 0) return;
    drag.start(event, {
      onMove: (now) => setOver(cellAt(now)),
      onDrop: () => { const to = over(); setOver(undefined); if (to !== undefined && to !== cells[from]) placeLight(shown().lamps.map(({ light: each }) => each), from, to, { columns, rows }); },
      onCancel: () => setOver(undefined),
    });
  };
  let box: HTMLDivElement | undefined, canvas: HTMLCanvasElement | undefined;
  const [size, setSize] = createSignal({ wide: 0, high: 0 });
  onMount(() => {
    const resized = new ResizeObserver(() => setSize({ wide: box!.clientWidth, high: box!.clientHeight }));
    resized.observe(box!);
    onCleanup(() => resized.disconnect());
    let next = 0;
    // 1 painting in each frame, however many messages bring light, as in the Rig.
    const draw = () => {
      next = 0;
      const { wide, high } = size();
      const { panels, lamps } = shown();
      const scale = Math.min(2, devicePixelRatio);
      const context = emptyCanvas(canvas!, Math.round(wide * scale), Math.round(high * scale));
      context.scale(scale, scale);
      const parts = panels.length * 2 + (lamps.length > 0 ? 1 : 0);
      const inner = high - 2 * EDGE.y;
      /** The lamps take the height that their names need, at most half of the picture, and the panels take the rest. */
      const below = lamps.length > 0 ? Math.max(inner / Math.max(1, parts), Math.min(inner / 2, board().rows * ROW)) : 0;
      const each = (inner - below) / Math.max(1, panels.length);
      panels.forEach((panel, at) => paintPanel(context, panel, [EDGE.x, EDGE.y + at * each, wide - 2 * EDGE.x, each - 8]));
      if (lamps.length > 0) paintLamps(context, lamps, board(), [EDGE.x, EDGE.y + panels.length * each, wide - 2 * EDGE.x, below]);
    };
    createEffect(on([size, shown, board], () => { next ||= requestAnimationFrame(draw); }));
    onCleanup(() => cancelAnimationFrame(next));
  });
  /** All, each group, and each fixture that has light. */
  const places = createMemo(() => {
    const groups = [{ name: "All", ref: ALL }, ...all("Group").map(({ id, name: label }) => ({ name: label, ref: { kind: "Group", id } as const }))];
    const taken = new Set(groups.map((place) => place.name));
    const lit = new Set(bodies().filter(({ heads }) => heads > 0).map(({ fixture }) => fixture));
    const single = all("Fixture").filter(({ id }) => lit.has(id)).map(({ id, name: label, number }) => ({ name: taken.has(label) ? `${number} ${label}` : label, ref: { kind: "Fixture", id } as const }));
    return [...groups, ...single];
  });
  const nameFor = (refs: readonly { kind: string; id: number }[]) => {
    const [first, ...more] = refs;
    if (!first) return "";
    if (more.length > 0) return `${fixturesIn(refs).length} fixtures`;
    return places().find(({ ref }) => ref.kind === first.kind && ref.id === first.id)?.name ?? fixtures().get(first.id)?.name ?? "";
  };
  const selected = () => nameFor(whom());
  const options = () => { const names = places().map((place) => place.name); return named(names.includes(selected()) ? names : [selected(), ...names]); };
  const { io } = useFabric();
  /** With no audio input, the engine gives a preview an example of music. */
  const isExample = () => !isLive() && !io.audio()?.chosen && fx().layers.some((layer) => scripts().some(({ file, music }) => music && file === fileOf(layer)));
  const fault = () => light()?.scripts.some(({ shows }) => shows !== "Waits");
  return (
    <View name="FX preview" reading={reading()} tools={<>
      <Picker kind="list" label="For" options={options()} picked={selected()} onPick={(label) => { const to = places().find((place) => place.name === label); if (to) choose(to.ref); }} />
      <Button kind="toggle" local label="Arrange" state={isArranging() ? "on" : "off"} {...(canArrange() ? {} : { off: { by: "x-arrange" } })} onPress={() => setArranging(!isArranging())} />
      <Button kind="toggle" label={isLive() ? "Stop" : "Play live"} colour="manual" state={isLive() ? "on" : "off"} {...(fx().drives.length > 0 ? {} : { off: { by: "x-why" } })} onPress={() => void setLive(!isLive())} />
    </>}>
      <div class="x-preview">
        <div class="x-name">
          <span data-goal="name"><InPlace press label="Name" value={name()} refuse={nameFault} onText={(text) => void rename(text)} open={isNaming()} onDone={() => setNaming(false)} /></span>
          <Show when={!canArrange()}><small id="x-arrange">{shown().panels.length > 0 ? "Pixel panel: fixed" : "Arrange: add fixtures"}</small></Show>
          <small id="x-why">{isStored() && typedName() === undefined ? "Stored" : "Not stored"}</small>
          <Show when={isExample()}><small title="Audio input: none (FX settings)">Simulated music</small></Show>
          <Show when={fault()}><small role="alert">Script: stopped, error</small></Show>
        </div>
        <For each={elsewhere()}>{(row) => {
          const refs = () => refsOf(row.on);
          return (
            <div class="x-name x-elsewhere">
              <Button local label={`Live on ${nameFor(refs())}`} onPress={() => select(refs())} />
              <Button label="Stop" says={`Stop the FX on ${nameFor(refs())}`} colour="manual" onPress={() => void stopOn(row.on)} />
            </div>
          );
        }}</For>
        <Show when={isArranging() && canArrange()}>
          <div class="x-name">
            <Field kind="number" label="Columns" least={1} most={shown().lamps.length} saves="enter or leave" value={`${grid()?.columns ?? shown().lamps.length}`} onText={(text) => void setGrid({ columns: Number(text) }, shown().lamps.length)} />
            <Field kind="number" label="Rows" least={1} most={shown().lamps.length} saves="enter or leave" value={`${grid()?.rows ?? 1}`} onText={(text) => void setGrid({ rows: Number(text) }, shown().lamps.length)} />
            <small>Drag a light to its place.</small>
          </div>
        </Show>
        <div class="x-stage" ref={(element) => { box = element; }} onPointerDown={down}>
          <canvas ref={(element) => { canvas = element; }} role="img" aria-label="Picture of the FX" />
          <Show when={shape().ids.length === 0}><div class="x-example"><FxFilm layers={fx().layers} /><Show when={all("Fixture").length === 0} fallback={<Empty words={`Group ${selected()}: no fixtures`}><Button label="Open Programmer" onPress={() => goTo("channels")} /></Empty>}><Empty words="Fixtures: none"><Button label="Open Patch" onPress={() => goTo("library")} /></Empty></Show></div></Show>
        </div>
      </div>
    </View>
  );
}
