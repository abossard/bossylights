import { createEffect, createMemo, createSignal, For, Show, type JSX } from "solid-js";
import { Disc, Fader, Gobo } from "../kit/index";
import { useFabric } from "./store";
import { hasSlider } from "./ranges";
import type { Control, Range } from "./things";
import { rangeNow } from "./value-words";

/** A name with more letters gets a full row between the colours and the gobos. */
const LONG_NAME = 20;
/** A long name in a small button. The title has the full name. */
const short = (name: string) => { const numbered = name.length > 14 ? name.match(/(\S+ \d+)$/)?.[1] : undefined; return numbered ? numbered[0]!.toUpperCase() + numbered.slice(1) : name.replace(/counter-?clockwise/i, "↺").replace(/clockwise/i, "↻"); };
/** What the slider of a control sets. */
const wordOf = (ranges: readonly Range[], picked: Range | undefined) => {
  const is = [picked, ...ranges].flatMap((range) => (range && hasSlider(range) && "Choice" in range.what && typeof range.what.Choice.is === "object" ? [range.what.Choice.is] : []))[0];
  if (!is && ranges.some(({ what, amount }) => "Raw" in what && amount)) return "Speed";
  return is && "Shake" in is ? "Shake" : is && ("Flash" in is || ("Turn" in is && is.Turn !== "Index")) ? "Speed" : "Amount";
};
const css = (colours: Range["colours"]) => (colours ?? []).map((rgb) => `rgb(${rgb.join(" ")})`);

/** A place of a wheel between 2 slots: it has both colours, and it stands between the 2 ranges that have 1 of them each. */
const isBetween = ({ colours }: Range, at: number, all: readonly Range[]) => {
  if (colours?.length !== 2) return false;
  const beside = [all[at - 1], all[at + 1]].map((range) => (range?.colours?.length === 1 ? String(range.colours[0]) : ""));
  return beside.includes(String(colours[0])) && beside.includes(String(colours[1]));
};

/** A control with ranges: he selects one by its picture, its colour or its name, and 1 slider sets the amount of a range that has one. `large`: all ranges with their names. A press on the name of the control calls `onOpen`. */
export function Choice(props: { of: Control; large: boolean; onOpen: () => void }): JSX.Element {
  const { shown, takeOut, setLast, sliderOf, choiceDial, pickRange, typed } = useFabric().values;
  const now = createMemo(() => shown(props.of));
  const picked = createMemo(() => (now().mixed ? undefined : rangeNow(props.of.ranges, now().now)));
  const isSeen = () => props.of.ranges.some(({ what, colours }) => colours || ("Choice" in what && typeof what.Choice.is === "object" && "Gobo" in what.Choice.is));
  /** The split colours show only after a press on their button, and the one that the light has. */
  const [hasBetween, setHasBetween] = createSignal(false);
  const splits = createMemo(() => new Set(props.of.ranges.filter(isBetween)));
  const ranges = createMemo(() => props.of.ranges.filter((range) => !splits().has(range) || (props.large && hasBetween()) || picked() === range));
  /** The width of all ranges, in tiles. A range with a name and no picture is 2 tiles wide. */
  const places = () => ranges().reduce((sum, range) => sum + (Look({ of: range }) ? 1 : 2), 0);
  /** A control with a fader and an Off, for example the colour temperature. */
  const isFader = () => props.of.most !== undefined;
  const slides = () => isFader() || props.of.ranges.some(hasSlider);
  const slider = createMemo(() => sliderOf(props.of));
  const target = typed();
  /** The value field selects a range of this control after a press on one. */
  const used = () => setLast(choiceDial(props.of));
  const pick = (range: Range) => { used(); pickRange(props.of, range); };
  const Look = (look: { of: Range }) => {
    const { what, colours, picture, name } = look.of;
    const is = "Choice" in what && typeof what.Choice.is === "object" ? what.Choice.is : undefined;
    if (colours) return <span class="f-look"><Disc colours={css(colours)} /></span>;
    if (is && ("Gobo" in is || "Shake" in is)) return <span class="f-look" data-shake={"Shake" in is ? "" : undefined}><Gobo picture={picture} name={name} /></span>;
    return isSeen() && "Choice" in what && what.Choice.is === "Open" ? <span class="f-look" data-open="" /> : null;
  };
  return (
    <div class="f-choice" data-target={target()?.key === choiceDial(props.of).key ? "" : undefined} data-large={props.large ? "" : undefined} data-seen={isSeen() ? "" : undefined} data-slides={slides() ? "" : undefined} data-few={ranges().length < 4 ? "" : undefined} style={{ "--places": places() }}>
      <header>
        <button type="button" title={props.large ? props.of.name : undefined} onClick={() => { used(); props.onOpen(); }}>{props.of.name}</button>
        <Show when={now().held} fallback={<span>{now().mixed ? "mixed" : picked()?.name}</span>}>
          <button type="button" data-held="" title="Release" aria-label={`Release ${props.of.name}`} onClick={() => takeOut(props.of)}>{now().mixed ? "mixed" : picked()?.name}</button>
        </Show>
        <Show when={props.large && splits().size > 0}>
          <button type="button" aria-pressed={hasBetween()} onClick={() => setHasBetween(!hasBetween())}>Between 2 slots</button>
        </Show>
      </header>
      <div role="group" aria-label={props.of.name} ref={(list) => createEffect(() => { const at = ranges().indexOf(picked()!); const button = list.children[at]; if (button instanceof HTMLElement) list.scrollTop = button.offsetTop - list.offsetTop; })}>
        <For each={ranges()} fallback={<p>{props.of.name}: none in common</p>}>
          {(range) => {
            const look = Look({ of: range });
            return (
              <button type="button" title={range.name} aria-label={range.name} aria-pressed={picked() === range} data-bare={look ? undefined : ""} data-long={!look && short(range.name).length > LONG_NAME ? "" : undefined} data-held={picked() === range && now().held ? "" : undefined} onClick={() => pick(range)}>
                {look}
                <span>{props.large ? range.name : short(range.name)}</span>
              </button>
            );
          }}
        </For>
      </div>
      <Show when={slides()}>
        <Fader label={isFader() ? "Amount" : wordOf(props.of.ranges, picked())} most={props.of.most ?? 100} value={slider().at} says={slider().says} held={now().held && slider().set !== undefined} {...(slider().set ? {} : { off: { by: "" } })} onChange={(at) => slider().set?.(at)} />
      </Show>
    </div>
  );
}
