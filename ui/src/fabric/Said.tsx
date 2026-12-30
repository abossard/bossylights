import { Show } from "solid-js";
import { Button } from "../kit/index";
import { SAID } from "./Press";
import { useInside } from "./store";

/** What the window says about the last press, for example why it did nothing. `hint`: what it says while there is nothing else. */
export function Said(props: { hint?: string | undefined }) {
  const { said, io } = useInside();
  return (
    <>
      <span id={SAID} class="f-said" role="status">{said() ?? props.hint}</span>
      <Show when={said() !== undefined && io.offer()?.say === said()}><Button label="Add" says={`Add the controller: ${said()}`} onPress={() => io.offer()?.run()} /></Show>
    </>
  );
}
