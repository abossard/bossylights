// A drag with the mouse that belongs to something. It ends with nothing done when he presses Escape, or when what it belongs to changes.
import { createEffect, createRoot } from "solid-js";

/** `move(m)` after some way, then `up(moved, u)` when he lets go. A drag that ends early calls `up(false, null)`. `of()`: what it belongs to, as a text. */
export function follow(e, move, up, of = () => "") {
  const from = [e.clientX, e.clientY], was = of(); let moved = false, over = false, watch = null;
  const go = (m) => { moved ||= Math.hypot(m.clientX - from[0], m.clientY - from[1]) > 5; if (moved) move(m); };
  const off = () => { over = true; removeEventListener("pointermove", go); removeEventListener("pointerup", end); removeEventListener("pointercancel", stop); removeEventListener("keydown", key, true); watch?.(); };
  const stop = () => { if (over) return; off(); up(false, null); };
  const end = (u) => { if (of() !== was) return stop(); off(); up(moved, u); };
  const key = (k) => { if (k.key !== "Escape") return; k.preventDefault(); k.stopPropagation(); stop(); };
  addEventListener("pointermove", go); addEventListener("pointerup", end); addEventListener("pointercancel", stop); addEventListener("keydown", key, true);
  watch = createRoot((dispose) => { createEffect(() => { if (of() !== was) stop(); }); return dispose; });
}
