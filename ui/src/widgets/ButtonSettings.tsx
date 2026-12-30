import { createMemo, createSignal, createUniqueId, For, type JSX, Show } from "solid-js";
import { useFabric } from "../fabric/store";
import { createShow, cssOf, type Stack } from "../fabric/today-show";
import { View } from "../fabric/View";
import type { ChaseOrder, HeldPress, StackTiming } from "../engine-api";
import { Button, Fader, Field, named, Picker, readNumber } from "../kit/index";
import { nameFault, secondsFault } from "../refusals";
import { Steps } from "./Steps";

const HELD: Record<HeldPress, string> = { AtOnce: "Off", FadeTimes: "On" };
const TIMING: Record<StackTiming, string> = { Chase: "Automatic", Cue: "Go" };
const ORDER: Record<ChaseOrder, string> = { Loop: "Loop", OneTime: "Once", PingPong: "Ping-pong", Random: "Random" };
const NO_SOLO = "None";
const PARTS = ["Button", "Cue stack", "Priority", "Note"] as const;

/** The colour of the buttons of a cue stack on the controller: the one of its light, or a colour palette. */
function Colour(props: { of: Stack }) {
  const { set, tints } = useFabric().part(createShow);
  const [isOpen, setOpen] = createSignal(false);
  const isNow = ({ red, green, blue }: ReturnType<typeof tints>[number]["colour"]) => { const now = props.of.colour; return now !== undefined && now.red === red && now.green === green && now.blue === blue; };
  return (
    <div class="s-tints" role="group" aria-label="Colour">
      <span>Colour</span>
      <div>
        <Button local label="Same as the cue" filled={props.of.colour === undefined} onPress={() => { setOpen(false); void set(props.of, { colour: null }); }} />
        <Button local label="Custom" filled={props.of.colour !== undefined} onPress={() => setOpen(!isOpen())} />
        <Show when={isOpen()}><For each={tints()}>{({ name, colour }) => <button type="button" title={name} aria-label={name} aria-pressed={isNow(colour)} style={{ background: cssOf(colour) }} onClick={() => void set(props.of, { colour })} />}</For></Show>
      </div>
    </div>
  );
}

/** What the operator writes about a cue stack. A note that is too long stays in the field with the reason. */
function Note(props: { of: Stack }) {
  const { set } = useFabric().part(createShow);
  const [why, setWhy] = createSignal<string>();
  const reason = createUniqueId();
  const save = (text: string) => { const fault = nameFault(text, "note"); setWhy(fault); if (fault === undefined) void set(props.of, { note: text }); };
  return <><textarea class="s-note" aria-label="Note" placeholder="For example: only in the break" value={props.of.note} aria-invalid={why() !== undefined} aria-describedby={why() === undefined ? undefined : reason} onInput={() => setWhy(undefined)} onChange={(event) => save(event.currentTarget.value.trim())} onKeyDown={(event) => { if (event.key === "Escape") event.currentTarget.blur(); }} /><Show when={why()}><span class="k-reason" id={reason} ref={(line) => queueMicrotask(() => line.scrollIntoView({ block: "nearest" }))}>{why()}</span></Show></>;
}

