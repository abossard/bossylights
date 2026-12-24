import { createMemo, createSignal, For, Show, type Accessor, type JSX } from "solid-js";
import type { Engine } from "./engine";
import { BlackoutButton, commandFeedback, masterLevel, masterPercent, MasterFader, Unread } from "./PlaybackControls";
import { ReleaseButton } from "./Programmer";
import type { ProgrammerState } from "./selection";
import { isDesk } from "./layouts";
import { learnText } from "./mapping";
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
  const grand = commandFeedback({ engine: props.engine, session });
  return (
    <header class="bar" data-testid="bar">
      <BlackoutButton engine={props.engine} session={session} />
      {props.children}
      <div>
        <MasterFader engine={props.engine} session={session} label="Grand Master" learn={{ Level: "GrandMaster" }} ring={props.engine.picture()?.programmer.ring.includes("GrandMaster") === true} level={props.engine.picture()?.state.master ?? 255} command={(level) => ({ SetMaster: { level } })} feedback={grand} />
        <Show when={grand.reason()}>{(reason) => <p class="refusal" role="alert">{reason()}</p>}</Show>
      </div>
    </header>
  );
}

/**
 * One place for each group master, in their order. The place has a button with the name and the percent while the group master is below 100%, and a press sets it to 100%.
 * The place stays while the show has the group master, so no control in the bar moves when a button comes or goes, and the second press of a double press is on an empty place.
 */
function LowMasters(props: { engine: Engine }) {
  const session = createMemo(() => (props.engine.ready() ? Symbol() : undefined));
  const feedback = commandFeedback({ engine: props.engine, session });
  const masters = () => props.engine.picture()?.group_masters ?? [];
  const groups = createMemo(() => masters().map((master) => master.group), [], { equals: (was, now) => was.length === now.length && was.every((group, at) => group === now[at]) });
  const percentOf = (group: string) => masterPercent(masters().find((master) => master.group === group)?.level ?? 255);
  const reset = (group: string) => {
    feedback.clear();
    void feedback.send({ SetGroupMaster: { group, level: masterLevel(100) } });
  };
  return (
    <Show when={groups().length > 0}>
      <div>
        <div class="low-masters">
          <For each={groups()}>
            {(group) => (
              <div>
                <Show when={percentOf(group) < 100}>
                  <Button size="small" label={group} sub={`${percentOf(group)}%`} says={`${group} ${percentOf(group)}%`} {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => reset(group)} />
                </Show>
              </div>
            )}
          </For>
        </div>
        <Show when={feedback.reason()}>{(reason) => <p class="refusal" role="alert">{reason()}</p>}</Show>
      </div>
    </Show>
  );
}

/** Only the layout buttons, Release and the group masters belong to the current show. */
export function ShowButtons(props: { engine: Engine; names: Accessor<string[]>; layout: Accessor<string>; show: (name: string) => void; changed: boolean; add: () => void; programmer: ProgrammerState }) {
  const [refusal, setRefusal] = createSignal("");
  return (
    <>
      <div class="bar-layouts" role="group" aria-label="Layouts">
        <For each={props.names()}>
          {(name) => <LayoutButton name={name} lit={props.layout() === name} stored={!isDesk(name)} changed={props.changed} learn={learnText({ Layout: { name } })} onPress={() => props.show(name)} />}
        </For>
        <Button label="+" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={props.add} />
        <Unread engine={props.engine} place="Bar" />
      </div>
      <div>
        <ReleaseButton engine={props.engine} programmer={props.programmer} refused={setRefusal} />
        <Show when={refusal()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
      </div>
      <LowMasters engine={props.engine} />
    </>
  );
}
