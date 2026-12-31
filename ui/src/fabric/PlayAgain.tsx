import { Show } from "solid-js";
import { Button } from "../kit/index";
import { whoOf } from "./files";
import { useInside } from "./store";
import { createPlayAgain } from "./today";

/** The line under the bar after the engine ended by a fault: 1 press starts again what played. */
export function PlayAgain() {
  const { part, failed, say } = useInside();
  const { names, start, close } = part(createPlayAgain);
  const ask = (does: () => Promise<string | undefined>) => { does().then(say).catch(failed); };
  return (
    <Show when={names().length > 0}>
      <section class="f-again" aria-label="Play again">
        <p role="status">{names().length === 1 ? `The cue stack ${names()[0]} was` : `${names().length.toLocaleString("en")} cue stacks were`} playing when the engine ended.</p>
        <Button local filled ellipsis label={`Play again: ${whoOf(names())}`} onPress={() => ask(start)} />
        <Button local label="Close" says="Close Play again" onPress={() => ask(close)} />
      </section>
    </Show>
  );
}
