import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { useFabric } from "../fabric/store";
import { ALL, type Control } from "../fabric/things";
import { View } from "../fabric/View";
import { Button, colourAt, Fader, Picker, spotOf, XY } from "../kit/index";

/** The tabs, in their order. The engine says which one a control is in. */
const GROUPS = ["Intensity", "Colour", "Position", "Beam", "Other"];
const EVERY = "All";
const NONE = "no-channels";

/** The value of an amount. A light with no value stands at 0. */
const amountOf = (now: Control["now"]) => (now && "Amount" in now ? now.Amount.at : 0);

/** A fader for 1 amount. A press on its number releases the value. */
function Amount(props: { of: Control }) {
  const { shown, give, takeOut, setLast } = useFabric().values;
  const now = createMemo(() => shown(props.of));
  const most = () => props.of.most ?? 100;
  return (
    <div class="w-amount" title={props.of.has < props.of.from ? `${props.of.has} of ${props.of.from} fixtures have it` : undefined} onPointerDown={() => setLast(props.of)} onFocusIn={() => setLast(props.of)}>
      <Fader label={props.of.name} most={most()} value={amountOf(now().now)} says={now().mixed ? "mixed" : undefined} held={now().held} onRelease={() => takeOut(props.of)} onChange={(at) => give(props.of, { Amount: { of: props.of.of, at } })} />
    </div>
  );
}

/** The colour wheel. Its ring follows the light. In the middle it keeps the last hue. */
function Colour(props: { of: Control }) {
  const { shown, give } = useFabric().values;
  const now = createMemo(() => shown(props.of));
  const spot = createMemo((was: { around: number; out: number }) => { const value = now().now; return value && "Colour" in value ? spotOf(value.Colour, was) : was; }, { around: 0, out: 0 });
  return <div class="w-wheel"><XY kind="colour" label={props.of.name} across={spot().around} up={spot().out} held={now().held} onChange={(around, out) => give(props.of, { Colour: colourAt(around, out) })} /></div>;
}

/** The least height of a line of controls, in rem. */
const LOWEST = 7.05;

/** What the selected groups and fixtures can do, in groups. A tab shows 1 group. */
export function Channels() {
  const { named, select, targets, values } = useFabric();
  const controls = values.controls();
  const isColour = ({ of }: Control) => of === "Colour";
  const drawn = createMemo(() => controls().filter((control) => isColour(control) || values.takesAmount(control)));
  const groups = createMemo(() => GROUPS.filter((group) => drawn().some((control) => control.group === group)), [], { equals: (was, now) => was.join() === now.join() });
  const isEmpty = () => targets().length === 0;
  const [picked, setPicked] = createSignal(EVERY);
  // Another selection can have no control in this tab.
  createEffect(() => { if (groups().length > 0 && picked() !== EVERY && !groups().includes(picked())) setPicked(EVERY); });

  let area: HTMLDivElement | undefined;
  /** The faders get lower until each line of groups is in view. With more lines than fit, the list scrolls. */
  const fit = () => {
    if (!area) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const most = Math.max(1, Math.floor(area.clientHeight / (LOWEST * rem)));
    for (let rows = 1; rows <= most; rows++) {
      area.style.setProperty("--rows", String(rows));
      if (area.scrollHeight <= area.clientHeight + 2) break;
    }
  };
  onMount(() => {
    const resized = new ResizeObserver(fit);
    resized.observe(area!);
    onCleanup(() => resized.disconnect());
    createEffect(() => { drawn(); picked(); queueMicrotask(fit); });
    // Another selection or tab starts at the top.
    createEffect(on([picked, targets], () => { area!.scrollTop = 0; }, { defer: true }));
  });

  const tabs = createMemo(() => [{ name: EVERY }, ...(isEmpty() ? GROUPS : groups()).map((name) => ({ name, programmed: drawn().some((control) => control.group === name && values.shown(control).held) }))], [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
  return (
    <View name="Channels" reading={named(targets())} tools={<Show when={isEmpty()}><Button local label="Select All" onPress={() => select("Group", [ALL.id])} /></Show>}>
      <div class="w-channels-view">
        <Picker kind="tabs" label="Filter the channels" options={tabs()} picked={isEmpty() ? "" : picked()} {...(isEmpty() ? { off: { by: NONE } } : {})} onPick={setPicked} />
        <div class="w-sections" data-only={picked() === EVERY ? undefined : ""} ref={(element) => { area = element; }}>
          <Show when={isEmpty()}><p id={NONE}>Select a group or a fixture to see its channels.</p></Show>
          <Show when={!isEmpty() && drawn().length === 0}><p>The selected fixtures and groups have no channel that you can set here.</p></Show>
          <For each={groups().filter((group) => picked() === EVERY || picked() === group)}>
            {(group) => (
              <section aria-label={group}>
                <h3>{group}</h3>
                <div>
                  <For each={drawn().filter((control) => control.group === group)}>{(control) => (isColour(control) ? <Colour of={control} /> : <Amount of={control} />)}</For>
                </div>
              </section>
            )}
          </For>
        </div>
      </div>
    </View>
  );
}
