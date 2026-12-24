import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show, type Accessor } from "solid-js";
import { blackoutGesture, pressUp, shownValue, targetStep, type BlackoutGesture, type PressEvent, type Target } from "./kit/machines";
import { ENGINE_GONE } from "./kit/situations";
import type { Engine } from "./engine";
import type { Command, MappingAction, Play, Reply } from "./engine-api";
import { learnText, masterName } from "./mapping";
import { Button, Fader, named, offWith, Picker, type Off } from "./kit/index";
import { type Picture, type Place, unreadIn, unreadText } from "./picture";

export interface ConnectedControl {
  engine: Engine;
  /** Identifies the connection that owns the gesture, from its first picture until it closes. */
  session: Accessor<symbol | undefined>;
}

/** The fault of a place when the engine sends a part that the place reads and the desk cannot read. The place shows only the values that the desk can read (FR10.1). */
export function Unread(props: { engine: Engine; place: Place }) {
  return (
    <Show when={unreadIn(props.engine.picture(), props.place)}>
      <p class="refusal" role="alert">{unreadText(props.place)}</p>
    </Show>
  );
}

/** Blackout is on, latched or held. A lost connection says it is off: the last picture can still hold it on. */
export const blackoutOn = (engine: Engine): boolean => engine.ready() && engine.picture()?.state.blackout === true;

/** The byte that a master fader sends at `percent`. It takes 0 to 100 and gives 0 to 255, with one rounding (50% = 128). */
export const masterLevel = (percent: number): number => Math.round((percent * 255) / 100);

/** The percent that a master fader shows for the byte that the engine reports. */
export const masterPercent = (level: number): number => Math.round((level * 100) / 255);

/** A play runs until it stops: a play in its Fade out is stopped for the operator (A 40). */
export const runsNow = (play: Play): boolean => !(typeof play.state === "object" && "FadingOut" in play.state);

/** Stops each play of the cue stack `look` that runs, with its Fade out. It gives the reason of the first refusal, or an empty text. */
export async function stopStack(engine: Engine, look: number): Promise<string> {
  const running = (engine.picture()?.state.plays ?? []).filter((play) => play.look === look && runsNow(play));
  const replies = await Promise.all(running.map((play) => engine.command({ StopLook: { play: play.play } })));
  return replies.map(commandError).find((why) => why !== undefined) ?? "";
}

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

/**
 * A button that does its work at the second press. After the first press it shows `again`, with `says` under it, and a press on another place cancels it. With no `again` the first press does the work.
 * The button is on its own line, so the second press at the same place lands on it. `onAsk` comes with the first press, for a refusal from before that goes then.
 */
export function SecondPress(props: { label: string; again: string | undefined; says?: string | undefined; colour?: "danger"; size?: "small"; off: Off | undefined; onAsk?: () => void; onPress: () => void }) {
  const [armed, setArmed] = createSignal(false);
  let button: HTMLElement | undefined;
  // When the button asks for another thing, the next press on it is a first press. A new picture with the same text cancels nothing.
  const again = createMemo(() => props.again);
  createEffect(on(again, () => setArmed(false), { defer: true }));
  // A click, not a pointer down: the button gets smaller, and a button beside it must not move away before the pointer comes up.
  const cancel = ({ target }: MouseEvent) => {
    if (!(target instanceof Node && button?.contains(target))) setArmed(false);
  };
  document.addEventListener("click", cancel, true);
  onCleanup(() => document.removeEventListener("click", cancel, true));
  const press = () => {
    const asks = !armed() && Boolean(again());
    setArmed(asks);
    if (!asks) return props.onPress();
    props.onAsk?.();
    // The button is larger now: its view scrolls when `says` is below its edge. The button then still covers the place of the first press.
    button?.scrollIntoView({ block: "nearest" });
  };
  return (
    <div data-asks ref={(element) => (button = element)}>
      <Button {...(props.colour && { colour: props.colour })} {...(props.size && { size: props.size })} label={(armed() && again()) || props.label} {...(armed() && props.says && { sub: props.says })} {...offWith(props.off)} onPress={press} />
    </div>
  );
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
  async function send(command: Command) {
    const turn = press;
    const connection = props.session();
    const reply = await props.engine.command(command);
    if (press === turn && props.session() === connection) {
      const error = commandError(reply);
      if (error) setReason(error);
    }
    return reply;
  }
  return { reason, clear, send };
}

