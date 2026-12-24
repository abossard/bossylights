import { createUniqueId, Show } from "solid-js";
import { lineUnder, offSays, type Pressable } from "./common.ts";
import { inDesk } from "./desk.ts";
import { dragHandlers } from "./dragging.ts";

export interface HandleProps extends Pressable {
  /** `edge`: a line moved sideways. `corner`: a corner that resizes. */
  kind: "edge" | "corner";
  /** What it moves, for screen readers: "Edge between Intro and Drop". */
  label: string;
  /** It was pressed and not moved. Where, in px from its middle: a grip lies over the things beside it, so the press can be for one of them. */
  onPress?: (dx: number) => void;
  /** It was dropped. How far it went, in px. */
  onDrop: (dx: number, dy: number) => void;
  /** An arrow key: one step back or forward. */
  onNudge: (by: -1 | 1) => void;
  /** It is held or moves. How far from where it was, in px. `onDrop` or `onCancel` ends it. */
  onLift?: (dx: number, dy: number) => void;
  /** It goes back where it was: after Escape, a lost pointer or a press. */
  onCancel?: () => void;
}

/** A grip that is only dragged: the edge between two sections, the end of a bar, the corner of a widget. Off, its reason stands beside it. */
export function Handle(given: HandleProps) {
  const props = inDesk(given);
  const reason = createUniqueId();
  const off = () => props.off !== undefined;
  let pressedAt = 0;
  const drag = dragHandlers(() => ({
    onHold: () => props.onLift?.(0, 0),
    onPress: () => {
      props.onCancel?.();
      props.onPress?.(pressedAt);
    },
    onDrop: props.onDrop,
    ...(props.onLift ? { onMove: props.onLift } : {}),
    ...(props.onCancel ? { onCancel: props.onCancel } : {}),
  }));
  const key = (e: KeyboardEvent) => {
    if (off()) return;
    drag.onKeyDown(e);
    const by = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : undefined;
    if (by === undefined) return;
    e.preventDefault();
    props.onNudge(by);
  };
  return (
    <>
      <div
        class="k-handle"
        data-kind={props.kind}
        role="separator"
        tabindex={0}
        aria-label={off() ? props.label : `${props.label}. Drag, or use the arrows`}
        {...offSays(props.off, reason)}
        onPointerDown={(e) => {
          if (off()) return;
          pressedAt = e.offsetX - e.currentTarget.clientWidth / 2;
          drag.onPointerDown(e);
        }}
        onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onPointerUp}
        onPointerCancel={drag.onPointerCancel}
        onKeyDown={key}
      />
      <Show when={lineUnder(props.off)}>
        {(why) => (
          <span class="k-reason" id={reason}>
            {why()}
          </span>
        )}
      </Show>
    </>
  );
}
