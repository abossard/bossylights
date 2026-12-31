import { createSignal, ErrorBoundary, For, onCleanup, onMount, Show, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import { Button, Field, named, Picker, rangeFault, readNumber } from "../kit/index";
import { WORDS } from "../refusals";
import type { Where } from "./edit";
import { COLUMNS, ROWS } from "./grid";
import { Press } from "./Press";
import { Said } from "./Said";
import { useInside } from "./store";

/** A part of Edit layout or of the layouts. A fault in it ends the mode, so the widgets and the dock work. */
export function Caught(props: { children: JSX.Element }) {
  const { failed } = useInside();
  const Failed = (each: { error: unknown }) => {
    onMount(() => failed(each.error));
    return undefined;
  };
  return <ErrorBoundary fallback={(error) => <Failed error={error} />}>{props.children}</ErrorBoundary>;
}

/** It lies on a widget in Edit layout and takes the mouse: a drag moves the widget, and a drag of the corner changes its size. */
export function Cover(props: { where: Where; id: number; widget: string }) {
  const { edit, tables } = useInside();
  const { where, id, widget } = props;
  const alone = (handle: (event: PointerEvent) => void) => (event: PointerEvent) => {
    event.stopPropagation();
    handle(event);
  };
  return (
    <div class="f-cover" onPointerDown={edit.move(where, id)}>
      <b>{edit.nameOf(widget)}</b>
      <Show when={tables.widgets[widget]?.setting}>{(setting) => <div class="f-setting" onPointerDown={alone(() => {})}><Dynamic component={setting()} /></div>}</Show>
      <Show when={edit.canRemove(where, widget)}><span class="f-remove" onPointerDown={alone(() => {})}><Button label={`Remove ${edit.nameOf(widget)}`} glyph="×" onPress={() => edit.remove(where, id)} /></span></Show>
      <i class="f-corner" title="Drag to change the size" onPointerDown={alone(edit.resize(where, id))} />
    </div>
  );
}

const GRIDS = { Coarse: [12, 8], Normal: [24, 16], Fine: [48, 32] } as const;
const PADS = { page: "Play the page", programmer: "Set values" } as const;

/** Takes the place of the line at the top while Edit layout is on. */
export function EditBar() {
  const { edit, layouts } = useInside();
  const grid = () => layouts.now().layout;
  const isIn = ([least, most]: readonly [number, number]) => (text: string) => rangeFault(text, { least, most, whole: true });
  return (
    <section class="f-edit" aria-label="Edit screen">
      <b>Edit screen: {layouts.now().name}</b>
      <Button label="+ Add widget" onPress={edit.toggleList} />
      <div class="f-grids">
        <For each={Object.entries(GRIDS)}>
          {([name, [columns, rows]]) => <Button kind="toggle" state={grid().columns === columns && grid().rows === rows ? "on" : "off"} label={name} onPress={() => edit.regrid(columns, rows)} />}
        </For>
      </div>
      <div class="f-numbers">
        <Field kind="text" saves="enter or leave" label="Columns of the grid" value={String(grid().columns)} refuse={(text) => isIn(COLUMNS)(text) ?? edit.whyNotGrid(readNumber(text)!, grid().rows)} onText={(text) => edit.regrid(readNumber(text)!, grid().rows)} />
        x
        <Field kind="text" saves="enter or leave" label="Rows of the grid" value={String(grid().rows)} refuse={(text) => isIn(ROWS)(text) ?? edit.whyNotGrid(grid().columns, readNumber(text)!)} onText={(text) => edit.regrid(grid().columns, readNumber(text)!)} />
      </div>
      <Picker kind="segments" label="Pads" options={named(Object.values(PADS))} picked={PADS[grid().controller ?? "page"]} onPick={(word) => edit.setPads(word === PADS.programmer ? "programmer" : undefined)} />
      <span class="f-undo"><Press label="Undo" off={edit.canUndo() ? undefined : WORDS.NothingToUndo} onPress={edit.undo} /><Press label="Redo" off={edit.canRedo() ? undefined : WORDS.NothingToRedo} onPress={edit.redo} /></span>
      <Said hint="Drag a widget to move it. Drag its corner to change its size." />
      <Button local kind="action" filled label="Done" onPress={edit.end} />
    </section>
  );
}

/** Each widget with a small picture. A press adds it, and a drag also gives it its place. */
export function AddWidget() {
  const { edit, said, tables } = useInside();
  // A picture is a whole widget. The window draws 1 in each frame, so that the list opens at once and no frame is long.
  const widgets = Object.keys(tables.widgets);
  const [drawn, setDrawn] = createSignal(0);
  const next = () => { if (setDrawn(drawn() + 1) < widgets.length) frame = requestAnimationFrame(next); };
  let frame = requestAnimationFrame(next);
  onCleanup(() => cancelAnimationFrame(frame));
  const Item = (item: { where: Where; widget: string }) => {
    const { where, widget } = item;
    const { name, view } = tables.widgets[widget]!;
    const isThere = () => edit.layoutOf(where).widgets.some((each) => each.widget === widget);
    return (
      // The drag keeps the mouse on this element, so a click comes here and not to the button. That of a key comes here too.
      <span class="f-item" onPointerDown={edit.bring(where, widget)} onClick={() => edit.add(where, widget)}>
        <Button label={name} says={name} sub={isThere() ? (where === "dock" ? "In the dock" : "On this screen") : "Click or drag to add"} onPress={() => {}}
          before={<span class="f-picture" inert aria-hidden="true"><span><Show when={widgets.indexOf(widget) < drawn()}><Dynamic component={view} /></Show></span></span>} />
      </span>
    );
  };
  const Group = (group: { where: Where; name: string }) => (
    <>
      <h3>{group.name}</h3>
      <div class="f-items" data-where={group.where}>
        <For each={widgets.filter((widget) => (tables.widgets[widget]!.dock ? "dock" : "layout") === group.where)}>{(widget) => <Item where={group.where} widget={widget} />}</For>
      </div>
    </>
  );
  return (
    <section class="f-over f-add" aria-label="Add widget">
      <header>
        <b role="status">{said() ?? "Click a widget to add it, or drag it to where you want it."}</b>
        <Button local label="Close" onPress={edit.close} />
      </header>
      <Group where="layout" name="Widgets for this screen" />
      <Group where="dock" name="Widgets for the dock" />
    </section>
  );
}
