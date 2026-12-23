import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show, type Accessor } from "solid-js";
import type { Engine } from "./engine";
import type { Mapping, MappingAction, Reply } from "./engine-api";
import { colourNamed, COLOURS } from "./Execute";
import { actionName, controlOf, hasPress, isLevel, learnedOf, mappingName } from "./mapping";
import { commandError } from "./PlaybackControls";
import { Button, named, type Off, offWith, Picker, type PickOption } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

/** The first value of the settings Press, Ready LED and Running LED: the MIDI profile decides. */
const FROM_PROFILE = "From the profile";
/** The first value of the setting Colour: the colour of the cue stack that the control plays, or white. */
const FROM_FUNCTION = "From the function";
const PRESSES = named([FROM_PROFILE, "Hybrid", "Toggle", "Flash"] satisfies (typeof FROM_PROFILE | Mapping["press"])[]);
const MAPPING_COLOURS = named([FROM_FUNCTION, ...Object.keys(COLOURS)]);
const READY_LEDS = named([FROM_PROFILE, "Off", "Dim", "Bright"] satisfies (typeof FROM_PROFILE | Mapping["ready"])[]);
const RUNNING_LEDS = named([FROM_PROFILE, "Bright", "Blink"] satisfies (typeof FROM_PROFILE | Mapping["running"])[]);

/** What the desk says while Lock is on and the operator tries to change a mapping. */
const MAPPINGS_LOCKED = "The mappings are locked.";

/** The value of a setting with the name `name`: `null` for the first one, From the profile. */
const settingOf = <T extends string>(name: string): T | null => (name === FROM_PROFILE ? null : (name as T));

/** The events of a press that Learn keeps from a control on the screen. */
const PRESS = ["pointerdown", "mousedown", "click"];

/**
 * Learn (Q37): while it is on, a press on a control on the screen that has a text for Learn (`learnText`) does nothing else. The engine then waits with its function, and the next control of the MIDI controller that fits gets it.
 * The engine keeps what waits: it goes when the control has it, when Learn goes off and when this page goes. Learn is off on the screen only when the engine waits no more, so the next press on the controller then does what it did before.
 * While Lock is on, the desk refuses to turn Learn on. A press that turns it off always works.
 */
export function createLearn(props: { engine: Engine; on: Accessor<boolean>; set: (on: boolean) => void }) {
  /** Why the desk refused to turn Learn on, for the line under the bar. */
  const [refusal, setRefusal] = createSignal("");
  /** Why the engine refused the last pick or the last change of a mapping. */
  const [reason, setReason] = createSignal("");
  const [selected, setSelected] = createSignal("");
  const mappings = createMemo(() => props.engine.picture()?.mappings ?? []);
  const waiting = () => props.engine.picture()?.controller.learn ?? undefined;
  const hear = async (answer: Promise<Reply | undefined>) => {
    setReason("");
    const reply = await answer;
    const locked = typeof reply === "object" && "Refused" in reply && reply.Refused.reason === "Locked";
    setReason(locked ? MAPPINGS_LOCKED : (commandError(reply) ?? ""));
  };
  const take = (event: Event) => {
    const text = props.on() && event.target instanceof Element ? event.target.closest("[data-learn]")?.getAttribute("data-learn") : undefined;
    if (!text) return;
    event.stopPropagation();
    if (event.type === "click") void hear(props.engine.learn(learnedOf(text)));
  };
  onMount(() => PRESS.forEach((type) => window.addEventListener(type, take, true)));
  onCleanup(() => PRESS.forEach((type) => window.removeEventListener(type, take, true)));
  // The mapping that Learn made shows its settings.
  createEffect(on(mappings, (now, before) => {
    const made = now.find((each) => !before?.some((old) => controlOf(old) === controlOf(each) && JSON.stringify(old.action) === JSON.stringify(each.action)));
    if (before && made && props.on()) setSelected(controlOf(made));
  }));
  // Another tool took the place of Learn, or Learn went off.
  createEffect(on(props.on, (now, before) => {
    if (now || !before) return;
    setReason("");
    setSelected("");
    if (waiting()) void props.engine.learn(null);
  }));
  return {
    on: props.on,
    refusal,
    reason,
    mappings,
    waiting,
    selected,
    select: setSelected,
    press: async () => {
      setRefusal("");
      if (props.on()) {
        await props.engine.learn(null);
        if (props.on()) props.set(false);
      } else if (props.engine.picture()?.locked ?? false) setRefusal(MAPPINGS_LOCKED);
      else props.set(true);
    },
    change: (mapping: Mapping, part: Partial<Mapping>) => void hear(props.engine.command({ MapControl: { ...mapping, ...part } })),
    remove: ({ profile, control, shift }: Mapping) => void hear(props.engine.command({ UnmapControl: { profile, control, shift } })),
  };
}

