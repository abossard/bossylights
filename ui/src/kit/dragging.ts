// One drag for every component that can be dragged: the `drag` machine of the behaviour table, fed by a pointer.
// Below 8 px it was a press. Escape puts it back. Nothing is sent before the finger lifts. A release outside the area of a drag changes nothing.
import { drag, step } from "./machines.ts";

/** A drag needs this much movement, not a wait. */
export const DRAG_STARTS_AT = 8;

type DragState = keyof typeof drag.states;

export interface DragEnds {
  /** It went down: `onPress`, `onDrop` or `onCancel` comes when this ends. */
  onHold?: () => void;
  /** It came up before it moved 8 px: a press. */
  onPress?: () => void;
  /** It moves. `dx`, `dy`: how far from where it went down, in px. */
  onMove?: (dx: number, dy: number) => void;
  /** It was dropped. */
  onDrop?: (dx: number, dy: number) => void;
  /** Escape, or the pointer was lost: it goes back. */
  onCancel?: () => void;
  /** Escape while nothing is dragged. */
  onEscape?: (e: KeyboardEvent) => void;
  /** The right mouse button also drags. */
  takesRight?: boolean;
  /** The area that takes the drop of a thing that moves. A release outside it is a cancel. */
  within?: () => Element | undefined;
  /** It moves outside its area, in place of `onMove`: the preview goes back. */
  onOut?: () => void;
}

/** Keeps the pointer on the element it went down on, so a drag goes on outside it. */
export function capture(target: Element, pointer: number) {
  try {
    target.setPointerCapture(pointer);
  } catch {
    // the pointer is already gone: the press still counts
  }
}

/** What a transition of the drag machine means for the one who listens. A calculation. */
export function dragOutcome(from: DragState, to: DragState, event: keyof typeof drag.events): "press" | "drop" | "cancel" | "move" | "none" {
  if (from === "armed" && to === "idle" && event === "up") return "press";
  if (from === "dragging" && to === "idle" && event === "up") return "drop";
  if (from !== "idle" && to === "idle" && event === "cancel") return "cancel";
  if (to === "dragging") return "move";
  return "none";
}

/** Pointer and key handlers for one draggable element. The only state is the machine's and where it went down. */
export function dragHandlers(ends: () => DragEnds) {
  let state: DragState = drag.start;
  let x0 = 0;
  let y0 = 0;
  let dx = 0;
  let dy = 0;
  let isOut = false;

  const send = (event: keyof typeof drag.events) => {
    const from = state;
    state = step(drag, from, event).to;
    const outcome = dragOutcome(from, state, event);
    if (outcome === "press") ends().onPress?.();
    if (outcome === "drop") ends().onDrop?.(dx, dy);
    if (outcome === "cancel") ends().onCancel?.();
    if (outcome === "move") {
      if (isOut) ends().onOut?.();
      else ends().onMove?.(dx, dy);
    }
  };
  const move = (e: PointerEvent) => {
    if (state === "idle") return;
    dx = e.clientX - x0;
    dy = e.clientY - y0;
    if (state !== "dragging" && Math.hypot(dx, dy) < DRAG_STARTS_AT) return;
    const area = ends().within?.();
    isOut = area !== undefined && !area.contains(document.elementFromPoint(e.clientX, e.clientY));
    send("move");
  };

  return {
    onPointerDown: (e: PointerEvent) => {
      if (e.button > 0 && !(e.button === 2 && ends().takesRight)) return;
      if (e.currentTarget instanceof Element) capture(e.currentTarget, e.pointerId);
      x0 = e.clientX;
      y0 = e.clientY;
      dx = 0;
      dy = 0;
      isOut = false;
      send("down");
      ends().onHold?.();
    },
    onPointerMove: move,
    onPointerUp: (e?: PointerEvent) => {
      // It can lift at a place that no move told.
      if (e && (e.clientX - x0 !== dx || e.clientY - y0 !== dy)) move(e);
      send(isOut ? "cancel" : "up");
    },
    onPointerCancel: () => {
      send("cancel");
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (state === "idle") {
        ends().onEscape?.(e);
        return;
      }
      e.stopPropagation(); // this Escape ends only the drag
      send("cancel");
    },
  };
}