/** What Undo says while it has no change to take back. */
export const NO_CHANGE = "No change to undo";

/** Why the only cue of a cue stack cannot go (CUE-REMOVE). */
export const LAST_CUE = "Use Remove in Execute for the full cue stack.";

/** Why the desk refuses a change or a removal while Lock is on (A 36). */
export const LOCKED = "Execute is locked.";

export function commandError(reply: Reply | undefined): string | undefined {
  if (!reply) return "The engine disconnected before answering.";
  if (reply === "Stopping") return "The engine is stopping.";
  if (reply === "Failed") return "The engine could not apply the command.";
  if (typeof reply !== "object" || !("Refused" in reply)) return;
  const reason = reply.Refused.reason;
  if (reason === "QueueFull") return "The engine's command queue is full.";
  if (reason === "PlayFull") return "All playback slots are in use.";
  if (reason === "NoSuchLook") return "This look is no longer in the show.";
  if (reason === "WorkLimit") return "This command exceeds the engine's work limit.";
  if (reason === "EmptyProgrammer") return "The programmer holds no value.";
  if (reason === "NothingToUndo") return NO_CHANGE;
  if (reason === "LastCue") return LAST_CUE;
  if (reason === "Locked") return LOCKED;
  if (reason === "InvalidName") return "Type a name that is not in use.";
  if (typeof reason === "object" && "TooManyEntries" in reason) return "The programmer holds too many different values for one cue.";
  if (typeof reason === "object" && "TooManyGroupMasters" in reason) return `The desk has at most ${reason.TooManyGroupMasters.most} group masters.`;
  if (typeof reason === "object" && "TooManyXyPads" in reason) return `Execute has at most ${reason.TooManyXyPads.most} XY pads.`;
  if (typeof reason === "object" && "TooManyColourPalettes" in reason) return `Execute holds the colour palettes of at most ${reason.TooManyColourPalettes.most} groups.`;
  if (reason === "NoSuchLayout") return "This layout is no longer in the show file.";
  if (reason === "InvalidLayoutName") return "Type a name that no layout has.";
  if (reason === "InvalidStackName") return "Type a name that no other cue stack has.";
  if (typeof reason === "object" && "TooManyMappings" in reason) return `The desk has at most ${reason.TooManyMappings.most} mappings.`;
  if (typeof reason === "object" && "TooManyLayouts" in reason) return `The desk has at most ${reason.TooManyLayouts.most} stored layouts.`;
  return `The engine refused this command (${typeof reason === "string" ? reason : Object.keys(reason)[0]}).`;
}

/** Whether a key press goes into a text: then the key is no command of the desk. */
export const isTyping = (target: EventTarget | null): boolean => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export function BlackoutButton(props: ConnectedControl) {
  const feedback = commandFeedback(props);
  const latch = inputTarget<boolean>(props);
  let gesture: BlackoutGesture = "idle";
  createEffect(on(props.session, () => { gesture = "idle"; }));

  function press(event: PressEvent | "spaceDown" | "spaceUp") {
    const state = props.engine.picture()?.state;
    if (!props.session() || !state) return;
    const latched = latch.read(state.blackout_hold.latched);
    const next = blackoutGesture(gesture, event, latched);
    if ((event === "down" || event === "spaceDown") && next.state !== gesture) feedback.clear();
    gesture = next.state;
    for (const command of next.commands) {
      const response = feedback.send(command);
      if ("SetBlackoutLatch" in command) {
        const settle = latch.expect(command.SetBlackoutLatch.on);
        void response.then((reply) => settle(reply === "Accepted"));
      }
    }
  }

  const key = (event: KeyboardEvent) => {
    if (event.key !== " " || !props.session()) return;
    const typing = isTyping(event.target);
    if (!typing) event.preventDefault(); // Space must not also click the focused button or pad.
    if (event.type === "keyup") press("spaceUp"); // The focus can move into a field while Space is down.
    else if (!typing && !event.repeat) press("spaceDown");
  };
  const letGo = () => press("spaceUp");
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
    <div>
      <Button colour="danger" label={name()} says={name()} filled={active()}
        sub={active() && !props.engine.picture()?.state.blackout_hold.latched ? "While held" : undefined}
        off={props.engine.ready() ? undefined : ENGINE_GONE}
        learn={learnText("Blackout")}
        holds={["Blackout", "Blackout on", "While held"]} onPress={() => {}}
        held={{ onDown: () => press("down"), onUp: (ms) => press(pressUp(ms)), onLost: () => press("cancel") }} />
      <Show when={feedback.reason()}>{(reason) => <p class="refusal" role="alert">{reason()}</p>}</Show>
    </div>
  );
}

