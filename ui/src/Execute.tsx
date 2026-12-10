import { createMemo, createSignal, For, Show } from "solid-js";
import type { Engine } from "./engine";
import type { Command, SavedLook } from "./engine-api";
import { commandError } from "./PlaybackControls";
import { Button, offWith } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

/** Execute: one button for each cue stack. The button is pressed while its cue stack runs. A press stops a cue stack that runs, and starts a cue stack that is stopped. */
export function Execute(props: { engine: Engine }) {
  const [reason, setReason] = createSignal("");
  const stacks = createMemo(() => props.engine.picture()?.looks.filter((look) => "cue" in look) ?? []);
  const plays = (stack: SavedLook) => props.engine.picture()?.state.plays.filter((play) => play.look === stack.look) ?? [];
  const press = async (stack: SavedLook) => {
    const running = plays(stack);
    const commands: Command[] = running.length > 0 ? running.map((play) => ({ StopLook: { play: play.play } })) : [{ StartLook: { look: stack.look, rank: "Manual" } }];
    const replies = await Promise.all(commands.map((command) => props.engine.command(command)));
    setReason(replies.map(commandError).find((why) => why !== undefined) ?? "");
  };
  return (
    <section aria-label="Execute" class="execute">
      <For each={stacks()}>
        {(stack) => (
          <Button kind="toggle" label={stack.name} state={plays(stack).length > 0 ? "on" : "off"}
            {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => void press(stack)} />
        )}
      </For>
      <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
    </section>
  );
}