/** How the selected button and its cue stack work. */
export function ButtonSettings() {
  const { part } = useFabric();
  const { cell, levelOf, nameOf, placesOf, runsOf, set, setButton, setLevel, stack, stacks } = part(createShow);
  /** The part that shows where the widget has no room for all of them. */
  const [asked, setShown] = createSignal<string>(PARTS[0]);
  const parts = () => PARTS.filter((name) => (name === "Button" ? cell() : stack()) !== undefined);
  const shown = () => parts().find((name) => name === asked()) ?? parts()[0];
  const Choice = <T extends string>(props: { label: string; options: readonly T[]; says?: Record<T, string>; picked: T; to: (value: T) => unknown }) => {
    const nameOf = (value: T) => props.says?.[value] ?? value;
    return <Picker kind="list" label={props.label} options={named(props.options.map(nameOf))} picked={nameOf(props.picked)} onPick={(name) => { const value = props.options.find((each) => nameOf(each) === name); if (value !== undefined) void props.to(value); }} />;
  };
  const Part = (props: { name: (typeof PARTS)[number]; title: string; children: JSX.Element }) => <section data-shows={shown() === props.name ? "" : undefined}><h3>{props.title}</h3>{props.children}</section>;
  const solos = createMemo(() => [NO_SOLO, ...new Set(["A", "B", "C", "D", ...stacks().flatMap(({ solo }) => (solo === "" ? [] : [solo]))])]);
  /** The selected button, or the last one while its settings close. */
  const lastCell = createMemo<ReturnType<typeof cell>>((was) => cell() ?? was);
  const button = () => lastCell()!;
  /** The cue stack has other buttons, and the settings of the part Button are only for the selected one. */
  const others = (id: number) => placesOf(id).length - (cell()?.stack === id ? 1 : 0);
  return (
    <View name="Button settings" reading={cell() ? nameOf(cell()!) : (stack()?.name ?? "")}>
      <Show when={cell() ?? stack()} fallback={<p class="s-none">Right-click a button on the page to change what it does when you click it.</p>}>
        <div class="s-set">
          <div class="s-parts"><Picker kind="segments" label="Settings" options={named(parts())} picked={shown() ?? ""} onPick={setShown} /></div>
          <Show when={cell()}>
            <Part name="Button" title={button().control === undefined ? "Button" : "Control"}>
              <Show when={button().control === undefined}>
                <Choice label="Press" options={["Hybrid", "Toggle", "Flash", "Go", "Fader"] as const} picked={button().playback === "Fader" ? "Fader" : button().press} to={(press) => setButton(button(), { press })} />
                <Show when={button().playback === "Button" && (button().press === "Hybrid" || button().press === "Flash")}><Choice label="Fade when held" options={["AtOnce", "FadeTimes"] as const} says={HELD} picked={button().held} to={(held) => setButton(button(), { held })} /></Show>
                <Show when={button().playback === "Button" && button().press !== "Go"}><Choice label="Start" options={["Now", "Beat", "Bar"] as const} picked={button().start} to={(start) => setButton(button(), { start })} /></Show>
              </Show>
              <Show when={button().playback === "Button" && stack()}>{(of) => <Colour of={of()} />}</Show>
              <div class="s-size">
                <Steps label="Width" less="Narrower" more="Wider" value={button().columns} onStep={(columns) => void setButton(button(), { columns })} />
                <Steps label="Height" less="Lower" more="Higher" value={button().rows} onStep={(rows) => void setButton(button(), { rows })} />
              </div>
            </Part>
          </Show>
          <Show when={stack()}>
            {(of) => (<>
            <Part name="Cue stack" title="Cue stack">
              <Show when={others(of().id) > 0}><p class="s-none">{`${others(of().id)} ${cell() ? "other " : ""}${others(of().id) === 1 ? "button plays" : "buttons play"} this cue stack. A change here also changes ${others(of().id) === 1 ? "it" : "them"}.`}</p></Show>
              <Show when={runsOf(of().id)}><div class="s-level"><Fader across label="Intensity" most={100} value={levelOf(of().id)} onChange={(percent) => void setLevel(of().id, Math.max(1, percent))} /></div></Show>
              <Choice label="Advance" options={["Chase", "Cue"] as const} says={TIMING} picked={of().timing} to={(timing) => set(of(), { timing })} />
              <Show when={of().cues > 1 && of().timing === "Chase"}><Choice label="Order" options={["Loop", "OneTime", "PingPong", "Random"] as const} says={ORDER} picked={of().order} to={(order) => set(of(), { order })} /></Show>
              <Choice label="Speed" options={["Half", "Normal", "Double"] as const} picked={of().speed} to={(speed) => set(of(), { speed })} />
              <Choice label="Time unit" options={["Seconds", "Beats"] as const} picked={of().unit} to={(unit) => set(of(), { unit })} />
              <Field kind="text" label="Fade out" value={String(of().fadeOut)} refuse={secondsFault} onText={(text) => void set(of(), { fadeOut: readNumber(text)! })} />
            </Part>
            <Part name="Priority" title="Priority over other cue stacks">
              <Choice label="Priority level" options={["Low", "Normal", "High"] as const} picked={of().priority} to={(priority) => set(of(), { priority })} />
              <Choice label="Solo group" options={solos()} picked={of().solo || NO_SOLO} to={(solo) => set(of(), { solo: solo === NO_SOLO ? "" : solo })} />
            </Part>
            <Part name="Note" title="Note">
              <Show keyed when={of().id}>{(_id) => <Note of={of()} />}</Show>
            </Part>
            </>)}
          </Show>
        </div>
      </Show>
    </View>
  );
}
