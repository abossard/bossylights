import { createSignal, For, Index, Show } from "solid-js";
import type { Engine } from "./engine";
import type { Play } from "./engine-api";
import { blinkOf } from "./Execute";
import { LEVEL_TEXT } from "./Phases";
import { commandError, runsNow, stopStack, Unread } from "./PlaybackControls";
import { Button, offWith, ownLook } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

/** Each cue stack that runs, in the order of its first play that runs. */
const runningLooks = (plays: Play[]): number[] => [...new Set(plays.filter(runsNow).map((play) => play.look))];

/**
 * Running, as the Playback status window of MagicQ (A 47): one item for each cue stack that runs, from each page of Execute.
 * A press on Stop stops that cue stack with its Fade out, as a press on its button. The item goes from the list at once (A 40).
 * The mark before the name is filled with the colour of the cue stack while the cue stack runs, or with paper when it has no colour (A 242). While the cue stack waits for its beat or its bar, the edge of the mark blinks as the edge of its button, and the item says "Waits".
 * A press on Release all stops each cue stack at once and releases each value in the programmer (Q29). Blackout stays as it is.
 * Release all is in a line above the list, and only the list scrolls: it never moves, so a second press at the place of a Stop does not hit it. In a region with 1 row it is before the list, and the list scrolls to the side.
 * "Waits" is under the name, in the height of Stop, so the start of a cue stack moves no other Stop.
 * After these come the cue stacks of the show of the open song that sound now (SONG-SHOW): each with its level, its control and its load, and with no Stop, because the Playhead starts and ends them.
 */
export function Running(props: { engine: Engine }) {
  const [reason, setReason] = createSignal("");
  const off = () => (props.engine.ready() ? undefined : ENGINE_GONE);
  const plays = () => props.engine.picture()?.state.plays ?? [];
  /** The cue stacks that run. `For` keeps the item of each cue stack that stays, so a new picture keeps its Stop button. */
  const looks = () => runningLooks(plays());
  const nameOf = (look: number) => props.engine.picture()?.looks.find((each) => each.look === look)?.name ?? "";
  const blink = (look: number) => blinkOf(plays().filter((play) => play.look === look), props.engine.picture()?.state.clock.beat ?? 0);
  /** The colours of the mark of the cue stack `look`: none when it has no colour. */
  const mark = (look: number) => {
    const own = props.engine.picture()?.colours.find((each) => each.look === look);
    if (own === undefined) return {};
    const { fill, edge } = ownLook(own.colour);
    return { "--mark": fill, "--mark-edge": edge };
  };
  const releaseAll = async () => setReason(commandError(await props.engine.command("ReleaseAll")) ?? "");
  return (
    <section aria-label="Running" class="running">
      <div class="running-line">
        <Button filled label="Release all" {...offWith(off())} onPress={() => void releaseAll()} />
      </div>
      <div class="running-rest">
        <ul class="running-list">
          <For each={looks()}>
            {(look) => (
              <li class="label" data-blink={blink(look)} style={mark(look)}>
                <span class="running-text">
                  <span class="running-name">{nameOf(look)}</span>
                  <Show when={blink(look) !== undefined}>
                    <span class="running-waits">Waits</span>
                  </Show>
                </span>
                <Button label="Stop" {...offWith(off())} onPress={() => void stopStack(props.engine, look).then(setReason)} />
              </li>
            )}
          </For>
          <Index each={props.engine.picture()?.song_stacks ?? []}>
            {(stack) => (
              <li class="label" style={mark(stack().look)}>
                <span class="running-text running-song">
                  <span class="running-name">{nameOf(stack().look)}</span>
                  <span>{LEVEL_TEXT[stack().level]}</span>
                  <span>Control {stack().control} %</span>
                  <span>
                    Load {stack().load} {stack().load === 1 ? "value" : "values"}
                  </span>
                </span>
              </li>
            )}
          </Index>
        </ul>
        <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
        <Unread engine={props.engine} place="Running" />
      </div>
    </section>
  );
}
