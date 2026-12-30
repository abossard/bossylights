import { createMemo, For, Match, onCleanup, onMount, Show, Switch } from "solid-js";
import { createDrag } from "../fabric/drag";
import { useInside } from "../fabric/store";
import { createShow, isAt, type Stack } from "../fabric/today-show";
import { View } from "../fabric/View";
import type { GridCell } from "../engine-api";
import { Button, Fader, Field, Picker } from "../kit/index";
import type { ExecuteControl } from "../picture";
import { cellUnder, createCarried } from "./carried";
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
  return ({ id, cues, button }: Stack) => {
    const now = runsOf(id);
    if (now?.waits) return `Starts on the next ${button?.start === "Bar" ? "bar" : "beat"}`;
    return [cues > 1 && (now?.cue === undefined ? `${cues} cues` : `Cue ${now.cue} of ${cues}`), button?.playback === "Button" && button.press === "Flash" && "Flash"].filter(Boolean).join(" · ");
  };
}

/** The button or the fader of a cue stack. A press plays it at once, and a right press only selects it. While he edits the page, no press plays, and a drag moves it. */
function StackCell(props: { stack: Stack }) {
  const { part, guarded, say } = useInside();
  const show = part(createShow);
  const { setCarried } = part(createCarried);
  const says = useSays();
  const drag = createDrag(guarded);
  const id = () => props.stack.id;
  const button = () => props.stack.button!;
  const runs = () => show.runsOf(id());
  const isFader = () => button().playback === "Fader";
  const isChosen = () => show.stack()?.id === id();
  const release = () => show.release(id());
  onCleanup(() => { release(); drag.cancel(); });
  const lift = (event: PointerEvent) => {
    const from = cellUnder(event);
    const [column, row] = button().cell;
    /** The first cell of the button, when the mouse keeps its place on it. */
    const to = (now: PointerEvent): GridCell | undefined => { const under = cellUnder(now); return from && under && [Math.max(1, column + under[0] - from[0]), Math.max(1, row + under[1] - from[1])]; };
    let last = event;
    const end = () => setCarried(undefined);
    drag.start(event, {
      onMove: (now) => { last = now; setCarried({ stack: id(), x: now.clientX, y: now.clientY, to: to(now) }); },
      onDrop: () => { end(); const at = to(last); if (at && !isAt(at, button().cell)) void show.move(id(), at); },
      onCancel: end,
    });
  };
  const down = guarded((event: PointerEvent & { currentTarget: HTMLElement }) => {
    const moved = show.moving();
    if (moved !== undefined && event.button === 0) return say(moved === id() ? "Press another cell" : "Another button is on this cell");
    if (event.button === 2 || show.isEditing()) {
      show.choose({ stack: id() });
      return lift(event);
    }
    if (event.button !== 0 || isFader()) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    show.press(id());
  });
  // The keys: Enter goes down and comes up as the mouse does.
  const key = (event: KeyboardEvent) => { if (event.key === "Enter" && !event.repeat && !show.isEditing() && !isFader()) show.press(id()); };
  return (
    <div class="s-cell" role="option" aria-label={props.stack.name} aria-selected={isChosen()} aria-checked={runs() !== undefined} tabindex={isFader() ? undefined : -1} title={props.stack.name} data-cell={keyOf(button().cell)} data-kind={isFader() ? "fader" : "button"} data-on={runs() ? "" : undefined} data-waits={runs()?.waits ? "" : undefined} data-tall={isFader() && button().rows > button().columns ? "" : undefined}
      style={placeOf(button().cell, button().columns, button().rows)} onPointerDown={down} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release} onKeyDown={key} onKeyUp={(event) => event.key === "Enter" && release()} onBlur={release}>
      <StackPicture stack={id()} />
      <Show when={isFader()} fallback={<Show when={show.naming() !== id()}><span class="s-label"><b>{props.stack.name}</b><small>{show.moving() === id() ? "Press a free cell" : says(props.stack)}</small></span></Show>}>
        <div class="s-fader" inert={show.isEditing()}><Fader across={button().rows <= button().columns} label={props.stack.name} most={100} value={show.levelOf(id())} onChange={(percent) => void show.setLevel(id(), percent)} /></div>
      </Show>
      <Show when={show.naming() === id()}><Name label="Name of the cue stack" value={props.stack.name} onName={(name) => { show.setNaming(undefined); void show.rename(id(), name); }} onEnd={() => show.setNaming(undefined)} /></Show>
    </div>
  );
}

