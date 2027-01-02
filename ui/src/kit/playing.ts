// How a widget changes while something plays. A layout or a change in the accessibility tree in each frame takes the time of the page, so a frame
// changes only canvases, `transform` and `opacity`. A text, a number and an aria value go through `calm`, and a mark goes over the width of its `Way`.
import { createComputed, createSignal, on, onCleanup, untrack, type Accessor } from "solid-js";

/** The time between 2 changes of a text, in ms. All texts change at the same times, so they need 1 layout together. */
const REST_MS = 250;

/** `now` with at most 4 changes each second. The first change after a rest shows at once, and the last one always shows. */
export function calm<T>(now: Accessor<T>): Accessor<T> {
  const [shown, setShown] = createSignal(untrack(now));
  let from = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const show = () => { [from, timer] = [performance.now(), undefined]; setShown(() => untrack(now)); };
  createComputed(on(now, () => {
    if (timer !== undefined) return;
    const time = performance.now();
    if (time - from >= REST_MS) show();
    else timer = setTimeout(show, REST_MS - (time % REST_MS));
  }, { defer: true }));
  onCleanup(() => clearTimeout(timer));
  return shown;
}

/** The place of a mark in a `.k-way`, which is as wide as the picture: `part` is 0 at the left end and 1 at the right end. */
export const along = (part: number) => ({ transform: `translateX(${part * 100}cqw)` });
