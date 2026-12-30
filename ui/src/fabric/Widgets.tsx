import { createMemo, ErrorBoundary, For, Show, untrack } from "solid-js";
import { Dynamic } from "solid-js/web";
import { Button } from "../kit/index";
import type { Area, Layout, Placed } from "./grid";
import { useInside } from "./store";

const placeOf = ([column, row, columns, rows]: Area) => ({ "grid-area": `${row + 1} / ${column + 1} / span ${rows} / span ${columns}` });

/** The place of a widget with a fault. The fault stays in it: the other widgets work. */
function Stopped(props: { again: () => void }) {
  return (
    <div class="f-stopped">
      <p>This widget stopped. The others and the output work.</p>
      <Button local label="Show it again" onPress={props.again} />
    </div>
  );
}

/** A widget stays on the page while its key and its name stay, also when the layout around it changes. */
const idOf = ({ key, widget }: Placed) => `${key} ${widget}`;

/** The widgets of a layout, or of the dock. */
export function Widgets(props: { layout: Layout; class: "f-layout" | "f-dock" }) {
  const { tables } = useInside();
  const ids = createMemo(() => props.layout.widgets.map(idOf), [], { equals: (was, now) => was.join() === now.join() });
  const find = (id: string) => props.layout.widgets.find((each) => idOf(each) === id);
  return (
    <div class={props.class} style={{ "--columns": props.layout.columns, "--rows": props.layout.rows }}>
      <For each={ids()}>
        {(id) => {
          const placed = createMemo<Placed>((was) => find(id) ?? was, untrack(() => find(id)!));
          const { widget } = untrack(placed);
          const row = tables.widgets[widget];
          return (
            <section class="f-widget" data-widget={widget} aria-label={row?.name ?? widget} style={placeOf(placed().at)}>
              <Show when={row} fallback={<p class="f-stopped">{widget}</p>}>
                <ErrorBoundary fallback={(error, again) => {
                  console.error(error);
                  return <Stopped again={again} />;
                }}>
                  <Dynamic component={row?.view} />
                </ErrorBoundary>
              </Show>
            </section>
          );
        }}
      </For>
    </div>
  );
}
