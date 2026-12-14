import { createSignal, For, on, onCleanup, createEffect } from "solid-js";
import { named, Picker } from "../../../ui/src/kit/index.ts";
import { Pad } from "../kit/Pad.tsx";
import { padCancelCommand, padReleaseCommand, padStatus } from "./pad-logic.js";

const MODES = { Flash: "flash", Toggle: "toggle", Hybrid: "hybrid" };
const LAUNCHES = { Now: "now", Beat: "beat", Bar: "bar" };
const nameOf = (table, value) => Object.keys(table).find((name) => table[name] === value);

export function LabPads(props) {
  const [mode, setMode] = createSignal("flash");
  const [launch, setLaunch] = createSignal("now");
  return (
    <section class="lab-pads" aria-label="Pads">
      <div class="lab-pads-modes">
        <Picker
          kind="segments"
          size="small"
          label="Pad mode"
          options={named(Object.keys(MODES))}
          picked={nameOf(MODES, mode())}
          onPick={(name) => setMode(MODES[name])}
        />
        <Picker
          kind="segments"
          size="small"
          label="Pad launch"
          options={named(Object.keys(LAUNCHES))}
          picked={nameOf(LAUNCHES, launch())}
          onPick={(name) => setLaunch(LAUNCHES[name])}
        />
      </div>
      <div class="lab-pads-grid">
        <For each={props.show.state().project.pads ?? []}>
          {(pad) => <LabPad pad={pad} show={props.show} mode={mode()} launch={launch()} />}
        </For>
      </div>
    </section>
  );
}

// One press owns one play: a hold is a flash, a tap in Toggle or Hybrid latches.
function LabPad(props) {
  const [owned, setOwned] = createSignal(null);
  const [feedback, setFeedback] = createSignal("");
  let press = null;

  const ownedPlay = () =>
    props.show.state().performance.plays.find((play) => play.id === owned()) ?? null;

  function send(command) {
    const result = props.show.dispatch(command);
    setFeedback(result.refused ?? "");
    return result;
  }

  function start() {
    if (press) return;
    const current = ownedPlay();
    if (current && props.mode !== "flash" && !current.flash) {
      if (!send({ type: "StopLook", playId: current.id }).refused) setOwned(null);
      return;
    }
    if (current) return;
    const before = new Set(props.show.current().performance.plays.map((play) => play.id));
    const result = send({
      type: "StartLook",
      lookId: props.pad.lookId,
      rank: "manual",
      flash: props.mode !== "toggle",
      launch: props.launch,
    });
    if (result.refused) return;
    const started = result.state.performance.plays.find(
      (play) => !before.has(play.id) && play.lookId === props.pad.lookId && play.rank === "manual",
    );
    if (!started) return;
    setOwned(started.id);
    press = { mode: props.mode, startedAt: window.performance.now(), playId: started.id };
  }

  function release(heldMs) {
    const done = press;
    press = null;
    if (!done) return;
    const command = padReleaseCommand(done.mode, heldMs, done.playId);
    if (command && !send(command).refused && command.type === "EndFlash") setOwned(null);
  }

  function cancel() {
    const playId = press?.playId ?? owned();
    press = null;
    const command = padCancelCommand(
      props.show.current().performance.plays.find((play) => play.id === playId) ?? null,
    );
    if (command && !send(command).refused) setOwned(null);
  }

  // The keyboard holds a pad as a finger does: Space down starts, Space up releases.
  function keyDown(event) {
    if (event.key !== " ") return;
    event.preventDefault();
    if (!event.repeat) start();
  }
  function keyUp(event) {
    if (event.key !== " ") return;
    event.preventDefault();
    if (press) release(window.performance.now() - press.startedAt);
  }

  // A new pad mode starts clean: what this pad played in the old mode stops.
  createEffect(on(() => props.mode, cancel, { defer: true }));
  onCleanup(cancel);

  const padState = () => {
    const play = ownedPlay();
    if (!play || play.state === "waiting" || play.state === "queued") return "idle";
    return play.flash ? "flash" : "manual";
  };

  return (
    <div
      class="lab-pad"
      data-pad-id={props.pad.id}
      data-play-id={ownedPlay()?.id ?? ""}
      data-state={padStatus(ownedPlay()).toLowerCase()}
      onKeyDown={keyDown}
      onKeyUp={keyUp}
      onFocusOut={() => press && cancel()}
    >
      <Pad
        label={props.pad.label}
        colours={[props.pad.color ?? "#ef3e7b"]}
        state={padState()}
        onDown={start}
        onUp={release}
        onLost={cancel}
      />
      <p class="lab-pad-status" role="status" aria-live="polite">
        {feedback() || padStatus(ownedPlay())}
      </p>
    </div>
  );
}
