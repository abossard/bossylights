// The keys of the desk: 1 listener for all of them.
import { onCleanup } from "solid-js";
import type { Guard } from "./drag";
import type { Act } from "./things";

/** The key of each act, as the desk shows it. It works in each layout, also when no widget for it is there. */
export const KEYS = { Blackout: "⌘B", Release: "⌘⌫", Undo: "⌘Z" } as const satisfies Partial<Record<Act, string>>;
export const ACT_OF: ReadonlyMap<string, Act> = new Map(Object.entries(KEYS).map(([act, key]) => [key, act as Act]));

const SIGNS: Record<string, string> = { Backspace: "⌫", Delete: "⌫", Escape: "Esc" };
/** The name of a pressed key, for example "⌘B" or "M". */
const nameOf = ({ key, metaKey }: KeyboardEvent): string => `${metaKey ? "⌘" : ""}${SIGNS[key] ?? key.toUpperCase()}`;

/** The text field that takes the letters. A slider is no such field. */
const fieldOf = ({ target }: KeyboardEvent) => (target instanceof HTMLElement && target.matches('input:not([type="range"]), textarea') ? target : undefined);

/** `next` hears each press, `press` says whether the desk used the key, and `guarded` hears a fault. A key that he holds down is 1 press. */
export function createKeys(desk: { next: () => void; press: (key: string) => boolean; guarded: Guard }) {
  const down = desk.guarded((event: KeyboardEvent) => {
    if (event.repeat || event.ctrlKey || event.altKey) return;
    desk.next();
    const name = nameOf(event);
    const field = fieldOf(event);
    // A letter in a field is no command. Blackout always works, and Escape leaves the field.
    if (field && name === "Esc") return field.blur();
    if (field && name !== KEYS.Blackout) return;
    if (desk.press(name)) event.preventDefault();
  });
  window.addEventListener("keydown", down);
  onCleanup(() => window.removeEventListener("keydown", down));
}
