import { createMemo, For, Show, type Signal } from "solid-js";
import type { Engine } from "./engine";
import { LAYOUTS, type Layout } from "./layouts";
import { BlackoutButton, commandFeedback, MasterFader, type ConnectedControl } from "./PlaybackControls";
import { ReleaseButton, type Selection } from "./Programmer";
import { Button, offWith } from "./kit/index";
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
 * The bar (A 66): it stays on the screen in each layout. It holds Blackout, the layout buttons, Lock, Release and the Grand Master.
 * A press on a layout button shows its layout. It changes no value (A 67).
 */
export function Bar(props: { engine: Engine; layout: Signal<Layout>; selection: Signal<Selection>; fade: number }) {
  const session = createMemo(() => (props.engine.ready() ? Symbol() : undefined));
  const [layout, setLayout] = props.layout;
  return (
    <header class="bar" data-testid="bar">
      <BlackoutButton engine={props.engine} session={session} />
      <div class="bar-layouts" role="group" aria-label="Layouts">
        <For each={LAYOUTS}>{(each) => <Button kind="toggle" label={each} state={layout() === each ? "on" : "off"} onPress={() => setLayout(each)} />}</For>
      </div>
      <LockButton engine={props.engine} session={session} />
      <ReleaseButton engine={props.engine} selection={props.selection} fade={props.fade} />
      <MasterFader engine={props.engine} session={session} label="Grand Master" level={props.engine.picture()?.state.master ?? 255} command={(level) => ({ SetMaster: { level } })} />
    </header>
  );
}
