import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show, type Accessor } from "solid-js";
import { shownValue, targetStep, type Target } from "./kit/machines";
import type { Engine } from "./engine";
import type { Command, MappingAction, Play, Press, Reply } from "./engine-api";
import { learnText, masterName } from "./mapping";
import { Button, Confirm, Fader, named, offWith, Picker, Row, Stack, View } from "./kit/index";
import type { Picture } from "./picture";
import { commandError } from "./refusals";

export interface ConnectedControl {
  engine: Engine;
  /** Identifies the connection that owns the gesture, from its first picture until it closes. */
  session: Accessor<symbol | undefined>;
}

/** Blackout is on, latched or held. A lost connection says it is off: the last picture can still hold it on. */
export const blackoutOn = (engine: Engine): boolean => engine.ready() && engine.picture()?.state.blackout === true;

/** The byte that a master fader sends at `percent`. It takes 0 to 100 and gives 0 to 255, with one rounding (50% = 128). */
export const masterLevel = (percent: number): number => Math.round((percent * 255) / 100);

/** The percent that a master fader shows for the byte that the engine reports. */
export const masterPercent = (level: number): number => Math.round((level * 100) / 255);

/** The play of the cue stack `stack` while it runs. The engine gives only the plays that run (A 40), and a cue stack has one at most. */
export const playOf = (engine: Engine, stack: number): Play | undefined => engine.picture()?.state.plays.find((play) => play.stack === stack);

/** The level of the fader of the cue stack `stack`, as Execute or the take of the open song has it on (RECORD-LIVE). `undefined` while it is off. */
export const stackLevel = (engine: Engine, stack: number): number | undefined =>
  playOf(engine, stack)?.level ?? engine.picture()?.song_stacks?.find((each) => each.stack === stack && each.take !== null)?.take ?? undefined;

/** Stops the cue stack `stack` with its Fade out, in Execute or in the take of the open song. It gives the reason of a refusal, or an empty text. */
export const stopStack = async (engine: Engine, stack: number): Promise<string> => commandError(await engine.command({ StopStack: { stack } })) ?? "";

/** The next press can use an unanswered command. The first picture after its reply restores the engine as its input. */
export function inputTarget<T>(props: ConnectedControl) {
  let target: Target<T> = { sent: 0 };
  const frame = () => props.engine.picture()?.state.frame;
  createEffect(on(props.session, () => { target = { sent: target.sent }; }));
  return {
    read(reported: T): T {
      target = targetStep(target, { picture: frame() });
      return shownValue(target, reported);
    },
    expect(value: T) {
      target = targetStep(target, { send: value });
      const n = target.sent;
      return (accepted: boolean) => { target = targetStep(target, { reply: n, accepted, frame: frame() }); };
    },
  };
}

/** What the first press on a Remove says when the group master of `group` goes and is below 100%. */
export const backToFull = (group: string, picture: Picture | undefined): string | undefined =>
  picture?.group_masters.some((master) => master.group === group && master.level < 255) ? `${group} goes back to 100%` : undefined;

/** Each control keeps the engine's refusal visible until the next press on that control. */
export function commandFeedback(props: ConnectedControl) {
  const [reason, setReason] = createSignal("");
  let press = 0;
  function clear() {
    press++;
    setReason("");
  }
  /** Keeps why the engine refused `request`. A reply that comes after the next press, after `clear` or on another connection says nothing. */
  async function hear(request: Promise<Reply | undefined>) {
    const turn = press;
    const connection = props.session();
    const reply = await request;
    if (press === turn && props.session() === connection) {
      const error = commandError(reply);
      if (error) setReason(error);
    }
    return reply;
  }
  return { reason, clear, hear, send: (command: Command) => hear(props.engine.command(command)) };
}

export type Feedback = ReturnType<typeof commandFeedback>;

