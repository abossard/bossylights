import { createMemo, For, Match, onCleanup, onMount, Show, Switch } from "solid-js";
import { createDrag } from "../fabric/drag";
import { useInside } from "../fabric/store";
import { type Cell, createShow, isAt, type Stack } from "../fabric/today-show";
import { View } from "../fabric/View";
import type { GridCell } from "../engine-api";
import { Button, Fader, Field, Picker } from "../kit/index";
import { cellUnder, createCarried } from "./carried";
import { fillPage } from "./show-actions";
import { StackPicture } from "./StackPicture";
import { Steps } from "./Steps";

const placeOf = ([column, row]: GridCell, columns = 1, rows = 1) => ({ "grid-area": `${row} / ${column} / span ${rows} / span ${columns}` });
const keyOf = (cell: GridCell) => cell.join(" ");

/** The name of a new cue stack, or the new name of one. Enter takes it. */
function Name(props: { label: string; value: string; onName: (name: string) => void; onEnd: () => void }) {
  let box: HTMLInputElement | undefined;
  onMount(() => { box!.focus(); box!.select(); });
  const key = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.stopPropagation();
    if (event.key === "Enter") props.onName(box!.value.trim());
    else props.onEnd();
  };
  return <input ref={(element) => { box = element; }} class="s-name" aria-label={props.label} placeholder="Name" value={props.value} onKeyDown={key} onBlur={() => props.onEnd()} onPointerDown={(event) => event.stopPropagation()} />;
}

/** What the button says under its name. */
function useSays() {
  const { runsOf } = useInside().part(createShow);
  return ({ id, cues }: Stack, { playback, press, start }: Cell) => {
    const now = runsOf(id);
    if (now?.waits) return `Starts on the next ${start === "Bar" ? "bar" : "beat"}`;
    return [cues > 1 && (now?.cue === undefined ? `${cues} cues` : `Cue ${now.cue} of ${cues}`), playback === "Button" && press === "Flash" && "Flash"].filter(Boolean).join(" · ");
  };
}

/** A drag that moves a cell of the page. */
function useLift() {
  const { part, guarded } = useInside();
  const show = part(createShow);
  const { setCarried } = part(createCarried);
  const drag = createDrag(guarded);
  onCleanup(drag.cancel);
  return (event: PointerEvent, of: Cell) => {
    const from = cellUnder(event);
    const [column, row] = of.cell;
    /** The first cell of the button, when the mouse keeps its place on it. */
    const to = (now: PointerEvent): GridCell | undefined => { const under = cellUnder(now); return from && under && [Math.max(1, column + under[0] - from[0]), Math.max(1, row + under[1] - from[1])]; };
    let last = event;
    const end = () => setCarried(undefined);
    drag.start(event, {
      onMove: (now) => { last = now; setCarried({ name: show.nameOf(of), stack: of.stack, columns: of.columns, rows: of.rows, x: now.clientX, y: now.clientY, to: to(now) }); },
      onDrop: () => { end(); const at = to(last); if (at && !isAt(at, of.cell)) void show.move(of, at); },
      onCancel: end,
    });
  };
}

