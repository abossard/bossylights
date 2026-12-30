// The time of a press in this window (SESSION-LOG). An action: it listens to each input of the operator.

/** The inputs that can send a command. */
const INPUTS = ["pointerdown", "pointermove", "pointerup", "click", "dblclick", "wheel", "keydown", "keyup", "input", "change", "drop"] as const;

/**
 * Listens from now on. `since` says how long ago the browser got the input that the page works on now, in whole µs.
 * It says `undefined` when the page works on no input of the operator, for example on a message of the engine.
 * `count` is how many times the operator pressed: it stays the same in a drag and while he holds a key.
 * `keep` is for work that waits for an answer of the engine: the page works on the input of now again when it calls the function that `keep` gives.
 */
export function watchPresses(): { since: () => number | undefined; count: () => number; keep: () => () => void } {
  let pressed: number | undefined;
  let count = 0;
  const worksOn = (time: number) => {
    // After each listener and each promise of this input. One timer is enough: it does not run in the middle of an input.
    if (pressed === undefined) setTimeout(() => (pressed = undefined));
    pressed = time;
  };
  for (const name of INPUTS) {
    addEventListener(
      name,
      (event) => {
        // A press that the page itself makes belongs to the input before it.
        if (!event.isTrusted) return;
        worksOn(event.timeStamp);
        if (name === "pointerdown" || (event instanceof KeyboardEvent && name === "keydown" && !event.repeat)) count += 1;
      },
      { capture: true, passive: true },
    );
  }
  return {
    since: () => (pressed === undefined ? undefined : Math.max(0, Math.round((performance.now() - pressed) * 1000))),
    count: () => count,
    keep: () => {
      const kept = pressed;
      return () => { if (kept !== undefined) worksOn(kept); };
    },
  };
}