export type Learn = ReturnType<typeof createLearn>;

/** What Learn waits for: a control on the screen, then a fader for a level, and a button or a pad for the rest. */
function waitText(action: MappingAction | undefined, engine: Engine): string {
  const picture = engine.picture();
  if (picture?.controller.name === null) return "No MIDI controller is connected.";
  if (picture === undefined || action === undefined) return "Press a control on the screen.";
  return `${isLevel(action) ? "Move a fader" : "Press a button or a pad"} on the MIDI controller for ${actionName(action, picture)}.`;
}

/** A setting of a mapping with its name over its values: Ready LED and Running LED have the same words. */
function Setting(props: { label: string; options: PickOption[]; picked: string | null; off: Off | undefined; onPick: (name: string) => void }) {
  return (
    <div>
      <p class="k-field-label" aria-hidden="true">{props.label}</p>
      <Picker kind="segments" label={props.label} options={props.options} picked={props.picked ?? FROM_PROFILE} {...offWith(props.off)} onPick={props.onPick} />
    </div>
  );
}

/**
 * Learn in the region at the right edge: what it waits for, the settings of the selected mapping, and the list Mappings.
 * Only a mapping of a cue stack or Blackout has Press. A fader has no LED: its Colour is the colour of the value on the pads before the pickup. Tap is never on, so it has no Running LED.
 */
export function LearnOptions(props: { engine: Engine; learn: Learn }) {
  const off = () => (props.engine.ready() ? undefined : ENGINE_GONE);
  // By control, so that a button keeps its focus when a mapping changes.
  const controls = createMemo(() => props.learn.mappings().map(controlOf), [], { equals: (was, now) => was.length === now.length && was.every((each, at) => each === now[at]) });
  const mappingOf = (control: string) => props.learn.mappings().find((each) => controlOf(each) === control);
  const nameOf = (mapping: Mapping | undefined) => {
    const picture = props.engine.picture();
    return mapping && picture ? mappingName(mapping, picture) : "";
  };
  return (
    <section class="layout-options" aria-label="Learn">
      <p class="layout-options-title">Learn</p>
      <p class="label" role="status">{waitText(props.learn.waiting(), props.engine)}</p>
      <Show when={props.learn.reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
      <Show when={mappingOf(props.learn.selected())}>
        {(mapping) => (
          <>
            <p class="layout-view">{nameOf(mapping())}</p>
            <Show when={hasPress(mapping().action)}>
              <Setting label="Press" options={PRESSES} picked={mapping().press} off={off()} onPick={(name) => props.learn.change(mapping(), { press: settingOf(name) })} />
            </Show>
            <Picker kind="list" label="Colour" options={MAPPING_COLOURS} picked={colourNamed(mapping().colour) ?? FROM_FUNCTION} {...offWith(off())} onPick={(name) => props.learn.change(mapping(), { colour: COLOURS[name] ?? null })} />
            <Show when={!isLevel(mapping().action)}>
              <Setting label="Ready LED" options={READY_LEDS} picked={mapping().ready} off={off()} onPick={(name) => props.learn.change(mapping(), { ready: settingOf(name) })} />
              <Show when={mapping().action !== "TapTempo"}>
                <Setting label="Running LED" options={RUNNING_LEDS} picked={mapping().running} off={off()} onPick={(name) => props.learn.change(mapping(), { running: settingOf(name) })} />
              </Show>
            </Show>
            <Button label="Remove" colour="danger" {...offWith(off())} onPress={() => props.learn.remove(mapping())} />
          </>
        )}
      </Show>
      <p class="k-field-label" aria-hidden="true">Mappings</p>
      <ul class="learn-mappings" role="list" aria-label="Mappings">
        <For each={controls()}>
          {(control) => (
            <li>
              <Button kind="toggle" size="small" label={nameOf(mappingOf(control))} state={props.learn.selected() === control ? "on" : "off"} onPress={() => props.learn.select(control)} />
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}
