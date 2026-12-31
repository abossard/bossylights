import { createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import { isDoubleClick } from "./asking.ts";
import { Button } from "./Button.tsx";
import { offWith, type Off } from "./common.ts";

/**
 * A button that does its work at the second press. After the first press it shows `again`, with `says` under it, and a press on another place cancels it. With no `again` the first press does the work.
 * With `alone` its name is its label, without the line under it. The button is on its own line, or in the `actions` of a `ListRow`, which has a place for `again`. So the second press at the same place lands on it. `onAsk` comes with the first press, for a refusal from before that goes then.
 */
export function Confirm(props: { label: string; again: string | undefined; says?: string | undefined; sub?: string | undefined; title?: string | undefined; colour?: "danger"; off?: Off | undefined; alone?: boolean; onAsk?: () => void; onPress: () => void }) {
  const [armed, setArmed] = createSignal(false);
  let button: HTMLElement | undefined;
  // When the button asks for another thing, the next press on it is a first press. A new picture with the same text cancels nothing.
  const again = createMemo(() => props.again);
  createEffect(on(again, () => setArmed(false), { defer: true }));
  // A click, not a pointer down: the button gets smaller, and a button beside it must not move away before the pointer comes up.
  const cancel = ({ target }: MouseEvent) => {
    if (!(target instanceof Node && button?.contains(target))) setArmed(false);
  };
  document.addEventListener("click", cancel, true);
  onCleanup(() => document.removeEventListener("click", cancel, true));
  const press = () => {
    const asks = (!armed() || isDoubleClick()) && Boolean(again());
    setArmed(asks);
    if (!asks) return props.onPress();
    props.onAsk?.();
    // The button is larger now: its view scrolls when `says` is below its edge. The button then still covers the place of the first press.
    button?.scrollIntoView({ block: "nearest" });
  };
  return (
    <div data-asks data-armed={armed() ? "" : undefined} ref={(element) => (button = element)}>
      <Button {...(props.colour && { colour: props.colour })} label={(armed() && again()) || props.label} {...(armed() ? props.says && { sub: props.says } : props.sub && { sub: props.sub })} title={props.title} {...(props.alone && { says: (armed() && again()) || props.label })} {...offWith(props.off)} onPress={press} />
    </div>
  );
}
