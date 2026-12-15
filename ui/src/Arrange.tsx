import { createMemo, createSignal, For, Show, type Accessor } from "solid-js";
import type { Engine } from "./engine";
import type { StoredLayout, View } from "./engine-api";
import { type Axis, type Cell, freeCells, hideView, moveView, putView, regionOf, showView, sizeGrid, sizeView, VIEWS } from "./layouts";
import { commandFeedback, type ConnectedControl } from "./PlaybackControls";
import { Button, offWith } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

/** What the desk says while Lock is on and the operator tries to change the layout. */
const LAYOUT_LOCKED = "The layout is locked.";

/** Lock (A 36): while it is on, the desk refuses Arrange, each change of the layout and a change of the buttons and pages in Execute. The engine keeps it. */
function LockButton(props: ConnectedControl) {
  const feedback = commandFeedback(props);
  const locked = () => props.engine.picture()?.locked ?? false;
  return (
    <div>
      <Button kind="toggle" label="Lock" state={locked() ? "on" : "off"} {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => {
        feedback.clear();
        void feedback.send({ LockExecute: { on: !locked() } });
      }} />
      <Show when={feedback.reason()}>{(reason) => <p class="refusal" role="alert">{reason()}</p>}</Show>
    </div>
  );
}

/**
 * The line under the bar (A 82): it holds the tools of the layout, Arrange and Lock, and it stays on the screen in each layout.
 * A press on Arrange turns it on or off. While Lock is on, the desk refuses to turn Arrange on, and Arrange stays off. A press that turns Arrange off always works.
 */
