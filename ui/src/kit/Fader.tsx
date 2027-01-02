import { createEffect, createMemo, createSignal, createUniqueId, For, Show } from "solid-js";
import { fader, step } from "./machines.ts";
import { dragged, keyStep, lineUnder, offSays, ownStyle, scaled, wheeled, wheelUp, type OwnColour, type Pressable } from "./common.ts";
import { inDesk } from "./desk.ts";
import { capture } from "./dragging.ts";
import { calm } from "./playing.ts";
import { Status } from "./Status.tsx";

declare module "solid-js" {
  namespace JSX {
    interface CustomEvents {
      /** The operator typed a number for the slider. */
      number: CustomEvent<number>;
    }
  }
}

export interface FaderProps extends Pressable {
  label: string;
  /** The top of the range: 100 for a level in percent, 255 for a raw DMX channel. The bottom is 0. */
  most: number;
  /** 0 to `most`: the value the engine reports. */
  value: number;
  /** How far 1 arrow and 1 step of the wheel go, for a value with decimals. Left out: 1. */
  by?: number;
  /** The number above, in place of `value`: "30 to 70", "Off", or nothing for no number. */
  says?: string | undefined;
  /** `value` is that of the DMX output now, which can change in each frame: the thumb follows it, and the number goes with `calm`. */
  follows?: boolean;
  /** The number is a button. While a hand holds the value, a press on it lets the value go. At other times it is off and keeps its place and the focus. */
  onRelease?: () => void;
  /** A hand holds it: the thumb is pink, as the crosshair of XY. */
  held?: boolean;
  /** The MIDI controller changed it last: an outline is around the fader, and nothing moves. */
  ring?: boolean;
  /** A colour of its own: the edge of the track, and its fill up to the thumb. */
  own?: OwnColour;
  /** A quieter line under its name. The reason of `off` takes its place. */
  sub?: string;
  /** Every line that it shows under its name in any of its states. It keeps the room of the longest one, so nothing beside it or below it moves. */
  holds?: readonly string[];
  /** It fills its place: the full place is the track, from 0 at the left to `most` at the right. Its name and its value lie on it. */
  across?: boolean;
  /** Its value and its name are beside a short track, for a line of buttons. */
  beside?: boolean;
  onChange: (value: number) => void;
  /** The wheel and the keys go `by` from the value that the engine has, for a value that has other steps than the fader. Without it they give `onChange` the next value. */
  onStep?: (by: number) => void;
}

/** The thumb's height in px: it travels the track's height less this, so it stays inside. */
const THUMB = 14;

type FaderState = keyof typeof fader.states;

/**
 * A value from 0 to `most` on a 44 px track: the `fader` machine of the behaviour table (#435).
 * A tap changes nothing. A drag moves the value by the distance, from where it was, also outside the track.
 * With the focus on it, the wheel moves it one step per notch. The number above is `value`: what came back.
 */
