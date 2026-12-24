import { createUniqueId, For, Show, type JSX } from "solid-js";
import { lampOf, lineUnder, offSays, ownStyle, type Colour, type OwnColour, type Pressable, type Signal, type ToggleState } from "./common.ts";
import { inDesk } from "./desk.ts";
import { heldPointer } from "./holding.ts";

export type { ToggleState } from "./common.ts";

/**
 * How a toggle shows its state beside its fill.
 *
 * | mark    | is                         | used for                |
 * |---------|----------------------------|-------------------------|
 * | lamp    | a round lamp before the name, the state in a word under it | the four indicators |
 * | chevron | a chevron that turns       | a part that folds       |
 * | knob    | a knob that changes side   | LIVE                    |
 */
export type ToggleMark = "lamp" | "chevron" | "knob";

interface Shared extends Pressable {
  /** Gets the element of the button, for a part of the kit that reads its place. */
  ref?: (button: HTMLButtonElement) => void;
  label: string;
  /** A second, quieter line. The reason of `off` takes its place. */
  sub?: string;
  /** Whose it is. Plain: an outline, and paper when it is on. */
  colour?: Colour;
  /** A colour of its own, in place of the paper of a plain button: its edge, and its fill when it is filled. */
  own?: OwnColour;
  /** One sign in place of the words: "×". The label is still what a screen reader hears. */
  glyph?: string;
  /** `small`: 30 px, for an expert screen or inside another part. `large`: LIVE. */
  size?: "small" | "regular" | "large";
  /** Every line it shows in any of its states. It keeps the width of the widest, so nothing beside it moves. */
  holds?: readonly string[];
  /** Each reason of its own that it can show while it is off. It keeps the room of each one under its name, so it has one box in each state. */
  reasons?: readonly string[];
  /** Its name ends with an ellipsis where its place is narrower than the name. */
  ellipsis?: boolean;
  /** What a screen reader hears, where the words on it are not enough. */
  says?: string;
  /** A picture before the label. */
  before?: JSX.Element;
  /** What plays fires on the way down. Everything else fires on the way up, so sliding off cancels. */
  fires?: "down" | "up";
  /**
   * A short press and a hold mean two things (Blackout, Learn): it reports down and up like a pad, and `onPress` is not called.
   * `heldMs`: how long it was down, 0 from the keyboard. The one who listens decides what was short.
   * `onLost`: the system took the touch while it was down (a palm, a scroll): it never came up as a press.
   */
  held?: { onDown: () => void; onUp: (heldMs: number) => void; onLost: () => void };
  /** Something is dragged over it and can be dropped here: it turns paper. */
  over?: boolean;
  /** A mark in its corner: what it stands for has a change that is not stored. The mark has no text, so the name of the button stays. The value is the test id of the mark. */
  unstored?: string;
  /** Its edge is dashed though it is not off: it is the operator's own and it is not on. */
  dashed?: boolean;
  onPress: () => void;
}

export interface ActionProps extends Shared {
  kind?: "action";
  /** Filled: the one main action of a view, or what a press takes away (Release, Stop). Off, it is not filled. */
  filled?: boolean;
  /** A solid lamp in this colour before the label, as long as the button is there: the trouble it opens. */
  lamp?: Signal;
}

export interface ToggleProps extends Shared {
  kind: "toggle";
  state: ToggleState;
  mark?: ToggleMark;
  /** On is shown by the mark alone: no fill. */
  quiet?: boolean;
  /** It is on and waits for its beat, as a blinking light of a controller: not filled, and its edge shows while this is true. Left out: it does not wait. */
  blink?: boolean;
  /** The colour of the lamp while it is on. Left out: the colour of the button, paper when plain. */
  lamp?: Signal;
}

export type ButtonProps = ActionProps | ToggleProps;

/** A lamp keeps the width of its widest word, so nothing beside it moves. */
const LAMP_WORDS = [lampOf("ready").word, lampOf("on").word];

/**
 * The one button. Two kinds: an action fires once, a toggle stays until it is pressed again.
 * 44 px high, square. Off, it is dashed and says why under its label.
 */
