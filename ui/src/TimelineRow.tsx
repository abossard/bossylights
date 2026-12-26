import { type JSX, onCleanup } from "solid-js";
import { type DragEnds, dragHandlers } from "./kit/index";

/** The place of a box as CSS. */
export const place = (box: { left: number; width: number }) => ({ left: `${box.left}px`, width: `${box.width}px` });

/** Where a pointer is in a row, in px from its top left corner, and how high the row is. `shift`: the operator holds Shift. */
export interface Spot {
  x: number;
  y: number;
  height: number;
  shift: boolean;
}

const spotOf = (event: MouseEvent & { currentTarget: HTMLDivElement }): Spot => {
  const { left, top } = event.currentTarget.getBoundingClientRect();
  return { x: event.clientX - left, y: event.clientY - top, height: event.currentTarget.clientHeight, shift: event.shiftKey };
};

interface RowProps {
  name: string;
  /** It takes the place of the name: `null` leaves the cell to the next name. */
  head?: JSX.Element;
  /** A strip does not show the row. */
  tall?: boolean;
  ref?: (lane: HTMLDivElement) => void;
  onPress: (x: number) => void;
  /** What the operator takes hold of at a place of the drawing of the row. `undefined` where the press is for the row. */
  grip?: (at: Spot) => DragEnds | undefined;
  /** 2 fast presses. */
  onTwice?: (at: Spot) => void;
  children: JSX.Element;
}

/** One row of the Timeline: its name, and its place on the time scale. */
export function TimelineRow(props: RowProps) {
  // A press is for the row only when it begins and ends beside the blocks and the borders. The click alone does not tell: after a slip from one block to the next it comes to the row.
  let beside = false;
  const press = (event: MouseEvent & { currentTarget: HTMLDivElement }) => {
    beside = (beside || event.type === "pointerdown") && !(event.target as Element).closest(".k-block, .k-handle, .k-btn");
    if (beside && event.type === "click") props.onPress(spotOf(event).x);
  };

  let held: DragEnds | undefined;
  const drag = dragHandlers(() => held ?? {});
  // The first Escape gives back what the hand has, and nothing else hears it.
  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    drag.onKeyDown(event);
    event.stopPropagation();
  };
  const letGo = () => window.removeEventListener("keydown", escape, true);
  onCleanup(letGo);
  const down = (event: PointerEvent & { currentTarget: HTMLDivElement }) => {
    held = event.button === 0 ? props.grip?.(spotOf(event)) : undefined;
    if (!held) return press(event);
    beside = false;
    drag.onPointerDown(event);
    window.addEventListener("keydown", escape, true);
  };
  const move = (event: PointerEvent & { currentTarget: HTMLDivElement }) => {
    drag.onPointerMove(event);
    if (props.grip && event.buttons === 0) event.currentTarget.toggleAttribute("data-grip", props.grip(spotOf(event)) !== undefined);
  };
  const up = (event: PointerEvent & { currentTarget: HTMLDivElement }) => {
    drag.onPointerUp();
    letGo();
    press(event);
  };
  const lost = () => {
    drag.onPointerCancel();
    letGo();
  };
  const tall = () => (props.tall ? "" : undefined);
  return (
    <>
      {props.head !== null && <div class="timeline-name" data-tall={tall()}>{props.head ?? <small class="label" aria-hidden="true">{props.name}</small>}</div>}
      <div
        role="group"
        aria-label={props.name}
        class="timeline-lane"
        data-tall={tall()}
        ref={(lane) => props.ref?.(lane)}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={lost}
        onClick={press}
        onDblClick={(event) => props.onTwice?.(spotOf(event))}
      >
        {props.children}
      </div>
    </>
  );
}
