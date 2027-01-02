// How a widget changes while something plays. A layout or a change in the accessibility tree in each frame takes the time of the page, so a frame
// changes only canvases, `transform` and `opacity`. A text, a number and an aria value go through `calm`, and a mark goes over the width of its `Way`. A text is never late after a press: `pressed`.
import { createComputed, createSignal, on, onCleanup, untrack, type Accessor } from "solid-js";

/** The time between 2 changes of a text, in ms. All texts change at the same times, so they need 1 layout together. */
const REST_MS = 250;
/** When a text changed last, of all texts. */
let changed = Number.NEGATIVE_INFINITY;
/** Texts change in this task, so the other ones that change in it show with them. */
let together = false;
/** When the operator last pressed or moved something, with the mouse, a key or the controller. */
let operated = Number.NEGATIVE_INFINITY;

/** The operator pressed: for the next `REST_MS`, in which the engine answers, each change of a text shows at once. */
export function pressed() {
  operated = performance.now();
}

/** `now` with at most 4 changes each second while the operator does nothing. After a rest of all texts a change shows at once, else with the next ones, and the last one always shows. */
export function calm<T>(now: Accessor<T>): Accessor<T> {
  const [shown, setShown] = createSignal(untrack(now));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const show = () => {
    [changed, timer, together] = [performance.now(), undefined, true];
    queueMicrotask(() => { together = false; });
    setShown(() => untrack(now));
  };
  createComputed(on(now, () => {
    const time = performance.now();
    const answers = time - operated < REST_MS;
    if (timer !== undefined && !answers) return;
    clearTimeout(timer);
    if (answers || together || time - changed >= REST_MS) show();
    else timer = setTimeout(show, REST_MS - (time % REST_MS));
  }, { defer: true }));
  onCleanup(() => clearTimeout(timer));
  return shown;
}

/** The place of a mark in a `.k-way`, which is as wide as the picture: `part` is 0 at the left end and 1 at the right end. */
export const along = (part: number) => ({ transform: `translateX(${part * 100}cqw)` });