export function Button(given: ButtonProps) {
  const props = inDesk(given);
  const reason = createUniqueId();
  const toggle = () => (props.kind === "toggle" ? props : undefined);
  const state = () => toggle()?.state;
  const mark = () => toggle()?.mark;
  const filled = () => {
    const t = toggle();
    if (t) return t.state === "on" && t.quiet !== true && t.blink === undefined;
    return props.kind !== "toggle" && props.filled === true && props.off === undefined;
  };
  const signal = () => (props.kind === "toggle" ? undefined : props.lamp);
  const lampColour = (): Signal => {
    const t = toggle();
    if (!t) return signal() ?? "mute";
    if (t.state !== "on") return "mute";
    return t.lamp ?? (t.colour === undefined || t.colour === "plain" ? "paper" : t.colour);
  };
  /** A lamp says its state in a word under the name. A reason or a word of its own takes its place. */
  const word = () => (mark() === "lamp" ? lampOf(state() ?? "off").word || undefined : undefined);
  /** What a screen reader hears says what is shown: a word of its own in place of the state word. Why it is off is its description. */
  const heard = () => {
    if (props.says !== undefined) return props.says;
    const t = toggle();
    if (t && (t.mark === "lamp" || t.state === "ready")) return `${t.label}: ${props.sub ?? lampOf(t.state).says}`;
    return props.glyph === undefined ? undefined : props.label;
  };

  const contact = heldPointer(() => props.off !== undefined, () => props.held?.onDown(), (ms) => props.held?.onUp(ms), () => props.held?.onLost());
  const down = (event: PointerEvent) => {
    if (props.off !== undefined) return;
    if (props.held) contact.onPointerDown(event);
    else if (event.button === 0 && props.fires === "down") props.onPress();
  };
  // A click with no pointer behind it (detail 0) is Enter or Space: a short press.
  const click = (e: MouseEvent) => {
    if (props.off !== undefined) return;
    if (props.held !== undefined) {
      if (e.detail !== 0) return;
      contact.activate();
      return;
    }
    if (props.fires !== "down" || e.detail === 0) props.onPress();
  };

  return (
    <button
      ref={(element) => props.ref?.(element)}
      type="button"
      class="k-btn"
      classList={{ "is-filled": filled(), "is-over": props.over === true, "is-glyph": props.glyph !== undefined }}
      data-kind={props.kind ?? "action"}
      data-colour={props.colour ?? "plain"}
      data-size={props.size ?? "regular"}
      data-mark={mark()}
      data-state={state()}
      data-edge={props.dashed === true ? "dashed" : undefined}
      data-blink={toggle()?.blink}
      data-ellipsis={props.ellipsis ? "" : undefined}
      data-learn={props.learn}
      style={ownStyle(props.own)}
      role={mark() === "knob" ? "switch" : undefined}
      aria-checked={mark() === "knob" ? state() === "on" : undefined}
      aria-expanded={mark() === "chevron" ? state() === "on" : undefined}
      aria-pressed={toggle() && mark() !== "knob" && mark() !== "chevron" ? state() === "on" : undefined}
      aria-label={heard()}
      {...offSays(props.off, reason)}
      onPointerDown={down}
      onPointerUp={contact.onPointerUp}
      onPointerCancel={contact.onPointerCancel}
      onLostPointerCapture={contact.onLostPointerCapture}
      onKeyDown={contact.onKeyDown}
      onClick={click}
    >
      <Show when={props.mapped}>
        <i class="k-mapped" aria-hidden="true" />
      </Show>
      <Show when={props.unstored}>
        {(id) => <i class="k-unstored" data-testid={id()} aria-hidden="true" />}
      </Show>
      <Show when={mark() === "lamp" || signal() !== undefined}>
        <i class="k-lamp" data-colour={lampColour()} data-fill={signal() === undefined ? lampOf(state() ?? "off").fill : "solid"} aria-hidden="true" />
      </Show>
      <Show when={mark() === "chevron"}>
        <i class="k-chevron" aria-hidden="true" />
      </Show>
      {props.before}
      <span class="k-btn-text">
        <span class="k-label">{props.glyph ?? props.label}</span>
        <Show when={lineUnder(props.off, props.sub ?? word())}>
          {(line) => (
            <span class="k-reason" id={reason} aria-hidden={typeof props.off === "string" ? "true" : undefined}>
              {line()}
            </span>
          )}
        </Show>
        <For each={[...(props.holds ?? []), ...(mark() === "lamp" ? LAMP_WORDS : [])]}>{(line) => <span class="k-ghost" data-line={line} aria-hidden="true" />}</For>
        <For each={props.reasons}>{(line) => <span class="k-room" data-label={props.label} data-line={line} aria-hidden="true" />}</For>
      </span>
      <Show when={mark() === "knob"}>
        <i class="k-knob" aria-hidden="true" />
      </Show>
    </button>
  );
}
