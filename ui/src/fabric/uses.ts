import { createSignal, onCleanup } from "solid-js";

/** How many parts of the window use something now. A part that calls `use` counts until it goes. */
export function createUses() {
  const [count, setCount] = createSignal(0);
  const use = () => {
    setCount((before) => before + 1);
    onCleanup(() => setCount((before) => before - 1));
  };
  return { count, use };
}
