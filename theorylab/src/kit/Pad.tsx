// The look pad of the kit. The commit STEP-REMOVE (27ba09f2) took it out of `ui/src/kit`. The Lab keeps this copy for its own pads.
import { createUniqueId, For, Show } from "solid-js";
import { lineUnder, offSays, unbroken, type Pressable } from "../../../ui/src/kit/common.ts";
import { heldPointer } from "../../../ui/src/kit/holding.ts";
import { Status } from "../../../ui/src/kit/Status.tsx";
import "./pad.css";

/**
 * | state     | means                                                        |
 * |-----------|--------------------------------------------------------------|
 * | idle      | nobody runs its look                                         |
 * | manual    | it runs by hand, latched                                     |
 * | flash     | a finger is down on it                                       |
 * | show      | the show runs its look                                       |
 * | autopilot | the autopilot runs its look                                  |
 */
export type PadState = "idle" | "manual" | "flash" | "show" | "autopilot";

export interface PadProps extends Pressable {
  label: string;
  /** The look's colour, a field across the top. Several colours draw stripes. */
  colours: readonly string[];
  state: PadState;
  /** Finger or mouse down. Fires at once, before any hold is known. */
  onDown: () => void;
  /** It came up. `heldMs`: how long it was down, 0 from the keyboard. */
  onUp: (heldMs: number) => void;
  /** The system took the touch while it was down (a palm, a scroll): it never came up as a press. */
  onLost: () => void;
}

/** Who runs it, in words: on tall pads and for screen readers. */
const RUNS: Record<PadState, string> = { idle: "", manual: "Manual", flash: "Flash", show: "Show", autopilot: "Autopilot" };

/**
 * A look pad, the primary control. It fires on the way down so it feels instant. What a short press
 * and a long hold mean is decided by the one who listens, from `onDown` and `onUp(heldMs)`, or `onLost`.
 */
export function Pad(props: PadProps) {
  const reason = createUniqueId();
  const running = () => RUNS[props.state] !== "";
  const contact = heldPointer(() => props.off !== undefined, () => props.onDown(), (ms) => props.onUp(ms), () => props.onLost());
  const click = (e: MouseEvent) => {
    if (e.detail === 0) contact.activate();
  };

  return (
    <button
      type="button"
      class="k-pad"
      data-state={props.state}
      aria-pressed={running()}
      aria-label={running() ? `${props.label}, running: ${RUNS[props.state]}` : props.label}
      {...offSays(props.off, reason)}
      onPointerDown={contact.onPointerDown}
      onPointerUp={contact.onPointerUp}
      onPointerCancel={contact.onPointerCancel}
      onLostPointerCapture={contact.onLostPointerCapture}
      onKeyDown={contact.onKeyDown}
      onClick={click}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span class="k-pad-field" aria-hidden="true">
        <For each={props.colours}>{(c) => <i style={{ background: c }} />}</For>
      </span>
      <Show when={props.mapped}>
        <i class="k-mapped" aria-hidden="true" />
      </Show>
      <Show when={running()}>
        <span class="k-pad-flag" aria-hidden="true">
          <Status kind="flag" label="NOW" colour="paper" />
        </span>
      </Show>
      <span class="k-pad-name" aria-hidden="true">
        {unbroken(props.label)}
      </span>
      <Show when={lineUnder(props.off, running() ? RUNS[props.state] : undefined)}>
        {(line) => (
          <span class="k-pad-runs" id={reason}>
            {line()}
          </span>
        )}
      </Show>
    </button>
  );
}
