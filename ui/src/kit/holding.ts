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