export function Fader(given: FaderProps) {
  const props = inDesk(given);
  const reason = createUniqueId();
  let state: FaderState = fader.start;
  // The drag in progress, the screen's own state: which pointer, where it went down, the value then.
  let pointer: number | undefined;
  let from = 0;
  let start = 0;
  // The wheel's px not yet spent, and when it last turned.
  let rest = 0;
  let wheeledAt = Number.NEGATIVE_INFINITY;
  const [dragging, setDragging] = createSignal<number>();
  const by = () => props.by ?? 1;
  const near = (next: number) => scaled(next, props.most, by());
  const value = () => near(props.value);
  // Where the thumb stands, 0 to 1: the drag's value while a finger has it, else what the engine reports.
  const at = () => (props.most > 0 ? (dragging() ?? value()) / props.most : 0);

  const text = createMemo(() => props.says ?? String(value()));
  const [calmValue, calmText] = [calm(value), calm(text)];

  const end = (event: "up" | "cancel") => {
    state = step(fader, state, event).to;
    pointer = undefined;
    setDragging(undefined);
  };
  // Switched off under the finger: the drag ends where it is.
  createEffect(() => {
    if (props.off !== undefined && state === "dragging") end("cancel");
  });

  /** Where the pointer is on the way of the thumb, in px: a smaller number is a higher value. */
  const along = (e: PointerEvent) => (props.across ? -e.clientX : e.clientY);

  const down = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    if (e.button > 0 || props.off !== undefined || state === "dragging") return;
    capture(e.currentTarget, e.pointerId);
    state = step(fader, state, "down").to;
    pointer = e.pointerId;
    from = along(e);
    start = value();
    setDragging(start);
  };
  const move = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    if (e.pointerId !== pointer) return;
    state = step(fader, state, "move").to;
    const travel = props.across ? e.currentTarget.clientWidth : e.currentTarget.clientHeight - THUMB;
    const next = dragged(start, along(e) - from, travel, props.most, by());
    if (next === dragging()) return;
    setDragging(next);
    props.onChange(next);
  };
  const lift = (e: PointerEvent, event: "up" | "cancel") => {
    if (e.pointerId === pointer) end(event);
  };
  const go = (amount: number) => (props.onStep ? props.onStep(amount) : props.onChange(near(value() + amount)));
  const wheel = (e: WheelEvent & { currentTarget: HTMLElement }) => {
    if (props.off !== undefined || e.deltaY === 0) return;
    const focused = document.activeElement === e.currentTarget;
    const from = state;
    state = step(fader, state, focused ? "wheelFocused" : "wheelElsewhere").to;
    // Without the focus the page scrolls and the value stays.
    if (!focused) return;
    e.preventDefault();
    if (from === "dragging") return;
    // WebKit says when the fingers move the other way to the page (natural scrolling): the thumb follows the fingers.
    const inverted = (e as WheelEvent & { webkitDirectionInvertedFromDevice?: boolean }).webkitDirectionInvertedFromDevice === true;
    const turned = wheeled(rest, wheelUp(e.deltaY, e.deltaMode, inverted), e.timeStamp - wheeledAt);
    rest = turned.rest;
    wheeledAt = e.timeStamp;
    if (turned.steps !== 0) go(turned.steps * by());
  };
  const key = (e: KeyboardEvent) => {
    if (props.off !== undefined) return;
    const steps = keyStep(e.key, e.shiftKey);
    if (steps === undefined) return;
    state = step(fader, state, "key").to;
    if (state === "dragging") return;
    e.preventDefault();
    if (steps === "start") props.onChange(0);
    else if (steps === "end") props.onChange(props.most);
    // a page goes 10 of the value, and an arrow goes the steps of this fader
    else go(e.key.startsWith("Page") ? steps : steps * by());
  };

  /** The line under the name: why the fader is off, else its own line. */
  const Under = () => (
    <Show when={lineUnder(props.off, props.sub)}>
      {(line) => (
        <span class="k-reason" id={reason}>
          {line()}
        </span>
      )}
    </Show>
  );

  const Reading = () => <Status kind="value" label={props.follows ? calmText() : text()} {...(props.off === undefined ? {} : { colour: "mute" as const })} />;
  /** More than 4 characters have a smaller size, so the fader keeps its width. */
  const long = () => ((props.says?.length ?? 0) > 4 ? "" : undefined);

  return (
    <div class="k-fader" data-across={props.across ? "" : undefined} data-beside={props.beside ? "" : undefined} classList={{ "is-off": props.off !== undefined, "is-held": props.held === true, "is-ringed": props.ring === true }}>
      <Show
        when={props.onRelease}
        fallback={
          <span class="k-fader-value" aria-hidden="true" data-long={long()}>
            <Reading />
          </span>
        }
      >
        <button
          type="button"
          class="k-fader-value"
          aria-label={`Release ${props.label}`}
          aria-disabled={props.held === true ? undefined : "true"}
          // With nothing to release, the Tab key goes to the track only.
          tabindex={props.held === true ? 0 : -1}
          data-long={long()}
          onClick={() => props.held === true && props.onRelease?.()}
        >
          <Reading />
        </button>
      </Show>
      <div
        class="k-fader-track"
        role="slider"
        // Off, it keeps the focus: the keyboard hears why.
        tabindex={0}
        aria-label={props.label}
        aria-orientation={props.across ? "horizontal" : "vertical"}
        data-learn={props.learn}
        {...offSays(props.off, reason)}
        aria-valuemin={0}
        aria-valuemax={props.most}
        aria-valuenow={props.follows ? calmValue() : value()}
        aria-valuetext={props.says === undefined || !props.follows ? props.says : calmText()}
        style={{ "--at": String(at()), ...ownStyle(props.own) }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={(e) => lift(e, "up")}
        onPointerCancel={(e) => lift(e, "cancel")}
        onLostPointerCapture={(e) => lift(e, "cancel")}
        onWheel={wheel}
        onKeyDown={key}
        on:number={(e) => props.off === undefined && props.onChange(near(e.detail))}
        onBlur={() => (rest = 0)}
      >
        <i class="k-fader-fill" />
        <i class="k-fader-thumb" />
        <Show when={props.mapped}>
          <i class="k-mapped" aria-hidden="true" />
        </Show>
      </div>
      <span class="k-fader-label">{props.label}</span>
      <Show when={props.holds} fallback={<Under />}>
        {(lines) => (
          <span class="k-fader-under">
            <Under />
            <For each={lines()}>{(line) => <span class="k-ghost" data-line={line} aria-hidden="true" />}</For>
          </span>
        )}
      </Show>
    </div>
  );
}