/** A button or a fader of a cue stack. A press plays it at once, and a right press only selects it. While he edits the page, no press plays, and a drag moves it. */
function StackCell(props: { of: Cell; stack: Stack }) {
  const { part, guarded } = useInside();
  const show = part(createShow);
  const says = useSays();
  const lift = useLift();
  const id = () => props.of.id;
  const runs = () => show.runsOf(props.stack.id);
  const isFader = () => props.of.playback === "Fader";
  const release = () => show.release(id());
  onCleanup(release);
  const down = guarded((event: PointerEvent & { currentTarget: HTMLElement }) => {
    const moved = show.moving();
    if (moved !== undefined && event.button === 0) return void show.move(moved, props.of.cell);
    if (event.button === 2 || show.isEditing()) {
      show.choose({ cell: id() });
      return lift(event, props.of);
    }
    if (event.button !== 0 || isFader()) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    show.press(props.of);
  });
  // The keys: Enter goes down and comes up as the mouse does.
  const key = (event: KeyboardEvent) => { if (event.key === "Enter" && !event.repeat && !show.isEditing() && !isFader()) show.press(props.of); };
  return (
    <div class="s-cell" role="option" aria-label={props.stack.name} aria-selected={show.cell()?.id === id()} aria-checked={runs() !== undefined} tabindex={isFader() ? undefined : -1} title={props.stack.name} data-cell={keyOf(props.of.cell)} data-kind={isFader() ? "fader" : "button"} data-on={runs() ? "" : undefined} data-waits={runs()?.waits ? "" : undefined} data-tall={isFader() && props.of.rows > props.of.columns ? "" : undefined}
      style={placeOf(props.of.cell, props.of.columns, props.of.rows)} onPointerDown={down} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release} onKeyDown={key} onKeyUp={(event) => event.key === "Enter" && release()} onBlur={release}>
      <StackPicture stack={props.stack.id} />
      <Show when={isFader()} fallback={<Show when={show.naming() !== id()}><span class="s-label"><b>{props.stack.name}</b><small>{show.moving()?.id === id() ? "Press another cell" : says(props.stack, props.of)}</small></span></Show>}>
        <div class="s-fader" inert={show.isEditing()}><Fader across={props.of.rows <= props.of.columns} label={props.stack.name} most={100} value={show.levelOf(props.stack.id)} onChange={(percent) => void show.setLevel(props.stack.id, percent)} /></div>
      </Show>
      <Show when={show.naming() === id()}><Name label="Name of the cue stack" value={props.stack.name} onName={(name) => { show.setNaming(undefined); void show.rename(props.stack.id, name); }} onEnd={() => show.setNaming(undefined)} /></Show>
    </div>
  );
}

/** A control of the page that is no cue stack. */
function ControlCell(props: { of: Cell }) {
  const { act, live, part } = useInside();
  const show = part(createShow);
  const lift = useLift();
  const isChosen = () => show.cell()?.id === props.of.id;
  const control = () => props.of.control;
  const deed = () => { const now = control(); return typeof now === "object" && "Do" in now ? now.Do : undefined; };
  const master = () => { const now = control(); return typeof now === "object" && "GroupMaster" in now ? now.GroupMaster.group : undefined; };
  const speedOf = () => { const now = control(); return typeof now === "object" && "Speed" in now ? show.stackOf(now.Speed.stack) : undefined; };
  const select = (event: PointerEvent) => {
    const moved = show.moving();
    if (moved !== undefined && event.button === 0) return void show.move(moved, props.of.cell);
    if (event.button !== 2 && !show.isEditing()) return;
    show.choose({ cell: props.of.id });
    lift(event, props.of);
  };
  return (
    <div class="s-cell" role="group" aria-label="Control" data-cell={keyOf(props.of.cell)} data-kind="control" data-chosen={isChosen() ? "" : undefined} style={placeOf(props.of.cell, props.of.columns, props.of.rows)} onPointerDown={select}>
      <div class="s-control" inert={show.isEditing()}>
        <Switch fallback={<span class="s-label"><b>{show.nameOf(props.of)}</b></span>}>
          <Match when={control() === "TapTempo"}><Button label="Tap" says="Tap" sub={`${live().tempo} BPM`} onPress={() => act("Tap")} /></Match>
          <Match when={deed()}>{(does) => <Button label={show.nameOf(props.of)} sub={typeof does() === "object" ? "Select" : undefined} onPress={() => void show.run(does())} />}</Match>
          <Match when={master()}>{(group) => <Fader across={props.of.rows <= props.of.columns} label={group()} most={100} value={show.masterOf(group())} onChange={(percent) => void show.setMaster(group(), percent)} />}</Match>
          <Match when={speedOf()}>{(stack) => <Picker kind="segments" label={`Speed of ${stack().name}`} options={["Half", "Normal", "Double"].map((name) => ({ name }))} picked={stack().speed} onPick={(speed) => void show.set(stack(), { speed: speed as Stack["speed"] })} />}</Match>
        </Switch>
      </div>
    </div>
  );
}

