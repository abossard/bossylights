import { createMemo, createSignal, For, Show, type Signal } from "solid-js";
import type { Engine } from "./engine";
import { layoutsOf } from "./layouts";
import { BlackoutButton, commandFeedback, MasterFader, type ConnectedControl } from "./PlaybackControls";
import { ReleaseButton, type Selection } from "./Programmer";
import { Button, Field, offWith } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

/** Lock (A 36): while it is on, the desk refuses a change of the buttons and pages in Execute. The engine keeps it. */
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
 * "Layout name" and "Store layout" (A 72): a press stores the views of the layout that shows as a new layout button.
 * The engine adds no button for a name that a layout button has, and for the name of a layout of the desk (A 72, A 76). The press changes no value.
 */
function StoreLayout(props: ConnectedControl & { layout: string }) {
  const feedback = commandFeedback(props);
  const [name, setName] = createSignal("");
  const layouts = () => layoutsOf(props.engine.picture()?.layouts ?? []);
  const off = () => (!props.engine.ready() ? ENGINE_GONE : name().trim() === "" ? "Type a layout name" : undefined);
  const store = () => {
    feedback.clear();
    const views = layouts().find((each) => each.name === props.layout)?.views;
    if (views) void feedback.send({ StoreLayout: { name: name().trim(), views } });
  };
  return (
    <div class="bar-store">
      <Field kind="text" label="Layout name" value={name()} saves="each letter" onText={setName} />
      <Button label="Store layout" {...offWith(off())} onPress={store} />
      <Show when={feedback.reason()}>{(reason) => <p class="refusal" role="alert">{reason()}</p>}</Show>
    </div>
  );
}

/**
 * The bar (A 66): it stays on the screen in each layout. It holds Blackout, the layout buttons, Layout name with Store layout, Lock, Release and the Grand Master.
 * A press on a layout button shows its layout. It changes no value (A 67). The layout buttons that the operator stored come after the layouts of the desk (A 72).
 */
export function Bar(props: { engine: Engine; layout: Signal<string>; selection: Signal<Selection>; fade: number }) {
  const session = createMemo(() => (props.engine.ready() ? Symbol() : undefined));
  const [layout, setLayout] = props.layout;
  /** The names of the layout buttons. A name keeps its button when the engine reports a new frame. */
  const names = () => layoutsOf(props.engine.picture()?.layouts ?? []).map((each) => each.name);
  return (
    <header class="bar" data-testid="bar">
      <BlackoutButton engine={props.engine} session={session} />
      <div class="bar-layouts" role="group" aria-label="Layouts">
        <For each={names()}>{(name) => <Button kind="toggle" label={name} state={layout() === name ? "on" : "off"} onPress={() => setLayout(name)} />}</For>
      </div>
      <StoreLayout engine={props.engine} session={session} layout={layout()} />
      <LockButton engine={props.engine} session={session} />
      <ReleaseButton engine={props.engine} selection={props.selection} fade={props.fade} />
      <MasterFader engine={props.engine} session={session} label="Grand Master" level={props.engine.picture()?.state.master ?? 255} command={(level) => ({ SetMaster: { level } })} />
    </header>
  );
}
