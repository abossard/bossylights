import { createMemo, createSignal, For, Show, type Accessor, type Signal } from "solid-js";
import type { Engine } from "./engine";
import type { StoredLayout } from "./engine-api";
import { layoutsOf } from "./layouts";
import { BlackoutButton, commandFeedback, MasterFader, type ConnectedControl } from "./PlaybackControls";
import { ReleaseButton, type Selection } from "./Programmer";
import { Button, Field, offWith } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

/**
 * "Layout name" and "Store layout" (A 72): a press stores the regions of the layout that shows as a new layout button.
 * The engine adds no button for a name that a layout button has, and for the name of a layout of the desk (A 72, A 76). The press changes no value.
 */
function StoreLayout(props: ConnectedControl & { shown: Accessor<StoredLayout | undefined> }) {
  const feedback = commandFeedback(props);
  const [name, setName] = createSignal("");
  const off = () => (!props.engine.ready() ? ENGINE_GONE : name().trim() === "" ? "Type a layout name" : undefined);
  const store = () => {
    feedback.clear();
    const shown = props.shown();
    if (shown) void feedback.send({ StoreLayout: { ...shown, name: name().trim() } });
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
 * The bar (A 66): it stays on the screen in each layout. It holds Blackout, the layout buttons, Layout name with Store layout, Release and the Grand Master. Lock is in the line under the bar (A 82).
 * A press on a layout button shows its layout. It changes no value (A 67). The layout buttons that the operator stored come after the layouts of the desk (A 72).
 * Store layout stores the layout that shows, with the sizes that the operator gave its views.
 */
export function Bar(props: { engine: Engine; layout: Accessor<string>; show: (name: string) => void; shown: Accessor<StoredLayout | undefined>; selection: Signal<Selection>; fade: number }) {
  const session = createMemo(() => (props.engine.ready() ? Symbol() : undefined));
  /** The names of the layout buttons. A name keeps its button when the engine reports a new frame. */
  const names = () => layoutsOf(props.engine.picture()?.layouts ?? []).map((each) => each.name);
  return (
    <header class="bar" data-testid="bar">
      <BlackoutButton engine={props.engine} session={session} />
      <div class="bar-layouts" role="group" aria-label="Layouts">
        <For each={names()}>{(name) => <Button kind="toggle" label={name} state={props.layout() === name ? "on" : "off"} onPress={() => props.show(name)} />}</For>
      </div>
      <StoreLayout engine={props.engine} session={session} shown={props.shown} />
      <ReleaseButton engine={props.engine} selection={props.selection} fade={props.fade} />
      <MasterFader engine={props.engine} session={session} label="Grand Master" level={props.engine.picture()?.state.master ?? 255} command={(level) => ({ SetMaster: { level } })} />
    </header>
  );
}
