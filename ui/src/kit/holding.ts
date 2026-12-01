import { createEffect, onCleanup } from "solid-js";
import { capture } from "./dragging.ts";

/** One contact owns a held control until its matching up, cancellation, or window loss. */
export function heldPointer(disabled: () => boolean, down: () => void, up: (ms: number) => void, lost: () => void) {
  let contact: { pointer: number; start: number } | undefined;

  const clear = () => {
    contact = undefined;
    window.removeEventListener("blur", cancel);
    document.removeEventListener("visibilitychange", visibility);
  };
  const cancel = () => {
    if (!contact) return;
    clear();
    lost();
  };
  const visibility = () => { if (document.hidden) cancel(); };
  const cancelPointer = (event: PointerEvent) => {
    if (event.pointerId === contact?.pointer) cancel();
  };
  // A disconnected control cannot carry its old pointer into the next connection.
  createEffect(() => { if (disabled()) cancel(); });
  onCleanup(cancel);

  return {
    onPointerDown: (event: PointerEvent) => {
      if (disabled() || event.button !== 0 || contact) return;
      contact = { pointer: event.pointerId, start: event.timeStamp };
      if (event.currentTarget instanceof Element) capture(event.currentTarget, event.pointerId);
      window.addEventListener("blur", cancel);
      document.addEventListener("visibilitychange", visibility);
      down();
    },
    onPointerUp: (event: PointerEvent) => {
      if (!contact || event.pointerId !== contact.pointer || event.button !== 0) return;
      const elapsed = event.timeStamp - contact.start;
      clear();
      up(elapsed);
    },
    onKeyDown: (event: KeyboardEvent) => {
      // Enter produces a native click for every keydown, even while the same key is held.
      if (event.key === "Enter" && event.repeat) event.preventDefault();
    },
    onPointerCancel: cancelPointer,
    onLostPointerCapture: cancelPointer,
    /** Assistive activation or Enter, with no pointer behind the click. */
    activate() {
      if (disabled() || contact) return;
      down();
      up(0);
    },
  };
}
