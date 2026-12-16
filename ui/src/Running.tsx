import { createSignal, For, Show } from "solid-js";
import type { Engine } from "./engine";
import type { Play, PlayId } from "./engine-api";
import { runsNow } from "./Execute";
import { commandError, Unread } from "./PlaybackControls";
import { Button, offWith } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

/** Each cue stack that runs, in the order of its first play that runs. */
const runningLooks = (plays: Play[]): number[] => [...new Set(plays.filter(runsNow).map((play) => play.look))];

/**
 * Running, as the Playback status window of MagicQ (A 47): one item for each cue stack that runs, from each page of Execute.
 * A press on Stop stops that cue stack with its Fade out, as a press on its button. The item goes from the list at once (A 40).
 * A press on Release all stops each cue stack at once and releases each value in the programmer (Q29). Blackout stays as it is.
 */
export function Running(props: { engine: Engine }) {
  const [reason, setReason] = createSignal("");
  const off = () => (props.engine.ready() ? undefined : ENGINE_GONE);
  const plays = () => props.engine.picture()?.state.plays ?? [];
  /** The cue stacks that run. `For` keeps the item of each cue stack that stays, so a new picture keeps its Stop button. */
  const looks = () => runningLooks(plays());
  const nameOf = (look: number) => props.engine.picture()?.looks.find((each) => each.look === look)?.name ?? "";
  /** Stops each play of the cue stack `look` that runs, with its Fade out. */
  const stop = async (look: number) => {
    const running: PlayId[] = plays().filter((play) => play.look === look && runsNow(play)).map((play) => play.play);
    const replies = await Promise.all(running.map((play) => props.engine.command({ StopLook: { play } })));
    setReason(replies.map(commandError).find((why) => why !== undefined) ?? "");
  };
  const releaseAll = async () => setReason(commandError(await props.engine.command("ReleaseAll")) ?? "");
  return (
    <section aria-label="Running" class="running">
      <ul class="running-list">
        <For each={looks()}>
          {(look) => (
            <li class="label">
              <span>{nameOf(look)}</span>
              <Button size="small" label="Stop" {...offWith(off())} onPress={() => void stop(look)} />
            </li>
          )}
        </For>
      </ul>
      <Button label="Release all" {...offWith(off())} onPress={() => void releaseAll()} />
      <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
      <Unread engine={props.engine} place="Running" />
    </section>
  );
}
