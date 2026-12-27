import { createEffect, onCleanup } from "solid-js";
import { capture } from "./dragging.ts";

/** One contact owns a held control until its matching up, cancellation, or window loss. */
export function heldPointer(disabled: () => boolean, down: () => void, up: () => void, lost: () => void) {
  let contact: number | undefined;

  const clear = () => {
    contact = undefined;
    window.removeEventListener("blur", cancel);
    document.removeEventListener("visibilitychange", visibility);
  };
  const cancel = () => {
    if (contact === undefined) return;
    clear();
    lost();
  };
  const visibility = () => { if (document.hidden) cancel(); };
  const cancelPointer = (event: PointerEvent) => {
    if (event.pointerId === contact) cancel();
  };
  // A disconnected control cannot carry its old pointer into the next connection.
  createEffect(() => { if (disabled()) cancel(); });
  onCleanup(cancel);

  return {
    onPointerDown: (event: PointerEvent) => {
      if (disabled() || event.button !== 0 || contact !== undefined) return;
      contact = event.pointerId;
      if (event.currentTarget instanceof Element) capture(event.currentTarget, event.pointerId);
      window.addEventListener("blur", cancel);
      document.addEventListener("visibilitychange", visibility);
      down();
    },
    onPointerUp: (event: PointerEvent) => {
      if (event.pointerId !== contact || event.button !== 0) return;
      clear();
      up();
    },
    onKeyDown: (event: KeyboardEvent) => {
      // Enter produces a native click for every keydown, even while the same key is held.
      if (event.key === "Enter" && event.repeat) event.preventDefault();
    },
    onPointerCancel: cancelPointer,
    onLostPointerCapture: cancelPointer,
    /** Assistive activation or Enter, with no pointer behind the click. */
    activate() {
      if (disabled() || contact !== undefined) return;
      down();
      up();
    },
  };
}

const inside = (box: DOMRect, { clientX: x, clientY: y }: PointerEvent) => x >= box.left && x < box.right && y >= box.top && y < box.bottom;

/**
 * A press on a button that can move while the finger is down. The browser sends no click when the button is not under the finger any more.
 * The press counts when the finger comes up where the button was at the start, and the button has moved away. A finger that slides off presses nothing.
 */
export function movedPress(press: () => void) {
  let started: { pointer: number; button: Element; box: DOMRect } | undefined;
  let counted = false;

  const clear = () => {
    started = undefined;
    window.removeEventListener("pointerup", end, true);
    window.removeEventListener("pointercancel", end, true);
  };
  const end = (event: PointerEvent) => {
    if (started === undefined || event.pointerId !== started.pointer) return;
    const { button, box } = started;
    clear();
    const now = button.getBoundingClientRect();
    if (event.type !== "pointerup" || now.width === 0 || !inside(box, event) || inside(now, event)) return;
    counted = true;
    press();
  };
  onCleanup(clear);

  return {
    onPointerDown: (event: PointerEvent) => {
      if (event.button !== 0 || !(event.currentTarget instanceof Element)) return;
      counted = false;
      started = { pointer: event.pointerId, button: event.currentTarget, box: event.currentTarget.getBoundingClientRect() };
      window.addEventListener("pointerup", end, true);
      window.addEventListener("pointercancel", end, true);
    },
    /** This click belongs to a press that already counted: a browser can send it for a touch. */
    counted: (click: MouseEvent) => counted && click.detail !== 0,
  };
}
