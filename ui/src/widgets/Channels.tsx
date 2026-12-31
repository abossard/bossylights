import { createCueLines } from "../fabric/cue-lines";
import { createEffect, createMemo, For, Match, on, onCleanup, onMount, Show, Switch } from "solid-js";
import { createChannelTab } from "../fabric/channel-tab";
import { Choice } from "../fabric/Choice";
import { Pad } from "../fabric/Pad";
import { Pixels } from "../fabric/Pixels";
import { SelectAll } from "../fabric/SelectAll";
import { useFabric } from "../fabric/store";
import type { Control } from "../fabric/things";
import { lookOf, type Dial as DialOf } from "../fabric/values";
import { View } from "../fabric/View";
import { Button, colourAt, Fader, offWith, Picker, spotOf, XY } from "../kit/index";

/** The tabs, in their order. The engine says which one a control is in. */
const GROUPS = ["Intensity", "Colour", "Position", "Beam", "Other"];
const EVERY = "All";
const NONE = "no-channels";

const FULL = 255;

/** 1 fader. With `onRelease`, a press on its number releases the value of its control. A part of a value has none: see `Release`. */
function Dial(props: { dial: DialOf; value: number; says?: string | undefined; held: boolean; title?: string | undefined; onRelease?: () => void }) {
  const { setLast } = useFabric().values;
  const use = () => setLast(props.dial);
  return (
    <div class="w-amount" title={props.title} onPointerDown={use} onFocusIn={use}>
      <Fader label={props.dial.name} most={props.dial.most} value={props.value} says={props.says} held={props.held} {...(props.onRelease ? { onRelease: props.onRelease } : {})} onChange={props.dial.set} />
    </div>
  );
}
const titleOf = ({ has, from }: Control) => (has < from ? `${has} of the ${from} selected fixtures have this channel` : undefined);

/** The fader of an amount, or of a channel with no control of its own. */
function Amount(props: { of: Control }) {
  const { shown, takeOut, dialOf } = useFabric().values;
  const now = createMemo(() => shown(props.of));
  const { of } = props.of;
  const channel = typeof of === "object" && "Raw" in of ? of.Raw : undefined;
  const dial = dialOf(props.of, channel === undefined ? undefined : (at) => ({ Raw: { channel, value: Math.round((at * FULL) / 100) } }));
  const value = () => { const is = now().now; return !is ? 0 : "Amount" in is ? is.Amount.at : "Raw" in is ? Math.round((is.Raw.value * 100) / FULL) : 0; };
  return <Dial dial={dial} value={value()} says={now().mixed ? "mixed" : undefined} held={now().held} title={titleOf(props.of)} onRelease={() => takeOut(props.of)} />;
}

/** The 1 button of a value that the engine stores as 1: it releases each part of it, for example Red, Green and Blue of the colour. */
function Release(props: { of: Control }) {
  const { shown, takeOut } = useFabric().values;
  const held = createMemo(() => shown(props.of).held);
  return <Button label={`Release ${props.of.name.toLowerCase()}`} colour="manual" {...offWith(held() ? undefined : "Not set")} onPress={() => takeOut(props.of)} />;
}

const PARTS = [["Red", "red"], ["Green", "green"], ["Blue", "blue"]] as const;
/** The colour wheel, and a fader for each part. The ring follows the light. In the middle it keeps the last hue. */
function Colour(props: { of: Control }) {
  const { shown, give, part, setPart } = useFabric().values;
  const now = createMemo(() => shown(props.of));
  const spot = createMemo((was: { around: number; out: number }) => { const value = now().now; return value && "Colour" in value ? spotOf(value.Colour, was) : was; }, { around: 0, out: 0 });
  return (
    <>
      <div class="w-wheel" data-compact="">
        <XY kind="colour" label={props.of.name} across={spot().around} up={spot().out} held={now().held} onChange={(around, out) => give(props.of, { Colour: colourAt(around, out) })} />
        <Release of={props.of} />
      </div>
      <For each={PARTS}>
        {([name, key]) => { const at = createMemo(() => part(props.of, key)); return <Dial dial={{ key, name, most: 100, set: (to) => setPart(key, to) }} value={at() ?? 0} says={at() === undefined ? "mixed" : undefined} held={now().held} title={titleOf(props.of)} />; }}
      </For>
    </>
  );
}

const AXES = [["Pan", "pan"], ["Tilt", "tilt"]] as const;
/** The pad, Fan, and pan and tilt in degrees. */
function Position(props: { of: Control }) {
  const { shown, axis, mixedAxis, setAxis, fan, setFan } = useFabric().values;
  const now = createMemo(() => shown(props.of));
  const axes = () => AXES.filter(([, key]) => (props.of.travel?.[key] ?? 0) > 0);
  const degrees = (key: (typeof AXES)[number][1]) => (mixedAxis(props.of, key) ? "mixed" : `${axis(props.of, key)}°`);
  return (
    <>
      <div class="w-place" data-compact="">
        <Pad of={props.of} says={axes().map(([, key]) => `${key} ${degrees(key)}`).join(", ")} />
        <Release of={props.of} />
      </div>
      <Show when={props.of.has > 0}><Dial dial={{ key: "fan", name: "Fan", most: 100, set: setFan }} value={fan()} held={now().held && fan() > 0} /></Show>
      <For each={axes()}>
        {([name, key]) => <Dial dial={{ key, name, most: props.of.travel![key], set: (at) => setAxis(props.of, key, at) }} value={axis(props.of, key)} says={degrees(key)} held={now().held} title={titleOf(props.of)} />}
      </For>
    </>
  );
}

