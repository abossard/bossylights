import { Show } from "solid-js";
import { Button } from "../kit/index";
import { useInside } from "./store";
import { createWaiting } from "./waiting";

/** How many changes wait for him. A press opens the list, and with no change it is not there. */
export function ToAccept() {
  const { edit, part } = useInside();
  const { entries } = part(createWaiting);
  let place: HTMLElement | undefined;
  const open = () => edit.toggleMenu((place?.getBoundingClientRect().left ?? 0) / document.body.clientWidth, "changes");
  return (
    <Show when={entries().length > 0}>
      <span class="f-accept" data-opens ref={(element) => { place = element; }}><Button local label={entries().length === 1 ? "1 change to review" : `${entries().length} changes to review`} onPress={open} /></span>
    </Show>
  );
}
