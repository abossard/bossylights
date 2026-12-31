import { createEffect, createSignal, onCleanup } from "solid-js";
import { isDoubleClick } from "./asking.ts";
import { Button } from "./Button.tsx";
import { offWith, type Off } from "./common.ts";

/** The name of a button that waits for the second press. */
export const CONFIRM = "Confirm";

/**
 * A button that does its work at the second press. While `asks`, the first press shows the button Confirm, or `asked` when it names the action, with the keys on it: Return or a click does the work, and Escape or a press on another place takes it back. Without `asks` the first press does the work.
 * With `alone` its name is its label, without the line under it. The button is on its own line, or in the `actions` of a `ListRow`. So the second press at the same place lands on it. `onAsk` comes with the first press, for a refusal from before that goes then.
 */
export function Confirm(props: { label: string; asks: boolean; asked?: string | undefined; sub?: string | undefined; title?: string | undefined; colour?: "danger"; off?: Off | undefined; alone?: boolean; onAsk?: () => void; onPress: () => void }) {
  const [armed, setArmed] = createSignal(false);
  let button: HTMLElement | undefined;
  // When nothing needs a second press any more, the next press does the work. `asks` can read things that change all the time, so only its answer counts.
  createEffect(() => { if (!props.asks) setArmed(false); });
  // A click, not a pointer down: the button gets smaller, and a button beside it must not move away before the pointer comes up.
  const cancel = ({ target }: MouseEvent) => {
    if (!(target instanceof Node && button?.contains(target))) setArmed(false);
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !armed()) return;
    event.preventDefault();
    event.stopPropagation();
    setArmed(false);
  };
  document.addEventListener("click", cancel, true);
  document.addEventListener("keydown", escape, true);
  onCleanup(() => {
    document.removeEventListener("click", cancel, true);
    document.removeEventListener("keydown", escape, true);
  });
  const label = () => (armed() ? props.asked ?? CONFIRM : props.label);
  const press = () => {
    const asks = (!armed() || isDoubleClick()) && props.asks;
    setArmed(asks);
    if (!asks) return props.onPress();
    props.onAsk?.();
    button?.querySelector("button")?.focus();
  };
  return (
    <div data-asks data-armed={armed() ? "" : undefined} ref={(element) => (button = element)}>
      <Button {...(props.colour && { colour: props.colour })} label={label()} {...(!armed() && props.sub && { sub: props.sub })} title={armed() ? undefined : props.title} {...(props.alone && { says: label() })} {...offWith(props.off)} onPress={press} />
    </div>
  );
}
