import { createEffect, createMemo, createSignal, onCleanup, type Accessor } from "solid-js";
import type { ShowFile } from "./engine-api";

/** How long the window still shows "saving…" after a save, so that many small changes show it 1 time. */
const LINGERS_MS = 1000;

/** Whether the window shows that a save waits or runs. It starts at once with the change. */
export function createSaving(show: Accessor<ShowFile | undefined>): Accessor<boolean> {
  const saves = createMemo(() => show() === "Saving");
  const [lingers, setLingers] = createSignal(false);
  createEffect(() => {
    if (saves()) return void setLingers(true);
    const timer = setTimeout(() => setLingers(false), LINGERS_MS);
    onCleanup(() => clearTimeout(timer));
  });
  return createMemo(() => saves() || lingers());
}