/** A control of the page that is no cue stack. */
function ControlCell(props: { of: ExecuteControl }) {
  const { act, live, part } = useInside();
  const show = part(createShow);
  const isChosen = () => { const at = show.cell(); return at !== undefined && isAt(at, props.of.cell); };
  const control = () => props.of.control;
  const master = () => { const now = control(); return typeof now === "object" && "GroupMaster" in now ? now.GroupMaster.group : undefined; };
  const speedOf = () => { const now = control(); return typeof now === "object" && "Speed" in now ? show.stackOf(now.Speed.stack) : undefined; };
  const other = () => { const now = control(); return typeof now === "object" ? ("XyPad" in now ? `XY pad of ${now.XyPad.group}` : "ColourPalettes" in now ? `Colour palettes of ${now.ColourPalettes.group}` : "") : ""; };
  const select = (event: PointerEvent) => { if (event.button === 2 || show.isEditing()) show.choose({ page: show.page()!.id, cell: props.of.cell }); };
  return (
    <div class="s-cell" role="group" aria-label="Control" data-cell={keyOf(props.of.cell)} data-kind="control" data-chosen={isChosen() ? "" : undefined} style={placeOf(props.of.cell)} onPointerDown={select}>
      <div class="s-control" inert={show.isEditing()}>
        <Switch fallback={<span class="s-label"><b>{other()}</b></span>}>
          <Match when={control() === "TapTempo"}><Button label="Tap" says="Tap" sub={`${live().tempo} BPM`} onPress={() => act("Tap")} /></Match>
          <Match when={master()}>{(group) => <Fader across label={group()} most={100} value={show.masterOf(group())} onChange={(percent) => void show.setMaster(group(), percent)} />}</Match>
          <Match when={speedOf()}>{(stack) => <Picker kind="segments" label={`Speed of ${stack().name}`} options={["Half", "Normal", "Double"].map((name) => ({ name }))} picked={stack().speed} onPick={(speed) => void show.set(stack(), { speed: speed as Stack["speed"] })} />}</Match>
        </Switch>
      </div>
    </div>
  );
}

/** A free cell. A press on it opens the name of a new cue stack, or puts down what he moves. */
function FreeCell(props: { cell: GridCell }) {
  const show = useInside().part(createShow);
  const isChosen = () => { const at = show.cell(); return at !== undefined && isAt(at, props.cell); };
  const down = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const moved = show.moving();
    if (moved === undefined) show.choose({ page: show.page()!.id, cell: props.cell });
    else void show.move(moved, props.cell);
  };
  return (
    <div class="s-cell" role="option" aria-label={`Free cell, column ${props.cell[0]}, row ${props.cell[1]}`} aria-selected={isChosen()} tabindex={-1} data-cell={keyOf(props.cell)} data-kind="free" style={placeOf(props.cell)} onPointerDown={down} onKeyDown={(event) => event.key === "Enter" && show.choose({ page: show.page()!.id, cell: props.cell })}>
      <Show when={isChosen() && !show.isEditing()}><Name label="Name of a new cue stack" value="" onName={(name) => void show.addStack(props.cell, name)} onEnd={() => isChosen() && show.choose(undefined)} /></Show>
    </div>
  );
}

/** The page of buttons, faders and controls. */
export function Page() {
  const { part } = useInside();
  const show = part(createShow);
  const { carried } = part(createCarried);
  const { page, isEditing } = show;
  const size = () => ({ columns: page()?.columns ?? 8, rows: page()?.rows ?? 8 });
  const stacks = createMemo(() => show.stacks().filter(({ button }) => button?.page === show.number()));
  // For the drawing only: where nothing is drawn, there is a free cell. The engine says whether something can go there.
  const free = createMemo<readonly GridCell[]>((was) => {
    const taken = new Set([...show.controls().map(({ cell }) => keyOf(cell)), ...stacks().flatMap(({ button }) => { const { cell: [column, row], columns, rows } = button!; return Array.from({ length: columns * rows }, (_, at) => keyOf([column + (at % columns), row + Math.floor(at / columns)])); })]);
    const known = new Map(was.map((cell) => [keyOf(cell), cell]));
    const { columns, rows } = size();
    return Array.from({ length: columns * rows }, (_, at): GridCell => [1 + (at % columns), 1 + Math.floor(at / columns)]).filter((cell) => !taken.has(keyOf(cell))).map((cell) => known.get(keyOf(cell)) ?? cell);
  }, []);
  const carriedStack = () => show.stackOf(carried()?.stack);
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
          <For each={stacks()}>{(stack) => <StackCell stack={stack} />}</For>
          <For each={show.controls()}>{(control) => <ControlCell of={control} />}</For>
          <Show when={carried()?.to}>{(to) => { const size = () => carriedStack()?.button; return <div class="s-drop" style={placeOf(to(), size()?.columns, size()?.rows)} />; }}</Show>
        </div>
        <Show when={carried()}>{(now) => <div class="s-carried" style={{ left: `${now().x}px`, top: `${now().y}px` }}><Show when={carriedStack()}>{(stack) => <StackPicture stack={stack().id} />}</Show><b>{carriedStack()?.name ?? now().control?.name}</b></div>}</Show>
      </div>
    </View>
  );
}
