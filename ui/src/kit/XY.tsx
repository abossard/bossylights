import { createMemo, createSignal, createUniqueId, Show } from "solid-js";
import { keyStep, level, lineUnder, offSays, placeIn, wheelAt, wheelColour, wheelSpot, type Pressable } from "./common.ts";
import { inDesk } from "./desk.ts";
import { capture } from "./dragging.ts";
import { calm } from "./playing.ts";

/**
 * | kind     | is                                              | the two values        |
 * |----------|-------------------------------------------------|-----------------------|
 * | position | a plane: left to right, bottom to top           | pan, tilt             |
 * | colour   | a wheel: the hue around, its strength outward   | hue, strength         |
 */
export type XYKind = "position" | "colour";

export interface XYProps extends Pressable {
  kind?: XYKind;
  label: string;
  /** 0 to 100. Position: left to right. Colour: around the wheel, red at the top. */
  across: number;
  /** 0 to 100. Position: bottom to top. Colour: from the middle outward. */
  up: number;
  /** The values are those of the DMX output now, which can change in each frame: the mark follows them, and the text goes with `calm`. */
  follows?: boolean;
  /** The position is held by hand: the crosshair is pink. */
  held?: boolean;
  /** The two values in other words than 0 to 100. */
  says?: string;
  onChange: (across: number, up: number) => void;
}

const NAMES: Record<XYKind, readonly [string, string]> = { position: ["pan", "tilt"], colour: ["hue", "strength"] };

/**
 * Two values at once, under one finger. A position: a paper crosshair and a square dot on a quiet grid.
 * A colour: a wheel with a ring where the colour is. The mark follows the finger, also outside.
 */
export function XY(given: XYProps) {
  const props = inDesk(given);
  const reason = createUniqueId();
  const [down, setDown] = createSignal(false);
  /** After a press or Enter, the arrows move the point. Until then, they go past the pad. */
  const [takes, setTakes] = createSignal(false);
  const kind = () => props.kind ?? "position";
  const wheel = () => kind() === "colour";
  const text = createMemo(() => `${props.label}: ${props.says ?? `${NAMES[kind()][0]} ${level(props.across)}, ${NAMES[kind()][1]} ${level(props.up)}`}`);
  const calmText = calm(text);
  const reads = () => (props.follows ? calmText() : text());

  const follow = (e: PointerEvent) => {
    if (!(e.currentTarget instanceof Element)) return;
    const box = e.currentTarget.getBoundingClientRect();
    if (wheel()) {
      const at = wheelAt(box, e.clientX, e.clientY);
      props.onChange(at.around, at.out);
    } else {
      const at = placeIn(box, e.clientX, e.clientY);
      props.onChange(at.across, at.up);
    }
  };
  const press = (e: PointerEvent) => {
    if (e.button > 0 || props.off !== undefined) return;
    if (e.currentTarget instanceof Element) capture(e.currentTarget, e.pointerId);
    setDown(true);
    setTakes(true);
    follow(e);
  };
  const key = (e: KeyboardEvent) => {
    if (props.off !== undefined) return;
    if (e.key === "Enter" || e.key === "Escape") {
      if (!e.repeat) setTakes(e.key === "Enter" && !takes());
      return;
    }
    const by = keyStep(e.key, e.shiftKey);
    if (typeof by !== "number") return;
    e.preventDefault();
    const sideways = e.key === "ArrowLeft" || e.key === "ArrowRight";
    // Around a wheel there is no end: the hue goes on past red.
    const across = wheel() ? (props.across + by + 100) % 100 : level(props.across + by);
    props.onChange(sideways ? across : props.across, sideways ? props.up : level(props.up + by));
  };
  const spot = () => wheelSpot(props.across, props.up);

  return (
    <div class="k-xy-wrap">
      <div
        class="k-xy"
        data-kind={kind()}
        classList={{ "is-held": props.held === true, "is-off": props.off !== undefined }}
        role="application"
        // Off, it keeps the focus: the keyboard hears why.
        tabindex={0}
        aria-label={props.off === undefined ? `${reads()}. ${takes() ? "Arrows move" : "Enter, then arrows move"}` : reads()}
        data-takes-arrows={takes() && props.off === undefined ? "" : undefined}
        {...offSays(props.off, reason)}
        onPointerDown={press}
        onPointerMove={(e) => down() && follow(e)}
        onPointerUp={() => setDown(false)}
        onPointerCancel={() => setDown(false)}
        onKeyDown={key}
        onBlur={() => setTakes(false)}
      >
        <Show
          when={wheel()}
          fallback={
            <>
              <i class="k-xy-h" style={{ transform: `translateY(${-level(props.up)}cqh)` }} />
              <i class="k-xy-v" style={{ transform: `translateX(${level(props.across)}cqw)` }} />
              <i class="k-xy-dot" style={{ transform: `translate(${level(props.across)}cqw, ${-level(props.up)}cqh)` }} />
            </>
          }
        >
          <i class="k-xy-ring" style={{ transform: `translate(${spot().left}cqw, ${spot().top}cqh)`, background: wheelColour(props.across, props.up) }} />
        </Show>
        <Show when={props.mapped}>
          <i class="k-mapped" aria-hidden="true" />
        </Show>
      </div>
      <span class="k-xy-read">
        <Show when={wheel()}>
          <i class="k-xy-swatch" style={{ background: wheelColour(props.across, props.up) }} aria-hidden="true" />
        </Show>
        {reads()}
      </span>
      <Show when={lineUnder(props.off)}>
        {(why) => (
          <span class="k-reason" id={reason}>
            {why()}
          </span>
        )}
      </Show>
    </div>
  );
}
