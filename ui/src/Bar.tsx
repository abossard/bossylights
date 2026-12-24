import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, type Accessor, type JSX } from "solid-js";
import type { Engine } from "./engine";
import { BlackoutButton, commandFeedback, masterLevel, masterPercent, MasterFader } from "./PlaybackControls";
import { ReleaseButton, releaseOff } from "./Programmer";
import type { ProgrammerState } from "./selection";
import { isDesk } from "./layouts";
import { learnText } from "./mapping";
import { holdsValue, unreadIn, unreadText } from "./picture";
import { Button, keepInStrip, LayoutButton, Note, offWith } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

/**
 * The bar (A 66): it stays on the screen in each layout. `names` are the names of the layout buttons: a name keeps its button when the engine reports a new frame. It holds Blackout, the layout buttons with "+", Release and the Grand Master. Arrange, Store layout and Lock are in the line under the bar (A 82, A 86).
 * A press on a layout button shows its layout as the show file holds it. It changes no value (A 67, A 86). The layout buttons that the operator stored come after the layouts of the desk (A 72).
 * The lit layout button has a mark while its layout has a change that is not stored (A 86). "+" adds a layout from the layout that shows, after the last layout button (A 87).
 * The layout buttons are in one group that starts at the left. frame.css has the lines and the rows of the bar in each width of the window.
 */
export function Bar(props: { engine: Engine; children: JSX.Element }) {
  const session = createMemo(() => (props.engine.ready() ? Symbol() : undefined));
  const blackout = commandFeedback({ engine: props.engine, session });
  const grand = commandFeedback({ engine: props.engine, session });
  return (
    <section class="bar" aria-label="Desk bar" data-testid="bar">
      <Part says={blackout.reason()}>
        <BlackoutButton engine={props.engine} session={session} feedback={blackout} />
      </Part>
      {props.children}
      <Part says={grand.reason()}>
        <MasterFader beside engine={props.engine} session={session} label="Grand Master" learn={{ Level: "GrandMaster" }} ring={props.engine.picture()?.programmer.ring.includes("GrandMaster") === true} level={props.engine.picture()?.state.master ?? 255} command={(level) => ({ SetMaster: { level } })} feedback={grand} />
      </Part>
    </section>
  );
}

/** A control of the bar, with why the engine refused its last press. */
function Part(props: { says: string; children: JSX.Element }) {
  return (
    <div class="bar-part">
      {props.children}
      <Says why={props.says} />
    </div>
  );
}

/** A sentence about a part of the bar. It lies on the views over the bar, so it moves and covers no control of the bar. */
function Says(props: { why: string }) {
  return <Show when={props.why}>{(why) => <div class="bar-says"><Note colour="danger" role="alert">{why()}</Note></div>}</Show>;
}

/**
 * One place for each group master, in their order. The place has a button with the name and the percent while the group master is below 100%, and a press sets it to 100%.
 * The place stays while the show has the group master, so no control in the bar moves when a button comes or goes, and the second press of a double press is on an empty place.
 * The line of places scrolls to the side when it is full. It scrolls to a group master that goes below 100%, and the words over it count all of them, so none is without a sign (MASTERS-SEEN).
 */
function LowMasters(props: { engine: Engine }) {
  const session = createMemo(() => (props.engine.ready() ? Symbol() : undefined));
  const feedback = commandFeedback({ engine: props.engine, session });
  const masters = () => props.engine.picture()?.group_masters ?? [];
  const groups = createMemo(() => masters().map((master) => master.group), [], { equals: (was, now) => was.length === now.length && was.every((group, at) => group === now[at]) });
  const percentOf = (group: string) => masterPercent(masters().find((master) => master.group === group)?.level ?? 255);
  const count = () => groups().filter((group) => percentOf(group) < 100).length;
  /** The group master of the last press: the refusal is about its button. */
  let pressed: string | undefined;
  const reset = (group: string) => {
    pressed = group;
    feedback.clear();
    void feedback.send({ SetGroupMaster: { group, level: masterLevel(100) } });
  };
  return (
    <Show when={groups().length > 0}>
      <Part says={feedback.reason()}>
        <Note shows={count() > 0}>{`${count()} below 100%`}</Note>
        <div class="low-masters">
          <For each={groups()}>
            {(group) => {
              const low = createMemo(() => percentOf(group) < 100);
              /** While the place has its button, the line shows it. The refusal goes with the button. */
              const follow = (place: HTMLElement) =>
                createEffect(() => {
                  if (!low()) return;
                  keepInStrip(place);
                  onCleanup(() => pressed === group && feedback.clear());
                });
              return (
                <div ref={follow}>
                  <Show when={low()}>
                    <Button ellipsis label={group} sub={`${percentOf(group)}%`} says={`${group} ${percentOf(group)}%`} {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => reset(group)} />
                  </Show>
                </div>
              );
            }}
          </For>
        </div>
      </Part>
    </Show>
  );
}

/** Only the layout buttons, Release and the group masters belong to the current show. */
export function ShowButtons(props: { engine: Engine; names: Accessor<string[]>; layout: Accessor<string>; show: (name: string) => void; changed: boolean; add: () => void; programmer: ProgrammerState }) {
  const [refusal, setRefusal] = createSignal("");
  const held = createMemo(() => holdsValue(props.engine.picture()));
  const off = createMemo(() => releaseOff(props.engine, props.programmer));
  // The refusal of Release goes when the programmer has no more value to release, and when Release goes off.
  createEffect(on([held, off], ([held]) => !held && setRefusal("")));
  return (
    <>
      <div class="bar-layouts" role="group" aria-label="Layouts">
        <For each={props.names()}>
          {(name) => <LayoutButton name={name} lit={props.layout() === name} stored={!isDesk(name)} changed={props.changed} learn={learnText({ Layout: { name } })} onPress={() => props.show(name)} />}
        </For>
        <Button label="+" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={props.add} />
        <Says why={unreadIn(props.engine.picture(), "Bar") ? unreadText("Bar") : ""} />
      </div>
      <Part says={refusal()}>
        <ReleaseButton engine={props.engine} programmer={props.programmer} refused={setRefusal} />
      </Part>
      <LowMasters engine={props.engine} />
    </>
  );
}