/** Whether a key press goes into a text: then the key is no command of the desk. */
export const isTyping = (target: EventTarget | null): boolean => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/** Blackout, with the key that holds it. `feedback` has the refusal of the engine: the caller shows it. */
export function BlackoutButton(props: ConnectedControl & { feedback: Feedback }) {
  /** The presses of this window that are down on this connection: Space with Flash, and the button with Hybrid. */
  const down = new Set<Press>();
  createEffect(on(props.session, () => down.clear()));

  /** The press `source` goes down or comes up. The engine decides what it means. A press that the system took sends that it is lost. */
  function press(on: boolean, source: Press, command: Command = { Blackout: { on, press: source } }) {
    if (!props.session() || down.has(source) === on) return;
    if (on) {
      down.add(source);
      props.feedback.clear();
    } else down.delete(source);
    void props.feedback.send(command);
  }

  const key = (event: KeyboardEvent) => {
    if (event.key !== " " || !props.session()) return;
    const typing = isTyping(event.target);
    if (!typing) event.preventDefault(); // Space must not also click the focused button or pad.
    if (event.type === "keyup") press(false, "Flash"); // The focus can move into a field while Space is down.
    else if (!typing && !event.repeat) press(true, "Flash");
  };
  const letGo = () => press(false, "Flash");
  const visibility = () => { if (document.hidden) letGo(); };
  onMount(() => {
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    window.addEventListener("blur", letGo);
    document.addEventListener("visibilitychange", visibility);
  });
  onCleanup(() => {
    window.removeEventListener("keydown", key);
    window.removeEventListener("keyup", key);
    window.removeEventListener("blur", letGo);
    document.removeEventListener("visibilitychange", visibility);
  });
  const active = () => blackoutOn(props.engine);
  const name = () => active() ? "Blackout on" : "Blackout";
  return (
    <Button colour="danger" label={name()} says={name()} filled={active()}
      sub={active() && !props.engine.picture()?.state.blackout_hold.latched ? "While held" : "Key Space"}
      learn={learnText("Blackout")}
      holds={["Blackout", "Blackout on", "While held", "Key Space"]} onPress={() => {}}
      held={{ onDown: () => press(true, "Hybrid"), onUp: () => press(false, "Hybrid"), onLost: () => press(false, "Hybrid", "BlackoutLost") }} />
  );
}

/**
 * The Grand Master and each group master are in percent on the screen and a byte on the wire (DP2.2, A 37). The fader shows the `level` that the engine reports.
 * After a step, the fader shows the value it sent until the first picture after the reply. So a fast next step starts from the sent value.
 * `feedback` has the refusal of the engine: the caller shows it.
 */
export function MasterFader(props: ConnectedControl & { label: string; learn: MappingAction; ring?: boolean; level: number; command: (level: number) => Command; feedback: Feedback; beside?: boolean }) {
  const level = inputTarget<number>(props);
  const shown = () => level.read(masterPercent(props.level));
  return (
    <Fader label={props.label} learn={learnText(props.learn)} ring={props.ring === true} beside={props.beside === true} most={100} value={shown()}
      onChange={(percent) => {
        props.feedback.clear();
        const settle = level.expect(percent);
        void props.feedback.send(props.command(masterLevel(percent))).then((reply) => settle(reply === "Accepted"));
      }} />
  );
}

/** Adds or removes the group master of the picked group (MASTER-REMOVE). The picked group belongs to this window. A group that is no longer in the picture is not picked. */
function GroupMasterOf(props: ConnectedControl & { feedback: Feedback }) {
  const [picked, setPicked] = createSignal("");
  const groups = createMemo(() => (props.engine.picture()?.groups ?? []).map((group) => group.name), [], {
    equals: (was, now) => was.length === now.length && was.every((name, at) => name === now[at]),
  });
  const options = createMemo(() => named(groups()));
  const group = () => (groups().includes(picked()) ? picked() : "");
  const mastered = () => props.engine.picture()?.group_masters.some((master) => master.group === group()) ?? false;
  const off = () => (group() === "" ? "Select a group." : mastered() ? "This group has a group master." : undefined);
  return (
    <Stack tall>
      <Row>
        <Picker kind="segments" label="Group" options={options()} picked={group()} onPick={(name) => setPicked(name)} />
      </Row>
      <Row>
        <Button label="Add group master" {...offWith(off())} onPress={() => {
          props.feedback.clear();
          void props.feedback.send({ AddGroupMaster: { group: group() } });
        }} />
      </Row>
      <Show when={mastered()}>
        <Row>
          <Confirm colour="danger" label="Remove group master" again={`Press again to remove ${masterName(group())}`} says={backToFull(group(), props.engine.picture())}
            onAsk={props.feedback.clear}
            onPress={() => {
              props.feedback.clear();
              void props.feedback.send({ RemoveGroupMaster: { group: group() } });
            }} />
        </Row>
      </Show>
    </Stack>
  );
}

/**
 * The group masters of the view Masters, their faders over the choice of a group. Blackout and the Grand Master are in the bar.
 * The gestures belong to this window. Every label and play state comes from its engine subscription.
 */
export function PlaybackControls(props: { engine: Engine }) {
  const session = createMemo(() => props.engine.ready() ? Symbol() : undefined);
  const feedback = commandFeedback({ engine: props.engine, session });
  const masters = () => props.engine.picture()?.group_masters ?? [];
  const levelOf = (group: string) => masters().find((master) => master.group === group)?.level ?? 255;
  return (
    <View name="Masters" refused={feedback.reason()}>
      <Row kind="fill">
        {/* By name, so that a fader keeps its sent value and its focus when a new picture comes. */}
        <For each={masters().map((master) => master.group)}>
          {(group) => (
            <MasterFader engine={props.engine} session={session} label={masterName(group)} learn={{ Level: { GroupMaster: { group } } }} level={levelOf(group)}
              command={(level) => ({ SetGroupMaster: { group, level } })} feedback={feedback} />
          )}
        </For>
      </Row>
      <GroupMasterOf engine={props.engine} session={session} feedback={feedback} />
    </View>
  );
}
