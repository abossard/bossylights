// What this window stores in the browser, because the show has no place for it.
import { createComputed, createSignal, on, type Accessor } from "solid-js";

/** The value with the name `key`, else `first`. Another key reads its own value. */
export function createKept<T>(key: Accessor<string>, first: T): readonly [Accessor<T>, (next: T) => void] {
  const read = (): T => { try { return (JSON.parse(localStorage.getItem(key()) ?? "null") as T | null) ?? first; } catch { return first; } };
  const [value, setValue] = createSignal(first);
  createComputed(on(key, () => setValue(() => read())));
  return [value, (next) => {
    setValue(() => next);
    // Without a storage, the window keeps it until it closes.
    try { localStorage.setItem(key(), JSON.stringify(next)); } catch (error) { console.warn(error); }
  }];
}
