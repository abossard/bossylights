// The name of a new thing that the operator types before its field is open. The engine can answer late, and these letters are no keys of the desk.

/** A field for a name: a text in its place, the name on a button of the page, and the name of an FX. */
const NAME_FIELD = '.k-in-place input, input.s-name, [data-goal="name"] input';
/** With no name field after this time, the letters are keys again. */
const LONGEST_MS = 15_000;

let held: { text: string; end?: "Enter" | "Escape" } | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

export function dropLetters(): void {
  held = undefined;
  clearTimeout(timer);
}

/** Holds the letters for the next name field, from the press that makes a thing. When nothing was made, the caller drops them with the answer. */
export function holdLetters(): () => void {
  dropLetters();
  const own = { text: "" };
  held = own;
  timer = setTimeout(dropLetters, LONGEST_MS);
  return () => { if (held === own) dropLetters(); };
}

/** Whether the key is a part of the name. After Enter or Escape the name is complete. */
export function holdsKey({ key, metaKey, ctrlKey }: KeyboardEvent): boolean {
  if (!held || held.end || metaKey || ctrlKey) return false;
  if (key === "Enter" || key === "Escape") held.end = key;
  else if (key === "Backspace") held.text = held.text.slice(0, -1);
  // With no letter yet, Space is Go, as in a name field that just opened.
  else if (key.length !== 1 || (key === " " && held.text === "")) return false;
  else held.text += key;
  return true;
}

/** The name field that gets the keyboard gets the held letters. */
export function giveLetters(field: EventTarget | null): void {
  if (!held || !(field instanceof HTMLInputElement) || !field.matches(NAME_FIELD)) return;
  const { text, end } = held;
  dropLetters();
  // The field selects its text after it gets the keyboard, so the letters come after that.
  queueMicrotask(() => {
    if (text) {
      field.value = text;
      field.dispatchEvent(new InputEvent("input", { bubbles: true }));
    } else field.select();
    if (end) field.dispatchEvent(new KeyboardEvent("keydown", { key: end, bubbles: true, cancelable: true }));
  });
}