export function ToolLine(props: { engine: Engine; arranging: boolean; arrange: (on: boolean) => void }) {
  const session = createMemo(() => (props.engine.ready() ? Symbol() : undefined));
  const [reason, setReason] = createSignal("");
  const press = () => {
    setReason("");
    if (!props.arranging && (props.engine.picture()?.locked ?? false)) return setReason(LAYOUT_LOCKED);
    props.arrange(!props.arranging);
  };
  return (
    <div class="tools" data-testid="tools" role="group" aria-label="Tools of the layout">
      <Button kind="toggle" label="Arrange" state={props.arranging ? "on" : "off"} {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={press} />
      <LockButton engine={props.engine} session={session} />
      <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
    </div>
  );
}

/** What Arrange picked: a view with its cover, or a free cell where the operator wants to show a view that does not show. */
type Picked = { view: View } | { cell: Cell };

/**
 * What Arrange picked, and what the desk said about the last change of the layout (A 82, A 83, A 84). `change` takes the layout after a change that works.
 * A press on a cover selects a view. A press on a free cell moves the selected view there. With no view selected, it picks the cell, and the Layout options list the views that do not show.
 * The desk refuses each change while Lock is on, and each change that its rules refuse. A refusal changes nothing, and the next change that works removes it.
 * After a change that works, no view is selected after Hide view, and the view that shows at the cell, or that takes the region, is selected.
 */
export function createArrangement(props: { engine: Engine; shown: Accessor<StoredLayout | undefined>; change: (layout: StoredLayout) => void }) {
  const [picked, setPicked] = createSignal<Picked>();
  const [reason, setReason] = createSignal("");
  /** The selected view, while the layout that shows has a region for it. */
  const view = () => {
    const now = picked();
    return now && "view" in now && regionOf(props.shown(), now.view) ? now.view : undefined;
  };
  /** The picked free cell, while it is in the columns and the rows of the layout that shows. */
  const cell = () => {
    const now = picked();
    const layout = props.shown();
    return now && "cell" in now && layout && now.cell[0] <= layout.columns && now.cell[1] <= layout.rows ? now.cell : undefined;
  };
  const change = (next: StoredLayout | string, then: Picked | undefined) => {
    if (props.engine.picture()?.locked ?? false) return setReason(LAYOUT_LOCKED);
    if (typeof next === "string") return setReason(next);
    setReason("");
    props.change(next);
    setPicked(then);
  };
  /** A change of the selected view. */
  const ofView = (calculate: (layout: StoredLayout, view: View) => StoredLayout | string, then: (view: View) => Picked | undefined) => {
    const layout = props.shown();
    const selected = view();
    if (layout && selected) change(calculate(layout, selected), then(selected));
  };
  return {
    view,
    cell,
    reason,
    /** A press on the cover of a view. */
    select: (next: View) => setPicked({ view: next }),
    /** Nothing is picked and no refusal shows. */
    clear: () => {
      setPicked(undefined);
      setReason("");
    },
    size: (axis: Axis, by: 1 | -1) => ofView((layout, selected) => sizeView(layout, selected, axis, by), (selected) => ({ view: selected })),
    /** A step of the columns or the rows of the layout that shows. What is picked stays picked. */
    grid: (axis: Axis, by: 1 | -1) => {
      const layout = props.shown();
      if (layout) change(sizeGrid(layout, axis, by), picked());
    },
    hide: () => ofView(hideView, () => undefined),
    /** The view `other` takes the region of the selected view. */
    put: (other: View) => {
      if (other !== view()) ofView((layout, selected) => putView(layout, selected, other), () => ({ view: other }));
    },
    /** A press on a free cell. */
    press: (next: Cell) => {
      if (view()) ofView((layout, selected) => moveView(layout, selected, next), (selected) => ({ view: selected }));
      else setPicked({ cell: next });
    },
    /** The view `other` does not show: it takes the free region at the picked cell. */
    place: (other: View) => {
      const layout = props.shown();
      const at = cell();
      if (layout && at) change(showView(layout, other, at), { view: other });
    },
  };
}

export type Arrangement = ReturnType<typeof createArrangement>;

/** One button for each free cell of the layout that shows, while Arrange is on. The picked cell is pressed. */
export function FreeCells(props: { layout: Accessor<StoredLayout | undefined>; arrangement: Arrangement }) {
  const cells = () => {
    const layout = props.layout();
    return layout ? freeCells(layout) : [];
  };
  return (
    <For each={cells()}>
      {([column, row]) => (
        <button
          type="button"
          class="free-cell"
          aria-label={`Free cell at column ${column}, row ${row}`}
          aria-pressed={props.arrangement.cell()?.[0] === column && props.arrangement.cell()?.[1] === row}
          style={{ "grid-area": `${row} / ${column}` }}
          onClick={() => props.arrangement.press([column, row])}
        />
      )}
    </For>
  );
}

/** The steps of one axis of the selected view or of the layout (`of` is its name): its name, its size, and one press for each column or row more or fewer. */
function Steps(props: { axis: Axis; of: string; size: number; step: (axis: Axis, by: 1 | -1) => void }) {
  const name = () => (props.axis === 0 ? "columns" : "rows");
  return (
    <div class="layout-steps">
      <span class="k-field-label">{props.axis === 0 ? "Columns" : "Rows"}</span>
      <span class="layout-size">{props.size}</span>
      <Button size="small" glyph="−" label={`Fewer ${name()} of ${props.of}`} onPress={() => props.step(props.axis, -1)} />
      <Button size="small" glyph="+" label={`More ${name()} of ${props.of}`} onPress={() => props.step(props.axis, 1)} />
    </div>
  );
}

/**
 * The Layout options (A 82, A 83): they show in the region at the right edge while Arrange is on.
 * "Columns" and "Rows" of the layout change its columns and its rows by 1 for each press (A 85). They show with no view selected and with a view selected, above the options of the view, so the refusal and these steps stay on the screen.
 * For the selected view: "Columns" and "Rows" change its size by 1 cell for each press, "Hide view" takes it out of the layout, and the list "View in this region" puts another view in its region.
 * With no view selected and a free cell picked, the list "Views that do not show" shows each view that the layout does not show: a press on one shows it in the free region at the cell.
 * The refusal is below the title, so the operator sees it without a scroll.
 */
export function LayoutOptions(props: { layout: Accessor<StoredLayout | undefined>; arrangement: Arrangement }) {
  const arrangement = props.arrangement;
  const at = (view: View) => regionOf(props.layout(), view);
  return (
    <section class="layout-options" aria-label="Layout options">
      <p class="layout-options-title">Layout options</p>
      <Show when={arrangement.reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
      <Show when={props.layout()}>
        {(layout) => (
          <>
            <p class="layout-view">Layout</p>
            <Steps axis={0} of="the layout" size={layout().columns} step={arrangement.grid} />
            <Steps axis={1} of="the layout" size={layout().rows} step={arrangement.grid} />
          </>
        )}
      </Show>
      <Show
        when={arrangement.view()}
        fallback={
          <Show when={arrangement.cell()} fallback={<p class="label">Press a view or a free cell.</p>}>
            <section aria-label="Views that do not show">
              <p class="k-field-label">Views that do not show</p>
              <div class="layout-views">
                <For each={VIEWS.filter((view) => !at(view))} fallback={<p class="label">Each view shows.</p>}>
                  {(view) => <Button size="small" label={view} onPress={() => arrangement.place(view)} />}
                </For>
              </div>
            </section>
          </Show>
        }
      >
        {(view) => (
          <>
            <p class="layout-view">{view()}</p>
            <Steps axis={0} of={view()} size={at(view())?.[2] ?? 1} step={arrangement.size} />
            <Steps axis={1} of={view()} size={at(view())?.[3] ?? 1} step={arrangement.size} />
            <Button label="Hide view" onPress={arrangement.hide} />
            <section aria-label="View in this region">
              <p class="k-field-label">View in this region</p>
              <div class="layout-views">
                <For each={VIEWS}>{(other) => <Button kind="toggle" size="small" label={other} state={other === view() ? "on" : "off"} onPress={() => arrangement.put(other)} />}</For>
              </div>
            </section>
          </>
        )}
      </Show>
    </section>
  );
}