/** Where a control shows. A wheel with colours is in Colour, also when the engine knows it only as a channel. */
const groupOf = ({ group, ranges }: Control) => (group === "Other" && ranges.some(({ colours }) => colours) ? "Colour" : group);

/** The least height of a line of controls, in rem. */
const LOWEST = 7.05;
/** The height of a section with no tile of a colour or a gobo, and of 1 tile, in rem. */
const HEADS = 2.9;
const TILE = 2.1875;

/** What the selected groups and fixtures can do, in groups. A tab shows 1 group. */
export function Channels() {
  const lines = useFabric().part(createCueLines);
  const { named, part, pixels, targets, values, io } = useFabric();
  const controls = values.controls();
  const groups = createMemo(() => GROUPS.filter((group) => controls().some((control) => groupOf(control) === group)), [], { equals: (was, now) => was.join() === now.join() });
  const isEmpty = () => targets().length === 0;
  const [picked, setPicked] = part(createChannelTab);
  // Another selection can have no control in this tab.
  createEffect(() => { if (groups().length > 0 && picked() !== EVERY && !groups().includes(picked())) setPicked(EVERY); });

  let area: HTMLDivElement | undefined;
  /** Says whether a part of the channels is below the view. */
  const mark = () => area?.toggleAttribute("data-more", area.scrollHeight - area.scrollTop - area.clientHeight > 2);
  /** The faders get lower until each line of groups is in view. When this is not enough, each list of names gets 1 line high, and then also each list of colours and gobos. With more lines than fit, the widget scrolls. */
  const fit = () => {
    if (!area) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const most = Math.max(1, Math.floor(area.clientHeight / (LOWEST * rem)));
    const sizes = (low: boolean, scrolls = false) => Array.from({ length: most }, (_, at) => ({ low, rows: at + 1, scrolls }));
    for (const { low, rows, scrolls } of [...sizes(false), ...(picked() === EVERY ? [...sizes(true), ...sizes(true, true)] : [])]) {
      area.toggleAttribute("data-low", low);
      area.toggleAttribute("data-scrolls", scrolls);
      area.style.setProperty("--rows", String(rows));
      area.style.setProperty("--lines", String(Math.max(2, Math.floor((area.clientHeight / rows / rem - HEADS) / TILE))));
      if (area.scrollHeight <= area.clientHeight + 2 && area.scrollWidth <= area.clientWidth) break;
    }
    mark();
  };
  onMount(() => {
    const resized = new ResizeObserver(fit);
    resized.observe(area!);
    onCleanup(() => resized.disconnect());
    // The list of the controls is a store, so a new control changes its length and not the list itself.
    createEffect(on([() => controls().length, groups, picked], () => queueMicrotask(fit)));
    // Another selection or tab starts at the top.
    createEffect(on([picked, targets], () => { area!.scrollTop = 0; }, { defer: true }));
  });

  const tabs = createMemo(() => [{ name: EVERY }, ...(isEmpty() ? GROUPS : groups()).map((name) => ({ name, programmed: controls().some((control) => groupOf(control) === name && values.shown(control).held) }))], [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
  return (
    <View name="Channels" reading={[named(targets()), lines.edited() && `in cue ${lines.edited()!.number}`].filter(Boolean).join(", ")} tools={<SelectAll />}>
      <div class="w-channels-view">
        <Picker kind="tabs" label="Filter the channels" options={tabs()} picked={isEmpty() ? "" : picked()} {...(isEmpty() ? { off: { by: NONE } } : {})} onPick={setPicked} />
        <div class="w-channels-area">
        <Show when={io.elsewhere().length > 0}><p class="w-none">On the controller, {io.elsewhere().join(", ")}.</p></Show>
        <Show when={pixels.board()}>{(of) => <Pixels of={of()} />}</Show>
        <div class="w-sections" data-only={picked() === EVERY ? undefined : ""} ref={(element) => { area = element; }} onScroll={mark}>
          <Show when={isEmpty()}><p id={NONE}>Select a group or a fixture to see its channels.</p></Show>
          <Show when={!isEmpty() && controls().length === 0}><p>The selected fixtures and groups have no channel that you can set here.</p></Show>
          <For each={groups().filter((group) => picked() === EVERY || picked() === group)}>
            {(group) => (
              <section aria-label={group}>
                <h3>{group}<Show when={controls().some((control) => groupOf(control) === group && lookOf(control) === "position")}> <small>Pan and tilt from the end stop</small></Show></h3>
                <div>
                  <For each={controls().filter((control) => groupOf(control) === group)}>
                    {(control) => (
                      <Switch fallback={<Amount of={control} />}>
                        <Match when={lookOf(control) === "colour"}><Colour of={control} /></Match>
                        <Match when={lookOf(control) === "position"}><Position of={control} /></Match>
                        <Match when={lookOf(control) === "ranges"}><Choice of={control} large={picked() !== EVERY} onOpen={() => setPicked(group)} /></Match>
                      </Switch>
                    )}
                  </For>
                </div>
              </section>
            )}
          </For>
        </div>
        <p class="w-more">More below ↓</p>
        </div>
      </div>
    </View>
  );
}