/**
 * The Grand Master and each group master are in percent on the screen and a byte on the wire (DP2.2, A 37). The fader shows the `level` that the engine reports.
 * After a step, the fader shows the value it sent until the first picture after the reply. So a fast next step starts from the sent value.
 */
export function MasterFader(props: ConnectedControl & { label: string; learn: MappingAction; ring?: boolean; level: number; command: (level: number) => Command }) {
  const feedback = commandFeedback(props);
  const level = inputTarget<number>(props);
  const shown = () => level.read(masterPercent(props.level));
  return (
    <div class="master">
      <Fader label={props.label} learn={learnText(props.learn)} ring={props.ring === true} most={100} value={shown()}
        off={props.engine.ready() ? undefined : ENGINE_GONE}
        onChange={(percent) => {
          feedback.clear();
          const settle = level.expect(percent);
          void feedback.send(props.command(masterLevel(percent))).then((reply) => settle(reply === "Accepted"));
        }} />
      <Show when={feedback.reason()}>{(reason) => <p class="refusal" role="alert">{reason()}</p>}</Show>
    </div>
  );
}

/** Adds or removes the group master of the picked group (MASTER-REMOVE). The picked group belongs to this window. A group that is no longer in the picture is not picked. */
function GroupMasterOf(props: ConnectedControl) {
  const feedback = commandFeedback(props);
  const [picked, setPicked] = createSignal("");
  const groups = createMemo(() => (props.engine.picture()?.groups ?? []).map((group) => group.name), [], {
    equals: (was, now) => was.length === now.length && was.every((name, at) => name === now[at]),
  });
  const options = createMemo(() => named(groups()));
  const group = () => (groups().includes(picked()) ? picked() : "");
  const mastered = () => props.engine.picture()?.group_masters.some((master) => master.group === group()) ?? false;
  const off = () => {
    if (group() === "") return "Select a group.";
    if (mastered()) return "This group has a group master.";
    return props.engine.ready() ? undefined : ENGINE_GONE;
  };
  return (
    <div class="add-group-master">
      <Picker kind="segments" label="Group" options={options()} picked={group()} onPick={(name) => setPicked(name)} />
      <Button label="Add group master" {...offWith(off())} onPress={() => {
        feedback.clear();
        void feedback.send({ AddGroupMaster: { group: group() } });
      }} />
      <Show when={mastered()}>
        <SecondPress colour="danger" label="Remove group master" again={`Press again to remove ${masterName(group())}`} says={backToFull(group(), props.engine.picture())} off={props.engine.ready() ? undefined : ENGINE_GONE}
          onAsk={feedback.clear}
          onPress={() => {
            feedback.clear();
            void feedback.send({ RemoveGroupMaster: { group: group() } });
          }} />
      </Show>
      <Show when={feedback.reason()}>{(reason) => <p class="refusal" role="alert">{reason()}</p>}</Show>
    </div>
  );
}

/** The group masters of the view Masters. Blackout and the Grand Master are in the bar. The gestures belong to this window. Every label and play state comes from its engine subscription. */
export function PlaybackControls(props: { engine: Engine }) {
  const session = createMemo(() => props.engine.ready() ? Symbol() : undefined);
  const masters = () => props.engine.picture()?.group_masters ?? [];
  const levelOf = (group: string) => masters().find((master) => master.group === group)?.level ?? 255;
  return (
    <section aria-label="Masters" class="playback" classList={{ "is-dark": props.engine.ready() && props.engine.picture()?.state.blackout }}>
      <div class="masters">
        {/* By name, so that a fader keeps its sent value and its focus when a new picture comes. */}
        <For each={masters().map((master) => master.group)}>
          {(group) => (
            <MasterFader engine={props.engine} session={session} label={masterName(group)} learn={{ Level: { GroupMaster: { group } } }} level={levelOf(group)}
              command={(level) => ({ SetGroupMaster: { group, level } })} />
          )}
        </For>
      </div>
      <GroupMasterOf engine={props.engine} session={session} />
      <Unread engine={props.engine} place="Masters" />
    </section>
  );
}
