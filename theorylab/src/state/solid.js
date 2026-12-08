import { createSignal, onCleanup } from "solid-js";

// A Solid accessor that follows one slice of a vanilla zustand store.
export function useLab(store, selector) {
  const [value, setValue] = createSignal(selector(store.getState()), {
    equals: Object.is,
  });
  onCleanup(store.subscribe((state) => setValue(() => selector(state))));
  return value;
}
