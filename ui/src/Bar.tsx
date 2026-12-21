import { createMemo, For, type Accessor, type JSX, type Signal } from "solid-js";
import type { Engine } from "./engine";
import { BlackoutButton, MasterFader, Unread } from "./PlaybackControls";
import { ReleaseButton, type Selection } from "./Programmer";
import { isDesk } from "./layouts";
import { Button, LayoutButton, offWith } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

/**
 * The bar (A 66): it stays on the screen in each layout. `names` are the names of the layout buttons: a name keeps its button when the engine reports a new frame. It holds Blackout, the layout buttons with "+", Release and the Grand Master. Arrange, Store layout and Lock are in the line under the bar (A 82, A 86).
 * A press on a layout button shows its layout as the show file holds it. It changes no value (A 67, A 86). The layout buttons that the operator stored come after the layouts of the desk (A 72).
 * The lit layout button has a mark while its layout has a change that is not stored (A 86). "+" adds a layout from the layout that shows, after the last layout button (A 87).
 * The layout buttons are in one group: they go on a second line when one line is too short.
 * The fault of the layouts (A 114) is in this group after "+": the bar keeps its height in each layout.
 */
export function Bar(props: { engine: Engine; children: JSX.Element }) {
  const session = createMemo(() => (props.engine.ready() ? Symbol() : undefined));
  return (
    <header class="bar" data-testid="bar">
      <BlackoutButton engine={props.engine} session={session} />
      {props.children}
      <MasterFader engine={props.engine} session={session} label="Grand Master" level={props.engine.picture()?.state.master ?? 255} command={(level) => ({ SetMaster: { level } })} />
    </header>
  );
}

/** Only the layout buttons and Release belong to the current show. */
export function ShowButtons(props: { engine: Engine; names: Accessor<string[]>; layout: Accessor<string>; show: (name: string) => void; changed: boolean; add: () => void; selection: Signal<Selection>; fade: number }) {
  return (
    <>
      <div class="bar-layouts" role="group" aria-label="Layouts">
        <For each={props.names()}>
          {(name) => <LayoutButton name={name} lit={props.layout() === name} stored={!isDesk(name)} changed={props.changed} onPress={() => props.show(name)} />}
        </For>
        <Button label="+" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={props.add} />
        <Unread engine={props.engine} place="Bar" />
      </div>
      <ReleaseButton engine={props.engine} selection={props.selection} fade={props.fade} />
    </>
  );
}
