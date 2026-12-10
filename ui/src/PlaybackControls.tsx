import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show, type Accessor } from "solid-js";
import { blackoutGesture, pressUp, shownValue, targetStep, type BlackoutGesture, type PressEvent, type Target } from "./kit/machines";
import { ENGINE_GONE } from "./kit/situations";
import type { Engine } from "./engine";
import type { Command, Reply } from "./engine-api";
import { Button, Fader } from "./kit/index";

interface ConnectedControl {
  engine: Engine;
  /** Identifies the connection that owns the gesture, from its first picture until it closes. */
  session: Accessor<symbol | undefined>;
}

/** The byte that `SetMaster` sends for a Grand Master fader at `percent`. It takes 0 to 100 and gives 0 to 255, with one rounding (50% = 128). */
const masterLevel = (percent: number): number => Math.round((percent * 255) / 100);

/** The percent that a Grand Master fader shows for the byte that the engine reports. */
const masterPercent = (level: number): number => Math.round((level * 100) / 255);

/** The next press can use an unanswered command. The first picture after its reply restores the engine as its input. */
function inputTarget<T>(props: ConnectedControl) {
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

/** Each control keeps the engine's refusal visible until the next press on that control. */
function commandFeedback(props: ConnectedControl) {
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
  if (typeof reason === "object" && "TooManyEntries" in reason) return "The programmer holds too many different values for one cue.";
  return `The engine refused this command (${typeof reason === "string" ? reason : Object.keys(reason)[0]}).`;
}

function BlackoutButton(props: ConnectedControl) {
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
    const target = event.target;
    const typing = target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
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
  const active = () => props.engine.ready() && props.engine.picture()?.state.blackout === true;
  const name = () => active() ? "Blackout on" : "Blackout";
  return (
    <div>
      <Button colour="danger" label={name()} says={name()} filled={active()}
        sub={active() && !props.engine.picture()?.state.blackout_hold.latched ? "While held" : undefined}
        off={props.engine.ready() ? undefined : ENGINE_GONE}
        holds={["Blackout", "Blackout on", "While held"]} onPress={() => {}}
        held={{ onDown: () => press("down"), onUp: (ms) => press(pressUp(ms)), onLost: () => press("cancel") }} />
      <Show when={feedback.reason()}>{(reason) => <p class="refusal" role="alert">{reason()}</p>}</Show>
    </div>
  );
}

/**
 * Grand Master is in percent on the screen and a byte on the wire (DP2.2). The fader shows the value that the engine reports.
 * After a step, the fader shows the value it sent until the first picture after the reply. So a fast next step starts from the sent value.
 */
function MasterFader(props: ConnectedControl) {
  const feedback = commandFeedback(props);
  const level = inputTarget<number>(props);
  const shown = () => level.read(masterPercent(props.engine.picture()?.state.master ?? 255));
  return (
    <div class="master">
      <Fader label="Grand Master" most={100} value={shown()}
        off={props.engine.ready() ? undefined : ENGINE_GONE}
        onChange={(percent) => {
          feedback.clear();
          const settle = level.expect(percent);
          void feedback.send({ SetMaster: { level: masterLevel(percent) } }).then((reply) => settle(reply === "Accepted"));
        }} />
      <Show when={feedback.reason()}>{(reason) => <p class="refusal" role="alert">{reason()}</p>}</Show>
    </div>
  );
}

/** The gestures belong to this window. Every label and play state comes from its engine subscription. */
export function PlaybackControls(props: { engine: Engine }) {
  const session = createMemo(() => props.engine.ready() ? Symbol() : undefined);
  return (
    <section aria-label="Playback" class="playback" classList={{ "is-dark": props.engine.ready() && props.engine.picture()?.state.blackout }}>
      <div class="masters">
        <BlackoutButton engine={props.engine} session={session} />
        <MasterFader engine={props.engine} session={session} />
      </div>
    </section>
  );
}
