import { SAID } from "./Press";
import { useInside } from "./store";

/** What the window says about the last press, for example why it did nothing. */
export function Said() {
  const { said } = useInside();
  return <span id={SAID} class="f-said" role="status">{said()}</span>;
}
