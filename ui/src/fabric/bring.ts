import { createEffect } from "solid-js";

/** Brings a thing into view each time that `now` gives something new, and also when the thing comes later than `now`. */
export const bring = (element: () => Element | undefined, now: () => object | undefined) => createEffect(() => now() && queueMicrotask(() => element()?.scrollIntoView({ block: "nearest" })));
