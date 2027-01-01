import { createMemo, ErrorBoundary, For, Index, Show, untrack } from "solid-js";
import { Dynamic } from "solid-js/web";
import { Button, Empty, Notice } from "../kit/index";
import type { Where } from "./edit";
import { Caught, Cover } from "./EditLayout";
import { below, closedAt, opened, sideOf, type Area, type Placed } from "./grid";
import { useInside } from "./store";

const placeOf = ([column, row, columns, rows]: Area) => ({ "grid-area": `${row + 1} / ${column + 1} / span ${rows} / span ${columns}` });

/** The place of a widget with a fault. The fault stays in it: the other widgets work. */
function Stopped(props: { again: () => void }) {
  return (
    <div class="f-stopped">
      <Notice thing="Widget" wrong="stopped"><Button local label="Reload the widget" onPress={props.again} /></Notice>
    </div>
  );
}

/** The lines between the widgets of the layout. A drag moves one. */
function Borders() {
  const { edit } = useInside();
  return (
    <Index each={edit.borders()}>
      {(border) => {
        const at = (): Area => {
          const { axis, line, from, to } = border();
          return axis === 0 ? [line, from, 1, to - from] : [from, line, to - from, 1];
        };
        return <i class="f-border" data-axis={border().axis === 0 ? "columns" : "rows"} title="Drag: size" style={placeOf(at())} onPointerDown={(event) => edit.moveBorder(border())(event)} />;
      }}
    </Index>
  );
}

const ARROW = { left: "‹", right: "›" } as const;

/** The collapsed widgets at 1 side of the layout. A press gives one its place again. */
export function Collapsed(props: { side: "left" | "right" }) {
  const { edit } = useInside();
  const list = () => closedAt(edit.layoutOf("layout"), props.side);
  return (
    <div class="f-collapsed" data-side={props.side}>
      <For each={list()}>
        {({ key, widget }) => <Button label={edit.nameOf(widget)} says={`Expand ${edit.nameOf(widget)}`} before={<i>{ARROW[props.side === "left" ? "right" : "left"]}</i>} onPress={() => edit.expand(key)} />}
      </For>
    </div>
  );
}

/** A widget stays on the page while its key and its name stay, also when the layout around it changes. */
const idOf = ({ key, widget }: Placed) => `${key} ${widget}`;

/** The widgets of the layout that shows, or of the dock. */
export function Widgets(props: { where: Where }) {
  const { edit, isOpen, layouts, recording, tables, use } = useInside();
  const { where } = untrack(() => props);
  const layout = createMemo(() => edit.layoutOf(where));
  const ids = createMemo(() => opened(layout()).map(idOf), [], { equals: (was, now) => was.join() === now.join() });
  const find = (id: string) => layout().widgets.find((each) => idOf(each) === id);
  return (
    <div class={where === "dock" ? "f-dock" : "f-layout"} role="group" aria-label={where === "dock" ? "Dock" : `Screen ${layouts.now().name}`} data-editing={edit.editing() ? "" : undefined} style={{ "--columns": layout().columns, "--rows": layout().rows }} ref={(element) => edit.grid(where, element)}>
      <For each={ids()}>
        {(id) => {
          const placed = createMemo<Placed>((was) => find(id) ?? was, untrack(() => find(id)!));
          const { key, widget } = untrack(placed);
          const row = tables.widgets[widget];
          const side = () => (edit.editing() ? undefined : sideOf(layout(), placed()));
          return (
            <section class="f-widget" data-widget={widget} data-side={side()} aria-label={edit.nameOf(widget)} style={placeOf(placed().at)}>
              <div class="f-inside" inert={edit.editing()} onPointerDown={() => where === "layout" && use(key, widget)} onFocusIn={() => where === "layout" && use(key, widget)}>
                <Show when={row} fallback={<p class="f-stopped">{widget}</p>}>
                  <ErrorBoundary fallback={(error, again) => {
                    console.error(error);
                    return <Stopped again={again} />;
                  }}>
                    <Dynamic component={row?.view} />
                  </ErrorBoundary>
                </Show>
                <Show when={side()}>{(at) => <span class="f-collapse"><Button label={`Collapse ${edit.nameOf(widget)}`} glyph={ARROW[at()]} onPress={() => edit.collapse(key)} /></span>}</Show>
              </div>
              <Show when={edit.editing()}><Caught><Cover where={where} id={key} widget={widget} /></Caught></Show>
            </section>
          );
        }}
      </For>
      <Show when={where === "layout"}><Caught><Borders /></Caught></Show>
      <Show when={where === "layout" && recording() && !isOpen("page")}>
        <section class="f-widget f-over" data-widget="page" aria-label="Page" style={placeOf(below(layout()))}><div class="f-inside"><Dynamic component={tables.widgets.page?.view} /></div></section>
      </Show>
      <Show when={where === "layout" && edit.editing() && layout().widgets.length === 0}><div class="f-empty"><Empty words="Empty screen"><Button label="Add widget" onPress={edit.toggleList} /></Empty></div></Show>
      <Show when={edit.stopIn(where)}>{(stop) => <div class="f-stop" style={placeOf(stop().at)}><b>{stop().words}</b></div>}</Show>
    </div>
  );
}
