import { createMemo, createSignal, type JSX, Show } from "solid-js";
import { useFabric } from "../fabric/store";
import { createShow, type Setting, type Stack } from "../fabric/today-show";
import { View } from "../fabric/View";
import type { ChaseOrder, HeldPress, StackTiming } from "../engine-api";
import { Fader, Field, named, Picker } from "../kit/index";
import { Steps } from "./Steps";

const HELD: Record<HeldPress, string> = { AtOnce: "No fade", FadeTimes: "Fade times" };
const TIMING: Record<StackTiming, string> = { Chase: "Chase", Cue: "Go" };
const ORDER: Record<ChaseOrder, string> = { Loop: "Loop", OneTime: "One time", PingPong: "Ping-pong", Random: "Random" };
const NO_SOLO = "None";
const PARTS = ["Button", "Cue stack", "Priority"] as const;

/** How the selected button and its cue stack work. */
export function ButtonSettings() {
  const { part } = useFabric();
  const { controlAt, cell, levelOf, runsOf, set, setLevel, stack, stacks } = part(createShow);
  /** The part that shows where the widget has no room for all of them. */
  const [shown, setShown] = createSignal<string>(PARTS[0]);
  const Choice = <T extends string>(props: { of: Stack; label: string; options: readonly T[]; says?: Record<T, string>; picked: T; to: (value: T) => Setting }) => {
    const nameOf = (value: T) => props.says?.[value] ?? value;
    return <Picker kind="list" label={props.label} options={named(props.options.map(nameOf))} picked={nameOf(props.picked)} onPick={(name) => { const value = props.options.find((each) => nameOf(each) === name); if (value !== undefined) void set(props.of, props.to(value)); }} />;
  };
  const Part = (props: { name: (typeof PARTS)[number]; title: string; children: JSX.Element }) => <section data-shows={shown() === props.name ? "" : undefined}><h3>{props.title}</h3>{props.children}</section>;
  const solos = createMemo(() => [NO_SOLO, ...new Set(["A", "B", "C", "D", ...stacks().flatMap(({ solo }) => (solo === "" ? [] : [solo]))])]);
  const none = () => { const at = cell(); return at && controlAt(at) ? "This control has no settings." : "Right-click a button of the page to change what a press on it does."; };
  return (
    <View name="Button settings" reading={stack()?.name ?? ""}>
      <Show when={stack()} fallback={<p class="s-none">{none()}</p>}>
        {(of) => (
          <div class="s-set">
            <div class="s-parts"><Picker kind="segments" label="Settings" options={named(PARTS)} picked={shown()} onPick={setShown} /></div>
            <Show when={of().button}>
              {(button) => (
                <Part name="Button" title="Button">
                  <Choice of={of()} label="Press" options={["Hybrid", "Toggle", "Flash", "Fader"] as const} picked={button().playback === "Fader" ? "Fader" : button().press} to={(press) => ({ press })} />
                  <Show when={button().playback === "Button" && button().press !== "Toggle"}><Choice of={of()} label="Held press" options={["AtOnce", "FadeTimes"] as const} says={HELD} picked={button().held} to={(held) => ({ held })} /></Show>
                  <Show when={button().playback === "Button"}><Choice of={of()} label="Start" options={["Now", "Beat", "Bar"] as const} picked={button().start} to={(start) => ({ start })} /></Show>
                  <Steps label="Columns" value={button().columns} onStep={(columns) => void set(of(), { columns })} />
                  <Steps label="Rows" value={button().rows} onStep={(rows) => void set(of(), { rows })} />
                </Part>
              )}
            </Show>
            <Part name="Cue stack" title="Cue stack">
              <Show when={runsOf(of().id)}><div class="s-level"><Fader across label="Level" most={100} value={levelOf(of().id)} onChange={(percent) => void setLevel(of().id, Math.max(1, percent))} /></div></Show>
              <Choice of={of()} label="Next cue" options={["Chase", "Cue"] as const} says={TIMING} picked={of().timing} to={(timing) => ({ timing })} />
              <Show when={of().cues > 1 && of().timing === "Chase"}><Choice of={of()} label="Order" options={["Loop", "OneTime", "PingPong", "Random"] as const} says={ORDER} picked={of().order} to={(order) => ({ order })} /></Show>
              <Choice of={of()} label="Speed" options={["Half", "Normal", "Double"] as const} picked={of().speed} to={(speed) => ({ speed })} />
              <Choice of={of()} label="Time unit" options={["Seconds", "Beats"] as const} picked={of().unit} to={(unit) => ({ unit })} />
              <Field kind="text" label="Fade out" value={String(of().fadeOut)} refuse={(text) => (/^\d+(\.\d+)?$/.test(text) ? undefined : "Type a number, 0 or higher")} onText={(text) => void set(of(), { fadeOut: Number(text) })} />
            </Part>
            <Part name="Priority" title="With other cue stacks">
              <Choice of={of()} label="Priority level" options={["Low", "Normal", "High"] as const} picked={of().priority} to={(priority) => ({ priority })} />
              <Choice of={of()} label="Solo group" options={solos()} picked={of().solo || NO_SOLO} to={(solo) => ({ solo: solo === NO_SOLO ? "" : solo })} />
            </Part>
          </div>
        )}
      </Show>
    </View>
  );
}
