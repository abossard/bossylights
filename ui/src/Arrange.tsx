import { createMemo, createSignal, Show, type Accessor } from "solid-js";
import type { Engine } from "./engine";
import type { StoredLayout, View } from "./engine-api";
import { type Axis, regionOf, sizeView } from "./layouts";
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

/** The steps of one axis of the selected view: its name, its size, and one press for each column or row more or fewer. */
function Steps(props: { axis: Axis; view: View; size: number; step: (axis: Axis, by: 1 | -1) => void }) {
  const name = () => (props.axis === 0 ? "columns" : "rows");
  return (
    <div class="layout-steps">
      <span class="k-field-label">{props.axis === 0 ? "Columns" : "Rows"}</span>
      <span class="layout-size">{props.size}</span>
      <Button size="small" glyph="−" label={`Fewer ${name()} of ${props.view}`} onPress={() => props.step(props.axis, -1)} />
      <Button size="small" glyph="+" label={`More ${name()} of ${props.view}`} onPress={() => props.step(props.axis, 1)} />
    </div>
  );
}

/**
 * The Layout options (A 82): they show in the region at the right edge while Arrange is on. "Columns" and "Rows" change the size of the selected view by 1 cell for each press.
 * `change` takes the layout after a step that works. The desk refuses a step while Lock is on and a step that no view can give room for. A refusal changes nothing, and the next step that works removes it.
 */
export function LayoutOptions(props: { engine: Engine; layout: Accessor<StoredLayout | undefined>; view: Accessor<View | undefined>; change: (layout: StoredLayout) => void }) {
  const [reason, setReason] = createSignal("");
  const step = (view: View, axis: Axis, by: 1 | -1) => {
    const layout = props.layout();
    if (!layout) return;
    const next = (props.engine.picture()?.locked ?? false) ? LAYOUT_LOCKED : sizeView(layout, view, axis, by);
    if (typeof next === "string") return setReason(next);
    setReason("");
    props.change(next);
  };
  const at = (view: View) => regionOf(props.layout(), view);
  return (
    <section class="layout-options" aria-label="Layout options">
      <p class="layout-options-title">Layout options</p>
      <Show when={props.view()} fallback={<p class="label">Press a view.</p>}>
        {(view) => (
          <>
            <p class="layout-view">{view()}</p>
            <Steps axis={0} view={view()} size={at(view())?.[2] ?? 1} step={(axis, by) => step(view(), axis, by)} />
            <Steps axis={1} view={view()} size={at(view())?.[3] ?? 1} step={(axis, by) => step(view(), axis, by)} />
          </>
        )}
      </Show>
      <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
    </section>
  );
}
