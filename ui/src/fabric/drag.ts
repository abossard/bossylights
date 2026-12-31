// A drag with the mouse over the full window: it goes on when the element where it started goes away.
import { createEffect, createSignal, onCleanup } from "solid-js";
import { dragHandlers } from "../kit/index";

/** Gives the handler of an event that says a fault in it. */
export type Guard = <A extends unknown[]>(handle: (...args: A) => void) => (...args: A) => void;

/** Hears an event of the window before each element, until the owner of the call goes. */
export function listen<K extends "pointerdown" | "pointermove" | "pointerup" | "pointercancel">(type: K, hear: (event: PointerEvent) => void) {
  window.addEventListener(type, hear, true);
  onCleanup(() => window.removeEventListener(type, hear, true));
}

/** What a drag does. It ends with 1 of the last 3: `onPress` when the mouse did not move far enough. */
export interface Drag {
  onMove: (event: PointerEvent) => void;
  onPress?: () => void;
  onDrop: () => void;
  onCancel: () => void;
  /** The right mouse button also drags. */
  takesRight?: true;
  /** The area that takes the drop of a thing that moves. Outside it `onCancel` takes the preview back, and a release there ends the drag with no change. */
  within?: Element | undefined;
}

export function createDrag(guarded: Guard) {
  const [drag, setDrag] = createSignal<Drag>();
  /** It moved far enough to be a drag, and the mouse is still down. */
  const [isLifted, setLifted] = createSignal(false);
  let last: PointerEvent;
  const end = (how: "onPress" | "onDrop" | "onCancel") => {
    const now = drag();
    setDrag(undefined);
    setLifted(false);
    now?.[how]?.();
  };
  const mouse = dragHandlers(() => ({ takesRight: drag()?.takesRight === true, within: () => drag()?.within, onOut: () => { setLifted(true); drag()?.onCancel(); }, onMove: () => { setLifted(true); drag()?.onMove(last); }, onPress: () => end("onPress"), onDrop: () => end("onDrop"), onCancel: () => end("onCancel") }));
  createEffect(() => {
    if (!drag()) return;
    listen("pointermove", guarded((event) => {
      last = event;
      mouse.onPointerMove(event);
    }));
    listen("pointerup", guarded((event) => {
      last = event;
      mouse.onPointerUp(event);
    }));
    listen("pointercancel", guarded(mouse.onPointerCancel));
  });
  return {
    /** The mouse goes down. */
    start: (event: PointerEvent, next: Drag) => {
      if (event.button !== 0 && !(event.button === 2 && next.takesRight)) return;
      setDrag(() => next);
      mouse.onPointerDown(event);
    },
    cancel: mouse.onPointerCancel,
    isLifted,
  };
}