/** A free cell. A press on it opens the name of a new cue stack, or puts down what he moves. */
function FreeCell(props: { cell: GridCell }) {
  const show = useInside().part(createShow);
  const isChosen = () => { const at = show.free(); return at !== undefined && isAt(at, props.cell); };
  const choose = () => show.choose({ page: show.page()!.id, at: props.cell });
  const down = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const moved = show.moving();
    if (moved === undefined) choose();
    else void show.move(moved, props.cell);
  };
  return (
    <div class="s-cell" role="option" aria-label={`Free cell, column ${props.cell[0]}, row ${props.cell[1]}`} aria-selected={isChosen()} tabindex={-1} data-cell={keyOf(props.cell)} data-kind="free" style={placeOf(props.cell)} onPointerDown={down} onKeyDown={(event) => event.key === "Enter" && choose()}>
      <Show when={isChosen() && !show.isEditing()}><Name label="Name of a new cue stack" value="" onName={(name) => void show.addStack(name, props.cell)} onEnd={() => isChosen() && show.choose(undefined)} /></Show>
    </div>
  );
}

/** The page of buttons, faders and controls. */
export function Page() {
  const desk = useInside();
  const { part } = desk;
  const show = part(createShow);
  const { carried } = part(createCarried);
  const { page, isEditing } = show;
  const size = () => ({ columns: page()?.columns ?? 8, rows: page()?.rows ?? 8 });
  // For the drawing only: where nothing is drawn, there is a free cell. The engine says whether something can go there.
  const free = createMemo<readonly GridCell[]>((was) => {
    const taken = new Set([...show.here().flatMap(({ cell: [column, row], columns, rows }) => { return Array.from({ length: columns * rows }, (_, at) => keyOf([column + (at % columns), row + Math.floor(at / columns)])); })]);
    const known = new Map(was.map((cell) => [keyOf(cell), cell]));
    const { columns, rows } = size();
    return Array.from({ length: columns * rows }, (_, at): GridCell => [1 + (at % columns), 1 + Math.floor(at / columns)]).filter((cell) => !taken.has(keyOf(cell))).map((cell) => known.get(keyOf(cell)) ?? cell);
  }, []);
  const byName = (name: string) => show.pages().findIndex((each) => each.name === name) + 1;
  return (
    <View name={isEditing() ? "Edit page" : "Page"} reading={isEditing() ? "A press selects and does not play. Drag a button to move it." : ""} tools={<Button local label={isEditing() ? "Done" : "Edit page"} filled={isEditing()} onPress={() => show.setEditing(!isEditing())} />}>
      <div class="s-page">
        <div class="s-pages">
          <Picker kind="tabs" label="Page" options={show.pages().map(({ name }) => ({ name }))} picked={page()?.name ?? ""} after={{ label: "Add page", onPress: () => void show.addPage() }} onPick={(name) => show.showPage(byName(name))} />
          <Show when={isEditing() && page()}>
            {(now) => (
              <div class="s-page-set">
                <Field kind="text" label="Name" value={now().name} onText={(name) => void show.renamePage(name)} />
                <Steps label="Columns" value={now().columns} onStep={(columns) => void show.setPageSize(columns, now().rows)} />
                <Steps label="Rows" value={now().rows} onStep={(rows) => void show.setPageSize(now().columns, rows)} />
                <Button local label="Remove page" onPress={() => void show.removePage()} />
              </div>
            )}
          </Show>
        </div>
        <div class="s-grid" role="listbox" aria-label={page()?.name} data-editing={isEditing() ? "" : undefined} style={{ "--columns": size().columns, "--rows": size().rows }} onContextMenu={(event) => event.preventDefault()}>
          <For each={free()}>{(cell) => <FreeCell cell={cell} />}</For>
          <For each={show.here()}>{(cell) => <Show when={show.stackOf(cell.stack)} fallback={<ControlCell of={cell} />}>{(stack) => <StackCell of={cell} stack={stack()} />}</Show>}</For>
          <Show when={page() && show.here().length === 0 && !carried() && !show.free()}>
            <div class="s-first"><Button label="Fill the page" says="Fill the page" onPress={() => fillPage(desk)} /><p>Adds buttons with the colours, movements, FX and gobos of your fixtures. Or drag a thing from the Library to a cell.</p></div>
          </Show>
          <Show when={carried()?.to}>{(to) => <div class="s-drop" style={placeOf(to(), carried()?.columns, carried()?.rows)} />}</Show>
        </div>
        <Show when={carried()}>{(now) => <div class="s-carried" style={{ left: `${now().x}px`, top: `${now().y}px` }}><Show when={now().stack}>{(stack) => <StackPicture stack={stack()} />}</Show><b>{now().name}</b></div>}</Show>
      </div>
    </View>
  );
}
